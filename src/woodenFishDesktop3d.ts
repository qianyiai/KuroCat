import * as THREE from 'three';
import { approach, clamp, mix, smoothstep } from './keyboard3d';
import type { KuroCatEngine3D } from './catEngine3d';
import { t } from './i18n';
import { playWoodenFishKnock } from './woodenFishSound';
import { dockWoodenFishToolbar, resetWoodenFishToolbar } from './woodenFishToolbar';

/**
 * 桌面敲木鱼场景（3D）。
 * 与 2D 版共用 localStorage / 功德快照 / 回调接口，接口名对齐 DesktopWoodenFishController2D。
 * 通过 engine3d.setExternalRenderHook 每帧驱动：
 *  - 猫本体低头看木鱼、双爪托鱼/举槌
 *  - 3D 原木鱼形木鱼（圆身平底 + 分叉鱼尾 + 弧形长缝鱼口，天然木纹）+ 长柄圆头木槌
 *  - 功德飘字（投影到 HUD canvas）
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

function loadSnapshot(): WoodenFishSnapshot {
  const base: WoodenFishSnapshot = {
    active: false, todayMerit: 0, totalMerit: 0, combo: 0, keysPerMerit: 50, autoFromKeys: true,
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
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

interface EngineInternals3D {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  catRoot: THREE.Group;
  headMount: THREE.Group;
  homePos: THREE.Vector3;
  camAnchor: THREE.Vector3;
  desk: { deskGroup: THREE.Group };
  bend: { x: number; z: number; squash: number; bellySwell: number };
  headRot: { pitch: number; yaw: number; roll: number };
  ears: Array<{ group: THREE.Group; s: -1 | 1; tilt: number }>;
  blushMat: THREE.MeshBasicMaterial;
  arms: Array<{
    s: -1 | 1;
    limb: { update(point: (t: number, out: THREE.Vector3) => void, radius: (t: number) => number): void };
    paw: THREE.Mesh;
    shoulderLocal: THREE.Vector3;
    shoulder: THREE.Vector3;
    c1: THREE.Vector3;
    c2: THREE.Vector3;
    hand: THREE.Vector3;
  }>;
  tailPhase: number;
  orbitAzimuthTarget: number;
  orbitElevTarget: number;
  renderScale: number;
  lastCamKey: string;
  lastInput: number;
  elapsed: number;
  attachLocal(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
  deformCatBody(): void;
  placeHeadAndCollar(): void;
  wakeRendering?(): void;
  isHandoverActive?(): boolean;
  cancelHandover?(): void;
}

// =============================================================================
// 3D 木鱼世界：馒头圆鼓形木鱼 + 细杆圆头木槌，朱红漆描金
// =============================================================================

// 木鱼整体缩放：对齐 2D 比例（避免 3D 圆鼓体积在胸前显大）
const FISH_SCALE = 0.72;
// 挥槌幅度：抬起方向相对落击方向向上抬的角度
const SWING_RAD = (45 * Math.PI) / 180;
// 木槌柄长（木鱼局部坐标）：握点(柄底端) → 槌头中心；= 握点到鱼口的距离 + 槌头半径的一半
const MALLET_LEN = 0.58;
// 握点（木鱼局部坐标）：鱼口右侧同高、略偏前；猫爪握住柄的底端
const GRIP_LOCAL = new THREE.Vector3(0.68, 0.12, 0.22);
// 鱼口落点（木鱼局部坐标）
const MOUTH_LOCAL = new THREE.Vector3(0.12, 0.2, 0.26);

class WoodenFishWorld3D {
  public readonly root = new THREE.Group();
  private readonly fishPivot = new THREE.Group();
  private readonly malletPivot = new THREE.Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly scene: THREE.Scene;

  // 木鱼局部锚点（相对猫 homePos 的世界偏移）
  public readonly center = new THREE.Vector3();
  public readonly leftPaw = new THREE.Vector3();
  public readonly rightGrip = new THREE.Vector3();
  public readonly malletHead = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.add(this.fishPivot, this.malletPivot);
    this.buildFish();
    this.buildCushion();
    this.buildMallet();
    this.buildLight();
    this.root.visible = false;
    this.scene.add(this.root);
  }

  private buildCushion(): void {
    // 蒲团座垫：木鱼下的扁圆织垫（藏青布面 + 金线滚边）
    const cushionMat = this.track(new THREE.MeshStandardMaterial({
      color: '#2c3a54', roughness: 0.9, metalness: 0.02,
    }));
    const cushionGeo = this.track(new THREE.CylinderGeometry(0.42, 0.46, 0.09, 28));
    const cushion = new THREE.Mesh(cushionGeo, cushionMat);
    cushion.position.y = -0.305;
    this.root.add(cushion);
    // 金线滚边
    const rimGeo = this.track(new THREE.TorusGeometry(0.42, 0.018, 8, 32));
    const rim = new THREE.Mesh(rimGeo, this.goldMaterial());
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.268;
    this.root.add(rim);
  }

  private buildLight(): void {
    // 暖色点光源：柔化座垫明暗（木鱼与木槌为无光照平涂，不受此灯影响）
    const warm = this.track(new THREE.PointLight('#ffb060', 0.7, 3.2, 1.6));
    warm.position.set(0.1, 0.6, 0.9);
    this.root.add(warm);
  }

  private track<T extends { dispose(): void }>(x: T): T { this.disposables.push(x); return x; }

  private goldMaterial(): THREE.MeshStandardMaterial {
    return this.track(new THREE.MeshStandardMaterial({
      color: '#d9ad5c', roughness: 0.4, metalness: 0.55,
      emissive: '#4a3208', emissiveIntensity: 0.2,
    }));
  }

  /**
   * 卡通原木纹贴图：哑光平涂 + 手绘明暗 + 简洁粗纹（与小猫的无光照平面风一致，不依赖灯光）。
   * 球面 UV 的 v 轴自下极点到上极点，因此上下渐变即「上亮下暗」的体积感。
   */
  private woodTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    if (!g) throw new Error('2d context unavailable');
    const grad = g.createLinearGradient(0, 512, 0, 0);
    grad.addColorStop(0, '#cd7b46');
    grad.addColorStop(0.4, '#e2955e');
    grad.addColorStop(0.76, '#eeb07a');
    grad.addColorStop(1, '#f3bf8d');
    g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
    // 顺着鱼身弧度的木纹（避开两极），深浅相间、圆头
    const bands = [0.26, 0.32, 0.38, 0.45, 0.52, 0.59, 0.66, 0.73];
    bands.forEach((v, i) => {
      const y = 512 * v + (i % 2 ? 5 : -4);
      const amp = 4 + (i % 3) * 3;
      const dark = i % 2 === 0;
      g.strokeStyle = dark ? 'rgba(180,98,50,0.36)' : 'rgba(255,222,186,0.4)';
      g.lineWidth = dark ? 2.6 + (i % 3) : 2;
      g.lineCap = 'round';
      g.beginPath();
      for (let x = 0; x <= 1024; x += 32) {
        const yy = y + Math.sin((x / 1024) * Math.PI * 2 + i * 1.7) * amp + Math.sin((x / 1024) * Math.PI * 4 + i) * amp * 0.35;
        if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.stroke();
    });
    const tex = this.track(new THREE.CanvasTexture(c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** 把几何体写入「朝向观众处亮、边缘暗」的手绘明暗（无光照材质用） */
  private paintShade(geo: THREE.BufferGeometry, min: number, lift = 0.38): void {
    geo.computeVertexNormals();
    const n = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      const f = smoothstep(-0.5, 0.85, n.getZ(i) * 0.9 + n.getY(i) * lift);
      const c = min + (1 - min) * f;
      colors[i * 3] = c; colors[i * 3 + 1] = c; colors[i * 3 + 2] = c;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  /** 椭球表面点（鱼身局部坐标）：u∈[-1,1] 控制前后纬度，返回点与外法线 */
  private static onBody(x: number, y: number): { p: THREE.Vector3; n: THREE.Vector3 } | null {
    const AX = 0.37, AY = 0.3, AZ = 0.31;
    const k = 1 - (x / AX) ** 2 - (y / AY) ** 2;
    if (k <= 0.02) return null;
    const z = AZ * Math.sqrt(k);
    const lean = 0.2 * (y + 0.24); // 上部向左倾的错切量
    const n = new THREE.Vector3(x / (AX * AX), y / (AY * AY), z / (AZ * AZ)).normalize();
    return { p: new THREE.Vector3(x - lean, y, z), n };
  }

  private buildFish(): void {
    // 蛋形原木块（参照参考图）：光滑单块、无鱼尾、平底、上部略向左倾
    const bodyGeo = this.track(new THREE.SphereGeometry(0.36, 56, 36));
    const pos = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / 0.36, y = pos.getY(i) / 0.36, z = pos.getZ(i) / 0.36;
      let ny = y * 0.3;
      if (ny < -0.24) ny = -0.24 - (ny + 0.24) * 0.12; // 平底
      pos.setXYZ(i, x * 0.37 - 0.2 * (ny + 0.24), ny, z * 0.31);
    }
    pos.needsUpdate = true;
    this.paintShade(bodyGeo, 0.62);
    this.fishPivot.add(new THREE.Mesh(bodyGeo, this.track(new THREE.MeshBasicMaterial({
      map: this.woodTexture(), vertexColors: true,
    }))));

    // 鱼口长缝：贴在身体前表面的弧形深色带——左端圆而粗，向右上延伸并变细，右端开口
    const N = 28;
    const pts: Array<{ p: THREE.Vector3; n: THREE.Vector3 }> = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const q = WoodenFishWorld3D.onBody(-0.2 + 0.46 * t, 0.2 * t - 0.04 * Math.sin(Math.PI * t));
      if (q) pts.push(q);
    }
    // 缝宽：左端圆头收口、左粗右细
    const slitPts = pts.map((q, i) => {
      const t = i / (pts.length - 1);
      const w = (0.012 + 0.03 * (1 - t) ** 1.4) * Math.sqrt(smoothstep(0, 0.1, t));
      return { p: q.p, n: q.n, w };
    });
    // 上沿较窄、下沿较宽 → 缝呈下凸的月牙
    // 用上沿点与下沿点直接拼成缝面
    const v: number[] = [], idx: number[] = [];
    for (let i = 0; i < slitPts.length; i++) {
      const t = i / (slitPts.length - 1);
      const w = slitPts[i].w;
      const q = slitPts[i];
      const base = q.p.clone().addScaledVector(q.n, 0.006);
      const a = base.clone().add(new THREE.Vector3(0, 0.008 + w * 0.3, 0));
      const b = base.clone().add(new THREE.Vector3(0, -0.008 - w, 0));
      v.push(a.x, a.y, a.z, b.x, b.y, b.z);
      if (i < slitPts.length - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const slitGeo = this.track(new THREE.BufferGeometry());
    slitGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    slitGeo.setIndex(idx);
    this.fishPivot.add(new THREE.Mesh(slitGeo, this.track(new THREE.MeshBasicMaterial({ color: '#3a1c0e', side: THREE.DoubleSide }))));

    // 下唇受光亮边（缝下沿外侧一道浅色）
    const lip = slitPts.map((q) => ({ p: q.p.clone().add(new THREE.Vector3(0, -0.016 - q.w - 0.008, 0)), n: q.n }));
    const lv: number[] = [], li: number[] = [];
    for (let i = 0; i < lip.length; i++) {
      const base = lip[i].p.clone().addScaledVector(lip[i].n, 0.007);
      lv.push(base.x, base.y + 0.005, base.z, base.x, base.y - 0.005, base.z);
      if (i < lip.length - 1) { const k = i * 2; li.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const lipGeo = this.track(new THREE.BufferGeometry());
    lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lv, 3));
    lipGeo.setIndex(li);
    this.fishPivot.add(new THREE.Mesh(lipGeo, this.track(new THREE.MeshBasicMaterial({ color: '#f6c592', side: THREE.DoubleSide }))));

    // 右端开口：右侧缝口处露出的深色楔口
    const open = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(1, 16, 12)),
      this.track(new THREE.MeshBasicMaterial({ color: '#3a1c0e' })),
    );
    open.scale.set(0.045, 0.024, 0.12);
    open.position.set(0.2, 0.2, 0.02);
    this.fishPivot.add(open);
  }


  private buildMallet(): void {
    // 平涂三色：柄、柄尾、槌头（与小猫相同的无光照平涂）
    const shaftMat = this.track(new THREE.MeshBasicMaterial({ color: '#b9824c' }));
    const headMat = this.track(new THREE.MeshBasicMaterial({ color: '#8f5a2c' }));
    // 长柄（真实木鱼槌：长柄圆头）；pivot 原点 = 柄底端，即猫爪握点
    const shaftGeo = this.track(new THREE.CylinderGeometry(0.017, 0.022, MALLET_LEN, 10));
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.set(0, -MALLET_LEN * 0.5, 0);
    this.malletPivot.add(shaft);
    // 柄尾圆头（握把底端）
    const knob = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.026, 10, 8)), headMat);
    knob.position.set(0, 0.004, 0);
    this.malletPivot.add(knob);
    // 圆球槌头（包布木球）
    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.06, 18, 14)), headMat);
    head.position.set(0, -MALLET_LEN, 0);
    this.malletPivot.add(head);
  }


  /** 摆放到猫身前（世界坐标），更新锚点 */
  public place(intern: EngineInternals3D): void {
    // 木鱼托在胸前（对齐 2D 场景）：猫身中段高度、居中、贴身体前表面
    const c = this.center.copy(intern.homePos).add(new THREE.Vector3(-0.22, 0.80, 0.74));
    this.root.position.copy(c);
    this.root.scale.setScalar(FISH_SCALE); // 整体缩小对齐 2D 比例
    // 左爪托底 / 右爪握槌（世界坐标 = center + 局部偏移 × 缩放）
    this.leftPaw.copy(c).add(new THREE.Vector3(-0.24, -0.16, 0.06).multiplyScalar(FISH_SCALE));
    this.rightGrip.copy(c).addScaledVector(GRIP_LOCAL, FISH_SCALE);
  }

  /** 每帧更新木鱼受击下压、木槌摆动；t=1 落击，0 抬起 */
  public update(safeDt: number, bob: number, knockT: number, elapsed: number): void {
    this.fishPivot.position.y = -bob * 0.035;
    this.fishPivot.rotation.z = Math.sin(elapsed * 1.6) * 0.015 + bob * 0.02;
    // 受击 squash：横向微胀、纵向压缩（弹性手感）
    this.fishPivot.scale.set(1 + bob * 0.07, 1 - bob * 0.1, 1 + bob * 0.07);
    // 木槌：握点固定在右爪（柄底端），槌头绕握点在「抬起」与「落击(鱼口)」间摆动，柄长恒定
    const gripLocal = GRIP_LOCAL;
    const hitDir = MOUTH_LOCAL.clone().sub(gripLocal).normalize(); // 落击方向（近乎水平横打鱼口）
    // 抬起方向 = 落击方向绕 Z 轴向上抬 45°（挥槌幅度恒定 45°）
    const liftDir = hitDir.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), -SWING_RAD).normalize();
    const dir = liftDir.clone().lerp(hitDir, knockT).normalize();
    const headLocal = gripLocal.clone().addScaledVector(dir, MALLET_LEN);
    // pivot 原点 = 握点；局部 -Y 轴（握点→槌头）对齐 dir
    this.malletPivot.position.copy(gripLocal);
    this.malletPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    // 世界锚点 = center + 局部 × 缩放
    this.rightGrip.copy(this.center).addScaledVector(gripLocal, FISH_SCALE);
    this.malletHead.set(this.center.x + headLocal.x * FISH_SCALE, this.center.y + headLocal.y * FISH_SCALE, this.center.z + headLocal.z * FISH_SCALE);
  }

  public setVisible(v: boolean): void { this.root.visible = v; }

  public dispose(): void {
    if (this.root.parent) this.root.parent.remove(this.root);
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}

// =============================================================================
// 控制器
// =============================================================================

type FloatLabel = { world: THREE.Vector3; life: number; maxLife: number; text: string; color: string };
type Spark3D = { world: THREE.Vector3; vel: THREE.Vector3; life: number; size: number };

export class DesktopWoodenFishController3D {
  private readonly engine3d: KuroCatEngine3D;
  private readonly intern: EngineInternals3D;
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;
  private readonly topBarEl: HTMLElement;
  private readonly callbacks: WoodenFishCallbacks;
  private readonly world: WoodenFishWorld3D;

  private active = false;
  private disposed = false;
  private snap: WoodenFishSnapshot = loadSnapshot();

  private knockClock = 0;
  private knockInterval = 1.15;
  private autoKnock = true;
  private lastKeyCount = 0;
  private pendingKeyMerit = 0;
  private fishBob = 0;
  private knockT = 0;

  private readonly labels: FloatLabel[] = [];
  private readonly sparks3d: Spark3D[] = [];
  private readonly tmpProj = new THREE.Vector3();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpGripL = new THREE.Vector3();
  private readonly tmpGripR = new THREE.Vector3();
  private readonly tmpBox = new THREE.Box3();
  private readonly tmpCorner = new THREE.Vector3();
  private dockTimer = 0;

  // 保存/恢复引擎相机状态
  private readonly savedCamAnchor = new THREE.Vector3();
  private savedOrbitAz = 0;
  private savedOrbitEl = 0;
  private savedRenderScale = 1;
  private readonly fishCamAnchor = new THREE.Vector3(0.08, 0.74, 0.38);
  private readonly fishOrbitAz = 0;
  private readonly fishOrbitEl = 26;
  private readonly fishRenderScaleMul = 0.98;

  private meritPill: HTMLSpanElement | null = null;
  private comboPill: HTMLSpanElement | null = null;
  private unsubscribeLocale: (() => void) | null = null;

  constructor(engine3d: KuroCatEngine3D, hudCanvas: HTMLCanvasElement, topBarEl: HTMLElement, callbacks: WoodenFishCallbacks) {
    this.engine3d = engine3d;
    this.intern = engine3d as unknown as EngineInternals3D;
    this.hudCanvas = hudCanvas;
    const ctx = hudCanvas.getContext('2d');
    if (!ctx) throw new Error('WoodenFish3D requires a 2D context on hudCanvas');
    this.hudCtx = ctx;
    this.topBarEl = topBarEl;
    this.callbacks = callbacks;
    this.world = new WoodenFishWorld3D(this.intern.scene);
    this.buildToolbar();
    this.hudCanvas.addEventListener('pointerdown', this.onHudPointerDown);
  }

  public isActive(): boolean { return this.active; }
  public getSnapshot(): WoodenFishSnapshot { return { ...this.snap }; }

  public start(): void {
    if (this.disposed || this.active) return;
    this.savedCamAnchor.copy(this.intern.camAnchor);
    this.savedOrbitAz = this.intern.orbitAzimuthTarget;
    this.savedOrbitEl = this.intern.orbitElevTarget;
    this.savedRenderScale = this.intern.renderScale;

    this.active = true;
    this.snap.active = true;
    this.knockClock = 0;
    this.fishBob = 0;
    this.knockT = 1;
    this.labels.length = 0;
    this.dockTimer = 0;
    this.world.setVisible(true);
    this.world.place(this.intern);
    this.intern.desk.deskGroup.visible = false;
    this.intern.desk.deskGroup.position.y = -1.9;
    this.intern.orbitAzimuthTarget = this.fishOrbitAz;
    this.intern.orbitElevTarget = this.fishOrbitEl;
    this.intern.camAnchor.copy(this.fishCamAnchor);
    this.intern.lastCamKey = '';
    this.intern.lastInput = this.intern.elapsed;
    this.engine3d.setRenderScale(this.savedRenderScale * this.fishRenderScaleMul);

    this.hudCanvas.classList.remove('hidden');
    this.hudCanvas.style.pointerEvents = 'auto';
    this.topBarEl.classList.remove('hidden');
    this.intern.wakeRendering?.();
    this.knock(false);
    this.syncToolbar();
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.snap.active = false;
    this.world.setVisible(false);
    this.engine3d.setExternalRenderHook(null);
    this.hudCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.hudCtx.clearRect(0, 0, this.hudCanvas.width, this.hudCanvas.height);
    this.hudCanvas.classList.add('hidden');
    this.hudCanvas.style.pointerEvents = '';
    this.topBarEl.classList.add('hidden');
    resetWoodenFishToolbar(this.topBarEl);
    this.intern.camAnchor.copy(this.savedCamAnchor);
    this.intern.orbitAzimuthTarget = this.savedOrbitAz;
    this.intern.orbitElevTarget = this.savedOrbitEl;
    this.engine3d.setRenderScale(this.savedRenderScale);
    this.intern.lastCamKey = '';
    this.intern.lastInput = this.intern.elapsed;
    saveSnapshot(this.snap);
    this.callbacks.onMeritChange?.(this.snap.todayMerit, this.snap.totalMerit);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.hudCanvas.removeEventListener('pointerdown', this.onHudPointerDown);
    this.unsubscribeLocale?.();
    this.world.dispose();
    this.topBarEl.innerHTML = '';
    this.disposed = true;
  }

  public onTypingActivity(keysToday: number): void {
    if (!this.active) return;
    if (keysToday < this.lastKeyCount) this.lastKeyCount = keysToday;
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

  /** main.ts 在开启场景后挂外部渲染钩子 */
  public attachHook(): void {
    // allowTap：钓鱼/咖啡厅会屏蔽点击猫身体，敲木鱼保留（与 2D 行为一致）
    this.engine3d.setExternalRenderHook((dt) => this.stepFrame(dt), { allowTap: true });
  }

  public detachHook(): void { this.engine3d.setExternalRenderHook(null); }

  private onHudPointerDown = (ev: PointerEvent): void => {
    if (!this.active) return;
    // 点木鱼区域才敲（投影木鱼中心到屏幕，半径判定）
    this.knock(true);
    ev.stopPropagation();
  };

  private knock(manual: boolean, fromKeys = false): void {
    this.knockClock = 0;
    this.fishBob = 1;
    this.knockT = 1;
    this.snap.todayMerit += 1;
    this.snap.totalMerit += 1;
    this.snap.combo += 1;
    playWoodenFishKnock(this.callbacks.getSoundVolume(), this.callbacks.isSoundMuted());
    const label = fromKeys ? t('woodenFish.float_key') : t('woodenFish.float');
    // 飘字固定在木鱼右侧中部（不跟随槌头），避免遮挡握点与猫爪
    const w = this.world.center.clone().add(new THREE.Vector3(0.78, 0.16, 0.12));
    this.labels.push({ world: w, life: 1.2, maxLife: 1.2, text: label, color: '#ffd76b' });
    // 金光爆发：自鱼口敲击点向外放射的细碎星点（HUD 投影绘制）
    const hitWorld = this.world.center.clone().add(MOUTH_LOCAL.clone().multiplyScalar(FISH_SCALE));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 0.6 + Math.random() * 1.0;
      this.sparks3d.push({
        world: hitWorld.clone(),
        vel: new THREE.Vector3(Math.cos(a) * sp * 0.5, Math.sin(a) * sp * 0.4 + 0.5, (Math.random() - 0.5) * 0.35),
        life: 1, size: 1 + Math.random() * 1.5,
      });
    }
    if (this.labels.length > 12) this.labels.shift();
    if (this.sparks3d.length > 60) this.sparks3d.splice(0, this.sparks3d.length - 60);
    this.syncToolbar();
    saveSnapshot(this.snap);
    this.callbacks.onMeritChange?.(this.snap.todayMerit, this.snap.totalMerit);
  }

  /** 每帧：由 engine3d externalRenderHook 调用（在 update 之后、render 之前） */
  public stepFrame(dt: number): void {
    if (!this.active || this.disposed) return;
    // 木鱼运行中若"老吴换班"动画被其它路径触发（切形象等），film mesh 会按木鱼近景相机
    // 放大成满屏黄光，且会与木鱼姿态钩子互相覆盖。发现即取消，保证木鱼场景独占渲染。
    if (this.intern.isHandoverActive?.()) {
      this.intern.cancelHandover?.();
    }
    const d = Math.min(0.05, Math.max(0.001, dt));

    this.knockClock += d;
    this.fishBob = Math.max(0, this.fishBob - d * 5.2);
    this.knockT = Math.max(0, this.knockT - d * 4.4);
    if (this.autoKnock && this.knockClock >= this.knockInterval) this.knock(false);

    this.intern.lastInput = this.intern.elapsed;
    this.intern.orbitAzimuthTarget = this.fishOrbitAz;
    this.intern.orbitElevTarget = this.fishOrbitEl;
    this.intern.camAnchor.lerp(this.fishCamAnchor, approach(10, d));
    this.intern.desk.deskGroup.visible = false;
    this.intern.desk.deskGroup.position.y = -1.9;
    this.engine3d.setRenderScale(this.savedRenderScale * this.fishRenderScaleMul);

    // 木鱼 + 木槌
    this.world.place(this.intern);
    this.world.update(d, this.fishBob, this.knockT, this.intern.elapsed);

    // 猫低头看木鱼、身体前倾
    const look = this.fishBob;
    // 头部朝向交给引擎自身逻辑（与打字时的默认朝向一致），此处不再强制低头
    this.intern.bend.x = -0.06 - look * 0.03;
    this.intern.bend.z = 0;
    this.intern.deformCatBody();
    this.intern.placeHeadAndCollar();
    this.intern.catRoot.position.copy(this.intern.homePos);
    this.intern.catRoot.rotation.z = 0;
    this.intern.catRoot.updateMatrixWorld(true);

    // 双爪：左托鱼底、右握槌柄
    this.tmpGripL.copy(this.world.leftPaw);
    this.tmpGripR.copy(this.world.rightGrip);
    for (const arm of this.intern.arms) {
      this.intern.attachLocal(arm.shoulderLocal, arm.shoulder);
      arm.hand.copy(arm.s < 0 ? this.tmpGripL : this.tmpGripR);
      this.tmpA.copy(arm.shoulder).lerp(arm.hand, 0.4);
      this.tmpA.x += arm.s * 0.12;
      this.tmpA.y -= 0.05;
      this.tmpA.z += 0.13;
      this.tmpB.copy(arm.shoulder).lerp(arm.hand, 0.74);
      this.tmpB.x += arm.s * 0.05;
      this.tmpB.z += 0.08;
      arm.c1.copy(this.tmpA);
      arm.c2.copy(this.tmpB);
      arm.limb.update(
        (u, out) => {
          const m = 1 - u, m2 = m * m, u2 = u * u;
          out.set(
            m2 * m * arm.shoulder.x + 3 * m2 * u * arm.c1.x + 3 * m * u2 * arm.c2.x + u2 * u * arm.hand.x,
            m2 * m * arm.shoulder.y + 3 * m2 * u * arm.c1.y + 3 * m * u2 * arm.c2.y + u2 * u * arm.hand.y,
            m2 * m * arm.shoulder.z + 3 * m2 * u * arm.c1.z + 3 * m * u2 * arm.c2.z + u2 * u * arm.hand.z,
          );
        },
        (u) => mix(0.114, 0.084, smoothstep(0, 0.88, u)),
      );
      arm.paw.position.copy(arm.hand);
      arm.paw.scale.set(0.125, 0.088, 0.118);
      arm.paw.rotation.set(0.2, arm.s * -0.2, 0);
    }

    // 功德飘字（投影到屏幕）
    this.drawHud(d);
    this.dockToolbar(d);
  }

  /** 工具栏停在猫脚下，并限制在窗口可点击的轮廓范围内（否则点击会穿透到桌面）。 */
  private dockToolbar(d: number): void {
    this.dockTimer -= d;
    if (this.dockTimer > 0) return;
    this.dockTimer = 0.4;
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;
    // 猫身体中轴前缘的地面点投影到屏幕，作为工具栏的停靠点（包围盒最低点偏下，会让工具栏离猫太远）
    const box = this.tmpBox.setFromObject(this.intern.catRoot);
    const root = this.intern.catRoot.position;
    this.tmpCorner.set(root.x, root.y, root.z + (box.max.z - root.z) * 0.55).project(this.intern.camera);
    const centerX = (this.tmpCorner.x * 0.5 + 0.5) * rect.width;
    const feetY = (-this.tmpCorner.y * 0.5 + 0.5) * rect.height;
    dockWoodenFishToolbar(
      this.topBarEl,
      { left: rect.width * 0.06, right: rect.width * 0.95, top: rect.height * 0.66, bottom: rect.height * 0.94 },
      centerX,
      feetY + 16,
    );
  }

  private drawHud(d: number): void {
    // HUD canvas 的像素尺寸必须跟随舞台大小，否则默认的 300x150 会被拉伸，文字比例失真
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;
    const maxDpr = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent) ? 1.5 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (this.hudCanvas.width !== tw || this.hudCanvas.height !== th) {
      this.hudCanvas.width = tw;
      this.hudCanvas.height = th;
    }
    const c = this.hudCtx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const fl = this.labels[i];
      fl.life -= d;
      if (fl.life <= 0) { this.labels.splice(i, 1); continue; }
      this.tmpProj.copy(fl.world).project(this.intern.camera);
      if (this.tmpProj.z > 1) continue;
      const sx = (this.tmpProj.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpProj.y * 0.5 + 0.5) * h - (1 - fl.life / fl.maxLife) * 44;
      const alpha = Math.min(1, fl.life / fl.maxLife * 1.8);
      this.hudCtx.save();
      this.hudCtx.globalAlpha = alpha;
      this.hudCtx.font = 'bold 16px "PingFang SC", sans-serif';
      this.hudCtx.textAlign = 'center';
      this.hudCtx.fillStyle = fl.color;
      this.hudCtx.strokeStyle = 'rgba(30,14,6,0.85)';
      this.hudCtx.lineWidth = 4;
      this.hudCtx.strokeText(fl.text, sx, sy);
      this.hudCtx.fillText(fl.text, sx, sy);
      this.hudCtx.restore();
    }

    // 金光爆发粒子（世界坐标 → 投影绘制）
    for (let i = this.sparks3d.length - 1; i >= 0; i--) {
      const s = this.sparks3d[i];
      s.world.addScaledVector(s.vel, d);
      s.vel.y -= d * 1.1;
      s.life -= d * 1.7;
      if (s.life <= 0) { this.sparks3d.splice(i, 1); continue; }
      this.tmpProj.copy(s.world).project(this.intern.camera);
      if (this.tmpProj.z > 1) continue;
      const sx = (this.tmpProj.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpProj.y * 0.5 + 0.5) * h;
      this.hudCtx.save();
      this.hudCtx.globalAlpha = Math.max(0, s.life) * 0.9;
      const gg = this.hudCtx.createRadialGradient(sx, sy, 0, sx, sy, s.size * 3);
      gg.addColorStop(0, 'rgba(255,230,150,1)');
      gg.addColorStop(0.5, 'rgba(226,184,104,0.7)');
      gg.addColorStop(1, 'rgba(226,184,104,0)');
      this.hudCtx.fillStyle = gg;
      this.hudCtx.beginPath();
      this.hudCtx.arc(sx, sy, s.size * 3, 0, Math.PI * 2);
      this.hudCtx.fill();
      this.hudCtx.restore();
    }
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
      this.meritPill.style.transform = 'scale(1.16)';
      const pill = this.meritPill;
      requestAnimationFrame(() => { pill.style.transform = ''; });
    }
    if (this.comboPill) this.comboPill.textContent = t('woodenFish.combo', { n: this.snap.combo });
  }
}
