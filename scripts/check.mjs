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
console.log(`语法和 ${features.length} 条验收契约检查通过`);
