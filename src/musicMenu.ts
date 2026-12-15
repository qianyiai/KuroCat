import { invoke } from '@tauri-apps/api/core';
import { t } from './i18n';
import { AUDIO_CHUNK, MAX_AUDIO_BYTES, commands, status, type MusicStatus } from './musicChannel';

function clock(seconds: number): string {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

function readFile(blob: Blob, binary = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(binary ? String(reader.result).split(',')[1] : String(reader.result));
    reader.onerror = () => reject(reader.error);
    if (binary) reader.readAsDataURL(blob);
    else reader.readAsText(blob);
  });
}

async function loadFiles(files: File[], progress: (fraction: number) => void): Promise<void> {
  const lrc = files.find(f => /\.lrc$/i.test(f.name));
  const yrc = files.find(f => /\.yrc$/i.test(f.name));
  const audio = files.find(f => f !== lrc && f !== yrc &&
    (f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac)$/i.test(f.name)));
  if ((!lrc && !yrc) || files.length !== [lrc, yrc, audio].filter(Boolean).length ||
      (lrc?.size ?? 0) > 256 * 1024 || (yrc?.size ?? 0) > 256 * 1024 ||
      (audio?.size ?? 0) > MAX_AUDIO_BYTES) throw new Error();
  const track = { lrc: lrc && await readFile(lrc), yrc: yrc && await readFile(yrc) };
  const name = (audio || lrc || yrc)!.name.replace(/\.[^.]+$/, '');
  if (!audio) return commands.send({ type: 'load', name, track });

  // Keep individual IPC messages small even in the old WebKitGTK and Win7 hosts.
  const id = String(Date.now());
  const count = Math.ceil(audio.size / AUDIO_CHUNK);
  for (let index = 0; index < count; index++) {
    const data = await readFile(audio.slice(index * AUDIO_CHUNK, (index + 1) * AUDIO_CHUNK), true);
    await commands.send({ type: 'audio', id, index, data });
    progress((index + 1) / count);
  }
  await commands.send({ type: 'load', name, track, audio: { id, count, mime: audio.type } });
}

export function initMusicMenu(): () => void {
  const tile = document.getElementById('tile-mode-sing')!;
  const demo = document.getElementById('sing-demo') as HTMLButtonElement;
  const play = document.getElementById('sing-play') as HTMLButtonElement;
  const stop = document.getElementById('sing-stop') as HTMLButtonElement;
  const load = document.getElementById('sing-load') as HTMLButtonElement;
  const input = document.getElementById('sing-files') as HTMLInputElement;
  const progress = document.getElementById('sing-progress') as HTMLProgressElement;
  const line = document.getElementById('sing-line')!;
  let current: MusicStatus | undefined;
  let failed = false;

  function render(): void {
    if (load.disabled) return;
    const s = current;
    const label = s?.kind === 'external' ? s.source || t('menu.sing_external')
      : s?.kind === 'timer' ? t('menu.sing_timer') : '';
    const title = [label, s?.title].filter(Boolean).join(' · ');
    tile.classList.toggle('is-active', Boolean(s?.playing));
    document.getElementById('sing-sub')!.textContent = s?.kind === 'demo'
      ? t('menu.sing_' + s.state) : title || t('menu.sing_idle');
    document.getElementById('sing-track')!.textContent = title || t('menu.sing_title');
    document.getElementById('sing-time')!.textContent = clock(s?.position || 0) + ' / ' + clock(s?.duration || 0);
    progress.value = s?.duration ? s.position / s.duration : 0;
    line.textContent = failed ? t('menu.sing_error') : s?.lyric || t('menu.sing_' + (s?.state || 'idle'));
    line.title = line.textContent;
    play.disabled = !s || s.kind === 'idle' || s.kind === 'external';
    play.textContent = t(s?.playing ? 'menu.sing_pause' : 'menu.sing_play');
    stop.disabled = !s || s.kind === 'idle';
  }

  const send = (type: 'toggle' | 'stop' | 'demo' | 'status') => {
    failed = false;
    void commands.send({ type }).catch(() => { failed = true; render(); });
  };
  demo.onclick = () => {
    if (document.getElementById('sing-card')!.classList.contains('is-collapsed')) {
      tile.querySelector<HTMLButtonElement>('[data-collapse-toggle]')!.click();
    }
    send('demo');
  };
  play.onclick = () => send('toggle');
  stop.onclick = () => send('stop');
  function keepOpen(keep: boolean): void {
    if ('__TAURI_INTERNALS__' in window) void invoke('set_wardrobe_keep_open', { keep }).catch(() => {});
  }
  load.onpointerdown = () => keepOpen(true);
  load.onclick = () => {
    keepOpen(true);
    input.click();
  };
  input.addEventListener('cancel', () => keepOpen(false));
  input.onchange = async () => {
    keepOpen(false);
    if (!input.files?.length) return;
    failed = false;
    load.disabled = demo.disabled = play.disabled = stop.disabled = true;
    try {
      await loadFiles(Array.from(input.files), fraction => { progress.value = fraction; });
    } catch {
      failed = true;
    } finally {
      input.value = '';
      load.disabled = demo.disabled = false;
      render();
    }
  };
  void status.receive(next => { current = next; render(); }).then(() => send('status'));
  render();
  return render;
}
