// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Globalization;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text;
using System.Threading.Tasks;

using System.Windows.Forms;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi {
    internal sealed class SpeechCapture {
        SpeechRecognitionEngine engine;
        Form bound;
        static RecognizerInfo Recognizer() {
            var available=SpeechRecognitionEngine.InstalledRecognizers();
            var language=CultureInfo.CurrentUICulture;
            var info=available.FirstOrDefault(r=>r.Culture.Name==language.Name)??
                available.FirstOrDefault(r=>r.Culture.TwoLetterISOLanguageName==language.TwoLetterISOLanguageName)??
                available.FirstOrDefault(r=>r.Culture.Name=="zh-CN")??available.FirstOrDefault();
            if(info==null)throw new NotSupportedException("未安装 Windows 桌面语音识别语言。可手动填写文字或粘贴已转写内容。");
            return info;
        }
        internal static string Recognize(string path) {
            using(var speech=new SpeechRecognitionEngine(Recognizer())) {
                speech.LoadGrammar(new DictationGrammar());
                speech.SetInputToWaveFile(path);
                // A recognizer automatically detaches its input stream at EOF.
                // Recognize repeatedly can therefore throw after returning the final
                // sentence. Use a single multi-utterance session and await EOF.
                var text=new StringBuilder();
                var finished=new TaskCompletionSource<Exception>();
                speech.SpeechRecognized+=(s,e)=>{
                    lock(text)if(text.Length<=1000000&&!String.IsNullOrWhiteSpace(e.Result.Text))text.AppendLine(e.Result.Text);
                };
                speech.RecognizeCompleted+=(s,e)=>finished.TrySetResult(e.Error);
                speech.RecognizeAsync(RecognizeMode.Multiple);
                if(!finished.Task.Wait(TimeSpan.FromMinutes(60))){
                    speech.RecognizeAsyncCancel();throw new TimeoutException("转写用时过长，请将录音分段。");
                }
                if(finished.Task.Result!=null)throw finished.Task.Result;
                if(text.Length>1000000)throw new InvalidDataException("录音过长，请分段转写。");
                if(text.Length==0)throw new InvalidDataException("没有识别到清晰语音，请检查录音及系统语音语言。");
                return text.ToString().Trim();
            }
        }
        internal static string AudioCheck(string folder) {
            var recognizer=Recognizer();
            var path=Path.Combine(folder,"voice-test.wav");
            using(var voice=new SpeechSynthesizer()) {
                var installed=voice.GetInstalledVoices().FirstOrDefault(v=>v.Enabled&&v.VoiceInfo.Culture.TwoLetterISOLanguageName==recognizer.Culture.TwoLetterISOLanguageName);
                if(installed==null)throw new NotSupportedException("没有与识别器同语种的合成语音。");
                voice.SelectVoice(installed.VoiceInfo.Name);voice.SetOutputToWaveFile(path);
                voice.Speak(recognizer.Culture.Name.StartsWith("zh")?"请在星期五下午三点参加工作会议。":"Please attend the meeting on Friday afternoon at three o'clock.");
            }
            string text=Recognize(path);
            return "从生成的 WAV 文件读取语音通过，系统语言 "+recognizer.Culture.Name+"，识别字符数 "+text.Length;
        }
        internal void Stop() {
            var old=engine;engine=null;
            if(old==null)return;
            try{old.RecognizeAsyncCancel();}catch(InvalidOperationException){}
            old.Dispose();
        }
        internal void Start(Form form,bool meeting,string token,Action<string,object> emit) {
            Stop();
            var current=new SpeechRecognitionEngine(Recognizer());engine=current;
            string draft="";int segment=0;
            Action<Action> ui=callback=>{
                if(!form.IsDisposed&&form.IsHandleCreated&&!form.Disposing)form.BeginInvoke(new Action(()=>{if(engine==current)callback();}));
            };
            Action<string,bool> publish=(text,complete)=>{
                if(meeting)emit("meetingSpeech",new{token,segment,text});
                else emit("voice",new{token,text=(draft+text).Trim(),final=false});
                if(complete){segment++;draft+=text+" ";}
            };
            try{
                current.LoadGrammar(new DictationGrammar());
                current.SpeechHypothesized+=(s,e)=>ui(()=>publish(e.Result.Text,false));
                current.SpeechRecognized+=(s,e)=>ui(()=>publish(e.Result.Text,true));
                current.RecognizeCompleted+=(s,e)=>ui(()=>{
                    string error=e.Error==null?"":"语音输入停止，请检查输入设备和系统语音语言。";
                    if(meeting)emit("meetingSpeech",new{token,error=error==""?"语音输入已结束，已识别文字会保留。":error});
                    else emit("voice",new{token,text=draft.Trim(),final=true,error});
                    Stop();
                });
                current.SetInputToDefaultAudioDevice();
                current.RecognizeAsync(RecognizeMode.Multiple);
                if(bound!=form){bound=form;form.FormClosed+=delegate{Stop();};}
            }catch{Stop();throw;}
        }
    }
    internal sealed partial class Workspace {
        SpeechCapture capture;
        async Task Speech(Map m) {
            var op=Str(m,"op");
            if(op=="stopVoice"||op=="stopMeetingMic"){if(capture!=null)capture.Stop();return;}
            if(op=="voice"||op=="startMeetingMic"){
                if(capture==null)capture=new SpeechCapture();
                capture.Start(window,op=="startMeetingMic",Str(m,"token"),emit);
                return;
            }
            string file=Attachment(op=="transcribe"?"Recordings":"Reagents",Str(m,"file"));
            Bundle.NoLink(file);
            if(new FileInfo(file).Length>512L*1024*1024)throw new InvalidDataException("录音超过 512 MB，请分段转写。");
            string tmp=Path.Combine(root,"audio-"+Guid.NewGuid()+".wav");
            try {
                string path=file;
                if(!file.EndsWith(".wav",StringComparison.OrdinalIgnoreCase)) {
                    await WindowsMedia.Wave(file,tmp);path=tmp;
                }
                m["text"]=await Task.Run(()=>SpeechCapture.Recognize(path));
                emit(op=="transcribe"?"transcribed":"reagentRecognized",m);
            } catch(Exception e) {
                throw new InvalidOperationException("本机转写未完成。请尝试单声道 PCM WAV，或粘贴文字。"+e.GetBaseException().Message);
            } finally{if(File.Exists(tmp))File.Delete(tmp);}
        }
    }
}
