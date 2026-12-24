import { BOUQUET, CROP_BY_ID, SOIL_BY_ID, SOILS, type CropDef, type HarvestQuality, type WarehouseTier } from './farmCatalog';
import { plotStage, type FarmGame, type HarvestEffect, type PlotState } from './farm';
import { getFarmImage } from './farmSprites';

export type FarmRect = { x: number; y: number; w: number; h: number };
const ink = '#624e3b';
const cream = '#f6efe2';

// A field sprite can include transparent planting margins. In the physical
// crate its visible foot and silhouette should reach the collider instead.
const crateSilhouettes = new WeakMap<HTMLImageElement, FarmRect>();
function crateSilhouette(image: HTMLImageElement): FarmRect {
  const cached = crateSilhouettes.get(image);
  if (cached) return cached;
  const w = image.naturalWidth, h = image.naturalHeight;
  let bounds = { x: 0, y: 0, w, h };
  const sample = document.createElement('canvas');
  sample.width = sample.height = 64;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.drawImage(image, 0, 0, 64, 64);
    try {
      const pixels = ctx.getImageData(0, 0, 64, 64).data;
      let left = 64, right = -1, top = 64, bottom = -1;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        if (pixels[(y * 64 + x) * 4 + 3] < 16) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      if (right >= left) bounds = { x: left*w/64, y: top*h/64, w: (right-left+1)*w/64, h: (bottom-top+1)*h/64 };
    } catch { /* External registered art may allow drawing only. Use its full frame. */ }
  }
  crateSilhouettes.set(image, bounds);
  return bounds;
}

function drawFittedCrop(ctx: CanvasRenderingContext2D, image: HTMLImageElement, size: number, bottom: number): void {
  const scale = size / Math.max(image.naturalWidth, image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  ctx.drawImage(image, -width / 2, bottom - height, width, height);
}

const matureSize: Readonly<Record<string, number>> = {
  carrot: 55, tomato: 58, mushroom: 54, lettuce: 53, strawberry: 55,
  pea: 61, blueberry: 54, eggplant: 59, corn: 62, pumpkin: 59,
  grape: 61, pineapple: 61, firefly: 56, starmelon: 56, sunflower: 62,
  moonbell: 59, daisy: 57, tulip: 62, lavender: 62, hydrangea: 57,
  waterlily: 56, sakura: 59, 'glow-lily': 61, 'star-rose': 58,
};

// Draw a centered crop for the crate and thumbnails. Transparent tier sprites take priority over the vector.
export function drawCropSprite(ctx: CanvasRenderingContext2D, cropId: string, tier: WarehouseTier, size: number,
  quality: HarvestQuality = 'normal', fitToCrate = false): void {
  const crop = CROP_BY_ID.get(cropId);
  if (!crop || !Number.isFinite(size) || size <= 0) return;
  const image = getFarmImage(`crop:${cropId}:tier-${tier}-${quality}`) ?? getFarmImage(`crop:${cropId}:tier-${tier}`)
    ?? getFarmImage(`crop:${cropId}:tier-1`) ?? getFarmImage(`crop:${cropId}:ripe`);
  if (image) {
    if (fitToCrate) {
      const { x, y, w, h } = crateSilhouette(image);
      const scale = size / Math.max(w,h);
      ctx.drawImage(image, x,y,w,h, -w*scale/2,size/2-h*scale,w*scale,h*scale);
    } else drawFittedCrop(ctx, image, size, size / 2);
    return;
  }
  ctx.save();
  ctx.translate(0, size * 0.38);
  ctx.scale(size / 60, size / 60);
  drawCropArt(ctx, crop, true, false, quality === 'shiny');
  ctx.restore();
}

export function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.max(0.1, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, rotation = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, w), Math.max(0.1, h), rotation, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function curve(ctx: CanvasRenderingContext2D, x: number, y: number, cx: number, cy: number, tx: number, ty: number, color: string, width: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cx, cy, tx, ty);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, angle: number, color: string, detailed: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(w * 0.46, -h * 0.55, w, 0);
  ctx.quadraticCurveTo(w * 0.44, h * 0.76, 0, 0);
  ctx.fillStyle = color;
  ctx.fill();
  if (detailed) {
    ctx.strokeStyle = 'rgba(65,85,50,.68)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    curve(ctx, 1, 0, w * 0.45, 1, w * 0.8, 0, 'rgba(247,244,215,.48)', 0.9);
  }
  ctx.restore();
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.quadraticCurveTo(x + size * 0.24, y, x + size, y);
  ctx.quadraticCurveTo(x, y + size * 0.24, x, y + size);
  ctx.quadraticCurveTo(x - size * 0.24, y, x - size, y);
  ctx.quadraticCurveTo(x, y - size * 0.24, x, y - size);
  ctx.fillStyle = color;
  ctx.fill();
}

function drop(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.bezierCurveTo(x + size * 1.4, y + size * 0.55, x + size * 0.9, y + size, x, y + size);
  ctx.bezierCurveTo(x - size * 0.9, y + size, x - size * 1.4, y + size * 0.55, x, y - size);
  ctx.fillStyle = '#a6ced0';
  ctx.fill();
}

function fruit(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, detail: boolean, angle = 0): void {
  if (detail) oval(ctx, x + 0.35, y + 0.75, w + 0.7, h + 0.8, ink, angle);
  oval(ctx, x, y, w, h, color, angle);
  if (detail) oval(ctx, x - w * 0.31, y - h * 0.41, w * 0.33, h * 0.15, 'rgba(255,248,229,.57)', angle - 0.22);
}

function drawYoung(ctx: CanvasRenderingContext2D, crop: CropDef, growing: boolean, detail: boolean, age: number): void {
  const size = growing ? 1 : 0.68;
  const leafy = crop.id !== 'mushroom' && crop.id !== 'firefly';
  const amount = Math.min(1, Math.max(0, age / 240));
  ctx.scale(size * (0.7 + amount * 0.3), size * (0.45 + amount * 0.55));
  if (!leafy) {
    oval(ctx, 0, -8, growing ? 4.7 : 6, growing ? 9 : 3, crop.leaf);
    if (growing) oval(ctx, 0, -16, 8, 5, crop.color);
    if (detail) oval(ctx, -3, -2, 8, 1.5, 'rgba(252,239,218,.55)');
    return;
  }
  const tall = growing && ['sunflower', 'corn', 'moonbell', 'pineapple'].includes(crop.id);
  const vine = growing && ['pea', 'grape', 'starmelon', 'pumpkin'].includes(crop.id);
  const height = tall ? 30 : vine ? 19 : 24;
  const tip = vine ? 8 : 0;
  curve(ctx, 0, 0, -3, -height * 0.53, tip, -height, crop.leaf, 3.4);
  leaf(ctx, 0, -height * 0.48, 16, 10, -2.52, crop.leaf, detail);
  leaf(ctx, 0, -height * 0.65, 17, 12, -0.59, '#acc38a', detail);
  if (!growing) return;
  if (crop.id === 'carrot') {
    for (const angle of [-2.35, -1.53, -0.83]) leaf(ctx, 0, -height + 3, 15, 6, angle, crop.leaf, detail);
    return;
  }
  if (crop.id === 'lettuce') {
    for (const [x, y, a] of [[-9, -9, -0.45], [8, -10, 0.45], [0, -16, 0]]) {
      oval(ctx, x, y, 8, 9, '#aec18a', a);
    }
    return;
  }
  leaf(ctx, tip, -height + 2, 13, 9, -2.17, '#c2ce91', detail);
  if (vine) curve(ctx, 0, -4, 12, 1, 19, -11, crop.leaf, 2.5);
  if ((crop.id === 'pea' || crop.id === 'grape') && detail) {
    curve(ctx, 11, 0, 14, -18, 14, -35, '#a18a70', 2.2);
    curve(ctx, 8, -26, 14, -27, 17, -24, crop.leaf, 2.2);
  } else if (crop.id === 'starmelon') {
    leaf(ctx, 5, -16, 19, 14, -0.4, crop.leaf, detail);
  } else if (crop.id === 'corn' || crop.id === 'pineapple') {
    leaf(ctx, 0, -3, 33, 8, -1.65, crop.leaf, detail);
    leaf(ctx, 0, -4, 23, 10, -1.04, '#b7c489', detail);
  } else if (crop.id === 'moonbell') {
    curve(ctx, 0, -16, -3, -35, 10, -32, crop.leaf, 2.6);
    oval(ctx, 10, -30, 3.3, 4.5, '#d8d7bd');
  } else if (crop.id === 'sunflower') {
    oval(ctx, tip, -height - 3, 6.5, 6, '#bdc88b');
  } else if (crop.id === 'blueberry') {
    curve(ctx, 0, -10, 9, -16, 13, -24, crop.leaf, 2.2);
    oval(ctx, 9, -16, 3.6, 3.4, '#a7b48a');
    oval(ctx, -7, -13, 3.6, 3.4, '#a7b48a');
  } else if (crop.id === 'strawberry' || crop.id === 'eggplant') {
    const blossom = crop.id === 'strawberry' ? '#f8ead5' : '#c7a8c9';
    for (const [x, y] of [[-8, -16], [-4, -14], [-7, -11], [-11, -13]]) oval(ctx, x, y, 3.2, 2.8, blossom);
    oval(ctx, -7.5, -13.5, 1.7, 1.6, '#dec28b');
  } else if (crop.id === 'tomato') {
    oval(ctx, -7, -13, 5, 5, '#b8c587');
  }
}

export function drawCropArt(ctx: CanvasRenderingContext2D, crop: CropDef, detailed: boolean, wilted = false, shiny = false): void {
  const c = wilted ? '#aa9684' : shiny ? '#b4b7fa' : crop.color;
  const g = wilted ? '#9b9478' : crop.leaf;
  const pale = wilted ? '#c4ae91' : '#c7d296';
  const branch = wilted ? '#827569' : '#83705d';
  const fruitShape = (x: number, y: number, w: number, h: number, angle = 0) => fruit(ctx, x, y, w, h, c, detailed, angle);
  switch (crop.id) {
    case 'carrot': {
      ctx.beginPath();
      ctx.moveTo(-14, -16);
      ctx.bezierCurveTo(-14, -26, 13, -26, 14, -16);
      ctx.quadraticCurveTo(12, -3, 2, 0);
      ctx.quadraticCurveTo(-7, -3, -14, -16);
      ctx.fillStyle = c;
      ctx.fill();
      if (detailed) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 0.9;
        ctx.stroke();
        curve(ctx, -9, -15, -5, -14, -2, -15, '#f6cb98', 1.6);
        curve(ctx, 9, -10, 5, -9, 2, -10, '#c37e4d', 1.4);
      }
      leaf(ctx, 0, -22, 17, 9, wilted ? 2.6 : -2.3, g, detailed);
      leaf(ctx, 0, -22, 21, 9, wilted ? 0.45 : -1.45, pale, detailed);
      leaf(ctx, 0, -22, 17, 9, wilted ? 0.8 : -0.55, g, detailed);
      break;
    }
    case 'tomato':
      fruitShape(0, -17, 19, 16);
      for (const angle of [-2.8, -2, -1.1, -0.3]) leaf(ctx, 0, -30, 12, 6, angle, g, detailed);
      if (wilted) curve(ctx, -11, -14, 0, -11, 9, -14, '#8b7267', 1.5);
      break;
    case 'mushroom':
    case 'firefly': {
      const glow = crop.id === 'firefly';
      oval(ctx, 0, -12, glow ? 6.5 : 8, 12, g);
      if (glow && !wilted && detailed) oval(ctx, 0, -26, 25, 18, 'rgba(174,222,190,.27)');
      ctx.beginPath();
      ctx.moveTo(-20, -21);
      ctx.bezierCurveTo(-22, -30, -13, -42, 0, -42);
      ctx.bezierCurveTo(13, -42, 22, -30, 20, -21);
      ctx.quadraticCurveTo(0, wilted ? -26 : -12, -20, -21);
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill();
      if (detailed) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      oval(ctx, -8, -31, 4.5, 3, '#f5e9d5');
      if (detailed) {
        oval(ctx, 5, -35, 3.5, 2.7, '#f5e9d5');
        oval(ctx, 12, -26, 3.4, 2.2, '#f5e9d5');
      }
      if (glow && !wilted) diamond(ctx, 17, -32, 3.3, '#f5f2d1');
      break;
    }
    case 'lettuce':
      for (const [x, y, w, h, angle] of [[-10, -11, 11, 12, -0.6], [10, -11, 11, 12, 0.6], [-7, -22, 11, 14, -0.5], [8, -22, 11, 14, 0.5]]) {
        fruit(ctx, x, y, w, h, g, detailed, angle);
      }
      fruitShape(0, -16, 13, 16);
      if (detailed) {
        curve(ctx, 0, -5, -2, -16, 2, -27, pale, 1.9);
        curve(ctx, 0, -12, 4, -17, 8, -19, pale, 1.4);
      }
      break;
    case 'strawberry':
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.bezierCurveTo(-7, -3, -26, -22, -12, -33);
      ctx.quadraticCurveTo(-7, -37, 0, -33);
      ctx.quadraticCurveTo(7, -37, 12, -33);
      ctx.bezierCurveTo(26, -22, 7, -3, 0, -2);
      ctx.fillStyle = c;
      ctx.fill();
      for (const angle of [-3, -2, -1, 0]) leaf(ctx, 0, -32, 11, 7, angle, g, detailed);
      if (detailed) {
        for (const [x, y] of [[-9, -24], [1, -25], [9, -22], [-5, -17], [5, -15], [0, -9]]) {
          oval(ctx, x, y, 1.2, 1.9, '#f6d4a0', 0.4);
        }
      }
      break;
    case 'sunflower':
      curve(ctx, 0, 0, -5, -15, 0, -31, g, 4);
      leaf(ctx, -1, -10, 15, 10, wilted ? 2.3 : -2.6, g, detailed);
      leaf(ctx, -1, -13, 14, 8, wilted ? 0.5 : -0.55, pale, detailed);
      ctx.save();
      ctx.translate(wilted ? 6 : 0, wilted ? -24 : -34);
      ctx.scale(1, wilted ? 0.69 : 1);
      for (let i = 0; i < 9; i++) {
        const a = i * Math.PI * 2 / 9;
        oval(ctx, Math.cos(a) * 12, Math.sin(a) * 12, 7, 4, c, a);
      }
      fruit(ctx, 0, 0, 9.3, 8.8, '#9c7658', detailed);
      if (detailed) oval(ctx, -2.3, -2, 1.7, 1.6, '#dfbf90');
      ctx.restore();
      break;
    case 'blueberry':
    case 'grape': {
      const grape = crop.id === 'grape';
      curve(ctx, -7, 0, -4, -19, 8, -37, branch, 3.4);
      leaf(ctx, 2, -30, 15, 11, -2.65, g, detailed);
      leaf(ctx, 3, -29, 16, 11, -0.42, pale, detailed);
      const berries = grape
        ? [[-9, -25], [2, -27], [12, -24], [-5, -17], [6, -17], [1, -9]]
        : detailed ? [[-10, -16], [7, -22], [7, -9]] : [[-8, -15], [8, -16]];
      for (const [x, y] of berries) {
        const radius = grape ? 6.6 : 9.6;
        fruitShape(x, y, radius, wilted ? radius * 0.74 : radius);
        if (!grape && detailed) diamond(ctx, x + 2, y - 4, 2.6, '#586a95');
      }
      break;
    }
    case 'pea':
      curve(ctx, -9, 0, 10, -8, -2, -39, g, 3);
      if (detailed) curve(ctx, 9, 0, 12, -20, 13, -39, branch, 2);
      leaf(ctx, 2, -32, 15, 10, -2.43, g, detailed);
      leaf(ctx, 6, -17, 14, 9, -0.44, pale, detailed);
      fruitShape(-4, wilted ? -16 : -21, 19, wilted ? 5 : 8, wilted ? 0.27 : -0.35);
      if (detailed) for (let i = -1; i <= 1; i++) oval(ctx, -4 + i * 8, -24 - i * 2.8, 2.7, 2.5, pale);
      break;
    case 'eggplant':
      leaf(ctx, -2, -35, 17, 10, -2.9, g, detailed);
      leaf(ctx, 1, -35, 14, 9, -0.36, pale, detailed);
      fruitShape(-4, -15, 12.5, wilted ? 12 : 17, 0.3);
      oval(ctx, -2, -29, 8.6, 4.6, g, 0.25);
      break;
    case 'corn':
      curve(ctx, 0, 0, -1, -27, -2, -43, g, 3.5);
      fruitShape(1, -24, 9, 15, 0.06);
      if (detailed) {
        for (let row = 0; row < 4; row++) {
          for (let col = -1; col <= 1; col++) oval(ctx, 1 + col * 4.4, -34 + row * 5, 1.7, 1.8, '#fae3a3');
        }
      }
      leaf(ctx, -1, -8, 26, 13, wilted ? 2.7 : -1.98, g, detailed);
      leaf(ctx, 1, -9, 23, 12, wilted ? 0.25 : -0.94, pale, detailed);
      break;
    case 'pumpkin':
      fruitShape(-11, -15, 13, 12);
      fruitShape(11, -15, 13, 12);
      fruitShape(0, -15, 13, wilted ? 9 : 15);
      curve(ctx, 0, -29, -1, -37, 5, -37, g, 4);
      leaf(ctx, 2, -27, 14, 8, -0.63, g, detailed);
      break;
    case 'pineapple':
      fruitShape(0, -17, 14.5, 17);
      for (const angle of [-2.37, -1.87, -1.34, -0.8]) leaf(ctx, 0, -30, 19, 8, wilted ? angle * 0.32 : angle, g, detailed);
      if (detailed) for (const [x, y] of [[0, -27], [-7, -21], [7, -21], [0, -16], [-7, -11], [7, -11], [0, -6]]) diamond(ctx, x, y, 3, '#bf955f');
      break;
    case 'moonbell':
      curve(ctx, -11, 0, -14, -48, 12, -39, g, 3.5);
      leaf(ctx, -11, -10, 17, 9, -2.42, g, detailed);
      leaf(ctx, -10, -13, 18, 9, -0.6, pale, detailed);
      for (const [x, y] of [[-4, -24], [8, -31], [18, -25]]) {
        curve(ctx, x - 5, -40, x, -40, x, y, g, 2.1);
        fruitShape(x, y, wilted ? 3.7 : 6.5, 7);
        if (!wilted) oval(ctx, x, y + 4, 6.5, 2.5, '#e9d8ae');
      }
      break;
    case 'starmelon':
      leaf(ctx, 0, -8, 23, 13, -2.9, g, detailed);
      leaf(ctx, 0, -8, 21, 11, -0.26, g, detailed);
      fruitShape(0, -17, 19, 15);
      diamond(ctx, 0, -17, 8, wilted ? '#b29e8c' : '#faedc0');
      if (detailed) {
        diamond(ctx, -10, -21, 3.4, '#f4e0a7');
        diamond(ctx, 10, -13, 3.4, '#f4e0a7');
      }
      break;
    default:
      curve(ctx, 0, 0, -3, -17, 0, -30, g, 3);
      leaf(ctx, 0, -10, 15, 8, -2.5, g, detailed);
      fruitShape(0, -31, 11, 10);
      oval(ctx, 0, -31, 3.2, 3, '#f4d59d');
  }
}

export function drawPlotLife(ctx: CanvasRenderingContext2D, rect: FarmRect, plot: Readonly<PlotState> | undefined,
  effect: Readonly<HarvestEffect> | undefined, now: number, enlarged: boolean, detail: boolean,
  motion: boolean, brush: number, rain: boolean): void {
  const {x,y,w,h}=rect, scale=Math.min(w,h);
  const wet=(now-(plot?.wetAt ?? -Infinity))/(enlarged?720:290);
  const waterActive=wet>=0 && wet<1;
  const soil=SOIL_BY_ID.get(plot?.soil ?? 'basic') ?? SOILS[0];
  if(enlarged && !plot && brush) {
    const tx=x+w*.52, ty=y+h*.57;
    curve(ctx,tx,ty,tx+brush*13,ty-3,tx+2+brush*23,ty-6,'#87955e',1);
  }
  if(enlarged && plot && (rain || waterActive)) {
    const cx=x+w*.5,cy=y+h*.64,r=scale*.48;
    const wash=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
    wash.addColorStop(0,`rgba(68,83,69,${(rain?.13:0)+(waterActive?.22*(1-wet):0)})`);
    wash.addColorStop(1,'rgba(68,83,69,0)');
    const pad = scale * .046;
    rounded(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2 - scale * .095, scale * .18);
    ctx.fillStyle = wash;
    ctx.fill();
  }
  const cx = x + w / 2;
  const cy = y + h * .79;
  const effectAge = effect ? now - effect.at : Infinity;
  if (plot && effectAge >= 450) {
    const stage = plotStage(plot);
    drawPlotCrop(ctx, plot, cx, cy, scale * (enlarged ? 1.035 : 1), now, detail, enlarged, motion, brush);
    if (enlarged && stage === 'ripe' && plot.quality !== 'normal') drawRipeLight(ctx, cx, cy, scale, motion ? now : 0);
    if (enlarged && (stage === 'growing' || stage === 'ripe')) {
      drawCropDew(ctx, cx, cy, scale, motion ? now : 0, rain);
    }
  }
  if (waterActive && enlarged && motion) drawWaterSplash(ctx, cx, cy, scale, wet, soil.id === 'star');
  else if (waterActive && !enlarged) {
    ctx.save();
    ctx.globalAlpha *= 1 - wet;
    drop(ctx, cx, y + scale * (0.24 + wet * 0.41), scale * 0.06);
    ctx.restore();
  }
  if (effect && effectAge >= 0 && effectAge < 950) drawHarvest(ctx, effect, cx, cy, scale, effectAge, enlarged, detail);
}

function drawCropDew(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, now: number, rain: boolean): void {
  const phase = (now * (rain ? 0.00065 : 0.00023) + x * 0.019 + y * 0.006) % 1;
  if (phase > 0.21) return;
  const t = phase / 0.21;
  ctx.save();
  ctx.globalAlpha *= Math.sin(t * Math.PI) * (rain ? 0.75 : 0.56);
  const px = x + size * 0.22;
  if (rain) drop(ctx, px + t * 3, y - size * (0.54 - t * t * 0.43), Math.max(0.9, size * 0.043));
  else diamond(ctx, px, y - size * 0.62, size * (0.025 + 0.045 * t), '#fff0be');
  ctx.restore();
}

function drawRipeLight(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, now: number): void {
  const phase = (now * .00045 + x * .017 + y * .011) % 1;
  if (phase >= .29) return;
  const breath = Math.sin(Math.PI * phase / .29);
  ctx.save();
  ctx.globalAlpha *= .78 * breath;
  diamond(ctx, x + size * .34, y - size * (.58 + .08 * breath), size * (.023 + breath * .034), '#fff2be');
  ctx.restore();
}

function drawWaterSplash(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, progress: number, star: boolean): void {
  ctx.save();
  ctx.lineWidth = Math.max(0.7, size * 0.022);
  ctx.strokeStyle = star ? '#ffdf9c' : '#d5f1e7';
  for (const delay of [0, 0.18]) {
    const t = (progress - delay) / (1 - delay);
    if (t < 0 || t >= 1) continue;
    ctx.globalAlpha = (1 - t) * 0.64;
    ctx.beginPath();
    ctx.ellipse(x, y - size * 0.04, Math.max(0.1, size * (0.09 + t * 0.34)),
      Math.max(0.1, size * (0.022 + t * 0.099)), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = (1 - progress) * 0.93;
  const launch = Math.sin(progress * Math.PI);
  for (let i = 0; i < 4; i++) {
    const offset = i - 1.5;
    const px = x + size * offset * (0.08 + progress * 0.18);
    const py = y - size * (0.1 + launch * (0.31 + (i % 2) * 0.18));
    if (star) diamond(ctx, px, py, size * (0.024 + 0.032 * (1 - progress)), '#fff0b4');
    else oval(ctx, px, py, size * 0.034, size * 0.057, i % 2 ? '#e1f5e9' : '#9fcbd3', offset * 0.35);
  }
  ctx.restore();
}

function drawPlotCrop(ctx: CanvasRenderingContext2D, plot: Readonly<PlotState>, x: number, y: number, size: number,
  now: number, detail: boolean, enlarged: boolean, motion: boolean, brush: number): void {
  const stage = plotStage(plot);
  const time = Math.max(0, now - plot.stageAt);
  const wilt = stage === 'wilted';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  const cropId = plot.crop.id;
  const growth = Math.min(1, plot.water / plot.crop.water);
  const young = stage === 'seed' || stage === 'sprout' || stage === 'growing';
  const planted = young ? undefined : getFarmImage(`crop:${cropId}:planted`);
  const qualityArt = stage === 'ripe' && !planted ? getFarmImage(`crop:${cropId}:tier-1-${plot.quality}`) : undefined;
  const greenStage = stage === 'seed' || stage === 'sprout' ? stage
    : cropId === 'mushroom' || cropId === 'firefly' ? 'fungi'
      : growth < 0.65 ? 'leaf' : plot.crop.category === 'flower' ? 'bud' : 'vine';
  const image = qualityArt ?? (stage === 'wilted' ? getFarmImage(`crop:${cropId}:wilted`) : undefined)
    ?? planted ?? getFarmImage(`crop:${cropId}:${stage}`)
    ?? (young ? getFarmImage(`stage:${greenStage}`) : getFarmImage(`crop:${cropId}:ripe`) ?? getFarmImage(`crop:${cropId}:tier-1`));
  if (stage !== 'seed') {
    const width = stage === 'sprout' ? 7 : stage === 'growing' ? 11 : (matureSize[cropId] ?? 57) * .26;
    if (cropId === 'waterlily' && !young) {
      oval(ctx, 0, -.8, width * 1.21, 4.8, '#577a66');
      oval(ctx, 1, -.4, width * 1.04, 3.3, '#80b59a');
    } else {
      oval(ctx, 0, -.3, width, 3.2, 'rgba(72,43,27,.31)');
    }
  }
  if (enlarged && motion) {
    const phase = now * 0.0018 - x * 0.015 + y * 0.009;
    const wind = wilt ? 0.009 : stage === 'seed' ? 0.018 : stage === 'sprout' ? 0.046 : 0.067;
    const breath = Math.sin(phase * 1.12);
    ctx.rotate(wind * Math.sin(phase) + brush);
    ctx.scale(1 - breath * 0.018, 1 + breath * (stage === 'seed' ? 0.026 : 0.038));
  }
  const age = now - Math.max(plot.wetAt, plot.pressedAt);
  if (enlarged && motion && age >= 0 && age < 570) {
    const squash = 0.24 * Math.exp(-age / 155) * Math.cos(age / 37);
    ctx.scale(1 + squash * 0.74, 1 - squash);
  }
  if (wilt && enlarged) {
    const drop = motion ? Math.min(1, time / 430) : 1;
    ctx.rotate(0.31 * drop);
    ctx.scale(1 + drop * 0.05, 1 - drop * 0.24);
  }
  if (image) {
    const ripeBirth = stage === 'ripe' && motion ? Math.min(1, time / 380) : 1;
    const arrival = 0.83 + ripeBirth * 0.17 + Math.sin(ripeBirth * Math.PI) * 0.12;
    const scale = (plot.quality === 'giant' ? (enlarged ? 1.23 : 1.13) : 1) * arrival;
    if (wilt) {
      if (typeof ctx.filter === 'string') ctx.filter = 'saturate(0.35) sepia(0.16) brightness(0.84)';
      else ctx.globalAlpha *= 0.63;
    } else if (!qualityArt && plot.quality === 'shiny' && typeof ctx.filter === 'string') {
      ctx.filter = 'hue-rotate(58deg) saturate(1.13)';
    }
    const height = stage === 'seed' ? 21 : stage === 'sprout' ? 27 + growth * 14
      : stage === 'growing' ? 36 + growth * 14 : (matureSize[cropId] ?? 57);
    drawFittedCrop(ctx, image, height * scale, 1);
    ctx.restore();
    return;
  }
  if (stage === 'seed') {
    if (enlarged) {
      fruit(ctx, -4.8, -5, 4, 2.8, '#f2dbad', true, 0.52);
      fruit(ctx, 3.4, -7, 4.3, 2.8, '#e6c286', true, -0.55);
    } else oval(ctx, -2, -4, 4, 2.8, '#ecd4ac', -0.55);
  } else {
    if (stage === 'sprout' || stage === 'growing') {
      drawYoung(ctx, plot.crop, stage === 'growing', detail, time);
    } else {
      const duration = wilt ? 300 : 400;
      const t = Math.min(1, time / duration);
      const giant = plot.quality === 'giant' ? (enlarged ? 1.6 : 1.24) : 1;
      const arrival = wilt ? 1 - t * 0.23 : 0.78 + t * 0.22 + Math.sin(t * Math.PI) * 0.14;
      if (wilt && !enlarged) ctx.rotate(0.2 * t);
      ctx.scale(giant * (wilt ? 0.96 : arrival), giant * arrival * (plot.quality === 'giant' && !enlarged ? 0.8 : 1));
      drawCropArt(ctx, plot.crop, detail, wilt, plot.quality === 'shiny');
      if (!wilt && plot.crop.difficulty === 'rare' && enlarged) {
        const phase = (now % 1900) / 1900;
        ctx.globalAlpha *= 0.25 + Math.sin(phase * Math.PI) * 0.45;
        diamond(ctx, 22, -29 - phase * 13, 3, cream);
      }
    }
  }
  ctx.restore();
}

const harvestMotion: Record<string, { lift: number; roll: number; particles: number }> = {
  carrot: { lift: 0.7, roll: 0.24, particles: 2 },
  tomato: { lift: 0.46, roll: -0.54, particles: 2 },
  mushroom: { lift: 0.57, roll: 0.02, particles: 2 },
  lettuce: { lift: 0.59, roll: -0.31, particles: 2 },
  strawberry: { lift: 0.53, roll: 0.39, particles: 2 },
  sunflower: { lift: 0.41, roll: -0.71, particles: 3 },
  pea: { lift: 0.44, roll: 0.51, particles: 3 },
  blueberry: { lift: 0.49, roll: -0.23, particles: 3 },
  eggplant: { lift: 0.46, roll: 1.15, particles: 2 },
  corn: { lift: 0.66, roll: -0.42, particles: 2 },
  pumpkin: { lift: 0.29, roll: 1.62, particles: 2 },
  grape: { lift: 0.61, roll: 0.31, particles: 3 },
  pineapple: { lift: 0.55, roll: 0.91, particles: 2 },
  moonbell: { lift: 0.62, roll: -0.28, particles: 3 },
  firefly: { lift: 0.58, roll: 0.14, particles: 5 },
  starmelon: { lift: 0.35, roll: 1.45, particles: 3 },
};
const defaultHarvestMotion = { lift: 0.5, roll: 0.2, particles: 2 };

function drawHarvest(ctx: CanvasRenderingContext2D, effect: HarvestEffect, x: number, y: number, size: number, age: number, enlarged: boolean, detail: boolean): void {
  const { crop } = effect;
  const travel = Math.min(1, age / 450);
  if (travel < 1) {
    const motion = harvestMotion[crop.id] ?? defaultHarvestMotion;
    ctx.save();
    const jump = Math.sin(travel * Math.PI) * size * motion.lift * (enlarged ? 1 : 0.5);
    ctx.translate(x + travel * travel * size * (enlarged ? 0.24 : 0), y - jump);
    ctx.rotate(travel * motion.roll * (enlarged ? 1 : 0.55));
    const giant = effect.quality === 'giant' ? (enlarged ? 1.6 : 1.15) : 1;
    const drawSize = size / 64 * (1 - travel * 0.78) * giant;
    ctx.scale(drawSize, drawSize);
    ctx.globalAlpha *= 1 - travel * 0.6;
    const variant = getFarmImage(`crop:${crop.id}:tier-1-${effect.quality}`);
    const image = variant ?? getFarmImage(`crop:${crop.id}:ripe`) ?? getFarmImage(`crop:${crop.id}:tier-1`);
    if (image && !variant && effect.quality === 'shiny' && typeof ctx.filter === 'string') ctx.filter = 'hue-rotate(58deg) saturate(1.13)';
    if (image) drawFittedCrop(ctx, image, 56, 0);
    else drawCropArt(ctx, crop, detail, false, effect.quality === 'shiny');
    ctx.restore();

    ctx.save();
    ctx.globalAlpha *= 1 - travel;
    const soil = SOIL_BY_ID.get(effect.soil) ?? SOILS[0];
    for (const side of [-1, 1]) {
      oval(ctx, x + side * size * (0.12 + travel * 0.28), y - jump * 0.36, size * 0.048, size * 0.029, soil.accent, side * 0.4);
    }
    const particles = enlarged ? motion.particles : Math.min(2, motion.particles);
    for (let i = 0; i < particles; i++) {
      const px = x + (i - (particles - 1) / 2) * size * (0.1 + travel * 0.14);
      const py = y - jump - size * (0.4 + i % 2 * 0.11);
      if (crop.id === 'pea' || crop.id === 'blueberry') oval(ctx, px, py, size * 0.05, size * 0.047, crop.color);
      else diamond(ctx, px, py, size * 0.052, crop.color);
    }
    if (enlarged && travel > 0.45) {
      const bx = x + size * 0.24;
      const by = y + size * 0.025;
      curve(ctx, bx - size * 0.12, by, bx, by - size * 0.28, bx + size * 0.12, by, '#825d4e', size * 0.034);
      rounded(ctx, bx - size * 0.16, by - size * 0.04, size * 0.32, size * 0.15, size * 0.045);
      ctx.fillStyle = '#c99e73';
      ctx.fill();
    }
    ctx.restore();
  }
  if (!effect.batch) {
    const label = effect.value ? '+' + effect.value : '+1 入库';
    drawFarmFeedback(ctx, label, x, y - size * (0.48 + age / 1800), Math.max(7, size * 0.26), 1 - age / 950);
  }
}

export function drawFarmFeedback(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, size: number, alpha: number): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 ' + size + 'px system-ui, sans-serif';
  ctx.lineWidth = Math.max(1, size * 0.15);
  ctx.strokeStyle = '#685240';
  ctx.strokeText(label, x, y);
  ctx.fillStyle = '#ffe5a5';
  ctx.fillText(label, x, y);
  ctx.restore();
}

export function drawFarmDecoration(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number): void {
  if (!id) return;
  ctx.save();
  ctx.translate(x, y);
  if (id === 'moon') {
    oval(ctx, 0, -size * 0.5, size * 0.38, size * 0.42, '#dfc994');
    oval(ctx, size * 0.2, -size * 0.63, size * 0.32, size * 0.34, cream);
    diamond(ctx, size * 0.33, -size * 0.27, size * 0.13, '#c4a5ae');
  } else if (id === 'postmark') {
    oval(ctx, 0, -size * 0.4, size * 0.4, size * 0.4, '#e8b6ab');
    oval(ctx, 0, -size * 0.34, size * 0.17, size * 0.12, ink);
    for (const i of [-1, 0, 1]) oval(ctx, i * size * 0.14, -size * (0.49 + (1 - Math.abs(i)) * 0.05), size * 0.06, size * 0.08, ink);
  } else if (id === BOUQUET.id) {
    oval(ctx, 0, -size * 0.23, size * 0.22, size * 0.24, '#bd936f');
    for (const [offset, color] of [[-0.24, '#f5ddaa'], [0, '#dfa0ac'], [0.24, '#bca2d5']] as const) {
      oval(ctx, size * offset, -size * (offset === 0 ? 0.6 : 0.48), size * 0.17, size * 0.16, color);
    }
  } else {
    const crop = CROP_BY_ID.get(id);
    if (crop) {
      ctx.scale(size / 53, size / 53);
      drawCropArt(ctx, crop, true);
    }
  }
  ctx.restore();
}

export function drawFarmTheme(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number): void {
  if (id === 'basic') return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  switch (id) {
    case 'pond':
      oval(ctx, 0, 0, 19, 7.8, '#9fc5be', -0.1);
      oval(ctx, -4, 1, 6, 3.1, '#789e77');
      oval(ctx, 6, -2, 5.4, 2.7, '#82a680');
      oval(ctx, 6, -3, 2.2, 2.1, '#e5b6bd');
      break;
    case 'forest':
      for (const [dx, dy, color] of [[-7, 2, '#86a37a'], [2, -2, '#77956f'], [10, 2, '#a3b58c']] as const) {
        leaf(ctx, dx, dy + 6, 15, 13, -Math.PI / 2, color, true);
      }
      break;
    case 'beach':
      for (const angle of [-2.7, -2.2, -1.55, -0.95, -0.48]) leaf(ctx, 0, 5, 14, 11, angle, '#cf9b72', true);
      oval(ctx, 0, 5, 3.7, 2.6, '#e4bb8a');
      break;
    case 'flower':
      for (const [dx, dy, color] of [[-8, 0, '#dba5ad'], [1, -4, '#e9bbac'], [10, 1, '#bda4c3']] as const) {
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5;
          oval(ctx, dx + Math.cos(a) * 3.1, dy + Math.sin(a) * 3.1, 2.6, 1.8, color, a);
        }
        oval(ctx, dx, dy, 1.8, 1.7, '#f5dfab');
      }
      break;
  }
  ctx.restore();
}

export function drawFarmVisitors(
  ctx: CanvasRenderingContext2D, farm: FarmGame, bounds: FarmRect, cells: ReadonlyMap<string, FarmRect>,
  now: number, enlarged: boolean,
): void {
  const { butterfly, squirrel, moon } = farm.getVisitors();
  const flapAge = butterfly ? now - butterfly.at : Infinity;
  if (flapAge >= 0 && flapAge < 6200 && butterfly) {
    const rect = cells.get(butterfly.key);
    const rel = flapAge / 6200;
    const edge = bounds.y + bounds.h * 0.04;
    const goalX = enlarged && rect ? rect.x + rect.w * 0.72 : bounds.x + bounds.w * 0.6;
    const goalY = enlarged && rect ? rect.y + rect.h * 0.24 : edge;
    const x = rel < 0.31 ? bounds.x + (goalX - bounds.x) * rel / 0.31
      : rel < 0.64 ? goalX : goalX + (bounds.x + bounds.w - goalX) * (rel - 0.64) / 0.36;
    const reach = Math.min(1, rel / 0.31, (1 - rel) / 0.36);
    const size = enlarged ? 5.6 : 2.8;
    ctx.save();
    ctx.translate(x, edge + (goalY - edge) * reach + Math.sin(flapAge / 160) * (rel < 0.31 || rel > 0.64 ? size : size * 0.15));
    for (const side of [-1, 1]) {
      const wing = size * (0.47 + 0.53 * Math.abs(Math.sin(flapAge / 68)));
      oval(ctx, side * wing * 0.7, -size * 0.45, wing, size * 0.63, '#e9aaa9', side * 0.33);
      oval(ctx, side * wing * 0.59, size * 0.27, wing * 0.66, size * 0.46, '#e8c89c', -side * 0.26);
    }
    oval(ctx, 0, 0, size * 0.16, size * 0.73, ink);
    ctx.restore();
  }

  const jumpAge = squirrel ? now - squirrel.at : Infinity;
  if (jumpAge >= 0 && jumpAge < 5100 && squirrel) {
    const target = cells.get(squirrel.key);
    const rel = jumpAge / 5100;
    const stop = enlarged && target ? target.x + target.w * 0.64 : bounds.x + bounds.w * 0.61;
    const x = rel < 0.37 ? bounds.x + (stop - bounds.x) * (rel / 0.37)
      : rel < 0.73 ? stop : stop + (bounds.x + bounds.w - stop) * (rel - 0.73) / 0.27;
    const size = enlarged ? 10 : 4.3;
    const y = enlarged && target ? target.y + target.h + size : bounds.y + size;
    const moving = rel < 0.37 || rel > 0.73;
    ctx.save();
    ctx.translate(x, y - (moving ? Math.abs(Math.sin(jumpAge / 160)) * size * 0.9 : 0));
    oval(ctx, -size * 0.68, -size * 0.25, size * 0.44, size * 0.93, '#a46f55', -0.52 + Math.sin(jumpAge / 190) * 0.22);
    oval(ctx, 0, 0, size * 0.65, size * 0.48, '#c38a67');
    oval(ctx, size * 0.48, rel < 0.73 && rel >= 0.37 ? -size * 0.08 : -size * 0.33, size * 0.43, size * 0.44, '#d19b75');
    oval(ctx, size * 0.36, -size * 0.63, size * 0.14, size * 0.25, '#c38a67', -0.25);
    oval(ctx, size * 0.6, -size * 0.34, size * 0.07, size * 0.09, ink);
    ctx.restore();
  }

  const moonAge = moon ? now - moon.at : Infinity;
  if (moon && moonAge >= 0 && moonAge < 5200) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, (5200 - moonAge) / 650);
    for (const key of moon.keys) {
      const r = cells.get(key);
      if (!r) continue;
      const x = r.x + r.w / 2;
      const y = r.y + r.h * 0.36;
      const size = Math.min(r.w, r.h);
      if (!enlarged) curve(ctx, r.x + r.w * 0.16, y, x, y - size * 0.42, r.x + r.w * 0.84, y, cream, 1.3);
      else {
        for (let i = 0; i < 4; i++) {
          const angle = moonAge / 580 + i * Math.PI / 2;
          diamond(ctx, x + Math.cos(angle) * size * 0.39, y + Math.sin(angle) * size * 0.24, size * 0.065, cream);
        }
      }
    }
    ctx.restore();
  }

  const letterAge = now - farm.getLetterState().at;
  if (letterAge >= 0 && letterAge < 4500) {
    const size = enlarged ? 20 : 11;
    if (enlarged) {
      const x = bounds.x + bounds.w * Math.min(0.9, 0.22 + letterAge / 5500);
      const y = bounds.y + bounds.h - size * 1.45 - Math.abs(Math.sin(letterAge / 125)) * size * 0.18;
      oval(ctx, x - size * 0.5, y, size * 0.36, size * 0.68, '#af795b', -0.62);
      oval(ctx, x, y + size * 0.1, size * 0.53, size * 0.38, '#c48c69');
      oval(ctx, x + size * 0.35, y - size * 0.19, size * 0.37, size * 0.34, '#d19b75');
      rounded(ctx, x + size * 0.21, y - size * 0.04, size * 0.62, size * 0.41, size * 0.08);
      ctx.fillStyle = cream;
      ctx.fill();
      curve(ctx, x + size * 0.25, y, x + size * 0.52, y + size * 0.32, x + size * 0.77, y, '#c28d80', 1);
    } else drawFarmDecoration(ctx, 'postmark', bounds.x + size * 0.8, bounds.y + size, size);
  }
}
