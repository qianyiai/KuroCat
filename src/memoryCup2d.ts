import { getLiquidPalette, type MemoryCupVisualState } from './memoryCupState.ts';

export interface MemoryCup2dAnchor {
  baseX: number;
  baseY: number;
  scale?: number;
}

export interface MemoryCup2dBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
  topAnchorX: number;
  topAnchorY: number;
  baseX: number;
  baseY: number;
}

/**
 * Default 2D logical desk placement for LOGICAL_W=420, LOGICAL_H=440:
 * cleanly in front of (below) the 2D mouse (x~54, y~334, bottom~350) and beside the keyboard left edge (x=81),
 * so the entire 2D mouse is unobstructed (cup top rim y=360) and 100% inside the 420x440 canvas bounds.
 */
export const DEFAULT_MEMORY_CUP_2D_ANCHOR: Readonly<Required<MemoryCup2dAnchor>> = {
  baseX: 52,
  baseY: 400,
  scale: 1,
};

const CUP_TOP_HALF_W = 14.5;
const CUP_BOT_HALF_W = 11;
const CUP_HEIGHT = 40;
const HIT_PAD = 6;
const TIP_MAX_RAD = (74 * Math.PI) / 180;

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function getMemoryCup2dBounds(anchor?: MemoryCup2dAnchor): MemoryCup2dBounds {
  const baseX = anchor?.baseX ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.baseX;
  const baseY = anchor?.baseY ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.baseY;
  const scale = anchor?.scale ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.scale;

  const halfW = (CUP_TOP_HALF_W + HIT_PAD) * scale;
  const height = CUP_HEIGHT * scale;

  return {
    left: baseX - halfW,
    top: baseY - height - HIT_PAD * scale,
    right: baseX + halfW,
    bottom: baseY + HIT_PAD * scale,
    centerX: baseX,
    centerY: baseY - height * 0.5,
    topAnchorX: baseX,
    topAnchorY: baseY - height - 4 * scale,
    baseX,
    baseY,
  };
}

export function hitTestMemoryCup2d(
  lx: number,
  ly: number,
  anchor?: MemoryCup2dAnchor,
): boolean {
  if (!Number.isFinite(lx) || !Number.isFinite(ly)) return false;
  const b = getMemoryCup2dBounds(anchor);
  return lx >= b.left && lx <= b.right && ly >= b.top && ly <= b.bottom;
}

export function drawMemoryCup2d(
  ctx: CanvasRenderingContext2D,
  visualState: MemoryCupVisualState,
  timeSec: number,
  anchor?: MemoryCup2dAnchor,
): void {
  if (!visualState.enabled || !visualState.visible) return;

  const baseX = anchor?.baseX ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.baseX;
  const baseY = anchor?.baseY ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.baseY;
  const scale = anchor?.scale ?? DEFAULT_MEMORY_CUP_2D_ANCHOR.scale;

  const palette = getLiquidPalette(
    visualState.phase === 'spill' || visualState.phase === 'recover'
      ? visualState.targetPercent
      : visualState.displayPercent,
  );
  const p = clamp(visualState.phaseProgress, 0, 1);

  // 5-step animation kinematics
  let tipAngle = 0;
  let slideX = 0;
  let liftY = 0;

  if (visualState.phase === 'windup') {
    tipAngle = Math.sin(timeSec * 30) * 0.04 * p;
  } else if (visualState.phase === 'knock') {
    const easeOut = 1 - Math.pow(1 - p, 3);
    tipAngle = -TIP_MAX_RAD * easeOut;
    slideX = -2 * easeOut;
    liftY = -Math.sin(p * Math.PI) * 3.5;
  } else if (visualState.phase === 'spill') {
    tipAngle = -TIP_MAX_RAD;
    slideX = -(2 + 1 * smoothstep(0, 0.4, p));
  } else if (visualState.phase === 'recover') {
    const ease = smoothstep(0, 1, p);
    tipAngle = -TIP_MAX_RAD * (1 - ease);
    slideX = -3 * (1 - ease);
    liftY = -Math.sin(ease * Math.PI) * 2.5;
  }

  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.scale(scale, scale);

  // 1) Soft grounded desk shadow
  ctx.save();
  ctx.fillStyle = 'rgba(12, 16, 24, 0.24)';
  ctx.beginPath();
  ctx.ellipse(
    slideX + Math.sin(tipAngle) * 14,
    2,
    16 + Math.abs(Math.sin(tipAngle)) * 9,
    5,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();

  // 2) Subtle hover ring / aura
  if (visualState.hovered) {
    ctx.save();
    ctx.strokeStyle = palette.glow;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 1, 22, 7.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3) Expanding spill puddle & splash droplets on desk
  if (visualState.phase === 'spill' || visualState.phase === 'recover') {
    const grow = visualState.phase === 'spill' ? smoothstep(0, 0.55, p) : 1;
    const fade =
      visualState.phase === 'spill'
        ? 1 - smoothstep(0.75, 1, p) * 0.25
        : 1 - smoothstep(0, 0.72, p);

    if (fade > 0.01) {
      ctx.save();
      ctx.globalAlpha = 0.56 * fade;
      ctx.fillStyle = palette.main;
      const rx = 11 + 20 * grow;
      const ry = 3.5 + 5.5 * grow;
      ctx.beginPath();
      ctx.ellipse(slideX - 28, 2, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.42 * fade;
      ctx.fillStyle = palette.highlight;
      ctx.beginPath();
      ctx.ellipse(slideX - 25, 0.5, rx * 0.52, ry * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Arcing splash droplets during spill (bursting left)
    if (visualState.phase === 'spill' && p < 0.88) {
      const dropAlpha = 1 - smoothstep(0.45, 0.88, p);
      ctx.save();
      ctx.fillStyle = palette.highlight;
      const drops: ReadonlyArray<[number, number, number, number]> = [
        [-22, -20, 0.0, 2.4],
        [-30, -16, 0.05, 2.0],
        [-16, -24, 0.09, 1.9],
        [-34, -12, 0.03, 2.2],
        [-24, -18, 0.13, 1.8],
      ];
      for (const [vx, vy, delay, r] of drops) {
        const lt = (p - delay) / 0.68;
        if (lt <= 0 || lt >= 1) continue;
        const dx = slideX - 18 + vx * lt;
        const dy = -11 + vy * lt + 30 * lt * lt;
        ctx.globalAlpha = 0.82 * dropAlpha * (1 - lt * 0.4);
        ctx.beginPath();
        ctx.arc(dx, Math.min(2, dy), r * (1 - lt * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 4) Pivot around bottom-left base corner for realistic tip-over toward left
  ctx.save();
  ctx.translate(-CUP_BOT_HALF_W + slideX, liftY);
  ctx.rotate(tipAngle);
  ctx.translate(CUP_BOT_HALF_W, 0);

  // Hover soft back glow behind glass
  if (visualState.hovered) {
    ctx.save();
    ctx.shadowColor = palette.main;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = palette.glow;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-CUP_TOP_HALF_W, -CUP_HEIGHT);
    ctx.lineTo(-CUP_BOT_HALF_W, 0);
    ctx.quadraticCurveTo(0, 4.5, CUP_BOT_HALF_W, 0);
    ctx.lineTo(CUP_TOP_HALF_W, -CUP_HEIGHT);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Back glass body tint
  ctx.fillStyle = 'rgba(224, 245, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.lineTo(-CUP_BOT_HALF_W, -2);
  ctx.quadraticCurveTo(0, 3.5, CUP_BOT_HALF_W, -2);
  ctx.lineTo(CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Thick glass bottom refraction pad
  ctx.fillStyle = 'rgba(210, 238, 252, 0.42)';
  ctx.beginPath();
  ctx.moveTo(-CUP_BOT_HALF_W - 0.5, -6);
  ctx.lineTo(-CUP_BOT_HALF_W, -2);
  ctx.quadraticCurveTo(0, 3.5, CUP_BOT_HALF_W, -2);
  ctx.lineTo(CUP_BOT_HALF_W + 0.5, -6);
  ctx.quadraticCurveTo(0, -1.5, -CUP_BOT_HALF_W - 0.5, -6);
  ctx.closePath();
  ctx.fill();

  // 5) Clipped inner liquid with animated sine-wave surface + micro-bubbles
  const fillFrac =
    visualState.displayPercent <= 0.5 && visualState.phase === 'spill'
      ? 0
      : 0.05 + (clamp(visualState.displayPercent, 0, 100) / 100) * 0.87;

  if (fillFrac > 0.01) {
    const innerTopY = -CUP_HEIGHT + 3;
    const innerBotY = -5.5;
    const innerH = innerBotY - innerTopY;
    const surfaceY = innerBotY - innerH * fillFrac;
    const wobbleAmp = 0.8 + visualState.wobbleIntensity * 2.4;
    const waveFreq = 3.2 + visualState.wobbleIntensity * 5.0;

    ctx.save();
    // Clip to inner glass cavity
    ctx.beginPath();
    ctx.moveTo(-(CUP_TOP_HALF_W - 2), innerTopY);
    ctx.lineTo(-(CUP_BOT_HALF_W - 1.6), innerBotY);
    ctx.quadraticCurveTo(0, innerBotY + 3.2, CUP_BOT_HALF_W - 1.6, innerBotY);
    ctx.lineTo(CUP_TOP_HALF_W - 2, innerTopY);
    ctx.closePath();
    ctx.clip();

    // Liquid vertical gradient
    const liqGrad = ctx.createLinearGradient(0, surfaceY, 0, innerBotY);
    liqGrad.addColorStop(0, palette.highlight);
    liqGrad.addColorStop(0.28, palette.main);
    liqGrad.addColorStop(1, palette.deep);
    ctx.fillStyle = liqGrad;
    ctx.globalAlpha = 0.84;

    ctx.beginPath();
    ctx.moveTo(-CUP_TOP_HALF_W - 2, innerBotY + 6);
    for (let x = -CUP_TOP_HALF_W - 2; x <= CUP_TOP_HALF_W + 2; x += 4) {
      const wave = Math.sin(x * 0.22 + timeSec * waveFreq) * wobbleAmp;
      ctx.lineTo(x, surfaceY + wave);
    }
    ctx.lineTo(CUP_TOP_HALF_W + 2, innerBotY + 6);
    ctx.closePath();
    ctx.fill();

    // Bright liquid surface meniscus line
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let x = -CUP_TOP_HALF_W; x <= CUP_TOP_HALF_W; x += 4) {
      const wave = Math.sin(x * 0.22 + timeSec * waveFreq) * wobbleAmp;
      if (x === -CUP_TOP_HALF_W) ctx.moveTo(x, surfaceY + wave);
      else ctx.lineTo(x, surfaceY + wave);
    }
    ctx.stroke();

    // Rising micro-bubbles when pressure === 'high' (>80%)
    if (visualState.bubbleRate > 0.01 && innerBotY - surfaceY > 8) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      const span = innerBotY - surfaceY - 3;
      for (let i = 0; i < 6; i++) {
        const speed = 0.45 + (i % 3) * 0.18;
        const prog = (timeSec * speed * (0.7 + visualState.bubbleRate * 0.7) + i * 0.19) % 1;
        const bx = -10 + (i * 4.1) + Math.sin(timeSec * 4 + i * 1.7) * 1.5;
        const by = innerBotY - 2 - prog * span;
        const br = (1.1 + (i % 3) * 0.45) * Math.sin(prog * Math.PI);
        if (br > 0.2) {
          ctx.globalAlpha = 0.75 * visualState.bubbleRate;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  // 6) Front glass specular highlight streak
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-CUP_TOP_HALF_W + 5.5, -CUP_HEIGHT + 7);
  ctx.lineTo(-CUP_BOT_HALF_W + 4.5, -9);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(CUP_TOP_HALF_W - 4.5, -CUP_HEIGHT + 9);
  ctx.lineTo(CUP_BOT_HALF_W - 4.0, -10);
  ctx.stroke();
  ctx.restore();

  // 7) Crisp dual-contrast glass tumbler outline & elliptical rim (readable on both light & dark wallpapers)
  ctx.strokeStyle = 'rgba(56, 92, 118, 0.48)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.lineTo(-CUP_BOT_HALF_W, -2);
  ctx.quadraticCurveTo(0, 3.5, CUP_BOT_HALF_W, -2);
  ctx.lineTo(CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.stroke();

  ctx.strokeStyle = visualState.hovered ? 'rgba(245, 253, 255, 0.98)' : 'rgba(224, 244, 255, 0.92)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.lineTo(-CUP_BOT_HALF_W, -2);
  ctx.quadraticCurveTo(0, 3.5, CUP_BOT_HALF_W, -2);
  ctx.lineTo(CUP_TOP_HALF_W, -CUP_HEIGHT);
  ctx.stroke();

  // Top elliptical glass rim
  ctx.fillStyle = 'rgba(235, 249, 255, 0.22)';
  ctx.strokeStyle = 'rgba(56, 92, 118, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, -CUP_HEIGHT, CUP_TOP_HALF_W, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 252, 255, 0.95)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, -CUP_HEIGHT, CUP_TOP_HALF_W, 4.2, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}
