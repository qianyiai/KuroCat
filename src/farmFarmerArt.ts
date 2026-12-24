import type { FarmRect } from './farmArt';
import { farmCellPoint } from './farmMap';
import { getFarmImage } from './farmSprites';
import type { FarmFarmerView } from './farmWorkers';

const facingRows = { down: 0, left: 1, right: 2, up: 3 };

export function projectFarmer(farmer: FarmFarmerView, cells: ReadonlyMap<string, Readonly<FarmRect>>, rotated = false) {
  const sample = farmer.position;
  if (!sample) return null;
  const fromCell = cells.get(sample.from.key);
  const toCell = cells.get(sample.to.key);
  if (!fromCell || !toCell) return null;
  const from = farmCellPoint(fromCell, sample.from.u, sample.from.v, rotated);
  const to = farmCellPoint(toCell, sample.to.u, sample.to.v, rotated);
  const { progress } = sample;
  const x = from.x + (to.x - from.x) * progress;
  const y = from.y + (to.y - from.y) * progress;
  const target = farmer.action === 'working' && farmer.targetKey ? cells.get(farmer.targetKey) : undefined;
  const aim = target ? farmCellPoint(target, .5, .65, rotated) : to;
  const dx = target ? aim.x - x : to.x - from.x;
  const dy = target ? aim.y - y : to.y - from.y;
  const facing: keyof typeof facingRows = Math.abs(dx) > Math.abs(dy)
    ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  const fromUnit = Math.min(fromCell.w, fromCell.h);
  const unit = fromUnit + (Math.min(toCell.w, toCell.h) - fromUnit) * progress;
  return { x, y, dx, dy, facing, unit, phase: farmer.walkPhase, idlePhase: farmer.idlePhase, working: farmer.action === 'working',
    workProgress: farmer.workProgress, sleeping: farmer.action === 'sleeping' };
}

type FarmerPose = NonNullable<ReturnType<typeof projectFarmer>>;

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawFarmer(ctx: CanvasRenderingContext2D, pose: FarmerPose, miniature: boolean, motion = true) {
  if (pose.unit <= 0) return;
  const stride = motion && pose.phase !== null ? Math.sin(pose.phase * 2 * Math.PI) : 0;
  ctx.save();
  ctx.translate(pose.x, pose.y);
  const scale = pose.unit * (miniature ? .50 : .56) / 16;
  ctx.scale(scale, scale);
  oval(ctx, 0, 0, 5.3, 1.65, 'rgba(50,40,31,.36)');
  const drawn = drawFarmerAtlas(ctx, pose, miniature, motion);
  if (!drawn) drawFarmerFallback(ctx, pose, stride, miniature);
  // The watering sheet carries its own can and airborne water. Canvas supplies them on fallback only.
  if (pose.working && !drawn) {
    const length = Math.hypot(pose.dx, pose.dy) || 1;
    const x = pose.dx / length;
    const y = pose.dy / length;
    for (let i = 0; i < 3; i++) {
      const drop = motion ? (pose.workProgress * 3 + i / 3) % 1 : (i + 1) / 4;
      oval(ctx, x * (5 + drop * 7) + (i - 1) * .9,
        -6 + y * (4 + drop * 6) + drop * 5, .65, .9, i === 1 ? '#e4fcfa' : '#72c7d7');
    }
  } else if (pose.working && !miniature && motion && pose.workProgress >= .5) {
    // A low splash at the soil, separate from the water drawn on the can's sprite.
    const t = 2 * pose.workProgress - 1;
    const groundX = Math.sign(pose.dx) * (8 + 2 * t);
    const groundY = Math.sign(pose.dy) * 2;
    oval(ctx, groundX - .6 - t, groundY + .6, .55, .28, '#9accd2');
    oval(ctx, groundX + .6 + t, groundY, .4, .25, '#d6eeec');
  }
  ctx.restore();
}

// Local atlas: four frames per row, four facing rows per action (idle, walk, water).
function drawFarmerAtlas(ctx: CanvasRenderingContext2D, pose: FarmerPose, miniature: boolean, motion: boolean): boolean {
  const image = getFarmImage('farmer:atlas');
  const cell = 32;
  const count = 4;
  if (!image || image.naturalWidth !== cell * count || image.naturalHeight !== cell * count * 3) return false;
  const action = pose.working ? 2 : pose.phase !== null ? 1 : 0;
  const phase = pose.working ? pose.workProgress : pose.phase ?? pose.idlePhase;
  const frame = motion ? Math.min(count - 1, Math.floor(phase * count)) : pose.working ? 2 : 0;
  const size = miniature ? 19.5 : 22;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, frame * cell, (action * count + facingRows[pose.facing]) * cell, cell, cell,
    -size / 2, -size, size, size);
  return true;
}

function drawFarmerFallback(ctx: CanvasRenderingContext2D, pose: FarmerPose, stride: number, miniature: boolean) {
  const side = pose.facing === 'left' ? -1 : pose.facing === 'right' ? 1 : 0;
  const lift = Math.abs(stride) * .8;
  ctx.fillStyle = '#49382c';
  ctx.fillRect(-3 + stride, -4 - Math.max(0, stride), 2.4, 4);
  ctx.fillRect(.6 - stride, -4 + Math.min(0, stride), 2.4, 4);
  oval(ctx, 0, -6 - lift, 3.9, 4.5, '#46584d');
  oval(ctx, 0, -6 - lift, 2.9, 3.7, '#78967e');
  if (!miniature) {
    oval(ctx, side * 1.2, -10 - lift, 3.45, 3.4, pose.facing === 'up' ? '#886047' : '#d8a87f');
    if (pose.facing !== 'up') oval(ctx, side * 2 + .6, -10.4 - lift, .5, .6, '#48372c');
  }
  oval(ctx, side * .9, -13 - lift, 5.2, 2.2, '#685039');
  oval(ctx, side * .9, -13.4 - lift, 4.6, 1.55, '#e5c179');
  oval(ctx, side * .5, -15 - lift, 2.8, 1.75, '#f3d999');
  if (pose.working && !miniature) oval(ctx, side < 0 ? -4.3 : 4.3, -5.2, 2, 1.7, '#76a3a4');
}

// A sleeping worker stays at their last path sample. Draw after the houses so
// neither the straw hat nor the thought bubble can disappear behind a roof.
export function drawSleepingFarmers(ctx: CanvasRenderingContext2D, poses: FarmerPose[],
  elapsed: number, miniature: boolean, motion: boolean) {
  const bubbles: { x: number; y: number; w: number; h: number }[] = [];
  for (const [index, pose] of poses.entries()) {
    if (pose.unit <= 0) continue;
    const t = elapsed + index * 760;
    const breath = motion ? Math.sin(t * .0021) : 0;
    const scale = pose.unit * (miniature ? .76 : .81) / 24;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.scale(scale, scale);
    oval(ctx, 0, 0, 12.5, 3, '#30253760');
    // Pillow, folded blue overalls, shoes, rosy face and the tipped hat.
    oval(ctx, -6, -1.1, 6.9, 2.8, '#67483e');
    oval(ctx, -6, -1.6, 6.5, 2.5, '#fff3d6');
    oval(ctx, 9, -2, 3.4, 2.3, '#423342');
    oval(ctx, 3.6, -3.2, 6.7, 4.1 + breath * .35, '#433243');
    oval(ctx, 3.5, -3.5, 5.8, 3.4 + breath * .35, '#5983ae');
    oval(ctx, 2.5, -4.9, 3.8, 1.5 + breath * .2, '#93bdd1');
    ctx.translate(-5.2, -6 + breath * .34);
    ctx.rotate(-.3);
    oval(ctx, 0, 0, 5.2, 5, '#563631');
    oval(ctx, .4, .7, 4.3, 3.5, '#ffd19f');
    oval(ctx, -2.4, 1.7, 1, .55, '#ef9876');
    oval(ctx, 3.2, 1.7, 1, .55, '#ef9876');
    ctx.strokeStyle = '#573126';
    ctx.lineWidth = .85;
    ctx.lineCap = 'round';
    for (const x of [-1.6, 2.1]) {
      ctx.beginPath(); ctx.moveTo(x - .85, .45); ctx.quadraticCurveTo(x, 1.35, x + .85, .45); ctx.stroke();
    }
    oval(ctx, 0, -4.6, 4.4, 3.4, '#5d3526');
    oval(ctx, 0, -4.6, 3.6, 2.6, '#e9a44e');
    oval(ctx, 0, -3.1, 4.3, 1.5, '#b45634');
    oval(ctx, 0, -2.1, 7.3, 1.65, '#633821');
    oval(ctx, 0, -2.45, 6.7, 1.12, '#ffdb83');
    ctx.restore();

    const text = 'Zzz';
    const font = miniature ? Math.max(5.8, pose.unit * .45) : Math.max(10, pose.unit * .23);
    const w = font * 3, h = font * 1.62;
    const x = pose.x + font * .54;
    let y = pose.y - 15 * scale - font * (1.5 + breath * .16);
    while (bubbles.some(b => Math.abs(b.x - x) < (b.w + w) / 2 + 1 && Math.abs(b.y - y) < (b.h + h) / 2 + 1)) y -= h + 2;
    bubbles.push({ x, y, w, h });
    ctx.save();
    const bg = '#fffae7';
    const border = '#675783';
    const phase = t % 9000;
    ctx.globalAlpha = motion ? Math.min(1, .22 + phase / 450, (9000 - phase) / 800) : 1;
    for (const [fraction, size] of [[.37, .11], [.64, .165]]) {
      const tx = pose.x + (x - pose.x) * fraction;
      const ty = pose.y - 14*scale + (y + h/2 - pose.y + 14*scale) * fraction;
      oval(ctx, tx, ty, font*size, font*size, border);
      oval(ctx, tx, ty, font*size*.68, font*size*.68, bg);
    }
    ctx.lineWidth = Math.max(.5,font*.083);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - (w-h)/2, y); ctx.lineTo(x + (w-h)/2, y);
    ctx.strokeStyle = border; ctx.lineWidth = h + font*.16; ctx.stroke();
    ctx.strokeStyle = bg; ctx.lineWidth = h; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + font + 'px Consolas, monospace';
    ctx.fillStyle = '#514478';
    ctx.fillText(text, x, y - font * .03, w - 2);
    ctx.restore();
  }
}
