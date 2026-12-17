import { scorePassages, singingPose, restingPose, type Mood, type SongCharacter, type SingingPose } from './musicExpression.ts';

interface Word { start: number; end: number }
interface Cue { start: number; end?: number; text: string; words?: Word[] }
interface Lyrics { lrc?: string; yrc?: string; instrumental?: boolean }
export interface Track extends Lyrics, SongCharacter { title?: string; artist?: string }
export interface Sync extends Track {
  action?: 'sync';
  playing: boolean;
  duration: number;
  position: number;
  source?: string;
}
export type SingEvent = Sync | { action: 'stop'; source?: string };

// Limit expanded timestamps too: a single LRC line can contain thousands of repeats.
const MAX_CUES = 4096;
const MAX_LINE = 512;
export function parseLyrics({ yrc, lrc }: Lyrics): Cue[] {
  const cues: Cue[] = [];
  const offset = (s: string) => Number(/\[offset:\s*([+-]?\d{1,8})\]/i.exec(s)?.[1] || 0) / 1000;
  const shift = offset(yrc || '');
  for (const line of (yrc || '').split(/\r?\n/)) {
    const stamp = /^\[(\d{1,9}),(\d{1,9})\](.*)$/.exec(line.trim());
    if (!stamp || !+stamp[2]) continue;
    const words: Word[] = [];
    let text = '';
    for (const [, time, length, token] of stamp[3].matchAll(/\((\d{1,9}),(\d{1,9}),\d+\)([^()]*)/g)) {
      if (token.trim() && +length) {
        const start = +time / 1000 - shift;
        words.push({ start, end: start + +length / 1000 });
      }
      text += token;
      if (words.length >= MAX_LINE || text.length >= MAX_LINE) break;
    }
    if (!words.length) continue;
    const start = +stamp[1] / 1000 - shift;
    cues.push({ start, end: start + +stamp[2] / 1000, text: text.trim().slice(0, MAX_LINE), words });
    if (cues.length >= MAX_CUES) break;
  }
  if (!cues.length && lrc) {
    const shift = offset(lrc);
    for (const line of lrc.split(/\r?\n/)) {
      const stamps = [...line.matchAll(/\[(\d{1,4}):([0-5]\d(?:[.:]\d{1,3})?)\]/g)];
      if (!stamps.length) continue;
      const last = stamps[stamps.length - 1];
      const text = line.slice(last.index! + last[0].length).trim().slice(0, MAX_LINE);
      for (const [, m, s] of stamps) {
        cues.push({ start: +m * 60 + Number(s.replace(':', '.')) - shift, text });
        if (cues.length >= MAX_CUES) break;
      }
      if (cues.length >= MAX_CUES) break;
    }
  }
  return cues.sort((a, b) => a.start - b.start);
}

function singableText(text: string, title: string, artist: string, opening: boolean): string {
  if (/^(?:作[词詞曲]|[編编]曲)\s+/.test(text)) return '';
  if (/^(?:lyrics|written|composed|arranged|produced)\s+by\b/i.test(text)) return '';
  if (/^(?:(?:作\s*)?[词詞曲]|[编編]曲|[词詞]曲|制作(?:人|团队)?|製作人|作[詞词]人|混音|录音|母带|出品(?:人)?|演唱|歌手|原唱|和声|监制|发行|吉他|贝斯|lyrics(?: by)?|compos(?:ed by|er)|written by|prod(?:uced)? by|arrang(?:ed by|er))\s*[:：]/i.test(text)) return '';
  if (/^[\s♪♫♬~～·…—.\-]*$/.test(text) || /^(?:\[|【|\(|（)?\s*(?:前奏|间奏|間奏|尾奏|纯音乐.*|純音樂.*|伴奏|instrumental|intro|outro|interlude|chorus|verse\s*\d*|bridge|solo)\s*(?:\]|】|\)|）)?$/i.test(text)) return '';
  if (opening) {
    const norm = (v: string) => v.toLowerCase().replace(/[\s·•—–\-:：]/g, '');
    const line = norm(text), song = norm(title), performer = norm(artist);
    if ([song, performer, song + performer, performer + song].includes(line)) return '';
  }
  return text;
}

function estimatedVocalLength(text: string): number {
  const units = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length;
  const words = (text.match(/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}]+/gu) || []).length;
  return Math.min(9, Math.max(2.3, 1.15 + units * .42 + words * .48));
}

interface Phrase extends Cue { until: number; mood: Mood; variant: number }
export interface Sample {
  time: number;
  bpm: number | null;
  mood: Mood;
  phrase?: Phrase;
}
export interface PerformanceFrame { caption: string; mouth: number; pose: SingingPose }
export const silent: PerformanceFrame = { caption: '', mouth: 0, pose: restingPose };
export type Singer = () => PerformanceFrame;

export function singFrame({ phrase, bpm, mood, time: t }: Sample): PerformanceFrame {
  const words = phrase?.words;
  const index = words?.findIndex(w => w.end > t) ?? -1;
  const word = words?.[index];
  const rest = words && (!word || (t < word.start && (!index || word.start - words[index - 1].end > 1.5)));
  if (!phrase || t >= phrase.until || rest) {
    return { ...silent, pose: singingPose(mood, 0, t, 0, bpm, false) };
  }
  const elapsed = t - phrase.start;
  const phase = word ? (t - word.start) / Math.max(.08, word.end - word.start) : elapsed * 2.9;
  const mouth = word && t < word.start ? 0 : .13 + .87 * Math.abs(Math.sin(Math.PI * phase));
  const slot = Math.floor(elapsed / 4.2);
  return {
    caption: phrase.text, mouth,
    pose: singingPose(phrase.mood, phrase.variant + slot, t, elapsed - slot * 4.2, bpm, true),
  };
}

// Stateless sampling keeps seeks, repeated timestamps and audio clock corrections deterministic.
export class MusicPerformance {
  readonly duration: number;
  readonly instrumental: boolean;
  readonly ready: boolean;
  private readonly bpm: number | null;
  private readonly overall: Mood;
  private readonly phrases: Phrase[];

  constructor(track: Track) {
    const { title = '', artist = '', tags = [], bpm } = track;
    const cues = parseLyrics(track);
    this.instrumental = Boolean(track.instrumental) || (cues.length === 1 && /^\[?instrumental\]?$/i.test(cues[0].text)) || cues.some(c =>
      /^(?:[纯純]音[乐樂](?:[，, ]*[请請]欣[赏賞][。！! ]*)?|instrumental only)$/i.test(c.text));
    const lyrics = cues.map((cue, i) => singableText(cue.text, title, artist, cues.length > 1 && i < 3 && cue.start < 20));
    const { overall, passages } = scorePassages(title, lyrics, tags);
    this.overall = overall;
    this.bpm = bpm && bpm >= 35 && bpm <= 240 ? bpm : null;
    this.ready = lyrics.some(Boolean);
    let seed = 0;
    for (const c of title + artist) seed = (seed * 31 + c.charCodeAt(0)) % 6;
    this.phrases = cues.map((cue, i) => {
      const next = cues[i + 1]?.start ?? Infinity;
      const text = lyrics[i];
      const estimated = cue.start + estimatedVocalLength(text);
      const end = cue.end ?? (next <= estimated + 1.5 ? next : estimated);
      return { ...cue, text, until: Math.min(end, next), mood: passages[i], variant: seed + i };
    });
    this.duration = Math.max(0, this.phrases[this.phrases.length - 1]?.until || 0);
  }

  sample(time: number): Sample {
    let lo = 0, hi = this.phrases.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.phrases[mid].start <= time) lo = mid + 1;
      else hi = mid;
    }
    const phrase = this.phrases[lo - 1];
    return {
      time, bpm: this.bpm, mood: this.overall,
      phrase: !this.instrumental && phrase?.text && time < phrase.until ? phrase : undefined,
    };
  }
}

export const HEARTBEAT_MS = 6000;

export class ExternalPlayback {
  state?: Sync;
  song?: MusicPerformance;
  private sampledAt = 0;

  sync(event: SingEvent, now: number): boolean {
    const prev = this.state;
    if (event.action === 'stop') {
      if (event.source && event.source !== prev?.source) return false;
      this.state = this.song = undefined;
      return true;
    }
    const same = prev && prev.source === event.source && prev.title === event.title &&
      prev.artist === event.artist && prev.duration === event.duration;
    if (!same && !event.playing && prev?.playing) return false;
    // Only reuse omitted lyrics on the same track. A fresh LRC must supersede an old YRC.
    const next = same ? { ...prev, ...event } : { ...event };
    if (event.lrc !== undefined || event.yrc !== undefined) {
      next.lrc = event.lrc;
      next.yrc = event.yrc;
    }
    if (!same || prev.lrc !== next.lrc || prev.yrc !== next.yrc ||
        prev.instrumental !== next.instrumental || prev.bpm !== next.bpm ||
        JSON.stringify(prev.tags) !== JSON.stringify(next.tags)) {
      this.song = new MusicPerformance(next);
    }
    this.state = next;
    this.sampledAt = now;
    return true;
  }

  position(now: number): number {
    const s = this.state;
    if (!s) return 0;
    const elapsed = Math.min(HEARTBEAT_MS, Math.max(0, now - this.sampledAt));
    return s.playing ? Math.min(s.duration, s.position + elapsed / 1000) : s.position;
  }

  playing(now: number): boolean {
    const s = this.state;
    return Boolean(s?.playing && now - this.sampledAt < HEARTBEAT_MS && this.position(now) < s.duration);
  }
}
