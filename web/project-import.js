// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
'use strict';

let pendingImport=null,importBusy=false;
const importAreas={background:'课题背景',idea:'想法与创新',meeting:'导师交流',design:'课题设计',experiment:'实验记录',reference:'参考文献',reagent:'试剂归档',task:'任务与安排',paper:'论文草稿'};
function importMeter(){
 const s=pendingImport;if(!s||(!importBusy&&!s.paused))return '';
 const routing=['route','standard'].includes(s.mode)&&s.routeTotal!==undefined;
 const processed=routing?s.routeDone:s.files?.filter(f=>f.done).length||0,total=routing?s.routeTotal:s.files?.length||1;
 let label=s.status||'正在识别文件';
 if(s.scanning)label='扫描目录 · 已找到 '+(s.scanCount||0)+' 份文件';
 if(s.pauseRequested)label=s.scanning?'扫描结束后保存并暂停':'完成当前步骤后暂停';
 if(s.paused)label=(s.pauseSaveError?'已暂停（仅当前窗口） · ':'已暂停 · ')+(routing?'待判断的文件 ':'已识别 ')+processed+' / '+total;
 const meter=s.scanning||s.committing?'<progress></progress>':'<progress value="'+processed+'" max="'+(total||1)+'"></progress>';
 const canPause=(accessOS==='macOS'||!!window.xiangxiWindows)&&!s.committing;
 const action=s.paused?btn('继续导入','resumeImport','link'):canPause&&!s.pauseRequested?btn('暂停','pauseImport','link'):'';
 return '<div id="importProgress" class="importMeter">'+meter+'<span role="status">'+esc(label)+'</span>'+action+((s.controller||s.paused)&&!s.savingPause?btn('终止','stopImport','link'):'')+'</div>';
}
function requestImportPause(){
 const state=pendingImport;if(!state||!importBusy||state.committing)return;
 state.pauseRequested=true;updateImportMeter();
}
async function saveImportPause(state){
 if(pendingImport!==state)return;
 state.savingPause=true;updateImportMeter();
 const {controller,pauseRequested,paused,savingPause,confirmingStop,status,...saved}=state;
 try{await askBatch('checkpointWorkspace',{session:state.session,state:saved});delete state.pauseSaveError;state.status='进度已保存。'}
 catch(e){state.pauseSaveError=true;state.status='暂停进度仅保留在当前窗口：'+e.message;toast(state.status)}
 finally{delete state.savingPause;delete state.pauseRequested;state.paused=true}
}
function restoredImport(state){
 if(!db||!state?.session||pendingImport)return;
 if(db.projects.some(p=>p.importSession===state.session)){void askBatch('discardWorkspace',{session:state.session}).catch(e=>toast(e.message));return}
 pendingImport={...state,paused:true};render();
}
async function runImportRecognition(state){
 try{
  if(!state.pauseRequested)await classifyWorkspace(state);
  if(state.pauseRequested&&pendingImport===state)await saveImportPause(state);
 }finally{
  importBusy=false;render();
  if(pendingImport===state&&!state.confirmingStop&&!state.paused)reviewWorkspace();
 }
}
function resumeImport(){
 const s=pendingImport;if(!s?.paused||importBusy)return;
 s.paused=false;s.pauseRequested=false;importBusy=true;render();
 void runImportRecognition(s).catch(e=>toast(e.message));
}
function updateImportMeter(){
 const meter=document.querySelector('#importProgress');
 if(meter?.replaceWith)meter.outerHTML=importMeter();
}
function confirmStopImport(){
 const s=pendingImport;if(!s||(!s.controller&&!s.paused))return;
 s.confirmingStop=true;dialog.addEventListener('close',()=>{s.confirmingStop=false;if(pendingImport===s&&!importBusy&&!s.paused)reviewWorkspace()},{once:true});
 form('终止本次导入？',noteBlock('已选择的原文件将保留。'),()=>{
  if(s!==pendingImport)return;s.controller?.abort();pendingImport=null;if(s.session)void askBatch('discardWorkspace',{session:s.session}).catch(e=>toast(e.message));render();
 },f=>f.querySelector('.primary').textContent='确认终止');
}
function projectEntry(){
 form('添加课题','<label>课题来源<select name="mode">'+option('new','新课题',!pendingImport)+option('existing',pendingImport?'继续导入已有课题':'已有课题',!!pendingImport)+'</select></label>',d=>queueMicrotask(()=>d.mode==='new'?projectForm(false):importSetup()),f=>f.querySelector('.primary').textContent='下一步');
}
function importSetup(){
 if(importBusy)return toast('正在整理已有课题，请稍候。');
 if(pendingImport)return pendingImport.paused?resumeImport():reviewWorkspace();
 const mac=(accessOS==='macOS'||!!window.xiangxiWindows),preferred=db.aiChoices.workspaceImport?.model?'standard':'local';
 const modes=mac?'<label>识别方式<select name="mode">'+option('local','粗略识别（快）',preferred==='local')+option('standard','标准识别（推荐）',preferred==='standard')+option('deep','精确识别（慢）',false)+'</select></label><p id="importHint"></p>':'';
 form('导入已有课题',modes+'<div id="importAI">'+modelSelectors('workspaceImport')+'</div>',d=>{
  const mode=d.mode||(mac?'local':'deep'),ai=mode==='local'?null:selectedAI('workspaceImport');queueMicrotask(()=>startWorkspace(ai,mode).catch(e=>toast(e.message)));
 },f=>{
  f.querySelector('.primary').textContent='选择文件夹或压缩包';
  if(mac){const sync=()=>{const mode=f.elements.mode.value;f.querySelector('#importAI').hidden=mode==='local';f.querySelector('#importHint').textContent={local:'按文件夹和文件名区分体系，全程在本机完成。',standard:'先看目录。分不清的文件再让 AI 参考一小段正文判断体系和类别。',deep:'让 AI 阅读正文、识别图片并提取实验细节，耗时和用量较高。'}[mode]};f.elements.mode.onchange=sync;sync()}
 });
}
async function startWorkspace(ai,mode){
 if(importBusy)return;importBusy=true;
 try{
  const stage={scan:uid(),scanning:true,controller:new AbortController()};pendingImport=stage;render();
  let input;try{input=await askBatch('chooseWorkspace',{scan:stage.scan},stage.controller.signal)}finally{if(pendingImport===stage)pendingImport=null}
  if(input.cancelled||stage.controller.signal.aborted)return;
  if(!input.files.length){await askBatch('discardWorkspace',{session:input.session});throw Error('所选资料中没有支持的文件，请重新选择。')}
  pendingImport={...input,ai,mode,pauseRequested:!!stage.pauseRequested,items:[],files:input.files.map(f=>({...f,done:false}))};
  return await runImportRecognition(pendingImport);
 }finally{importBusy=false;if(!pendingImport)render()}
}
async function classifyWorkspace(state){
 const controller=state.controller=new AbortController(),signal=controller.signal;
 try{await flowJob('workspaceImport',async progress=>{
  const report=message=>{state.status=message;updateImportMeter()};
  if(['local','quick','route','standard'].includes(state.mode)){
   if(!state.indexed)await indexLocalWorkspace(state,signal,report);
   if(state.pauseRequested||signal.aborted)return;
   if(['route','standard'].includes(state.mode))await routeWorkspace(state,signal,report);
   return;
  }
  const directory=importDirectoryMap(state.files);
  for(const file of state.files){
   if(signal.aborted||state.pauseRequested)return;if(file.done)continue;report('正在读取 '+file.title);
   let body='';
   try{body=await askBatch('readWorkspace',{session:state.session,id:file.id},signal)}catch(e){file.warning=e.message}
   if(signal.aborted)return;
   if(!body.trim()){
    state.items.push(pathRecord(file,directory));file.done=true;continue;
   }
   const chunks=textPieces(body,5400);
   for(let part=file.nextPart||0;part<chunks.length;part++){
    const known=Array.from(new Set(state.items.map(x=>x.system))).slice(-32).map(name=>Array.from(name).slice(0,100).join(''));
    if(signal.aborted||state.pauseRequested)return;
    report(file.title+' · 第 '+(part+1)+' / '+chunks.length+' 段');state.requests=(state.requests||0)+1;
    const out=await flowAI('workspaceImport',state.ai,{source:file.path,material:chunks[part],part:part+1,total:chunks.length,systems:known,folderSystem:systemFromPath(file,directory)},signal);if(signal.aborted)return;
    if(!Array.isArray(out.records))throw Error('未取得文件的分类结果，可继续整理。');
    const rows=out.records.map(x=>({file:file.id,system:systemFromPath(file)||((x.system&&x.system!=='待整理')?requireText(x.system,'体系名称'):systemFromPath(file,directory)||'待整理'),area:Object.hasOwn(importAreas,x.area)?x.area:'reference',title:requireText(x.title,'记录名称'),note:typeof x.note==='string'?x.note:'',fields:x.fields&&typeof x.fields==='object'?x.fields:{},source:file.path}));
    for(const row of rows){
     const same=state.items.find(r=>r.file===row.file&&r.system===row.system&&r.area===row.area&&r.title===row.title);
     if(!same){state.items.push(row);continue}
     if(row.note&&!same.note.includes(row.note))same.note=[same.note,row.note].filter(Boolean).join('\n');
     for(const [key,value] of Object.entries(row.fields))if(!same.fields[key])same.fields[key]=value;
    }
    file.nextPart=part+1;
   }
   if(!state.items.some(r=>r.file===file.id))state.items.push(pathRecord(file,directory));
   file.done=true;updateImportMeter();
  }
 })}finally{delete state.controller}
}

const importPathAreas=[
 ['paper',/手稿|论文初稿|论文草稿|manuscripts?|drafts?/i],
 ['meeting',/组会|导师交流|会议纪要|meeting|minutes/i],
 ['experiment',/实验记录|实验日志|实验执行|分锅|投料|核磁|衍射|原始数据|表征|谱图|原始谱|实验数据|实验结果|实验批次|lab.?book|experiments?|raw.?data|spectra/i],
 ['design',/课题设计|实验设计|实验方案|protocols?|research.?plan/i],
 ['reagent',/试剂|reagents?|inventory/i],['idea',/研究想法|ideas?/i],
 ['task',/日程|任务|排期|schedule|tasks?/i],
 ['reference',/参考文献|调研文献|文献|期刊论文|references?|literature|bibliography/i],
 ['background',/课题背景|研究背景|立项依据|background/i]
];
const systemFolderPattern=/(?:第?[一二三四五六七八九十百零〇0-9]+(?:个)?(?:研究)?体系|(?:研究)?体系[ _-]*[一二三四五六七八九十百零〇甲乙丙丁戊己庚辛壬癸A-Z0-9]+|^system[ _-]+[a-z0-9]+|^system[0-9]+)/i;
const sharedFolderPattern=/^(?:课题|课题资料|研究体系|各体系|体系|博士学习|公用|公共|共用|共享|通用|综合|汇总|其他|资料|附件|数据|文档|图片|照片|归档|备份|学位论文|开题|中期|答辩|论文|实验|检测|分析|设计|图表|数据处理|input|output|archive|shared|common|project|data|files|documents|images|results|analysis|systems?)(?:区|目录|文件夹|材料|资料|记录|数据|结果|报告|执行|文件|汇总)?$/i;
function folderLabel(name){return name.replace(/^\d{1,2}[._、 -]+/,'').trim()}
function possibleSystem(name){
 const label=folderLabel(name);
 return label.length>=2&&!sharedFolderPattern.test(label)&&!importPathAreas.some(([,re])=>re.test(label))&&!/^(?:20\d{2}|第?[一二三四五六七八九十\d]+[锅批组次]|figure|fig[ ._-]*\d|week[ ._-]*\d)/i.test(label);
}
function importDirectoryMap(files){
 const groups=new Map(),counts=new Map(),directory=new Map();
 for(const f of files){
  const dirs=f.path.split('/').slice(0,-1);
  for(let i=0;i<dirs.length;i++){
   const path=dirs.slice(0,i+1).join('/'),parent=dirs.slice(0,i).join('/');
   counts.set(path,(counts.get(path)||0)+1);
   if(!groups.has(parent))groups.set(parent,new Set());groups.get(parent).add(dirs[i]);
   if(systemFolderPattern.test(dirs[i]))directory.set(path,dirs[i]);
  }
 }
 for(const [parent,names] of groups){
  const candidates=[...names].filter(possibleSystem);
  const isContainer=/(?:^|\/)(?:研究体系|各体系|体系|systems?)$/i.test(parent);
  if(parent.split('/').length>2&&!isContainer)continue;
  if(!isContainer&&candidates.length<2)continue;
  for(const name of candidates){
   const path=[parent,name].filter(Boolean).join('/');
   if(!directory.has(path)&&(isContainer||counts.get(path)>1||/^\d{1,2}[._、 -]+/.test(name)))directory.set(path,name);
  }
 }
 return directory;
}
function systemFromPath(file,directory){
 const dirs=file.path.split('/').slice(0,-1);
 const explicit=dirs.slice().reverse().find(x=>systemFolderPattern.test(x));
 if(explicit)return explicit;
 for(let i=1;i<=dirs.length;i++){const label=directory?.get(dirs.slice(0,i).join('/'));if(label)return label}
 return '';
}
function pathRecord(file,directory){
 const dirs=file.path.split('/').slice(0,-1),system=systemFromPath(file,directory)||'待整理';
 const label=[file.title,...dirs.slice().reverse()].map(x=>importPathAreas.find(([,re])=>re.test(x))?.[0]).find(Boolean);
 return {file:file.id,system,area:label||'reference',title:file.title,note:'',fields:{},source:file.path,needsRouting:!label||system==='待整理',areaKnown:!!label};
}
async function indexLocalWorkspace(state,signal,progress){
 const directory=importDirectoryMap(state.files);
 for(let i=state.items.length;i<state.files.length;i++){
  if(signal.aborted||state.pauseRequested)return;
  const f=state.files[i];state.items.push(pathRecord(f,directory));f.done=true;
  if((i+1)%100===0){progress('按目录识别 '+(i+1)+' / '+state.files.length+' 份');await new Promise(resolve=>setTimeout(resolve,0))}
 }
 state.indexed=true;
}
function routeBatches(rows,maxFiles=32){
 const result=[];let batch=[],bytes=0;
 for(const row of rows){
  const chars=Array.from(row.source),path=chars.length>180?chars.slice(0,80).join('')+'…'+chars.slice(-99).join(''):row.source,cost=contextBytes(JSON.stringify(path))+40;
  if(batch.length&&(batch.length>=maxFiles||bytes+cost>7000)){result.push(batch);batch=[];bytes=0}
  batch.push({row,path});bytes+=cost;
 }
 if(batch.length)result.push(batch);return result;
}
async function routeWorkspace(state,signal,progress){
 const ambiguous=state.items.filter(r=>r.needsRouting);state.routeTotal=ambiguous.length;state.routeDone=ambiguous.filter(r=>r.routed).length;
 const batches=routeBatches(ambiguous.filter(r=>!r.routed),state.mode==='standard'?10:32);
 for(const [i,batch] of batches.entries()){
  if(signal.aborted||state.pauseRequested)return;
  const paths=batch.map(x=>x.path);
  const hints=[],standard=state.mode==='standard';
  for(const [index,{row}] of batch.entries()){
   if(!standard)break;
   if(signal.aborted||state.pauseRequested)return;
   if(!Object.hasOwn(row,'hint')){
    const ext=row.source.split('.').at(-1).toLowerCase();
    progress('判断体系 · '+row.title);
    if(['txt','md','csv','tsv','json','tex','pdf','docx','pptx','xlsx'].includes(ext)){
     try{const sample=await askBatch('readWorkspace',{session:state.session,id:row.file,preview:true},signal);row.hint=Array.from(sample||'').slice(0,300).join('')}
     catch(e){if(signal.aborted)return;row.hint=''}
    }else{row.hint=''}
   }
   if(row.hint)hints.push([index,row.hint]);
  }
  if(signal.aborted||state.pauseRequested)return;
  progress('识别体系与类别 · 第 '+(i+1)+' / '+batches.length+' 批');
  const systems=[...new Set(state.items.map(r=>r.system).filter(x=>x!=='待整理'))].slice(0,40).map(x=>x.slice(0,90));
  state.requests=(state.requests||0)+1;
  const result=await flowAI('workspaceRoute',state.ai,{paths,hints,systems},signal);
  if(signal.aborted)return;
  if(!Array.isArray(result.rows))throw Error('未取得目录分类结果，可保留本地分类。');
  const changes=new Map();
  for(const entry of result.rows){
   if(!Array.isArray(entry)||entry.length!==3)continue;
   const [index,system,area]=entry;if(!Number.isInteger(index)||!batch[index]||!Object.hasOwn(importAreas,area)||typeof system!=='string')continue;
   changes.set(index,{system:system.trim().slice(0,100)||'待整理',area});
  }
  for(const [index,{row}] of batch.entries()){
   const value=changes.get(index);if(!value)continue;
   if(row.system==='待整理')row.system=value.system;
   if(!row.areaKnown)row.area=value.area;
   row.routed=true;delete row.hint;state.routeDone++;
  }
 }
}

function reviewWorkspace(){
 const state=pendingImport;if(!state)return;
 const edits=state.review||={},page=state.page||0,pageSize=24,start=page*pageSize;
 const visible=state.items.slice(start,start+pageSize).map((row,n)=>({row,i:start+n}));
 const folders=new Set();
 for(const {row} of visible){
  const dirs=row.source.split('/').slice(0,-1);
  for(let n=1;n<=dirs.length;n++)folders.add(dirs.slice(0,n).join('/'));
 }
 const groupEdit=folders.size?'<details><summary>按文件夹调整体系</summary><label>文件夹<select name="folderGroup">'+[...folders].sort().map(x=>option(x,x,false)).join('')+'</select></label>'+field('folderSystem','这个文件夹及其子文件夹归入哪个体系')+'<button type="button" class="btn" id="assignFolder">应用到整个文件夹</button></details>':'';
 const ready=state.files.every(f=>f.done),status=state.files.filter(f=>f.done).length+' / '+state.files.length+' 份文件';
 const pendingRoutes=['route','standard'].includes(state.mode)&&state.items.some(r=>r.needsRouting&&!r.routed);
 const skipped=[...state.skipped,...state.files.filter(f=>f.warning).map(f=>f.path+' · '+f.warning)];
 const nav=state.items.length>pageSize?'<div class="actions"><button type="button" class="btn" id="prevImport" '+(!page?'disabled':'')+'>上一页</button><span>第 '+(page+1)+' / '+Math.ceil(state.items.length/pageSize)+' 页</span><button type="button" class="btn" id="nextImport" '+(start+pageSize>=state.items.length?'disabled':'')+'>下一页</button></div>':'';
 function remember(d){
  state.name=d.name;state.goal=d.goal;
  for(const {i,row} of visible){
   const edit={use:!!d['use_'+i]};for(const [key,name] of [['system','sys_'],['title','title_'],['area','area_'],['note','note_']]){
    const v=d[name+i];if(v!==row[key])edit[key]=v;
   }edits[i]=edit;
  }
 }
 form('核对导入内容',field('name','课题名称',state.name,'text',true)+field('goal','核心科学问题',state.goal)+noteBlock(status+' · 模型请求 '+(state.requests||0)+' 次')+(pendingRoutes?'<button type="button" class="btn" id="retryRoutes">继续识别剩余文件</button>':'')+'<div class="actions"><button type="button" class="btn" id="dropImport">放弃本次导入</button></div>'+
 (skipped.length?'<details><summary>跳过或需要核对的文件（'+skipped.length+'）</summary>'+noteBlock(skipped.join('\n'))+'</details>':'')+nav+
 groupEdit+visible.map(({row,i})=>{const r={...row,...edits[i]};return '<fieldset><legend>'+esc(row.source)+'</legend><label class="tick"><input type="checkbox" name="use_'+i+'" '+(r.use===false?'':'checked')+'>导入这条记录</label>'+field('sys_'+i,'研究体系',r.system)+field('title_'+i,'记录名称',r.title)+'<label>归入<select name="area_'+i+'">'+Object.entries(importAreas).map(([k,v])=>option(k,v,r.area===k)).join('')+'</select></label>'+longField('note_'+i,'资料内容',r.note)+'</fieldset>'}).join(''),d=>{
  remember(d);
  if(!ready){queueMicrotask(()=>{if(importBusy)return;importBusy=true;void runImportRecognition(state)});return}
  named(d.name,db.projects);const items=state.items.flatMap((r,i)=>{
   const edit=edits[i];if(edit?.use===false)return [];
   const values={...r,...edit};requireText(values.system,'第 '+(i+1)+' 条记录的研究体系');requireText(values.title,'第 '+(i+1)+' 条记录名称');return [values];
  });
  if(!items.length)throw Error('请至少选择一条资料。');
  queueMicrotask(()=>commitImportedProject(state,items).catch(e=>{toast(e.message);reviewWorkspace()}));
 },f=>{
  if(groupEdit)f.querySelector('#assignFolder').onclick=()=>{
   const data=Object.fromEntries(new FormData(f)),name=data.folderSystem.trim(),folder=data.folderGroup;
   if(!name)return toast('请填写体系名称。');
   remember(data);let n=0;
   state.items.forEach((row,i)=>{if(row.source.startsWith(folder+'/')){(edits[i]||={}).system=name;n++}});
   reviewWorkspace();toast('已调整 '+n+' 条记录。');
  };
  if(pendingRoutes)f.querySelector('#retryRoutes').onclick=async()=>{
   if(importBusy)return;remember(Object.fromEntries(new FormData(f)));dialog.close();importBusy=true;
   await runImportRecognition(state)
  };
  if(nav)for(const [id,step] of [['prevImport',-1],['nextImport',1]])f.querySelector('#'+id).onclick=()=>{
   remember(Object.fromEntries(new FormData(f)));state.page=page+step;reviewWorkspace();dialog.scrollTop=0;
  };
  f.querySelector('.primary').textContent=ready?'确认创建课题':'继续 AI 整理';
  f.querySelector('#dropImport').onclick=()=>{pendingImport=null;dialog.close();askBatch('discardWorkspace',{session:state.session}).catch(e=>toast(e.message))};
 });
}
function buildImportedProject(state,items,files){
 const p={id:uid(),importSession:state.session,name:state.name,goal:state.goal||'',systems:[],mainNodes:initialNodes(mainTitles),otherNodes:initialNodes(otherTitles)},tasks=[];
 const groups=new Map(),background=[];
 for(const r of items){
  const file=files?.[r.file];
  if(typeof file!=='string'||!file.trim())throw Error('原件未能保存，请重新导入：'+r.source);
  if(!groups.has(r.system)){
   const s={id:uid(),name:r.system,number:p.systems.length+1,color:tones[p.systems.length%tones.length],goal:'',references:[]};
   groups.set(r.system,{s,byFile:new Map()});p.systems.push(s);
  }
  const {s,byFile}=groups.get(r.system);
  let ref=byFile.get(file);
  if(!ref){
   ref={id:uid(),title:r.source.split('/').at(-1),file,kind:'研究资料',source:r.source,note:r.note};
   s.references.push(ref);byFile.set(file,ref);
  }
  const f=r.fields||{},entry={id:uid(),title:r.title,sourceRef:ref.id,source:r.source},value=k=>typeof f[k]==='string'?f[k]:'';
  switch(r.area){
   case 'background':background.push(s.name+' · '+(r.note||r.title));break;
   case 'idea':case 'meeting':(s[r.area==='idea'?'ideas':'meetings']||=[]).push({...entry,text:r.note,date:value('date')});break;
   case 'design':(s.designs||=[]).push({...entry,version:1,question:value('question'),steps:value('steps')||r.note,controls:value('controls'),readout:value('readout'),batchOutline:Array.isArray(f.batchOutline)?f.batchOutline.filter(x=>typeof x==='string'):[],refs:[ref.id]});break;
   case 'experiment':(s.experiments||=[]).push({...entry,purpose:value('purpose'),question:value('question'),materials:value('materials'),procedure:value('procedure'),note:r.note,log:value('observation')?[{id:uid(),date:value('date'),observation:value('observation')}]:[],results:value('result')?[{id:uid(),method:value('method')||'待核对',text:value('result'),pendingReview:true}]:[]});break;
   case 'task':tasks.push({...entry,project:p.id,system:s.id,title:r.title,date:validDate(value('date'))?value('date'):'',time:'',done:false,detail:r.note});break;
   case 'reagent':(s.reagents||=[]).push({...entry,name:r.title,cas:validCAS(value('cas'))?value('cas'):'',amount:value('amount'),note:r.note});break;
   case 'paper':(s.importedPapers||=[]).push({...entry,body:r.note,file:ref.file});break;
   default:ref.title=r.title;ref.kind='参考文献';ref.note=r.note;for(const k of ['authors','doi','journal','year'])if(value(k))ref[k]=value(k);
  }
 }
 if(background.length)p.researchBackground=background.join('\n\n');
 return {p,tasks};
}
async function commitImportedProject(state,items){
 if(importBusy)return;importBusy=true;state.committing=true;state.status='正在保存选定的原件…';render();
 try{const files=await askBatch('commitWorkspace',{session:state.session,ids:[...new Set(items.map(r=>r.file))]});named(state.name,db.projects);
  const result=buildImportedProject(state,items,files);db.projects.push(result.p);db.tasks.push(...result.tasks);db.current=result.p.id;
  collapsedProject='';filter='';area='';view='overview';resetChat();pendingImport=null;
  const session=state.session;
  save(true,()=>{
   toast('已有课题已导入。');
   void askBatch('discardWorkspace',{session}).catch(e=>toast('课题已保存，清理临时文件失败。'+e.message));
  });
 }finally{state.committing=false;importBusy=false;render()}
}
