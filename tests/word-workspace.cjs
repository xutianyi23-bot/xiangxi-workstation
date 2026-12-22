const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname,'..','web'), sent=[];
const el={innerHTML:'',style:{},addEventListener(){},querySelector(){return {scrollTop:0}}};
const context=vm.createContext({assert,console,sent,crypto,TextEncoder,AbortController,setTimeout,clearTimeout,queueMicrotask,setInterval(){},
 document:{querySelector:()=>el},window:{addEventListener(){},webkit:{messageHandlers:{workspace:{postMessage:m=>sent.push(m)}}}}});
for(const [,name] of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([^"]+)"/g)){
 vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context,{filename:name});
}
vm.runInContext(`(async()=>{
 window.receiveNative('load',seed());const s=proj().systems[0];filter=s.id;
 s.paperTargets=[];s.journal='';const c=scope();
 assert.ok(wordPanel(s).includes('确定投稿期刊'));assert.ok(!wordPanel(s).includes('链接外部 Word 手稿'));
 const t=newPaperTarget('Fixture Journal');s.paperTargets=[t];s.currentTarget=t.id;
 assert.ok(wordPanel(s).includes('下载同刊全文'));assert.ok(!wordPanel(s).includes('链接外部 Word 手稿'));
 t.corpus=[{title:'Sample',file:'sample.pdf',evidence:'Actual sample prose.',wordStats:{pages:7,bodyPt:10}}];
 assert.ok(wordPanel(s).includes('链接外部 Word 手稿'));assert.ok(wordPanel(s).includes('根据本体系实验生成'));
 db.providers=[{id:'test',models:['fixture']}];db.aiChoices.manuscript={provider:'test',model:'fixture'};
 // Exercise the real WebKit RPC path, including progress after the old deadlines.
 db.providers.push({id:'local',format:'codexCLI',models:['fixture']});
 const notes=[],local={provider:'local',model:'fixture'};
 for(const kind of ['wordRevision','paperWhole']){
  const pending=wordModel(kind,local,{},t.id,text=>notes.push(text));
  const id=sent.at(-1).requestID;
  assert.equal(batchCalls.get(id).timer,null);
  window.receiveNative('modelProgress',{requestID:'other',stage:'wrong request',elapsed:500});
  window.receiveNative('modelProgress',{requestID:id,stage:'已收到模型输出',elapsed:334});
  assert.equal(notes.at(-1),'已收到模型输出 · 已用时 5 分 34 秒');
  window.receiveNative('batchRPC',{requestID:id,value:'{"edits":[]}'});
  assert.ok(Array.isArray((await pending).edits));assert.equal(wordModelStops.size,0);
 }
 const stopped=wordModel('wordRevision',local,{},t.id,()=>{});
 const stopID=sent.at(-1).requestID;stopWordModel(t.id);
 await assert.rejects(stopped,/已停止本次稿件任务/);assert.equal(sent.at(-1).op,'cancelModel');
 assert.equal(sent.at(-1).requestID,stopID);
 window.receiveNative('batchRPC',{requestID:stopID,value:'{}'});
 assert.equal(wordModelStops.size,0);assert.equal(batchCalls.has(stopID),false);
 const rows=Array.from({length:50},(_,i)=>({id:'p'+i,runs:[{id:'p'+i+'.0',text:'A consistent experimental description. '.repeat(5)}]}));
 let writes=0,calls=0;const inputs=[];
 askBatch=async(op,a)=>{
  if(op==='wordLink')return {name:'Full.docx',link:'bookmark',file:'original.docx',rows};
  if(op==='wordRead')return {rows,figures:[{id:'fig1',widthCM:8}],digest:'snapshot'};
  if(op==='wordApply'){assert.equal(a.digest,'snapshot');inputs.push(a.file);return {file:'revision'+(++writes)+'.docx',rows}}
  throw Error(op)
 };
 flowAI=async(kind,model,payload)=>{calls++;assert.equal(kind,'wordRevision');assert.equal(payload.paragraphs.length,50);assert.equal(payload.journal.metrics[0].pages,7);return {edits:[],roles:[],layout:{bodyPt:11}}};
 await selectWord(c,t);const original=activePaperDraft(t);assert.equal(original.wordLink,'bookmark');
 const first=await reviseWord(c,t,original,'Shorten the discussion');const second=await reviseWord(c,t,first,'Resize figure 1');
 assert.deepEqual(inputs,['original.docx','revision1.docx']);assert.equal(calls,2);assert.equal(t.drafts.length,3);
 assert.equal(second.parentDraft,first.id);assert.equal(second.wordLink,undefined);assert.equal(original.wordFile,'original.docx');
 assert.equal(sent.filter(x=>x.op==='wordPreview').at(-1).file,'revision2.docx');
 let attempts=0;flowAI=async(kind,model,payload)=>{attempts++;assert.ok(payload.editableIDs.every(id=>/^e[0-9]+$/.test(id)));if(!payload.outline)throw Error('输出达到长度上限');return {edits:[]}};
 await wholeWordChanges({}, {rows,figures:[]},{},'',()=>{});assert.equal(attempts,3);
 attempts=0;flowAI=async()=>{attempts++;throw Error('未授权')};await assert.rejects(wholeWordChanges({}, {rows,figures:[]},{},'',()=>{}),/未授权/);assert.equal(attempts,1);
 const long='  A synthetic sentence with a measured value of 12 mg. '.repeat(700);
 const large={rows:[{id:'p0',runs:[{id:'p0.0',text:long}]},{id:'p1',table:true,runs:[{id:'p1.0',text:'12 mg'}]},{id:'p2',references:true,runs:[{id:'p2.0',text:'Old reference'}]}],figures:[]};
 let groups=0;
 flowAI=async(kind,model,payload)=>{
  groups++;assert.ok(payload.outline);assert.ok(!payload.paragraphs.some(r=>r.references));
  assert.ok(payload.paragraphs.filter(r=>r.table).every(r=>r.runs.every(x=>!x.id)));
  assert.ok(payload.paragraphs.reduce((n,r)=>n+wordBatchSize(r),0)<=15000);
  return {edits:payload.paragraphs.flatMap(r=>r.runs.filter(x=>x.id).map(x=>({id:x.id,text:x.text.replaceAll('synthetic','sample')})))};
 };
 const patched=await wholeWordChanges({},large,{},'',()=>{});
 assert.ok(groups>1);assert.deepEqual(patched.edits,[{id:'p0.0',text:long.replaceAll('synthetic','sample')}]);
 attempts=0;flowAI=async()=>{attempts++;return {edits:[{id:'foreign',text:'Bad'}]}};
 await assert.rejects(wholeWordChanges({},large,{},'',()=>{}),/无法对应原稿/);
 assert.ok(attempts>=2);
 const one={rows:rows.slice(0,2),figures:[]};
 attempts=0;flowAI=async(_,__,input)=>{
  attempts++;
  const [id,second]=input.editableIDs;
  if(!input.repair)return {edits:[{id:'p0',text:'A paragraph ID is not a run ID.'},{id,text:'one'},{id,text:'two'},{id:second,text:''}]};
  return {edits:[{id,text:'Verified replacement.'},{id,text:'Verified replacement.'}]};
 };
 const repaired=await wholeWordChanges({},one,{},'',()=>{});
 assert.equal(attempts,2);assert.equal(repaired.repairedBatches,1);assert.equal(repaired.unverifiedEdits,0);
 assert.deepEqual(repaired.edits,[{id:'p0.0',text:'Verified replacement. '}]);
 flowAI=async(_,__,input)=>({edits:[{id:input.editableIDs[1],text:'Verified second paragraph.'},{id:'foreign',text:'Discard.'}]});
 const partial=await wholeWordChanges({},one,{},'',()=>{});
 assert.deepEqual(partial.edits,[{id:'p1.0',text:'Verified second paragraph. '}]);assert.equal(partial.unverifiedEdits,1);
 const remote=wordModelStops.size;assert.equal(remote,0);
 console.log('通过：期刊→语料→来源、50 段全文单次请求、预览接续两次改稿、长稿预分批、超限缩小范围、超长单段回拼及编号校验。');
})()`,context).catch(e=>{console.error(e);process.exitCode=1});
