import { emit, listen } from '@tauri-apps/api/event';
import { commands, status, AUDIO_CHUNK, MAX_AUDIO_BYTES, type MusicCommand, type MusicStatus } from './musicChannel';
import { demoSong, playDemo } from './musicDemo';
import { ExternalPlayback, MusicPerformance, singFrame, type Sample, type SingEvent } from './musicMode';
import { MusicStage, type CatRig } from './musicStage';

interface LocalSong {
  kind: 'demo' | 'file' | 'timer';
  title: string;
  song: MusicPerformance;
  duration: number;
  audio?: HTMLAudioElement;
}

interface PlayerView {
  target: () => CatRig | null;
  privacy: () => boolean;
  showLyrics: () => boolean;
  mirror: () => boolean;
  preview: (visible: boolean) => void;
  layout: () => void;
  onChange: () => void;
}

export class MusicPlayer {
  private readonly external = new ExternalPlayback();
  private local?: LocalSong;
  private transfer?: { id: string; chunks: Blob[] };
  private transferTimeout?: number;
  private demo?: { ctx: AudioContext; gain: GainNode };
  private volume = 1;
  private offset = 0;
  private startedAt = 0;
  private playing = false;
  private error = false;
  private timer?: number;
  private lastStatus = 0;
  private lastMirror = 0;
  private mirrored?: Sample;
  private mirroredText = '';
  private readonly stage: MusicStage;
  private readonly view: PlayerView;

  constructor(view: PlayerView) {
    this.view = view;
    this.stage = new MusicStage(() => this.sample(), view.layout, view.onChange);
  }

  async connect(): Promise<void> {
    await commands.receive(command => this.command(command));
    if ('__TAURI_INTERNALS__' in window) {
      await listen<SingEvent>('sing-music-event', ev => this.sync(ev.payload), { target: 'main' });
    }
  }

  get active(): boolean { return this.stage.active; }
  get visible(): boolean { return this.stage.visible; }

  setVolume(volume: number, muted: boolean): void {
    this.volume = muted ? 0 : volume;
    if (this.demo) this.demo.gain.gain.value = this.volume;
    if (this.local?.audio) this.local.audio.volume = this.volume;
  }

  private position(now: number): number {
    if (this.external.state) return this.external.position(now);
    if (this.local?.audio) return this.local.audio.currentTime;
    if (!this.playing) return this.offset;
    return this.offset + (this.demo ? this.demo.ctx.currentTime - this.startedAt : (now - this.startedAt) / 1000);
  }

  private sample(): Sample {
    const song = this.external.song ?? this.local!.song;
    return song.sample(this.position(performance.now()));
  }

  private pause(): void {
    this.offset = this.position(performance.now());
    this.playing = false;
    this.local?.audio?.pause();
    if (this.demo) {
      void this.demo.ctx.close().catch(() => {});
      this.demo = undefined;
    }
  }

  private clear(): void {
    this.pause();
    const audio = this.local?.audio;
    if (audio) {
      audio.onerror = audio.onended = audio.onloadedmetadata = null;
      URL.revokeObjectURL(audio.src);
      audio.removeAttribute('src');
      audio.load();
    }
    this.offset = 0;
    this.local = undefined;
    this.external.sync({ action: 'stop' }, 0);
    this.error = false;
  }

  private fail(): void {
    this.clear();
    this.error = true;
    this.refresh();
  }

  private play(): void {
    const local = this.local;
    if (!local) return;
    if (local.audio) {
      const audio = local.audio;
      void audio.play().catch(() => {
        if (this.local === local && this.playing) this.fail();
      });
    } else if (local.kind === 'demo') {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const gain = ctx.createGain();
      this.demo = { ctx, gain };
      gain.gain.value = this.volume;
      gain.connect(ctx.destination);
      this.startedAt = ctx.currentTime;
      playDemo(ctx, gain, this.offset);
      void ctx.resume().catch(() => { if (this.demo?.ctx === ctx) this.fail(); });
    } else {
      this.startedAt = performance.now();
    }
    this.playing = true;
  }

  sync(event: SingEvent): void {
    // Stops and paused heartbeats from an old bridge must never stop local audio.
    if (this.local && (event.action === 'stop' || !event.playing)) return;
    if (this.local) this.clear();
    if (this.external.sync(event, performance.now())) {
      this.error = false;
      this.refresh();
    }
  }

  command(cmd: MusicCommand): void {
    try {
      switch (cmd.type) {
        case 'audio': {
          if (!cmd.index) this.transfer = { id: cmd.id, chunks: [] };
          const upload = this.transfer;
          if (!upload || upload.id !== cmd.id || upload.chunks.length !== cmd.index ||
              cmd.index * AUDIO_CHUNK >= MAX_AUDIO_BYTES || cmd.data.length > AUDIO_CHUNK * 4 / 3) return;
          const binary = atob(cmd.data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
          upload.chunks.push(new Blob([bytes]));
          // Release a partial upload if the settings window disappears mid-transfer.
          window.clearTimeout(this.transferTimeout);
          this.transferTimeout = window.setTimeout(() => { this.transfer = undefined; }, 30000);
          return;
        }
        case 'load': {
          window.clearTimeout(this.transferTimeout);
          const song = new MusicPerformance({ ...cmd.track, title: cmd.name });
          const upload = this.transfer;
          this.transfer = undefined;
          if ((!song.ready && !song.instrumental) || (!cmd.audio && !song.duration)) return this.fail();
          this.clear();
          const local: LocalSong = { title: cmd.name, kind: cmd.audio ? 'file' : 'timer', song, duration: song.duration };
          this.local = local;
          if (cmd.audio) {
            if (!upload || upload.id !== cmd.audio.id || upload.chunks.length !== cmd.audio.count) return this.fail();
            const audio = new Audio();
            local.audio = audio;
            audio.volume = this.volume;
            audio.onloadedmetadata = () => {
              if (Number.isFinite(audio.duration)) local.duration = audio.duration;
              this.refresh();
            };
            audio.onended = () => this.command({ type: 'stop' });
            audio.onerror = () => { if (this.local === local) this.fail(); };
            audio.src = URL.createObjectURL(new Blob(upload.chunks, { type: cmd.audio.mime }));
          }
          this.play();
          break;
        }
        case 'demo':
          this.clear();
          this.local = { kind: 'demo', title: 'Little Keys', song: new MusicPerformance(demoSong), duration: demoSong.duration };
          this.play();
          break;
        case 'toggle':
          if (this.playing) this.pause();
          else this.play();
          break;
        case 'stop':
          if (!this.local) {
            this.clear();
            break;
          }
          this.pause();
          this.offset = 0;
          if (this.local.audio) this.local.audio.currentTime = 0;
          break;
        case 'preview':
          if (!('__TAURI_INTERNALS__' in window)) {
            this.view.preview(cmd.showLyrics);
            this.setVolume(cmd.volume, false);
          }
          break;
      }
      this.refresh();
    } catch {
      this.transfer = undefined;
      this.fail();
    }
  }

  // Mirror only the current phrase. Files, track metadata and hidden captions stay local.
  private mirror(sample: Sample | undefined, caption: string, now: number, force: boolean): void {
    if (!sample && !this.mirrored) return;
    const phrase = sample?.phrase;
    if (sample && this.mirrored && !force && phrase === this.mirrored.phrase &&
        caption === this.mirroredText && now - this.lastMirror < 1000) return;
    const display = sample ? { ...sample, phrase: phrase && { ...phrase, text: caption } } : null;
    void emit('sing-display', display).catch(() => {});
    this.mirrored = sample;
    this.mirroredText = caption;
    this.lastMirror = now;
  }

  private updateStatus(now: number, playing: boolean, lyric: string): void {
    const ext = this.external.state;
    const song = this.external.song ?? this.local?.song;
    const hidden = this.view.privacy();
    const position = this.position(now);
    let state: MusicStatus['state'] = 'idle';
    if (this.error) state = 'error';
    else if (song && !playing) state = position === 0 ? 'stopped' : 'paused';
    else if (song?.instrumental) state = 'instrumental';
    else if (song && !song.ready) state = 'missing';
    else if (playing) state = lyric ? 'ready' : 'rest';
    void status.send({
      kind: ext ? 'external' : this.local?.kind ?? 'idle',
      title: hidden ? '' : ext?.title || this.local?.title || '',
      source: hidden ? '' : ext?.source || '',
      duration: ext?.duration ?? this.local?.duration ?? 0,
      position, playing, state, lyric,
    }).catch(() => {});
    this.lastStatus = now;
  }

  refresh(force = true): void {
    const now = performance.now();
    if (this.playing && this.local && !this.local.audio && this.position(now) >= this.local.duration) {
      return this.command({ type: 'stop' });
    }
    const playing = this.playing || this.external.playing(now);
    const target = playing && !this.view.privacy() ? this.view.target() : null;
    const sample = target ? this.sample() : undefined;
    const lyric = sample ? singFrame(sample).caption : '';
    const caption = this.view.showLyrics() ? lyric : '';
    this.stage.update(target, caption);
    this.mirror(this.view.mirror() ? sample : undefined, caption, now, force);
    if (force || !playing || now - this.lastStatus >= 400) this.updateStatus(now, playing, lyric);
    if (playing && !this.timer) this.timer = window.setInterval(() => this.refresh(false), 80);
    if (!playing && this.timer) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
