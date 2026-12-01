import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const path = process.env.HABITAT_DB || fileURLToPath(new URL('./data/habitat-demo.sqlite', import.meta.url));
mkdirSync(dirname(path), { recursive: true });
const db = new DatabaseSync(path);
db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, json TEXT NOT NULL)');
export const id = randomUUID;
export const now = () => new Date().toISOString();
export const home = [
  { key: 'books', x: 24, y: 53, visible: true },
  { key: 'records', x: 71, y: 52, visible: true },
  { key: 'films', x: 49, y: 54, visible: true },
  { key: 'mind', x: 50, y: 35, visible: true },
  { key: 'inbox', x: 24, y: 79, visible: true },
  { key: 'desk', x: 69, y: 78, visible: true }
];
db.prepare('INSERT OR IGNORE INTO workspace VALUES (1, ?)').run(JSON.stringify({
  room: { theme: 'fern', furniture: home }, assets: [], mind: [], tasks: [], runs: [], inbox: [], chat: [],
  settings: { proactive: false, interval: 60 }, proactive: { next: null, seen: [] }
}));
export function read() {
  const state = JSON.parse(db.prepare('SELECT json FROM workspace WHERE id=1').get().json);
  for (const item of home) {
    if (!state.room.furniture.some(entry => entry.key === item.key)) state.room.furniture.push({ ...item });
  }
  return state;
}
export function change(update) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const state = read();
    const result = update(state);
    db.prepare('UPDATE workspace SET json=? WHERE id=1').run(JSON.stringify(state));
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
