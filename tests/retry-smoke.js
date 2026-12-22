const station=typeof paper==='function';
const name='保留待重试的修改';
const waitForStatus=async label=>{
 for(let i=0;i<150&&saveStatus!==label;i++)await tick();
 check(saveStatus===label,'未收到保存状态 '+label+'，实际为 '+saveStatus);
 check(document.querySelector('#status')?.textContent===label,'界面状态未更新');
};
if(!reopened){
 await waitForStatus('已保存到本机');
 action(station?'stationRename':'createProject');submit({name});
 await waitForStatus('保存失败');
 check(!app.querySelector('[data-a="retrySave"]').hidden,'没有重试入口');
 action('retrySave');
 await waitForStatus('已保存到本机');
 check(app.querySelector('[data-a="retrySave"]').hidden,'成功后仍然显示重试');
 return '写入失败、保留原文件及重试通过';
}
check((station?paper():proj()).name===name,'重试后修改没有落盘');
return '重试保存后重新打开并核对通过';
