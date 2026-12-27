import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setSourceCatalog, tx, txMsg } from '../src/sourceText.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'locales/source/ko-KR.json'), 'utf8'),
);
const slots = (text) => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort();

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return entry.name.endsWith('.ts') ? [file] : [];
  });
}

test('every tx() literal has a Korean translation', () => {
  const missing = [];
  let found = 0;
  for (const file of sourceFiles(path.join(repoRoot, 'src'))) {
    const code = fs.readFileSync(file, 'utf8');
    for (const match of code.matchAll(/\btx\(\s*'((?:[^'\\\n]|\\.)*)'/g)) {
      const source = match[1].replace(/\\(.)/g, (_, ch) => (ch === 'n' ? '\n' : ch));
      found += 1;
      if (!(source in catalog)) missing.push(`${path.relative(repoRoot, file)}: ${source}`);
    }
  }
  assert.ok(found > 1000, `only ${found} tx() literals found`);
  assert.deepEqual(missing, []);
});

test('Korean translations are filled in and keep their placeholders', () => {
  for (const [source, target] of Object.entries(catalog)) {
    assert.ok(target.trim(), `empty translation: ${source}`);
    assert.deepEqual(slots(target), slots(source), `placeholders differ: ${source}`);
  }
});

test('tx() and txMsg() translate with a catalog and pass text through without one', () => {
  setSourceCatalog(undefined);
  assert.equal(tx('你好 {0}', 'Mimi'), '你好 Mimi');
  assert.equal(txMsg('保存失败了: disk'), '保存失败了: disk');

  setSourceCatalog({
    '你好 {0}': '안녕하세요, {0} 님',
    '{1} 的 {0}': '{1} 님의 {0}',
    '保存失败了: {0}': '저장하지 못했어요: {0}',
    磁盘已满: '디스크가 가득 찼어요',
  });
  assert.equal(tx('你好 {0}', 'Mimi $&'), '안녕하세요, Mimi $& 님');
  assert.equal(tx('{1} 的 {0}', 'A', 'B'), 'B 님의 A');
  assert.equal(tx('unknown'), 'unknown');
  assert.equal(txMsg('Error: 保存失败了: 磁盘已满'), '저장하지 못했어요: 디스크가 가득 찼어요');
  assert.equal(txMsg('未知错误信息'), '未知错误信息');
  setSourceCatalog(undefined);
});
