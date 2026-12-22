const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({assert,console,TextEncoder,crypto,uid:()=>crypto.randomUUID()});
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','web','tabular.js'),'utf8'),context,{filename:'tabular.js'});
for (const name of ['station-data.js','station-collaboration.js']) {
 const filename=path.join(__dirname,'..','paper-station','web',name);
 vm.runInContext(fs.readFileSync(filename,'utf8'),context,{filename});
}

vm.runInContext(`
const source=[{name:'mass.csv',text:'Group,Mass (mg)\\n"A, control",10\\n"A, control",14\\nB,26\\nB,unavailable'}];
const tables=stationTables(source);
assert.equal(tables[0].columns[1].numeric,3);
const [stats]=stationStatistics(tables,[{table:'d1',value:'c2',group:'c1'},{table:'d1',value:'c2',group:'c1'}]);
assert.equal(stats.source,'mass.csv');
assert.equal(stats.excluded,1);
assert.deepEqual(stats.groups.map(row=>[row.label,row.n,row.mean,row.sd]),[['A, control',2,12,2.82842712475],['B',1,26,null]]);
const mixed=stationTables([{name:'units.tsv',text:'Group\\tValue\\tUnit\\nA\\t10\\tmg\\nA\\t14\\tg'}]);
assert.equal(stationStatistics(mixed,[{table:'d1',value:'c2',group:'c1'}]).length,0);
const sheet=stationTables([{name:'cells.xlsx',text:'xl/worksheets/sheet1.xml\\nA1=Sample\\tB1=Mass\\nA2=A\\tB2=10\\nA3=B\\tB3=15'}]);
assert.deepEqual(sheet[0].values,[['A','10'],['B','15']]);
assert.equal(stationTextRisk({numbersChanged:true,before:'25 mg',after:'26 mg'},{section:'结果'},'text'),'numeric');
assert.equal(stationTextRisk({numbersChanged:false,before:'Group A was higher.',after:'Group A was lower.'},{section:'结果'},'text'),'conclusion');
assert.equal(stationTextRisk({numbersChanged:false,before:'Fig. 1. Mass.',after:'Fig. 1. Weight.'},{section:'结果'},'text'),'figure');
assert.equal(stationTextRisk({numbersChanged:false,before:'Was utilized.',after:'Was used.'},{section:'方法'},'text'),'');
const rows=[{id:'p3',position:4,section:'结果',text:'A known measurement.'}];
const issues=stationVerifiedIssues([
 {id:'p3',quote:'A known measurement.',problem:'核对单位',category:'numeric',level:'high'},
 {id:'p3',quote:'Unsupported quote.',problem:'错误定位'},
 {id:'p90',quote:'A known measurement.',problem:'错误编号'}
],rows);
assert.equal(issues.length,1);assert.equal(issues[0].paragraph,'p3');
globalThis.db={providers:[{id:'writer',models:['previous','current']},{id:'review',models:['verify']}],
 aiChoices:{manuscript:{provider:'writer',model:'previous'}}};
const choices=stationTaskModelChoices({manuscriptProvider:'writer',manuscriptModel:'current',
 independentProvider:'review',independentModel:'verify'},['manuscript','data','independent']);
assert.deepEqual(choices,{manuscript:{provider:'writer',model:'current'},data:{provider:'writer',model:'current'},
 independent:{provider:'review',model:'verify'}});
assert.equal(db.aiChoices.manuscript.model,'previous');
assert.throws(()=>stationTaskModelChoices({independentProvider:'review',independentModel:'current'},['independent']),/独立复核模型/);
console.log('通过：表格解析、分组本地复算、异质单位校验、筛查定位与改稿风险分流。');
`,context);
