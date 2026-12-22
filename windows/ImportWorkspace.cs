// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Threading;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        readonly Dictionary<string,ImportSession> imports=new Dictionary<string,ImportSession>();
        readonly Dictionary<string,CancellationTokenSource> scans=new Dictionary<string,CancellationTokenSource>();
        string PausedFile {get{return Path.Combine(root,"paused-project-import.json");}}
        string pausedID="";
        string[] ChooseSource(bool data,bool manuscript) {
            if(Program.Test!=null)return Program.Test.FixtureSources(data);
            if(manuscript)return Pick("选择论文原稿","docx pdf txt md tex",false);
            DialogResult result=MessageBox.Show(window,data?
                "要导入整个数据文件夹吗？\r\n\r\n选择“是”打开文件夹，选择“否”可多选数据文件。":
                "要导入整个课题文件夹吗？\r\n\r\n选择“是”打开文件夹，选择“否”可多选 ZIP 压缩包或文件。",
                data?"导入实验数据":"导入已有课题",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,
                data?MessageBoxDefaultButton.Button2:MessageBoxDefaultButton.Button1);
            if(result==DialogResult.No)return Pick(data?"选择数据文件":"选择 ZIP 或课题文件",data?ImportSession.DataTypes:"zip "+ImportSession.ReferenceTypes,true);
            if(result==DialogResult.Yes)using(var dialog=new FolderBrowserDialog {Description=data?"选择实验数据所在文件夹":"选择已有课题文件夹",ShowNewFolderButton=false})
                if(dialog.ShowDialog(window)==DialogResult.OK)return new[]{dialog.SelectedPath};
            return new string[0];
        }
        internal object KeepCorpus(string source) {
            if(!String.Equals(Path.GetExtension(source),".pdf",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请选择 PDF。");
            var file=Guid.NewGuid()+".pdf";
            var path=Attachment("References",file);
            Bundle.NoLink(source);
            if(new FileInfo(source).Length>128L*1024*1024)throw new InvalidDataException("文件超过 128 MB，请先精简。");
            Directory.CreateDirectory(Path.GetDirectoryName(path));Bundle.NoLink(Path.GetDirectoryName(path));
            File.Copy(source,path);
            try{
                string note=String.Join("\n",DocumentText.Pdf(path)).Trim();
                return new{file,note=note.Substring(0,Math.Min(4500,note.Length))};
            } catch{File.Delete(path);throw;}
        }
        internal void Checkpoint(ImportSession session,Map progress) {
            if(Str(progress,"session")!=session.ID||Rows(progress,"files").Any(row=>!session.Files.ContainsKey(Str(row,"id"))))
                throw new InvalidDataException("无法保存导入进度，文件清单不匹配。");
            var payload=new {session=session.ID,origins=session.Files,state=progress};
            Atomic(PausedFile,Encoding.UTF8.GetBytes(Json.Serialize(payload)));
            pausedID=session.ID;
        }
        internal ImportSession RestoreImport() {
            if(!File.Exists(PausedFile))return null;
            try {
                Bundle.NoLink(PausedFile);
                var data=Json.Deserialize<Map>(File.ReadAllText(PausedFile));
                var id=Str(data,"session");
                var progress=Get(data,"state") as Map;
                if(id==""||Str(progress,"session")!=id)throw new InvalidDataException("暂停的导入记录无效。");
                var files=Json.ConvertToType<Dictionary<string,ImportSession.Origin>>(Get(data,"origins"));
                if(files==null||files.Count==0||Rows(progress,"files").Any(f=>!files.ContainsKey(Str(f,"id"))))throw new InvalidDataException("暂停的文件清单不完整。");
                var session=new ImportSession(root,id,files);
                imports[id]=session;pausedID=id;emit("importCheckpoint",progress);
                return session;
            }catch(Exception ex){emit("providerNotice","无法恢复暂停的导入，原文件已保留。"+ex.GetBaseException().Message);return null;}
        }
        internal void DiscardImport(ImportSession session) {
            if(session.ID==pausedID) {File.Delete(PausedFile);pausedID="";}
            imports.Remove(session.ID);session.Discard();
        }
        internal Map Commit(ImportSession session,IEnumerable<string> selected) {
            var result=new Map();var created=new List<string>();
            var folder=Directory.CreateDirectory(Path.Combine(root,"References")).FullName;
            Bundle.NoLink(folder);
            try {
                foreach(var id in selected.Distinct()) {
                    var src=session.Check(id);var name=id+Path.GetExtension(src).ToLowerInvariant();
                    var path=Attachment("References",name);
                    if(File.Exists(path)) {
                        Bundle.NoLink(path);
                        if(Bundle.FileHash(src)!=Bundle.FileHash(path))throw new InvalidDataException("附件内容已变化，请重新导入。");
                    }else {
                        var temp=path+"."+Guid.NewGuid()+".tmp";
                        try {File.Copy(src,temp);session.Check(id);File.Move(temp,path);created.Add(path);}
                        finally{if(File.Exists(temp))File.Delete(temp);}
                    }
                    result[id]=name;
                }
            } catch {foreach(var file in created)File.Delete(file);throw;}
            return result;
        }
        internal async Task ImportCommand(Map m) {
            string op=Str(m,"op"),request=Str(m,"requestID");
            if(op=="cancelWorkspaceScan") {
                CancellationTokenSource cancel;
                if(scans.TryGetValue(request,out cancel))cancel.Cancel();
                return;
            }
            if(op=="stationSelectCorpus") {
                var file=Pick("导入带文本层的同刊样本","pdf",false).FirstOrDefault();
                Reply(request,file==null?null:await Task.Run(()=>KeepCorpus(file)));return;
            }
            if(op=="stationSelectData") {
                var paths=ChooseSource(true,false);
                Reply(request,paths.Length==0?null:await Task.Run(()=>ImportSession.Data(paths)));return;
            }
            ImportSession session;
            if(op=="chooseWorkspace") {
                var paths=ChooseSource(false,Equals(Get(m,"manuscript"),true));
                if(paths.Length==0){Reply(request,new{cancelled=true});return;}
                session=new ImportSession(root);
                using(var stop=new CancellationTokenSource()) {
                    scans.Add(request,stop);
                    var progress=new Progress<int>(count=>{if(scans.ContainsKey(request))emit("importScanProgress",new {scan=Str(m,"scan"),count});});
                    try {
                        await Task.Run(()=>session.Scan(paths,stop.Token,count=>((IProgress<int>)progress).Report(count)));
                        stop.Token.ThrowIfCancellationRequested();imports.Add(session.ID,session);
                        Reply(request,new{session=session.ID,files=session.Entries,skipped=session.Skipped,name=Path.GetFileNameWithoutExtension(paths[0])});
                    }catch(OperationCanceledException){session.Discard();Reply(request,new{cancelled=true});}
                    catch{session.Discard();throw;}
                    finally{scans.Remove(request);}
                }
                return;
            }
            if(!imports.TryGetValue(Str(m,"session"),out session))throw new InvalidDataException("导入会话已关闭，请重新选择资料。");
            switch(op) {
            case "discardWorkspace":DiscardImport(session);Reply(request,true);return;
            case "checkpointWorkspace":Checkpoint(session,Get(m,"state") as Map);Reply(request,true);return;
            case "readWorkspace":Reply(request,await Task.Run(()=>session.Read(Str(m,"id"),Equals(Get(m,"preview"),true))));return;
            case "commitWorkspace":
                var ids=Items(Get(m,"ids")).Cast<string>().ToArray();
                Reply(request,await Task.Run(()=>Commit(session,ids)));return;
            }
        }
    }
}
