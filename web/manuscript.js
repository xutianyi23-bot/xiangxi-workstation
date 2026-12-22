'use strict';

const compactName=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const paperMarkerNames={bracket:'方括号顺序编码',superscript:'上标顺序编码',parentheses:'圆括号顺序编码',authorYear:'作者与年份',footnote:'页脚注释'};
function newPaperTarget(name){return {id:uid(),name,lang:'英文',count:12,corpus:[],authors:[],drafts:[],status:''}}
function paperTargets(s){
 s.paperTargets||=[];
 if(s.journal&&!s.paperTargets.some(t=>compactName(t.name)===compactName(s.journal)))s.paperTargets.push(newPaperTarget(s.journal));
 return s.paperTargets;
}
function currentTarget(s){const ts=paperTargets(s);return ts.find(t=>t.id===s.currentTarget)||ts[0]}
function selectedAuthors(t){return (t.authors||[]).map(id=>db.authors?.find(a=>a.id===id)).filter(Boolean)}
function paperPanel(s){
 if(native&&(accessOS==='macOS'||!!window.xiangxiWindows)&&typeof wordPanel==='function')return wordPanel(s);
 const targets=paperTargets(s),t=currentTarget(s),draft=t&&(t.drafts.find(d=>d.id===t.activeDraft)||t.drafts.at(-1));
 const tab=s.paperTab==='revise'?'revise':s.paperTab==='corpus'?'corpus':s.paperTab==='experiment'?'experiment':'drafts';
 const importButton=native&&(accessOS==='macOS'||!!window.xiangxiWindows)?btn('导入自己的手稿','paperImport','primary'):'';
 const journal='<div class="sect"><h2>目标期刊</h2>'+btn('添加目标期刊','paperNew','btn')+'</div><div class="actions">'+targets.map(x=>btn(x.name,'paperSelect',x===t?'btn selectedPlan':'btn',x.id)).join('')+'</div>';
 const tabs='<nav class="libraryTabs">'+[['drafts','稿件与改稿'],['corpus','期刊语料'],['experiment','从实验起草'],['revise','审稿意见']].map(([id,label])=>btn(label,'paperTab',tab===id?'btn selectedPlan':'btn',id)).join('')+'</nav>';
 let panel='';
 if(tab==='drafts'){
  const versions=targets.flatMap(owner=>owner.drafts.map((d,i)=>btn((owner.unassigned?'待选期刊':owner.name)+' · 第 '+(i+1)+' 稿 · '+d.title,'paperDraft',d===draft?'btn selectedPlan':'btn',d.id))).join('');
  const old=(s.importedPapers||[]).map(r=>'<div class="line"><b>'+esc(r.title)+'</b>'+btn('打开原件','paperOriginal','btn',r.id)+(importButton?btn('用原稿开始修改','paperImport','btn',r.id):'')+'</div>').join('');
  panel='<section class="box"><div class="sect"><h2>我的稿件</h2>'+importButton+'</div>'+old+(draft&&flowJobs.get('polish'+draft.id)?noteBlock(flowJobs.get('polish'+draft.id)):'')+'<div class="actions">'+versions+'</div>'+
   (draft?'<div class="actions">'+(draft.sourceFile?btn('按期刊语料优化','paperPolish','primary')+(draft.corpusProposal?btn('核对优化稿','paperPolishReview','btn'):'')+btn('修改单个段落','revisePaper','btn')+btn('打开导入原件','draftOriginal','link'):btn('填写修改建议','revisePaper','primary'))+btn('导出 Word','exportPaperWord','btn')+btn('导出网页','exportPaperHTML','link')+'</div>'+renderManuscript(draft)+(draft.feedback?noteBlock(draft.feedback):'')+(draft.sourceFile?'':'<details><summary>核对引用证据</summary>'+evidenceNotes(draft)+'</details>'):'<p>导入自己的手稿，或从本体系的实验记录起草。</p>'+btn('从实验起草','paperTab','btn','experiment'))+'</section>';
 }else if(tab==='revise')panel=reviewPanel(s,t);
 else if(tab==='corpus'){
  if(!t||t.unassigned)panel='<section class="box"><p>选择目标期刊后可下载或补入全文。</p>'+btn('选择期刊','paperNew','primary')+'</section>';
  else panel='<section class="box"><div class="sect"><h2>'+esc(t.name)+'</h2>'+btn('期刊与排版设置','paperSettings','link')+'</div><p>已有 '+t.corpus.filter(r=>r.file).length+' 篇全文 · 目标 '+t.count+' 篇</p><p>有一篇全文即可用于手稿改写。系统学习期刊排版需至少十篇。</p>'+modelSelectors('corpus')+'<div class="actions">'+btn('获取全文并学习期刊','paperLearn','primary')+btn('补入已有全文','paperAttach','btn')+btn('查找投稿须知','paperGuide','btn')+'</div><p role="status">'+esc(flowJobs.get('guide'+t.id)||flowJobs.get(t.id)||t.status)+'</p>'+t.corpus.map((r,i)=>'<p>'+esc(citationLine(r,i))+' '+btn('打开全文','paperCorpusOpen','link',r.id)+'</p>').join('')+(t.guide?'<details><summary>投稿须知</summary>'+noteBlock(t.guide)+noteBlock([t.guideSource,t.guideDate].filter(Boolean).join(' · '))+'</details>':'')+(t.profile?'<details><summary>已学习的期刊格式</summary>'+noteBlock(t.profile.guide)+'</details>':'')+'</section>';
 }else{
  const evidence=measurementGroups(s).flatMap((b,i)=>b.results.map(r=>'<p><b>'+esc(b===s.sharedMeasurements?'体系级检测':batchNumber(b,i))+' · '+esc(r.method)+'</b> '+esc(r.text||r.sourceName)+'</p>'));
  panel='<section class="box"><div class="sect"><h2>署名与作者</h2>'+btn('添加作者','paperAuthor','btn')+'</div>'+(db.authors||[]).map(a=>'<div class="line"><b>'+esc(a.name)+'</b><span>'+esc(a.affiliation)+'</span>'+btn('编辑','paperAuthor','link',a.id)+'</div>').join('')+'</section><section class="box"><h2>从实验记录起草</h2>'+(t&&!t.unassigned?modelSelectors('manuscript')+'<p>'+esc(selectedAuthors(t).map(a=>a.name).join('、')||'尚未选择作者')+'</p>'+btn('选择作者与顺序','paperByline','btn')+btn('检索依据并生成论文','paperWrite','primary'):btn('先选择目标期刊','paperNew','btn'))+'<details><summary>本体系的实验依据</summary>'+evidence.join('')+'</details></section>';
 }
 return journal+tabs+panel;
}

function targetForm(s,t,identity,learn=false){
 if((accessOS==='macOS'||!!window.xiangxiWindows)&&native&&!identity){
  if(!t?.publisher||!publishers().some(p=>p.id===t.publisher))return journalPicker(s,t,choice=>targetForm(s,t,choice,learn));
  identity={name:t.name,publisher:t.publisher,issns:t.issns||[]};
 }

 if(!t&&identity)t=paperTargets(s).find(target=>!target.unassigned&&compactName(target.name)===compactName(identity.name));
 const minimum=native&&(accessOS==='macOS'||!!window.xiangxiWindows)?1:10;
 const c=scope(),markers=Object.entries(paperMarkerNames).map(([k,v])=>option(k,v,t?.marker===k)).join('');
 form(t?'期刊与排版设置':'添加目标期刊',field('name','期刊全称或 ISSN',identity?.name||t?.name,'text',true)+(identity?'<p>'+esc(publishers().find(p=>p.id===identity.publisher)?.name)+'</p><button type="button" class="btn" id="chooseJournalAgain">重新选择论文提供商和期刊</button>':'')+
 `<label>稿件语言<select name="lang">${['英文','中文'].map(x=>option(x,x,x===(t?.lang||'英文'))).join('')}</select></label>`+
 field('count','目标语料篇数（'+minimum+'–15）',t?.count||12,'number',true)+longField('guide','补充投稿要求（选填）',t?.guide)+
 field('style','期刊 CSL 引文样式标识（选填）',t?.style)+`<label>正文引文及注脚<select name="marker">${option('','从期刊样本学习',!t?.marker)}${markers}</select></label>`,d=>{
  const count=Number(d.count);if(!Number.isInteger(count)||count<minimum||count>15)throw Error('语料篇数须为 '+minimum+' 至 15。');
  if(paperTargets(s).some(x=>x!==t&&compactName(x.name)===compactName(d.name)))throw Error('该期刊已经存在。');
  if(t&&!identity&&t.name!==d.name)throw Error('改投其他期刊请使用「添加目标期刊」，原稿可保留。');
  if(d.style&&!/^[a-z0-9][a-z0-9-]*$/.test(d.style))throw Error('请填写 CSL 文件名中的样式标识。');
  const target=t||newPaperTarget(d.name);if(t&&s.journal===t.name)s.journal=d.name;if(t?.unassigned)for(const draft of t.drafts)draft.journal=d.name;Object.assign(target,{...d,...identity,count,unassigned:false});if(!t)s.paperTargets.push(target);
  s.currentTarget=target.id;if(!s.journal)s.journal=d.name;
  if(learn&&native&&db.aiChoices.corpus?.model)queueMicrotask(()=>learnJournal(c,target.id));
 },f=>{if(identity)f.querySelector('#chooseJournalAgain').onclick=()=>journalPicker(s,t,choice=>targetForm(s,t,choice,learn));if(t||identity)f.elements.name.readOnly=true;f.elements.count.min=minimum;f.elements.count.max=15});
}
function authorForm(id,target){
 const a=db.authors?.find(x=>x.id===id);
 form(a?'编辑作者':'添加常用作者',field('name','署名',a?.name,'text',true)+field('english','英文署名（选填）',a?.english)+field('affiliation','工作单位',a?.affiliation,'text',true)+field('affiliationEN','英文单位（选填）',a?.affiliationEN)+field('email','邮箱',a?.email,'email'),d=>{
  if(!d.name||!d.affiliation)throw Error('请填写署名和单位。');
  if(a)Object.assign(a,d);else {const item={...d,id:uid()};(db.authors||=[]).push(item);if(target)target.authors.push(item.id)}
 });
}
function bylineForm(t){
 const list=db.authors||[];if(!list.length)return authorForm('');
 const choices=list.map(a=>`<div class="authorChoice"><label class="tick"><input type="checkbox" name="pick_${esc(a.id)}" ${t.authors.includes(a.id)?'checked':''}>${esc(a.name)}</label>${field('order_'+a.id,'顺序',t.authors.includes(a.id)?t.authors.indexOf(a.id)+1:'','number')}</div>`).join('');
 form('选择本稿作者',choices+'<label>通讯作者<select name="corresponding">'+option('','未指定',!t.corresponding)+list.map(a=>option(a.id,a.name,a.id===t.corresponding)).join('')+'</select></label>',d=>{
  const ids=list.filter(a=>d['pick_'+a.id]).sort((a,b)=>(Number(d['order_'+a.id])||999)-(Number(d['order_'+b.id])||999)).map(a=>a.id);
  if(d.corresponding&&!ids.includes(d.corresponding))throw Error('请将通讯作者勾选到署名列表。');
  t.authors=ids;t.corresponding=d.corresponding;
 });
}
function journalObject(c,id){return locate(c)?.paperTargets?.find(t=>t.id===id)}
function corpusKey(r){return (r.doi||r.pmc||r.articleURL||compactName(r.title)).toLowerCase()}
function sameJournal(t,r){return [r.verifiedJournal,r.journal,...(r.issn||'').split(',')].some(v=>v&&(compactName(v)===compactName(t.name)||t.issns?.includes(v.trim())))}
function eligiblePaper(r){
 const title=(r.title||'').trim();
 return !!title && r.notice!=='yes' && !/^(?:(?:author |publisher |editorial )?(?:correction|erratum|corrigendum|retraction|withdrawal|expression of concern)(?: (?:notice|note|statement))?\s*(?:[:：–—-]|(?:of|to|for)\b)|(?:retracted|withdrawn)\s*[:：]|(?:撤稿(?:通知|声明)?|勘误|更正(?:启事|通知|声明)?)\s*[:：])/i.test(title);
}
function corpusAdd(t,r){
 if(!r.file||!eligiblePaper(r)||t.corpus.filter(x=>x.file).length>=t.count)return false;
 const existing=t.corpus.find(x=>corpusKey(x)===corpusKey(r)||samePaper(x,r));
 if(existing){if(existing.file)return false;Object.assign(existing,r);return true}
 t.corpus.push({...r,id:uid()});return true;
}
function sampleText(pages,limit=9000){
 const body=pages.join('\n').trim();if(body.length<=limit)return body;
 const out=[];const part=Math.floor(limit/5);
 for(let i=0;i<5;i++){const start=Math.floor((body.length-part)*i/4);out.push(body.slice(start,start+part))}
 return out.join('\n[…]\n');
}
function profileFrom(out,n){
 if(!Array.isArray(out.sections)||!out.sections.length||!(out.marker in paperMarkerNames))throw Error('未能识别期刊的结构或引文格式。');
 let template=requireText(out.referenceTemplate,'参考文献格式');
 if(!template.includes('{title}')&&!template.includes('{journal}'))throw Error('参考文献格式缺少题名或期刊字段。');
 const literal=template.replace(/\{(?:authors|title|journal|year|volume|issue|pages|doi)\}/g,'').replace(/https?:\/\/(?:dx\.)?doi\.org\/|\b(?:doi|vol|no|pp|p|iss|art)\b|\[J(?:\/OL)?\]|[卷期页第]/gi,'');
 const uncertain=/[\p{L}\p{N}{}]/u.test(literal);
 if(uncertain)template=[...new Set(template.match(/\{(?:authors|title|journal|year|volume|issue|pages|doi)\}/g))].join('. ')+'.';
 return {guide:requireText(out.guide,'期刊写作要求')+(uncertain?'\n参考文献字段顺序已提取，细节标点请核对投稿须知。':''),sections:out.sections.map(s=>requireText(s,'章节名')),marker:out.marker,
  template,bibliographyNumber:['bracket','dot','parentheses','none'].includes(out.bibliographyNumber)?out.bibliographyNumber:null,
  bibliographyOrder:out.bibliographyOrder==='alphabetical'?'alphabetical':out.bibliographyOrder==='appearance'?'appearance':null,
  figureStyle:{color:/^#[a-f0-9]{6}$/i.test(out.figureStyle?.color)?out.figureStyle.color:'#1d6e57',font:out.figureStyle?.font==='serif'?'serif':'sans-serif',width:Math.min(3,Math.max(1,Number(out.figureStyle?.width)||1.6))},font:out.font==='sans'?'sans':'serif',columns:out.columns===2?2:1,n};
}
async function studyCorpus(c,t,progress,shouldContinue=()=>true){
 const papers=t.corpus.filter(r=>r.file);if(!papers.length)throw Error('请先下载或补入至少一篇同刊全文。');
 const ai=selectedAI('corpus'),profiles=[];
 for(const [i,r] of papers.entries()){
  if(!shouldContinue())throw Error('已停止提取期刊格式。');
  progress('学习第 '+(i+1)+' / '+papers.length+' 篇 · '+r.title);
  if(!r.sampleProfile){
   let pages;try{pages=await askBatch('readAttachment',{file:r.file})}catch(e){continue}
   const sample=sampleText(pages);if(sample.trim().length<200)continue;
   let image='';if(r.file.toLowerCase().endsWith('.pdf')){try{image=await askBatch('journalFigure',{file:r.file})}catch{}}
   let profile;
   if(image){try{profile=await flowAI('journalStyle',{...ai,image},{journal:t.name,title:r.title,sample,visualEvidence:'样本原始页面'})}catch{}}
   r.sampleProfile=profileFrom(profile||await flowAI('journalStyle',ai,{journal:t.name,title:r.title,sample,visualEvidence:'只有文字及图注，标明视觉细节未知'}),1);
   r.evidence=sampleText(pages,3500);save(false);
  }profiles.push(r.sampleProfile);
 }
 if(!profiles.length)throw Error('已保存的全文均未能读取有效正文，请补入有文本层的全文。');
 const skipped=papers.length-profiles.length,report='已学习 '+profiles.length+' 篇同刊全文。'+(skipped?'另有 '+skipped+' 篇正文不可读。':'');
 const signature=JSON.stringify([papers.filter(r=>r.sampleProfile).map(r=>r.file),t.guide||'',ai.provider,ai.model]);
 if(t.profile&&t.profileSignature===signature){t.status=report;return}
 if(!shouldContinue())throw Error('已停止提取期刊格式。');
 const style=await flowAI('journalStyle',ai,{journal:t.name,samples:profiles,authorGuidelines:t.guide});
 if(!shouldContinue())throw Error('已停止提取期刊格式。');
 if(journalObject(c,t.id)!==t)throw Error('目标期刊已变化。');
 t.profile=profileFrom(style,profiles.length);t.profileSignature=signature;t.status=report;
}
async function institutionCorpus(c,t,catalog,progress){
 if(!native||activeDownload||paperJob)return;
 const s=locate(c);
 const provider=t.publisher?publishers().find(p=>p.id===t.publisher):matchPublisher(publishers(),{journal:t.name},s.paperPreference)||
  (/[^\x00-\x7F]/.test(t.name)?publishers().find(p=>p.id==='cnki'):null);
 if(!provider||!sessionPlatform(provider))return;
 const url=provider.search.replace('{query}',encodeURIComponent(t.name));
 progress('在已配置的 '+provider.name+' 会话中查找同刊全文…');
 const job={c,corpusOnly:true};const response=await batchPaper(job,provider,null,url);
 if(response.limited||response.paused)return response.message||'提供商要求稍后重试或核验登录';
 if(!response.rowsJSON)return response.message||'提供商未返回可用的期刊目录';
 for(const row of JSON.parse(response.rowsJSON)){
  if(t.corpus.length>=t.count||journalObject(c,t.id)!==t||paperJob||activeDownload)break;
  const verified=catalog.find(r=>samePaper(r,row))||(sameJournal(t,row)?row:null);
  if(!verified||!eligiblePaper(verified)||t.corpus.some(x=>samePaper(x,verified)))continue;
  progress('获取同刊全文 · '+row.title);
  const out=await batchPaper(job,provider,{...row,...verified,articleURL:row.articleURL},null,provider.id==='cnki'?url:undefined);
  if(out.file){corpusAdd(t,{...verified,articleURL:row.articleURL,file:out.file});save(false)}
  if(out.limited||out.paused)return out.message||'提供商要求稍后重试或核验登录';
 }
}
async function collectJournal(c,t,progress,shouldContinue=()=>true){
 const count=()=>t.corpus.filter(r=>r.file).length,provider=t.publisher&&publishers().find(p=>p.id===t.publisher);
 if(t.publisher&&!provider)throw Error('所选论文提供商已移除，请重新选择。');
 const live=()=>shouldContinue()&&journalObject(c,t.id)===t,mac=native&&(accessOS==='macOS'||!!window.xiangxiWindows),visited=new Set(),issues=new Set(),limited=new Set(),sessionCandidates=[];
 let unavailable=0,duplicate=0,closed=false;
 const key=JSON.stringify([t.name,t.issns,t.publisher]);
 let cursor=t.catalogKey===key?t.catalogCursor:null;
 const startCount=count();
 for(let page=0;page<5&&count()<t.count&&live();page++){
  progress('按期刊查找全文 · 已有 '+count()+' / '+t.count+' 篇');
  let block;
  try{block=mac?await askBatch('journalCatalogPage',{query:t.name,issns:t.issns||[],cursor}):{rows:await askBatch('journalCatalog',{query:t.name,issns:t.issns||[],topic:''})}}
  catch(e){issues.add(e.message);break}
  if(!live())return '';
  for(const issue of block.issues||[])issues.add(issue);
  for(const r of block.rows||[]){
   if(!live()||count()>=t.count)break;
   if(!r.verifiedJournal||!sameJournal(t,r)||!eligiblePaper(r))continue;
   if(t.corpus.some(x=>x.file&&samePaper(x,r))){duplicate++;continue}
   // The same DOI can have two different full-text routes in the two catalogs.
   const route=JSON.stringify([corpusKey(r),r.pmc||'',r.pdfURL||'']);if(visited.has(route))continue;visited.add(route);
   const known=references(locate(c)).find(x=>x.file&&samePaper(x,r));
   let out=known;
   if(!out){
    const publicPDF=!provider||!provider.network||provider.network==='local';
    const host=r.pmc?'Europe PMC':(r.pdfURL||'').split('/')[2];
    if(!limited.has(host)&&(r.pmc||(publicPDF&&r.pdfURL))){
     progress('下载同刊全文 '+(count()+1)+' / '+t.count+' · '+r.title);
     try{out=await askBatch('journalFullText',{pmc:r.pmc||'',pdf:publicPDF?r.pdfURL||'':''})}catch(e){unavailable++;if(/429/.test(e.message)){limited.add(host);issues.add(host+' 暂时限流')}}
    }
    if(!out?.file)sessionCandidates.push(r);
   }
   if(live()&&out?.file&&corpusAdd(t,{...r,file:out.file}))save(false);
  }
  if(!live())return '';
  // A partially consumed page is cheap to revisit because archived DOIs are skipped.
  if(count()>=t.count)break;
  const next=block.next&&Object.keys(block.next).length?block.next:null;
  t.catalogKey=key;t.catalogCursor=next;save(false);
  if(!next){closed=true;break}
  if(JSON.stringify(cursor)===JSON.stringify(next)){issues.add('目录暂未返回下一页');break}cursor=next;
 }
 if(live()&&count()<t.count&&provider?.id!=='open-index'){
  try{
   if(!provider||sessionPlatform(provider)){
    const why=await institutionCorpus(c,t,sessionCandidates,progress);if(why)issues.add(why);
   }else{
    for(const r of sessionCandidates){
     if(!live()||count()>=t.count||activeDownload||paperJob)break;
     if(t.corpus.some(x=>x.file&&samePaper(x,r)))continue;
     const out=await batchPaper({c,corpusOnly:true},provider,r,null);
     if(out.limited||out.paused){issues.add(out.message||'提供商要求稍后重试');break}
     if(live()&&out.file&&corpusAdd(t,{...r,file:out.file}))save(false);
    }
   }
  }catch(e){issues.add(e.message)}
 }
 const n=count();
 if(n>=t.count)return '已备齐 '+n+' / '+t.count+' 篇同刊全文。';
 const details=[...issues,unavailable?'有 '+unavailable+' 个全文链接未能下载':'',duplicate?'已跳过重复条目':'',closed?'本次目录已查完':'可继续查找后续候选'].filter(Boolean);
 return '已保存 '+n+' / '+t.count+' 篇，本次新增 '+(n-startCount)+' 篇。'+details.join('，')+'。';
}
async function learnJournal(c,id,action='both'){
 const t=journalObject(c,id);if(!t)return;
 await flowJob(id,async progress=>{
  let summary='';
  try{
   if(action!=='study'&&t.corpus.filter(r=>r.file).length<t.count)summary=await collectJournal(c,t,progress);
   if(journalObject(c,id)!==t)return;
   if(action!=='download'&&t.corpus.some(r=>r.file))await studyCorpus(c,t,progress);
   t.status=[summary,action==='download'?'':t.status].filter(Boolean).join(' ')||'请先准备同刊全文。';
  }catch(e){t.status=[summary,e.message].filter(Boolean).join(' ');toast(e.message)}finally{save()}
 });
}
async function verifiedLocal(r){
 let match;
 if(r.doi)match=await askBatch('verifyPaper',{query:r.doi});
 else match=(await askBatch('paperEvidence',{query:r.title})).find(v=>compactName(v.title)===compactName(r.title));
 if(match&&!eligiblePaper(match))throw Error('撤稿、更正及类似通知不能作为研究论文语料或论据。');
 if(!match||compactName(match.title)!==compactName(r.title))throw Error('题名与公开题录无法匹配，请核对文献名称或 DOI。');
 return match;
}
function attachCorpus(s,t){
 const c=scope(),refs=references(s).filter(r=>r.file&&!t.corpus.some(x=>samePaper(x,r)));
 if(!refs.length)return toast('请先在文献区导入同刊全文，并填写正式题名或 DOI。');
 form('补入本体系的期刊全文',refs.map(r=>`<label class="tick"><input type="checkbox" name="ref_${esc(r.id)}">${esc(r.title)}</label>`).join(''),d=>{
  const selected=refs.filter(r=>d['ref_'+r.id]);if(!selected.length)throw Error('请选择全文。');
  if(flowJobs.has(t.id))throw Error('请等待当前期刊任务结束。');
  queueMicrotask(()=>flowJob(t.id,async progress=>{
   const issues=[];
   for(const r of selected){
    if(t.corpus.length>=t.count)break;
    try{progress('核对期刊及题名 · '+r.title);const v=await verifiedLocal(r);if(!sameJournal(t,v))throw Error('期刊不匹配');corpusAdd(t,{...v,file:r.file});save(false)}
    catch(e){issues.push(r.title+' · '+e.message)}
   }
   t.status=issues.join('\n');save();
   if(t.corpus.some(r=>r.file)){await studyCorpus(c,t,progress);save()}
  }));
 });
}
function writingMeasurements(s,b,p){
 const current=b.report&&b.report.stamp===reportStamp(s,b,p)?b.report:null;
 return {results:b.results.filter(r=>!r.pendingReview).map(r=>({kind:r.kind,source:r.sourceName,method:r.method,text:r.text||r.excerpt,remark:r.remark,statistics:r.series?.stats,units:r.series?[r.series.xLabel,r.series.yLabel]:null})),report:current?.body||'',reportRemark:current?.remark||''};
}
function writingResearch(c){
 const p=db.projects.find(x=>x.id===c.project),s=locate(c);
 return {project:p.name,background:p.researchBackground||'',centralQuestion:p.goal,system:s.name,systemGoal:s.researchQuestion||s.goal,
  meetings:meetingContext([...(s.meetings||[]),...(s.designMeetings||[])]),ideas:meetingContext([...(s.ideas||[]),...(s.designIdeas||[])]),
  designs:designs(s).map(d=>({...planValue(d),submitted:!!d.submitted})),relationships:s.relations||[],
  approvedAdvice:db.tasks.filter(t=>t.meetingId&&t.project===c.project&&t.system===c.system).map(t=>({stage:t.stage,target:t.target,detail:t.detail})),
  sharedMeasurements:s.sharedMeasurements?.results.length?writingMeasurements(s,s.sharedMeasurements,p):undefined,
  experiments:batches(s).map(b=>({id:b.id,designId:b.designId,title:b.title,status:batchState(s,b,p),question:b.question,purpose:b.purpose,category:b.category,experimentLog:b.log||[],materials:b.materials,procedure:b.procedure,note:b.note,
   ...writingMeasurements(s,b,p)}))};
}
async function findEvidence(s,t,research,ai,progress,publicQuery=''){
 const pool=[],seen=new Set();
 function add(r,evidence){
  if(!eligiblePaper(r)||!(r.doi||r.pmc||r.articleURL)||!evidence?.trim())return;
  const key=corpusKey(r);if(seen.has(key))return;
  seen.add(key);pool.push({id:'R'+(pool.length+1),title:r.title,authors:r.authors,journal:r.journal,year:r.year,volume:r.volume,issue:r.issue,pages:r.pages,doi:r.doi,pmc:r.pmc,articleURL:r.articleURL,evidence:evidence.slice(0,3800)});
 }
 for(const r of references(s)){
  if(!r.note&&!r.file)continue;
  try{const v=await verifiedLocal(r);add(v,v.note||(r.file?sampleText(await askBatch('readAttachment',{file:r.file}),3600):''))}catch{continue}
 }
 progress('按研究问题检索可核对的文献依据…');
 const lookup=publicQuery?{queries:[publicQuery]}:await flowAI('paperQuery',ai,{field:research.system,goal:research.systemGoal,background:research.background,topics:research.experiments.map(b=>b.purpose).filter(Boolean)});
 if(!Array.isArray(lookup.queries)||!lookup.queries.some(q=>typeof q==='string'&&q.trim()))throw Error('未生成可用的文献检索词。');
 let failure='';
 for(const query of lookup.queries.filter(x=>typeof x==='string'&&x.trim()).slice(0,3)){
  try{const rows=await askBatch('paperEvidence',{query});for(const r of rows)add(r,r.note)}catch(e){failure=e.message}
 }
 if(!publicQuery)for(const r of t.corpus)add(r,r.note||r.evidence);
 if(!pool.length)throw Error(failure||'尚无可核验且带摘要或全文的参考文献。');
 return pool;
}
function verifyParagraphs(raw,sources){
 if(!Array.isArray(raw)||!raw.length)throw Error('模型缺少章节正文。');
 return raw.map(paragraph=>{
  if(!Array.isArray(paragraph)||!paragraph.length)throw Error('段落结构无效。');
  return paragraph.map(segment=>{
   const text=requireText(segment.text,'正文');
   if(/\[\s*(?:R?\d+[\s,，–-]*)+\]|\b10\.\d{4,9}\/\S+/i.test(text))throw Error('正文包含未绑定的引文编号或 DOI。');
   if(!Array.isArray(segment.refs))throw Error('缺少引文映射。');
   const refs=segment.refs.map(ref=>{
    const source=sources.find(r=>r.id===ref.id),quote=requireText(ref.quote,'引用依据');
    if(!source||quote.length<8||!source.evidence.replace(/\s+/g,' ').includes(quote.replace(/\s+/g,' ')))throw Error('引文未能对应真实资料中的原句。');
    return {id:source.id,quote};
   });return {text,refs};
  });
 });
}
function fallbackEntry(s,template){
 const fields={...s,doi:s.doi||''};
 if(!fields.doi)template=template.replace(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)?\{doi\}/ig,'');
 return template.replace(/\{(authors|title|journal|year|volume|issue|pages|doi)\}/g,(_,k)=>fields[k]||'')
  .replace(/\(\s*\)|\[\s*\]/g,'').replace(/\s+([,.:])/g,'$1').replace(/[,.:](?:\s*[,.:])+(?=\s|$)/g,m=>m.endsWith('.')?'.':m[0])
  .replace(/^[\s.,:]+|[\s,:]+$/g,'').trim();
}
function journalSettings(t){
 return JSON.stringify([t.lang,t.guide,t.style,t.marker,t.profile,t.corresponding,selectedAuthors(t)]);
}
async function writeManuscript(c,t,feedback="",previous=null,standalone=null){
 const s=locate(c),ai=standalone?.model||selectedAI('manuscript'),authors=selectedAuthors(t).map(a=>({...a,corresponding:t.corresponding===a.id}));
 const word=!!native&&(accessOS==='macOS'||!!window.xiangxiWindows),profile=t.profile||t.corpus.find(r=>r.sampleProfile)?.sampleProfile||{marker:'bracket',template:'{authors}. {title}. {journal} {year}. {doi}',columns:1,font:'serif'};
 if(!word&&!authors.length)throw Error('请先选择本稿作者。');
 if(word?!t.corpus.some(r=>r.file):!t.profile||t.profile.n<10)throw Error('请先准备目标期刊全文语料。');
 if(word&&!standalone&&!authors.length)authors.push({name:'Author1'},{name:'Author2'});
 const settings=journalSettings(t),research=standalone?.research||writingResearch(c);
 if(!standalone&&!research.experiments.some(b=>b.results.length)&&!research.sharedMeasurements?.results.length)throw Error('请先添加单锅或体系的检测结果。');
 await flowJob(word?'word'+t.id:t.id,async progress=>{
  try{
   const preparation=await standalone?.prepare?.(progress);
   const request=(kind,payload)=>standalone?.request
    ?standalone.request(kind,payload,progress):flowAI(kind,ai,payload);
   let sources=[],sourceError='';
   if(!standalone||standalone.query){
    try{sources=await findEvidence(s,t,research,ai,progress,standalone?.query)}
    catch(e){if(!standalone)throw e;sourceError=e.message}
   }
   const journal={name:t.name,lang:t.lang,guidelines:t.guide,profile,corpus:word?await wordJournal(t,progress):undefined};
   if(preparation){journal.revisionPlan=preparation.plan;journal.verifiedResults=preparation.statistics}
   const context={journal,research,feedback,previous:previous?{title:previous.title,abstract:previous.abstract,sections:previous.sections}:null},sourceBudget=Math.max(450,Math.min(1700,Math.floor(31000/sources.length)));
   const shortSources=sources.map(r=>({id:r.id,title:r.title,evidence:r.evidence.slice(0,sourceBudget)}));
   let whole;
   if(word){
    progress('依据实验、文献和样刊撰写全文…');
    try{
     whole=standalone?.request?await request('paperWhole',{...context,sources:shortSources}):
      await wordModel('paperWhole',ai,{...context,sources:shortSources},t.id,progress)
    }catch(e){if(!wordLimit(e))throw e}
   }
   if(!whole)progress('正在规划全文结构…');
   const outline=whole||await request('paperOutline',context);
   const title=requireText(outline.title,'论文标题'),abstract=requireText(outline.abstract,'摘要');
   if(!Array.isArray(outline.sections)||outline.sections.length<2||outline.sections.length>16)throw Error('缺少有效的期刊章节安排。');
   const sections=[];
   for(const raw of outline.sections){
    if(whole){sections.push({heading:requireText(raw.heading,'章节名'),paragraphs:verifyParagraphs(raw.paragraphs,shortSources)});continue}
    const heading=raw;
    requireText(heading,'章节名');progress('撰写并核验 · '+heading);let paragraphs,problem='';
    for(let attempt=0;attempt<2;attempt++){
     const block=await request('paperSection',{...context,outline,heading,sources:shortSources,preceding:sections.map(x=>({heading:x.heading,ending:x.paragraphs.at(-1)?.map(v=>v.text).join(' ').slice(-700)})),correction:problem});
     try{paragraphs=verifyParagraphs(block.paragraphs,shortSources);break}catch(e){problem=e.message}
    }
    if(!paragraphs)throw Error(heading+' · '+problem);
    sections.push({heading,paragraphs});
   }
   const used=[...new Set(sections.flatMap(s=>s.paragraphs.flatMap(p=>p.flatMap(v=>v.refs.map(r=>r.id)))))];
   if(!standalone&&!used.length)throw Error('稿件未实际引用任何已核验文献，请重新生成。');
   const refs=[];
   for(const id of used){
    const r=sources.find(r=>r.id===id);let entry='';
    if(t.style&&r.doi)entry=await askBatch('formatDOI',{query:r.doi,style:t.style,lang:t.lang});
    refs.push({...r,entry:entry?entry.replace(/^\s*(?:\[1\]|1[.)])\s*/,''):fallbackEntry(r,profile.template)});
   }
   if(journalObject(c,t.id)!==t||settings!==journalSettings(t)||(!standalone&&JSON.stringify(writingResearch(c))!==JSON.stringify(research)))throw Error('期刊设置、署名或研究资料已变化，请按最新资料生成。');
   const draft={id:uid(),date:localDay(),journal:t.name,lang:t.lang,feedback,authors,title,abstract,keywords:Array.isArray(outline.keywords)?outline.keywords.filter(v=>typeof v==='string'):[],sections,refs,marker:t.marker||profile.marker,columns:whole?.layout?.columns===2?2:profile.columns,font:profile.font,layout:whole?.layout||{},model:ai.model,
    bibliographyNumber:profile.bibliographyNumber,bibliographyOrder:profile.bibliographyOrder,
    figures:standalone?[]:measurementGroups(s).flatMap(b=>b.results.filter(r=>(r.series||r.preview)&&!r.pendingReview).map(r=>({title:b.title+' · '+r.method,svg:spectrumFigure(r,profile.figureStyle)})))};
   if(draft.bibliographyOrder==='alphabetical'||(!draft.bibliographyOrder&&draft.marker==='authorYear')){
    refs.sort((a,b)=>[a.authors,a.year,a.title].join(' ').localeCompare([b.authors,b.year,b.title].join(' '),t.lang==='中文'?'zh':'en'));
   }
   if(word){
    const out=await askBatch('wordCreate',{document:await manuscriptDocument(draft)});
    if(journalObject(c,t.id)!==t)throw Error('目标期刊已变化。');
    const review=await standalone?.reviewDraft?.(draft,out,preparation,progress);
    if(journalObject(c,t.id)!==t)throw Error('目标期刊已变化。');
    draft.wordFile=out.file;t.wordMode='draft';
    review?.store();
    t.wordStatus='已生成 Word 稿。'+(review?.status||'')+(standalone&&!refs.length?'参考文献待作者补充。':'')+(sourceError?'文献检索：'+sourceError:'');
    if(standalone){draft.revisionStatus=t.wordStatus;draft.sourceKind='data'}
   }
   t.drafts.push(draft);t.activeDraft=draft.id;s.paperTab='drafts';t.status='稿件已保存 · '+localDay();save();if(word&&!standalone?.reviewDraft)wordAction('wordPreview',c,t,draft);
  }catch(e){t.status=e.message;if(word)t.wordStatus=e.message;save();throw e}
 });
}
function refAuthorYear(r){
 const first=(r.authors||'').split(/,|，|;/)[0].trim(),name=/[\u3400-\u9fff]/.test(first)?first:first.split(/\s+/)[0];
 return [name||r.title,r.year].filter(Boolean).join(', ');
}
function citeRun(d,ids){
 const refs=ids.map(id=>d.refs.find(r=>r.id===id)).filter(Boolean),numbers=refs.map(r=>d.refs.indexOf(r)+1).join(', ');
 if(d.marker==='authorYear')return ' ('+refs.map(refAuthorYear).join('; ')+')';
 if(d.marker==='parentheses')return '('+numbers+')';if(d.marker==='superscript')return numbers;return '['+numbers+']';
}
function numberedEntry(d,r,i){
 const style=d.bibliographyNumber||({parentheses:'parentheses',superscript:'dot',authorYear:'none',footnote:'none'}[d.marker]||'bracket');
 const n=i+1,prefix=style==='none'?'':style==='dot'?n+'. ':style==='parentheses'?'('+n+') ':'['+n+'] ';
 return prefix+r.entry;
}
function formattedAuthors(d){return d.authors.map(a=>({name:d.lang==='英文'?a.english||a.name:a.name,affiliation:d.lang==='英文'?a.affiliationEN||a.affiliation:a.affiliation,email:a.email,corresponding:a.corresponding}))}
function renderManuscript(d){
 let foot=0;const notes=[];
 const sections=d.sections.map(s=>'<section><h3>'+esc(s.heading)+'</h3>'+s.paragraphs.map(p=>'<p>'+p.map(v=>{
  const ids=[...new Set(v.refs.map(r=>r.id))];let marker='';
  if(ids.length){
   if(d.marker==='footnote'){notes.push(ids.map(id=>d.refs.find(r=>r.id===id).entry).join('；'));marker='<sup><a href="#note-'+(++foot)+'">'+foot+'</a></sup>'}
   else{const m=esc(citeRun(d,ids));marker=d.marker==='superscript'?'<sup>'+m+'</sup>':m}
  }return esc(v.text)+marker;
 }).join(d.lang==='英文'?' ':'')+'</p>').join('')+'</section>').join('');
 if(d.sourceFile)return '<article class="manuscript"><h2>'+esc(d.title)+'</h2>'+sections+'</article>';
 const en=d.lang==='英文',authors=formattedAuthors(d);
 return `<article class="manuscript ${d.font==='sans'?'sans':''}"><h2>${esc(d.title)}</h2><p>${esc(authors.map(a=>a.name+(a.corresponding?' *':'')).join(', '))}</p><p class="affiliations">${authors.map(a=>esc([a.name,a.affiliation,a.email].filter(Boolean).join(' · '))).join('<br>')}</p><h3>${en?'Abstract':'摘要'}</h3>${noteBlock(d.abstract)}<p>${esc(d.keywords.join(en?', ':'；'))}</p><div class="journalBody cols${d.columns}">${sections}</div>${d.figures.map((f,i)=>'<div><b>'+(en?'Figure ':'图 ')+(i+1)+' · '+esc(f.title)+'</b>'+f.svg+'</div>').join('')}
 ${notes.length?'<h3>'+(en?'Notes':'注释')+'</h3>'+notes.map((n,i)=>'<p id="note-'+(i+1)+'"><sup>'+(i+1)+'</sup> '+esc(n)+'</p>').join(''):''}
 <h3>${en?'References':'参考文献'}</h3>${d.refs.map((r,i)=>'<p>'+esc(numberedEntry(d,r,i))+'</p>').join('')}</article>`;
}
function evidenceNotes(d){
 return d.sections.map(s=>s.paragraphs.flatMap(p=>p.flatMap(v=>v.refs.map(ref=>{
  const r=d.refs.find(x=>x.id===ref.id);
  return `<p><b>${esc(s.heading)} · ${esc(r.title)}</b><br>${esc(v.text)}<br>“${esc(ref.quote)}”<br>${esc(r.doi||r.pmc||r.articleURL)}</p>`;
 }))).join('')).join('');
}
const articleStyles='body{max-width:880px;margin:3em auto;font:12pt Georgia,"Songti SC",serif;line-height:1.55;color:#19231e}h2{font-size:1.65em}h3{break-after:avoid}.deskNote{white-space:pre-line}.spectrum{break-inside:avoid}svg{max-width:100%;width:580px}.sans{font-family:Arial,"PingFang SC",sans-serif}.cols2{column-count:2;column-gap:2em}.affiliations,figcaption{font-size:10pt}@media(max-width:650px){.cols2{column-count:1}}';
function exportArticle(name,body){
 if(!native)return toast('请在 Mac App 中导出。');
 send('exportResearch',{format:'html',name,html:'<!doctype html><html><head><meta charset="utf-8"><title>'+esc(name)+'</title><style>'+articleStyles+'</style></head><body>'+body+'</body></html>'});
}
function manuscriptClick(a,id){
 if(typeof wordClick==='function'&&wordClick(a,id))return true;
 if(a==='paperTab'||a.startsWith('review'))return reviewClick(a,id,system(filter),currentTarget(system(filter)));
 if(a==='paperDraft'){
  const s=system(filter),t=paperTargets(s).find(t=>t.drafts.some(d=>d.id===id));if(t){t.activeDraft=id;s.currentTarget=t.id;save()}return true;
 }
 if(a==='paperPolish'||a==='paperPolishReview'){
  const s=system(filter),t=currentTarget(s),draft=t?.drafts.find(d=>d.id===t.activeDraft)||t?.drafts.at(-1);
  if(draft?.sourceFile){if(a==='paperPolish')corpusEditForm(s,t,draft);else reviewCorpusEdit(s,t,draft)}return true;
 }
 if(a==='paperDownloadOnly'||a==='paperStudyOnly'){const t=currentTarget(system(filter));if(t)void learnJournal(scope(),t.id,a==='paperDownloadOnly'?'download':'study');return true}
 if(a==='paperGuide'){const t=currentTarget(system(filter));if(t)void searchGuide(scope(),t).catch(e=>toast(e.message));return true}
 if(a==='paperImport'){const s=system(filter);void importManuscript(scope(),currentTarget(s),id&&s.importedPapers?.find(x=>x.id===id)).catch(e=>toast(e.message));return true}
 if(a==='draftOriginal'){const t=currentTarget(system(filter)),file=(t?.drafts.find(d=>d.id===t.activeDraft)||t?.drafts.at(-1))?.sourceFile;if(file)send('openReference',{file});return true}
 if(a==='paperOriginal'){const row=system(filter)?.importedPapers?.find(x=>x.id===id);if(row)send('openReference',{file:row.file});return true}
 if(!['paperNew','paperSettings','paperSelect','paperLearn','paperAttach','paperCorpusOpen','paperAuthor','paperByline','paperWrite','paperVersion','exportPaperHTML','exportPaperWord','journal'].includes(a))return false;
 const s=system(filter),t=currentTarget(s),c=scope();
 if(a==='paperNew'||a==='journal')targetForm(s,null);
 if(a==='paperSelect'){s.currentTarget=id;save()}
 if(a==='paperAuthor'){if(!id&&t&&(db.authors||[]).length)chooseSavedAuthor(t);else authorForm(id,id?null:t)}
 if(!t)return true;
 if(a==='paperSettings')targetForm(s,t);
 if(a==='paperVersion'){t.activeDraft=id;save()}
 if(a==='paperLearn'){if(native&&(accessOS==='macOS'||!!window.xiangxiWindows)&&(!t.publisher||!publishers().some(p=>p.id===t.publisher)))targetForm(s,t,null,true);else void learnJournal(c,t.id)}
 if(a==='paperAttach')attachCorpus(s,t);
 if(a==='paperCorpusOpen'){const r=t.corpus.find(r=>r.id===id);if(r)send('openReference',{file:r.file})}
 if(a==='paperByline')bylineForm(t);
 if(a==='paperWrite')void writeManuscript(c,t).catch(e=>toast(e.message));
 const d=t.drafts.find(x=>x.id===t.activeDraft)||t.drafts.at(-1);
 if(a==='exportPaperHTML'&&d)exportArticle(d.title,renderManuscript(d));
 if(a==='exportPaperWord'&&d)void exportWord(d).catch(e=>toast(e.message));
 return true;
}

async function figurePNG(html){
 const box=document.createElement('div');box.innerHTML=html;
 const svg=box.querySelector('svg'),original=box.querySelector('img');if(!svg&&!original)throw Error('图形数据无效。');
 const image=new Image();image.src=original?original.src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
 await image.decode();const canvas=document.createElement('canvas');canvas.width=original?image.naturalWidth:1220;canvas.height=original?image.naturalHeight:472;
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return {data:canvas.toDataURL('image/png').split(',')[1],width:canvas.width,height:canvas.height};
}
async function manuscriptDocument(d){
 const en=d.lang==='英文',paragraphs=[],notes=[],images=[];
 function para(text,style){paragraphs.push({style,runs:[{text}]})}
 para(d.title,'Title');
 if(d.sourceFile){for(const section of d.sections)for(const p of section.paragraphs)para(p.map(v=>v.text).join(' '));return {name:d.title,paragraphs,notes,images,columns:1,font:d.font}}
 const authors=formattedAuthors(d);
 if(authors.length)para(authors.map(a=>a.name+(a.corresponding?' *':'')).join(', '),'Authors');
 for(const a of authors)if(a.affiliation||a.email)para([a.name,a.affiliation,a.email].filter(Boolean).join(' · '),'Small');
 para(en?'Abstract':'摘要','Heading1');para(d.abstract);if(d.keywords.length)para(d.keywords.join(en?', ':'；'),'Small');
 if(d.columns===2)paragraphs.at(-1).frontMatterEnd=true;
 for(const s of d.sections){
  para(s.heading,'Heading1');
  for(const p of s.paragraphs){
   const runs=[];p.forEach((v,index)=>{
    runs.push({text:(en&&index?' ':'')+v.text});const ids=[...new Set(v.refs.map(x=>x.id))];if(!ids.length)return;
    if(d.marker==='footnote'){notes.push(ids.map(id=>d.refs.find(x=>x.id===id).entry).join('; '));runs.push({footnote:notes.length})}
    else runs.push({text:citeRun(d,ids),sup:d.marker==='superscript'});
   });paragraphs.push({runs});
  }
 }
 for(const [i,figure] of d.figures.entries()){
  images.push(await figurePNG(figure.svg));paragraphs.push({image:i+1});para((en?'Figure ':'图 ')+(i+1)+' · '+figure.title,'Small');
 }
 if(d.refs.length)para(en?'References':'参考文献','Heading1');
 d.refs.forEach((r,i)=>para(numberedEntry(d,r,i)));
 return {name:d.title,paragraphs,notes,images,columns:d.columns,font:d.font,layout:d.layout||{}};
}
async function exportWord(d){
 if(!native)throw Error('请在 Mac App 中导出 Word。');
 if(d.wordFile&&(accessOS==='macOS'||!!window.xiangxiWindows)){send('wordExport',{file:d.wordFile,link:d.wordLink||'',name:d.title});return}
 send('exportResearch',{format:'docx',...await manuscriptDocument(d)});
}
