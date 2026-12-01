const noiseLine = /^(?:\d{4}-\d{2}-\d{2}|读过|看过|听过|想读|想看|想听|在读|在看|在听|修改|删除|有用|展开|收起)$|^标签[:：]/;
const leadingDate = /^(\d{4}-\d{2}-\d{2})\s*(?:\n|$)/;

// Douban list pages wrap the subtitle on a separate line and prefix it with a colon.
export function normalizeTitle(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t　]*\n(?:[ \t　]*\n)*[ \t　]*:[ \t　]*/g, '：')
    .replace(/\s+/g, ' ')
    .replace(/：\s+/g, '：')
    .replace(/[：:]\s*$/, '')
    .trim();
}

export function noteDate(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').match(leadingDate)?.[1] || '';
}

// Douban's collection markup wraps the short review in date / status / 修改 / 删除 chrome.
export function normalizeNote(value) {
  if (typeof value !== 'string') return '';
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
    .map(line => line.replace(/[ \t　]+/g, ' ').trim())
    .filter(line => line && !noiseLine.test(line));
  return lines.join('\n').slice(0, 4000).trim();
}
