// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
import Cocoa
import Quartz
import PDFKit
import UniformTypeIdentifiers

final class ManuscriptPreview:NSObject,NSWindowDelegate {
    let window:NSWindow,preview:QLPreviewView,feedback=NSTextField(),status=NSTextField(labelWithString:"")
    let apply=NSButton(title:"按意见修改全文",target:nil,action:nil)
    let stop=NSButton(title:"停止本次任务",target:nil,action:nil)
    var cancel:(([String:String])->Void)?
    var context=[String:String](),submit:(([String:String])->Void)?,onClose:(()->Void)?
    override init(){
        let rect=NSRect(x:0,y:0,width:880,height:720)
        window=NSWindow(contentRect:rect,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        preview=QLPreviewView(frame:rect,style:.normal)
        super.init()
        window.delegate=self;window.isReleasedWhenClosed=false;window.minSize=NSSize(width:580,height:420);window.center()
        apply.target=self;apply.action=#selector(revise)
        feedback.placeholderString="例如：压缩引言，统一术语；将图 1 的宽度改为 8 厘米";feedback.target=self;feedback.action=#selector(revise)
        stop.target=self;stop.action=#selector(stopTask);stop.isHidden=true
        let bar=NSStackView(views:[feedback,apply,stop]);bar.orientation = .horizontal
        let stack=NSStackView(views:[preview,bar,status]);stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=8
        let parent=NSView();window.contentView=parent;parent.addSubview(stack);stack.translatesAutoresizingMaskIntoConstraints=false
        NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo:parent.leadingAnchor,constant:12),stack.trailingAnchor.constraint(equalTo:parent.trailingAnchor,constant:-12),stack.topAnchor.constraint(equalTo:parent.topAnchor,constant:10),stack.bottomAnchor.constraint(equalTo:parent.bottomAnchor,constant:-10),preview.widthAnchor.constraint(equalTo:stack.widthAnchor),bar.widthAnchor.constraint(equalTo:stack.widthAnchor)])
        preview.setContentHuggingPriority(.defaultLow,for:.vertical);feedback.setContentHuggingPriority(.defaultLow,for:.horizontal)
        status.lineBreakMode = .byTruncatingTail;status.font = .systemFont(ofSize:12);status.textColor = .secondaryLabelColor
    }
    func show(_ file:URL,_ title:String,_ data:[String:String]){
        let changed=context["draft"] != data["draft"]
        context=data;window.title=title
        if changed{feedback.stringValue=""}
        preview.previewItem=file as NSURL;preview.refreshPreviewItem();preview.autostarts=true
        setStatus("可逐页查看 Word，输入修改意见后将生成新版本。",busy:false)
        window.makeKeyAndOrderFront(nil)
    }
    @objc func stopTask(){cancel?(context)}
    func setStatus(_ message:String,busy:Bool,canStop:Bool=false){stop.isHidden = !canStop;status.stringValue=message;status.toolTip=message;apply.isEnabled = !busy;feedback.isEnabled = !busy}
    @objc func revise(){let value=feedback.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !value.isEmpty,apply.isEnabled else{return}
        setStatus("正在修改全文…",busy:true);var args=context;args["feedback"]=value;submit?(args)
    }
    func windowWillClose(_ n:Notification){preview.previewItem=nil;onClose?()}
}
extension Workspace {
    func wordURL(_ name:String)throws->URL{
        guard name.lowercased().hasSuffix(".docx") else{throw ServiceIssue.message("请选择 .docx 格式的 Word 手稿。")}
        return try referenceURL(name,in:referenceFolder)
    }
    func linkedWord(_ id:String)->URL?{
        guard UUID(uuidString:id) != nil,let data=try? Data(contentsOf:dataFolder.appendingPathComponent("WordLinks").appendingPathComponent(id)) else{return nil}
        var stale=false
        guard let url=try? URL(resolvingBookmarkData:data,options:[.withoutUI,.withoutMounting],relativeTo:nil,bookmarkDataIsStale:&stale),url.pathExtension.lowercased()=="docx",FileManager.default.isReadableFile(atPath:url.path) else{return nil}
        return url
    }
    func wordRPC(_ op:String,_ msg:[String:Any])throws{
        let file=msg["file"] as? String ?? ""
        let title=msg["name"] as? String ?? "手稿"
        if op=="wordPreviewStatus" {if wordViewer?.context["draft"]==msg["draft"] as? String{wordViewer?.setStatus(msg["text"] as? String ?? "",busy:msg["busy"] as? Bool ?? false,canStop:msg["canStop"] as? Bool ?? false)};return}
        let link=msg["link"] as? String ?? ""
        if op=="wordPreview" {
            let url=try wordURL(file),source=linkedWord(link) ?? url
            guard FileManager.default.fileExists(atPath:source.path),let context=msg["context"] as? [String:String] else{throw ServiceIssue.message("无法预览这个稿件文件。")}
            if wordViewer==nil{wordViewer=ManuscriptPreview();wordViewer?.submit={[weak self] data in self?.emit("wordRevisionRequest",data)};wordViewer?.cancel={[weak self] data in self?.emit("wordCancelRequest",data)};wordViewer?.onClose={[weak self] in self?.wordViewer=nil}}
            wordViewer?.show(source,title,context)
            if let status=msg["revisionStatus"] as? String,!status.isEmpty {wordViewer?.setStatus(status,busy:false)}
            return
        }
        if op=="wordOpen" {
            let url=try wordURL(file),source=linkedWord(link) ?? url
            if let word=NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.microsoft.Word"){NSWorkspace.shared.open([source],withApplicationAt:word,configuration:NSWorkspace.OpenConfiguration(),completionHandler:{_,error in if let error{self.emit("error",error.localizedDescription)}})}
            else if !NSWorkspace.shared.open(source){throw ServiceIssue.message("无法打开 Word 文件。")};return
        }
        if op=="wordExport" {
            let url=try wordURL(file),source=linkedWord(link) ?? url
            DispatchQueue.main.async {
                guard self.window.attachedSheet == nil else {
                    self.emit("error", "请先完成当前的文件选择。")
                    return
                }
                let panel = NSSavePanel()
                panel.allowedContentTypes = [UTType(filenameExtension: "docx")!]
                panel.nameFieldStringValue = title + ".docx"
                panel.beginSheetModal(for: self.window) { response in
                    guard response == .OK, let dest = panel.url,
                          source.standardizedFileURL != dest.standardizedFileURL else { return }
                    DispatchQueue.global(qos: .userInitiated).async {
                        do { try Data(contentsOf: source).write(to: dest, options: .atomic) }
                        catch { DispatchQueue.main.async { self.emit("error", error.localizedDescription) } }
                    }
                }
            }
            return
        }
        if op=="wordLink" {
            let id = msg["requestID"] as? String ?? ""
            // Let WebKit finish dispatching the script message before presenting AppKit UI.
            DispatchQueue.main.async {
                guard self.window.attachedSheet == nil else {
                    self.emit("batchRPC", ["requestID": id, "error": "请先完成当前的文件选择。"])
                    return
                }
                let panel = NSOpenPanel()
                panel.title = "导入 Word 手稿"
                panel.prompt = "导入"
                panel.allowedContentTypes = [UTType(filenameExtension: "docx")!]
                panel.beginSheetModal(for: self.window) { response in
                    guard response == .OK, let url = panel.url else {
                        self.emit("batchRPC", ["requestID": id, "value": NSNull()] as [String: Any])
                        return
                    }
                    self.processWordRPC(op, msg, selection: url)
                }
            }
            return
        }
        processWordRPC(op, msg)
    }

    private func processWordRPC(_ op: String, _ msg: [String: Any], selection: URL? = nil) {
        let file = msg["file"] as? String ?? ""
        let id = msg["requestID"] as? String ?? ""
        let link = msg["link"] as? String ?? ""
        DispatchQueue.global(qos:.userInitiated).async {
            var newFile:URL?,bookmark:URL?
            do {
                let fm=FileManager.default
                try fm.createDirectory(at:self.referenceFolder,withIntermediateDirectories:true)
                var result=[String:Any]()
                if op=="wordSample" {
                    let url=try self.referenceURL(file,in:self.referenceFolder)
                    if let doc=PDFDocument(url:url),doc.pageCount>0 {
                        var fonts=[String:Int](),sizes=[Int:Int](),words=0
                        for n in 0..<doc.pageCount {
                            guard let page=doc.page(at:n) else{continue}
                            words+=(page.string ?? "").split(whereSeparator:{$0.isWhitespace}).count
                            if n<4,let s=page.attributedString{s.enumerateAttribute(.font,in:NSRange(location:0,length:s.length)){value,range,_ in if let font=value as? NSFont{fonts[font.familyName ?? font.fontName,default:0]+=range.length;sizes[Int(font.pointSize.rounded()),default:0]+=range.length}}}
                        }
                        result=["pages":doc.pageCount,"spaceDelimitedWords":words,"dominantFont":fonts.max{$0.value<$1.value}?.key ?? "","bodyPt":sizes.max{$0.value<$1.value}?.key ?? 0]
                    }
                } else {
                    var source:URL
                    if op=="wordLink",let chosen=selection {
                        let name=UUID().uuidString+".docx",dest=try self.wordURL(name)
                        try fm.copyItem(at:chosen,to:dest);newFile=dest;source=dest
                        let key=UUID().uuidString,folder=self.dataFolder.appendingPathComponent("WordLinks")
                        try fm.createDirectory(at:folder,withIntermediateDirectories:true);let b=folder.appendingPathComponent(key)
                        try chosen.bookmarkData(options:[],includingResourceValuesForKeys:nil,relativeTo:nil).write(to:b,options:.atomic);bookmark=b
                        result=["file":name,"name":chosen.lastPathComponent,"link":key]
                    }else if op=="wordCreate" {
                        source=try self.wordURL(UUID().uuidString+".docx");newFile=source
                        try writeResearchWord(msg["document"] as? [String:Any] ?? [:],to:source);result["file"]=source.lastPathComponent
                    }else{let snapshot=try self.wordURL(file);let live=self.linkedWord(link);source=live ?? snapshot;result["offline"] = !link.isEmpty && live==nil}
                    // Use one immutable copy for inspection and patching even if Word saves concurrently.
                    let temp=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString+".docx");try fm.copyItem(at:source,to:temp);defer{try? fm.removeItem(at:temp)}
                    let digest=try wordDigest(temp),doc=try WordPackage(temp)
                    if ["wordApply","wordAssess","wordApplyApproved"].contains(op) {
                        guard msg["digest"] as? String==digest else{throw ServiceIssue.message("这份稿件已在 Word 中更改，请按最新文件重新优化。")}
                        let change=msg["change"] as? [String:Any] ?? [:]
                        let edits=change["edits"] as? [[String:Any]] ?? []
                        if op=="wordAssess" {
                            result["paragraphs"]=try doc.assess(edits)
                        } else {
                            var confirmed:String?,chart:[String:Any]?
                            if op=="wordApplyApproved" {
                                let figures=change["figures"] as? [[String:Any]] ?? []
                                let approval=msg["approval"] as? [String:Any] ?? [:]
                                guard Set(change.keys).isSubset(of:["edits","figures"]) else{throw ServiceIssue.message("请逐条确认稿件修改。")}
                                switch approval["kind"] as? String {
                                case "paragraph":
                                    let rows=try doc.assess(edits)
                                    guard figures.isEmpty,rows.count==1,let row=rows.first,
                                          let id=row["id"] as? String,id==approval["id"] as? String,
                                          row["before"] as? String==approval["before"] as? String
                                    else{throw ServiceIssue.message("确认项已失效，请以当前版本重新生成建议。")}
                                    confirmed=id
                                case "resize":
                                    guard edits.isEmpty,figures.count==1,let item=figures.first,
                                          let id=item["id"] as? String,id==approval["id"] as? String,
                                          doc.figures.contains(where:{$0["id"] as? String==id && $0["widthCM"] as? Double==approval["before"] as? Double})
                                    else{throw ServiceIssue.message("原图已变化，请重新生成建议。")}
                                case "chart":
                                    guard edits.isEmpty,figures.isEmpty,let value=approval["chart"] as? [String:Any],
                                          let id=value["after"] as? String,
                                          let row=doc.rows.first(where:{$0["id"] as? String==id}),
                                          let runs=row["runs"] as? [[String:String]],
                                          runs.map({$0["text"] ?? $0["fixed"] ?? ""}).joined()==approval["before"] as? String
                                    else{throw ServiceIssue.message("插图位置已变化，请重新生成建议。")}
                                    chart=value
                                default: throw ServiceIssue.message("缺少逐条确认记录。")
                                }
                            }
                            let dest=try self.wordURL(UUID().uuidString+".docx");newFile=dest
                            try doc.save(change,to:dest,confirmedParagraph:confirmed,chart:chart)
                            guard try wordDigest(source)==digest else{throw ServiceIssue.message("Word 刚保存了新内容，请重新优化最新稿。")}
                            result["protectedEdits"]=doc.protectedEdits
                            result["file"]=dest.lastPathComponent
                            result["digest"]=try wordDigest(dest)
                            result["rows"]=try WordPackage(dest).rows
                        }
                    }else{result["digest"]=digest;result["rows"]=doc.rows;result["figures"]=doc.figures}
                }
                DispatchQueue.main.async{self.emit("batchRPC",["requestID":id,"value":result] as [String:Any])}
            }catch{
                if let u=newFile{try? FileManager.default.removeItem(at:u)};if let u=bookmark{try? FileManager.default.removeItem(at:u)}
                DispatchQueue.main.async{self.emit("batchRPC",["requestID":id,"error":error.localizedDescription])}
            }
        }
    }
}
