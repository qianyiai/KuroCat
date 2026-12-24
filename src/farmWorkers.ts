import { FARMER_RULES as rules } from './farmCatalog';
import { getKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';
import type { FarmRoute, FarmRouteEndpoint, FarmRoutePoint, FarmRouteResult, FarmRouteSample } from './farmNavigation';

type FarmerAction = 'idle' | 'searching' | 'walking' | 'working' | 'returning';
type Target = Readonly<{ key: string; batch: number }>;
type Plant = Readonly<{ batch: number; water: number; crop: { readonly water: number } }>;

export interface FarmFarmerView {
  readonly id: string;
  readonly homeKey: string;
  readonly action: FarmerAction | 'sleeping';
  readonly targetKey?: string;
  readonly position: Readonly<FarmRouteSample> | null;
  readonly idlePhase: number;
  readonly walkPhase: number | null;
  readonly workProgress: number;
}

interface WorkerWorld {
  plots(): Iterable<[string, Plant]>;
  getPlot(key: string): Plant | undefined;
  findRoute(from: FarmRouteEndpoint, to: FarmRouteEndpoint): FarmRouteResult;
  entrance(endpoint: FarmRouteEndpoint): FarmRoutePoint | null;
  sample(route: FarmRoute, travelled: number): FarmRouteSample | null;
  isRouteCurrent(route: FarmRoute): boolean;
  recover(route: FarmRoute, sample: FarmRouteSample, goal: FarmRouteEndpoint): FarmRoute | null;
  water(target: Target, now: number): boolean;
}

interface Worker {
  home: FarmRouteEndpoint;
  layout: KeyboardLayoutId;
  action: FarmerAction;
  readyAt: number;
  searchOffset: number;
  target?: Target;
  terminal: FarmRouteEndpoint | null;
  position: FarmRouteSample | null;
  trace?: FarmRoute;
  travelled: number;
  moving: boolean;
}

const emptyViews: readonly FarmFarmerView[] = Object.freeze([]);
const plot = (key: string): FarmRouteEndpoint => ({ key, kind: 'plot' });

export function needsFarmerWater(plant: Plant): boolean {
  return plant.water >= plant.crop.water * rules.minimumGrowth - 1e-8 && plant.water < plant.crop.water;
}

export class FarmWorkers {
  private readonly workers = new Map<string, Worker>();
  private readonly reservations = new Map<string, Worker>();
  private readonly lastCare = new Map<string, { batch: number; readyAt: number }>();
  private readonly homeReady = new Map<string, number>();
  private layout: KeyboardLayoutId = '65';
  private visible = new Set<string>();
  private clock = 0;
  private carry = 0;
  private views = emptyViews;
  private sleeping = false;

  // Freeze routes, reservations and work timers while the world keeps advancing.
  setSleeping(value: boolean): void {
    if (value === this.sleeping) return;
    this.sleeping = value;
    this.publish();
  }

  constructor(private readonly world: WorkerWorld) {}

  getViews(): readonly FarmFarmerView[] { return this.views; }
  getJobCount(): number { return this.workers.size; }
  hasJob(homeKey: string): boolean { return this.workers.has(homeKey); }

  reset(): void {
    this.workers.clear();
    this.reservations.clear();
    this.lastCare.clear();
    this.homeReady.clear();
    this.clock = this.carry = 0;
    this.sleeping = false;
    this.views = emptyViews;
  }

  sync(layout: KeyboardLayoutId, homes: readonly string[]): void {
    this.layout = layout;
    this.visible = new Set(getKeyboardLayout(layout).keys.map(({ id }) => id));
    this.carry = 0;
    for (const [key, worker] of this.workers) {
      if (!homes.includes(key)) {
        this.release(worker);
        this.workers.delete(key);
      } else if (worker.action === 'walking' || worker.action === 'working' || worker.action === 'returning') {
        this.returnHome(worker);
      }
    }
    for (const key of homes) {
      if (!this.workers.has(key)) {
        const home: FarmRouteEndpoint = { key, kind: 'cottage' };
        this.workers.set(key, { home, layout, action: 'idle', readyAt: this.homeReady.get(key) ?? this.clock, searchOffset: 0,
          terminal: home, position: null, travelled: 0, moving: false });
      }
      const worker = this.workers.get(key)!;
      if (this.visible.has(key) && worker.terminal && (worker.layout !== layout || !worker.position)) {
        this.locate(worker);
      }
    }
    this.publish();
  }

  invalidateTarget(key: string): void {
    this.lastCare.delete(key);
    const owner = this.reservations.get(key);
    if (owner) {
      this.returnHome(owner);
      this.publish();
    }
  }

  advance(eligibleMs: number, now: number, advanceGrowth: (elapsed: number, at: number) => void): boolean {
    if (eligibleMs <= 0 || !this.views.length) return false;
    let remaining = eligibleMs;
    let stepped = false;
    while (remaining >= rules.stepMs - this.carry) {
      const elapsed = rules.stepMs - this.carry;
      remaining -= elapsed;
      const at = now - remaining;
      // Observe legacy rain, growth and well pulses only up to this worker step.
      advanceGrowth(elapsed, at);
      this.carry = 0;
      if (this.sleeping) continue;
      this.clock += rules.stepMs;
      stepped = true;
      for (const worker of this.workers.values()) {
        if (worker.layout === this.layout && this.visible.has(worker.home.key)) this.step(worker, at);
      }
    }
    if (remaining > 0) {
      advanceGrowth(remaining, now);
      this.carry += remaining;
    }
    if (stepped) this.publish();
    return true;
  }

  private locate(worker: Worker): boolean {
    const point = worker.terminal && this.world.entrance(worker.terminal);
    if (!point) return false;
    worker.layout = this.layout;
    worker.position = Object.freeze({ from: point, to: point, progress: 0, x: point.x, y: point.y });
    worker.trace = undefined;
    return true;
  }

  private release(worker: Worker): void {
    if (worker.target && this.reservations.get(worker.target.key) === worker) this.reservations.delete(worker.target.key);
    worker.target = undefined;
  }

  private returnHome(worker: Worker): void {
    this.release(worker);
    worker.action = 'returning';
    worker.moving = false;
    worker.readyAt = this.clock;
  }

  private validTarget(worker: Worker): boolean {
    const target = worker.target;
    const plant = target && this.world.getPlot(target.key);
    return !!target && !!plant && !!worker.trace && this.world.isRouteCurrent(worker.trace)
      && plant.batch === target.batch && this.visible.has(target.key)
      && this.reservations.get(target.key) === worker && needsFarmerWater(plant);
  }

  private step(worker: Worker, now: number): void {
    if ((worker.action === 'walking' || worker.action === 'working') && !this.validTarget(worker)) {
      this.returnHome(worker);
      return;
    }
    if (this.clock < worker.readyAt) return;
    switch (worker.action) {
      case 'idle': worker.action = 'searching'; break;
      case 'searching': this.search(worker); break;
      case 'walking': {
        const result = this.move(worker);
        if (result === 'blocked') this.returnHome(worker);
        else if (result === 'arrived') {
          worker.terminal = plot(worker.target!.key);
          worker.action = 'working';
          worker.readyAt = this.clock + rules.workMs;
        }
        break;
      }
      case 'working': {
        const target = worker.target!;
        if (this.world.water(target, now)) {
          const readyAt = this.clock + rules.restMs;
          this.lastCare.set(target.key, { batch: target.batch, readyAt });
          this.homeReady.set(worker.home.key, readyAt);
        }
        this.returnHome(worker);
        break;
      }
      case 'returning': this.goHome(worker); break;
    }
  }

  private search(worker: Worker): void {
    worker.readyAt = this.clock + rules.retryMs;
    if (!worker.position && !this.locate(worker)) return;
    const candidates = [...this.world.plots()].filter(([key, plant]) => {
      const care = this.lastCare.get(key);
      return this.visible.has(key) && needsFarmerWater(plant) && !this.reservations.has(key)
        && (!care || care.batch !== plant.batch || care.readyAt <= this.clock);
    }).sort(([, a], [, b]) => a.water / a.crop.water - b.water / b.crop.water);
    for (let i = 0; i < Math.min(rules.pathProbes, candidates.length); i++) {
      const index = (worker.searchOffset + i) % candidates.length;
      const [key, plant] = candidates[index];
      const path = this.world.findRoute(worker.home, plot(key));
      if (!path.ok || !this.startTravel(worker, path.route)) continue;
      this.reservations.set(key, worker);
      worker.target = { key, batch: plant.batch };
      worker.searchOffset = 0;
      worker.action = 'walking';
      worker.readyAt = this.clock;
      return;
    }
    worker.searchOffset += Math.min(rules.pathProbes, candidates.length);
  }

  private startTravel(worker: Worker, route: FarmRoute): boolean {
    const point = this.world.sample(route, 0);
    if (!point || !worker.position || Math.hypot(point.x - worker.position.x, point.y - worker.position.y) > 1e-8) return false;
    worker.trace = route;
    worker.travelled = 0;
    worker.position = Object.freeze(point);
    worker.terminal = null;
    worker.moving = true;
    return true;
  }

  private move(worker: Worker): 'moving' | 'arrived' | 'blocked' {
    const route = worker.trace!;
    const travelled = Math.min(route.length, worker.travelled + route.tile * rules.moveKeysPerSecond * rules.stepMs / 1000);
    const point = this.world.sample(route, travelled);
    if (!point) return 'blocked';
    worker.position = Object.freeze(point);
    worker.travelled = travelled;
    return travelled === route.length ? 'arrived' : 'moving';
  }

  private goHome(worker: Worker): void {
    if (worker.terminal?.kind === 'cottage') {
      this.rest(worker);
      return;
    }
    if (!worker.moving) {
      const direct = worker.terminal && this.world.findRoute(worker.terminal, worker.home);
      const route = direct && direct.ok ? direct.route : worker.trace && worker.position
        ? this.world.recover(worker.trace, worker.position, worker.home) : null;
      if (!route || !this.startTravel(worker, route)) worker.readyAt = this.clock + rules.retryMs;
      return;
    }
    const result = this.move(worker);
    if (result === 'arrived') this.rest(worker);
    else if (result === 'blocked') {
      worker.moving = false;
      worker.readyAt = this.clock + rules.retryMs;
    }
  }

  private rest(worker: Worker): void {
    worker.terminal = worker.home;
    worker.action = 'idle';
    worker.readyAt = this.clock + rules.restMs;
    worker.moving = false;
    this.locate(worker);
  }

  private publish(): void {
    const views: FarmFarmerView[] = [];
    for (const worker of this.workers.values()) {
      const homeKey = worker.home.key;
      if (!this.visible.has(homeKey)) continue;
      views.push(Object.freeze({ id: `${homeKey}-0`, homeKey, action: this.sleeping ? 'sleeping' : worker.action, targetKey: worker.target?.key,
        position: worker.layout === this.layout ? worker.position : null,
        idlePhase: (this.clock % 1200) / 1200,
        walkPhase: !this.sleeping && worker.action !== 'working' && worker.moving && worker.trace
          ? (worker.travelled / (worker.trace.tile * .8)) % 1 : null,
        workProgress: !this.sleeping && worker.action === 'working' ? 1 - (worker.readyAt - this.clock) / rules.workMs : 0 }));
    }
    this.views = views.length ? Object.freeze(views) : emptyViews;
  }
}
