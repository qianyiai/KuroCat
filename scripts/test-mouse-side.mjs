import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false },
});
after(() => vite.close());
const { KuroCatEngine } = await vite.ssrLoadModule('/src/catEngine.ts');
const { KeyboardAndMouse3D } = await vite.ssrLoadModule('/src/keyboard3d.ts');
const { resolveKeyByVk } = await vite.ssrLoadModule('/src/keyboardLayout.ts');
const { computeSprite2DPawOffsetX } = await vite.ssrLoadModule('/src/cat2dMath.ts');

// Stub texture painting so the real desk can run without a GPU or browser.
const ctx = new Proxy({
  measureText: () => ({ width: 20 }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
}, { get: (target, key) => target[key] ?? (() => {}) });
const canvas = () => ({ getContext: () => ctx });

function createCat(t) {
  globalThis.window = { addEventListener() {} };
  t.after(() => { delete globalThis.window; });
  return new KuroCatEngine(canvas(), { embedded: true });
}

test('2D swaps the pointing and typing paws without reversing key order or button labels', (t) => {
  const cat = createCat(t);
  cat.setTailKeyConfig('off', []);
  cat.showKeyBubbles = true;
  cat.setKeyboardConfig('108', 'cat');
  assert.equal(cat.mouseBaseX, 46);
  for (const orientation of ['cat', 'viewer']) {
    for (const side of ['right', 'left']) {
      const right = side === 'right';
      cat.setKeyboardConfig('108', orientation, false, side);
      assert.equal(cat.mouseBaseX, right ? 494 : 46);
      assert.equal(cat.kbCenterX, right ? 250 : 290);
      const keyX = (vk) => cat.getKeyWorldCenter(resolveKeyByVk(vk, '108')).x;
      assert.equal(keyX(65) < keyX(76), orientation === 'viewer');
      cat.onMouseDown('left');
      cat.onKeyDown(65);
      assert.equal(cat.leftPaw.mode, right ? 'poke' : 'mouse');
      assert.equal(cat.rightPaw.mode, right ? 'mouse' : 'poke');
      assert.equal(cat.mouseBadges.at(-1).label, 'LMB');
      assert.equal(cat.mouseBadges.at(-1).x, cat.mouseBaseX + 10);
      cat.onKeyUp(65);
      cat.onMouseUp('left');
    }
  }
});

test('a held modifier and a tail key follow the moved keyboard until key-up', (t) => {
  const cat = createCat(t);
  cat.setKeyboardConfig('108', 'cat');
  cat.setTailKeyConfig('custom', ['a']);
  cat.onMouseDown('left');
  cat.onKeyDown(0xa2);
  cat.onKeyDown(65);
  const oldX = cat.catTail.targetX;
  cat.setKeyboardConfig('108', 'cat', false, 'right');
  assert.equal(cat.heldKeys.get(0xa2).side, 'left');
  assert.equal(cat.keyAnims.get('lctrl').pressed, true);
  assert.ok(cat.catTail.targetX < oldX - 39);
  assert.ok(cat.catTail.heldVks.has(65));
  cat.onKeyUp(65);
  cat.onKeyUp(0xa2);
  assert.equal(cat.catTail.heldVks.size, 0);
  assert.equal(cat.heldKeys.size, 0);
});

function createDesk(t) {
  globalThis.document = { createElement: canvas };
  globalThis.Path2D = class {};
  t.after(() => { delete globalThis.document; delete globalThis.Path2D; });
  const desk = new KeyboardAndMouse3D(new Scene());
  t.after(() => desk.dispose());
  return desk;
}

test('3D mouse, trackpad and pen stay on the selected side across keyboard rebuilds', (t) => {
  const desk = createDesk(t);
  for (const layout of ['65', '98', '108', 'macbook']) {
    for (const orientation of ['cat', 'viewer']) {
      for (const side of ['left', 'right', 'left']) {
        desk.rebuildBoard(layout, orientation, false, side);
        const right = side === 'right';
        assert.equal(desk.boardGroup.position.x, right ? -0.24 : 0.24);
        assert.equal(desk.keyTopWorld('a').x < desk.keyTopWorld('l').x, orientation === 'viewer');
        desk.setKeyDown('space', true);
        desk.rebuildBoard(layout, orientation, false, side === 'left' ? 'right' : 'left');
        assert.equal(desk.getKeyById('space').down, true);
        desk.setKeyDown('space', false);
        desk.rebuildBoard(layout, orientation, false, side);
        for (const device of ['mouse', 'trackpad', 'pen']) {
          desk.setTrackpad(device === 'trackpad');
          desk.setTabletActive(device === 'pen');
          desk.setMouseNormalized(0.4, 0.6);
          desk.update(1 / 60, true, false, 0, 0);
          const x = desk.mouseTopWorld().x;
          assert.ok(right ? x > 0.8 : x < -0.8, [layout, orientation, side, device, x].join(' '));
        }
      }
    }
  }
});

test('Naiwa calibrates the trackpad independently of the touch present at side change', async (t) => {
  const { NaiwaDeskGlbDevOverlay } = await vite.ssrLoadModule('/src/naiwaDeskGlbDev.ts');
  const desk = createDesk(t);
  desk.setTrackpad(true);
  const arm = (x) => ({
    contacts: { palm: { rest: new Vector3(x, 1, 0) }, finger: { rest: new Vector3(x, 1, 0) } },
    restart() {},
  });
  const frog = Object.assign(Object.create(NaiwaDeskGlbDevOverlay.prototype), {
    host: { desk, homePos: new Vector3(), rootScale: 0.9 },
    visible: true, rig: {}, mouseArm: arm(-0.5), keyboardArm: arm(0.5),
    hostScale: 1.38, deskScale: 0.54, baseHostX: 0, baseHostY: -0.6, baseHostZ: -0.06,
    tmpOrigin: new Vector3(),
  });
  const centers = new Map();
  for (const x of [0.5, 0.9, 0.1]) {
    for (const side of ['left', 'right']) {
      desk.setContacts([{ id: 1, x, y: 0.1 }]);
      desk.rebuildBoard('108', 'viewer', false, side);
      desk.update(1 / 60, false, false, 0, 0);
      assert.ok(frog.syncDeskTransform(0, 0));
      const center = desk.mouseGroup.getWorldPosition(new Vector3());
      assert.equal(center.x > 0, side === 'right');
      if (centers.has(side)) assert.ok(center.distanceTo(centers.get(side)) < 1e-6);
      centers.set(side, center);
      const point = desk.boardGroup.worldToLocal(desk.mouseTopWorld());
      assert.ok(Math.abs(point.x) > desk.getBoardWidth() / 2);
    }
  }
});

test('sprite right paw drops the mouse offset on release just like the left paw (#330)', () => {
  const offset = computeSprite2DPawOffsetX({ pawX: 366, pawMode: 'mouse', catCenterX: 224, side: 'right' });
  assert.ok(Math.abs(offset + 0.7) < 1e-9);
});

test('a side-only change updates the shared desk without changing keyboard orientation', async () => {
  const { DesktopVisitManager } = await vite.ssrLoadModule('/src/visit/desktopVisit.ts');
  let side = 'left';
  const layouts = [];
  const manager = Object.assign(Object.create(DesktopVisitManager.prototype), {
    phase: 'visiting',
    peekSide: 'right',
    host: {
      isPianoActive: () => false,
      getKeyboardOrientation: () => 'viewer',
      getMouseSide: () => side,
    },
    guestEngine3d: { setKeyboardConfig: (...args) => layouts.push(args) },
  });
  for (side of ['left', 'right', 'right', 'left']) {
    manager.syncGuestDeskLayout();
    assert.equal(manager.getSharedDeskMouseOwner(), side === 'right' ? 'guest' : 'host');
  }
  assert.deepEqual(layouts, [
    ['65', 'viewer', false, 'left'],
    ['65', 'viewer', false, 'right'],
    ['65', 'viewer', false, 'left'],
  ]);
});

test('2D held keys follow device-only changes without another key-down', (t) => {
  const cat = createCat(t);
  cat.setTailKeyConfig('off', []);
  for (const side of ['left', 'right']) {
    cat.setKeyboardConfig('108', 'viewer', false, side);
    cat.onKeyDown(65);
    const { at, x } = cat.heldKeys.get(65);
    const check = (shift) => {
      const held = cat.heldKeys.get(65);
      assert.equal(held.at, at);
      assert.ok(Math.abs(held.x - x - shift) < 1e-6);
    };
    cat.setTrackpad(true);
    check(side === 'left' ? 24 : -24);
    cat.setTabletActive(true);
    check(0);
    cat.setTabletActive(false);
    check(side === 'left' ? 24 : -24);
    cat.setTrackpad(false);
    check(0);
    cat.onKeyUp(65);
    assert.equal(cat.heldKeys.size, 0);
  }
});

test('3D delayed tail release follows a side change but cannot lift a new layout’s cap', async (t) => {
  const { KuroCatEngine3D } = await vite.ssrLoadModule('/src/catEngine3d.ts');
  const desk = createDesk(t);
  const pending = [];
  globalThis.window = { setTimeout: (fn) => pending.push(fn) };
  t.after(() => { delete globalThis.window; });
  const cat = Object.assign(Object.create(KuroCatEngine3D.prototype), {
    desk, tailTap: {}, paws: { L: {}, R: {} }, popups: [],
    sSquash: { kick() {} }, syncDeskFloorShadows() {}, wakeRendering() {},
  });
  cat.setKeyboardConfig('65', 'cat');
  cat.triggerTailKey('1', 'F1');
  cat.setKeyboardConfig('108', 'viewer', false, 'right');
  assert.equal(cat.tailTap.down, false);
  assert.equal(desk.getKeyById('1').down, false);
  desk.setKeyDown('1', true);
  pending.shift()();
  assert.equal(desk.getKeyById('1').down, true);
  desk.setKeyDown('1', false);

  cat.triggerTailKey('f', 'F');
  cat.setKeyboardConfig('108', 'cat', false, 'left');
  assert.equal(desk.getKeyById('f').down, true);
  cat.setTailKeyConfig('off', []);
  pending.shift()();
  assert.equal(desk.getKeyById('f').down, false);
});
