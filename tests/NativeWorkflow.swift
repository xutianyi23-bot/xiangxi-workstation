import Cocoa
import PDFKit

enum NativeWorkflow {
    typealias Object = [String:Any]
    static func run() throws {
        let fm = FileManager.default
        let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: dir) }
        var failures = [String]()
        func expect(_ ok: Bool, _ label: String) {
            if !ok { failures.append(label) }
        }
        func command(_ path:String, _ arguments:[String], in root:URL) throws {
            let process = Process()
            process.executableURL = URL(fileURLWithPath:path)
            process.currentDirectoryURL = root
            process.arguments = arguments
            try process.run()
            process.waitUntilExit()
            if process.terminationStatus != 0 { throw ServiceIssue.message("Failed: " + path) }
        }
        func write(_ body:String, _ url:URL) throws {
            try fm.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true)
            try body.write(to:url,atomically:true,encoding:.utf8)
        }
        let slides:[[String:Any]] = [
            ["title":"Slide 1 & 对照","points":["数据 A < B","First measurement"]],
            ["title":"Slide 2","points":["Second measurement"]]
        ]
        let deck=dir.appendingPathComponent("报告.pptx")
        try writeReportDeck(slides,template:URL(fileURLWithPath:"macos/ReportBase.pptx"),to:deck)
        let slideText=try workspaceText(deck)
        expect(slideText.contains("Slide 1 & 对照") && slideText.contains("Second measurement"),"PPTX 标题和正文回读")

        let custom=dir.appendingPathComponent("模板生成.pptx")
        let secondPass=dir.appendingPathComponent("二次套用.pptx")
        let reordered=dir.appendingPathComponent("重排.pptx")
        let generator=URL(fileURLWithPath:"macos/template_deck.py")
        let generate="""
            import runpy,sys,zipfile,xml.etree.ElementTree as ET
            generate=runpy.run_path(sys.argv[1])['build']
            slides=[dict(title='Test A',points=['From custom template']),dict(title='Test B',points=['Second custom slide'])]
            generate(sys.argv[2],sys.argv[3],slides)
            generate(sys.argv[3],sys.argv[4],slides)
            with zipfile.ZipFile(sys.argv[4]) as z,zipfile.ZipFile(sys.argv[5],'w') as out:
                assert z.read('[Content_Types].xml').count(b'/ppt/slides/generated1.xml')==1
                for name in z.namelist():
                    data=z.read(name)
                    if name=='ppt/presentation.xml':
                        root=ET.fromstring(data)
                        order=root.find('{*}sldIdLst')
                        order[:]=list(reversed(list(order)))
                        data=ET.tostring(root)
                    out.writestr(name,data)
            """
        try command("/usr/bin/env",["python3","-I","-c",generate,generator.path,deck.path,custom.path,secondPass.path,reordered.path],in:dir)
        let customText=try workspaceText(secondPass)
        expect(customText.contains("From custom template") && customText.contains("Second custom slide"),"二次应用模板后丢失正文")
        let reorderedText=try workspaceText(reordered)
        let secondIndex=reorderedText.range(of:"Test B")?.lowerBound
        let firstIndex=reorderedText.range(of:"Test A")?.lowerBound
        expect(firstIndex != nil && secondIndex != nil && secondIndex! < firstIndex!,"按实际演示顺序回读重排的幻灯片")
        let paragraphs:[Object]=[
            ["style":"Title","runs":[["text":"Data & Control <2026>"]]],
            ["runs":[["text":"Measurement 25 mg"] as Object,["footnote":1] as Object]]
        ]
        let msg:Object=["paragraphs":paragraphs,"notes":["Sample citation"]]
        let docx=dir.appendingPathComponent("手稿.docx")
        try writeResearchWord(msg,to:docx)
        let doc=try WordPackage(docx)
        expect(doc.rows.count==2,"DOCX 段落回读")
        let pdf=dir.appendingPathComponent("成果.pdf")
        try writeProjectPDF(msg,to:pdf)
        let pdfText=try paperPages(pdf).joined()
        expect(pdfText.contains("Measurement 25 mg") && pdfText.contains("Sample citation"),"PDF 正文及脚注")

        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:256,pixelsHigh:96,bitsPerSample:8,
            samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        memset(bitmap.bitmapData!, 96, bitmap.bytesPerRow*bitmap.pixelsHigh)
        let image:Object=["data":bitmap.representation(using:.png,properties:[:])!.base64EncodedString(),"width":256,"height":96]
        func pdfLine(_ text:String,_ style:String="")->Object {["style":style,"runs":[["text":text]]]}
        let figures:[Object]=[pdfLine("光学实验结果 Optical measurements","Title"),
            pdfLine("条件 25 mg ± 0.5 °C · αβ · μm · m²/g"),["image":1],pdfLine("图 1  均值","Small"),
            ["image":2],pdfLine("图 2  比较","Small"),pdfLine("End of report")]
        let combined=dir.appendingPathComponent("图文.pdf")
        try writeProjectPDF(["paragraphs":figures,"images":[image,image],"notes":["Note A"]],to:combined)
        let pages=try paperPages(combined)
        expect(pages.count==1 && ["光学实验结果","25 mg","±","°C","αβ","μm","m²/g","图 1","图 2","End of report","Note A"].allSatisfy{pages[0].contains($0)},"图文同页与中英文单位回读")
        let multi=dir.appendingPathComponent("长报告.pdf")
        let lines=(0..<220).map{pdfLine("Row_"+String(format:"%03d",$0)+" End")}
        try writeProjectPDF(["paragraphs":lines+figures,"images":[image,image]],to:multi)
        let longText=try paperPages(multi).joined(separator:"\n")
        expect((0..<220).allSatisfy{longText.components(separatedBy:"Row_"+String(format:"%03d",$0)+" End").count==2},"长报告分页无漏行或重复")
        let retained=try Data(contentsOf:combined)
        do {
            try writeProjectPDF(["paragraphs":[["image":1]],"images":[["data":"broken"]]],to:combined)
            failures.append("损坏图片未中止 PDF 导出")
        } catch {}
        let stillThere=try Data(contentsOf:combined)
        expect(stillThere==retained,"导出失败覆盖原 PDF")
        let package=dir.appendingPathComponent("package")
        let ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        let sheet=package.appendingPathComponent("xl/worksheets/sheet1.xml")
        try write("""
            <x:worksheet xmlns:x="\(ns)"><x:sheetData>
              <x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>Value</x:t></x:is></x:c></x:row>
              <x:row r="2"><x:c r="A2" t="s"><x:v>1</x:v></x:c><x:c r="C2"><x:v>2.50</x:v></x:c></x:row>
              <x:row r="3"><x:c r="A3" t="s"><x:v>2</x:v></x:c><x:c r="C3"><x:v>-3.1E-5</x:v></x:c></x:row>
            </x:sheetData></x:worksheet>
            """,sheet)
        try write("""
            <x:sst xmlns:x="\(ns)"><x:si><x:t>Group</x:t></x:si>
              <x:si><x:r><x:t>组</x:t></x:r><x:r><x:t>A</x:t></x:r><x:rPh sb="0" eb="1"><x:t>zǔ</x:t></x:rPh></x:si>
              <x:si><x:t>B&#10;sample</x:t></x:si>
            </x:sst>
            """,package.appendingPathComponent("xl/sharedStrings.xml"))
        let officeRels="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        try write("""
            <workbook xmlns="\(ns)" xmlns:r="\(officeRels)"><sheets>
              <sheet name="First" sheetId="2" r:id="r2"/>
              <sheet name="Chart" sheetId="3" r:id="r3"/>
              <sheet name="Second" sheetId="1" r:id="r1"/>
            </sheets></workbook>
            """,package.appendingPathComponent("xl/workbook.xml"))
        try write("""
            <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
              <Relationship Id="r1" Type="\(officeRels)/worksheet" Target="worksheets/sheet1.xml"/>
              <Relationship Id="r2" Type="\(officeRels)/worksheet" Target="/xl/worksheets/values.xml"/>
              <Relationship Id="r3" Type="\(officeRels)/chartsheet" Target="chartsheets/sheet1.xml"/>
            </Relationships>
            """,package.appendingPathComponent("xl/_rels/workbook.xml.rels"))
        try write("""
            <worksheet xmlns="\(ns)"><sheetData>
              <row r="1"><c r="A1" t="inlineStr"><is><t>Observation</t></is></c></row>
              <row><c><v>42</v></c><c/><c><v>3</v></c><c r="Z2"><v>1</v></c><c><v>5</v></c></row>
            </sheetData></worksheet>
            """,package.appendingPathComponent("xl/worksheets/values.xml"))
        let input=dir.appendingPathComponent("输入")
        try fm.createDirectory(at:input,withIntermediateDirectories:true)
        let xlsx=input.appendingPathComponent("对照.xlsx")
        try command("/usr/bin/zip",["-qr",xlsx.path,"xl"],in:package)
        let sheetText=try workspaceText(xlsx)
        expect(sheetText.hasPrefix("xl/worksheets/values.xml") && sheetText.contains("A2=42") && sheetText.contains("xl/worksheets/sheet1.xml"),"XLSX 工作表顺序与自定义文件名")
        expect(sheetText.contains("A2=42\tC2=3\tZ2=1\tAA2=5"),"XLSX 未指定坐标的空单元格与跨 Z 列")
        expect(sheetText.contains("A1=Group\tC1=Value") && sheetText.contains("A2=组A\tC2=2.50"),"带命名空间的 XLSX、共享字符串和稀疏列")
        expect(sheetText.contains("A3=B sample\tC3=-3.1E-5"),"XLSX 单元格内换行")
        let broken=dir.appendingPathComponent("关系缺失.xlsx")
        let rels=package.appendingPathComponent("xl/_rels/workbook.xml.rels")
        let badRels=try String(contentsOf:rels,encoding:.utf8).replacingOccurrences(of:"Id=\"r2\"",with:"Id=\"missing\"")
        try write(badRels,rels)
        try command("/usr/bin/zip",["-qr",broken.path,"xl"],in:package)
        do{_ = try workspaceText(broken);failures.append("XLSX 不可静默遗漏工作表")}catch{}
        let tsv=input.appendingPathComponent("实验/空列.tsv")
        try write("\tX\tY\n\t1\t2\n\t3\t4\n",tsv)
        try write("",input.appendingPathComponent("空白.txt"))
        try write("不导入",input.appendingPathComponent(".隐藏.txt"))
        try fm.createSymbolicLink(at:input.appendingPathComponent("别名.tsv"),withDestinationURL:tsv)
        let imported=StationDataImport.read([input])
        let entries=imported["entries"] ?? []
        expect(entries.count==2 && imported["skipped"]?.count==1,"论文工作站导入数量与跳过提示")
        expect(entries.contains { $0["name"]=="输入/实验/空列.tsv" && $0["text"]?.hasPrefix("\tX\tY")==true },"导入保留首列空值")
        print("已测试 PPTX、DOCX、PDF、多工作表 XLSX 与论文数据文件夹。")

        let source=dir.appendingPathComponent("课题")
        let original=source.appendingPathComponent("实验记录/测试.txt")
        try write("first",original)
        let zip=dir.appendingPathComponent("资料.zip")
        try command("/usr/bin/zip",["-qr",zip.path,"课题"],in:dir)
        let session=ImportSession()
        try session.scan([source,zip,source])
        expect(session.files.count==2,"文件夹和 ZIP 去重")
        expect(session.rows.contains { $0["path"]=="课题/实验记录/测试.txt" },"项目相对路径")
        let staged=dir.appendingPathComponent("进度")
        try session.retain(at:staged)
        let resumed=try ImportSession(restoring:staged)
        let fileURLs=try session.files.keys.map { try resumed.check($0) }
        expect(fileURLs.count==2 && fileURLs.contains(where:{$0.path.hasPrefix(staged.path+"/")}),"暂停及恢复 ZIP 内原件")
        try write("modified",original)
        expect(session.files.keys.filter{(try? resumed.check($0))==nil}.count==1,"恢复时检测原件变化")
        resumed.discard()

        let ref=UUID().uuidString+".pdf",word=UUID().uuidString+".docx"
        let data=dir.appendingPathComponent("原件")
        try fm.createDirectory(at:data.appendingPathComponent("References"),withIntermediateDirectories:true)
        try fm.copyItem(at:pdf,to:data.appendingPathComponent("References/"+ref))
        try fm.copyItem(at:docx,to:data.appendingPathComponent("References/"+word))
        try write("不要备份",data.appendingPathComponent("References/无关.txt"))
        let previous=UUID().uuidString+".pdf", template=UUID().uuidString+".pptx"
        try fm.copyItem(at:pdf,to:data.appendingPathComponent("References/"+previous))
        try fm.createDirectory(at:data.appendingPathComponent("DeckTemplates"),withIntermediateDirectories:true)
        try fm.copyItem(at:deck,to:data.appendingPathComponent("DeckTemplates/"+template))
        let report:Object=["deckTemplate":["file":""],"deckVersions":[["template":["file":template]]]]
        let reading:Object=["file":ref,"readingReport":["sourceFile":previous]]
        let target:Object=["drafts":[["wordFile":word,"sourceFile":""]],"corpus":[["file":ref],["file":""]]]
        let system:Object=["references":[reading,["file":""] as Object],"experiments":[["results":[["file":""]]]],
            "paperTargets":[target],"importedPapers":[["file":""]]]
        let project:Object=["systems":[system],"reports":[report]]
        let state:Object=["version":5,"projects":[project]]
        let archive=try WorkspaceBackup.write(state:state,source:data,destination:dir)
        let second=try WorkspaceBackup.write(state:state,source:data,destination:dir)
        expect(archive != second && fm.fileExists(atPath:archive.path),"同日备份保留旧版本")
        let unpacked=dir.appendingPathComponent("解包")
        try command("/usr/bin/ditto",["-x","-k",archive.path,unpacked.path],in:dir)
        let archivedFiles=try fm.contentsOfDirectory(atPath:unpacked.appendingPathComponent("References").path)
        expect(Set(archivedFiles)==Set([ref,word,previous]),"备份附件白名单")
        let templateOut=unpacked.appendingPathComponent("DeckTemplates/"+template)
        expect(fm.contentsEqual(atPath:templateOut.path,andPath:deck.path),"历史汇报模板回读")
        let linked=UUID().uuidString+".pdf"
        try fm.createSymbolicLink(at:data.appendingPathComponent("References/"+linked),withDestinationURL:pdf)
        let entriesBefore=try fm.contentsOfDirectory(atPath:dir.path).sorted()
        for file in ["missing.pdf",linked,"../成果.pdf"] {
            let invalid:Object=["projects":[["systems":[["references":[["file":file]]]]]]]
            do {
                _=try WorkspaceBackup.write(state:invalid,source:data,destination:dir)
                failures.append("备份未拒绝无效附件 "+file)
            } catch {}
        }
        let entriesAfter=try fm.contentsOfDirectory(atPath:dir.path).sorted()
        expect(entriesBefore==entriesAfter,"备份失败残留误导性文件")
        let restored=try JSONSerialization.jsonObject(with:Data(contentsOf:unpacked.appendingPathComponent("trial.json"))) as? NSDictionary
        expect(restored==state as NSDictionary,"备份工作区一致")
        print("已测试文件夹、ZIP、暂停恢复、原件变更与重复备份。")
        if !failures.isEmpty { throw ServiceIssue.message(failures.joined(separator:"、")) }
        print("原生导入、导出和备份回读通过。")
    }
}
