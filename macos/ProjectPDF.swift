import Cocoa
import CoreText
import ImageIO

func writeProjectPDF(_ msg:[String:Any],to url:URL)throws{
    let bytes=NSMutableData()
    var bounds=CGRect(x:0,y:0,width:595,height:842)
    guard let consumer=CGDataConsumer(data:bytes),let pdf=CGContext(consumer:consumer,mediaBox:&bounds,nil) else{throw ServiceIssue.message("无法创建 PDF。")}
    var closed=false
    defer {if !closed {pdf.closePDF()}}
    let text=NSMutableAttributedString(),area=CGRect(x:48,y:52,width:499,height:738)
    var page=0, open=false, top=area.maxY
    // Embed a named document font. The private system UI face is not a stable
    // PDF font name and some readers substitute it when re-importing a sample.
    func font(_ size:CGFloat,bold:Bool=false)->NSFont {
        NSFont(name:bold ? "HelveticaNeue-Bold":"HelveticaNeue",size:size)
            ?? NSFont(name:bold ? "Helvetica-Bold":"Helvetica",size:size)
            ?? NSFont.systemFont(ofSize:size,weight:bold ? .semibold:.regular)
    }
    func begin(){
        if open {pdf.endPDFPage()}
        page+=1
        pdf.beginPDFPage(nil)
        pdf.textMatrix = .identity
        top=area.maxY
        open=true
        let footer=NSAttributedString(string:String(page),attributes:[.font:font(9),.foregroundColor:NSColor.darkGray])
        let line=CTLineCreateWithAttributedString(footer)
        pdf.textPosition=CGPoint(x:area.midX-CGFloat(CTLineGetTypographicBounds(line,nil,nil,nil))/2,y:26)
        CTLineDraw(line,pdf)
    }
    func flush()throws{
        guard text.length>0 else{return}
        let setter=CTFramesetterCreateWithAttributedString(text)
        var offset=0
        while offset<text.length{
            if !open || top<=area.minY+12 {begin()}
            let rect=CGRect(x:area.minX,y:area.minY,width:area.width,height:top-area.minY)
            let frame=CTFramesetterCreateFrame(setter,CFRange(location:offset,length:0),CGPath(rect:rect,transform:nil),nil)
            let range=CTFrameGetVisibleStringRange(frame)
            guard range.length>0,let lines=CTFrameGetLines(frame) as? [CTLine],let last=lines.last else{
                if top<area.maxY {begin();continue}
                throw ServiceIssue.message("PDF 分页失败。")
            }
            pdf.saveGState()
            CTFrameDraw(frame,pdf)
            pdf.restoreGState()
            offset+=range.length
            if offset<text.length {begin();continue}
            var origin=CGPoint.zero,descent:CGFloat=0
            CTFrameGetLineOrigins(frame,CFRange(location:lines.count-1,length:1),&origin)
            _=CTLineGetTypographicBounds(last,nil,&descent,nil)
            top=rect.minY+origin.y-descent-12
        }
        text.mutableString.setString("")
    }
    func paragraph(_ row:[String:Any])->NSAttributedString {
        let style=row["style"] as? String ?? "",heading=style=="Title" || style.hasPrefix("Heading")
        let size:CGFloat=style=="Title" ? 22:heading ? 15:style=="Small" ? 10:11
        let normal=font(size,bold:heading)
        let layout=NSMutableParagraphStyle()
        layout.lineSpacing=3
        layout.paragraphSpacing=7
        let result=NSMutableAttributedString()
        for run in row["runs"] as? [[String:Any]] ?? [] {
            let note=run["footnote"] as? Int
            let raised=run["sup"] as? Bool==true || note != nil
            let content=note.map{"[\($0)]"} ?? (run["text"] as? String ?? "")
            result.append(NSAttributedString(string:content,attributes:[
                .font:raised ? font(size*0.77):normal,.baselineOffset:raised ? size*0.32:0,
                .paragraphStyle:layout,.foregroundColor:NSColor.black]))
        }
        result.append(NSAttributedString(string:"\n",attributes:[.font:normal,.paragraphStyle:layout]))
        return result
    }
    let images=msg["images"] as? [[String:Any]] ?? []
    let rows=msg["paragraphs"] as? [[String:Any]] ?? []
    for (index,row) in rows.enumerated(){
        guard row["image"] != nil else{text.append(paragraph(row));continue}
        guard let i=row["image"] as? Int,i>0,i<=images.count,let raw=images[i-1]["data"] as? String,
              let data=Data(base64Encoded:raw),let src=CGImageSourceCreateWithData(data as CFData,nil),
              let image=CGImageSourceCreateImageAtIndex(src,0,nil),image.width>0,image.height>0 else{
            throw ServiceIssue.message("图片无法读取，已停止导出 PDF。")
        }
        try flush()
        var captionHeight:CGFloat=0
        if index+1<rows.count,rows[index+1]["style"] as? String=="Small" {
            let setter=CTFramesetterCreateWithAttributedString(paragraph(rows[index+1]))
            let size=CTFramesetterSuggestFrameSizeWithConstraints(setter,CFRange(),nil,area.size,nil)
            captionHeight=min(ceil(size.height)+12,area.height/3)
        }
        let scale=min(area.width/CGFloat(image.width),(area.height-captionHeight)/CGFloat(image.height))
        let w=CGFloat(image.width)*scale,h=CGFloat(image.height)*scale
        if !open || top-h-captionHeight<area.minY {begin()}
        top-=h
        pdf.draw(image,in:CGRect(x:area.midX-w/2,y:top,width:w,height:h))
        top-=8
    }
    if let notes=msg["notes"] as? [String],!notes.isEmpty{
        text.append(NSAttributedString(string:"\n"+InterfaceLanguage.text("注释")+"\n",attributes:[.font:font(14,bold:true)]))
        for (i,note) in notes.enumerated(){
            text.append(NSAttributedString(string:"[\(i+1)] "+note+"\n",attributes:[.font:font(10)]))
        }
    }
    try flush()
    guard open else{throw ServiceIssue.message("没有可导出的内容。")}
    pdf.endPDFPage()
    pdf.closePDF()
    closed=true
    try (bytes as Data).write(to:url,options:.atomic)
}
