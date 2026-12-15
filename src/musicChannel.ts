import { emitTo, listen } from '@tauri-apps/api/event';
import type { Track } from './musicMode';

export type MusicCommand =
  | { type: 'demo' | 'toggle' | 'stop' | 'status' }
  | { type: 'audio'; id: string; index: number; data: string }
  | { type: 'load'; name: string; track: Track; audio?: { id: string; count: number; mime: string } }
  | { type: 'preview'; showLyrics: boolean; volume: number };

export interface MusicStatus {
  kind: 'demo' | 'file' | 'timer' | 'external' | 'idle';
  title: string;
  source: string;
  playing: boolean;
  position: number;
  duration: number;
  lyric: string;
  state: 'ready' | 'rest' | 'instrumental' | 'missing' | 'error' | 'paused' | 'stopped' | 'idle';
}

export const AUDIO_CHUNK = 192 * 1024;
export const MAX_AUDIO_BYTES = 128 * 1024 * 1024;

// Menu WebViews can be destroyed after closing. The main window owns playback and object URLs.
// The Vite preview uses a same-origin channel instead of a native event bus.
const native = '__TAURI_INTERNALS__' in window;
const preview = !native && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('kurocat-sing-preview') : null;

function channel<T>(target: 'menu' | 'main', event: string) {
  return {
    async send(payload: T) {
      if (native) await emitTo(target, event, payload);
      else preview?.postMessage({ event, payload });
    },
    async receive(callback: (payload: T) => void) {
      if (native) await listen<T>(event, ev => callback(ev.payload), { target });
      else preview?.addEventListener('message', ev => {
        if (ev.data.event === event) callback(ev.data.payload);
      });
    },
  };
}

export const commands = channel<MusicCommand>('main', 'sing-command');
export const status = channel<MusicStatus>('menu', 'sing-status');
