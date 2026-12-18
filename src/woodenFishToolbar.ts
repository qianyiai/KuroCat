/**
 * 木鱼工具栏的停靠位置。
 *
 * 桌面端只有鼠标落在「猫 / 尾巴 / 桌面」轮廓区域内时窗口才接收点击，其余区域点击会穿透到桌面。
 * 工具栏原先固定在窗口最底部，落在轮廓之外，所以「退出」点不到；这里把它停靠在猫脚下，
 * 并限制在轮廓的可点击范围内（桌面端按窗口的相对坐标判定：纵向 65%~94%，横向 6%~95%）。
 */

export interface WoodenFishDockBand {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const dockKeys = new WeakMap<HTMLElement, string>();

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 把工具栏放到 (anchorX, anchorY) 附近，并夹到可点击范围内。坐标为相对 .pet-stage 的 CSS 像素。 */
export function dockWoodenFishToolbar(
  el: HTMLElement,
  band: WoodenFishDockBand,
  anchorX: number,
  anchorY: number,
): void {
  const inner = el.firstElementChild as HTMLElement | null;
  const barH = (inner?.offsetHeight || el.offsetHeight || 26) * 1;
  const barW = Math.max(120, inner?.offsetWidth || el.scrollWidth || 200);
  const bandW = Math.max(1, band.right - band.left);
  const scale = clamp((bandW - 10) / barW, 0.52, 1);
  const half = (barW * scale) / 2;
  const minTop = band.top;
  const maxTop = Math.max(minTop, band.bottom - barH * scale);
  const top = Math.round(clamp(anchorY, minTop, maxTop));
  const cx = Math.round(
    half * 2 + 10 <= bandW
      ? clamp(anchorX, band.left + half + 5, band.right - half - 5)
      : (band.left + band.right) / 2,
  );
  const key = `${cx}:${top}:${scale.toFixed(2)}`;
  if (dockKeys.get(el) === key) return;
  dockKeys.set(el, key);
  el.style.top = `${top}px`;
  el.style.bottom = 'auto';
  el.style.left = `${cx}px`;
  el.style.maxWidth = 'none';
  el.style.transformOrigin = 'top center';
  el.style.transform = `translateX(-50%) scale(${scale.toFixed(3)})`;
}

/** 退出场景时还原为样式表里的默认位置，避免影响共用同一元素的钓鱼工具栏。 */
export function resetWoodenFishToolbar(el: HTMLElement): void {
  dockKeys.delete(el);
  el.style.top = '';
  el.style.bottom = '';
  el.style.left = '';
  el.style.maxWidth = '';
  el.style.transformOrigin = '';
  el.style.transform = '';
}
