using System;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using System.Collections.Generic;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed partial class WordDocument {
        static XElement Child(XElement node,string name) {
            var child=node.Element(W+name);
            if(child!=null)return child;
            child=new XElement(W+name);
            var order=node.Name==W+"pPr"?"pStyle keepNext keepLines pageBreakBefore widowControl numPr tabs spacing ind jc outlineLvl rPr sectPr":
                "rStyle rFonts b bCs i iCs caps smallCaps strike color spacing sz szCs highlight u vertAlign lang";
            var keys=order.Split(' ');int rank=Array.IndexOf(keys,name);
            var next=node.Elements().FirstOrDefault(n=>Array.IndexOf(keys,n.Name.LocalName)>rank);
            if(next!=null)next.AddBeforeSelf(child);else node.Add(child);
            return child;
        }
        static bool ValidFont(string font){return new[]{"Arial","Calibri","Times New Roman","Cambria","Helvetica","Georgia","Aptos"}.Contains(font);}
        void ApplyLayout(Map change) {
            Map layout=Workspace.Get(change,"layout") as Map;
            foreach(var item in Workspace.Rows(change,"roles")) {
                string id=S(item,"id"),role=S(item,"role");
                XElement p;
                if(!paras.TryGetValue(id,out p)||!new[]{"title","heading","body","abstract","caption","authors"}.Contains(role))continue;
                var pr=Child(p,"pPr");
                if(role=="title"||role=="heading")Child(pr,"keepNext");
                double after=N(Workspace.Get(layout,"afterPt"),-1),spacing=N(Workspace.Get(layout,"lineMultiple"));
                if(after>=0&&after<=18)Child(pr,"spacing").SetAttributeValue(W+"after",(int)(after*20));
                if(spacing>=1&&spacing<=2) {
                    var sp=Child(pr,"spacing");sp.SetAttributeValue(W+"line",(int)(240*spacing));sp.SetAttributeValue(W+"lineRule","auto");
                }
                string align=S(layout,role=="title"?"titleAlign":"bodyAlign");
                if(new[]{"title","body","abstract"}.Contains(role)&&new[]{"left","center","both"}.Contains(align))Child(pr,"jc").SetAttributeValue(W+"val",align);
                foreach(var run in p.Elements(W+"r").Where(n=>n.Element(W+"t")!=null&&!n.Descendants(W+"vertAlign").Any())) {
                    string font=S(layout,"font");
                    double size=N(Workspace.Get(layout,role+"Pt"));
                    var rp=Child(run,"rPr");
                    if(ValidFont(font)) {
                        var fonts=Child(rp,"rFonts");
                        foreach(var name in new[]{"ascii","hAnsi"}){fonts.SetAttributeValue(W+name,font);fonts.SetAttributeValue(W+(name+"Theme"),null);}
                    }
                    if(size>=8&&size<=36)Child(rp,"sz").SetAttributeValue(W+"val",(int)(size*2));
                }
            }
            XElement anchor;
            if(paras.TryGetValue(S(change,"authorAfter"),out anchor)&&anchor.Parent==body&&anchor.ElementsBeforeSelf().Count()<6)
                anchor.AddAfterSelf(Paragraph("Author1, Author2","Authors"));
        }
        static XElement TextRun(string text,bool sup=false) {
            var run=new XElement(W+"r");
            if(sup)run.Add(new XElement(W+"rPr",new XElement(W+"vertAlign",new XAttribute(W+"val","superscript"))));
            int n=0;
            foreach(string line in text.Replace("\r\n","\n").Replace('\r','\n').Split('\n')) {
                if(n++>0)run.Add(new XElement(W+"br"));
                run.Add(new XElement(W+"t",new XAttribute(XNamespace.Xml+"space","preserve"),line));
            }
            return run;
        }
        static XElement Paragraph(string text,string style) {
            var p=new XElement(W+"p");
            if(style!="")p.Add(new XElement(W+"pPr",new XElement(W+"pStyle",new XAttribute(W+"val",style))));
            if(text!="")p.Add(TextRun(text));
            return p;
        }
        static XElement InsertPicture(OfficePackage pkg,XElement body,Map img,double cm) {
            var data=S(img,"data");if(data.Length>16000000)throw new InvalidDataException("图片过大。");
            byte[] png=Convert.FromBase64String(data);
            if(png.Length<28||!png.Take(8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10}))throw new InvalidDataException("插图必须是 PNG 文件。");
            Func<int,long> dim=i=>(png[i]*16777216L+png[i+1]*65536+png[i+2]*256+png[i+3]);
            long x=dim(16),y=dim(20);
            if(x<1||y<1||x>16000||y>16000||x*y>40000000)throw new InvalidDataException("插图分辨率无效。");
            long cx=(long)Math.Round(Math.Min(cm,19.0*x/y)*360000),cy=Math.Max(1,cx*y/x);
            var media="chart-"+Guid.NewGuid().ToString("N")+".png";
            string rid="img"+Guid.NewGuid().ToString("N");
            var links=pkg.Parts.ContainsKey(Rels)?pkg.Xml(Rels):new XDocument(new XElement(OfficePackage.Rel+"Relationships"));
            links.Root.Add(OfficePackage.Link(rid,"image","media/"+media));pkg.Put(Rels,links);
            var types=pkg.Xml(Types);types.Root.Add(OfficePackage.Override("word/media/"+media,"image/png"));pkg.Put(Types,types);
            pkg.Parts["word/media/"+media]=png;
            int id=checked(1+body.Descendants(WP+"docPr").Select(node=>(int?)node.Attribute("id")??0).DefaultIfEmpty().Max());
            var graphic=new XElement(Pic+"pic",
                new XElement(Pic+"nvPicPr",new XElement(Pic+"cNvPr",new XAttribute("id",0),new XAttribute("name",media)),new XElement(Pic+"cNvPicPr")),
                new XElement(Pic+"blipFill",new XElement(A+"blip",new XAttribute(R+"embed",rid)),new XElement(A+"stretch",new XElement(A+"fillRect"))),
                new XElement(Pic+"spPr",new XElement(A+"xfrm",new XElement(A+"off",new XAttribute("x",0),new XAttribute("y",0)),
                    new XElement(A+"ext",new XAttribute("cx",cx),new XAttribute("cy",cy))),
                    new XElement(A+"prstGeom",new XAttribute("prst","rect"),new XElement(A+"avLst"))));
            var inline=new XElement(WP+"inline",new XAttribute(XNamespace.Xmlns+"wp",WP),new XAttribute(XNamespace.Xmlns+"a",A),
                new XAttribute(XNamespace.Xmlns+"pic",Pic),new XAttribute(XNamespace.Xmlns+"r",R),
                new XElement(WP+"extent",new XAttribute("cx",cx),new XAttribute("cy",cy)),
                new XElement(WP+"docPr",new XAttribute("id",id),new XAttribute("name","Data chart "+id)),
                new XElement(A+"graphic",new XElement(A+"graphicData",new XAttribute("uri",Pic.NamespaceName),graphic)));
            return new XElement(W+"p",new XElement(W+"pPr",new XElement(W+"keepNext"),new XElement(W+"jc",new XAttribute(W+"val","center"))),
                new XElement(W+"r",new XElement(W+"drawing",inline)));
        }
        static XElement Section(int columns) {
            return new XElement(W+"sectPr",new XElement(W+"type",new XAttribute(W+"val","continuous")),
                new XElement(W+"pgSz",new XAttribute(W+"w",11906),new XAttribute(W+"h",16838)),
                new XElement(W+"pgMar",new XAttribute(W+"top",1247),new XAttribute(W+"bottom",1247),new XAttribute(W+"left",1361),new XAttribute(W+"right",1361),
                    new XAttribute(W+"header",600),new XAttribute(W+"footer",600),new XAttribute(W+"gutter",0)),
                new XElement(W+"cols",new XAttribute(W+"num",columns),new XAttribute(W+"space",420)));
        }
        internal static byte[] Create(Map document) {
            var pkg=new OfficePackage();
            var types=new XElement(OfficePackage.CT+"Types",
                new XElement(OfficePackage.CT+"Default",new XAttribute("Extension","rels"),new XAttribute("ContentType","application/vnd.openxmlformats-package.relationships+xml")),
                new XElement(OfficePackage.CT+"Default",new XAttribute("Extension","xml"),new XAttribute("ContentType","application/xml")));
            const string mime="application/vnd.openxmlformats-officedocument.wordprocessingml.";
            types.Add(OfficePackage.Override(Doc,mime+"document.main+xml"),OfficePackage.Override("word/styles.xml",mime+"styles+xml"));
            pkg.Put("_rels/.rels",new XElement(OfficePackage.Rel+"Relationships",OfficePackage.Link("rMain","officeDocument",Doc)));
            var rels=new XElement(OfficePackage.Rel+"Relationships",OfficePackage.Link("rStyles","styles","styles.xml"));
            var font=S(document,"font");if(!ValidFont(font))font="Times New Roman";
            var styles=new XElement(W+"styles",new XAttribute(XNamespace.Xmlns+"w",W));
            foreach(var name in new[]{"Normal","Title","Heading1","Heading2","Authors","Small","FootnoteText"}) {
                bool heading=name.StartsWith("Heading")||name=="Title";
                int size=name=="Title"?36:name=="Heading1"?30:name=="Heading2"?26:name=="Small"||name=="FootnoteText"?19:23;
                var ppr=new XElement(W+"pPr",heading?new XElement(W+"keepNext"):null,new XElement(W+"widowControl"),
                    new XElement(W+"spacing",new XAttribute(W+"after",110),new XAttribute(W+"line",288),new XAttribute(W+"lineRule","auto")));
                if(name=="Title"||name=="Authors")ppr.Add(new XElement(W+"jc",new XAttribute(W+"val","center")));
                if(name.StartsWith("Heading"))ppr.Add(new XElement(W+"outlineLvl",new XAttribute(W+"val",name=="Heading1"?0:1)));
                var style=new XElement(W+"style",new XAttribute(W+"type","paragraph"),new XAttribute(W+"styleId",name),
                    new XElement(W+"name",new XAttribute(W+"val",name)),ppr,
                    new XElement(W+"rPr",new XElement(W+"rFonts",new XAttribute(W+"ascii",font),new XAttribute(W+"hAnsi",font),new XAttribute(W+"eastAsia",heading?"微软雅黑":"宋体")),
                        heading?new XElement(W+"b"):null,new XElement(W+"sz",new XAttribute(W+"val",size))));
                if(name=="Normal")style.SetAttributeValue(W+"default",1);
                styles.Add(style);
            }
            pkg.Put("word/styles.xml",styles);
            var notes=Workspace.Items(Workspace.Get(document,"notes")).OfType<string>().ToArray();
            if(notes.Length>0) {
                var foot=new XElement(W+"footnotes",new XAttribute(XNamespace.Xmlns+"w",W));
                for(int i=-1;i<=notes.Length;i++) {
                    var node=new XElement(W+"footnote",new XAttribute(W+"id",i));var p=Paragraph("","FootnoteText");
                    if(i<=0) {
                        string kind=i<0?"separator":"continuationSeparator";
                        node.SetAttributeValue(W+"type",kind);p.Add(new XElement(W+"r",new XElement(W+kind)));
                    }else p.Add(new XElement(W+"r",new XElement(W+"footnoteRef")),TextRun(" "+notes[i-1]));
                    node.Add(p);foot.Add(node);
                }
                pkg.Put("word/footnotes.xml",foot);
                rels.Add(OfficePackage.Link("rNotes","footnotes","footnotes.xml"));
                types.Add(OfficePackage.Override("word/footnotes.xml",mime+"footnotes+xml"));
            }
            pkg.Put(Types,types);pkg.Put(Rels,rels);
            var body=new XElement(W+"body");
            var images=Workspace.Rows(document,"images").ToArray();
            int columns=N(Workspace.Get(document,"columns"))==2?2:1;
            foreach(var row in Workspace.Rows(document,"paragraphs")) {
                int image=(int)N(Workspace.Get(row,"image"));
                if(image!=0) {
                    if(image<1||image>images.Length)throw new InvalidDataException("缺少插图。");
                    body.Add(InsertPicture(pkg,body,images[image-1],columns==2?7.5:15));continue;
                }
                var p=Paragraph("",S(row,"style"));
                foreach(var run in Workspace.Rows(row,"runs")) {
                    int note=(int)N(Workspace.Get(run,"footnote"));
                    if(note>0) {
                        if(note>notes.Length)throw new InvalidDataException("缺少对应脚注。");
                        p.Add(new XElement(W+"r",new XElement(W+"rPr",new XElement(W+"vertAlign",new XAttribute(W+"val","superscript"))),
                            new XElement(W+"footnoteReference",new XAttribute(W+"id",note))));
                    }else p.Add(TextRun(S(run,"text"),Equals(Workspace.Get(run,"sup"),true)));
                }
                if(Equals(Workspace.Get(row,"frontMatterEnd"),true))Child(p,"pPr").Add(Section(1));
                body.Add(p);
            }
            if(!body.HasElements)throw new InvalidDataException("没有可写入的段落。");
            body.Add(Section(columns));
            pkg.Put(Doc,new XElement(W+"document",new XAttribute(XNamespace.Xmlns+"w",W),body));
            return pkg.Save();
        }
    }
}
