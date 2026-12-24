import { drawCropSprite, rounded } from './farmArt';
import { CROP_BY_ID, MAX_WAREHOUSE_TIER, MERGE_MILESTONES, QUALITY_INFO, WAREHOUSE_TIERS, type HarvestQuality, type WarehouseItem, type WarehouseTier } from './farmCatalog';
import { getFarmAssetRevision } from './farmSprites';
import { CRATE_WIDTH, CRATE_HEIGHT, WALL, FRAME_WIDTH, FRAME_HEIGHT, FRAME_X, FRAME_Y, paintCrateBack, paintCrateFront } from './farmCrateArt';
import type { FarmGame } from './farm';

export { CRATE_WIDTH, CRATE_HEIGHT };
const STEP = 1 / 120;
const MAX_SPEED = 760;
const GRAVITY = 690;
const ITERATIONS = 4;
const DEFAULT_HINT = '拖动作物，松手抛掷。同品种、同等级、同品质碰撞可合成。';

type Point = { x: number; y: number };
type Body = WarehouseItem & { x: number; y: number; vx: number; vy: number; radius: number; bounce: number; celebrate: number };
type Merge = (first: string, second: string, x: number, y: number) => WarehouseItem | undefined;

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

export class WarehousePhysics {
  private active: Body[] = [];
  private heldId = '';

  constructor(private merge: Merge) {}

  get bodies(): readonly Body[] { return this.active; }

  sync(items: readonly WarehouseItem[], reset = false): void {
    const current = new Map(reset ? [] : this.active.map((body) => [body.id, body]));
    this.active = items.map((item) => {
      const body = current.get(item.id);
      return body && body.tier === item.tier && body.quality === item.quality ? body : this.makeBody(item);
    });
    if (!this.active.some(({ id }) => id === this.heldId)) this.heldId = '';
  }

  positions() {
    return this.active.map(({ id, x, y }) => ({ id, x: x / CRATE_WIDTH, y: y / CRATE_HEIGHT }));
  }

  // A restored mid-flight drop should resume falling. A settled pile browsing
  // a handbook needs neither a physics tick nor a position checkpoint.
  hasUnsupportedBody(): boolean {
    const supported = new Set(this.active.filter(b => b.y + b.radius >= CRATE_HEIGHT - WALL - .8));
    for (const b of [...this.active].sort((a, b) => b.y - a.y)) {
      if (supported.has(b)) continue;
      const restsOnPile = [...supported].some(base => base.y > b.y &&
        Math.hypot(base.x - b.x, base.y - b.y) <= base.radius + b.radius + .8);
      if (!restsOnPile) return true;
      supported.add(b);
    }
    return false;
  }

  hitTest(x: number, y: number): Body | undefined {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const body = this.active[i];
      if ((body.x - x) ** 2 + (body.y - y) ** 2 <= body.radius ** 2) return body;
    }
  }

  grab(id: string): void {
    this.heldId = id;
  }

  moveGrab(x: number, y: number): void {
    const body = this.active.find(({ id }) => id === this.heldId);
    if (!body) return;
    body.x = x;
    body.y = y;
    body.vx = body.vy = 0;
    this.constrain(body);
  }

  release(vx = 0, vy = 0): void {
    const body = this.active.find(({ id }) => id === this.heldId);
    if (body) {
      body.vx = clamp(vx, -MAX_SPEED, MAX_SPEED);
      body.vy = clamp(vy, -MAX_SPEED, MAX_SPEED);
    }
    this.heldId = '';
  }

  shake(random = Math.random): void {
    for (const body of this.active) {
      if (body.id === this.heldId) continue;
      body.vx = (random() - 0.5) * 590;
      body.vy = -210 - random() * 330;
    }
  }

  step(): void {
    for (const body of this.active) {
      body.celebrate = Math.max(0, body.celebrate - STEP);
      if (body.id === this.heldId) continue;
      body.vx = clamp(body.vx * 0.996, -MAX_SPEED, MAX_SPEED);
      body.vy = clamp((body.vy + GRAVITY * STEP) * 0.998, -MAX_SPEED, MAX_SPEED);
      body.x += body.vx * STEP;
      body.y += body.vy * STEP;
      body.bounce = Math.max(0, body.bounce - STEP);
      this.constrain(body, true);
    }
    for (let pass = 0; pass < ITERATIONS; pass++) {
      for (let i = 0; i < this.active.length; i++) {
        for (let j = i + 1; j < this.active.length; j++) {
          if (this.collide(i, j)) j--;
        }
      }
      for (const body of this.active) this.constrain(body);
    }
  }

  private makeBody(item: WarehouseItem): Body {
    const body = { ...item, x: item.x * CRATE_WIDTH, y: item.y * CRATE_HEIGHT,
      radius: WAREHOUSE_TIERS[item.tier].radius * (item.quality === 'giant' ? 1.5 : 1),
      vx: 0, vy: 0, bounce: 0, celebrate: 0 };
    this.constrain(body);
    return body;
  }

  private constrain(body: Body, reflect = false): void {
    const min = WALL + body.radius;
    const maxX = CRATE_WIDTH - min;
    const maxY = CRATE_HEIGHT - min;
    if (reflect && (body.x < min || body.x > maxX)) body.vx *= -0.45;
    if (reflect && body.y < min) body.vy = Math.abs(body.vy) * 0.38;
    if (reflect && body.y > maxY) {
      body.vy = body.vy > 36 ? -body.vy * 0.36 : 0;
      body.vx *= 0.84;
    }
    body.x = clamp(body.x, min, maxX);
    body.y = clamp(body.y, min, maxY);
  }

  private collide(i: number, j: number): boolean {
    const a = this.active[i];
    const b = this.active[j];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const target = a.radius + b.radius;
    const distance2 = dx * dx + dy * dy;
    if (distance2 > target * target) return false;

    if (a.cropId === b.cropId && a.tier === b.tier && a.quality === b.quality && a.tier < MAX_WAREHOUSE_TIER) {
      const item = this.merge(a.id, b.id, (a.x + b.x) / (2 * CRATE_WIDTH), (a.y + b.y) / (2 * CRATE_HEIGHT));
      if (item) {
        const combined = this.makeBody(item);
        combined.vx = (a.vx + b.vx) / 2;
        combined.vy = Math.min(-100, (a.vy + b.vy) / 2);
        combined.bounce = 0.32;
        if (item.tier === MAX_WAREHOUSE_TIER) combined.celebrate = 2.4;
        if (this.heldId === a.id || this.heldId === b.id) this.heldId = '';
        this.active.splice(j, 1);
        this.active[i] = combined;
        this.pushNeighbors(combined);
        return true;
      }
    }

    const distance = Math.sqrt(distance2);
    const nx = distance > 1e-5 ? dx / distance : 1;
    const ny = distance > 1e-5 ? dy / distance : 0;
    const invA = this.heldId === a.id ? 0 : 1 / (a.radius * a.radius);
    const invB = this.heldId === b.id ? 0 : 1 / (b.radius * b.radius);
    const inverseMass = invA + invB;
    const separation = Math.max(0, target - distance - 0.06) / inverseMass;
    a.x -= nx * separation * invA;
    a.y -= ny * separation * invA;
    b.x += nx * separation * invB;
    b.y += ny * separation * invB;
    const speed = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (speed < 0) {
      const impulse = -1.22 * speed / inverseMass;
      const slip = (b.vy - a.vy) * nx - (b.vx - a.vx) * ny;
      const friction = clamp(-slip / inverseMass, -impulse * 0.16, impulse * 0.16);
      const ix = nx * impulse - ny * friction;
      const iy = ny * impulse + nx * friction;
      a.vx -= ix * invA;
      a.vy -= iy * invA;
      b.vx += ix * invB;
      b.vy += iy * invB;
    }
    return false;
  }

  private pushNeighbors(origin: Body): void {
    for (const body of this.active) {
      if (body === origin || body.id === this.heldId) continue;
      const dx = body.x - origin.x;
      const dy = body.y - origin.y;
      const distance = Math.hypot(dx, dy);
      const range = 90 + body.radius;
      if (distance >= range || distance < 1e-5) continue;
      const kick = 118 * (1 - distance / range) / distance;
      body.vx += dx * kick;
      body.vy += dy * kick;
    }
  }
}

export class FarmWarehouseView {
  readonly element = document.createElement('div');
  private canvas = document.createElement('canvas');
  private hint = document.createElement('p');
  private ctx = this.canvas.getContext('2d')!;
  private physics: WarehousePhysics;
  private source: readonly WarehouseItem[] | null = null;
  private reset = -1;
  private raf = 0;
  private lastFrame = 0;
  private remainder = 0;
  private lastSave = 0;
  private moving = false;
  private waiting: string[] = [];
  private nextDrop = 0;
  private back = document.createElement('canvas');
  private front = document.createElement('canvas');
  private artRevision = -1;
  private hover: Point | null = null;
  private drag: { pointer: number; offset: Point; last: Point; at: number; vx: number; vy: number } | null = null;

  constructor(private farm: FarmGame, onMerge: (item: WarehouseItem, milestone: boolean) => void) {
    this.physics = new WarehousePhysics((a, b, x, y) => {
      const source = this.farm.getWarehouseItems().find(item => item.id === a);
      const previous = source ? this.farm.getMergeRecord(source.cropId, source.quality) : 0;
      const item = this.farm.mergeWarehouseItems(a, b, x, y);
      if (item) {
        this.source = this.farm.getWarehouseItems();
        onMerge(item, item.tier > previous && MERGE_MILESTONES.some(tier => tier === item.tier));
      }
      return item;
    });
    this.element.className = 'kuro-farm-crate-viewport';
    this.canvas.setAttribute('aria-label', '合成木箱，拖动作物使同品种同等级同品质的作物碰撞');
    this.hint.className = 'kuro-farm-note kuro-farm-crate-hint';
    this.hint.textContent = DEFAULT_HINT;
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'crate-view-size';
    expand.dataset.action = 'crate-expand';
    this.element.append(this.canvas, this.hint, expand);
    this.canvas.addEventListener('pointerdown', (event) => this.startDrag(event));
    this.canvas.addEventListener('pointermove', (event) => this.movePointer(event));
    this.canvas.addEventListener('pointerup', (event) => this.endDrag(event.pointerId, event.timeStamp));
    this.canvas.addEventListener('pointercancel', (event) => this.endDrag(event.pointerId));
    this.canvas.addEventListener('lostpointercapture', (event) => this.endDrag(event.pointerId));
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; });
    window.addEventListener('pagehide', () => {
      if (!this.raf) return;
      this.flush();
    }, { capture: true }); // Flush positions before the engine saves and releases the writer lock.
  }

  start(): void {
    if (this.raf) return;
    this.lastFrame = this.remainder = 0;
    this.lastSave = performance.now();
    this.refreshItems();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (!this.raf) return;
    if (this.drag) {
      const { pointer } = this.drag;
      this.endDrag(pointer);
      if (this.canvas.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer);
    }
    this.hover = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.flush();
    this.farm.saveWarehousePositions();
  }

  flush(): void {
    this.refreshItems();
    if (this.moving) this.farm.moveWarehouseItems(this.physics.positions());
    this.source = this.farm.getWarehouseItems();
  }

  drop(id: string, quality: HarvestQuality, tier: WarehouseTier, quantity: number) {
    this.refreshItems();
    const previous = new Set(this.farm.getWarehouseItems().map(item => item.id));
    const result = this.farm.dropWarehouseStock(id, quality, tier, quantity);
    if (result.ok) {
      const added = this.farm.getWarehouseItems().filter(item => !previous.has(item.id));
      // Items are committed atomically by FarmGame. Only stagger their entrance
      // into the existing solver; queued items already count towards capacity.
      this.waiting.push(...added.slice(this.waiting.length ? 0 : 1).map(item => item.id));
      this.moving = true;
      this.nextDrop = performance.now() + 130;
      this.refreshItems();
    }
    return result;
  }

  shake(): void {
    this.moving = true;
    this.refreshItems();
    this.physics.shake();
  }

  private refreshItems(): void {
    const items = this.farm.getWarehouseItems();
    const reset = this.farm.getWarehouseReset();
    if (items === this.source && reset === this.reset) return;
    const restored = reset !== this.reset;
    if (restored) {
      this.waiting = items.filter(item => Math.abs(item.y - .1) < .00001).slice(1).map(item => item.id);
      this.nextDrop = performance.now() + 130;
      this.moving = false;
    }
    if (this.waiting.length) {
      const ids = new Set(items.map(item => item.id));
      this.waiting = this.waiting.filter(id => ids.has(id));
    }
    const waiting = new Set(this.waiting);
    this.physics.sync(waiting.size ? items.filter(item => !waiting.has(item.id)) : items, restored);
    if (restored) this.moving = !!waiting.size || this.physics.hasUnsupportedBody();
    if (!items.length) this.moving = false;
    this.source = items;
    this.reset = reset;
  }

  private frame = (now: number): void => {
    this.refreshItems();
    if (this.waiting.length && now >= this.nextDrop && this.farm.canPlay()) {
      this.waiting.shift();
      this.nextDrop = now + 130;
      this.source = null;
      this.refreshItems();
    }
    if (this.lastFrame && this.moving && this.farm.canPlay()) this.remainder += Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    while (this.remainder >= STEP) {
      this.physics.step();
      this.remainder -= STEP;
    }
    if (now - this.lastSave >= 750) {
      this.flush();
      this.lastSave = now;
    }
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw(): void {
    const width = Math.max(1, Math.round(this.canvas.clientWidth * (window.devicePixelRatio || 1)));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * (window.devicePixelRatio || 1)));
    const revision = getFarmAssetRevision();
    if (this.canvas.width !== width || this.canvas.height !== height || revision !== this.artRevision) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.artRevision = revision;
      for (const [layer, paint] of [[this.back, paintCrateBack], [this.front, paintCrateFront]] as const) {
        layer.width = width;
        layer.height = height;
        const painter = layer.getContext('2d')!;
        painter.scale(width / FRAME_WIDTH, height / FRAME_HEIGHT);
        painter.translate(FRAME_X, FRAME_Y);
        paint(painter);
      }
    }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.back, 0, 0);
    ctx.save();
    ctx.scale(width / FRAME_WIDTH, height / FRAME_HEIGHT);
    ctx.translate(FRAME_X, FRAME_Y);
    const hovered = this.hover ? this.physics.hitTest(this.hover.x, this.hover.y) : undefined;
    const bodies = this.physics.bodies;
    for (const body of bodies) {
      const pulse = body.bounce / .32;
      const radius = body.radius * (1 + .1 * Math.sin(pulse * Math.PI * 2) * pulse);
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.shadowColor = '#53301773';
      ctx.shadowBlur = 2;
      ctx.shadowOffsetY = 1;
      drawCropSprite(ctx, body.cropId, body.tier, radius * 2, body.quality, true);
      ctx.shadowBlur = ctx.shadowOffsetY = 0;
      ctx.shadowColor = 'transparent';
      if (body.celebrate > 0) {
        const life = body.celebrate / 2.4;
        const travel = 1 - life;
        ctx.globalAlpha = Math.min(1, life * 1.8);
        ctx.strokeStyle = body.quality === 'shiny' ? '#e4c6ff' : '#ffe39a';
        ctx.lineWidth = 2.5 * life + .6;
        ctx.beginPath();
        ctx.arc(0, 0, radius + 8 + 22 * travel, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 16; i++) {
          const angle = i * Math.PI / 8 + .16;
          const distance = radius + 11 + travel * (24 + i % 3 * 7);
          const x = Math.cos(angle) * distance;
          const y = Math.sin(angle) * distance;
          const ray = 2.8 + (i % 3) * 1.2;
          ctx.fillStyle = i % 3 === 0 ? '#fffdf0' : body.quality === 'shiny' ? '#d9a5ff' : '#ffd166';
          ctx.beginPath();
          ctx.moveTo(x, y - ray * 1.6);
          ctx.lineTo(x + ray * .45, y - ray * .45);
          ctx.lineTo(x + ray * 1.6, y);
          ctx.lineTo(x + ray * .45, y + ray * .45);
          ctx.lineTo(x, y + ray * 1.6);
          ctx.lineTo(x - ray * .45, y + ray * .45);
          ctx.lineTo(x - ray * 1.6, y);
          ctx.lineTo(x - ray * .45, y - ray * .45);
          ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (pulse > 0 || body === hovered) {
        ctx.strokeStyle = body === hovered ? '#fff5bc' : `rgba(255,223,133,${pulse})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0,0,radius + 1.6,0,Math.PI * 2); ctx.stroke();
        if (pulse > 0) {
          ctx.fillStyle = `rgba(255,232,165,${pulse})`;
          for (let i = 0; i < 6; i++) {
            const angle = i * Math.PI / 3 + .4;
            const distance = radius + 5 + 14 * (1 - pulse);
            ctx.fillRect(Math.cos(angle)*distance, Math.sin(angle)*distance, 2.5, 2.5);
          }
        }
      }
      ctx.restore();
    }
    // Paint the hovered label first. In a pile, omit badges that would cover
    // another fruit or a previously placed badge. Hover always reveals details.
    const badges: Point[] = [];
    const priority = hovered ? [hovered, ...bodies.filter(body => body !== hovered)] : bodies;
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (const body of priority) {
      const x = clamp(body.x, WALL + 19, CRATE_WIDTH - WALL - 19);
      const y = Math.max(19, body.y - body.radius - 7);
      if (body !== hovered && (badges.some(p => Math.abs(p.x-x) < 37 && Math.abs(p.y-y) < 14)
        || bodies.some(other => other !== body && Math.hypot(Math.max(0, Math.abs(other.x-x)-17), Math.max(0, Math.abs(other.y-y)-6)) < other.radius*.9))) continue;
      badges.push({x,y});
      const halfWidth = body.tier >= 10 ? 18 : 14;
      rounded(ctx,x-halfWidth,y-6.5,halfWidth*2,13,6);
      ctx.fillStyle = body.tier >= 10 ? WAREHOUSE_TIERS[body.tier].ring : '#ffedc3'; ctx.fill();
      ctx.strokeStyle = '#a16b39'; ctx.lineWidth = .8; ctx.stroke();
      ctx.fillStyle = '#604022'; ctx.fillText('Lv.' + body.tier, x, y + .5);
    }
    ctx.restore();
    ctx.drawImage(this.front, 0, 0);
    const text = hovered
      ? `${CROP_BY_ID.get(hovered.cropId)!.name} · Lv.${hovered.tier} · ${QUALITY_INFO[hovered.quality].name} · 估值 ${this.farm.getWarehousePrice(hovered)} 金`
      : DEFAULT_HINT;
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.canvas.style.cursor = this.drag ? 'grabbing' : hovered ? 'grab' : 'default';
  }

  private pointer(event: PointerEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width) * FRAME_WIDTH - FRAME_X,
      y: (event.clientY - rect.top) / Math.max(1, rect.height) * FRAME_HEIGHT - FRAME_Y,
    };
  }

  private startDrag(event: PointerEvent): void {
    if (event.button !== 0 || this.drag || !this.farm.canPlay()) return;
    const point = this.pointer(event);
    const body = this.physics.hitTest(point.x, point.y);
    if (!body) return;
    this.drag = { pointer: event.pointerId, offset: { x: body.x - point.x, y: body.y - point.y },
      at: event.timeStamp, last: point, vx: 0, vy: 0 };
    this.moving = true;
    this.physics.grab(body.id);
    this.canvas.setPointerCapture(event.pointerId);
  }

  private movePointer(event: PointerEvent): void {
    const point = this.pointer(event);
    this.hover = point;
    const drag = this.drag;
    if (drag?.pointer !== event.pointerId) return;
    const elapsed = Math.max(0.008, (event.timeStamp - drag.at) / 1000);
    drag.vx = 0.25 * drag.vx + 0.75 * (point.x - drag.last.x) / elapsed;
    drag.vy = 0.25 * drag.vy + 0.75 * (point.y - drag.last.y) / elapsed;
    drag.last = point;
    drag.at = event.timeStamp;
    this.physics.moveGrab(point.x + drag.offset.x, point.y + drag.offset.y);
  }

  private endDrag(pointer: number, time?: number): void {
    const drag = this.drag;
    if (drag?.pointer !== pointer) return;
    if (time !== undefined && time - drag.at <= 100) this.physics.release(drag.vx, drag.vy);
    else this.physics.release();
    this.drag = null;
  }
}
