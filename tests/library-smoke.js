if(!reopened){
 db=upgradeWorkspace(seed());
 const s=proj().systems[0];
 s.references=Array.from({length:2000},(_,i)=>({id:'r'+i,title:'参考文献 '+i,
  authors:['A. Chen','Emily Jones'],year:String(2011+i%14),journal:'Sample Journal',
  doi:'10.1234/example.'+i,file:'a'+i+'.pdf'}));
 s.references[876].title='光学对照 & <i>Alpha</i>';
 s.references[1221].title='光学对照 β';
 s.designs=[{id:'design',title:'对照方案',refs:['r876'],history:[{plan:{refs:['r1221']}}]}];
 view='tasks';filter=s.id;area='library';section='referenceShelf';
 const timings=[];
 for(let i=0;i<4;i++){
  const start=performance.now();render();document.body.offsetHeight;
  timings.push(Math.round(performance.now()-start));
 }
 const rows=()=>[...app.querySelectorAll('.paperRow')];
 const box=id=>app.querySelector('[data-ref-check="'+id+'"]');
 const all=()=>app.querySelector('[data-ref-all]');
 const search=q=>{
  const input=app.querySelector('#referenceQuery');
  input.value=q;input.dispatchEvent(new Event('input',{bubbles:true}));
  check(input===app.querySelector('#referenceQuery'),'输入被重置');
 };
 check(rows().length===50,'文献未分页');
 const first=box('r0');first.click();
 check(first===box('r0')&&first.checked,'单选重绘了列表');
 action('referencePage','1');check(box('r50')&&!box('r0'),'下一页错误');
 box('r50').click();action('referencePage','0');check(box('r0').checked,'跨页选择丢失');
 search('Chen EXAMPLE.876');check(rows().length===1&&box('r876'),'作者或 DOI 搜索错误');
 check(rows()[0].innerText.includes('[877]'),'检索结果引用编号改变');
 const activeQuery=app.querySelector('#referenceQuery');
 activeQuery.focus();lastMinute='';updateClock();
 check(app.querySelector('#referenceQuery')===activeQuery,'时钟更新重建了检索框');
 search('未命中');check(!rows().length&&all().disabled,'空结果错误');
 search('光学对照');check(rows().length===2&&!all().checked,'中文检索或勾选有误');
 all().click();check(box('r876').checked&&box('r1221').checked,'搜索后全选失败');
 action('deleteSelected');
 check(dialog.querySelector('h2').textContent.includes('2'),'删除确认计数包含隐藏项');submit();
 check(s.references.length===1998&&s.references[0].id==='r0'&&s.references[50].id==='r50','删除了筛选结果之外的文献');
 check(!rows().length&&s.removedCitations.r876&&s.removedCitations.r1221,'当前和历史方案的引文未保留');
 search('');check(box('r0').checked&&!all().checked,'清空检索异常');
 all().click();check(shelfSelection(scope()).size===1998,'全选仅选中了当前页');
 all().click();check(!shelfSelection(scope()).size,'取消全选错误');
 action('referencePage','-1');check(rows().length===1998,'展开全文献丢失条目');
 action('referencePage','0');
 action('refDetails','r0');check(app.querySelector('.paperDetails'),'详情不可用');
 save(false);await tick();check(true);
 return '2000 篇题录渲染毫秒 '+JSON.stringify(timings);
}
const s=proj().systems[0];
check(s.references.length===1998&&!s.references.some(r=>['r876','r1221'].includes(r.id)),'删除结果重开有误');
check(sourceList(s,s.designs[0]).includes('Alpha')&&sourceList(s,s.designs[0].history[0].plan).includes('β'),'已引用文献未能追溯');
return '跨页检索、选中、范围删除、历史引文重开通过';
