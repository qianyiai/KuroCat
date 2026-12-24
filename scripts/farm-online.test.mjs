import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/farmOnlineSocial.ts'], bundle: true,
  platform: 'node', format: 'esm', write: false });
const { SupabaseSocialProvider } = await import('data:text/javascript;base64,'
  + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

test('concurrent online reads share one anonymous login and use authenticated RPCs', async () => {
  let logins = 0;
  const calls = [];
  const profile = { id: 'person', friendCode: 'KURO-123456789ABC', nickname: '小猫', catBreed: 'black' };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      signInAnonymously: async () => { logins++; return { error: null }; },
    },
    rpc: async (name, args) => {
      calls.push([name, args]);
      return { data: { profile, list: [], leaderboard: [], logs: [] }[args.op], error: null };
    },
  };
  const online = new SupabaseSocialProvider({ client, catBreed: () => 'black' });
  const results = await Promise.all([online.getProfile(), online.listFriends(), online.getLeaderboard(), online.getLogs()]);
  assert.deepEqual(results, [profile, [], [], []]);
  assert.equal(logins, 1);
  assert.deepEqual(calls.map(([, { op }]) => op).sort(), ['leaderboard', 'list', 'logs', 'profile']);
  assert.ok(calls.every(([name]) => name === 'kuro_api'));
});

test('online friend code adds a real friend and reports server availability', async () => {
  const friendId = '00000000-0000-4000-8000-000000000001';
  const snapshot = { owner: { id: friendId, nickname: '桃桃' }, themeId: 'flower',
    plots: [{ canSteal: true, canWater: false }, { canSteal: false, canWater: true }] };
  const calls = [];
  const client = { auth: { getSession: async () => ({ data: { session: {} }, error: null }) },
    rpc: async (_name, args) => {
      calls.push(args);
      if (args.op === 'add') return { data: { friendId }, error: null };
      if (args.op === 'visit') return { data: snapshot, error: null };
      return { data: null, error: { code: 'PGRST202', message: 'missing' } };
    } };
  const online = new SupabaseSocialProvider({ client, catBreed: () => 'black' });
  assert.deepEqual(await online.addFriendByCode('KURO-123456789ABC'), {
    profile: snapshot.owner, themeId: 'flower', stealablePlots: 1, waterablePlots: 1,
  });
  assert.deepEqual(calls.map(call => call.op), ['add', 'visit']);
  await assert.rejects(online.getLeaderboard(), /数据库尚未初始化/);
});
