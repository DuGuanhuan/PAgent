import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
for (const dir of ['.', 'public', 'scripts']) {
  for (const name of readdirSync(dir).filter(name => /\.(mjs|js)$/.test(name))) {
    const result = spawnSync(process.execPath, ['--check', `${dir}/${name}`], { stdio: 'inherit' });
    assert.equal(result.status, 0, `语法检查失败：${dir}/${name}`);
  }
}
const { features } = JSON.parse(readFileSync('feature_list.json', 'utf8'));
assert.ok(Array.isArray(features) && features.length > 0);
const ids = new Set();
for (const feature of features) {
  assert.ok(feature.id && !ids.has(feature.id), '验收 ID 必须唯一');
  ids.add(feature.id);
  assert.ok(feature.description && Array.isArray(feature.steps) && feature.steps.length > 0);
  assert.ok(feature.steps.every(step => typeof step === 'string' && step.trim()));
  assert.equal(typeof feature.passes, 'boolean');
  if (feature.passes) {
    assert.ok(feature.verification?.date && feature.verification?.method && feature.verification?.evidence,
      `${feature.id} 通过时必须有验收证据`);
  }
}
const { normalizeNote, normalizeTitle, noteDate } = await import('../normalize.mjs');
assert.equal(normalizeTitle('重写旧京\n\n\n    \n       : 民国北京书写中的历史与记忆'), '重写旧京：民国北京书写中的历史与记忆');
assert.equal(normalizeTitle('  三体\n\n\n    \n       : “地球往事”三部曲之一  '), '三体：“地球往事”三部曲之一');
assert.equal(normalizeTitle('书名\n\n\n    \n       : '), '书名');
assert.equal(normalizeTitle('Line one\r\nline two'), 'Line one line two');
assert.equal(normalizeTitle('Sapiens: A Brief History'), 'Sapiens: A Brief History');
assert.equal(normalizeTitle(null), '');
assert.equal(normalizeTitle(undefined), '');
const dirtyNote = '2023-08-07\n      读过\n\n    \n\n      \n  \n\n\n\n\n        \n  \n      要辨清什么在你生活中才是最重要的。\n      \n  \n\n  \n\n\n        \n    \n        \n          修改\n        \n         \n      \n        删除';
assert.equal(normalizeNote(dirtyNote), '要辨清什么在你生活中才是最重要的。');
assert.equal(normalizeNote('2024-01-01\n读过\n\n修改\n删除'), '');
assert.equal(normalizeNote('很好的一本书\n\n值得再读'), '很好的一本书\n值得再读');
assert.equal(normalizeNote('标签: 社会学\n太浅了一点\n\n作为入门还是不错的'), '太浅了一点\n作为入门还是不错的');
assert.equal(normalizeNote('标签: 成长'), '');
assert.equal(normalizeNote(null), '');
assert.equal(noteDate(dirtyNote), '2023-08-07');
assert.equal(noteDate('没有日期'), '');
const { artworkSummary, coverFromPayload, doubanSubject, requeueDoubanArtwork } = await import('../douban-covers.mjs');
assert.deepEqual(doubanSubject('https://book.douban.com/subject/27140963/'),
  { type:'book', id:'27140963', url:'https://book.douban.com/subject/27140963/' });
assert.deepEqual(doubanSubject('https://movie.douban.com/subject/1291999'), doubanSubject('https://movie.douban.com/subject/1291999/'));
assert.equal(doubanSubject('http://book.douban.com/subject/27140963/'), null);
assert.equal(doubanSubject('https://example.com/subject/1/'), null);
const doubanCoverUrl = 'https://img3.doubanio.com/view/subject/l/public/s29549119.jpg';
assert.equal(coverFromPayload({ pic:{ large:doubanCoverUrl } }), doubanCoverUrl);
assert.equal(coverFromPayload({ pic:{ normal:doubanCoverUrl } }), doubanCoverUrl);
assert.equal(coverFromPayload({ pic:{ large:'https://example.com/a.jpg' } }), '');
assert.equal(coverFromPayload(null), '');
const coverState = {
  assets: [
    { id:'a', cover:doubanCoverUrl, douban:{ url:'https://book.douban.com/subject/1/' } },
    { id:'b', douban:{ url:'https://book.douban.com/subject/2/' } },
    { id:'c', douban:{ url:'https://book.douban.com/subject/3/' } },
    { id:'d', douban:{ url:'https://book.douban.com/subject/4/' } }
  ],
  doubanArtwork: [{ id:'b', nextAt:0, attempts:2 }],
  doubanArtworkMissing: ['c']
};
assert.deepEqual(artworkSummary(coverState), { total:4, found:1, pending:1, missing:1, waiting:1 });
assert.equal(requeueDoubanArtwork(coverState), 2);
assert.equal(coverState.doubanArtwork.length, 3);
assert.equal(coverState.doubanArtwork.every(job => job.nextAt === 0 && job.attempts === 0), true);
assert.deepEqual(coverState.doubanArtworkMissing, []);
assert.deepEqual(artworkSummary(coverState), { total:4, found:1, pending:3, missing:0, waiting:0 });
console.log(`语法、归一化和 ${features.length} 条验收契约检查通过`);
