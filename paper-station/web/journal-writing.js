// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
'use strict';

const journalWritingVersion = 1;
const journalSectionNames = {
 abstract:'摘要', introduction:'引言', methods:'材料与方法', results:'结果',
 discussion:'讨论', resultsDiscussion:'结果与讨论', conclusion:'结论'
};
const journalHeadingAliases = {
 abstract:['abstract','summary','摘要','内容摘要'],
 introduction:['introduction','general introduction','background','引言','绪论','前言','研究背景'],
 methods:['methods','methodology','materials and methods','material and methods','materials & methods',
  'methods and materials','experimental','experimental section','experimental methods','experimental procedures',
  'experimental details','experimental design','实验','实验部分','材料与方法','材料和方法','实验材料与方法','实验方法','研究方法'],
 results:['results','findings','结果','实验结果','研究结果'],
 discussion:['discussion','讨论','分析与讨论'],
 resultsDiscussion:['results and discussion','results & discussion','results discussion','discussion and results',
  'findings and discussion','结果与讨论','结果及讨论','结果和讨论','实验结果与讨论'],
 conclusion:['conclusion','conclusions','concluding remarks','summary and conclusions','conclusions and outlook',
  '结论','结论与展望','总结与展望','结语'],
 frontBreak:['keywords','key words','index terms','article info','关键词','关键字'],
 end:['references','bibliography','literature cited','references and notes','acknowledgment','acknowledgments',
  'acknowledgement','acknowledgements','author contributions','credit authorship contribution statement',
  'declaration of competing interest','declaration of interest statement','conflicts of interest','competing interests',
  'data availability','funding','supplementary information','supporting information','appendix','appendix a',
  '参考文献','致谢','作者贡献','利益冲突','补充材料','附录','数据可用性']
};
function journalHeadingKey(line) {
 return compactName(line.trim().replace(/^\d+(?:\.\d+)*(?:[.、．]\s*|\s+)/u,'')
  .replace(/^第[一二三四五六七八九十0-9]+[章节]\s*/u,''));
}
const journalHeadings = new Map(Object.entries(journalHeadingAliases).flatMap(([key,values]) =>
 values.map(value => [journalHeadingKey(value),key])));
function journalHeading(line) {
 const key = journalHeadings.get(journalHeadingKey(line));
 if (key) return {key,body:''};
 const inline = line.match(/^([^:：]{2,50})[:：]\s+(.+)$/u);
 const inlineKey = inline && journalHeadings.get(journalHeadingKey(inline[1]));
 if (inlineKey === 'abstract' || inlineKey === 'frontBreak' || inlineKey === 'end') {
  return {key:inlineKey,body:inline[2]};
 }
 return null;
}
function journalWordCount(body, unit) {
 const text = body.replace(/(\p{L})[-\u00ad][ \t]*\n[ \t]*(?=\p{Ll})/gu,'$1')
  .replace(/https?:\/\/\S+|\b10\.\d{4,9}\/\S+|\[[\d,，;\s–-]+\]/giu,' ');
 if (unit === '字') return (text.match(/\p{Script=Han}/gu)||[]).length;
 return (text.match(/[\p{Script=Latin}\p{N}]+(?:[’'-][\p{Script=Latin}\p{N}]+)*/gu)||[])
  .filter(word => /\p{Script=Latin}/u.test(word)).length;
}
function sampleSectionText(pages) {
 const margins = new Map();
 const lines = pages.map(page => page.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
 for (const page of lines) {
  for (const line of new Set([...page.slice(0,3),...page.slice(-3)])) {
   if (line.length<180 && !journalHeading(line)) margins.set(line,(margins.get(line)||0)+1);
  }
 }
 return lines.flat().filter(line => (margins.get(line)||0)<2);
}
function articleWritingSections(pages, unit) {
 const sections=[];
 let active=null;
 function finish() {
  if (!active) return;
  const text=active.lines.join('\n');
  const count=journalWordCount(text,unit);
  if (count>=25) sections.push({key:active.key,text,count});
  active=null;
 }
 for (const line of sampleSectionText(pages)) {
  const heading=journalHeading(line);
  if (heading) {
   if (heading.key===active?.key) continue;
   finish();
   if (heading.key==='end'&&sections.some(section => section.key!=='abstract')) break;
   if (Object.hasOwn(journalSectionNames,heading.key)) active={key:heading.key,lines:heading.body?[heading.body]:[]};
   continue;
  }
  if (active&&!/^(?:(?:fig(?:ure)?\.?|table|scheme)\s+[A-Z]?\d+\s*[.:–]|\s*page\s+\d+\b|author manuscript\b)/iu.test(line)) active.lines.push(line);
 }
 // Only measurements with a visible closing boundary enter the sample ranges.
 const hits=new Map();
 for (const section of sections) {
  if (hits.has(section.key)) hits.set(section.key,null);
  else hits.set(section.key,section);
 }
 return [...hits.values()].filter(Boolean);
}
function sectionLengthStats(counts, unit) {
 const values=counts.slice().sort((a,b)=>a-b);
 const middle=Math.floor(values.length/2);
 return values.length?{unit,n:values.length,min:values[0],max:values.at(-1),
  median:values.length%2?values[middle]:Math.round((values[middle-1]+values[middle])/2)}:null;
}
function writingSampleExcerpt(text) {
 const prose=text.replace(/\s+/gu,' ').trim();
 if (prose.length<=560) return prose;
 return prose.slice(0,320)+' […] '+prose.slice(-210);
}
function shortWritingStrings(value, maxItems, maxLength) {
 if (!Array.isArray(value)) return [];
 return [...new Set(value.filter(item => typeof item==='string').map(item => item.trim()).filter(Boolean))]
  .slice(0,maxItems).map(item => item.slice(0,maxLength));
}
function writingProfileFrom(value, sectionSamples, unit, n, signature) {
 const byKey=new Map((Array.isArray(value.sections)?value.sections:[]).filter(row => row&&
  Object.hasOwn(journalSectionNames,row.key)).map(row => [row.key,row]));
 const sections=[];
 for (const [key,label] of Object.entries(journalSectionNames)) {
  const samples=sectionSamples.get(key)||[];
  const row=byKey.get(key);
  const style=samples.length&&typeof row?.style==='string'?row.style.trim().slice(0,450):'';
  const phrases=samples.length?shortWritingStrings(row?.phrases,6,110):[];
  const patterns=samples.length?shortWritingStrings(row?.patterns,4,220):[];
  if (samples.length) sections.push({key,label,style,phrases,patterns, length:sectionLengthStats(samples.map(x=>x.count),unit)});
 }
 const general=typeof value.general==='string'?value.general.trim().slice(0,700):'';
 if (!general&&!sections.some(row=>row.style||row.phrases.length||row.patterns.length)) {
  throw Error('模型未返回可用的样刊措辞和句式，请重试。');
 }
 return {version:journalWritingVersion,signature,n,general,sections};
}
async function learnJournalWriting(t, progress, shouldContinue=()=>true) {
 const papers=t.corpus.filter(row=>row.file);
 const ai=selectedAI('corpus'), unit=t.lang==='中文'?'字':'词';
 const signature=JSON.stringify([journalWritingVersion,papers.map(row=>row.file).sort(),unit,ai.provider,ai.model]);
 if (t.writing?.signature===signature) return t.writing;
 const sectionSamples=new Map(), unassignedProse=[];
 let read=0;
 for (const [i,paper] of papers.entries()) {
  if (!shouldContinue()) throw Error('已停止学习期刊写法。');
  progress('统计分节'+unit+'数 · 第 '+(i+1)+' / '+papers.length+' 篇');
  let pages;
  try { pages=await askBatch('readAttachment',{file:paper.file}); }
  catch { continue; }
  const fullText=pages.join('\n');
  if (journalWordCount(fullText,unit)<40) continue;
  read++;
  const entries=articleWritingSections(pages,unit);
  for (const section of entries) {
   if (!sectionSamples.has(section.key)) sectionSamples.set(section.key,[]);
   sectionSamples.get(section.key).push({sample:i+1,count:section.count,excerpt:writingSampleExcerpt(section.text)});
  }
  if (!entries.length&&unassignedProse.length<4) unassignedProse.push({sample:i+1,excerpt:sampleText(pages,1000)});
 }
 if (!read) throw Error('已归档全文没有可读的正文，无法学习写法与分节篇幅。');
 if (!shouldContinue()) throw Error('已停止学习期刊写法。');
 progress('正在学习同刊用词、句式和各节的论述顺序…');
 const excerpts=Array.from(sectionSamples,([key,rows])=>{
  const selected=rows.length<=4?rows:[0,1,2,3].map(i=>rows[Math.round(i*(rows.length-1)/3)]);
  return {key,samples:selected.map(row=>({sample:row.sample,excerpt:row.excerpt}))};
 });
 const response=await flowAI('journalWriting',ai,{journal:t.name,language:t.lang,sections:excerpts,unassignedProse});
 if (!shouldContinue()) throw Error('已停止学习期刊写法。');
 t.writing=writingProfileFrom(response,sectionSamples,unit,read,signature);
 save(false);
 return t.writing;
}
function journalWritingForPrompt(writing) {
 if (!writing) return undefined;
 const {general,sections}=writing;
 return {general,sections:sections.map(({key,style,phrases,patterns,length})=>({key,style,phrases,patterns,length}))};
}
function wordSectionMeasurements(rows, writing) {
 const byID=new Map(), byKey=new Map();
 const targets=new Map((writing?.sections||[]).filter(section=>section.length).map(section=>[section.key,section]));
 let current=null;
 for (const row of rows) {
  if (row.table) continue;
  const text=wordRowsText([row])[0].trim();
  const heading=journalHeading(text);
  if (heading) {
   current=targets.get(heading.key);
   if (!current||!heading.body) continue;
   byID.set(row.id,current.key);
   byKey.set(current.key,(byKey.get(current.key)||0)+journalWordCount(heading.body,current.length.unit));
  } else if (current&&!row.references) {
   byID.set(row.id,current.key);
   byKey.set(current.key,(byKey.get(current.key)||0)+journalWordCount(text,current.length.unit));
  }
 }
 return {byID,byKey,targets};
}
function batchSectionTargets(batch, measurements) {
 const measured=new Map();
 for (const row of batch) {
  const key=measurements.byID.get(row.id);
  const section=measurements.targets.get(key);
  if (!section) continue;
  const count=journalWordCount(wordRowsText([row])[0],section.length.unit);
  measured.set(key,(measured.get(key)||0)+count);
 }
 return Array.from(measured,([key,batchWords])=>{
  const {length}=measurements.targets.get(key);
  const current=measurements.byKey.get(key);
  const proportional=current>0?length.median*Math.min(1,batchWords/current):0;
  // Keep a short run from being instructed to expand into an entire section.
  const indicativeBatchWords=Math.round(Math.min(batchWords*1.5,Math.max(batchWords*0.6,proportional)));
  return {key,current,batchWords,reference:length,...(indicativeBatchWords?{indicativeBatchWords}:{})};
 });
}
function compareWordSectionLengths(before, after, writing) {
 const original=wordSectionMeasurements(before,writing), revised=wordSectionMeasurements(after,writing);
 return Array.from(original.targets,([key,section])=>({label:section.label,length:section.length,
  before:original.byKey.get(key),after:revised.byKey.get(key)}))
  .filter(row=>typeof row.before==='number'&&typeof row.after==='number');
}
