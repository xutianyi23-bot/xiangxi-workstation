import Foundation

@main struct WordPackageRoundTrip {
    static func main() throws {
        let fm=FileManager.default,dir=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let document=dir.appendingPathComponent("word/document.xml")
        try fm.createDirectory(at:document.deletingLastPathComponent(),withIntermediateDirectories:true)
        defer{try? fm.removeItem(at:dir)}
        let fixture="""
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>The measured mass was 25 </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>mg</w:t></w:r></w:p>
        <w:p><w:r><w:t>We</w:t></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:t>sealed the vial.</w:t></w:r></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Sample</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>25 mg</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        <w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PRIVATE FIELD</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>[1]</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
        </w:body></w:document>
        """
        try Data(fixture.utf8).write(to:document)
        let src=dir.appendingPathComponent("fixture.docx"),out=dir.appendingPathComponent("revision.docx")
        let zip=Process();zip.executableURL=URL(fileURLWithPath:"/usr/bin/zip");zip.arguments=["-q",src.path,"word/document.xml"]
        zip.currentDirectoryURL=dir;try zip.run();zip.waitUntilExit();precondition(zip.terminationStatus==0)
        func text(_ row:[String:Any])->String {
            (row["runs"] as! [[String:String]]).map{$0["text"] ?? $0["fixed"]!}.joined()
        }
        let pkg=try WordPackage(src)
        let original=["The measured mass was 25 mg","We sealed the vial.","Sample","25 mg","[1]"]
        precondition(pkg.rows.map(text)==original)
        let table=pkg.rows[2]["runs"] as! [[String:String]]
        precondition(table==[["fixed":"Sample"]])
        try pkg.save(["edits":[["id":"p0.1","text":"g"],["id":"p1.2","text":"opened the vial."]]],to:out)
        let revised=try WordPackage(out)
        precondition(pkg.protectedEdits==1)
        precondition(revised.rows.map(text)==[original[0],"We opened the vial."]+Array(original.dropFirst(2)))
        let unchanged=try WordPackage(src)
        precondition(unchanged.rows.map(text)==original)
        print("Word 表格、跨样式单位、引文域、独立空格和原件保护通过。")
    }
}
