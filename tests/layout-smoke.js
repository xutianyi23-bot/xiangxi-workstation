const station=typeof paper==='function';
if(reopened){
 if(!station)check(db.assistantClosed!==undefined&&assistantCollapsed()===db.assistantClosed,'助手偏好未保留');
 return '窗口布局和设置重开通过';
}
const results=[];
const languages=['zh-Hans','zh-Hant','en','de','es','ja','ko'];
if(!station){
 db=upgradeWorkspace(seed());
 db.projects[0].systems[0].name='对照组A 光谱学、实验结果与多孔材料的表面形貌研究';
 db.projects[0].systems[0].references=[{id:'r1',title:'数据 & 分析',authors:'A. Chen',year:'2026'}];
 db.tasks[0].title='立刻安排标准光谱实验，记录所有结果、条件和原始数据';
 db.tasks.push(...Array.from({length:35},(_,i)=>({...db.tasks[0],id:'e'+i,title:'第二项回读测试 '+i,date:shift(localDay(),Math.round(i/6))})));
}
const pages=station?[...Object.keys(views)]:['overview','calendar','reports','thesis','quick','mechanism','toc','mail','models','vpn','publishers','backup','language','feedback','tasks',...workflowStages];
for(const code of languages){
 db.uiLanguage=code;
 for(const page of pages){
  if(!station&&workflowStages.includes(page)){
   view='tasks';filter='s1';area=page;section=page==='library'?'referenceShelf':'';
  }else{view=page;if(!station){filter='s1';area=''}}
  render();await Promise.resolve();await Promise.resolve();
  const main=document.querySelector('main');
  const over=main.scrollWidth-main.clientWidth;
  const rail=document.querySelector('aside');
  if(rail&&rail.scrollWidth>rail.clientWidth+2)results.push([code,page,'侧栏水平溢出',rail.scrollWidth-rail.clientWidth]);
  if(station&&window.xiangxiWindows){
   const backup=rail.querySelector('[data-a="stationBackup"]'),state=rail.querySelector('#status');
   check(backup&&!backup.disabled&&backup.scrollWidth<=backup.clientWidth+1,'桌面备份按钮不可用或文字溢出');
   check(getComputedStyle(backup).color==='rgb(255, 255, 255)','深色侧栏中的按钮对比度异常');
   if(code==='zh-Hans')check(backup.offsetHeight<=37&&state.offsetHeight<=22,'中文备份入口或保存状态换行');
  }
  const clipped=[...main.querySelectorAll('button,select,input,textarea')].filter(el=>el.getClientRects().length&&el.offsetWidth>0&&el.scrollWidth>el.clientWidth+4&&!el.closest('details:not([open])')&&el.tagName!=='SELECT');
  if(over>2||clipped.length)results.push([code,page,over,clipped.slice(0,4).map(el=>[el.dataset.a||el.id||el.tagName,el.scrollWidth-el.clientWidth])]);
  check(true);
 }
}
db.uiLanguage='zh-Hans';view=station?'work':'calendar';if(!station){area='';filter=''}render();
check(!results.length,'布局溢出 '+JSON.stringify(results));
if(!station){
 view='overview';render();
 const previous=assistantCollapsed();
 action('toggleAssistant');
 check(assistantCollapsed()!==previous,'无法手动调整助手开关');
}
save(false);await tick();check(true);
return innerWidth+' px · '+pages.length+' 个页面 × '+languages.length+' 种内置语言';
