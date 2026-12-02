import { assetEvidence, clean, notify, requireThat } from './domain.mjs';
import { id, now } from './store.mjs';

export const researchSources = [
  { id: 'visible', label: 'The Visible Shelf', url: 'https://thevisibleshelf.com/' },
  { id: 'letturia', label: 'Letturia', url: 'https://letturia.com/en/shelves/demo' },
  { id: 'cosycase', label: 'CosyCase', url: 'https://cosycases.com/' },
  { id: 'record-room', label: 'Record Room', url: 'https://www.recordroom.music/' }
];

export function changeResearch(state, body, configured) {
  const jobs = state.research ||= [];
  if (body.action === 'cancel') {
    const job = jobs.find(item => item.id === body.id);
    requireThat(job && ['queued', 'running'].includes(job.status), '该调研任务无法取消');
    job.status = job.status === 'running' ? 'stopping' : 'cancelled';
    if (job.status === 'cancelled') job.endedAt = now();
    return;
  }
  requireThat(configured, '请先配置模型 API');
  requireThat(body.authorized === true, '请确认要读取所选公开来源并把材料发给模型');
  const title = clean(body.title, 160);
  requireThat(title, '请填写调研问题');
  const selected = Array.isArray(body.sources) ? new Set(body.sources) : new Set();
  const sources = researchSources.filter(source => selected.has(source.id));
  requireThat(sources.length >= 1 && sources.length === selected.size, '请选择列表中的公开来源');
  const assetId = clean(body.assetId, 64);
  requireThat(!assetId || state.assets.some(item => item.id === assetId), '选中的收藏已不存在');
  jobs.unshift({ id: id(), title, sources, ...(assetId ? { assetId } : {}), createdAt: now(), status: 'queued', events: [] });
}

export const leaseMs = 8_000;

export function claimResearch(state, owner, time) {
  const jobs = state.research || [];
  for (const job of jobs) {
    if (!['running', 'stopping'].includes(job.status) || job.leaseUntil > time) continue;
    finishResearch(state, job, { error: '调研进程中断，请重新发起任务。' });
  }
  if (jobs.some(job => ['running', 'stopping'].includes(job.status))) return;
  const job = jobs.findLast(item => item.status === 'queued');
  if (!job) return;
  Object.assign(job, { status:'running', startedAt:now(), owner, leaseUntil:time + leaseMs });
  return job;
}

export function finishResearch(state, job, result) {
  job.endedAt = now();
  delete job.owner;
  delete job.leaseUntil;
  if (job.status === 'stopping') {
    job.status = 'cancelled';
    return;
  }
  if (result.error) {
    job.status = 'failed';
    job.error = result.error;
    return;
  }
  job.status = 'completed';
  job.report = result.report;
  job.references = result.references;
  const asset = job.assetId && state.assets.find(item => item.id === job.assetId);
  const evidence = asset && result.report.includes('[我的收藏]') ? [assetEvidence(asset)] : [];
  const receipt = notify(state, '调研完成 · ' + job.title, '已整理 ' + result.references.length + ' 个公开来源。', evidence);
  receipt.researchId = job.id;
}
