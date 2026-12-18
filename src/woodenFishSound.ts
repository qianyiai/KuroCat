/**
 * 木鱼敲击音效（Web Audio 合成，无需音频文件，离线可用）。
 * 2D / 3D 敲木鱼场景共用。
 *
 * 构造三段叠加，模拟真实木鱼「笃」：
 *  1) 敲击瞬态：短促带通噪声 burst（木头被槌击中的 click）
 *  2) 腔体共鸣：低频 sine（~196Hz → 150Hz），快速指数衰减
 *  3) 清脆泛音：~720Hz triangle 短促尾音
 */

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const AC: typeof AudioContext | undefined =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  audioCtx = new AC();
  return audioCtx;
}

/** 音量 0..1；muted 时直接不发声。可在用户手势外安全调用（自动 resume）。 */
export function playWoodenFishKnock(volume: number, muted: boolean): void {
  if (muted || volume <= 0) return;
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  const t = ctx.currentTime;
  const v = Math.max(0, Math.min(1, volume));

  const master = ctx.createGain();
  master.gain.value = 0.55 * v;
  master.connect(ctx.destination);

  // 1) 腔体共鸣：低频 sine，快速衰减
  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(196, t);
  body.frequency.exponentialRampToValueAtTime(150, t + 0.09);
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(1, t);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  body.connect(bodyGain).connect(master);
  body.start(t);
  body.stop(t + 0.22);

  // 2) 敲击瞬态：噪声 burst（带通 2kHz）
  const noiseLen = Math.floor(ctx.sampleRate * 0.02);
  const buf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / noiseLen, 3);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 2000;
  noiseFilter.Q.value = 1.1;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.5;
  noise.connect(noiseFilter).connect(noiseGain).connect(master);
  noise.start(t);

  // 3) 清脆泛音：~720Hz triangle 短促尾音
  const overtone = ctx.createOscillator();
  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(720, t);
  const overtoneGain = ctx.createGain();
  overtoneGain.gain.setValueAtTime(0.22, t);
  overtoneGain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  overtone.connect(overtoneGain).connect(master);
  overtone.start(t);
  overtone.stop(t + 0.1);
}

/** 预留：页面隐藏 / 退出场景时释放 AudioContext。 */
export function disposeWoodenFishSound(): void {
  if (audioCtx) {
    void audioCtx.close().catch(() => undefined);
    audioCtx = null;
  }
}
