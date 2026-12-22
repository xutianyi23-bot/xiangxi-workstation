// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed class ImportSession {
        internal const string DataTypes="txt csv tsv md json xlsx pdf docx";
        internal const string ReferenceTypes="pdf txt md docx csv tsv json tex pptx xlsx png jpg jpeg bmp tif tiff dat jdx dx";
        internal sealed class Origin {
            public string FileName {get;set;}
            public string Relative {get;set;}
            public long Size {get;set;}
            public long Modified {get;set;}
            public bool Packed {get;set;}
            public Origin(){}
        }
        internal readonly string ID;
        internal readonly string Folder;
        internal readonly Dictionary<string,Origin> Files;
        internal readonly List<object> Entries=new List<object>();
        internal readonly List<string> Skipped=new List<string>();
        long bytes;
        DateTime last;
        internal ImportSession(string root,string session=null,Dictionary<string,Origin> files=null) {
            ID=session??Guid.NewGuid().ToString();
            if(!ValidID(ID))throw new InvalidDataException("导入编号无效。");
            Folder=Path.Combine(root,"PendingImports",ID);
            Files=files??new Dictionary<string,Origin>();
            if(Files.Count>5000)throw new InvalidDataException("导入清单太长。");
            foreach(var pair in Files) {
                var row=pair.Value;
                if(!ValidID(pair.Key)||row==null||!SafePath(row.Relative)||!Supported(row.Relative,ReferenceTypes)||
                   row.Size<0||row.Size>64*1024*1024||(!row.Packed&&(!Path.IsPathRooted(row.FileName)||
                   !String.Equals(Path.GetFileName(row.FileName),Path.GetFileName(row.Relative),StringComparison.OrdinalIgnoreCase))))
                    throw new InvalidDataException("暂停的文件清单无效。");
                bytes+=row.Size;
            }
            if(bytes>1024L*1024*1024)throw new InvalidDataException("导入清单过大。");
        }
        internal static bool ValidID(string id) {Guid value;return Guid.TryParseExact(id,"D",out value);}
        static bool Supported(string name,string types) {return types.Split(' ').Contains(Path.GetExtension(name).ToLowerInvariant().TrimStart('.'));}
        internal static bool SafePath(string name) {
            return !String.IsNullOrEmpty(name)&&name.Length<=2048&&name.IndexOfAny(new[]{'\\',':','\0'})<0&&
                name.Split('/').All(s=>s.Length>0&&!s.StartsWith(".")&&!s.StartsWith("~$")&&s!="__MACOSX"&&!s.Any(Char.IsControl));
        }
        static void Regular(string file) {
            var current=new FileInfo(file);
            if(!current.Exists)throw new FileNotFoundException("找不到导入原件，请核对文件或重新导入。",Path.GetFileName(file));
            Bundle.NoLink(file);
            for(var d=current.Directory;d!=null;d=d.Parent)Bundle.NoLink(d.FullName);
        }
        static void Walk(IEnumerable<string> paths,CancellationToken token,Action<string,string> file,Action<string,string> skip) {
            var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            int visited=0;
            Action<string,string,int> visit=null;
            visit=(path,relative,depth)=>{
                token.ThrowIfCancellationRequested();
                if(++visited>50000)throw new InvalidDataException("目录中条目过多，请按子目录分批导入。");
                if(!SafePath(relative)||!seen.Add(path))return;
                if(depth>48){skip(relative,"子目录层数过多。");return;}
                try {
                    var attrs=File.GetAttributes(path);
                    if((attrs&(FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReparsePoint))!=0)return;
                    if((attrs&FileAttributes.Directory)==0) {file(path,relative);return;}
                    foreach(string child in Directory.EnumerateFileSystemEntries(path).Take(50001).OrderBy(p=>p,StringComparer.OrdinalIgnoreCase))
                        visit(child,relative+"/"+Path.GetFileName(child),depth+1);
                }catch(IOException ex){skip(relative,ex.Message);}
                catch(UnauthorizedAccessException ex){skip(relative,ex.Message);}
            };
            foreach(var p in paths) {
                var path=Path.GetFullPath(p);
                if(path.Length>Path.GetPathRoot(path).Length)path=path.TrimEnd(Path.DirectorySeparatorChar);
                var name=Path.GetFileName(path);
                if(name=="")throw new InvalidDataException("请选择资料所在文件夹，避免扫描整个磁盘。");
                visit(path,name,0);
            }
        }
        internal static object Data(IEnumerable<string> paths) {
            var entries=new List<object>();var skipped=new List<object>();int used=0;
            Action<string,string> skip=(name,reason)=>{if(skipped.Count<5000)skipped.Add(new{name,reason});};
            Walk(paths,CancellationToken.None,(path,name)=>{
                if(!Supported(name,DataTypes))return;
                try {
                    if(new FileInfo(path).Length>32*1024*1024){skip(name,"文件超过 32 MB，请拆分后导入。");return;}
                    var text=String.Join("\n",DocumentText.Pages(path));
                    text=Supported(name,"csv tsv")?text.Trim('\n','\r'):text.Trim();
                    int length=Encoding.UTF8.GetByteCount(text);
                    if(String.IsNullOrWhiteSpace(text)){skip(name,"文件没有可读的数据。");return;}
                    if(length>96000){skip(name,"提取的文本超过 96 KB，请先整理需要写入论文的数据。");return;}
                    if(used+length>16000000||entries.Count>=2000){skip(name,"本批素材过多，请拆分后导入。");return;}
                    used+=length;entries.Add(new{name,text});
                }catch(Exception ex){skip(name,ex.GetBaseException().Message);}
            },skip);
            if(entries.Count+skipped.Count==0)skip("所选资料","没有找到支持的数据文件。可选择 CSV、TSV、XLSX、TXT、MD、JSON、DOCX 或带文字的 PDF。");
            return new{entries,skipped};
        }
        internal void Scan(string[] selected,CancellationToken token,Action<int> progress) {
            Action<string,string> skip=(name,reason)=>{if(Skipped.Count<5000)Skipped.Add(name+" · "+reason);};
            Action<string,string,long,ZipArchiveEntry> stage=(path,name,size,entry)=>{
                token.ThrowIfCancellationRequested();
                if(!SafePath(name)||!Supported(name,ReferenceTypes)){skip(name,"不支持的文件");return;}
                if(size<0||size>64L*1024*1024||bytes+size>1024L*1024*1024||Files.Count>=5000){skip(name,"超出导入容量");return;}
                var id=Guid.NewGuid().ToString();
                if(entry!=null) {
                    Directory.CreateDirectory(Path.GetDirectoryName(Folder));Bundle.NoLink(Path.GetDirectoryName(Folder));
                    Directory.CreateDirectory(Folder);Bundle.NoLink(Folder);
                    path=Path.Combine(Folder,id+Path.GetExtension(name).ToLowerInvariant());
                    try {
                        using(var source=entry.Open())
                        using(var target=new FileStream(path,FileMode.CreateNew,FileAccess.Write)) {
                            byte[] buffer=new byte[65536];long n=0;int count;
                            while((count=source.Read(buffer,0,buffer.Length))>0) {
                                token.ThrowIfCancellationRequested();
                                if((n+=count)>size)throw new InvalidDataException("压缩包中的文件大小与目录不一致。");
                                target.Write(buffer,0,count);
                            }
                            if(n!=size)throw new InvalidDataException("压缩包中的文件不完整。");
                        }
                    }catch{if(File.Exists(path))File.Delete(path);throw;}
                }
                var info=new FileInfo(path);
                if(info.Length!=size)throw new InvalidDataException("扫描期间文件发生了变化，请重新选择。");
                Files[id]=new Origin {FileName=entry==null?path:null,Relative=name,Size=size,Modified=info.LastWriteTimeUtc.Ticks,Packed=entry!=null};
                Entries.Add(new{id,path=name,title=Path.GetFileName(name),size});bytes+=size;
                if(progress!=null&&(DateTime.UtcNow-last).TotalMilliseconds>=200){last=DateTime.UtcNow;progress(Files.Count);}
            };
            Walk(selected,token,(path,name)=>{
                if(!Supported(name,"zip")) {stage(path,name,new FileInfo(path).Length,null);return;}
                // Never use archive entry names as filesystem paths. Only GUIDs and
                // allow-listed extensions are materialised in our staging directory.
                var unique=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                try {
                    using(var stream=File.OpenRead(path))
                    using(var archive=new ZipArchive(stream,ZipArchiveMode.Read,false,Encoding.GetEncoding(936))) {
                        if(archive.Entries.Count>20000)throw new InvalidDataException("压缩包中条目过多。");
                        foreach(var entry in archive.Entries) {
                            token.ThrowIfCancellationRequested();
                            string relative=entry.FullName.Replace('\\','/');
                            if(relative.EndsWith("/"))continue;
                            if(!SafePath(relative)||!unique.Add(relative)||((entry.ExternalAttributes>>16)&0xf000)==0xa000){
                                skip(name,"跳过无效路径、链接或重名文件");continue;
                            }
                            try{stage(null,name+"/"+relative,entry.Length,entry);}
                            catch(InvalidDataException ex){skip(name+"/"+relative,ex.Message);}
                        }
                    }
                }catch(InvalidDataException ex){skip(name,ex.Message);}
            },skip);
            token.ThrowIfCancellationRequested();
        }
        internal string Check(string id) {
            Origin source;
            if(!Files.TryGetValue(id,out source))throw new InvalidDataException("未找到导入文件。");
            string path=source.Packed?Path.Combine(Folder,id+Path.GetExtension(source.Relative).ToLowerInvariant()):source.FileName;
            Regular(path);
            var info=new FileInfo(path);
            if(info.Length!=source.Size||info.LastWriteTimeUtc.Ticks!=source.Modified)
                throw new InvalidDataException("导入期间原文件发生变化，请重新选择。"+source.Relative);
            return path;
        }
        internal string Read(string id,bool preview) {
            string path=Check(id);
            var text=String.Join("\n",DocumentText.Pages(path));
            Check(id);
            if(preview&&text.Length>1200)text=text.Substring(0,Char.IsHighSurrogate(text[1199])?1199:1200);
            return text;
        }
        internal void Discard() {
            if(!Directory.Exists(Folder))return;
            Bundle.NoLink(Path.GetDirectoryName(Folder));Bundle.NoLink(Folder);
            foreach(var path in Directory.EnumerateFiles(Folder)) {
                if(ValidID(Path.GetFileNameWithoutExtension(path))&&Supported(path,ReferenceTypes))File.Delete(path);
            }
            if(!Directory.EnumerateFileSystemEntries(Folder).Any())Directory.Delete(Folder);
        }
    }
}
