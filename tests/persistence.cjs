const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
function workspace(station=false){
 const page=station?'paper-station/web':'web';
 const el={innerHTML:'',textContent:'',style:{},addEventListener(){},querySelector(){return {scrollTop:0}},querySelectorAll(){return []}};
 const log=[];
 const env=vm.createContext({assert,console,log,crypto,TextEncoder,AbortController,queueMicrotask,
  setTimeout:()=>0,clearTimeout(){},setInterval(){},document:{querySelector:()=>el,getElementById:()=>el,addEventListener(){}},
  window:{addEventListener(){},webkit:{messageHandlers:{workspace:{postMessage:m=>log.push(structuredClone(m))}}}}});
 for(const [,file] of fs.readFileSync(path.join(root,page,'index.html'),'utf8').matchAll(/<script src="([^"]+)"/g)){
  const src=fs.existsSync(path.join(root,page,file))?page:'web';
  vm.runInContext(fs.readFileSync(path.join(root,src,file),'utf8'),env,{filename:file});
 }
 return code=>vm.runInContext(code,env);
}
const run=workspace();
run(`
const receive=window.receiveNative;
for(const invalid of [{},false,{...seed(),version:100},{...seed(),projects:[null]},{...seed(),tasks:[{system:'missing'}]}]){
 receive('load',invalid);assert.match(app.textContent,/原文件已保留/);
}
assert.equal(log.filter(m=>m.op==='save').length,0);
receive('load',seed());
const older=log.at(-1);
save(false);
const newer=log.at(-1);
receive('saved',older);assert.equal(saveStatus,'正在保存');
receive('saveError',{...newer,message:'磁盘不可写'});assert.equal(saveStatus,'保存失败');
receive('saved',older);assert.equal(saveStatus,'保存失败');
save(false);receive('saved',log.at(-1));assert.equal(saveStatus,'已保存到本机');
receive('saveError',newer);assert.equal(saveStatus,'已保存到本机');
receive('error','打开附件失败');assert.equal(saveStatus,'已保存到本机');
pendingProjectDeletes.add('old-1');save(false);const failed=log.at(-1);receive('saveError',failed);
pendingProjectDeletes.add('old-2');save(false);const succeeding=log.at(-1);
assert.equal(succeeding.deletedProjects.join(','),'old-1,old-2');
receive('saved',succeeding);assert.equal(pendingProjectDeletes.size,0);
receive('saveError',succeeding);assert.equal(saveStatus,'已保存到本机');
save(false,()=>{throw Error('cleanup')});const cleanup=log.at(-1);
receive('saved',cleanup);assert.equal(saveStatus,'已保存到本机');
const compatible={...seed(),version:5};
receive('load',compatible);assert.equal(db.projects.length,1);assert.ok(Array.isArray(db.providers)&&db.work.weekdays.length);

`);
const station=workspace(true);
station(`
for(const invalid of [false,{version:2,papers:[{id:'x',name:'test'}]},{version:1,papers:[]},{version:1,papers:'bad'},{projects:[]}]){
 window.receiveNative('load',invalid);assert.match(app.textContent,/原文件已保留/);
}
const prior={version:1,papers:[{id:'1',name:'已有论文'}],active:'1',customTag:'保持'};
window.receiveNative('load',prior);
assert.equal(log.filter(m=>m.op==='save').length,0);
assert.equal(paper().materials.length,0);assert.equal(db.customTag,'保持');
save(false);assert.equal(saveStatus,'正在保存');
window.receiveNative('saveError',log.at(-1));assert.equal(saveStatus,'保存失败');
save(false);window.receiveNative('saved',log.at(-1));assert.equal(saveStatus,'已保存到本机');
`);
run(`(async()=>{
 const ops=[];askBatch=async(op,args)=>{ops.push(op);return {a:'saved.pdf'}};
 const state={name:'导入测试',session:'test'};
 pendingImport=state;
 await commitImportedProject(state,[{file:'a',title:'原始记录',system:'体系',area:'reference',source:'a.pdf'}]);
 assert.deepEqual(ops,['commitWorkspace']);
 const req=log.at(-1);assert.equal(req.op,'save');
 receive('saveError',req);assert.deepEqual(ops,['commitWorkspace']);
 save(false);const retry=log.at(-1);receive('saved',retry);receive('saved',retry);
 assert.deepEqual(ops,['commitWorkspace','discardWorkspace']);
 assert.equal(db.projects.filter(p=>p.importSession==='test').length,1);
 console.log('通过：损坏及未来版本防覆盖、保存失败重试、回执乱序、普通错误隔离、导入确认后才清理临时文件。');
})()`).catch(error=>{console.error(error);process.exitCode=1});
