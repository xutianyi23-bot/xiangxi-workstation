const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const context = vm.createContext({assert,console});
for (const file of ['web/manuscript.js','web/word-workspace.js','paper-station/web/journal-writing.js']) {
 vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
}
vm.runInContext(`(async () => {
 const text = words => 'Test '.repeat(words).trim()+'.';
 const article = (abstract, methods, results) => [
  'A B S T R A C T\\n'+text(abstract)+'\\nKeywords: a vocabulary\\n1. Introduction\\n'+text(50),
  '2. Materials and methods\\n'+text(methods)+'\\n3. Results and discussion\\n'+text(results),
  '4. Conclusions\\n'+text(31)+'\\nReferences\\n'+text(180)
 ];
 const parsed = articleWritingSections(article(30,90,52),'词');
 assert.deepEqual(parsed.map(({key,count})=>[key,count]),[
  ['abstract',30],['introduction',50],['methods',90],['resultsDiscussion',52],['conclusion',31]
 ]);
 assert.equal(journalWordCount('micro-\\nscope, cross-linked test 5 [1, 2].','词'),3);
 assert.equal(journalWordCount('无 引 文 [2]。','字'),3);
 assert.equal(articleWritingSections(['Introduction\\n'+text(40)],'词').length,0);
 const pages = [article(30,90,52),article(40,110,81),article(50,165,102)];
 globalThis.selectedAI = () => ({model:'fixture',provider:'fixture'});
 globalThis.askBatch = async (op, {file}) => {
  assert.equal(op,'readAttachment');
  return pages[Number(file[0])-1];
 };
 let calls=0, saved=0;
 globalThis.save=()=>saved++;
 globalThis.flowAI=async(kind,ai,data)=>{
  calls++;
  assert.equal(kind,'journalWriting');
  assert.equal(data.sections.find(x=>x.key==='methods').samples.length,3);
  return {general:'Use restrained scientific English and clear transitions.',sections:[
   {key:'methods',style:'Use past tense for procedures.',phrases:['was determined using'],
    patterns:['[Outcome] was determined using [method].'],length:{median:9000}},
   {key:'results',style:'Unsupported section',phrases:['invented']}]};
 };
 const target={name:'Sample Journal',lang:'英文',corpus:pages.map((_,i)=>({file:(i+1)+'.txt'}))};
 const writing=await learnJournalWriting(target,()=>{});
 assert.equal(writing.sections.length,5);
 const methods = writing.sections.find(x=>x.key==='methods');
 assert.deepEqual(methods.length,{unit:'词',n:3,min:90,max:165,median:110});
 assert.equal(methods.phrases[0],'was determined using');
 assert.equal(journalWritingForPrompt(writing).sections.find(x=>x.key==='methods').patterns[0],'[Outcome] was determined using [method].');
 assert.equal(await learnJournalWriting(target,()=>{}),writing);
 assert.equal(calls,1);assert.equal(saved,1);
 const rows=[{id:'p0',runs:[{text:'Materials and methods'}]},{id:'p1',runs:[{text:text(40)}]},
  {id:'p2',runs:[{text:text(35)}]},{id:'p3',table:true,runs:[{fixed:text(80)}]},
  {id:'p4',runs:[{text:'References'}],references:true}];
 const lengths=wordSectionMeasurements(rows,writing);
 assert.equal(lengths.byKey.get('methods'),75);
 assert.deepEqual(batchSectionTargets([rows[1]],lengths),[
  {key:'methods',current:75,batchWords:40,reference:methods.length,indicativeBatchWords:59}
 ]);
 const revised=[...rows];revised[1]={id:'p1',runs:[{text:text(80)}]};
 assert.deepEqual(compareWordSectionLengths(rows,revised,writing),[{label:'材料与方法',length:methods.length,before:75,after:115}]);
 console.log('同刊完整分节计数、样本统计、措辞与句式、缓存和 Word 批次篇幅对齐通过。');
})()`,context).catch(error=>{ console.error(error); process.exitCode=1; });
