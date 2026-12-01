import { runDoubanImport } from './douban-sync.mjs';
import { fillDoubanArtwork } from './douban-import.mjs';
import { read, change, id, now } from './store.mjs';
import { activeMind, assetEvidence, assetTitle, mindEvidence, notify } from './domain.mjs';

function execute(state, task) {
  const assets = state.assets.filter(asset => task.filter === 'all' || task.filter === asset.type);
  const goal = activeMind(state).find(item => item.id === task.goalId && item.status !== 'pending');
  if (task.goalId && !goal) throw new Error('关联目标已删除，请重新创建任务并选择有效目标');
  const relevant = task.trigger === 'new_asset' ? assets.filter(asset => asset.createdAt > task.cursor) : assets;
  if (task.trigger === 'new_asset' && !relevant.length) {
    return { status: 'skipped', text: '没有新增收藏，等待下一次检查', evidence: [] };
  }
  const list = relevant.slice(0, 6);
  const text = [
    goal && '当前目标：' + goal.text,
    list.length ? '当前有 ' + relevant.length + ' 项' + (task.trigger === 'new_asset' ? '新增' : '') +
      '收藏。' + list.map(asset => assetTitle(asset) + ' · ' + asset.status).join('、') : '当前范围还没有收藏。'
  ].filter(Boolean).join('\n');
  return { status: 'succeeded', text, evidence: [...list.map(assetEvidence), ...(goal ? [mindEvidence(goal)] : [])] };
}

function proactive(state, time) {
  if (!state.settings.proactive || state.proactive.next > time) return;
  state.proactive.next = time + state.settings.interval * 60_000;
  const goals = activeMind(state).filter(item => item.category === '目标' && item.status !== 'pending');
  for (const goal of goals) {
    const recordGoal = /唱片|专辑|听|音乐/.test(goal.text);
    const bookGoal = /书|阅读|读/.test(goal.text);
    if (!recordGoal && !bookGoal) continue;
    const asset = state.assets.find(item => (item.type === 'book' ? bookGoal && item.status === '待读' : recordGoal && item.status === '待听') &&
      !state.proactive.seen.includes(goal.id + ':' + item.id + ':' + goal.updatedAt));
    if (!asset) continue;
    state.proactive.seen.push(goal.id + ':' + asset.id + ':' + goal.updatedAt);
    notify(state, '收藏里有一项可以推进你的目标',
      '你记录的目标是「' + goal.text + '」。' + assetTitle(asset) + '仍在' + asset.status + '列表，要不要今天留一点时间给它？',
      [mindEvidence(goal), assetEvidence(asset)]);
    return;
  }
}

function tick() {
  const time = Date.now();
  const due = (task) => task.status === 'scheduled' && task.nextRun <= time;
  const snapshot = read();
  if (!snapshot.tasks.some(due) && !(snapshot.settings.proactive && snapshot.proactive.next <= time)) return;
  change(state => {
    for (const task of state.tasks.filter(due)) {
      const startedAt = now();
      let result;
      try {
        result = execute(state, task);
        task.attempt = 0;
        task.lastError = null;
        if (result.status === 'succeeded') {
          // Keep the boundary inclusive for items created later in the same millisecond.
          task.cursor = new Date(Date.parse(startedAt) - 1).toISOString();
          notify(state, task.title + ' · 已完成', result.text, result.evidence);
        }
        if (task.interval) task.nextRun = time + task.interval * 60_000;
        else task.status = 'completed';
      } catch (error) {
        result = { status: 'failed', text: error.message, evidence: [] };
        task.attempt += 1;
        task.lastError = error.message;
        if (task.attempt < 3) task.nextRun = time + task.attempt * 10_000;
        else {
          task.status = 'failed';
          notify(state, task.title + ' · 需要处理', error.message);
        }
      }
      state.runs.unshift({ id: id(), taskId: task.id, startedAt, endedAt: now(), ...result });
    }
    proactive(state, time);
  });
}

console.log('Habitat worker started');
let fillingArtwork = false;
let importingDouban = false;
const run = () => {
  try { tick(); } catch (error) { console.error('Habitat worker:', error.message); }
  if (!importingDouban) {
    importingDouban = true;
    runDoubanImport()
      .catch(error => console.error('Habitat Douban import:', error.message))
      .finally(() => { importingDouban = false; });
  }
  if (fillingArtwork) return;
  fillingArtwork = true;
  fillDoubanArtwork()
    .catch(error => console.error('Habitat cover lookup:', error.message))
    .finally(() => { fillingArtwork = false; });
};
run();
setInterval(run, 1000);
