// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed class ReportDeck {
        static readonly XNamespace P="http://schemas.openxmlformats.org/presentationml/2006/main",A=OfficePackage.Draw,R=OfficePackage.R;
        const string Pres="ppt/presentation.xml",Types="[Content_Types].xml",MIME="application/vnd.openxmlformats-officedocument.presentationml.";
        readonly OfficePackage source,dest=new OfficePackage();
        readonly XElement sizes;
        readonly string layout;
        readonly List<string> masters=new List<string>();
        int width,height;
        static string RelPath(string path){int i=path.LastIndexOf('/')+1;return path.Substring(0,i)+"_rels/"+path.Substring(i)+".rels";}
        static bool Is(XElement el,string type){return ((string)el.Attribute("Type")??"").EndsWith("/"+type,StringComparison.Ordinal);}
        static string Resolve(string path,XElement rel) {
            string value=(string)rel.Attribute("Target")??"";
            if(value==""||value.Contains(":")||value.Contains("\\")||rel.Attribute("TargetMode")!=null&&(string)rel.Attribute("TargetMode")!="Internal")
                throw new InvalidDataException("模板的母版或图片需要外部资源，请将它们内嵌后导入。");
            return OfficePackage.Relative(path.Substring(0,path.LastIndexOf('/')),value);
        }
        // Copy only the presentation design. Never include a previous report's
        // body, speaker notes, document properties, links or embedded workbooks.
        void Design(string path) {
            if(dest.Parts.ContainsKey(path))return;
            if(!source.Parts.ContainsKey(path)||!Regex.IsMatch(path,@"^ppt/((slideMasters|slideLayouts|theme)/[^/]+\.xml|media/[^/]+\.(png|jpg|jpeg|emf|wmf|gif|bmp|svg|tiff?))$",RegexOptions.IgnoreCase))
                throw new InvalidDataException("模板含有无法使用的母版资源，请另存为标准 PPTX。");
            dest.Parts[path]=source.Parts[path];
            if(!path.EndsWith(".xml"))return;
            var part=source.Xml(path);
            string link=RelPath(path);
            if(!source.Parts.ContainsKey(link))return;
            var rels=source.Xml(link);
            foreach(var rel in rels.Root.Elements().ToList()) {
                if(!new[]{"slideMaster","slideLayout","image","theme","themeOverride"}.Any(type=>Is(rel,type))) {
                    string id=(string)rel.Attribute("Id");
                    foreach(var el in part.Descendants().Where(n=>(string)n.Attribute(R+"id")==id).ToList())el.Remove();
                    rel.Remove();continue;
                }
                Design(Resolve(path,rel));
            }
            dest.Put(path,part);dest.Put(link,rels);
        }
        internal ReportDeck(byte[] bytes) {
            source=new OfficePackage(bytes);
            var pres=source.Xml(Pres).Root;
            var relationships=source.Xml(RelPath(Pres)).Root.Elements().ToArray();
            sizes=pres.Element(P+"sldSz");
            if(sizes==null||!Int32.TryParse((string)sizes.Attribute("cx"),out width)||!Int32.TryParse((string)sizes.Attribute("cy"),out height)||
                width<914400||height<914400||width>51206400||height>51206400)throw new InvalidDataException("模板页面尺寸无效。");
            foreach(var rel in relationships.Where(r=>Is(r,"slideMaster"))) {
                var name=Resolve(Pres,rel);
                if(!name.StartsWith("ppt/slideMasters/"))throw new InvalidDataException("模板母版路径无效。");
                Design(name);masters.Add(name);
            }
            var layouts=dest.Parts.Keys.Where(x=>x.StartsWith("ppt/slideLayouts/")&&x.EndsWith(".xml")).ToArray();
            layout=layouts.FirstOrDefault(x=>(string)dest.Xml(x).Root.Attribute("type")=="blank")??layouts.FirstOrDefault();
            if(masters.Count==0||layout==null)throw new InvalidDataException("模板缺少母版或版式。");
        }
        static XElement Ink(string rgb) {
            return new XElement(A+"solidFill",rgb==null?new XElement(A+"schemeClr",new XAttribute("val","tx1")):new XElement(A+"srgbClr",new XAttribute("val",rgb)));
        }
        XElement Shape(int id,string label,double x,double y,double w,double h,string[] lines,int size,string color,bool bold=false,bool bullet=false) {
            var rect=new XElement(A+"xfrm",new XElement(A+"off",new XAttribute("x",(int)(x*width)),new XAttribute("y",(int)(y*height))),
                new XElement(A+"ext",new XAttribute("cx",(int)(w*width)),new XAttribute("cy",(int)(h*height))));
            var shape=new XElement(P+"sp",
                new XElement(P+"nvSpPr",new XElement(P+"cNvPr",new XAttribute("id",id),new XAttribute("name",label)),
                    new XElement(P+"cNvSpPr",new XAttribute("txBox",lines==null?0:1)),new XElement(P+"nvPr")),
                new XElement(P+"spPr",rect,new XElement(A+"prstGeom",new XAttribute("prst","rect"),new XElement(A+"avLst")),
                    lines==null?Ink(color):new XElement(A+"noFill"),new XElement(A+"ln",new XElement(A+"noFill"))));
            if(lines==null)return shape;
            var body=new XElement(P+"txBody",new XElement(A+"bodyPr",new XAttribute("wrap","square"),new XAttribute("anchor",bullet?"t":"ctr"),
                new XAttribute("lIns",0),new XAttribute("rIns",0),new XAttribute("tIns",0),new XAttribute("bIns",0),new XElement(A+"normAutofit")),new XElement(A+"lstStyle"));
            foreach(var line in lines) {
                var props=new XElement(A+"pPr",new XAttribute("algn",label=="页码"?"r":"l"));
                if(bullet){
                    props.SetAttributeValue("marL",304800);props.SetAttributeValue("indent",-304800);
                    props.Add(new XElement(A+"spcAft",new XElement(A+"spcPts",new XAttribute("val",1200))),
                        new XElement(A+"buChar",new XAttribute("char","•")));
                }else props.Add(new XElement(A+"buNone"));
                var para=new XElement(A+"p",props);
                foreach(var row in line.Replace("\r","").Split('\n')) {
                    if(para.Elements(A+"r").Any())para.Add(new XElement(A+"br"));
                    para.Add(new XElement(A+"r",new XElement(A+"rPr",new XAttribute("lang","zh-CN"),new XAttribute("sz",size),new XAttribute("b",bold?1:0),Ink(color),
                        new XElement(A+"latin",new XAttribute("typeface","+mn-lt")),new XElement(A+"ea",new XAttribute("typeface","微软雅黑"))),new XElement(A+"t",row)));
                }
                body.Add(para);
            }
            shape.Add(body);return shape;
        }
        XElement Page(Map item,int index,int total,string accent,int size) {
            var title=Workspace.Str(item,"title");
            var points=Workspace.Items(Workspace.Get(item,"points")).OfType<string>().Where(x=>!String.IsNullOrWhiteSpace(x)).ToArray();
            if(String.IsNullOrWhiteSpace(title)||points.Length==0)throw new InvalidDataException("第 "+index+" 页缺少标题或内容。");
            var role=Workspace.Str(item,"role");
            var tree=new XElement(P+"spTree",
                new XElement(P+"nvGrpSpPr",new XElement(P+"cNvPr",new XAttribute("id",1),new XAttribute("name","")),new XElement(P+"cNvGrpSpPr"),new XElement(P+"nvPr")),
                new XElement(P+"grpSpPr"),
                Shape(2,"标记",.068,.083,.038,.009,null,0,accent),
                Shape(3,"汇报标题",.067,.12,.867,.145,new[]{title},title.Length>32?2850:3250,null,true),
                Shape(4,"要点",.071,.327,.852,.526,points,Math.Min(size,points.Length>6?1800:size),null,false,true),
                Shape(5,"页码",.77,.898,.16,.051,new[]{index.ToString("00")+"  /  "+total.ToString("00")},1150,null));
            if(role!="")tree.Add(Shape(6,"章节",.122,.06,.72,.055,new[]{role},1250,null,true));
            return new XElement(P+"sld",new XAttribute(XNamespace.Xmlns+"p",P),new XAttribute(XNamespace.Xmlns+"a",A),new XAttribute(XNamespace.Xmlns+"r",R),
                    new XElement(P+"cSld",tree),new XElement(P+"clrMapOvr",new XElement(A+"masterClrMapping")));
        }
        internal byte[] Build(Map args) {
            var slides=Workspace.Rows(args,"slides").ToArray();
            if(slides.Length<1||slides.Length>500)throw new InvalidDataException("汇报页数应在 1 到 500 页之间。");
            var appearance=Workspace.Get(args,"appearance") as Map;string accent=Workspace.Str(appearance,"accent");
            if(!Regex.IsMatch(accent,"^[0-9a-fA-F]{6}$"))accent="205946";
            int size;if(!Int32.TryParse(Convert.ToString(Workspace.Get(appearance,"fontSize")),out size))size=24;
            size=Math.Max(18,Math.Min(30,size))*100;
            var rels=new XElement(OfficePackage.Rel+"Relationships");
            var masterIds=new XElement(P+"sldMasterIdLst");
            for(int i=0;i<masters.Count;i++) {
                var id="master"+i;
                var original=source.Xml(Pres).Descendants(P+"sldMasterId").ElementAtOrDefault(i);
                var value=original==null?(2147483648L+i).ToString():(string)original.Attribute("id");
                masterIds.Add(new XElement(P+"sldMasterId",new XAttribute("id",value),new XAttribute(R+"id",id)));
                rels.Add(OfficePackage.Link(id,"slideMaster",masters[i].Substring(4)));
            }
            var baseTypes=source.Xml(Types).Root;
            var types=new XElement(OfficePackage.CT+"Types",baseTypes.Elements(OfficePackage.CT+"Default"),
                baseTypes.Elements(OfficePackage.CT+"Override").Where(n=>dest.Parts.ContainsKey(((string)n.Attribute("PartName")??"").TrimStart('/'))));
            types.Add(OfficePackage.Override(Pres,MIME+"presentation.main+xml"));
            var slideIds=new XElement(P+"sldIdLst");
            for(int i=0;i<slides.Length;i++) {
                string id="slide"+(i+1),part="ppt/slides/"+id+".xml";
                dest.Put(part,Page(slides[i],i+1,slides.Length,accent,size));
                dest.Put(RelPath(part),new XElement(OfficePackage.Rel+"Relationships",OfficePackage.Link("rLayout","slideLayout","../"+layout.Substring(4))));
                slideIds.Add(new XElement(P+"sldId",new XAttribute("id",256+i),new XAttribute(R+"id",id)));
                rels.Add(OfficePackage.Link(id,"slide",part.Substring(4)));
                types.Add(OfficePackage.Override(part,MIME+"slide+xml"));
            }
            dest.Put(Pres,new XElement(P+"presentation",new XAttribute(XNamespace.Xmlns+"p",P),new XAttribute(XNamespace.Xmlns+"r",R),
                 masterIds,slideIds,sizes,new XElement(P+"notesSz",new XAttribute("cx",6858000),new XAttribute("cy",9144000))));
            dest.Put(RelPath(Pres),rels);dest.Put(Types,types);
            dest.Put("_rels/.rels",new XElement(OfficePackage.Rel+"Relationships",OfficePackage.Link("main","officeDocument",Pres)));
            return dest.Save();
        }
    }
}
