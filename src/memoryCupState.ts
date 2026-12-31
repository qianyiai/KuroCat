export interface MemorySnapshot {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number;
  platformSupported: boolean;
  canClean: boolean;
}

export interface MemoryCleanResult {
  beforeUsedBytes: number;
  afterUsedBytes: number;
  freedBytes: number;
  beforePercent: number;
  afterPercent: number;
  trimmedProcesses: number;
  limitedPermission: boolean;
  cooldownRemainingSecs: number;
  supported: boolean;
}

export type MemoryCupPhase = 'idle' | 'windup' | 'knock' | 'spill' | 'recover';
export type MemoryPressureLevel = 'low' | 'medium' | 'high';

export interface MemoryCupVisualState {
  enabled: boolean;
  visible: boolean;
  hovered: boolean;
  phase: MemoryCupPhase;
  phaseProgress: number;
  targetPercent: number;
  displayPercent: number;
  pressure: MemoryPressureLevel;
  liquidColorHex: string;
  wobbleIntensity: number;
  bubbleRate: number;
  temptedActive: boolean;
  cooldownRemainingSecs: number;
  snapshot: MemorySnapshot | null;
  isCleaning: boolean;
}

export interface LiquidPalette {
  main: string;
  highlight: string;
  deep: string;
  glow: string;
}

export interface MemoryCupControllerOptions {
  enabled?: boolean;
  visible?: boolean;
  cooldownMs?: number;
  onKnock?: () => void;
  onSpillStart?: () => void;
  onRecoverStart?: () => void;
  onCleanRequest?: () => Promise<MemoryCleanResult | null>;
  onCleanComplete?: (result: MemoryCleanResult | null, error?: unknown) => void;
}

export const COOLDOWN_MS = 8_000;
export const MEMORY_CUP_COOLDOWN_MS = COOLDOWN_MS;

export const PHASE_DURATIONS_SEC = {
  windup: 0.55,
  knock: 0.42,
  spill: 0.85,
  recover: 1.05,
} as const;

export const SPILL_MAX_HOLD_SEC = 2.50;

export const TEMPTED_THRESHOLD_PERCENT = 85;
export const TEMPTED_SUSTAIN_SEC = 4.0;
export const TEMPTED_DURATION_SEC = 3.5;
export const TEMPTED_INTERVAL_SEC = 12.0;

export const LIQUID_COLORS = {
  low: '#56CCF2',
  medium: '#FBBF24',
  high: '#FB7185',
} as const;

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function getMemoryPressureLevel(percent: number): MemoryPressureLevel {
  const p = clampPercent(percent);
  if (p < 60) return 'low';
  if (p <= 80) return 'medium';
  return 'high';
}

export function getLiquidColorHex(percent: number): string {
  const pressure = getMemoryPressureLevel(percent);
  return LIQUID_COLORS[pressure];
}

export function getLiquidPalette(percent: number): LiquidPalette {
  const pressure = getMemoryPressureLevel(percent);
  if (pressure === 'low') {
    return {
      main: '#56CCF2',
      highlight: '#A5F3FC',
      deep: '#0EA5E9',
      glow: 'rgba(103, 232, 249, 0.45)',
    };
  }
  if (pressure === 'medium') {
    return {
      main: '#FBBF24',
      highlight: '#FDE68A',
      deep: '#D97706',
      glow: 'rgba(251, 191, 36, 0.45)',
    };
  }
  return {
    main: '#FB7185',
    highlight: '#FDBA74',
    deep: '#EA580C',
    glow: 'rgba(251, 113, 133, 0.52)',
  };
}

export function getWobbleIntensity(percent: number): number {
  const p = clampPercent(percent);
  if (p < 60) {
    return 0.12 + (p / 60) * 0.08;
  }
  if (p <= 80) {
    return 0.24 + ((p - 60) / 20) * 0.22;
  }
  return Math.min(1, 0.62 + ((p - 80) / 20) * 0.38);
}

export function getBubbleRate(percent: number): number {
  const p = clampPercent(percent);
  if (p <= 80) return 0;
  return Math.min(1, 0.35 + ((p - 80) / 20) * 0.65);
}

export function formatMemoryBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

function expDamp(current: number, target: number, rate: number, dt: number): number {
  if (dt <= 0) return current;
  const next = current + (target - current) * (1 - Math.exp(-rate * dt));
  return Math.abs(target - next) < 0.02 ? target : next;
}

export class MemoryCupController {
  private enabled: boolean;
  private visible: boolean;
  private hovered = false;
  private readonly cooldownMs: number;
  private readonly onKnock?: () => void;
  private readonly onSpillStart?: () => void;
  private readonly onRecoverStart?: () => void;
  private readonly onCleanRequest?: () => Promise<MemoryCleanResult | null>;
  private readonly onCleanComplete?: (result: MemoryCleanResult | null, error?: unknown) => void;

  private phase: MemoryCupPhase = 'idle';
  private phaseElapsed = 0;
  private targetPercent = 0;
  private displayPercent = 0;
  private hasInitialSnapshot = false;
  private snapshot: MemorySnapshot | null = null;

  private cooldownUntilMs = 0;
  private isCleaning = false;
  private cleanFinished = false;
  private cleanToken = 0;

  private highUsageElapsed = 0;
  private temptedActive = false;

  constructor(options: MemoryCupControllerOptions = {}) {
    this.enabled = options.enabled ?? true;
    this.visible = options.visible ?? true;
    this.cooldownMs =
      typeof options.cooldownMs === 'number' && Number.isFinite(options.cooldownMs) && options.cooldownMs >= 0
        ? options.cooldownMs
        : COOLDOWN_MS;
    this.onKnock = options.onKnock;
    this.onSpillStart = options.onSpillStart;
    this.onRecoverStart = options.onRecoverStart;
    this.onCleanRequest = options.onCleanRequest;
    this.onCleanComplete = options.onCleanComplete;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.hovered = false;
      this.temptedActive = false;
      this.highUsageElapsed = 0;
    }
  }

  public setVisible(visible: boolean): void {
    this.visible = Boolean(visible);
    if (!this.visible) {
      this.hovered = false;
      this.temptedActive = false;
      this.highUsageElapsed = 0;
    }
  }

  public setHovered(hovered: boolean): void {
    this.hovered = Boolean(hovered) && this.enabled && this.visible;
  }

  public updateSnapshot(snapshot: MemorySnapshot): void {
    const usagePercent = clampPercent(snapshot.usagePercent);
    this.snapshot = {
      ...snapshot,
      usagePercent,
    };
    this.targetPercent = usagePercent;
    if (!this.hasInitialSnapshot) {
      this.hasInitialSnapshot = true;
      this.displayPercent = usagePercent;
    }
  }

  public getCooldownRemainingSecs(nowMs = Date.now()): number {
    const remMs = this.cooldownUntilMs - nowMs;
    if (remMs <= 0) return 0;
    return Math.ceil(remMs / 1000);
  }

  public canTriggerClean(nowMs = Date.now()): boolean {
    if (!this.enabled || !this.visible) return false;
    if (this.phase !== 'idle' || this.isCleaning) return false;
    return nowMs >= this.cooldownUntilMs;
  }

  public triggerKnock(nowMs = Date.now()): boolean {
    if (!this.canTriggerClean(nowMs)) return false;
    this.phase = 'windup';
    this.phaseElapsed = 0;
    this.isCleaning = true;
    this.cleanFinished = false;
    this.cooldownUntilMs = nowMs + this.cooldownMs;
    this.temptedActive = false;
    this.highUsageElapsed = 0;
    return true;
  }

  public reset(): void {
    this.cleanToken += 1;
    this.phase = 'idle';
    this.phaseElapsed = 0;
    this.isCleaning = false;
    this.cleanFinished = false;
    this.cooldownUntilMs = 0;
    this.highUsageElapsed = 0;
    this.temptedActive = false;
    this.hovered = false;
    this.displayPercent = this.targetPercent;
  }

  private startCleanRequest(nowMs: number): void {
    if (!this.onCleanRequest) {
      this.cleanFinished = true;
      return;
    }
    const token = ++this.cleanToken;
    this.cleanFinished = false;

    let reqPromise: Promise<MemoryCleanResult | null>;
    try {
      reqPromise = Promise.resolve(this.onCleanRequest());
    } catch (error) {
      this.cleanFinished = true;
      this.onCleanComplete?.(null, error);
      return;
    }

    reqPromise
      .then((result) => {
        if (token !== this.cleanToken) return;
        this.cleanFinished = true;
        if (result) {
          if (Number.isFinite(result.afterPercent)) {
            const nextPct = clampPercent(result.afterPercent);
            this.targetPercent = nextPct;
            if (this.snapshot) {
              this.snapshot = {
                ...this.snapshot,
                usedBytes: Number.isFinite(result.afterUsedBytes)
                  ? Math.max(0, result.afterUsedBytes)
                  : this.snapshot.usedBytes,
                availableBytes: Number.isFinite(result.afterUsedBytes)
                  ? Math.max(0, this.snapshot.totalBytes - result.afterUsedBytes)
                  : this.snapshot.availableBytes,
                usagePercent: nextPct,
              };
            }
          }
          if (
            typeof result.cooldownRemainingSecs === 'number' &&
            Number.isFinite(result.cooldownRemainingSecs) &&
            result.cooldownRemainingSecs > 0
          ) {
            const backendUntil = nowMs + result.cooldownRemainingSecs * 1000;
            if (backendUntil > this.cooldownUntilMs) {
              this.cooldownUntilMs = backendUntil;
            }
          }
        }
        this.onCleanComplete?.(result ?? null);
      })
      .catch((error) => {
        if (token !== this.cleanToken) return;
        this.cleanFinished = true;
        this.onCleanComplete?.(null, error);
      });
  }

  public step(dtSec: number, nowMs = Date.now()): MemoryCupVisualState {
    const dt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.5) : 0;

    if (this.phase === 'idle') {
      this.displayPercent = expDamp(this.displayPercent, this.targetPercent, 5.5, dt);

      const eligibleForTempt =
        this.enabled &&
        this.visible &&
        nowMs >= this.cooldownUntilMs &&
        this.targetPercent > TEMPTED_THRESHOLD_PERCENT;

      if (eligibleForTempt) {
        this.highUsageElapsed += dt;
        if (this.highUsageElapsed >= TEMPTED_SUSTAIN_SEC) {
          const cycle = (this.highUsageElapsed - TEMPTED_SUSTAIN_SEC) % TEMPTED_INTERVAL_SEC;
          this.temptedActive = cycle < TEMPTED_DURATION_SEC;
        } else {
          this.temptedActive = false;
        }
      } else {
        this.highUsageElapsed = 0;
        this.temptedActive = false;
      }
    } else {
      this.temptedActive = false;
      this.highUsageElapsed = 0;
      this.phaseElapsed += dt;

      if (this.phase === 'windup') {
        this.displayPercent = expDamp(this.displayPercent, this.targetPercent, 5.5, dt);
        if (this.phaseElapsed >= PHASE_DURATIONS_SEC.windup) {
          this.phase = 'knock';
          this.phaseElapsed = 0;
          this.onKnock?.();
        }
      } else if (this.phase === 'knock') {
        if (this.phaseElapsed >= PHASE_DURATIONS_SEC.knock) {
          this.phase = 'spill';
          this.phaseElapsed = 0;
          this.onSpillStart?.();
          this.startCleanRequest(nowMs);
        }
      } else if (this.phase === 'spill') {
        this.displayPercent = expDamp(this.displayPercent, 0, 6.5, dt);
        const minDone = this.phaseElapsed >= PHASE_DURATIONS_SEC.spill;
        const maxHoldReached = this.phaseElapsed >= SPILL_MAX_HOLD_SEC;
        if (minDone && (this.cleanFinished || maxHoldReached)) {
          this.phase = 'recover';
          this.phaseElapsed = 0;
          this.onRecoverStart?.();
        }
      } else if (this.phase === 'recover') {
        this.displayPercent = expDamp(this.displayPercent, this.targetPercent, 4.2, dt);
        if (this.phaseElapsed >= PHASE_DURATIONS_SEC.recover) {
          this.phase = 'idle';
          this.phaseElapsed = 0;
          this.isCleaning = false;
        }
      }
    }

    return this.getVisualState(nowMs);
  }

  public getVisualState(nowMs = Date.now()): MemoryCupVisualState {
    let phaseProgress = 0;
    if (this.phase === 'windup') {
      phaseProgress = Math.min(1, this.phaseElapsed / PHASE_DURATIONS_SEC.windup);
    } else if (this.phase === 'knock') {
      phaseProgress = Math.min(1, this.phaseElapsed / PHASE_DURATIONS_SEC.knock);
    } else if (this.phase === 'spill') {
      phaseProgress = Math.min(1, this.phaseElapsed / PHASE_DURATIONS_SEC.spill);
    } else if (this.phase === 'recover') {
      phaseProgress = Math.min(1, this.phaseElapsed / PHASE_DURATIONS_SEC.recover);
    }

    const colorRefPercent =
      this.phase === 'spill' || this.phase === 'recover'
        ? this.targetPercent
        : this.displayPercent;
    const pressure = getMemoryPressureLevel(colorRefPercent);
    const liquidColorHex = getLiquidColorHex(colorRefPercent);

    let wobbleIntensity = getWobbleIntensity(this.displayPercent);
    if (this.phase === 'knock') {
      wobbleIntensity = 1;
    } else if (this.phase === 'windup') {
      wobbleIntensity = Math.min(1, wobbleIntensity + 0.25);
    }

    const bubbleRate =
      this.phase === 'spill' ? 0 : getBubbleRate(this.displayPercent);

    return {
      enabled: this.enabled,
      visible: this.visible,
      hovered: this.hovered,
      phase: this.phase,
      phaseProgress,
      targetPercent: this.targetPercent,
      displayPercent: this.displayPercent,
      pressure,
      liquidColorHex,
      wobbleIntensity,
      bubbleRate,
      temptedActive: this.temptedActive,
      cooldownRemainingSecs: this.getCooldownRemainingSecs(nowMs),
      snapshot: this.snapshot,
      isCleaning: this.isCleaning,
    };
  }
}
