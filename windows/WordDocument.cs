// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Xml.Linq;
using System.Globalization;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class WordDocument {
        internal static readonly XNamespace W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
        static readonly XNamespace WP="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
        static readonly XNamespace R=OfficePackage.R, Pic=OfficePackage.Pic, A=OfficePackage.Draw;
        const string Doc="word/document.xml",Rels="word/_rels/document.xml.rels",Types="[Content_Types].xml";
        readonly OfficePackage package;
        readonly XDocument xml;
        readonly XElement body;
        readonly Dictionary<string,List<XElement>> spans=new Dictionary<string,List<XElement>>();
        readonly Dictionary<string,XElement> paras=new Dictionary<string,XElement>(),pictures=new Dictionary<string,XElement>();
        internal readonly List<Map> Rows=new List<Map>(),Figures=new List<Map>();
        internal int ProtectedEdits {get;private set;}
        static string S(Map m,string k){return Workspace.Str(m,k);}
        static double N(object val,double fallback=0) {
            double n;
            return Double.TryParse(Convert.ToString(val,CultureInfo.InvariantCulture),NumberStyles.Float,CultureInfo.InvariantCulture,out n)
                &&!Double.IsNaN(n)&&!Double.IsInfinity(n)?n:fallback;
        }
        internal static string Text(Map row) {
            return String.Concat(Workspace.Rows(row,"runs").Select(r=>S(r,"text")+S(r,"fixed")));
        }
        internal WordDocument(byte[] bytes) {
            package=new OfficePackage(bytes);
            xml=package.Xml(Doc);
            body=xml.Root.Element(W+"body");
            if(body==null)throw new InvalidDataException("无法读取 Word 正文，请选择未加密的 DOCX。");
            bool references=false;
            int depth=0,index=0;
            foreach(var p in body.Descendants(W+"p")) {
                var pid="p"+index++;
                bool table=p.Ancestors(W+"tbl").Any();
                bool locked=table||p.Ancestors().Any(n=>new[]{"del","ins","sdt","txbxContent","AlternateContent","moveFrom","moveTo"}.Contains(n.Name.LocalName));
                var groups=new List<Map>();
                var nodes=new List<XElement>();
                string pattern=null;
                Action flush=()=>{
                    if(nodes.Count==0)return;
                    var text=String.Concat(nodes.Select(n=>n.Value));
                    var id=pid+"."+groups.Count;
                    groups.Add(new Map{{"id",id},{"text",text}});
                    spans[id]=nodes;nodes=new List<XElement>();pattern=null;
                };
                Action<string> fixedPart=value=>{flush();if(value.Length>0)groups.Add(new Map{{"fixed",value}});};
                foreach(var child in p.Elements().Where(n=>n.Name!=W+"pPr")) {
                    if(child.Name==W+"r"&&!locked&&depth==0&&child.Elements().All(n=>n.Name==W+"t"||n.Name==W+"rPr")&&!child.Descendants(W+"vertAlign").Any()) {
                        var style=child.Element(W+"rPr");
                        string key=style==null?"":style.ToString(SaveOptions.DisableFormatting);
                        foreach(var t in child.Elements(W+"t")) {
                            if(t.Value.Length==0){flush();continue;}
                            if(t.Value.Trim().Length==0){fixedPart(t.Value);continue;}
                            if(key!=pattern){flush();pattern=key;}
                            nodes.Add(t);
                        }
                    } else {
                        var content=child.DescendantsAndSelf().Where(n=>n.Ancestors(W+"p").FirstOrDefault()==p &&
                            !n.Ancestors().Any(a=>a.Name==W+"del"||a.Name==W+"moveFrom")).ToList();
                        foreach(var f in content.Where(n=>n.Name==W+"fldChar")) {
                            string kind=(string)f.Attribute(W+"fldCharType");
                            if(kind=="begin")depth++;
                            if(kind=="end")depth=Math.Max(0,depth-1);
                        }
                        var text=String.Concat(content.Select(n=>n.Name==W+"t"?n.Value:n.Name==W+"tab"?"\t":n.Name==W+"br"||n.Name==W+"cr"?"\n":""));
                        if(text.Length==0&&content.Any(n=>new[]{"drawing","object","footnoteReference","endnoteReference","pict"}.Contains(n.Name.LocalName)))
                            text="〔Word 对象〕";
                        fixedPart(text);
                    }
                }
                flush();
                if(groups.Count==0)continue;
                var row=new Map{{"id",pid},{"runs",groups},{"table",table},{"bodyParagraph",!locked&&p.Parent==body}};
                if(new[]{"references","bibliography","参考文献"}.Contains(Text(row).Trim().TrimEnd(':','：').ToLowerInvariant()))references=true;
                row["references"]=references;
                if(references)foreach(var g in groups)spans.Remove(S(g,"id"));
                else if(!locked)paras[pid]=p;
                Rows.Add(row);
            }
            foreach(var el in body.Descendants().Where(n=>n.Name==WP+"inline"||n.Name==WP+"anchor")) {
                var extent=el.Element(WP+"extent");if(extent==null)continue;
                double cx=N((string)extent.Attribute("cx"));if(cx<=0)continue;
                var prop=el.Element(WP+"docPr");var id="fig"+(pictures.Count+1);
                var figure=new Map{{"id",id},{"name",prop==null?id:(string)prop.Attribute("name")??id},{"widthCM",Math.Round(cx/360000,2)}};
                if(prop!=null&&prop.Attribute("id")!=null)figure.Add("drawingID",(string)prop.Attribute("id"));
                pictures.Add(id,el);Figures.Add(figure);
            }
        }
        const string Number=@"(?:[<>≤≥≈~]=?\s*)?[+−–-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)(?:[eE][+−-]?\d+)?";
        const string Symbol=@"(?:da|[fpnμµumkMGTcd])?(?:mol|Pa|Hz|eV|Da|bar|ppm|ppb|rpm|min|sec|atm|ohm|m|L|l|g|s|h|K|A|V|W|J|N|M|F|S|Ω)(?![A-Za-zμµ])";
        const string Unit=@"(?:(?:wt\.?|vol\.?|at\.?)\s*%|°\s*[CF]?|[%‰℃℉]|"+Symbol+
            @"|千克|公斤|毫克|微克|纳克|克|毫升|微升|升|千米|厘米|毫米|微米|纳米|米|毫摩尔|微摩尔|摩尔|摄氏度|华氏度|分钟|小时|秒|兆帕|千帕|帕斯卡)(?:[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+|(?:\^[+−-]?|[−-])\d+)?";
        static readonly Regex Marks=new Regex(@"\[[0-9\s,，;–—-]+\]|"+Number+@"(?:[ \u00a0]*"+Unit+@"(?:[ /·⋅]+"+Unit+@")*)?|±",RegexOptions.CultureInvariant,TimeSpan.FromSeconds(2));
        static IEnumerable<string> Numbers(string text) {return Marks.Matches(text).Cast<Match>().Select(m=>Regex.Replace(m.Value,@"\s+",""));}
        internal List<Map> Assess(Map change) {
            var replacements=new Dictionary<string,string>();
            if(!(Workspace.Get(change,"edits") is System.Collections.IList))throw new InvalidDataException("没有有效的 Word 修改列表。");
            foreach(var edit in Workspace.Items(change["edits"])) {
                var e=edit as Map;var key=S(e,"id");var text=S(e,"text");
                if(!spans.ContainsKey(key)||String.IsNullOrWhiteSpace(text)||replacements.ContainsKey(key)||text.Length>200000)
                    throw new InvalidDataException("修改无法对应原稿中的可编辑文字。");
                replacements.Add(key,text);
            }
            var results=new List<Map>();
            foreach(var row in Rows) {
                var edits=new List<Map>();var after=new StringBuilder();
                foreach(var run in Workspace.Rows(row,"runs")) {
                    var key=S(run,"id");var before=S(run,"text")+S(run,"fixed");string value;
                    if(replacements.TryGetValue(key,out value)&&value!=before)
                        edits.Add(new Map{{"id",key},{"before",before},{"text",value}});
                    after.Append(value??before);
                }
                if(edits.Count==0)continue;
                var beforeText=Text(row);var afterText=after.ToString();
                results.Add(new Map{{"id",row["id"]},{"before",beforeText},{"after",afterText},{"changes",edits},
                    {"numbersChanged",!Numbers(beforeText).SequenceEqual(Numbers(afterText))}});
            }
            return results;
        }
        static InvalidDataException InvalidApproval(){return new InvalidDataException("确认项已失效，请以当前版本重新生成建议。");}
        internal byte[] Apply(Map change,Map approval) {
            var assessments=Assess(change);
            var resizes=Workspace.Rows(change,"figures").ToList();
            string approvedId=null;Map chart=null;
            if(approval!=null) {
                string id=S(approval,"id");
                if(change.Keys.Except(new[]{"edits","figures"}).Any())throw InvalidApproval();
                switch(S(approval,"kind")) {
                case "paragraph":
                    if(resizes.Count!=0||assessments.Count!=1||S(assessments[0],"id")!=id||S(assessments[0],"before")!=S(approval,"before"))throw InvalidApproval();
                    approvedId=id;break;
                case "resize":
                    if(assessments.Count!=0||resizes.Count!=1||S(resizes[0],"id")!=id||
                        !Figures.Any(f=>S(f,"id")==id&&N(f["widthCM"])==N(Workspace.Get(approval,"before"))))throw InvalidApproval();
                    break;
                case "chart":
                    chart=Workspace.Get(approval,"chart") as Map;
                    if(assessments.Count!=0||resizes.Count!=0||!Rows.Any(r=>S(r,"id")==S(chart,"after")&&
                        (bool)r["bodyParagraph"]&&!(bool)r["references"]&&Text(r)==S(approval,"before")))throw InvalidApproval();
                    break;
                default:throw InvalidApproval();
                }
            }
            foreach(var row in assessments) {
                var edits=Workspace.Rows(row,"changes");
                if((bool)row["numbersChanged"]&&S(row,"id")!=approvedId){ProtectedEdits+=edits.Count();continue;}
                foreach(var edit in edits) {
                    int n=0;
                    foreach(var element in spans[S(edit,"id")]) {
                        element.Value=n++==0?S(edit,"text"):"";
                        element.SetAttributeValue(XNamespace.Xml+"space","preserve");
                    }
                }
            }
            ApplyLayout(change);
            foreach(var item in resizes) {
                XElement target;
                double cm=N(Workspace.Get(item,"widthCM"));
                if(!pictures.TryGetValue(S(item,"id"),out target)||cm<1||cm>20)throw InvalidApproval();
                var ext=target.Element(WP+"extent");
                var width=N((string)ext.Attribute("cx"));var height=N((string)ext.Attribute("cy"));
                if(width<=0||height<=0||height/width>200)throw InvalidApproval();
                int w=(int)(cm*360000),h=(int)Math.Round(w*height/width);
                foreach(var e in target.Descendants(Pic+"spPr").Elements(A+"xfrm").Elements(A+"ext").Concat(new[]{ext})) {
                    e.SetAttributeValue("cx",w);e.SetAttributeValue("cy",h);
                }
            }
            if(chart!=null) {
                var anchor=paras[S(chart,"after")];
                var el=InsertPicture(package,body,chart,7.5);
                anchor.AddAfterSelf(el);
                if(S(chart,"caption").Trim().Length>0)el.AddAfterSelf(Paragraph(S(chart,"caption"),"Small"));
            }
            package.Put(Doc,xml);
            return package.Save();
        }
    }
}
