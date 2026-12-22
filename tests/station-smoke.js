if(!reopened){
 action('stationRename');submit({name:'稿件 <一>'});
 action('stationNotes');submit({notes:'测量值 12.5 ± 0.3'});
 action('stationNew');submit({name:'稿件 <一>'},'已存在');submit({name:'稿件二'});
 check(!paper().sourceNotes,'研究说明串入新论文');
 choose('stationPaper',db.papers[0].id);
 for(const page of ['screen','models','publishers','feedback','language']){
  action('nav',page);check(view===page,'页面未打开 '+page);
 }
 choose('interfaceLanguage','en');await tick();
 check(document.documentElement.lang==='en','语言切换失败');
 action('nav','work');
}else{
 check(db.papers.length===2&&paper().name==='稿件 <一>','论文选择保存失败');
 check(paper().sourceNotes==='测量值 12.5 ± 0.3','研究说明保存失败');
 check(document.documentElement.lang==='en','语言保存失败');
}
await tick();check(true);
return reopened?'论文重新加载后核对通过':'论文工作站界面流程通过';
