import { clean, requireThat, saveAsset } from './domain.mjs';
import { change, read, now } from './store.mjs';
import { findAssetArtwork } from './integrations.mjs';
import { doubanCover, browserCover, subjectOf } from './douban-covers.mjs';

export const maxImportBytes = 5 * 1024 * 1024;
const maxRows = 5000;
const types = new Map([
  ['book', 'book'], ['读书', 'book'], ['图书', 'book'], ['书籍', 'book'],
  ['movie', 'film'], ['film', 'film'], ['tv', 'film'], ['电影', 'film'], ['影视', 'film'], ['电视剧', 'film'],
  ['music', 'record'], ['album', 'record'], ['record', 'record'], ['音乐', 'record'], ['唱片', 'record'], ['专辑', 'record']
]);
const hosts = { 'book.douban.com':'book', 'movie.douban.com':'film', 'music.douban.com':'record' };
const doubanHosts = { book:'book.douban.com', film:'movie.douban.com', record:'music.douban.com' };
const statuses = {
  book: { wish:'待读', do:'在读', collect:'已读', 想读:'待读', 待读:'待读', 在读:'在读', 读过:'已读', 已读:'已读', 搁置:'搁置' },
  film: { wish:'想看', do:'在看', collect:'已看', 想看:'想看', 在看:'在看', 看过:'已看', 已看:'已看' },
  record: { wish:'待听', do:'在听', collect:'已听', 想听:'待听', 待听:'待听', 在听:'在听', 听过:'已听', 已听:'已听' }
};

function parseCsv(content) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= content.length; i++) {
    const char = content[i];
    if (quoted) {
      requireThat(char !== undefined, 'CSV 中有未闭合的引号');
      if (char === '"' && content[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
      continue;
    }
    if (char === ',' || char === '\r' || char === '\n' || char === undefined) {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        if (row.some(value => value.trim())) rows.push(row);
        requireThat(rows.length <= maxRows + 1, '单次最多导入 5000 条记录');
        row = [];
        if (char === '\r' && content[i + 1] === '\n') i++;
      }
    } else if (char === '"') {
      requireThat(!field && !closed, 'CSV 中有格式错误的引号');
      quoted = true;
    } else {
      requireThat(!closed || char === ' ' || char === '\t', 'CSV 引号后需要逗号或换行');
      if (!closed) field += char;
    }
  }
  const headers = rows.shift()?.map(value => value.trim());
  requireThat(headers?.length && rows.every(cells => cells.length === headers.length), 'CSV 缺少表头，或有记录与表头列数不同');
  requireThat(new Set(headers).size === headers.length, 'CSV 含重复的表头');
  return rows.map(cells => Object.fromEntries(headers.map((header, index) => [header, cells[index]])));
}

function doubanLink(raw) {
  try {
    const url = new URL(clean(raw, 1000));
    if (!['https:', 'http:'].includes(url.protocol) || !Object.hasOwn(hosts, url.hostname)) return null;
    const subject = url.pathname.match(/^\/subject\/(\d+)\/?$/);
    return subject ? { id:subject[1], type:hosts[url.hostname], url:'https://' + url.hostname + '/subject/' + subject[1] + '/' } : null;
  } catch {
    return null;
  }
}

function readItem(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const value = (...keys) => {
    for (const key of keys) {
      if (!Object.hasOwn(row, key)) continue;
      const item = row[key];
      if (typeof item === 'number') return String(item);
      if (typeof item === 'string' && item.trim()) return item.trim();
    }
    return '';
  };
  const subject = doubanLink(value('url', 'link', '豆瓣链接', '条目链接', 'Douban URL', '链接'));
  const kind = value('type', 'kind', 'media', 'mediaType', 'Media Type', '类型', '条目类型').toLowerCase();
  const type = kind ? types.get(kind) : subject?.type;
  const title = clean(value('title', 'Name', '标题', '名称', '书名', '片名'));
  if (!type || !title || (subject && subject.type !== type)) return null;
  const label = value('statusLabel', 'status', 'Status', '标记状态', '状态').toLowerCase();
  const status = Object.hasOwn(statuses[type], label) ? statuses[type][label] : '';
  // Rows without a personal mark can be public search results or account summaries.
  if (!status) return null;
  const subjectId = value('subjectId', 'Subject ID', '条目ID', 'id');
  const url = subject?.url || (/^\d+$/.test(subjectId) ? 'https://' + doubanHosts[type] + '/subject/' + subjectId + '/' : '');
  const markedAt = value('markedAt', 'collectedAt', 'date', 'Marked At', '标记日期', '标记时间')
    .match(/^(\d{4}-\d{2}-\d{2})(?:$|[ T])/)?.[1] || '';
  const personalRating = value('myRating', 'My Rating', '我的评分', '个人评分', 'ratingValue') ||
    (Object.hasOwn(row, 'rating') && typeof row.rating !== 'object' ? value('rating') : '');
  const ratingMax = value('ratingMax');
  const rating = /^(?:[1-5](?:\.0+)?)(?:\s*[星分])?$/.test(personalRating) && (!ratingMax || ratingMax === '5')
    ? Number.parseInt(personalRating, 10) : 0;
  return {
    type, title, status, rating,
    creator: clean(value('creator', 'creators', 'Creator', '创作者', '作者', '导演', '音乐人')),
    note: clean(value('shortReview', 'comment', 'Comment', '我的短评', '短评', '简评', '评论'), 4000),
    douban: { url, markedAt }
  };
}

export function parseDoubanFile(body) {
  requireThat(typeof body.content === 'string' && Buffer.byteLength(body.content) <= maxImportBytes, '请选择不超过 5 MB 的豆瓣记录明细文件');
  const content = body.content.replace(/^\uFEFF/, '');
  let rows;
  let partial = false;
  if (body.format === 'csv') rows = parseCsv(content);
  else {
    requireThat(body.format === 'json', '请选择 JSON 或 UTF-8 CSV 文件');
    let data;
    try { data = JSON.parse(content); } catch { requireThat(false, 'JSON 文件格式无效'); }
    rows = Array.isArray(data) ? data : data?.records ?? data?.items;
    partial = Boolean(data?.metadata?.partial || data?.metadata?.limited);
  }
  requireThat(Array.isArray(rows) && rows.length, '文件里没有书影音记录明细。请选择单独的 JSON 或 CSV 记录文件。');
  requireThat(rows.length <= maxRows, '单次最多导入 5000 条记录');
  const parsed = normalizeDoubanRows(rows);
  requireThat(parsed.records.length, '未识别到带名称、类型和标记状态的豆瓣书影音记录。');
  return { ...parsed, partial };
}

export function normalizeDoubanRows(rows) {
  const records = rows.map(readItem).filter(Boolean);
  return { records, ignored: rows.length - records.length };
}

export function planDoubanImport(state, parsed) {
  const seenSubjects = new Set();
  const titles = new Map();
  const titleKey = item => item.type + ':' + item.title.toLowerCase();
  function remember(item) {
    const url = item.douban?.url || doubanLink(item.metadataSource)?.url;
    if (url) seenSubjects.add(url);
    const key = titleKey(item);
    if (!titles.has(key)) titles.set(key, new Set());
    titles.get(key).add((item.creator || '').toLowerCase());
  }
  state.assets.forEach(remember);
  const additions = [];
  let duplicates = 0;
  for (const item of parsed.records) {
    const creators = titles.get(titleKey(item));
    if ((item.douban.url && seenSubjects.has(item.douban.url)) ||
      (creators && (!item.creator || creators.has('') || creators.has(item.creator.toLowerCase())))) {
      duplicates++;
      continue;
    }
    remember(item);
    additions.push(item);
  }
  return { additions, duplicates, ignored: parsed.ignored, partial: parsed.partial };
}

export function commitDoubanImport(state, parsed) {
  const plan = planDoubanImport(state, parsed);
  state.doubanArtwork ||= [];
  const counts = { book:0, film:0, record:0 };
  const assetIds = [];
  // saveAsset prepends entries, so reverse the insertion order.
  for (let i = plan.additions.length - 1; i >= 0; i--) {
    const item = plan.additions[i];
    const asset = saveAsset(state, { ...item, metadataSource: item.douban.url }, '豆瓣记录导入');
    asset.douban = item.douban;
    counts[asset.type]++;
    assetIds.unshift(asset.id);
    state.doubanArtwork.push({ id: asset.id, nextAt: 0, attempts: 0 });
  }
  return { imported: plan.additions.length, duplicates: plan.duplicates, ignored: plan.ignored, counts, assetIds };
}

const retryDelays = [60_000, 5 * 60_000];
const rateLimitPause = 3 * 60_000;

// The Douban subject is authoritative, so try it first: it needs no title matching.
// The public catalog stays as the fallback for entries without a Douban link.
async function lookupArtwork(asset) {
  const subject = subjectOf(asset);
  let retryable = false;
  let rateLimited = false;
  if (subject) {
    try {
      const cover = await doubanCover(subject, asset.title);
      if (cover) return { cover, source:subject.url };
    } catch (error) {
      rateLimited = Boolean(error.rateLimited);
      retryable = Boolean(error.retry);
    }
    // The subject page still exposes og:image when the JSON APIs are limited.
    const cover = await browserCover(subject);
    if (cover) return { cover, source:subject.url, browser:true };
  }
  if (rateLimited) return { retryable:true, rateLimited:true, browser:true };
  const catalog = await findAssetArtwork(asset);
  if (catalog.artwork?.cover) return { cover:catalog.artwork.cover, source:catalog.artwork.source || asset.metadataSource };
  return { retryable:retryable || Boolean(catalog.unavailable) };
}

export async function fillDoubanArtwork() {
  const time = Date.now();
  const snapshot = read();
  if (snapshot.doubanArtworkPauseUntil > time) return;
  if (!snapshot.doubanArtwork?.some(job => job.nextAt <= time)) return;
  const claim = change(state => {
    const jobs = state.doubanArtwork;
    if (state.doubanArtworkPauseUntil > time) return null;
    const index = jobs.findIndex(job => job.nextAt <= time);
    if (index < 0) return null;
    const job = jobs[index];
    const asset = state.assets.find(item => item.id === job.id);
    if (!asset || asset.cover) {
      jobs.splice(index, 1);
      return null;
    }
    // A lease allows the worker to resume after an interrupted search.
    job.nextAt = time + 45_000;
    const { id, title, creator, updatedAt, metadataSource, source } = asset;
    return { asset:{ id, title, creator, updatedAt, metadataSource, source }, lease:job.nextAt };
  });
  if (!claim) return;
  const artwork = await lookupArtwork(claim.asset);
  change(state => {
    const jobs = state.doubanArtwork;
    const index = jobs.findIndex(job => job.id === claim.asset.id);
    if (index < 0) return;
    const job = jobs[index];
    const asset = state.assets.find(item => item.id === job.id);
    state.doubanArtworkMissing ||= [];
    const drop = () => {
      jobs.splice(index, 1);
      state.doubanArtworkMissing = state.doubanArtworkMissing.filter(id => id !== job.id);
    };
    if (!asset || asset.cover) return drop();
    if (artwork.rateLimited) {
      // Back off the whole queue instead of slowly failing every pending item.
      job.nextAt = 0;
      delete job.lastError;
      state.doubanArtworkPauseUntil = Date.now() + rateLimitPause;
      return;
    }
    if (asset.updatedAt !== claim.asset.updatedAt) {
      job.nextAt = 0;
      job.attempts = 0;
      delete job.lastError;
      return;
    }
    if (artwork.cover) {
      asset.cover = artwork.cover;
      if (artwork.source) asset.metadataSource = artwork.source;
      asset.updatedAt = now();
      // Space out subject-page visits; Douban starts challenging rapid automated reads.
      if (artwork.browser) state.doubanArtworkPauseUntil = Date.now() + 2_500;
      return drop();
    }
    if (artwork.retryable && job.attempts < retryDelays.length) {
      job.nextAt = Date.now() + retryDelays[job.attempts];
      job.attempts += 1;
      job.lastError = '暂时没有查到封面';
      return;
    }
    drop();
    if (!state.doubanArtworkMissing.includes(job.id)) state.doubanArtworkMissing.push(job.id);
  });
}
