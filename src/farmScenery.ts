import { rounded, type FarmRect } from './farmArt';

type Theme = { id: string; ground: string; accent: string };

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number,
  color: string): void {
  rounded(ctx, x, y, width, height, 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, angle = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), angle, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function curve(ctx: CanvasRenderingContext2D, x: number, y: number, cx: number, cy: number, tx: number, ty: number, color: string, width = 1.4): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cx, cy, tx, ty);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}


function wash(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, core: string, rim: string) {
  c.save();c.translate(x,y);c.scale(Math.max(.1,w),Math.max(.1,h));
  const fade=c.createRadialGradient(0,0,0,0,0,1);
  fade.addColorStop(0,core);fade.addColorStop(.67,rim);fade.addColorStop(1,'transparent');
  c.fillStyle=fade;c.fillRect(-1,-1,2,2);c.restore();
}

export function poolArea(width: number, field: FarmRect): FarmRect {
  return {x:width*.39,y:field.y*.54,w:width*.20,h:field.y*.33};
}

function shrub(c: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  oval(c, 2, 1, 21, 3.8, '#81945739', -.06);
  c.beginPath();
  c.moveTo(-19, -2);
  c.bezierCurveTo(-23, -5, -18, -13, -12, -11);
  c.bezierCurveTo(-10, -18, -1, -19, 3, -14);
  c.bezierCurveTo(9, -18, 16, -12, 16, -8);
  c.bezierCurveTo(22, -8, 23, -2, 18, 0);
  c.bezierCurveTo(11, 4, 6, 0, 2, 2);
  c.bezierCurveTo(-5, 5, -14, 2, -19, -2);
  const leaves = c.createLinearGradient(0, -17, 0, 4);
  leaves.addColorStop(0, '#a8bc6e');
  leaves.addColorStop(.55, '#94ac60');
  leaves.addColorStop(1, '#7d984f');
  c.fillStyle = leaves;
  c.fill();
  c.strokeStyle = '#7a94525c';
  c.lineWidth = 1;
  c.stroke();
  for (const [dx, dy, rx, ry, angle] of [[-12, -7, 2.6, 1.2, -.52], [-5, -12, 3, 1.7, -.29], [6, -10, 2, 1.2, .49], [11, -5, 2, 1.3, .4]]) {
    oval(c, dx, dy, rx, ry, '#bccd7c', angle);
  }
  c.restore();
}

function daisies(c: CanvasRenderingContext2D, x: number, y: number, size: number, tint: string): void {
  for (const [dx, dy, s] of [[-4, 1, .72], [1, -3, 1], [6, 2, .7]]) {
    const px = x + dx * size, py = y + dy * size, r = 1.7 * size * s;
    curve(c, px + 1, py + 4 * size, px + 1, py + 1, px, py, '#72984d', .7 * size);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 2 * Math.PI;
      oval(c, px + Math.cos(a) * r, py + Math.sin(a) * r, r * .8, r * .68, tint, a);
    }
    oval(c, px, py, r * .78, r * .64, '#e4ad48');
  }
}

function fence(c: CanvasRenderingContext2D, x: number, y: number): void {
  fillRoundRect(c, x, y - 8, 58, 5, '#c49353');
  fillRoundRect(c, x, y - 9, 58, 4, '#edc386');
  for (const dx of [0, 28, 56]) {
    oval(c, x + dx + 1, y + 1, 5, 2.1, 'rgba(103,112,57,.23)');
    fillRoundRect(c, x + dx - 2, y - 14, 5, 15, '#b58047');
    fillRoundRect(c, x + dx - 2.5, y - 14.5, 4, 13, '#e1ae6a');
  }
}

export function drawFarmScenery(c: CanvasRenderingContext2D, width: number, height: number, field: FarmRect,
  theme: Theme, image?: HTMLImageElement, landmarks: readonly FarmRect[] = []): void {
  const ground = c.createLinearGradient(0, 0, 0, height);
  ground.addColorStop(0, '#e1e0a9');
  ground.addColorStop(.26, '#d3db99');
  ground.addColorStop(.68, '#c5d18a');
  ground.addColorStop(1, '#b9ca7f');
  c.fillStyle = ground;
  c.fillRect(0, 0, width, height);
  if (image) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    c.save();
    c.globalAlpha = .31;
    c.drawImage(image, (width - w) / 2, (height - h) * .42, w, h);
    c.restore();
  }
  wash(c, width * .49, field.y * .60, width * .54, field.y * .55, '#fff0bb69', '#eee4b02e');
  wash(c, width * .48, height * .57, width * .64, height * .73, theme.accent + '26', theme.accent + '15');

  for (const { x, y, w, h } of landmarks) {
    wash(c, x + w * .52, y + h, w * .77, h * .21, '#a1a85e76', '#a9b36854');
    oval(c, x + w * .62, y + h + 1, w * .29, h * .065, '#b5a47468', -.06);
  }
  for (const [u, v, scale] of [[.047,.82,.82], [.077,.86,.64], [.186,.89,.56], [.818,.88,.52], [.94,.86,.72], [.967,.79,.82]]) {
    shrub(c, width * u, field.y * v, scale);
  }
  for (const [u, v, scale] of [[.064,.89,.86], [.18,.88,.70], [.815,.92,.63], [.956,.90,.80]]) {
    daisies(c, width * u, field.y * v, scale, theme.id === 'flower' ? '#f9dad3' : '#fff3ce');
  }
  for (const [u, v] of [[.046,.46], [.196,.48], [.29,.54], [.545,.26], [.73,.41], [.813,.31], [.952,.56]]) {
    const x = width * u, y = field.y * v;
    oval(c, x, y, 5.5, 1.55, 'rgba(117,151,68,.27)', -.28);
    curve(c, x - 2, y, x - 1, y - 3.5, x - 3.6, y - 5, '#8ba54e', 1.1);
    curve(c, x + 1, y, x + 2, y - 4, x + 4, y - 5, '#8ba54e', 1.05);
  }
  shrub(c, width * .075, field.y + field.h + 26, .59);
  shrub(c, width * .922, field.y + field.h + 33, .74);
  fence(c, width * .819, height - 24);
  daisies(c, width * .105, height - 20, .81, '#fff3ce');
  daisies(c, width * .917, height - 14, .76, '#fff3ce');

  if (theme.id === 'pond' || theme.id === 'beach') {
    const p = poolArea(width, field);
    const x = p.x + p.w / 2, y = p.y + p.h / 2;
    oval(c, x, y + 1, p.w * .50, p.h * .51, '#c4b680', -.025);
    oval(c, x, y, p.w * .48, p.h * .45, '#9eac9f', -.025);
    oval(c, x, y - 1, p.w * .454, p.h * .385, theme.id === 'pond' ? '#75acc7' : '#90c4c0', -.025);
    oval(c, x - p.w * .16, y - 4, p.w * .24, p.h * .105, 'rgba(211,243,222,.26)', -.025);
    for (const [u, v, r] of [[.21,.23,4], [.66,.66,6], [.74,.58,4]]) {
      oval(c, p.x + p.w * u, p.y + p.h * v, r, r * .37, '#8ca452', -.12);
    }
  } else {
    if (theme.id === 'forest') shrub(c, width * .53, field.y * .42, 1.18);
    if (theme.id === 'flower') daisies(c, width * .549, field.y * .71, 1.04, '#f4d2cd');
  }
}

export function drawFarmAtmosphere(c: CanvasRenderingContext2D, width: number, field: FarmRect,
  themeId: string, now: number): void {
  if(themeId!=='beach' && themeId!=='pond') return;
  const p=poolArea(width,field);
  c.save();
  for(let i=0;i<6;i++){
    const x=p.x+p.w*(.20+.105*i),y=p.y+p.h*(.44+.12*Math.sin(i));
    c.globalAlpha=.26+.17*Math.sin(now/800+i);
    curve(c,x,y,x+4,y-1.5,x+9,y,'#f8f0cd',1);
  }
  c.restore();
}

export function drawFarmAmbientLife(ctx: CanvasRenderingContext2D, width: number, field: FarmRect,
  themeId: string, now: number, weather = 'sunny'): void {
  const t = now / 1000;
  ctx.save();
  if (weather === 'breeze') {
    for (let i = 0; i < 11; i++) {
      const travel = (t * (.045 + (i % 3) * .009) + i * .173) % 1;
      const x = width * (-.07 + travel * 1.15);
      const y = field.y * (.12 + (i % 5) * .14) + Math.sin(t * 1.8 + i * 2.2) * 10;
      ctx.globalAlpha = Math.min(1, travel * 9, (1 - travel) * 9) * .84;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-.25 + Math.sin(t + i) * .3);
      ctx.strokeStyle = '#f5f1d5';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-5, -7);
      ctx.stroke();
      for (let spoke = 0; spoke < 7; spoke++) {
        const angle = -Math.PI + spoke * Math.PI / 6;
        const px = -5 + Math.cos(angle) * 4;
        const py = -7 + Math.sin(angle) * 4;
        ctx.beginPath();
        ctx.moveTo(-5, -7);
        ctx.lineTo(px, py);
        ctx.stroke();
        oval(ctx, px, py, 1.25, .55, '#fffbea', angle);
      }
      ctx.restore();
    }
  }
  if (weather === 'night') {
    for (let i = 0; i < 10; i++) {
      const x = width * (.08 + ((i * .29) % .84)) + Math.sin(t * (.31 + i * .02) + i) * 13;
      const y = field.y * (.18 + ((i * .23) % .68)) + Math.cos(t * .52 + i * 1.8) * 9;
      const pulse = .46 + .35 * Math.sin(t * 2.8 + i * 2.4);
      ctx.globalAlpha = pulse;
      wash(ctx, x, y, 11, 11, '#ffe998b0', '#ffe99800');
      oval(ctx, x, y, 2.2, 2.2, '#fff4aa');
      oval(ctx, x - .7, y - .7, .7, .7, '#ffffff');
    }
  }
  if (themeId === 'flower') {
    for (let i = 0; i < 10; i++) {
      const fall = (t * (0.079 + i * 0.003) + i * 0.137) % 1;
      const x = width * (0.06 + i * 0.094) + Math.sin(t * 1.55 + i) * (10 + fall * 12);
      const y = 7 + fall * (field.y + 43);
      ctx.globalAlpha = Math.sin(fall * Math.PI) * 0.64;
      oval(ctx, x, y, 2.4 + i % 3 * 0.52, 1.65, i % 2 ? '#f9d5c7' : '#e9a2ae', t * 2.5 + i);
    }
  }
  ctx.restore();
}
