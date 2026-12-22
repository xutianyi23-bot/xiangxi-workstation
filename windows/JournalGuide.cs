// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Net;
using System.Threading.Tasks;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class Workspace {
        internal static string GuideText(string html) {
            var limit=TimeSpan.FromSeconds(2);
            var cleaned=Regex.Replace(html,@"<(script|style|nav|footer)\b[^>]*>.*?</\1\s*>"," ",RegexOptions.IgnoreCase|RegexOptions.Singleline,limit);
            string text=WebUtility.HtmlDecode(Regex.Replace(cleaned,@"<[^>]+>"," ",RegexOptions.None,limit));
            text=Regex.Replace(text,@"\s+"," ").Trim();
            if(text.Length<600||!Regex.IsMatch(text,"author|投稿|作者",RegexOptions.IgnoreCase)||!Regex.IsMatch(text,"manuscript|submission|稿件",RegexOptions.IgnoreCase))
                throw new InvalidDataException("页面缺少可确认的投稿须知。");
            return text.Substring(0,Math.Min(30000,text.Length));
        }
        static async Task<object> AuthorGuide(string query) {
            var urls=new List<string>();string key=Compact(query);
            var acs=new Dictionary<string,string>{
                {"journaloftheamericanchemicalsociety","jacsat"},{"jacs","jacsat"},{"langmuir","langd5"},
                {"analyticalchemistry","ancham"},{"environmentalsciencetechnology","esthag"},{"acsnano","ancac3"},{"chemistryofmaterials","cmatex"}
            };
            if(acs.ContainsKey(key))urls.Add("https://researcher-resources.acs.org/publish/author_guidelines?coden="+acs[key]);
            if(urls.Count==0)try {
                var data=await AcademicJSON("https://doaj.org/api/search/journals/"+Encode(query)+"?pageSize=12");
                foreach(var result in Rows(data,"results")) {
                    var info=Get(result,"bibjson") as Map;
                    if(Compact(Str(info,"title"))!=key&&Str(info,"pissn")!=query&&Str(info,"eissn")!=query)continue;
                    foreach(var link in new[]{Str(Get(info,"ref") as Map,"author_instructions"),Str(Get(info,"author_instructions") as Map,"url")})
                        if(link.StartsWith("https://"))urls.Add(link);
                }
            }catch(Exception){}
            if(urls.Count==0)try {
                var journals=await Cross("journals?rows=12&query="+Encode(query));
                var journal=journals.FirstOrDefault(j=>Compact(Str(j,"title"))==key||Items(Get(j,"ISSN")).Contains(query));
                var publisher=Str(journal,"publisher").ToLowerInvariant();
                var slug=Regex.Replace(Str(journal,"title").ToLowerInvariant(),"[^a-z0-9]+","-").Trim('-');
                var ids=Items(Get(journal,"ISSN")).OfType<string>().Where(ISSN).Take(2).ToArray();
                if(publisher.Contains("royal society of chemistry"))urls.Add("https://www.rsc.org/publishing/publish-with-us/publish-a-journal-article/"+slug);
                if(publisher.Contains("elsevier"))urls.Add("https://www.sciencedirect.com/journal/"+slug+"/publish/guide-for-authors");
                if(publisher.Contains("wiley"))foreach(var id in ids)urls.Add("https://onlinelibrary.wiley.com/page/journal/"+id.Replace("-","")+"/homepage/forauthors.html");
                if(publisher.Contains("springer")&&ids.Length>0) {
                    var papers=await Cross("journals/"+ids[0]+"/works?rows=8");
                    foreach(var paper in papers) {
                        var match=Regex.Match(Str(paper,"DOI"),@"^10\.1007/s(\d+)-");
                        if(match.Success){urls.Add("https://link.springer.com/journal/"+match.Groups[1].Value.TrimStart('0')+"/submission-guidelines");break;}
                    }
                }
            }catch(Exception){}
            foreach(var url in urls.Distinct().Take(2))try {
                var raw=await Academic(url,"text/html",15,8);
                var text=GuideText(Encoding.UTF8.GetString(raw));
                return new{url,text};
            }catch(Exception){}
            throw new InvalidDataException("未找到可核验的官方投稿须知。可稍后重试，或继续使用已学习的同刊格式。");
        }
        internal async Task<object> Journal(Map m) {
            var query=Str(m,"query").Trim();var op=Str(m,"op");
            if(op=="journalFullText")return await JournalFull(m);
            if(op=="journalFigure")return await JournalFigure(Attachment("References",Str(m,"file")));
            if(query.Length==0||query.Length>2048||query.Any(Char.IsControl))throw new InvalidDataException("请检查检索词。");
            switch(op) {
            case "journalNames":return await JournalNames(m,query);
            case "journalGuide":return await AuthorGuide(query);
            case "journalCatalog":case "journalCatalogPage":return await JournalPage(m,query);
            case "paperEvidence":return await Evidence(query);
            case "verifyPaper":return await Verify(query);
            case "formatDOI":return await Bibliography(m,query);
            default:throw new InvalidDataException("无法识别期刊请求。");
            }
        }
    }
}
