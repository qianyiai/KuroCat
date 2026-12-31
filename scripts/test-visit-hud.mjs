import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { canShowGuestPill } from '../src/visit/visitTypes.ts';

// Use Vite's module loader for the manager's asset imports without opening a port or a WebView.
const vite = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { DesktopVisitManager } = await vite.ssrLoadModule('/src/visit/desktopVisit.ts');

function visit() {
  const classes = new Set(['is-faded']);
  const manager = Object.assign(Object.create(DesktopVisitManager.prototype), {
    phase: 'visiting', desktopHudMode: 'auto', hoverFadeTimer: null,
    hostStageHovered: false, guestStageHovered: false, hoverPillHovered: false,
    pianoInvitePopoverOpen: false,
    host: { isPianoActive: () => false, requestLayoutRefresh() {}, getHostEngine3D: () => null },
    hoverPillEl: { classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    } },
    syncHostHoverPillUI() {},
    scheduleHitRectSync() {},
    repositionVisitFloatingControls() {},
    closeAllPopovers() { this.poseOpen = false; },
  });
  return { manager, classes };
}

test('hidden survives hover and layout, then restores the currently hovered host', () => {
  const { manager, classes } = visit();
  manager.poseOpen = true;
  manager.setDesktopHudMode('hidden');
  assert.equal(manager.poseOpen, false);
  manager.setHostStageHovered(true);
  manager.syncHoverPillVisibility(true);
  assert.ok(classes.has('hidden'));
  manager.setDesktopHudMode('auto');
  assert.equal(classes.size, 0);
});

test('always cancels a pending fade, stays pinned on leave and returns to idle hover mode', t => {
  const { manager, classes } = visit();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => { delete globalThis.window; });
  manager.setHostStageHovered(true);
  manager.setHostStageHovered(false);
  assert.notEqual(manager.hoverFadeTimer, null);
  manager.setDesktopHudMode('always');
  manager.syncHoverPillVisibility(false);
  t.mock.timers.tick(1000);
  assert.equal(classes.size, 0);
  manager.setDesktopHudMode('auto');
  assert.ok(classes.has('is-faded'));
  manager.setHostStageHovered(true);
  manager.setHostStageHovered(false);
  t.mock.timers.tick(1000);
  assert.ok(classes.has('is-faded'));
});

test('hidden removes the toolbar from native hit rectangles and always restores it', t => {
  const { manager } = visit();
  globalThis.window = { innerWidth: 400, innerHeight: 300 };
  t.after(() => { delete globalThis.window; });
  manager.host.isTauri = true;
  manager.hoverPillEl.getBoundingClientRect = () => ({
    left: 50, top: 250, right: 350, bottom: 290, width: 300, height: 40,
  });
  // The remaining visit overlays are closed.
  const hidden = { classList: { contains: name => name === 'hidden' } };
  for (const name of [
    'outgoingInviteBar', 'knockCard', 'hitBox', 'posePopover', 'propPopover', 'chatPopover',
    'toyPopover', 'notePopover', 'pianoInvitePopover', 'focusPill', 'yarnBall', 'polaroidToast', 'stickyNote',
  ]) manager[name + 'El'] = hidden;
  let rects;
  manager.pushHitRects = next => { rects = next; };
  for (const [mode, count] of [['always', 1], ['hidden', 0], ['auto', 0], ['always', 1]]) {
    manager.setDesktopHudMode(mode);
    manager.syncHitRectsNow();
    assert.equal(rects.length, count, mode);
  }
});

test('a live visit forwards HUD changes through the local guest sync payload', () => {
  const { manager } = visit();
  manager.room = { peer: { uid: 'guest', nick: 'Guest' } };
  manager.hasVisibleKnockCard = manager.hasVisibleOutgoingInviteBar = () => false;
  manager.getPeerDisplayName = () => 'Guest';
  manager.getMatchedPeerCustomParts3D = () => null;
  manager.guestWindowOpen = true;
  const modes = [];
  manager.syncIndependentGuestWindow = () => modes.push(manager.buildIndependentGuestSyncPayload().desktopHudMode);
  for (const mode of ['always', 'hidden', 'hidden', 'auto']) manager.setDesktopHudMode(mode);
  assert.deepEqual(modes, ['always', 'hidden', 'auto']);
});

test('only a distant, detached guest can show its own toolbar in hover mode', () => {
  for (const dock of ['co-type', 'beside', 'stack', 'stack-host-top', 'free', 'edge-left', 'edge-right']) {
    for (const mode of ['auto', 'always', 'hidden']) {
      assert.equal(canShowGuestPill(dock, true, mode), false);
      const detached = ['free', 'edge-left', 'edge-right'].includes(dock);
      assert.equal(canShowGuestPill(dock, false, mode), mode === 'auto' && detached);
    }
  }
});
