const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const modal = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const sections = {
  room: ['我的房间', 'MY ROOM', '⌂'],
  books: ['书架', 'BOOKSHELF', '▤', '▤'],
  records: ['唱片架', 'RECORDS', '◉', '◉'],
  mind: ['镜子', 'MY MIND', '◇', '◇'],
  inbox: ['信箱', 'INBOX', '✉', '✉'],
  desk: ['工作台', 'MY AGENT', '✧', '✧'],
  settings: ['设置', 'SETTINGS', '⚙']
};
const taskLabels = { scheduled: '计划中', paused: '已暂停', completed: '已完成', cancelled: '已取消', failed: '待处理',
  succeeded: '成功', skipped: '未触发' };
const mindLabels = { pending: '待确认', confirmed: '已确认', corrected: '已修正' };
const inboxLabels = { pending: '待确认', accepted: '已确认', rejected: '已拒绝' };
let state;
let draftRoom;
let query = '';
let category = '';
let loading = false;
let syncing = false;
let toastTimer;
let sceneView;
let roomModule;
let night = false;
let entering = false;
let lastRenderedPage;
let recordOnDeck;
let shelfDrag;
let suppressShelfClick = false;
const roomNames = { fern:'蕨绿', dusk:'暮紫', sand:'暖砂' };
const sectionHints = { books:'本书', records:'张唱片', mind:'条认知', inbox:'封未读', desk:'项定时任务' };
const shelfColors = ['#906052','#53675e','#785b6a','#a5865a','#55536e','#637787','#a16d49','#755446'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}
function page() {
  const key = location.hash.slice(1).split('/')[0];
  return Object.hasOwn(sections, key) ? key : 'room';
}
const time = value => value ? new Date(value).toLocaleString('zh-CN', { month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit' }) : '';
const unread = () => state.inbox.filter(item => !item.readAt).length;
const button = (label, data, kind = '') => '<button type="button" class="' + kind + '" ' + data + '>' + esc(label) + '</button>';
const action = (label, type, verb, id, kind = 'small') =>
  button(label, 'data-action="' + type + '" data-verb="' + verb + '" data-id="' + esc(id) + '"', kind);
const options = (choices, selected) => choices.map(option => {
  const [value, label] = Array.isArray(option) ? option : [option, option];
  return '<option value="' + esc(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
}).join('');
const empty = (title, body) => '<div class="card empty"><h2>' + esc(title) + '</h2><p>' + esc(body) + '</p></div>';
const pill = (label, pending = false) => '<span class="pill' + (pending ? ' pending' : '') + '">' + esc(label) + '</span>';

function tell(message) {
  toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 4300);
}
async function request(path, body) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error((await response.json()).error);
  return response.json();
}
async function mutate(path, body, message, redraw = true) {
  if (loading) return false;
  loading = true;
  try {
    state = await request('/api/' + path, body);
    if (redraw) render();
    if (message) tell(message);
    return true;
  } catch (error) {
    tell(error.message);
    return false;
  } finally {
    loading = false;
  }
}

function evidence(sources = []) {
  if (!sources.length) return '';
  return '<div class="evidence">' + sources.map(source => {
    if (source.type === 'asset') {
      const item = state.assets.find(asset => asset.id === source.id);
      if (item) return '<a href="#' + (item.type === 'book' ? 'books' : 'records') + '/' + esc(item.id) + '">↗ ' + esc(source.label) + '</a>';
      return '<span>已移除的收藏 · ' + esc(source.label) + '</span>';
    }
    if (source.type === 'mind' && state.mind.some(item => item.id === source.id && !item.deletedAt)) {
      return '<a href="#mind/' + esc(source.id) + '">↗ ' + esc(source.label) + '</a>';
    }
    return '<span>' + esc(source.label) + '</span>';
  }).join('') + '</div>';
}

function heading(key, description, controls = '') {
  return '<div class="page-head"><div><p class="eyebrow">' + sections[key][1] + '</p><h1>' + sections[key][0] +
    '</h1><p>' + esc(description) + '</p></div><div class="toolbar">' + controls + '</div></div>';
}
function renderNav() {
  nav.innerHTML = Object.entries(sections).filter(([key]) => key !== 'settings').map(([key, [label,,icon]]) =>
    '<a href="#' + key + '"' + (page() === key ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + icon +
    '</span>' + label + (key === 'inbox' && unread() ? '<span class="count">' + unread() + '</span>' : '') + '</a>').join('');
}
function roomCounts() {
  return {
    books: state.assets.filter(asset => asset.type === 'book').length,
    records: state.assets.filter(asset => asset.type === 'record').length,
    mind: state.mind.filter(item => !item.deletedAt).length,
    inbox: unread(),
    desk: state.tasks.filter(item => item.status === 'scheduled').length
  };
}
function renderRoom() {
  const room = draftRoom || state.room;
  const counts = roomCounts();
  const controls = draftRoom ? button('取消', 'data-room="cancel"') + button('保存布局', 'data-room="save"', 'primary') :
    button('布置房间', 'data-room="edit"', 'room-edit');
  const objects = room.furniture.filter(item => item.visible).map(item => {
    const [name,,icon] = sections[item.key];
    return `<button type="button" class="furniture" data-furniture="${item.key}" style="left:${item.x}%;top:${item.y}%" aria-label="${name}"><span class="fallback-icon" aria-hidden="true">${icon}</span><span class="pin" aria-hidden="true">+</span><span class="tag">${name}${counts[item.key] ? ' · ' + counts[item.key] : ''}</span></button>`;
  }).join('');
  const index = Object.keys(counts).map(key => {
    const [name,,icon] = sections[key];
    return `<button type="button" data-room-link="${key}" class="room-index-link"><span class="room-index-icon" aria-hidden="true">${icon}</span><span>${name}</span><small>${counts[key]} ${sectionHints[key]}</small><span class="index-arrow" aria-hidden="true">↗</span></button>`;
  }).join('');
  const editor = `<div class="room-editor"><label class="theme-label">墙面主题 <select id="theme">${options(Object.entries(roomNames), room.theme)}</select></label><div class="room-switches">${room.furniture.map(item =>
    `<label><input type="checkbox" data-visible="${item.key}" ${item.visible ? 'checked' : ''}>${sections[item.key][0]}</label>`).join('')}</div><p>拖动热点移动家具。也可用方向键微调。</p></div>`;
  return `<div class="room-layout">
    <section class="room-intro" aria-label="房间索引">
      <div class="room-intro-title"><p class="eyebrow">MY ROOM</p><h1>我的房间<span>.</span></h1><p class="room-lede">给读过的书、听过的唱片，<br>还有自己的想法，留个位置。</p></div>
      ${draftRoom ? editor : `<div class="room-index" aria-label="房间物件">${index}</div>`}
      <div class="room-intro-controls toolbar">${controls}</div>
    </section>
    <section class="room-exhibit" aria-label="可交互的房间">
      <div class="room-bar"><div><i aria-hidden="true"></i><strong>${draftRoom ? '布置模式' : '私人空间'}</strong><small>${roomNames[room.theme]}</small></div>
        <button type="button" class="light-switch" data-room="light" aria-pressed="${night}"><span aria-hidden="true">${night ? '☾' : '☼'}</span> ${night ? '夜间' : '日间'}</button></div>
      <div class="scene${draftRoom ? ' editing' : ''}${night ? ' night' : ''}" data-theme="${room.theme}">
        <div class="room-fallback" aria-hidden="true"><div class="wall-a"></div><div class="wall-b"></div><div class="window"></div><div class="plinth"></div><div class="floor"></div><div class="rug"></div></div>${objects}
      </div>
      <div class="room-caption"><span>${draftRoom ? '选择或移动家具' : '点选家具，进入收藏与记忆'}</span></div>
    </section>
  </div>`;
}

async function attachRoom(host) {
  try {
    roomModule ||= import('/room.js');
    const { mountRoom } = await roomModule;
    if (!host.isConnected) return;
    sceneView = mountRoom(host, draftRoom || state.room, state.assets, night);
  } catch (error) {
    console.warn('3D room unavailable:', error.message);
  }
}
function enterRoomObject(key) {
  if (!key || draftRoom || entering) return;
  const item = main.querySelector('.furniture[data-furniture="' + key + '"]');
  const scene = item?.closest('.scene');
  if (!scene || reducedMotion.matches) {
    location.hash = key;
    return;
  }
  entering = true;
  scene.style.setProperty('--focus-x',item.style.left);
  scene.style.setProperty('--focus-y',item.style.top);
  scene.classList.add('entering');
  setTimeout(() => {
    if (scene.isConnected && page() === 'room') location.hash = key;
    entering = false;
  }, 210);
}
function shelfColor(asset) {
  const chars = Array.from(asset.category || asset.title);
  return shelfColors[chars.reduce((sum,char) => sum + char.codePointAt(0), 0) % shelfColors.length];
}
function coverArt(asset) {
  const fallback = `<div class="cover-type"><span>${esc(asset.creator)}</span><strong>${esc(asset.title)}</strong><i aria-hidden="true"></i></div>`;
  const img = /^https:\/\//i.test(asset.cover || '') ? `<img src="${esc(asset.cover)}" alt="" loading="lazy" decoding="async">` : '';
  return `<div class="object-cover" style="--binding:${shelfColor(asset)}">${fallback}${img}</div>`;
}
function relatedAssets(asset) {
  if (!asset.category) return '';
  const related = state.assets.filter(item => item.type === asset.type && item.id !== asset.id && item.category === asset.category).slice(0, 3);
  if (!related.length) return '';
  return '<div class="related"><h3>同类收藏</h3>' + evidence(related.map(item => ({ type: 'asset', id: item.id, label: item.title }))) + '</div>';
}
function displayAsset(asset) {
  const isBook = asset.type === 'book';
  const width = asset.pages ? Math.min(61, Math.max(33, 31 + asset.pages / 22)) : 34 + (asset.title.length * 3 % 23);
  return isBook
    ? `<button type="button" class="book-spine" id="item-${esc(asset.id)}" data-asset-open="${esc(asset.id)}" style="--binding:${shelfColor(asset)};--spine:${width}px;--rise:${158 + asset.title.length % 6 * 8}px" aria-label="${esc(asset.title)}"><span>${esc(asset.title)}</span></button>`
    : `<button type="button" class="record-sleeve" id="item-${esc(asset.id)}" data-asset-open="${esc(asset.id)}" aria-label="${esc(asset.title)}"><span class="grooved-disc" aria-hidden="true"></span>${coverArt(asset)}<span class="record-label">${esc(asset.title)}</span></button>`;
}
function renderAssets(key) {
  const isBook = key === 'books';
  const type = isBook ? 'book' : 'record';
  const assets = state.assets.filter(asset => asset.type === type);
  const found = assets.filter(asset => (!category || asset.category === category) &&
    [asset.title,asset.creator,asset.category,asset.note].join(' ').toLowerCase().includes(query.toLowerCase()));
  const categories = [...new Set(assets.map(asset => asset.category).filter(Boolean))].sort();
  const loaded = !isBook && assets.find(item => item.id === recordOnDeck);
  const word = isBook ? '书籍' : '唱片';
  const featured = found[0];
  const spotlight = featured ? `<aside class="catalog-spotlight">
    <p class="eyebrow">最近收录</p>
    <button type="button" class="spotlight-cover" data-asset-open="${esc(featured.id)}" aria-label="打开最近收录的${word}">${coverArt(featured)}</button>
    <h2>${esc(featured.title)}</h2>
    <p>${esc([featured.creator, featured.category].filter(Boolean).join(' · '))}</p>
    ${featured.note ? `<blockquote>${esc(featured.note)}</blockquote>` : ''}
  </aside>` : '';
  const noItems = assets.length ? '没有匹配的收藏。' : '添加第一' + (isBook ? '本书' : '张唱片') + '，让这里开始有你的收藏。';
  return `<a class="back-room" href="#room">← 回到房间</a>
    ${heading(key, isBook ? '从书脊抽出一本书，翻看封面与阅读笔记。' : '翻找封套，看看封面背后的听歌记录。',action('添加' + word,'asset','new',type,'primary'))}
    <div class="toolbar filters"><input id="search" type="search" aria-label="搜索收藏" placeholder="搜索名称、作者、分类或笔记" value="${esc(query)}"><select id="category" aria-label="筛选分类">${options([['','所有分类'],...categories], category)}</select>${loaded ? `<button type="button" class="on-deck" data-asset-open="${esc(loaded.id)}">◉ 唱机上 · ${esc(loaded.title)}</button>` : ''}</div>
    <div id="results" class="collection-layout ${featured ? 'has-spotlight' : ''}"><section class="collection-exhibit ${isBook ? 'book-exhibit' : 'record-exhibit'}">
      <div class="collection-header"><span>${isBook ? '藏书' : '黑胶与专辑'} <small>${found.length} ${isBook ? '本' : '张'}</small></span>${found.length ? '<div class="collection-controls"><button type="button" aria-label="向左浏览" data-shelf-step="-1">←</button><button type="button" aria-label="向右浏览" data-shelf-step="1">→</button></div>' : ''}</div>
      <div class="shelf-track ${isBook ? 'book-track' : 'record-track'}" aria-label="${isBook ? '书脊' : '唱片封套'}">${found.length ? found.map(displayAsset).join('') :
        `<div class="shelf-empty"><span class="empty-sigil" aria-hidden="true">${isBook ? '▤' : '◉'}</span><p>${noItems}</p>${assets.length ? '' : action('添加' + word,'asset','new',type,'small')}</div>`}</div>
    </section>${spotlight}</div>`;
}
function assetDetail(asset, turned = false, onTable = false) {
  const book = asset.type === 'book';
  const source = /^https:\/\//i.test(asset.metadataSource || '') ? `<a class="button small" target="_blank" rel="noreferrer" href="${esc(asset.metadataSource)}">资料来源 ↗</a>` : '';
  dialog(asset.title, `<div class="asset-detail ${book ? 'book-detail' : 'record-detail'}${onTable ? ' placed' : ''}" data-detail-id="${esc(asset.id)}">
    <div class="artifact-stage">
      <div class="artifact ${turned ? 'turned' : ''}"><div class="artifact-front">${coverArt(asset)}</div>
      <div class="artifact-back" style="--binding:${shelfColor(asset)}"><small>${book ? '阅读记录' : '聆听记录'}</small><strong>${esc(asset.title)}</strong><span>${esc(asset.creator)}</span>${asset.note ? `<p>${esc(asset.note)}</p>` : ''}</div></div>
      ${book ? '' : '<div class="deck" aria-hidden="true"><span class="grooved-disc"></span><i></i></div>'}
    </div>
    <div class="artifact-info">
      <div class="toolbar">${pill(asset.status)} ${pill(asset.relationship)} ${asset.rating ? pill(asset.rating + ' / 5') : ''}</div>
      <p class="dim">${esc([asset.creator,asset.category,asset.pages ? asset.pages + ' 页' : ''].filter(Boolean).join(' · '))}</p>
      ${asset.note ? `<p class="personal-note">${esc(asset.note)}</p>` : '<p class="dim">还没有个人笔记。</p>'}
      ${relatedAssets(asset)}
      <div class="toolbar artifact-actions">
        ${button(turned ? '看正面' : '翻到背面','data-artifact-flip aria-pressed="' + turned + '"','small')}
        ${book ? '' : button(onTable ? '收回封套' : '放上唱机','data-artifact-deck aria-pressed="' + onTable + '"','small')}
        ${action('编辑','asset','edit',asset.id,'small')} ${action('删除','asset','delete',asset.id,'small danger')} ${source}
      </div>
    </div></div>`);
}
function renderMind() {
  const entries = state.mind.filter(item => !item.deletedAt);
  return heading('mind', '查看 Agent 基于哪些记录理解你，也可以直接告诉它你的目标和偏好。', action('添加认知','mind','new','','primary')) +
    '<section class="stack">' + (entries.length ? entries.map(item => '<article class="card" id="item-' + esc(item.id) + '"><div class="row start"><div>' +
      pill(item.category) + ' ' + pill(item.kind) + ' ' + pill(mindLabels[item.status], item.status === 'pending') + '<p>' + esc(item.text) +
      '</p></div><div class="toolbar">' + (item.status === 'pending' ? action('确认','mind','confirm',item.id) : '') + action('修正','mind','correct',item.id) +
      action('删除','mind','delete',item.id,'small danger') + '</div></div>' + evidence(item.evidence) + '<small>更新于 ' + time(item.updatedAt) +
      '</small>' + (item.history.length ? '<details><summary>历史版本（' + item.history.length + '）</summary>' +
        item.history.map(entry => '<p>' + esc(entry.text) + ' · ' + time(entry.at) + '</p>').join('') + '</details>' : '') + '</article>').join('') :
    empty('还没有关于你的记录','可以先添加一个目标。为同类收藏打高分后，这里也可能出现有依据的偏好推断。')) + '</section>';
}

function renderInbox() {
  return heading('inbox', '查看主动建议、任务结果和需要你决定的请求。', button('通知设置','data-go="settings"')) +
    '<section class="stack">' + (state.inbox.length ? state.inbox.map(item => '<article class="card" id="item-' + esc(item.id) +
      '"><div class="row start"><div><h2>' + esc(item.title) + '</h2><p>' + esc(item.body) + '</p></div><div class="toolbar">' +
      (item.status !== 'info' ? pill(inboxLabels[item.status], item.status === 'pending') : '') +
      (item.status === 'pending' ? action('查看并确认','inbox','review',item.id) + action('拒绝','inbox','reject',item.id,'small danger') : '') +
      (!item.readAt ? action('标为已读','inbox','read',item.id) : '') + '</div></div>' + evidence(item.evidence) +
      '<small>' + time(item.createdAt) + (item.readAt ? ' · 已读' : ' · 未读') + '</small></article>').join('') :
    empty('信箱还没有来信','确认请求、主动建议和任务结果都会显示在这里。')) + '</section>';
}

function renderDesk() {
  const tasks = state.tasks;
  return heading('desk', '和 Agent 聊聊、查看收藏，或安排稍后运行的任务。', pill(state.modelConfigured ? '已配置模型 API' : '本地规则模式')) +
    '<div class="chat-layout"><section class="card chat-box"><h2>和 Agent 对话</h2><div class="messages" role="log">' +
    (state.chat.length ? state.chat.map(entry => '<article class="bubble ' + entry.role + '"><small>' + (entry.role === 'user' ? '你' : 'Habitat Agent' + (entry.mode === 'fallback' ? ' · 模型暂不可用' : entry.mode === 'model' ? ' · 模型回答' : entry.mode === 'local' ? ' · 本地规则' : '')) +
      '</small><p>' + esc(entry.text) + '</p>' + evidence(entry.evidence) + '</article>').join('') :
      '<div class="bubble"><p>你可以问「你对我有什么了解？」、说「收藏一本书《海边的卡夫卡》」，或说「记住目标：每月读完一本书」。</p></div>') +
    '</div><form class="form" data-form="chat"><textarea name="message" aria-label="写给 Agent" placeholder="写给 Agent…" required maxlength="3000"></textarea><div class="toolbar"><button class="primary">发送</button></div></form></section>' +
    '<section class="card"><div class="row"><h2>后台任务</h2>' + action('创建任务','task','new','','primary small') + '</div><div class="stack task-list">' +
    (tasks.length ? tasks.map(item => '<article class="card"><div class="row start"><h3>' + esc(item.title) + '</h3>' + pill(taskLabels[item.status]) +
      '</div><p class="dim">' + (item.trigger === 'new_asset' ? '有新增收藏时运行' : item.interval ? '每 ' + item.interval + ' 分钟' : '单次执行') +
      (item.status === 'scheduled' ? ' · 下次 ' + time(item.nextRun) : '') + '</p><div class="toolbar">' +
      (item.status === 'scheduled' ? action('暂停','tasks','pause',item.id) : '') + (item.status === 'paused' ? action('恢复','tasks','resume',item.id) : '') +
      (item.status === 'failed' ? action('重试','tasks','retry',item.id) : '') +
      (['scheduled','paused','failed'].includes(item.status) ? action('取消','tasks','cancel',item.id,'small danger') : '') +
      '</div><details><summary>执行记录（' + state.runs.filter(run => run.taskId === item.id).length + '）</summary><small>' + esc(item.permission) +
      '</small><div class="runs">' + (state.runs.filter(run => run.taskId === item.id).map(run =>
        '<p><strong>' + taskLabels[run.status] + '</strong> · ' + time(run.startedAt) + '</p><p>' + esc(run.text) + '</p>' + evidence(run.evidence)).join('') ||
        '<p class="dim">等待首次执行</p>') + '</div></details></article>').join('') : '<p class="dim">设置一次执行时间，关闭网页后也会继续运行。</p>') +
    '</div></section></div>';
}
function renderSettings() {
  return heading('settings', '管理信箱通知和你的本地数据。') +
    '<div class="stack"><section class="card"><h2>主动建议</h2><p class="dim">允许 Agent 根据你明确记录的阅读或听歌目标，参考待看、待听收藏发送建议。</p>' +
    '<form class="form" data-form="settings"><label class="check"><input type="checkbox" name="proactive"' +
    (state.settings.proactive ? ' checked' : '') + '>启用主动建议</label><label>检查间隔（分钟）<input type="number" name="interval" min="1" max="10080" required value="' +
    state.settings.interval + '"></label><div><button class="primary">保存设置</button></div></form></section>' +
    '<section class="card"><div class="row"><h2>模型 API</h2>' + pill(state.modelConfigured ? '已配置' : '本地规则模式') +
    '</div><p class="dim">' + (state.modelConfigured ? '连接测试只向模型发送一条固定消息，不会发送收藏或认知。' :
      '在本机配置服务地址和模型名后，可在这里测试连接。') + '</p>' +
    (state.modelConfigured ? button('测试连接', 'data-model-test') + '<p id="model-result" role="status"></p>' : '') + '</section>' +
    '<section class="card"><h2>个人数据</h2><p class="dim">导出房间、收藏、认知、任务、信箱和对话记录。</p><a href="/api/export" class="button" download>导出 JSON</a></section></div>';
}

const views = { room: renderRoom, books: renderAssets, records: renderAssets, mind: renderMind,
  inbox: renderInbox, desk: renderDesk, settings: renderSettings };
function render() {
  if (!state) return;
  const key = page();
  const expanded = Array.from(main.querySelectorAll('details'), detail => detail.open);
  const chatDraft = main.querySelector('[name="message"]')?.value;
  renderNav();
  document.body.dataset.view = key;
  sceneView?.detach();
  sceneView = undefined;
  main.innerHTML = views[key](key);
  if (key === 'room') {
    const host = main.querySelector('.scene');
    if (lastRenderedPage && lastRenderedPage !== 'room') host.classList.add('returning');
    attachRoom(host);
  }
  lastRenderedPage = key;
  document.title = sections[key][0] + ' · Habitat';
  if (key === 'desk') {
    const messages = main.querySelector('.messages');
    messages.scrollTop = messages.scrollHeight;
    if (chatDraft) main.querySelector('[name="message"]').value = chatDraft;
    main.querySelectorAll('details').forEach((detail, index) => { detail.open = Boolean(expanded[index]); });
  }
}

function dialog(title, body) {
  modal.setAttribute('aria-labelledby', 'dialog-title');
  modal.innerHTML = '<div class="row dialog-head"><h2 id="dialog-title">' + esc(title) + '</h2>' + button('关闭','data-close','plain small') + '</div>' + body;
  if (!modal.open) modal.showModal();
}
const submit = label => '<div class="toolbar"><button class="primary">' + esc(label) + '</button></div>';
function assetForm(asset, inboxId = '') {
  const book = asset.type === 'book';
  dialog(inboxId ? '确认收藏请求' : asset.id ? '编辑收藏' : '添加' + (book ? '书籍' : '唱片'),
    '<form class="form" data-form="asset" data-id="' + esc(asset.id) + '" data-type="' + asset.type +
    '" data-inbox="' + esc(inboxId) + '"><label>名称<input name="title" required maxlength="300" value="' + esc(asset.title) +
    '"></label><div class="form-grid"><label>' + (book ? '作者' : '音乐人') + '<input name="creator" value="' + esc(asset.creator) +
    '"></label><label>分类<input name="category" value="' + esc(asset.category) + '" placeholder="' + (book ? '例如 科幻' : '例如 爵士') +
    '"></label></div><div class="form-grid"><label>状态<select name="status">' +
    options(book ? ['待读','在读','已读','搁置'] : ['待听','在听','已听'], asset.status) +
    '</select></label><label>关系<select name="relationship">' + options(['收藏','拥有','喜欢','想要','创作'], asset.relationship) +
    '</select></label></div><div class="form-grid"><label>评分<select name="rating">' +
    options([[0,'未评分'],[1,'1 星'],[2,'2 星'],[3,'3 星'],[4,'4 星'],[5,'5 星']], asset.rating) +
    '</select></label><label>封面 URL<input type="url" name="cover" value="' + esc(asset.cover) +
    '" placeholder="https://"></label></div>' + (book ? '<label>页数<input name="pages" type="number" min="1" max="20000" value="' + esc(asset.pages || '') + '"></label>' : '') + '<input type="hidden" name="metadataSource" value="' + esc(asset.metadataSource) +
    '"><div class="toolbar">' + button('查询公开资料','data-lookup') + '<small>只搜索当前名称</small></div><div id="metadata"></div>' +
    '<label>笔记 / 评价<textarea name="note" maxlength="4000">' + esc(asset.note) + '</textarea></label>' +
    submit(inboxId ? '确认并保存' : '保存收藏') + '</form>');
}
function mindForm(item) {
  dialog(item ? '修正认知' : '添加一条认知',
    '<form class="form" data-form="mind" data-id="' + esc(item?.id) + '">' + (item ? '' : '<label>类别<select name="category">' +
    options(['事实','偏好','目标','状态']) + '</select></label>') + '<label>内容<textarea name="text" required maxlength="700" placeholder="例如 我希望每月读完一本书">' +
    esc(item?.text) + '</textarea></label>' + submit(item ? '保存修正' : '保存认知') + '</form>');
}
function localDate(instant) {
  const date = new Date(instant);
  return new Date(instant - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}
function taskForm() {
  const goals = state.mind.filter(item => !item.deletedAt && item.category === '目标' && item.status !== 'pending');
  dialog('创建收藏回顾任务', '<form class="form" data-form="task"><label>任务目标<input name="title" required maxlength="300" value="回顾我的收藏"></label>' +
    '<label>关联个人目标<select name="goalId">' + options([['','不关联'], ...goals.map(item => [item.id,item.text])]) + '</select></label>' +
    '<div class="form-grid"><label>收藏范围<select name="filter">' + options([['all','全部收藏'],['book','书籍'],['record','唱片']]) +
    '</select></label><label>触发方式<select name="trigger">' + options([['time','按时间执行'],['new_asset','有新增收藏时']]) +
    '</select></label></div><label>首次执行时间<input name="nextRun" type="datetime-local" step="1" required value="' + localDate(Date.now() + 60_000) +
    '"></label><label>重复间隔（分钟，0 表示单次）<input name="interval" type="number" min="0" max="525600" required value="0"></label>' +
    '<label class="check"><input name="authorized" type="checkbox" required>允许读取所选收藏和关联目标，并将摘要写入本地信箱</label>' +
    submit('创建任务') + '</form>');
}

async function clickAction(element) {
  const { action: kind, verb, id } = element.dataset;
  if (kind === 'asset') {
    if (verb === 'new') return assetForm({ type: id });
    const item = state.assets.find(asset => asset.id === id);
    if (!item) return;
    if (verb === 'edit') return assetForm(item);
    if (window.confirm('删除《' + item.title + '》这项收藏？') && await mutate('assets', { id, action: 'delete' }, '已删除收藏')) modal.close();
  }
  if (kind === 'mind') {
    const item = state.mind.find(entry => entry.id === id && !entry.deletedAt);
    if (verb === 'new' || verb === 'correct') return mindForm(item);
    if (verb === 'delete' && !window.confirm('删除这条认知？它会从后续回答中移除。')) return;
    await mutate('mind', { id, action: verb }, verb === 'delete' ? '已删除认知' : '已确认认知');
  }
  if (kind === 'task') return taskForm();
  if (kind === 'tasks') await mutate('tasks', { id, action: verb }, '任务状态已更新');
  if (kind === 'inbox') {
    if (verb === 'review') {
      const item = state.inbox.find(entry => entry.id === id);
      if (item?.proposal) assetForm(item.proposal, id);
      return;
    }
    await mutate('inbox', { id, action: verb }, verb === 'reject' ? '已拒绝请求' : '已标为已读');
  }
}
const lookups = new WeakMap();
async function lookup(element) {
  const form = element.closest('form');
  const name = form.elements.title.value.trim();
  if (!name) return tell('先填写名称');
  element.disabled = true;
  const target = form.querySelector('#metadata');
  target.innerHTML = '<small>正在查询…</small>';
  try {
    const lookupResults = await request('/api/metadata', { title: name, type: form.dataset.type });
    lookups.set(form, lookupResults);
    target.innerHTML = lookupResults.length ? '<div class="mini-list">' + lookupResults.map((item, index) =>
      button(item.title + (item.creator ? ' · ' + item.creator : ''), 'data-result="' + index + '"','mini-item')).join('') + '</div>' :
      '<small>没有搜到候选，可以手动填写。</small>';
  } catch (error) {
    target.textContent = error.message;
  } finally {
    element.disabled = false;
  }
}
async function checkModel(element) {
  const result = main.querySelector('#model-result');
  element.disabled = true;
  result.textContent = '正在连接…';
  try {
    await request('/api/model/test', {});
    result.textContent = '连接成功，模型已返回回复。';
  } catch (error) {
    result.textContent = error.message;
  } finally {
    element.disabled = false;
  }
}
document.addEventListener('click', async event => {
  const element = event.target.closest('button');
  if (!element || !state) return;
  const data = element.dataset;
  if ('close' in data) modal.close();
  if (data.go) location.hash = data.go;
  if (data.action) await clickAction(element);
  if ('lookup' in data) await lookup(element);
  if ('modelTest' in data) await checkModel(element);
  if ('result' in data) {
    const form = element.closest('form');
    const result = lookups.get(form)?.[Number(data.result)];
    if (!result) return;
    if (result.creator) form.elements.creator.value = result.creator;
    if (result.cover) form.elements.cover.value = result.cover;
    form.elements.metadataSource.value = result.source;
    form.querySelector('#metadata').textContent = '已填入公开资料，请确认名称与版本。';
  }
  if (data.furniture || data.roomLink) enterRoomObject(data.furniture || data.roomLink);
  if (data.shelfStep) main.querySelector('.shelf-track').scrollBy({left:Number(data.shelfStep)*270,behavior:reducedMotion.matches?'instant':'smooth'});
  if (data.assetOpen && !suppressShelfClick) {
    const asset = state.assets.find(item => item.id === data.assetOpen);
    if (asset) assetDetail(asset, false, recordOnDeck === asset.id);
  }
  if ('artifactFlip' in data) {
    const detail = element.closest('.asset-detail');
    const nowTurned=detail.querySelector('.artifact').classList.toggle('turned');
    element.setAttribute('aria-pressed', String(nowTurned));
    element.textContent = nowTurned ? '看正面' : '翻到背面';
  }
  if ('artifactDeck' in data) {
    const detail=element.closest('.asset-detail');
    const loaded=detail.classList.toggle('placed');
    recordOnDeck=loaded ? detail.dataset.detailId : undefined;
    element.setAttribute('aria-pressed',String(loaded));
    element.textContent=loaded?'收回封套':'放上唱机';
    render();
  }
  if (data.room === 'light') {
    night = !night;
    element.setAttribute('aria-pressed',String(night));
    element.innerHTML = night ? '<span aria-hidden="true">☾</span> 夜间' : '<span aria-hidden="true">☼</span> 日间';
    main.querySelector('.scene').classList.toggle('night',night);
    sceneView?.applyLight(night);
    sceneView?.draw();
  }
  if (data.room === 'edit') { draftRoom = structuredClone(state.room); render(); }
  if (data.room === 'cancel') { draftRoom = null; render(); }
  if (data.room === 'save' && await mutate('room', draftRoom, '布局已保存', false)) { draftRoom = null; render(); }
});

function markFurniture(key) {
  const scene = main.querySelector('.scene');
  if (!scene) return;
  scene.classList.toggle('furniture-hit',Boolean(key));
  for (const hotspot of scene.querySelectorAll('[data-furniture]')) {
    hotspot.classList.toggle('is-linked',hotspot.dataset.furniture === key);
  }
}
main.addEventListener('pointermove', event => {
  if (draftRoom) return;
  const row = event.target.closest('[data-room-link]');
  const scene = event.target.closest('.scene');
  const button = event.target.closest('[data-furniture]');
  markFurniture(row?.dataset.roomLink || button?.dataset.furniture || (scene ? sceneView?.pick(event.clientX,event.clientY) : ''));
});
main.addEventListener('pointerleave', () => markFurniture(''));
main.addEventListener('click', event => {
  if (draftRoom || !event.target.closest('.scene') || event.target.closest('button')) return;
  enterRoomObject(sceneView?.pick(event.clientX,event.clientY));
});

document.addEventListener('submit', async event => {
  const form = event.target;
  const kind = form.dataset.form;
  if (!kind) return;
  event.preventDefault();
  if (loading) return;
  const button = form.querySelector('button[type=submit],button:not([type])');
  button.disabled = true;
  const fields = Object.fromEntries(new FormData(form));
  const { id, type, inbox } = form.dataset;
  let saved;
  const message = fields.message;
  if (kind === 'chat') {
    form.elements.message.value = '';
    saved = await mutate('chat', fields);
    if (!saved) form.elements.message.value = message;
    main.querySelector('[name="message"]')?.focus();
  }
  if (kind === 'settings') saved = await mutate('settings', { ...fields, proactive: fields.proactive === 'on' }, '通知设置已保存');
  if (kind === 'asset') saved = inbox ? await mutate('inbox', { id: inbox, action: 'accept', fields }, '请求已确认') :
    await mutate('assets', { ...fields, id, type }, '收藏已保存');
  if (kind === 'mind') saved = await mutate('mind', { ...fields, id, action:'correct' }, '认知已保存');
  if (kind === 'task') saved = await mutate('tasks', { ...fields, nextRun: new Date(fields.nextRun).toISOString(),
    authorized: fields.authorized === 'on' }, '任务已创建');
  if (saved && modal.contains(form)) modal.close();
  button.disabled = false;
});

function filterResults() {
  const template = document.createElement('template');
  template.innerHTML = renderAssets(page());
  main.querySelector('#results').replaceWith(template.content.querySelector('#results'));
}
document.addEventListener('input', event => {
  if (event.target.id === 'search') { query = event.target.value; filterResults(); }
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.id === 'category') { category = input.value; filterResults(); }
  if (!draftRoom) return;
  if (input.id === 'theme') {
    draftRoom.theme = input.value;
    main.querySelector('.scene').dataset.theme = input.value;
    main.querySelector('.room-bar small').textContent = input.selectedOptions[0].text;
    sceneView?.applyLight(night);
    sceneView?.draw();
  }
  if (input.dataset.visible) {
    draftRoom.furniture.find(item => item.key === input.dataset.visible).visible = input.checked;
    render();
    main.querySelector('[data-visible="' + input.dataset.visible + '"]').focus();
  }
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
function position(element, x, y) {
  const item = draftRoom.furniture.find(entry => entry.key === element.dataset.furniture);
  item.x = clamp(x, 10, 90);
  item.y = clamp(y, 32, 89);
  element.style.left = item.x + '%';
  element.style.top = item.y + '%';
  sceneView?.draw();
}
let drag;
main.addEventListener('pointerdown', event => {
  const track = event.target.closest('.record-track');
  if (track && event.pointerType === 'mouse' && event.button === 0) {
    shelfDrag = { track, pointer: event.pointerId, x: event.clientX, scroll: track.scrollLeft };
  }
  const element = event.target.closest('[data-furniture]');
  if (!draftRoom || !element || event.button !== 0) return;
  const item = draftRoom.furniture.find(entry => entry.key === element.dataset.furniture);
  const box = element.closest('.scene').getBoundingClientRect();
  drag = { element, pointer: event.pointerId, box, x: item.x, y: item.y, startX: event.clientX, startY: event.clientY };
  element.setPointerCapture(event.pointerId);
});
main.addEventListener('pointermove', event => {
  if (shelfDrag?.pointer === event.pointerId) {
    const distance = event.clientX - shelfDrag.x;
    if (Math.abs(distance)>6 && !suppressShelfClick) {
      suppressShelfClick = true;
      shelfDrag.track.setPointerCapture(event.pointerId);
      shelfDrag.track.classList.add('scrubbing');
    }
    if (suppressShelfClick) shelfDrag.track.scrollLeft=shelfDrag.scroll-distance;
  }
  if (!draftRoom || drag?.pointer !== event.pointerId) return;
  position(drag.element, drag.x + (event.clientX - drag.startX) / drag.box.width * 100,
    drag.y + (event.clientY - drag.startY) / drag.box.height * 100);
});
main.addEventListener('lostpointercapture', () => { drag = null; });
function releaseShelf(event) {
  if (shelfDrag?.pointer !== event.pointerId) return;
  shelfDrag.track.classList.remove('scrubbing');
  shelfDrag = null;
  setTimeout(() => { suppressShelfClick = false; });
}
window.addEventListener('pointerup',releaseShelf);
window.addEventListener('pointercancel',releaseShelf);
main.addEventListener('keydown', event => {
  const element = event.target.closest('[data-furniture]');
  const movement = { ArrowLeft:[-3,0], ArrowRight:[3,0], ArrowUp:[0,-3], ArrowDown:[0,3] }[event.key];
  if (!draftRoom || !element || !movement) return;
  event.preventDefault();
  const item = draftRoom.furniture.find(entry => entry.key === element.dataset.furniture);
  position(element, item.x + movement[0], item.y + movement[1]);
});
function go() {
  draftRoom = null;
  query = '';
  category = '';
  if (modal.open) modal.close();
  render();
  const target = location.hash.split('/')[1];
  if (target) {
    document.getElementById('item-' + target)?.scrollIntoView({ block: 'center', inline: 'center' });
    if (['books','records'].includes(page())) {
      const asset=state.assets.find(item=>item.id===target);
      if (asset) assetDetail(asset,false,recordOnDeck===asset.id);
    }
  }
  else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', go);
window.addEventListener('focus', sync);
async function sync() {
  if (loading || syncing || draftRoom || modal.open || document.hidden) return;
  if (main.querySelector('input:focus, textarea:focus, select:focus')) return;
  syncing = true;
  const previous = state;
  try {
    const latest = await request('/api/state');
    if (!loading && state === previous && !draftRoom && !modal.open &&
      !main.querySelector('input:focus, textarea:focus, select:focus') &&
      JSON.stringify(latest) !== JSON.stringify(previous)) {
      state = latest;
      if (page() === 'settings') renderNav();
      else render();
    }
  } catch (error) {
    if (!state) main.textContent = '暂时打不开房间：' + error.message;
  } finally { syncing = false; }
}
try { state = await request('/api/state'); go(); } catch (error) { main.textContent = '暂时打不开房间：' + error.message; }
setInterval(sync, 2500);
