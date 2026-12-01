import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { change, read } from '../store.mjs';
import { normalizeNote, normalizeTitle, noteDate } from '../normalize.mjs';

const database = process.env.HABITAT_DB || fileURLToPath(new URL('../data/habitat-demo.sqlite', import.meta.url));
const apply = process.argv.includes('--apply');

const before = read();
const planned = before.assets.map(asset => {
  const title = normalizeTitle(asset.title);
  const note = normalizeNote(asset.note);
  const markedAt = asset.douban && !asset.douban.markedAt ? noteDate(asset.note) : '';
  return { asset, title, note, markedAt };
});
const changedTitles = planned.filter(item => item.title !== item.asset.title);
const changedNotes = planned.filter(item => item.note !== (item.asset.note || ''));
const emptied = planned.filter(item => item.asset.note && !item.note);
const dated = planned.filter(item => item.markedAt);
const summary = {
  assets: planned.length,
  titles: changedTitles.length,
  notes: changedNotes.length,
  emptiedNotes: emptied.length,
  markedDates: dated.length
};
console.log(JSON.stringify(summary, null, 2));
for (const item of changedTitles.slice(0, 5)) console.log('标题  ' + JSON.stringify(item.asset.title) + ' → ' + JSON.stringify(item.title));
for (const item of changedNotes.slice(0, 3)) console.log('笔记  ' + JSON.stringify(item.asset.note).slice(0, 90) + ' → ' + JSON.stringify(item.note).slice(0, 90));

if (!apply) {
  console.log('预览完成。添加 --apply 写入，并会在 data/backups 留下原始 JSON 备份。');
} else if (!changedTitles.length && !changedNotes.length && !dated.length) {
  console.log('数据已经整洁，无需写入。');
} else {
  const backup = join(dirname(database), 'backups', 'workspace-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  await mkdir(dirname(backup), { recursive: true });
  await writeFile(backup, JSON.stringify(before, null, 2));
  const written = change(state => {
    let count = 0;
    for (const asset of state.assets) {
      const title = normalizeTitle(asset.title);
      const note = normalizeNote(asset.note);
      const markedAt = asset.douban && !asset.douban.markedAt ? noteDate(asset.note) : '';
      if (title === asset.title && note === (asset.note || '') && !markedAt) continue;
      asset.title = title;
      asset.note = note;
      if (markedAt) asset.douban.markedAt = markedAt;
      count++;
    }
    return count;
  });
  console.log('已整理 ' + written + ' 项收藏。备份：' + backup);
}
