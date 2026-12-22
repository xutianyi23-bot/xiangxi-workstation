'use strict';

const wileyJournalEditions=[
 {title:'Angewandte Chemie International Edition',issns:['1433-7851','1521-3773'],aliases:['Angew','Angew Chem Int Ed','Angew Int Ed']},
 {title:'Angewandte Chemie',issns:['0044-8249','1521-3757'],aliases:['Angew','Angew Chem']}
];
function journalMatches(query,title){
 const words=title.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 const q=compactName(query);
 return !!q&&(compactName(title).includes(q)||words.map(x=>x[0]).join('').startsWith(q)||
  query.toLowerCase().split(/[\s.]+/).filter(Boolean).every(token=>words.some(w=>w.startsWith(token))));
}
async function searchJournalNames(provider,query){
 const configured=(provider.journals||'').split(/[,，;；\n]+/).filter(x=>journalMatches(query,x)).map(x=>({title:x.trim(),issns:[]}));
 const editions=provider.id==='wiley'?wileyJournalEditions.filter(j=>[j.title,...j.aliases,...j.issns].some(x=>journalMatches(query,x))):[];
 const local=[...editions,...configured];
 if(editions.length&&(/^(angew|\d{4}-)/i.test(query)))return local;
 const rows=await askBatch('journalNames',{query,prefixes:splitRules(provider.prefix)}).catch(e=>{if(!local.length)throw e;return []});
 for(const row of rows)if((journalMatches(query,row.title)||row.issns.some(x=>compactName(x)===compactName(query)))&&!local.some(j=>compactName(j.title)===compactName(row.title)))local.push(row);
 return local;
}
function journalPicker(s,t,then){
 const ps=publishers(),preferred=t?.publisher||s.paperPreference||'';
 let choices=[],sequence=0;
 form('选择论文提供商和期刊','<label>论文提供商<select name="publisher" required>'+option('','选择论文提供商',!preferred)+ps.map(p=>option(p.id,p.name,preferred===p.id)).join('')+'</select></label>'+
 field('query','刊名、简称或 ISSN',t?.unassigned?'':t?.name,'text',true)+'<button type="button" class="btn" id="findJournal">查找期刊</button><div id="journalChoices" aria-live="polite"></div>',d=>{
  const provider=ps.find(p=>p.id===d.publisher),row=choices[Number(d.choice)];
  if(!provider||d.choice===undefined||!row)throw Error('请先查找期刊并选择一个匹配项。');
  const name=row.manual?requireText(d.fullTitle,'期刊全称'):row.title;
  if(t&&!t.unassigned){
   const otherTitle=t.publisher&&compactName(name)!==compactName(t.name)&&!row.issns.some(x=>t.issns?.includes(x));
   if(otherTitle||t.corpus.some(r=>!sameJournal({name,issns:row.issns},r)))throw Error('改投其他期刊请使用「添加目标期刊」。');
  }
  queueMicrotask(()=>then({name,publisher:provider.id,issns:row.issns}));
 },f=>{
  const results=f.querySelector('#journalChoices'),find=f.querySelector('#findJournal'),next=f.querySelector('.primary');
  next.textContent='使用所选期刊';
  function reset(){
   sequence++;choices=[];results.textContent='';next.disabled=true;
   f.elements.query.disabled=!f.elements.publisher.value;find.disabled=f.elements.query.disabled||!f.elements.query.value.trim();
  }
  if(!ps.length)f.querySelector('.formerror').textContent='请先在系统设置的「论文提供商」中添加服务商。';
  f.elements.query.placeholder='例如 Angew';f.elements.query.maxLength=160;
  f.elements.publisher.onchange=reset;f.elements.query.oninput=reset;reset();
  async function search(){
   const version=++sequence,p=ps.find(p=>p.id===f.elements.publisher.value),query=f.elements.query.value.trim();
   if(!p||!query)return;
   choices=[];next.disabled=true;find.disabled=true;results.textContent='正在查找期刊…';
   let found=[],message='';
   try{found=await searchJournalNames(p,query)}catch(e){message=e.message}
   if(version!==sequence||!dialog.open||!f.isConnected)return;
   find.disabled=false;choices=found;
   if(!found.length)choices=[{manual:true,issns:[]}];
   results.innerHTML=noteBlock(message||(!found.length?'未查到匹配项。可调整关键词，或核对全称后手动填写。':(splitRules(p.prefix).length?'请选择要获取语料的期刊。':'请确认所选平台收录该刊。候选来自已配置刊名和公共期刊目录。')))+
    choices.map((j,i)=>'<label class="tick"><input required type="radio" name="choice" value="'+i+'">'+esc(j.manual?'手动确认期刊全称':j.title+(j.issns.length?' · '+j.issns.join(' / '):''))+'</label>').join('')+
    (!found.length?field('fullTitle','已核对的期刊全称','','text',true):'');
   results.onchange=()=>{next.disabled=!f.querySelector('[name="choice"]:checked')};
  }
  find.onclick=search;
  f.elements.query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search()}};
 });
}
