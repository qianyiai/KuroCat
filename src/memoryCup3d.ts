import * as THREE from 'three';
import { approach, clamp, smoothstep } from './keyboard3d';
import type { MemoryCupVisualState } from './memoryCupState';

function makeShadowTexture(size = 96): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, 'rgba(8, 10, 14, 0.58)');
  g.addColorStop(0.55, 'rgba(8, 10, 14, 0.24)');
  g.addColorStop(1, 'rgba(8, 10, 14, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makePuddleTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  // Soft organic puddle silhouette using overlapping radial gradients
  const lobes: ReadonlyArray<[number, number, number, number]> = [
    [0, 0, half * 0.78, 0.85],
    [half * 0.24, -half * 0.12, half * 0.52, 0.72],
    [-half * 0.20, half * 0.16, half * 0.48, 0.68],
    [half * 0.16, half * 0.22, half * 0.42, 0.60],
  ];
  for (const [ox, oy, r, alpha] of lobes) {
    const cx = half + ox;
    const cy = half + oy;
    const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.68, `rgba(240, 252, 255, ${alpha * 0.72})`);
    g.addColorStop(0.90, `rgba(255, 255, 255, ${alpha * 0.28})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeHoverRingTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, half * 0.42, half, half, half * 0.94);
  g.addColorStop(0, 'rgba(180, 240, 255, 0)');
  g.addColorStop(0.45, 'rgba(180, 240, 255, 0.52)');
  g.addColorStop(0.72, 'rgba(120, 220, 255, 0.22)');
  g.addColorStop(1, 'rgba(120, 220, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const CUP_BOTTOM_R = 0.114;
const CUP_TOP_R = 0.138;
const CUP_HEIGHT = 0.32;
const BASE_THICKNESS = 0.032;
const INNER_BOTTOM_R = 0.100;
const INNER_TOP_R = 0.124;
const INNER_HEIGHT = CUP_HEIGHT - BASE_THICKNESS - 0.02;

const TIP_MAX_RAD = (80 * Math.PI) / 180;
// Tip mostly left with a slight forward angle (~27 deg toward +z) into the open left margin,
// keeping the knocked cup & puddle safely inside both left and bottom viewport edges.
const TIP_YAW_RAD = 0.48;

interface BubbleItem {
  mesh: THREE.Mesh;
  angle: number;
  radialFrac: number;
  phase: number;
  speed: number;
  size: number;
}

interface DropletItem {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  delay: number;
  scale: number;
}

/**
 * 3D transparent glass tumbler memory indicator sitting on the open right-back desk edge
 * (opposite NightLamp3D on the left, zero overlap with keyboard, mouse, or cat).
 *
 * Uses custom studio-lit ShaderMaterials + MeshBasicMaterials so it renders crisply in
 * KuroCat's unlit WebGL1/WebGL2 scene without requiring scene lights.
 */
export class MemoryCup3D {
  public readonly root = new THREE.Group();
  private readonly cupPivot = new THREE.Group();
  private readonly cupRig = new THREE.Group();
  private readonly liquidGroup = new THREE.Group();
  private readonly liquidMesh: THREE.Mesh;
  private readonly meniscusMesh: THREE.Mesh;

  private readonly shadowMesh: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly hoverRingMat: THREE.MeshBasicMaterial;
  private readonly puddleMesh: THREE.Mesh;
  private readonly puddleMat: THREE.MeshBasicMaterial;
  private readonly dropletMat: THREE.MeshBasicMaterial;
  private readonly bubbleMat: THREE.MeshBasicMaterial;

  private readonly glassUniforms: {
    uHover: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
    uTint: THREE.IUniform<THREE.Color>;
  };
  private readonly baseUniforms: {
    uHover: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
  };
  private readonly liquidUniforms: {
    uColor: THREE.IUniform<THREE.Color>;
    uTime: THREE.IUniform<number>;
    uWobble: THREE.IUniform<number>;
    uOpacity: THREE.IUniform<number>;
  };

  private readonly bubbles: BubbleItem[] = [];
  private readonly droplets: DropletItem[] = [];
  private readonly hitTargets: THREE.Object3D[] = [];
  private readonly tmpProj = new THREE.Vector3();
  private readonly targetColor = new THREE.Color('#56CCF2');
  private readonly currentColor = new THREE.Color('#56CCF2');

  private visibleTarget = false;
  private presence = 0;
  private hovered = false;
  private hoverAmt = 0;
  private timeSec = 0;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor(parent: THREE.Object3D) {
    this.root.name = 'MemoryCup3D';
    // Aligned cleanly near the front-left corner of the keyboard (z=1.525), well in front of the mouse (-1.16, 0.62)
    // so the entire mouse is clearly visible behind it with zero overlap and zero tail/arm occlusion.
    this.root.position.set(-1.20, 0, 1.44);
    this.root.visible = false;
    parent.add(this.root);

    const shadowTex = makeShadowTexture();
    const puddleTex = makePuddleTexture();
    const hoverRingTex = makeHoverRingTexture();
    this.textures.push(shadowTex, puddleTex, hoverRingTex);

    // 1) Grounded contact shadow
    const shadowGeo = new THREE.PlaneGeometry(0.46, 0.42);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.set(0, 0.004, 0);
    this.root.add(this.shadowMesh);
    this.geometries.push(shadowGeo);
    this.materials.push(this.shadowMat);

    // 2) Subtle hover highlight ring on desk
    const hoverRingGeo = new THREE.PlaneGeometry(0.52, 0.48);
    this.hoverRingMat = new THREE.MeshBasicMaterial({
      map: hoverRingTex,
      color: new THREE.Color('#7de8ff'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    });
    const hoverRingMesh = new THREE.Mesh(hoverRingGeo, this.hoverRingMat);
    hoverRingMesh.rotation.x = -Math.PI / 2;
    hoverRingMesh.position.set(0, 0.005, 0);
    this.root.add(hoverRingMesh);
    this.geometries.push(hoverRingGeo);
    this.materials.push(this.hoverRingMat);

    // 3) Expanding spill puddle on desk to the right of the cup
    const puddleGeo = new THREE.PlaneGeometry(0.76, 0.56);
    this.puddleMat = new THREE.MeshBasicMaterial({
      map: puddleTex,
      color: new THREE.Color('#56CCF2'),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.puddleMesh = new THREE.Mesh(puddleGeo, this.puddleMat);
    this.puddleMesh.rotation.x = -Math.PI / 2;
    this.puddleMesh.position.set(-0.24, 0.006, 0.14);
    this.puddleMesh.visible = false;
    this.root.add(this.puddleMesh);
    this.geometries.push(puddleGeo);
    this.materials.push(this.puddleMat);

    // 4) Splash droplets arcing out of the tipped rim
    const dropletGeo = new THREE.SphereGeometry(0.017, 8, 6);
    this.dropletMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a5f3fc'),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.geometries.push(dropletGeo);
    this.materials.push(this.dropletMat);

    const dropSeeds: ReadonlyArray<[number, number, number, number, number]> = [
      [0.42, 0.42, 0.14, 0.0, 1.05],
      [0.54, 0.34, -0.10, 0.04, 0.92],
      [0.36, 0.48, -0.18, 0.07, 0.85],
      [0.62, 0.28, 0.06, 0.02, 1.12],
      [0.48, 0.38, 0.22, 0.10, 0.78],
      [0.30, 0.44, 0.02, 0.12, 0.88],
      [0.58, 0.30, -0.16, 0.06, 0.74],
      [0.44, 0.40, 0.18, 0.14, 0.82],
    ];
    for (const [vx, vy, vz, delay, scale] of dropSeeds) {
      const m = new THREE.Mesh(dropletGeo, this.dropletMat);
      m.visible = false;
      this.root.add(m);
      this.droplets.push({ mesh: m, vx, vy, vz, delay, scale });
    }

    // 5) Tip-over pivot at left bottom edge, angled forward-left so knockover stays inside the left viewport border
    this.cupPivot.position.set(-CUP_BOTTOM_R, 0, 0);
    this.cupPivot.rotation.order = 'YXZ';
    this.cupRig.position.set(CUP_BOTTOM_R, 0, 0);
    this.cupPivot.add(this.cupRig);
    this.root.add(this.cupPivot);

    // 6) Thick frosted-glass bottom disc
    this.baseUniforms = {
      uHover: { value: 0 },
      uOpacity: { value: 0 },
    };
    const baseGeo = new THREE.CylinderGeometry(CUP_BOTTOM_R * 0.99, CUP_BOTTOM_R * 0.96, BASE_THICKNESS, 28);
    baseGeo.translate(0, BASE_THICKNESS * 0.5, 0);
    const baseMat = new THREE.ShaderMaterial({
      uniforms: this.baseUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uHover;
        uniform float uOpacity;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vec3 n = normalize(vNormalV);
          vec3 v = normalize(vViewDir);
          float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 1.8);
          float topLight = clamp(dot(n, normalize(vec3(-0.3, 0.85, 0.45))) * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(vec3(0.44, 0.62, 0.74), vec3(0.95, 0.99, 1.0), topLight * 0.55 + fres * 0.45);
          col += vec3(0.12, 0.22, 0.26) * uHover;
          float alpha = (0.48 + 0.36 * fres + 0.10 * uHover) * uOpacity;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.renderOrder = 2;
    this.cupRig.add(baseMesh);
    this.geometries.push(baseGeo);
    this.materials.push(baseMat);

    // 7) Inner dynamic liquid body + glowing top meniscus
    this.liquidGroup.position.set(0, BASE_THICKNESS, 0);
    this.cupRig.add(this.liquidGroup);

    this.liquidUniforms = {
      uColor: { value: this.currentColor.clone() },
      uTime: { value: 0 },
      uWobble: { value: 0.15 },
      uOpacity: { value: 0 },
    };

    const liquidGeo = new THREE.CylinderGeometry(INNER_TOP_R, INNER_BOTTOM_R, 1, 28, 1, false);
    liquidGeo.translate(0, 0.5, 0);
    const liquidMat = new THREE.ShaderMaterial({
      uniforms: this.liquidUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uWobble;
        uniform float uOpacity;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vec3 n = normalize(vNormalV);
          vec3 v = normalize(vViewDir);
          float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.0);
          float keyL = clamp(dot(n, normalize(vec3(-0.35, 0.72, 0.60))) * 0.5 + 0.5, 0.0, 1.0);
          float h = clamp(vLocalPos.y, 0.0, 1.0);

          // Richer tint at bottom, brighter translucent surface near top meniscus
          vec3 deepCol = uColor * 0.68;
          vec3 brightCol = mix(uColor, vec3(1.0), 0.26);
          vec3 col = mix(deepCol, brightCol, h * 0.58 + keyL * 0.42);

          // Subtle animated ripple shimmer along upper band
          float ripple = 0.5 + 0.5 * sin(vLocalPos.x * 26.0 + uTime * (3.0 + uWobble * 5.0));
          float topBand = smoothstep(0.76, 1.0, h);
          col += vec3(0.24, 0.28, 0.30) * topBand * (0.45 + 0.55 * ripple);
          col += vec3(0.18, 0.22, 0.24) * fres;

          float alpha = (0.86 + 0.10 * fres + 0.04 * topBand) * uOpacity;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    this.liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
    this.liquidMesh.renderOrder = 3;
    this.liquidGroup.add(this.liquidMesh);
    this.geometries.push(liquidGeo);
    this.materials.push(liquidMat);

    // Bright elliptical liquid meniscus rim disc
    const meniscusGeo = new THREE.CircleGeometry(1, 28);
    meniscusGeo.rotateX(-Math.PI / 2);
    const meniscusMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d8fbff'),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.meniscusMesh = new THREE.Mesh(meniscusGeo, meniscusMat);
    this.meniscusMesh.renderOrder = 4;
    this.liquidGroup.add(this.meniscusMesh);
    this.geometries.push(meniscusGeo);
    this.materials.push(meniscusMat);

    // 8) Rising micro-bubbles inside liquid (active when pressure === 'high')
    const bubbleGeo = new THREE.SphereGeometry(0.011, 8, 6);
    this.bubbleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fff5f5'),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.geometries.push(bubbleGeo);
    this.materials.push(this.bubbleMat);

    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(bubbleGeo, this.bubbleMat);
      m.renderOrder = 4;
      m.visible = false;
      this.liquidGroup.add(m);
      this.bubbles.push({
        mesh: m,
        angle: (i / 8) * Math.PI * 2 + 0.35,
        radialFrac: 0.28 + ((i * 37) % 10) * 0.055,
        phase: (i * 0.17) % 1,
        speed: 0.45 + (i % 3) * 0.16,
        size: 0.72 + (i % 4) * 0.18,
      });
    }

    // 9) Outer transparent glass tumbler wall with Fresnel + vertical specular highlight
    this.glassUniforms = {
      uHover: { value: 0 },
      uOpacity: { value: 0 },
      uTint: { value: new THREE.Color('#e8f8ff') },
    };
    const glassGeo = new THREE.CylinderGeometry(CUP_TOP_R, CUP_BOTTOM_R, CUP_HEIGHT, 32, 1, true);
    glassGeo.translate(0, CUP_HEIGHT * 0.5, 0);
    const glassMat = new THREE.ShaderMaterial({
      uniforms: this.glassUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexShader: `
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uHover;
        uniform float uOpacity;
        uniform vec3 uTint;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vec3 n = normalize(vNormalV);
          vec3 v = normalize(vViewDir);
          float ndv = clamp(dot(n, v), 0.0, 1.0);
          float fres = pow(1.0 - ndv, 2.2);

          // Crisp vertical studio specular reflection streak on front-left glass wall
          vec3 lightDir = normalize(vec3(-0.48, 0.46, 0.75));
          vec3 halfV = normalize(lightDir + v);
          float spec = pow(max(0.0, dot(n, halfV)), 34.0);

          // Secondary subtle rim highlight on right side
          vec3 lightDir2 = normalize(vec3(0.62, 0.30, 0.72));
          float spec2 = pow(max(0.0, dot(n, normalize(lightDir2 + v))), 24.0) * 0.35;

          float h = clamp(vLocalPos.y / ${CUP_HEIGHT.toFixed(3)}, 0.0, 1.0);
          float rimBand = smoothstep(0.90, 1.0, h) * 0.28;

          // Dual-contrast glass: cool-slate refraction edge reads cleanly over bright clouds,
          // while bright specular streaks & rim pop over dark backgrounds
          vec3 edgeCol = mix(vec3(0.36, 0.56, 0.70), uTint, 0.42);
          vec3 col = mix(edgeCol, vec3(1.0), clamp(spec * 1.15 + spec2 + rimBand * 1.4, 0.0, 1.0));
          col += vec3(0.16, 0.28, 0.32) * uHover;

          float alpha = clamp(0.18 + fres * 0.56 + spec * 0.68 + spec2 + rimBand + uHover * 0.16, 0.0, 0.94) * uOpacity;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.renderOrder = 5;
    this.cupRig.add(glassMesh);
    this.geometries.push(glassGeo);
    this.materials.push(glassMat);

    // 10) Polished top glass rim torus
    const rimGeo = new THREE.TorusGeometry(CUP_TOP_R, 0.0085, 10, 36);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f0fbff'),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.set(0, CUP_HEIGHT, 0);
    rimMesh.renderOrder = 6;
    this.cupRig.add(rimMesh);
    this.geometries.push(rimGeo);
    this.materials.push(rimMat);

    // Keep reference to rimMat via userData for opacity sync
    this.cupRig.userData.rimMat = rimMat;

    // 11) Invisible hit-test cylinder
    const hitGeo = new THREE.CylinderGeometry(0.22, 0.19, 0.48, 12);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.set(0, CUP_HEIGHT * 0.52, 0);
    this.cupRig.add(hitMesh);
    this.hitTargets.push(hitMesh);
    this.geometries.push(hitGeo);
    this.materials.push(hitMat);
  }

  /** Adjusts cup X coordinate cleanly in front of the mouse for 65% / 98% / 108% desk layouts. */
  public setDeskLayout(layoutId: string): void {
    const x = layoutId === '108' ? -1.45 : layoutId === '98' ? -1.36 : -1.20;
    const z = 1.44;
    if (this.root.position.x !== x || this.root.position.z !== z) {
      this.root.position.set(x, 0, z);
    }
  }

  public setVisible(visible: boolean): void {
    this.visibleTarget = Boolean(visible);
    if (!this.visibleTarget) {
      this.hovered = false;
    }
  }

  public isVisible(): boolean {
    return this.visibleTarget;
  }

  public isInteractable(): boolean {
    return this.root.visible && this.visibleTarget && this.presence > 0.35;
  }

  public setHovered(hovered: boolean): void {
    this.hovered = Boolean(hovered) && this.isInteractable();
  }

  public hitTestRay(raycaster: THREE.Raycaster): boolean {
    if (!this.isInteractable()) return false;
    this.root.updateMatrixWorld(true);
    return raycaster.intersectObjects(this.hitTargets, false).length > 0;
  }

  public getTopAnchorScreenPos(
    camera: THREE.Camera,
    canvasRect: DOMRect,
  ): { x: number; y: number } | null {
    if (!this.isInteractable() || canvasRect.width < 4 || canvasRect.height < 4) return null;
    this.root.updateMatrixWorld(true);
    this.tmpProj.set(0, CUP_HEIGHT + 0.04, 0).applyMatrix4(this.cupRig.matrixWorld).project(camera);
    if (!Number.isFinite(this.tmpProj.x) || !Number.isFinite(this.tmpProj.y)) return null;
    return {
      x: canvasRect.left + (this.tmpProj.x * 0.5 + 0.5) * canvasRect.width,
      y: canvasRect.top + (-this.tmpProj.y * 0.5 + 0.5) * canvasRect.height,
    };
  }

  public getScreenBounds(
    camera: THREE.Camera,
    canvasRect: DOMRect,
  ): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.isInteractable() || canvasRect.width < 4 || canvasRect.height < 4) return null;
    this.root.updateMatrixWorld(true);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const pts: ReadonlyArray<[number, number, number]> = [
      [-0.19, 0.0, -0.19],
      [0.19, 0.0, -0.19],
      [-0.19, 0.0, 0.19],
      [0.19, 0.0, 0.19],
      [-0.20, CUP_HEIGHT + 0.03, -0.20],
      [0.20, CUP_HEIGHT + 0.03, -0.20],
      [-0.20, CUP_HEIGHT + 0.03, 0.20],
      [0.20, CUP_HEIGHT + 0.03, 0.20],
    ];
    for (const [x, y, z] of pts) {
      this.tmpProj.set(x, y, z).applyMatrix4(this.cupRig.matrixWorld).project(camera);
      if (!Number.isFinite(this.tmpProj.x) || !Number.isFinite(this.tmpProj.y)) continue;
      const sx = canvasRect.left + (this.tmpProj.x * 0.5 + 0.5) * canvasRect.width;
      const sy = canvasRect.top + (-this.tmpProj.y * 0.5 + 0.5) * canvasRect.height;
      if (sx < minX) minX = sx;
      if (sy < minY) minY = sy;
      if (sx > maxX) maxX = sx;
      if (sy > maxY) maxY = sy;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    return { left: minX, top: minY, right: maxX, bottom: maxY };
  }

  /**
   * Computes world-space target on the cat-facing inner-right rim of the glass for the cat's left paw swat.
   */
  public getPawTargetWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return out.set(CUP_TOP_R * 0.85, CUP_HEIGHT * 0.65, -0.02).applyMatrix4(this.cupRig.matrixWorld);
  }

  public update(visualState: MemoryCupVisualState, dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.timeSec = (this.timeSec + safeDt) % 1000;

    const wantVisible = this.visibleTarget && visualState.enabled && visualState.visible;
    const pTarget = wantVisible ? 1 : 0;
    this.presence += (pTarget - this.presence) * approach(pTarget > this.presence ? 10.0 : 9.0, safeDt);
    if (this.presence < 0.004 && pTarget === 0) this.presence = 0;

    if (this.presence <= 0.001) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const hoverGoal = (this.hovered || visualState.hovered) && wantVisible ? 1 : 0;
    this.hoverAmt += (hoverGoal - this.hoverAmt) * approach(14.0, safeDt);
    if (this.hoverAmt < 0.004 && hoverGoal === 0) this.hoverAmt = 0;

    // Smooth liquid color transition
    this.targetColor.set(visualState.liquidColorHex);
    this.currentColor.lerp(this.targetColor, approach(8.0, safeDt));
    this.liquidUniforms.uColor.value.copy(this.currentColor);
    this.liquidUniforms.uTime.value = this.timeSec;
    this.liquidUniforms.uWobble.value = visualState.wobbleIntensity;

    // Pop-in entrance scale & subtle hover lift
    const pop = smoothstep(0, 1, this.presence);
    const scale = (0.85 + 0.15 * pop) * (1 + 0.035 * this.hoverAmt);

    // 5-step knockover kinematics
    let tipAngle = 0;
    let slideX = 0;
    let liftY = (1 - pop) * -0.04;
    const p = clamp(visualState.phaseProgress, 0, 1);

    if (visualState.phase === 'windup') {
      // Tiny anticipation tremble
      tipAngle = Math.sin(this.timeSec * 28) * 0.025 * p;
    } else if (visualState.phase === 'knock') {
      const easeOut = 1 - Math.pow(1 - p, 3);
      tipAngle = TIP_MAX_RAD * easeOut;
      slideX = 0.055 * easeOut;
      liftY += Math.sin(p * Math.PI) * 0.028;
    } else if (visualState.phase === 'spill') {
      tipAngle = TIP_MAX_RAD;
      slideX = 0.055 + 0.015 * smoothstep(0, 0.4, p);
    } else if (visualState.phase === 'recover') {
      const ease = smoothstep(0, 1, p);
      tipAngle = TIP_MAX_RAD * (1 - ease);
      slideX = 0.07 * (1 - ease);
      liftY += Math.sin(ease * Math.PI) * 0.022;
    }

    const slideXProj = -slideX * Math.cos(TIP_YAW_RAD);
    const slideZ = slideX * Math.sin(TIP_YAW_RAD);
    this.cupPivot.position.set(-CUP_BOTTOM_R + slideXProj, liftY, slideZ);
    this.cupPivot.rotation.set(0, tipAngle !== 0 ? TIP_YAW_RAD : 0, tipAngle);
    this.cupPivot.scale.setScalar(scale);

    // Dynamic liquid fill height (0.05..0.92 of inner height)
    const fillFrac =
      visualState.displayPercent <= 0.5 && visualState.phase === 'spill'
        ? 0
        : 0.05 + (clamp(visualState.displayPercent, 0, 100) / 100) * 0.87;
    const liqH = INNER_HEIGHT * fillFrac;

    if (liqH <= 0.004) {
      this.liquidGroup.visible = false;
    } else {
      this.liquidGroup.visible = true;
      this.liquidMesh.scale.set(1, liqH, 1);

      // Slosh tilt driven by wobbleIntensity
      const wobble = visualState.wobbleIntensity;
      const sloshSpeed = 3.2 + wobble * 5.2;
      this.liquidGroup.rotation.z = Math.sin(this.timeSec * sloshSpeed) * 0.055 * wobble;
      this.liquidGroup.rotation.x = Math.cos(this.timeSec * sloshSpeed * 0.83) * 0.038 * wobble;

      const meniscusR = INNER_BOTTOM_R + (INNER_TOP_R - INNER_BOTTOM_R) * fillFrac;
      this.meniscusMesh.position.set(0, liqH + 0.001, 0);
      this.meniscusMesh.scale.setScalar(meniscusR);
      const meniscusMat = this.meniscusMesh.material as THREE.MeshBasicMaterial;
      meniscusMat.color.copy(this.currentColor).lerp(new THREE.Color('#ffffff'), 0.45);
      meniscusMat.opacity = 0.78 * pop;
    }

    // Rising micro-bubbles when pressure === 'high' (bubbleRate > 0)
    const showBubbles = visualState.bubbleRate > 0.01 && liqH > 0.04;
    this.bubbleMat.opacity = showBubbles ? 0.62 * visualState.bubbleRate * pop : 0;
    for (const b of this.bubbles) {
      if (!showBubbles) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.visible = true;
      b.phase = (b.phase + safeDt * b.speed * (0.65 + visualState.bubbleRate * 0.85)) % 1;
      const by = b.phase * Math.max(0.02, liqH - 0.015);
      const localR = (INNER_BOTTOM_R + (INNER_TOP_R - INNER_BOTTOM_R) * (by / INNER_HEIGHT)) * b.radialFrac;
      const wobbleAngle = b.angle + Math.sin(this.timeSec * 4.0 + b.phase * 6.28) * 0.14;
      b.mesh.position.set(Math.cos(wobbleAngle) * localR, by, Math.sin(wobbleAngle) * localR);
      const fadeScale = b.size * Math.sin(b.phase * Math.PI);
      b.mesh.scale.setScalar(Math.max(0.01, fadeScale));
    }

    // Spill puddle & splash droplets during spill + gentle fade during recover
    if (visualState.phase === 'spill' || visualState.phase === 'recover') {
      const puddleGrow =
        visualState.phase === 'spill' ? smoothstep(0, 0.55, p) : 1;
      const puddleFade =
        visualState.phase === 'spill'
          ? 1 - smoothstep(0.75, 1.0, p) * 0.25
          : 1 - smoothstep(0, 0.72, p);

      this.puddleMesh.visible = puddleFade > 0.01;
      this.puddleMesh.scale.setScalar(0.32 + 0.78 * puddleGrow);
      this.puddleMat.color.copy(this.currentColor);
      this.puddleMat.opacity = 0.62 * puddleFade * pop;

      // Droplets burst outward during first 0.75 of spill
      const showDrops = visualState.phase === 'spill' && p < 0.88;
      this.dropletMat.color.copy(this.currentColor).lerp(new THREE.Color('#ffffff'), 0.45);
      this.dropletMat.opacity = showDrops ? 0.78 * (1 - smoothstep(0.45, 0.88, p)) * pop : 0;

      for (const d of this.droplets) {
        const lt = (p - d.delay) / 0.68;
        if (!showDrops || lt <= 0 || lt >= 1) {
          d.mesh.visible = false;
          continue;
        }
        d.mesh.visible = true;
        const startX = -CUP_BOTTOM_R + slideXProj - 0.14;
        const startY = 0.12;
        const startZ = slideZ + 0.14;
        const px = startX - d.vx * 0.45 * lt;
        const py = Math.max(0.012, startY + d.vy * lt - 0.92 * lt * lt);
        const pz = startZ + (d.vz + 0.24) * lt;
        d.mesh.position.set(px, py, pz);
        d.mesh.scale.setScalar(d.scale * (1 - lt * 0.55));
      }
    } else {
      this.puddleMesh.visible = false;
      this.puddleMat.opacity = 0;
      for (const d of this.droplets) {
        d.mesh.visible = false;
      }
    }

    // Opacity & hover updates
    const op = clamp(this.presence * 1.15, 0, 1);
    this.glassUniforms.uHover.value = this.hoverAmt;
    this.glassUniforms.uOpacity.value = op;
    this.baseUniforms.uHover.value = this.hoverAmt;
    this.baseUniforms.uOpacity.value = op;
    this.liquidUniforms.uOpacity.value = op;

    const rimMat = this.cupRig.userData.rimMat as THREE.MeshBasicMaterial | undefined;
    if (rimMat) {
      rimMat.opacity = (0.76 + 0.22 * this.hoverAmt) * op;
    }

    this.shadowMat.opacity = 0.74 * op;
    this.shadowMesh.position.set(slideXProj - Math.abs(tipAngle) * 0.05, 0.004, slideZ + Math.abs(tipAngle) * 0.05);
    this.shadowMesh.scale.set(1 + Math.abs(tipAngle) * 0.26, 1, 1);

    this.hoverRingMat.color.copy(this.currentColor).lerp(new THREE.Color('#ffffff'), 0.35);
    this.hoverRingMat.opacity = 0.65 * this.hoverAmt * op;
  }

  public dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }
}
