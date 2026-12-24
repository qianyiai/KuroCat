import { drawFarmFeedback, rounded, type FarmRect } from './farmArt';
import { getFarmImage } from './farmSprites';

export type YardPoint = { x: number; y: number };
export type YardVisitor = YardPoint & { id: number; kind: 'butterfly' | 'firefly' };
export type YardSpot = { kind: 'tree' | 'greenhouse'; label: string; area: FarmRect };
export type YardEffect = YardPoint & {
  kind: 'tree' | 'greenhouse' | 'ground' | 'visitor' | 'brush';
  at: number;
  area?: FarmRect;
  toward?: YardPoint;
  text?: string;
  direction?: number;
  rain?: boolean;
};

// Use the same rectangle for the sprite and its hit area, independent of meadow cropping.
export function yardSpots(width: number, field: FarmRect): YardSpot[] {
  function project(center: number, aspect: number, height: number, lift = 0): FarmRect {
    const h = field.y * height;
    const w = h * aspect;
    return { x: width * center - w / 2, y: field.y - 16 - lift - h, w, h };
  }
  return [
    { kind: 'tree', label: '摇一摇果树', area: project(.134, 296 / 300, .78, 2) },
    { kind: 'greenhouse', label: '点亮温室', area: project(.866, 286 / 232, .65, 3) },
  ];
}

export function yardVisitors(width: number, field: FarmRect, now: number, night: boolean, rain: boolean): YardVisitor[] {
  const count = night ? 4 : rain ? 1 : 2;
  return Array.from({ length: count }, (_, id) => {
    const t = now / 1000;
    const phase = t * (0.48 + id * 0.061) + id * 2.8;
    return {
      id, kind: night ? 'firefly' : 'butterfly',
      x: width * ((id + 0.85) / (count + 0.7)) + Math.sin(phase) * width * (night ? 0.07 : 0.13),
      y: field.y * (0.57 + (id % 2) * 0.16) + 11 * Math.sin(phase * 2.2 + id),
    };
  });
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rotation = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rotation, 0, 2 * Math.PI);
}

function petal(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, tilt = 0): void {
  ellipse(ctx, x, y, size, size * 0.62, tilt);
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawYardLandmarks(ctx: CanvasRenderingContext2D, spots: readonly YardSpot[], now: number,
  motion: boolean, effects: readonly YardEffect[]): void {
  for (const { kind, area: { x, y, w, h } } of spots) {
    const image = getFarmImage(kind === 'tree' ? 'prop:fruit-tree' : 'prop:greenhouse');
    const footX = x + w / 2, footY = y + h;
    ellipse(ctx, footX + w * .055, footY - 2, w * .37, h * .074, -.035);
    ctx.fillStyle = 'rgba(74,98,46,.22)';
    ctx.fill();
    if (image) {
      let shake: YardEffect | undefined;
      if (kind === 'tree' && motion) {
        for (let i = effects.length - 1; i >= 0; i--) {
          if (effects[i].kind !== 'tree') continue;
          shake = effects[i];
          break;
        }
      }
      const u = shake ? Math.max(0, (now - shake.at) / 520) : 1;
      ctx.save();
      ctx.translate(footX, footY);
      ctx.rotate(Math.sin(u * 20) * Math.max(0, 1 - u) * .065);
      ctx.drawImage(image, -w / 2, -h, w, h);
      ctx.restore();
    } else if (kind === 'tree') {
      ctx.fillStyle = '#9b6945';
      ctx.fillRect(footX - w * .08, y + h * .47, w * .16, h * .5);
      petal(ctx, footX, y + h * .46, w * .41, '#bd7b36');
      petal(ctx, footX - w * .04, y + h * .34, w * .39, '#e9ac42');
      petal(ctx, footX, y + h * .21, w * .27, '#f2c65a');
    } else {
      ctx.save();
      rounded(ctx, x + w * .11, y + h * .08, w * .78, h * .9, h * .24);
      ctx.fillStyle = '#c6dbc1';
      ctx.strokeStyle = '#a8784e';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a8784e';
      ctx.fillRect(x + w * .47, y + h * .1, w * .06, h * .86);
      ctx.fillRect(x + w * .12, y + h * .48, w * .76, 2);
      ctx.restore();
    }
  }
}

export function drawYardVisitor(ctx: CanvasRenderingContext2D, visitor: YardVisitor, now: number, scale = 1): void {
  ctx.save();
  ctx.translate(visitor.x, visitor.y);
  ctx.scale(scale, scale);
  if (visitor.kind === 'firefly') {
    const blink = 0.62 + 0.32 * Math.sin(now / 460 + visitor.id * 2);
    ctx.globalAlpha *= blink;
    petal(ctx, 0, 0, 6.5, 'rgba(254,222,139,.35)');
    petal(ctx, 0, 0, 2.3, '#fff6bc');
  } else {
    const wing = 1.6 + 4.1 * Math.abs(Math.sin(now / 79 + visitor.id));
    petal(ctx, -wing * 0.75, -1.5, wing, visitor.id % 2 ? '#f5e0aa' : '#ebb3af', -0.58);
    petal(ctx, wing * 0.75, -1.5, wing, visitor.id % 2 ? '#f1d79c' : '#f8d2b9', 0.58);
    petal(ctx, 0, -0.5, 1.3, '#69533b', Math.PI / 2);
  }
  ctx.restore();
}

export function drawYardFocus(ctx: CanvasRenderingContext2D, area: FarmRect): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,241,184,.79)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 4]);
  rounded(ctx, area.x + 0.5, area.y + 0.5, Math.max(1, area.w - 1), Math.max(1, area.h - 1), 10);
  ctx.stroke();
  ctx.restore();
}

function ripple(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, radius: number, opacity: number): void {
  if (t < 0 || t >= 1) return;
  ctx.globalAlpha = (1 - t) * opacity;
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = '#daeee4';
  ellipse(ctx, x, y, 2 + t * radius, 0.8 + t * radius * 0.36);
  ctx.stroke();
}

export function drawFarmRain(ctx: CanvasRenderingContext2D, width: number, height: number, field: FarmRect,
  soil: readonly FarmRect[], now: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#bde0d9';
  for (let i = 0; i < 88; i++) {
    const speed = 0.13 + (i * 83 % 160) * 0.0014;
    const y = ((now * speed + i * 57.23) % (height + 40)) - 18;
    const x = ((i * 137.51 + y * 0.12 + width) % width);
    if (x > field.x - 5 && x < field.x + field.w + 5 && y > field.y - 15 && y < field.y + field.h + 12) continue;
    const length = 2.5 + (i * 17 % 9) * 0.72;
    ctx.globalAlpha = 0.10 + (i * 37 % 13) * 0.014;
    ctx.lineWidth = i % 4 === 0 ? 1 : 0.65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length * 0.27, y + length);
    ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    const interval = 930 + (i * 173 % 650);
    const phase = (now + i * 193) / interval;
    const seed = i * 31 + Math.floor(phase) * 113;
    const progress = (phase % 1) * 2.15;
    const cell = soil.length && i % 3 === 0 ? soil[seed % soil.length] : undefined;
    const x = cell ? cell.x + cell.w * 0.68 : 10 + (seed * 17) % (width - 20);
    const y = cell ? cell.y + cell.h * 0.63
      : i % 2 === 0 ? field.y - 11 : Math.min(height - 7, field.y + field.h + 9 + i % 4 * 5);
    ripple(ctx, x, y, progress, cell ? 7 : 10, cell ? 0.29 : 0.48);
  }
  ctx.restore();
}

export function drawYardEffect(ctx: CanvasRenderingContext2D, effect: YardEffect, now: number, motion: boolean): void {
  const { x, y, kind, area } = effect;
  const progress = Math.min(1, Math.max(0, (now - effect.at) / 1250));
  const t = motion ? progress : Math.max(0.19, progress);
  ctx.save();
  if (kind === 'greenhouse' && area) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, Math.max(18, area.h * 0.85));
    light.addColorStop(0, 'rgba(255,215,131,.72)');
    light.addColorStop(1, 'rgba(255,215,131,0)');
    ctx.globalAlpha = Math.sin(t * Math.PI) * 0.92;
    ctx.fillStyle = light;
    ctx.fillRect(area.x - 8, area.y - 4, area.w + 16, area.h + 12);
  }
  if (kind === 'ground' && (effect.rain || !effect.toward)) {
    ripple(ctx, x, y, t * 1.35, 23, 0.78);
    ripple(ctx, x, y, (t - 0.15) * 1.35, 16, 0.56);
  }
  if (effect.toward && kind !== 'brush' && motion) {
    const flight = Math.min(1, t * 1.7);
    ctx.globalAlpha = 1 - Math.max(0, t - 0.6) * 2;
    drawYardVisitor(ctx, {
      id: 0, kind: 'butterfly', x: x + (effect.toward.x - x) * flight,
      y: y + (effect.toward.y - y) * flight - Math.sin(flight * Math.PI) * 30,
    }, now, 1.12);
  }
  const count = kind === 'brush' ? 2 : kind === 'ground' ? 0 : 5;
  ctx.globalAlpha = (1 - t) * 0.84;
  for (let i = 0; i < count; i++) {
    const angle = i * 2.34 + (effect.direction ?? 0);
    const dx = (Math.cos(angle) * 28 + (effect.direction ?? 0) * 13) * t;
    const dy = Math.sin(angle) * t * 17 + 33 * t * t - 14 * t;
    const color = kind === 'tree' ? (i === 3 ? '#c98459' : '#b3ad72') : effect.rain ? '#bbdbd5' : '#f5daa0';
    petal(ctx, x + dx, y + dy, kind === 'brush' ? 1.75 - t : 3.1 - 1.1 * t, color, angle + t);
  }
  ctx.restore();
  if (effect.text) drawFarmFeedback(ctx, effect.text, x, Math.max(11, y - t * 24), 13, 1 - progress);
}
