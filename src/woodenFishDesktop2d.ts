import type {
  Fishing2DHook,
  Fishing2DPose,
  Fishing2DRenderContext,
  KuroCatEngine,
} from './catEngine';
import { t } from './i18n';
import { playWoodenFishKnock } from './woodenFishSound';
import { dockWoodenFishToolbar, resetWoodenFishToolbar } from './woodenFishToolbar';

/**
 * 桌面敲木鱼场景（2D）。
 * 复用 Fishing2DHook：与出海钓鱼共用同一槽位，二者互斥。
 * 猫本体（当前皮肤）由 KuroCatEngine 正常渲染，本模块只负责：
 *  - step() 每帧驱动敲击节奏 + 让猫低头看木鱼（headTilt / eyeLook）
 *  - drawForeground 画木鱼、木槌、功德粒子
 *  - drawArm 通过 RenderContext 提供的钩子画猫爪 down-stroke
 */

export interface WoodenFishCallbacks {
  onExitRequested(): void;
  isSoundMuted(): boolean;
  getSoundVolume(): number;
  isPrivacyActive(): boolean;
  onMeritChange?(merit: number, total: number): void;
}

export interface WoodenFishSnapshot {
  active: boolean;
  todayMerit: number;
  totalMerit: number;
  combo: number;
  keysPerMerit: number;
  autoFromKeys: boolean;
}

const STORAGE_KEY = 'kurocat-wooden-fish-v1';
// 木槌握点到槌头的长度（逻辑像素，固定值）与 柄相对落点的仰角
const MALLET_LEN = 64;
const GRIP_ANG = (28 * Math.PI) / 180;

function loadSnapshot(): WoodenFishSnapshot {
  const base: WoodenFishSnapshot = {
    active: false,
    todayMerit: 0,
    totalMerit: 0,
    combo: 0,
    keysPerMerit: 50,
    autoFromKeys: true,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const o = JSON.parse(raw) as Partial<WoodenFishSnapshot>;
    return {
      ...base,
      todayMerit: Math.max(0, Number(o.todayMerit) || 0),
      totalMerit: Math.max(0, Number(o.totalMerit) || 0),
      keysPerMerit: Math.max(10, Math.min(500, Number(o.keysPerMerit) || 50)),
      autoFromKeys: o.autoFromKeys !== false,
    };
  } catch {
    return base;
  }
}

function saveSnapshot(s: WoodenFishSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private mode / quota — merit stays in memory */
  }
}

/** 原木鱼侧面轮廓（含右侧开口的弧形鱼口缺口）；dy 为向下偏移（用于画木质厚度） */
function fishSilhouettePath(
  ctx: CanvasRenderingContext2D,
  map: (px: number, py: number) => [number, number],
  dy: number,
): void {
  const p = (x: number, y: number): [number, number] => map(x, y + dy);
  ctx.beginPath();
  ctx.moveTo(...p(198, 470));
  ctx.bezierCurveTo(...p(235, 420), ...p(262, 330), ...p(330, 215));   // 背部上行
  ctx.bezierCurveTo(...p(400, 110), ...p(470, 82), ...p(560, 95));      // 上颚圆顶
  ctx.bezierCurveTo(...p(650, 108), ...p(735, 150), ...p(783, 215));   // 上颚右尖
  ctx.lineTo(...p(785, 236));
  ctx.bezierCurveTo(...p(690, 268), ...p(560, 296), ...p(445, 322)); // 鱼口上沿
  ctx.bezierCurveTo(...p(405, 332), ...p(372, 352), ...p(370, 382));    // 圆头端
  ctx.bezierCurveTo(...p(368, 410), ...p(396, 416), ...p(430, 404));
  ctx.bezierCurveTo(...p(540, 374), ...p(680, 320), ...p(802, 280));    // 鱼口下沿
  ctx.bezierCurveTo(...p(822, 345), ...p(816, 440), ...p(765, 500));   // 下颚右缘
  ctx.bezierCurveTo(...p(700, 548), ...p(600, 568), ...p(510, 562));    // 底部
  ctx.bezierCurveTo(...p(410, 556), ...p(345, 520), ...p(295, 496));
  ctx.bezierCurveTo(...p(265, 483), ...p(250, 500), ...p(225, 492));    // 尾柄下方
  ctx.bezierCurveTo(...p(205, 486), ...p(196, 478), ...p(198, 470));    // 尾柄尖
  ctx.closePath();
}


type FloatItem = { x: number; y: number; life: number; text: string };
type Ripple = { r: number; life: number };
type Spark = { dx: number; dy: number; vx: number; vy: number; life: number; size: number };

export class DesktopWoodenFishController2D {
  private readonly engine: KuroCatEngine;
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;
  private readonly topBarEl: HTMLElement;
  private readonly callbacks: WoodenFishCallbacks;

  private active = false;
  private disposed = false;
  private snap: WoodenFishSnapshot = loadSnapshot();

  // 敲击动画状态
  private knockClock = 0;       // 自上次敲击起的秒数
  private knockInterval = 1.15; // 自动挂机敲击间隔（秒）
  private autoKnock = true;     // 挂机自动敲；击键会加速
  private lastKeyCount = 0;
  private pendingKeyMerit = 0;
  private fishBob = 0;          // 木鱼受击下压
  private malletAngle = 0;      // 木槌角度
  private gaze = 0;             // 猫看向木鱼的下视强度
  private elapsed = 0;          // 场景累计秒数（尾巴摆动相位）
  private floats: FloatItem[] = [];
  private ripples: Ripple[] = [];
  private sparks: Spark[] = [];

  // HUD DOM
  private meritPill: HTMLSpanElement | null = null;
  private comboPill: HTMLSpanElement | null = null;

  private readonly onHudPointerDown = (ev: PointerEvent) => {
    if (!this.active || ev.button !== 0) return;
    // 仅点在猫胸前木鱼所在区域才敲（画面下半中央），避免误触顶部退出/拖动
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;
    const relX = (ev.clientX - rect.left) / rect.width;
    const relY = (ev.clientY - rect.top) / rect.height;
    if (relX < 0.12 || relX > 0.88 || relY < 0.5 || relY > 0.92) return;
    ev.stopPropagation();
    this.knock(true);
  };

  constructor(
    engine: KuroCatEngine,
    hudCanvas: HTMLCanvasElement,
    topBarEl: HTMLElement,
    callbacks: WoodenFishCallbacks,
  ) {
    this.engine = engine;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d')!;
    this.topBarEl = topBarEl;
    this.callbacks = callbacks;
    this.buildToolbar();
  }

  public isActive(): boolean { return this.active; }
  public getSnapshot(): WoodenFishSnapshot { return { ...this.snap }; }

  public start(): void {
    if (this.disposed || this.active) return;
    this.active = true;
    this.snap.active = true;
    this.knockClock = 0;
    this.hudCanvas.classList.remove('hidden');
    this.hudCanvas.style.pointerEvents = 'auto';
    this.topBarEl.classList.remove('hidden');
    this.hudCanvas.addEventListener('pointerdown', this.onHudPointerDown);
    // 进入场景立即敲一次（欢迎动作，同时验证 hook 已生效）
    this.knock(false);
    this.syncToolbar();
    this.emit();
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.snap.active = false;
    this.hudCanvas.removeEventListener('pointerdown', this.onHudPointerDown);
    this.hudCtx.clearRect(0, 0, this.hudCanvas.width, this.hudCanvas.height);
    this.hudCanvas.classList.add('hidden');
    this.hudCanvas.style.pointerEvents = '';
    this.topBarEl.classList.add('hidden');
    resetWoodenFishToolbar(this.topBarEl);
    this.engine.setFishing2DHook(null);
    saveSnapshot(this.snap);
    this.emit();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.topBarEl.innerHTML = '';
  }

  /** 击键计数变化时由 main.ts 调用；累计到阈值折算一次功德。 */
  public onTypingActivity(keysToday: number): void {
    if (!this.active) return;
    if (keysToday < this.lastKeyCount) this.lastKeyCount = keysToday; // 跨天重置
    const delta = keysToday - this.lastKeyCount;
    if (delta <= 0) return;
    this.lastKeyCount = keysToday;
    if (!this.snap.autoFromKeys) return;
    this.pendingKeyMerit += delta;
    while (this.pendingKeyMerit >= this.snap.keysPerMerit) {
      this.pendingKeyMerit -= this.snap.keysPerMerit;
      this.knock(false, true);
    }
  }

  public setAutoFromKeys(on: boolean): void {
    this.snap.autoFromKeys = on;
    this.syncToolbar();
    saveSnapshot(this.snap);
  }

  public setKeysPerMerit(n: number): void {
    this.snap.keysPerMerit = Math.max(10, Math.min(500, Math.round(n)));
    this.syncToolbar();
    saveSnapshot(this.snap);
  }

  /** 由 main.ts 在开启场景时把 3D 引擎挂上钩子。 */
  public attachHook(): void {
    const hook: Fishing2DHook = {
      catOffsetY: -26,
      noBlink: true, // 专注敲木鱼，全程睁眼（不自动眨眼、不慢眨）
      step: (dt) => this.step(dt),
      drawBackground: (rc) => this.drawBackground(rc),
      drawHeadOverlay: (rc) => this.drawHeadOverlay(rc),
      drawForeground: (rc) => this.drawForeground(rc),
    };
    this.engine.setFishing2DHook(hook);
  }

  public detachHook(): void {
    this.engine.setFishing2DHook(null);
  }

  private emit(): void {
    this.callbacks.onMeritChange?.(this.snap.todayMerit, this.snap.totalMerit);
  }

  private knock(manual: boolean, fromKeys = false): void {
    this.knockClock = 0;
    this.fishBob = 1;
    this.malletAngle = 1;
    this.snap.todayMerit += 1;
    this.snap.totalMerit += 1;
    this.snap.combo += 1;
    playWoodenFishKnock(this.callbacks.getSoundVolume(), this.callbacks.isSoundMuted());
    const label = fromKeys ? t('woodenFish.float_key') : t('woodenFish.float');
    this.floats.push({ x: 0.5 + (Math.random() - 0.5) * 0.06, y: 0.5, life: 1, text: label });
    this.ripples.push({ r: 0, life: 1 });
    // 金光爆发：从鱼心向外放射的金色粒子
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 0.5 + Math.random() * 0.9;
      this.sparks.push({
        dx: 0, dy: 0,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7 - 0.35,
        life: 1, size: 1.5 + Math.random() * 2.4,
      });
    }
    if (this.floats.length > 12) this.floats.shift();
    if (this.ripples.length > 8) this.ripples.shift();
    if (this.sparks.length > 60) this.sparks.splice(0, this.sparks.length - 60);
    this.syncToolbar();
    saveSnapshot(this.snap);
    this.emit();
  }

  private step(dt: number): Fishing2DPose | void {
    if (!this.active) return;
    const d = Math.min(0.05, Math.max(0, dt));
    this.elapsed += d;
    this.knockClock += d;
    this.fishBob = Math.max(0, this.fishBob - d * 5.2);
    this.malletAngle = Math.max(0, this.malletAngle - d * 4.6);
    this.gaze = Math.min(1, this.gaze + d * 2.2);

    // 挂机自动敲（击键会重置计时从而加速）
    if (this.autoKnock && this.knockClock >= this.knockInterval) {
      this.knock(false);
    }

    for (const f of this.floats) { f.y -= d * 0.22; f.life -= d * 1.05; }
    this.floats = this.floats.filter((f) => f.life > 0);
    for (const r of this.ripples) { r.r += d * 0.55; r.life -= d * 1.35; }
    this.ripples = this.ripples.filter((r) => r.life > 0);
    // 金光粒子：外抛 + 轻微下落
    for (const s of this.sparks) {
      s.dx += s.vx * d * 60;
      s.dy += s.vy * d * 60;
      s.vy += d * 1.4;
      s.life -= d * 1.7;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);

    return {
      // 不覆盖 eyeLookX/eyeLookY/faceTurnX：让引擎自身的视线跟随（鼠标）继续生效
      headTilt: 0.16 * this.gaze + Math.sin(this.knockClock * 2) * 0.008 + this.fishBob * 0.05,
      happy: this.fishBob > 0.6,
      curious: 0.25 * this.gaze,
      hopY: -this.fishBob * 2.4,
      tailBoost: 0.35 + this.fishBob * 0.65 + Math.sin(this.elapsed * 1.3) * 0.1,
    };
  }

  // 木鱼坐标：猫腹前方（脚上方约 55px），双手够得到；与 2D 钓鱼同一逻辑坐标系
  private fishCenter(rc: Fishing2DRenderContext): { x: number; y: number; rx: number; ry: number } {
    return {
      x: rc.catCenterX - rc.logicalW * 0.055,
      y: rc.catBaseY + rc.catShiftY - 55 + this.fishBob * 3,
      rx: 36,
      ry: 29 + this.fishBob * 1.5,
    };
  }

  private drawBackground(_rc: Fishing2DRenderContext): void {
    // 背景保持干净：不画常驻的烛光、蒲团光圈和香烟，只保留敲击反馈（涟漪、飘字）
  }

  private drawHeadOverlay(_rc: Fishing2DRenderContext): void {
    // 头顶功德光环已移除（用户要求）：敲击反馈只留涟漪 + 功德飘字
  }

  private drawForeground(rc: Fishing2DRenderContext): void {
    if (!this.active) return;
    const { ctx } = rc;
    const f = this.fishCenter(rc);
    const push = this.fishBob * 4;
    this.dockToolbar(rc);

    // 木槌几何（先算好，便于把双臂画在鱼身之前）
    const hitX = f.x + f.rx * 0.46, hitY = f.y - f.ry * 0.66; // 落在上颚圆顶右侧
    // 握点：木槌长度固定（不随木鱼缩放），柄自落点向右下伸出，猫爪握在柄的底端
    const gripX = hitX + MALLET_LEN * Math.cos(GRIP_ANG);
    const gripY = hitY + MALLET_LEN * Math.sin(GRIP_ANG);
    // 抬起位置：以握点为圆心，落击方向向上抬 45°、半径不变（挥槌幅度恒定 45°）
    const swingRad = (45 * Math.PI) / 180;
    const hitAng = Math.atan2(-(hitY - gripY), hitX - gripX);
    const hitR = Math.hypot(hitX - gripX, hitY - gripY);
    const liftX = gripX + hitR * Math.cos(hitAng - swingRad);
    const liftY = gripY - hitR * Math.sin(hitAng - swingRad);
    const t = this.malletAngle; // 1=刚落击, 0=抬起
    const headX = liftX + (hitX - liftX) * t;
    const headY = liftY + (hitY - liftY) * t;
    // 柄向单位向量（握点 = 柄底端，柄止于握点）
    const ux = (headX - gripX) / hitR, uy = (headY - gripY) / hitR;

    // 涟漪（木鱼受击扩散）
    for (const rp of this.ripples) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, rp.life) * 0.45;
      ctx.strokeStyle = '#d9a441';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y + f.ry, f.rx * (0.5 + rp.r), (f.ry * 0.3) * (0.5 + rp.r), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 双臂画在鱼身之前：左爪托底、右爪握槌（避免黑色手臂盖住木鱼）
    const supportX = f.x - f.rx * 0.72;
    const supportY = f.y + f.ry * 0.42;
    if (typeof rc.drawArm === 'function') {
      rc.drawArm('left', rc.leftShoulder.x, rc.leftShoulder.y, supportX, supportY, 0.25);
      rc.drawArm('right', rc.rightShoulder.x, rc.rightShoulder.y, gripX, gripY, 0.35);
    }

    // ===== 木鱼本体（团鱼形/鳖形法器：昂首缩尾、背部斜坡、正前方横开长条鱼口、朱漆描金） =====
    ctx.save();
    ctx.translate(0, push);
    // 受击 squash：横向微胀、纵向压缩（弹性手感）
    const sq = this.fishBob;
    ctx.translate(f.x, f.y);
    ctx.scale(1 + sq * 0.07, 1 - sq * 0.09);
    ctx.translate(-f.x, -f.y);
    const RX = f.rx, RY = f.ry;

    // 蒲团座垫：木鱼下的圆形织垫（藏青布面 + 金线滚边 + 编织纹）
    ctx.save();
    // 座垫上沿藏在鱼身后面，木鱼坐在垫上而不是悬在垫上方
    ctx.translate(f.x, f.y + RY * 1.1);
    ctx.fillStyle = '#2c3a54';
    ctx.beginPath(); ctx.ellipse(0, 0, RX * 1.06, RY * 0.30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(226,184,104,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, RX * 1.0, RY * 0.26, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,140,180,0.5)'; ctx.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(i * RX * 0.26, -RY * 0.2); ctx.lineTo(i * RX * 0.26, RY * 0.2); ctx.stroke();
    }
    ctx.restore();

    // 座垫阴影
    ctx.fillStyle = 'rgba(50,28,12,0.22)';
    ctx.beginPath(); ctx.ellipse(f.x, f.y + RY * 0.86, RX * 0.8, RY * 0.12, 0, 0, Math.PI * 2); ctx.fill();

    // ===== 木鱼本体：参照侧面轮廓图（尾柄在左下、圆鼓上颚、弧形长缝鱼口、天然浅木纹） =====
    // 轮廓坐标取自 1080×640 参考图（中心 507,330），按木鱼半径等比缩放
    const S = f.rx * 2 / 620;
    const map = (px: number, py: number): [number, number] => [f.x + (px - 507) * S, f.y + (py - 330) * S];

    // 鱼口缝隙内部（深色凹槽），先铺底，避免缝隙透出猫身
    ctx.save();
    ctx.fillStyle = '#3a1d0c';
    ctx.beginPath();
    ctx.moveTo(...map(785, 236));
    ctx.bezierCurveTo(...map(690, 268), ...map(560, 296), ...map(445, 322));
    ctx.bezierCurveTo(...map(405, 332), ...map(372, 352), ...map(370, 382));
    ctx.bezierCurveTo(...map(368, 410), ...map(396, 416), ...map(430, 404));
    ctx.bezierCurveTo(...map(540, 374), ...map(680, 320), ...map(802, 280));
    ctx.closePath(); ctx.fill();
    ctx.restore();

    // 木质厚度（向下偏移的深木色侧边）
    ctx.save();
    fishSilhouettePath(ctx, map, 10);
    ctx.fillStyle = '#c08a52';
    ctx.fill();
    ctx.restore();

    // 鱼身：浅木色渐变（左上受光偏亮、右下偏暗）
    const g = ctx.createLinearGradient(f.x - RX, f.y - RY, f.x + RX * 0.7, f.y + RY);
    g.addColorStop(0, '#f4dfb4');
    g.addColorStop(0.5, '#e9c08a');
    g.addColorStop(1, '#d6a067');
    ctx.fillStyle = g;
    fishSilhouettePath(ctx, map, 0);
    ctx.fill();
    ctx.strokeStyle = '#b3763f'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();

    // 木纹：卡通式粗纹——上颚 3 道、下颚 2 道，圆头、简洁（贴近小猫的大色块平涂风）
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(186,120,66,0.5)'; ctx.lineWidth = 2.2;
    for (const [a, b, c] of [
      [[345, 330], [440, 190], [620, 150]],
      [[450, 296], [540, 236], [715, 194]],
      [[440, 448], [600, 398], [780, 324]],
      [[476, 492], [612, 446], [748, 394]],
    ]) {
      const [p0, p1, p2] = [map(a[0], a[1]), map(b[0], b[1]), map(c[0], c[1])];
      ctx.beginPath(); ctx.moveTo(...p0); ctx.quadraticCurveTo(...p1, ...p2); ctx.stroke();
    }
    // 上颚一道浅色纹
    ctx.strokeStyle = 'rgba(255,243,218,0.6)'; ctx.lineWidth = 1.6;
    {
      const [p0, p1, p2] = [map(388, 302), map(478, 172), map(650, 134)];
      ctx.beginPath(); ctx.moveTo(...p0); ctx.quadraticCurveTo(...p1, ...p2); ctx.stroke();
    }
    ctx.restore();

    // 鱼口下唇受光亮边（缝隙下沿的浅色木面）
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fbf0d4'; ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(...map(434, 405));
    ctx.quadraticCurveTo(...map(560, 362), ...map(802, 282));
    ctx.stroke();
    ctx.restore();

    // 上颚柔光（哑光，无高光点）
    ctx.fillStyle = 'rgba(255,248,228,0.3)';
    ctx.beginPath();
    ctx.ellipse(f.x + (455 - 507) * S, f.y + (175 - 330) * S, 150 * S, 44 * S, -0.5, 0, Math.PI * 2); ctx.fill();

    ctx.restore();

    // 左爪盖在鱼身托点
    if (typeof rc.drawFishingHandOverlay === 'function') {
      rc.drawFishingHandOverlay('left', supportX, supportY);
    }

    // ===== 木槌：柄 + 槌头，绕右爪握点摆动（几何已在鱼身之前算好） =====
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#9a6636'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(gripX, gripY); ctx.lineTo(headX, headY); ctx.stroke();
    ctx.strokeStyle = 'rgba(58,31,15,0.5)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(gripX + 1.5, gripY); ctx.lineTo(headX + 1.5, headY); ctx.stroke();
    // 槌头：圆球（左上受光，哑光）
    ctx.save();
    ctx.translate(headX, headY);
    const HR = 8;
    const g2 = ctx.createRadialGradient(-HR * 0.35, -HR * 0.4, HR * 0.15, 0, 0, HR);
    g2.addColorStop(0, '#d9a874'); g2.addColorStop(0.65, '#a86c3a'); g2.addColorStop(1, '#7d4a24');
    ctx.fillStyle = g2; ctx.strokeStyle = '#3a1f0f'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, 0, HR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();

    // 右爪盖在握点上 → 视觉上"拿住木棍"。
    // 只能用极短臂/小爪：整条 drawArm 的 paw 半径约 15px，会把柄身与柄尾一并吞掉，
    // 木槌看起来「插进胳膊后面」。
    // pawR = 爪的视觉半径，决定柄补画段从爪外多少距离开始（避免断裂或压进爪里）
    const pawR = typeof rc.drawFishingHandOverlay === 'function' ? 9 : 15;
    if (typeof rc.drawFishingHandOverlay === 'function') {
      rc.drawFishingHandOverlay('right', gripX, gripY);
    } else if (typeof rc.drawArm === 'function') {
      rc.drawArm('right', gripX - ux * 4, gripY - uy * 4, gripX + ux * 2, gripY + uy * 2, 0.9);
    }

    // 爪覆盖握点附近后，只补画柄从爪上方伸向槌头的一段 → 读作「爪握住柄的底端」，
    // 爪下方不再露出柄尾（用户要求柄止于握点）。
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#9a6636'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(gripX + ux * pawR, gripY + uy * pawR); ctx.lineTo(headX, headY); ctx.stroke();
    ctx.restore();

    // 金光爆发粒子（敲击瞬间自鱼心向外放射）
    for (const s of this.sparks) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, s.life) * 0.9;
      const sx = f.x + s.dx, sy = f.y + s.dy;
      const gg = ctx.createRadialGradient(sx, sy, 0, sx, sy, s.size * 3);
      gg.addColorStop(0, 'rgba(255,230,150,1)');
      gg.addColorStop(0.5, 'rgba(226,184,104,0.7)');
      gg.addColorStop(1, 'rgba(226,184,104,0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(sx, sy, s.size * 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 功德飘字
    for (const fl of this.floats) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fl.life * 1.4));
      ctx.font = 'bold 18px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#d9a441';
      ctx.strokeStyle = 'rgba(255,253,245,0.9)';
      ctx.lineWidth = 4;
      const tx = f.x + f.rx * 2.6 + (fl.x - 0.5) * 30;
      ctx.strokeText(fl.text, tx, fl.y * rc.logicalH);
      ctx.fillText(fl.text, tx, fl.y * rc.logicalH);
      ctx.restore();
    }
  }

  /** 工具栏停在猫脚下，并限制在窗口可点击的轮廓范围内（否则点击会穿透到桌面）。 */
  private dockToolbar(rc: Fishing2DRenderContext): void {
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;
    const t = this.engine.getLogicalViewportTransform();
    const dpr = Math.max(0.5, t.dpr);
    const k = t.uniformScale / dpr;
    const ox = t.offsetX / dpr;
    const oy = t.offsetY / dpr;
    const lw = rc.logicalW * k;
    const lh = rc.logicalH * k;
    dockWoodenFishToolbar(
      this.topBarEl,
      { left: ox + lw * 0.06, right: ox + lw * 0.95, top: oy + lh * 0.66, bottom: oy + lh * 0.94 },
      ox + rc.catCenterX * k,
      oy + (rc.catBaseY + rc.catShiftY) * k + 8,
    );
  }

  private buildToolbar(): void {
    this.topBarEl.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'kc-wf-topbar-inner';

    const merit = document.createElement('span');
    merit.className = 'kc-wf-pill kc-wf-pill-merit';
    merit.textContent = t('woodenFish.merit', { n: 0 });
    merit.style.transition = 'transform 0.18s ease-out';
    this.meritPill = merit;

    const combo = document.createElement('span');
    combo.className = 'kc-wf-pill kc-wf-pill-combo';
    combo.textContent = t('woodenFish.combo', { n: 0 });
    this.comboPill = combo;

    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'kc-wf-pill kc-wf-btn kc-wf-btn-exit';
    exitBtn.title = t('woodenFish.exit');
    exitBtn.textContent = t('woodenFish.exit');
    exitBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onExitRequested();
    });

    bar.append(merit, combo, exitBtn); // 击键折算开关在菜单「敲木鱼设置」里，工具栏保持精简
    this.topBarEl.appendChild(bar);
  }

  private syncToolbar(): void {
    if (this.meritPill) {
      this.meritPill.textContent = t('woodenFish.merit', { n: this.snap.todayMerit });
      // 敲击弹跳：先放大再靠 transition 回弹
      this.meritPill.style.transform = 'scale(1.16)';
      const pill = this.meritPill;
      requestAnimationFrame(() => { pill.style.transform = ''; });
    }
    if (this.comboPill) this.comboPill.textContent = t('woodenFish.combo', { n: this.snap.combo });
  }
}
