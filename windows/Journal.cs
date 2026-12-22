// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        const string CrossURL="https://api.crossref.org/",PmcURL="https://www.ebi.ac.uk/europepmc/webservices/rest/";
        // Limit records to fields consumed by CatalogRow. Full reference lists can
        // dominate both download size and JSON deserialization time.
        internal const string CrossFields="&select=DOI,title,container-title,ISSN,published,issued,author,link,license,update-to,abstract,volume,issue,page";
        internal sealed class CatalogHttpException : IOException {
            internal readonly int Status;
            internal CatalogHttpException(string host,int status):base(host+" 返回 HTTP "+status+"，请稍后重试。"){Status=status;}
        }
        static readonly HttpClient publicClient=new HttpClient(new HttpClientHandler {
            AllowAutoRedirect=false,UseCookies=false,AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate
        }) {Timeout=TimeSpan.FromSeconds(28)};
        static string Encode(string text){return Uri.EscapeDataString(text);}
        static string Compact(string text){return Regex.Replace(text.ToLowerInvariant(),@"[^\p{L}\p{Nd}]","");}
        static bool ISSN(string value){return Regex.IsMatch(value,@"^\d{4}-\d{3}[\dxX]$");}
        internal static string DoiPath(string input) {
            string doi=Regex.Replace(input.Trim(),@"^(?:doi:\s*|https?://(?:dx\.)?doi\.org/)","",RegexOptions.IgnoreCase);
            if(doi.Length>500||!Regex.IsMatch(doi,@"^10\.\d{4,9}/\S+$")||doi.Contains("\\")||doi.Split('/').Any(s=>s==".."||s=="."||s.Any(Char.IsControl)))
                throw new InvalidDataException("请填写正确的 DOI。");
            return String.Join("/",doi.Split('/').Select(Encode));
        }
        internal static bool PublicAddress(IPAddress value) {
            if(value.IsIPv4MappedToIPv6)value=value.MapToIPv4();
            var b=value.GetAddressBytes();
            if(IPAddress.IsLoopback(value))return false;
            if(b.Length==16)return (b[0]&224)==32;
            return !(b[0]==0||b[0]==10||b[0]==127||b[0]>=224||b[0]==169&&b[1]==254||
                b[0]==172&&b[1]>=16&&b[1]<=31||b[0]==192&&b[1]==168||b[0]==100&&b[1]>=64&&b[1]<=127||
                b[0]==198&&(b[1]==18||b[1]==19));
        }
        static async Task ValidatePublic(Uri url) {
            if(url==null||!url.IsAbsoluteUri||url.Scheme!="https"||url.UserInfo!=""||url.Port!=443||
                url.HostNameType!=UriHostNameType.Dns||!url.Host.Contains(".")||url.Host.EndsWith(".local")||url.Host.EndsWith(".localhost"))
                throw new InvalidDataException("期刊资源必须使用公开的 HTTPS 地址。");
            var hosts=await Dns.GetHostAddressesAsync(url.DnsSafeHost);
            if(hosts.Length==0||hosts.Any(ip=>!PublicAddress(ip)))throw new InvalidDataException("期刊资源地址不是公网地址，请使用本机 PDF 进行导入。");
        }
        // Anonymous requests only. Never reuse provider tokens, VPN cookies or
        // browser history for a URL obtained from bibliographic metadata.
        static async Task<byte[]> Academic(string url,string accept,int seconds=20,int maxMB=12) {
            var current=new Uri(url);
            using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(seconds))) {
                var token=timeout.Token;
                for(int hop=0;hop<=5;hop++) {
                    if(hop>0||!(url.StartsWith(CrossURL)||url.StartsWith(PmcURL)||url.StartsWith("https://doi.org/")||url.StartsWith("https://doaj.org/")))
                        await ValidatePublic(current);
                    using(var request=new HttpRequestMessage(HttpMethod.Get,current)){
                        request.Headers.UserAgent.ParseAdd("Xiangxi/1.0 (Windows; academic reference manager)");
                        request.Headers.Accept.ParseAdd(accept);
                        using(var response=await publicClient.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,token)) {
                            int status=(int)response.StatusCode;
                            if(status>=300&&status<=399&&response.Headers.Location!=null) {
                                current=new Uri(current,response.Headers.Location);continue;
                            }
                            if(!response.IsSuccessStatusCode)throw new CatalogHttpException(current.Host,status);
                            long limit=maxMB*1024L*1024;
                            if(response.Content.Headers.ContentLength>limit)throw new InvalidDataException("在线资料超过大小限制。");
                            using(var stream=await response.Content.ReadAsStreamAsync())
                            using(var buffer=new MemoryStream())
                            using(token.Register(()=>stream.Dispose())){
                                byte[] bytes=new byte[65536];int n;
                                while((n=await stream.ReadAsync(bytes,0,bytes.Length,token))>0){
                                    if(buffer.Length+n>limit)throw new InvalidDataException("在线资料超过大小限制。");
                                    buffer.Write(bytes,0,n);
                                }
                                return buffer.ToArray();
                            }
                        }
                    }
                }
                throw new IOException("期刊资源跳转次数过多，请从机构访问窗口打开。");
            }
        }
        static async Task<Map> AcademicJSON(string url) {
            var data=await Academic(url,"application/json");
            var parsed=Json.Deserialize<Map>(Encoding.UTF8.GetString(data).TrimStart('\ufeff'));
            if(parsed==null)throw new InvalidDataException("目录未返回可用数据。");
            return parsed;
        }
        static readonly SemaphoreSlim CrossQueue=new SemaphoreSlim(1,1);
        static readonly System.Diagnostics.Stopwatch CrossClock=new System.Diagnostics.Stopwatch();
        static async Task<Map[]> Cross(string path) {
            // One outstanding anonymous Crossref catalogue lookup at a time.
            // Do not queue many slow requests behind a failing service.
            if(!await CrossQueue.WaitAsync(TimeSpan.FromSeconds(24)))throw new TimeoutException("Crossref 正忙，请稍后重试。");
            Map response;
            try {
                if(CrossClock.IsRunning&&CrossClock.ElapsedMilliseconds<1100)
                    await Task.Delay(Math.Max(1,1100-(int)CrossClock.ElapsedMilliseconds));
                CrossClock.Restart();
                response=await AcademicJSON(CrossURL+path);
            } finally {CrossQueue.Release();}
            var message=Get(response,"message") as Map;
            if(Get(message,"items")==null)throw new InvalidDataException("Crossref 未返回题录列表。");
            return Rows(message,"items").ToArray();
        }
        static async Task<object> JournalNames(Map m,string query) {
            var prefixes=Items(Get(m,"prefixes")).OfType<string>().Where(s=>Regex.IsMatch(s,@"^10\.\d{4,9}$")).Distinct().Take(32).ToArray();
            var filters=new List<string>{"type:journal-article"};filters.AddRange(prefixes.Select(v=>"prefix:"+v));
            bool issn=ISSN(query);
            if(issn)filters.Add("issn:"+query);
            var works=prefixes.Length>0||issn;
            string path=works?"works?rows=65&select=container-title,ISSN&filter="+Encode(String.Join(",",filters))+(issn?"":"&query.container-title="+Encode(query)):
                "journals?rows=20&query="+Encode(query);
            var rows=await Cross(path);
            return rows.Select(r=>new{title=works?Items(Get(r,"container-title")).OfType<string>().FirstOrDefault():Str(r,"title"),
                issns=Items(Get(r,"ISSN")).OfType<string>().Where(ISSN).ToArray()})
                .Where(row=>!String.IsNullOrWhiteSpace(row.title)).GroupBy(row=>Compact(row.title))
                .Select(group=>new{title=group.First().title,issns=group.SelectMany(item=>item.issns).Distinct().ToArray()}).ToArray();
        }
        internal static Map[] MatchJournal(IEnumerable<Map> records,bool cross,string journal,string[] issns) {
            var rows=new List<Map>();
            foreach(var item in records) {
                var row=CatalogRow(item,cross);
                if(Str(row,"title")==""||Compact(Str(row,"journal"))!=Compact(journal)&&
                    !Str(row,"issn").Split(',').Intersect(issns,StringComparer.OrdinalIgnoreCase).Any())continue;
                row["verifiedJournal"]=journal;rows.Add(row);
            }
            return rows.ToArray();
        }
        sealed class PageChunk {
            internal Map[] Items=new Map[0];
            internal object Next;
            internal string Issue;
        }
        static string CatalogIssue(Exception ex) {
            var http=ex as CatalogHttpException;
            if(http!=null)return http.Status==429?"（429 限流）":"（HTTP "+http.Status+"）";
            if(ex is OperationCanceledException || ex is ObjectDisposedException || ex is TimeoutException)return "（请求超时）";
            if(ex is HttpRequestException||ex is WebException)return "（网络连接失败）";
            if(ex is InvalidDataException||ex is ArgumentException||ex is InvalidOperationException)return "（返回格式异常）";
            return "（未能读取数据）";
        }
        internal static async Task<Map[]> CrossPage(string journal,string[] ids,int offset,Func<string,Task<Map[]>> fetch) {
            string shared="?rows=30&sort=published&order=desc&filter=type:journal-article";
            string tail="&offset="+offset;
            string clause=ids.Length!=0?",issn:"+ids[0]:"&query.container-title="+Encode(journal);
            string primary="works"+shared+clause+tail+CrossFields;
            try { return await fetch(primary); }
            catch(Exception ex) {
                var status=ex as CatalogHttpException;
                // The caller keeps the cursor on errors. Do not retry an access denial
                // or rate limit. Fall back once on a transport or temporary server error.
                if(status!=null) {
                    if(status.Status!=408&&status.Status!=502&&status.Status!=503&&status.Status!=504)throw;
                } else if(!(ex is HttpRequestException||ex is OperationCanceledException||ex is WebException||ex is IOException||ex is ObjectDisposedException))throw;
            }
            await Task.Delay(1150);
            string path=ids.Length!=0?"journals/"+ids[0]+"/works":"works";
            return await fetch(path+shared+tail+(ids.Length==0?clause:"")+CrossFields);
        }
        static async Task<PageChunk> FetchChunk(bool cross,string journal,string[] ids,Map cursor) {
            string key=cross?"cross":"pmc";
            var block=new PageChunk();
            object start=cursor==null?(cross?(object)0:"*"):Get(cursor,key);
            if(start==null)return block;
            try {
                Map[] items;
                if(cross){
                    int offset;
                    if(!Int32.TryParse(Convert.ToString(start),out offset)||offset<0||offset>9970)return block;
                    items=await CrossPage(journal,ids,offset,Cross);
                    if(items.Length==30)block.Next=offset+30;
                }else{
                    string marker=start as string;
                    if(String.IsNullOrEmpty(marker)||marker.Length>6000)return block;
                    string query=ids.Length==0?"JOURNAL:\""+journal.Replace('"',' ')+"\"":"("+String.Join(" OR ",ids.Select(v=>"ISSN:"+v))+")";
                    var response=await AcademicJSON(PmcURL+"search?format=json&resultType=core&pageSize=30&cursorMark="+Encode(marker)+"&query="+Encode(query+" AND OPEN_ACCESS:Y"));
                    items=Rows(Get(response,"resultList") as Map,"result").ToArray();
                    string next=Str(response,"nextCursorMark");
                    if(next!=""&&next!=marker&&items.Length==30)block.Next=next;
                }
                block.Items=MatchJournal(items,cross,journal,ids);
            }catch(Exception ex){
                block.Issue=(cross?"Crossref":"Europe PMC")+" 目录暂时不可用"+CatalogIssue(ex);block.Next=start;
            }
            return block;
        }
        static async Task<object> JournalPage(Map m,string journal) {
            string[] ids=Items(Get(m,"issns")).OfType<string>().Where(ISSN).Select(s=>s.ToUpperInvariant()).Distinct().OrderBy(s=>s).Take(12).ToArray();
            var cursor=Get(m,"cursor") as Map;
            var both=await Task.WhenAll(FetchChunk(false,journal,ids,cursor),FetchChunk(true,journal,ids,cursor));
            var next=new Map();var issues=both.Select(x=>x.Issue).Where(x=>x!=null).ToArray();
            if(both[0].Next!=null)next["pmc"]=both[0].Next;
            if(both[1].Next!=null)next["cross"]=both[1].Next;
            if(issues.Length>0&&issues.Length==(cursor==null?2:cursor.Count))throw new IOException(String.Join("，",issues));
            var rows=both.SelectMany(x=>x.Items).ToArray();
            if(Str(m,"op")=="journalCatalog")return rows;
            return new{rows,next,issues};
        }
        static async Task<object> Evidence(string query) {
            var hits=new List<Map>();Exception error=null;
            try{
                var works=await Cross("works?rows=18&filter=type:journal-article&query.bibliographic="+Encode(query));
                hits.AddRange(works.Select(x=>CatalogRow(x,true)));
            }catch(Exception ex){error=ex;}
            if(hits.Count(x=>Str(x,"note")!="")<8)try {
                var result=await AcademicJSON(PmcURL+"search?format=json&resultType=core&pageSize=12&query="+Encode(query));
                hits.AddRange(Rows(Get(result,"resultList") as Map,"result").Select(x=>CatalogRow(x,false)));
            }catch{if(hits.Count==0){if(error!=null)throw error;throw;}}
            return hits.Where(x=>Str(x,"title")!=""&&Str(x,"notice")!="yes").ToArray();
        }
        internal static string OpenArticle(byte[] bytes) {
            var settings=new XmlReaderSettings {DtdProcessing=DtdProcessing.Ignore,XmlResolver=null,MaxCharactersInDocument=16000000};
            XDocument doc;
            using(var reader=XmlReader.Create(new MemoryStream(bytes),settings))doc=XDocument.Load(reader);
            var article=doc.Descendants().FirstOrDefault(n=>n.Name.LocalName=="article");
            if(article==null||Regex.IsMatch((string)article.Attribute("article-type")??"","^(correction|retraction|editorial|expression-of-concern|addendum)$",RegexOptions.IgnoreCase))
                throw new InvalidDataException("未取得可用的研究论文。");
            var body=article.Descendants().FirstOrDefault(n=>n.Name.LocalName=="body");
            if(body==null)throw new InvalidDataException("未取得全文正文。");
            var blocks=new[]{"title","p","article-title","ref","mixed-citation","element-citation"};
            var parts=article.Descendants().Where(x=>blocks.Contains(x.Name.LocalName)&&!x.Ancestors().Any(a=>blocks.Contains(a.Name.LocalName))).Select(x=>x.Value.Trim());
            string text=String.Join("\n\n",parts.Where(s=>s!=""));
            if(body.Value.Trim().Length<300||text.Length<500)throw new InvalidDataException("正文过短，请核对来源。");
            return text;
        }
        async Task<object> JournalFull(Map m) {
            string pmc=Str(m,"pmc"),url=Str(m,"pdf");
            bool open=Regex.IsMatch(pmc,@"^PMC\d{1,15}$");
            if(url!="") {
                try {
                    var data=await Academic(url,"application/pdf",open?8:25,128);
                    string file;
                    using(var input=new MemoryStream(data))file=await ArchivePDF(input,Path.Combine(root,"References"),CancellationToken.None);
                    string path=Attachment("References",file);
                    try {await Task.Run(()=>DocumentText.Pdf(path));return new{file};}
                    catch {File.Delete(path);throw;}
                } catch {if(!open)throw;}
            }
            if(!open)throw new InvalidDataException("没有可用的开放全文。");
            string text=null;
            foreach(string endpoint in new[]{PmcURL+pmc+"/fullTextXML","https://pmc.ncbi.nlm.nih.gov/api/oai/v1/mh/?verb=GetRecord&identifier=oai%3Apubmedcentral.nih.gov%3A"+pmc.Substring(3)+"&metadataPrefix=pmc"}) {
                try{text=OpenArticle(await Academic(endpoint,"application/xml",16));break;}
                catch(Exception ex){if(ex.Message.Contains("429"))throw;}
            }
            if(text==null)throw new InvalidDataException("未取得可公开使用的完整正文，可以手动导入已获授权的 PDF。");
            string key=Guid.NewGuid()+".txt";Atomic(Attachment("References",key),Encoding.UTF8.GetBytes(text));
            return new{file=key};
        }
        static async Task<object> Verify(string query) {
            var data=await AcademicJSON(CrossURL+"works/"+DoiPath(query));
            var source=Get(data,"message") as Map;
            if(source==null)throw new InvalidDataException("未检索到可核对的题录。");
            var row=CatalogRow(source,true);
            if(Str(row,"title")==""||!DoiPath(Str(row,"doi")).Equals(DoiPath(query),StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("题录和请求的 DOI 不一致，请核对原文。");
            return row;
        }
        static async Task<string> Bibliography(Map m,string query) {
            string style=Str(m,"style");
            if(!Regex.IsMatch(style,"^[a-z0-9][a-z0-9-]{0,180}$"))throw new InvalidDataException("CSL 样式标识无效。");
            string accept="text/x-bibliography; style="+style+"; locale="+(Str(m,"lang")=="中文"?"zh-CN":"en-US");
            var text=Encoding.UTF8.GetString(await Academic("https://doi.org/"+DoiPath(query),accept)).Trim();
            if(text.Length==0||text.Length>30000||text.StartsWith("<")||text.StartsWith("{"))throw new InvalidDataException("未返回指定格式引文。");
            return text;
        }
    }
}
