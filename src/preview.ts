/**
 * preview.ts — 纯净开发预览入口：只有猫 + 键盘农场，无营销页面元素。
 * - 真实键盘输入驱动打字/耕种
 * - 点击猫的键盘或右下角按钮 → 放大农场
 */

import { KuroCatEngine } from './catEngine';
import { FarmPanel } from './farmPanel';
import { FarmZoomView } from './farmZoom';
import { FarmSocialSession, LOCAL_TEST_FRIEND_CODE, LocalMockSocialProvider } from './farmSocial';
import { keyboardEventToVk } from '../website/src/webKeyMap';
import { getKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';

const canvas = document.getElementById('kurocat-canvas') as HTMLCanvasElement;
const viewport = document.getElementById('canvas-viewport') as HTMLDivElement;

const engine = new KuroCatEngine(canvas, { embedded: true });

const layoutId: KeyboardLayoutId = new URLSearchParams(location.search).get('layout') === '108' ? '108' : '65';
engine.setKeyboardConfig(layoutId, 'cat');
engine.start();
engine.resize();

const farm = engine.getFarm();
const social = new FarmSocialSession(new LocalMockSocialProvider({ catBreed: () => engine.catBreed }), farm);
const panel = new FarmPanel(farm, {
  social,
  testFriendCode: LOCAL_TEST_FRIEND_CODE,
  visitFarm: (snapshot) => zoom.visitFriend(snapshot),
  openFarm: () => zoom.open(),
  onToggle: (open) => { if (!open) zoom.refreshPlan(); },
});
const zoom = new FarmZoomView(farm, () => getKeyboardLayout(layoutId), {
  social,
  openShop: () => panel.open(),
  onToggle: (open) => {
    engine.farmZoomOpen = open;
    if (!open) panel.close();
  },
});

new ResizeObserver(() => engine.resize()).observe(viewport);

// ---- keyboard: real typing waters the farm ----
window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement | null;
  const tag = target?.tagName;
  if (e.defaultPrevented || e.isComposing || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
  if ((tag === 'BUTTON' || tag === 'SUMMARY') && (e.key === 'Enter' || e.key === ' ')) return;
  const vk = keyboardEventToVk(e);
  if (vk !== null) engine.onKeyDown(vk, e.repeat, !panel.isOpen() && !zoom.isVisiting() && !(zoom.isOpen() && e.key === 'Escape'));
});
window.addEventListener('keyup', (e) => {
  const vk = keyboardEventToVk(e);
  if (vk !== null) engine.onKeyUp(vk);
});

// ---- mouse: petting + click the keyboard to open the farm zoom ----
viewport.addEventListener('pointermove', (e) => {
  const rect = viewport.getBoundingClientRect();
  engine.onGlobalMouseMove((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  engine.onCanvasCursor(e.clientX, e.clientY);
});
viewport.addEventListener('pointerleave', () => engine.onWindowCursor(0.5, 0.5, false));
viewport.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && engine.hitTestKeyboard(e.clientX, e.clientY)) {
    zoom.toggle();
    return;
  }
  engine.onMouseDown(e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left', !zoom.isOpen() && !panel.isOpen());
});
window.addEventListener('pointerup', (e) => {
  engine.onMouseUp(e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left');
});
