const name='测试 <课题> & 数据';
if(!reopened){
 check(!db.projects.length,'新工作区不为空');
 action('importProject');check(dialog.open,'新工作区导入入口不可用');dialog.querySelector('#cancel').click();
 action('createProject');submit({name,goal:'原件与记录核对'});
 action('system');submit({name:'样品对照'});
 action('task');submit({title:'核对图谱',date:localDay(),time:'15:30'});
 action('nav','calendar');
 action('done',db.tasks[0].id);
 check(db.tasks[0].done,'日程完成状态未同步');
 action('event');submit({kind:'personal',title:'个人提醒'});
 action('newNode','main');submit({title:'整理数据',precision:'month',month:monthOf(localDay())});
 action('nav','overview');
 action('openSystem');
 action('area','background');
 const text=document.querySelector('#backgroundBody');
 text.value='背景记录';text.dispatchEvent(new Event('input',{bubbles:true}));action('saveBackground');
 action('area','library');action('ref');submit({title:'测试文献',authors:'Example',year:'2026'});
 const s=proj().systems[0];
 action('area','designs');action('manualDesign');
 submit({title:'测试方案',question:'图谱一致性',controls:'对照',steps:'核对原件',readout:'记录差异',['r_'+s.references[0].id]:true});
 action('submitDesign');action('area','lab');
 action('reagentEdit');submit({name:'试剂 A',cas:'64-17-6'},'CAS');submit({cas:'64-17-5'});
 action('batch');submit({title:'记录 A',question:'对照结果',purpose:'核对'});
 action('batchOpen');
 action('newResult');submit({method:'光谱',raw:'\tX\tY\n\t1\t2\n\t2\t3',xCol:'2',yCol:'3'});
 check(document.querySelector('.spectrum svg path'),'没有曲线');
 action('area','paper');
 action('nav','quick');action('quickNew');submit({title:'进展'});action('quickEdit');submit({transcript:'核对原始数据'});
 for(const page of ['reports','thesis','mechanism','toc','mail','models','publishers','vpn','backup','feedback','language']){
  action('nav',page);check(view===page,'页面未打开 '+page);
 }
 choose('interfaceLanguage','en');await tick();
 check(document.documentElement.lang==='en','语言切换失败');
 choose('interfaceLanguage','zh-Hans');
 action('project');submit();await tick();submit({name:'另一个课题'});
 check(tasks().length===0&&db.personal.length===1,'跨课题日程归属错误');
 action('system');submit({name:'临时体系'});
 action('task');submit({title:'临时任务'});
 action('openSystem');action('area','lab');
 document.querySelector('.crumb [data-a="openSystem"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
 document.querySelector('#projectMenu [data-a="deleteRecord"]').click();
 submit();
 check(view==='overview'&&!area&&!filter&&!tasks().length&&!proj().systems.length,'删除所在体系后仍指向旧页面');
 check(!dialog.querySelector('.formerror').textContent,'删除时报错');
 action('switchProject',db.projects[0].id);
}else{
 const p=proj(),s=p.systems[0],b=s.experiments[0];
 check(db.projects.length===2&&p.name===name&&p.researchBackground==='背景记录','课题保存失败');
 check(tasks().length===1&&tasks()[0].done&&db.personal.length===1,'日历保存失败');
 check(s.designs[0].submitted&&s.designs[0].refs[0]===s.references[0].id,'方案文献关联错误');
 check(b.designId===s.designs[0].id&&b.results[0].series.stats.peakAt===2,'实验结果保存失败');
 check(s.reagents.length===1&&p.quickMeetings[0].transcript==='核对原始数据','试剂或组会保存失败');
}
await tick();check(true);
return reopened?'重新加载后核对通过':'工作站界面流程通过';
