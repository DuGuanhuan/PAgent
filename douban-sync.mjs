import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { load } from 'cheerio';
import { change, id, now, read } from './store.mjs';
import { commitDoubanImport, normalizeDoubanRows } from './douban-import.mjs';
import { assetEvidence, notify, requireThat } from './domain.mjs';

const profileUrl = 'https://www.douban.com/mine/';
const signInUrl = 'https://accounts.douban.com/passport/login?redir=' + encodeURIComponent(profileUrl);
const database = process.env.HABITAT_DB || fileURLToPath(new URL('./data/habitat-demo.sqlite', import.meta.url));
const leaseTime = 25_000;
const domains = { book:'book.douban.com', film:'movie.douban.com', record:'music.douban.com' };
const labels = {
  book: { collect:'读过', wish:'想读', do:'在读' },
  film: { collect:'看过', wish:'想看', do:'在看' },
  record: { collect:'听过', wish:'想听', do:'在听' }
};
const active = job => ['queued', 'running', 'waiting'].includes(job.status);

export function doubanImportIntent(message) {
  const command = message.replace(/^(?:麻烦|请|帮我|给我|能否|可以|能不能|能|你|现在|直接)\s*/u, '')
    .replace(/^(?:(?:帮我|给我|请|直接|自动)\s*)+/u, '');
  if (/不要|不用|无需|别帮|先不|怎么|如何|教程|可以吗|是否支持/.test(command)) return null;
  if (!/^(?:(?:把|将|从)\s*(?:我(?:的|在)?\s*)?豆瓣[^\n。]{0,70}(?:导入|同步|迁移|搬进|搬到)|(?:导入|同步|迁移|搬进|搬到)\s*(?:一下\s*)?(?:我(?:的|在)?\s*)?豆瓣)/.test(command)) return null;
  const named = {
    book: /图书|书籍|书单|读书|读过|想读|在读/,
    film: /电影|影片|片单|观影|看过|想看|在看|影视/,
    record: /唱片|音乐|专辑|听过|想听|在听/
  };
  const media = Object.keys(domains).filter(type => named[type].test(command));
  const types = /书影音/.test(command) || media.length === 0 ? Object.keys(domains) : media;
  return types.flatMap(type => {
    const requested = Object.entries(labels[type]).filter(([, label]) => command.includes(label));
    return (requested.length ? requested.map(([status]) => status) : Object.keys(labels[type])).map(status => ({ type, status }));
  });
}

export function queueDoubanImport(state, message, scopes) {
  state.doubanImports ||= [];
  let job = state.doubanImports.find(active);
  const text = job ? '已有豆瓣导入正在进行。' :
    '已开始导入你的豆瓣记录。';
  if (!job) {
    job = { id:id(), scopes, status:'queued', message:'等待启动本机 Chrome。', createdAt:now() };
    state.doubanImports.unshift(job);
    state.doubanImports.length = Math.min(state.doubanImports.length, 30);
  }
  state.chat.push({ role:'user', text:message, at:now() }, { role:'agent', text, doubanImportId:job.id, at:now() });
}

export function retryDoubanImport(state, body) {
  const previous = state.doubanImports?.find(job => job.id === body.id);
  requireThat(previous && ['failed', 'cancelled'].includes(previous.status), '该导入无法重试');
  queueDoubanImport(state, '重试豆瓣导入', previous.scopes);
}

export function showDoubanWindow(state, body) {
  const job = state.doubanImports?.find(item => item.id === body.id);
  requireThat(job?.status === 'waiting', '豆瓣导入当前无需登录或验证');
  job.showWindow = (job.showWindow || 0) + 1;
}

export function cancelDoubanImport(state, body) {
  const job = state.doubanImports?.find(item => item.id === body.id);
  requireThat(job && active(job), '该导入已经结束');
  job.status = 'cancelled';
  job.message = '已取消，未写入收藏。';
  delete job.owner;
  delete job.leaseUntil;
}

function readUrl(value, base) {
  try { return new URL(value, base); } catch { return null; }
}

function accountId(address) {
  const url = readUrl(address);
  if (url?.origin !== 'https://www.douban.com') return '';
  return url.pathname.match(/^\/people\/([\w.-]+)\/?$/)?.[1] || '';
}

function challenge(address) {
  const url = readUrl(address);
  return url?.origin === 'https://sec.douban.com' || url?.origin === 'https://accounts.douban.com';
}

function collectionPage(html, url, scope) {
  const $ = load(html);
  const main = $('#content');
  if (!main.length || !main.find('h1').length) throw new Error('网页没有显示可识别的个人收藏列表，请在浏览器中确认豆瓣可以正常打开。');
  const records = [];
  const seen = new Set();
  const items = main.find('.grid-view .item, .list-view .item, #collect-list li, li.subject-item, .article .item');
  for (const item of items) {
    const element = $(item);
    const anchors = element.find('a[href*="/subject/"]').toArray().filter(anchor => {
      const link = readUrl($(anchor).attr('href'), url);
      return link?.origin === url.origin && /^\/subject\/\d+\/?$/.test(link.pathname);
    });
    const titleLink = anchors.find(anchor => $(anchor).text().trim()) || anchors[0];
    if (!titleLink) continue;
    const link = new URL($(titleLink).attr('href'), url);
    if (seen.has(link.pathname)) continue;
    seen.add(link.pathname);
    const name = $(titleLink);
    const fullTitle = name.find('em').first().text().trim() || name.text().trim() || name.attr('title') || element.find('img[alt]').first().attr('alt');
    if (!fullTitle) throw new Error('列表中的一条作品缺少标题，请稍后重试。');
    const title = scope.type === 'film' ? fullTitle.split(/\s+\/\s+/, 1)[0] : fullTitle;
    const rating = element.find('[class*="rating"]').toArray().map(node => $(node).attr('class')?.match(/(?:^|\s)rating([1-5])-t(?:\s|$)/)?.[1])
      .find(Boolean);
    records.push({
      type:scope.type, status:scope.status, title,
      url:link.origin + link.pathname, rating,
      comment:element.find('.comment, .short-note').first().text().trim().replace(/\s*[（(]\d+\s*有用[）)]$/, ''),
      date:element.find('.date').first().text().trim()
    });
  }
  const empty = /(?:还没有|尚未)(?:看过|读过|听过|想看|想读|想听|在看|在读|在听|标记|收藏)|暂无(?:记录|收藏)|没有任何条目/.test(main.text()) ||
    /(?:^|\/\s*)0$/.test(main.find('.subject-num').first().text().trim()) ||
    main.find('.grid-view:empty, .list-view:empty, #collect-list:empty').length;
  if (!records.length && (!empty || items.length || main.find('.paginator a[href]').length)) {
    throw new Error('豆瓣列表的结构有变化，未能确认这一页记录，请稍后重试。');
  }
  const href = main.find('.paginator .next a[href], a[rel="next"][href]').first().attr('href');
  const next = href ? readUrl(href, url) : null;
  if (href && (next?.origin !== url.origin || next?.pathname.replace(/\/$/, '') !== url.pathname.replace(/\/$/, ''))) {
    throw new Error('豆瓣的下一页链接异常，本次导入已停止。');
  }
  return { records, next };
}

async function openDoubanBrowser() {
  const location = database + '.douban-chrome';
  await mkdir(location, { mode:0o700, recursive:true });
  const { chromium } = await import('playwright-core');
  try {
    return await chromium.launchPersistentContext(location, { channel:'chrome', headless:false, timeout:20_000 });
  } catch {
    throw new Error('无法打开豆瓣登录窗口。请确认这台电脑安装了 Google Chrome，再发一次导入请求。');
  }
}

async function waitForBrowser(page, visible, guard, message, phase) {
  let attention = guard('waiting', message, { phase });
  await page.bringToFront();
  const deadline = Date.now() + 4 * 60_000;
  while (Date.now() < deadline) {
    if (page.isClosed()) throw new Error('豆瓣窗口已关闭，可以重新发送导入请求。');
    if (await visible()) return;
    const requested = guard('waiting', message);
    if (requested !== attention) {
      await page.bringToFront();
      attention = requested;
    }
    await delay(1300);
  }
  throw new Error('等待豆瓣登录或验证超时，可以重新发送导入请求。');
}

async function ownAccount(page, response) {
  if (!response?.ok() || readUrl(page.url())?.origin !== 'https://www.douban.com') return '';
  const redirected = accountId(page.url());
  if (redirected) return redirected;
  const ownLink = await page.locator('a.lnk-mine[href*="/people/"]').first().getAttribute('href', { timeout:1200 }).catch(() => '');
  return accountId(readUrl(ownLink, profileUrl));
}

async function getAccount(page, guard) {
  const options = { waitUntil:'domcontentloaded', timeout:20_000 };
  let response = await page.goto(profileUrl, options);
  let account = await ownAccount(page, response);
  if (account) return account;
  if (!challenge(page.url())) {
    response = await page.goto('https://www.douban.com/', options);
    account = await ownAccount(page, response);
    if (account) return account;
    if (!challenge(page.url())) await page.goto(signInUrl, options);
  }
  await waitForBrowser(page, () => readUrl(page.url())?.origin === 'https://www.douban.com',
    guard, '请在打开的 Chrome 窗口登录豆瓣或完成验证。之后自动继续。', 'login');
  response = await page.goto(profileUrl, options);
  account = await ownAccount(page, response);
  if (!account && !challenge(page.url())) {
    response = await page.goto('https://www.douban.com/', options);
    account = await ownAccount(page, response);
  }
  if (account) return account;
  throw new Error('豆瓣没有返回当前账号的个人页，请确认已经登录后重试。');
}

async function readCollections(page, account, scopes, guard) {
  const records = [];
  const counts = { book:0, film:0, record:0 };
  let completed = 0;
  for (const scope of scopes) {
    const label = labels[scope.type][scope.status];
    let next = new URL('https://' + domains[scope.type] + '/people/' + encodeURIComponent(account) + '/' + scope.status);
    const visited = new Set();
    while (next) {
      guard('running', '正在读取豆瓣「' + label + '」。', { phase:'read', completed, counts, current:scope.type });
      if (visited.has(next.href)) throw new Error('豆瓣页面重复，无法确认后续记录。');
      visited.add(next.href);
      const response = await page.goto(next.href, { waitUntil:'domcontentloaded', timeout:20_000 });
      const sameList = () => {
        const current = readUrl(page.url());
        return current?.origin === next.origin && current?.pathname.replace(/\/$/, '') === next.pathname.replace(/\/$/, '');
      };
      if (challenge(page.url())) {
        await waitForBrowser(page, sameList, guard, '豆瓣要求验证。请在 Chrome 窗口完成验证，之后会自动继续。', 'verify');
      } else if (!sameList() || !response?.ok()) {
        throw new Error('无法读取豆瓣「' + label + '」列表，请在浏览器确认该列表可以打开。');
      }
      const result = collectionPage(await page.content(), next, scope);
      records.push(...result.records);
      counts[scope.type] += result.records.length;
      next = result.next;
      guard('running', '正在读取豆瓣「' + label + '」。', { phase:'read', completed:completed + (next ? 0 : 1), counts, current:scope.type });
      if (next) await delay(850);
    }
    completed++;
  }
  return normalizeDoubanRows(records);
}

export async function runDoubanImport(openBrowser = openDoubanBrowser) {
  const time = Date.now();
  const ready = job => job.status === 'queued' || (active(job) && job.leaseUntil <= time);
  if (!read().doubanImports?.some(ready)) return;
  const owner = id();
  const job = change(state => {
    const tasks = state.doubanImports;
    if (tasks.some(item => active(item) && item.leaseUntil > time)) return null;
    const current = tasks.find(ready);
    if (!current) return null;
    Object.assign(current, {
      owner, leaseUntil:time + leaseTime, status:'running', message:'正在打开本机 Chrome。',
      progress:{ phase:'connect', completed:0, counts:{ book:0, film:0, record:0 } }
    });
    return current;
  });
  if (!job) return;
  const find = state => state.doubanImports.find(item => item.id === job.id && item.owner === owner);
  function guard(status, message, progress) {
    const attention = change(state => {
      const current = find(state);
      if (!current) return null;
      Object.assign(current, { status, message, leaseUntil:Date.now() + leaseTime });
      if (progress) current.progress = { ...current.progress, ...progress };
      return current.showWindow || 0;
    });
    if (attention === null) throw new Error('导入已取消');
    return attention;
  }

  let browser;
  const pulse = setInterval(() => {
    try {
      const isActive = change(state => {
        const current = find(state);
        if (current) current.leaseUntil = Date.now() + leaseTime;
        return Boolean(current);
      });
      if (!isActive) void browser?.close().catch(() => {});
    } catch (error) { console.error('豆瓣导入续期失败:', error.message); }
  }, 4000);
  try {
    browser = await openBrowser();
    guard('running', '正在确认当前豆瓣账号…');
    const page = browser.pages()[0] || await browser.newPage();
    const account = await getAccount(page, guard);
    const parsed = await readCollections(page, account, job.scopes, guard);
    guard('running', '正在比对已有收藏并写入资料库。', { phase:'write', current:null });
    change(state => {
      const current = find(state);
      if (!current) return;
      const result = commitDoubanImport(state, parsed);
      const text = '豆瓣导入完成。新增 ' + result.imported + ' 项，跳过 ' + result.duplicates + ' 项重复记录。' +
        (result.imported ? ' 封面会在后台陆续补齐。' : '');
      Object.assign(current, { status:'completed', message:text, result });
      const examples = new Set(result.assetIds.slice(0, 3));
      notify(state, '豆瓣导入完成', text, state.assets.filter(item => examples.has(item.id)).map(assetEvidence));
    });
  } catch (error) {
    change(state => {
      const current = find(state);
      if (!current) return;
      const message = error.message.includes('\n') || /page\.|browserType\.|Timeout/.test(error.message)
        ? '豆瓣页面加载超时或登录窗口已关闭，请重新发送导入请求。' : error.message;
      Object.assign(current, { status:'failed', message:message + ' 本次未写入收藏。' });
      notify(state, '豆瓣导入未完成', current.message);
    });
  } finally {
    clearInterval(pulse);
    await browser?.close().catch(() => {});
    change(state => {
      const current = find(state);
      if (!current) return;
      delete current.owner;
      delete current.leaseUntil;
    });
  }
}
