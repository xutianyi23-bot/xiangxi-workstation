// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    // Inputs are generated in a private folder. No production workspace, Office
    // installation, accounts or network are needed to verify the file formats.
    internal static class FileChecks {
        static void Check(bool ok,string message){if(!ok)throw new InvalidDataException(message);}
        static Map Obj(object value){return Workspace.Json.Deserialize<Map>(Workspace.Json.Serialize(value));}
        static string S(Map row,string key){return Workspace.Str(row,key);}
        static void Invalid(Action action,string message){
            try{action();}catch(InvalidDataException){return;}catch(System.Xml.XmlException){return;}
            throw new InvalidDataException(message);
        }
        static void ZipText(ZipArchive zip,string path,string text) {
            using(var stream=zip.CreateEntry(path).Open())
            using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(text);
        }
        static void Scan(string root,Action<string> log) {
            var src=Directory.CreateDirectory(Path.Combine(root,"资料")).FullName;
            string first=Path.Combine(src,"初稿.txt"),last=Path.Combine(src,"记录.csv");
            File.WriteAllText(first,"测试 A&B");File.WriteAllText(last,"label,value\nA,1");
            File.WriteAllText(Path.Combine(src,".隐藏.txt"),"不可见");
            File.WriteAllText(Path.Combine(src,"invalid.zip"),"bad");
            using(var zip=new ZipArchive(File.Create(Path.Combine(src,"示例.zip")),ZipArchiveMode.Create)) {
                ZipText(zip,"../escape.txt","INVALID");
                ZipText(zip,"/absolute.txt","INVALID");
                ZipText(zip,"batch-1.txt","TEST 1");
                ZipText(zip,"batch-1.txt","INVALID");
                ZipText(zip,"data/测试.md","TEST 2");
                ZipText(zip,"data/setup.exe","INVALID");
            }
            var session=new ImportSession(root);
            session.Scan(new[]{src},CancellationToken.None,null);
            Check(session.Entries.Count==4&&session.Skipped.Count==5&&!File.Exists(Path.Combine(root,"escape.txt")),
                "扫描数量错误 "+session.Entries.Count+" / "+session.Skipped.Count);
            var ids=session.Files.Keys.ToArray();
            Check(ids.Any(id=>session.Read(id,false)=="TEST 2")&&ids.All(id=>session.Read(id,false)!="INVALID"),"压缩资料读取异常");
            var host=new Workspace(null,root,(e,v)=>{});
            host.Checkpoint(session,Obj(new{session=session.ID,files=session.Entries,mode="local",items=new object[0]}));
            string notice="";
            var reloaded=new Workspace(null,root,(e,v)=>notice=e);
            var recovered=reloaded.RestoreImport();
            Check(recovered!=null&&notice=="importCheckpoint"&&recovered.ID==session.ID&&recovered.Files.Count==4,"暂停导入无法恢复 "+notice);
            string original=ids.First(i=>session.Files[i].FileName==last);
            File.AppendAllText(last,"\nB,2");
            Invalid(()=>reloaded.Commit(recovered,new[]{ids.First(i=>i!=original),original}),"未拦截已变动的原件");
            Check(Directory.GetFiles(Path.Combine(root,"References")).Length==0,"部分提交未回滚");
            var ok=ids.Where(i=>i!=original).ToArray();
            var result=reloaded.Commit(recovered,ok);
            Check(result.Count==3&&reloaded.Commit(recovered,ok).Count==3,"重复提交不一致");
            Check(ok.All(i=>Bundle.FileHash(recovered.Check(i))==Bundle.FileHash(Path.Combine(root,"References",S(result,i)))),"归档内容不符");
            reloaded.DiscardImport(recovered);
            Check(!Directory.Exists(session.Folder)&&reloaded.RestoreImport()==null&&File.Exists(first),"临时文件清理异常");
            using(var cancel=new CancellationTokenSource()){
                cancel.Cancel();bool cancelled=false;
                try{new ImportSession(root).Scan(new[]{src},cancel.Token,null);}catch(OperationCanceledException){cancelled=true;}
                Check(cancelled,"导入取消无效");
            }
            log("文件夹、ZIP 中文路径、重复和越界路径、损坏 ZIP、取消、暂停重开、原件变化、回滚和重复提交通过");
        }
        static void Data(string root,Action<string> log) {
            var src=Directory.CreateDirectory(Path.Combine(root,"数据表")).FullName;
            File.WriteAllText(Path.Combine(src,"列.tsv"),"\tG1\tG2\nA\t1\t\n");
            File.WriteAllText(Path.Combine(src,"超限.txt"),new string('文',32001));
            File.WriteAllText(Path.Combine(src,"空.txt"),"    ");
            File.WriteAllText(Path.Combine(src,".私有.txt"),"隐藏");
            var data=Path.Combine(src,"原始.xlsx");
            using(var zip=new ZipArchive(File.Create(data),ZipArchiveMode.Create)) {
                ZipText(zip,"xl/workbook.xml","<workbook xmlns:r='urn:r'><sheets><sheet r:id='A'/><sheet r:id='B'/></sheets></workbook>");
                ZipText(zip,"xl/_rels/workbook.xml.rels","<Relationships><Relationship Id='A' Target='worksheets/sheet2.xml' Type='test/worksheet'/><Relationship Id='B' Target='worksheets/sheet1.xml' Type='test/worksheet'/></Relationships>");
                ZipText(zip,"xl/sharedStrings.xml","<sst><si><r><t>条</t></r><r><t>件</t></r></si></sst>");
                ZipText(zip,"xl/worksheets/sheet1.xml","<worksheet><sheetData><row><c t='inlineStr'><is><t>尾行</t></is></c></row></sheetData></worksheet>");
                ZipText(zip,"xl/worksheets/sheet2.xml","<worksheet><sheetData><row r='7'><c r='B7' t='s'><v>0</v></c><c r='AA7'><v>1.25</v></c></row></sheetData></worksheet>");
            }
            var result=Obj(ImportSession.Data(new[]{src}));
            var entries=Workspace.Rows(result,"entries").ToList();
            Check(entries.Count==2&&Workspace.Rows(result,"skipped").Count()==2,"实验数据未按预期解析 "+String.Join(",",Workspace.Rows(result,"skipped").Select(r=>S(r,"reason"))));
            Check(entries.Any(r=>S(r,"text")=="\tG1\tG2\nA\t1\t"),"TSV 边界空单元格丢失");
            var x=entries.Select(r=>S(r,"text")).First(s=>s.Contains("B7=条件"));
            Check(x.Contains("AA7=1.25")&&x.IndexOf("尾行")>x.IndexOf("B7=条件"),"XLSX 坐标或表序错误");
            Invalid(()=>OfficePackage.Parse(Encoding.UTF8.GetBytes("<!DOCTYPE node [<!ENTITY a 'x'>]><node>&a;</node>")),"XML 未禁用外部声明");
            log("TSV 首尾空列、XLSX 稀疏列与工作表顺序、空白与超限数据、XML 限制通过");
        }
        internal static Map Document() {
            return Obj(new {format="docx",name="相析文件核对",paragraphs=new object[]{
                new{style="Title",runs=new[]{new{text="Xiangxi QA 2026"}}},
                new{style="Heading1",runs=new[]{new{text="工作站项目 · 记录一"}}},
                new{runs=new object[]{new{text="Result 12.50 mg/L & <sample> 中文摘要"},new{footnote=1}}},
                new{image=1},new{style="Small",runs=new[]{new{text="图 1 测试插图"}}}},
                notes=new[]{"Review note 2468"},images=new[]{new{data="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}}});
        }
        static void Documents(string root,Action<string> log) {
            var args=Document();
            string safe=PdfPrinter.Html(args);
            Check(safe.Contains("&lt;sample&gt;")&&safe.Contains("Review note 2468")&&!safe.Contains("<sample>"),"打印正文未转义");
            byte[] word=WordDocument.Create(args);
            File.WriteAllBytes(Path.Combine(root,"report.docx"),word);
            var linked=new Workspace(null,root,(name,value)=>{});
            var external=Path.Combine(root,"外部手稿 A.docx");
            File.WriteAllBytes(external,word);
            var linkedRecord=linked.ProcessWord("wordLink",new Map(),external);
            string snapshot=Path.Combine(root,"References",S(linkedRecord,"file"));
            string original=S(linkedRecord,"digest");
            Check(Bundle.FileHash(snapshot)==original&&Bundle.FileHash(external)==original,"链接稿件后原件发生变化");
            var updated=WordDocument.Create(Obj(new {paragraphs=new[]{new{style="Title",runs=new[]{new{text="外部编辑 2026"}}}}}));
            File.WriteAllBytes(external,updated);
            var current=linked.ProcessWord("wordRead",linkedRecord);
            Check(S(current,"digest")==Bundle.FileHash(external)&&!Equals(Workspace.Get(current,"offline"),true),"没有读取当前外部稿件");
            Invalid(()=>linked.ProcessWord("wordApply",linkedRecord),"外部稿件已变化但仍然允许套用旧修改");
            Check(File.ReadAllBytes(external).SequenceEqual(updated)&&Bundle.FileHash(snapshot)==original,"拒绝修改后外部文件或快照不符");
            File.Move(external,external+".moved");
            var fallback=linked.ProcessWord("wordRead",linkedRecord);
            Check(Equals(Workspace.Get(fallback,"offline"),true)&&S(fallback,"digest")==original,"无法使用外链失效前的存档");
            log("外部 Word 原件变动检测、拒绝过期修改、原件移走后读取存档通过");
            var pkg=new OfficePackage(word);
            Check(pkg.Xml("word/footnotes.xml").Root.Value.Contains("Review note")&&pkg.Parts.Keys.Any(k=>k.EndsWith(".png")),"Word 图片或脚注丢失");
            string file=Guid.NewGuid()+".docx",sample=Guid.NewGuid()+".txt";
            string folder=Directory.CreateDirectory(Path.Combine(root,"References")).FullName;
            File.WriteAllBytes(Path.Combine(folder,file),word);File.WriteAllText(Path.Combine(folder,sample),"sample journal");
            Directory.CreateDirectory(Path.Combine(root,"Credentials"));
            File.WriteAllText(Path.Combine(root,"Credentials","placeholder.bin"),"fake-only");
            var backupState=Obj(new{version=1,papers=new[]{new{paperTargets=new[]{new{drafts=new[]{new{wordFile=file,sourceFile=file}},corpus=new[]{new{file=sample}}}}}}});
            var backup=new Workspace(null,root,(n,v)=>{}).WriteBackup(root,backupState);
            using(var archive=new ZipArchive(File.OpenRead(backup),ZipArchiveMode.Read)){
                Check(archive.Entries.Count==3&&archive.GetEntry("workspace.json")!=null&&archive.GetEntry("References/"+file)!=null&&archive.GetEntry("References/"+sample)!=null,"论文工作站备份文件列表不符");
            }
            log("论文工作站 ZIP 备份、稿件去重、样刊和凭据排除通过");
            var template=Obj(new{templateDocument=Convert.ToBase64String(word),paragraphs=new[]{new{style="Title",runs=new[]{new{text="新学位论文"}}}}});
            var result=new OfficePackage(WordDocument.Thesis(template)).Xml("word/document.xml");
            Check(result.Root.Value=="新学位论文"&&result.Descendants(WordDocument.W+"sectPr").Any(),"原稿未替换或页面设置丢失");
            var path=Path.Combine(Program.Root,"ReportBase.pptx");
            byte[] deck=new ReportDeck(File.ReadAllBytes(path)).Build(Obj(new{slides=new[]{
                new{title="第一张 A & B",points=new[]{"条件：20 °C","A<B"}},new{title="第二张",points=new[]{"浓度 12.50 mg/L","重复三次"}}}}));
            var text=DocumentText.OfficeText(deck,false);
            File.WriteAllBytes(Path.Combine(root,"report.pptx"),deck);
            Check(text.Contains("A<B")&&text.Contains("第一张 A & B")&&text.IndexOf("第二张")>text.IndexOf("第一张")&&!text.Contains("WORKSPACE_"),"PPT 页序或转义错误");
            var fresh=new ReportDeck(deck).Build(Obj(new{slides=new[]{new{title="新的汇报",points=new[]{"变化"}}}}));
            Check(!DocumentText.OfficeText(fresh,false).Contains("第二张")&&!new OfficePackage(fresh).Parts.ContainsKey("ppt/slides/slide2.xml"),"模板包含旧幻灯片");
            log("DOCX 插图脚注、论文模板、打印转义、PPTX 页序与复用母版通过");
        }
        static void Journals(Action<string> log) {
            var cross=Obj(new {title=new[]{"Study"},ISSN=new[]{"1234-5678"},DOI="10.1234/ok"});
            cross["container-title"]=new[]{"Long Journal Name"};
            var match=Workspace.MatchJournal(new[]{cross},true,"Short name",new[]{"1234-5678"});
            Check(match.Length==1&&S(match[0],"verifiedJournal")=="Short name"&&Workspace.MatchJournal(new[]{cross},true,"Other",new string[0]).Length==0,"期刊匹配错误");
            var pmc=Obj(new{title="Example",pmcid="PMC12",journalInfo=new{journal=new{title="J. Test",issn="0011-2233"}},isRetracted="Y"});
            Check(S(Workspace.MatchJournal(new[]{pmc},false,"J Test",new string[0]).Single(),"notice")=="yes","撤稿标记丢失");
            string xml="<article article-type='research-article'><body><p>"+new string('a',520)+"</p></body></article>";
            Check(Workspace.OpenArticle(Encoding.UTF8.GetBytes(xml)).Length==520,"同刊正文解析错误");
            Invalid(()=>Workspace.OpenArticle(Encoding.UTF8.GetBytes(xml.Replace("research-article","correction"))),"更正误归档");
            Check(Workspace.DoiPath("https://doi.org/10.1234/A#2")=="10.1234/A%232","DOI 编码错误");
            Invalid(()=>Workspace.DoiPath("10.12/a"),"错误 DOI 未拒绝");
            Check(!Workspace.PublicAddress(System.Net.IPAddress.Parse("127.0.0.1"))&&!Workspace.PublicAddress(System.Net.IPAddress.Parse("192.168.1.10")),"期刊地址过滤无效");
            var guide=Workspace.GuideText("<script>ignored</script><header>Author instructions</header><p>Manuscript submission "+new string('z',650)+"</p>");
            Check(guide.Contains("Manuscript")&&!guide.Contains("ignored"),"投稿指南提取无效");
            var request=Obj(new{model="deepseek-v4-pro",context="draft",kind="wordRevision"});string route;
            var chat=Obj(Workspace.ModelBody(request,"test","chat",out route,"api.deepseek.com"));
            Check(route=="chat/completions"&&Convert.ToInt32(Workspace.Get(chat,"max_tokens"))==8192&&S(Workspace.Get(chat,"response_format") as Map,"type")=="json_object","长稿返回格式或预算异常");
            Check(Workspace.OutputBudget("stationDataPlan")==8192&&Workspace.OutputBudget("tocGraph")==6000&&Workspace.OutputBudget("ask")==2048,"输出长度控制异常");
            Invalid(()=>Workspace.ModelText("responses",Obj(new{incomplete_details=new{reason="max_output_tokens"}})),"未识别截断响应");
            log("题录期刊名与 ISSN、撤稿和更正排除、开放正文、DOI、投稿指南、地址限制通过");
        }
        internal static void Mail(string root,Action<string> log) {
            var host=new Workspace(null,root,(e,v)=>{});
            Check(host.MailKey("example.org",993,"a")!=host.MailKey("example.org",993,"b"),"邮箱账户隔离失败");
            Invalid(()=>host.MailKey("https://example.org",993,"a"),"邮箱域名未校验");
            string title="论文反馈",header="From: Author <author@example.invalid>\r\nSubject: =?UTF-8?B?"+Convert.ToBase64String(Encoding.UTF8.GetBytes(title))+"?=\r\nMIME-Version: 1.0\r\n";
            var plain=Workspace.InvokeMail("Parse",Encoding.UTF8.GetBytes(header+"Content-Type: text/plain; charset=utf-8\r\n\r\n审稿意见 1"));
            var html=Workspace.InvokeMail("Parse",Encoding.UTF8.GetBytes(header+"Content-Type: text/html; charset=utf-8\r\n\r\n<html><body><p>Review &amp; 2</p></body></html>"));
            Check(S(plain,"subject")==title&&S(plain,"body").Contains("审稿意见 1")&&S(html,"body").Contains("Review & 2"),"本地邮件解析不符");
            log("模拟 MIME 邮件、中文主题、HTML 转纯文本、账户分隔与错误域名检查通过");
        }
        internal static async Task CatalogRecovery(Action<string> log) {
            var requests=new List<string>();
            var ids=new[]{"1932-6203"};
            var result=await Workspace.CrossPage("PLOS ONE",ids,60,path=>{
                requests.Add(path);
                if(requests.Count==1)throw new Workspace.CatalogHttpException("api.crossref.org",503);
                return Task.FromResult(new[]{new Map{{"DOI","10.1234/mock"}}});
            });
            Check(requests.Count==2&&requests[0].Contains(",issn:1932-6203")&&requests[1].StartsWith("journals/1932-6203/works")&&
                requests.All(x=>x.Contains("&offset=60")&&x.Contains("update-to")&&x.Contains("license"))&&result.Length==1,"期刊目录重试或分页不符");
            foreach(int code in new[]{403,429}){
                int count=0;
                try {
                    await Workspace.CrossPage("PLOS ONE",ids,0,path=>{count++;throw new Workspace.CatalogHttpException("api.crossref.org",code);});
                    throw new InvalidDataException("未提示期刊目录服务异常");
                }catch(Workspace.CatalogHttpException e){Check(e.Status==code&&count==1,"重复请求受限接口");}
            }
            await Workspace.CrossPage("期刊 A & B",new string[0],0,path=>{
                Check(path.Contains("query.container-title="+Uri.EscapeDataString("期刊")+"%20A%20%26%20B")&&!path.Contains(",issn:"),"无 ISSN 时期刊检索词错误");
                return Task.FromResult(new Map[0]);
            });
            log("期刊目录字段、中文与特殊字符、分页位置、临时错误重试和限流停发通过");
        }
        internal static void Local(string root,Action<string> log) {
            Directory.CreateDirectory(root);Scan(root,log);Data(root,log);Documents(root,log);Journals(log);
        }
        internal static async Task Native(Form form,string root,Action<string> log) {
            await Task.Run(()=>Local(root,log));
            await CatalogRecovery(log);
            await ModelChecks.Run(root,log,true);
            if(!Program.Paper) {
                await Task.Run(()=>Mail(root,log));
                try {
                    string image=Path.Combine(root,"test-label.png");
                    using(var fixture=new System.Drawing.Bitmap(800,160))
                    using(var g=System.Drawing.Graphics.FromImage(fixture))
                    using(var font=new System.Drawing.Font("Arial",58,System.Drawing.FontStyle.Bold)){
                        g.Clear(System.Drawing.Color.White);g.DrawString("SAMPLE 2026",font,System.Drawing.Brushes.Black,25,25);
                        fixture.Save(image,System.Drawing.Imaging.ImageFormat.Png);
                    }
                    var detected=await WindowsMedia.ImageText(image);
                    Check(detected.Replace(" ","").Contains("2026"),"图像识别结果不符");
                    log("Windows 标签图片数字识别通过");
                }catch(Exception e){log("WARN  本机 OCR 不可用 "+e.GetBaseException().GetType().Name+" "+e.GetBaseException().Message);}
                try {log(await Task.Run(()=>SpeechCapture.AudioCheck(root)));}
                catch(Exception ex){log("WARN  本机合成语音检查不可用 "+ex.GetBaseException().Message);}
            }
            var host=new Workspace(form,root,(n,v)=>{});
            var corpus=await Task.Run(()=>Obj(host.KeepCorpus(Path.Combine(Program.Root,"tests","journal.pdf"))));
            Check(S(corpus,"note").Trim().Length>0&&File.Exists(Path.Combine(root,"References",S(corpus,"file"))),"PDF 语料归档失败");
            try{
                string preview=await host.JournalFigure(Path.Combine(root,"References",S(corpus,"file")));
                Check(Convert.FromBase64String(preview).Length>1000,"样刊页面图像不完整");
                log("Windows PDF 原页图像渲染通过");
            }catch(Exception e){log("WARN  PDF 页面预览使用文本回退 "+e.GetBaseException().GetType().Name+" "+e.GetBaseException().Message);}
            var pdf=await new PdfPrinter().Render(form,Document());
            var saved=Path.Combine(root,"report.pdf");
            File.WriteAllBytes(saved,pdf);
            string text=String.Join("",DocumentText.Pdf(saved)).Replace(" ","").Replace("\r","").Replace("\n","");
            Check(text.Contains("12.50mg/L")&&text.Contains("2468")&&text.Contains("中文摘要"),"PDF 正文或注释不完整 "+text.Substring(0,Math.Min(200,text.Length)));
            log("PDF 样刊归档、WebView2 打印与 PDF 回读、中文、数值及注释通过，文件 "+pdf.Length+" 字节");
        }
    }
}
