/**
 * 确认气泡（小猫头上的两个选项气泡）
 * ---------------------------------------------------------------
 * 豆包（或任何本地 AI）POST http://127.0.0.1:27420/ask
 *   {"question":"要不要继续？","options":["继续","取消"],"timeoutMs":90000}
 * 后端 emit `kuro-ask` → 这里在小猫头顶弹出问题 + 两个可点击气泡，
 * 用户点一个 → invoke('answer_ask') → 等待中的 HTTP 请求立即拿到 {index, answer}。
 */

import { invoke } from '@tauri-apps/api/core';

export interface AskPayload {
  id: number;
  question: string;
  options: string[];
  timeoutMs?: number;
}

let root: HTMLDivElement | null = null;
let hideTimer: number | null = null;
let activeId: number | null = null;
/** 是否已经请求后端把窗口顶部区域设为可点击（复用更新提示 banner 的命中区）。 */
let bannerHitOwned = false;

/**
 * 宠物窗口平时只在小猫剪影上接受鼠标，窗口顶部是穿透的。
 * 复用 `set_update_banner_open` 让顶部条变成可点击，气泡才能被真正点中。
 */
function claimBannerHit(): void {
  if (bannerHitOwned) return;
  bannerHitOwned = true;
  void invoke('set_update_banner_open', { open: true }).catch(() => {
    bannerHitOwned = false;
  });
}

function releaseBannerHit(): void {
  if (!bannerHitOwned) return;
  bannerHitOwned = false;
  void invoke('set_update_banner_open', { open: false }).catch(() => {});
}

function ensureRoot(): HTMLDivElement {
  if (root && root.isConnected) return root;
  const el = document.createElement('div');
  el.id = 'ask-pop';
  el.className = 'ask-pop';
  document.body.appendChild(el);
  root = el;
  return el;
}

function clearTimer(): void {
  if (hideTimer !== null) {
    window.clearTimeout(hideTimer);
    hideTimer = null;
  }
}

export function hideAsk(): void {
  clearTimer();
  activeId = null;
  document.body.classList.remove('ask-open');
  releaseBannerHit();
  const el = root;
  if (!el) return;
  el.classList.remove('visible');
  const tid = window.setTimeout(() => {
    if (!el.classList.contains('visible')) el.replaceChildren();
  }, 220);
  void tid;
}

function choose(id: number, index: number): void {
  void invoke('answer_ask', { askId: id, index }).catch(() => {});
  hideAsk();
}

export function showAsk(payload: AskPayload): void {
  if (!payload || !Array.isArray(payload.options) || payload.options.length < 2) return;
  const el = ensureRoot();
  clearTimer();
  activeId = payload.id;

  el.replaceChildren();

  const question = document.createElement('div');
  question.className = 'ask-question';
  question.textContent = payload.question || '需要你确认';

  const row = document.createElement('div');
  row.className = 'ask-row';
  payload.options.slice(0, 2).forEach((label, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = i === 0 ? 'ask-option primary' : 'ask-option';
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (activeId !== payload.id) return;
      choose(payload.id, i);
    });
    // 阻止事件冒泡到宠物画布（避免触发摸猫/双击等互动）
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    row.appendChild(btn);
  });

  el.appendChild(question);
  el.appendChild(row);
  void el.offsetWidth;
  el.classList.add('visible');
  // 宠物自身的 AI 状态气泡也在顶部，会盖住选项：提问期间先让位
  document.body.classList.add('ask-open');
  claimBannerHit();

  const ttl = (payload.timeoutMs ?? 90000) + 1200;
  hideTimer = window.setTimeout(() => hideAsk(), ttl);
}

/** 在 bootstrap 里调用一次：让容器提前就位，事件到达时能立即显示。 */
export function initAskBubble(): void {
  ensureRoot();
}