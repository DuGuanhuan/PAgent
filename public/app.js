import { arrangeBooks, bookSpan, fitsOnShelf, lastBookRow, shelfSlots } from './bookshelf.js';

const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const modal = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const sections = {
  room: ['我的房间', 'MY ROOM', 'room'],
  books: ['书架', 'BOOKSHELF', 'books'],
  records: ['唱片架', 'RECORDS', 'records'],
  films: ['电视柜', 'CINEMA', 'films'],
  mind: ['镜子', 'MY MIND', 'mind'],
  inbox: ['信箱', 'INBOX', 'inbox'],
  desk: ['工作台', 'MY AGENT', 'desk'],
  settings: ['设置', 'SETTINGS', 'settings'],
  connectors: ['连接器', 'CONNECTORS', 'connectors']
};
const taskLabels = { scheduled: '计划中', paused: '已暂停', completed: '已完成', cancelled: '已取消', failed: '待处理',
  succeeded: '成功', skipped: '未触发' };
const researchLabels = { queued:'等待执行', running:'调研中', stopping:'正在停止', cancelled:'已取消', completed:'已完成', failed:'未完成' };
const mindLabels = { pending: '待确认', confirmed: '已确认', corrected: '已修正' };
const inboxLabels = { pending: '待确认', accepted: '已确认', rejected: '已拒绝' };
let state;
let connections;
let connectorLoadError = '';
let quickConnect = {};
let connectorNotice = '';
const connectorKinds = {
  notion:{ name:'Notion', icon:'N', description:'在 Notion 选择要授权的工作区。' },
  gmail:{ name:'Gmail', icon:'M', description:'使用 Google 账号授权邮箱元数据访问。' },
  mcp:{ name:'自定义 MCP', icon:icon('connectors'), description:'连接 Streamable HTTP 服务并查看它开放的工具。' }
};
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
let arrangingBooks = false;
let selectedBook;
let bookDrag;
const roomNames = { fern:'蕨绿', dusk:'暮紫', sand:'暖砂' };
const shelfColors = ['#906052','#53675e','#785b6a','#a5865a','#55536e','#637787','#a16d49','#755446'];
const coverTones = [
  ['#6d4436', '#f6e7d4', '#d5a27a'],
  ['#405148', '#eef0e2', '#a7bf9f'],
  ['#464a63', '#eee9dd', '#b0a9c9'],
  ['#6b5537', '#f7ead4', '#dcb979'],
  ['#5c4052', '#f3e6ea', '#c9a3b2'],
  ['#3f5558', '#e9f1ef', '#9dc3c1'],
  ['#783f3c', '#f8e7da', '#e0a38f'],
  ['#4c4a39', '#f1ecd9', '#c7bd83']
];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function icon(name, className = '') {
  return '<svg class="icon' + (className ? ' ' + className : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"></use></svg>';
}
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
const empty = (title, body, mark = '') => '<div class="card empty">' +
  (mark ? '<p class="empty-mark" aria-hidden="true">' + icon(mark) + '</p>' : '') +
  '<h2>' + esc(title) + '</h2><p>' + esc(body) + '</p></div>';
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

const collections = {
  books: { type:'book', word:'书籍', unit:'本', surface:'书脊', example:'帮我收藏《沙丘》' },
  records: { type:'record', word:'唱片', unit:'张', surface:'唱片封套', example:'收藏 Miles Davis 的 Kind of Blue' },
  films: { type:'film', word:'电影', unit:'部', surface:'录像带', example:'帮我收藏电影《星际穿越》' }
};
const assetPage = asset => ({book:'books', record:'records', film:'films'})[asset.type];
function collectionView(type) {
  try {
    const saved = localStorage.getItem('habitat:view:' + type);
    if (saved === 'shelf' || saved === 'grid') return saved;
  } catch {}
  return type === 'book' && !matchMedia('(max-width: 720px)').matches ? 'shelf' : 'grid';
}
function setCollectionView(type, view) {
  try { localStorage.setItem('habitat:view:' + type, view); } catch {}
}

function evidence(sources = []) {
  if (!sources.length) return '';
  return '<div class="evidence">' + sources.map(source => {
    if (source.type === 'asset') {
      const item = state.assets.find(asset => asset.id === source.id);
      if (item) return '<a href="#' + assetPage(item) + '/' + esc(item.id) + '">' + icon('external') + esc(source.label) + '</a>';
      return '<span>已移除的收藏 · ' + esc(source.label) + '</span>';
    }
    if (source.type === 'mind' && state.mind.some(item => item.id === source.id && !item.deletedAt)) {
      return '<a href="#mind/' + esc(source.id) + '">' + icon('external') + esc(source.label) + '</a>';
    }
    return '<span>' + esc(source.label) + '</span>';
  }).join('') + '</div>';
}

function heading(key, description, controls = '') {
  return '<div class="page-head"><div><p class="eyebrow">' + sections[key][1] + '</p><h1>' + sections[key][0] +
    '</h1><p>' + esc(description) + '</p></div><div class="toolbar">' + controls + '</div></div>';
}
function renderNav() {
  nav.innerHTML = Object.entries(sections).filter(([key]) => !['settings','connectors'].includes(key)).map(([key, [label,,iconName]]) =>
    '<a href="#' + key + '"' + (page() === key ? ' aria-current="page"' : '') + '>' + icon(iconName) +
    '<span>' + label + '</span>' + (key === 'inbox' && unread() ? '<span class="count">' + unread() + '</span>' : '') + '</a>').join('');
}
function roomCounts() {
  return {
    books: state.assets.filter(asset => asset.type === 'book').length,
    records: state.assets.filter(asset => asset.type === 'record').length,
    films: state.assets.filter(asset => asset.type === 'film').length,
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
    const [name,,iconName] = sections[item.key];
    return `<button type="button" class="furniture" data-furniture="${item.key}" style="left:${item.x}%;top:${item.y}%" aria-label="${name}">${icon(iconName, 'fallback-icon')}<span class="pin" aria-hidden="true">${icon('plus')}</span><span class="tag">${name}${counts[item.key] ? ' · ' + counts[item.key] : ''}</span></button>`;
  }).join('');
  const index = room.furniture.filter(item => item.visible).map(item => {
    const [name,,iconName] = sections[item.key];
    return `<a class="room-chip" href="#${item.key}">${icon(iconName)}<span>${name}</span>${counts[item.key] ? '<small>' + counts[item.key] + '</small>' : ''}</a>`;
  }).join('');
  const editor = `<div class="room-editor"><label class="theme-label">墙面主题 <select id="theme">${options(Object.entries(roomNames), room.theme)}</select></label><div class="room-switches">${room.furniture.map(item =>
    `<label><input type="checkbox" data-visible="${item.key}" ${item.visible ? 'checked' : ''}>${sections[item.key][0]}</label>`).join('')}</div><p>拖动热点移动家具。也可用方向键微调。</p></div>`;
  return `<div class="room-layout">
    <section class="room-exhibit" aria-label="可交互的房间">
      <div class="room-bar">
        <div><h1>我的房间</h1></div>
        <div class="room-controls">${controls}
          <button type="button" class="light-switch" data-room="light" aria-pressed="${night}" aria-label="${night ? '切换到日间' : '切换到夜间'}">${icon(night ? 'moon' : 'sun')}<span>${night ? '夜间' : '日间'}</span></button>
        </div>
      </div>
      ${draftRoom ? editor : ''}
      <div class="scene${draftRoom ? ' editing' : ''}${night ? ' night' : ''}" data-theme="${room.theme}">
        <div class="room-fallback" aria-hidden="true"><div class="wall-a"></div><div class="wall-b"></div><div class="window"></div><div class="plinth"></div><div class="floor"></div><div class="rug"></div></div>${objects}
      </div>
      <div class="room-caption"><span>${draftRoom ? '选择或移动家具' : '点选家具，进入收藏与记忆'}</span></div>
      ${draftRoom ? '' : `<nav class="room-index" aria-label="家具快捷入口">${index}</nav>`}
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
  const chars = Array.from(asset.type === 'book' ? asset.title : asset.category || asset.title);
  return shelfColors[chars.reduce((sum,char) => sum + char.codePointAt(0), 0) % shelfColors.length];
}
function coverArt(asset) {
  const seed = Array.from((asset.id || '') + asset.title).reduce((sum, char) => sum + char.codePointAt(0), 0);
  const [binding, ink, accent] = coverTones[seed % coverTones.length];
  const kind = { book:'藏书', record:'唱片', film:'影像' }[asset.type] || '收藏';
  const meta = asset.creator || asset.category || '';
  const fallback = `<div class="cover-type"><span class="cover-kicker">${kind}</span><strong>${esc(asset.title)}</strong>${meta ? `<span class="cover-meta">${esc(meta)}</span>` : ''}<i class="cover-mark" aria-hidden="true"></i></div>`;
  const img = /^https:\/\//i.test(asset.cover || '') ? `<img src="${esc(asset.cover)}" alt="" loading="lazy" decoding="async">` : '';
  return `<div class="object-cover" data-type="${asset.type}" data-layout="${seed % 3 === 0 ? 'b' : 'a'}" style="--binding:${binding};--cover-ink:${ink};--cover-accent:${accent}">${fallback}${img}</div>`;
}
function relatedAssets(asset) {
  if (!asset.category) return '';
  const related = state.assets.filter(item => item.type === asset.type && item.id !== asset.id && item.category === asset.category).slice(0, 3);
  if (!related.length) return '';
  return '<div class="related"><h3>同类收藏</h3>' + evidence(related.map(item => ({ type: 'asset', id: item.id, label: item.title }))) + '</div>';
}
function displayAsset(asset) {
  if (asset.type === 'film') {
    return `<button type="button" class="film-tape${asset.cover ? ' has-poster' : ''}" id="item-${esc(asset.id)}" data-asset-open="${esc(asset.id)}" aria-label="${esc(asset.title)}">
      ${asset.cover ? coverArt(asset) : '<span class="tape-reels" aria-hidden="true"></span>'}<span class="tape-label" style="--binding:${shelfColor(asset)}">${esc(asset.title)}</span>
    </button>`;
  }
  return `<button type="button" class="record-sleeve" id="item-${esc(asset.id)}" data-asset-open="${esc(asset.id)}" aria-label="${esc(asset.title)}"><span class="grooved-disc" aria-hidden="true"></span>${coverArt(asset)}<span class="record-label">${esc(asset.title)}</span></button>`;
}
function shelfBook({ asset, slot, faceOut }) {
  const rise = 118 + asset.title.length % 5 * 7;
  const breadth = asset.pages ? Math.min(100, 66 + asset.pages / 14) : 77 + asset.title.length % 5 * 5;
  return `<button type="button" class="${faceOut ? 'book-faceout' : 'book-spine'} shelf-book" id="item-${esc(asset.id)}"
    data-asset-open="${esc(asset.id)}" aria-label="${esc(asset.title)}" title="${esc(asset.title)}"
    ${arrangingBooks ? 'aria-pressed="' + (selectedBook === asset.id) + '"' : ''}
    style="--binding:${shelfColor(asset)};--slot:${slot + 1};--span:${bookSpan(faceOut)};--rise:${rise}px;--breadth:${breadth}%">
    ${faceOut ? coverArt(asset) : `<span>${esc(asset.title)}</span>`}</button>`;
}
function renderBookshelf(assets, found) {
  const books = arrangeBooks(state.assets, state.bookshelf);
  const shownIds = new Set(found.map(asset => asset.id));
  const rows = new Map();
  for (const book of books) {
    if (!shownIds.has(book.asset.id)) continue;
    if (!rows.has(book.row)) rows.set(book.row, []);
    rows.get(book.row).push(book);
  }
  const filtered = query || category;
  const rowNumbers = filtered ? [...rows.keys()] : Array.from({
    length: 1 + (arrangingBooks ? lastBookRow(books) : Math.max(1, books.at(-1)?.row ?? 0))
  }, (_, row) => row);
  const selected = books.find(book => book.asset.id === selectedBook);
  return `<section class="bookshelf${arrangingBooks ? ' arranging-books' : ''}" aria-label="藏书陈列" style="--slots:${shelfSlots}">
    <div class="bookshelf-tools">
      <span aria-live="polite">${found.length}${filtered ? ' / ' + assets.length : ''} 本</span>
      ${arrangingBooks && selected ? button(selected.faceOut ? '书脊朝外' : '封面朝外', 'data-turn-book', 'small') : ''}
    </div>
    ${arrangingBooks ? '<p class="bookshelf-hint" id="bookshelf-hint">拖动书籍，或选中后点空位。用方向键也能移动。</p>' : ''}
    <div class="bookshelf-case">
      ${found.length ? '' : `<div class="bookshelf-empty">${assets.length
        ? '<p>没有匹配的书籍。</p>' + button('清除筛选','data-clear-filters','small')
        : action('请 AI 收藏','asset','collect','book','primary')}</div>`}
      ${rowNumbers.map(row => `<div class="book-level"><div class="book-slots" data-book-row="${row}" role="group" aria-label="第 ${row + 1} 层">
        ${(rows.get(row) || []).map(shelfBook).join('')}
      </div></div>`).join('')}
    </div>
  </section>`;
}
function renderAssets(key) {
  const { type, word, unit, surface } = collections[key];
  const assets = state.assets.filter(asset => asset.type === type);
  const found = assets.filter(asset => (!category || asset.category === category) &&
    [asset.title,asset.creator,asset.category,asset.note].join(' ').toLowerCase().includes(query.toLowerCase()));
  const categories = [...new Set(assets.map(asset => asset.category).filter(Boolean))].sort();
  const loaded = type === 'record' && assets.find(item => item.id === recordOnDeck);
  const view = collectionView(type);
  const noun = { book:'本藏书', record:'张唱片', film:'部电影' }[type];
  const intro = { book:'沿书脊找一本，或换成封面墙浏览。', record:'抽出封套，把唱片放上唱机。', film:'挑一盒录像带，插进电视柜。' }[type];
  const controls = (assets.length ? action('请 AI 收藏','asset','collect',type,'small') : '') +
    (type === 'book' && assets.length && view === 'shelf' ? button(arrangingBooks ? '完成摆放' : '摆放书籍', 'data-arrange-books aria-pressed="' + arrangingBooks + '"', 'small') : '');
  const toolbar = `<div id="collection-toolbar" class="collection-tools">
    <label class="search-box">${icon('search')}<input id="search" type="search" aria-label="搜索收藏" placeholder="搜索名称、创作者、分类或笔记" value="${esc(query)}"></label>
    ${categories.length ? `<label class="select-box"><span class="sr-only">筛选分类</span><select id="category" aria-label="筛选分类">${options([['','所有分类'],...categories], category)}</select></label>` : ''}
    <div class="segmented" role="group" aria-label="浏览方式">
      <button type="button" data-collection-view="shelf" aria-pressed="${view === 'shelf'}">${icon('shelf')}<span>陈列</span></button>
      <button type="button" data-collection-view="grid" aria-pressed="${view === 'grid'}">${icon('grid')}<span>封面墙</span></button>
    </div>
  </div>`;
  const surfaceResults = view === 'shelf'
    ? (type === 'book' ? renderBookshelf(assets, found)
      : renderExhibit(type, found, assets, { word, unit, surface }))
    : renderWall(type, assets, found, { word, unit, surface, loaded });
  const results = view === 'shelf'
    ? `<div id="results" class="collection-results">${surfaceResults}${loaded ? onDeckButton(loaded) : ''}</div>`
    : surfaceResults;
  return `<div class="page-head collection-head"><div>
      <a class="back-room" href="#room">${icon('arrow-left')}回到房间</a>
      <p class="eyebrow">${sections[key][1]}</p>
      <h1>${sections[key][0]}<span class="total">${assets.length}</span></h1>
      <p>${assets.length} ${noun} · ${intro}</p>
    </div><div class="toolbar">${controls}</div></div>
    ${toolbar}
    ${results}`;
}

function onDeckButton(asset) {
  return `<button type="button" class="on-deck" data-asset-open="${esc(asset.id)}">${icon('records')}唱机上 · ${esc(asset.title)}</button>`;
}

function renderExhibit(type, found, assets, { word, unit, surface }) {
  return `<section class="collection-exhibit ${type}-exhibit" aria-label="${surface}">
    ${type === 'film' ? '<div class="tv-set shelf-tv" aria-hidden="true"><div class="tv-screen"></div><i></i></div>' : ''}
    <div class="shelf-track ${type}-track" aria-label="${surface}">${found.length ? found.map(displayAsset).join('') :
      `<div class="shelf-empty">${assets.length ? '<p>没有匹配的收藏。</p>' + button('清除筛选','data-clear-filters','small') :
        `${type === 'film' ? '' : '<span class="empty-object" aria-hidden="true"></span>'}${action('请 AI 收藏','asset','collect',type,'primary')}`}</div>`}</div>
    ${found.length ? `<div class="collection-header"><span aria-live="polite">${found.length} ${unit}${word}</span>
      <div class="collection-controls"><button type="button" aria-label="向左浏览" data-shelf-step="-1">${icon('chevron-left')}</button><button type="button" aria-label="向右浏览" data-shelf-step="1">${icon('chevron-right')}</button></div></div>` : ''}
  </section>`;
}

function assetTile(asset) {
  const meta = [asset.creator || asset.category, asset.status].filter(Boolean).join(' · ');
  const label = asset.title + (meta ? '，' + meta : '') + (asset.rating ? '，' + asset.rating + ' 星' : '');
  return `<button type="button" class="asset-tile" id="item-${esc(asset.id)}" data-asset-open="${esc(asset.id)}" aria-label="${esc(label)}">
    ${coverArt(asset)}
    <span class="asset-tile-info"><strong>${esc(asset.title)}</strong><small>${esc(meta || '未分类')}${asset.rating ? ' · ' + '<span class="stars" aria-hidden="true">' + icon('star').repeat(asset.rating) + '</span>' : ''}</small></span>
  </button>`;
}

function renderWall(type, assets, found, { word, unit, surface, loaded }) {
  const deck = loaded ? onDeckButton(loaded) : '';
  if (!found.length) {
    const filtered = query || category;
    return `<div id="results" class="collection-results">${assets.length
      ? `<section class="collection-empty"><div class="empty"><p class="empty-mark" aria-hidden="true">${icon(filtered ? 'search' : sections[type === 'book' ? 'books' : type === 'record' ? 'records' : 'films'][2])}</p><h2>没有匹配的${word}</h2><p>换个关键词或分类再看看。</p><button type="button" data-clear-filters>清除筛选</button></div></section>`
      : `<section class="collection-empty"><div class="empty"><p class="empty-mark" aria-hidden="true">${icon(sections[type === 'book' ? 'books' : type === 'record' ? 'records' : 'films'][2])}</p><h2>还没有${word}</h2><p>从豆瓣导入，或让 Agent 帮你收藏第一${unit}。</p>${action('请 AI 收藏','asset','collect',type,'primary')}</div></section>`}${deck}</div>`;
  }
  return `<div id="results" class="collection-results"><section class="asset-wall" aria-label="${surface}封面墙">
    <p class="result-count" aria-live="polite"><strong>${found.length}</strong>${found.length !== assets.length ? ' / ' + assets.length : ''} ${unit}${word}</p>
    <div class="asset-grid">${found.map(assetTile).join('')}</div>
  </section>${deck}</div>`;
}
const objectActions = {
  book: ['翻开书', '合上书', '阅读笔记'],
  record: ['翻到背面', '看正面', '聆听记录'],
  film: ['插入录像带', '取出录像带', '观影票根']
};
function assetDetail(asset, onTable = false) {
  const [openLabel, closeLabel, noteLabel] = objectActions[asset.type];
  const source = /^https:\/\//i.test(asset.metadataSource || '') ? `<a class="button small" target="_blank" rel="noreferrer" href="${esc(asset.metadataSource)}">${icon('external')}资料来源</a>` : '';
  const douban = /^https:\/\//i.test(asset.douban?.url || '') && asset.douban.url !== asset.metadataSource
    ? `<a class="button small" target="_blank" rel="noreferrer" href="${esc(asset.douban.url)}">${icon('external')}豆瓣条目</a>` : '';
  const note = `<div class="artifact-note" tabindex="0" aria-hidden="true" style="--binding:${shelfColor(asset)}">
    <small>${noteLabel}</small><strong>${esc(asset.title)}</strong>
    ${asset.note ? `<p>${esc(asset.note)}</p>` : '<p>还没有留下笔记。</p>'}
  </div>`;
  const stage = asset.type === 'film'
    ? `<div class="tv-set"><div class="tv-screen">${coverArt(asset)}</div><i aria-hidden="true"></i></div>
       <div class="inserted-tape" aria-hidden="true"><span class="tape-reels"></span><span class="tape-label" style="--binding:${shelfColor(asset)}">${esc(asset.title)}</span></div>`
    : `<div class="artifact"><div class="artifact-front">${coverArt(asset)}</div></div>
       ${asset.type === 'record' ? '<div class="deck" aria-hidden="true"><span class="grooved-disc"></span><i></i></div>' : ''}`;
  dialog(asset.title, `<div class="asset-detail ${asset.type}-detail${onTable ? ' placed' : ''}" data-detail-id="${esc(asset.id)}">
    <div class="artifact-stage">${stage}${note}</div>
    <div class="artifact-actions toolbar">
      ${button(openLabel,'data-artifact-flip aria-pressed="false"','small primary')}
      ${asset.type === 'record' ? button(onTable ? '收回封套' : '放上唱机','data-artifact-deck aria-pressed="' + onTable + '"','small') : ''}
    </div>
    <details class="asset-info"><summary>收藏信息</summary>
      <p class="dim">${esc([asset.creator, asset.category, asset.status, asset.relationship, asset.rating ? asset.rating + ' / 5' : '', asset.pages ? asset.pages + ' 页' : '', asset.douban?.markedAt ? '豆瓣标记于 ' + asset.douban.markedAt : ''].filter(Boolean).join(' · '))}</p>
      ${relatedAssets(asset)}
      <div class="toolbar">${action('编辑','asset','edit',asset.id,'small')} ${action('删除','asset','delete',asset.id,'small danger')} ${source} ${douban}</div>
    </details>
  </div>`);
  modal.querySelector('[data-artifact-flip]').focus();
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
    empty('还没有关于你的记录','可以先添加一个目标。为同类收藏打高分后，这里也可能出现有依据的偏好推断。','mind')) + '</section>';
}

function researchDownload(id) {
  return '<a class="button small" href="/api/research/' + esc(id) + '/report" download>下载 Markdown</a>';
}
function renderInbox() {
  return heading('inbox', '查看主动建议、任务结果和需要你决定的请求。', button('通知设置','data-go="settings"')) +
    '<section class="stack">' + (state.inbox.length ? state.inbox.map(item => '<article class="card" id="item-' + esc(item.id) +
      '"><div class="row start"><div><h2>' + esc(item.title) + '</h2><p>' + esc(item.body) + '</p></div><div class="toolbar">' +
      (item.status !== 'info' ? pill(inboxLabels[item.status], item.status === 'pending') : '') +
      (item.status === 'pending' ? action('查看并确认','inbox','review',item.id) + action('拒绝','inbox','reject',item.id,'small danger') : '') +
      (item.researchId ? researchDownload(item.researchId) : '') +
      (!item.readAt ? action('标为已读','inbox','read',item.id) : '') + '</div></div>' + evidence(item.evidence) +
      '<small>' + time(item.createdAt) + (item.readAt ? ' · 已读' : ' · 未读') + '</small></article>').join('') :
    empty('信箱还没有来信','确认请求、主动建议和任务结果都会显示在这里。','inbox')) + '</section>';
}

function renderResearch() {
  const jobs = state.research || [];
  return '<section class="card stack research-jobs"><div class="row"><h2>公开资料调研</h2>' +
    (state.researchConfigured ? action('新建调研','research','new','','primary small') : '<small>需要已配置的模型与后台进程</small>') +
    '</div>' + (jobs.length ? jobs.map(item => {
      const events = item.events.map(event => '<p><small>' + time(event.at) + '</small> ' + esc(event.text) + '</p>').join('');
      return '<article class="card" data-research-id="' + esc(item.id) + '"><div class="row"><h3>' + esc(item.title) +
        '</h3>' + pill(researchLabels[item.status]) + '</div>' + (item.error ? '<p class="dim">' + esc(item.error) + '</p>' : '') +
        '<p class="dim">' + item.sources.map(source => esc(source.label)).join(' · ') + '</p><div class="toolbar">' +
        (['queued','running'].includes(item.status) ? action('取消调研','research','cancel',item.id,'small danger') : '') +
        (item.hasReport ? researchDownload(item.id) : '') + '</div>' +
        (events ? '<details><summary>执行记录（' + item.events.length + '）</summary><div class="runs">' + events + '</div></details>' : '') +
        '</article>';
    }).join('') : '<p class="dim">选择公开来源，让 Agent 查阅资料并把报告送到信箱。</p>') + '</section>';
}
const doubanCommand = '帮我把我的豆瓣书影音导入资料库';
const doubanShelves = {
  book: { label:'书籍', unit:'本', path:'books' },
  film: { label:'电影', unit:'部', path:'films' },
  record: { label:'唱片', unit:'张', path:'records' }
};

function doubanPanelContent(job) {
  if (!job) return `<div class="douban-start">
    <div><h2 tabindex="-1">豆瓣书影音</h2><p>把你的书、电影和唱片标记搬进房间。首次导入时，可能会打开豆瓣登录窗口。</p></div>
    ${action('用 AI 导入豆瓣','douban','start','','primary')}
  </div>`;
  const { status, progress, result } = job;
  const ongoing = ['queued', 'running', 'waiting'].includes(status);
  const complete = status === 'completed';
  const badge = { queued:'等待启动', running:progress?.phase === 'write' ? '正在入库' : progress?.phase === 'read' ? '正在读取' : '正在连接',
    waiting:progress?.phase === 'verify' ? '等待验证' : '等待登录', completed:result?.imported ? '已入库' : '已检查', failed:'导入中断', cancelled:'已取消' }[status];
  const title = complete ? '豆瓣导入完成' : '豆瓣书影音导入';
  const scopeTypes = new Set(job.scopes.map(scope => scope.type));
  const showProgress = progress && (['read','verify','write'].includes(progress.phase) || progress.completed);
  const counts = complete ? result?.counts : showProgress ? progress.counts : null;
  const stats = counts ? Object.entries(doubanShelves).filter(([key]) => complete ? counts[key] : scopeTypes.has(key))
    .map(([key,shelf]) => complete
      ? `<a href="#${shelf.path}"><span>${shelf.label}</span><strong>${counts[key]} ${shelf.unit}</strong></a>`
      : `<div${key === progress.current ? ' aria-current="step"' : ''}><span>${shelf.label}</span><strong>${counts[key]} ${shelf.unit}</strong></div>`).join('') : '';
  const covers = result?.covers;
  const covering = covers && covers.pending + covers.found + covers.missing > 0;
  const controls = ongoing
    ? (status === 'waiting' ? action('显示豆瓣窗口','douban','show',job.id,'small primary') : '') + action('取消导入','douban','cancel',job.id)
    : complete ? action('再次导入','douban','start','','small') : action('重试导入','douban','retry',job.id,'small primary');
  return `<div class="douban-panel-header"><div><h2 tabindex="-1">${title}</h2><span class="douban-state" data-status="${status}">${badge}</span></div>
      <div class="toolbar">${controls}</div></div>
    ${complete ? `<p>新增 <strong>${result.imported}</strong> 项 · 跳过 ${result.duplicates} 项重复记录${result.ignored ? ' · 未识别 ' + result.ignored + ' 项' : ''}</p>` :
      `<p>${esc(job.message)}</p>`}
    ${ongoing && showProgress ? `<div class="douban-progress">
      <div><span>标记列表</span><span>${progress.completed} / ${job.scopes.length} 组</span></div>
      <progress aria-label="豆瓣标记列表读取进度" max="${job.scopes.length}" value="${progress.completed}"></progress>
    </div>` : ''}
    ${stats ? `<div class="douban-counts" aria-label="${complete ? '本次新增收藏' : '各类已读取记录'}">${stats}</div>` : ''}
    ${complete && !stats && result.imported ? '<div class="toolbar douban-links"><a href="#books">书架</a><a href="#films">电视柜</a><a href="#records">唱片架</a></div>' : ''}
    ${covering ? `<div class="douban-cover-progress"><strong>${covers.pending ? '正在补封面' : '封面查找完成'}</strong>
      <span>已补齐 ${covers.found} 项${covers.pending ? ' · 待查找 ' + covers.pending + ' 项' : ''}${covers.missing ? ' · 暂缺封面 ' + covers.missing + ' 项' : ''}</span>
      </div>` : ''}
    ${ongoing ? '<small>完成后会在信箱收到结果。你可以继续聊天或离开工作台。</small>' : ''}`;
}

function doubanImportPanel() {
  return `<section class="douban-import-panel" id="item-douban-import" aria-label="AI 导入豆瓣">
    <div data-douban-panel>${doubanPanelContent(state.doubanImports?.[0])}</div>
    <p data-douban-live class="sr-only" aria-live="polite" aria-atomic="true"></p>
  </section>`;
}

function updateDoubanPanel() {
  const panel = main.querySelector('[data-douban-panel]');
  if (!panel) return;
  const job = state.doubanImports?.[0];
  const template = document.createElement('template');
  template.innerHTML = doubanPanelContent(job);
  if (panel.innerHTML.trim() === template.innerHTML.trim()) return;
  const focused = panel.contains(document.activeElement) ? document.activeElement : null;
  panel.replaceChildren(template.content);
  if (focused) {
    const replacement = Array.from(panel.querySelectorAll('button,a')).find(element =>
      element.tagName === focused.tagName && element.dataset.verb === focused.dataset.verb &&
      element.dataset.id === focused.dataset.id && element.getAttribute('href') === focused.getAttribute('href'));
    (replacement || panel.querySelector('h2')).focus({ preventScroll:true });
  }
  const progress = job?.progress;
  const live = main.querySelector('[data-douban-live]');
  const announcement = job ? job.message + (progress?.phase === 'read' ? ' 已读 ' + progress.completed + ' 组。' : '') : '';
  if (live.textContent !== announcement) live.textContent = announcement;
}
function renderDesk() {
  const tasks = state.tasks;
  return heading('desk', '和 Agent 聊聊、查看收藏，或安排稍后运行的任务。', pill(state.modelConfigured ? '已配置模型 API' : '本地规则模式') + '<a class="button" href="#connectors">连接器' + icon('external') + '</a>') +
    doubanImportPanel() + '<div class="chat-layout"><section class="card chat-box"><h2>和 Agent 对话</h2><div class="messages" role="log">' +
    (state.chat.length ? state.chat.map(entry => '<article class="bubble ' + entry.role + '"><small>' + (entry.role === 'user' ? '你' : 'Habitat Agent' + (entry.mode === 'fallback' ? ' · 模型暂不可用' : entry.mode === 'model' ? ' · 模型回答' : entry.mode === 'local' ? ' · 本地规则' : '')) +
      '</small><p>' + esc(entry.text) + '</p>' + evidence(entry.evidence) +
      (entry.doubanImportId && entry.doubanImportId === state.doubanImports?.[0]?.id ? button('查看导入进度','data-jump-import','small plain') : '') +
      (entry.proposalId && state.inbox.some(item => item.id === entry.proposalId && item.status === 'pending') ?
        action('查看收藏预览','inbox','review',entry.proposalId) : '') + '</article>').join('') :
      '<div class="bubble"><p>你可以问「你对我有什么了解？」、说「收藏一本书《海边的卡夫卡》」，也可以说「记住目标：每月读完一本书」。</p></div>') +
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
    '</div></section></div>' + renderResearch();
}
function renderSettings() {
  return heading('settings', '管理信箱通知和你的本地数据。') +
    '<div class="stack settings-stack"><section class="card"><div class="row"><h2>连接器</h2><a class="button small" href="#connectors">管理连接</a></div><p class="dim">配置 Notion、Gmail 或自定义 MCP 服务。</p></section>' +
    '<section class="card"><h2>主动建议</h2><p class="dim">允许 Agent 根据你明确记录的阅读或听歌目标，参考待看、待听收藏发送建议。</p>' +
    '<form class="form" data-form="settings"><label class="check"><input type="checkbox" name="proactive"' +
    (state.settings.proactive ? ' checked' : '') + '>启用主动建议</label><label>检查间隔（分钟）<input type="number" name="interval" min="1" max="10080" required value="' +
    state.settings.interval + '"></label><div><button class="primary">保存设置</button></div></form></section>' +
    '<section class="card"><div class="row"><h2>模型 API</h2>' + pill(state.modelConfigured ? '已配置' : '本地规则模式') +
    '</div><p class="dim">' + (state.modelConfigured ? '连接测试只向模型发送一条固定消息，不会发送收藏或认知。' :
      '在本机配置服务地址和模型名后，可在这里测试连接。') + '</p>' +
    (state.modelConfigured ? button('测试连接', 'data-model-test') + '<p id="model-result" role="status"></p>' : '') + '</section>' +
    '<section class="card"><h2>个人数据</h2><p class="dim">导出房间、收藏、认知、任务、信箱和对话记录。</p><div class="toolbar"><a href="/api/export" class="button" download>导出 JSON</a>' +
    '<a class="button small" href="#desk/douban-import">用 AI 导入豆瓣' + icon('external') + '</a>' +
    action('从文件导入豆瓣记录','douban','open','') + '</div></section></div>';
}

function renderConnectors() {
  const kinds = Object.entries(connectorKinds).map(([key,kind]) => {
    const primary = key === 'notion' || (key === 'gmail' && quickConnect.gmail)
      ? action('连接 ' + kind.name,'connector','connect',key,'primary small')
      : key === 'mcp' ? action('添加 MCP 服务','connector','new',key,'small') : '<small class="connector-setup-label">待启用 Google 授权</small>';
    return '<article class="card connector-provider"><div class="connector-icon ' + key + '" aria-hidden="true">' + kind.icon +
      '</div><h2>' + kind.name + '</h2><p class="dim">' + kind.description + '</p>' +
      '<div class="connector-card-action">' + primary + '</div></article>';
  }).join('');
  const statuses = { saved:'待验证', connected:'已验证', error:'需处理' };
  const entries = (connections || []).map(item => {
    const kind = connectorKinds[item.type];
    return '<article class="card connector-entry"><div class="row start"><div><h3>' + esc(item.name) + '</h3><p class="dim">' +
      esc([kind.name,item.account,item.endpoint].filter(Boolean).join(' · ')) + '</p></div>' + pill(item.mode === 'oauth' && item.status === 'connected' ? '已连接' : statuses[item.status],item.status === 'error') +
      '</div>' + (item.error ? '<p class="connector-error" role="status">' + esc(item.error) + '</p>' : '') +
      (item.checkedAt ? '<small>最近验证 ' + time(item.checkedAt) + '</small>' : '') +
      (item.tools ? '<details><summary>服务工具（' + item.tools.length + '）</summary><ul>' +
        item.tools.map(tool => '<li>' + esc(tool) + '</li>').join('') + '</ul></details>' : '') +
      '<div class="toolbar">' + (item.type === 'gmail' || item.mode === 'oauth' ? action(item.status === 'connected' ? '重新授权' : '去授权','connector','authorize',item.id) : '') +
      action('测试连接','connector','test',item.id) + (item.mode !== 'oauth' ? action('编辑','connector','edit',item.id) : '') +
      action('断开','connector','disconnect',item.id,'small danger') + '</div></article>';
  }).join('');
  return '<a class="back-room" href="#desk">' + icon('arrow-left') + '回到工作台</a>' +
    heading('connectors','选择服务，在服务方授权后回到 Habitat。') +
    (connectorNotice ? '<p class="connector-notice" role="status">' + esc(connectorNotice) + '</p>' : '') +
    '<div class="connector-catalog">' + kinds + '</div><section class="connector-list stack"><h2>我的连接</h2>' +
    (connectorLoadError ? '<p class="connector-error">' + esc(connectorLoadError) + '</p>' + action('重试','connector','reload','') :
      entries || '<p class="dim">' + (connections ? '还没有保存任何连接。' : '正在读取连接…') + '</p>') +
    '<p class="dim connector-caption">连接成功后，Agent 仍需获得任务授权才能使用外部服务。</p></section>' +
    '<details class="connector-advanced"><summary>高级设置</summary><p class="dim">自己管理集成密钥或为这套 Habitat 启用 Google 授权。</p><div class="toolbar">' +
    action('配置 Notion 集成令牌','connector','new','notion','small') +
    action('配置 Google OAuth 客户端','connector','new','gmail','small') + '</div></details>';
}
async function loadConnectors() {
  try {
    const result = await request('/api/connectors');
    connections = result.connectors;
    quickConnect = result.quick || {};
    connectorLoadError = '';
  } catch (error) { connectorLoadError = error.message; }
  if (page() === 'connectors' && !modal.open) render();
}
function connectorForm(type,item) {
  const kind = connectorKinds[type];
  if (!kind) return;
  const oauth = type === 'gmail';
  const secretHint = item ? '<small>留空保留原凭据。' +
    (type === 'mcp' ? '修改 MCP 地址时请重新填写令牌。' : '') + '</small>' : '';
  let inputs;
  if (oauth) {
    const callback = location.origin + '/api/connectors/google/callback';
    inputs = '<label>OAuth Client ID<input name="clientId" autocomplete="off"' + (item ? '' : ' required') + '></label>' +
      '<label>OAuth Client Secret<input name="clientSecret" type="password" autocomplete="new-password"' + (item ? '' : ' required') + '></label>' +
      '<p class="dim">在 Google Cloud 启用 Gmail API，并把下面的地址添加到 Web 应用凭据的授权重定向 URI。</p>' +
      '<label>授权重定向 URI<input readonly value="' + esc(callback) + '"></label>';
  } else {
    inputs = (type === 'mcp' ? '<label>MCP Endpoint<input type="url" name="endpoint" required value="' + esc(item?.endpoint) +
      '" placeholder="https://example.com/mcp"></label>' : '') +
      '<label>' + (type === 'mcp' ? 'Bearer Token（选填）' : 'Notion 集成令牌') +
      '<input name="token" type="password" autocomplete="new-password"' + (type === 'notion' && !item ? ' required' : '') + '></label>' +
      (type === 'mcp' && item ? '<label class="check"><input type="checkbox" name="clearToken">移除已保存的令牌</label>' : '');
  }
  dialog((item ? '编辑 ' : '添加 ') + kind.name, '<form class="form" data-form="connector" data-type="' + type +
    '" data-id="' + esc(item?.id) + '"><label>连接名称<input name="name" maxlength="72" required value="' +
    esc(item?.name || kind.name) + '"></label>' + inputs + secretHint + '<p class="connector-error" role="status" data-connector-form-error></p>' +
    submit('保存连接') + '</form>');
}
async function connectorRequest(body, control) {
  if (control?.disabled) return;
  const original = control?.textContent;
  if (control) {
    control.disabled = true;
    control.setAttribute('aria-busy','true');
    if (['connect','authorize'].includes(body.action)) control.textContent = '正在打开授权…';
    if (body.action === 'test') control.textContent = '正在验证…';
  }
  try {
    const result = await request('/api/connectors',body);
    if (result.authorizationUrl) {
      location.assign(result.authorizationUrl);
      return true;
    }
    connections = result.connectors;
    quickConnect = result.quick || {};
    connectorLoadError = '';
    if (page() === 'connectors') render();
    const item = connections.find(entry => entry.id === body.id);
    if (body.action === 'test') tell(item?.status === 'connected' ? '连接验证通过' : '未能验证连接');
    if (body.action === 'disconnect') tell('连接已断开，本机已移除凭据');
    if (body.action === 'save') tell('已保存连接，请完成验证');
    return true;
  } catch (error) {
    const message = control?.form?.querySelector('[data-connector-form-error]');
    if (message) message.textContent = error.message;
    else tell(error.message);
    return false;
  } finally {
    if (control) {
      control.textContent = original;
      control.disabled = false;
      control.removeAttribute('aria-busy');
    }
  }
}

const views = { room: renderRoom, books: renderAssets, records: renderAssets, films: renderAssets, mind: renderMind,
  inbox: renderInbox, desk: renderDesk, settings: renderSettings, connectors: renderConnectors };
let deferredDeskRender = false;
function render() {
  if (!state) return;
  deferredDeskRender = false;
  const key = page();
  const expanded = Array.from(main.querySelectorAll('details'), detail => detail.open);
  const chatInput = main.querySelector('.chat-box [name="message"]');
  const chatDraft = chatInput?.value;
  const chatFocused = chatInput && document.activeElement === chatInput;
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
  const settingsButton = document.querySelector('.settings-link');
  if (settingsButton) {
    if (['settings', 'connectors'].includes(key)) settingsButton.setAttribute('aria-current', 'page');
    else settingsButton.removeAttribute('aria-current');
  }
  if (key === 'desk') {
    const messages = main.querySelector('.messages');
    messages.scrollTop = messages.scrollHeight;
    const composer = main.querySelector('[name="message"]');
    if (chatDraft) composer.value = chatDraft;
    if (chatFocused) composer.focus({ preventScroll:true });
    main.querySelectorAll('details').forEach((detail, index) => { detail.open = Boolean(expanded[index]); });
  }
}

function dialog(title, body) {
  modal.setAttribute('aria-labelledby', 'dialog-title');
  modal.innerHTML = '<div class="row dialog-head"><h2 id="dialog-title">' + esc(title) + '</h2>' + button('关闭','data-close','plain small') + '</div>' + body;
  if (!modal.open) modal.showModal();
}
const submit = label => '<div class="toolbar"><button class="primary">' + esc(label) + '</button></div>';
const doubanFiles = new WeakMap();

function doubanImportForm() {
  dialog('导入我的豆瓣记录', `<form class="form douban-import" data-form="douban">
    <label>选择书影音记录文件 <input name="file" type="file" accept=".json,.csv,application/json,text/csv"></label>
    <p class="dim">支持 JSON 或 UTF-8 CSV。选择书影音记录明细，确认后导入收藏。</p>
    <div class="import-preview" role="status"></div>
    <div class="toolbar"><button type="submit" class="primary" disabled>确认导入</button></div>
  </form>`);
}

async function previewDouban(form) {
  const file = form.elements.file.files[0];
  const submitButton = form.querySelector('[type="submit"]');
  const output = form.querySelector('.import-preview');
  doubanFiles.delete(form);
  submitButton.disabled = true;
  if (!file) {
    output.textContent = '';
    return;
  }
  output.textContent = '正在读取记录…';
  try {
    const format = file.name.split('.').pop().toLowerCase();
    if (!['csv','json'].includes(format)) throw new Error('请选择解压后的 JSON 或 CSV 书影音明细。');
    if (file.size > 5 * 1024 * 1024) throw new Error('请选择不超过 5 MB 的记录文件。');
    let content;
    try { content = new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer()); }
    catch { throw new Error('文件编码无效，请另存为 UTF-8 再导入。'); }
    const result = await request('/api/douban/import', { action:'preview', format, content });
    if (file !== form.elements.file.files[0] || !form.isConnected) return;
    doubanFiles.set(form, { format, content });
    const stats = [
      result.counts.book ? result.counts.book + ' 本书' : '',
      result.counts.film ? result.counts.film + ' 部电影' : '',
      result.counts.record ? result.counts.record + ' 张唱片' : ''
    ].filter(Boolean);
    const skipped = [result.duplicates ? '重复 ' + result.duplicates + ' 项' : '', result.ignored ? '未识别 ' + result.ignored + ' 项' : ''].filter(Boolean);
    output.innerHTML = `<strong>${result.total ? '可导入 ' + result.total + ' 项' : '没有可新增的记录'}</strong>
      ${stats.length ? `<p>${stats.join(' · ')}</p>` : ''}
      ${skipped.length ? `<p class="dim">${skipped.join(' · ')}</p>` : ''}
      ${result.partial ? '<p class="dim">此文件的来源标记为部分导出。</p>' : ''}
      ${result.sample.length ? `<ul class="import-items">${result.sample.map(item => `<li>
        <span>${esc(item.title)}</span><small>${esc([item.status, item.rating ? item.rating + ' 星' : '', item.douban.markedAt].filter(Boolean).join(' · '))}</small>
        ${item.note ? `<p>${esc(item.note)}</p>` : ''}
      </li>`).join('')}</ul>` : ''}
      ${result.total > result.sample.length ? `<small>仅预览前 ${result.sample.length} 项。</small>` : ''}`;
    submitButton.disabled = result.total === 0;
    submitButton.textContent = result.total ? '导入 ' + result.total + ' 项' : '确认导入';
  } catch (error) {
    if (file === form.elements.file.files[0] && form.isConnected) output.textContent = error.message;
  }
}

async function confirmDouban(form) {
  const file = doubanFiles.get(form);
  if (!file) return;
  loading = true;
  const submitButton = form.querySelector('[type="submit"]');
  const input = form.elements.file;
  const output = form.querySelector('.import-preview');
  submitButton.disabled = input.disabled = true;
  try {
    const result = await request('/api/douban/import', { action:'import', ...file });
    state = result.state;
    doubanFiles.delete(form);
    render();
    if (!modal.open || !modal.contains(form)) return;
    dialog('豆瓣记录导入完成', `<p role="status">已导入 ${result.imported} 项${result.duplicates ? '，跳过 ' + result.duplicates + ' 项重复记录' : ''}。</p>
      ${result.imported ? '<p class="dim">Habitat 会在后台查找匹配的封面。</p>' : ''}
      <div class="toolbar"><a class="button small" href="#books">书架</a><a class="button small" href="#films">电视柜</a><a class="button small" href="#records">唱片架</a></div>`);
  } catch (error) {
    output.textContent = error.message;
    submitButton.disabled = input.disabled = false;
  } finally {
    loading = false;
  }
}

function collectForm(type) {
  const collection = collections[assetPage({ type })];
  dialog('请 AI 收藏' + collection.word, `<form class="form collect-form" data-form="collect" data-type="${esc(type)}">
    <label for="collect-message" class="sr-only">告诉 AI 想收藏什么</label>
    <input id="collect-message" name="message" placeholder="${esc(collection.example)}" required maxlength="300" autocomplete="off">
    <p class="collect-status" role="status"></p>
    ${submit('找封面并预览')}
  </form>`);
  modal.querySelector('#collect-message').focus();
}

async function collectWithAgent(form) {
  loading = true;
  const status = form.querySelector('.collect-status');
  const submitButton = form.querySelector('button:not([type])');
  submitButton.disabled = true;
  status.textContent = '正在识别作品并查找封面…';
  try {
    state = await request('/api/chat', { message: form.elements.message.value, collection: form.dataset.type });
    render();
    if (!modal.open || !modal.contains(form)) return;
    const item = state.inbox.find(entry => entry.id === state.proposalId);
    if (item?.status === 'pending') proposalPreview(item);
    else status.textContent = state.reply || '请再描述一下想收藏的作品。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    loading = false;
    submitButton.disabled = false;
  }
}

function proposalPreview(item) {
  const asset = item.proposal;
  const choices = item.artworkChoices || [];
  const artStatus = asset.cover ? '' : item.catalogUnavailable
    ? '公开目录暂时无法连接，可以先收藏。'
    : choices.length ? '请选择匹配的版本，或先收藏。' : '暂时没找到封面，可以先收藏。';
  const alternatives = choices.filter(choice => choice.cover !== asset.cover);
  const source = /^https:\/\//i.test(asset.metadataSource || '') ?
    `<a href="${esc(asset.metadataSource)}" target="_blank" rel="noreferrer">${icon('external')}资料来源</a>` : '';
  dialog('收藏预览', `<form class="form proposal-form" data-form="proposal" data-inbox="${esc(item.id)}">
    <div class="proposal-preview ${asset.type}-preview">
      ${coverArt(asset)}
      <div><strong>${esc(asset.title)}</strong>
        ${asset.creator ? `<p>${esc(asset.creator)}</p>` : ''}
        ${asset.note ? `<p>${esc(asset.note)}</p>` : ''}
        ${source}
        ${artStatus ? `<p class="dim">${artStatus}</p>` : ''}
      </div>
    </div>
    ${alternatives.length ? `<details${asset.cover ? '' : ' open'}><summary>${asset.cover ? '选择其他版本' : '查看封面候选'}</summary>
      <div class="proposal-choices">
        <label><input type="radio" name="choice" value="" checked> ${asset.cover ? '使用当前封面' : '先保存，暂不添加封面'}</label>
        ${alternatives.map(choice => `<label><input type="radio" name="choice" value="${choices.indexOf(choice)}">
          ${coverArt(choice)}<span>${esc(choice.title)}${choice.creator ? ' · ' + esc(choice.creator) : ''}</span>
        </label>`).join('')}
      </div></details>` : ''}
    <div class="toolbar">
      <button class="primary" type="submit">${asset.id ? '确认更新' : '确认收藏'}</button>
      ${action('拒绝','inbox','reject',item.id,'small')}
    </div>
    <details><summary>更多</summary>${action('编辑草稿','inbox','edit',item.id,'small')}</details>
  </form>`);
  modal.querySelector('button[type="submit"]').focus();
}

function assetForm(asset, inboxId = '') {
  const book = asset.type === 'book';
  dialog(inboxId ? '确认收藏请求' : asset.id ? '编辑收藏' : '添加' + collections[assetPage(asset)].word,
    '<form class="form" data-form="asset" data-id="' + esc(asset.id) + '" data-type="' + asset.type +
    '" data-inbox="' + esc(inboxId) + '"><label>名称<input name="title" required maxlength="300" value="' + esc(asset.title) +
    '"></label><div class="form-grid"><label>' + (book ? '作者' : asset.type === 'film' ? '导演' : '音乐人') + '<input name="creator" value="' + esc(asset.creator) +
    '"></label><label>分类<input name="category" value="' + esc(asset.category) + '" placeholder="' + (asset.type === 'record' ? '例如 爵士' : '例如 科幻') +
    '"></label></div><div class="form-grid"><label>状态<select name="status">' +
    options(book ? ['待读','在读','已读','搁置'] : asset.type === 'film' ? ['想看','在看','已看'] : ['待听','在听','已听'], asset.status) +
    '</select></label><label>关系<select name="relationship">' + options(['收藏','拥有','喜欢','想要','创作'], asset.relationship) +
    '</select></label></div><div class="form-grid"><label>评分<select name="rating">' +
    options([[0,'未评分'],[1,'1 星'],[2,'2 星'],[3,'3 星'],[4,'4 星'],[5,'5 星']], asset.rating) +
    '</select></label><label>封面 URL<input type="url" name="cover" value="' + esc(asset.cover) +
    '" placeholder="https://"></label></div>' + (book ? '<label>页数<input name="pages" type="number" min="1" max="20000" value="' + esc(asset.pages || '') + '"></label>' : '') + '<input type="hidden" name="metadataSource" value="' + esc(asset.metadataSource) +
    '">' + (asset.type === 'film' ? '' : '<div class="toolbar">' + button('查询公开资料','data-lookup') + '<small>只搜索当前名称</small></div><div id="metadata"></div>') +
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
function researchForm() {
  dialog('新建公开资料调研', '<form class="form" data-form="research"><label>调研问题<input name="title" required maxlength="160" ' +
    'placeholder="例如 三个数字书架产品怎么展示个人收藏？"></label><fieldset><legend>允许阅读的公开来源</legend>' +
    state.researchSources.map((source,index) => '<label class="check"><input type="checkbox" name="source" value="' +
      esc(source.id) + '"' + (index < 3 ? ' checked' : '') + '> ' + esc(source.label) + '</label>').join('') +
    '</fieldset><label class="check"><input name="authorized" type="checkbox" required>允许读取所选公开网页，并将调研问题和网页内容发给模型</label>' +
    submit('开始调研') + '</form>');
}
function taskForm() {
  const goals = state.mind.filter(item => !item.deletedAt && item.category === '目标' && item.status !== 'pending');
  dialog('创建收藏回顾任务', '<form class="form" data-form="task"><label>任务目标<input name="title" required maxlength="300" value="回顾我的收藏"></label>' +
    '<label>关联个人目标<select name="goalId">' + options([['','不关联'], ...goals.map(item => [item.id,item.text])]) + '</select></label>' +
    '<div class="form-grid"><label>收藏范围<select name="filter">' + options([['all','全部收藏'],['book','书籍'],['record','唱片'],['film','电影']]) +
    '</select></label><label>触发方式<select name="trigger">' + options([['time','按时间执行'],['new_asset','有新增收藏时']]) +
    '</select></label></div><label>首次执行时间<input name="nextRun" type="datetime-local" step="1" required value="' + localDate(Date.now() + 60_000) +
    '"></label><label>重复间隔（分钟，0 表示单次）<input name="interval" type="number" min="0" max="525600" required value="0"></label>' +
    '<label class="check"><input name="authorized" type="checkbox" required>允许读取所选收藏和关联目标，并将摘要写入本地信箱</label>' +
    submit('创建任务') + '</form>');
}

async function clickAction(element) {
  const { action: kind, verb, id } = element.dataset;
  if (kind === 'connector') {
    if (verb === 'new') return connectorForm(id);
    if (verb === 'connect') return connectorRequest({ type:id, action:'connect' },element);
    if (verb === 'edit') {
      const item = connections?.find(entry => entry.id === id);
      if (item) connectorForm(item.type,item);
      return;
    }
    if (verb === 'reload') return loadConnectors();
    if (verb === 'disconnect' && !window.confirm('断开连接并移除本机凭据？可以重新添加。')) return;
    return connectorRequest({ id, action:verb },element);
  }
  if (kind === 'douban') {
    if (verb === 'cancel') return mutate('douban/cancel', { id }, '已取消豆瓣导入');
    if (verb === 'retry') return mutate('douban/retry', { id });
    if (verb === 'show') return mutate('douban/show', { id }, '正在显示豆瓣窗口', false);
    if (verb === 'start') {
      element.disabled = true;
      try { return await mutate('chat', { message:doubanCommand }); }
      finally { element.disabled = false; }
    }
    return doubanImportForm();
  }
  if (kind === 'asset') {
    if (verb === 'collect') return collectForm(id);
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
  if (kind === 'research') {
    if (verb === 'new') return researchForm();
    await mutate('research', { id, action:'cancel' }, '已请求停止调研');
    return;
  }
  if (kind === 'task') return taskForm();
  if (kind === 'tasks') await mutate('tasks', { id, action: verb }, '任务状态已更新');
  if (kind === 'inbox') {
    if (verb === 'review' || verb === 'edit') {
      const item = state.inbox.find(entry => entry.id === id);
      if (item?.status !== 'pending' || !item.proposal) return;
      if (verb === 'edit') assetForm(item.proposal, id);
      else proposalPreview(item);
      return;
    }
    const previewOpen = modal.open && modal.contains(element);
    if (await mutate('inbox', { id, action: verb }, verb === 'reject' ? '已拒绝请求' : '已标为已读') && previewOpen) modal.close();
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
  if ('jumpImport' in data) {
    const panel = main.querySelector('#item-douban-import');
    panel?.scrollIntoView({ block:'start' });
    panel?.querySelector('h2')?.focus({ preventScroll:true });
  }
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
  if (data.furniture) enterRoomObject(data.furniture);
  if (data.shelfStep) main.querySelector('.shelf-track').scrollBy({left:Number(data.shelfStep)*270,behavior:reducedMotion.matches?'instant':'smooth'});
  if (data.collectionView && collections[page()]) {
    setCollectionView(collections[page()].type, data.collectionView);
    render();
    main.querySelector('[data-collection-view="' + data.collectionView + '"]')?.focus({ preventScroll:true });
    return;
  }
  if ('clearFilters' in data) {
    query = category = '';
    render();
    main.querySelector('#search')?.focus({ preventScroll:true });
    return;
  }
  if ('arrangeBooks' in data) {
    arrangingBooks = !arrangingBooks;
    selectedBook = undefined;
    query = category = '';
    render();
    main.querySelector('[data-arrange-books]').focus({ preventScroll:true });
  }
  if ('turnBook' in data) turnShelfBook();
  if (data.assetOpen && !suppressShelfClick) {
    if (arrangingBooks && element.matches('.shelf-book')) {
      selectShelfBook(data.assetOpen);
      return;
    }
    const asset = state.assets.find(item => item.id === data.assetOpen);
    if (asset) assetDetail(asset, recordOnDeck === asset.id);
  }
  if ('artifactFlip' in data) {
    const detail = element.closest('.asset-detail');
    const asset = state.assets.find(item => item.id === detail.dataset.detailId);
    const nowTurned = detail.classList.toggle('revealed');
    detail.querySelector('.artifact-note').setAttribute('aria-hidden', String(!nowTurned));
    detail.querySelector('.artifact-front')?.setAttribute('aria-hidden', String(nowTurned));
    element.setAttribute('aria-pressed', String(nowTurned));
    element.textContent = objectActions[asset.type][nowTurned ? 1 : 0];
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
  const scene = event.target.closest('.scene');
  const button = event.target.closest('[data-furniture]');
  markFurniture(button?.dataset.furniture || (scene ? sceneView?.pick(event.clientX,event.clientY) : ''));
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
  if (kind === 'collect') return collectWithAgent(form);
  if (kind === 'douban') return confirmDouban(form);
  const button = form.querySelector('button[type=submit],button:not([type])');
  const fields = Object.fromEntries(new FormData(form));
  const { id, type, inbox } = form.dataset;
  if (kind === 'connector') {
    if (await connectorRequest({ ...fields,id,type,action:'save',clearToken:fields.clearToken === 'on' },button)) modal.close();
    return;
  }
  button.disabled = true;
  let saved;
  const message = fields.message;
  if (kind === 'chat') {
    form.elements.message.value = '';
    saved = await mutate('chat', fields);
    if (!saved) form.elements.message.value = message;
    main.querySelector('[name="message"]')?.focus();
  }
  if (kind === 'settings') saved = await mutate('settings', { ...fields, proactive: fields.proactive === 'on' }, '通知设置已保存');
  if (kind === 'proposal') saved = await mutate('inbox', {
    id: inbox, action: 'accept', choice: fields.choice ? Number(fields.choice) : undefined
  }, '收藏已保存');
  if (kind === 'asset') saved = inbox ? await mutate('inbox', { id: inbox, action: 'accept', fields }, '请求已确认') :
    await mutate('assets', { ...fields, id, type }, '收藏已保存');
  if (kind === 'mind') saved = await mutate('mind', { ...fields, id, action:'correct' }, '认知已保存');
  if (kind === 'research') saved = await mutate('research', { title:fields.title,
    sources:new FormData(form).getAll('source'), authorized:fields.authorized === 'on' }, '调研已加入队列');
  if (kind === 'task') saved = await mutate('tasks', { ...fields, nextRun: new Date(fields.nextRun).toISOString(),
    authorized: fields.authorized === 'on' }, '任务已创建');
  if (saved && modal.contains(form)) modal.close();
  button.disabled = false;
});

function filterResults() {
  const template = document.createElement('template');
  template.innerHTML = renderAssets(page());
  const fresh = template.content.querySelector('#results');
  const current = main.querySelector('#results');
  if (!fresh || !current) return;
  current.replaceWith(fresh);
}
document.addEventListener('input', event => {
  if (event.target.id === 'search') { query = event.target.value; filterResults(); }
});
document.addEventListener('change', event => {
  const input = event.target;
  if (input.type === 'file' && input.form?.dataset.form === 'douban') void previewDouban(input.form);
  if (input.id === 'category') { category = input.value; filterResults(); }
  if (!draftRoom) return;
  if (input.id === 'theme') {
    draftRoom.theme = input.value;
    main.querySelector('.scene').dataset.theme = input.value;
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

function selectShelfBook(id) {
  selectedBook = id;
  render();
  document.getElementById('item-' + id)?.focus({ preventScroll:true });
}

async function placeBook(id, row, slot, faceOut) {
  if (loading) return;
  if (await mutate('bookshelf', { id, row, slot, faceOut }, '摆放已保存', false) && page() === 'books') {
    if (arrangingBooks) selectShelfBook(id);
    else render();
  }
}

function turnShelfBook() {
  const books = arrangeBooks(state.assets, state.bookshelf);
  const book = books.find(item => item.asset.id === selectedBook);
  if (!book) return;
  const faceOut = !book.faceOut;
  const slots = Array.from({ length:shelfSlots }, (_, slot) => slot);
  slots.sort((a, b) => Math.abs(a - book.slot) - Math.abs(b - book.slot));
  const slot = slots.find(slot => fitsOnShelf(books, selectedBook, book.row, slot, faceOut));
  if (slot === undefined) return tell('这层没有足够的空间，请先把书移到空位');
  void placeBook(selectedBook, book.row, slot, faceOut);
}

function shelfTarget(surface, x, span, offset = 0) {
  const box = surface.getBoundingClientRect();
  const unit = box.width / shelfSlots;
  const slot = offset ? Math.round((x - box.left - offset) / unit) : Math.floor((x - box.left) / unit);
  return { row:Number(surface.dataset.bookRow), slot:clamp(slot, 0, shelfSlots - span) };
}

main.addEventListener('click', event => {
  if (!arrangingBooks || !selectedBook || suppressShelfClick || event.target.closest('button')) return;
  const surface = event.target.closest('[data-book-row]');
  if (!surface) return;
  const books = arrangeBooks(state.assets, state.bookshelf);
  const book = books.find(item => item.asset.id === selectedBook);
  if (!book) return;
  const { row, slot } = shelfTarget(surface, event.clientX, bookSpan(book.faceOut));
  if (!fitsOnShelf(books, selectedBook, row, slot, book.faceOut)) return tell('这里空间不足，请换一个位置');
  void placeBook(selectedBook, row, slot, book.faceOut);
});

main.addEventListener('pointerdown', event => {
  const element = event.target.closest('.shelf-book');
  if (!arrangingBooks || !element || !event.isPrimary || event.button !== 0 || loading) return;
  const books = arrangeBooks(state.assets, state.bookshelf);
  const book = books.find(item => item.asset.id === element.dataset.assetOpen);
  bookDrag = { element, book, books, pointer:event.pointerId, x:event.clientX, y:event.clientY };
});

window.addEventListener('pointermove', event => {
  if (bookDrag?.pointer !== event.pointerId) return;
  const moving = bookDrag;
  if (!moving.ghost) {
    if (Math.hypot(event.clientX - moving.x, event.clientY - moving.y) < 6) return;
    const box = moving.element.getBoundingClientRect();
    moving.offsetX = moving.x - box.left;
    moving.offsetY = moving.y - box.top;
    moving.ghost = document.createElement('div');
    moving.ghost.className = 'book-drag-ghost';
    moving.ghost.setAttribute('aria-hidden', 'true');
    const copy = moving.element.cloneNode(true);
    copy.removeAttribute('id');
    copy.tabIndex = -1;
    moving.ghost.append(copy);
    moving.ghost.style.width = box.width + 'px';
    moving.ghost.style.height = box.height + 'px';
    document.body.append(moving.ghost);
    moving.marker = document.createElement('div');
    moving.marker.className = 'book-drop-marker';
    moving.marker.setAttribute('aria-hidden', 'true');
    moving.element.setPointerCapture(event.pointerId);
    moving.element.classList.add('being-moved');
    suppressShelfClick = true;
  }
  moving.ghost.style.left = event.clientX - moving.offsetX + 'px';
  moving.ghost.style.top = event.clientY - moving.offsetY + 'px';
  const surface = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-book-row]');
  if (!surface) {
    moving.marker.remove();
    moving.destination = undefined;
    return;
  }
  const { asset, faceOut } = moving.book;
  const span = bookSpan(faceOut);
  const { row, slot } = shelfTarget(surface, event.clientX, span, moving.offsetX);
  const valid = fitsOnShelf(moving.books, asset.id, row, slot, faceOut);
  moving.marker.style.gridColumn = (slot + 1) + ' / span ' + span;
  moving.marker.classList.toggle('blocked', !valid);
  surface.append(moving.marker);
  moving.destination = { row, slot, valid };
});

function finishBookDrag(event) {
  if (bookDrag?.pointer !== event.pointerId) return;
  const moving = bookDrag;
  bookDrag = undefined;
  if (!moving.ghost) return;
  moving.ghost.remove();
  moving.marker.remove();
  moving.element.classList.remove('being-moved');
  setTimeout(() => { suppressShelfClick = false; });
  if (event.type !== 'pointerup' || !moving.destination || !arrangingBooks) return;
  const { row, slot, valid } = moving.destination;
  if (!valid) return tell('这里空间不足，请换一个位置');
  if (row !== moving.book.row || slot !== moving.book.slot) {
    void placeBook(moving.book.asset.id, row, slot, moving.book.faceOut);
  }
}
window.addEventListener('pointerup', finishBookDrag);
window.addEventListener('pointercancel', finishBookDrag);
window.addEventListener('lostpointercapture', finishBookDrag);

main.addEventListener('keydown', event => {
  const element = event.target.closest('.shelf-book');
  if (!arrangingBooks || !element || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const books = arrangeBooks(state.assets, state.bookshelf);
  const id = element.dataset.assetOpen;
  const { row, slot, faceOut } = books.find(book => book.asset.id === id);
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const targetRow = row + (event.key === 'ArrowUp' ? -1 : 1);
    if (targetRow >= 0 && targetRow <= lastBookRow(books) && fitsOnShelf(books, id, targetRow, slot, faceOut)) {
      return void placeBook(id, targetRow, slot, faceOut);
    }
  } else {
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    for (let next = slot + direction; next >= 0 && next + bookSpan(faceOut) <= shelfSlots; next += direction) {
      if (fitsOnShelf(books, id, row, next, faceOut)) return void placeBook(id, row, next, faceOut);
    }
  }
  tell('这个方向没有可用位置');
});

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
  const track = event.target.closest('.record-track, .film-track');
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
  arrangingBooks = false;
  selectedBook = undefined;
  query = '';
  category = '';
  if (modal.open) modal.close();
  render();
  if (page() === 'connectors') {
    const current = new URL(location.href);
    const outcome = current.searchParams.get('connection');
    if (['connected','failed','cancelled'].includes(outcome)) {
      connectorNotice = { connected:'授权成功，连接已添加。', failed:'未能验证授权，请重新连接。', cancelled:'未完成授权。你可以重新连接。' }[outcome];
      current.searchParams.delete('connection');
      history.replaceState(history.state,'',current);
      render();
    }
    loadConnectors();
  }
  const target = location.hash.split('/')[1];
  if (target) {
    document.getElementById('item-' + target)?.scrollIntoView({ block: 'center', inline: 'center' });
    if (Object.hasOwn(collections,page())) {
      const asset=state.assets.find(item=>item.id===target);
      if (asset) assetDetail(asset, recordOnDeck === asset.id);
    }
  }
  else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', go);
window.addEventListener('focus', sync);
async function sync() {
  if (loading || syncing || draftRoom || arrangingBooks || modal.open || document.hidden) return;
  const editing = () => {
    const focused = main.querySelector('input:focus, textarea:focus, select:focus');
    return focused && !focused.matches('.chat-box [name="message"]');
  };
  if (editing()) return;
  syncing = true;
  const previous = state;
  try {
    const latest = await request('/api/state');
    if (loading || state !== previous || draftRoom || modal.open || editing()) return;
    if (page() === 'desk' && previous) {
      const { doubanImports: oldImports, ...oldDesk } = previous;
      const { doubanImports: newImports, ...newDesk } = latest;
      const deskChanged = JSON.stringify(oldDesk) !== JSON.stringify(newDesk);
      const hasDraft = Boolean(main.querySelector('.chat-box [name="message"]:focus')?.value);
      if (hasDraft || (!deskChanged && !deferredDeskRender)) {
        state = latest;
        if (deskChanged) {
          deferredDeskRender = true;
          if (previous.inbox.length !== latest.inbox.length) renderNav();
        }
        if (JSON.stringify(oldImports) !== JSON.stringify(newImports)) updateDoubanPanel();
        return;
      }
    } else if (JSON.stringify(latest) === JSON.stringify(previous)) return;
    state = latest;
    if (['settings','connectors'].includes(page())) renderNav();
    else render();
  } catch (error) {
    if (!state) main.textContent = '暂时打不开房间：' + error.message;
  } finally { syncing = false; }
}
try { state = await request('/api/state'); go(); } catch (error) { main.textContent = '暂时打不开房间：' + error.message; }
setInterval(sync, 2500);


document.addEventListener('error', event => {
  if (event.target.matches?.('.object-cover img')) event.target.remove();
}, true);
