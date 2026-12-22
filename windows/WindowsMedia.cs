// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Text.RegularExpressions;

namespace Xiangxi {
    // Load the built-in WinRT PDF and OCR components on demand. Missing system
    // languages must not prevent opening the workspace or reading a text PDF.
    internal static class WindowsMedia {
        static Type WinType(string name) {
            string ns=name.Substring(0,name.LastIndexOf('.'));
            var t=Type.GetType(name+", "+ns+", ContentType=WindowsRuntime",false);
            if(t==null)throw new NotSupportedException("Windows 未提供 "+name+" 组件。");
            return t;
        }
        static object Property(object instance,string name){
            return instance.GetType().GetProperty(name).GetValue(instance,null);
        }
        static MethodInfo Method(object obj,string name,int count) {
            var type=obj as Type??obj.GetType();
            var methods=type.GetMethods(BindingFlags.Public|(obj is Type?BindingFlags.Static:BindingFlags.Instance));
            var choice=methods.FirstOrDefault(m=>m.Name==name&&m.GetParameters().Length==count);
            if(choice==null)throw new MissingMethodException(type.Name,name);
            return choice;
        }
        static object Invoke(object obj,string name,params object[] args) {
            return Method(obj,name,args.Length).Invoke(obj is Type?null:obj,args);
        }
        static void Release(object item){var obj=item as IDisposable;if(obj!=null)obj.Dispose();}
        static async Task<object> Perform(object obj,string name,params object[] args){
            var method=Method(obj,name,args.Length);
            object op=method.Invoke(obj is Type?null:obj,args);
            Type control=WinType("Windows.Foundation.IAsyncInfo");
            var state=control.GetProperty("Status");
            var end=DateTime.UtcNow.AddSeconds(30);
            while(Convert.ToInt32(state.GetValue(op,null))==0) {
                if(DateTime.UtcNow>end){control.GetMethod("Cancel").Invoke(op,null);throw new TimeoutException("系统处理文件超时。");}
                await Task.Delay(15);
            }
            try{return method.ReturnType.GetMethod("GetResults").Invoke(op,null);}
            finally{control.GetMethod("Close").Invoke(op,null);}
        }
        static async Task<object> Storage(string path) {
            Bundle.NoLink(path);
            return await Perform(WinType("Windows.Storage.StorageFile"),"GetFileFromPathAsync",Path.GetFullPath(path));
        }
        internal static async Task Render(string path,string output,int index) {
            var input=await Storage(path);
            var doc=await Perform(WinType("Windows.Data.Pdf.PdfDocument"),"LoadFromFileAsync",input);
            var page=Invoke(doc,"GetPage",(uint)Math.Min(index,Convert.ToInt32(Property(doc,"PageCount"))-1));
            object stream=null;
            try{
                using(File.Create(output)){}
                var target=await Storage(output);
                stream=await Perform(target,"OpenAsync",Enum.Parse(WinType("Windows.Storage.FileAccessMode"),"ReadWrite"));
                var options=Activator.CreateInstance(WinType("Windows.Data.Pdf.PdfPageRenderOptions"));
                options.GetType().GetProperty("DestinationWidth").SetValue(options,(uint)1050,null);
                await Perform(page,"RenderToStreamAsync",stream,options);
            }finally{Release(stream);Release(page);}
        }
        internal static async Task Wave(string input,string output) {
            using(File.Create(output)){}
            var source=await Storage(input);var dest=await Storage(output);
            var converter=Activator.CreateInstance(WinType("Windows.Media.Transcoding.MediaTranscoder"));
            var profile=Invoke(WinType("Windows.Media.MediaProperties.MediaEncodingProfile"),"CreateWav",
                Enum.Parse(WinType("Windows.Media.MediaProperties.AudioEncodingQuality"),"Low"));
            var pcm=Invoke(WinType("Windows.Media.MediaProperties.AudioEncodingProperties"),"CreatePcm",(uint)16000,(uint)1,(uint)16);
            profile.GetType().GetProperty("Audio").SetValue(profile,pcm,null);
            var request=await Perform(converter,"PrepareFileTranscodeAsync",source,dest,profile);
            if(!Convert.ToBoolean(Property(request,"CanTranscode")))throw new InvalidDataException("当前系统缺少录音格式解码器。");
            await Perform(request,"TranscodeAsync");
        }
        internal static async Task<string> ImageText(string path) {
            var file=await Storage(path);
            object stream=null,image=null;
            try {
                stream=await Perform(file,"OpenAsync",Enum.Parse(WinType("Windows.Storage.FileAccessMode"),"Read"));
                var decoder=await Perform(WinType("Windows.Graphics.Imaging.BitmapDecoder"),"CreateAsync",stream);
                var engine=Invoke(WinType("Windows.Media.Ocr.OcrEngine"),"TryCreateFromUserProfileLanguages");
                if(engine==null)throw new NotSupportedException("系统缺少对应语言的文字识别组件。");
                image=await Perform(decoder,"GetSoftwareBitmapAsync",Enum.Parse(WinType("Windows.Graphics.Imaging.BitmapPixelFormat"),"Bgra8"),
                    Enum.Parse(WinType("Windows.Graphics.Imaging.BitmapAlphaMode"),"Premultiplied"));
                var result=await Perform(engine,"RecognizeAsync",image);
                string text=(string)Property(result,"Text");
                if(String.IsNullOrWhiteSpace(text))throw new InvalidDataException("照片中没有识别出清晰文字。");
                return text;
            }finally{Release(image);Release(stream);}
        }
    }
    internal sealed partial class Workspace {
        internal async Task<string> JournalFigure(string path) {
            if(!path.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请选择 PDF 文件。");
            var pages=await Task.Run(()=>DocumentText.Pdf(path,null,18));
            int index=Array.FindIndex(pages,text=>Regex.IsMatch(text,@"(?:figure|fig\.?|图)\s*1\b",RegexOptions.IgnoreCase));
            string stage=Path.Combine(root,"page-"+Guid.NewGuid()+".png");
            try{await WindowsMedia.Render(path,stage,Math.Max(0,index));return Jpeg(stage);}
            finally{if(File.Exists(stage))File.Delete(stage);}
        }
        internal async Task<string> PhotoText(string path) {
            var stage=Path.Combine(root,"label-"+Guid.NewGuid()+".jpg");
            try {
                File.WriteAllBytes(stage,Convert.FromBase64String(await Task.Run(()=>Jpeg(path))));
                return await WindowsMedia.ImageText(stage);
            } catch(Exception ex){
                throw new InvalidOperationException("系统未能识别照片，请使用图像模型或手动填写标签文字。"+ex.GetBaseException().Message);
            }finally{if(File.Exists(stage))File.Delete(stage);}
        }
    }
}
