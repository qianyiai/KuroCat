import { rounded, type FarmRect } from './farmArt';
import type { SoilId } from './farmCatalog';
import { getFarmImage, type FarmAssetSlot } from './farmSprites';

type Brush = CanvasRenderingContext2D;
export type LandUse = SoilId | 'grass';

const meadow = ['tile:grass-topdown', 'tile:grass-topdown-2', 'tile:grass-topdown-3'] as const;
const materials: Record<LandUse, readonly [top: string, side: string, edge: string]> = {
  basic: ['#ba8158', '#8d583d', '#764c36'],
  fertile: ['#9e6448', '#784734', '#674132'],
  moist: ['#a37e67', '#78574a', '#654e41'],
  moss: ['#a0a856', '#757b45', '#60683b'],
  star: ['#aa90ac', '#7c617c', '#68516f'],
  grass: ['#adbf72', '#87964d', '#6a7840'],
};

const soilBorders = new Set(['tab', 'caps', 'esc', 'ins', 'home', 'pgup', 'np_add', 'np_ent',
  'left', 'up', 'down', 'right', 'f2', 'f5', 'f8', 'f11']);

export function idleLand(key: string): LandUse {
  return soilBorders.has(key) ? 'basic' : 'grass';
}

function faceRect(r: FarmRect, unit: number, miniature: boolean): FarmRect {
  const inset = unit * (miniature ? .043 : .052);
  return { x: r.x + inset, y: r.y + inset, w: r.w - inset * 2, h: r.h - inset * 2 - unit * .092 };
}

function outline(c: Brush, r: FarmRect, unit: number): void {
  const { x, y, w, h } = r;
  const radius = unit * .24;
  const variant = Math.sin(x * .47);
  c.beginPath();
  c.moveTo(x + radius, y + unit * .012);
  c.bezierCurveTo(x + w * .37, y - unit * .017, x + w * .65, y - unit * .009, x + w - radius, y + unit * .014);
  c.quadraticCurveTo(x + w - unit * .015, y + unit * .018, x + w - unit * .009, y + radius);
  c.quadraticCurveTo(x + w + unit * .012, y + h * .71, x + w - unit * (.05 + variant * .015), y + h - radius * .63);
  c.quadraticCurveTo(x + w - unit * .085, y + h, x + w - radius * 1.12, y + h - unit * .002);
  c.bezierCurveTo(x + w * .69, y + h + unit * .011, x + w * .33, y + h - unit * .006, x + radius * 1.22, y + h - unit * .008);
  c.quadraticCurveTo(x + unit * .05, y + h - unit * .011, x + unit * .019, y + h - radius * .74);
  c.quadraticCurveTo(x - unit * .01, y + h * .63, x + unit * .015, y + radius * .84);
  c.quadraticCurveTo(x + unit * .022, y + unit * .014, x + radius, y + unit * .012);
  c.closePath();
}

export function traceLand(c: Brush, r: FarmRect, miniature = false): void {
  const unit = Math.min(r.w, r.h);
  outline(c, faceRect(r, unit, miniature), unit);
}

/** Crop a repeating texture at a constant scale from one end of the bed to the other. */
function fillTexture(c: Brush, slot: FarmAssetSlot, r: FarmRect, unit: number): void {
  const image = getFarmImage(slot);
  if (!image) return;
  const aspect = image.naturalWidth / image.naturalHeight;
  const width = unit * Math.max(1, aspect), height = unit * Math.max(1, 1 / aspect);
  for (let y = r.y; y < r.y + r.h; y += height) {
    for (let x = r.x; x < r.x + r.w; x += width) c.drawImage(image, x, y, width, height);
  }
}

function fleck(c: Brush, x: number, y: number, w: number, h: number, color: string, angle = 0): void {
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, 2 * Math.PI);
  c.fillStyle = color;
  c.fill();
}

function paintMeadow(c: Brush, r: FarmRect, unit: number, seed: number): void {
  for (let x = r.x + unit * .24, i = 0; x <= r.x + r.w - unit * .1; x += unit * .76, i++) {
    const phase = seed + i * 5.51;
    const y = r.y + r.h * (.46 + .23 * Math.sin(phase));
    fleck(c, x, y + unit * .055, .105 * unit, .035 * unit, '#7d9b503f', -.1);
    fleck(c, x - unit * .036, y, .030 * unit, .076 * unit, '#8ca34f', -.51);
    fleck(c, x + unit * .015, y - unit * .024, .027 * unit, .081 * unit, '#cad982', .24);
    fleck(c, x + unit * .057, y + unit * .008, .027 * unit, .061 * unit, '#9eb860', .63);
    if (Math.sin(phase * 2.1) > .82) {
      const r = unit * .032;
      fleck(c, x + r * .7, y - r * 4.2, r * 1.55, r, '#f8efc1', -.2);
      fleck(c, x + r * .7, y - r * 4.2, r * .46, r * .46, '#d9b758');
    }
  }
}

/** Low rounded banks and a soft edge light identify a grown bed in both projections. */
export function paintLand(c: Brush, r: FarmRect, use: LandUse, miniature = false): void {
  const unit = Math.min(r.w, r.h);
  if (unit < 2) return;
  const face = faceRect(r, unit, miniature);
  const [top, side, edge] = materials[use];
  const grass = use === 'grass';
  const seed = r.x * .37 + r.y * .71;
  c.save();
  outline(c, { ...face, y: face.y + unit * .088 }, unit);
  c.fillStyle = side;
  c.fill();
  c.lineWidth = unit * (grass ? .025 : .032);
  c.strokeStyle = edge;
  c.stroke();

  outline(c, face, unit);
  c.fillStyle = top;
  c.fill();
  c.save();
  c.clip();
  c.globalAlpha *= grass ? .55 : .76;
  fillTexture(c, grass ? meadow[Math.abs(Math.floor(seed)) % meadow.length] : `soil:${use}:surface`, face, unit);
  c.restore();

  const light = c.createLinearGradient(0, face.y, 0, face.y + face.h);
  light.addColorStop(0, grass ? '#f2eaa854' : '#ffce8d47');
  light.addColorStop(.48, '#ffffff00');
  light.addColorStop(1, grass ? '#5b6f3524' : '#6138232d');
  c.fillStyle = light;
  c.fill();
  c.strokeStyle = grass ? '#6e824983' : '#75472ebf';
  c.lineWidth = unit * .022;
  c.stroke();
  if (grass) {
    c.save();
    outline(c, face, unit);
    c.clip();
    paintMeadow(c, face, unit, seed);
    c.restore();
  }
  c.restore();
}

/** The clay bank follows the layout's contours and leaves major keyboard channels open. */
export function paintFieldBank(c: Brush, field: FarmRect, cells: ReadonlyMap<string, FarmRect>, unit: number): void {
  const pad = unit * .116;
  const radius = unit * .32;
  c.save();
  for (const [dx, dy, extra, color] of [
    [unit * .042, unit * .16, unit * .055, '#59743c29'],
    [0, unit * .105, 0, '#ac8159'],
    [0, 0, 0, '#cda578'],
  ] as const) {
    c.fillStyle = color;
    for (const { x, y, w, h } of cells.values()) {
      rounded(c, x - pad - extra + dx, y - pad - extra + dy, w + 2 * (pad + extra), h + 2 * (pad + extra), radius);
      c.fill();
    }
  }
  // The front lip meets the meadow in a few uneven patches of sod.
  for (const [position, count] of [[.035, 4], [.28, 5], [.91, 4]]) {
    const x = field.x + field.w * position, y = field.y + field.h + unit * .19;
    for (let i = 0; i < count; i++) {
      const dx = unit * .105 * i;
      const dy = unit * .024 * Math.sin(i * 2.2);
      fleck(c, x + dx, y + dy, unit * .14, unit * .047, '#889b57');
      fleck(c, x + dx - unit * .036, y + dy - unit * .018, unit * .105, unit * .031, '#a9b871', -.12);
    }
  }
  c.restore();
}

export function paintFields(c: Brush, cells: ReadonlyMap<string, FarmRect>, uses: ReadonlyMap<string, LandUse>): void {
  c.save();
  c.imageSmoothingQuality = 'high';
  for (const [id, r] of cells) paintLand(c, r, uses.get(id) ?? idleLand(id));
  c.restore();
}
