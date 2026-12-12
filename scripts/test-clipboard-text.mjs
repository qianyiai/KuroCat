import assert from 'node:assert/strict';
import test from 'node:test';
import { copyTextToClipboard } from '../src/clipboardText.ts';

class FakeClipboardItem {
  constructor(items) {
    this.items = items;
  }
}

function fakeDocument({ execResult = true } = {}) {
  const calls = { execCommand: [], appended: 0, removed: 0, lastValue: null };
  const doc = {
    calls,
    body: {
      appendChild(el) { calls.appended++; calls.lastValue = el.value; },
      removeChild() { calls.removed++; },
    },
    createElement() {
      return { value: '', style: {}, setAttribute() {}, select() {} };
    },
    execCommand(cmd) {
      calls.execCommand.push(cmd);
      if (execResult instanceof Error) throw execResult;
      return execResult;
    },
  };
  return doc;
}

test('clipboard: write() is issued synchronously, before the text resolves (keeps the user gesture)', async () => {
  let resolveText;
  const text = new Promise((r) => { resolveText = r; });
  const written = [];
  const clipboard = {
    write(items) {
      written.push(items);
      return items[0].items['text/plain'].then(async (blob) => {
        assert.equal(await blob.text(), 'cfg');
      });
    },
    writeText: () => assert.fail('writeText should not be needed'),
  };
  const pending = copyTextToClipboard(text, {
    clipboard,
    ClipboardItem: FakeClipboardItem,
    document: fakeDocument(),
  });
  // No await yet: the write must already have been started inside the click handler.
  assert.equal(written.length, 1);
  resolveText('cfg');
  await pending;
});

test('clipboard: writeText rejecting falls back to execCommand (qianyiai/KuroCat#256)', async () => {
  const doc = fakeDocument();
  await copyTextToClipboard('{"mcpServers":{}}', {
    clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
    ClipboardItem: undefined,
    document: doc,
  });
  assert.deepEqual(doc.calls.execCommand, ['copy']);
  assert.equal(doc.calls.lastValue, '{"mcpServers":{}}');
  assert.equal(doc.calls.appended, doc.calls.removed);
});

test('clipboard: write() rejecting falls back to writeText', async () => {
  const seen = [];
  await copyTextToClipboard(Promise.resolve('hooks'), {
    clipboard: {
      write: () => Promise.reject(new Error('NotAllowedError')),
      writeText: async (t) => { seen.push(t); },
    },
    ClipboardItem: FakeClipboardItem,
    document: fakeDocument(),
  });
  assert.deepEqual(seen, ['hooks']);
});

test('clipboard: no Clipboard API at all uses execCommand', async () => {
  const doc = fakeDocument();
  await copyTextToClipboard('obs-url', { clipboard: undefined, ClipboardItem: undefined, document: doc });
  assert.deepEqual(doc.calls.execCommand, ['copy']);
});

test('clipboard: every path failing rejects so callers do not report "copied"', async () => {
  const doc = fakeDocument({ execResult: false });
  await assert.rejects(
    copyTextToClipboard('x', {
      clipboard: { writeText: () => Promise.reject(new Error('denied')) },
      ClipboardItem: undefined,
      document: doc,
    }),
  );
  assert.equal(doc.calls.appended, doc.calls.removed);
});

test('clipboard: a failing text source rejects without touching the clipboard', async () => {
  const doc = fakeDocument();
  let wroteText = false;
  await assert.rejects(
    copyTextToClipboard(Promise.reject(new Error('invoke failed')), {
      clipboard: { writeText: async () => { wroteText = true; } },
      ClipboardItem: undefined,
      document: doc,
    }),
    /invoke failed/,
  );
  assert.equal(wroteText, false);
  assert.deepEqual(doc.calls.execCommand, []);
});
