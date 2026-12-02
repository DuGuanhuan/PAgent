import { change, id, now, read } from './store.mjs';
import { claimResearch, finishResearch, leaseMs } from './research-jobs.mjs';
import { runPiResearch } from './pi-research.mjs';

const owner = id();
let active;
let stopping = false;
const jobs = state => state.research || [];
const owns = job => job?.owner === owner;

async function execute(job, control) {
  const expired = setTimeout(() => control.abort(new Error('调研超时，请缩小主题后重试。')), 75_000);
  let result;
  try {
    const asset = job.assetId && read().assets.find(item => item.id === job.assetId);
    result = await runPiResearch(job, {
      signal:control.signal,
      personalRecord: asset ? { title:asset.title, creator:asset.creator, note:asset.note?.slice(0,1200) } : undefined,
      log(text) {
        change(state => {
          const current = jobs(state).find(item => item.id === job.id);
          if (owns(current)) current.events.push({ at:now(), text });
        });
      }
    });
  } catch (error) {
    result = { error:control.signal.aborted ? control.signal.reason.message : error.message };
  } finally {
    clearTimeout(expired);
    change(state => {
      const current = jobs(state).find(item => item.id === job.id);
      if (owns(current)) finishResearch(state, current, result);
    });
    active = undefined;
    if (stopping) process.exit(0);
  }
}

function tick() {
  const snapshot = read();
  const time = Date.now();
  if (active) {
    const job = jobs(snapshot).find(item => item.id === active.id);
    if (!owns(job) || job.status === 'stopping') active.control.abort(new Error('调研已停止。'));
    if (owns(job)) change(state => {
      const current = jobs(state).find(item => item.id === active.id);
      if (owns(current)) current.leaseUntil = time + leaseMs;
    });
    if (active.control.signal.aborted && time - (active.abortAt ||= time) > 4000) process.exit(1);
    return;
  }
  if (stopping || !jobs(snapshot).some(job =>
    job.status === 'queued' || (['running','stopping'].includes(job.status) && job.leaseUntil <= time))) return;
  const job = change(state => claimResearch(state, owner, time));
  if (job) {
    active = { id:job.id, control:new AbortController() };
    execute(job, active.control).catch(() => process.exit(1));
  }
}

function stop() {
  stopping = true;
  if (!active) process.exit(0);
  active.control.abort(new Error('调研服务已关闭，请重新发起。'));
}
process.on('disconnect', stop);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
console.log('Habitat Pi research worker started');
setInterval(tick, 400);
