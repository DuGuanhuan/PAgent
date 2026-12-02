import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const database = process.env.HABITAT_DB || fileURLToPath(new URL('./data/habitat-demo.sqlite', import.meta.url));
export const coverDir = join(dirname(database), 'covers');
const maxImageBytes = 8 * 1024 * 1024;
const userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const kinds = { book:'book', film:'movie', record:'music' };
const hosts = { 'book.douban.com':'book', 'movie.douban.com':'film', 'music.douban.com':'record' };

export function doubanSubject(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const type = hosts[url.hostname];
  const id = url.pathname.match(/^\/subject\/(\d+)\/?$/)?.[1];
  return type && id ? { type, id, url:'https://' + url.hostname + '/subject/' + id + '/' } : null;
}

export function subjectOf(asset) {
  return doubanSubject(asset?.douban?.url) || doubanSubject(asset?.metadataSource);
}

export function doubanImageUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return ''; }
  if (url.protocol !== 'https:') return '';
  return url.hostname === 'doubanio.com' || url.hostname.endsWith('.doubanio.com') ? url.href : '';
}

export function coverFromPayload(payload) {
  return doubanImageUrl(payload?.pic?.large) || doubanImageUrl(payload?.pic?.normal) ||
    doubanImageUrl(payload?.cover_url) || doubanImageUrl(payload?.cover?.url);
}

// Search returns the subject id, so the poster can be matched exactly even though the
// result list is title-based. It keeps working when the detail endpoint is rate limited.
async function suggestCover(subject, title) {
  const host = { book:'book.douban.com', film:'movie.douban.com', record:'music.douban.com' }[subject.type];
  if (!host || !title) return '';
  let response;
  try {
    response = await fetch('https://' + host + '/j/subject_suggest?q=' + encodeURIComponent(title), {
      headers: { 'user-agent':userAgent, referer:'https://' + host + '/', accept:'application/json' },
      signal: AbortSignal.timeout(8_000)
    });
  } catch { return ''; }
  if (!response.ok) return '';
  const list = await response.json().catch(() => null);
  const match = Array.isArray(list) ? list.find(item => String(item?.id) === subject.id) : null;
  return doubanImageUrl(match?.img);
}

export async function doubanCover(subject, title) {
  const kind = kinds[subject?.type];
  if (!kind || !/^\d+$/.test(subject?.id || '')) return '';
  // Douban exposes series under /tv/ even when the collection treats them as films.
  const endpoints = kind === 'movie' ? ['movie', 'tv'] : [kind];
  let rateLimited = false;
  for (const endpoint of endpoints) {
    let response;
    try {
      response = await fetch('https://m.douban.com/rexxar/api/v2/' + endpoint + '/' + subject.id, {
        headers: { 'user-agent':userAgent, referer:'https://m.douban.com/' + endpoint + '/subject/' + subject.id + '/', accept:'application/json' },
        signal: AbortSignal.timeout(8_000)
      });
    } catch (error) {
      throw Object.assign(new Error('豆瓣封面请求失败：' + error.message), { retry:true });
    }
    if ([403, 418, 429].includes(response.status) || response.url.includes('sec.douban.com')) {
      rateLimited = true;
      break;
    }
    const payload = await response.json().catch(() => null);
    if (payload?.code === 1309) {
      rateLimited = true;
      break;
    }
    if (response.status === 404) continue;
    if (!response.ok) throw Object.assign(new Error('豆瓣封面请求返回 HTTP ' + response.status), { retry:true });
    const cover = coverFromPayload(payload);
    if (cover) return cover;
  }
  if (rateLimited) {
    const cover = await suggestCover(subject, title);
    if (cover) return cover;
    throw Object.assign(new Error('豆瓣暂时限制了封面请求'), { retry:true, rateLimited:true });
  }
  return '';
}

// Authenticated Chrome keeps working after the public API starts rate limiting the IP.
// The context is short-lived so a user-triggered import can still open the profile.
export async function browserCover(subject) {
  if (!subject) return '';
  const location = database + '.douban-chrome';
  await mkdir(location, { recursive:true, mode:0o700 }).catch(() => {});
  const { chromium } = await import('playwright-core');
  let context;
  for (let attempt = 0; attempt < 2 && !context; attempt++) {
    try {
      context = await chromium.launchPersistentContext(location, { channel:'chrome', headless:true, timeout:25_000 });
    } catch {
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 1_200));
    }
  }
  if (!context) return '';
  try {
    const page = context.pages()[0] || await context.newPage();
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await page.goto(subject.url, { waitUntil:'domcontentloaded', timeout:20_000 }).catch(() => null);
      if (response && !response.ok()) continue;
      const content = await page.locator('meta[property="og:image"]').first()
        .getAttribute('content', { timeout:4_000 }).catch(() => '');
      const cover = doubanImageUrl(content);
      if (cover) return cover;
      if (!page.url().includes('sec.douban.com')) return '';
      await new Promise(resolve => setTimeout(resolve, 1_500));
    }
    return '';
  } finally {
    await context.close().catch(() => {});
  }
}

function imageType(body) {
  if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
  if (body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return 'image/png';
  if (body.subarray(0, 4).toString('ascii') === 'RIFF' && body.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (body.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  return '';
}

// Douban's image CDN answers 418 without a Douban referer, so the browser requests these
// through the local server instead of hotlinking them.
export async function loadCover(value) {
  const url = doubanImageUrl(value);
  if (!url) return null;
  const file = join(coverDir, createHash('sha256').update(url).digest('hex'));
  const cached = await readFile(file).catch(() => null);
  if (cached) {
    const type = imageType(cached);
    if (type) return { body:cached, type };
  }
  let response;
  try {
    response = await fetch(url, {
      headers: { 'user-agent':userAgent, referer:'https://www.douban.com/', accept:'image/*' },
      signal: AbortSignal.timeout(10_000)
    });
  } catch { return null; }
  if (!response.ok || !doubanImageUrl(response.url)) return null;
  const announced = Number(response.headers.get('content-length') || 0);
  if (announced > maxImageBytes) return null;
  const body = Buffer.from(await response.arrayBuffer()).subarray(0, maxImageBytes + 1);
  if (!body.length || body.length > maxImageBytes) return null;
  const type = imageType(body);
  if (!type) return null;
  await mkdir(coverDir, { recursive:true }).catch(() => {});
  const temp = file + '.' + process.pid + '.tmp';
  await writeFile(temp, body, { mode:0o600 }).then(() => rename(temp, file)).catch(() => {});
  return { body, type };
}

export function artworkSummary(state) {
  const pendingIds = new Set((state?.doubanArtwork || []).map(job => job.id));
  const missingIds = new Set(state?.doubanArtworkMissing || []);
  const imported = (state?.assets || []).filter(asset => asset.douban?.url || asset.source === '豆瓣记录导入');
  const summary = { total:imported.length, found:0, pending:0, missing:0, waiting:0 };
  for (const asset of imported) {
    if (asset.cover) summary.found++;
    else if (pendingIds.has(asset.id)) summary.pending++;
    else if (missingIds.has(asset.id)) summary.missing++;
    else summary.waiting++;
  }
  return summary;
}

export function requeueDoubanArtwork(state) {
  state.doubanArtwork ||= [];
  state.doubanArtworkMissing ||= [];
  for (const job of state.doubanArtwork) {
    job.attempts = 0;
    job.nextAt = 0;
    delete job.lastError;
  }
  const queued = new Set(state.doubanArtwork.map(job => job.id));
  const targets = state.assets.filter(asset => !asset.cover && !queued.has(asset.id) &&
    (asset.douban?.url || asset.source === '豆瓣记录导入'));
  for (const asset of targets) state.doubanArtwork.push({ id:asset.id, nextAt:0, attempts:0 });
  state.doubanArtworkMissing = [];
  state.doubanArtworkPauseUntil = 0;
  return targets.length;
}
