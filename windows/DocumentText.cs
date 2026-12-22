using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections;
using System.Collections.Generic;
using System.Xml.Linq;
using System.Reflection;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal static class DocumentText {
        static readonly Lazy<MethodInfo[]> pdfReader=new Lazy<MethodInfo[]>(()=> {
            var folder=Path.Combine(Program.Root,"Pdf");
            var pdf=Assembly.LoadFrom(Path.Combine(folder,"UglyToad.PdfPig.dll"));
            var layout=Assembly.LoadFrom(Path.Combine(folder,"UglyToad.PdfPig.DocumentLayoutAnalysis.dll"));
            var doc=pdf.GetType("UglyToad.PdfPig.PdfDocument",true);
            var page=pdf.GetType("UglyToad.PdfPig.Content.Page",true);
            var extractor=layout.GetType("UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor.ContentOrderTextExtractor",true);
            return new[]{doc.GetMethod("Open",new[]{typeof(string),pdf.GetType("UglyToad.PdfPig.ParsingOptions",true)}),
                         extractor.GetMethod("GetText",new[]{page,typeof(bool)})};
        });
        internal static string[] Pdf(string path,Map stats=null,int limit=2000) {
            var methods=pdfReader.Value;
            if(new FileInfo(path).Length>128L*1024*1024)throw new InvalidDataException("PDF 超过 128 MB。");
            Bundle.NoLink(path);
            var pages=new List<string>();var fonts=new Dictionary<string,int>();var sizes=new Dictionary<int,int>();
            using(var source=(IDisposable)methods[0].Invoke(null,new object[]{path,null})) {
                dynamic doc=source;
                int count=doc.NumberOfPages;
                if(count>2000)throw new InvalidDataException("PDF 页数过多，请分段导入。");
                long length=0;
                for(int i=1;i<=Math.Min(count,limit);i++) {
                    object page=doc.GetPage(i);
                    var text=(string)methods[1].Invoke(null,new object[]{page,false});
                    length+=text.Length;
                    if(length>16000000)throw new InvalidDataException("PDF 正文过长，请分段导入。");
                    pages.Add(text);
                    if(stats==null||i>4)continue;
                    var letters=(IEnumerable)page.GetType().GetProperty("Letters").GetValue(page,null);
                    foreach(var letter in letters) {
                        var t=letter.GetType();
                        var name=Convert.ToString(t.GetProperty("FontName").GetValue(letter,null));
                        var key=Regex.Replace(name,@"^[A-Z]{6}\+","");
                        int size=(int)Math.Round(Convert.ToDouble(t.GetProperty("PointSize").GetValue(letter,null)));
                        if(key!="")fonts[key]=(fonts.ContainsKey(key)?fonts[key]:0)+1;
                        if(size>0&&size<160)sizes[size]=(sizes.ContainsKey(size)?sizes[size]:0)+1;
                    }
                }
                if(stats!=null) {
                    stats["pages"]=count;
                    stats["spaceDelimitedWords"]=pages.Sum(p=>p.Split((char[])null,StringSplitOptions.RemoveEmptyEntries).Length);
                    stats["dominantFont"]=fonts.OrderByDescending(k=>k.Value).FirstOrDefault().Key??"";
                    stats["bodyPt"]=sizes.OrderByDescending(k=>k.Value).FirstOrDefault().Key;
                }
            }
            if(!pages.Any(p=>!String.IsNullOrWhiteSpace(p)))throw new InvalidDataException("PDF 没有可提取的正文。请先对扫描件进行 OCR。");
            return pages.ToArray();
        }
        internal static string Plain(string path) {
            var bytes=OfficePackage.FileContents(path,8);
            using(var r=new StreamReader(new MemoryStream(bytes),new UTF8Encoding(false,true),true)) {
                try{return r.ReadToEnd();}
                catch(DecoderFallbackException){return Encoding.GetEncoding(54936,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback).GetString(bytes);}
            }
        }
        internal static string[] Pages(string path) {
            string ext=Path.GetExtension(path).ToLowerInvariant();
            if(ext==".pdf")return Pdf(path);
            if(ext==".docx") {
                var doc=new WordDocument(OfficePackage.FileContents(path,128));
                return new[]{String.Join("\n",doc.Rows.Select(WordDocument.Text))};
            }
            if(ext==".xlsx"||ext==".pptx")return new[]{OfficeText(OfficePackage.FileContents(path),ext==".xlsx")};
            if(!".txt .csv .tsv .dat .jdx .dx .md .tex .json".Split(' ').Contains(ext))
                throw new InvalidDataException("请使用可提取文字的文档。图片可直接作为附件保留。");
            return new[]{Plain(path)};
        }
        static string Label(int number) {
            string value="";
            if(number<1||number>16384)throw new InvalidDataException("工作表列号无效。");
            while(number>0){number--;value=(char)('A'+number%26)+value;number/=26;}
            return value;
        }
        static string CellText(XElement element) {
            return String.Concat(element.Descendants().Where(n=>n.Name.LocalName=="t"&&!n.Ancestors().Any(p=>p.Name.LocalName=="rPh")).Select(n=>n.Value));
        }
        internal static string OfficeText(byte[] data,bool sheet) {
            string root=sheet?"xl":"ppt",index=sheet?"workbook.xml":"presentation.xml",prefix=sheet?"xl/worksheets/":"ppt/slides/";
            var pkg=new OfficePackage(data,name=>name==root+"/"+index||name==root+"/_rels/"+index+".rels"||
                (sheet&&name=="xl/sharedStrings.xml")||(name.StartsWith(prefix)&&name.EndsWith(".xml")&&!name.Substring(prefix.Length).Contains("/")));
            var order=pkg.Ordered(sheet);
            var builder=new StringBuilder();
            var shared=sheet&&pkg.Parts.ContainsKey("xl/sharedStrings.xml")?
                pkg.Xml("xl/sharedStrings.xml").Descendants().Where(n=>n.Name.LocalName=="si").Select(CellText).ToArray():new string[0];
            foreach(string name in order) {
                var xml=pkg.Xml(name);
                if(builder.Length>0)builder.Append('\n');
                builder.Append(name);
                if(!sheet){
                    foreach(var p in xml.Descendants().Where(n=>n.Name.LocalName=="p"))builder.Append('\n').Append(CellText(p));
                    continue;
                }
                int row=0;
                foreach(var line in xml.Descendants().Where(n=>n.Name.LocalName=="row")) {
                    row=(int?)line.Attribute("r")??row+1;
                    if(row<1||row>1048576)throw new InvalidDataException("工作表行号无效。");
                    int column=0;bool first=true;
                    foreach(var cell in line.Elements().Where(n=>n.Name.LocalName=="c")) {
                        string reference=(string)cell.Attribute("r");
                        if(String.IsNullOrEmpty(reference))column++;
                        else {
                            var letters=Regex.Match(reference.ToUpperInvariant(),"^([A-Z]{1,3})[0-9]+$");
                            if(!letters.Success)throw new InvalidDataException("单元格坐标无效。");
                            column=letters.Groups[1].Value.Aggregate(0,(s,c)=>s*26+c-'A'+1);
                        }
                        var label=Label(column);
                        string kind=(string)cell.Attribute("t");
                        string val=kind=="inlineStr"?CellText(cell):(string)cell.Elements().FirstOrDefault(n=>n.Name.LocalName=="v")??"";
                        if(kind=="s") {
                            int i;
                            if(!Int32.TryParse(val,out i)||i<0||i>=shared.Length)throw new InvalidDataException("工作表共享字符串索引无效。");
                            val=shared[i];
                        }else if(kind=="b"&&val!="")val=val=="1"?"TRUE":"FALSE";
                        if(val=="")continue;
                        builder.Append(first?'\n':'\t').Append(label).Append(row).Append('=').Append(val.Replace('\n',' ').Replace('\r',' ').Replace('\t',' '));
                        first=false;
                        if(builder.Length>16000000)throw new InvalidDataException("工作表内容过多，请拆分后导入。");
                    }
                }
            }
            return builder.ToString();
        }
    }
}
