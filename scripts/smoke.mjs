import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const root = new URL('..', import.meta.url);
const dir = await mkdtemp(join(tmpdir(), 'habitat-smoke-'));
let child;
let output = '';
let base;
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { await exited; } finally { clearTimeout(timer); }
}
async function start() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), HABITAT_DB: join(dir, 'test.sqlite') };
  for (const key of Object.keys(env)) {
    if (key.startsWith('HABITAT_MODEL_') || key === 'HABITAT_WEB_ONLY' || key === 'NODE_OPTIONS') delete env[key];
  }
  child = spawn(process.execPath, ['server.mjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null) throw new Error(`服务提前退出：${output}`);
    try { const res = await fetch(base + '/api/state'); if (res.ok) return; } catch {}
    await delay(100);
  }
  throw new Error(`服务启动超时：${output}`);
}
async function api(path, body) {
  const res = await fetch(base + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : {});
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  return json;
}
try {
  await start();
  for (const path of ['/', '/after-hours.css', '/after-hours-room.webp', '/editorial-books.webp', '/editorial-records.webp', '/editorial-films.webp', '/app.js', '/room.js', '/immersive-room.js', '/listening-tray.js', '/three.module.js', '/three.core.js', '/dm-sans.woff2', '/instrument.woff2']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.ok((await res.arrayBuffer()).byteLength > 0, path);
  }
  assert.equal((await api('/api/state')).assets.length, 0);
  const pick = { action: 'collect', pickId: 'the-river' };
  const invalidPick = await fetch(base + '/api/listening-tray', {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ ...pick, pickId:'unknown' })
  });
  assert.equal(invalidPick.status, 400);
  const firstCollect = await api('/api/listening-tray', pick);
  assert.equal(firstCollect.assets.length, 1);
  const [record] = firstCollect.assets;
  assert.equal(record.title, 'The River');
  assert.equal(record.status, '待听');
  assert.equal(record.relationship, '收藏');
  assert.equal(record.rating, 0);
  assert.equal(record.note, '');
  assert.equal(firstCollect.mind.length, 0);
  await api('/api/assets', { ...record, note:'我的听感' });
  const duplicate = await api('/api/listening-tray', pick);
  assert.equal(duplicate.assets.length, 1, '重试不能重复上架');
  assert.equal(duplicate.assets[0].note, '我的听感', '重试不能覆盖原收藏');
  let state = await api('/api/chat', { message: '收藏一本书《三体》，作者：刘慈欣，分类：科幻，评分：5' });
  assert.equal(state.assets.length, 1, '确认前不能写入新收藏');
  const proposal = state.inbox.find(item => item.status === 'pending' && item.proposal);
  assert.ok(proposal, '产生待确认提议');
  state = await api('/api/inbox', { id: proposal.id, action: 'accept' });
  assert.ok(state.assets.some(item => item.title === '三体'));
  state = await api('/api/tasks', {
    title: '隔离冒烟回顾', nextRun: Date.now() + 1000, interval: 0, filter: 'book', trigger: 'time', authorized: true
  });
  const task = state.tasks.find(item => item.title === '隔离冒烟回顾');
  assert.ok(task);
  await stop();
  await start();
  const restarted = await api('/api/state');
  assert.ok(restarted.assets.some(item => item.title === '三体'), '重启保留数据');
  assert.ok(restarted.assets.some(item => item.id === record.id && item.note === '我的听感'), '重启保留试听来源收藏');
  let completed = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    state = await api('/api/state');
    if (state.tasks.find(item => item.id === task.id)?.status === 'completed') { completed = true; break; }
    await delay(100);
  }
  assert.ok(completed, '后台执行到期任务');
  assert.ok(state.runs.some(run => run.taskId === task.id && run.status === 'succeeded'));
  assert.ok(state.inbox.some(item => item.title === '隔离冒烟回顾 · 已完成'));
  assert.ok((await api('/api/export')).assets.some(item => item.title === '三体'));
  console.log('冒烟通过：静态资源、试听上架幂等、确认后写入、重启持久化、后台任务、导出（不包含 UI 验收）');
} catch (error) {
  console.error(output);
  throw error;
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}
