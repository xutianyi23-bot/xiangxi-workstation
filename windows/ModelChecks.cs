// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Map = System.Collections.Generic.Dictionary<string, object>;

namespace Xiangxi {
    // In-memory transport. Never opens a socket, consults user settings or uses an account.
    internal sealed class ModelChecks : HttpMessageHandler {
        string route,body;
        bool keyed,authenticated,wait;
        HttpStatusCode status=HttpStatusCode.OK;
        internal string Reply="{}";
        static void Check(bool condition,string reason) {if(!condition)throw new InvalidDataException("模型接口测试 "+reason);}
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token) {
            Check(request.RequestUri.Host=="mock.invalid","请求主机有误");
            route=request.Method+" "+request.RequestUri.AbsolutePath;
            body=request.Content==null?"":await request.Content.ReadAsStringAsync();
            if(keyed) {
                authenticated=route.EndsWith("/messages",StringComparison.Ordinal)?
                    request.Headers.Contains("anthropic-version")&&request.Headers.Contains("x-api-key")&&
                    request.Headers.GetValues("x-api-key").Single()=="fixture" && request.Headers.Authorization==null :
                    request.Headers.Authorization!=null&&request.Headers.Authorization.ToString()=="Bearer fixture";
            }
            if(wait)await Task.Delay(15000,token);
            return new HttpResponseMessage(status){Content=new StringContent(Reply,Encoding.UTF8,"application/json")};
        }
        internal static async Task Run(string root,Action<string> log,bool onWindows) {
            var transport=new ModelChecks{keyed=onWindows};
            using(var client=new HttpClient(transport)) {
                var folder=Directory.CreateDirectory(Path.Combine(root,"模型接口")).FullName;
                string last="",eventName="",usage="";
                var ws=new Workspace(null,folder,(name,data)=>{
                    if(name=="modelUsage"){usage=Workspace.Json.Serialize(data);return;}
                    eventName=name;last=Workspace.Json.Serialize(data);
                },client);
                var services=new[]{"chat","responses","anthropic"}.Select(x=>new Map{
                    {"name","测试"},{"id",x},{"format",x},{"base","https://mock.invalid/v1"},{"models",new[]{"example"}}}).ToArray();
                object state=new {version=Program.Paper?1:5,papers=new[]{new {id="test"}},projects=new object[0],
                    tasks=new object[0],personal=new object[0],providers=services};
                await ws.Handle(Workspace.Json.Serialize(new {op="save",state,saveRevision=1}));
                Check(eventName=="saved","模拟服务商未保存");
                foreach(var provider in services) {
                    string format=Workspace.Str(provider,"format");
                    if(onWindows)ws.StoreKey(provider,"fixture");
                    transport.Reply="{\"data\":[{\"id\":\"example\"}]}";
                    await ws.Handle(Workspace.Json.Serialize(new {op="modelList",provider=format}));
                    Check(transport.route=="GET /v1/models"&&eventName=="modelList"&&last.Contains("example"),"模型列表 "+format);
                    string end=format=="chat"?"chat/completions":format=="anthropic"?"messages":"responses";
                    transport.Reply=(format=="chat"?"{\"choices\":[{\"message\":{\"content\":\"样稿\"}}]":
                        format=="anthropic"?"{\"content\":[{\"type\":\"text\",\"text\":\"样稿\"}]":
                        "{\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"样稿\"}]}]")+
                        ",\"usage\":{\"input_tokens\":5,\"output_tokens\":8}}";
                    usage="";transport.authenticated=false;
                    var job=new {op="workflowAI",kind=onWindows?"stationScreen":"paperStationTest",provider=format,
                        model="example",requestID="mock",context="段落 2026"};
                    await ws.Handle(Workspace.Json.Serialize(job));
                    Check(transport.route=="POST /v1/"+end&&transport.body.Contains("2026")&&!transport.body.Contains("fixture"),"消息体 "+format);
                    Check(!onWindows||transport.authenticated,"凭据头 "+format);
                    Check(eventName=="batchRPC"&&last.Contains("样稿")&&usage.Contains("13"),"回传与用量 "+format+" "+last);
                }
                string ask=Workspace.Json.Serialize(new {op="workflowAI",kind="paperStationTest",provider="responses",
                    model="example",requestID="check",context="测试"});
                foreach(var check in new[] {
                    new {code=400,json="maximum context length",hint="上下文"},
                    new {code=413,json="",hint="上下文"},
                    new {code=429,json="",hint="限流"},
                    new {code=302,json="",hint="HTTP 302"},
                    new {code=200,json="<html>login</html>",hint="服务商"},
                    new {code=200,json="{\"error\":{\"message\":\"private text\"}}",hint="未完成请求"},
                    new {code=200,json="{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"}}",hint="长度上限"},
                    new {code=200,json="{\"status\":\"incomplete\"}",hint="未完成输出"}
                }) {
                    transport.status=(HttpStatusCode)check.code;transport.Reply=check.json;
                    await ws.Handle(ask);
                    Check(eventName=="batchRPC"&&last.Contains(check.hint)&&!last.Contains("private text"),"错误处理 "+check.code+" "+last);
                }
                transport.wait=true;
                Task pending=ws.Handle(ask);
                await ws.Handle("{\"op\":\"cancelModel\",\"requestID\":\"check\"}");
                await pending;
                Check(last.Contains("取消"),"停止未完成的请求");
                transport.wait=false;transport.Reply="{\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"again\"}]}]}";
                await ws.Handle(ask);
                Check(last.Contains("again"),"取消后重试");
                if(onWindows){
                    var files=Directory.GetFiles(Path.Combine(folder,"Credentials"));
                    Check(files.Length==3&&!files.Any(f=>Encoding.UTF8.GetString(File.ReadAllBytes(f)).Contains("fixture")),"凭据存储");
                    await ws.Handle(Workspace.Json.Serialize(new {op="save",saveRevision=2,state=new {version=Program.Paper?1:5,
                        papers=new[]{new {id="test"}},projects=new object[0],tasks=new object[0],personal=new object[0],providers=new object[0]}}));
                    Check(files.All(f=>!File.Exists(f)),"移除服务商后清理凭据");
                }
                ws.Shutdown();
                log("本地模拟三种模型协议、模型列表、用量、限流、截断、取消与重试"+(onWindows?"、Windows 凭据加解密和清理":"")+"通过");
            }
        }
    }
}
