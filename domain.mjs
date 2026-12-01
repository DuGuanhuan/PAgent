import { id, now } from './store.mjs';
import { normalizeNote, normalizeTitle } from './normalize.mjs';

export function requireThat(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}
export const clean = (value, limit = 300) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
export const activeMind = (state) => state.mind.filter(item => !item.deletedAt);
export const assetTitle = (asset) => '《' + asset.title + '》';
export const assetEvidence = (asset) => ({ type: 'asset', id: asset.id, label: assetTitle(asset) });
export const mindEvidence = (item) => ({ type: 'mind', id: item.id, label: item.text });
export const bookStatuses = ['待读', '在读', '已读', '搁置'];
export const recordStatuses = ['待听', '在听', '已听'];
export const assetStatuses = { book: bookStatuses, record: recordStatuses, film: ['想看', '在看', '已看'] };
export const relationships = ['收藏', '拥有', '喜欢', '想要', '创作'];

export function notify(state, title, body, evidence = [], proposal = null) {
  const item = { id: id(), title, body, evidence, proposal, createdAt: now(), readAt: null,
    status: proposal ? 'pending' : 'info' };
  state.inbox.unshift(item);
  return item;
}

export function infer(state, asset) {
  const category = clean(asset.category);
  if (!category || asset.rating < 4) return;
  const related = state.assets.filter(other => other.category === category && other.type === asset.type && other.rating >= 4);
  if (related.length < 2) return;
  const key = asset.type + ':' + category;
  const existing = state.mind.find(item => item.key === key);
  if (existing) {
    if (existing.status !== 'pending' || existing.deletedAt) return;
    const evidence = related.map(assetEvidence);
    if (JSON.stringify(existing.evidence) !== JSON.stringify(evidence)) {
      existing.history.push(snapshot(existing));
      existing.evidence = evidence;
      existing.updatedAt = now();
    }
    return;
  }
  const text = '你可能喜欢' + category + '类' + (asset.type === 'book' ? '书籍' : asset.type === 'film' ? '电影' : '唱片');
  state.mind.unshift({
    id: id(), key, text, category: '偏好', kind: '推断', status: 'pending',
    evidence: related.map(assetEvidence), createdAt: now(), updatedAt: now(), history: []
  });
}
function snapshot(item) {
  return { text: item.text, kind: item.kind, category: item.category, status: item.status, evidence: item.evidence, at: item.updatedAt };
}

export function saveMind(state, body) {
  const text = clean(body.text, 700);
  if (!body.id) {
    requireThat(text && ['事实', '偏好', '目标', '状态'].includes(body.category), '请填写认知内容和类别');
    const item = { id: id(), text, category: body.category,
      kind: body.category === '状态' ? '动态状态' : '用户明确', status: 'confirmed',
      evidence: [{ type: 'user', label: body.source === '用户在 Agent 对话中明确记录' ? body.source : '用户在镜子中手动记录' }], history: [], createdAt: now(), updatedAt: now() };
    state.mind.unshift(item);
    return item;
  }
  const item = activeMind(state).find(entry => entry.id === body.id);
  requireThat(item, '这条认知已不存在');
  requireThat(['confirm', 'correct', 'delete'].includes(body.action), '未知操作');
  if (body.action === 'delete') {
    const { id, key } = item;
    const deletedAt = now();
    state.mind[state.mind.indexOf(item)] = { id, key, deletedAt };
    for (const record of [...state.chat, ...state.inbox, ...state.runs]) {
      if (record.evidence?.some(source => source.type === 'mind' && source.id === id)) {
        record.evidence = record.evidence.filter(source => source.type !== 'mind' || source.id !== id);
        if ('text' in record) record.text = '关联认知已删除';
        if ('body' in record) record.body = '关联认知已删除';
      }
    }
    return;
  }
  requireThat(body.action !== 'correct' || text, '请填写修正后的内容');
  item.history.push(snapshot(item));
  const isCorrection = body.action === 'correct';
  if (isCorrection) item.text = text;
  item.kind = item.category === '状态' ? '动态状态' : '用户明确';
  item.evidence = [...item.evidence, { type: 'user', label: isCorrection ? '用户在镜子中修正' : '用户在镜子中确认' }];
  item.status = isCorrection ? 'corrected' : 'confirmed';
  item.updatedAt = now();
}

export function saveAsset(state, body, source = '手动录入') {
  const title = normalizeTitle(clean(body.title));
  const creator = clean(body.creator);
  requireThat(title && ['book', 'record', 'film'].includes(body.type), '请选择资产类型并填写名称');
  const old = body.id ? state.assets.find(asset => asset.id === body.id) : null;
  requireThat(!body.id || old, '这项收藏已不存在');
  requireThat(!old || old.type === body.type, '已有收藏的类型不能修改');
  requireThat(!state.assets.some(asset => asset.id !== body.id && asset.type === body.type &&
    normalizeTitle(asset.title).toLowerCase() === title.toLowerCase() &&
    (!asset.creator || !creator || asset.creator.toLowerCase() === creator.toLowerCase())), '收藏中已有同名条目');
  const statuses = assetStatuses[body.type];
  const cover = clean(body.cover, 1000);
  requireThat(!cover || /^https:\/\//i.test(cover), '封面需要使用 HTTPS 地址');
  const rating = Number(body.rating || 0);
  requireThat(Number.isInteger(rating) && rating >= 0 && rating <= 5, '评分应为 0 到 5');
  const pages = body.type === 'book' ? Number(body.pages || 0) : 0;
  requireThat(Number.isInteger(pages) && pages >= 0 && pages <= 20000, '请检查页数');
  const asset = {
    id: old?.id || id(), type: body.type, title, creator, cover, category: clean(body.category),
    status: statuses.includes(body.status) ? body.status : statuses[0],
    relationship: relationships.includes(body.relationship) ? body.relationship : '收藏',
    rating, pages, note: clean(normalizeNote(body.note), 4000), source: old?.source || source, metadataSource: clean(body.metadataSource),
    visibility: 'private', createdAt: old?.createdAt || now(), updatedAt: now(),
    ...(old?.douban ? { douban: old.douban } : {})
  };
  if (old) state.assets.splice(state.assets.indexOf(old), 1, asset);
  else state.assets.unshift(asset);
  for (const item of activeMind(state).filter(item => item.status === 'pending' && item.evidence.some(source => source.id === asset.id))) {
    const [type, category] = [item.key.split(':')[0], item.key.slice(item.key.indexOf(':') + 1)];
    const evidence = state.assets.filter(entry => entry.type === type && entry.category === category && entry.rating >= 4).map(assetEvidence);
    if (JSON.stringify(item.evidence) === JSON.stringify(evidence)) continue;
    item.history.push(snapshot(item));
    item.evidence = evidence;
    item.updatedAt = now();
    if (evidence.length < 2) state.mind.splice(state.mind.indexOf(item), 1);
  }
  infer(state, asset);
  return asset;
}

export function deleteAsset(state, assetId) {
  state.assets = state.assets.filter(asset => asset.id !== assetId);
  if (state.bookshelf) state.bookshelf = state.bookshelf.filter(book => book.id !== assetId);
  for (const item of activeMind(state)) {
    if (!item.evidence.some(source => source.type === 'asset' && source.id === assetId)) continue;
    item.history.push(snapshot(item));
    item.evidence = item.evidence.filter(source => source.type !== 'asset' || source.id !== assetId);
    item.updatedAt = now();
    if (item.status === 'pending' && item.evidence.length < 2) state.mind.splice(state.mind.indexOf(item), 1);
  }
}

export function candidate(message, typeHint) {
  const requestingWrite = /^(?:请|能否|能不能|可以|麻烦)?\s*(?:帮我|替我|给我)?\s*(?:收藏|添加|加入|更新|修改|收录|记下)/.test(message);
  if (!requestingWrite && /[？?]|(?:吗|么|呢)[。！!\s]*$/.test(message)) return null;
  const match = message.match(/(?:收藏|添加|加入|更新|修改|收录|记下|读完|读过|听完|听过|看完电影|看过电影)(?:一部|一本|一张|这本|这张)?\s*(书|唱片|专辑|电影)?\s*[《「“"]([^》」”"]+)[》」”"]/);
  if (!match) {
    const simple = message.match(/^(?:请|麻烦)?\s*(?:帮我|给我)?\s*(?:收藏|添加|收录)(?:一部|一本|一张)?\s*(书籍?|电影|唱片|专辑)\s*([^，。！？?\n]+)[。！!]?$/);
    if (!simple) return null;
    const type = { 书: 'book', 书籍: 'book', 电影: 'film', 唱片: 'record', 专辑: 'record' }[simple[1]];
    return { type: typeHint || type, title: clean(simple[2]) };
  }
  const type = typeHint || (/电影/.test(match[0].split(/[《「“"]/)[0]) ? 'film' : /唱片|专辑|听完|听过/.test(match[0]) ? 'record' : 'book');
  const creator = message.match(/(?:作者|导演|音乐人|歌手)[：:\s]+([^，。；\n]+)/)?.[1];
  const category = message.match(/(?:分类|类别)[：:\s]+([^，。；\n]+)/)?.[1];
  const rating = message.match(/(?:评分[：:\s]*|给)([1-5])\s*(?:星|分)?/)?.[1];
  const note = message.match(/(?:笔记|评价)[：:\s]+([\s\S]+)/)?.[1];
  const status = type === 'film' && /看完|看过|已看/.test(message) ? '已看' : /读完|读过|已读/.test(message) ? '已读' : /听完|听过|已听/.test(message) ? '已听' : undefined;
  return { type, title: clean(match[2]), creator: clean(creator), category: clean(category), rating, status, note: clean(note, 4000) };
}

function terms(text) {
  return [...new Set(text.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g)?.flatMap(part =>
    /^[a-z0-9]+$/.test(part) ? [part] : Array.from(part).slice(0, -1).map((char, i) => char + part[i + 1])) || [])];
}
function assetSummary(asset) {
  const details = [asset.creator, asset.status, asset.rating ? asset.rating + ' 星' : '', asset.note];
  return '• ' + [assetTitle(asset), ...details.filter(Boolean)].join(' · ');
}

function followupAnswer(state, message) {
  if (!/^(?:那|那么|然后)?[，,\s]*(?:[它他她]|这本|那本|这张|那张)|^(?:作者|导演|音乐人|歌手|读完了吗|听完了吗|给了几分|评了几星|有笔记吗)/.test(message)) return null;
  const previous = state.chat.findLast(entry => entry.role === 'agent');
  const assets = (previous?.evidence || []).filter(source => source.type === 'asset')
    .map(source => state.assets.find(asset => asset.id === source.id));
  if (assets.length !== 1 || !assets[0]) {
    return { text: '我还不能确定你指哪项收藏。可以告诉我书名或唱片名吗？', evidence: [], personal: true };
  }
  const [asset] = assets;
  let text;
  if (/作者|谁写|谁唱|音乐人|歌手/.test(message)) {
    const label = asset.type === 'book' ? '作者' : '音乐人';
    text = assetTitle(asset) + (asset.creator ? '的' + label + '是' + asset.creator + '。' : '还没有记录' + label + '。');
  } else if (/几分|几星|评分|打了多少/.test(message)) {
    text = assetTitle(asset) + (asset.rating ? '的评分是 ' + asset.rating + ' 星。' : '还没有评分。');
  } else if (/笔记|评价/.test(message)) {
    text = assetTitle(asset) + (asset.note ? '的笔记：\n' + asset.note : '还没有笔记。');
  } else if (/读完|听完|状态/.test(message)) {
    text = assetTitle(asset) + '的状态是「' + asset.status + '」。';
  } else {
    text = '你问的是这项收藏：\n' + assetSummary(asset);
  }
  return { text, evidence: [assetEvidence(asset)] };
}

export function answer(state, message) {
  const named = state.assets.filter(asset => message.toLowerCase().includes(asset.title.toLowerCase()));
  const quoted = [...message.matchAll(/《([^》]+)》/g)].map(match => match[1].trim().toLowerCase());
  const exact = quoted.length ? state.assets.filter(asset => quoted.includes(asset.title.toLowerCase())) : named;
  const personal = /收藏|藏书|书架|电影墙|电影|唱片架|我(?:的|有没有|读过|看过|在读|听过|在听|喜欢|想读|想听)|关于我|对我|你了解我|我的偏好|我的目标/.test(message);
  if (quoted.length && !exact.length && personal) {
    return { text: '没有在你的收藏里找到你提到的条目。', evidence: [], personal: true };
  }
  if (!exact.length) {
    const followup = followupAnswer(state, message);
    if (followup) return followup;
  }
  const query = terms(message);
  const score = (text) => terms(text).filter(term => query.includes(term)).length;
  const mindQuestion = personal && /了解|认知|印象|偏好|我喜欢|目标|关于我|修正|我的状态/.test(message);
  const mind = activeMind(state).sort((a, b) => score(b.text) - score(a.text));
  const facts = mind.filter(item => item.status !== 'pending' && (mindQuestion || (personal && score(item.text) > 0))).slice(0, 4);
  const guesses = mindQuestion ? mind.filter(item => item.status === 'pending').slice(0, 2) : [];
  const type = /电影|影片|导演/.test(message) ? 'film' : /唱片|专辑|音乐|听/.test(message) ? 'record' : /书|阅读|作者/.test(message) ? 'book' : null;
  const assets = state.assets.filter(asset => !type || type === asset.type);
  const relevant = assets.map(asset => ({ asset, score: score([asset.title, asset.creator, asset.category, asset.note].join(' ')) }))
    .sort((a, b) => b.score - a.score);
  const matches = exact.length ? exact.slice(0, 4)
    : (type || personal) && relevant[0]?.score ? relevant.filter(entry => entry.score > 0).slice(0, 4).map(entry => entry.asset)
      : personal && !mindQuestion ? relevant.slice(0, 4).map(entry => entry.asset) : [];
  const lines = [];
  if (facts.length) lines.push('你确认或修正过的记录：\n' + facts.map(item => '• ' + item.text).join('\n'));
  if (guesses.length) lines.push('待确认的推断：\n' + guesses.map(item => '• ' + item.text).join('\n'));
  if (matches.length) lines.push('收藏中可以参考的条目：\n' + matches.map(assetSummary).join('\n'));
  if (!lines.length) lines.push('目前没有足够的个人记录可引用。可以先加一项收藏，或在镜子里记下一个偏好或目标。');
  return { text: lines.join('\n\n'), evidence: [...facts.map(mindEvidence), ...guesses.map(mindEvidence), ...matches.map(assetEvidence)], personal };
}
