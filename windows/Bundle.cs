using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Linq;

namespace Xiangxi {
    // Assets come exclusively from the executable. Verify every cached file
    // before loading native DLLs, .NET assemblies or the privileged UI.
    internal static class Bundle {
        internal static string Digest(Stream input) {
            using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
        }
        internal static string FileHash(string path) {using(var s=File.OpenRead(path))return Digest(s);}
        internal static void NoLink(string path) {
            if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("不能使用链接文件或目录。"+Path.GetFileName(path));
        }
        internal static string Install(string directory) {
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Xiangxi.App")) {
                if(stream==null)throw new InvalidDataException("缺少内置资源。");
                string folder=Path.Combine(directory,Digest(stream).Substring(0,24));
                stream.Position=0;
                Directory.CreateDirectory(directory); NoLink(directory);
                Directory.CreateDirectory(folder); NoLink(folder);
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)) {
                    foreach(var entry in zip.Entries) {
                        var parts=entry.FullName.Split('/');
                        if(parts.Any(p=>p.Length==0 || p=="." || p==".." || p.IndexOfAny(Path.GetInvalidFileNameChars())>=0))
                            throw new InvalidDataException("内置资源名无效。");
                        var path=folder;
                        for(int i=0;i<parts.Length-1;i++) {
                            path=Path.Combine(path,parts[i]);Directory.CreateDirectory(path);NoLink(path);
                        }
                        path=Path.Combine(path,parts.Last());
                        if(File.Exists(path)) {
                            NoLink(path);
                            using(var embedded=entry.Open()) if(new FileInfo(path).Length==entry.Length && FileHash(path)==Digest(embedded))continue;
                        }
                        var temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                        try {
                            using(var input=entry.Open())using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write))input.CopyTo(output);
                            if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
                        } finally {if(File.Exists(temp))File.Delete(temp);}
                    }
                }
                return folder;
            }
        }
    }
}
