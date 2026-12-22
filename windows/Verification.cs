using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Linq;
using System.Windows.Forms;
using System.Threading.Tasks;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Xiangxi {
    // Only built-in tests run here. No RPCs to user accounts, network, or device settings.
    internal sealed class Verification {
        internal readonly string DirectoryPath=Path.Combine(Path.GetTempPath(),"Xiangxi-"+Guid.NewGuid().ToString("N"));
        readonly string[] scenarios=Program.Paper ? new[]{"station","station-word","station-anchors","station-generation","windows-import","retry","layout:890","layout:1440"} :
            new[]{"workstation","library","large-workspace","windows-import","retry","layout:890","layout:1440"};
        string path,folder;
        TaskCompletionSource<bool> pageReady;
        int index,completed,saves,confirmed;
        bool reopened,failed,obstructed;
        readonly Timer timeout=new Timer{Interval=85000};
        WorkspaceWindow window;
        Control control;
        dynamic core {get;set;}
        string Scenario {get{return scenarios[index].Split(':')[0];}}
        internal string BackupDirectory {get{return Directory.CreateDirectory(Path.Combine(folder,"测试备份")).FullName;}}
        internal string[] FixtureSources(bool data) {
            if(Scenario!="windows-import"||data!=Program.Paper)throw new InvalidOperationException("隔离自测禁止打开文件选择器。");
            string input=Path.Combine(folder,data?"样品记录.csv":"记录.md");
            File.WriteAllText(input,data?"编号,数值\r\nA,2.75\r\nB,3.50\r\n":"对照记录 2.75",new UTF8Encoding(true));
            return new[]{input};
        }
        void ConfirmBackup() {
            string path=Directory.GetFiles(BackupDirectory,"*.zip").Single();
            using(var file=File.OpenRead(path))using(var zip=new ZipArchive(file,ZipArchiveMode.Read)){
                using(var reader=new StreamReader(zip.GetEntry("workspace.json").Open()))
                    if(!reader.ReadToEnd().Contains("2.75"))throw new InvalidDataException("压缩包中缺少导入数据。");
                if(!Program.Paper){
                    var item=zip.Entries.Single(e=>e.FullName.StartsWith("References/")&&e.Name.EndsWith(".md"));
                    using(var reader=new StreamReader(item.Open()))
                        if(reader.ReadToEnd()!="对照记录 2.75")throw new InvalidDataException("备份原件不符。");
                    if(File.Exists(Path.Combine(folder,"paused-project-import.json")))throw new InvalidDataException("暂停记录未清除。");
                }
            }
        }
        internal Verification() {
            Directory.CreateDirectory(DirectoryPath);
            path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,Program.Name+"-验证.txt");
            var exe=Application.ExecutablePath;
            File.WriteAllText(path,Program.Name+"  "+Application.ProductVersion+"\r\nSHA256 "+Bundle.FileHash(exe)+"\r\n",new UTF8Encoding(true));
            var build=Microsoft.Win32.Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion","CurrentBuildNumber","未知");
            Log("Windows Build "+build+" 64 位 "+Environment.Is64BitProcess+" CLR "+Environment.Version+" 屏幕 "+Screen.PrimaryScreen.Bounds.Size);
        }
        void Log(string text) {File.AppendAllText(path,DateTime.Now.ToString("HH:mm:ss")+"  "+text+"\r\n",new UTF8Encoding(false));}
        internal void Error(string message){failed=true;Log("FAIL  "+message);}
        internal int End() {
            timeout.Stop();
            if(index!=scenarios.Length)failed=true;
            Log((failed?"FAILED":"PASS")+"  "+completed+"/"+scenarios.Length+"  写盘核对 "+confirmed);
            try{Directory.Delete(DirectoryPath,true);}catch(IOException){}catch(UnauthorizedAccessException){}
            return failed?1:0;
        }
        internal async Task Start(WorkspaceWindow form,object browser,Control view) {
            window=form;core=browser;control=view;
            Log("WebView2  "+core.Environment.BrowserVersionString);
            var check=FileChecks.Native(form,Path.Combine(DirectoryPath,"文件核对"),Log);
            try{
                if(await Task.WhenAny(check,Task.Delay(135000))!=check)throw new TimeoutException("原生文件检查等待超过 135 秒。");
                await check;
            }
            catch(Exception ex){Error("原生文件检查 "+ex);}
            timeout.Tick+=(s,e)=>{timeout.Stop();Error("页面超时 "+scenarios[index]);window.Close();};
            await (Task)core.AddScriptToExecuteOnDocumentCreatedAsync(
                "window.testErrors=[];addEventListener('error',e=>testErrors.push([e.message,e.filename,e.lineno].join(' ')));"+
                "addEventListener('unhandledrejection',e=>testErrors.push(String(e.reason)));");
            Prepare();
        }
        void Prepare() {
            timeout.Stop();
            var pair=scenarios[index].Split(':');
            int width=pair.Length==2?Int32.Parse(pair[1]):1050;
            control.Dock=DockStyle.None;
            window.ClientSize=new System.Drawing.Size(width,720);
            control.Size=new System.Drawing.Size(width,720);
            folder=Path.Combine(DirectoryPath,"Case-"+index);
            Directory.CreateDirectory(folder);
            if(Scenario=="station-generation"&&!reopened) {
                var refs=Directory.CreateDirectory(Path.Combine(folder,"References")).FullName;
                File.Copy(Path.Combine(Program.Root,"tests","journal.pdf"),Path.Combine(refs,"00000000-0000-0000-0000-000000000001.pdf"));
            }
            window.BindWorkspace(folder);
            window.Text=window.Title+"  "+(index+1)+"/"+scenarios.Length+"  "+scenarios[index]+(reopened?" 重开":"");
            timeout.Start();
        }
        internal void Notice(string name,object value) {
            if(name=="loadError" || name=="saveError"&&!obstructed) Error(name+" "+Workspace.Json.Serialize(value));
        }
        internal async Task PageLoaded() {
            if(index>=scenarios.Length || window.IsDisposed)return;
            var signal=pageReady=new TaskCompletionSource<bool>();
            var scenario=Scenario;
            var helpers=File.ReadAllText(Path.Combine(Program.Root,"tests","webkit-helpers.js"));
            var test=File.ReadAllText(Path.Combine(Program.Root,"tests",Scenario+"-smoke.js"));
            string js="(async function(reopened,journalFixture){"+
                "for(let i=0;i<350&&typeof db==='undefined'&&!testErrors.length;i++)await new Promise(r=>setTimeout(r,20));"+
                "if(typeof db==='undefined')throw Error('初始化失败 '+document.body.innerText.slice(0,300)+' '+testErrors.join(' '));"+
                helpers+"\n"+test+"\n})("+(reopened?"true":"false")+",'00000000-0000-0000-0000-000000000001.pdf')"+
                ".then(value=>chrome.webview.postMessage({op:'testResult',value}),e=>chrome.webview.postMessage({op:'testResult',error:String(e)+' '+e.stack}));'scheduled'";
            try {
                string result=await (Task<string>)core.ExecuteScriptAsync(js);
                if(result!="\"scheduled\"")throw new InvalidDataException("测试脚本未加载 "+scenario+" "+result);
                signal.TrySetResult(true);
            }catch{signal.TrySetResult(false);throw;}
        }
        async Task Advance(string detail,bool ok) {
            timeout.Stop();
            if(ok&&!await window.HasSaveReceipt(false)){ok=false;detail+="  关闭前没有收到最新保存回执";}
            if(ok) {
                string visible=await (Task<string>)core.ExecuteScriptAsync(
                    "(()=>{const s=document.querySelector('#status');return saveRevision===0||!!s&&saveStatus==='已保存到本机'&&s.textContent.trim()===interfaceLabel(saveStatus)})()");
                if(visible!="true"){ok=false;detail+="  保存回执与界面状态不一致 "+await (Task<string>)core.ExecuteScriptAsync(
                    "[saveRevision,committedRevision,saveStatus,document.querySelector('#status')?.textContent]");}
            }
            if(ok&&reopened&&Scenario=="windows-import"){
                try{ConfirmBackup();}catch(Exception ex){ok=false;detail+="  备份内容核对失败 "+ex.Message;}
            }
            Log(scenarios[index]+(reopened?" 重开  ":"  ")+detail);
            if(!ok||saves==0){Error(!ok?"场景失败 "+scenarios[index]:"未观察到保存");reopened=true;}
            else if(reopened)completed++;
            if(reopened) {index++;saves=0;reopened=false;}else reopened=true;
            if(index==scenarios.Length){window.Close();return;}
            await Task.Delay(70);
            Prepare();
            core.Reload();
        }
        internal async Task Handle(Workspace workspace,string input) {
            var body=Workspace.Json.Deserialize<Map>(input);
            var op=Workspace.Str(body,"op");
            switch(op) {
            case "testResult":
                // WebMessageReceived may arrive before ExecuteScriptAsync completes.
                // Keep this page alive until both WebView2 callbacks have returned.
                if(pageReady==null||!await pageReady.Task)return;
                var error=Workspace.Str(body,"error");
                await Advance(error==""?Workspace.Str(body,"value"):error,error=="");return;
            case "load":case "wordCreate":case "wordRead":case "wordApply":case "wordApplyApproved":
            case "wordAssess":case "wordSample":case "readAttachment":
                if(Workspace.Str(body,"link")!="")throw new Exception("测试禁止外部链接");
                await workspace.Handle(input);return;
            case "stationSelectData":case "chooseWorkspace":case "checkpointWorkspace":case "readWorkspace":
            case "commitWorkspace":case "discardWorkspace":case "workspaceBackup":
                if(Scenario!="windows-import"||op=="workspaceBackup"&&Workspace.Str(body,"mode")!="desktop")
                    throw new InvalidOperationException("不允许在当前场景中操作文件");
                await workspace.Handle(input);return;
            case "save":
                if(Workspace.Rows(Workspace.Get(body,"state") as Map,"providers").Any())throw new Exception("测试禁止使用服务商");
                var file=Path.Combine(folder,"workspace.json");
                if(Scenario=="retry"&&!reopened&&saves==1&&!obstructed) {
                    string old=Bundle.FileHash(file);
                    var previous=folder+"-previous";
                    Directory.Move(folder,previous);
                    try {
                        File.WriteAllText(folder,"blocked");
                        obstructed=true;
                        await workspace.Handle(input);
                    } finally {
                        if(File.Exists(folder))File.Delete(folder);
                        Directory.Move(previous,folder);
                    }
                    if(Bundle.FileHash(file)!=old)throw new Exception("写入失败时原件被覆盖");
                    saves++;obstructed=false;return;
                }
                await workspace.Handle(input);
                if(File.ReadAllText(file)!=Workspace.Json.Serialize(Workspace.Get(body,"state")))throw new Exception("写盘记录与提交不符");
                confirmed++;saves++;return;
            case "interfaceLanguage":case "backupDrives":case "vpnServices":case "openArea":case "closeArea":
            case "wordPreviewStatus":case "holidayYear":return;
            default:throw new Exception("隔离自测未允许操作 "+op);
            }
        }
    }
}
