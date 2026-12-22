// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
'use strict';

const wordModelStops=new Map();
function stopWordModel(target){wordModelStops.get(target)?.abort()}
async function wordModel(kind,ai,input,target,progress){
 const local=(accessOS==='macOS'||!!globalThis.window?.xiangxiWindows)&&db.providers.some(p=>p.id===ai.provider&&p.format==='codexCLI');
 if(!local&&kind!=='wordRevision')return flowAI(kind,ai,input);
 const stop=new AbortController();
 wordModelStops.set(target,stop);
 try{
  progress(local?'正在启动本机 Codex…':'正在请求改稿模型…');
  return await flowAI(kind,ai,input,stop.signal,({stage,elapsed})=>{
   const minutes=Math.floor(elapsed/60),seconds=elapsed%60;
   progress(stage+' · 已用时 '+(minutes?minutes+' 分 ':'')+seconds+' 秒');
  });
 }finally{if(wordModelStops.get(target)===stop)wordModelStops.delete(target)}
}
function activePaperDraft(t){return t?.drafts?.find(d=>d.id===t.activeDraft)||t?.drafts?.at(-1)}
function wordPanel(s){
 const targets=paperTargets(s),t=currentTarget(s),named=t&&!t.unassigned,corpus=t?.corpus?.filter(r=>r.file)||[],ready=named&&corpus.length>0;
 const targetList=targets.filter(x=>!x.unassigned).map(x=>btn(x.name,'paperSelect',x===t?'btn selectedPlan':'btn',x.id)).join('');
 const journal='<section class="box"><div class="sect"><h2>投稿期刊</h2>'+btn(named?'添加其他期刊':'确定投稿期刊','paperNew',named?'btn':'primary')+'</div><div class="actions">'+targetList+(named?btn('投稿与排版要求','paperSettings','link'):'')+'</div></section>';
 const status=/补足 10 篇后即可学习/.test(t?.status||'')?'已有全文可直接学习，也可继续下载。':t?.status;
 const samples=named?'<section class="box"><div class="sect"><h2>期刊语料</h2><span>'+corpus.length+' / '+t.count+' 篇全文</span></div>'+(corpus.length?'':'<p>下载或补入同刊全文后，选择稿件来源。</p>')+modelSelectors('corpus')+'<div class="actions">'+(corpus.length<t.count?btn(corpus.length?'继续下载同刊全文':'下载同刊全文','paperDownloadOnly','primary'):'')+(corpus.length?btn('学习已有 '+corpus.length+' 篇','paperStudyOnly','btn'):'')+btn('补入已有全文','paperAttach','btn')+btn('查找投稿须知','paperGuide','link')+'</div>'+noteBlock(flowJobs.get('guide'+t.id)||flowJobs.get(t.id)||status||'')+(corpus.length?'<details><summary>查看语料和学习结果</summary>'+corpus.map((r,i)=>'<p>'+esc(citationLine(r,i))+' '+btn('打开全文','paperCorpusOpen','link',r.id)+'</p>').join('')+noteBlock([t.guide,t.profile?.guide].filter(Boolean).join('\n'))+'</details>':'')+'</section>':'';
 const draft=activePaperDraft(t),mode=t?.wordMode||(draft?'draft':'');
 let source='';
 if(ready){
  const options=btn('链接外部 Word 手稿','wordLink','btn')+btn('根据本体系实验生成','wordExperiment',mode==='experiment'?'btn selectedPlan':'btn');
  const previous=targets.some(x=>x!==t&&x.drafts?.length);
  const attached=(s.importedPapers||[]).filter(r=>/\.docx$/i.test(r.file));
  source='<section class="box"><div class="sect"><h2>稿件来源</h2></div><div class="actions">'+options+((previous||attached.length)?btn('选用已归档稿件','wordPrevious','btn'):'')+'</div>';
  if(mode==='experiment'){
   const measurements=measurementGroups(s).flatMap(b=>b.results.map(r=>esc(r.method||'')+' '+esc(r.text||r.sourceName||'')));
   source+='<p>'+esc(selectedAuthors(t).map(a=>a.name).join(', ')||'作者留空时使用 Author1, Author2')+' '+btn('设置作者','paperByline','link')+'</p><details><summary>本体系的实验依据</summary>'+measurements.map(x=>'<p>'+x+'</p>').join('')+'</details>';
  }
  if(mode==='draft'&&draft)source+='<p>当前稿件　'+esc(draft.title)+'</p>';
  if(mode==='experiment'||(mode==='draft'&&draft))source+=modelSelectors('manuscript')+'<div class="actions">'+(wordModelStops.has(t.id)?btn('停止本次任务','wordStop','btn'):flowJobs.has('word'+t.id)?'':btn(mode==='experiment'?'依据期刊语料生成 Word':'按期刊语料优化全文','wordStart','primary'))+'</div>';
  let lastStatus=t.wordStatus;
  if(lastStatus==='本机 Codex 在 100 秒内未返回，请检查网络与登录状态后重试。')lastStatus='上次任务已启动，旧版在 100 秒时停止了请求。可重新开始全文任务。';
  if(lastStatus==='输出达到长度上限，需缩短生成片段。')lastStatus='上次改稿达到输出上限。重新开始后，长稿会按段落分批处理。';
  source+=noteBlock(flowJobs.get('word'+t.id)||lastStatus||'')+'</section>';
 }
 const versions=(t?.drafts||[]).map((d,i)=>btn('第 '+(i+1)+' 稿 · '+d.title,'wordVersion',d===draft?'btn selectedPlan':'btn',d.id)).join('');
 const history=t&&draft?'<section class="box"><div class="sect"><h2>稿件与版本</h2></div><div class="actions">'+versions+'</div><div class="actions">'+btn('预览与继续修改','wordView','primary')+btn('用 Word 打开','wordOpen','btn')+btn('导出 .docx','wordExport','btn')+'</div>'+noteBlock(draft.feedback||'')+'</section>':'';
 const unassigned=!named&&targets.some(x=>x.unassigned&&x.drafts?.length)?'<p>已保存的手稿可在确定期刊、准备语料后选用。</p>':'';
 return journal+unassigned+samples+source+history+(named?'<details class="box" '+(s.paperTab==='revise'?'open':'')+'><summary>审稿意见</summary>'+reviewPanel(s,t)+'</details>':'');
}
function wordRowsText(rows){
 return rows.map(r=>r.runs.map(x=>x.text??x.fixed??'').join(''));
}
function wordDraft(name,file,lang,rows){
 return {id:uid(),title:name.replace(/\.docx$/i,''),wordFile:file,date:localDay(),lang,authors:[],figures:[],refs:[],abstract:'',keywords:[],sections:[{heading:'',paragraphs:wordRowsText(rows).map(text=>[{text,refs:[]}])}]};
}
async function ensureWord(d){
 if(d.wordFile)return;
 if(!d.parentDraft&&!d.feedback&&/\.docx$/i.test(d.sourceFile||'')){d.wordFile=d.sourceFile;save(false);return}
 const result=await askBatch('wordCreate',{document:await manuscriptDocument(d)});
 d.wordFile=result.file;save(false);
}
function wordAction(op,c,t,d){
 send(op,{file:d.wordFile,link:d.wordLink||'',name:d.title,revisionStatus:d.revisionStatus||'',context:{...c,target:t.id,draft:d.id}});
}
async function selectWord(c,t){
 const data=await askBatch('wordLink',{});if(!data||journalObject(c,t.id)!==t)return;
 const draft=wordDraft(data.name,data.file,t.lang,data.rows);Object.assign(draft,{wordLink:data.link,sourceFile:data.file,sourceName:data.name,journal:t.name});
 t.drafts.push(draft);t.activeDraft=draft.id;t.wordMode='draft';t.wordStatus='';save();
}
function previousWord(c,t){
 const s=locate(c),choices=paperTargets(s).filter(x=>x!==t).flatMap(x=>x.drafts.map(d=>({name:x.name+' · '+d.title,d})));
 for(const row of s.importedPapers||[])if(/\.docx$/i.test(row.file))choices.push({name:row.title,row});
 form('选用已归档稿件','<label>稿件<select name="source">'+choices.map((x,i)=>option(String(i),x.name,i===0)).join('')+'</select></label>',data=>{
  const x=choices[Number(data.source)];if(!x)return;
  void (async()=>{
   let next;if(x.d){await ensureWord(x.d);next=copyManuscriptDraft(x.d);next.id=uid();next.parentDraft=x.d.id}
   else{const doc=await askBatch('wordRead',{file:x.row.file});next=wordDraft(x.row.title,x.row.file,t.lang,doc.rows);next.sourceFile=x.row.file}
   if(journalObject(c,t.id)!==t)return;next.journal=t.name;t.drafts.push(next);t.activeDraft=next.id;t.wordMode='draft';save();
  })().catch(e=>toast(e.message));
 });
}
async function wordJournal(t,progress=()=>{}){
 const style=await revisionStyle(t),metrics=[];
 const writing=typeof learnJournalWriting==='function'
  ?journalWritingForPrompt(await learnJournalWriting(t,progress)):undefined;
 for(const r of t.corpus.filter(r=>r.file)){
  if(!r.wordStats){try{r.wordStats=await askBatch('wordSample',{file:r.file})}catch{continue}}
  if(r.wordStats?.pages)metrics.push(r.wordStats);
 }
 return {...style,guidelines:t.guide||'',profile:t.profile||null,metrics,...(writing?{writing}:{})};
}
function wordLimit(e){return /上下文|context length|maximum context|too (long|large)|输出达到长度上限|截断|token limit|HTTP 413/i.test(e.message)}
// Estimate the JSON the model would emit if it rewrote every editable run.
function wordBatchSize(row){
 return contextBytes(JSON.stringify(row.runs))+contextBytes(row.id)+40;
}
function wordBatches(rows,limit){
 const batches=[];let batch=[],bytes=0,runs=0;
 for(const row of rows){
  const size=wordBatchSize(row),editable=row.runs.filter(run=>run.id).length;
  if(batch.length&&(bytes+size>limit||runs+editable>56)){batches.push(batch);batch=[];bytes=0;runs=0}
  batch.push(row);bytes+=size;runs+=editable;
 }
 if(batch.length)batches.push(batch);
 return batches;
}
function revisionRows(doc,parts){
 const rows=[];
 for(const row of doc.rows){
  if(row.references)continue;
  let group=[];
  function flush(){if(group.length)rows.push({...row,runs:group});group=[]}
  let bytes=0,editable=0;
  for(const source of row.runs){
   const run=row.table?{fixed:source.text??source.fixed}:source;
   const text=run.text??run.fixed??'';
   let pieces=[text];
   if(contextBytes(text)>2800){
    // Leave sentence boundaries and whitespace intact when reassembling a large Word run.
    pieces=[];let chunk='',size=0;
    for(const token of text.match(/[^\s。！？]+|[\s。！？]+/gu)||[]){
     for(const bit of textPieces(token,2800)){
      const n=contextBytes(bit);
      if(chunk&&size+n>2800){pieces.push(chunk);chunk='';size=0}
      chunk+=bit;size+=n;
     }
    }
    if(chunk)pieces.push(chunk);
   }
   const ids=[];
   for(const [index,part] of pieces.entries()){
    const id=run.id&&(pieces.length===1?run.id:run.id+'~'+index);
    const segment=id?{id,text:part}:{fixed:part};
    const size=contextBytes(JSON.stringify(segment))+1;
    if(group.length&&(bytes+size>10000||editable===56)){flush();bytes=0;editable=0}
    group.push(segment);bytes+=size;
    if(id){ids.push({id,text:part});editable++}
   }
   if(ids.length>1)parts.set(run.id,ids);
  }
  flush();
 }
 return rows;
}
function verifiedWordReply(value,allowed){
 const edits=new Map(),seen=new Map(),conflicts=new Set();
 let invalid=0;
 if(!Array.isArray(value?.edits))return {edits,invalid:1};
 for(const edit of value.edits){
  const run=allowed.get(edit?.id);
  if(!run||typeof edit.text!=='string'||!edit.text.trim()){invalid++;continue}
  const text=run.text.match(/^\s*/u)[0]+edit.text.trim()+run.text.match(/\s*$/u)[0];
  if(seen.has(run.id)&&seen.get(run.id)!==text){
   conflicts.add(run.id);edits.delete(run.id);invalid++;
  }else if(!conflicts.has(run.id)){
   seen.set(run.id,text);
   if(text!==run.text)edits.set(run.id,text);
  }
 }
 return {edits,invalid};
}
async function wholeWordChanges(ai,doc,journal,feedback,progress,target,options={}){
 const parts=new Map(),aliases=new Map(),rows=revisionRows(doc,parts);
 if(!rows.length)throw Error('稿件没有可处理的正文段落。');
 const editable=options.rowIDs?rows.filter(row=>options.rowIDs.has(row.id)):rows;
 if(!editable.length)throw Error('选中问题的位置没有可编辑的 Word 正文。');
 const batches=wordBatches(editable,15000);
 const outline=sampleText(wordRowsText(rows).map(line=>line.trim().slice(0,95)).filter(Boolean),4500);
 const merged={edits:[],roles:[],figures:[],layout:{},authorAfter:'',repairedBatches:0,unverifiedEdits:0},edits=new Map(),roles=new Map();
 const lengths=journal.writing&&typeof wordSectionMeasurements==='function'?wordSectionMeasurements(doc.rows,journal.writing):null;
 const request=options.request||((payload,elapsed)=>wordModel('wordRevision',ai,payload,target,elapsed));
 async function section(batch,first,segmented,batchIndex){
  const i=rows.indexOf(batch[0]),last=i+batch.length;
  const allowed=new Map();
  const paragraphs=batch.map(row=>({...row,runs:row.runs.map(run=>{
   if(!run.id||!run.text.trim())return {fixed:run.fixed??run.text};
   if(!aliases.has(run.id))aliases.set(run.id,'e'+(aliases.size+1));
   const id=aliases.get(run.id);
   allowed.set(id,run);
   return {id,text:run.text};
  })}));
  const payload={journal,feedback,paragraphs,editableIDs:[...allowed.keys()],figures:first?doc.figures:[],firstBatch:first};
  if(lengths)payload.sectionTargets=batchSectionTargets(batch,lengths);
  const stage=segmented?'正在改稿 · 第 '+(batchIndex+1)+' / '+batches.length+' 批':'正在优化全文';
  if(segmented){
   Object.assign(payload,{outline,before:wordRowsText(rows.slice(Math.max(0,i-2),i)).join('\n').slice(-800),after:wordRowsText(rows.slice(last,last+2)).join('\n').slice(0,800)});
  }
  progress(stage);
  let value,verified;
  try{
   value=await request(payload,msg=>progress(stage+' · '+msg));
   verified=verifiedWordReply(value,allowed);
   if(verified.invalid){
    merged.repairedBatches++;
    const stageRepair=stage+' · 正在重试本批的编辑编号';
    progress(stageRepair);
    const retry=await request({...payload,repair:'重新提交本批修改。只返回 editableIDs 中的编号，每个最多一次。保留原文时省略，无需输出空字符串。'},msg=>progress(stageRepair+' · '+msg));
    const candidate=verifiedWordReply(retry,allowed);
    if(!candidate.invalid||candidate.edits.size>=verified.edits.size){value=retry;verified=candidate}
   }
  }catch(e){
   if(!wordLimit(e)&&!(e instanceof SyntaxError))throw e;
   const half=Math.ceil(batch.length/2);
   if(batch.length>1){await section(batch.slice(0,half),first,true,batchIndex);await section(batch.slice(half),false,true,batchIndex);return}
   const row=batch[0],mid=Math.ceil(row.runs.length/2);
   if(row.runs.length>1){
    // Keep the original position so each retry receives the correct neighbors.
    const left={...row,runs:row.runs.slice(0,mid)},right={...row,runs:row.runs.slice(mid)};
    rows.splice(i,1,left,right);
    await section([left],first,true,batchIndex);await section([right],false,true,batchIndex);return;
   }
   throw Error('模型未完整返回段落 '+row.id+' 的修改。'+e.message);
  }
  merged.unverifiedEdits+=verified.invalid;
  for(const [id,text] of verified.edits)edits.set(id,text);
  const pids=new Set(batch.map(r=>r.id));
  for(const r of Array.isArray(value?.roles)?value.roles:[])if(pids.has(r?.id)&&!roles.has(r.id))roles.set(r.id,r);
  if(first){
   merged.layout=value?.layout||{};
   merged.authorAfter=pids.has(value?.authorAfter)?value.authorAfter:'';
   const figureIDs=new Set((doc.figures||[]).map(figure=>figure.id));
   merged.figures=(Array.isArray(value?.figures)?value.figures:[]).filter(figure=>
    figureIDs.has(figure?.id)&&typeof figure.widthCM==='number'&&figure.widthCM>=1&&figure.widthCM<=20);
  }
 }
 for(const [i,batch] of batches.entries())await section(batch,i===0,batches.length>1,i);
 if(!edits.size&&merged.unverifiedEdits)throw Error('模型重试后仍返回无法对应原稿的修改编号，原稿已保留。可换模型或缩小修改重点后重试。');
 for(const [id,segments] of parts){
  if(segments.some(s=>edits.has(s.id)))edits.set(id,segments.map(s=>edits.get(s.id)??s.text).join(''));
  for(const s of segments)edits.delete(s.id);
 }
 merged.edits=Array.from(edits,([id,text])=>({id,text}));merged.roles=Array.from(roles.values());return merged;
}
async function reviseWord(c,t,d,feedback){
 if(typeof stationRevisionForm==='function')return stationRevisionForm(c,t,d,feedback);
 const key='word'+t.id,notify=(text,busy)=>send('wordPreviewStatus',{draft:d.id,text,busy,canStop:wordModelStops.has(t.id)});
 if(flowJobs.has(key)){notify(flowJobs.get(key),true);return}
 const live=()=>journalObject(c,t.id)===t&&t.drafts.includes(d);
 const progress=text=>{flowJobs.set(key,text);notify(text,true);render()};
 try{
  if(!live()||t.unassigned||!t.corpus.some(r=>r.file))throw Error('请先选择期刊并准备同刊全文。');
  const ai=selectedAI('manuscript');progress('读取 Word 文件与期刊样本…');await ensureWord(d);
  const doc=await askBatch('wordRead',{file:d.wordFile,link:d.wordLink||''});
  if(doc.offline)t.wordStatus='原稿链接当前不可用，本次使用已归档副本。';
  const journal=await wordJournal(t,progress);progress(doc.offline?'从归档副本优化全文…':'正在通读全文并按期刊写法修改…');
  const change=await wholeWordChanges(ai,doc,journal,feedback||'依据期刊样本优化语言、篇幅与排版。',progress,t.id);
  progress('已核对改稿建议，正在写入新 Word 文件…');
  if(!live())throw Error('稿件或期刊已移除。');
  const out=await askBatch('wordApply',{file:d.wordFile,link:d.wordLink||'',digest:doc.digest,change});
  if(!live())throw Error('稿件或期刊已移除。');
  const next=wordDraft(d.title,out.file,d.lang,out.rows);Object.assign(next,{journal:t.name,sourceFile:d.sourceFile,sourceName:d.sourceName,parentDraft:d.id,feedback:feedback||'按期刊语料优化全文',model:ai.model});
  if(typeof compareWordSectionLengths==='function')next.wordLengths=compareWordSectionLengths(doc.rows,out.rows,t.writing);
  t.drafts.push(next);t.activeDraft=next.id;t.wordMode='draft';
  t.wordStatus=(doc.offline?'使用已归档副本。':'')+'已保存新 Word 稿。'+
   (change.repairedBatches?'已自动重试 '+change.repairedBatches+' 批编号异常。':'')+
   (change.unverifiedEdits?'已跳过 '+change.unverifiedEdits+' 条未能核验的建议。':'')+
   (out.protectedEdits?'有 '+out.protectedEdits+' 处建议涉及数值、单位或引文，已保留原文。':'');
  next.revisionStatus=t.wordStatus;save();
  notify(t.wordStatus,false);wordAction('wordPreview',c,t,next);return next;
 }catch(e){t.wordStatus=e.message;notify(e.message,false);toast(e.message)}
 finally{flowJobs.delete(key);save()}
}
function wordClick(a,id){
 if(!['wordLink','wordExperiment','wordPrevious','wordView','wordOpen','wordExport','wordVersion','wordStart','wordStop'].includes(a))return false;
 const c=scope(),s=locate(c),t=currentTarget(s);if(!t)return true;
 if(a==='wordStop'){stopWordModel(t.id);return true}
 if(a==='wordLink'){void selectWord(c,t).catch(e=>toast(e.message));return true}
 if(a==='wordPrevious'){previousWord(c,t);return true}
 if(a==='wordVersion'){t.activeDraft=id;t.wordMode='draft';save();return true}
 if(a==='wordExperiment'){t.wordMode='experiment';save();return true}
 const d=activePaperDraft(t);
 if(a==='wordStart'){
  if(t.wordMode==='experiment'){void writeManuscript(c,t).catch(e=>toast(e.message))}
  else if(d)form('按期刊语料优化 Word',longField('feedback','修改重点（选填）')+modelSelectors('manuscript'),v=>{void reviseWord(c,t,d,v.feedback)},f=>f.querySelector('.primary').textContent='开始优化全文');
 }else if(d)void ensureWord(d).then(()=>wordAction(a==='wordView'?'wordPreview':a,c,t,d)).catch(e=>toast(e.message));
 return true;
}
