import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { change, read, now, id, home } from './store.mjs';
import { clean, requireThat, saveAsset, saveMind, deleteAsset, candidate, notify, answer, assetEvidence } from './domain.mjs';

import { extractAssetRequest, generate, metadata, modelConfigured, testModel } from './integrations.mjs';

const port = Number(process.env.PORT || 4173);
const origin = 'http://127.0.0.1:' + port;
const modelMode = { modelConfigured };
const files = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/room.js': ['room.js', 'text/javascript'],
  '/instrument.woff2': ['../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', 'font/woff2'],
  '/dm-sans.woff2': ['../node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2', 'font/woff2'],
  '/three.module.js': ['../node_modules/three/build/three.module.js', 'text/javascript'],
  '/three.core.js': ['../node_modules/three/build/three.core.js', 'text/javascript'] };

function room(state, body) {
  requireThat(['fern', 'dusk', 'sand'].includes(body.theme) && Array.isArray(body.furniture), '房间布局无效');
  const furniture = home.map(defaultItem => {
    const item = body.furniture.find(item => item?.key === defaultItem.key);
    requireThat(item && Number.isFinite(item.x) && Number.isFinite(item.y), '家具位置无效');
    return { key: item.key, visible: Boolean(item.visible), x: Math.max(10, Math.min(90, item.x)),
      y: Math.max(32, Math.min(89, item.y)) };
  });
  state.room = { theme: body.theme, furniture };
}

function task(state, body) {
  if (!body.id) {
    const title = clean(body.title);
    const nextRun = typeof body.nextRun === 'number' ? body.nextRun : Date.parse(body.nextRun);
    const interval = Number(body.interval || 0);
    requireThat(title && Number.isFinite(nextRun) && nextRun > Date.now() - 60_000, '请填写目标和有效的执行时间');
    requireThat(Number.isInteger(interval) && interval >= 0 && interval <= 525600, '重复间隔至少为 1 分钟');
    requireThat(['all', 'book', 'record'].includes(body.filter) && ['time', 'new_asset'].includes(body.trigger), '请选择任务范围与触发条件');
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
    const asset = saveAsset(state, { ...item.proposal, ...body.fields, id: item.proposal.id, type: item.proposal.type }, 'Agent 提议，用户确认');
    item.evidence = [assetEvidence(asset)];
  }
  item.readAt ||= now();
  item.status = body.action === 'accept' ? 'accepted' : 'rejected';
}

async function chat(body) {
  const message = clean(body.message, 3000);
  requireThat(message, '请输入消息');
  const memory = message.match(/^记住(?:我的)?(事实|偏好|目标|状态)[：:]\s*(.+)$/s);
  if (memory) return change(state => {
    const item = saveMind(state, { category: memory[1], text: memory[2], source: '用户在 Agent 对话中明确记录' });
    state.chat.push({ role: 'user', text: message, at: now() },
      { role: 'agent', text: '已经记在镜子里。你随时可以修正或删除。', evidence: [{ type: 'mind', id: item.id, label: item.text }], at: now() });
  });
  const mayRequestAsset = /收藏|添加|加入|更新|修改|收录|记下|记录|读完|读过|听完|听过|书架|唱片架/.test(message);
  const declinesChanges = /(?:不想|不要|不用|无需|别|不必|不需要)\s*(?:帮我)?\s*(?:收藏|添加|加入|更新|修改|收录|记下|记录)/.test(message);
  let proposal = declinesChanges ? null : candidate(message);
  if (!proposal && !declinesChanges && mayRequestAsset && modelConfigured) {
    try {
      proposal = await extractAssetRequest(message);
    } catch (error) {
      console.warn('Model asset extraction unavailable:', error.message);
    }
  }
  if (proposal) return change(state => {
    const matches = state.assets.filter(asset => asset.type === proposal.type && asset.title.toLowerCase() === proposal.title.toLowerCase() &&
      (!asset.creator || !proposal.creator || asset.creator.toLowerCase() === proposal.creator.toLowerCase()));
    const [previous] = matches;
    const evidence = matches.map(assetEvidence);
    const updateRequested = proposal.action === 'update' || (!proposal.action && /更新|修改|读完|读过|听完|听过|已读|已听/.test(message));
    let text;
    if (matches.length > 1) text = '有多个同名条目。请告诉我作者或音乐人，或从收藏详情打开要改的条目。';
    else if (previous && !updateRequested) text = '收藏里已经有《' + proposal.title + '》。可以在收藏详情中编辑，或告诉我想更新什么。';
    else if (!previous && proposal.action === 'update') text = '没有找到《' + proposal.title + '》。请核对名称，或告诉我将它加入收藏。';
    else {
      const operation = previous ? '更新' : '收藏';
      const fields = Object.fromEntries(Object.entries(proposal).filter(([key, value]) => key !== 'action' && value !== undefined && value !== ''));
      const reason = proposal.action ? '模型根据你在对话中的请求生成了草稿，请核对内容。' : '来自你在 Agent 对话中的请求。';
      notify(state, operation + '《' + proposal.title + '》', reason, evidence, { ...previous, ...fields });
      text = '我把' + operation + '《' + proposal.title + '》的请求放进了信箱。你可以编辑、确认或拒绝。';
    }
    state.chat.push({ role: 'user', text: message, at: now() }, { role: 'agent', text, evidence, at: now() });
  });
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
  '/api/room': room, '/api/assets': (state, body) => body.action === 'delete' ? deleteAsset(state, body.id) : saveAsset(state, body),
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
async function getBody(req) {
  let buffer = '';
  for await (const part of req) {
    buffer += part;
    requireThat(buffer.length < 100_000, '请求过大');
  }
  let data;
  try { data = JSON.parse(buffer); } catch { requireThat(false, '请求格式无效'); }
  requireThat(data && typeof data === 'object' && !Array.isArray(data), '请求格式无效');
  return data;
}

const server = createServer(async (req, res) => {
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) return json(res, 403, { error: '仅支持本机访问' });
  const path = new URL(req.url, origin).pathname;
  try {
    if (req.method === 'GET' && ['/api/state', '/api/export'].includes(path)) {
      if (path === '/api/export') res.setHeader('Content-Disposition', 'attachment; filename="habitat-export.json"');
      return json(res, 200, path === '/api/export' ? read() : { ...read(), ...modelMode });
    }
    if (req.method === 'GET' && Object.hasOwn(files, path)) {
      const [file, type] = files[path];
      const content = await readFile(new URL('./public/' + file, import.meta.url));
      res.writeHead(200, {
        'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
      });
      return res.end(content);
    }
    if (req.method === 'POST' && (Object.hasOwn(actions, path) || ['/api/chat', '/api/metadata', '/api/model/test'].includes(path))) {
      const allowed = [origin, 'http://localhost:' + port];
      if ((req.headers.origin && !allowed.includes(req.headers.origin)) ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        !req.headers['content-type']?.startsWith('application/json')) return json(res, 403, { error: '请求来源无效' });
      const body = await getBody(req);
      if (path === '/api/model/test') return json(res, 200, await testModel());
      if (path === '/api/metadata') return json(res, 200, await metadata(body));
      if (path === '/api/chat') await chat(body);
      else change(state => actions[path](state, body));
      return json(res, 200, { ...read(), ...modelMode });
    }
    return json(res, 404, { error: '找不到该页面' });
  } catch (error) {
    if (!error.status) console.error(error);
    return json(res, error.status || 500, { error: error.status ? error.message : '发生错误，请重试' });
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log('Habitat · ' + origin);
  if (process.env.HABITAT_WEB_ONLY !== '1') {
    let worker;
    let stopping = false;
    const workerEnv = { ...process.env };
    delete workerEnv.HABITAT_MODEL_API_KEY;
    function startWorker() {
      worker = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), { env: workerEnv, execArgv: [] });
      worker.once('exit', () => { if (!stopping) setTimeout(startWorker, 2000); });
    }
    startWorker();
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
      stopping = true;
      worker.kill();
      server.close(() => process.exit(0));
    });
  }
});
