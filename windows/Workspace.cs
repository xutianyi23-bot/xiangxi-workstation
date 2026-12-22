using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        internal static JavaScriptSerializer Json { get { return new JavaScriptSerializer { MaxJsonLength = 128 * 1024 * 1024, RecursionLimit = 160 }; } }
        readonly Form window;
        readonly string root;
        readonly Action<string, object> emit;
        readonly Dictionary<string, CancellationTokenSource> requests = new Dictionary<string, CancellationTokenSource>();
        Map state;
        internal Workspace(Form window, string root, Action<string, object> emit, System.Net.Http.HttpClient modelClient = null) {
            this.window = window; this.root = root; this.emit = emit;
            this.modelClient = modelClient ?? Api;
        }
        internal void Shutdown() {
            foreach(var cancel in requests.Values.Concat(scans.Values).ToArray())try{cancel.Cancel();}catch(ObjectDisposedException){}
            if(paperStop!=null)try{paperStop.Cancel();}catch(ObjectDisposedException){}
            foreach(var active in imports.Values.Where(i=>i.ID!=pausedID))try{active.Discard();}catch(IOException){}catch(UnauthorizedAccessException){}
        }
        internal static object Get(Map data, string key) { object v; return data != null && data.TryGetValue(key, out v) ? v : null; }
        internal static string Str(Map data, string key) { return Get(data, key) as string ?? ""; }
        internal static IEnumerable<object> Items(object value) { var list = value as IList; return list == null ? Enumerable.Empty<object>() : list.Cast<object>(); }
        internal static IEnumerable<Map> Rows(Map data, string key) { return Items(Get(data, key)).OfType<Map>(); }
        static void Atomic(string path, byte[] content) {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var temp = path + "." + Guid.NewGuid() + ".tmp";
            try {
                File.WriteAllBytes(temp, content);
                if (File.Exists(path)) File.Replace(temp, path, null); else File.Move(temp, path);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        Map LegacySettings() {
            if(Program.Demo||Program.Test!=null)return null;
            var file=Path.Combine(Path.GetDirectoryName(root),"Xiangxi-Beta","workspace.json");
            if(!File.Exists(file))return null;
            try {
                var old=Json.Deserialize<Map>(File.ReadAllText(file));
                var result=new Map();
                foreach(var key in new[]{"providers","publishers","networks","uiLanguage","languagePacks","aiChoices"})
                    if(old.ContainsKey(key))result[key]=old[key];
                foreach(var p in Rows(result,"providers"))p["legacy"]=true;
                foreach(var p in Rows(result,"publishers")){p.Remove("sessionStatus");p.Remove("sessionTime");}
                return result;
            }catch(Exception){return null;}
        }
        void CopyOldKey(Map m) {
            if(!Program.Paper)throw new InvalidOperationException();
            var p=Provider(m);
            var existing=Rows(LegacySettings(),"providers").SingleOrDefault(row=>Str(row,"id")==Str(p,"id") && Str(row,"base")==Str(p,"base"));
            if(existing==null)throw new InvalidOperationException("未找到地址相同的旧版服务商。");
            var destination=KeyPath(p);
            var source=Path.Combine(Path.GetDirectoryName(root),"Xiangxi-Beta","Credentials",Path.GetFileName(destination));
            if(!File.Exists(source))throw new FileNotFoundException("主工作站没有保存此地址的密钥。");
            if(MessageBox.Show(window,"将主工作站为 "+Endpoint(p).AbsoluteUri+" 保存的密钥复制到论文工作站？",Program.Name,MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
            Atomic(destination,File.ReadAllBytes(source));emit("providerNotice","已复制该服务商的密钥。");
        }
        static readonly Dictionary<string,string> FileTypes = new Dictionary<string,string> {
            {"References",ImportSession.ReferenceTypes}, {"DeckTemplates","pptx"}, {"Measurements","txt csv tsv dat jdx dx docx pdf png jpg jpeg tif tiff"},
            {"Reagents","png jpg jpeg bmp tif tiff wav m4a mp3"}, {"Recordings","wav mp3 m4a"}
        };
        string Attachment(string folder, string file) {
            Guid id;
            var ext = Path.GetExtension(file).TrimStart('.').ToLowerInvariant();
            if (Path.GetFileName(file) != file || !Guid.TryParseExact(Path.GetFileNameWithoutExtension(file), "D", out id)
                || !FileTypes[folder].Split(' ').Contains(ext)) throw new InvalidDataException("附件名称或类型无效。");
            return Path.Combine(root, folder, file);
        }
        // File fields outside these records can be labels or paths in source material.
        // Keep folder identity when two records happen to use the same file name.
        static Dictionary<string,HashSet<string>> Attachments(IEnumerable<Map> projects) {
            var files=FileTypes.Keys.ToDictionary(k=>k,k=>new HashSet<string>(StringComparer.OrdinalIgnoreCase));
            Action<string,string> add=(folder,name)=>{ if (!String.IsNullOrEmpty(name)) files[folder].Add(name); };
            foreach(var project in projects) {
                foreach(var report in Rows(project,"reports")) {
                    add("DeckTemplates",Str(Get(report,"deckTemplate") as Map,"file"));
                    foreach(var version in Rows(report,"deckVersions")) add("DeckTemplates",Str(Get(version,"template") as Map,"file"));
                }
                foreach(var system in Rows(project,"systems")) {
                foreach(var record in Rows(system,"references")) {
                    add("References",Str(record,"file"));
                    add("References",Str(record,"previousFile"));
                    add("References",Str(Get(record,"readingReport") as Map,"sourceFile"));
                }
                foreach(var paper in Rows(system,"importedPapers")) add("References",Str(paper,"file"));
                foreach(var target in Rows(system,"paperTargets")) {
                    foreach(var draft in Rows(target,"drafts")) {
                        add("References",Str(draft,"sourceFile"));
                        add("References",Str(draft,"wordFile"));
                    }
                    foreach(var paper in Rows(target,"corpus")) add("References",Str(paper,"file"));
                }
                foreach(var batch in Rows(system,"experiments").Concat(new[]{Get(system,"sharedMeasurements") as Map}))
                    foreach(var result in Rows(batch,"results")) add("Measurements",Str(result,"file"));
                foreach(var item in Rows(system,"reagentImports")) add("Reagents",Str(item,"file"));
                foreach(var record in Rows(system,"meetings").Concat(Rows(system,"designMeetings")))
                    add("Recordings",Str(record,"file"));
            }
            }
            return files;
        }
        static bool ValidRows(Map data,string key) {
            return Get(data,key) is IList && Items(Get(data,key)).All(item=>item is Map);
        }
        void Save(Map msg) {
            var next = Get(msg,"state") as Map;
            if (Program.Paper ? !ValidRows(next,"papers") || !Rows(next,"papers").Any() || Convert.ToInt32(Get(next,"version"))!=1 :
                !ValidRows(next,"projects") || !ValidRows(next,"tasks") || !ValidRows(next,"personal")) throw new InvalidDataException("工作区数据无效。");
            var old = state;
            Atomic(Path.Combine(root,"workspace.json"), Encoding.UTF8.GetBytes(Json.Serialize(next)));
            state = next;
            var removed = Items(Get(msg,"removedReagentFiles")).OfType<string>().ToArray();
            try {
                PurgeKeys(old, next);
                var deleted=new HashSet<string>(Items(Get(msg,"deletedProjects")).OfType<string>());
                deleted.Add(Str(msg,"deletedProject"));deleted.Remove("");
                deleted.ExceptWith(Rows(next,"projects").Select(p=>Str(p,"id")));
                var oldProjects=Rows(old,"projects").Where(p=>deleted.Contains(Str(p,"id"))).ToArray();
                if (!Program.Paper && (removed.Length != 0 || oldProjects.Length != 0)) {
                    var keep = Attachments(Rows(next,"projects"));
                    var files = Attachments(oldProjects);
                    files["Reagents"].UnionWith(removed);
                    foreach (string folder in FileTypes.Keys)
                        foreach (string name in files[folder].Where(f => !keep[folder].Contains(f))) {
                            string path;
                            try { path = Attachment(folder, name); } catch (InvalidDataException) { continue; }
                            if (File.Exists(path)) {Bundle.NoLink(Path.GetDirectoryName(path));Bundle.NoLink(path);File.Delete(path);}
                        }
                }
            } catch (Exception) { emit("providerNotice","数据已保存，部分旧文件未能清理。"); }
            emit("saved", new {saveRevision=Get(msg,"saveRevision"), removedReagentFiles = removed});
        }
        internal async Task Handle(string input) {
            Map m;
            try { m=Json.Deserialize<Map>(input); }
            catch(Exception) {
                if(input.StartsWith("{\"op\":\"save\""))emit("saveError",new {message="无法写入过大的工作区。请缩小导入范围。"});
                else emit("providerNotice","无法读取请求，请分批处理。");
                return;
            }
            var op = Str(m,"op"); var id = Str(m,"requestID");
            try {
                switch (op) {
                case "load":
                    var file = Path.Combine(root,"workspace.json");
                    state = File.Exists(file) ? Json.Deserialize<Map>(File.ReadAllText(file)) : null;
                    if (state == null && File.Exists(file)) throw new InvalidDataException("工作区文件为空。");
                    if(state==null && Program.Paper) state=LegacySettings();
                    emit("load", state); RestoreImport(); return;
                case "save": Save(m); return;
                case "openArea": window.Text = ((WorkspaceWindow)window).Title+" · "+Str(m,"title"); return;
                case "closeArea": window.Text=((WorkspaceWindow)window).Title; return;
                case "stationFocus": window.Activate();return;
                case "stationCopyKey": CopyOldKey(m);return;
                case "stationOpenURL":
                    Uri page;
                    if(Uri.TryCreate(Str(m,"url"),UriKind.Absolute,out page)&&page.Scheme=="https"&&page.UserInfo.Length==0)Open(page.AbsoluteUri);
                    return;
                case "wordPreviewStatus":UpdatePreview(m);return;
                case "wordPreview":case "wordRead":case "wordOpen":case "wordExport":case "wordAssess":
                case "wordCreate":case "wordApply":case "wordApplyApproved":case "wordLink":case "wordSample":
                    await WordRpc(op,m);return;
                case "interfaceLanguage":return;
                case "voice":case "stopVoice":case "startMeetingMic":case "stopMeetingMic":case "transcribe":case "recognizeReagent":
                    await Speech(m);return;
                case "stationSelectCorpus": case "stationSelectData": case "chooseWorkspace": case "readWorkspace":
                case "checkpointWorkspace": case "commitWorkspace": case "discardWorkspace": case "cancelWorkspaceScan":
                    await ImportCommand(m);return;
                case "cancelModel":
                    CancellationTokenSource active;
                    if (requests.TryGetValue(id, out active)) active.Cancel();
                    return;
                case "backupDrives":
                    emit("backupDrives", Drives().Select(d => new { id = d.Name, name = d.Name + " " + d.VolumeLabel }).ToArray()); return;
                case "workspaceBackup": await Backup(m); return;
                case "locateCodex": ChooseCodex(m); return;
                case "vpnServices":
                    using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20)))
                        emit("vpnServices", new { items = await PaperNetwork.Inventory(timeout.Token) });
                    return;
                case "windowsVPNConnect":
                    using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(100)))
                        await PaperNetwork.Connect(Str(m,"service"),timeout.Token);
                    Reply(id,true);return;
                case "windowsVPNSettings": Open("ms-settings:network-vpn"); return;
                case "openClash":
                    var client=PaperNetwork.ClashClient();
                    if(client==null)throw new FileNotFoundException("未找到本机 Clash 客户端。");
                    Open(client); return;
                case "clashDefaults": Reply(id, PaperNetwork.ClashDefaults()); return;
                case "checkClashPort": Reply(id, await PaperNetwork.TestPort(Str(m,"port"))); return;
                case "paperAccess": await PaperAccess(m); return;
                case "paperCancel": if (paperToken == Str(m,"token") && paperStop != null) paperStop.Cancel(); return;
                case "paperAPIKey": EditKey(ArticleProvider()); return;
                case "downloadPaper": await DownloadOpenPaper(m);return;
                case "journalNames":case "journalGuide":case "journalCatalog":case "journalCatalogPage":
                case "journalFullText":case "paperEvidence":case "journalFigure":case "verifyPaper":case "formatDOI":
                    Reply(id,await Journal(m));return;
                case "batchCatalog": case "librarySearch": await Catalog(m); return;
                case "credential": EditKey(Provider(m)); return;
                case "balance": Reply(id,await AccountBalance(Provider(m)));return;
                case "mailCredential":case "mailFetch":await Inbox(m);return;
                case "modelList": case "ask": case "askProject": case "testProject": case "testCalendar": case "design":
                case "summary": case "keywords": case "workflowAI": case "reagentAI": case "backgroundAI": case "searchTermsAI":
                case "batchAI": case "readingAI":
                    await RunModel(m,id);
                    return;
                case "importReference": case "importMeasurement": case "importReagent": case "importAudio": Import(op,m); return;
                case "openReference": case "openMeasurement": case "openReagentFile": case "playRecording":
                    var folder = op == "openReference" ? "References" : op == "openMeasurement" ? "Measurements" : op == "playRecording" ? "Recordings" : "Reagents";
                    var attachment = Attachment(folder, Str(m,"file"));
                    if (!File.Exists(attachment)) throw new FileNotFoundException("未找到附件。");
                    Open(attachment); return;
                case "readAttachment":
                    var reference = Attachment("References", Str(m,"file"));
                    Reply(id,await Task.Run(()=>DocumentText.Pages(reference)));return;
                case "readReagentPhoto":
                    string photo=Attachment("Reagents",Str(m,"file"));
                    Reply(id,Equals(Get(m,"vision"),true)?await Task.Run(()=>Jpeg(photo)):await PhotoText(photo)); return;
                case "diagramImage":
                    var image = Pick("选择参考图","png jpg jpeg bmp",false).FirstOrDefault();
                    Reply(id,image == null ? null : new {name=Path.GetFileName(image), jpeg=Jpeg(image)}); return;
                case "exportFigure": case "exportDiagram": case "exportDeckStyle":
                    var ext = op == "exportDeckStyle" ? "json" : Str(m,"format") == "drawio" ? "drawio" : "svg";
                    ExportText(ext,Str(m,op=="exportDeckStyle"?"name":"title"),Str(m, op == "exportDiagram" ? "svg" : op == "exportDeckStyle" ? "text":"body")); return;
                case "exportResearch":case "previewReport":await ExportResearch(m);return;
                case "thesisTemplate":case "pickDeckTemplate":await Template(m);return;
                case "openDOI":
                    var doi = Str(m,"doi");
                    if (doi.StartsWith("10.") && doi.Contains("/")) Open("https://doi.org/"+String.Join("/",doi.Split('/').Select(Uri.EscapeDataString)));
                    return;
                case "composeFeedback": Open("mailto:xutianyi23@mails.ucas.ac.cn?subject="+Uri.EscapeDataString(Str(m,"subject"))+"&body="+Uri.EscapeDataString(Str(m,"body"))); return;
                case "holidayYear": await Holiday(m); return;
                default: throw new NotSupportedException(Unavailable);
                }
            } catch (Exception ex) { Fail(m,ex is OperationCanceledException ? "请求已取消或超时。" : ex.GetBaseException().Message); }
        }
        const string Unavailable = "这项功能尚未接入 Windows 内测版。";
        static void Open(string target) { Process.Start(new ProcessStartInfo(target) { UseShellExecute=true }); }
        void Reply(string id, object value) { emit("batchRPC", new { requestID=id, value }); }
        void Fail(Map m, string error) {
            var op = Str(m,"op"); var id = Str(m,"requestID");
            if (id.Length != 0) { emit("batchRPC", new {requestID=id,error}); return; }
            switch (op) {
            case "load": emit("loadError",error); break;
            case "save": emit("saveError",new {saveRevision=Get(m,"saveRevision"),message=error}); break;
            case "ask": emit("aiError",error); break;
            case "askProject": emit("projectError",error); break;
            case "testProject": case "testCalendar": emit("testError",error); break;
            case "design": case "keywords": case "summary": emit(op+"Error",error); break;
            case "workspaceBackup": emit("backupFinished","备份失败："+error); break;
            case "modelList": emit("modelListError",new {id=Str(m,"provider"),message=error}); break;
            case "voice": emit("voice",new {token=Str(m,"token"),final=true,error}); break;
            case "startMeetingMic": emit("meetingSpeech",new {token=Str(m,"token"),error}); break;
            case "vpnServices": emit("vpnServices",new {items=new object[0],error}); break;
            case "paperAccess": emit("paperFinished",new {token=Str(m,"token"),message=error}); break;
            case "librarySearch": m["rows"]=new object[0]; m["failed"]=new[]{error}; emit("searchResults",m); break;
            case "downloadPaper": case "transcribe": case "recognizeReagent":
                m["error"]=error; emit(op=="transcribe"?"transcribed":op=="downloadPaper"?"paperDownloaded":"reagentRecognized",m); break;
            default: emit("providerNotice",error); break;
            }
        }
        IEnumerable<DriveInfo> Drives() { return DriveInfo.GetDrives().Where(d => d.DriveType==DriveType.Removable && d.IsReady); }
        async Task Backup(Map msg) {
            var destination = Str(msg,"mode")=="desktop" ? (Program.Test==null?Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory):Program.Test.BackupDirectory)
                : Drives().Single(d => d.Name == Str(msg,"drive")).RootDirectory.FullName;
            var archive = await Task.Run(()=>WriteBackup(destination, Get(msg, "state") as Map));
            emit("backupFinished", "备份已保存到 " + archive);
        }
        internal string WriteBackup(string destination, Map data) {
            var archive = Path.Combine(destination, (Program.Paper?"相析论文工作站备份-":"相析备份-")+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,6)+".zip");
            bool paper=Get(data,"papers")!=null;
            if (paper?!ValidRows(data,"papers")||!Rows(data,"papers").Any():!ValidRows(data,"projects")) throw new InvalidDataException("工作区数据无效。");
            var files=paper?Attachments(new[]{new Map{{"systems",Get(data,"papers")}}}):Attachments(Rows(data,"projects"));
            try {
                using (var stream = new FileStream(archive+".tmp",FileMode.CreateNew,FileAccess.Write))
                using (var zip = new ZipArchive(stream,ZipArchiveMode.Create)) {
                    using (var writer = new StreamWriter(zip.CreateEntry("workspace.json").Open(),new UTF8Encoding(false))) writer.Write(Json.Serialize(data));
                    foreach (var folder in FileTypes.Keys) foreach (var name in files[folder]) {
                        var path=Attachment(folder,name);
                        if (!File.Exists(path)) throw new FileNotFoundException("缺少关联附件："+name);
                        if ((File.GetAttributes(Path.GetDirectoryName(path)) & FileAttributes.ReparsePoint)!=0 ||
                            (File.GetAttributes(path) & FileAttributes.ReparsePoint)!=0)
                            throw new InvalidDataException("无法备份链接附件："+name);
                        using(var source=File.OpenRead(path))using(var output=zip.CreateEntry(folder+"/"+name).Open())source.CopyTo(output);
                    }
                }
                File.Move(archive+".tmp",archive);
            } finally { if(File.Exists(archive+".tmp")) File.Delete(archive+".tmp"); }
            return archive;
        }
        static string ReadText(string path) {
            if (new FileInfo(path).Length > 8000000) throw new InvalidDataException("文本超过 8 MB，请选择所需片段。");
            return DocumentText.Plain(path);
        }
        static string Jpeg(string path) {
            using(var source=Image.FromFile(path)) {
                var scale=Math.Min(1, 1600.0/Math.Max(source.Width,source.Height));
                using(var resized=new Bitmap(source,Math.Max(1,(int)(source.Width*scale)),Math.Max(1,(int)(source.Height*scale))))
                using(var stream=new MemoryStream()) {
                    resized.Save(stream,ImageFormat.Jpeg); return Convert.ToBase64String(stream.ToArray());
                }
            }
        }
        string[] Pick(string title,string extensions,bool many) {
            using(var dlg=new OpenFileDialog {Title=title,Multiselect=many,Filter="支持的文件|"+String.Join(";",extensions.Split(' ').Select(s=>"*."+s))})
                return dlg.ShowDialog(window)==DialogResult.OK ? dlg.FileNames : new string[0];
        }
        void Import(string op, Map m) {
            var folder=op=="importReference"?"References":op=="importMeasurement"?"Measurements":op=="importAudio"?"Recordings":"Reagents";
            var types=folder=="Reagents"?(Str(m,"kind")=="image"?"png jpg jpeg bmp tif tiff":"wav m4a mp3"):FileTypes[folder];
            var files=Pick("导入附件",types,op=="importReagent");
            var id=Str(m,"requestID");
            if(files.Length==0){if(id.Length!=0) Reply(id,new {cancelled=true}); return;}
            var items=new List<object>();
            foreach(var src in files) {
                var key=Guid.NewGuid().ToString(); var ext=Path.GetExtension(src).ToLowerInvariant(); var file=key+ext;
                var path=Attachment(folder,file); Directory.CreateDirectory(Path.GetDirectoryName(path));
                var name=Path.GetFileName(src);
                if(!types.Split(' ').Contains(ext.TrimStart('.'))) throw new InvalidDataException("不支持该文件格式。");
                File.Copy(src,path);
                switch(op) {
                case "importReference":
                    var note="";
                    if(ext==".txt"||ext==".md") using(var r=File.OpenText(path)){var chars=new char[4500]; note=new string(chars,0,r.ReadBlock(chars,0,chars.Length));}
                    emit("reference",new {project=Str(m,"project"),system=Str(m,"system"),@ref=new {id=key,title=Path.GetFileNameWithoutExtension(src),file,source=name,kind=ext==".pdf"?"参考文献":"调研资料",note}}); break;
                case "importMeasurement":
                    bool table=new[]{".txt",".csv",".tsv",".dat",".jdx",".dx"}.Contains(ext);
                    var measurement=new Map{{"file",file},{"name",name},{"table",table}};
                    if(table) try {measurement["text"]=ReadText(path);} catch(IOException ex){measurement["error"]=ex.Message;} catch(InvalidDataException ex){measurement["error"]=ex.Message;}
                    Reply(id,measurement); break;
                case "importAudio": m["file"]=file;m["title"]=name;emit("audioImported",m);break;
                default: items.Add(new {id=key,file,title=name});break;
                }
            }
            if(op=="importReagent"){m["items"]=items;emit("reagentFiles",m);}
        }
        void ExportText(string ext,string name,string text) {
            string target=ChooseSave(ext,name);
            if(target!=null) Atomic(target,new UTF8Encoding(false).GetBytes(text));
        }
    }
}
