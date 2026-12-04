import { connectorAction, connectorState, finishAuthorization } from './connectors.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { change, read, now, id, home } from './store.mjs';
import { listeningPicks, savedListeningPick } from './public/listening-tray.js';
import { arrangeBooks, fitsOnShelf, insertBefore, lastBookRow } from './public/bookshelf.js';
import { assetStatuses, clean, requireThat, saveAsset, saveMind, deleteAsset, candidate, notify, answer, assetEvidence } from './domain.mjs';

import { commitDoubanImport, maxImportBytes, parseDoubanFile, planDoubanImport } from './douban-import.mjs';
import { artworkSummary, loadCover, requeueDoubanArtwork } from './douban-covers.mjs';
import { cancelDoubanImport, doubanImportIntent, queueDoubanImport, retryDoubanImport, showDoubanWindow } from './douban-sync.mjs';
import { changeResearch, researchSources } from './research-jobs.mjs';
import { extractAssetRequest, findAssetArtwork, generate, metadata, modelConfigured, testModel } from './integrations.mjs';

const port = Number(process.env.PORT || 4173);
const origin = 'http://127.0.0.1:' + port;
const researchConfigured = modelConfigured && Boolean(process.env.HABITAT_MODEL_API_KEY) && process.env.HABITAT_WEB_ONLY !== '1';
function legacyDoubanResult(state, job, result) {
  if (!result.imported) return result;
  const receipts = state.inbox.filter(item => item.title === '豆瓣导入完成' && item.body === job.message && item.createdAt >= job.createdAt);
  if (receipts.length !== 1) return result;
  const entries = state.assets.filter(asset => asset.source === '豆瓣记录导入' &&
    asset.createdAt >= job.createdAt && asset.createdAt <= receipts[0].createdAt);
  if (entries.length !== result.imported) return result;
  const counts = { book:0, film:0, record:0 };
  for (const asset of entries) counts[asset.type]++;
  return { ...result, counts, assetIds:entries.map(asset => asset.id) };
}

function clientState() {
  const raw = read();
  const { doubanArtwork, doubanArtworkMissing, doubanImports, ...state } = raw;
  const research = (state.research || []).map(({ report, owner, leaseUntil, ...job }) => ({ ...job, hasReport:Boolean(report) }));
  const artwork = new Set((doubanArtwork || []).map(item => item.id));
  const assets = new Map(state.assets.map(asset => [asset.id, asset]));
  const imports = (doubanImports || []).map(({ owner, leaseUntil, showWindow, result, ...job }) => {
    if (!result) return job;
    const { assetIds, ...summary } = result.assetIds ? result : legacyDoubanResult(state, job, result);
    if (!assetIds) return { ...job, result:summary };
    const covers = { pending:0, found:0, missing:0 };
    for (const id of assetIds) {
      const asset = assets.get(id);
      if (asset) covers[asset.cover ? 'found' : artwork.has(id) ? 'pending' : 'missing']++;
    }
    return { ...job, result:{ ...summary, covers } };
  });
  return { ...state, artwork: artworkSummary(raw), research, doubanImports:imports, modelConfigured, researchConfigured, researchSources };
}
const files = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/room.js': ['room.js', 'text/javascript'],
  '/bookshelf.js': ['bookshelf.js', 'text/javascript'],
  '/book-study.html': ['book-study.html', 'text/html'],
  '/book-study.js': ['book-study.js', 'text/javascript'],
  '/immersive-room.js': ['immersive-room.js', 'text/javascript'],
  '/listening-tray.js': ['listening-tray.js', 'text/javascript'],
  '/after-hours.css': ['after-hours.css', 'text/css'],
  '/after-hours-room.webp': ['after-hours-room.webp', 'image/webp'],
  '/editorial-books.webp': ['editorial-books.webp', 'image/webp'],
  '/editorial-records.webp': ['editorial-records.webp', 'image/webp'],
  '/editorial-films.webp': ['editorial-films.webp', 'image/webp'],
  '/instrument.woff2': ['../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', 'font/woff2'],
  '/dm-sans.woff2': ['../node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2', 'font/woff2'],
  '/three.module.js': ['../node_modules/three/build/three.module.js', 'text/javascript'],
  '/three.core.js': ['../node_modules/three/build/three.core.js', 'text/javascript'] };

function room(state, body) {
  requireThat(['fern', 'dusk', 'sand'].includes(body.theme) && Array.isArray(body.furniture), '房间布局无效');
  const furniture = home.map(defaultItem => {
    const item = body.furniture.find(item => item?.key === defaultItem.key) ??
      (defaultItem.key === 'films' ? state.room.furniture.find(item => item.key === 'films') : undefined);
    requireThat(item && Number.isFinite(item.x) && Number.isFinite(item.y), '家具位置无效');
    return { key: item.key, visible: Boolean(item.visible), x: Math.max(10, Math.min(90, item.x)),
      y: Math.max(32, Math.min(89, item.y)) };
  });
  state.room = { theme: body.theme, furniture };
}

function moveBook(state, { id, row, slot, faceOut, beforeId }) {
  let books = arrangeBooks(state.assets, state.bookshelf);
  const book = books.find(book => book.asset.id === id);
  requireThat(book, '这本书已不在收藏中');
  requireThat(Number.isInteger(row) && row >= 0 && row <= lastBookRow(books) &&
    Number.isInteger(slot) && typeof faceOut === 'boolean', '书架位置无效');
  if (beforeId) {
    const target = books.find(item => item.asset.id === beforeId);
    requireThat(target && target.row === row && target.slot === slot && target !== book, '书架位置已变化，请重新选择');
    books = insertBefore(books, id, beforeId);
  } else {
    requireThat(fitsOnShelf(books, id, row, slot, faceOut), '这里空间不足，请换一个位置');
    Object.assign(book, { row, slot, faceOut });
  }
  state.bookshelf = books.map(({ asset, row, slot, faceOut }) => ({ id: asset.id, row, slot, faceOut }));
}

function task(state, body) {
  if (!body.id) {
    const title = clean(body.title);
    const nextRun = typeof body.nextRun === 'number' ? body.nextRun : Date.parse(body.nextRun);
    const interval = Number(body.interval || 0);
    requireThat(title && Number.isFinite(nextRun) && nextRun > Date.now() - 60_000, '请填写目标和有效的执行时间');
    requireThat(Number.isInteger(interval) && interval >= 0 && interval <= 525600, '重复间隔至少为 1 分钟');
    requireThat(['all', 'book', 'record', 'film'].includes(body.filter) && ['time', 'new_asset'].includes(body.trigger), '请选择任务范围与触发条件');
    requireThat(body.trigger !== 'new_asset' || interval > 0, '新增收藏检查需要设置重复间隔');
    requireThat(body.authorized === true, '请授权任务读取所选收藏并写入信箱');
    requireThat(!body.goalId || state.mind.some(item => item.id === body.goalId && item.category === '目标' && item.status !== 'pending' && !item.deletedAt), '请选择有效的目标');
    state.tasks.unshift({ id: id(), title, nextRun, interval, status: 'scheduled', createdAt: now(),
      cursor: now(), attempt: 0, filter: body.filter, trigger: body.trigger, goalId: clean(body.goalId),
      plan: '读取所选收藏并生成摘要', permission: '读取所选收藏和关联目标，结果写入本地信箱' });
    return;
  }
  const item = state.tasks.find(item => item.id === body.id);
  requireThat(item, '任务不存在');
  if (body.action === 'pause' && item.status === 'scheduled') item.status = 'paused';
  else if (body.action === 'resume' && item.status === 'paused') {
    item.status = 'scheduled';
    item.nextRun = Math.max(item.nextRun, Date.now());
  } else if (body.action === 'retry' && item.status === 'failed') {
    item.status = 'scheduled';
    item.attempt = 0;
    item.nextRun = Date.now();
  } else if (body.action === 'cancel' && ['scheduled', 'paused', 'failed'].includes(item.status)) item.status = 'cancelled';
  else requireThat(false, '当前任务状态不支持此操作');
}

function inbox(state, body) {
  const item = state.inbox.find(item => item.id === body.id);
  requireThat(item, '消息不存在');
  if (body.action === 'read') {
    item.readAt ||= now();
    return;
  }
  requireThat(item.status === 'pending' && ['accept', 'reject'].includes(body.action), '此操作已处理');
  if (body.action === 'accept') {
    if (item.proposal.id && item.proposal.updatedAt) {
      const current = state.assets.find(asset => asset.id === item.proposal.id);
      requireThat(current?.updatedAt === item.proposal.updatedAt, '收藏已更新或删除，请拒绝这条旧请求后重新发起');
    }
    const choice = body.choice === undefined ? null : item.artworkChoices?.[body.choice];
    requireThat(body.choice === undefined || (Number.isInteger(body.choice) && choice), '封面选项已失效');
    const artwork = choice ? { cover: choice.cover, metadataSource: choice.source, creator: item.requestedCreator || choice.creator } : {};
    const asset = saveAsset(state, { ...item.proposal, ...artwork, ...body.fields, id: item.proposal.id, type: item.proposal.type }, 'Agent 提议，用户确认');
    item.evidence = [assetEvidence(asset)];
  }
  item.readAt ||= now();
  item.status = body.action === 'accept' ? 'accepted' : 'rejected';
}

async function chat(body) {
  const message = clean(body.message, 3000);
  requireThat(message, '请输入消息');
  if (body.researchId) {
    const job = read().research?.find(item => item.id === body.researchId && item.status === 'completed' && item.report);
    requireThat(job && modelConfigured, '请先打开已完成的报告，并确认模型已配置');
    let reply;
    try { reply = await generate(message, { researchTitle:job.title, report:job.report.slice(0,12000) }); }
    catch { requireThat(false, '暂时无法回答这次追问，请稍后重试'); }
    requireThat(reply, '模型没有返回回答，请稍后重试');
    return change(state => {
      state.chat.push({ role:'user', text:message, at:now(), researchId:job.id },
        { role:'agent', text:reply, at:now(), researchId:job.id, mode:'model' });
    });
  }
  const type = body.collection;
  requireThat(type === undefined || Object.hasOwn(assetStatuses, type), '收藏类型无效');
  const doubanScopes = type ? null : doubanImportIntent(message);
  if (doubanScopes) return change(state => queueDoubanImport(state, message, doubanScopes));
  const memory = message.match(/^记住(?:我的)?(事实|偏好|目标|状态)[：:]\s*(.+)$/s);
  if (memory && !type) return change(state => {
    const item = saveMind(state, { category: memory[1], text: memory[2], source: '用户在 Agent 对话中明确记录' });
    state.chat.push({ role: 'user', text: message, at: now() },
      { role: 'agent', text: '已经记在镜子里。你随时可以修正或删除。', evidence: [{ type: 'mind', id: item.id, label: item.text }], at: now() });
  });
  const mayRequestAsset = /收藏|添加|加入|更新|修改|收录|记下|记录|读完|读过|听完|听过|看完|看过|书架|唱片架|电视柜/.test(message);
  const declinesChanges = /(?:不想|不要|不用|无需|别|不必|不需要)\s*(?:帮我)?\s*(?:收藏|添加|加入|更新|修改|收录|记下|记录)/.test(message);
  let proposal = declinesChanges ? null : candidate(message, type);
  if (!declinesChanges && modelConfigured && (type || mayRequestAsset) && (!proposal || !/书|唱片|专辑|电影/.test(message.split(/[《「“"]/)[0]))) {
    try {
      proposal = await extractAssetRequest(message, type) || proposal;
    } catch (error) {
      console.warn('Model asset extraction unavailable:', error.message);
    }
  }
  if (type && !proposal && !declinesChanges && !/[？?]|(?:吗|么|呢)[。！!\s]*$/.test(message)) {
    const title = message.replace(/^(?:请|麻烦)?\s*(?:帮我|给我|我想)?\s*(?:收藏|添加|加入|收录)?\s*/, '').trim();
    if (title && title.length <= 300) proposal = { type, title };
  }
  if (type && !proposal) requireThat(false, '请直接说出想收藏的一件作品。');
  if (proposal) {
    const updateRequested = proposal.action === 'update' || (!proposal.action && /更新|修改|读完|读过|听完|听过|看完|看过|已读|已听|已看/.test(message));
    const existing = read().assets.find(asset => asset.type === proposal.type && asset.title.toLowerCase() === proposal.title.toLowerCase() &&
      (!asset.creator || !proposal.creator || asset.creator.toLowerCase() === proposal.creator.toLowerCase()));
    const catalog = (existing ? updateRequested && !existing.cover : proposal.action !== 'update')
      ? await findAssetArtwork(proposal) : {};
    return change(state => {
      const matches = state.assets.filter(asset => asset.type === proposal.type && asset.title.toLowerCase() === proposal.title.toLowerCase() &&
        (!asset.creator || !proposal.creator || asset.creator.toLowerCase() === proposal.creator.toLowerCase()));
      const [previous] = matches;
      const evidence = matches.map(assetEvidence);
      let text;
      let proposalId;
      if (matches.length > 1) text = '有多个同名条目。请告诉我作者、音乐人或导演，或从收藏详情打开要改的条目。';
      else if (previous && !updateRequested) text = '收藏里已经有《' + proposal.title + '》。可以在收藏详情中编辑，或告诉我想更新什么。';
      else if (!previous && proposal.action === 'update') text = '没有找到《' + proposal.title + '》。请核对名称，或告诉我将它加入收藏。';
      else {
        const operation = previous ? '更新' : '收藏';
        const fields = Object.fromEntries(Object.entries(proposal).filter(([key, value]) => key !== 'action' && value !== undefined && value !== ''));
        const match = previous?.cover ? null : catalog.artwork;
        const artwork = match ? { cover: match.cover, metadataSource: match.source, creator: proposal.creator || match.creator } : {};
        const item = notify(state, operation + '《' + proposal.title + '》', 'Agent 已准备好收藏预览。', evidence, { ...previous, ...fields, ...artwork });
        item.artworkChoices = previous?.cover ? [] : (catalog.choices || []);
        item.requestedCreator = proposal.creator || previous?.creator || '';
        item.catalogUnavailable = Boolean(catalog.unavailable);
        proposalId = item.id;
        text = '《' + proposal.title + '》已准备好，确认后放入你的房间。';
      }
      state.chat.push({ role: 'user', text: message, at: now() }, { role: 'agent', text, evidence, proposalId, at: now() });
      return { proposalId, reply: text };
    });
  }
  const snapshot = read();
  const fallback = answer(snapshot, message);
  let generated;
  let modelError = false;
  if (modelConfigured) {
    try {
      generated = await generate(message, fallback.evidence.length || fallback.personal ? fallback.text : null);
      modelError = !generated;
    } catch (error) {
      modelError = true;
      console.warn('Model unavailable:', error.message);
    }
  }
  change(state => {
    const latest = answer(state, message);
    const usedModel = generated && JSON.stringify(latest) === JSON.stringify(fallback);
    const reply = usedModel ? generated : modelError && !latest.personal && !latest.evidence.length
      ? '模型暂时没有返回回复，请稍后重试。'
      : latest.text;
    const mode = usedModel ? 'model' : modelError ? 'fallback' : 'local';
    state.chat.push({ role: 'user', text: message, at: now() }, { role: 'agent', evidence: latest.evidence, text: reply, mode, at: now() });
  });
}

const actions = {
  '/api/douban/cancel': cancelDoubanImport,
  '/api/douban/retry': retryDoubanImport,
  '/api/douban/show': showDoubanWindow,
  '/api/douban/artwork': (state, body) => {
    requireThat(body.action === 'refill', '不支持的封面操作');
    requeueDoubanArtwork(state);
  },
  '/api/research': (state, body) => changeResearch(state, body, researchConfigured),
  '/api/room': room, '/api/bookshelf': moveBook,
  '/api/assets': (state, body) => body.action === 'delete' ? deleteAsset(state, body.id) : saveAsset(state, body),
  '/api/listening-tray': (state, body) => {
    const pick = listeningPicks.find(item => item.id === body.pickId);
    requireThat(body.action === 'collect' && pick, '找不到这张待试听唱片');
    if (savedListeningPick(state.assets, pick)) return;
    const { type, title, creator, category, metadataSource } = pick;
    saveAsset(state, { type, title, creator, category, metadataSource }, '试听推荐');
  },
  '/api/mind': saveMind, '/api/tasks': task, '/api/inbox': inbox,
  '/api/settings': (state, body) => {
    const interval = Number(body.interval);
    requireThat(Number.isInteger(interval) && interval >= 1 && interval <= 10080, '通知间隔需要在 1 分钟到 7 天之间');
    state.settings = { proactive: body.proactive === true, interval };
    state.proactive.next = state.settings.proactive ? Date.now() : null;
  }
};

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function getBody(req, limit = 100_000) {
  const chunks = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    requireThat(length <= limit, '请求过大');
    chunks.push(part);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { requireThat(false, '请求格式无效'); }
  requireThat(data && typeof data === 'object' && !Array.isArray(data), '请求格式无效');
  return data;
}

// Off by default. `HABITAT_LAN=1` lets a phone on the same network open the room.
const lanAccess = process.env.HABITAT_LAN === '1';
const localHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
function allowedHost(host) {
  if (localHosts.has(host)) return true;
  if (!lanAccess) return false;
  const name = String(host || '').replace(/:\d+$/, '');
  return /^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)\d+\.\d+$/.test(name);
}

const server = createServer(async (req, res) => {
  if (!allowedHost(req.headers.host)) return json(res, 403, { error: '仅支持本机访问' });
  const requestOrigin = 'http://' + req.headers.host;
  const url = new URL(req.url, requestOrigin);
  const path = url.pathname;
  try {
    if (req.method === 'GET' && path === '/api/connectors') return json(res, 200, connectorState());
    if (req.method === 'GET' && ['/api/connectors/google/callback','/api/connectors/notion/callback'].includes(path)) {
      const outcome = await finishAuthorization(url, requestOrigin);
      if (outcome === 'expired') return json(res, 400, { error:'授权请求已失效，请回到 Habitat 再发起一次。' });
      res.writeHead(303, { Location:'/?connection=' + outcome + '#connectors', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer' });
      return res.end();
    }
    if (req.method === 'GET' && ['/api/state', '/api/export'].includes(path)) {
      if (path === '/api/export') res.setHeader('Content-Disposition', 'attachment; filename="habitat-export.json"');
      return json(res, 200, path === '/api/export' ? read() : clientState());
    }
    if (req.method === 'GET' && path === '/api/cover') {
      const image = await loadCover(url.searchParams.get('src') || '');
      if (!image) {
        res.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
        return res.end('no cover');
      }
      res.writeHead(200, {
        'Content-Type':image.type, 'Content-Length':image.body.length, 'X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer', 'Cache-Control':'public, max-age=31536000, immutable'
      });
      return res.end(image.body);
    }
    const reportMatch = /^\/api\/research\/([a-f0-9-]+)\/report$/.exec(path);
    if (req.method === 'GET' && reportMatch) {
      const job = read().research?.find(item => item.id === reportMatch[1] && item.status === 'completed');
      if (!job?.report) return json(res, 404, { error:'没有可下载的报告' });
      res.writeHead(200, {
        'Content-Type':'text/markdown; charset=utf-8', 'X-Content-Type-Options':'nosniff',
        'Content-Disposition':'attachment; filename="habitat-research-' + job.id + '.md"', 'Cache-Control':'no-store'
      });
      return res.end(job.report);
    }
    if (req.method === 'GET' && Object.hasOwn(files, path)) {
      const [file, type] = files[path];
      const content = await readFile(new URL('./public/' + file, import.meta.url));
      res.writeHead(200, {
        'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
      });
      return res.end(content);
    }
    if (req.method === 'POST' && (Object.hasOwn(actions, path) || ['/api/chat', '/api/metadata', '/api/model/test', '/api/connectors', '/api/douban/import'].includes(path))) {
      const allowed = [origin, requestOrigin, 'http://localhost:' + port];
      if ((req.headers.origin && !allowed.includes(req.headers.origin)) ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        !req.headers['content-type']?.startsWith('application/json')) return json(res, 403, { error: '请求来源无效' });
      const body = await getBody(req, path === '/api/douban/import' ? maxImportBytes * 2 + 1024 : undefined);
      if (path === '/api/douban/import') {
        requireThat(['preview', 'import'].includes(body.action), '请选择预览或导入');
        const parsed = parseDoubanFile(body);
        if (body.action === 'import') {
          const { assetIds, ...result } = change(state => commitDoubanImport(state, parsed));
          return json(res, 200, { ...result, state: clientState() });
        }
        const { additions, duplicates, ignored, partial } = planDoubanImport(read(), parsed);
        const counts = { book:0, film:0, record:0 };
        for (const addition of additions) counts[addition.type]++;
        return json(res, 200, { total:additions.length, counts, duplicates, ignored, partial, sample:additions.slice(0, 12) });
      }
      if (path === '/api/connectors') return json(res, 200, await connectorAction(body, requestOrigin));
      if (path === '/api/model/test') return json(res, 200, await testModel());
      if (path === '/api/metadata') return json(res, 200, await metadata(body));
      if (path === '/api/chat') return json(res, 200, { ...await chat(body), ...clientState() });
      change(state => actions[path](state, body));
      return json(res, 200, clientState());
    }
    return json(res, 404, { error: '找不到该页面' });
  } catch (error) {
    if (!error.status) console.error(error);
    return json(res, error.status || 500, { error: error.status ? error.message : '发生错误，请重试' });
  }
});
server.listen(port, lanAccess ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('Habitat · ' + origin + (lanAccess ? ' · 局域网已开放' : ''));
  if (process.env.HABITAT_WEB_ONLY === '1') return;

  const workers = new Set();
  let stopping = false;
  function supervise(file, env) {
    if (stopping) return;
    const worker = fork(fileURLToPath(new URL(file, import.meta.url)), { env, execArgv: [] });
    workers.add(worker);
    worker.on('error', () => console.error('Unable to start Habitat worker:', file));
    worker.once('close', () => {
      workers.delete(worker);
      if (!stopping) setTimeout(() => supervise(file, env), 1500);
    });
  }
  const workerEnv = { ...process.env };
  delete workerEnv.HABITAT_MODEL_API_KEY;
  supervise('./worker.mjs', workerEnv);
  if (researchConfigured) {
    const allowed = ['HABITAT_DB','HABITAT_MODEL','HABITAT_MODEL_BASE_URL','HABITAT_MODEL_API_KEY','NODE_EXTRA_CA_CERTS','TMPDIR'];
    const researchEnv = Object.fromEntries(allowed.filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
    supervise('./research-worker.mjs', researchEnv);
  }
  function stop() {
    stopping = true;
    for (const worker of workers) worker.kill();
    server.close(() => process.exit(0));
  }
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, stop);
});
