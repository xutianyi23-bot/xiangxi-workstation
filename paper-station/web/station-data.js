// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
'use strict';

function stationSpreadsheet(text) {
 const sheets=[];
 let sheet;
 for (const line of text.split(/\r?\n/u)) {
  if (/^xl\/worksheets\/[^/\t=]+\.xml$/u.test(line)) {
   sheet={name:line.split('/').at(-1).replace(/\.xml$/u,''),rows:[]};
   sheets.push(sheet);
  } else if (sheet) {
   const row=Object.create(null);
   for (const cell of line.split(/\t(?=[A-Z]+\d+=)/u)) {
    const match=cell.match(/^([A-Z]+)\d+=(.*)$/u);
    if (match) row[match[1]]=match[2];
   }
   if (Object.keys(row).length) sheet.rows.push(row);
  }
 }
 return sheets.map(sheet=>{
  const columns=[...new Set(sheet.rows.flatMap(Object.keys))]
   .sort((left,right)=>left.length-right.length||left.localeCompare(right));
  return {name:sheet.name,rows:sheet.rows.map(row=>columns.map(column=>row[column]??''))};
 });
}
function stationTables(materials) {
 const tables=[];
 for (const file of materials) {
  const extension=file.name.toLowerCase().split('.').at(-1);
  let sheets=[];
  if (extension==='csv'||extension==='tsv') {
   const separator=extension==='tsv'?'\t':tableSeparator(file.text,',');
   try { sheets=[{name:'',rows:[...delimitedRows(file.text,separator)],decimalComma:separator===';'}]; }
   catch { continue; }
  } else if (extension==='xlsx') sheets=stationSpreadsheet(file.text);
  for (const sheet of sheets) {
   if (sheet.rows.length<2) continue;
   const width=sheet.rows.reduce((maximum,row)=>Math.max(maximum,row.length),0);
   if (width>128) continue;
   // Numeric exports from instruments often start directly with measurements.
   const first=sheet.rows[0];
   const headerless=first.length===width&&first.every(cell=>tableNumber(cell,sheet.decimalComma)!==null);
   const header=headerless?[]:first,values=headerless?sheet.rows:sheet.rows.slice(1);
   const columns=Array.from({length:width},(_,index)=>({
    id:'c'+(index+1),name:header[index]?.trim()||'列 '+(index+1),
    numeric:values.filter(row=>tableNumber(row[index],sheet.decimalComma)!==null).length
   }));
   if (!columns.some(column=>column.numeric)) continue;
   tables.push({id:'d'+(tables.length+1),name:sheet.name?file.name+' / '+sheet.name:file.name,columns,values,headerless,decimalComma:!!sheet.decimalComma});
  }
 }
 return tables;
}
function statisticPrecision(value) {
 return Number.isFinite(value)?Number(value.toPrecision(12)):null;
}
function stationStatistics(tables, analyses) {
 const results=[],seen=new Set();
 for (const analysis of (Array.isArray(analyses)?analyses:[]).slice(0,8)) {
  const table=tables.find(item=>item.id===analysis?.table);
  if (!table) continue;
  const value=table.columns.findIndex(column=>column.id===analysis.value&&column.numeric>0);
  const group=analysis.group?table.columns.findIndex(column=>column.id===analysis.group):-1;
  if (value<0||analysis.group&&group<0||group===value) continue;
  const unit=table.columns.findIndex(column=>/^(?:units?|单位|单位名称)$/iu.test(column.name));
  if (unit>=0&&group!==unit) {
   const sourceUnits=new Set(table.values.filter(row=>tableNumber(row[value],table.decimalComma)!==null).map(row=>(row[unit]||'').trim()));
   if (sourceUnits.size>1) continue;
  }
  const key=[table.id,value,group].join('/');
  if (seen.has(key)) continue;
  seen.add(key);
  const groups=new Map();
  let excluded=0;
  for (const row of table.values) {
   const number=tableNumber(row[value],table.decimalComma);
   const label=group<0?'全部':String(row[group]??'').trim();
   if (number===null||!label) { excluded++;continue; }
   const stats=groups.get(label)||{label,n:0,mean:0,m2:0,min:number,max:number};
   stats.n++;
   const delta=number-stats.mean;
   stats.mean+=delta/stats.n;
   stats.m2+=delta*(number-stats.mean);
   stats.min=Math.min(stats.min,number);
   stats.max=Math.max(stats.max,number);
   groups.set(label,stats);
  }
  if (!groups.size||groups.size>40) continue;
  const summaries=[...groups.values()].map(s=>({
   label:s.label,n:s.n,mean:statisticPrecision(s.mean),
   sd:s.n>1?statisticPrecision(Math.sqrt(Math.max(0,s.m2/(s.n-1)))):null,min:s.min,max:s.max
  }));
  if (summaries.some(s=>s.mean===null||s.n>1&&s.sd===null)) continue;
  results.push({id:'stat'+(results.length+1),source:table.name,value:table.columns[value].name,
   group:table.columns[group]?.name||'',excluded,groups:summaries});
 }
 return results;
}
async function stationProcessData(p, run) {
 if (!p.materials?.length) return {results:[],notes:'没有已导入数据文件，稿件内数值以现有记载为准。'};
 const tables=stationTables(p.materials);
 const schemas=tables.map(table=>({id:table.id,name:table.name,headerless:table.headerless,
  columns:table.columns.map(column=>({...column,name:column.name.slice(0,120)})),rows:table.values.length,
  sample:table.values.slice(0,3).map(row=>row.slice(0,24).map(value=>value.slice(0,80)))}));
 if (contextBytes(JSON.stringify(schemas))>80000) throw Error('数据列较多，请先导入本次需要处理的文件。');
 const result=await run('data','stationDataPlan',{paper:p.name,notes:p.sourceNotes.slice(0,1800),
  files:p.materials.map(file=>file.name),tables:schemas});
 const results=stationStatistics(tables,result.analyses);
 const notes=typeof result.notes==='string'?result.notes.slice(0,1600):'';
 return {results,notes:[notes,results.length?'':'当前文件中没有可据此复算的数值结果。'].filter(Boolean).join(' ')};
}
function stationChartSVG(chart) {
 const stats=chart.stats;
 const labels=stats.groups.map(row=>row.label);
 const numbers=stats.groups.map(row=>row.mean);
 const maximum=Math.max(0,...numbers),minimum=Math.min(0,...numbers);
 const top=66,baseline=356,left=124,width=1058;
 const y=value=>baseline-tableFraction(value,minimum,maximum)*(baseline-top);
 const zero=y(0),step=width/labels.length,barWidth=Math.min(step*.62,92);
 const truncated=(value,limit)=>Array.from(value).length>limit?Array.from(value).slice(0,limit-1).join('')+'…':value;
 const rows=labels.map((label,i)=>{
  const middle=left+step*(i+.5),value=numbers[i],height=Math.abs(zero-y(value));
  const displayY=value<0?y(value)+17:y(value)-9;
  return '<rect fill="#66549e" x="'+(middle-barWidth/2)+'" y="'+Math.min(zero,y(value))+'" width="'+barWidth+'" height="'+height+'"/>'+
   '<text x="'+middle+'" y="'+displayY+'" text-anchor="middle">'+esc(String(value))+'</text>'+
   '<text x="'+middle+'" y="390" text-anchor="middle">'+esc(truncated(label,Math.min(18,Math.floor(step/9))))+'</text>'+
   '<text x="'+middle+'" y="413" text-anchor="middle" fill="#555">n = '+stats.groups[i].n+'</text>';
 }).join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1220 472" width="1220" height="472" role="img" aria-label="'+esc(chart.title)+'">'+
  '<rect width="1220" height="472" fill="white"/><g font-family="Helvetica,Arial,sans-serif" fill="#211b31" font-size="16">'+
  '<text x="24" y="37" font-size="24" font-weight="700">'+esc(truncated(chart.title,76))+'</text>'+
  '<text x="24" y="64">'+esc(truncated(stats.value,46))+'</text>'+
  '<line x1="'+left+'" y1="'+top+'" x2="'+left+'" y2="'+baseline+'" stroke="#524760"/>'+
  '<line x1="'+left+'" y1="'+zero+'" x2="1182" y2="'+zero+'" stroke="#524760"/>'+rows+
  '<text x="24" y="449" fill="#555">'+esc(truncated(stats.source,96))+'</text></g></svg>';
}
