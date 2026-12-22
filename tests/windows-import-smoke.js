const station=typeof paper==='function';
const until=async (test,reason)=>{
 for(let i=0;i<240&&!test();i++)await new Promise(r=>setTimeout(r,20));
 check(test(),reason);
};
async function checkBackup(){
 if(station){
  action('stationBackup');
  await until(()=>!stationBackupBusy,'论文备份未完成');
 }else{
  action('nav','backup');action('backupDesktop');
  await until(()=>!backupBusy,'课题备份未完成');
  check(backupStatus.includes('备份已保存到'),'课题备份失败 '+backupStatus);
 }
}
if(station){
 const p=paper();
 if(!reopened){
  await importData(p);await importData(p);
  check(p.materials.length===1&&p.materials[0].text.includes('2.75'),'表格导入或去重出错');
  await until(()=>saveRevision===committedRevision,'等待记录写入超时');
  return '从本机导入中文 CSV 并去重通过';
 }
 check(p.materials.length===1&&p.materials[0].text.includes('2.75'),'重开数据缺失');
 await checkBackup();
 return '数据重开及备份按钮生成 ZIP 通过';
}
if(!reopened){
 const input=await askBatch('chooseWorkspace',{scan:uid()});
 check(input.files.length===1&&input.files[0].path.includes('记录.md'),'扫描中文路径出错');
 const file=input.files[0];
 const text=await askBatch('readWorkspace',{session:input.session,id:file.id});
 check(text.includes('2.75'),'读取原件失败');
 pendingImport={...input,name:'测试项目甲',mode:'standard',files:[{...file,done:true}],
  items:[{file:file.id,system:'对照',area:'background',title:'数据核对',note:text,source:file.path}]};
 await saveImportPause(pendingImport);
 check(pendingImport.paused&&!pendingImport.pauseSaveError,'暂停导入未写盘');
 render();
 return '课题扫描、原文读取和暂停导入通过';
}
await until(()=>pendingImport?.paused,'启动后未恢复导入进度');
const restored=pendingImport;
check(restored.name==='测试项目甲'&&restored.items.length===1,'恢复进度缺少信息');
await commitImportedProject(restored,restored.items);
await until(()=>committedRevision===saveRevision&&batchCalls.size===0,'确认导入后未写盘或未清理临时文件');
check(proj().researchBackground.includes('2.75')&&proj().systems[0].references[0].file.endsWith('.md'),'导入记录缺失');
await checkBackup();
return '续接导入、归档原件、写盘、清理及备份按钮生成 ZIP 通过';
