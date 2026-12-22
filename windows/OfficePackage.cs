// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace Xiangxi {
    // Read only the parts of a document that are required. All other parts
    // are copied unchanged, including bibliography fields, charts and media.
    internal sealed class OfficePackage {
        internal static readonly XNamespace Rel="http://schemas.openxmlformats.org/package/2006/relationships";
        internal static readonly XNamespace R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        internal static readonly XNamespace CT="http://schemas.openxmlformats.org/package/2006/content-types";
        internal static readonly XNamespace Draw="http://schemas.openxmlformats.org/drawingml/2006/main";
        internal static readonly XNamespace Pic="http://schemas.openxmlformats.org/drawingml/2006/picture";
        internal readonly Dictionary<string,byte[]> Parts=new Dictionary<string,byte[]>(StringComparer.Ordinal);
        internal static byte[] Read(Stream input,long size,long limit) {
            if(size<0||size>limit)throw new InvalidDataException("文件过大，请拆分后导入。");
            var data=new byte[(int)size];
            int pos=0;
            while(pos<data.Length) {
                int n=input.Read(data,pos,data.Length-pos);
                if(n==0)throw new InvalidDataException("文件内容不完整。");
                pos+=n;
            }
            if(input.ReadByte()!=-1)throw new InvalidDataException("文件大小与目录不一致。");
            return data;
        }
        internal static byte[] FileContents(string path,int mb=64) {
            Bundle.NoLink(path);
            using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
                return Read(stream,stream.Length,mb*1024L*1024L);
        }
        internal OfficePackage() {}
        internal OfficePackage(byte[] data,Func<string,bool> include=null) {
            using(var zip=new ZipArchive(new MemoryStream(data),ZipArchiveMode.Read)) {
                if(zip.Entries.Count>16000)throw new InvalidDataException("文档内部文件过多。");
                long left=include==null?256L*1024*1024:72L*1024*1024;
                foreach(var entry in zip.Entries) {
                    string name=entry.FullName;
                    if(entry.Name.Length==0 || include!=null&&!include(name))continue;
                    if(name.Contains("\\")||name.StartsWith("/")||name.Split('/').Any(s=>s=="..")||Parts.ContainsKey(name))
                        throw new InvalidDataException("文档内部文件路径异常或重复。");
                    using(var stream=entry.Open())Parts.Add(name,Read(stream,entry.Length,Math.Min(left,name.EndsWith(".xml")?32*1024*1024:128*1024*1024)));
                    left-=entry.Length;
                }
            }
        }
        internal static XDocument Parse(byte[] data) {
            var settings=new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=32*1024*1024};
            using(var reader=XmlReader.Create(new MemoryStream(data),settings))
                return XDocument.Load(reader,LoadOptions.PreserveWhitespace);
        }
        internal XDocument Xml(string name) {
            byte[] data;
            if(!Parts.TryGetValue(name,out data))throw new InvalidDataException("缺少文档部件 "+name+"，请检查原文件。");
            return Parse(data);
        }
        internal void Put(string name,XContainer doc) {
            using(var stream=new MemoryStream()) {
                using(var writer=XmlWriter.Create(stream,new XmlWriterSettings{Encoding=new UTF8Encoding(false),Indent=false,NewLineHandling=NewLineHandling.Entitize}))
                    doc.WriteTo(writer);
                Parts[name]=stream.ToArray();
            }
        }
        internal static XElement Link(string id,string type,string target) {
            return new XElement(Rel+"Relationship",new XAttribute("Id",id),new XAttribute("Type",R.NamespaceName+"/"+type),new XAttribute("Target",target));
        }
        internal static XElement Override(string part,string type) {
            return new XElement(CT+"Override",new XAttribute("PartName","/"+part),new XAttribute("ContentType",type));
        }
        internal byte[] Save() {
            using(var stream=new MemoryStream()) {
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Create,true)) {
                    foreach(var entry in Parts)
                        using(var output=zip.CreateEntry(entry.Key,CompressionLevel.Fastest).Open())
                            output.Write(entry.Value,0,entry.Value.Length);
                }
                return stream.ToArray();
            }
        }
        internal static string Relative(string root,string target) {
            var parts=new List<string>();
            if(!target.StartsWith("/"))parts.AddRange(root.Split('/').Where(x=>x!=""));
            foreach(var raw in target.Split('/')) {
                string part=Uri.UnescapeDataString(raw);
                if(part==""||part==".")continue;
                if(part==".."){
                    if(parts.Count==0)throw new InvalidDataException("文档关联路径无效。");
                    parts.RemoveAt(parts.Count-1);
                }else parts.Add(part);
            }
            return String.Join("/",parts);
        }
        internal string[] Ordered(bool sheet) {
            var basePath=sheet?"xl":"ppt";
            var index=sheet?"workbook.xml":"presentation.xml";
            var path=basePath+"/"+(sheet?"worksheets":"slides")+"/";
            var type=sheet?"/worksheet":"/slide";
            var targets=Xml(basePath+"/_rels/"+index+".rels").Root.Elements()
                .Where(r=>r.Name.LocalName=="Relationship"&&(string)r.Attribute("TargetMode")!="External")
                .ToDictionary(r=>(string)r.Attribute("Id"));
            var names=new List<string>();
            foreach(var el in Xml(basePath+"/"+index).Descendants().Where(n=>n.Name.LocalName==(sheet?"sheet":"sldId")&&n.Parent.Name.LocalName==(sheet?"sheets":"sldIdLst"))) {
                string id=(string)el.Attributes().FirstOrDefault(a=>a.Name.LocalName=="id"&&a.Name.Namespace!=XNamespace.None);
                XElement row;
                if(id==null||!targets.TryGetValue(id,out row))throw new InvalidDataException("工作表或幻灯片关联缺失。");
                var kind=(string)row.Attribute("Type")??"";
                if(sheet&&new[]{"/chartsheet","/dialogsheet","/xlMacrosheet","/xlIntlMacrosheet"}.Any(s=>kind.EndsWith(s)))continue;
                var name=Relative(basePath,(string)row.Attribute("Target")??"");
                if(!kind.EndsWith(type)||!name.StartsWith(path,StringComparison.Ordinal)||!name.EndsWith(".xml")||!Parts.ContainsKey(name)||names.Contains(name))
                    throw new InvalidDataException("未能定位工作表或幻灯片。");
                names.Add(name);
            }
            return names.ToArray();
        }
    }
}
