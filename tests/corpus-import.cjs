const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..','web'),el={innerHTML:'',style:{},addEventListener(){},querySelector(){return {scrollTop:0}}};
const env=vm.createContext({assert,console,crypto,TextEncoder,AbortController,queueMicrotask,setTimeout,clearTimeout,setInterval(){},document:{querySelector:()=>el},window:{addEventListener(){},webkit:{messageHandlers:{workspace:{postMessage(){}}}}}});
for(const [,file] of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([^"]+)"/g))vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),env,{filename:file});
vm.runInContext(`(async()=>{
 window.receiveNative('load',seed());const p=proj(),s=p.systems[0];filter=s.id;
 const t=newPaperTarget('Journal A'),c=scope();t.issns=['1234-5678'];s.paperTargets=[t];
 const paper=i=>({id:'p'+i,title:'Topic '+i,verifiedJournal:t.name,journal:t.name,doi:'10.1000/'+i,pmc:'PMC'+i});
 t.corpus=Array.from({length:9},(_,i)=>({...paper(i),file:'saved'+i+'.pdf'}));
 let queries=[],downloads=[],models=0;flowAI=async()=>{models++;throw Error('下载不应调用模型')};
 askBatch=async(op,a)=>{
  if(op==='journalCatalogPage'){queries.push(a);assert.equal(a.topic,undefined);return a.cursor?
   {rows:[paper(9),paper(10),paper(11)],next:{}}:
   {rows:[paper(0),{...paper(985),verifiedJournal:'Other',journal:'Other'},paper(999)],next:{pmc:'second'}}}
  assert.equal(op,'journalFullText');downloads.push(a.pmc);if(a.pmc==='PMC999')throw Error('无全文');return {file:a.pmc+'.pdf'};
 };
 await learnJournal(c,t.id,'download');assert.equal(t.corpus.length,12);assert.equal(models,0);assert.equal(queries.length,2);
 assert.deepEqual(downloads,['PMC999','PMC9','PMC10','PMC11']);assert.ok(t.status.includes('12 / 12'));
 t.corpus=t.corpus.slice(0,9);t.corpus.forEach(r=>{r.sampleProfile={guide:'Sample prose.'}});
 db.providers=[{id:'fake',models:['test']}];db.aiChoices.corpus={provider:'fake',model:'test'};
 flowAI=async(kind)=>{models++;assert.equal(kind,'journalStyle');return {guide:'Style',sections:['Results'],marker:'bracket',referenceTemplate:'{title}. {journal}.'}};
 await learnJournal(c,t.id,'study');assert.equal(t.profile.n,9);assert.equal(models,1);await learnJournal(c,t.id,'study');assert.equal(models,1);

 const names=['项目/研究体系/荧光薄膜/实验记录/a.md','项目/研究体系/多孔材料/实验记录/a.md','项目/参考文献/a.pdf','项目/体系/体系二_交联/实验执行/a.md'];
 const files=names.map((path,i)=>({id:String(i),path,title:path.split('/').at(-1)})),dirs=importDirectoryMap(files);
 assert.deepEqual(files.map(f=>pathRecord(f,dirs).system),['荧光薄膜','多孔材料','待整理','体系二_交联']);
 assert.equal(pathRecord(files[2],dirs).area,'reference');
 const input=Array.from({length:22},(_,i)=>({id:'x'+i,path:'课题/散件/f'+i+'.md',title:'f'+i+'.md'}));
 const state={session:'fixture',mode:'standard',files:input,items:[],skipped:[],ai:{provider:'fake',model:'test'}};
 let checkpoint,reads=0,batches=[],nativeOps=[];
 pendingImport=state;importBusy=true;
 askBatch=async(op,a)=>{nativeOps.push(op);if(op==='checkpointWorkspace'){checkpoint=JSON.parse(JSON.stringify(a.state));return true}
  assert.equal(op,'readWorkspace');assert.equal(a.preview,true);reads++;return '体系甲：组会记录';};
 flowAI=async(kind,ai,data)=>{assert.equal(kind,'workspaceRoute');assert.ok(data.hints.length<=10);assert.ok(data.hints[0][1].includes('体系甲'));batches.push(data.paths);
  if(batches.length===1)requestImportPause();
  return {rows:data.paths.map((_,i)=>[i,'体系甲','meeting'])};};
 let reviews=0;reviewWorkspace=()=>{reviews++};
 await runImportRecognition(state);assert.equal(reviews,0);assert.ok(state.paused);assert.ok(checkpoint);assert.equal(checkpoint.routeDone,10);assert.equal(reads,10);
 pendingImport=null;restoredImport(checkpoint);assert.ok(pendingImport.paused);
 await runImportRecognition(Object.assign(pendingImport,{paused:false}));assert.equal(reviews,1);assert.deepEqual(batches.map(x=>x.length),[10,10,2]);assert.equal(reads,22);
 assert.ok(pendingImport.items.every(r=>r.system==='体系甲'&&r.area==='meeting'));
 const deep={session:'deep',mode:'deep',files:[{id:'f',path:'项目/体系一/实验记录/f.txt',title:'f.txt'}],items:[],skipped:[],ai:{}};
 let calls=0;pendingImport=deep;importBusy=true;
 askBatch=async(op,a)=>op==='checkpointWorkspace'?true:'test '.repeat(3000);
 flowAI=async(_,ai,data)=>{calls++;if(calls===1)requestImportPause();return {records:[{system:'试验别名',area:'experiment',title:'R',note:'P'+data.part}]}};
 await runImportRecognition(deep);assert.equal(calls,1);assert.equal(deep.files[0].nextPart,1);
 await runImportRecognition(Object.assign(deep,{paused:false}));assert.equal(calls,3);assert.equal(deep.items.length,1);assert.equal(deep.items[0].system,'体系一');
 console.log('通过：9 篇直接学习、跨页补到 12 篇、跳过重复及错刊、体系文件夹识别、标准/精确识别暂停后续接。');
})()`,env).catch(e=>{console.error(e);process.exitCode=1});
