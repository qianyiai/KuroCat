import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { ExternalPlayback, HEARTBEAT_MS, MusicPerformance, parseLyrics, singFrame } from '../src/musicMode.ts';
import { eyeForSide, scorePassages, singingPose } from '../src/musicExpression.ts';
import { demoSong } from '../src/musicDemo.ts';

const frame = (song, seconds) => singFrame(song.sample(seconds));

test('YRC uses absolute word times, closes between syllables and retires in long gaps', () => {
  const song = new MusicPerformance({
    lrc: '[00:01]fallback',
    yrc: '[1000,6000](1200,400,0)One (1850,300,0)two (5000,400,0)three',
  });
  assert.equal(frame(song, 1.1).caption, '');
  assert.equal(frame(song, 1.4).caption, 'One two three');
  assert.ok(frame(song, 1.4).mouth > .99);
  assert.equal(frame(song, 1.65).mouth, 0);
  assert.equal(frame(song, 3).caption, '');
  assert.equal(frame(song, 5.2).pose.vocal, true);
  assert.equal(frame(song, 5.4).pose.vocal, false);
  assert.equal(frame(song, 1.4).pose.vocal, true);
});

test('LRC supports offset signs, repeated stamps, empty lines and rest retirement', () => {
  const song = new MusicPerformance({
    yrc: 'malformed',
    lrc: '[offset:+350]\n[00:01.35][00:12.35]Hello\n[00:03.35]\n[00:32:35]End',
  });
  assert.equal(frame(song, .9).caption, '');
  assert.equal(frame(song, 1).caption, 'Hello');
  assert.equal(frame(song, 3).caption, '');
  assert.equal(frame(song, 12.5).caption, 'Hello');
  assert.equal(frame(song, 18).caption, '');
  assert.equal(frame(song, 32.1).caption, 'End');
  assert.equal(frame(song, song.duration).caption, '');
  assert.equal(parseLyrics({ lrc: '[offset:-500]\n[01:00]Hi' })[0].start, 60.5);
  assert.equal(parseLyrics({ lrc: '[00:01]'.repeat(5000) + 'Hi' }).length, 4096);
  const arabic = new MusicPerformance({ lrc: '[00:00]نغني معا تحت ضوء القمر' });
  assert.equal(frame(arabic, 3).pose.vocal, true);
  assert.equal(frame(arabic, 5).caption, '');
});

test('credits and instrumental markers do not become vocals', () => {
  const lines = ['Blue – Skies', '作词：A', '作曲: B', '编曲：C', 'Lyrics by Z', '[Interlude]', '♪', 'Sing'];
  const lrc = lines.map((s, i) => '[00:0' + i + ']' + s).join('\n');
  const song = new MusicPerformance({ lrc, title: 'Blue', artist: 'Skies' });
  for (let i = 0; i < 7; i++) assert.equal(frame(song, i).caption, '');
  assert.equal(frame(song, 7).caption, 'Sing');
  assert.equal(frame(new MusicPerformance({ lrc, instrumental: true }), 7).caption, '');
  assert.equal(new MusicPerformance({ lrc: '[00:00]纯音乐，请欣赏' }).instrumental, true);
});

test('negative phrases do not produce wistful delivery and local tags/title influence neutral lines', () => {
  for (const phrase of ['不再难过', '别再哭泣', '別再哭泣', 'not sad', 'No more tears']) {
    assert.equal(scorePassages('', [phrase], []).overall, 'calm');
  }
  assert.equal(scorePassages('Sunshine', ['Clouds'], []).overall, 'bright');
  assert.equal(scorePassages('', ['Clouds'], ['hard rock']).overall, 'fierce');
});

test('all five moods rotate variations, with sided winks and tempo-aware motion', () => {
  for (const [line, mood] of Object.entries({ '阳光': 'bright', '拥抱': 'tender', '眼泪': 'wistful', '怒吼': 'fierce', '平静': 'calm' })) {
    assert.equal(scorePassages('', [line], []).passages[0], mood);
    const eyes = [0, 1, 2].map(i => singingPose(mood, i, .7, .7, 90, true).eye);
    assert.equal(new Set(eyes).size, 3);
  }
  const wink = singingPose('bright', 1, .5, .5, 90, true);
  assert.notEqual(eyeForSide(wink, 1), eyeForSide(wink, -1));
  assert.notEqual(singingPose('bright', 0, .5, .5, 60, true).nod, singingPose('bright', 0, .5, .5, 120, true).nod);
});

test('bridge extrapolates, seeks, pauses, resumes, expires and isolates tracks and sources', () => {
  const bridge = new ExternalPlayback();
  const sync = { source: 'local', title: 'A', playing: true, duration: 90, position: 0 };
  bridge.sync({ ...sync, lrc: '[00:01]Hi\n[00:12]Again' }, 0);
  assert.equal(frame(bridge.song, bridge.position(1200)).caption, 'Hi');
  bridge.sync({ ...sync, position: 12 }, 1300);
  assert.equal(frame(bridge.song, bridge.position(1350)).caption, 'Again');
  bridge.sync({ ...sync, position: 1, playing: false }, 1400);
  assert.equal(bridge.playing(1600), false);
  assert.equal(bridge.position(1600), 1);
  bridge.sync({ ...sync, position: 1 }, 1700);
  assert.equal(frame(bridge.song, bridge.position(1900)).caption, 'Hi');
  assert.equal(bridge.playing(1700 + HEARTBEAT_MS - 1), true);
  assert.equal(bridge.playing(1700 + HEARTBEAT_MS), false);
  bridge.sync({ ...sync, title: 'B' }, 9000);
  assert.equal(bridge.song.ready, false);
  assert.equal(bridge.sync({ action: 'stop', source: 'other' }, 9100), false);
  assert.equal(bridge.playing(9100), true);
  bridge.sync({ action: 'stop' }, 9200);
  assert.equal(bridge.playing(9200), false);
  assert.equal(bridge.song, undefined);
});

test('original demo has timed vocal beats, a wink, a teardrop and a four-second instrumental break', () => {
  const song = new MusicPerformance(demoSong);
  assert.equal(parseLyrics(demoSong).length, 6);
  assert.deepEqual([0, 4, 8, 12, 20, 24].map(t => frame(song, t + .7).pose.mood),
    ['bright', 'bright', 'tender', 'wistful', 'fierce', 'calm']);
  assert.equal(frame(song, 4.7).pose.eye, 'wink');
  assert.ok(frame(song, 12.7).pose.tear > .5);
  assert.ok(frame(song, .22).mouth > .95);
  for (const t of [16, 17.5, 19.99, demoSong.duration]) assert.equal(frame(song, t).caption, '');
});

test('all ten catalogs ship the same nonempty sing-along keys', () => {
  const folder = new URL('../locales/', import.meta.url);
  const files = readdirSync(folder).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 10);
  const menus = files.map(file => JSON.parse(readFileSync(new URL(file, folder))).menu);
  const keys = menu => Object.keys(menu).filter(key => key.startsWith('sing_')).sort();
  assert.ok(keys(menus[0]).includes('sing_lyrics'));
  for (const menu of menus) {
    assert.deepEqual(keys(menu), keys(menus[0]));
    for (const key of keys(menu)) assert.ok(menu[key].trim());
  }
});
