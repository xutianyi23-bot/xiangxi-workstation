const p=paper();
const read=async draft=>askBatch('wordRead',{file:draft.wordFile});
if(!reopened){
 const target=newPaperTarget('Offline journal');
 p.paperTargets.push(target);p.currentTarget=target.id;
 target.corpus.push({file:journalFixture,title:'Writing example',journal:target.name});
 p.materials=[{name:'values.csv',text:'Group,Signal\nA,4\nA,6\nA,\nB,8\nB,12'}];
 p.sourceNotes='Synthetic optical test';
 const research={project:p.name,system:p.name,systemGoal:p.sourceNotes,background:'',
  experiments:p.materials.map(file=>({purpose:file.name,results:[{source:file.name,text:file.text}]}))};
 const models=Object.fromEntries(Object.keys(stationRoles).map(role=>[role,{provider:'fixture',model:role}]));
 const calls=[];
 selectedAI=use=>({provider:'fixture',model:use});
 flowAI=async(kind,choice,data)=>{
  calls.push(kind);
  switch(kind){
   case 'stationDataPlan':
    check(data.tables[0].rows===5,'表格行数不符');
    return {analyses:[{table:'d1',value:'c2',group:'c1'}]};
   case 'stationLogic':
    check(data.statistics[0].excluded===1,'空值未排除');
    check(data.statistics[0].groups.map(g=>g.mean).join(',')==='5,10','统计结果错误');
    return {plan:'Use the local means.'};
   case 'stationFigure':return {charts:[{result:'stat1',title:'Group means',caption:'Figure 1. Mean signal.'}]};
   case 'journalWriting':return {general:'Report only the measurements.',sections:[]};
   case 'paperWhole':{
    check(data.journal.corpus.samples.length===1&&data.journal.corpus.metrics[0].pages>0,'PDF 样刊读取失败');
    check(data.journal.verifiedResults[0].groups[0].mean===5,'复算结果未传递到写作');
    const section=(heading,text)=>({heading,paragraphs:[[{text,refs:[]}]]});
    return {title:'Group comparison',abstract:'Two synthetic groups were compared.',keywords:['optics'],
      sections:[section('Methods','Each group was measured twice.'),section('Results','Mean signals were 5 and 10.')]};
   }
   case 'stationScreen':return {summary:'Ready for review.',issues:[]};
   case 'stationReview':return {decisions:data.changes.map(item=>({id:item.id,verdict:'figure',reason:'Confirm the data.'}))};
  }
  throw Error('未知模型请求 '+kind);
 };
 await stationGenerate(scope(),p,target,'',research,'',models);
 check(target.drafts.length===1,'无法生成初稿 '+target.wordStatus+' '+calls.join(','));
 const first=await read(target.drafts[0]);
 check(wordRowsText(first.rows).join(' ').includes('Mean signals were 5 and 10.'),'DOCX 中缺少结果');
 check(p.screenReports.length===1&&p.screenReports[0].digest===first.digest,'筛查报告未绑定初稿');
 check(first.figures.length===0,'确认前已插入图表');
 const item=target.approvalRuns[0].items[0];
 await stationApprove(scope(),target,item.id);
 check(target.drafts.length===2&&item.state==='applied','确认插图失败');
 const second=await read(target.drafts[1]);
 check(second.figures.length===1&&wordRowsText(second.rows).join(' ').includes('Figure 1.'),'新版本未包含图表和图注');
 save(false);await tick();check(true);
 return '合成样刊 PDF、CSV 分组复算、写作、筛查、插图确认和另存 DOCX 通过';
}
const t=currentTarget(p);
check(t.drafts.length===2&&p.screenReports.length===1,'初稿或筛查报告未保留');
check((await read(t.drafts[0])).figures.length===0&&(await read(t.drafts[1])).figures.length===1,'重新加载后版本不符');
return '原始数据、样刊和两个初稿版本重新加载通过';
