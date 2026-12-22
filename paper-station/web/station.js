'use strict';

const app = document.querySelector('#app');
const dialog = document.querySelector('#editor');
const bridge = window.webkit?.messageHandlers?.workspace || window.xiangxiWindows;
const native = Boolean(bridge);
const openIndex = {
 id:'open-index', name:'公开期刊目录', prefix:'',
 home:'https://search.crossref.org/', search:'https://search.crossref.org/?q={query}'
};
const views = {work:'论文工作台', screen:'稿件筛查', models:'模型服务', publishers:'论文提供商',
 language:'语言', feedback:'意见反馈'};
const feedbackAddress = 'xutianyi23@mails.ucas.ac.cn';
const navIcons = {
 work:'<path d="M6 2.5h8l4 4V21H6zM14 3v4h4M9 11h6M9 15h6"/>',
 screen:'<path d="M5 3h10l4 4v6M5 3v18h7m3-18v5h4M8 11h6M8 15h4"/><circle cx="16" cy="16" r="3"/><path d="m18 18 3 3"/>',
 models:'<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 publishers:'<path d="M3 5h6c2 0 3 1 3 2v13c0-1-1-2-3-2H3zm18 0h-6c-2 0-3 1-3 2v13c0-1 1-2 3-2h6z"/>',
 language:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 feedback:'<path d="M3 4h18v13H9l-6 4V4zm4 5h10m-10 4h7"/>'
};
const uid = () => crypto.randomUUID();
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
 '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const localDay = () => new Date().toLocaleDateString('sv-SE');
const readReply = value => JSON.parse(value.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ''));
const retainedChoices = ['corpus','interfacePack',...Object.keys(stationRoles)];
const modelTests = new Map();
const corpusStops = new Set();
const wordImports = new Map();
const dataImports = new Map();
const openCorpusPanels = new Set();
const stationVersion = document.querySelector('meta[name="application-version"]')?.content || '';
let db;
let view = 'work';
let saveStatus = '本机工作区';
let showNetworks = false;

function send(op, args = {}) { bridge?.postMessage({op, ...args}); }

function record(name) {
 return {id:uid(), name, paperTargets:[], references:[], paperPreference:openIndex.id,
  sourceMode:'data', materials:[], sourceNotes:''};
}
function loadStation(data) {
 // A first launch can include legacy provider settings, but never a saved
 // workspace with an empty, malformed or unsupported paper list.
 const first=data===null||(data&&typeof data==='object'&&!Array.isArray(data)&&
  !('papers' in data)&&!('projects' in data)&&!('version' in data));
 if (!first&&(data?.version!==1||!Array.isArray(data.papers)||!data.papers.length))
  throw Error('无法读取此版本的论文工作区。');
 const papers=first?[record('未命名论文')]:data.papers;
 const ids=new Set();
 for (const p of papers) {
  if (!p?.id||ids.has(p.id)||typeof p.name!=='string') throw Error('论文记录无效。');
  ids.add(p.id);
  p.materials??=[]; p.references??=[]; p.paperTargets??=[]; p.sourceNotes??='';
  if (![p.materials,p.references,p.paperTargets].every(Array.isArray)) throw Error('论文资料无效。');
 }
 db = {
  ...data, version:1, papers, active:papers.some(p => p.id === data?.active) ? data.active : papers[0].id,
  providers:data?.providers || [], publishers:data?.publishers || undefined, networks:data?.networks || [],
  uiLanguage:Object.hasOwn(interfaceLanguages,data?.uiLanguage)?data.uiLanguage:'zh-Hans',
  languagePacks:data?.languagePacks||{},
  authors:data?.authors || [], aiChoices:Object.fromEntries(retainedChoices.map(use => [use, data?.aiChoices?.[use] || {}]))
 };
 if (!publishers().some(p => p.id === openIndex.id)) publishers().unshift(openIndex);
 refreshChoices();
 send('interfaceLanguage',{code:interfaceLocale(),labels:db.languagePacks[interfaceLocale()]||{}});
 render();
 if (first) save(false);
}
function paper() { return db.papers.find(p => p.id === db.active); }
function scope() { return {system:db.active}; }
function locate(context) { return db.papers.find(p => p.id === context.system); }

let stationBackupBusy=false;
function save(refresh = true) {
 persistWorkspace('xiangxi-paper-station-preview');
 if (refresh) render();
}
function toast(message) {
 const node = document.querySelector('#notice');
 node.textContent = message;
 node.style.display = 'block';
 clearTimeout(toast.timer);
 toast.timer = setTimeout(() => { node.style.display = 'none'; }, 5500);
}
function btn(title, action, cls = 'btn', id = '', disabled = false) {
 return '<button type="button" class="'+cls+'" data-a="'+action+'" data-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+esc(title)+'</button>';
}
function option(value, label, selected) {
 return '<option value="'+esc(value)+'" '+(selected?'selected':'')+'>'+esc(label)+'</option>';
}
function field(name, title, value = '', type = 'text', required = false) {
 return '<label>'+esc(title)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>';
}
function longField(name, title, value = '') {
 return '<label>'+esc(title)+'<textarea name="'+name+'" rows="5">'+esc(value)+'</textarea></label>';
}
function named(title, entries, id) {
 requireText(title, '名称');
 if (entries.some(entry => entry.name === title && entry.id !== id)) throw Error('该名称已存在。');
}
function form(title, content, commit, init) {
 dialog.innerHTML = '<form><h2>'+esc(title)+'</h2>'+content+
  '<p class="formerror" role="alert"></p><div class="actions formfoot">'+
  '<button type="button" class="btn" id="cancel">取消</button><button class="primary">保存</button></div></form>';
 const element = dialog.querySelector('form');
 if (!dialog.open) dialog.showModal();
 element.querySelector('#cancel').onclick = () => dialog.close();
 init?.(element);
 localizeInterface(dialog);
 element.onsubmit = event => {
  event.preventDefault();
  try {
   const values = Object.fromEntries([...new FormData(element)].map(([key,value]) => [key, value.trim()]));
   commit(values);
   dialog.close();
   save();
  } catch (error) {
   element.querySelector('.formerror').textContent = error.message;
  }
 };
}
function actionForm(title, content, commit, label = '确认') {
 form(title, content, commit, element => { element.querySelector('.primary').textContent = label; });
}
function busy(target) {
 return target && [target.id, 'word'+target.id, 'guide'+target.id].some(key => flowJobs.has(key));
}
function statusText(text) {
 return text ? '<p class="station-status" role="status">'+esc(text)+'</p>' : '';
}
function sectionRange(stats) {
 const range=stats.min===stats.max?String(stats.min):stats.min+'–'+stats.max;
 return range+' '+stats.unit;
}
function corpusDisclosure(target, panel) {
 const key=target.id+'/'+panel;
 return '<details data-corpus-panel="'+esc(key)+'"'+(openCorpusPanels.has(key)?' open':'')+'>';
}
function writingProfileDetails(target) {
 const profile=target.writing;
 if (!profile) return '';
 return corpusDisclosure(target,'writing')+'<summary>已学习的措辞、句式和分节'+(profile.sections[0]?.length.unit||'词')+'数</summary>'+
  noteBlock(profile.general)+
  '<p class="small">统计来自 '+profile.n+' 篇可读同刊全文。各节按可识别的完整文本计数。</p>'+
  profile.sections.map(row=>'<div class="station-writing-section"><h3>'+esc(row.label)+'</h3>'+
   '<p class="small">'+esc('中位 '+row.length.median+' '+row.length.unit+' · 范围 '+sectionRange(row.length)+' · '+row.length.n+' 篇')+'</p>'+
   noteBlock(row.style)+(row.phrases.length?'<p>'+esc(row.phrases.join(' · '))+'</p>':'')+
   (row.patterns.length?'<ul>'+row.patterns.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>':'')+'</div>').join('')+
  '</details>';
}
function versionList(target, draft) {
 if (!draft) return '<p class="station-empty">导入 Word 或生成稿件后，可在这里查看和导出版本。</p>';
 return '<ul class="station-versions">'+target.drafts.map((item, index) =>
  '<li><button type="button" class="station-version" data-a="stationVersion" data-id="'+esc(item.id)+
  '" aria-pressed="'+(item===draft)+'"><strong>'+esc(item.title)+'</strong><small>'+
  (item.original?'导入原稿':'第 '+(index+1)+' 版')+' · '+esc(item.date)+(item.model?' · '+esc(item.model):'')+
  '</small></button></li>').join('')+'</ul><div class="actions">'+
  btn('预览 Word','wordView','primary')+btn('导出 .docx','wordExport')+btn('用 Word 打开','wordOpen','link')+'</div>'+
  (draft.wordLengths?.length?'<details><summary>改稿篇幅变化</summary><ul class="station-lengths">'+
   draft.wordLengths.map(row=>'<li><strong>'+esc(row.label)+'</strong> '+esc(row.before+' → '+row.after+' '+row.length.unit)+
    '<br><small>同刊 '+esc(sectionRange(row.length))+'</small></li>').join('')+'</ul></details>':'')+
  (draft.refs?.length?'<details><summary>核对引用证据</summary>'+evidenceNotes(draft)+'</details>':'');
}
function journalPanel(p, t) {
 const targets = p.paperTargets.map(target => btn(target.name, 'stationTarget', target===t?'btn selectedPlan':'btn', target.id)).join('');
 const source = t && publishers().find(provider => provider.id === t.publisher);
 return '<section class="box"><div class="sect"><h2>目标期刊</h2>'+
  btn(t?'期刊设置':'确认目标期刊',t?'stationJournalEdit':'stationJournal',t?'btn':'primary','',busy(t))+'</div>'+
  (t?'<div class="station-targets">'+targets+btn('＋ 改投或添加','stationJournal','link')+'</div>'+
   '<p class="small">'+esc([source?.name, t.issns?.length?'ISSN '+t.issns.join(' / '):'', t.lang+'稿'].filter(Boolean).join(' · '))+'</p>'
   :'<p class="station-empty">按刊名或 ISSN 查找期刊，确认后可下载同刊全文。</p>')+'</section>';
}
function corpusPanel(t) {
 if (!t) return '<section class="box"><div class="sect"><h2>同刊语料与格式</h2></div><p class="station-empty">先确认目标期刊，再下载全文和提取格式。</p></section>';
 const rows = t.corpus.filter(row => row.file);
 const running = flowJobs.has(t.id);
 const status = flowJobs.get(t.id)||flowJobs.get('guide'+t.id)||t.status;
 const learned = t.profile;
 return '<section class="box"><div class="sect"><h2>同刊语料与格式</h2><span class="station-count">'+rows.length+
  ' / '+t.count+' 篇</span></div><div class="station-meter" aria-hidden="true"><i style="width:'+
  Math.min(100,Math.round(rows.length/t.count*100))+'%"></i></div>'+modelSelectors('corpus')+'<div class="actions">'+
  (running?btn(corpusStops.has(t.id)?'正在停止…':'停止语料任务','stationCorpusStop','btn','',corpusStops.has(t.id)):
   btn(rows.length>=t.count?'学习写法与篇幅':'自动下载并学习写法','stationCorpus','primary','',busy(t)))+
  (rows.length&&rows.length<t.count&&!running?btn('学习已有同刊语料','stationStudy','btn','',busy(t)):'')+
  btn('补入同刊 PDF','stationAttach','btn','',busy(t)||rows.length>=t.count)+
  btn('获取投稿须知','stationGuide','link','',busy(t))+'</div>'+statusText(status)+
  (rows.length?corpusDisclosure(t,'files')+'<summary>已归档全文（'+rows.length+' 篇）</summary><ul class="station-attachments">'+rows.map(row =>
   '<li><span>'+esc(row.title)+'</span>'+btn('打开','paperCorpusOpen','link',row.id)+'</li>').join('')+'</ul></details>':'')+
  writingProfileDetails(t)+
  (learned?corpusDisclosure(t,'format')+'<summary>已提取的期刊格式 · '+learned.n+' 篇</summary>'+noteBlock(learned.guide)+
   '<p class="small">章节：'+esc(learned.sections.join(' · '))+'<br>引文：'+esc(paperMarkerNames[learned.marker])+
   '<br>参考文献：'+esc(learned.template)+'</p></details>':'')+
  (t.guide?corpusDisclosure(t,'guide')+'<summary>投稿须知</summary>'+noteBlock(t.guide)+(t.guideSource?
   '<div class="guide-source">'+btn('打开原始指南','stationGuideSource','link')+' '+esc(t.guideSource)+'</div>':'')+'</details>':'')+
  '</section>';
}
function sourcePanel(p, t, draft) {
 const manuscript = p.sourceMode === 'draft';
 const running = busy(t);
 const importing = wordImports.get(p.id);
 const importingData = dataImports.get(p.id);
 const dataButton=btn(importingData?.pending?'正在导入数据…':'导入数据文件或文件夹','stationData','btn','',running||importingData?.pending);
 const source = manuscript
  ? '<div class="actions">'+btn(importing?.pending?'正在导入 Word…':'导入 Word 手稿','stationWordLink','btn','',running||importing?.pending)+
    btn('粘贴手稿文本','stationPasteWord','btn','',running||importing?.pending)+
    (t&&p.paperTargets.some(other => other!==t&&other.drafts.length)?btn('选用其他期刊稿件','wordPrevious','btn','',running):'')+'</div>'+
    (draft?'<p class="small"><span>本次稿件</span> · <span data-verbatim>'+esc(draft.title)+'</span></p><div class="actions">'+
      dataButton+'</div>':'<p class="small">支持 .docx。粘贴的文本会先保存为 Word。</p>')
  : '<div class="actions">'+dataButton+
    btn(p.sourceNotes?'编辑研究说明':'粘贴数据与研究说明','stationNotes','btn','',running)+'</div>'+
    '<p class="small">支持 CSV、TSV、XLSX、TXT、Markdown、JSON、PDF 和 DOCX。</p>'+
    (p.sourceNotes?'<details><summary>已保存的研究说明</summary><div data-verbatim>'+noteBlock(p.sourceNotes)+'</div></details>':'');
 const attached=p.materials.length?'<ul class="station-attachments">'+p.materials.map(file => '<li><span data-verbatim>'+esc(file.name)+
  '</span>'+btn('查看','stationDataRead','link',file.id)+btn('移除','stationDataRemove','link',file.id,running)+'</li>').join('')+'</ul>':'';
 const skipped=importingData?.skipped?.length?'<details class="station-import-skipped"><summary><span>未能导入</span> · '+importingData.skipped.length+
  '</summary><ul>'+importingData.skipped.map(item => '<li><strong data-verbatim>'+esc(item.name)+'</strong> · <span>'+esc(item.reason)+'</span></li>').join('')+'</ul></details>':'';
 const hasInput = manuscript ? Boolean(draft) : Boolean(p.sourceNotes||p.materials.length);
 const hasCorpus = Boolean(t?.corpus.some(row => row.file));
 const active = t && flowJobs.get('word'+t.id);
 const action = active ? (wordModelStops.has(t.id)?btn('停止本次任务','wordStop'):'') :
  btn(manuscript?'优化手稿并生成新 Word':'按期刊要求生成 Word','stationWrite','primary','',running||importingData?.pending||!hasInput||!hasCorpus);
 return '<section class="box"><div class="sect"><h2>论文优化</h2></div><div class="station-toggle">'+
  btn('现有数据','stationMode',manuscript?'btn':'btn active','data',running)+
  btn('现有手稿','stationMode',manuscript?'btn active':'btn','draft',running)+'</div>'+source+attached+skipped+
  '<div class="actions">'+action+
  (!manuscript&&t?btn('设置作者','stationByline','link','',running):'')+'</div>'+
  (!hasCorpus?'<p class="small">准备至少一篇同刊全文后可开始。</p>':'')+
  statusText(importing?.text||active||t?.wordStatus)+'</section>';
}
function workPage() {
 const p=paper(), t=currentTarget(p), draft=activePaperDraft(t);
 return '<header class="station-hero"><div><h1>'+esc(p.name)+'</h1><p>确认投稿期刊，准备语料，再从数据或手稿生成 Word 版本。</p></div>'+
  btn('重命名','stationRename')+'</header><div class="station-columns"><div class="station-stack">'+
  journalPanel(p,t?.unassigned?null:t)+corpusPanel(t?.unassigned?null:t)+sourcePanel(p,t,draft)+stationApprovalPanel(t)+'</div><div class="station-stack"><section class="box">'+
  '<div class="sect"><h2>稿件版本</h2></div>'+versionList(t,draft)+'</section>'+
  (t&&!t.unassigned&&draft?'<details class="box"><summary>审稿意见</summary>'+reviewPanel(p,t)+'</details>':'')+'</div></div>';
}
function modelPage() {
 const connect = db.providers.some(p => p.format==='codexCLI') ? '' : btn('接入本机 Codex','stationCodex');
 const services = db.providers.map(p => {
  const local = p.format === 'codexCLI';
  const models = p.models.map(model => option(model,model,false)).join('');
  return '<section class="box providerCard"><div class="sect"><div><h2>'+esc(p.name)+'</h2><p class="small">'+
   esc(formats[p.format])+'</p></div><div class="actions">'+btn('获取模型','stationFetchModels','btn',p.id)+
   (local?btn('定位 Codex','stationLocate','btn',p.id):btn('设置 API 密钥','stationKey','btn',p.id)+
   (p.legacy?btn('复制旧版密钥','stationOldKey','link',p.id):''))+
   btn('编辑','stationProvider','link',p.id)+btn('移除','stationRemoveProvider','link',p.id)+'</div></div>'+
   '<code>'+esc(p.base)+'</code>'+(local?'<p class="small">使用本机已登录的 Codex CLI。</p>':'')+
   '<div class="modelIds">'+p.models.map(m => '<span>'+esc(m)+'</span>').join('')+'</div>'+
   (models?'<div class="actions"><select aria-label="选择测试模型" id="test-'+esc(p.id)+'">'+models+'</select>'+
    btn('测试连接','stationTest','btn',p.id,modelTests.get(p.id)?.pending)+'</div>':'<p class="small">获取模型目录或编辑服务商以添加模型 ID。</p>')+
   statusText([catalogMessages.get(p.id),modelTests.get(p.id)?.text].filter(Boolean).join('\n'))+'</section>';
 }).join('');
 return '<div class="heading"><h1>模型服务</h1><div class="actions">'+connect+btn('添加模型服务','stationProvider','primary')+
  '</div></div><p class="sub">配置 API 或本机 Codex。API 密钥保存在本机钥匙串。模型在启动任务时选择。</p>'+services;
}
function publisherPage() {
 // The shared access cards expose the login, verification and network controls.
 const configured = publishers().filter(p => p.id !== openIndex.id);
 const listing = configured.map(p => '<section class="box"><div class="sect"><div><h2>'+esc(p.name)+'</h2><p class="small">'+
  esc([accessModes[p.mode],networkName(p),publisherSessionLabel(p)].filter(Boolean).join(' · '))+'</p></div>'+
  btn('编辑','pubEdit','btn',p.id)+'</div><p class="small">'+esc(loginURL(p))+'</p><div class="actions">'+
  btn('打开登录窗口','pubLogin','btn',p.id)+btn('核验登录状态','pubVerify','btn',p.id)+
  (p.id==='elsevier'?btn('设置全文 API 密钥','pubKey','link',p.id):'')+btn('移除','stationRemovePublisher','link',p.id)+
  '</div></section>').join('');
 return '<div class="heading"><h1>论文提供商</h1>'+btn('添加提供商','pubEdit','primary')+'</div>'+
  '<p class="sub">绑定机构、网站账号或本机网络，用于访问有权获取的全文。</p>'+
  statusText(paperJob?.status)+'<section class="box"><h2>公开期刊目录</h2><p class="small">通过 Crossref 和 Europe PMC 查刊，并下载可获取的开放全文。</p></section>'+
  listing+'<div class="settings-tabs">'+btn(showNetworks?'收起网络设置':'配置访问网络','stationNetworks')+'</div>'+
  (showNetworks?'<section class="box"><div class="sect"><h2>访问网络</h2><div class="actions">'+
   btn('刷新系统 VPN','vpnRefresh')+btn('添加网络','vpnEdit')+'</div></div>'+noteBlock(inventoryMessage)+
   networks().map(n => '<div class="line"><span>'+esc(n.name)+'</span>'+btn('编辑','vpnEdit','btn',n.id)+
    btn('移除','vpnRemove','link',n.id)+'</div>').join('')+'</section>':'');
}
function stationLanguagePage() {
 return languagePage()+'<p class="small">简体中文、繁體中文、英语、德语、西班牙语、日语和韩语内置。法语、葡萄牙语、意大利语和俄语首次使用时由所选模型准备，之后可离线切换。</p>';
}
function stationFeedbackPage() {
 return '<section class="box"><p>'+feedbackAddress+'</p>'+btn('写反馈','stationFeedback','primary')+'</section>';
}
function stationFeedbackForm() {
 actionForm('意见反馈',noteBlock('收件人　'+feedbackAddress)+field('subject','主题',interfaceLabel('相析-论文工作站反馈'),'text',true)+
  longField('body','问题、建议或复现步骤'), values => {
   if (!values.body) throw Error('请填写反馈内容。');
   if (native) send('composeFeedback',values);
   else window.location.href='mailto:'+feedbackAddress+'?subject='+encodeURIComponent(values.subject)+'&body='+encodeURIComponent(values.body);
  },'在邮件应用中打开');
}
function render() {
 if (!db) return;
 indexUserText();
 const scrolling = app.querySelector('main')?.scrollTop || 0;
 for (const panel of app.querySelectorAll('details[data-corpus-panel]')) {
  const key=panel.dataset.corpusPanel;
  if (panel.open) openCorpusPanels.add(key);
  else openCorpusPanels.delete(key);
 }
 const p = paper();
 const navigation = Object.entries(views).map(([key,label]) => '<button type="button" class="nav '+(key===view?'active':'')+
  '" data-a="nav" data-id="'+key+'" '+(key===view?'aria-current="page"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">'+
  navIcons[key]+'</svg>'+label+'</button>').join('');
 app.innerHTML = '<aside class="station-rail"><div class="station-brand"><img src="xiangxi.svg" alt=""><div><strong>相析</strong><span>论文工作站</span></div></div>'+
  '<nav aria-label="应用导航">'+navigation+'</nav><div class="bottom">'+saveIndicator()+
  (window.xiangxiWindows?btn(stationBackupBusy?'正在备份…':'备份到桌面','stationBackup','link','',stationBackupBusy):'')+'<span>'+esc(stationVersion)+'</span></div></aside>'+
  '<main class="main station-main"><div class="station-toolbar"><strong>'+views[view]+'</strong>'+(['work','screen'].includes(view)
   ?'<div class="actions"><label>论文<select id="stationPaper" aria-label="切换论文">'+db.papers.map(item => option(item.id,item.name,item===p)).join('')+
    '</select></label>'+btn('＋ 新建论文','stationNew')+'</div>':'')+'</div><div class="page station-page">'+
  ({work:workPage,screen:()=>stationScreenPage(p),models:modelPage,publishers:publisherPage,language:stationLanguagePage,feedback:stationFeedbackPage}[view]())+'</div></main>';
 app.querySelector('main').scrollTop = scrolling;
 document.title=interfaceLabel('相析-论文工作站');
 localizeInterface(app);
}

function paperName(p) {
 form(p?'重命名论文':'新建论文',field('name','论文名称',p?.name,'text',true), values => {
  named(values.name,db.papers,p?.id);
  if (p) p.name=values.name;
  else {
   const created=record(values.name);
   db.papers.push(created);
   db.active=created.id;
  }
 });
}
function editJournal(p, target, identity) {
 const existing = identity && p.paperTargets.find(t => t!==target && !t.unassigned &&
  (compactName(t.name)===compactName(identity.name)||t.issns?.some(issn => identity.issns.includes(issn))));
 if (existing) {
  p.currentTarget=existing.id;
  save();
  toast('已切换到现有目标期刊。');
  return;
 }
 const name=identity?.name||target.name;
 const source=identity?.publisher||target.publisher;
 const markers=Object.entries(paperMarkerNames).map(([key,label]) => option(key,label,key===target?.marker)).join('');
 const t=target||p.paperTargets.find(item => item.unassigned);
 form(target?'期刊设置':'确认 '+name,
  '<p class="small">'+esc(publishers().find(provider => provider.id===source)?.name||'')+
  (identity?.issns?.length?' · ISSN '+esc(identity.issns.join(' / ')):'')+'</p>'+
  '<label>稿件语言<select name="lang">'+['英文','中文'].map(lang => option(lang,lang,lang===(target?.lang||'英文'))).join('')+
  '</select></label>'+field('count','目标语料篇数（1–15）',target?.count||3,'number',true)+
  '<label>正文引文格式<select name="marker">'+option('','从样刊提取',!target?.marker)+markers+'</select></label>'+
  field('style','CSL 样式标识（选填）',target?.style)+longField('guide','投稿要求（选填）',target?.guide),
  values => {
   const count=Number(values.count);
   if (!Number.isInteger(count)||count<1||count>15) throw Error('请填写 1 至 15 篇。');
   if (values.style&&!/^[a-z0-9][a-z0-9-]{0,180}$/.test(values.style)) throw Error('请填写 CSL 文件名中的样式标识。');
   const chosen=t||newPaperTarget(name);
   if (values.guide!==chosen.guide) delete chosen.guideSource;
   if (values.lang!==chosen.lang) delete chosen.writing;
   Object.assign(chosen,{...values,...identity,name,publisher:source,count,unassigned:false});
   for (const draft of chosen.drafts) { draft.journal=name; draft.lang=chosen.lang; }
   if (!t) p.paperTargets.push(chosen);
   p.currentTarget=chosen.id;
   p.paperPreference=source;
  }, element => {
   element.elements.count.min=1;
   element.elements.count.max=15;
   element.querySelector('.primary').textContent=target?'保存':'确认投稿期刊';
   if (target) {
    element.querySelector('.formerror').insertAdjacentHTML('beforebegin','<button type="button" class="btn" id="journalProvider">更换提供商</button>');
    element.querySelector('#journalProvider').onclick=() => journalPicker(p,target,choice => editJournal(p,target,choice));
   }
  });
}
async function refreshGuide(t) {
 const ai=selectedAI('corpus');
 const source=await askBatch('journalGuide',{query:t.name});
 const value=await flowAI('authorGuide',ai,{journal:t.name,url:source.url,text:source.text});
 t.guide=requireText(value.guide,'投稿须知');
 t.guideSource=source.url;
 t.guideDate=localDay();
 save(false);
}
function acquire(t, downloads) {
 if (busy(t)) return;
 const c=scope();
 void flowJob(t.id, async progress => {
  let summary='', guideStatus='';
  try {
   if (downloads&&t.corpus.filter(row => row.file).length<t.count) {
    summary=await collectJournal(c,t,progress,()=>!corpusStops.has(t.id));
   }
   if (corpusStops.has(t.id)) {
    t.status='已停止后续下载。已归档全文可继续使用。';
    return;
   }
   if (!t.corpus.some(row => row.file)) {
    t.status=summary||'请先下载或补入同刊全文。';
    return;
   }
   selectedAI('corpus');
   if (downloads&&!t.guide) {
    progress('正在查找官方投稿须知…');
    try { await refreshGuide(t); }
    catch (error) { guideStatus=error.message; }
   }
   if (corpusStops.has(t.id)) { t.status='已停止。已归档全文可继续使用。'; return; }
   await studyCorpus(c,t,progress,()=>!corpusStops.has(t.id));
   const writing=await learnJournalWriting(t,progress,()=>!corpusStops.has(t.id));
   const report='已从 '+writing.n+' 篇同刊全文学习措辞与句式，统计 '+writing.sections.length+' 类章节的篇幅。';
   t.status=[summary,report,guideStatus].filter(Boolean).join('\n');
  } catch (error) {
   t.status=[summary,guideStatus,error.message].filter(Boolean).join('\n');
   if (corpusStops.has(t.id)) return;
   throw error;
  } finally {
   corpusStops.delete(t.id);
   save(false);
  }
 });
}
function attachSample(t) {
 actionForm('补入同刊 PDF',
  field('doi','文章 DOI（用于核对期刊）')+field('title','文章题名（无 DOI 时填写）')+
  '<label class="tick"><input type="checkbox" name="confirmed">无 DOI 时，我已核对文章题名与出版期刊</label>',
  values => {
   if (!values.doi&&(!values.title||!values.confirmed)) throw Error('请填写 DOI，或核对同刊信息后填写文章题名。');
   queueMicrotask(() => flowJob(t.id, async progress => {
    let metadata={title:values.title,journal:t.name,verifiedJournal:t.name,source:'手动确认'};
    if (values.doi) {
     progress('正在核对 DOI 与期刊…');
     metadata=await askBatch('verifyPaper',{query:values.doi});
     if (!sameJournal(t,metadata)||!eligiblePaper(metadata)) throw Error('该 DOI 对应的题录与目标期刊不匹配，或属于更正等通知。');
    }
    if (!eligiblePaper(metadata)) throw Error('更正或撤稿通知无法作为语料。');
    if (t.corpus.some(row => row.file&&samePaper(row,metadata))) throw Error('已归档这篇全文。');
    const selected=await askBatch('stationSelectCorpus',{});
    if (!selected) return;
    if (!selected.note?.trim()) throw Error('PDF 没有可读文本，请导入带文本层的版本。');
    if (!corpusAdd(t,{...metadata,file:selected.file})) throw Error('当前语料库无法添加该全文。');
    t.status='已补入同刊全文。';
    save(false);
   }));
  },'选择 PDF');
}
function draftTarget(p) {
 const current=currentTarget(p);
 if (current) return current;
 const created={...newPaperTarget('待选期刊'),unassigned:true};
 p.paperTargets.push(created);
 p.currentTarget=created.id;
 return created;
}
async function importWord(p, t) {
 if (wordImports.get(p.id)?.pending) return;
 wordImports.set(p.id,{pending:true,text:'请在文件选择窗口中选择 .docx。'});
 render();
 try {
  const result=await askBatch('wordLink',{});
  wordImports.delete(p.id);
  if (!result) return;
  const target=t||draftTarget(p);
  const draft=wordDraft(result.name,result.file,target.lang,result.rows);
  Object.assign(draft,{wordLink:result.link,sourceFile:result.file,sourceName:result.name,journal:target.name,original:true});
  target.drafts.push(draft);
  target.activeDraft=draft.id;
  p.sourceMode='draft';
  target.wordStatus='已导入原稿。';
  save(false);
 } catch(error) {
  wordImports.set(p.id,{text:'导入 Word 失败。'+error.message});
 } finally {
  render();
 }
}
function pasteWord(p, t) {
 actionForm('粘贴手稿文本',field('title','稿件标题',p.name,'text',true)+longField('text','正文'), values => {
  const title=requireText(values.title,'稿件标题');
  const body=requireText(values.text,'手稿正文');
  if (contextBytes(body)>180000) throw Error('请将较长的手稿存为 .docx 后导入。');
  queueMicrotask(async () => {
   try {
    const lines=body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const paragraphs=[{style:'Title',runs:[{text:title}]},...lines.map(text => ({runs:[{text}]}))];
    const result=await askBatch('wordCreate',{document:{paragraphs}});
    const target=t||draftTarget(p);
    const draft=wordDraft(title,result.file,target.lang,result.rows);
    Object.assign(draft,{sourceFile:result.file,journal:target.name,original:true});
    target.drafts.push(draft);
    target.activeDraft=draft.id;
    target.wordStatus='粘贴的手稿已存为 Word。';
    save();
   } catch(error) { toast(error.message); }
  });
 },'存为 Word');
}
async function importData(p) {
 if (dataImports.get(p.id)?.pending) return;
 const previous=dataImports.get(p.id);
 dataImports.set(p.id,{pending:true});
 render();
 try {
  const result=await askBatch('stationSelectData',{});
  if (!result) {
   if (previous) dataImports.set(p.id,previous);
   return;
  }
  for (const item of result.entries) {
   if (!p.materials.some(file => file.name===item.name&&file.text===item.text)) p.materials.push({...item,id:uid()});
  }
  dataImports.set(p.id,{skipped:result.skipped});
  save(false);
 } finally {
  if (dataImports.get(p.id)?.pending) dataImports.delete(p.id);
  render();
 }
}
function beginPaper(p, t) {
 const c=scope();
 if (p.sourceMode==='draft') {
  const draft=activePaperDraft(t);
  if (!draft) throw Error('请先导入手稿。');
  stationRevisionForm(c,t,draft);
  return;
 }
 const inputs=p.materials.map(file => ({name:file.name,text:file.text}));
 const research={project:p.name,system:p.name,systemGoal:p.sourceNotes,background:'',
  experiments:inputs.map(file => ({purpose:file.name,results:[{source:file.name,text:file.text}]}))};
 if (!p.sourceNotes&&!inputs.length) throw Error('请先导入数据或填写研究说明。');
 if (contextBytes(JSON.stringify(research))>96_000) throw Error('本次写作材料超过 96 KB，请先整理需要写入论文的结果。');
 stationTaskForm('从现有数据生成论文',longField('feedback','写作重点（选填）')+
  field('topic','公开检索关键词（选填）')+
  '<p class="small">填写关键词时会查询公开文献目录，仅使用所填写的检索词。缺失的数据会标为待补充。</p>',
  Object.keys(stationRoles),(values,models) => {
   queueMicrotask(() => stationGenerate(c,p,t,values.feedback,research,values.topic,models).catch(error => toast(error.message)));
  },'生成 Word');
}
function setByline(t) {
 const selected=selectedAuthors(t);
 form('设置本稿作者',longField('names','作者署名（每行一位）',selected.map(author => author.name).join('\n'))+
  field('affiliation','共同单位（选填）',selected[0]?.affiliation),
  values => {
   t.authors=values.names.split(/\r?\n/).map(name => name.trim()).filter(Boolean).map(name => {
    const existing=db.authors.find(author => author.name===name&&author.affiliation===values.affiliation);
    if (existing) return existing.id;
    const author={id:uid(),name,affiliation:values.affiliation};
    db.authors.push(author);
    return author.id;
   });
  });
}
async function testModel(id) {
 const model=document.getElementById('test-'+id)?.value;
 if (!model) return;
 modelTests.set(id,{pending:true,text:'正在请求 '+model+'…'});
 render();
 try {
  const result=await flowAI('paperStationTest',{provider:id,model},{test:'连接测试'});
  if (result.ok!==true) throw Error('模型回复与测试格式不匹配。');
  modelTests.set(id,{text:model+' · 连接正常'});
 } catch(error) {
  modelTests.set(id,{text:'测试未通过：'+error.message});
 }
 render();
}
app.addEventListener('change', event => {
 const target=event.target;
 if (target.id==='interfaceLanguage'&&Object.hasOwn(interfaceLanguages,target.value)) {
  const code=target.value;
  target.value=interfaceLocale();
  if (flowJobs.has('interfacePack')) return;
  if (extraLanguages.includes(code)&&!db.providers.length&&interfaceCatalogue.some(row=>!db.languagePacks[code]?.[row[0]])) {
   toast('请先在模型服务接入服务商。');
   return;
  }
  void switchInterface(code).catch(error=>toast(error.message));
  return;
 }
 if (target.id==='stationPaper') { db.active=target.value; save(); return; }
 if (view==='screen'&&stationScreenChange(paper(),target)) return;
 const use=target.dataset.use;
 if (use!=='corpus') return;
 if (target.dataset.picker==='provider') {
  const p=db.providers.find(item => item.id===target.value);
  db.aiChoices[use]={provider:p?.id||'',model:p?.models?.[0]||''};
 } else if (target.dataset.picker==='model') db.aiChoices[use].model=target.value;
 save();
});
dialog.addEventListener('change', event => {
 const target=event.target;
 if (target.dataset.use!=='interfacePack') return;
 if (target.dataset.picker==='provider') {
  const provider=db.providers.find(item=>item.id===target.value);
  db.aiChoices.interfacePack={provider:provider?.id||'',model:provider?.models[0]||''};
  const select=dialog.querySelector('select[data-use="interfacePack"][data-picker="model"]');
  select.innerHTML=option('','选择模型',!provider?.models.length)+(provider?.models||[]).map((model,i)=>option(model,model,i===0)).join('');
  select.disabled=!provider?.models.length;
 } else if (target.dataset.picker==='model') db.aiChoices.interfacePack.model=target.value;
});
app.addEventListener('click', async event => {
 const button=event.target.closest('button[data-a]');
 if (!button||!db) return;
 const {a,id}=button.dataset;
 const p=paper(), c=scope(), t=currentTarget(p), d=activePaperDraft(t);
 try {
  switch (a) {
   case 'retrySave': save(false); return;
   case 'stationBackup':
    if (!stationBackupBusy&&window.xiangxiWindows) {
     stationBackupBusy=true; render();
     try {send('workspaceBackup',{mode:'desktop',state:db});}
     catch(error) {stationBackupBusy=false; render(); throw error;}
    }
    return;
   case 'nav':
    if (id in views) { view=id; render(); app.querySelector('main').scrollTop=0; }
    return;
   case 'stationNew': paperName(); return;
   case 'stationRename': paperName(p); return;
   case 'stationJournal': journalPicker(p,null,choice => editJournal(p,null,choice)); return;
   case 'stationJournalEdit': if (t&&!busy(t)) editJournal(p,t); return;
   case 'stationTarget': p.currentTarget=id; save(); return;
   case 'stationCorpus': if (t) acquire(t,t.corpus.filter(row=>row.file).length<t.count); return;
   case 'stationStudy': if (t) acquire(t,false); return;
   case 'stationCorpusStop':
    if (t) {
     corpusStops.add(t.id);
     if (paperJob?.corpusOnly) send('paperCancel',{token:paperJob.token});
     render();
    }
    return;
   case 'stationGuide':
    if (t&&!busy(t)) void flowJob('guide'+t.id, async progress => {
     progress('正在获取官方投稿须知…');
     try { await refreshGuide(t); t.status='已提取官方投稿须知。'; }
     catch(error) { t.status=error.message; throw error; }
     finally { save(false); }
    });
    return;
   case 'stationGuideSource': if (t?.guideSource) send('stationOpenURL',{url:t.guideSource}); return;
   case 'stationAttach': if (t&&!busy(t)) attachSample(t); return;
   case 'paperCorpusOpen': {
    const sample=t?.corpus.find(item => item.id===id);
    if (sample?.file) send('openReference',{file:sample.file});
    return;
   }
   case 'stationMode': p.sourceMode=id; save(); return;
   case 'stationData': await importData(p); return;
   case 'stationFeedback': stationFeedbackForm(); return;
   case 'stationNotes':
    form('研究数据与说明',longField('notes','研究问题、方法、关键数值与单位',p.sourceNotes), values => {
     if (contextBytes(values.notes)>96000) throw Error('研究说明超过 96 KB，请先整理需要写入论文的数据。');
     p.sourceNotes=values.notes;
    });
    return;
   case 'stationDataRead': {
    const item=p.materials.find(file => file.id===id);
    if (item) actionForm(item.name,'<label>已提取文本<textarea readonly rows="12">'+esc(item.text)+'</textarea></label>',()=>{},'关闭');
    return;
   }
   case 'stationDataRemove':
    p.materials=p.materials.filter(file => file.id!==id); save(); return;
   case 'stationWordLink': await importWord(p,t); return;
   case 'stationPasteWord': pasteWord(p,t); return;
   case 'stationByline': if (t) setByline(t); return;
   case 'stationWrite': if (t&&!busy(t)) beginPaper(p,t); return;
   case 'stationScreenRun': stationScreenForm(p); return;
   case 'stationScreenStop': screeningStops.get(p.id)?.abort(); return;
   case 'stationScreenRevise': stationScreenRevise(p,id); return;
   case 'stationApprove': if (t) stationConfirmItem(c,t,id); return;
   case 'stationReject': {
    const {item}=stationApprovalRecord(t,id);
    if (item&&!busy(t)) {item.state='skipped';save();}
    return;
   }
   case 'stationVersion': case 'paperVersion': if (t) { t.activeDraft=id; p.sourceMode='draft'; save(); } return;
   case 'wordPrevious': if (t) previousWord(c,t); return;
   case 'wordStop': if (t) stopWordModel(t.id); return;
   case 'wordView': case 'wordOpen': case 'wordExport':
    if (d) { await ensureWord(d); wordAction(a==='wordView'?'wordPreview':a,c,t,d); }
    return;
   case 'stationProvider': editProvider(id); return;
   case 'stationRemoveProvider': removeProvider(id); return;
   case 'stationKey': send('credential',{provider:id}); return;
   case 'stationOldKey': send('stationCopyKey',{provider:id}); return;
   case 'stationFetchModels': fetchCatalog(id); return;
   case 'stationLocate': send('locateCodex',{provider:id}); return;
   case 'stationTest': await testModel(id); return;
   case 'stationCodex': {
    const service={...servicePresets.codex,id:uid()};
    db.providers.push(service);
    save();
    fetchCatalog(service.id);
    return;
   }
   case 'stationRemovePublisher': {
    const provider=publishers().find(item => item.id===id);
    if (!provider) return;
    if (db.papers.some(item => item.paperTargets.some(target => target.publisher===id))) throw Error('请先替换使用此提供商的目标期刊设置。');
    actionForm('移除 '+provider.name,'',()=>{ db.publishers=db.publishers.filter(item => item.id!==id); },'移除');
    return;
   }
   case 'stationNetworks': showNetworks=!showNetworks; render(); if (showNetworks) send('vpnServices'); return;
   default:
    if (a.startsWith('review')&&t) reviewClick(a,id,p,t);
    else accessClick(a,id);
  }
 } catch(error) { toast(error.message); }
});
window.receiveNative=(type,value) => {
 switch (type) {
  case 'load':
   try { loadStation(value); }
   catch(error) { db=undefined; app.textContent='论文工作区无法打开，原文件已保留。'+error.message; }
   return;
  case 'loadError': app.textContent='打开论文工作区失败。'+value; return;
  case 'saved': saveReceipt(true,value); return;
  case 'backupFinished': stationBackupBusy=false; render(); toast(value); return;
  case 'saveError': saveReceipt(false,value); return;
  case 'error':
  case 'providerNotice': toast(value); return;
  case 'codexLocated': fetchCatalog(value); return;
  case 'modelList': case 'modelListError': receiveCatalog(type,value); return;
  case 'publisherSession': {
   const provider=publishers().find(item => item.id===value.vendor);
   if (provider) { provider.sessionStatus=value.state; provider.sessionTime=Date.now(); save(view==='publishers'); }
   return;
  }
  case 'wordCancelRequest': stopWordModel(value.target); return;
  case 'wordRevisionRequest': {
   const t=journalObject(value,value.target), d=t?.drafts.find(item => item.id===value.draft);
   if (d) {
    if (!busy(t)) {
     send('wordPreviewStatus',{draft:d.id,text:'请在论文工作台选择本次改稿的模型。',busy:false});
     send('stationFocus');
    }
    try {stationRevisionForm(value,t,d,value.feedback);}
    catch(error) {send('wordPreviewStatus',{draft:d.id,text:error.message,busy:false});toast(error.message);}
   }
   return;
  }
  case 'modelUsage': return;
  default:
   accessEvent(type,value);
   if (type==='vpnServices'&&view==='publishers') render();
   return;
 }
};
bindInterface();
if (native) send('load');
else loadPreview('xiangxi-paper-station-preview');
