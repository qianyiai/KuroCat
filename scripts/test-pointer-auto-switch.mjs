import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const { resolvePointerMode, syncDeskOptions } = await import('../src/deskOptions.ts');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    toggle(name, force) {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    },
    contains(name) {
      return set.has(name);
    },
  };
}

function makeButton(dataset) {
  const attrs = new Map();
  return {
    dataset,
    classList: makeClassList(),
    setAttribute(k, v) {
      attrs.set(k, v);
    },
    getAttribute(k) {
      return attrs.get(k);
    },
  };
}

test('resolvePointerMode handles explicit modes and legacy trackpadEnabled fallback', () => {
  assert.equal(resolvePointerMode({}), 'auto');
  assert.equal(resolvePointerMode({ trackpadEnabled: false }), 'auto');
  assert.equal(resolvePointerMode({ trackpadEnabled: true }), 'trackpad');
  assert.equal(resolvePointerMode({ pointerMode: 'auto', trackpadEnabled: true }), 'auto');
  assert.equal(resolvePointerMode({ pointerMode: 'mouse', trackpadEnabled: true }), 'mouse');
  assert.equal(resolvePointerMode({ pointerMode: 'trackpad', trackpadEnabled: false }), 'trackpad');
});

test('syncDeskOptions selects pointer mode and hides pad error in auto mode', () => {
  const macFinish = { classList: makeClassList() };
  const padOptions = { classList: makeClassList() };
  const padError = { classList: makeClassList() };
  const buttons = [
    makeButton({ pointer: 'auto' }),
    makeButton({ pointer: 'mouse' }),
    makeButton({ pointer: 'trackpad' }),
  ];

  const prevDoc = globalThis.document;
  globalThis.document = {
    querySelectorAll(selector) {
      if (selector === '[data-mac-finish]') return [macFinish];
      if (selector === '[data-pad-options]') return [padOptions];
      if (selector === '[data-pad-error]') return [padError];
      if (selector === '[data-finish], [data-pointer]') return buttons;
      return [];
    },
  };
  try {
    syncDeskOptions({ keyboardLayout: 'macbook', pointerMode: 'auto' }, true, true);
    assert.equal(padOptions.classList.contains('hidden'), false);
    assert.equal(padError.classList.contains('hidden'), true);
    assert.deepEqual(
      buttons.map((b) => b.classList.contains('active')),
      [true, false, false],
    );
    assert.deepEqual(
      buttons.map((b) => b.getAttribute('aria-pressed')),
      ['true', 'false', 'false'],
    );

    syncDeskOptions({ keyboardLayout: 'macbook', pointerMode: 'trackpad' }, true, true);
    assert.equal(padError.classList.contains('hidden'), false);
    assert.deepEqual(
      buttons.map((b) => b.classList.contains('active')),
      [false, false, true],
    );

    syncDeskOptions({ keyboardLayout: 'macbook', pointerMode: 'mouse' }, false, true);
    assert.equal(padOptions.classList.contains('hidden'), true);
    assert.equal(padError.classList.contains('hidden'), true);
    assert.deepEqual(
      buttons.map((b) => b.classList.contains('active')),
      [false, true, false],
    );
  } finally {
    globalThis.document = prevDoc;
  }
});

test('all 12 locales define menu.pointer_auto and HTML exposes auto/mouse/trackpad controls', () => {
  const localesDir = path.join(repoRoot, 'locales');
  const files = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
  assert.equal(files.length, 12);
  for (const file of files) {
    const json = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    assert.equal(typeof json.menu?.pointer_auto, 'string', `${file} missing menu.pointer_auto`);
    assert.ok(json.menu.pointer_auto.length > 0, `${file} empty menu.pointer_auto`);
  }

  for (const htmlFile of ['index.html', 'menu.html']) {
    const html = fs.readFileSync(path.join(repoRoot, htmlFile), 'utf8');
    assert.match(html, /data-pointer="auto"/);
    assert.match(html, /data-pointer="mouse"/);
    assert.match(html, /data-pointer="trackpad"/);
    assert.match(html, /data-i18n="menu\.pointer_auto"/);
  }
});
