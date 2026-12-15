// Original 28-second miniature. Each row spans eight beats, one word per beat.
// The fourth phrase lands on the downcast variation, followed by a piano break.
const bars: [string, number[], number][] = [
  ['Sunshine taps my happy little keys', [64, 67, 69, 72, 71, 67, 64], 48],
  ['Smile and dance along with me', [62, 65, 69, 72, 69, 67], 50],
  ['Darling hold me in your tender arms', [65, 69, 72, 76, 74, 72, 69], 53],
  ['Lonely tears fall when you say goodbye', [72, 71, 69, 67, 64, 62, 60], 45],
  ['', [62, 64, 65, 69, 67, 64, 62], 50],
  ['Hear my roar I fight the storm', [67, 71, 74, 76, 79, 76, 74], 43],
  ['Quiet moon a peaceful lullaby for sleep', [72, 67, 64, 62, 64, 67, 60], 48],
];

export const demoSong = {
  bpm: 120,
  duration: bars.length * 4,
  yrc: bars.map(([text], i) => {
    if (!text) return '';
    const words = text.split(' ');
    const start = i * 4000;
    const line = words.map((word, j) =>
      `(${start + j * 500},${j === words.length - 1 ? 800 : 435},0)${word} `).join('');
    return `[${start},4000]${line}`;
  }).join('\n'),
};

export function playDemo(ctx: AudioContext, output: AudioNode, offset: number): void {
  const start = ctx.currentTime - offset;
  function chime(time: number, midi: number, level: number, length: number) {
    if (time < offset) return;
    const at = start + time;
    const gain = ctx.createGain();
    const osc = ctx.createOscillator();
    osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + .035);
    gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    osc.connect(gain).connect(output);
    osc.start(at);
    osc.stop(at + length);
  }
  bars.forEach(([, notes, root], i) => {
    const time = i * 4;
    chime(time, root, .085, 3);
    chime(time + 1, root + 7, .05, 2);
    chime(time + 2, root + 12, .06, 2);
    notes.forEach((note, j) => {
      chime(time + j * .5, note, .16, j === notes.length - 1 ? 1.6 : 1.1);
      chime(time + j * .5, note + 12, .025, .45);
    });
  });
}
