using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        static string Digest(byte[] bytes){using(var memory=new MemoryStream(bytes))return Bundle.Digest(memory);}
        string ChooseSave(string extension,string title) {
            string safe=String.Concat(title.Select(c=>Path.GetInvalidFileNameChars().Contains(c)?'_':c)).Trim().TrimEnd('.');
            if(safe.Length==0)safe=Program.Name;
            if(safe.EndsWith("."+extension,StringComparison.OrdinalIgnoreCase))safe=Path.GetFileNameWithoutExtension(safe);
            using(var dlg=new SaveFileDialog {Filter=extension.ToUpperInvariant()+"|*."+extension,DefaultExt=extension,
                    AddExtension=true,OverwritePrompt=true,FileName=safe.Substring(0,Math.Min(safe.Length,125))+"."+extension}) {
                if(dlg.ShowDialog(window)!=DialogResult.OK)return null;
                if(!String.Equals(Path.GetExtension(dlg.FileName),"."+extension,StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("请选择 ."+extension+" 扩展名。");
                return dlg.FileName;
            }
        }
        string ManuscriptPath(Map args,out bool offline) {
            string name=Str(args,"file"),link=Str(args,"link");Guid guid;offline=false;
            if(!name.EndsWith(".docx",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("稿件必须是 DOCX。");
            var archive=Attachment("References",name);
            if(link!="") {
                if(!Guid.TryParseExact(link,"D",out guid))throw new InvalidDataException("稿件链接无效。");
                var bookmark=Path.Combine(root,"WordLinks",guid.ToString()+".json");
                if(File.Exists(bookmark)) {
                    Bundle.NoLink(bookmark);
                    var rec=Json.Deserialize<Map>(File.ReadAllText(bookmark));
                    string src=Str(rec,"path");
                    if(Str(rec,"file")==name&&src.EndsWith(".docx",StringComparison.OrdinalIgnoreCase)&&File.Exists(src)) {
                        Bundle.NoLink(src);return src;
                    }
                }
                offline=true;
            }
            Bundle.NoLink(Path.GetDirectoryName(archive));Bundle.NoLink(archive);return archive;
        }
        internal Map ProcessWord(string op,Map m,string selected=null) {
            var result=new Map();
            if(op=="wordSample") {
                var pdf=Attachment("References",Str(m,"file"));
                if(pdf.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))DocumentText.Pdf(pdf,result);
                return result;
            }
            byte[] bytes;
            string source=null,link=null,created=null;
            if(op=="wordLink") {
                if(!Path.GetExtension(selected).Equals(".docx",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请选择 DOCX。");
                bytes=OfficePackage.FileContents(selected,128);
                result["name"]=Path.GetFileName(selected);
                link=Guid.NewGuid().ToString();result["link"]=link;
            }else if(op=="wordCreate")bytes=WordDocument.Create(Get(m,"document") as Map);
            else {
                bool offline;source=ManuscriptPath(m,out offline);
                result["offline"]=offline;
                bytes=OfficePackage.FileContents(source,128);
            }
            var digest=Digest(bytes);
            var doc=new WordDocument(bytes);
            if(op=="wordAssess"||op=="wordApply"||op=="wordApplyApproved") {
                if(Str(m,"digest")!=digest)throw new InvalidDataException("这份稿件已在 Word 中更改，请重新读取最新版本。");
                var changes=Get(m,"change") as Map;
                if(op=="wordAssess"){result["paragraphs"]=doc.Assess(changes);return result;}
                var approval=Get(m,"approval") as Map;
                if(op=="wordApplyApproved"&&approval==null)throw new InvalidDataException("缺少逐条确认记录。");
                bytes=doc.Apply(changes,op=="wordApplyApproved"?approval:null);
                result["protectedEdits"]=doc.ProtectedEdits;
                doc=new WordDocument(bytes);
                if(Bundle.FileHash(source)!=digest)throw new InvalidDataException("稿件刚刚发生更改，请重新读取。");
                digest=Digest(bytes);
            }
            if(op!="wordRead") {
                var name=Guid.NewGuid()+".docx";created=Attachment("References",name);
                Directory.CreateDirectory(Path.GetDirectoryName(created));Bundle.NoLink(Path.GetDirectoryName(created));
                Atomic(created,bytes);
                if(link!=null) {
                    try { Atomic(Path.Combine(root,"WordLinks",link+".json"),Encoding.UTF8.GetBytes(Json.Serialize(new {file=name,path=selected}))); }
                    catch {File.Delete(created);throw;}
                }
                result["file"]=name;
            }
            result["digest"]=digest;result["rows"]=doc.Rows;result["figures"]=doc.Figures;
            return result;
        }
        Form preview;
        Label previewStatus;
        Button previewCancel,previewSend;
        string previewDraft;
        void UpdatePreview(Map m) {
            if(preview==null||preview.IsDisposed||Str(m,"draft")!=previewDraft)return;
            bool busy=Equals(Get(m,"busy"),true);
            previewStatus.Text=Str(m,"text");
            previewCancel.Enabled=busy&&Equals(Get(m,"canStop"),true);
            previewSend.Enabled=!busy;
        }
        async Task PreviewWord(Map m) {
            var result=await Task.Run(()=>ProcessWord("wordRead",m));
            if(window.IsDisposed)return;
            if(preview!=null&&!preview.IsDisposed)preview.Close();
            var context=Get(m,"context") as Map??new Map();
            previewDraft=Str(context,"draft");
            preview=new Form{Text="稿件预览 · "+Str(m,"name"),StartPosition=FormStartPosition.CenterParent,Size=new Size(840,680),
                MinimumSize=new Size(540,380),Font=new Font("Microsoft YaHei UI",10),Icon=window.Icon};
            var content=new RichTextBox{Dock=DockStyle.Fill,BackColor=Color.White,ReadOnly=true,DetectUrls=false,Font=new Font("Microsoft YaHei",11),
                Text=String.Join("\r\n\r\n",Rows(result,"rows").Select(WordDocument.Text)),BorderStyle=BorderStyle.None};
            var panel=new Panel{Dock=DockStyle.Bottom,Height=147,Padding=new Padding(10)};
            var feedback=new TextBox{Multiline=true,Dock=DockStyle.Fill,ScrollBars=ScrollBars.Vertical,MaxLength=16000};
            var buttons=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=40,FlowDirection=FlowDirection.RightToLeft};
            previewSend=new Button{Text="提交修改意见",Width=150,Height=34};
            previewCancel=new Button{Text="停止",Width=96,Height=34,Enabled=false};
            var open=new Button{Text="用 Word 打开",Width=134,Height=34};
            previewStatus=new Label{Dock=DockStyle.Top,Height=29,Text="正文预览。请在下方输入修改意见，完整排版可用 Word 查看。"};
            previewSend.Click+=(s,e)=>{
                if(String.IsNullOrWhiteSpace(feedback.Text)){previewStatus.Text="请先输入修改意见。";return;}
                var payload=new Map(context);payload["feedback"]=feedback.Text.Trim();
                emit("wordRevisionRequest",payload);window.Activate();
            };
            previewCancel.Click+=(s,e)=>emit("wordCancelRequest",context);
            open.Click+=(s,e)=>{try{bool offline;Open(ManuscriptPath(m,out offline));}catch(Exception ex){previewStatus.Text=ex.Message;}};
            buttons.Controls.AddRange(new Control[]{previewSend,previewCancel,open});
            panel.Controls.Add(feedback);panel.Controls.Add(buttons);panel.Controls.Add(previewStatus);
            preview.Controls.Add(content);preview.Controls.Add(panel);preview.Padding=new Padding(18);
            preview.Show(window);
        }
        async Task WordRpc(string op,Map m) {
            if(op=="wordPreview"){await PreviewWord(m);return;}
            if(op=="wordOpen"||op=="wordExport") {
                bool offline;var path=ManuscriptPath(m,out offline);
                if(op=="wordOpen"){Open(path);return;}
                var dest=ChooseSave("docx",Str(m,"name"));
                if(dest==null)return;
                if(String.Equals(Path.GetFullPath(path),Path.GetFullPath(dest),StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请选择不同的文件名，以保留原件。");
                await Task.Run(()=>Atomic(dest,OfficePackage.FileContents(path,128)));emit("providerNotice","Word 已导出。");return;
            }
            string selected=null;
            if(op=="wordLink") {
                selected=Pick("导入 Word 手稿","docx",false).FirstOrDefault();
                if(selected==null){Reply(Str(m,"requestID"),null);return;}
            }
            var result=await Task.Run(()=>ProcessWord(op,m,selected));
            Reply(Str(m,"requestID"),result);
        }
    }
}
