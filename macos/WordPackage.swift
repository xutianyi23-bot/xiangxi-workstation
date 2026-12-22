// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
import Foundation
import CryptoKit

private let wordURI = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
private let drawingURI = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
private func children(_ node:XMLElement)->[XMLElement] { (node.children ?? []).compactMap { $0 as? XMLElement } }
// Foundation's relative XPath on a non-root element can include following nodes.
private func descendants(_ node:XMLElement, named names:Set<String>, skipping:Set<String>=[]) -> [XMLElement] {
    var found=[XMLElement]()
    func visit(_ parent:XMLElement) {
        for child in children(parent) {
            let name=child.localName ?? ""
            if skipping.contains(name){continue}
            if names.contains(name){found.append(child)}
            visit(child)
        }
    }
    visit(node)
    return found
}
// Foundation keeps whitespace-only w:t content in its serialized representation.
private func wordText(_ node:XMLElement)->String {
    let text=node.stringValue ?? ""
    guard text.isEmpty else{return text}
    let xml=node.xmlString(options:[])
    guard let closing=xml.range(of:"</",options:.backwards),
          let open=xml[..<closing.lowerBound].lastIndex(of:">") else{return ""}
    let inner=xml[xml.index(after:open)..<closing.lowerBound]
    return inner.allSatisfy({$0.isWhitespace}) ? String(inner) : ""
}
private func attr(_ node:XMLElement,_ name:String,_ value:String) {
    if let old=node.attribute(forName:name){old.stringValue=value}
    else{node.addAttribute(XMLNode.attribute(withName:name,stringValue:value) as! XMLNode)}
}
private func wordChild(_ node:XMLElement,_ name:String,first:Bool=false)->XMLElement {
    if let existing=children(node).first(where:{$0.localName==name && $0.uri==wordURI}) {return existing}
    let el=XMLElement(name:"w:"+name)
    let order=node.localName=="rPr" ? ["rStyle","rFonts","b","bCs","i","iCs","caps","smallCaps","strike","dstrike","outline","shadow","emboss","imprint","noProof","snapToGrid","vanish","webHidden","color","spacing","w","kern","position","sz","szCs","highlight","u","effect","bdr","shd","fitText","vertAlign","rtl","cs","em","lang","eastAsianLayout","specVanish","oMath","rPrChange"] : ["pStyle","keepNext","keepLines","pageBreakBefore","framePr","widowControl","numPr","pBdr","shd","tabs","spacing","ind","contextualSpacing","mirrorIndents","jc","textDirection","textAlignment","outlineLvl","rPr","sectPr","pPrChange"]
    if first{node.insertChild(el,at:0)}
    else if ["pPr","rPr"].contains(node.localName ?? ""),let rank=order.firstIndex(of:name),let after=children(node).first(where:{(order.firstIndex(of:$0.localName ?? "") ?? -1)>rank}){node.insertChild(el,at:after.index)}
    else{node.addChild(el)}
    return el
}
func wordDigest(_ url:URL)throws->String {
    try SHA256.hash(data:Data(contentsOf:url,options:.mappedIfSafe)).map{String(format:"%02x",$0)}.joined()
}

// Text revisions replace only document.xml. An approved chart adds its own package parts.
final class WordPackage {
    let xml:XMLDocument
    let source:URL
    var rows=[[String:Any]](), figures=[[String:Any]]()
    private(set) var protectedEdits = 0
    private var spans=[String:[XMLElement]](), paragraphs=[String:XMLElement](), pictures=[String:XMLElement]()
    private var refIDs=Set<String>()
    init(_ url:URL)throws {
        source=url
        guard (try url.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0)<=256*1024*1024 else{throw ServiceIssue.message("Word 文件超过 256 MB。")}
        var raw:Data?,error:NSError?
        guard WorkspaceZIP(url,{ name,size in name=="word/document.xml" && size<=32*1024*1024 },
                           { _,bytes in raw=bytes;return true },&error),let data=raw else{throw ServiceIssue.message("无法读取 Word 正文，请选择未加密的 .docx 文件。")}
        guard data.range(of:Data("<!DOCTYPE".utf8))==nil else{throw ServiceIssue.message("Word XML 含不支持的文档类型声明。")}
        xml=try XMLDocument(data:data,options:[.nodePreserveAll,.nodeLoadExternalEntitiesNever])
        guard let body=try xml.nodes(forXPath:"/*[local-name()='document']/*[local-name()='body']").first as? XMLElement,body.uri==wordURI else{throw ServiceIssue.message("Word 正文格式无法识别。")}
        if xml.rootElement()?.resolveNamespace(forName:"w:t")==nil {xml.rootElement()?.addNamespace(XMLNode.namespace(withName:"w",stringValue:wordURI) as! XMLNode)}
        var bibliography=false,fieldDepth=0
        for (i,p) in descendants(body,named:["p"]).enumerated() where p.uri==wordURI {
            var ancestor=p.parent,locked=false,inTable=false
            while let a=ancestor as? XMLElement,a !== body {
                if a.localName=="tbl"{inTable=true}
                if ["del","ins","sdt","txbxContent","AlternateContent","moveFrom","moveTo"].contains(a.localName ?? ""){locked=true}
                ancestor=a.parent
            }
            let pid="p"+String(i)
            var groups=[[String:Any]](),active=[XMLElement](),pattern:String?
            func flush(){
                guard !active.isEmpty else{return}
                let text=active.map{$0.stringValue ?? ""}.joined(),id=pid+"."+String(groups.count)
                if !text.isEmpty {groups.append(["id":id,"text":text]);spans[id]=active}
                active=[];pattern=nil
            }
            func fixed(_ text:String){flush();if !text.isEmpty{groups.append(["fixed":text])}}
            for child in children(p) where child.localName != "pPr" {
                let parts=children(child)
                if child.uri==wordURI && child.localName=="r" && !locked && !inTable && fieldDepth==0 && parts.allSatisfy({$0.uri==wordURI && ["rPr","t"].contains($0.localName ?? "")}) {
                    let props=parts.first(where:{$0.localName=="rPr"})
                    let style=props?.xmlString ?? ""
                    if props.flatMap({children($0).first(where:{$0.localName=="vertAlign"})}) != nil {
                        fixed(parts.filter{$0.localName=="t"}.map(wordText).joined());continue
                    }
                    for node in parts where node.localName=="t" {
                        if (node.stringValue ?? "").isEmpty {fixed(wordText(node));continue}
                        if pattern != style {flush();pattern=style}
                        active.append(node)
                    }
                }else{
                    let fields=descendants(child,named:["fldChar"],skipping:["p"]).filter{$0.uri==wordURI}
                    for f in fields {let kind=f.attribute(forLocalName:"fldCharType",uri:wordURI)?.stringValue
                        if kind=="begin"{fieldDepth+=1};if kind=="end"{fieldDepth=max(0,fieldDepth-1)}}
                    let display=descendants(child,named:["t","tab","br","cr"],skipping:["p","del","moveFrom"])
                    var value=display.map { node in
                        switch node.localName {
                        case "tab":return "\t"
                        case "br","cr":return "\n"
                        default:return wordText(node)
                        }
                    }.joined()
                    if value.isEmpty && parts.contains(where:{["tab","br","footnoteReference","endnoteReference","drawing","object"].contains($0.localName ?? "")}){value="〔Word 对象〕"}
                    fixed(value)
                }
            }
            flush()
            let text=groups.map{($0["text"] ?? $0["fixed"]) as? String ?? ""}.joined()
            if ["references","bibliography","参考文献"].contains(text.trimmingCharacters(in:CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn:":："))).lowercased()){bibliography=true}
            if bibliography {for g in groups {if let id=g["id"] as? String{refIDs.insert(id)}}}
            if !groups.isEmpty {
                if !locked && !inTable {paragraphs[pid]=p}
                rows.append(["id":pid,"runs":groups,"table":inTable,"references":bibliography,
                             "bodyParagraph":!locked && !inTable && p.parent===body])
            }
        }
        for (i,el) in descendants(body,named:["inline","anchor"]).enumerated() where el.uri==drawingURI {
            guard let extent=children(el).first(where:{$0.localName=="extent"}),let w=extent.attribute(forName:"cx")?.stringValue.flatMap(Double.init),w>0 else{continue}
            let id="fig"+String(i+1)
            let properties=children(el).first(where:{$0.localName=="docPr"})
            let name=properties?.attribute(forName:"name")?.stringValue ?? id
            var figure:[String:Any]=["id":id,"name":name,"widthCM":(w/360000*100).rounded()/100]
            if let drawingID=properties?.attribute(forName:"id")?.stringValue {figure["drawingID"]=drawingID}
            pictures[id]=el
            figures.append(figure)
        }
    }
    // Compare citations and measured quantities across formatting boundaries.
    private static let dataPattern:NSRegularExpression = {
        let citation = #"\[[0-9\s,，;–—-]+\]"#
        let number = #"(?:[<>≤≥≈~]=?\s*)?[+−–-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)(?:[eE][+−-]?\d+)?"#
        let symbol = #"(?:da|[fpnμµumkMGTcd])?(?:mol|Pa|Hz|eV|Da|bar|ppm|ppb|rpm|min|sec|atm|ohm|m|L|l|g|s|h|K|A|V|W|J|N|M|F|S|Ω)(?![A-Za-zμµ])"#
        let chinese = #"(?:千克|公斤|毫克|微克|纳克|克|毫升|微升|升|千米|厘米|毫米|微米|纳米|米|毫摩尔|微摩尔|摩尔|摄氏度|华氏度|分钟|小时|秒|兆帕|千帕|帕斯卡)"#
        let unit = "(?:(?:wt\\.?|vol\\.?|at\\.?)\\s*%|°\\s*[CF]?|[%‰℃℉]|"+symbol+"|"+chinese+")"
        let exponent = #"(?:[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+|(?:\^[+−-]?|[−-])\d+)?"#
        let quantity = number+"(?:[ \\u00a0]*"+unit+exponent+"(?:[ /·⋅]+"+unit+exponent+")*)?"
        return try! NSRegularExpression(pattern:citation+"|"+quantity+"|±")
    }()
    private static func dataMarks(_ text:String)->[String] {
        let value=text as NSString
        return dataPattern.matches(in:text,range:NSRange(location:0,length:value.length)).map {
            value.substring(with:$0.range).components(separatedBy:.whitespacesAndNewlines).joined()
        }
    }
    private func replacementMap(_ edits:[[String:Any]])throws->[String:String]{
        var replacements=[String:String]()
        for item in edits {
            guard let id=item["id"] as? String,let text=item["text"] as? String,
                  !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  spans[id] != nil,!refIDs.contains(id),replacements[id]==nil else {
                throw ServiceIssue.message("修改无法对应原稿中的可编辑文字。")
            }
            replacements[id]=text
        }
        return replacements
    }
    func assess(_ edits:[[String:Any]])throws->[[String:Any]]{
        let replacements=try replacementMap(edits)
        return rows.compactMap { row in
            guard let id=row["id"] as? String,let runs=row["runs"] as? [[String:String]] else{return nil}
            let changes=runs.compactMap { run -> [String:String]? in
                guard let key=run["id"],let before=run["text"],let text=replacements[key],text != before else{return nil}
                return ["id":key,"before":before,"text":text]
            }
            guard !changes.isEmpty else{return nil}
            let before=runs.map{$0["text"] ?? $0["fixed"] ?? ""}.joined()
            let after=runs.map{run in run["id"].flatMap{replacements[$0]} ?? run["text"] ?? run["fixed"] ?? ""}.joined()
            return ["id":id,"before":before,"after":after,"changes":changes,"numbersChanged":Self.dataMarks(before) != Self.dataMarks(after)]
        }
    }
    func save(_ change:[String:Any],to dest:URL,confirmedParagraph:String?=nil,chart:[String:Any]?=nil)throws{
        guard let edits=change["edits"] as? [[String:Any]] else{throw ServiceIssue.message("未返回有效的 Word 修改列表。")}
        let replacements=try replacementMap(edits)
        protectedEdits=0
        for row in rows {
            guard let runs=row["runs"] as? [[String:String]] else{continue}
            let changes=runs.compactMap { run -> (String,String)? in
                guard let id=run["id"],let text=replacements[id],text != run["text"] else{return nil}
                return (id,text)
            }
            if changes.isEmpty{continue}
            // A quantity and its unit may live in different formatting runs.
            let original=runs.map{$0["text"] ?? $0["fixed"] ?? ""}.joined()
            let revised=runs.map{run in run["id"].flatMap{replacements[$0]} ?? run["text"] ?? run["fixed"] ?? ""}.joined()
            let confirmed=confirmedParagraph != nil && row["id"] as? String==confirmedParagraph
            guard confirmed || Self.dataMarks(original)==Self.dataMarks(revised) else {
                protectedEdits += changes.count
                continue
            }
            for (id,text) in changes {
                for (i,node) in (spans[id] ?? []).enumerated(){
                    node.stringValue=i==0 ? text:"";attr(node,"xml:space","preserve")
                }
            }
        }
        let layout=change["layout"] as? [String:Any] ?? [:]
        for role in change["roles"] as? [[String:String]] ?? [] {
            guard let id=role["id"],let p=paragraphs[id],let kind=role["role"],["title","heading","body","caption","abstract","authors"].contains(kind) else{continue}
            let pr=wordChild(p,"pPr",first:true)
            if ["title","heading"].contains(kind){_=wordChild(pr,"keepNext")}
            if let n=(layout["afterPt"] as? NSNumber)?.doubleValue,(0...18).contains(n){attr(wordChild(pr,"spacing"),"w:after",String(Int(n*20)))}
            if let n=(layout["lineMultiple"] as? NSNumber)?.doubleValue,(1...2).contains(n){let sp=wordChild(pr,"spacing");attr(sp,"w:line",String(Int(n*240)));attr(sp,"w:lineRule","auto")}
            if let a=layout[kind=="title" ? "titleAlign":"bodyAlign"] as? String,["title","body","abstract"].contains(kind),["left","center","both"].contains(a){attr(wordChild(pr,"jc"),"w:val",a)}
            for run in children(p) where run.localName=="r" && children(run).contains(where:{$0.localName=="t"}) {
                let rpr=wordChild(run,"rPr",first:true)
                if children(rpr).contains(where:{$0.localName=="vertAlign"}){continue}
                if let family=layout["font"] as? String,["Arial","Calibri","Times New Roman","Cambria","Helvetica","Georgia","Aptos"].contains(family){let f=wordChild(rpr,"rFonts");attr(f,"w:ascii",family);attr(f,"w:hAnsi",family);for k in ["asciiTheme","hAnsiTheme"]{f.removeAttribute(forName:"w:"+k)}}
                if let n=(layout[kind+"Pt"] as? NSNumber)?.doubleValue,(8...36).contains(n){attr(wordChild(rpr,"sz"),"w:val",String(Int(n*2)))}
            }
        }
        if let id=change["authorAfter"] as? String,!id.isEmpty,let p=paragraphs[id],let parent=p.parent as? XMLElement,parent.localName=="body",let ix=children(parent).firstIndex(where:{$0===p}),ix<6 {
            let line=XMLElement(name:"w:p");let r=wordChild(line,"r");wordChild(r,"t").stringValue="Author1, Author2"
            parent.insertChild(line,at:p.index+1)
        }
        for item in change["figures"] as? [[String:Any]] ?? [] {
            guard let id=item["id"] as? String,let el=pictures[id],let w=(item["widthCM"] as? NSNumber)?.doubleValue,(1...20).contains(w),let extent=children(el).first(where:{$0.localName=="extent"}),let x=Double(extent.attribute(forName:"cx")?.stringValue ?? ""),let y=Double(extent.attribute(forName:"cy")?.stringValue ?? ""),x>0,y>0 else{throw ServiceIssue.message("图片尺寸或编号无效。")}
            let units=Int(w*360000),height=Int(Double(units)*y/x)
            var inner=descendants(el,named:["pic"])
            for name in ["spPr","xfrm","ext"] {
                inner=inner.flatMap(children).filter{$0.localName==name}
            }
            for e in [extent]+inner{attr(e,"cx",String(units));attr(e,"cy",String(height))}
        }
        if let count=layout["columns"] as? Int,[1,2].contains(count) {
            // Retain custom sections and full-width figures/tables which cannot safely reflow.
            let sections=try xml.nodes(forXPath:"//*[local-name()='sectPr']").compactMap{$0 as? XMLElement}
            if sections.count==1,let sec=sections.first,sec.parent?.localName=="body",
               try xml.nodes(forXPath:"//*[local-name()='tbl' or local-name()='pict' or local-name()='object' or local-name()='anchor']").isEmpty {
                let cols=children(sec).first{$0.localName=="cols"},page=children(sec).first{$0.localName=="pgSz"},mar=children(sec).first{$0.localName=="pgMar"}
                func number(_ n:XMLElement?,_ key:String,_ fallback:Double)->Double{Double(n?.attribute(forLocalName:key,uri:wordURI)?.stringValue ?? "") ?? fallback}
                let available=(number(page,"w",11906)-number(mar,"left",1440)-number(mar,"right",1440)-Double(count-1)*number(cols,"space",720))/Double(count)*635
                if let cols=cols,children(cols).isEmpty,pictures.values.allSatisfy({el in
                    let extent=children(el).first{$0.localName=="extent"}
                    return (Double(extent?.attribute(forName:"cx")?.stringValue ?? "") ?? .infinity)<=available
                }) {attr(cols,"w:num",String(count))}
            }
        }
        let fm=FileManager.default,temp=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let part=temp.appendingPathComponent("word/document.xml"),output=temp.appendingPathComponent("output.docx")
        try fm.createDirectory(at:part.deletingLastPathComponent(),withIntermediateDirectories:true);defer{try? fm.removeItem(at:temp)}
        try fm.copyItem(at:source,to:output)
        var parts=["word/document.xml"]
        if let chart{parts += try insertChart(chart,in:temp)}
        // The preserve-all serialization option drops whitespace-only Word text nodes.
        try xml.xmlData(options:[]).write(to:part)
        let proc=Process();proc.executableURL=URL(fileURLWithPath:"/usr/bin/zip");proc.currentDirectoryURL=temp;proc.arguments=["-q",output.path]+parts;try proc.run();proc.waitUntilExit()
        guard proc.terminationStatus==0 else{throw ServiceIssue.message("无法保存 Word 文件。")}
        try fm.moveItem(at:output,to:dest)
    }

    private func insertChart(_ chart:[String:Any],in folder:URL)throws->[String]{
        let problem=ServiceIssue.message("无法在所选段落后插入图表，请核对稿件位置。")
        guard let id=chart["after"] as? String,let paragraph=paragraphs[id],let body=paragraph.parent as? XMLElement,
              body.localName=="body",rows.contains(where:{$0["id"] as? String==id && $0["references"] as? Bool != true}),
              let raw=chart["data"] as? String,raw.utf8.count<4_000_000,let png=Data(base64Encoded:raw),
              png.starts(with:[137,80,78,71,13,10,26,10]),
              let width=chart["width"] as? Int,let height=chart["height"] as? Int,(1...4000).contains(width),(1...4000).contains(height)
        else{throw problem}
        let relPath="word/_rels/document.xml.rels",typesPath="[Content_Types].xml"
        let relNS="http://schemas.openxmlformats.org/package/2006/relationships"
        let typeNS="http://schemas.openxmlformats.org/package/2006/content-types"
        let relType="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        var archived=[String:Data](),error:NSError?
        guard WorkspaceZIP(source,{name,size in [relPath,typesPath].contains(name) && (0...2_000_000).contains(size)},
              {name,data in archived[name]=data;return true},&error),let typesData=archived[typesPath] else{throw problem}
        func parse(_ data:Data)throws->XMLDocument{
            guard data.range(of:Data("<!DOCTYPE".utf8))==nil else{throw problem}
            return try XMLDocument(data:data,options:.nodeLoadExternalEntitiesNever)
        }
        let rels=try parse(archived[relPath] ?? Data("<Relationships xmlns=\"\(relNS)\"/>".utf8))
        let types=try parse(typesData)
        guard let relationships=rels.rootElement(),relationships.uri==relNS,
              let contentTypes=types.rootElement(),contentTypes.uri==typeNS else{throw problem}
        let token=UUID().uuidString.replacingOccurrences(of:"-",with:"")
        let relationship="station"+token,asset="station-"+token+".png",mediaPath="word/media/"+asset
        let rel=XMLElement(name:"Relationship",uri:relNS)
        attr(rel,"Id",relationship);attr(rel,"Type",relType+"/image");attr(rel,"Target","media/"+asset)
        relationships.addChild(rel)
        let type=XMLElement(name:"Override",uri:typeNS)
        attr(type,"PartName","/"+mediaPath);attr(type,"ContentType","image/png")
        contentTypes.addChild(type)
        let maxID=(try xml.nodes(forXPath:"//*[local-name()='docPr']/@id")).compactMap{$0.stringValue.flatMap(Int.init)}.max() ?? 0
        guard maxID>=0 && maxID<Int(Int32.max) else{throw problem}
        let drawingID=maxID+1,cx=2_700_000,cy=max(1,cx*height/width)
        let drawing=try XMLElement(xmlString:"""
        <w:p xmlns:w="\(wordURI)" xmlns:r="\(relType)" xmlns:wp="\(drawingURI)" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:r><w:drawing><wp:inline><wp:extent cx="\(cx)" cy="\(cy)"/><wp:docPr id="\(drawingID)" name="Data chart \(drawingID)"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="\(asset)"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="\(relationship)"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="\(cx)" cy="\(cy)"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
        """)
        body.insertChild(drawing,at:paragraph.index+1)
        if let caption=chart["caption"] as? String,!caption.isEmpty{
            let node=XMLElement(name:"w:p",uri:wordURI)
            wordChild(wordChild(node,"r"),"t").stringValue=String(caption.prefix(1000).unicodeScalars.filter{$0.value>=32||[9,10,13].contains($0.value)})
            body.insertChild(node,at:drawing.index+1)
        }
        for (name,data) in [(relPath,rels.xmlData),(typesPath,types.xmlData),(mediaPath,png)]{
            let target=folder.appendingPathComponent(name)
            try FileManager.default.createDirectory(at:target.deletingLastPathComponent(),withIntermediateDirectories:true)
            try data.write(to:target)
        }
        return [relPath,typesPath,mediaPath]
    }
}
