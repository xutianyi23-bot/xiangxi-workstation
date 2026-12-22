// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        internal static Map InvokeMail(string method,params object[] args) {
            var reader=Assembly.LoadFrom(Path.Combine(Program.Root,"Mail","Xiangxi.Mail.dll")).GetType("Xiangxi.Mail.Reader",true);
            return (Map)reader.GetMethod(method).Invoke(null,args);
        }
        internal string MailKey(string host,int port,string user) {
            if(!Regex.IsMatch(host,@"^[a-z0-9.-]{1,253}$",RegexOptions.IgnoreCase)||Uri.CheckHostName(host)==UriHostNameType.Unknown||
                port<1||port>65535||String.IsNullOrWhiteSpace(user)||user.Length>320||Regex.IsMatch(user,@"[\r\n\0]"))
                throw new InvalidDataException("邮箱服务器、端口或账号无效。");
            var key=Digest(Encoding.UTF8.GetBytes(host.ToLowerInvariant()+"\n"+port+"\n"+user));
            return Path.Combine(root,"Credentials","mail-"+key+".bin");
        }
        bool SaveMailKey(string host,int port,string user,string file) {
            using(var dialog=new Form{Text="收件箱 · 客户端授权码",ClientSize=new Size(510,164),StartPosition=FormStartPosition.CenterParent,
                MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog})
            using(var label=new Label{Left=14,Top=10,Width=480,Height=66,UseMnemonic=false,
                Text=user+"  ·  "+host+":"+port+"\r\n仅在当前 Windows 账户加密保存。通过 TLS 只读访问收件箱。\r\n请使用客户端授权码，不要输入邮箱网页登录密码。"})
            using(var box=new TextBox{Left=14,Top=78,Width=479,UseSystemPasswordChar=true})
            using(var yes=new Button{Left=234,Top=119,Width=80,Text="保存",DialogResult=DialogResult.OK})
            using(var no=new Button{Left=323,Top=119,Width=80,Text="移除",DialogResult=DialogResult.No})
            using(var cancel=new Button{Left=412,Top=119,Width=80,Text="取消",DialogResult=DialogResult.Cancel}) {
                dialog.Controls.AddRange(new Control[]{label,box,yes,no,cancel});
                dialog.AcceptButton=yes;dialog.CancelButton=cancel;dialog.ActiveControl=box;
                var choice=dialog.ShowDialog(window);
                if(choice==DialogResult.No){
                    if(File.Exists(file))File.Delete(file);emit("providerNotice","当前邮箱授权码已移除。");return false;
                }
                if(choice!=DialogResult.OK)return false;
                if(String.IsNullOrWhiteSpace(box.Text))throw new InvalidDataException("请输入客户端授权码。");
                var bytes=Encoding.UTF8.GetBytes(box.Text);
                try{Atomic(file,ProtectedData.Protect(bytes,null,DataProtectionScope.CurrentUser));}
                finally{Array.Clear(bytes,0,bytes.Length);box.Clear();}
                return true;
            }
        }
        async Task Inbox(Map m) {
            if(Program.Paper)throw new InvalidOperationException("请在主工作站中设置收件箱。");
            string host=Str(m,"host").Trim(),user=Str(m,"user").Trim(),id=Str(m,"requestID");
            int port;Int32.TryParse(Convert.ToString(Get(m,"port")),out port);
            string key=MailKey(host,port,user);
            if(Str(m,"op")=="mailCredential"){Reply(id,SaveMailKey(host,port,user,key));return;}
            if(!File.Exists(key))throw new FileNotFoundException("请先为当前邮箱保存客户端授权码。");
            uint cursor;UInt32.TryParse(Convert.ToString(Get(m,"cursor")),out cursor);
            var result=await Task.Run(()=>{
                var bytes=ProtectedData.Unprotect(File.ReadAllBytes(key),null,DataProtectionScope.CurrentUser);
                try{
                    return InvokeMail("Read",host,port,user,Encoding.UTF8.GetString(bytes),Str(m,"epoch"),cursor);
                } catch(TargetInvocationException ex){
                    var error=ex.GetBaseException();
                    if(error is OperationCanceledException)throw new IOException("读取收件箱超时，请稍后重试。");
                    if(error.GetType().Name.Contains("Authentication"))throw new IOException("邮箱认证未通过，请检查账号、客户端授权码及 TLS 服务设置。");
                    throw new IOException("读取邮件失败，请检查 TLS 服务器、网络及收件箱权限。原有邮件保留。");
                }finally{Array.Clear(bytes,0,bytes.Length);}
            });
            Reply(id,result);
        }
    }
}
