import type { FarmRect } from './farmArt';
import { shortestPathTree } from './farmMap';

type Point = Readonly<{ x: number; y: number }>;
type Gate = Point & Readonly<{ key: string }>;
type Passage = { a: string; b: string; weight: number; width: number };
export type GardenLane = Readonly<{
  key: string;
  points: readonly Point[];
  widths: readonly number[];
}>;

const keyClearance = .14;
const pointId = ({ x, y }: Point) => `${x}/${y}`;
const quantize = (n: number) => Math.round(n * 1000) / 1000;
const xEnd = (r: FarmRect) => r.x + r.w;
const yEnd = (r: FarmRect) => r.y + r.h;

function stops(r: FarmRect): Point[] {
  const x = r.x + r.w / 2;
  const y = r.y + r.h / 2;
  return [
    { x, y: r.y - 1 }, { x, y: yEnd(r) + 1 },
    { x: r.x - 1, y }, { x: xEnd(r) + 1, y },
  ];
}

function contains(r: FarmRect, p: Point): boolean {
  return r.x <= p.x && p.x <= xEnd(r) && r.y <= p.y && p.y <= yEnd(r);
}

// Clearance is measured along the full segment. A narrow two-pixel seam never
// becomes a wider strip in front of either of its two neighboring plots.
function passageWidth(a: Point, b: Point, horizontal: boolean, keys: readonly FarmRect[], limit: number): number {
  const fixed = horizontal ? a.y : a.x;
  const start = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
  const end = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
  let clearance = limit / 2 + keyClearance;
  for (const r of keys) {
    const first = horizontal ? r.x : r.y;
    const last = horizontal ? xEnd(r) : yEnd(r);
    if (last <= start || first >= end) continue;
    const low = horizontal ? r.y : r.x;
    const high = horizontal ? yEnd(r) : xEnd(r);
    if (fixed >= low && fixed <= high) return 0;
    clearance = Math.min(clearance, fixed < low ? low - fixed : fixed - high);
  }
  return Math.max(0, quantize((clearance - keyClearance) * 2));
}

function axisLanes(field: FarmRect, keys: readonly FarmRect[], gates: readonly Gate[],
  doorsteps: readonly Point[], horizontal: boolean, unit: number): number[] {
  const low = (r: FarmRect) => horizontal ? r.x : r.y;
  const high = (r: FarmRect) => horizontal ? xEnd(r) : yEnd(r);
  const projected = (p: Point) => horizontal ? p.x : p.y;
  const values = new Set<number>([low(field) - unit * .21, high(field) + unit * .21].map(quantize));
  for (const k of keys) {
    values.add(quantize(low(k) - 1));
    values.add(quantize(high(k) + 1));
  }
  for (const p of [...gates, ...doorsteps]) values.add(quantize(projected(p)));

  // Keep a centerline in wider slots as well as the one-pixel lines at plot edges.
  const starts = [...new Set(keys.map(k => quantize(low(k))))].sort((a, b) => a - b);
  for (const end of new Set(keys.map(k => quantize(high(k))))) {
    const next = starts.find(start => start > end + .01);
    if (next !== undefined && next - end > 2.2 && next - end < unit * .9) {
      values.add(quantize((end + next) / 2));
    }
  }
  return [...values].sort((a, b) => a - b);
}

/** Draw-time roads use the free space outside hit rectangles. Worker routes keep their own graph. */
export function gardenLanes(field: FarmRect, cells: ReadonlyMap<string, FarmRect>,
  gates: readonly Gate[]): GardenLane[] {
  if (!gates.length || !cells.size) return [];
  const keys = [...cells.values()];
  const entrances = gates.flatMap(gate => {
    const rect = cells.get(gate.key);
    return rect && !keys.some(key => contains(key, gate)) ? [{ gate, doors: stops(rect) }] : [];
  });
  if (!entrances.length) return [];
  const unit = Math.min(...keys.map(r => Math.min(r.w, r.h)));
  const maxWidth = unit * .19;
  const stepPoints = entrances.flatMap(entrance => entrance.doors);
  const xs = axisLanes(field, keys, gates, stepPoints, true, unit);
  const ys = axisLanes(field, keys, gates, stepPoints, false, unit);
  const points = new Map<string, Point>();
  const links = new Map<string, Passage[]>();
  const above = new Map<number, Point>();
  for (const y of ys) {
    let left: Point | undefined;
    for (const x of xs) {
      const point = { x, y };
      if (keys.some(key => contains(key, point))) continue;
      const id = pointId(point);
      points.set(id, point);
      links.set(id, []);
      for (const [neighbor, horizontal] of [[left, true], [above.get(x), false]] as const) {
        if (!neighbor) continue;
        const width = passageWidth(neighbor, point, horizontal, keys, maxWidth);
        if (!width) continue;
        const distance = Math.abs(point.x - neighbor.x) + Math.abs(point.y - neighbor.y);
        const a = pointId(neighbor);
        const weight = distance * (1 + .78 * (1 - width / maxWidth));
        const edge = { a, b: id, width, weight };
        links.get(a)!.push(edge);
        links.get(id)!.push(edge);
      }
      left = point;
      above.set(x, point);
    }
  }

  return entrances.flatMap(({ gate, doors }) => {
    const start = pointId({ x: quantize(gate.x), y: quantize(gate.y) });
    if (!links.has(start)) return [];
    const goal = `door/${gate.key}`;
    const doorLinks = doors.flatMap(({ x, y }) => {
      const id = pointId({ x: quantize(x), y: quantize(y) });
      return links.has(id) ? [{ a: id, b: goal, weight: 0, width: 0 }] : [];
    });
    links.set(goal, doorLinks);
    for (const edge of doorLinks) links.get(edge.a)!.push(edge);
    const previous = shortestPathTree(links, start, goal);
    for (const edge of doorLinks) links.get(edge.a)!.pop();
    links.delete(goal);
    const door = previous.get(goal);
    if (!door) return [];

    const roadPoints = [points.get(door.a)!];
    const widths: number[] = [];
    for (let here = door.a; here !== start;) {
      const edge = previous.get(here)!;
      here = edge.a === here ? edge.b : edge.a;
      roadPoints.push(points.get(here)!);
      widths.push(edge.width);
    }
    return [{ key: gate.key, points: roadPoints.reverse(), widths: widths.reverse() }];
  });
}

type BrushRun = { width: number; points: Point[] };

function brushRuns(lanes: readonly GardenLane[]): BrushRun[] {
  const runs: BrushRun[] = [];
  for (const lane of lanes) {
    let run: BrushRun | undefined;
    for (let i = 0; i < lane.widths.length; i++) {
      const a = lane.points[i], b = lane.points[i + 1];
      const width = Math.max(.5, Math.floor(lane.widths[i] * 2) / 2);
      if (!run || run.width !== width) {
        run = { width, points: [a, b] };
        runs.push(run);
      } else {
        const last = run.points.length - 1;
        const from = run.points[last - 1];
        if ((from.x === a.x && a.x === b.x) || (from.y === a.y && a.y === b.y)) run.points[last] = b;
        else run.points.push(b);
      }
    }
  }
  return runs;
}

const span = (a: Point, b: Point) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
function toward(a: Point, b: Point, length: number): Point {
  const t = length / span(a, b);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function brushLine(c: CanvasRenderingContext2D, a: Point, b: Point, width: number): void {
  if (width < 3 || span(a, b) < width * 2.5) {
    c.lineTo(b.x, b.y);
    return;
  }
  const sway = Math.sin((a.x + b.x) * .24 + (a.y + b.y) * .35) * width * .20;
  c.quadraticCurveTo((a.x + b.x) / 2 + (a.x === b.x ? sway : 0),
    (a.y + b.y) / 2 + (a.y === b.y ? sway : 0), b.x, b.y);
}

function traceBrushRun(c: CanvasRenderingContext2D, run: BrushRun): void {
  const { points, width } = run;
  let from = points[0];
  c.moveTo(from.x, from.y);
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i], after = points[i + 1];
    const radius = Math.min(width * .83, span(from, corner) * .45, span(corner, after) * .45);
    const enter = toward(corner, from, radius), exit = toward(corner, after, radius);
    brushLine(c, from, enter, width);
    c.quadraticCurveTo(corner.x, corner.y, exit.x, exit.y);
    from = exit;
  }
  brushLine(c, from, points[points.length - 1], width);
}

function paintRoadGrain(c: CanvasRenderingContext2D, runs: readonly BrushRun[]): void {
  const stamps = new Set<string>();
  for (const { points, width } of runs) {
    if (width < 4) continue;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const horizontal = a.y === b.y;
      const fixed = horizontal ? a.y : a.x;
      const start = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const end = start + span(a, b);
      for (let n = Math.ceil((start + 3) / 11); n * 11 < end - 3; n++) {
        const noise = Math.sin(fixed * 12.41 + n * 4.71);
        const along = n * 11 + noise * 2.2;
        const across = fixed + Math.sin(n * 7.21) * width * .26;
        const x = horizontal ? along : across, y = horizontal ? across : along;
        const stamp = `${Math.round(x / 6)}/${Math.round(y / 6)}`;
        if (stamps.has(stamp)) continue;
        stamps.add(stamp);
        c.beginPath();
        c.ellipse(x, y, .7 + (noise + 1) * .30, .37 + (1 - noise) * .25, noise * .55, 0, 2 * Math.PI);
        c.fillStyle = noise > 0 ? 'rgba(255,240,199,.47)' : 'rgba(164,122,66,.19)';
        c.fill();
      }
    }
  }
}

/** Clip strokes and their rounded caps against true key bounds, including an antialiasing margin. */
export function paintGardenLanes(c: CanvasRenderingContext2D, field: FarmRect,
  cells: ReadonlyMap<string, FarmRect>, lanes: readonly GardenLane[]): void {
  if (!lanes.length) return;
  const points = lanes.flatMap(lane => lane.points);
  const pad = Math.min(...[...cells.values()].map(r => Math.min(r.w, r.h)));
  const minX = Math.min(field.x, ...points.map(p => p.x)) - pad;
  const minY = Math.min(field.y, ...points.map(p => p.y)) - pad;
  const maxX = Math.max(xEnd(field), ...points.map(p => p.x)) + pad;
  const maxY = Math.max(yEnd(field), ...points.map(p => p.y)) + pad;
  const runs = brushRuns(lanes);
  const strokes = new Map<number, BrushRun[]>();
  for (const run of runs) {
    if (!strokes.has(run.width)) strokes.set(run.width, []);
    strokes.get(run.width)!.push(run);
  }

  c.save();
  c.beginPath();
  c.rect(minX, minY, maxX - minX, maxY - minY);
  for (const r of cells.values()) {
    c.rect(r.x - keyClearance, r.y - keyClearance, r.w + 2 * keyClearance, r.h + 2 * keyClearance);
  }
  c.clip('evenodd');
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [color, scale] of [
    ['rgba(181,147,89,.25)', 1], ['rgba(225,193,136,.66)', .82], ['rgba(241,211,156,.42)', .52],
  ] as const) {
    for (const [width, paths] of strokes) {
      if (width < 3 && scale !== .82) continue;
      c.strokeStyle = width < 3 ? 'rgba(225,193,136,.46)' : color;
      c.lineWidth = width * scale;
      c.beginPath();
      for (const run of paths) traceBrushRun(c, run);
      c.stroke();
    }
  }
  paintRoadGrain(c, runs);
  c.restore();
}
