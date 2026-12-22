import Cocoa
import PDFKit
import UniformTypeIdentifiers

let importTypes:Set<String>=["pdf","docx","txt","md","csv","tsv","json","tex","rtf","doc","pptx","xlsx","png","jpg","jpeg","heic","tif","tiff"]
private let fileLimit=64*1024*1024
private func visitZIP(_ url:URL,_ visit:@escaping (String,Int64)->Bool,_ consume:@escaping (String,Data)->Bool)throws{
    var error:NSError?
    guard WorkspaceZIP(url,visit,consume,&error) else{throw error ?? ServiceIssue.message("无法读取 ZIP。") as NSError}
}
private func usablePath(_ path:String)->Bool{
    !path.hasPrefix("/") && !path.contains("\\") && !path.split(separator:"/").contains(where:{$0.hasPrefix(".") || $0=="__MACOSX"})
}
private final class DocumentText:NSObject,XMLParserDelegate{
    var pieces=[String](),capture=false
    func parser(_ parser:XMLParser,didStartElement name:String,namespaceURI:String?,qualifiedName:String?,attributes:[String:String]){capture=name=="t" || name=="v"}
    func parser(_ parser:XMLParser,foundCharacters text:String){if capture{pieces.append(text)}}
    func parser(_ parser:XMLParser,didEndElement name:String,namespaceURI:String?,qualifiedName:String?){if capture{pieces.append(" ");capture=false}}
}
private final class SpreadsheetText:NSObject,XMLParserDelegate {
    let shared:[String]
    var strings=[String](),rows=[String](),cells=[String]()
    private var token="",value="",reference="",kind="",inText=false,phonetic=false
    private var row=0,column=0
    init(_ shared:[String]=[]){self.shared=shared}
    // Some spreadsheet writers omit coordinates for sequential cells. Count
    // empty cells too, so a blank never shifts the following measurements.
    private func beginCell(_ address:String?) -> Bool {
        if let address,!address.isEmpty {
            let letters=address.uppercased().utf8.prefix { $0>=65 && $0<=90 }
            guard !letters.isEmpty,letters.count<=3 else{return false}
            column=letters.reduce(0){$0*26+Int($1)-64}
        }else{column+=1}
        guard (1...16384).contains(column) else{return false}
        var n=column,label=""
        while n>0 {
            n-=1
            label=String(UnicodeScalar(65+n%26)!)+label
            n/=26
        }
        reference=label+String(row)
        return true
    }
    func parser(_ parser:XMLParser,didStartElement name:String,namespaceURI:String?,qualifiedName:String?,attributes:[String:String]){
        switch name {
        case "row":
            cells=[];column=0
            row=attributes["r"].flatMap(Int.init) ?? row+1
            guard (1...1048576).contains(row) else{parser.abortParsing();return}
        case "si":value=""
        case "c":
            guard beginCell(attributes["r"]) else{parser.abortParsing();return}
            value="";kind=attributes["t"] ?? ""
        case "rPh":phonetic=true
        case "t","v":token="";inText = !phonetic
        default:break
        }
    }
    func parser(_ parser:XMLParser,foundCharacters text:String){if inText{token+=text}}
    func parser(_ parser:XMLParser,didEndElement name:String,namespaceURI:String?,qualifiedName:String?){
        switch name {
        case "rPh":phonetic=false
        case "t","v":if inText{value+=token};inText=false
        case "si":strings.append(value)
        case "c":
            let display:String
            if kind=="s" {
                // A shared-string index is not a measurement. Never fall back to its numeric ID.
                guard let i=Int(value),shared.indices.contains(i) else{parser.abortParsing();return}
                display=shared[i]
            } else if kind=="b" { display=value=="1" ? "TRUE":"FALSE" }
            else { display=value }
            if !display.isEmpty {
                // Reserve the separators for the row/column structure sent to WebKit.
                let singleLine=display.components(separatedBy:CharacterSet.newlines.union(.init(charactersIn:"\t"))).joined(separator:" ")
                cells.append(reference+"="+singleLine)
            }
        case "row":if !cells.isEmpty{rows.append(cells.joined(separator:"\t"))}
        default:break
        }
    }
}
// Slide filenames need not be sequential. In particular, a custom template
// uses generatedN.xml, and dragging a slide in PowerPoint only changes r:id order.
private final class OfficeOrder:NSObject,XMLParserDelegate {
    let sheet:Bool
    var ids=[String](), targets=[String:String](), nonTabular=Set<String>()
    init(sheet:Bool) {self.sheet=sheet}
    func parser(_ parser:XMLParser,didStartElement name:String,namespaceURI:String?,qualifiedName:String?,attributes:[String:String]) {
        if name==(sheet ? "sheet":"sldId"),
           let id=attributes.first(where:{$0.key.hasSuffix(":id")})?.value {
            ids.append(id)
        }
        guard name=="Relationship",let id=attributes["Id"],let target=attributes["Target"],
              attributes["TargetMode"] != "External",let type=attributes["Type"] else{return}
        if sheet && ["/chartsheet","/dialogsheet","/xlMacrosheet","/xlIntlMacrosheet"].contains(where:type.hasSuffix) {
            nonTabular.insert(id);return
        }
        guard type.hasSuffix(sheet ? "/worksheet":"/slide") else{return}
        var components=target.hasPrefix("/") ? [] : [sheet ? "xl":"ppt"]
        for part in target.split(separator:"/") where part != "." {
            if part==".." {
                guard !components.isEmpty else{return}
                components.removeLast()
            }else{components.append(String(part))}
        }
        targets[id]=components.joined(separator:"/")
    }
    func read(_ data:Data)throws {
        let parser=XMLParser(data:data)
        parser.shouldProcessNamespaces=true
        parser.delegate=self
        guard parser.parse() else{throw ServiceIssue.message("无法读取工作表或幻灯片顺序。")}
    }
}
private func officeText(_ url:URL)throws->String {
    let sheet=url.pathExtension.lowercased()=="xlsx",sharedPath="xl/sharedStrings.xml"
    let pattern=sheet ? #"^xl/worksheets/[^/]+\.xml$"# : #"^ppt/slides/[^/]+\.xml$"#
    let indexPath=sheet ? "xl/workbook.xml":"ppt/presentation.xml"
    let relPath=sheet ? "xl/_rels/workbook.xml.rels":"ppt/_rels/presentation.xml.rels"
    var entries=[String:Data](),size=0,oversized=false
    try visitZIP(url,{name,n in
        guard name==indexPath || name==relPath || (sheet && name==sharedPath) || name.range(of:pattern,options:.regularExpression) != nil else{return false}
        guard (0...16_000_000).contains(n) else{oversized=true;return false}
        return true
    },{name,data in
        size+=data.count
        guard size<=64*1024*1024 else{return false}
        entries[name]=data;return true
    })
    guard !oversized else{throw ServiceIssue.message("工作表或幻灯片过大，请拆分后导入。")}
    var shared=[String]()
    if let data=entries.removeValue(forKey:sharedPath){
        let parser=XMLParser(data:data),reader=SpreadsheetText()
        parser.shouldProcessNamespaces=true;parser.delegate=reader
        guard parser.parse() else{throw ServiceIssue.message("无法读取工作表。")};shared=reader.strings
    }
    let index=entries.removeValue(forKey:indexPath),relations=entries.removeValue(forKey:relPath)
    var order=entries.keys.sorted(by:{$0.localizedStandardCompare($1) == .orderedAscending})
    if let index,let relations {
        let manifest=OfficeOrder(sheet:sheet)
        try manifest.read(index)
        try manifest.read(relations)
        let expected=manifest.ids.filter{!manifest.nonTabular.contains($0)}
        let listed=expected.compactMap{manifest.targets[$0]}
        guard listed.allSatisfy({entries[$0] != nil}),listed.count==expected.count else{
            throw ServiceIssue.message("缺少部分工作表或幻灯片，请检查原文件。")
        }
        if !manifest.ids.isEmpty {order=listed}
    }
    var parts=[String]()
    for name in order{
        let parser=XMLParser(data:entries[name]!),body:String
        parser.shouldProcessNamespaces=true
        if sheet {
            let reader=SpreadsheetText(shared);parser.delegate=reader
            guard parser.parse() else{throw ServiceIssue.message("无法读取工作表。")};body=reader.rows.joined(separator:"\n")
        }else{
            let reader=DocumentText();parser.delegate=reader
            guard parser.parse() else{throw ServiceIssue.message("无法读取幻灯片。")};body=reader.pieces.joined()
        }
        if !body.isEmpty{parts.append(name+"\n"+body)}
    }
    return parts.joined(separator:"\n")
}
func workspaceText(_ url:URL)throws->String{
    switch url.pathExtension.lowercased(){
    case "pptx","xlsx":return try officeText(url)
    case "png","jpg","jpeg","heic","tif","tiff":return try recognizeLabel(url)
    case "rtf","doc":return try NSAttributedString(url:url,options:[.documentType:url.pathExtension.lowercased()=="rtf" ? NSAttributedString.DocumentType.rtf:.docFormat],documentAttributes:nil).string
    default:return try paperPages(url).joined(separator:"\n")
    }
}

// Quick import transfers only excerpts across the WebKit bridge.
private func excerpt(_ text:String,bytes:Int)->String {
    let utf8=text.utf8
    guard utf8.count>bytes else{return text}
    let width=(bytes-20)/3
    return [0,(utf8.count-width)/2,utf8.count-width].map { offset in
        let start=utf8.index(utf8.startIndex,offsetBy:offset)
        return String(decoding:utf8[start...].prefix(width),as:UTF8.self).trimmingCharacters(in:CharacterSet(charactersIn:"�"))
    }.joined(separator:"\n[…]\n")
}
private final class OfficePreviewText:NSObject,XMLParserDelegate{
    var text="",bytes=0,capture=false
    func parser(_ parser:XMLParser,didStartElement name:String,namespaceURI:String?,qualifiedName:String?,attributes:[String:String]){capture=name=="t" || name=="v"}
    func parser(_ parser:XMLParser,foundCharacters value:String){
        guard capture,bytes<900 else{return}
        let chunk=String(value.prefix(300));text+=chunk;bytes+=chunk.utf8.count
        if bytes>=900{parser.abortParsing()}
    }
    func parser(_ parser:XMLParser,didEndElement name:String,namespaceURI:String?,qualifiedName:String?){if name=="p" || name=="row"{text+=" "};capture=false}
}
private func officePreview(_ url:URL)throws->String{
    let names:Set<String>=["word/document.xml","ppt/slides/slide1.xml","ppt/slides/slide2.xml","xl/sharedStrings.xml","xl/worksheets/sheet1.xml"]
    var snippets=[String]()
    try visitZIP(url,{name,size in names.contains(name) && (0...3_000_000).contains(size) && snippets.count<2},{_,data in
        let reader=OfficePreviewText(),parser=XMLParser(data:data);parser.shouldProcessNamespaces=true;parser.delegate=reader;_=parser.parse()
        if !reader.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty{snippets.append(reader.text)}
        return true
    })
    return snippets.joined(separator:" ")
}
private func workspacePreview(_ url:URL)throws->String {
    let ext=url.pathExtension.lowercased()
    if ["docx","pptx","xlsx"].contains(ext){return try officePreview(url)}
    if ["txt","md","csv","tsv","json","tex"].contains(ext) {
        let handle=try FileHandle(forReadingFrom:url)
        defer{try? handle.close()}
        let size=try handle.seekToEnd(),width:UInt64=790
        if size>2400 {
            var samples=[String]()
            for offset in [0,(size-width)/2,size-width] {
                try handle.seek(toOffset:offset)
                let data=try handle.read(upToCount:Int(width)) ?? Data()
                let sample=String(decoding:data,as:UTF8.self).trimmingCharacters(in:CharacterSet(charactersIn:"�"))
                // For other encodings use the document reader with encoding detection.
                if sample.contains("�") || sample.utf8.contains(0){break}
                samples.append(sample)
            }
            if samples.count==3{return samples.joined(separator:"\n[…]\n")}
        }
    }
    guard ext=="pdf" else{return excerpt(try workspaceText(url),bytes:2400)}
    guard let pdf=PDFDocument(url:url),!pdf.isLocked,pdf.pageCount>0 else{throw ServiceIssue.message("无法读取 PDF。")}
    let pages=Set([0,min(1,pdf.pageCount-1),pdf.pageCount/2,pdf.pageCount-1]).sorted()
    let parts=pages.compactMap { index->String? in
        guard let text=pdf.page(at:index)?.string,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{return nil}
        return excerpt(text,bytes:2300/pages.count)
    }
    guard !parts.isEmpty else{throw ServiceIssue.message("抽样页没有可提取的文字，已保留原件供核对。")}
    return parts.joined(separator:"\n[…]\n")
}

final class ImportSession{
    let copies=DispatchQueue(label:"workspace.import.copies",qos:.userInitiated)
    private let lock=NSLock()
    private var stopped=false
    func stop(){lock.lock();stopped=true;lock.unlock()}
    var cancelled:Bool{lock.lock();defer{lock.unlock()};return stopped}

    var root:URL
    private var retained=false
    init(){root=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)}
    var files=[String:URL](),rows=[[String:String]](),skipped=[String](),bytes=0
    deinit{if !retained{try? FileManager.default.removeItem(at:root)}}
    private struct Snapshot:Codable,Equatable {
        let size:Int,modified:Date?,inode:UInt64
        init(_ url:URL)throws {
            let a=try FileManager.default.attributesOfItem(atPath:url.path)
            guard a[.type] as? FileAttributeType == .typeRegular else{throw ServiceIssue.message("原文件已变化。")}
            size=(a[.size] as? NSNumber)?.intValue ?? 0;modified=a[.modificationDate] as? Date
            inode=(a[.systemFileNumber] as? NSNumber)?.uint64Value ?? 0
        }
    }
    private var snapshots=[String:Snapshot]()
    private struct Manifest:Codable {
        let originals:[String:URL],staged:[String:String],snapshots:[String:Snapshot]
    }
    func retain(at folder:URL)throws {
        if retained{return}
        var originals=[String:URL](),staged=[String:String]()
        for (id,url) in files {
            if snapshots[id] != nil{originals[id]=url}else{staged[id]=url.lastPathComponent}
        }
        let index=Manifest(originals:originals,staged:staged,snapshots:snapshots)
        let fm=FileManager.default
        try JSONEncoder().encode(index).write(to:root.appendingPathComponent("manifest.json"),options:.atomic)
        try fm.createDirectory(at:folder.deletingLastPathComponent(),withIntermediateDirectories:true)
        try fm.moveItem(at:root,to:folder)
        root=folder;retained=true
        for (id,name) in staged{files[id]=folder.appendingPathComponent(name)}
    }
    init(restoring folder:URL)throws {
        root=folder;retained=true
        let index=try JSONDecoder().decode(Manifest.self,from:Data(contentsOf:folder.appendingPathComponent("manifest.json")))
        files=index.originals;snapshots=index.snapshots
        for (id,name) in index.staged{
            guard UUID(uuidString:id) != nil,name==(name as NSString).lastPathComponent else{throw ServiceIssue.message("暂停的文件清单无效。")}
            files[id]=folder.appendingPathComponent(name)
        }
    }
    func discard(){retained=false}
    func check(_ id:String)throws -> URL {
        guard let url=files[id] else{throw ServiceIssue.message("找不到导入文件。")}
        if let saved=snapshots[id],try Snapshot(url) != saved{throw ServiceIssue.message("原文件在扫描后发生变化，请重新选择。")}
        return url
    }
    func scan(_ selected:[URL],progress:((Int)->Void)?=nil)throws{
        let fm=FileManager.default
        try fm.createDirectory(at:root,withIntermediateDirectories:true)
        var seen=Set<URL>()
        var reported=Date.distantPast
        func stage(_ path:String,_ size:Int,source:URL?=nil,_ write:(URL)throws->Void)throws{
            guard usablePath(path),importTypes.contains((path as NSString).pathExtension.lowercased()) else{skipped.append(path);return}
            guard size<=fileLimit,bytes+size<=1024*1024*1024,files.count<5000 else{skipped.append(path+"（超出导入容量）");return}
            let id=UUID().uuidString,ext=(path as NSString).pathExtension.lowercased(),url=root.appendingPathComponent(id+"."+ext)
            if let source{snapshots[id]=try Snapshot(source);files[id]=source}else{try write(url);files[id]=url}
            bytes+=size;rows.append(["id":id,"path":path,"title":(path as NSString).lastPathComponent])
            if Date().timeIntervalSince(reported)>0.25 {reported=Date();progress?(rows.count)}
        }
        func ingest(_ url:URL,_ relative:String)throws{
            if cancelled{throw ServiceIssue.message("已终止导入。")}
            let values=try url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
            guard values.isRegularFile==true,values.isSymbolicLink != true,seen.insert(url.standardizedFileURL).inserted else{return}
            if url.pathExtension.lowercased()=="zip"{
                var failure:Error?
                try visitZIP(url,{name,n in
                    if self.cancelled || !usablePath(name){return false}
                    guard n>=0,n<=fileLimit,self.bytes+Int(n)<=1024*1024*1024,self.files.count<5000,importTypes.contains((name as NSString).pathExtension.lowercased()) else{self.skipped.append(relative+"/"+name);return false};return true
                },{name,data in do{try stage(relative+"/"+name,data.count){try data.write(to:$0)};return true}catch{failure=error;return false}})
                if let failure{throw failure}
            }else{try stage(relative,values.fileSize ?? 0,source:url){_ in}}
        }
        for url in selected{
            if (try? url.resourceValues(forKeys:[.isDirectoryKey]).isDirectory)==true{
                guard (try? url.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink) != true else{continue}
                guard let en=fm.enumerator(at:url,includingPropertiesForKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey],options:[.skipsHiddenFiles,.skipsPackageDescendants]) else{skipped.append(url.lastPathComponent);continue}
                for case let child as URL in en {
                    let path=([url.lastPathComponent]+child.pathComponents.suffix(en.level)).joined(separator:"/")
                    try ingest(child,path)
                }
            }else{try ingest(url,url.lastPathComponent)}
        }
    }
}
extension Workspace{
    var pausedImportFile:URL{dataFolder.appendingPathComponent("paused-project-import.json")}
    func pausedImportFolder(_ id:String)throws->URL{
        guard UUID(uuidString:id) != nil else{throw ServiceIssue.message("导入编号无效。")}
        return dataFolder.appendingPathComponent("PendingImports").appendingPathComponent(id)
    }
    func restoreImportCheckpoint(){
        guard FileManager.default.fileExists(atPath:pausedImportFile.path) else{return}
        do{
            guard let state=try JSONSerialization.jsonObject(with:Data(contentsOf:pausedImportFile)) as? [String:Any],let id=state["session"] as? String else{throw ServiceIssue.message("暂停的导入记录无效。")}
            let session=try ImportSession(restoring:pausedImportFolder(id))
            importSessions[id]=session;emit("importCheckpoint",state)
        }catch{emit("error","无法恢复暂停的导入："+error.localizedDescription)}
    }
    func importRPC(_ op:String,_ msg:[String:Any],_ request:String)throws{
        func reply(_ value:Any){emit("batchRPC",["requestID":request,"value":value])}
        if op=="chooseWorkspace"{
            let panel=NSOpenPanel();panel.prompt=InterfaceLanguage.text("打开");panel.canChooseDirectories=true;panel.canChooseFiles=true;panel.allowsMultipleSelection=true;panel.allowedContentTypes=[.folder,.zip];panel.title=InterfaceLanguage.text("选择已有课题的文件夹或 ZIP 压缩包")
            if msg["manuscript"] as? Bool==true {
                panel.title=InterfaceLanguage.text("选择自己的论文手稿");panel.canChooseDirectories=false;panel.allowsMultipleSelection=false
                panel.allowedContentTypes=["docx","doc","rtf","pdf","txt","md","tex"].compactMap{UTType(filenameExtension:$0)}
            }
            guard panel.runModal() == .OK else{reply(["cancelled":true]);return}
            let selected=panel.urls,session=ImportSession(),id=UUID().uuidString;importSessions["scan."+request]=session
            DispatchQueue.global(qos:.userInitiated).async{
                do {
                    try session.scan(selected){ count in
                        DispatchQueue.main.async {
                            if self.importSessions["scan."+request] === session {
                                self.emit("importScanProgress",["scan":msg["scan"] as? String ?? "","count":count] as [String:Any])
                            }
                        }
                    }
                    DispatchQueue.main.async {
                        self.importSessions.removeValue(forKey:"scan."+request)
                        if session.cancelled {reply(["cancelled":true]);return}
                        self.importSessions[id]=session
                        reply(["session":id,"files":session.rows,"skipped":session.skipped,
                               "name":selected.first?.deletingPathExtension().lastPathComponent ?? ""] as [String:Any])
                    }
                } catch {
                    DispatchQueue.main.async {
                        self.importSessions.removeValue(forKey:"scan."+request)
                        self.emit("batchRPC",["requestID":request,"error":error.localizedDescription])
                    }
                }
            };return
        }
        guard let key=msg["session"] as? String,let s=importSessions[key] else{throw ServiceIssue.message("导入会话已关闭，请重新选择资料。")}
        if op=="checkpointWorkspace"{
            guard let state=msg["state"] as? [String:Any],state["session"] as? String==key else{throw ServiceIssue.message("无法保存导入进度。")}
            let bytes=try JSONSerialization.data(withJSONObject:state)
            try s.retain(at:pausedImportFolder(key))
            try bytes.write(to:pausedImportFile,options:.atomic);reply(true);return
        }
        if op=="discardWorkspace"{
            if let data=try? Data(contentsOf:pausedImportFile),let state=try? JSONSerialization.jsonObject(with:data) as? [String:Any],state["session"] as? String==key{try FileManager.default.removeItem(at:pausedImportFile)}
            s.discard();importSessions.removeValue(forKey:key);reply(true);return
        }
        if op=="commitWorkspace"{
            let ids=Set(msg["ids"] as? [String] ?? []),folder=referenceFolder
            s.copies.async{
                var result=[String:String](),copied=[URL]()
                do{
                    try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
                    for id in ids{
                        guard let src=s.files[id] else{throw ServiceIssue.message("导入文件已变化。")}
                        let name=id+"."+src.pathExtension.lowercased(),url=try self.referenceURL(name,in:folder)
                        if !FileManager.default.fileExists(atPath:url.path){let checked=try s.check(id);try FileManager.default.copyItem(at:checked,to:url);copied.append(url);_=try s.check(id)}
                        result[id]=name
                    }
                    DispatchQueue.main.async{reply(result)}
                }catch{
                    for url in copied{try? FileManager.default.removeItem(at:url)}
                    DispatchQueue.main.async{self.emit("batchRPC",["requestID":request,"error":error.localizedDescription])}
                }
            }
            return
        }
        guard let id=msg["id"] as? String,let file=s.files[id] else{throw ServiceIssue.message("未找到导入文件。")}
        DispatchQueue.global(qos:.userInitiated).async{do{_=try s.check(id);let text=try (msg["preview"] as? Bool == true ? workspacePreview(file):workspaceText(file));_=try s.check(id);DispatchQueue.main.async{reply(text)}}catch{DispatchQueue.main.async{self.emit("batchRPC",["requestID":request,"error":error.localizedDescription])}}}
    }
}
