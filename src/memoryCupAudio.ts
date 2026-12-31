import { catAudio } from './audio';

let sfxCtx: AudioContext | null = null;
let sfxIdleTimer: number | null = null;

function scheduleIdleClose(): void {
  if (typeof window === 'undefined') return;
  if (sfxIdleTimer !== null) {
    window.clearTimeout(sfxIdleTimer);
  }
  sfxIdleTimer = window.setTimeout(() => {
    sfxIdleTimer = null;
    const ctx = sfxCtx;
    sfxCtx = null;
    if (ctx) {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') {
          void p.catch(() => {});
        }
      } catch {
        // ignore close errors
      }
    }
  }, 15_000);
}

function acquireSfxContext(): { ctx: AudioContext; volume: number } | null {
  if (typeof window === 'undefined') return null;
  const volume = catAudio.getExternalSfxVolume();
  if (!Number.isFinite(volume) || volume <= 0.001) return null;

  if (sfxCtx && (sfxCtx.state as string) === 'closed') {
    sfxCtx = null;
  }

  if (!sfxCtx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      sfxCtx = new AC();
    } catch {
      sfxCtx = null;
      return null;
    }
  }

  const ctx = sfxCtx;
  if (!Number.isFinite(ctx.sampleRate) || ctx.sampleRate <= 0) return null;
  if (ctx.state === 'suspended') {
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => {});
      }
    } catch {
      // autoplay blocked
    }
  }
  scheduleIdleClose();
  return { ctx, volume };
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const len = Math.max(256, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Crisp glass tumbler clink + soft wooden desk thump when the cat swats the cup over.
 */
export function playMemoryCupKnockSfx(): void {
  const res = acquireSfxContext();
  if (!res) return;
  const { ctx, volume } = res;
  try {
    const t0 = ctx.currentTime + 0.006;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, t0);
    master.connect(ctx.destination);

    // 1) Hollow glass resonance partials
    const partials: ReadonlyArray<{ freq: number; gain: number; dur: number }> = [
      { freq: 1640, gain: 0.09, dur: 0.11 },
      { freq: 2490, gain: 0.055, dur: 0.085 },
      { freq: 3420, gain: 0.025, dur: 0.055 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(p.freq * 0.96, t0 + p.dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(p.gain, t0 + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + p.dur + 0.01);
    }

    // 2) Tactile desk thump as glass tips onto the surface
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(215, t0 + 0.018);
    thump.frequency.exponentialRampToValueAtTime(78, t0 + 0.095);
    thumpGain.gain.setValueAtTime(0.0001, t0 + 0.018);
    thumpGain.gain.linearRampToValueAtTime(0.11, t0 + 0.024);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.105);
    thump.connect(thumpGain);
    thumpGain.connect(master);
    thump.start(t0 + 0.018);
    thump.stop(t0 + 0.115);
  } catch {
    // Never throw on restricted audio backends
  }
}

/**
 * Refreshing water splash + sparkling micro-droplet bloops as memory water spills out.
 */
export function playMemoryCupSplashSfx(): void {
  const res = acquireSfxContext();
  if (!res) return;
  const { ctx, volume } = res;
  try {
    const t0 = ctx.currentTime + 0.008;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, t0);
    master.connect(ctx.destination);

    // 1) Filtered noise burst for liquid rush
    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.38);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1750, t0);
    filter.frequency.exponentialRampToValueAtTime(680, t0 + 0.32);
    filter.Q.value = 1.35;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, t0);
    nGain.gain.linearRampToValueAtTime(0.11, t0 + 0.028);
    nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(master);
    noise.start(t0);
    noise.stop(t0 + 0.37);

    // 2) Staggered sparkling water droplet chirps
    const drops: ReadonlyArray<{ delay: number; f0: number; f1: number; dur: number; gain: number }> = [
      { delay: 0.03, f0: 560, f1: 1120, dur: 0.048, gain: 0.055 },
      { delay: 0.085, f0: 780, f1: 1480, dur: 0.042, gain: 0.045 },
      { delay: 0.145, f0: 660, f1: 1260, dur: 0.046, gain: 0.04 },
      { delay: 0.215, f0: 920, f1: 1620, dur: 0.038, gain: 0.032 },
    ];
    for (const d of drops) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const st = t0 + d.delay;
      osc.frequency.setValueAtTime(d.f0, st);
      osc.frequency.exponentialRampToValueAtTime(d.f1, st + d.dur);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(d.gain, st + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, st + d.dur);
      osc.connect(g);
      g.connect(master);
      osc.start(st);
      osc.stop(st + d.dur + 0.01);
    }
  } catch {
    // Never throw on restricted audio backends
  }
}

/**
 * Gentle glass set-down clink + subtle rising refill chime when the cat rights the cup.
 */
export function playMemoryCupRightSfx(): void {
  const res = acquireSfxContext();
  if (!res) return;
  const { ctx, volume } = res;
  try {
    const t0 = ctx.currentTime + 0.008;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, t0);
    master.connect(ctx.destination);

    // 1) Soft upright set-down clink
    const clink = ctx.createOscillator();
    const clinkGain = ctx.createGain();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(1280, t0);
    clink.frequency.exponentialRampToValueAtTime(1180, t0 + 0.065);
    clinkGain.gain.setValueAtTime(0.0001, t0);
    clinkGain.gain.linearRampToValueAtTime(0.052, t0 + 0.003);
    clinkGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.072);
    clink.connect(clinkGain);
    clinkGain.connect(master);
    clink.start(t0);
    clink.stop(t0 + 0.08);

    // 2) Muted wooden desk set-down tap
    const tap = ctx.createOscillator();
    const tapGain = ctx.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(165, t0);
    tap.frequency.exponentialRampToValueAtTime(92, t0 + 0.042);
    tapGain.gain.setValueAtTime(0.0001, t0);
    tapGain.gain.linearRampToValueAtTime(0.06, t0 + 0.004);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.048);
    tap.connect(tapGain);
    tapGain.connect(master);
    tap.start(t0);
    tap.stop(t0 + 0.055);

    // 3) Subtle airy refill bubbles
    const chimes: ReadonlyArray<{ delay: number; f0: number; f1: number; gain: number }> = [
      { delay: 0.09, f0: 540, f1: 860, gain: 0.032 },
      { delay: 0.17, f0: 700, f1: 1120, gain: 0.028 },
    ];
    for (const c of chimes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const st = t0 + c.delay;
      osc.frequency.setValueAtTime(c.f0, st);
      osc.frequency.exponentialRampToValueAtTime(c.f1, st + 0.055);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(c.gain, st + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.062);
      osc.connect(g);
      g.connect(master);
      osc.start(st);
      osc.stop(st + 0.07);
    }
  } catch {
    // Never throw on restricted audio backends
  }
}
