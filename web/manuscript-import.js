'use strict';

function manuscriptFromText(name,file,text,target){
 const lines=requireText(text,'手稿正文').replace(/\r\n?/g,'\n').split(/\n+/).map(line=>line.trim()).filter(Boolean);
 return {id:uid(),date:localDay(),sourceFile:file,sourceName:name,journal:target.unassigned?'':target.name,
  title:name.replace(/\.[^.]+$/,''),lang:target.lang,authors:[],abstract:'',keywords:[],figures:[],refs:[],columns:1,font:'serif',
  sections:[{heading:'',paragraphs:lines.map(text=>[{text,refs:[]}])}]};
}
async function importManuscript(c,t,existing){
 const s=locate(c);if(!s)return;
 let session;
 try{
  let name,file,body;
  if(existing){
   name=existing.title;file=existing.file;body=(await askBatch('readAttachment',{file})).join('\n\n');
  }else{
   const input=await askBatch('chooseWorkspace',{manuscript:true});
   if(input.cancelled)return;
   session=input.session;const first=input.files[0];
   if(!first)throw Error('所选手稿无法导入。');
   name=first.title;body=await askBatch('readWorkspace',{session,id:first.id});
   requireText(body,'手稿正文');
   if(locate(c)!==s||t&&!s.paperTargets.includes(t))throw Error('原研究体系或目标期刊已变化。');
   const saved=await askBatch('commitWorkspace',{session,ids:[first.id]});file=saved[first.id];
  }
  if(locate(c)!==s||t&&!s.paperTargets.includes(t))throw Error('原研究体系或目标期刊已变化。');
  const target=t||currentTarget(s)||Object.assign(newPaperTarget('待选期刊'),{unassigned:true});
  const draft=manuscriptFromText(name,file,body,target);
  if(!s.paperTargets.includes(target))s.paperTargets.push(target);
  target.drafts.push(draft);target.activeDraft=draft.id;s.currentTarget=target.id;s.paperTab='drafts';save();toast('手稿已导入，可选择期刊语料优化全文。');
 }finally{if(session)await askBatch('discardWorkspace',{session})}
}
function copyManuscriptDraft(draft){
 const {corpusProposal,corpusWork,...base}=draft;return JSON.parse(JSON.stringify(base));
}
function importedEditForm(t,draft){
 const choices=paperTargets(system(filter)).filter(x=>!x.unassigned&&x.corpus.some(r=>r.file));
 const styleChoice=choices.length?'<label>参考期刊语料<select name="styleTarget">'+option('','仅按修改意见',!choices.includes(t))+choices.map(x=>option(x.id,x.name,x===t)).join('')+'</select></label>':'';
 const paragraphs=draft.sections[0].paragraphs.map(p=>p.map(v=>v.text).join(' '));
 const body='<label>选择段落<select name="index">'+paragraphs.map((v,i)=>option(String(i),(i+1)+' · '+v.slice(0,72),i===0)).join('')+'</select></label>'+
  longField('body','段落正文',paragraphs[0])+styleChoice+modelSelectors('manuscript')+longField('feedback','给 AI 的修改意见（选填）')+
  '<button type="button" class="btn" id="polishParagraph">按意见生成建议</button><p role="status" id="editStatus"></p>';
 form('修改手稿',body,d=>{
  if(!t.drafts.includes(draft)||(t.drafts.find(d=>d.id===t.activeDraft)||t.drafts.at(-1))!==draft)throw Error('当前稿件已变化。');
  const text=requireText(d.body,'段落正文'),index=Number(d.index);
  if(text===paragraphs[index])throw Error('请先修改正文，或按意见生成建议。');
  const next=copyManuscriptDraft(draft);next.id=uid();next.date=localDay();next.feedback=d.feedback;
  next.sections[0].paragraphs[index]=[{text,refs:[]}];t.drafts.push(next);t.activeDraft=next.id;
 },f=>{
  const button=f.querySelector('#polishParagraph'),status=f.querySelector('#editStatus');
  const {index,body,feedback}=f.elements;
  f.querySelector('.primary').textContent='另存为新稿';
  index.onchange=()=>{body.value=paragraphs[Number(index.value)];status.textContent=''};
  button.onclick=async()=>{
   try{
    const ai=selectedAI('manuscript'),source=choices.find(x=>x.id===f.elements.styleTarget?.value),request=feedback.value.trim(),original=body.value,position=index.value;
    if(!request&&!source)throw Error('请填写修改意见，或选择要参考的期刊语料。');
    button.disabled=true;index.disabled=true;f.querySelector('.primary').disabled=true;status.textContent='正在修改所选段落…';
    const style=source?await revisionStyle(source):undefined;
    const reply=await flowAI('manuscriptEdit',ai,{journal:source?.name||draft.journal,title:draft.title,original,feedback:request||'按期刊样本润色',style});
    if(!dialog.open||!f.isConnected||position!==index.value)return;
    if(original!==body.value||request!==feedback.value.trim()||(source?.id||'')!==(f.elements.styleTarget?.value||'')){status.textContent='正文或意见已变化，请重新生成。';return}
    body.value=requireText(reply.body,'修改稿');status.textContent='请核对建议，可继续编辑后另存。';
   }catch(e){status.textContent=e.message}finally{button.disabled=false;index.disabled=false;f.querySelector('.primary').disabled=false}
  };
 });
}

function corpusRevisionParts(draft){
 const batches=[];let batch=[],size=0,bibliography=false;
 for(const [sectionIndex,section] of draft.sections.entries()){
  if(/^(references|bibliography|参考文献)\s*[:：]?$/i.test((section.heading||'').trim()))bibliography=true;
  for(const [paragraphIndex,p] of section.paragraphs.entries()){
   const text=p.map(v=>v.text).join(' ');
   if(/^\s*(?:#{1,5}\s*)?(references|bibliography|参考文献)\s*[:：]?\s*$/i.test(text))bibliography=true;
   if(bibliography||!text.trim())continue;
   for(const [part,original] of textPieces(text,2600).entries()){
    const bytes=contextBytes(original);
    if(batch.length&&(size+bytes>3400||batch.length>=16)){batches.push(batch);batch=[];size=0}
    batch.push({id:[sectionIndex,paragraphIndex,part].join('/'),sectionIndex,paragraphIndex,original});size+=bytes;
   }
  }
 }
 if(batch.length)batches.push(batch);return batches;
}
async function revisionStyle(target){
 const papers=(target.corpus||[]).filter(r=>r.file);
 if(!papers.length)throw Error('请先在期刊语料中下载或补入至少一篇同刊全文。');
 const samples=[],limit=Math.max(120,Math.floor(3200/papers.length));
 for(const r of papers){
  let example=r.evidence||'';
  if(!example){try{const pages=await askBatch('readAttachment',{file:r.file});example=sampleText(pages,1400)}catch(e){if(papers.length===1)throw e;continue}}
  if(!example.trim())continue;
  samples.push({title:r.title,sample:sampleText([example],limit),style:r.sampleProfile?.guide?.slice(0,120)||''});
 }
 if(!samples.length)throw Error('所选期刊的语料没有可读取的正文。');
 return {journal:target.name,guide:(target.guide||'').slice(0,500),style:(target.profile?.guide||'').slice(0,900),samples};
}
function corpusChanges(draft,batches,replies){
 if(batches.length!==replies.length)throw Error('改稿结果不完整。');
 const changes=new Map();
 for(const [i,batch] of batches.entries()){
  const result=replies[i],byId=new Map();
  if(!Array.isArray(result.edits)||result.edits.length!==batch.length)throw Error('模型未完整返回段落。');
  for(const edit of result.edits){
   if(!edit||byId.has(edit.id)||typeof edit.text!=='string'||!edit.text.trim())throw Error('段落映射无效。');
   byId.set(edit.id,edit.text);
  }
  for(const part of batch){
   if(!byId.has(part.id))throw Error('模型遗漏或混淆了段落。');
   const key=part.sectionIndex+'/'+part.paragraphIndex,value=byId.get(part.id);
   const marks=text=>text.match(/\[(?:[\d\s,，;–—-]+)\]|\d+(?:\.\d+)?/g)||[];
   if(JSON.stringify(marks(part.original))!==JSON.stringify(marks(value)))throw Error('数值或引文标记发生变化，请重试或逐段核对。');
   changes.set(key,(changes.get(key)||'')+value);
  }
 }
 return [...changes].flatMap(([key,body])=>{
  const [i,j]=key.split('/').map(Number),before=draft.sections[i].paragraphs[j].map(v=>v.text).join(' ');
  return before===body?[]:[{i,j,body}];
 });
}

function corpusEditForm(s,owner,draft){
 const choices=paperTargets(s).filter(t=>!t.unassigned&&t.corpus.some(r=>r.file));
 if(!choices.length){
  form('先准备期刊语料','<p>下载或补入至少一篇同刊全文后，即可使用它优化这份手稿。</p>',()=>{s.paperTab='corpus'},f=>f.querySelector('.primary').textContent='去期刊语料');return;
 }
 const batches=corpusRevisionParts(draft);
 if(!batches.length)throw Error('没有可优化的正文段落。');
 form('按期刊语料优化全文','<label>使用哪本期刊的语料<select name="corpus">'+choices.map(t=>option(t.id,t.name+' · '+t.corpus.filter(r=>r.file).length+' 篇全文',t===owner)).join('')+'</select></label>'+
  noteBlock('正文分 '+batches.length+' 批优化。完成后可逐段核对，采纳的修改另存为新稿。')+longField('feedback','修改重点（选填）','')+modelSelectors('manuscript'),d=>{
  const source=choices.find(t=>t.id===d.corpus),ai=selectedAI('manuscript'),c=scope();
  queueMicrotask(()=>polishByCorpus(c,owner,draft,source,d.feedback,ai));
 },f=>f.querySelector('.primary').textContent='生成优化建议');
}
async function polishByCorpus(c,owner,draft,source,feedback,ai){
 const key='polish'+draft.id;
 await flowJob(key,async progress=>{
  const live=()=>journalObject(c,owner.id)===owner&&owner.drafts.includes(draft)&&journalObject(c,source.id)===source;
  if(!live())throw Error('稿件或期刊已变化。');
  progress('读取《'+source.name+'》的语料…');
  const style=await revisionStyle(source),batches=corpusRevisionParts(draft);
  const signature=contextSignature(JSON.stringify([draft.id,source.id,ai,feedback,style,batches]));
  let work=draft.corpusWork;
  if(!work||work.signature!==signature)work=draft.corpusWork={signature,edits:[]};
  for(let i=work.edits.length;i<batches.length;i++){
   if(!live())throw Error('稿件或期刊已变化。');
   progress('按《'+source.name+'》优化全文 · '+(i+1)+' / '+batches.length+' 批');
   const input=batches[i].map(({id,original})=>({id,original}));
   const reply=await flowAI('corpusRevision',ai,{style,feedback:feedback||'按样刊的学术表达和行文习惯润色',paragraphs:input});
   if(!live())throw Error('稿件或期刊已变化。');
   corpusChanges(draft,[batches[i]],[reply]); // Reject incomplete or altered evidence before checkpointing.
   work.edits.push(reply);save(false);
  }
  const changes=corpusChanges(draft,batches,work.edits);
  delete draft.corpusWork;
  if(!changes.length){delete draft.corpusProposal;save();toast('语料优化完成，正文没有修改。');return}
  draft.corpusProposal={journal:source.name,target:source.id,feedback,model:ai.model,sourceCount:style.samples.length,changes};
  save();
  if(currentTarget(locate(c))===owner&&filter===c.system&&db.current===c.project&&view==='tasks'&&area==='paper'&&!dialog.open)reviewCorpusEdit(locate(c),owner,draft);
  else toast('优化建议已保存，可在稿件中核对。');
 });
}
function reviewCorpusEdit(s,owner,draft){
 const q=draft.corpusProposal;if(!q)return;
 form('核对语料优化稿',noteBlock('《'+q.journal+'》 · '+q.sourceCount+' 篇语料 · '+q.changes.length+' 处修改')+q.changes.map((x,k)=>{
  const before=draft.sections[x.i].paragraphs[x.j].map(v=>v.text).join(' ');
  return '<details><summary>第 '+(x.j+1)+' 段 · '+esc(before.slice(0,45))+'</summary><h4>原段落</h4>'+noteBlock(before)+'<h4>建议修改</h4>'+noteBlock(x.body)+'</details><label class="tick"><input type="checkbox" checked name="use_'+k+'">采纳第 '+(x.j+1)+' 段的修改</label>';
 }).join(''),d=>{
  const target=s.paperTargets.find(t=>t.id===q.target);
  if(!target||!owner.drafts.includes(draft)||draft.corpusProposal!==q)throw Error('原稿或目标期刊已变化。');
  const selected=q.changes.filter((x,i)=>d['use_'+i]);if(!selected.length)throw Error('请至少选择一项修改。');
  const next=copyManuscriptDraft(draft);
  for(const x of selected)next.sections[x.i].paragraphs[x.j]=[{text:x.body,refs:[]}];
  Object.assign(next,{id:uid(),date:localDay(),journal:q.journal,parentDraft:draft.id,model:q.model,feedback:q.feedback||'按《'+q.journal+'》的 '+q.sourceCount+' 篇语料优化'});
  target.drafts.push(next);target.activeDraft=next.id;s.currentTarget=target.id;s.paperTab='drafts';delete draft.corpusProposal;
 },f=>f.querySelector('.primary').textContent='采纳并另存为新稿');
}
