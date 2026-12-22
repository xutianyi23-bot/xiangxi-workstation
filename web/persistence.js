'use strict';

// A save always contains the complete workspace. A later successful write also
// commits earlier edits, but an older receipt must not mark newer edits saved.
let saveRevision=0,committedRevision=0;
const afterWorkspaceSave=[];
function saveIndicator(){
 return '<span id="status" role="status">'+esc(saveStatus)+'</span>'+
  '<button type="button" data-a="retrySave" class="link" '+(saveStatus==='保存失败'?'':'hidden')+'>重新保存</button>';
}
function showSaveStatus(text){
 saveStatus=text;
 const status=document.querySelector('#status'),retry=document.querySelector('[data-a="retrySave"]');
 if(status)status.textContent=text;
 if(retry)retry.hidden=text!=='保存失败';
}
function saveReceipt(success,result){
 const revision=result?.saveRevision??saveRevision;
 if(!Number.isSafeInteger(revision)||revision<=committedRevision||revision>saveRevision)return;
 if(success){
  committedRevision=revision;
  while(afterWorkspaceSave.length&&afterWorkspaceSave[0].revision<=revision){
   const {callback}=afterWorkspaceSave.shift();
   try{callback()}catch(error){toast('工作区已保存。'+error.message)}
  }
 }
 if(revision!==saveRevision)return;
 showSaveStatus(success?'已保存到本机':'保存失败');
 if(!success)toast(result?.message||'工作区未能保存，请重新保存。');
}
function persistWorkspace(previewKey,extra={},onSaved){
 if(!db)return;
 const revision=++saveRevision;
 if(onSaved)afterWorkspaceSave.push({revision,callback:onSaved});
 showSaveStatus('正在保存');
 try{
  if(native)send('save',{state:db,saveRevision:revision,...extra});
  else{
   localStorage.setItem(previewKey,JSON.stringify(db));
   saveReceipt(true,{saveRevision:revision});
  }
 }catch(error){saveReceipt(false,{saveRevision:revision,message:error.message})}
}
function loadPreview(previewKey){
 try{
  const stored=localStorage.getItem(previewKey);
  const value=stored===null?null:JSON.parse(stored);
  if(stored!==null&&!value)throw Error('工作区文件为空。');
  window.receiveNative('load',value);
 }catch(error){window.receiveNative('loadError',error.message)}
}
