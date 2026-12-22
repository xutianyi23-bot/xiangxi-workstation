using System;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Linq;

[assembly: AssemblyCompany("徐天翼（笔名：鸡腿堡）")]
namespace Xiangxi {
    internal static class Program {
#if PAPER_STATION
        internal static readonly bool Paper=true;
        internal const string Name="相析-论文工作站", Folder="Xiangxi-PaperStation";
#else
        internal static readonly bool Paper=false;
        internal const string Name="相析", Folder="Xiangxi-Beta";
#endif
        internal static string Root=AppDomain.CurrentDomain.BaseDirectory;
        internal static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        internal static string Data=Path.Combine(Local,Folder);
        internal static Verification Test;
        internal static bool Demo;
        [STAThread] static int Main(string[] args) {
            bool testing=args.Length==1 && args[0]=="--self-test";
            bool demo=Demo=args.Length==1 && args[0]=="--demo";
            try {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                bool first;
                using(var mutex=new Mutex(true,@"Local\"+Folder+(testing?"-Test":demo?"-Demo":""),out first)) {
                    if(!first){MessageBox.Show(Name+"已打开，请切回对应窗口。",Name);return 2;}
                    ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                    if(testing) {
                        Test=new Verification();
                        Data=Test.DirectoryPath;
                    } else if(demo) Data=Path.Combine(Local,Folder+"-Demo");
                    Root=Bundle.Install(Path.Combine(Data,"Application"));
                    WebViewBindings.Load(Path.Combine(Root,"WebView2"));
                    using(var window=new WorkspaceWindow(demo)) Application.Run(window);
                    if(Test!=null)return Test.End();
                }
                return 0;
            } catch(Exception error) {
                if(Test!=null){Test.Error(error.ToString());return Test.End();}
                MessageBox.Show("无法启动，请确认程序完整且本地目录可写。\r\n"+error.GetBaseException().Message,Name,MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            }
        }
    }

    internal static class WebViewBindings {
        internal static Type BrowserType {get;private set;}
        internal static void Load(string folder) {
            var core=Assembly.LoadFrom(Path.Combine(folder,"Microsoft.Web.WebView2.Core.dll"));
            core.GetType("Microsoft.Web.WebView2.Core.CoreWebView2Environment",true)
                .GetMethod("SetLoaderDllFolderPath").Invoke(null,new object[]{folder});
            var forms=Assembly.LoadFrom(Path.Combine(folder,"Microsoft.Web.WebView2.WinForms.dll"));
            BrowserType=forms.GetType("Microsoft.Web.WebView2.WinForms.WebView2",true);
        }
        internal static Control Create(string profile) {
            dynamic browser=Activator.CreateInstance(BrowserType);
            dynamic options=Activator.CreateInstance(BrowserType.GetProperty("CreationProperties").PropertyType);
            options.UserDataFolder=profile;
            browser.CreationProperties=options;
            return (Control)browser;
        }
    }

    internal sealed class WorkspaceWindow : Form {
        readonly string page=new Uri(Path.Combine(Program.Root,"web","index.html")).AbsoluteUri;
        dynamic core;
        Workspace workspace;
        readonly Label status=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,Text="正在准备 Windows 工作台…"};
        readonly bool demo;
        readonly Verification test=Program.Test;
        bool loaded,leaving,checking;
        internal string Title {get{return Program.Name+(test!=null?" · 隔离自测":demo?" · 体验工作区":"");}}
        public WorkspaceWindow(bool demo) {
            this.demo=demo;
            Text=Title;StartPosition=FormStartPosition.CenterScreen;
            var screen=Screen.PrimaryScreen.WorkingArea;
            ClientSize=new Size(Math.Min(1200,screen.Width-24),Math.Min(780,screen.Height-56));
            MinimumSize=new Size(Math.Min(900,screen.Width),Math.Min(610,screen.Height));
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Controls.Add(status);Shown+=Initialize;
            FormClosing+=ClosingWorkspace;
            FormClosed+=delegate{if(workspace!=null)workspace.Shutdown();};
        }
        // Wait for the latest JS save receipt before tearing down WebView2.
        internal async Task<bool> HasSaveReceipt(bool blur) {
            const string pending="typeof saveRevision==='number'&&saveRevision>committedRevision";
            var limit=DateTime.UtcNow.AddSeconds(4);
            do {
                if(IsDisposed||Disposing)return false;
                var script=(blur?"document.activeElement?.blur();":"")+"("+pending+")?(saveStatus==='保存失败'?'error':'busy'):'saved'";
                var result=await (Task<string>)core.ExecuteScriptAsync(script);
                if(result=="\"saved\"")return true;
                if(result!="\"busy\"")return false;
                blur=false;await Task.Delay(35);
            }while(DateTime.UtcNow<limit);
            return false;
        }
        async void ClosingWorkspace(object sender,FormClosingEventArgs e) {
            if(leaving||!loaded||test!=null||core==null||e.CloseReason!=CloseReason.UserClosing)return;
            e.Cancel=true;
            if(checking)return;
            checking=true;
            bool saved=false;
            try{saved=await HasSaveReceipt(true);}catch(Exception){}
            if(IsDisposed||Disposing)return;
            if(!saved&&MessageBox.Show(this,"最近的更改尚未确认保存。要放弃未保存的更改并退出吗？\r\n选择“否”可返回工作区，点击“重新保存”。",
                Title,MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) {checking=false;return;}
            leaving=true;BeginInvoke(new Action(Close));
        }
        internal static void Hook(object instance,string name,object target,string handler) {
            var evt=instance.GetType().GetEvent(name);
            evt.AddEventHandler(instance,Delegate.CreateDelegate(evt.EventHandlerType,target,target.GetType().GetMethod(handler)));
        }
        internal void BindWorkspace(string folder) { if(workspace!=null)workspace.Shutdown(); workspace=new Workspace(this,folder,Emit); }
        async void Initialize(object sender,EventArgs e) {
            try {
                var control=WebViewBindings.Create(Path.Combine(Program.Data,"Browser"));
                control.Dock=DockStyle.Fill;Controls.Add(control);
                dynamic browser=control;
                await (Task)browser.EnsureCoreWebView2Async(null);
                if(IsDisposed)return;
                core=browser.CoreWebView2;
                core.Settings.AreHostObjectsAllowed=false;
                core.Settings.AreDevToolsEnabled=false;
                core.Settings.IsZoomControlEnabled=false;
                // The workspace is a local editor. Browser reload and navigation shortcuts
                // must not discard a draft or repeat an in-progress import.
                core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                Hook((object)core,"NavigationStarting",this,"Navigating");
                Hook((object)core,"NewWindowRequested",this,"NewWindow");
                Hook((object)core,"NavigationCompleted",this,"Loaded");
                Hook((object)core,"WebMessageReceived",this,"Message");
                if(test==null) BindWorkspace(Program.Data);
                else await test.Start(this,(object)core,control);
                core.Navigate(page);control.BringToFront();
            } catch(Exception ex) { Failed(ex); }
        }
        internal void Failed(Exception ex) {
            if(IsDisposed)return;
            if(test!=null){test.Error(ex.ToString());Close();return;}
            status.BringToFront();
            status.Text="工作台无法加载，请确认已安装 Microsoft Edge WebView2 Evergreen Runtime（x64）。\r\n\r\n"+ex.GetBaseException().Message;
        }
        public void Loaded(object sender,EventArgs args) {
            dynamic e=args;
            if(!e.IsSuccess){if(e.WebErrorStatus.ToString()!="OperationCanceled")Failed(new IOException(e.WebErrorStatus.ToString()));return;}
            loaded=true;
            if(test!=null)BeginInvoke(new Action(async()=>{try{await test.PageLoaded();}catch(Exception ex){Failed(ex);}}));
        }
        public void Navigating(object sender,EventArgs args) {
            dynamic e=args;
            if(!SamePage((string)e.Uri)||(loaded&&test==null))e.Cancel=true;
        }
        bool SamePage(string url) {
            Uri parsed;
            return Uri.TryCreate(url,UriKind.Absolute,out parsed)&&parsed==new Uri(page);
        }
        public void NewWindow(object sender,EventArgs args){((dynamic)args).Handled=true;}
        public void Message(object sender,EventArgs args) {
            dynamic e=args;
            if(!SamePage((string)e.Source)||IsDisposed||Disposing)return;
            string message=e.WebMessageAsJson;
            BeginInvoke(new Action(async()=>{
                if(IsDisposed||Disposing)return;
                try {
                    if(test!=null)await test.Handle(workspace,message);
                    else await workspace.Handle(message);
                } catch(Exception ex){Failed(ex);}
            }));
        }
        void Emit(string name,object value) {
            if(!IsDisposed&&!Disposing) {
                if(test!=null)test.Notice(name,value);
                core.PostWebMessageAsJson(Workspace.Json.Serialize(new object[]{name,value}));
            }
        }
    }
}
