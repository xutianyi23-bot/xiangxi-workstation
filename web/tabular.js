'use strict';

// Choose one delimiter for the whole file. A missing field must never shift the
// rest of a row into different columns, even at the beginning or end of a line.
function tableSeparator(source, fallback='') {
 const candidates=['\t',';',','];
 const counts=new Map(candidates.map(key=>[key,0]));
 let quoted=false,fields=new Set(),lines=0,start=0,spaced=0;
 for(let i=0;i<=source.length&&lines<40;i++){
  const ch=source[i];
  if(ch==='"'){
   if(quoted&&source[i+1]==='"')i++;
   else if(quoted||i===start||candidates.includes(source[i-1])||source[i-1]===' ')quoted=!quoted;
  }else if(!quoted){
   if(counts.has(ch))fields.add(ch);
   if(ch==='\n'||ch==='\r'||i===source.length){
    const line=source.slice(start,i).trim();
    if(line&&!(fallback===''&&line.startsWith('#'))){
     for(const key of fields)counts.set(key,counts.get(key)+1);
     if(fields.size)lines++;
     else if(fallback===''){
      const cells=line.split(/\s+/u);
      if(cells.length>1&&cells.filter(cell=>tableNumber(cell)!==null).length>=2){
       spaced++;lines++;
      }
     }
    }
    start=i+1;
    fields.clear();
   }
  }
 }
 let best=fallback,most=0;
 for(const [key,count] of counts)if(count>most){best=key;most=count}
 return spaced>most?'':best;
}

function* delimitedRows(source,separator) {
 const text=source.replace(/^\uFEFF/u,'').replace(/\r\n?/gu,'\n');
 if(!separator){
  for(const line of text.split('\n'))if(line.trim())yield line.trim().split(/\s+/u);
  return;
 }
 let row=[],value='',quoted=false,closed=false;
 for(let i=0;i<=text.length;i++){
  const ch=i===text.length?'\n':text[i];
  if(quoted){
   if(ch==='"'&&text[i+1]==='"'){value+='"';i++}
   else if(ch==='"'){quoted=false;closed=true}
   else value+=ch;
  }else if(ch===separator||ch==='\n'){
   row.push(value);value='';closed=false;
   if(ch==='\n'){
    if(row.some(cell=>cell.trim()))yield row;
    row=[];
   }
  }else if(ch==='"'&&!value.trim()&&!closed){quoted=true;value=''}
  else if(closed&&!/\s/u.test(ch))throw Error('表格引号后的分隔符无效，请检查原始数据。');
  else value+=ch;
 }
 if(quoted)throw Error('表格中的引号未闭合，请检查原始数据。');
}

function tableNumber(value,decimalComma=false) {
 let text=String(value??'').trim().replace(/−/gu,'-');
 if(decimalComma)text=text.replace(',','.');
 if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text))return null;
 const number=Number(text);
 return Number.isFinite(number)?number:null;
}

// Put a constant series in the middle of its axis. Half-scaling also handles
// finite inputs of opposite signs whose difference exceeds Number.MAX_VALUE.
function tableFraction(value,low,high) {
 if(low===high)return .5;
 const span=high-low;
 return Number.isFinite(span)?(value-low)/span:(value/2-low/2)/(high/2-low/2);
}
