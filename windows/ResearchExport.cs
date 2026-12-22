// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Xml.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class WordDocument {
        internal static byte[] Thesis(Map args) {
            string encoded=S(args,"templateDocument");
            if(encoded.Length==0)return Create(args);
            if(encoded.Length>32*1024*1024)throw new InvalidDataException("论文模板过大。");
            var pkg=new OfficePackage(Convert.FromBase64String(encoded));
            if(pkg.Parts.Keys.Any(s=>s.EndsWith("vbaProject.bin",StringComparison.OrdinalIgnoreCase)))throw new InvalidDataException("请移除模板中的宏。");
            var doc=pkg.Xml(Doc);var body=doc.Root.Element(W+"body");
            if(body==null)throw new InvalidDataException("Word 模板缺少正文。");
            var section=body.Elements(W+"sectPr").LastOrDefault();
            body.RemoveNodes();
            foreach(var row in Workspace.Rows(args,"paragraphs")) {
                var p=Paragraph("",S(row,"style"));
                foreach(var run in Workspace.Rows(row,"runs"))p.Add(TextRun(S(run,"text"),Equals(Workspace.Get(run,"sup"),true)));
                body.Add(p);
            }
            if(!body.HasElements)throw new InvalidDataException("没有可写入的段落。");
            if(section!=null)body.Add(section);
            pkg.Put(Doc,doc);return pkg.Save();
        }
    }
    internal sealed partial class Workspace {
        internal async Task Template(Map m) {
            var id=Str(m,"requestID");bool deck=Str(m,"op")=="pickDeckTemplate";
            string path=Pick(deck?"导入汇报模板":"选择论文模板",deck?"pptx":"docx txt md",false).FirstOrDefault();
            if(path==null){Reply(id,new{cancelled=true});return;}
            var result=await Task.Run<object>(()=>{
                string name=Path.GetFileName(path);
                if(deck){
                    var bytes=OfficePackage.FileContents(path);
                    new ReportDeck(bytes);
                    string file=Guid.NewGuid()+".pptx";
                    Atomic(Attachment("DeckTemplates",file),bytes);
                    return new{name,file};
                }
                bool isDoc=String.Equals(Path.GetExtension(path),".docx",StringComparison.OrdinalIgnoreCase);
                var data=isDoc?OfficePackage.FileContents(path,20):new byte[0];
                string text=isDoc?String.Join("\n",new WordDocument(data).Rows.Select(WordDocument.Text)):DocumentText.Plain(path);
                if(text.Length>40000)text=text.Substring(0,Char.IsHighSurrogate(text[39999])?39999:40000);
                return new{name,text,document=Convert.ToBase64String(data)};
            });
            Reply(id,result);
        }
        internal byte[] ResearchFile(Map args) {
            var kind=Str(args,"format");
            if(kind=="docx")return WordDocument.Thesis(args);
            if(kind=="pptx") {
                string file=Str(args,"templateFile");
                var path=file==""?Path.Combine(Program.Root,"ReportBase.pptx"):Attachment("DeckTemplates",file);
                return new ReportDeck(OfficePackage.FileContents(path)).Build(args);
            }
            if(kind=="html"&&Str(args,"html").Length>0)return new UTF8Encoding(false).GetBytes(Str(args,"html"));
            throw new InvalidDataException("导出格式或内容无效。");
        }
        internal async Task ExportResearch(Map args) {
            bool preview=Str(args,"op")=="previewReport";string ext=Str(args,"format");
            if(!new[]{"pptx","docx","pdf","html"}.Contains(ext)||preview&&ext!="pptx")throw new InvalidDataException("请检查导出格式。");
            string path=preview?Path.Combine(root,"Previews","汇报预览-"+Guid.NewGuid().ToString()+".pptx"):ChooseSave(ext,Str(args,"name"));
            if(path==null)return;
            if(preview){
                Directory.CreateDirectory(Path.GetDirectoryName(path));Bundle.NoLink(Path.GetDirectoryName(path));
                foreach(string old in Directory.EnumerateFiles(Path.GetDirectoryName(path),"汇报预览-*.pptx")) {
                    try {if(File.GetLastWriteTimeUtc(old)<DateTime.UtcNow.AddDays(-3)&&ImportSession.ValidID(Path.GetFileNameWithoutExtension(old).Substring(5)))File.Delete(old);}
                    catch(IOException){}catch(UnauthorizedAccessException){}
                }
            }
            var contents=ext=="pdf"?await new PdfPrinter().Render(window,args):await Task.Run(()=>ResearchFile(args));
            await Task.Run(()=>Atomic(path,contents));
            if(preview)Open(path);else emit("providerNotice","已导出到 "+path);
        }
    }
    internal sealed class PdfPrinter {
        readonly TaskCompletionSource<bool> ready=new TaskCompletionSource<bool>();
        public void Finished(object sender,EventArgs args){ready.TrySetResult((bool)((dynamic)args).IsSuccess);}
        static string Esc(string text){return WebUtility.HtmlEncode(text);}
        internal static string Html(Map args) {
            var images=Workspace.Rows(args,"images").ToArray();
            var notes=Workspace.Items(Workspace.Get(args,"notes")).OfType<string>().ToArray();
            var html=new StringBuilder("<!doctype html><html lang=\"zh\"><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\"><title>");
            html.Append(Esc(Workspace.Str(args,"name"))).Append("</title><style>"+
                "@page{size:A4;margin:19mm 20mm 21mm}body{margin:0;font:11pt/1.65 'Microsoft YaHei',sans-serif;color:#222e39;overflow-wrap:anywhere}"+
                "p,h1,h2,h3,li{white-space:pre-wrap;margin:0 0 8pt}h1,h2,h3{break-after:avoid;color:#163e38;line-height:1.4}h1{font-size:20pt;margin-bottom:18pt}"+
                "h2{font-size:15pt;border-bottom:1px solid #a0b8b2;padding-bottom:5pt;margin:16pt 0 10pt}h3{font-size:13pt}p{orphans:2;widows:2}"+
                ".Small,li{font-size:9pt;color:#40555e}.Authors,.Small{text-align:center}img{display:block;max-width:100%;max-height:200mm;margin:12pt auto;break-after:avoid}sup{font-size:8pt}"+
                "</style></head><body>");
            int count=0;
            foreach(var para in Workspace.Rows(args,"paragraphs")) {
                count++;
                int img=Convert.ToInt32(Workspace.Get(para,"image"));
                if(img!=0) {
                    if(img<1||img>images.Length)throw new InvalidDataException("导出图片编号无效。");
                    string png=Workspace.Str(images[img-1],"data");
                    if(png.Length>16000000||!png.StartsWith("iVBORw0KGgo")||Convert.FromBase64String(png).Length<28)throw new InvalidDataException("请选择有效的 PNG 图片。");
                    html.Append("<img alt=\"实验图\" src=\"data:image/png;base64,").Append(png).Append("\">");continue;
                }
                string style=Workspace.Str(para,"style");
                string tag=style=="Title"?"h1":style=="Heading1"?"h2":style=="Heading2"?"h3":"p";
                html.Append("<").Append(tag).Append(" class=\"").Append(Esc(style)).Append("\">");
                foreach(var run in Workspace.Rows(para,"runs")) {
                    int note=Convert.ToInt32(Workspace.Get(run,"footnote"));
                    if(note>notes.Length||note<0)throw new InvalidDataException("脚注与正文不匹配。");
                    string text=Esc(Workspace.Str(run,"text"));
                    html.Append(note>0?"<sup>["+note+"]</sup>":Equals(Workspace.Get(run,"sup"),true)?"<sup>"+text+"</sup>":text);
                }
                html.Append("</").Append(tag).Append(">");
            }
            if(count==0)throw new InvalidDataException("请选择需要导出的内容。");
            if(notes.Length!=0)html.Append("<h2>注释</h2><ol>").Append(String.Concat(notes.Select(n=>"<li>"+Esc(n)+"</li>"))).Append("</ol>");
            return html.Append("</body></html>").ToString();
        }
        internal async Task<byte[]> Render(Form owner,Map args) {
            var folder=Directory.CreateDirectory(Path.Combine(Program.Data,"Print-"+Guid.NewGuid().ToString("N"))).FullName;
            var src=Path.Combine(folder,"research.html");var dst=Path.Combine(folder,"output.pdf");
            try{
                await Task.Run(()=>File.WriteAllText(src,Html(args),new UTF8Encoding(false)));
                using(var control=WebViewBindings.Create(Path.Combine(Program.Data,"Browser"))) {
                    control.Width=800;control.Height=1040;control.Left=-1000;control.Top=0;owner.Controls.Add(control);control.SendToBack();
                    dynamic browser=control;
                    await (Task)browser.EnsureCoreWebView2Async(null);
                    dynamic core=browser.CoreWebView2;
                    core.Settings.AreHostObjectsAllowed=false;core.Settings.IsWebMessageEnabled=false;core.Settings.IsScriptEnabled=false;
                    WorkspaceWindow.Hook((object)core,"NavigationCompleted",this,"Finished");
                    core.Navigate(new Uri(src).AbsoluteUri);
                    if(await Task.WhenAny(ready.Task,Task.Delay(30000))!=ready.Task||!await ready.Task)throw new IOException("无法生成打印页面。");
                    await Task.Yield();
                    dynamic settings=core.Environment.CreatePrintSettings();
                    settings.ShouldPrintBackgrounds=true;settings.ShouldPrintHeaderAndFooter=false;
                    settings.PageWidth=210.0/25.4;settings.PageHeight=297.0/25.4;
                    settings.MarginBottom=0.0;settings.MarginTop=0.0;settings.MarginLeft=0.0;settings.MarginRight=0.0;
                    var job=(Task<bool>)core.PrintToPdfAsync(dst,settings);
                    if(await Task.WhenAny(job,Task.Delay(90000))!=job||!await job)throw new IOException("打印 PDF 失败，请检查保存位置并重试。");
                    return OfficePackage.FileContents(dst,256);
                }
            }finally{
                try{if(File.Exists(src))File.Delete(src);if(File.Exists(dst))File.Delete(dst);Directory.Delete(folder);}catch(IOException){}catch(UnauthorizedAccessException){}
            }
        }
    }
}
