if(!reopened){
 const state=upgradeWorkspace(seed());
 state.projects[0].systems=Array.from({length:50},(_,i)=>({id:'s'+i,name:'样品对照 '+i,number:i+1,color:tones[i%8]}));
 const days=Array.from({length:31},(_,i)=>shift(localDay(),i-15));
 state.tasks=Array.from({length:2500},(_,i)=>({id:'t'+i,title:'核对第 '+i+' 份谱图',system:'s'+(i%50),project:'p1',date:days[i%31],time:'',done:false}));
 state.projects[0].systems[0].cache='x'.repeat(8e6);
 db=state;
 const measure=(fn,n=5)=>{
  const timing=[];for(let i=0;i<n;i++){const start=performance.now();fn();timing.push(Math.round(performance.now()-start))}return timing;
 };
 const results={overview:measure(()=>{view='overview';render();document.body.offsetHeight}),
   calendar:measure(()=>{view='calendar';render();document.body.offsetHeight}),
   plan:measure(()=>applyPlan(db,[{title:'test',date:localDay(),time:'',personal:true}])),
   assistant:measure(()=>applyProjectReply(db,'p1',{answer:'test',actions:[{op:'system',system:'s1',goal:'test'}]})),
   htmlNodes:document.querySelectorAll('*').length};
 const count=selector=>document.querySelectorAll(selector).length;
 const today=localDay(),eventsToday=state.tasks.filter(t=>t.date===today);
 check(count('.monthEvent')<=42*4,'月历未分组');
 const shown=count('.monthEvent');
 action('expandDay',today);
 check(count('.monthEvent')===shown+eventsToday.length-4,'展开日程漏项');
 const last=eventsToday.at(-1);
 action('done',last.id);check(last.done,'展开后勾选无效');
 action('expandDay',today);
 check(count('.monthEvent')===shown,'日程收起失败');
 action('nav','overview');
 check(count('.agenda .line')===50,'总览分页错误');
 const first=document.querySelector('.agenda .line button').dataset.id;
 action('agendaPage');
 check(document.querySelector('.agenda .line button').dataset.id!==first,'翻页失败');
 action('agendaPage','-1');
 check(count('.agenda .line')===2500,'展开全部漏项');
 action('editTask',last.id);
 submit({title:'已核对的末项'});
 check(last.title==='已核对的末项','修改详情失败');
 delete state.projects[0].systems[0].cache;
 const snapshot=JSON.stringify(db);
 let rejected=false;
 const original=state.tasks[15];
 try{
  applyPlan(db,[{project:'p1',system:original.system,title:original.title,date:today,time:'11:00',task:original.id,personal:false},
   {project:'p1',title:'无效',date:'',time:'',personal:false}]);
 }catch{rejected=true}
 check(rejected&&snapshot===JSON.stringify(db),'半途失败改动了原日历');
 let duplicate=false;
 try{applyProjectReply(db,'p1',{answer:'test',actions:[
  {op:'task',system:original.system,task:original.id,done:true},
  {op:'system',system:'s1',name:' 样品对照 0 '}
 ]})}catch{duplicate=true}
 check(duplicate&&snapshot===JSON.stringify(db),'重复命名或助手预览改动了原件');
 save(false);
 await tick();check(true);
 return JSON.stringify(results);
}
check(db.tasks.length===2500&&db.tasks.filter(t=>t.done&&t.title==='已核对的末项').length===1,'大课题重开后数据不符');
return '长列表翻页、展开、编辑、保存及重新打开通过';
