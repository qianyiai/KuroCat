/**
 * 上班倒计时（气泡 + 进度条，HTML 浮层版）
 * ---------------------------------------------------------------
 * 08:00 上班 → 17:30 下班。
 * 默认隐藏，**双击小猫**才唤出，约 12 秒后自动收起；再双击一次可立即收起。
 * 只改下面两个常量即可换时间段（单位：分钟，从 0 点算起）。
 */

export const WORK_START_MIN = 8 * 60; // 08:00
export const WORK_END_MIN = 17 * 60 + 30; // 17:30

/** 双击后自动收起的毫秒数 */
const AUTO_HIDE_MS = 12000;

/** 定时提醒每天自动弹出的停留时长（毫秒） */
const AUTO_REMIND_MS = 30000;

/** 午休提醒时间 11:55（只弹气泡，不显示进度条） */
const LUNCH_REMIND_MIN = 11 * 60 + 55;

/** 下班前提醒时间 17:25（气泡 + 进度条） */
const QUIT_REMIND_MIN = 17 * 60 + 25;

/** 午休气泡文案 */
const LUNCH_TEXT = '午休时间 12:00';

export type WorkPhase = 'before' | 'working' | 'done';

export interface WorkBarState {
  /** 0 ~ 1 的完成度 */
  progress: number;
  /** 距下班还剩多少毫秒（已下班为 0） */
  remainingMs: number;
  /** 距上班还有多少毫秒（上班中/下班后为 0） */
  untilStartMs: number;
  phase: WorkPhase;
}

export function getWorkBarState(now: Date = new Date()): WorkBarState {
  const mins =
    now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60 + now.getMilliseconds() / 60000;
  const span = WORK_END_MIN - WORK_START_MIN;

  if (mins < WORK_START_MIN) {
    return {
      progress: 0,
      remainingMs: 0,
      untilStartMs: (WORK_START_MIN - mins) * 60000,
      phase: 'before',
    };
  }
  if (mins >= WORK_END_MIN) {
    return { progress: 1, remainingMs: 0, untilStartMs: 0, phase: 'done' };
  }
  return {
    progress: (mins - WORK_START_MIN) / span,
    remainingMs: (WORK_END_MIN - mins) * 60000,
    untilStartMs: 0,
    phase: 'working',
  };
}

export function isWorkBarEnabled(): boolean {
  try {
    return localStorage.getItem('kuro-workbar') !== 'off';
  } catch {
    return true;
  }
}

export function setWorkBarEnabled(on: boolean): void {
  try {
    localStorage.setItem('kuro-workbar', on ? 'on' : 'off');
  } catch {
    /* localStorage 不可用时忽略 */
  }
}

function formatHM(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h > 0 ? `${h}小时${String(m).padStart(2, '0')}分` : `${m}分`;
}

let timer: number | null = null;
let hideAt = 0; // 0 表示当前隐藏
let mode: 'bar' | 'lunch' = 'bar'; // lunch = 只弹“午休时间”气泡，不显示进度条

function dayKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** 当天是否已经弹过这个提醒（重启也不会重复弹） */
function hasRemindedToday(kind: 'lunch' | 'quit'): boolean {
  try {
    return localStorage.getItem(`kuro-workbar-remind-${kind}`) === dayKey();
  } catch {
    return false;
  }
}

function markRemindedToday(kind: 'lunch' | 'quit'): void {
  try {
    localStorage.setItem(`kuro-workbar-remind-${kind}`, dayKey());
  } catch {
    /* localStorage 不可用时忽略 */
  }
}

/** 每天 11:55 / 17:25 自动弹出对应提醒 */
function maybeAutoRemind(): void {
  if (!isWorkBarEnabled()) return;
  const wrap = document.getElementById('work-bar');
  if (!wrap) return;

  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();

  if (mins === LUNCH_REMIND_MIN && !hasRemindedToday('lunch')) {
    markRemindedToday('lunch');
    showLunchReminder();
    return;
  }
  if (mins === QUIT_REMIND_MIN && !hasRemindedToday('quit')) {
    markRemindedToday('quit');
    showQuitReminder();
  }
}

/** 11:55 午休提醒：只弹气泡，隐藏进度条 */
function showLunchReminder(): void {
  const wrap = document.getElementById('work-bar');
  const bubble = document.getElementById('work-bar-bubble');
  const label = document.getElementById('work-bar-label');
  if (!wrap || !label) return;
  mode = 'lunch';
  if (bubble) bubble.style.left = '';
  label.textContent = LUNCH_TEXT;
  wrap.classList.add('visible', 'lunch');
  hideAt = Date.now() + AUTO_REMIND_MS;
}

/** 17:25 下班提醒：气泡 + 进度条，带一次加载动画 */
function showQuitReminder(): void {
  const wrap = document.getElementById('work-bar');
  if (!wrap) return;
  mode = 'bar';
  wrap.classList.remove('lunch');
  hideAt = Date.now() + AUTO_REMIND_MS;
  wrap.classList.add('visible');
  lastKey = '';
  refreshWorkBar();
  playFillAnimation();
}

/** 双击小猫时调用：显示倒计时气泡 + 进度条（已显示则立即隐藏）。 */
export function pokeWorkBar(): void {
  if (!isWorkBarEnabled()) return;
  const wrap = document.getElementById('work-bar');
  if (!wrap) return;
  if (hideAt > 0 && mode === 'bar') {
    hideAt = 0;
    wrap.classList.remove('visible');
    return;
  }
  mode = 'bar';
  wrap.classList.remove('lunch');
  hideAt = Date.now() + AUTO_HIDE_MS;
  wrap.classList.add('visible');
  refreshWorkBar();
  playFillAnimation();
}

/** 每次唤出都重放一次"加载"效果：绿色从 0 填到当前进度，气泡同步从左滑到顶端 */
function playFillAnimation(): void {
  const fill = document.getElementById('work-bar-fill');
  const bubble = document.getElementById('work-bar-bubble');
  if (!fill) return;
  const p = getWorkBarState().progress;

  fill.style.transition = 'none';
  fill.style.width = '0%';
  if (bubble) {
    bubble.style.transition = 'none';
    layoutBubble(0);
  }
  void fill.offsetWidth; // 强制回流，让 0% 立即生效

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      fill.style.transition = '';
      fill.style.width = `${(p * 100).toFixed(2)}%`;
      if (bubble) {
        bubble.style.transition = '';
        layoutBubble(p);
      }
    });
  });
}

/** 立刻收起 */
export function hideWorkBar(): void {
  hideAt = 0;
  document.getElementById('work-bar')?.classList.remove('visible');
}

let lastKey = '';

function refreshWorkBar(): void {
  const wrap = document.getElementById('work-bar');
  if (!wrap) return;
  const label = document.getElementById('work-bar-label');
  const fill = document.getElementById('work-bar-fill');

  const state = getWorkBarState();
  let text: string;
  if (state.phase === 'before') text = `距上班 ${formatHM(state.untilStartMs)}`;
  else if (state.phase === 'done') text = '今天已下班 ✓';
  else text = `距下班 ${formatHM(state.remainingMs)}`;

  const key = `${state.phase}|${Math.round(state.progress * 1000)}|${text}`;
  if (key !== lastKey) {
    lastKey = key;
    if (fill) fill.style.width = `${(state.progress * 100).toFixed(2)}%`;
    if (label) label.textContent = text;
    wrap.classList.toggle('done', state.phase === 'done');
    wrap.classList.toggle('before', state.phase === 'before');
  }
}

/** 气泡跟着进度条跑：气泡尾巴（气泡中心）始终对准绿色填充的最前端 */
function layoutBubble(progress: number): void {
  const wrap = document.getElementById('work-bar');
  const meta = document.getElementById('work-bar-meta');
  const bubble = document.getElementById('work-bar-bubble');
  if (!wrap || !meta || !bubble) return;
  const trackW = meta.clientWidth;
  const bw = bubble.offsetWidth;
  if (trackW <= 0 || bw <= 0) return;

  // 相对 meta 左边缘的目标位置：让气泡中心落在填充头部。
  // 允许气泡超出 meta（meta 只占窗口 2/3），但仍限制在窗口可视范围内。
  const target = progress * trackW - bw / 2;
  const metaLeft = meta.offsetLeft;
  const wrapW = wrap.clientWidth;
  const minLeft = 4 - metaLeft;
  const maxLeft = wrapW - metaLeft - bw - 4;
  const left = Math.max(minLeft, Math.min(maxLeft, target));
  bubble.style.left = `${left.toFixed(1)}px`;
}

/** 挂到 body 上的浮层，默认隐藏；每次双击唤出。 */
export function initWorkBar(): void {
  if (timer !== null) return;
  let wrap = document.getElementById('work-bar');
  if (!wrap) {
    const el = document.createElement('div');
    el.id = 'work-bar';
    el.className = 'work-bar';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML =
      '<div class="work-bar-meta" id="work-bar-meta">' +
      '<div class="work-bar-bubble" id="work-bar-bubble">' +
      '<span class="work-bar-label" id="work-bar-label"></span></div>' +
      '</div>' +
      '<span class="work-bar-track" id="work-bar-track">' +
      '<span class="work-bar-fill" id="work-bar-fill"></span></span>';
    document.body.appendChild(el);
    wrap = el;
  }

  const tick = (): void => {
    maybeAutoRemind();
    const visible = hideAt > 0 && Date.now() < hideAt && isWorkBarEnabled();
    if (!visible) {
      if (hideAt > 0 && Date.now() >= hideAt) hideAt = 0;
      wrap!.classList.remove('visible', 'lunch');
      mode = 'bar';
      lastKey = '';
      return;
    }
    if (mode === 'lunch') return;
    refreshWorkBar();
    layoutBubble(getWorkBarState().progress);
  };

  tick();
  timer = window.setInterval(tick, 500);
}



