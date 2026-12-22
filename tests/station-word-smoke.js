// Only the remote model responses are fixtures. The Word round trips and
// approval gates run against the same native bridge as the shipped application.
const read=async draft=>askBatch('wordRead',{file:draft.wordFile});
const fullText=doc=>wordRowsText(doc.rows).join('\n');
const p=paper();
if(!reopened){
 const target=newPaperTarget('Synthetic Journal');
 p.paperTargets.push(target);p.currentTarget=target.id;
 p.materials=[{name:'values.csv',text:'Group,Mass (mg)\nA,24\nA,26\nB,30\nB,32'}];
 const paragraphs=['Optical data','Methods','A control was utilized for comparison.','Results','The observed mass was 25 mg.','The signal was collected in two groups.'];
 const created=await askBatch('wordCreate',{document:{paragraphs:paragraphs.map(text=>({runs:[{text}]}))}});
 const base=wordDraft('Study.docx',created.file,'英文',created.rows);
 base.original=true;target.drafts.push(base);target.activeDraft=base.id;
 const original=await read(base);
 check(fullText(original)===paragraphs.join('\n'),'新建文档回读错误 '+fullText(original));
 let blocked=false;
 try{await askBatch('wordApply',{file:created.file,digest:'outdated',change:{edits:[]}})}
 catch(error){blocked=error.message.includes('更改')}
 check(blocked,'未拒绝陈旧的文档版本');
 const models=Object.fromEntries(Object.keys(stationRoles).map(role=>[role,{provider:'fixture',model:role}]));
 const calls=[];
 flowAI=async(kind,choice,value)=>{
  calls.push(kind);
  if(kind==='stationScreen'){
   const row=value.rows.find(r=>r.text.includes('25 mg'));
   return {summary:'Check the original mass.',issues:[
    {id:row.id,quote:row.text,problem:'Check units',category:'numeric',level:'high'},
    {id:row.id,quote:'This is not in the manuscript.',problem:'Invalid quote'}
   ]};
  }
  if(kind==='stationDataPlan')return {analyses:[{table:'d1',value:'c2',group:'c1'}]};
  if(kind==='stationLogic')return {plan:'Edit wording and check measurements.'};
  if(kind==='stationFigure'){
   check(value.statistics[0].groups.map(g=>g.mean).join(',')==='25,31','分组均值不符');
   return {charts:[{result:'stat1',after:value.anchors.find(r=>r.text.includes("25 mg"))?.id,title:'Compare groups',caption:'Figure 1. Mean mass.'}]};
  }
  if(kind==='stationWordDraft'){
   const edits=[];
   for(const row of value.paragraphs)for(const run of row.runs){
    if(!run.id)continue;
    if(run.text.includes('utilized'))edits.push({id:run.id,text:run.text.replace('utilized','used')});
    if(run.text.includes('25 mg'))edits.push({id:run.id,text:run.text.replace('25 mg','26 mg')});
   }
   return {edits};
  }
  if(kind==='stationReview')return {decisions:value.changes.map(item=>({id:item.id,verdict:'text',reason:'Synthetic review'}))};
  throw Error('未预期的模型阶段 '+kind);
 };
 await runStationScreen(p,{target,draft:base},models.independent);
 check(p.screenReports?.length===1&&p.screenReports[0].issues.length===1,'筛查段落或引文校验失败 '+screeningNotices.get(p.id));
 await runStationRevision(scope(),target,base,'复核并生成图表',models);
 check(target.drafts.length===2,'未另存润色版本 '+target.wordStatus+' '+JSON.stringify(calls));
 const copy=await read(target.drafts[1]);
 check(fullText(copy).includes('was used')&&fullText(copy).includes('25 mg'),'自动保存时越过数值保护');
 const session=target.approvalRuns?.[0],pending=session?.items||[];
 const number=pending.find(x=>x.category==='numeric'),chart=pending.find(x=>x.kind==='chart');
 check(number&&chart&&pending.length===2,'没有生成两项待确认内容 '+JSON.stringify(pending.map(x=>x.category)));
 await stationApprove(scope(),target,number.id);
 const changed=await read(target.drafts.at(-1));
 check(fullText(changed).includes('26 mg')&&number.state==='applied','确认数值未生效');
 check(chart.anchorText.includes('26 mg'),'同段数值确认后，插图位置未同步');
 await stationApprove(scope(),target,chart.id);
 const withFigure=await read(target.drafts.at(-1));
 check(withFigure.figures.length===1&&fullText(withFigure).includes('Figure 1.'),'插入图片或图注失败');
 check(target.drafts.length===4&&new Set(target.drafts.map(d=>d.wordFile)).size===4,'改稿未生成独立版本');
 check((await read(base)).digest===original.digest,'修改了原稿');
 save(false);await tick();check(true);
 return '真实 DOCX 筛查、另存、逐项确认数值、插图和原件保护通过';
}
const versions=currentTarget(p).drafts;
check(versions.length===4&&p.screenReports.length===1,'历史版本或筛查报告丢失');
const first=await read(versions[0]),latest=await read(versions.at(-1));
check(fullText(first).includes('25 mg')&&fullText(latest).includes('26 mg')&&latest.figures.length===1,'重开后文档内容不符');
return '四个 Word 版本和待审记录重开通过';
