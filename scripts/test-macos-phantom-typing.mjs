import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

test('trackpad input pauses agent virtual typing in main.ts and obsMain.ts', () => {
  const mainTs = fs.readFileSync(path.join(repoRoot, 'src/main.ts'), 'utf8');
  const mainBlock = mainTs.match(/case 'trackpad':[\s\S]*?case 'mouseMove':/);
  assert.ok(mainBlock, 'main.ts missing trackpad case');
  assert.match(mainBlock[0], /p\.points\.length\s*>\s*0/);
  assert.match(mainBlock[0], /agentCompanion\.notifyRealUserInput\(\)/);

  const obsTs = fs.readFileSync(path.join(repoRoot, 'src/obsMain.ts'), 'utf8');
  const obsBlock = obsTs.match(/case 'trackpad':[\s\S]*?case 'mouseDown':/);
  assert.ok(obsBlock, 'obsMain.ts missing trackpad case');
  assert.match(obsBlock[0], /p\.points\.length\s*>\s*0/);
  assert.match(obsBlock[0], /obsAgentCompanion\.notifyRealUserInput\(\)/);
});
