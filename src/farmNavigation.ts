import type { FarmRect } from './farmArt';
import type { BuildingId } from './farmCatalog';
import { farmCellFoot, farmCellPoint, farmFieldLayout, mapGeometry, shortestPathTree, villageRoadEdges, type MapEdge, type MapGeometry } from './farmMap';
import { getKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';

type Point = Readonly<{ x: number; y: number }>;
type KeyPoint = Point & Readonly<{ key: string }>;
type WalkEdge = { a: string; b: string; points: readonly KeyPoint[]; weight: number };
type NavigationBoard = Readonly<{
  tile: number;
  cells: ReadonlyMap<string, Readonly<FarmRect>>;
  geometry: MapGeometry;
}>;

export type FarmRouteEndpoint = Readonly<{ key: string; kind: 'plot' | 'cottage' }>;
export type FarmRoutePoint = KeyPoint & Readonly<{ u: number; v: number; distance: number }>;
export type FarmRoute = Readonly<{
  layout: KeyboardLayoutId;
  topologyRevision: number;
  clearance: number;
  tile: number;
  keys: readonly string[];
  points: readonly FarmRoutePoint[];
  length: number;
}>;
export type FarmRouteResult = Readonly<{ ok: true; route: FarmRoute }>
  | Readonly<{ ok: false; reason: 'invalid-endpoint' | 'unreachable' }>;

// Half the worker width, in key units. This is logic geometry, independent of sprite dimensions.
export const DEFAULT_FARM_CLEARANCE = 0.055;
const PAVED_COST = 0.85;
const ROUTE_CACHE_SIZE = 128;
const foundation: Record<BuildingId, readonly [width: number, depth: number]> = {
  cottage: [.72, .50], windmill: [.56, .42], well: [.60, .50], doghouse: [.62, .46], beehive: [.48, .40],
};
const boards = new Map<KeyboardLayoutId, NavigationBoard>();

function navigationBoard(layout: KeyboardLayoutId): NavigationBoard {
  const existing = boards.get(layout);
  if (existing) return existing;
  const { tile, cells } = farmFieldLayout(getKeyboardLayout(layout));
  const board = { tile, cells, geometry: mapGeometry(cells) };
  boards.set(layout, board);
  return board;
}

// Sweep a square of the configured half-width by expanding the ground footprint on each side.
function collisionRect(cell: Readonly<FarmRect>, type: BuildingId, padding: number): FarmRect {
  const unit = Math.min(cell.w, cell.h);
  const [width, depth] = foundation[type];
  const w = width * unit, h = depth * unit;
  return { x: cell.x + (cell.w - w) / 2 - padding, y: cell.y + cell.h * .87 - h - padding,
    w: w + 2 * padding, h: h + 2 * padding };
}

function contains(rect: Readonly<FarmRect>, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

// Intersect the X and Y parameter intervals of the entire closed segment [0, 1].
function intersects(from: Point, to: Point, rect: Readonly<FarmRect>): boolean {
  if (Math.max(from.x, to.x) < rect.x || Math.min(from.x, to.x) > rect.x + rect.w
    || Math.max(from.y, to.y) < rect.y || Math.min(from.y, to.y) > rect.y + rect.h) return false;
  let enter = 0, exit = 1;
  for (const [start, end, lo, hi] of [
    [from.x, to.x, rect.x, rect.x + rect.w], [from.y, to.y, rect.y, rect.y + rect.h],
  ]) {
    const delta = end - start;
    if (delta === 0) {
      if (start < lo || start > hi) return false;
      continue;
    }
    const a = (lo - start) / delta, b = (hi - start) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter > exit) return false;
  }
  return true;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function walkEdge(a: string, b: string, points: readonly KeyPoint[]): WalkEdge {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  return { a, b, points, weight: length };
}

/** Sample physical distance, keeping the two keyed anchors for either view's projection. */
export function sampleFarmRoute(route: FarmRoute, travelled: number) {
  if (!Number.isFinite(travelled)) return null;
  const at = Math.max(0, Math.min(route.length, travelled));
  let lo = 1, hi = route.points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (route.points[mid].distance < at) lo = mid + 1;
    else hi = mid;
  }
  const from = route.points[hi - 1] ?? route.points[0];
  const to = route.points[hi];
  const progress = from === to ? 0 : (at - from.distance) / (to.distance - from.distance);
  return { from, to, progress, x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
}

export type FarmRouteSample = NonNullable<ReturnType<typeof sampleFarmRoute>>;

export class FarmNavigation {
  private readonly obstacles = new Map<string, Readonly<FarmRect>>();
  private readonly cottages = new Set<string>();
  private readonly links = new Map<string, readonly WalkEdge[]>();
  private readonly routes = new Map<string, readonly [FarmRouteResult, FarmRouteResult]>();
  private readonly padding: number;

  constructor(readonly layout: KeyboardLayoutId, readonly topologyRevision: number,
    buildings: ReadonlyMap<string, BuildingId>, readonly clearance = DEFAULT_FARM_CLEARANCE,
    private readonly board = navigationBoard(layout)) {
    if (!Number.isFinite(clearance) || clearance < 0 || clearance > .5) throw new RangeError('农夫半宽须为 0 至 0.5 键位单位');
    this.padding = board.tile * clearance;
    for (const [key, type] of buildings) {
      const cell = board.cells.get(key);
      if (!cell) continue;
      this.obstacles.set(key, collisionRect(cell, type, this.padding));
      if (type === 'cottage') this.cottages.add(key);
    }

    const paved = villageRoadEdges(board.geometry, [...this.obstacles.keys()]);
    const resolved = new Map<MapEdge, WalkEdge | null>();
    for (const [key, edges] of board.geometry.links) {
      if (this.obstacles.has(key)) continue;
      const open: WalkEdge[] = [];
      for (const edge of edges) {
        if (!resolved.has(edge)) {
          const passable = !this.obstacles.has(edge.a) && !this.obstacles.has(edge.b) && this.canWalk(edge.points);
          // The canonical edge supplies two points in each endpoint cell, with the gap in between.
          resolved.set(edge, passable ? {
            a: edge.a, b: edge.b,
            points: edge.points.map((point, i) => ({ ...point, key: i < 2 ? edge.a : edge.b })),
            weight: edge.weight * (paved.has(edge) ? PAVED_COST : 1),
          } : null);
        }
        const walk = resolved.get(edge);
        if (walk) open.push(walk);
      }
      this.links.set(key, open);
    }
  }

  findRoute(from: FarmRouteEndpoint, to: FarmRouteEndpoint): FarmRouteResult {
    if (!this.accepts(from) || !this.accepts(to)) return { ok: false, reason: 'invalid-endpoint' };
    // A single canonical search resolves equal-cost ties identically in either direction.
    const reverse = from.key > to.key;
    const start = reverse ? to : from, goal = reverse ? from : to;
    const cacheKey = `${start.key}/${goal.key}`;
    let routes = this.routes.get(cacheKey);
    if (!routes) {
      const points = this.solve(start, goal);
      if (points) {
        const route = this.makeRoute(points);
        const back = this.reverseRoute(route);
        routes = [Object.freeze({ ok: true, route }), Object.freeze({ ok: true, route: back })];
      } else {
        const blocked = Object.freeze({ ok: false, reason: 'unreachable' } as const);
        routes = [blocked, blocked];
      }
      if (this.routes.size === ROUTE_CACHE_SIZE) this.routes.delete(this.routes.keys().next().value!);
      this.routes.set(cacheKey, routes);
    }
    return routes[reverse ? 1 : 0];
  }

  getEntrance(endpoint: FarmRouteEndpoint): FarmRoutePoint | null {
    const point = this.accepts(endpoint) ? this.entrance(endpoint) : null;
    return point ? this.makeRoute([point]).points[0] : null;
  }

  /** Rejoin from a previously sampled position using only newly checked segments. */
  recoverRoute(previous: FarmRoute, stopped: FarmRouteSample, goal: FarmRouteEndpoint): FarmRoute | null {
    if (previous.layout !== this.layout || previous.clearance !== this.clearance || !this.accepts(goal)) return null;
    const destination = this.entrance(goal);
    if (!destination || !this.canWalk([stopped])) return null;
    const here = { x: stopped.x, y: stopped.y, key: stopped.progress < .5 ? stopped.from.key : stopped.to.key };
    const samePoint = (a: Point, b: Point) => distance(a, b) < 1e-8;
    let best: FarmRoute | null = null;
    for (const direction of [-1, 1]) {
      const anchor = direction < 0 ? stopped.from : stopped.to;
      const boundary = previous.points.indexOf(anchor);
      if (boundary < 0) continue;
      const prefix: KeyPoint[] = [here];
      for (let i = boundary; i >= 0 && i < previous.points.length; i += direction) {
        const point = previous.points[i];
        if (!this.canWalk([prefix[prefix.length - 1], point])) break;
        prefix.push(point);
        if (samePoint(point, destination)) {
          const candidate = this.makeRoute(prefix);
          if (!best || candidate.length < best.length) best = candidate;
          break;
        }
        const cell = this.board.cells.get(point.key);
        if (!cell || !this.links.has(point.key) || !samePoint(point, farmCellFoot(cell))) continue;
        const next = this.findRoute({ key: point.key, kind: 'plot' }, goal);
        // The initial plot entrance spur ends at the very foot we are standing on.
        if (!next.ok || !next.route.points[1] || !samePoint(point, next.route.points[1])) continue;
        const candidate = this.makeRoute([...prefix, ...next.route.points.slice(2)]);
        if (!best || candidate.length < best.length) best = candidate;
        break;
      }
    }
    return best;
  }

  private accepts(endpoint: FarmRouteEndpoint): boolean {
    return endpoint.kind === 'cottage' ? this.cottages.has(endpoint.key) : endpoint.kind === 'plot' && this.links.has(endpoint.key);
  }

  private canWalk(points: readonly Point[]): boolean {
    for (const rect of this.obstacles.values()) {
      for (let i = 0; i < points.length; i++) {
        if (intersects(points[Math.max(0, i - 1)], points[i], rect)) return false;
      }
    }
    return true;
  }

  private entrance(endpoint: FarmRouteEndpoint): KeyPoint | null {
    const cell = this.board.cells.get(endpoint.key)!;
    const front = farmCellPoint(cell, .5, 1);
    const y = endpoint.kind === 'cottage' ? cell.y + cell.h * .87 + this.padding + this.board.tile * .02 : front.y;
    const point = { x: front.x, y, key: endpoint.key };
    return y <= front.y && this.canWalk([point]) ? point : null;
  }

  private connect(terminal: string, endpoint: FarmRouteEndpoint, entrance: KeyPoint): WalkEdge[] {
    const { key } = endpoint;
    const cell = this.board.cells.get(key)!;
    if (endpoint.kind === 'plot') {
      const points = [entrance, { ...farmCellFoot(cell), key }];
      return this.canWalk(points) ? [walkEdge(terminal, key, points)] : [];
    }

    const left = cell.x, right = cell.x + cell.w, top = cell.y, bottom = cell.y + cell.h;
    const front = { x: entrance.x, y: bottom };
    const rim = [front, { x: right, y: bottom }, { x: right, y: top },
      { x: left, y: top }, { x: left, y: bottom }, front];
    const edges: WalkEdge[] = [];
    for (const edge of this.board.geometry.links.get(key) ?? []) {
      const neighbor = edge.a === key ? edge.b : edge.a;
      if (!this.links.has(neighbor)) continue;
      const outward = edge.a === key ? edge.points : [...edge.points].reverse();
      // Join the original edge at the occupied cell boundary. The interior graph foot is covered by the house.
      const outside = outward.findIndex(point => !contains(cell, point));
      if (outside <= 0) continue;
      const port = { x: Math.max(left, Math.min(right, outward[outside].x)),
        y: Math.max(top, Math.min(bottom, outward[outside].y)) };
      const side = rim.findIndex((p, i) => i > 0 && contains({ x: Math.min(p.x, rim[i - 1].x),
        y: Math.min(p.y, rim[i - 1].y), w: Math.abs(p.x - rim[i - 1].x), h: Math.abs(p.y - rim[i - 1].y) }, port));
      if (side < 0) continue;
      const tail = outward.slice(outside).map(point => ({ ...point, key: neighbor }));
      let shortest: WalkEdge | undefined;
      for (const rimPath of [rim.slice(0, side), rim.slice(side).reverse()]) {
        const points = [entrance, ...[...rimPath, port].map(point => ({ ...point, key })), ...tail];
        if (!this.canWalk(points)) continue;
        const option = walkEdge(terminal, neighbor, points);
        if (!shortest || option.weight < shortest.weight) shortest = option;
      }
      if (shortest) edges.push(shortest);
    }
    return edges;
  }

  private solve(start: FarmRouteEndpoint, goal: FarmRouteEndpoint): KeyPoint[] | null {
    const from = this.entrance(start), to = this.entrance(goal);
    if (!from || !to) return null;
    if (start.key === goal.key) return [from];
    const startId = 'start:' + start.key, goalId = 'end:' + goal.key;
    const links = new Map(this.links);
    for (const [terminal, endpoint, entrance] of [[startId, start, from], [goalId, goal, to]] as const) {
      const edges = this.connect(terminal, endpoint, entrance);
      if (!edges.length) return null;
      links.set(terminal, edges);
      for (const edge of edges) links.set(edge.b, [...links.get(edge.b)!, edge]);
    }
    const previous = shortestPathTree(links, startId, goalId);
    if (!previous.has(goalId)) return null;
    const segments: (readonly KeyPoint[])[] = [];
    for (let node = goalId; node !== startId;) {
      const edge = previous.get(node)!;
      const forward = edge.b === node;
      segments.push(forward ? edge.points : [...edge.points].reverse());
      node = forward ? edge.a : edge.b;
    }
    return segments.reverse().flat();
  }

  private makeRoute(path: readonly KeyPoint[]): FarmRoute {
    const points: FarmRoutePoint[] = [], keys: string[] = [];
    let length = 0;
    for (const point of path) {
      const last = points.at(-1);
      const step = last ? distance(last, point) : 0;
      if (last && step === 0) continue;
      length += step;
      if (point.key !== keys.at(-1)) keys.push(point.key);
      const cell = this.board.cells.get(point.key)!;
      points.push(Object.freeze({ ...point, u: (point.x - cell.x) / cell.w, v: (point.y - cell.y) / cell.h, distance: length }));
    }
    return Object.freeze({ layout: this.layout, topologyRevision: this.topologyRevision, clearance: this.clearance, tile: this.board.tile,
      keys: Object.freeze(keys), points: Object.freeze(points), length });
  }

  private reverseRoute(route: FarmRoute): FarmRoute {
    const points = [...route.points].reverse().map(point => Object.freeze({ ...point, distance: route.length - point.distance }));
    return Object.freeze({ ...route, keys: Object.freeze([...route.keys].reverse()), points: Object.freeze(points) });
  }
}
