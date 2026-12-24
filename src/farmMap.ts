import type { FarmRect } from './farmArt';
import { keyUnitRect, type KeyboardLayoutDef } from './keyboardLayout';

type Point = { x: number; y: number };
type WeightedEdge = { readonly a: string; readonly b: string; readonly weight: number };
export type MapEdge = WeightedEdge & { readonly points: readonly Readonly<Point>[] };
export type Ridge = { a: string; b: string; rect: FarmRect; horizontal: boolean };
export type RoadLine = { horizontal: boolean; fixed: number; start: number; end: number };
export type MapProp = Point & { kind: 'lamp' | 'pot' };
export type RoadNetwork = { lines: RoadLine[]; crosses: Point[]; props: MapProp[] };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo,n));
export const farmCellFoot = (r: Readonly<FarmRect>): Point => ({ x:r.x+r.w*.5, y:r.y+r.h*.78 });

/** Canonical board coordinates. Keep the original tile and inset for mapGeometry's pixel thresholds. */
export function farmFieldLayout(layout: KeyboardLayoutDef) {
  const tile = Math.floor(Math.min(820 / layout.totalUnits, 54));
  const field = { x: 38, y: 116, w: layout.totalUnits * tile, h: layout.totalRows * tile };
  const bounds = { x: 0, y: 0, w: field.w + field.x * 2, h: field.y + field.h + 51 };
  const cells: ReadonlyMap<string, Readonly<FarmRect>> = new Map(layout.keys.map((key) => {
    const { x, y, w, h } = keyUnitRect(key);
    return [key.id, { x: field.x + x * tile + 1, y: field.y + y * tile + 1, w: w * tile - 2, h: h * tile - 2 }];
  }));
  return { tile, field, bounds, cells };
}

/** Project a key-local fraction into the supplied view rectangle, before its canvas transform. */
export function farmCellPoint(cell: Readonly<FarmRect>, u: number, v: number, rotated = false): Point {
  return { x: cell.x + cell.w * (rotated ? 1 - u : u), y: cell.y + cell.h * (rotated ? 1 - v : v) };
}

// Connect facing edges where their projections overlap. The same geometry handles
// staggered rows, ISO-width modifiers and double-height numpad keys.
export function mapGeometry(cells: ReadonlyMap<string,FarmRect>) {
  const entries = [...cells];
  const unit = Math.min(...entries.map(([,r])=>Math.min(r.w,r.h)));
  const links = new Map(entries.map(([id])=>[id, [] as MapEdge[]]));
  const ridges: Ridge[] = [];
  for (let i=0; i<entries.length; i++) for (let j=i+1; j<entries.length; j++) {
    let [a,r] = entries[i], [b,s] = entries[j];
    const overlapX = Math.min(r.x+r.w,s.x+s.w)-Math.max(r.x,s.x);
    const overlapY = Math.min(r.y+r.h,s.y+s.h)-Math.max(r.y,s.y);
    const horizontal = overlapX > .1;
    if (horizontal ? overlapY > 0 : overlapY <= .1) continue;
    if (horizontal ? r.y>s.y : r.x>s.x) { [a,b]=[b,a]; [r,s]=[s,r]; }
    const gap = horizontal ? s.y-r.y-r.h : s.x-r.x-r.w;
    if (gap < 0 || gap > unit*1.6) continue;
    const rect = horizontal
      ? { x:Math.max(r.x,s.x), y:r.y+r.h, w:overlapX, h:gap }
      : { x:r.x+r.w, y:Math.max(r.y,s.y), w:gap, h:overlapY };
    if (gap <= 4) ridges.push({a,b,rect,horizontal});
    const from = farmCellFoot(r), to = farmCellFoot(s);
    // A wide channel may bridge clusters, but never skip an intervening key.
    const port = horizontal ? rect.x+rect.w/2 : clamp((from.y+to.y)/2,rect.y,rect.y+rect.h);
    if (gap>4 && entries.some(([id,k])=>id!==a && id!==b && (horizontal
      ? k.x<port && port<k.x+k.w && k.y<rect.y+gap && k.y+k.h>rect.y
      : k.y<port && port<k.y+k.h && k.x<rect.x+gap && k.x+k.w>rect.x))) continue;
    const points = horizontal
      ? [from,{x:port,y:from.y},{x:port,y:to.y},to]
      : [from,{x:from.x,y:port},{x:to.x,y:port},to];
    const weight = points.slice(1).reduce((sum,p,k)=>sum+Math.hypot(p.x-points[k].x,p.y-points[k].y),0);
    const edge = {a,b,points,weight};
    links.get(a)!.push(edge); links.get(b)!.push(edge);
  }
  // Junctions include T joints where staggered rows meet a continuous bank.
  const joints: Point[] = [];
  for (const {horizontal,rect:r} of ridges) {
    if (horizontal) continue;
    for (const y of [r.y-1,r.y+r.h+1]) {
      const x=r.x+r.w/2;
      if (!ridges.some(h=>h.horizontal && Math.abs(h.rect.y+h.rect.h/2-y)<2
        && x>=h.rect.x-2 && x<=h.rect.x+h.rect.w+2)) continue;
      if (!joints.some(p=>p.x===x && p.y===y)) joints.push({x,y});
    }
  }
  return {links,ridges,joints,unit};
}
export type MapGeometry = ReturnType<typeof mapGeometry>;

export function shortestPathTree<E extends WeightedEdge>(links: ReadonlyMap<string, readonly E[]>, start: string, end?: string) {
  const distance = new Map([[start, 0]]);
  const previous = new Map<string, E>();
  const open = new Set([start]);
  while (open.size) {
    let id: string | undefined, best = Infinity;
    for (const key of open) if (distance.get(key)! < best) { id = key; best = distance.get(key)!; }
    if (id === undefined || id === end) break;
    open.delete(id);
    for (const edge of links.get(id) ?? []) {
      const next = edge.a === id ? edge.b : edge.a;
      const cost = best + edge.weight;
      if (cost >= (distance.get(next) ?? Infinity)) continue;
      distance.set(next, cost);
      previous.set(next, edge);
      open.add(next);
    }
  }
  return previous;
}

export function villageRoadEdges(map: MapGeometry, sites: readonly string[]): ReadonlySet<MapEdge> {
  const used = new Set<MapEdge>();
  const buildings = sites.filter(id=>map.links.has(id)).sort();
  // One Dijkstra tree per source yields the shortest route to every remaining building.
  for (let i=0; i<buildings.length-1; i++) {
    const previous = shortestPathTree(map.links, buildings[i]);
    for(const target of buildings.slice(i+1)) {
      let key=target;
      while(previous.has(key)) {
        const edge=previous.get(key)!; used.add(edge);
        key=edge.a===key?edge.b:edge.a;
      }
    }
  }
  return used;
}

export function villageRoads(map: MapGeometry, sites: readonly string[]): RoadNetwork {
  // Adjacent edges can share only part of a lane on wide keys. Union collinear
  // intervals before texturing so they have no doubled seams or darker overlays.
  const groups = new Map<string,RoadLine[]>();
  for(const edge of villageRoadEdges(map, sites)) for(let i=1;i<edge.points.length;i++) {
    const a=edge.points[i-1], b=edge.points[i], horizontal=a.y===b.y;
    const start=Math.min(horizontal?a.x:a.y,horizontal?b.x:b.y);
    const end=Math.max(horizontal?a.x:a.y,horizontal?b.x:b.y);
    if(end-start<.01) continue;
    const fixed=horizontal?a.y:a.x, key=horizontal+'/'+fixed;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push({horizontal,fixed,start,end});
  }
  const lines: RoadLine[]=[];
  for(const group of groups.values()){
    let current: RoadLine | undefined;
    for(const line of group.sort((a,b)=>a.start-b.start)){
      if(current && line.start<=current.end+.01) current.end=Math.max(current.end,line.end);
      else { current=line; lines.push(line); }
    }
  }
  const crosses: Point[]=[], props: MapProp[]=[];
  function add(p: Point, spacing: number) {
    if(props.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<spacing)) return;
    props.push({...p,kind: props.length%4===2?'pot':'lamp'});
  }
  for(const h of lines.filter(l=>l.horizontal)) for(const v of lines.filter(l=>!l.horizontal)){
    if(v.fixed<h.start || v.fixed>h.end || h.fixed<v.start || h.fixed>v.end) continue;
    if(v.fixed>h.start && v.fixed<h.end && h.fixed>v.start && h.fixed<v.end) crosses.push({x:v.fixed,y:h.fixed});
    add({x:v.fixed+map.unit*.18,y:h.fixed+map.unit*.13},map.unit*2.6);
  }
  for(const line of lines) add({x:line.horizontal?(line.start+line.end)/2:line.fixed+map.unit*.18,
    y:line.horizontal?line.fixed+map.unit*.16:(line.start+line.end)/2}, map.unit*3.5);
  for(const p of map.joints) add(p,map.unit*4.6);
  return {lines,crosses,props};
}
