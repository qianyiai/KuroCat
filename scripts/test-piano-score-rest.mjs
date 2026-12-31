import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

// Allow Node's native TS loader to resolve extensionless relative TS imports.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !path.extname(specifier)) {
      const parentDir = context.parentURL ? path.dirname(fileURLToPath(context.parentURL)) : repoRoot;
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { shortCircuit: true, url: pathToFileURL(tsCandidate).href };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { parseKcScoreJson, exportPieceToKcScoreJson } = await import('../src/piano/pianoImport.ts');
const { encodeCustomPieceForRelay, decodeCustomPieceFromRelay } = await import(
  '../src/visit/scoreSync.ts'
);

const REST_SCORE = JSON.stringify({
  format: 'kurocat-piano-v1',
  title: 'Rest test',
  steps: [
    { t: 1, r: 'E5' },
    { t: 2 },
    { t: 1, r: 'G5' },
  ],
});

test('v1 import keeps a note-less step as a rest with its beats', () => {
  const piece = parseKcScoreJson(REST_SCORE);
  assert.equal(piece.steps.length, 3);
  assert.deepEqual(
    piece.steps.map((s) => [s.beats, s.notes.length]),
    [
      [1, 1],
      [2, 0],
      [1, 1],
    ],
  );
});

test('export then re-import preserves the rest', () => {
  const piece = parseKcScoreJson(REST_SCORE);
  const again = parseKcScoreJson(exportPieceToKcScoreJson(piece));
  assert.deepEqual(
    again.steps.map((s) => [s.beats, s.notes.length]),
    [
      [1, 1],
      [2, 0],
      [1, 1],
    ],
  );
});

test('relay encode/decode preserves the rest', () => {
  const piece = parseKcScoreJson(REST_SCORE);
  const decoded = decodeCustomPieceFromRelay(encodeCustomPieceForRelay(piece));
  assert.ok(decoded);
  assert.deepEqual(
    decoded.steps.map((s) => [s.beats, s.notes.length]),
    [
      [1, 1],
      [2, 0],
      [1, 1],
    ],
  );
});

test('a score with only rests is still rejected', () => {
  assert.throws(() =>
    parseKcScoreJson(
      JSON.stringify({ format: 'kurocat-piano-v1', title: 'Empty', steps: [{ t: 1 }, { t: 2 }] }),
    ),
  );
});
