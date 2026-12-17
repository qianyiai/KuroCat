# Sing-Along

Choose **Interact → Sing-Along → Demo Sing-Along** with a standard 2D or 3D cat.
The 28-second demo uses Web Audio and works offline. The menu can close during
playback. **Lyric bubble** hides the caption and notes while the cat keeps singing.

Use **Open files** to select an audio file and its UTF-8 `.lrc` or `.yrc` together,
or select just the lyrics for a silent timed performance. The host WebView
determines audio codec support. Local limits are 128 MiB of audio and 256 KiB
per lyric file. Playback uses memory only. Global volume and mute apply.

## Connect a local player

Enable KuroCat's MCP server. Use the configured loopback port (default 27420).
`GET /health` advertises `singEventEndpoint`. A local adapter supplies playback
state and timed text. The adapter keeps control of the audio.

```sh
curl -fsS http://127.0.0.1:27420/sing/event \
  -H 'Content-Type: application/json' \
  -d '{"source":"example","title":"Window Light","playing":true,"duration":5,"position":0,"bpm":120,"lrc":"[00:00.00]Good morning sunshine\n[00:02.50]Come dance with me"}'
```

- `action` defaults to `sync`. Send `playing` (boolean), `duration` (seconds, positive,
  up to 86400) and `position` (seconds from zero through duration) on every sync.
  Send a new position immediately on seek and `playing: false` on pause.
- Refresh every 1–2 seconds. The cat stops performing after six seconds without
  an update. Keep `source`, `title`, `artist` and `duration` consistent across updates
  to reuse lyrics. Supply new lyrics when switching tracks. Valid YRC word times
  take precedence over LRC lines. YRC timestamps and lengths are in milliseconds,
  with word starts measured from the beginning of the song.
- The optional fields `bpm` (35–240), `tags` and `instrumental` guide the performance.
  The JSON budget is 256 KiB per event, including up to 64 KiB of `lrc` and
  128 KiB of `yrc`. Labels are trimmed to 64 characters for `source`, 160 each
  for `title` and `artist`, and 40 per tag (up to 16 tags).
- Send `{"action":"stop","source":"example"}` to clear that source, or omit
  `source` to clear any external session. Starting local playback takes over
  until the next active external sync. Paused or stopped bridges leave local
  playback alone.

MCP clients can call `sing_lyrics` with the sync fields above, omitting `action`,
and `stop_singing` with an optional `source`. A successful response confirms event
dispatch. Privacy mode, exclusive scenes and unsupported character rigs can
still hide the performance.
