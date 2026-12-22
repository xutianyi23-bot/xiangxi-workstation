// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
'use strict';

const stationRoles = {
 data:'数据处理模型', logic:'逻辑检查模型', figure:'作图模型',
 manuscript:'文字撰写模型', independent:'独立复核模型'
};
const stationIssueKinds = {
 numeric:'数值与单位', figure:'图表', conclusion:'结论', logic:'论证',
 citation:'引文', abbreviation:'缩写', journal:'期刊要求', manual:'需人工核对'
};
const stationLevels = {high:'高', medium:'中', low:'低'};
const screeningPicks = new Map();
const screeningChecks = new Map();
const screeningNotices = new Map();
const screeningStops = new Map();

function stationTaskModelChoices(values,roles) {
 const primary=roles.includes('manuscript')?'manuscript':roles[0];
 const chosen={};
 for (const role of [primary,...roles.filter(role=>role!==primary)]) {
  const id=values[role+'Provider'],model=values[role+'Model'];
  if (role!==primary&&!id) {chosen[role]=chosen[primary];continue;}
  if (!db.providers.some(provider=>provider.id===id&&provider.models.includes(model))) {
   throw Error('请选择'+stationRoles[role]+'的服务商和模型。');
  }
  chosen[role]={provider:id,model};
 }
 return chosen;
}
function stationTaskForm(title,contents,roles,start,label) {
 if (!db.providers.some(provider=>provider.models.length)) throw Error('请在「模型服务」接入服务商并添加模型。');
 const primary=roles.includes('manuscript')?'manuscript':roles[0];
 const defaults=Object.fromEntries(roles.map(role=>[role,db.aiChoices[role]||
  (role===primary?db.aiChoices.manuscript:undefined)||{}]));
 if (roles.length===1&&!defaults[primary].provider) defaults[primary]=db.aiChoices.manuscript||{};
 const fields=roles.map(role=>{
  const name=stationRoles[role],choice=defaults[role];
  return '<div class="station-role"><h3>'+esc(name)+'</h3><div class="modelPick">'+
   '<label>服务商<select aria-label="'+esc(name+'服务商')+'" name="'+role+'Provider">'+
   option('',primary===role?'选择服务商':'跟随本次文字撰写模型',!choice.provider)+
   db.providers.map(provider=>option(provider.id,provider.name,provider.id===choice.provider)).join('')+
   '</select></label><label>模型<select aria-label="'+esc(name+'名称')+'" name="'+role+'Model"></select></label></div></div>';
 }).join('');
 form(title,contents+'<section class="station-task-models"><h3>本次调用模型</h3>'+
  (roles.length>1?'<p class="small">可分别选择服务商和模型。数据处理和作图按本次任务需要调用。</p>':'')+
  '<div class="station-role-grid">'+fields+'</div></section>',
  values=>start(values,stationTaskModelChoices(values,roles)),element=>{
   element.querySelector('.primary').textContent=label;
   for (const role of roles) {
    const provider=element.elements[role+'Provider'],model=element.elements[role+'Model'];
    function populate(preferred) {
     const ids=db.providers.find(item=>item.id===provider.value)?.models||[];
     model.innerHTML=option('',provider.value?'选择模型':role===primary?'选择服务商后可选':'跟随文字撰写模型',!ids.includes(preferred))+
      ids.map(id=>option(id,id,id===preferred)).join('');
     model.disabled=!ids.length;
    }
    populate(defaults[role].model);
    provider.onchange=()=>populate(db.providers.find(item=>item.id===provider.value)?.models[0]);
   }
  });
}
function stationRunner(models, signal, progress) {
 return async (role, kind, payload, onProgress) => {
  signal.throwIfAborted();
  const model=models[role];
  if (!model) throw Error('本次任务缺少'+stationRoles[role]+'。');
  const prefix=stationRoles[role]+' · '+model.model;
  (onProgress||progress)(prefix);
  const response=await flowAI(kind,model,payload,signal,({stage,elapsed})=>{
   (onProgress||progress)(prefix+' · '+stage+' · 已用时 '+Math.floor(elapsed/60)+' 分 '+elapsed%60+' 秒');
  });
  signal.throwIfAborted();
  return response;
 };
}
function stationDocRows(doc) {
 let section='首页';
 return doc.rows.map((row,index)=>{
  const text=wordRowsText([row])[0];
  const heading=journalHeading(text.trim());
  if (heading&&Object.hasOwn(journalSectionNames,heading.key)) section=journalSectionNames[heading.key];
  else if (row.references) section='参考文献';
  return {id:row.id,position:index+1,section,text,table:!!row.table,references:!!row.references,
   canInsert:row.bodyParagraph??(!row.table&&!row.references)};
 });
}
function stationGroups(values, limit) {
 const batches=[];
 let items=[],size=0;
 for (const value of values) {
  const bytes=contextBytes(JSON.stringify(value));
  if (items.length&&size+bytes>limit) { batches.push(items);items=[];size=0; }
  items.push(value);size+=bytes;
 }
 if (items.length) batches.push(items);
 return batches;
}
function stationRowGroups(rows) {
 const fragments=rows.filter(row=>row.text.trim()).flatMap(row=>textPieces(row.text,8500,true).map(text=>({ ...row,text })));
 return stationGroups(fragments,16000);
}
function stationExcerpt(value,limit) {
 return typeof value==='string'?value.trim().slice(0,limit):'';
}
function stationOutline(rows) {
 return sampleText(rows.filter(row=>!row.references).map(row=>row.id+' '+row.section+' '+row.text.slice(0,112)),4300);
}
function stationJournalRules(t) {
 return {name:t.unassigned?'':t.name,authorGuidelines:stationExcerpt(t.guide,6500),
  sections:t.profile?.sections||[],sectionLengths:t.writing?.sections.map(row=>({section:row.label,...row.length}))||[]};
}
function stationEvidence(results) {
 const context=[];
 for (const result of results) {
  if (contextBytes(JSON.stringify([...context,result]))>12000) break;
  context.push(result);
 }
 return context;
}
function stationVerifiedIssues(raw, rows) {
 const known=new Map(rows.map(row=>[row.id,row]));
 const issues=[];
 for (const issue of (Array.isArray(raw)?raw:[]).slice(0,12)) {
  const row=known.get(issue?.id);
  const quote=stationExcerpt(issue?.quote,400);
  const problem=stationExcerpt(issue?.problem,700),suggestion=stationExcerpt(issue?.suggestion,600);
  if (!row||quote.length<8||!row.text.includes(quote)||!problem) continue;
  const related=known.get(issue.relatedId);
  const relatedQuote=stationExcerpt(issue.relatedQuote,400);
  issues.push({id:uid(),paragraph:row.id,position:row.position,section:row.section,quote,problem,suggestion,
   kind:Object.hasOwn(stationIssueKinds,issue.category)?issue.category:'manual',
   level:Object.hasOwn(stationLevels,issue.level)?issue.level:'medium',
   ...(related&&related.id!==row.id&&relatedQuote.length>=8&&related.text.includes(relatedQuote)
    ?{related:{paragraph:related.id,position:related.position,section:related.section,quote:relatedQuote}}:{})});
 }
 return issues;
}
async function stationScan(rows,t,run,role,extra={}) {
 const groups=stationRowGroups(rows);
 if (!groups.length) throw Error('这份稿件没有可筛查的文字。');
 const context={journal:stationJournalRules(t),...extra};
 const notes=[],issues=new Map();
 function collect(found) {
  if (!Array.isArray(found.issues)) throw Error('筛查模型未返回问题清单，请重试或更换模型。');
  for (const issue of stationVerifiedIssues(found.issues,rows)) {
   const key=[issue.paragraph,issue.related?.paragraph,issue.kind,issue.quote].join('|');
   if (!issues.has(key)) issues.set(key,issue);
  }
 }
 for (const [index,group] of groups.entries()) {
  const value=await run(role,'stationScreen',{...context,mode:'local',part:index+1,total:groups.length,rows:group});
  notes.push({range:[group[0].id,group.at(-1).id],summary:stationExcerpt(value.summary,900)});
  collect(value);
 }
 let overview=notes[0].summary;
 if (notes.length>1) {
  const value=await run(role,'stationScreen',{...context,mode:'cross',summaries:sampleText(notes.map(n=>JSON.stringify(n)),12500),
   outline:stationOutline(rows),locatedIssues:[...issues.values()].slice(0,18)});
  collect(value);
  overview=stationExcerpt(value.summary,2100);
 }
 const priority={high:0,medium:1,low:2};
 return {overview,issues:[...issues.values()].sort((a,b)=>priority[a.level]-priority[b.level]||a.position-b.position)};
}
function stationPaperVersions(p) {
 return p.paperTargets.flatMap(target=>target.drafts.filter(draft=>draft.wordFile||draft.sections?.length)
  .map((draft,index)=>({target,draft,label:draft.title+' · '+(draft.original?'原稿':'第 '+(index+1)+' 版')+
   (target.unassigned?'':' · '+target.name)})));
}
function stationScreenSelection(p) {
 const options=stationPaperVersions(p);
 const current=activePaperDraft(currentTarget(p));
 const picked=screeningPicks.get(p.id)??current?.id;
 return {options,entry:options.find(item=>item.draft.id===picked)||options[0]};
}
function stationReports(p,entry) {
 return (p.screenReports||[]).filter(value=>value.draft===entry?.draft.id&&value.target===entry?.target.id);
}
function stationReportEntry(issue, checked, disabled) {
 const related=issue.related?'<p class="small">对照位置 '+esc(issue.related.section+' · 第 '+issue.related.position+' 段')+'</p>'+
  '<blockquote>'+esc(issue.related.quote)+'</blockquote>':'';
 return '<article class="station-finding"><label class="tick"><input type="checkbox" data-screen-issue="'+esc(issue.id)+'"'+
  (checked?' checked':'')+(disabled?' disabled':'')+'><b>'+esc(stationLevels[issue.level]+' · '+stationIssueKinds[issue.kind]+' · '+issue.section+' · 第 '+issue.position+' 段')+'</b></label>'+
  '<blockquote>'+esc(issue.quote)+'</blockquote>'+related+noteBlock(issue.problem)+
  (issue.suggestion?'<p class="small">建议 '+esc(issue.suggestion)+'</p>':'')+'</article>';
}
function stationScreenPage(p) {
 const {options,entry}=stationScreenSelection(p);
 const reports=stationReports(p,entry),report=reports.find(item=>item.id===p.activeScreenReport)||reports.at(-1);
 const active=flowJobs.get('screen'+p.id),busyTarget=busy(entry?.target);
 const checks=screeningChecks.get(report?.id)||new Set();
 const title='<div class="heading"><h1>稿件筛查</h1></div>';
 if (!entry) return title+'<section class="box"><p class="station-empty">请先在论文工作台导入或生成一份 Word 稿件。</p>'+
  btn('返回论文工作台','nav','btn','work')+'</section>';
 return title+'<section class="box"><div class="sect"><h2>'+esc(p.name)+'</h2><div class="actions">'+
  (active?btn('停止筛查','stationScreenStop','btn'):btn('开始筛查','stationScreenRun','primary','',busyTarget))+'</div></div>'+
  '<label>待筛查版本<select id="screenDraft" '+(active?'disabled':'')+'>'+options.map(item=>option(item.draft.id,item.label,item===entry)).join('')+'</select></label>'+
  '<p class="small">开始筛查时选择本次复核模型。报告按稿件版本保存。</p>'+
  statusText(active||screeningNotices.get(p.id))+
  (reports.length>1?'<label>历史报告<select id="screenReport">'+reports.map(item=>option(item.id,item.date+' · '+item.issues.length+' 项',item===report)).join('')+'</select></label>':'')+
  '</section>'+(report?'<section class="box"><div class="sect"><h2>筛查报告 · '+report.issues.length+' 项</h2>'+
   btn(checks.size?'按所选 '+checks.size+' 项改稿':'按所选问题改稿','stationScreenRevise','primary',report.id,!checks.size||busyTarget||!!active)+
   '</div><p class="small">'+esc(report.date+' · '+report.model)+'</p>'+noteBlock(report.overview)+
   (report.issues.length?report.issues.map(issue=>stationReportEntry(issue,checks.has(issue.id),!!active)).join('')
    :'<p class="station-empty">本轮没有返回可定位到原文的问题。</p>')+'</section>':'');
}
function stationScreenForm(p) {
 const {entry}=stationScreenSelection(p);
 if (!entry) throw Error('请先选择要筛查的稿件。');
 if (busy(entry.target)||screeningStops.has(p.id)) return;
 stationTaskForm('筛查稿件','<p class="small">待筛查版本 '+esc(entry.label)+'</p>',
  ['independent'],(_,models)=>queueMicrotask(()=>runStationScreen(p,entry,models.independent)),'开始筛查');
}
async function runStationScreen(p,entry,model) {
 const {target,draft}=entry;
 if (busy(target)||screeningStops.has(p.id)) return;
 const stop=new AbortController();
 const key='screen'+p.id;
 const progress=text=>{flowJobs.set(key,text);render();};
 screeningStops.set(p.id,stop);
 try {
  progress('正在读取所选 Word 版本…');
  await ensureWord(draft);
  const doc=await askBatch('wordRead',{file:draft.wordFile,link:draft.wordLink||''},stop.signal);
  const run=stationRunner({independent:model},stop.signal,progress);
  const sources=(p.materials||[]).map(file=>({name:file.name,excerpt:stationExcerpt(file.text,650)})).slice(0,8);
  const findings=await stationScan(stationDocRows(doc),target,run,'independent',{sources,studyNotes:stationExcerpt(p.sourceNotes,1500)});
  stop.signal.throwIfAborted();
  if (!p.paperTargets.includes(target)||!target.drafts.includes(draft)) throw Error('所选稿件已变化。');
  const report={...findings,id:uid(),target:target.id,draft:draft.id,digest:doc.digest,model:model.model,date:new Date().toLocaleString()};
  (p.screenReports??=[]).push(report);
  p.activeScreenReport=report.id;
  screeningPicks.set(p.id,draft.id);
  screeningNotices.set(p.id,'已保存筛查报告，共定位 '+report.issues.length+' 个问题。');
  save(false);
 } catch(error) { screeningNotices.set(p.id,stop.signal.aborted?'已停止筛查。':error.message); }
 finally {screeningStops.delete(p.id);flowJobs.delete(key);render();}
}
function stationScreenChange(p, control) {
 if (control.id==='screenDraft') {screeningPicks.set(p.id,control.value);screeningNotices.delete(p.id);render();return true;}
 if (control.id==='screenReport') {p.activeScreenReport=control.value;save();return true;}
 if (!control.dataset.screenIssue) return false;
 const {entry}=stationScreenSelection(p);
 const reports=stationReports(p,entry),report=reports.find(item=>item.id===p.activeScreenReport)||reports.at(-1);
 if (!report?.issues.some(issue=>issue.id===control.dataset.screenIssue)) return true;
 const checks=screeningChecks.get(report.id)||new Set();
 if (control.checked) checks.add(control.dataset.screenIssue);else checks.delete(control.dataset.screenIssue);
 screeningChecks.set(report.id,checks);render();return true;
}
function stationScreenRevise(p,id) {
 const report=(p.screenReports||[]).find(item=>item.id===id);
 if (!report) return;
 const checked=screeningChecks.get(id)||new Set();
 const issues=report.issues.filter(issue=>checked.has(issue.id));
 const t=p.paperTargets.find(target=>target.id===report.target),d=t?.drafts.find(draft=>draft.id===report.draft);
 if (!d||!issues.length) throw Error('请勾选这个版本中的问题。');
 stationTaskForm('按所选 '+issues.length+' 个筛查问题改稿',
  '<ul>'+issues.map(issue=>'<li>'+esc(issue.section+' · '+issue.problem)+'</li>').join('')+'</ul>'+
  longField('notes','补充修改意见（选填）'),Object.keys(stationRoles),(values,models)=>{
   p.currentTarget=t.id;t.activeDraft=d.id;p.sourceMode='draft';view='work';
   const feedback={text:values.notes,issues,digest:report.digest,figures:issues.some(issue=>issue.kind==='figure')};
   queueMicrotask(()=>runStationRevision({system:p.id},t,d,feedback,models));
  },'处理所选问题');
}

function stationTextRisk(candidate, row, verdict) {
 if (candidate.numbersChanged) return 'numeric';
 if (/^\s*(?:fig(?:ure)?\.?|table|scheme|图|表)\s*[A-Z]?\d+[.：:\s–-]/iu.test(candidate.before)) return 'figure';
 if (row?.section==='结论') return 'conclusion';
 const signal=/\b(?:proves?|demonstrates?|caus(?:e|es|ed|al)|significan(?:t|tly|ce)|non-significant|first ever|increased?|decreased?|higher|lower|without|not|no effect)\b|显著|因果|首次|证实|升高|降低|未见/giu;
 const before=candidate.before.match(signal)||[],after=candidate.after.match(signal)||[];
 if (before.map(s=>s.toLowerCase()).join('|')!==after.map(s=>s.toLowerCase()).join('|')) return 'conclusion';
 return ['numeric','figure','conclusion','manual'].includes(verdict)?verdict:'';
}
function stationFigureCandidates(value,results,rows,figures,canResize) {
 const proposals=[],seen=new Set();
 const anchors=rows.filter(row=>row.canInsert&&!row.references&&row.text.trim());
 const fallback=anchors.findLast(row=>['结果','结果与讨论','讨论'].includes(row.section))||anchors.at(-1);
 for (const item of (Array.isArray(value.charts)?value.charts:[]).slice(0,3)) {
  const stats=results.find(row=>row.id===item?.result);
  if (!stats||stats.groups.length>12||seen.has(stats.id)) continue;
  const target=anchors.find(row=>row.id===item.after)||fallback;
  if (!target) continue;
  seen.add(stats.id);
  const title=stationExcerpt(item.title,130)||stats.value;
  const caption=stationExcerpt(item.caption,580)||'分组均值与样本数。数据来源 '+stats.source;
  proposals.push({id:uid(),kind:'chart',category:'figure',state:'pending',section:target.section,
   position:target.position,afterID:target.id,anchorText:target.text,title,caption,stats});
 }
 if (canResize) for (const item of (Array.isArray(value.resizes)?value.resizes:[]).slice(0,3)) {
  const figure=figures.find(row=>row.id===item?.id);
  if (!figure||seen.has(figure.id)||!Number.isFinite(item.widthCM)||item.widthCM<1||item.widthCM>16||item.widthCM===figure.widthCM) continue;
  seen.add(figure.id);
  proposals.push({id:uid(),kind:'resize',category:'figure',state:'pending',figure:figure.id,drawingID:figure.drawingID,title:figure.name,
   before:figure.widthCM,after:item.widthCM,reason:stationExcerpt(item.reason,480)});
 }
 return proposals;
}
function stationReviewInput(proposal) {
 if (proposal.kind==='chart') return {id:proposal.id,kind:'chart',caption:proposal.caption,stats:proposal.stats,section:proposal.section};
 if (proposal.kind==='resize') return {id:proposal.id,kind:'resize',figure:proposal.title,beforeCM:proposal.before,afterCM:proposal.after};
 const {id,before,after,numbersChanged,section}=proposal;
 return {id,before,after,numbersChanged,section};
}
async function stationIndependentReview(run, context, candidates) {
 const decisions=new Map();
 const permitted=new Set(['text','numeric','figure','conclusion','manual','reject']);
 const groups=stationGroups(candidates.map(stationReviewInput),18000);
 for (const [index,changes] of groups.entries()) {
  const value=await run('independent','stationReview',{...context,part:index+1,total:groups.length,changes});
  if (!Array.isArray(value.decisions)) throw Error('独立复核未返回有效的逐项判定。');
  const seen=new Set(),ids=new Set(changes.map(item=>item.id));
  for (const item of value.decisions) {
   if (!ids.has(item?.id)) continue;
   if (seen.has(item.id)) {decisions.delete(item.id);continue;}
   seen.add(item.id);
   if (!permitted.has(item.verdict)) continue;
   const reason=stationExcerpt(item.reason,580);
   if (reason) decisions.set(item.id,{verdict:item.verdict,reason});
  }
 }
 return decisions;
}
async function stationRevisionPlan(run, rows, target, context) {
 const groups=stationRowGroups(rows);
 if (!groups.length) throw Error('无法读取可供逻辑检查的正文。');
 const examined=groups.length===1?{rows:groups[0]}:
  await stationScan(rows,target,run,'logic',context).then(result=>({
   overview:result.overview,locatedIssues:result.issues.slice(0,24)
  }));
 const response=await run('logic','stationLogic',{...context,...examined,outline:stationOutline(rows),journal:stationJournalRules(target)});
 const plan=stationExcerpt(response.plan,4500);
 if (!plan) throw Error('逻辑检查模型未生成可执行的改稿计划。');
 return {plan,terms:stationExcerpt(response.terms,1000),gaps:stationExcerpt(response.gaps,1200)};
}
function stationNewVersion(target, base, output, model, feedback, sourceRows) {
 const next=wordDraft(base.title,output.file,base.lang,output.rows);
 Object.assign(next,{journal:target.name,sourceFile:base.sourceFile,sourceName:base.sourceName,
  parentDraft:base.id,feedback,model:model?.model});
 if (sourceRows) next.wordLengths=compareWordSectionLengths(sourceRows,output.rows,target.writing);
 target.drafts.push(next);target.activeDraft=next.id;target.wordMode='draft';
 return next;
}
function stationConfirmedRow(doc, id, before) {
 const exact=doc.rows.find(row=>row.id===id&&wordRowsText([row])[0]===before);
 if (exact) return exact;
 const matches=doc.rows.filter(row=>wordRowsText([row])[0]===before);
 if (matches.length!==1) throw Error('原文位置已变化，请以当前稿件重新生成这条建议。');
 return matches[0];
}
function stationRevisionInput(value) {
 if (value&&typeof value==='object') return value;
 return {text:String(value||''),issues:[],figures:/图表|图注|(?:第\s*\d+\s*图|图\s*\d+)|\b(?:figure|chart|plot)\b/iu.test(value||'')};
}
function stationRevisionForm(c,t,d,feedback='',options={}) {
 const input=stationRevisionInput(feedback);
 const status=flowJobs.get('word'+t.id);
 if (status) {
  send('wordPreviewStatus',{draft:d.id,text:status,busy:true,canStop:wordModelStops.has(t.id)});
  return;
 }
 if (busy(t)) throw Error('请先完成该期刊当前的任务。');
 stationTaskForm(options.title||'按期刊要求优化手稿',
  '<p class="small">当前稿件 '+esc(d.title)+'</p>'+
  longField('feedback','修改重点（选填）',input.text)+
  '<label class="tick"><input type="checkbox" name="figures" '+(input.figures?'checked':'')+'>为现有图表提出调整建议</label>'+
  '<p class="small">通过校验的文字会另存，数值、图表和结论改动会进入逐条确认。</p>',
  Object.keys(stationRoles),(values,models)=>{
   const next=stationRevisionInput(values.feedback);
   const request={...input,text:next.text,figures:next.figures||!!values.figures};
   queueMicrotask(async()=>{
    const saved=await runStationRevision(c,t,d,request,models);
    if (saved) options.onSaved?.(saved);
   });
  },'开始优化');
}
async function runStationRevision(c,t,d,rawFeedback,models) {
 const key='word'+t.id,p=locate(c);
 const notify=(text,pending)=>send('wordPreviewStatus',{draft:d.id,text,busy:pending,canStop:wordModelStops.has(t.id)});
 if (flowJobs.has(key)) {notify(flowJobs.get(key),true);return;}
 const stop=new AbortController();
 const live=()=>journalObject(c,t.id)===t&&t.drafts.includes(d);
 const feedback=stationRevisionInput(rawFeedback);
 const progress=text=>{flowJobs.set(key,text);notify(text,true);render();};
 wordModelStops.set(t.id,stop);
 try {
  if (!p||!live()) throw Error('稿件已移除。');
  const project={name:p.name,sourceNotes:p.sourceNotes||'',materials:[...(p.materials||[])]};
  const run=stationRunner(models,stop.signal,progress);
  const issues=feedback.issues||[];
  progress('正在锁定当前稿件版本…');
  await ensureWord(d);
  const args={file:d.wordFile,link:d.wordLink||''};
  const doc=await askBatch('wordRead',args,stop.signal),rows=stationDocRows(doc);
  if (feedback.digest&&feedback.digest!==doc.digest) throw Error('原稿自筛查后已有变化，请重新筛查再交给改稿。');
  const rowIDs=issues.length?new Set(issues.flatMap(issue=>[issue.paragraph,issue.related?.paragraph].filter(Boolean))):null;
  const canResize=!!feedback.figures&&doc.figures.length>0;
  const data=await stationProcessData(project,run);
  const context={statistics:stationEvidence(data.results),dataNotes:data.notes,
   studyNotes:stationExcerpt(project.sourceNotes,3500),feedback:stationExcerpt(feedback.text,3500),restrictedIssues:issues};
  const plan=await stationRevisionPlan(run,rows,t,context);
  let figureProposals=[];
  if ((!rowIDs||feedback.figures)&&data.results.length||canResize) {
   const anchors=rows.filter(row=>row.canInsert&&['结果','结果与讨论','讨论'].includes(row.section)).slice(-32);
   const figurePlan=await run('figure','stationFigure',{...context,plan:plan.plan,
    anchors:anchors.map(row=>({id:row.id,section:row.section,text:stationExcerpt(row.text,280)})),
    figures:doc.figures,allowResize:canResize});
   figureProposals=stationFigureCandidates(figurePlan,data.results,anchors.length?anchors:rows,doc.figures,canResize);
  }
  const journal=t.corpus.some(row=>row.file)?await wordJournal(t,progress):stationJournalRules(t);
  Object.assign(journal,{revisionPlan:plan,verifiedResults:context.statistics,selectedIssues:issues,
   figurePlan:figureProposals.map(item=>item.kind==='chart'?{title:item.title,pending:true}:null).filter(Boolean)});
  const eligible=doc.rows.some(row=>(!rowIDs||rowIDs.has(row.id))&&!row.references&&!row.table&&row.runs.some(run=>run.id&&run.text?.trim()));
  const change=eligible?await wholeWordChanges(models.manuscript,doc,journal,feedback.text||'按证据和期刊写法润色。',progress,t.id,{
   rowIDs,request:(payload,onProgress)=>run('manuscript','stationWordDraft',payload,onProgress)
  }):{edits:[],repairedBatches:0,unverifiedEdits:0};
  const assessed=change.edits.length?await askBatch('wordAssess',{...args,digest:doc.digest,change:{edits:change.edits}},stop.signal):{paragraphs:[]};
  const positions=new Map(rows.map(row=>[row.id,row]));
  const candidates=assessed.paragraphs.map(item=>({...item,section:positions.get(item.id)?.section}));
  const revisedRows=new Map(candidates.map(item=>[item.id,item.after]));
  const decisions=await stationIndependentReview(run,{
   journal:stationJournalRules(t),outline:stationOutline(rows),statistics:context.statistics,
   candidateOutline:stationOutline(rows.map(row=>({...row,text:revisedRows.get(row.id)??row.text}))),
   studyNotes:context.studyNotes,dataNotes:data.notes
  },[...candidates,...figureProposals]);
  const auto=[],pending=[];
  let rejected=0;
  for (const item of candidates) {
   const vote=decisions.get(item.id),row=positions.get(item.id);
   if (vote?.verdict==='reject') {rejected++;continue;}
   const category=stationTextRisk(item,row,vote?.verdict);
   if (vote?.verdict==='text'&&!category) auto.push(...item.changes.map(({id,text})=>({id,text})));
   else pending.push({...item,id:uid(),paragraph:item.id,kind:'paragraph',state:'pending',
    category:category||'manual',section:row.section,position:row.position,
    reason:vote?.reason||'独立复核未给出可验证的判定。'});
  }
  for (const item of figureProposals) {
   const vote=decisions.get(item.id);
   if (vote?.verdict==='reject') {rejected++;continue;}
   pending.push({...item,reason:[item.reason,vote?.reason||'请核对图表及其来源。'].filter(Boolean).join(' ')});
  }
  stop.signal.throwIfAborted();
  if (!live()) throw Error('稿件或期刊已移除。');
  let next,baseDigest=doc.digest,baseRows=doc.rows,protectedCount=0;
  wordModelStops.delete(t.id);
  if (auto.length) {
   progress('正在另存通过校验的文字修改…');
   const out=await askBatch('wordApply',{...args,digest:doc.digest,change:{edits:auto}});
   if (!live()) throw Error('稿件或期刊已移除。');
   protectedCount=out.protectedEdits||0;
   if (protectedCount<auto.length) {
    next=stationNewVersion(t,d,out,models.manuscript,feedback.text||'多模型协同润色',doc.rows);
    baseRows=out.rows;baseDigest=out.digest;
   }
  }
  for (const item of pending.filter(i=>i.kind==='chart')) {
   const ref=baseRows.find(row=>row.id===item.afterID);
   if (ref) item.anchorText=wordRowsText([ref])[0];
  }
  if (pending.length) {
   const session={id:uid(),origin:d.id,base:(next||d).id,digest:baseDigest,date:new Date().toLocaleString(),items:pending};
   (t.approvalRuns??=[]).push(session);
  }
  const summary=(next?'已另存通过复核的文字修改。':'本轮没有自动写入的文字修改。')+
   (pending.length?' 有 '+pending.length+' 项待逐条确认。':'')+
   (rejected?' 独立复核排除了 '+rejected+' 项。':'')+
   (protectedCount?' Word 保护了 '+protectedCount+' 处原文。':'')+
   (change.unverifiedEdits?' 已跳过 '+change.unverifiedEdits+' 条编号异常的建议。':'');
  t.wordStatus=(doc.offline?'使用已归档副本。':'')+summary;
  if (next) next.revisionStatus=t.wordStatus;
  notify(t.wordStatus,false);
  return next;
 } catch(error) {
  t.wordStatus=stop.signal.aborted?'已停止本次改稿。':error.message;
  notify(t.wordStatus,false);toast(t.wordStatus);
 } finally {
  wordModelStops.delete(t.id);flowJobs.delete(key);save();
 }
}

function stationApprovalCard(item,t) {
 const location=item.section?'<p class="small">'+esc(item.section+' · 第 '+item.position+' 段')+'</p>':'';
 let content;
 if (item.kind==='paragraph') content='<div class="station-compare"><div><b>原文</b>'+noteBlock(item.before)+
  '</div><div><b>建议</b>'+noteBlock(item.after)+'</div></div>';
 else if (item.kind==='resize') content='<p>'+esc(item.title)+' · '+esc(item.before+' → '+item.after+' cm')+'</p>';
 else content='<div class="station-chart">'+stationChartSVG(item)+'</div>'+noteBlock(item.caption)+
  '<p class="small">来源 '+esc(item.stats.source)+' · '+esc(item.stats.value)+(item.stats.excluded?' · 排除 '+item.stats.excluded+' 行缺失或非数值数据':'')+'</p>'+
  '<details><summary>查看可复算结果</summary><table class="station-statistics"><thead><tr><th>分组</th><th>样本数</th><th>均值</th><th>样本标准差</th></tr></thead><tbody>'+
  item.stats.groups.map(row=>'<tr><td>'+esc(row.label)+'</td><td>'+esc(row.n)+'</td><td>'+esc(row.mean)+
   '</td><td>'+esc(row.sd??'—')+'</td></tr>').join('')+'</tbody></table></details>';
 return '<article class="station-finding"><h3>'+esc(stationIssueKinds[item.category])+'</h3>'+location+content+
  (item.reason?'<p class="small">复核 '+esc(item.reason)+'</p>':'')+
  '<div class="actions">'+btn('确认并另存 Word','stationApprove','primary',item.id,busy(t))+
  btn('跳过','stationReject','btn',item.id,busy(t))+'</div></article>';
}
function stationApprovalPanel(t) {
 const groups=(t?.approvalRuns||[]).map(run=>({run,items:run.items.filter(item=>item.state==='pending')})).filter(group=>group.items.length);
 const count=groups.reduce((sum,group)=>sum+group.items.length,0);
 if (!count) return '';
 return '<section class="box"><div class="sect"><h2>逐条确认 · '+count+' 项</h2></div>'+
  '<p class="small">每项显示原文或图表及复核依据，确认一项会另存一个新版本。</p>'+
  groups.map(({run,items})=>'<p class="small">基于第 '+(t.drafts.findIndex(draft=>draft.id===run.base)+1)+' 版 · '+esc(run.date)+'</p>'+
   items.map(item=>stationApprovalCard(item,t)).join('')).join('')+'</section>';
}
function stationApprovalRecord(t,id) {
 const session=t?.approvalRuns?.find(run=>run.items.some(item=>item.id===id&&item.state==='pending'));
 const item=session?.items.find(row=>row.id===id);
 return {session,item};
}
// Only advance anchors after our own successful, digest-checked Word write.
// A confirmed text edit may also be the insertion point of a pending chart.
// Adding a chart and caption shifts later paragraphs, even if their text repeats.
function advanceStationAnchors(session,approval,doc,out){
 if(approval.kind==='paragraph'){
  const row=out.rows.find(r=>r.id===approval.id);
  if(!row)return;
  for(const item of session.items){
   if(item.state==='pending'&&item.kind==='chart'&&item.afterID===row.id&&item.anchorText===approval.before)
    item.anchorText=wordRowsText([row])[0];
  }
  return;
 }
 if(approval.kind!=='chart')return;
 const anchor=doc.rows.findIndex(row=>row.id===approval.chart.after),delta=out.rows.length-doc.rows.length;
 if(anchor<0||delta<=0)return;
 const positions=new Map(doc.rows.map((row,index)=>[row.id,index]));
 for(const item of session.items){
  if(item.state!=='pending'||item.kind==='resize')continue;
  const textEdit=item.kind==='paragraph',key=textEdit?'paragraph':'afterID';
  const old=item[key],index=positions.get(old),before=textEdit?item.before:item.anchorText;
  if(index===undefined||index<=anchor)continue;
  const next=out.rows[index+delta];
  if(!next||wordRowsText([doc.rows[index]])[0]!==before||wordRowsText([next])[0]!==before)continue;
  if(textEdit)for(const run of item.changes)run.id=next.id+run.id.slice(old.length);
  item[key]=next.id;
  item.position=index+delta+1;
 }
}
async function stationApprove(c,t,id) {
 const {session,item}=stationApprovalRecord(t,id);
 if (!item||busy(t)) return;
 const base=t.drafts.find(draft=>draft.id===session.base);
 if (!base) throw Error('这条建议对应的稿件版本已移除。');
 const key='word'+t.id;
 flowJobs.set(key,'正在验证确认项并另存…');render();
 try {
  const args={file:base.wordFile,link:base.wordLink||''};
  const doc=await askBatch('wordRead',args);
  if (doc.digest!==session.digest) throw Error('稿件已更新，请以当前版本重新生成建议。');
  const change={edits:[]},approval={kind:item.kind};
  if (item.kind==='paragraph') {
   const row=stationConfirmedRow(doc,item.paragraph,item.before);
   approval.id=row.id;approval.before=item.before;
   change.edits=item.changes.map(part=>{
    const id=row.id+part.id.slice(item.paragraph.length);
    if (!row.runs.some(run=>run.id===id&&run.text===part.before)) throw Error('编辑片段已变化，请重新生成建议。');
    return {id,text:part.text};
   });
  } else if (item.kind==='resize') {
   const current=doc.figures.filter(row=>(item.drawingID?row.drawingID===item.drawingID:row.id===item.figure)&&
    row.name===item.title&&row.widthCM===item.before);
   if(current.length!==1)throw Error('原图已变化，请重新生成建议。');
   approval.id=current[0].id;approval.before=item.before;
   change.figures=[{id:approval.id,widthCM:item.after}];
  } else {
   const row=stationConfirmedRow(doc,item.afterID,item.anchorText);
   const png=await figurePNG(stationChartSVG(item));
   approval.before=item.anchorText;approval.chart={...png,after:row.id,caption:item.caption};
  }
  const out=await askBatch('wordApplyApproved',{...args,digest:doc.digest,change,approval});
  if (journalObject(c,t.id)!==t) throw Error('目标已变化。');
  const next=stationNewVersion(t,base,out,null,'确认 '+stationIssueKinds[item.category]+' 修改',doc.rows);
  session.base=next.id;session.digest=out.digest;item.state='applied';item.version=next.id;
  advanceStationAnchors(session,approval,doc,out);
  t.wordStatus='已采用一项建议并另存 Word。';next.revisionStatus=t.wordStatus;
  save(false);
 } finally {flowJobs.delete(key);render();}
}
function stationConfirmItem(c,t,id) {
 const {session,item}=stationApprovalRecord(t,id);
 if (!item||busy(t)) return;
 const summary=item.kind==='paragraph'?noteBlock(item.after):noteBlock(item.title);
 const version=t.drafts.findIndex(draft=>draft.id===session.base)+1;
 actionForm('确认这项'+stationIssueKinds[item.category]+'修改','<p class="small">从第 '+version+' 版另存，应用这一项建议。</p>'+summary,()=>{
  queueMicrotask(()=>stationApprove(c,t,id).catch(error=>toast(error.message)));
 },'确认并另存');
}

async function stationGenerate(c,p,t,feedback,research,query,models) {
 if (busy(t)) return;
 const controller=new AbortController();
 const project={name:p.name,materials:[...p.materials],sourceNotes:p.sourceNotes||''};
 const runner=progress=>stationRunner(models,controller.signal,progress);
 wordModelStops.set(t.id,controller);
 try {
  await writeManuscript(c,t,feedback,null,{research,query,model:models.manuscript,
   prepare:async progress=>{
    const run=runner(progress);
    const data=await stationProcessData(project,run);
    const statistics=stationEvidence(data.results),dataNotes=data.notes;
    const context={journal:stationJournalRules(t),statistics,dataNotes,feedback,
     studyNotes:stationExcerpt(project.sourceNotes,4500),files:project.materials.map(file=>file.name)};
    const plan=await run('logic','stationLogic',context);
    if (!stationExcerpt(plan.plan,4500)) throw Error('逻辑检查模型未生成写作计划。');
    const figurePlan=statistics.length?await run('figure','stationFigure',{
     ...context,plan:stationExcerpt(plan.plan,4500),anchors:[],figures:[],allowResize:false
    }):{};
    return {plan:{plan:stationExcerpt(plan.plan,4500),terms:stationExcerpt(plan.terms,1000),gaps:stationExcerpt(plan.gaps,1200)},
     statistics,dataNotes,figurePlan};
   },
   request:(kind,payload,progress)=>runner(progress)('manuscript',kind,payload),
   reviewDraft:async (draft,out,prep,progress)=>{
    const run=runner(progress),rows=stationDocRows(out);
    const context={statistics:prep.statistics,dataNotes:prep.dataNotes,studyNotes:stationExcerpt(project.sourceNotes,3500)};
    const findings=await stationScan(rows,t,run,'independent',context);
    const images=stationFigureCandidates(prep.figurePlan,prep.statistics,rows,[],false);
    const votes=await stationIndependentReview(run,{...context,journal:stationJournalRules(t),outline:stationOutline(rows)},images);
    const items=images.filter(item=>votes.get(item.id)?.verdict!=='reject').map(item=>({
     ...item,reason:votes.get(item.id)?.reason||'请核对图表及数据来源。'
    }));
    controller.signal.throwIfAborted();
    return {status:'已生成独立筛查报告。'+(items.length?' 有 '+items.length+' 张图待确认。':''),
     store(){
      const date=new Date().toLocaleString();
      const report={...findings,id:uid(),target:t.id,draft:draft.id,digest:out.digest,model:models.independent.model,date};
      (p.screenReports??=[]).push(report);p.activeScreenReport=report.id;
      screeningPicks.set(p.id,draft.id);
      if (items.length) (t.approvalRuns??=[]).push({id:uid(),origin:draft.id,base:draft.id,digest:out.digest,date,items});
     }};
   }
  });
 } finally {
  if (wordModelStops.get(t.id)===controller) wordModelStops.delete(t.id);
  render();
 }
}
