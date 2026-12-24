import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';

// Run the production TypeScript rules in memory without a browser or a player's local save.
const bundle = await build({ stdin: { contents: `
  export * from './src/farm';
  export * from './src/farmSocial';
  export * from './src/keyboardLayout';
  export * from './src/farmMap';
  export * from './src/farmNavigation';
  export * from './src/farmCatalog';
  export * from './src/farmFarmerArt';
  export * from './src/farmSprites';
  export * from './src/farmInfo';
  export { WarehousePhysics } from './src/farmWarehouse';
`,
  resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const { FarmGame, LocalMockSocialProvider, earnedSocialMedals, getKeyboardLayout, plotStage, farmFieldLayout, farmCellPoint, mapGeometry, villageRoads,
  FarmNavigation, sampleFarmRoute, FARMER_RULES, COTTAGE_ECONOMY, CROPS, BOUQUET, projectFarmer, drawFarmer, registerFarmImage, handbook, cottageSummary, storageText, WarehousePhysics }
  = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const legacyKey = 'kurocat-farm-v1';
const saveKey = 'kurocat-farm-v6';
const farmers = [{ id: 's-0', homeKey: 's', slot: 0 }];
const cottageIncome = { carryMs: 0, earnedCycles: 0, claimedCycles: 0 };
const activeFarms = [];

// Node 18/22 lack Web Locks. Keep the browser fallback test independent of the test runner version.
if (!globalThis.navigator?.locks) {
  const queues = new Map();
  const locks = {
    request(name, { signal }, work) {
      const next = (queues.get(name) ?? Promise.resolve()).then(() => {
        signal.throwIfAborted();
        return work();
      });
      queues.set(name, next.catch(() => {}));
      return next;
    },
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => ({ locks }) });
}

function storage(entries = []) {
  const records = new Map(entries);
  const writes = [];
  return { writes, getItem: key => records.get(key) ?? null, setItem: (key, value) => {
    writes.push(key);
    records.set(key, value);
  } };
}
function suspendFarms() {
  for (const f of activeFarms.splice(0)) f.suspendStorage();
}
afterEach(suspendFarms);

function useStorage(store) {
  suspendFarms();
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
  return store;
}
function openFarm(wallNow = () => 0) {
  // T01–T05 use the monotonic clock alone. T06 injects an independent epoch clock.
  const f = new FarmGame(wallNow);
  activeFarms.push(f);
  return f;
}
async function waitFor(condition) {
  for (let i = 0; i < 100 && !condition(); i++) await delay(5);
  assert.ok(condition(), 'Web Locks did not reach the expected state');
}
async function writer(f = openFarm()) {
  await waitFor(() => f.canPlay());
  return f;
}
async function game(fields = {}) {
  useStorage(storage());
  const f = await writer();
  const save = { v: 5, coins: 1000, harvests: 0, totalKeystrokes: 8, plots: {}, keyPressCounts: { a: 8 }, ...fields };
  const result = f.importSave(JSON.stringify(save));
  assert.ok(result.ok, result.msg);
  return f;
}

test('batch drop commits only the available slots at the top, and reload recovers every shelf and box unit', async () => {
  const farm = await game({ inventory: { tomato: { normal: 54 } } });
  assert.equal(farm.dropWarehouseStock('tomato', 'normal', 1, 54).ok, true);
  const items = farm.getWarehouseItems();
  assert.equal(items.length, 48);
  assert.equal(new Set(items.map(i => i.id)).size, 48);
  assert.ok(items.every(i => i.y === .1));
  assert.equal(farm.countStock('tomato'), 6);
  const checkpoint = farm.exportSave();
  assert.equal(farm.dropWarehouseStock('tomato', 'normal', 1, 1).ok, false);
  assert.equal(farm.exportSave(), checkpoint);
  farm.suspendStorage();
  const reopened = await writer();
  assert.deepEqual(reopened.getWarehouseItems(), items);
  assert.equal(reopened.collectWarehouseItems().ok, true);
  assert.equal(reopened.countStock('tomato'), 54);
  assert.equal(reopened.getWarehouseItems().length, 0);
});

test('warehouse contacts advance through Lv.12, preserve quality, and stop at the cap', async () => {
  const radii = [0, 13, 17, 21, 26, 31, 36, 41, 46, 51, 56, 61, 66];
  for (let tier = 1; tier <= 12; tier++) {
    const first = { id: 'first', cropId: 'tomato', quality: 'shiny', tier, x: .5, y: .5 };
    const second = { ...first, id: 'second', x: .5 + radii[tier]/540 };
    const farm = await game({ warehouseItems: [first, second] });
    const coins = farm.getCoins();
    const physics = new WarehousePhysics((...args) => farm.mergeWarehouseItems(...args));
    physics.sync(farm.getWarehouseItems());
    physics.step();
    if (tier < 12) {
      assert.equal(physics.bodies.length, 1);
      assert.equal(physics.bodies[0].radius, radii[tier+1]);
      assert.equal(farm.getWarehouseItems()[0].tier, tier+1);
      assert.equal(farm.getWarehouseItems()[0].quality, 'shiny');
      assert.equal(physics.bodies[0].celebrate > 0, tier === 11);
    } else {
      assert.equal(physics.bodies.length, 2);
      assert.deepEqual(farm.getWarehouseItems(), [first, second]);
      assert.equal(farm.mergeWarehouseItems('first', 'second', .5, .5), undefined);
    }
    assert.equal(farm.getCoins(), coins);
  }
});

test('giant crops have larger physical and painted footprints at every merge tier', async () => {
  for (const tier of [1, 4, 8, 9, 10, 11, 12]) {
    const items = ['normal', 'giant'].map((quality, index) => ({
      id: `${quality}-${tier}`, cropId: 'tomato', quality, tier,
      x: index ? .73 : .27, y: .5,
    }));
    const physics = new WarehousePhysics(() => undefined);
    physics.sync(items);
    assert.equal(physics.bodies[1].radius, physics.bodies[0].radius * 1.5);
  }
  const farm = await game({ warehouseItems: [
    { id: 'giant-a', cropId: 'tomato', quality: 'giant', tier: 8, x: .48, y: .5 },
    { id: 'giant-b', cropId: 'tomato', quality: 'giant', tier: 8, x: .52, y: .5 },
  ] });
  const physics = new WarehousePhysics((...args) => farm.mergeWarehouseItems(...args));
  physics.sync(farm.getWarehouseItems());
  physics.step();
  assert.equal(physics.bodies.length, 1);
  assert.equal(physics.bodies[0].quality, 'giant');
  assert.equal(physics.bodies[0].tier, 9);
  assert.equal(physics.bodies[0].radius, 76.5);
});

test('ordinary, giant and shiny crops merge only with the same quality and crop', async () => {
  for (const [firstQuality, secondQuality, cropId] of [
    ['normal', 'giant', 'tomato'], ['normal', 'shiny', 'tomato'],
    ['giant', 'shiny', 'tomato'], ['shiny', 'shiny', 'carrot'],
  ]) {
    const first = { id: 'first', cropId: 'tomato', quality: firstQuality, tier: 8, x: .5, y: .5 };
    const second = { ...first, id: 'second', cropId, quality: secondQuality, x: .5 + 46/540 };
    const farm = await game({ warehouseItems: [first, second] });
    assert.equal(farm.mergeWarehouseItems('first', 'second', .5, .5), undefined);
    const physics = new WarehousePhysics((...args) => farm.mergeWarehouseItems(...args));
    physics.sync(farm.getWarehouseItems());
    physics.step();
    assert.equal(physics.bodies.length, 2);
    assert.deepEqual(farm.getWarehouseItems(), [first, second]);
  }
});

test('a completed Lv.12 crop survives collection, shelf drop, sale and save import', async () => {
  const item = { id: 'max', cropId: 'tomato', quality: 'giant', tier: 12, x: .5, y: .5 };
  const farm = await game({ warehouseItems: [item] });
  assert.equal(farm.collectWarehouseItems().ok, true);
  const stock = farm.getInventory().entries.find(entry => entry.crop.id === 'tomato' && entry.quality === 'giant' && entry.tier === 12);
  assert.equal(stock.count, 1);
  const save = farm.exportSave();
  assert.equal(farm.importSave(save).ok, true);
  assert.equal(farm.dropWarehouseStock('tomato', 'giant', 12, 1).ok, true);
  assert.equal(farm.getWarehouseItems()[0].tier, 12);
  assert.equal(farm.collectWarehouseItems().ok, true);
  assert.equal(farm.sellStock('tomato', 'giant', 1, new Date('2026-01-01T00:00:00Z'), 12).ok, true);
  const invalid = JSON.parse(farm.exportSave());
  invalid.warehouseItems = [{ ...item, tier: 13 }];
  assert.equal(farm.importSave(JSON.stringify(invalid)).ok, false);
});

test('merge milestones persist by crop and quality through sales and save imports', async () => {
  for (const [quality, sourceTier, milestone] of [
    ['normal', 2, 3], ['giant', 4, 5], ['shiny', 6, 7], ['normal', 8, 9], ['shiny', 11, 12],
  ]) {
    const first = { id: 'first', cropId: 'tomato', quality, tier: sourceTier, x: .48, y: .5 };
    const second = { ...first, id: 'second', x: .52 };
    const farm = await game({ warehouseItems: [first, second] });
    assert.equal(farm.getMergeRecord('tomato', quality), sourceTier >= 3 ? sourceTier : 0);
    const coins = farm.getCoins();
    assert.equal(farm.mergeWarehouseItems('first', 'second', .5, .5).tier, milestone);
    assert.equal(farm.getMergeRecord('tomato', quality), milestone);
    assert.equal(farm.getMergeRecord('carrot', quality), 0);
    assert.equal(farm.getMergeRecord('tomato', quality === 'normal' ? 'giant' : 'normal'), 0);
    assert.equal(farm.getCoins(), coins);
    assert.equal(farm.collectWarehouseItems().ok, true);
    assert.equal(farm.sellStock('tomato', quality, 1, new Date('2026-01-01T00:00:00Z'), milestone).ok, true);
    assert.equal(farm.getMergeRecord('tomato', quality), milestone);
    const save = farm.exportSave();
    assert.equal(farm.importSave(save).ok, true);
    assert.equal(farm.getMergeRecord('tomato', quality), milestone);
    assert.equal(JSON.parse(save).mergeRecords[`tomato/${quality}`], milestone);
  }
});

test('a failed merge save cannot award a milestone or consume either crop', async () => {
  const first = { id: 'first', cropId: 'tomato', quality: 'normal', tier: 2, x: .48, y: .5 };
  const second = { ...first, id: 'second', x: .52 };
  const farm = await game({ warehouseItems: [first, second] });
  const store = globalThis.localStorage;
  const write = store.setItem;
  store.setItem = () => { throw new Error('disk full'); };
  assert.equal(farm.mergeWarehouseItems('first', 'second', .5, .5), undefined);
  assert.equal(farm.getMergeRecord('tomato', 'normal'), 0);
  assert.deepEqual(farm.getWarehouseItems(), [first, second]);
  store.setItem = write;
});

test('restored warehouse bodies distinguish a supported stack from an interrupted fall', () => {
  const physics = new WarehousePhysics(() => undefined);
  const base = { id: 'base', cropId: 'tomato', tier: 4, quality: 'normal', x: .5, y: 302/340 };
  const top = { ...base, id: 'top', tier: 1, y: 263/340 };
  physics.sync([top, base], true);
  assert.equal(physics.hasUnsupportedBody(), false);
  physics.sync([{ ...top, y: .1 }, base], true);
  assert.equal(physics.hasUnsupportedBody(), true);
  for (let i = 0; i < 600; i++) physics.step();
  assert.equal(physics.hasUnsupportedBody(), false);
  assert.equal(physics.bodies.length, 2);
});

// Recorded with the unmodified v5 FarmGame at T01. Keep the original storage bytes intact.
const legacy = JSON.parse(readFileSync(new URL('./farm-v5.fixture.json', import.meta.url), 'utf8'));
const completeV5 = legacy.established.input;
const completeV6 = { ...JSON.parse(completeV5), v: 6, farmers, cottageIncome };
const completeV6WithRecords = { ...completeV6, mergeRecords: { 'tomato/shiny': 3 } };
const withoutPlantingIds = save => ({ ...save, plots: Object.fromEntries(Object.entries(save.plots)
  .map(([key, { pid: _, ...plot }]) => [key, plot])) });

test('complete v5 migrates and round-trips every field through both keyboard layouts', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const f = await writer();
  assert.equal(getKeyboardLayout('65').keys.some(key => key.id === 'np_7'), false);
  assert.equal(getKeyboardLayout('108').keys.some(key => key.id === 'np_7'), true);
  for (const layout of ['65', '108', '65']) {
    f.setKeyboardLayout(layout);
    assert.equal(plotStage(f.getPlot('a')), 'growing');
    assert.equal(plotStage(f.getPlot('d')), 'ripe');
    assert.equal(plotStage(f.getPlot('np_7')), 'wilted');
    const exported = JSON.parse(f.exportSave());
    assert.ok(Object.values(exported.plots).every(plot => /^[a-f0-9-]{36}$/.test(plot.pid)));
    assert.deepEqual(withoutPlantingIds(exported), completeV6WithRecords);
  }
  assert.equal(store.getItem(legacyKey), completeV5);
  assert.deepEqual(JSON.parse(store.getItem(saveKey)), completeV6);
});

test('an empty origin starts normally and persists the first played farm to v6', async t => {
  t.mock.method(Math, 'random', () => 0);
  const store = useStorage(storage());
  const f = await writer();
  assert.deepEqual(store.writes, []);
  f.onKeyPress('a', 0);
  f.suspendStorage();
  const reopened = await writer();
  assert.equal(reopened.getPlot('a').crop.id, 'carrot');
  assert.equal(reopened.getStats().totalKeystrokes, 1);
  assert.equal(store.getItem(legacyKey), null);
  assert.deepEqual(store.writes, [saveKey]);
});

test('frozen v5 trace records the historical unknown-version overwrite after a keypress', () => {
  assert.equal(legacy.established.loadedCoins, 1234);
  assert.equal(JSON.parse(legacy.established.output).keyPressCounts.s, 1);
  assert.equal(JSON.parse(legacy.unknown.input).v, 999);
  assert.equal(legacy.unknown.loadedCoins, 0);
  const overwritten = JSON.parse(legacy.unknown.output);
  assert.equal(overwritten.v, 5);
  assert.equal(overwritten.coins, 0);
  assert.equal(overwritten.totalKeystrokes, 1);
  assert.deepEqual(overwritten.keyPressCounts, { a: 1 });
});

test('one paid cottage blueprint still unlocks multiple cottages and freshness does not stack', async () => {
  const f = await game({ plots: { d: { c: 'carrot', g: 1, fresh: 60000 } } });
  assert.ok(f.buyBlueprint('cottage').ok);
  assert.ok(f.placeBuilding('a', 'cottage', 0).ok);
  assert.ok(f.placeBuilding('s', 'cottage', 0).ok);
  assert.equal(f.getCoins(), 840 - COTTAGE_ECONOMY.additionalBuildCost);
  f.tick(0);
  f.tick(30000);
  assert.equal(f.getPlot('d').fresh, 36000);
  assert.equal(f.getCoins(), 840 - COTTAGE_ECONOMY.additionalBuildCost);
});
test('v1–v4 preserve planting, holdings, warehouse instances and reward cursor on migration and reload', async () => {
  for (const v of [1,2,3,4]) {
    const extra = v >= 3 ? { inventory: { carrot: { giant: 3 } }, socialRewardCursors: { local: 4 } } : {};
    if (v === 4) Object.assign(extra, {
      warehouseItems: [{ id: 'test', cropId: 'tomato', quality: 'shiny', tier: 3, x: .43, y: .84 }],
      mergedInventory: [{ cropId: 'carrot', tier: 2, quality: 'normal', count: 5 }],
    });
    const old = JSON.stringify({ v, coins: 1000, harvests: 0, totalKeystrokes: 8,
      keyPressCounts: { a: 8 }, plots: { a: { c: 'carrot', g: .5 } }, ...extra });
    const store = useStorage(storage([[legacyKey, old]]));
    const f = await writer();
    const migrated = JSON.parse(f.exportSave());
    assert.equal(migrated.v,6);
    assert.equal(migrated.coins,1000);
    assert.equal(migrated.plots.a.g,.5);
    assert.deepEqual(migrated.keyPressCounts,{a:8});
    assert.deepEqual(migrated.buildings,{});
    for (const [key,value] of Object.entries(extra)) assert.deepEqual(migrated[key],value);
    f.suspendStorage();
    const reopened = await writer();
    assert.deepEqual(JSON.parse(reopened.exportSave()),migrated);
    assert.equal(store.getItem(legacyKey), old);
    assert.deepEqual(store.writes, [saveKey]);
    assert.ok(reopened.importSave(old).ok);
    assert.deepEqual(JSON.parse(reopened.exportSave()), migrated);
  }
});
test('blueprints, safe land conversion, demolition, exclusive save schema and full-field rain', async () => {
  const f = await game({ plots: { a: { c:'carrot', g:.5 }, s: { c:'tomato', g:1, fresh:30000 } } });
  assert.equal(f.placeBuilding('s','well').ok,false);
  assert.ok(f.buyBlueprint('well').ok);
  assert.equal(f.getCoins(),890);
  assert.equal(f.buyBlueprint('well').ok,false);
  assert.equal(f.placeBuilding('a','well').ok,false);
  assert.ok(f.placeBuilding('s','well',0).ok);
  assert.deepEqual(JSON.parse(f.exportSave()).inventory.tomato,{normal:1});
  const before = f.getPlot('a').water;
  f.onKeyPress('s',0);
  f.onKeyPress('s',0,true);
  assert.equal(f.getStats().totalKeystrokes,9);
  f.interactPlot('s',0);
  assert.ok(Math.abs(f.getPlot('a').water-before-.6)<1e-8);
  assert.equal(f.getPlot('s'),undefined);
  const safe = f.exportSave();
  for (const buildings of [{a:'well'},{s:'cottage'},{invalid:'well'}]) {
    assert.equal(f.importSave(JSON.stringify({...JSON.parse(safe),buildings})).ok,false);
    assert.equal(f.exportSave(),safe);
  }
  f.suspendStorage();
  const reopened = await writer();
  assert.deepEqual(reopened.createSocialSnapshot('test').buildings,{s:'well'});
  assert.ok(reopened.removeBuilding('s').ok);
  reopened.interactPlot('s',2000);
  assert.ok(reopened.getPlot('s'));
});

test('v1 and v2 giant pumpkins and collection quality keep their legacy meaning', async () => {
  for (const v of [1, 2]) {
    const plots = { a: { c: 'pumpkin', g: 1, soil: 'fertile', giant: true, ...(v === 1 ? { p: 54 } : {}) } };
    const raw = JSON.stringify({ v, coins: 500, harvests: 25, totalKeystrokes: 118, plots,
      keyPressCounts: { a: 118 }, collection: { pumpkin: 10 }, ownedSoils: ['fertile'] });
    const store = useStorage(storage([[legacyKey, raw]]));
    const f = await writer();
    const saved = JSON.parse(store.getItem(saveKey));
    assert.equal(f.getPlot('a').quality, 'giant');
    assert.deepEqual(saved.plots.a, { c: 'pumpkin', g: 1, soil: 'fertile', quality: 'giant' });
    assert.deepEqual(saved.qualities, { pumpkin: ['normal'] });
    assert.equal(store.getItem(legacyKey), raw);
  }
});
for (const layout of ['65','108']) test(layout + ' physical range, sunny/rain bonuses, well pulses and cottage freshness', async () => {
  const setup=async (id,wet=false)=> {
    const f=await game({blueprints:[id],buildings:{s:id},weatherElapsed:wet?600000:0,
      plots:{a:{c:'carrot',g:0},p:{c:'carrot',g:0},d:{c:'carrot',g:1,fresh:60000}}});
    f.setKeyboardLayout(layout);
    return f;
  };
  for(const wet of [true,false]) {
    const f=await setup('windmill',wet);
    f.interactPlot('a',0); f.interactPlot('p',0);
    assert.equal(f.getPlot('a').water,wet?1.12:1.25);
    assert.equal(f.getPlot('p').water,1);
    const well=await setup('well',wet);
    well.tick(0); well.tick(30000);
    assert.equal(well.getPlot('a').water-well.getPlot('p').water,wet?1:.5);
  }
  const f=await setup('cottage');
  f.tick(0); f.tick(30000);
  assert.equal(f.getPlot('d').fresh,36000);
});
test('bee quality bonus applies to nearby flowers and attracts butterflies', async t => {
  t.mock.method(Math,'random',()=>.04);
  const f=await game({blueprints:['beehive'],buildings:{s:'beehive'},plots:{
    a:{c:'daisy',g:.99},p:{c:'daisy',g:.99},d:{c:'carrot',g:.99} }});
  f.interactPlot('a',0); f.interactPlot('d',0); f.tick(0);
  assert.equal(f.getVisitors().butterfly.key,'a');
  f.interactPlot('p',0);
  assert.equal(f.getPlot('a').quality,'shiny');
  assert.equal(f.getPlot('p').quality,'giant');
  assert.equal(f.getPlot('d').quality,'giant');
});
test('guard intercepts before transfer, consumes cooldown, permits a subsequent success with owner reserve',async t=>{
  const mine=(await game()).createSocialSnapshot('test');
  // Node 24's Web Locks retains a lock if the provider callback throws synchronously.
  t.mock.getter(globalThis, 'navigator', () => ({}));
  let now=1000000,roll=.2;
  t.mock.method(Math,'random',()=>roll);
  const provider=new LocalMockSocialProvider({storage:storage(),now:()=>now});
  const view=await provider.visitFriendFarm('npc-pine');
  assert.equal(view.buildings.z,'doghouse');
  assert.equal(view.plots.find(p=>p.key==='a').guarded,true);
  const result=await provider.stealFriendPlot('npc-pine','a');
  assert.match(result.message,/护住/);
  assert.equal(result.snapshot.plots.find(p=>p.key==='a').stealLeft,1);
  await assert.rejects(provider.stealFriendPlot('npc-pine','a'),/秒/);
  assert.deepEqual(await provider.syncMySnapshot(mine),[]);
  now+=8000;roll=.9;
  const success=await provider.stealFriendPlot('npc-pine','a');
  assert.equal(success.snapshot.plots.find(p=>p.key==='a').stealLeft,0);
  assert.equal((await provider.syncMySnapshot(mine)).length,1);
  const ranking = await provider.getLeaderboard();
  const myId = (await provider.getProfile()).id;
  assert.equal(ranking.find(entry => entry.profile.id === myId).steals, 1);
  assert.equal(ranking.find(entry => entry.profile.id === myId).flowerSteals, 0);
  assert.equal(earnedSocialMedals({ steals: 10, flowerSteals: 10 }).some(medal => medal.name === '采花大盗'), true);
});

test('new v6 checkpoints survive a legacy v5 launch and subsequent v5 write', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const first = await writer();
  assert.ok(first.buyTheme('pond').ok);
  assert.equal(first.getCoins(), 1034);
  const checkpoint = store.getItem(saveKey);
  first.suspendStorage();

  // Replay the write recorded when the original v5 code opened these exact bytes.
  assert.equal(store.getItem(legacyKey), legacy.established.input);
  store.setItem(legacyKey, legacy.established.output);
  const reopened = await writer();
  assert.equal(reopened.getCoins(), 1034);
  assert.equal(reopened.getTheme().id, 'pond');
  assert.equal(store.getItem(saveKey), checkpoint);
  assert.equal(store.getItem(legacyKey), legacy.established.output);
  // Migration, one atomic purchase + equip checkpoint, then the simulated legacy write.
  assert.deepEqual(store.writes, [saveKey, saveKey, legacyKey]);
});

test('unknown, malformed, oversized and invalid v6 saves stay recoverable and block every automatic write', async () => {
  const invalidV6 = [
    { buildings: { ...completeV6.buildings, a: 'cottage' } },
    { buildings: { ...completeV6.buildings, q: 'doghouse' }, blueprints: ['cottage'] },
    { farmers: [{ id: 'out', homeKey: 'z', slot: 0 }] },
    { farmers: [...farmers, { id: 's-0', homeKey: 'np_8', slot: 0 }] },
    { farmers: [...farmers, { id: 'different', homeKey: 's', slot: 0 }] },
    { farmers: [{ ...farmers[0], slot: 1 }] },
    { cottageIncome: { ...cottageIncome, carryMs: 600000 } },
    { cottageIncome: { ...cottageIncome, claimedCycles: 1 } },
    { cottageIncome: { ...cottageIncome, earnedCycles: Number.MAX_SAFE_INTEGER + 1 } },
    { socialRewardCursors: { local: -1 } },
  ];
  const cases = [
    [legacyKey, legacy.unknown.input], [legacyKey, '{bad json'], [legacyKey, JSON.stringify(completeV6)],
    [saveKey, legacy.unknown.input], [saveKey, '{bad json'], [saveKey, ' '.repeat(1024 * 1024 + 1)],
    ...invalidV6.map(fields => [saveKey, JSON.stringify({ ...completeV6, ...fields })]),
  ];
  for (const [key, raw] of cases) {
    const store = useStorage(storage([[legacyKey, completeV5], [key, raw]]));
    const f = openFarm();
    await waitFor(() => f.canRetryStorage());
    assert.match(f.getStorageIssue(), /只读/);
    assert.equal(f.getRecoverySave(), raw);
    f.onKeyPress('a', 0);
    f.tick(6000);
    assert.equal(f.buyTheme('pond').ok, false);
    assert.equal(f.dropWarehouseStock('carrot', 'normal', 1, 1).ok, false);
    assert.throws(() => f.applySocialRewards('local', [{ sequence: 5, type: 'coins', amount: 2 }]), /只读/);
    assert.equal(f.retryStorage().ok, false);
    f.suspendStorage();
    assert.equal(store.getItem(key), raw);
    assert.equal(store.getItem(saveKey), key === saveKey ? raw : null);
    assert.deepEqual(store.writes, []);
  }
});

test('explicit recovery import validates before writing and preserves the legacy key', async () => {
  const store = useStorage(storage([[legacyKey, completeV5], [saveKey, '{bad json']]));
  const f = openFarm();
  await waitFor(() => f.canRetryStorage());
  assert.equal(f.getRecoverySave(), '{bad json');
  assert.equal(f.importSave(legacy.unknown.input).ok, false);
  assert.equal(store.getItem(saveKey), '{bad json');
  assert.equal(f.importSave(completeV5).ok, true);
  assert.equal(f.getRecoverySave(), null);
  assert.equal(f.canPlay(), true);
  assert.deepEqual(JSON.parse(store.getItem(saveKey)), completeV6);
  assert.ok(f.importSave(completeV5).ok);
  assert.deepEqual(JSON.parse(store.getItem(saveKey)), completeV6);
  assert.equal(store.getItem(legacyKey), completeV5);
});

test('read errors and quota failures block migration until explicitly retried', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const get = store.getItem;
  const set = store.setItem;
  let unreadable = saveKey;
  store.getItem = key => {
    if (key === unreadable) throw new Error('storage disabled');
    return get(key);
  };
  store.setItem = () => { throw new DOMException('disk full', 'QuotaExceededError'); };
  const f = openFarm();
  await waitFor(() => f.canRetryStorage());
  assert.equal(f.importSave(completeV5).ok, false);
  assert.match(f.getStorageIssue(), /storage disabled/);
  unreadable = legacyKey;
  assert.equal(f.retryStorage().ok, false);
  assert.equal(f.importSave(completeV5).ok, false);
  unreadable = '';
  assert.equal(f.retryStorage().ok, false);
  assert.match(f.getStorageIssue(), /disk full/);
  assert.equal(f.getRecoverySave(), completeV5);
  assert.equal(get(saveKey), null);
  assert.equal(get(legacyKey), completeV5);
  store.setItem = set;
  assert.equal(f.retryStorage().ok, true);
  assert.deepEqual(JSON.parse(get(saveKey)), completeV6);
  assert.deepEqual(store.writes, [saveKey]);
});

test('migration requires successful readback before enabling writes and retries by reading the committed version', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const get = store.getItem;
  let failReadback = true;
  store.getItem = key => key === saveKey && failReadback && store.writes.length ? 'incorrect readback' : get(key);
  const f = openFarm();
  await waitFor(() => f.canRetryStorage());
  assert.match(f.getStorageIssue(), /回读校验失败/);
  assert.equal(f.getRecoverySave(), completeV5);
  assert.equal(f.importSave(completeV5).ok, false);
  f.onKeyPress('a', 0);
  f.save();
  failReadback = false;
  assert.equal(f.retryStorage().ok, true);
  assert.deepEqual(JSON.parse(get(saveKey)), completeV6);
  assert.equal(get(legacyKey), completeV5);
  assert.deepEqual(store.writes, [saveKey]);
});

test('failed import, warehouse transfer, and social reward leave current data intact before retry', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const set = store.setItem;
  const f = await writer();
  const rewards = [{ sequence: 5, type: 'coins', amount: 2 }, { sequence: 6, type: 'crop', cropId: 'carrot', quality: 'normal' }];
  const attempts = [
    () => assert.equal(f.importSave(JSON.stringify({ ...completeV6, coins: 0 })).ok, false),
    () => assert.equal(f.dropWarehouseStock('carrot', 'normal', 1, 1).ok, false),
    () => assert.throws(() => f.applySocialRewards('local', rewards), /disk full/),
  ];
  for (const attempt of attempts) {
    const before = store.getItem(saveKey);
    const inMemory = f.exportSave();
    store.setItem = () => { throw new DOMException('disk full', 'QuotaExceededError'); };
    attempt();
    assert.equal(f.canPlay(), false);
    assert.equal(store.getItem(saveKey), before);
    assert.equal(f.exportSave(), inMemory);
    assert.equal(store.getItem(legacyKey), completeV5);
    store.setItem = set;
    assert.equal(f.retryStorage().ok, true);
  }
  assert.equal(f.dropWarehouseStock('carrot', 'normal', 1, 1).ok, true);
  f.applySocialRewards('local', rewards);
  const applied = store.getItem(saveKey);
  f.applySocialRewards('local', rewards);
  assert.equal(store.getItem(saveKey), applied);
  assert.equal(f.getCoins(), 1236);
  assert.equal(f.createSocialSnapshot('local').rewardCursor, 6);
  assert.equal(f.countStock('carrot'), 8);
});

test('friend watering applies once to its planting and ignores a stale planting after harvest', async () => {
  const f = await game({ plots: { a: { c: 'carrot', g: .2 } } });
  const plantingId = f.getPlot('a').plantingId;
  const before = f.getPlot('a').water;
  const water = { sequence: 1, type: 'water', key: 'a', plantingId, amount: 20 };
  f.applySocialRewards('online-friend', [water]);
  assert.ok(f.getPlot('a').water > before);
  const after = f.exportSave();
  f.applySocialRewards('online-friend', [water]);
  assert.equal(f.exportSave(), after);
  f.applySocialRewards('online-friend', [{ ...water, sequence: 2, plantingId: crypto.randomUUID() }]);
  assert.equal(f.getPlot('a').water, JSON.parse(after).plots.a.g * f.getPlot('a').crop.water);
  assert.equal(f.createSocialSnapshot('online-friend').rewardCursor, 2);
  assert.throws(() => f.applySocialRewards('online-friend', [{ ...water, sequence: 4 }]), /不连续/);
  f.suspendStorage();
  const reopened = await writer();
  assert.equal(reopened.getPlot('a').plantingId, plantingId);
  assert.equal(reopened.createSocialSnapshot('online-friend').rewardCursor, 2);
});

test('concurrent pages share one migration and reload fresh state at writer handoff', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const first = openFarm();
  const second = openFarm();
  await writer(first);
  assert.deepEqual(store.writes, [saveKey]);
  const oldView = second.exportSave();
  second.onKeyPress('s', 0);
  second.harvestAll(0);
  second.getOrders(new Date(2026, 11, 7));
  second.moveWarehouseItems([{ id: 'crate-1', x: .25, y: .5 }]);
  assert.equal(second.buyTheme('pond').ok, false);
  assert.equal(second.importSave(completeV5).ok, false);
  assert.throws(() => second.applySocialRewards('local', [{ sequence: 5, type: 'coins', amount: 2 }]), /等待/);
  assert.equal(second.exportSave(), oldView);
  second.save();
  assert.deepEqual(store.writes, [saveKey]);

  first.moveWarehouseItems([{ id: 'crate-1', x: .25, y: .5 }]);
  first.onKeyPress('s', 0);
  first.suspendStorage();
  await writer(second);
  assert.equal(second.getWarehouseItems()[0].x, .25);
  assert.equal(second.getStats().totalKeystrokes, 382);
  assert.equal(second.collectWarehouseItems().ok, true);
  assert.ok(second.buyTheme('pond').ok);
  const checkpoint = store.getItem(saveKey);
  first.onKeyPress('s', 0);
  first.save();
  assert.equal(store.getItem(saveKey), checkpoint);
  first.resumeStorage();
  second.suspendStorage();
  await writer(first);
  assert.equal(first.getTheme().id, 'pond');
  assert.deepEqual(first.getWarehouseItems(), []);
  assert.equal(store.getItem(legacyKey), completeV5);
  assert.equal(store.getItem(saveKey), checkpoint);
});

test('without Web Locks every tab is read-only, including on an empty origin', t => {
  t.mock.getter(globalThis, 'navigator', () => ({}));
  for (const entries of [[], [[legacyKey, completeV5]], [[saveKey, JSON.stringify(completeV6)]]]) {
    const store = useStorage(storage(entries));
    for (const f of [openFarm(), openFarm()]) {
      assert.match(f.getStorageIssue(), /无法独占/);
      f.onKeyPress('s', 0);
      assert.equal(f.getStats().totalKeystrokes, entries.length ? 381 : 0);
      assert.equal(f.importSave(completeV5).ok, false);
      assert.equal(f.retryStorage().ok, false);
      f.suspendStorage();
    }
    assert.deepEqual(store.writes, []);
  }
});

test('a changed checkpoint cannot be overwritten by the current in-memory writer', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const f = await writer();
  f.onKeyPress('s', 0);
  store.setItem(saveKey, legacy.unknown.input);
  f.save();
  assert.match(f.getStorageIssue(), /其他来源更改/);
  assert.equal(f.retryStorage().ok, false);
  assert.equal(f.importSave(completeV5).ok, false);
  assert.equal(store.getItem(saveKey), legacy.unknown.input);
});

test('autosave failure preserves the last checkpoint and the pending input can be saved after retry', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const f = await writer();
  const checkpoint = store.getItem(saveKey);
  const set = store.setItem;
  store.setItem = () => { throw new DOMException('disk full', 'QuotaExceededError'); };
  f.onKeyPress('s', 0);
  f.tick(5000);
  assert.match(f.getStorageIssue(), /disk full/);
  assert.equal(store.getItem(saveKey), checkpoint);
  assert.equal(store.getItem(legacyKey), completeV5);
  f.onKeyPress('s', 5000);
  assert.equal(f.getStats().totalKeystrokes, 382);
  store.setItem = set;
  assert.ok(f.retryStorage().ok);
  assert.equal(JSON.parse(store.getItem(saveKey)).totalKeystrokes, 382);
});

test('first tick and long suspend gap do not grant cottage income or alter its stored ledger', async () => {
  const f = await game({ ...completeV6, cottageIncome: { carryMs: 100, earnedCycles: 3, claimedCycles: 2 } });
  const before = JSON.parse(f.exportSave());
  f.tick(3_600_000);
  assert.equal(f.getPlot('d').fresh, 36000);
  f.tick(7_200_000);
  assert.equal(f.getPlot('d').fresh, 0);
  assert.equal(f.getCoins(), before.coins);
  assert.deepEqual(JSON.parse(f.exportSave()).cottageIncome, before.cottageIncome);
  assert.ok(f.removeBuilding('s').ok);
  assert.deepEqual(JSON.parse(f.exportSave()).farmers, []);
});

for (const [id, tile, keyCount, ridgeCount, linkCount] of [
  ['65', 54, 62, 154, 161], ['108', 36, 108, 203, 254],
]) test(`${id} shared field preserves every board rectangle and the original connected graph`, () => {
  const layout = getKeyboardLayout(id);
  const { field, bounds, cells } = farmFieldLayout(layout);
  assert.deepEqual(field, { x: 38, y: 116, w: layout.totalUnits * tile, h: layout.totalRows * tile });
  assert.deepEqual(bounds, { x: 0, y: 0, w: field.w + 76, h: field.h + 167 });
  const original = layout.keys.map(key => [key.id, {
    x: 39 + key.uStart * tile, y: 117 + (key.rowY ?? key.row) * tile,
    w: key.uWidth * tile - 2, h: (key.rowSpan ?? 1) * tile - 2,
  }]);
  assert.equal(cells.size, keyCount);
  assert.deepEqual([...cells], original);

  assert.equal(cells.get('space').w, 6.25 * tile - 2);
  assert.equal(cells.get('lshift').w, 2.25 * tile - 2);
  assert.equal(cells.get('rshift').w, 2.75 * tile - 2);
  assert.equal(cells.get('a').x - cells.get('q').x, tile * 0.25);
  if (id === '108') {
    assert.equal(cells.get('np_add').h, 2 * tile - 2);
    assert.equal(cells.get('np_ent').h, 2 * tile - 2);
    assert.equal(cells.get('f5').x - cells.get('f4').x - cells.get('f4').w, tile * 0.5 + 2);
  }

  const graph = mapGeometry(cells);
  assert.deepEqual(graph, mapGeometry(new Map(original)));
  assert.equal(graph.ridges.length, ridgeCount);
  assert.equal(graph.links.size, keyCount);
  const edges = new Set([...graph.links.values()].flat());
  assert.equal(edges.size, linkCount);
  for (const edge of edges) {
    assert.ok(graph.links.get(edge.a).includes(edge));
    assert.ok(graph.links.get(edge.b).includes(edge));
    assert.deepEqual(edge.points[0], farmCellPoint(cells.get(edge.a), 0.5, 0.78));
    assert.deepEqual(edge.points.at(-1), farmCellPoint(cells.get(edge.b), 0.5, 0.78));
    assert.ok(edge.weight > 0);
  }
  const reached = new Set(['esc']);
  for (const key of reached) {
    for (const { a, b } of graph.links.get(key)) reached.add(a === key ? b : a);
  }
  assert.equal(reached.size, keyCount);
  assert.equal(villageRoads(graph, ['s']).lines.length, 0);
  assert.ok(villageRoads(graph, ['s', 'p']).lines.length > 0);
});

test('key-local points use each view rectangle and rotate with cat-facing keys', () => {
  const zoom = { x: 39, y: 117, w: 52, h: 52 };
  const keyboard = { x: -16, y: -8, w: 12, h: 6 };
  assert.deepEqual(farmCellPoint(zoom, 0.25, 0.75), { x: 52, y: 156 });
  assert.deepEqual(farmCellPoint(keyboard, 0.25, 0.75), { x: -13, y: -3.5 });
  assert.deepEqual(farmCellPoint(keyboard, 0.25, 0.75, true), { x: -7, y: -6.5 });
  assert.deepEqual(farmCellPoint(keyboard, 0.5, 0.5, true), farmCellPoint(keyboard, 0.5, 0.5));
});

test('shared scene reads and layout changes retain hidden keys and leave no storage writes', async () => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const f = await writer();
  const before = f.exportSave();
  const plotted = f.getPlot('np_7');
  const activeFarmers = f.getFarmers();
  let revision = f.topologyRevision;
  assert.ok(Object.isFrozen(activeFarmers));
  for (const layout of ['108', '65']) {
    f.setKeyboardLayout(layout);
    assert.equal(f.topologyRevision, ++revision);
    assert.equal(f.getPlot('np_7'), plotted);
    assert.equal(f.getBuilding('np_8'), 'well');
    assert.deepEqual(f.getFarmers().map(({ id, homeKey }) => ({ id, homeKey })),
      activeFarmers.map(({ id, homeKey }) => ({ id, homeKey })));
    assert.deepEqual(activeFarmers.map(({ id }) => id), ['s-0']);
    assert.equal(f.getFarmers()[0].position.from.key, 's');
    assert.equal(f.exportSave(), before);
  }
  assert.deepEqual(store.writes, [saveKey]);
});

test('topology revision tracks building changes and reloads, growth and rejected changes leave it alone', async () => {
  const f = await game(JSON.parse(completeV5));
  let revision = f.topologyRevision;
  f.setKeyboardLayout('65');
  f.tick(0);
  f.tick(1000);
  f.onKeyPress('a', 1000);
  assert.equal(f.placeBuilding('a', 'well', 1000).ok, false);
  assert.equal(f.placeBuilding('s', 'cottage', 1000).ok, true);
  assert.equal(f.topologyRevision, revision);
  assert.equal(f.placeBuilding('s', 'well', 1000).ok, true);
  assert.equal(f.topologyRevision, ++revision);
  const persisted = JSON.parse(localStorage.getItem(saveKey));
  assert.equal(persisted.buildings.s, 'well');
  assert.deepEqual(persisted.farmers, []);
  assert.equal(f.removeBuilding('s').ok, true);
  assert.equal(f.topologyRevision, ++revision);
  assert.equal(f.importSave(completeV5).ok, true);
  assert.equal(f.topologyRevision, ++revision);
});

const plotEntrance = key => ({ key, kind: 'plot' });
const cottageEntrance = key => ({ key, kind: 'cottage' });
function routeOf(result) {
  assert.equal(result.ok, true, result.reason);
  return result.route;
}

function assertReverse(out, back) {
  assert.deepEqual(back.keys, [...out.keys].reverse());
  assert.equal(back.length, out.length);
  assert.equal(out.points[0].distance, 0);
  assert.equal(back.points[0].distance, 0);
  assert.equal(out.points.at(-1).distance, out.length);
  for (const [i, waypoint] of out.points.entries()) {
    const { distance, ...anchor } = waypoint;
    const { distance: returnDistance, ...returnAnchor } = back.points[out.points.length - i - 1];
    assert.deepEqual(returnAnchor, anchor);
    assert.ok(Math.abs(returnDistance - (out.length - distance)) < 1e-8);
    if (i) assert.ok(distance > out.points[i - 1].distance);
  }
  for (const fraction of [0, .19, .51, .93, 1]) {
    const a = sampleFarmRoute(out, fraction * out.length);
    const b = sampleFarmRoute(back, (1 - fraction) * back.length);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8);
  }
}

for (const [layout, target, keyCount] of [['65', 'space', 62], ['108', 'np_ent', 108]]) {
  test(`T04 ${layout} navigation reaches every open key and reverses distance samples`, () => {
    const board = farmFieldLayout(getKeyboardLayout(layout));
    const navigation = new FarmNavigation(layout, 0, new Map());
    assert.equal(board.cells.size, keyCount);
    for (const key of board.cells.keys()) {
      const route = routeOf(navigation.findRoute(plotEntrance('esc'), plotEntrance(key)));
      assert.deepEqual(route.keys.at(-1), key);
    }
    const from = plotEntrance('esc'), to = plotEntrance(target);
    const route = routeOf(navigation.findRoute(from, to));
    assertReverse(route, routeOf(navigation.findRoute(to, from)));
    for (const point of route.points) {
      const projected = farmCellPoint(board.cells.get(point.key), point.u, point.v);
      assert.ok(Math.hypot(projected.x - point.x, projected.y - point.y) < 1e-8);
    }
    assert.ok(Object.isFrozen(route.points) && Object.isFrozen(route.points[0]));
    assert.equal(sampleFarmRoute(route, -1).from, route.points[0]);
    assert.equal(sampleFarmRoute(route, route.length + 1).to, route.points.at(-1));
    assert.equal(sampleFarmRoute(route, NaN), null);
    const stay = routeOf(navigation.findRoute(to, to));
    assert.equal(stay.length, 0);
    assert.equal(sampleFarmRoute(stay, 1).from, stay.points[0]);
  });
}

// A small fixed graph makes crossing edges, gaps and ties independent of keyboard layout details.
function navigationBoard(entries, connections) {
  const cells = new Map(entries.map(([key, x, y]) => [key, { x, y, w: 10, h: 10 }]));
  const links = new Map(entries.map(([key]) => [key, []]));
  for (const [a, b] of connections) {
    const from = farmCellPoint(cells.get(a), .5, .78), to = farmCellPoint(cells.get(b), .5, .78);
    assert.ok(from.x === to.x || from.y === to.y);
    const edge = { a, b, points: [from, from, to, to], weight: Math.hypot(from.x - to.x, from.y - to.y) };
    links.get(a).push(edge);
    links.get(b).push(edge);
  }
  return { tile: 10, cells, geometry: { links, ridges: [], joints: [], unit: 10 } };
}

test('T04 a building blocks the middle of a segment and an alternate branch is used', () => {
  const layout = navigationBoard([['a', 0, 0], ['b', 80, 0], ['c', 0, 20], ['d', 80, 20], ['block', 40, 0]],
    [['a', 'b'], ['a', 'c'], ['c', 'd'], ['d', 'b']]);
  const a = plotEntrance('a'), b = plotEntrance('b');
  const original = JSON.stringify([...layout.geometry.links]);
  const empty = new FarmNavigation('65', 0, new Map(), 0, layout);
  assert.deepEqual(routeOf(empty.findRoute(a, b)).keys, ['a', 'b']);
  const obstructed = new FarmNavigation('65', 1, new Map([['block', 'well']]), 0, layout);
  const detour = routeOf(obstructed.findRoute(a, b));
  assert.deepEqual(detour.keys, ['a', 'c', 'd', 'b']);
  assert.ok(detour.length > routeOf(empty.findRoute(a, b)).length);
  assertReverse(detour, routeOf(obstructed.findRoute(b, a)));
  assert.ok(sampleFarmRoute(detour, detour.length / 2).y > 20);
  assert.equal(JSON.stringify([...layout.geometry.links]), original);
});

test('T04 an isolated or too narrow route reports unreachable in both directions', () => {
  const entries = [['a', 0, 1.4], ['b', 80, 1.4], ['block', 40, 0]];
  const layout = navigationBoard(entries, [['a', 'b']]);
  const buildings = new Map([['block', 'well']]);
  const a = plotEntrance('a'), b = plotEntrance('b');
  assert.ok(new FarmNavigation('65', 0, buildings, 0, layout).findRoute(a, b).ok);
  const wider = new FarmNavigation('65', 0, buildings, .055, layout);
  assert.deepEqual(wider.findRoute(a, b), { ok: false, reason: 'unreachable' });
  assert.equal(wider.findRoute(b, a), wider.findRoute(a, b));
  assert.deepEqual(wider.findRoute(a, plotEntrance('block')), { ok: false, reason: 'invalid-endpoint' });
  const disconnected = new FarmNavigation('65', 0, new Map(), 0, navigationBoard(entries, []));
  assert.deepEqual(disconnected.findRoute(a, b), { ok: false, reason: 'unreachable' });
  assert.throws(() => new FarmNavigation('65', 0, buildings, -1, layout), RangeError);
});

test('T04 equal-cost branches choose one stable route even when the return is queried first', () => {
  const board = navigationBoard([['a', 0, 0], ['b', 40, 0], ['c', 0, -20], ['d', 40, -20], ['e', 0, 20], ['f', 40, 20]],
    [['a', 'c'], ['c', 'd'], ['d', 'b'], ['a', 'e'], ['e', 'f'], ['f', 'b']]);
  const navigation = new FarmNavigation('65', 0, new Map(), 0, board);
  const back = routeOf(navigation.findRoute(plotEntrance('b'), plotEntrance('a')));
  const out = routeOf(navigation.findRoute(plotEntrance('a'), plotEntrance('b')));
  assert.deepEqual(out.keys, ['a', 'c', 'd', 'b']);
  assert.ok(Math.abs(out.length - 84.4) < 1e-8);
  assertReverse(out, back);
});

test('T04 safe paved edges get a preference without discounting physical distance', () => {
  const board = navigationBoard([['a', 0, 0], ['b', 200, 0], ['c', 0, 12], ['d', 200, 12],
    ['left', -20, 12], ['right', 220, 12]],
  [['a', 'b'], ['a', 'c'], ['c', 'd'], ['d', 'b'], ['left', 'c'], ['d', 'right']]);
  const a = plotEntrance('a'), b = plotEntrance('b');
  const empty = new FarmNavigation('65', 0, new Map(), 0, board);
  assert.deepEqual(routeOf(empty.findRoute(a, b)).keys, ['a', 'b']);
  const paved = new FarmNavigation('65', 0, new Map([['left', 'well'], ['right', 'windmill']]), 0, board);
  const route = routeOf(paved.findRoute(a, b));
  assert.deepEqual(route.keys, ['a', 'c', 'd', 'b']);
  assert.ok(Math.abs(route.length - 228.4) < 1e-8);
});

test('T04 a lone cottage connects its front door to real plot entrances in both layouts', () => {
  for (const [layout, target] of [['65', 'p'], ['108', 'np_7']]) {
    const board = farmFieldLayout(getKeyboardLayout(layout));
    const navigation = new FarmNavigation(layout, 0, new Map([['s', 'cottage']]));
    const home = cottageEntrance('s'), work = plotEntrance(target);
    const route = routeOf(navigation.findRoute(home, work));
    assertReverse(route, routeOf(navigation.findRoute(work, home)));
    const cell = board.cells.get('s'), field = board.cells.get(target);
    const padding = board.tile * route.clearance, unit = Math.min(cell.w, cell.h);
    const bottom = cell.y + cell.h * .87 + padding;
    const bounds = { left: cell.x + (cell.w - unit * .72) / 2 - padding,
      right: cell.x + (cell.w + unit * .72) / 2 + padding, top: bottom - unit * .5 - padding * 2, bottom };
    assert.equal(route.points[0].x, cell.x + cell.w / 2);
    assert.ok(route.points[0].y > bottom && route.points[0].y < cell.y + cell.h);
    assert.equal(route.points.at(-1).y, field.y + field.h);
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      assert.ok(a.x === b.x || a.y === b.y);
      assert.ok(Math.max(a.x, b.x) < bounds.left || Math.min(a.x, b.x) > bounds.right
        || Math.max(a.y, b.y) < bounds.top || Math.min(a.y, b.y) > bounds.bottom);
    }
    assert.deepEqual(navigation.findRoute(plotEntrance('s'), work), { ok: false, reason: 'invalid-endpoint' });
    assert.deepEqual(navigation.findRoute(cottageEntrance(target), work), { ok: false, reason: 'invalid-endpoint' });
    const trapped = new FarmNavigation(layout, 0, new Map([...board.cells.keys()].map(key => [key, key === 's' ? 'cottage' : 'well'])
      .filter(([key]) => key !== target)));
    assert.deepEqual(trapped.findRoute(home, work), { ok: false, reason: 'unreachable' });
  }
});

test('T04 village paving and lamps match the T03 outputs with zero, one and several buildings', () => {
  const samples = [
    ['65', ['s', 'p', 'space'], 'dc7a590e1fb68206077f8eb100b15e2538d535d2ee9ac4deba53cd31d300f707',
      '5e266d6005b46f4b9f172a2f1b79cc89ce878f1292066e13f934a8950923848e'],
    ['108', ['s', 'p', 'space', 'np_8', 'm_vup'], 'b7cbb6210d6720341a0e6e78244174c64e43cddc09cd93b9b051ed3d67e2aaf8',
      '970f5cb99ae399b7b59230a548dc128cb43469f971329a6d46a4823ad41600c9'],
  ];
  for (const [layout, multi, sparseHash, multiHash] of samples) {
    const graph = mapGeometry(farmFieldLayout(getKeyboardLayout(layout)).cells);
    for (const [sites, expected] of [[[], sparseHash], [['s'], sparseHash], [multi, multiHash]]) {
      const data = villageRoads(graph, sites);
      assert.equal(createHash('sha256').update(JSON.stringify(data)).digest('hex'), expected);
    }
  }
});

test('T04 route queries cache both directions and remain read-only across repeated frames', async t => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const farm = await writer();
  const solve = t.mock.method(FarmNavigation.prototype, 'solve');
  const tick = t.mock.method(farm, 'tick');
  const save = t.mock.method(farm, 'save');
  const checkpoint = farm.exportSave(), bytes = store.getItem(saveKey);
  const home = cottageEntrance('s'), work = plotEntrance('p');
  const out = farm.findRoute(home, work), back = farm.findRoute(work, home);
  assertReverse(routeOf(out), routeOf(back));
  for (let i = 0; i < 300; i++) {
    assert.equal(farm.findRoute(home, work), out);
    assert.equal(farm.findRoute(work, home), back);
    assert.ok(farm.sampleRoute(out.route, i));
  }
  assert.equal(solve.mock.callCount(), 1);
  assert.equal(tick.mock.callCount(), 0);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(farm.exportSave(), checkpoint);
  assert.equal(store.getItem(saveKey), bytes);
  assert.deepEqual(store.writes, [saveKey]);
});

test('T04 construction, replacement, demolition, reload and layout changes invalidate old movement paths', async () => {
  const farm = await game({ blueprints: ['cottage', 'well'] });
  const a = plotEntrance('a'), d = plotEntrance('d'), home = cottageEntrance('s');
  const route = from => routeOf(farm.findRoute(from, d));
  const invalidate = old => {
    assert.equal(farm.isRouteCurrent(old), false);
    assert.equal(farm.sampleRoute(old, 1), null);
  };
  const empty = route(a);
  assert.ok(empty.keys.includes('s'));
  assert.ok(farm.placeBuilding('s', 'cottage', 0).ok);
  invalidate(empty);
  const withHouse = route(a), fromHouse = route(home);
  assert.ok(!withHouse.keys.includes('s'));
  assert.equal(farm.placeBuilding('s', 'cottage', 0).ok, true);
  assert.equal(route(a), withHouse);
  assert.ok(farm.placeBuilding('s', 'well', 0).ok);
  invalidate(withHouse);
  invalidate(fromHouse);
  assert.deepEqual(farm.findRoute(home, d), { ok: false, reason: 'invalid-endpoint' });
  const withWell = route(a);
  assert.ok(farm.removeBuilding('s').ok);
  invalidate(withWell);
  const demolished = route(a);
  assert.deepEqual(demolished.points, empty.points);
  farm.setKeyboardLayout('108');
  invalidate(demolished);
  const full = route(a);
  assert.notDeepEqual(full.points, demolished.points);
  assert.ok(farm.findRoute(a, plotEntrance('np_7')).ok);
  farm.setKeyboardLayout('65');
  invalidate(full);
  assert.deepEqual(farm.findRoute(a, plotEntrance('np_7')), { ok: false, reason: 'invalid-endpoint' });
  const compact = route(a);
  assert.deepEqual(compact.points, empty.points);
  assert.ok(farm.importSave(farm.exportSave()).ok);
  invalidate(compact);
  assert.ok(farm.isRouteCurrent(route(a)));
});

function farmWithCottages(homes, plots = {}, extra = {}) {
  return game({ blueprints: ['cottage', 'well'], buildings: Object.fromEntries(homes.map(key => [key, 'cottage'])), plots, ...extra });
}

function farmClock(farm, step = 100) {
  let now = 0;
  farm.tick(now);
  return {
    get now() { return now; },
    run(duration) {
      const end = now + duration;
      while (now < end) { now = Math.min(end, now + step); farm.tick(now); }
    },
    jump(timestamp) { now = timestamp; farm.tick(now); },
    until(condition, limit = 30_000) {
      const end = now + limit;
      while (!condition() && now < end) this.run(step);
      assert.ok(condition(), `condition did not hold within ${limit} ms`);
    },
  };
}

function farmerWater(t, farm) {
  const water = farm.water.bind(farm), payments = [];
  t.mock.method(farm, 'water', (key, plot, amount, source, now) => {
    const before = plot.water;
    water(key, plot, amount, source, now);
    if (source === 'farmer') payments.push({ key, batch: plot.batch, amount, added: plot.water - before, now });
  });
  return payments;
}

const carrot = { c: 'carrot', g: .55, passive: 4.5 };
const workerAt = farm => farm.getFarmers()[0];

test('T05 zero to four cottages, demolition, replacement and v6 reload derive up to three stable jobs', async () => {
  const farm = await game();
  assert.deepEqual(farm.getFarmers(), []);
  assert.ok(farm.buyBlueprint('cottage').ok);
  assert.ok(farm.buyBlueprint('well').ok);
  assert.equal(farm.getFarmers().length, 0);
  const homes = ['s', 'f', 'g', 'j'];
  for (const [i, key] of homes.entries()) {
    assert.ok(farm.placeBuilding(key, 'cottage', 0).ok);
    assert.equal(farm.getFarmers().length, Math.min(i + 1, 3));
  }
  const read = farm.getFarmers();
  assert.ok(Object.isFrozen(read) && Object.isFrozen(read[0]) && Object.isFrozen(read[0].position));
  assert.equal(farm.getFarmers(), read);
  assert.ok(farm.placeBuilding('s', 'cottage', 0).ok);
  assert.equal(farm.getFarmers(), read);
  assert.ok(farm.removeBuilding('f').ok);
  assert.deepEqual(farm.getFarmers().map(w => w.id), ['s-0', 'g-0', 'j-0']);
  assert.ok(farm.placeBuilding('s', 'well', 0).ok);
  assert.deepEqual(farm.getFarmers().map(w => w.id), ['g-0', 'j-0']);
  const saved = farm.exportSave();
  assert.deepEqual(JSON.parse(saved).farmers, []);
  assert.ok(farm.importSave(saved).ok);
  assert.deepEqual(farm.getFarmers().map(w => w.id), ['g-0', 'j-0']);
  assert.equal(farm.exportSave(), saved);
});

test('T05 idle, search, walk, work, return and rest use actual distance and the shared water chain', async t => {
  t.mock.method(Math, 'random', () => .5);
  const farm = await farmWithCottages(['s'], { a: carrot });
  const payments = farmerWater(t, farm), clock = farmClock(farm);
  const start = workerAt(farm).position;
  const route = routeOf(farm.findRoute(cottageEntrance('s'), plotEntrance('a')));
  const before = JSON.parse(farm.exportSave());
  clock.run(100);
  assert.equal(workerAt(farm).action, 'searching');
  clock.run(100);
  assert.equal(workerAt(farm).action, 'walking');
  clock.run(FARMER_RULES.stepMs);
  const expected = farm.sampleRoute(route, route.tile * FARMER_RULES.moveKeysPerSecond * FARMER_RULES.stepMs / 1000);
  assert.deepEqual(workerAt(farm).position, expected);
  clock.until(() => workerAt(farm).action === 'working');
  assert.equal(workerAt(farm).position.to.key, 'a');
  assert.equal(payments.length, 0);
  clock.run(FARMER_RULES.workMs);
  assert.equal(workerAt(farm).action, 'returning');
  assert.equal(workerAt(farm).targetKey, undefined);
  assert.equal(payments.length, 1);
  assert.ok(Math.abs(payments[0].added - 1) < 1e-8);
  clock.until(() => workerAt(farm).action === 'idle');
  assert.deepEqual(workerAt(farm).position, start);
  clock.run(FARMER_RULES.restMs - FARMER_RULES.stepMs);
  assert.equal(payments.length, 1);
  const after = JSON.parse(farm.exportSave());
  for (const key of ['coins', 'harvests', 'totalKeystrokes', 'inventory', 'mergedInventory', 'cottageIncome']) {
    assert.deepEqual(after[key], before[key]);
  }
  assert.equal(after.plots.a.passive, before.plots.a.passive);
  assert.equal(after.plots.a.batch, undefined);
});

test('T05 no eligible crop and an encircled cottage keep searches bounded', async t => {
  const farm = await farmWithCottages(['s'], { a: { c: 'carrot', g: 1, fresh: 60_000 }, q: { c: 'carrot', g: 0 } });
  const clock = farmClock(farm), find = t.mock.method(farm, 'findRoute');
  clock.run(4_000);
  assert.equal(find.mock.callCount(), 0);
  assert.equal(workerAt(farm).action, 'searching');
  const graph = mapGeometry(farmFieldLayout(getKeyboardLayout('65')).cells);
  const walls = graph.links.get('s').map(({ a, b }) => a === 's' ? b : a);
  const buildings = Object.fromEntries([['s', 'cottage'], ...walls.map(key => [key, 'well'])]);
  assert.ok(farm.importSave(JSON.stringify({ ...completeV6, plots: { p: carrot }, buildings })).ok);
  clock.run(12_000);
  assert.equal(workerAt(farm).action, 'searching');
  assert.ok(find.mock.callCount() >= 3 && find.mock.callCount() <= 4);
  assert.equal(workerAt(farm).targetKey, undefined);
});

test('T05 three farmers reserve distinct plots and removal frees the cancelled assignment', async t => {
  t.mock.method(Math, 'random', () => .5);
  const farm = await farmWithCottages(['s', 'g', 'j'], { a: carrot, f: carrot, h: carrot });
  const clock = farmClock(farm), payments = farmerWater(t, farm);
  clock.run(200);
  const assigned = farm.getFarmers().map(w => w.targetKey);
  assert.equal(new Set(assigned).size, 3);
  const lost = farm.getFarmers()[0];
  assert.ok(farm.removeBuilding(lost.homeKey).ok);
  assert.ok(farm.getFarmers().every(w => !w.targetKey && w.id !== lost.id));
  clock.until(() => payments.some(entry => entry.key === lost.targetKey), 80_000);
  assert.equal(payments.filter(entry => entry.key === lost.targetKey).length, 1);
});

test('T05 harvest and replant at the same timestamp cancel the old reserved batch', async t => {
  t.mock.method(Math, 'random', () => .5);
  const farm = await farmWithCottages(['s'], { a: { ...carrot, g: .96 } }, { plans: { a: { soil: 'basic', crop: 'carrot' } } });
  const payments = farmerWater(t, farm), clock = farmClock(farm);
  clock.until(() => workerAt(farm).action === 'working');
  const old = farm.getPlot('a');
  farm.onKeyPress('a', clock.now);
  assert.equal(plotStage(old), 'ripe');
  farm.onKeyPress('a', clock.now);
  assert.notEqual(farm.getPlot('a').batch, old.batch);
  assert.equal(workerAt(farm).targetKey, undefined);
  clock.run(8_000);
  assert.equal(payments.length, 0);
  assert.equal(farm.getStats().harvests, 1);
});

test('T05 invalidated outbound movement stops in place and reconnects without stale sampling', async t => {
  const farm = await farmWithCottages(['s'], { p: carrot });
  const clock = farmClock(farm), payments = farmerWater(t, farm);
  const oldPath = routeOf(farm.findRoute(cottageEntrance('s'), plotEntrance('p')));
  clock.run(900);
  assert.equal(workerAt(farm).action, 'walking');
  const stopped = workerAt(farm).position;
  assert.ok(farm.placeBuilding('z', 'well', clock.now).ok);
  assert.equal(workerAt(farm).position, stopped);
  assert.equal(farm.sampleRoute(oldPath, 10), null);
  assert.equal(workerAt(farm).targetKey, undefined);
  let last = stopped;
  for (let i = 0; i < 90 && workerAt(farm).action !== 'idle'; i++) {
    clock.run(100);
    const point = workerAt(farm).position;
    assert.ok(Math.hypot(point.x - last.x, point.y - last.y) <= 10.8 + 1e-8);
    last = point;
  }
  assert.equal(workerAt(farm).action, 'idle');
  assert.equal(payments.length, 0);
});

test('T05 a blocked return keeps the worker at the plot until a route opens', async t => {
  const farm = await farmWithCottages(['s'], { p: carrot });
  const clock = farmClock(farm), payments = farmerWater(t, farm);
  clock.until(() => payments.length === 1);
  const stopped = workerAt(farm).position;
  const graph = mapGeometry(farmFieldLayout(getKeyboardLayout('65')).cells);
  const walls = graph.links.get('p').map(({ a, b }) => a === 'p' ? b : a);
  for (const key of walls) assert.ok(farm.placeBuilding(key, 'well', clock.now).ok);
  assert.equal(farm.findRoute(plotEntrance('p'), cottageEntrance('s')).ok, false);
  const find = t.mock.method(farm, 'findRoute');
  clock.run(7_000);
  assert.equal(workerAt(farm).action, 'returning');
  assert.equal(workerAt(farm).position, stopped);
  assert.ok(find.mock.callCount() <= 3);
  for (const key of walls) assert.ok(farm.removeBuilding(key).ok);
  clock.until(() => workerAt(farm).action === 'idle');
  assert.equal(payments.length, 1);
});

test('T05 layout changes pause hidden homes and park a worker at an incompatible mid-edge position', async t => {
  const farm = await farmWithCottages(['s', 'np_8'], { p: carrot });
  farm.setKeyboardLayout('108');
  const clock = farmClock(farm), payments = farmerWater(t, farm);
  clock.run(900);
  assert.equal(farm.getFarmers().length, 2);
  const local = farm.getFarmers().find(w => w.homeKey === 's');
  assert.equal(local.action, 'walking');
  farm.setKeyboardLayout('65');
  assert.deepEqual(farm.getFarmers().map(w => w.id), ['s-0']);
  assert.equal(workerAt(farm).position, null);
  clock.run(12_000);
  assert.equal(payments.length, 0);
  farm.setKeyboardLayout('108');
  assert.equal(farm.getFarmers().length, 2);
  assert.equal(farm.getFarmers().find(w => w.homeKey === 's').position, local.position);
  clock.until(() => farm.getFarmers().find(w => w.homeKey === 's').action === 'idle');
});

test('T05 pause, reversed and repeated timestamps, abnormal gaps and clock cadence conserve effective work', async t => {
  t.mock.method(Math, 'random', () => .5);
  const simulate = async step => {
    const farm = await farmWithCottages(['s'], { a: carrot });
    const clock = farmClock(farm, step), payments = farmerWater(t, farm);
    clock.run(125_000);
    return { time: payments.map(p => p.now), water: farm.getPlot('a').water, frame: workerAt(farm) };
  };
  assert.deepEqual(await simulate(25), await simulate(4700));
  const farm = await farmWithCottages(['s'], { a: carrot });
  const clock = farmClock(farm), payments = farmerWater(t, farm);
  clock.until(() => workerAt(farm).action === 'working');
  const frozen = farm.getFarmers();
  farm.tick(clock.now);
  farm.tick(clock.now - 200);
  farm.tick(Infinity);
  assert.equal(farm.getFarmers(), frozen);
  farm.setWorkerClockActive(false);
  clock.run(8_000);
  farm.setWorkerClockActive(true);
  clock.jump(clock.now + 30_000);
  assert.equal(farm.getFarmers(), frozen);
  assert.equal(payments.length, 0);
  clock.run(FARMER_RULES.workMs);
  assert.equal(payments.length, 1);
  clock.jump(clock.now + 86_400_000);
  assert.equal(payments.length, 1);
  assert.equal(plotStage(farm.getPlot('a')), 'ripe');
});

test('T05 rain crossing the watering threshold uses the same worker step under different frame sizes', async t => {
  t.mock.method(Math, 'random', () => .5);
  const simulate = async step => {
    const farm = await farmWithCottages(['s'], { a: { ...carrot, g: .1991 } }, { weatherElapsed: 599500 });
    const clock = farmClock(farm, step), payments = farmerWater(t, farm);
    clock.run(22_000);
    assert.equal(payments.length, 1);
    return payments[0].now;
  };
  assert.equal(await simulate(25), await simulate(4700));
});

test('T05 only the farm writer can work and a v6 handoff restarts at home', async t => {
  const store = useStorage(storage([[legacyKey, completeV5]]));
  const first = await writer(), second = openFarm();
  const clock = farmClock(first);
  clock.until(() => workerAt(first).action === 'working');
  const payments = farmerWater(t, second);
  farmClock(second).run(35_000);
  assert.equal(workerAt(second).action, 'idle');
  assert.equal(payments.length, 0);
  first.suspendStorage();
  await writer(second);
  assert.equal(workerAt(second).action, 'idle');
  assert.equal(workerAt(second).position.from.key, workerAt(second).homeKey);
  assert.equal(store.getItem(legacyKey), completeV5);
});

test('T05 fixed rolls exercise the optional boost and windmills multiply once with existing modifiers', async t => {
  let roll = .05;
  t.mock.method(Math, 'random', () => roll);
  for (const [weatherElapsed, wind, random] of [[0, 1.25, .05], [610000, 1.12, .15]]) {
    roll = random;
    const flower = { c: 'daisy', g: 1, fresh: 60_000 };
    const farm = await farmWithCottages(['q'], { a: { ...carrot, soil: 'fertile' }, z: flower, w: flower, caps: flower }, {
      blueprints: ['cottage', 'windmill'], buildings: { q: 'cottage', s: 'windmill', d: 'windmill' },
      ownedSoils: ['fertile'], ownedItems: ['scarecrow', 'watering'], weatherElapsed,
    });
    const clock = farmClock(farm), payments = farmerWater(t, farm);
    clock.until(() => payments.length > 0);
    const base = random < .1 ? 1.25 : 1;
    assert.equal(payments[0].amount, base);
    assert.ok(Math.abs(payments[0].added - base * wind * 1.25 * 1.15 * 1.24) < 1e-8);
    assert.equal(farm.getPlot('a').passiveWater, 4.5);
  }
});

test('T05 worker maturation shares the single beehive quality roll and leaves harvest to the player', async t => {
  const rolls = [.05, .04];
  const random = t.mock.method(Math, 'random', () => rolls.shift() ?? .5);
  const farm = await farmWithCottages(['s'], { a: { c: 'daisy', g: .96, passive: 3.75 } }, {
    blueprints: ['cottage', 'beehive'], buildings: { s: 'cottage', d: 'beehive' },
  });
  const payments = farmerWater(t, farm), clock = farmClock(farm);
  clock.until(() => payments.length === 1);
  assert.equal(plotStage(farm.getPlot('a')), 'ripe');
  assert.equal(farm.getPlot('a').quality, 'shiny');
  assert.equal(farm.getRipeCount(), 1);
  clock.run(70_000);
  assert.equal(payments.length, 1);
  assert.equal(random.mock.callCount(), 2);
  assert.equal(farm.getStats().harvests, 0);
  assert.equal(farm.countStock('daisy'), 0);
});

test('T05 ten effective minutes cap three farmers while ordinary typing remains faster', async t => {
  t.mock.method(Math, 'random', () => .5);
  const plots = Object.fromEntries(['a', 'f', 'h'].map(key => [key, { c: 'starmelon', g: .25, soil: 'star', passive: 24 }]));
  const farm = await farmWithCottages(['s', 'g', 'j'], plots, { ownedSoils: ['star'], ownedCrops: ['starmelon'] });
  const payments = farmerWater(t, farm), clock = farmClock(farm, 500);
  clock.run(600_000);
  assert.equal(payments.length, 30);
  assert.ok(Math.abs(payments.reduce((sum, payment) => sum + payment.added, 0) - 30) < 1e-8);
  for (const key of Object.keys(plots)) {
    const work = payments.filter(payment => payment.key === key);
    assert.equal(work.length, 10);
    for (let i = 1; i < work.length; i++) assert.ok(work[i].now - work[i - 1].now >= 60_000);
  }
  const typed = await farmWithCottages([], { a: plots.a }, { ownedSoils: ['star'], ownedCrops: ['starmelon'] });
  for (let i = 0; i < 30; i++) typed.onKeyPress('a', i * 2000);
  assert.ok(Math.abs(typed.getPlot('a').water - plots.a.g * 96 - 30) < 1e-8);
  assert.equal(farm.getCoins(), 1000);
});

const CYCLE = COTTAGE_ECONOMY.cycleMs;
const OFFLINE = COTTAGE_ECONOMY.offlineLimitMs;
const EPOCH = 1_800_000_000_000;
const income = farm => JSON.parse(farm.exportSave()).cottageIncome;
const houseSave = (keys, extra = {}) => ({
  v: 6, coins: 1000, harvests: 0, totalKeystrokes: 0, plots: {}, keyPressCounts: {},
  blueprints: ['cottage', 'well'], buildings: Object.fromEntries(keys.map(key => [key, 'cottage'])), ...extra,
});
function incomeClock() {
  return {
    wall: EPOCH, monotonic: 0,
    read() { return this.wall; },
    tick(farm, elapsed = 0, monotonic = elapsed) {
      this.wall += elapsed;
      this.monotonic += monotonic;
      farm.tick(this.monotonic);
    },
  };
}
async function incomeFarm(keys, extra = {}) {
  const time = incomeClock();
  const store = useStorage(storage([[saveKey, JSON.stringify(houseSave(keys, extra))]]));
  const farm = await writer(openFarm(() => time.read()));
  time.tick(farm);
  return { farm, time, store };
}

test('T06 zero, single and four cottages earn by house, independent of jobs and layout', async () => {
  for (const keys of [[], ['s'], ['s', 'd', 'f', 'np_8']]) {
    const { farm, time, store } = await incomeFarm(keys);
    const workers = farm.getFarmers().length;
    time.tick(farm, CYCLE - 1);
    assert.equal(farm.getCoins(), 1000);
    const writes = store.writes.length;
    farm.setKeyboardLayout('108');
    for (let i = 0; i < 30; i++) assert.equal(farm.getCottageIncomeStatus().houses, keys.length);
    assert.equal(store.writes.length, writes);
    assert.equal(farm.getFarmers().length, workers);
    time.tick(farm, 1);
    assert.equal(farm.getCoins(), 1000 + keys.length * COTTAGE_ECONOMY.coinsPerCycle);
    if (keys.length) {
      assert.equal(income(farm).earnedCycles, keys.length);
      assert.equal(income(farm).claimedCycles, keys.length);
    } else assert.deepEqual(store.writes, []);
  }
});

test('T06 blueprint earns zero and each additional cottage requires payment once', async () => {
  const { farm, time, store } = await incomeFarm([], { coins: 319, blueprints: ['well'] });
  assert.ok(farm.buyBlueprint('cottage').ok);
  time.tick(farm, CYCLE * 3);
  assert.equal(farm.getCoins(), 159);
  assert.ok(farm.placeBuilding('s', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 159);
  assert.equal(farm.placeBuilding('f', 'cottage', 0).ok, false);
  assert.equal(farm.getBuilding('f'), undefined);
  assert.equal(farm.shakeGardenTree(new Date(EPOCH)), 3);
  assert.ok(farm.placeBuilding('f', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 2);
  assert.equal(JSON.parse(store.getItem(saveKey)).coins, 2);
  assert.ok(farm.placeBuilding('f', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 2);
  assert.ok(farm.removeBuilding('s').ok);
  assert.equal(farm.placeBuilding('s', 'cottage', 0).ok, false);
});

test('T06 online income preserves exact cycle remainders with coarse and fine ticks', async () => {
  const simulate = async step => {
    const { farm, time, store } = await incomeFarm(['a', 's']);
    const duration = CYCLE * 2 + 41_000;
    for (let t = 0; t < duration; t += step) time.tick(farm, Math.min(step, duration - t));
    farm.save();
    const checkpoint = JSON.parse(store.getItem(saveKey));
    assert.equal(checkpoint.coins, 1008);
    assert.deepEqual(checkpoint.cottageIncome.houseCarryMs, { a: 41_000, s: 41_000 });
    return checkpoint.cottageIncome;
  };
  assert.deepEqual(await simulate(83), await simulate(57_111));
});

test('T06 staggered construction, replacement, demolition and rebuild settle only existing houses', async () => {
  const { farm, time, store } = await incomeFarm([]);
  time.tick(farm, CYCLE * 8);
  assert.ok(farm.placeBuilding('s', 'cottage', 0).ok);
  const start = time.wall;
  assert.equal(farm.getCoins(), 1000);
  // Mutations settle old ownership even without a tick in between.
  time.wall += CYCLE / 2;
  assert.ok(farm.placeBuilding('f', 'cottage', 0).ok);
  assert.deepEqual(income(farm).houseCarryMs, { s: CYCLE / 2 });
  time.wall += CYCLE / 2;
  assert.ok(farm.placeBuilding('s', 'well', 0).ok);
  assert.equal(farm.getCoins(), 842);
  assert.deepEqual(income(farm).houseCarryMs, { f: CYCLE / 2 });
  assert.equal(income(farm).settledThroughMs, start + CYCLE);
  time.wall += CYCLE / 4;
  assert.ok(farm.removeBuilding('f').ok);
  assert.deepEqual(income(farm).houseCarryMs, {});
  time.wall += CYCLE * 3;
  assert.ok(farm.placeBuilding('f', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 842);
  time.tick(farm, CYCLE - 1);
  assert.equal(farm.getCoins(), 842);
  time.tick(farm, 1);
  assert.equal(farm.getCoins(), 844);
  farm.save();
  const checkpoint = JSON.parse(store.getItem(saveKey));
  assert.equal(checkpoint.coins, 844);
  assert.equal(checkpoint.cottageIncome.claimedCycles, 2);
});

test('T06 pause and hidden ticks defer one bounded settlement and preserve the prior remainder', async () => {
  const { farm, time, store } = await incomeFarm(['s']);
  time.tick(farm, 1234);
  farm.setWorkerClockActive(false);
  const start = income(farm).settledThroughMs;
  const bytes = store.getItem(saveKey);
  time.tick(farm, OFFLINE * 3);
  time.tick(farm, OFFLINE * 2);
  assert.equal(farm.getCoins(), 1000);
  assert.equal(store.getItem(saveKey), bytes);
  farm.setWorkerClockActive(true);
  const credit = OFFLINE / CYCLE * COTTAGE_ECONOMY.coinsPerCycle;
  assert.equal(farm.getCoins(), 1000 + credit);
  assert.equal(income(farm).settledThroughMs, start + OFFLINE * 5);
  assert.equal(income(farm).houseCarryMs.s, 1234);
  farm.setWorkerClockActive(true);
  time.tick(farm, CYCLE - 1234);
  assert.equal(farm.getCoins(), 1000 + credit + 2);
});

test('T06 visible sleep and normal restart pay once and discard time beyond the cap', async () => {
  const { farm, time, store } = await incomeFarm(['s']);
  time.tick(farm, OFFLINE * 10);
  assert.equal(farm.getCoins(), 1012);
  assert.equal(JSON.parse(store.getItem(saveKey)).cottageIncome.settledThroughMs, time.wall);
  farm.suspendStorage();
  time.wall += CYCLE * 2 + 55;
  let reopened = await writer(openFarm(() => time.read()));
  assert.equal(reopened.getCoins(), 1016);
  assert.equal(income(reopened).houseCarryMs.s, 55);
  assert.equal(JSON.parse(store.getItem(saveKey)).coins, 1016);
  const checkpointWrites = store.writes.length;
  reopened.resumeStorage();
  reopened.suspendStorage();
  reopened = await writer(openFarm(() => time.read()));
  assert.equal(reopened.getCoins(), 1016);
  assert.equal(store.writes.length, checkpointWrites);
});

test('T06 building during a pause shares the original offline budget across building changes', async () => {
  const { farm, time } = await incomeFarm(['s']);
  farm.setWorkerClockActive(false);
  time.wall += OFFLINE * 2;
  assert.ok(farm.placeBuilding('f', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 852);
  time.wall += OFFLINE * 2;
  farm.setWorkerClockActive(true);
  assert.equal(farm.getCoins(), 852);
  time.tick(farm, CYCLE);
  assert.equal(farm.getCoins(), 856);
});

test('T06 rollback, invalid samples and a thirty-day-plus forward jump cannot replay settled time', async () => {
  const { farm, time } = await incomeFarm(['s']);
  time.tick(farm, CYCLE);
  assert.equal(farm.getCoins(), 1002);
  const watermark = income(farm).settledThroughMs;
  time.wall = watermark - CYCLE;
  time.tick(farm, CYCLE / 2, 9_000);
  assert.equal(income(farm).settledThroughMs, watermark);
  time.wall = Infinity;
  time.tick(farm, 0, 500);
  assert.equal(farm.removeBuilding('s').ok, false);
  assert.equal(income(farm).settledThroughMs, watermark);
  time.wall = watermark + COTTAGE_ECONOMY.maxClockGapMs + 1;
  time.tick(farm, 0, 400);
  assert.equal(farm.getCoins(), 1002);
  assert.equal(income(farm).settledThroughMs, time.wall);
  const newWatermark = time.wall;
  time.wall = watermark + CYCLE;
  time.tick(farm, 0, 500);
  assert.equal(income(farm).settledThroughMs, newWatermark);
  time.wall = newWatermark;
  time.tick(farm, CYCLE, 0);
  assert.equal(farm.getCoins(), 1002);
  time.tick(farm, 0, 1);
  assert.equal(farm.getCoins(), 1004);
});

test('T06 a failed autosave retries the pending wallet and ledger together', async () => {
  const { farm, time, store } = await incomeFarm(['s']);
  const set = store.setItem;
  const before = store.getItem(saveKey);
  store.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  time.tick(farm, CYCLE);
  assert.match(farm.getStorageIssue(), /full/);
  assert.equal(farm.getCoins(), 1002);
  assert.equal(income(farm).claimedCycles, 1);
  assert.equal(store.getItem(saveKey), before);
  store.setItem = set;
  assert.ok(farm.retryStorage().ok);
  const synced = JSON.parse(store.getItem(saveKey));
  assert.equal(synced.coins, 1002);
  assert.equal(synced.cottageIncome.claimedCycles, 1);
  time.tick(farm, 0, 500);
  assert.equal(farm.getCoins(), 1002);
});

test('T06 reopening after lost writes recovers only intervals missing from the checkpoint', async () => {
  const { farm, time, store } = await incomeFarm(['s']);
  time.tick(farm, CYCLE);
  const set = store.setItem;
  store.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  time.tick(farm, CYCLE);
  assert.equal(farm.getCoins(), 1004);
  assert.equal(JSON.parse(store.getItem(saveKey)).coins, 1002);
  farm.suspendStorage();
  store.setItem = set;
  const reopened = await writer(openFarm(() => time.read()));
  assert.equal(reopened.getCoins(), 1004);
  assert.equal(JSON.parse(store.getItem(saveKey)).cottageIncome.earnedCycles, 2);
});

test('T06 a waiting tab earns nothing and takes over the latest timestamp with Web Locks', async () => {
  const { farm, time, store } = await incomeFarm(['s']);
  const second = openFarm(() => time.read());
  time.tick(farm, CYCLE);
  second.tick(CYCLE);
  second.setWorkerClockActive(false);
  second.setWorkerClockActive(true);
  assert.equal(second.getCoins(), 1000);
  assert.equal(second.canPlay(), false);
  farm.suspendStorage();
  await writer(second);
  assert.equal(second.getCoins(), 1002);
  second.tick(0);
  time.wall += CYCLE;
  second.tick(CYCLE);
  assert.equal(second.getCoins(), 1004);
  farm.tick(CYCLE * 2);
  assert.equal(farm.getCoins(), 1002);
  assert.equal(JSON.parse(store.getItem(saveKey)).cottageIncome.claimedCycles, 2);
});

test('T06 legacy archives anchor at load, and importing an old v6 checkpoint cannot replay its elapsed interval', async () => {
  for (const v of [1, 2, 3, 4, 5]) {
    const time = incomeClock();
    const bare = { v, coins: 50, harvests: 0, totalKeystrokes: 0, plots: {}, keyPressCounts: {} };
    const original = JSON.stringify(v === 5 ? { ...bare, blueprints: ['cottage'], buildings: { s: 'cottage' } } : bare);
    const store = useStorage(storage([[legacyKey, original]]));
    const farm = await writer(openFarm(() => time.read()));
    assert.equal(farm.getCoins(), 50);
    assert.equal(income(farm).settledThroughMs, v === 5 ? time.wall : undefined);
    assert.equal(store.getItem(legacyKey), original);
  }
  const { farm, time } = await incomeFarm(['s'], { cottageIncome: { carryMs: 59, earnedCycles: 3, claimedCycles: 2 } });
  assert.equal(farm.getCoins(), 1000);
  assert.equal(income(farm).claimedCycles, 3);
  assert.equal(income(farm).carryMs, 0);
  const backup = farm.exportSave();
  time.tick(farm, CYCLE * 2);
  assert.ok(farm.importSave(backup).ok);
  assert.equal(farm.getCoins(), 1000);
  assert.equal(income(farm).settledThroughMs, time.wall);
  assert.ok(farm.importSave(backup).ok);
  assert.equal(farm.getCoins(), 1000);
});

test('T06 malformed automatic ledgers and unknown versions stay read-only and preserve raw bytes', async () => {
  const time = incomeClock();
  for (const data of [
    houseSave(['s'], { v: 7 }),
    ...[
      { settledThroughMs: 0 }, { settledThroughMs: Number.MAX_SAFE_INTEGER },
      { houseCarryMs: { s: 10 } }, { settledThroughMs: EPOCH, houseCarryMs: { s: CYCLE } },
      { settledThroughMs: EPOCH, houseCarryMs: { a: 10 } }, { settledThroughMs: EPOCH, earnedCycles: 1 },
    ].map(fields => houseSave(['s'], { cottageIncome: { ...cottageIncome, ...fields } })),
  ]) {
    const raw = JSON.stringify(data);
    const store = useStorage(storage([[saveKey, raw]]));
    const farm = openFarm(() => time.read());
    await waitFor(() => farm.canRetryStorage());
    time.tick(farm, CYCLE);
    farm.setWorkerClockActive(false);
    farm.setWorkerClockActive(true);
    assert.equal(farm.canPlay(), false);
    assert.equal(farm.getRecoverySave(), raw);
    assert.equal(store.getItem(saveKey), raw);
    assert.deepEqual(store.writes, []);
  }
});

test('T06 a saturated wallet discards unpaid cycles without adding future debt', async () => {
  const { farm, time, store } = await incomeFarm(['s'], { coins: Number.MAX_SAFE_INTEGER - 1 });
  time.tick(farm, CYCLE);
  assert.equal(farm.getCoins(), Number.MAX_SAFE_INTEGER - 1);
  assert.equal(income(farm).earnedCycles, 0);
  assert.ok(farm.buyItem('golden').ok);
  time.tick(farm, 0, 1000);
  assert.equal(farm.getCoins(), Number.MAX_SAFE_INTEGER - 301);
  time.tick(farm, CYCLE);
  assert.equal(farm.getCoins(), Number.MAX_SAFE_INTEGER - 299);
  assert.equal(JSON.parse(store.getItem(saveKey)).cottageIncome.claimedCycles, 1);
});

test('T06 closing an unchanged crate does not flush cottage income, but actual movements still persist', async () => {
  const { farm, time, store } = await incomeFarm(['s'], {
    warehouseItems: [{ id: 'crate-1', cropId: 'carrot', quality: 'normal', tier: 1, x: .3, y: .4 }],
  });
  time.tick(farm, 1234);
  const previous = store.getItem(saveKey);
  farm.moveWarehouseItems([{ id: 'crate-1', x: .3, y: .4 }]);
  farm.saveWarehousePositions();
  assert.equal(store.getItem(saveKey), previous);
  farm.moveWarehouseItems([{ id: 'crate-1', x: .4, y: .6 }]);
  farm.saveWarehousePositions();
  const checkpoint = JSON.parse(store.getItem(saveKey));
  assert.equal(checkpoint.warehouseItems[0].x, .4);
  assert.equal(checkpoint.cottageIncome.houseCarryMs.s, 1234);
  const writes = store.writes.length;
  time.tick(farm, 1234);
  farm.saveWarehousePositions();
  assert.equal(store.writes.length, writes);
});

test('T06 default return on investment and active crop benchmarks use the catalog', () => {
  const buildCost = COTTAGE_ECONOMY.additionalBuildCost;
  const perHour = COTTAGE_ECONOMY.coinsPerCycle * 3_600_000 / CYCLE;
  assert.equal(perHour, 12);
  assert.equal(buildCost / COTTAGE_ECONOMY.coinsPerCycle * CYCLE / 60_000, 800);
  assert.equal(OFFLINE / CYCLE * COTTAGE_ECONOMY.coinsPerCycle, 12);
  const starter = CROPS.find(crop => crop.id === 'carrot');
  const activePerHour = Math.floor(1800 / (starter.water + 1)) * starter.baseValue;
  assert.equal(activePerHour, 564);
  assert.ok(perHour < activePerHour * .03);
  assert.equal(BOUQUET.recipe.reduce((sum, [id, count]) => sum + CROPS.find(crop => crop.id === id).baseValue * count, 0), 33);
  assert.equal(BOUQUET.price, 55);
});

test('T07 one or two windmills reach maturity in the same key count for each weather', async t => {
  t.mock.method(Math, 'random', () => .5);
  for (const [weatherElapsed, expected] of [[0, 7], [300_000, 7], [600_000, 8], [900_000, 8]]) {
    for (const buildings of [{}, { s: 'windmill' }, { s: 'windmill', d: 'windmill' }]) {
      const farm = await game({ blueprints: ['windmill'], buildings, weatherElapsed, plots: { a: carrot } });
      const presses = buildings.s ? expected : 9;
      for (let i = 1; i < presses; i++) farm.onKeyPress('a', 0);
      assert.equal(farm.getRipeCount(), 0);
      farm.onKeyPress('a', 0);
      assert.equal(farm.getRipeCount(), 1);
      assert.equal(farm.getStats().harvests, 0);
    }
  }
});

test('T07 overlapping wells deduplicate and weight each pulse by its weather across a phase boundary', async () => {
  for (const wells of [{ s: 'well' }, { s: 'well', q: 'well' }]) {
    const simulate = async step => {
      const farm = await game({ blueprints: ['well', 'windmill'], buildings: { ...wells, d: 'windmill' },
        weatherElapsed: 569_999, plots: { a: carrot } });
      farmClock(farm, step).run(45_001);
      assert.ok(Math.abs(farm.getPlot('a').water - (18 * carrot.g + .5 * (1.25 + 2 * 1.12) + .0625 * 1.12)) < 1e-8);
      assert.ok(farm.removeBuilding('d').ok);
      const before = farm.getPlot('a').water;
      farm.tick(60_001);
      assert.ok(Math.abs(farm.getPlot('a').water - before - .5625) < 1e-8);
    };
    await simulate(45_001);
    await simulate(1_000);
  }
});

test('T07 wells and farmers reaching maturity together settle one flower and one priced harvest', async t => {
  const roll = t.mock.method(Math, 'random', () => .04);
  const farm = await game({ blueprints: ['well', 'cottage', 'beehive'], buildings: { s: 'cottage', q: 'well', d: 'beehive' },
    // The worker normally finishes at 3000 ms; the well wins that same step.
    weatherElapsed: 27_000, plots: { a: { c: 'daisy', g: .98, passive: 3.75 } },
    ownedItems: ['golden'], ownedCrops: ['daisy'], plans: { a: { crop: 'daisy', soil: 'basic' } } });
  const payments = farmerWater(t, farm);
  const clock = farmClock(farm);
  clock.run(2_900);
  assert.equal(workerAt(farm).action, 'working');
  clock.run(100);
  assert.equal(farm.getRipeCount(), 1);
  assert.equal(farm.getPlot('a').quality, 'shiny');
  assert.equal(roll.mock.callCount(), 1);
  assert.equal(payments.length, 0);
  assert.equal(farm.countStock('daisy'), 0);
  const hot = hotDaisyDate(farm);
  assert.equal(farm.getWarehousePrice({ cropId: 'daisy', quality: 'shiny', tier: 1 }, hot), 23);
  assert.equal(farm.getCoins(), 1000);
  farm.onKeyPress('a', clock.now);
  assert.equal(farm.getCoins(), 1000);
  assert.equal(farm.countStock('daisy'), 1);
  assert.ok(farm.sellStock('daisy', 'shiny', 1, hot).ok);
  assert.equal(farm.getCoins(), 1023);
  assert.equal(farm.countStock('daisy'), 0);
});

function hotDaisyDate(farm) {
  for (let day = 1; day <= 366; day++) {
    const date = new Date(2025, 0, day);
    if (farm.getMarket(date).some(crop => crop.id === 'daisy')) return date;
  }
  throw new Error('Missing fixed market fixture');
}

test('T07 legal high growth adds wind once and parks reservations when changing layouts', async t => {
  t.mock.method(Math, 'random', () => .05);
  const flower = { c: 'daisy', g: 1, fresh: 60_000 };
  const farm = await game({ blueprints: ['cottage','windmill','well'], buildings: { q:'cottage', s:'windmill', d:'windmill', lshift:'well' },
    weatherElapsed: 599_000, ownedItems:['scarecrow','watering'], ownedSoils:['fertile'],
    plots:{ a:{ ...carrot, soil:'fertile' }, z:flower, w:flower, caps:flower } });
  const clock = farmClock(farm);
  const payments = farmerWater(t, farm);
  clock.run(300);
  const position = workerAt(farm).position;
  assert.equal(workerAt(farm).targetKey, 'a');
  farm.setKeyboardLayout('108');
  assert.equal(workerAt(farm).targetKey, undefined);
  assert.equal(workerAt(farm).position, null);
  assert.equal(farm.workers.reservations.has('a'), false);
  clock.run(4_000);
  assert.equal(payments.length, 0);
  farm.setKeyboardLayout('65');
  assert.equal(workerAt(farm).position, position);
  clock.until(() => payments.length > 0, 75_000);
  assert.ok(Math.abs(payments[0].added - 1.25 * 1.12 * 1.25 * 1.15 * 1.24) < 1e-8);
  assert.equal(farm.getPlot('a').passiveWater, 4.5);
});

test('T07 matched ten-minute and one-hour growth and economy simulations', async t => {
  t.mock.method(Math, 'random', () => .5);
  const results = [];
  const crops = ['a', 'f', 'j'];
  for (const [scenario, keys, add] of [
    ['base', [], {}], ['1 worker', ['v'], {}], ['2 workers', ['v','x'], {}],
    ['3 workers', ['v','x','m'], {}],
    ['combo', ['v','x','m'], { s:'well', d:'well', h:'well', q:'windmill', r:'windmill', u:'windmill', k:'beehive' }],
  ]) for (const rate of (scenario === 'base' || scenario === 'combo' ? [0,5,15,30] : [0])) {
    const buildings = { ...Object.fromEntries(keys.map(k => [k, 'cottage'])), ...add };
    const { farm, time } = await incomeFarm(keys, { buildings, blueprints: [...new Set(Object.values(buildings))], ownedCrops: ['daisy'],
      plots: Object.fromEntries(crops.map(key => [key, { c:'daisy', g:.25 }])),
      plans: Object.fromEntries(crops.map(key => [key, { crop:'daisy', soil:'basic' }])) });
    const date = hotDaisyDate(farm);
    let active = 0, passive = 0, bonus = 0, farmer = 0, wells = 0, ripe = 0, sold = 0;
    const water = farm.water.bind(farm);
    t.mock.method(farm, 'water', (key, plot, amount, source, now, wellWind) => {
      const before = plot.water;
      water(key, plot, amount, source, now, wellWind);
      const added = plot.water - before;
      const base = Math.min(added, amount);
      if (source === 'key' || source === 'rain') active += base;
      else passive += base;
      if (source === 'farmer') farmer += base;
      if (source === 'garden') wells += base;
      bonus += added - base;
      if (before < plot.crop.water && plot.water === plot.crop.water) ripe++;
    });
    let input = 0;
    for (let second = 1; second <= 3600; second++) {
      time.tick(farm, 1000);
      if (rate && second % (60 / rate) === 0) farm.onKeyPress(crops[input++ % 3], time.monotonic);
      if (second % 600 !== 0) continue;
      // An active player sells at the end of each interval. The unattended player never sells.
      if (rate && farm.countStock('daisy')) {
        const before = farm.getCoins();
        assert.ok(farm.sellAllStock(date).ok);
        sold += farm.getCoins() - before;
      }
      if (second !== 600 && second !== 3600) continue;
      const potential = crops.reduce((sum, key) => {
        const plot = farm.getPlot(key);
        return sum + (plotStage(plot) === 'ripe' ? farm.getWarehousePrice({ cropId: plot.crop.id, quality: plot.quality, tier: 1 }, date) : 0);
      }, farm.getInventory(date).entries.reduce((sum, item) => sum + item.unitPrice * item.count, 0));
      const direct = income(farm).claimedCycles * COTTAGE_ECONOMY.coinsPerCycle;
      assert.equal(farm.getCoins(), 1000 + sold + direct);
      assert.equal(farm.getStats().totalKeystrokes, rate * second / 60);
      assert.equal(direct, keys.length * (second / 600) * 2);
      if (!rate) assert.equal(sold, 0);
      if (rate === 30) assert.ok(active > passive);
      if (scenario === 'base') assert.ok(Math.abs(bonus) < 1e-8);
      results.push([scenario, rate, second / 60, ...[active, passive, farmer, wells, bonus].map(n => +n.toFixed(2)), ripe, potential, sold, direct]);
    }
  }
  assert.equal(results.length, 22);
  if (process.env.T07_REPORT === '1') console.log(JSON.stringify(results));
});

test('T08 both layouts project one domain foot and action through mirrored and pressed key surfaces', async () => {
  for (const layout of ['65', '108']) {
    const farm = await farmWithCottages(['s'], { a: carrot });
    farm.setKeyboardLayout(layout);
    const clock = farmClock(farm);
    const { cells } = farmFieldLayout(getKeyboardLayout(layout));
    clock.until(() => workerAt(farm).walkPhase > 0);
    const walking = workerAt(farm);
    const { from, to, progress, x, y } = walking.position;
    const zoom = projectFarmer(walking, cells);
    assert.ok(Math.abs(zoom.x - x) < 1e-8 && Math.abs(zoom.y - y) < 1e-8);
    assert.equal(zoom.phase, walking.walkPhase);

    const miniature = new Map([[from.key, { x: 27, y: 4, w: 15, h: 9 }], [to.key, { x: 4, y: 18, w: 13, h: 12 }]]);
    const rotated = projectFarmer(walking, miniature, true);
    const start = farmCellPoint(miniature.get(from.key), from.u, from.v, true);
    const end = farmCellPoint(miniature.get(to.key), to.u, to.v, true);
    assert.equal(rotated.x, start.x + (end.x - start.x) * progress);
    assert.equal(rotated.y, start.y + (end.y - start.y) * progress);
    for (const cell of miniature.values()) cell.y += 2;
    assert.ok(Math.abs(projectFarmer(walking, miniature, true).y - rotated.y - 2) < 1e-8);
    assert.equal(projectFarmer(walking, new Map()), null);

    clock.until(() => workerAt(farm).action === 'working');
    clock.run(FARMER_RULES.workMs / 2);
    const working = workerAt(farm);
    const before = farm.exportSave();
    const pose = projectFarmer(working, cells);
    assert.equal(pose.phase, null);
    assert.equal(pose.facing, 'up');
    assert.equal(projectFarmer(working, cells, true).facing, 'down');
    assert.equal(pose.workProgress, .5);
    assert.equal(farm.exportSave(), before);
    assert.equal(workerAt(farm), working);
    clock.run(FARMER_RULES.workMs / 2);
    assert.equal(workerAt(farm).action, 'returning');
    assert.equal(workerAt(farm).walkPhase, null);
    assert.equal(workerAt(farm).workProgress, 0);
  }
});

test('T08 Farmer Pack draws the same action rows at both scales and falls back on unavailable art', () => {
  const image = Object.assign(new EventTarget(), { complete: true, naturalWidth: 128, naturalHeight: 384 });
  const unregister = registerFarmImage('farmer:atlas', image);
  const draws = [];
  const ellipses = [];
  const noop = () => {};
  const ctx = { save: noop, restore: noop, translate: noop, scale: noop, beginPath: noop, fill: noop,
    ellipse: (...args) => ellipses.push(args), fillRect: noop, drawImage: (...args) => draws.push(args.slice(1)) };
  const idle = { x: 10, y: 20, unit: 50, dx: 0, dy: 0, idlePhase: .75, phase: null, working: false, workProgress: 0 };
  try {
    for (const [row, facing] of ['down', 'left', 'right', 'up'].entries()) {
      drawFarmer(ctx, { ...idle, facing }, false);
      assert.deepEqual(draws.pop(), [96, row * 32, 32, 32, -11, -22, 22, 22]);
      drawFarmer(ctx, { ...idle, facing, phase: .26 }, true);
      assert.deepEqual(draws.pop(), [32, (row + 4) * 32, 32, 32, -9.75, -19.5, 19.5, 19.5]);
      drawFarmer(ctx, { ...idle, facing, working: true, workProgress: .65 }, false);
      assert.deepEqual(draws.pop(), [64, (row + 8) * 32, 32, 32, -11, -22, 22, 22]);
    }
    drawFarmer(ctx, { ...idle, facing: 'up', working: true, workProgress: .1 }, false, false);
    assert.equal(draws.pop()[0], 64);
    assert.equal(ctx.imageSmoothingEnabled, false);
    for (const state of [{ complete: false }, { complete: true, naturalWidth: 0 }, { naturalWidth: 127 }]) {
      Object.assign(image, state);
      const before = ellipses.length;
      drawFarmer(ctx, { ...idle, facing: 'up', working: true, workProgress: .65 }, false);
      assert.equal(draws.length, 0);
      assert.ok(ellipses.length - before > 3, 'shadow, vector farmer and fallback droplets');
    }
  } finally {
    unregister();
  }
});

test('T09 handbook, cottage jobs and projected income agree with rules without saving or settling', async () => {
  const store = useStorage(storage());
  let wall = 1_800_000_000_000;
  const farm = await writer(openFarm(() => wall));
  assert.ok(farm.importSave(JSON.stringify({ v: 5, coins: 1000, harvests: 0, totalKeystrokes: 0, keyPressCounts: {},
    plots: {}, blueprints: ['cottage'], buildings: {s:'cottage', f:'cottage', g:'cottage', j:'cottage'} })).ok);
  const before = farm.exportSave();
  const writes = store.writes.length;
  wall += 90_000;
  assert.equal(farm.getCottageIncomeStatus('s').nextInMs, 510_000);
  assert.equal(farm.getCottageIncomeStatus().houses, 4);
  assert.match(cottageSummary(farm, 's'), /休息.*3／3.*48 金币.*8 分 30 秒/);
  assert.match(cottageSummary(farm, 'j'), /岗位已满/);
  const guide = handbook(farm.getCottageJobStatus().limit).flat().join(' ');
  for (const text of ['24 种植物', '4 档', '5 种土地', '只加成一次', '单次离线最多计 60 分钟', '每小时 12 金币', '本机模拟']) {
    assert.ok(guide.includes(text), text);
  }
  assert.equal(farm.getBuildingCost('a', 'cottage'), 160);
  assert.equal(farm.getBuildingCost('s', 'cottage'), 0);
  assert.match(farm.placeBuilding('s', 'cottage', 0).msg, /无需重复建造/);
  assert.equal(farm.previewOrders(new Date(2026, 10, 30)).length, 3);
  assert.equal(farm.exportSave(), before);
  assert.equal(store.writes.length, writes);
  assert.equal(farm.setPlan('invalid-key', 'basic', 'carrot').ok, false);
  assert.ok(farm.placeBuilding('a', 'cottage', 0).ok);
  assert.equal(farm.getCoins(), 840);
  assert.match(farm.removeBuilding('a').msg, /费用不退还/);
  assert.equal(farm.getCoins(), 840);
});

test('T09 storage read model exposes pending changes, a failed checkpoint, retry and waiting writer', async () => {
  const store = useStorage(storage());
  const setItem = store.setItem;
  const farm = await writer();
  assert.equal(farm.getStorageStatus().state, 'ready');
  farm.onKeyPress('a', 0);
  assert.equal(farm.getStorageStatus().state, 'pending');
  const second = openFarm();
  assert.equal(second.getStorageStatus().state, 'waiting');
  assert.match(storageText(second.getStorageStatus()), /只读.*等待存档写入权/);
  assert.equal(second.getStorageStatus().canImport, false);
  store.setItem = () => { throw Error('disk full'); };
  farm.save();
  const failed = farm.getStorageStatus();
  assert.equal(failed.state, 'failed');
  assert.ok(failed.pending && failed.canRetry);
  assert.match(storageText(failed), /修改仍在此窗口/);
  assert.equal(store.getItem(saveKey), null);
  store.setItem = setItem;
  assert.ok(farm.retryStorage().ok);
  assert.equal(farm.getStorageStatus().state, 'saved');
  farm.suspendStorage();
  await waitFor(() => second.canPlay());
  assert.equal(second.getStorageStatus().state, 'saved');
  assert.ok(second.getPlot('a'));
});

test('the planning preview counts exactly the empty peers the existing batch action changes', async () => {
  const store = useStorage(storage());
  const farm = await writer(openFarm());
  assert.ok(farm.importSave(JSON.stringify({
    v: 5, coins: 100, harvests: 0, totalKeystrokes: 0, keyPressCounts: {},
    plots: { a: { c: 'carrot', g: .4, soil: 'basic' } },
    blueprints: ['well'], buildings: { b: 'well' },
  })).ok);

  const before = farm.exportSave();
  const writes = store.writes.length;
  const summary = farm.getPlanPeerSummary('c');
  assert.deepEqual(summary, { group: '字母', count: 24 });
  assert.equal(farm.exportSave(), before);
  assert.equal(store.writes.length, writes);

  assert.ok(farm.setPlanForEmptyPeers('c', 'basic', 'tomato').ok);
  const { plans, plots } = JSON.parse(farm.exportSave());
  assert.equal(Object.keys(plans).length, summary.count);
  assert.deepEqual(plans.c, { soil: 'basic', crop: 'tomato' });
  assert.equal(plans.a, undefined);
  assert.equal(plans.b, undefined);
  assert.equal(plots.c, undefined);
});

test('Economy: every shop price is charged once, including exact balances, and owned themes switch free', async () => {
  const f = await game({ coins: 10000, harvests: 70 });
  const shop = f.getShopState();
  for (const [group, buy] of [['soils','buySoil'], ['crops','buyCrop'], ['items','buyItem'], ['themes','buyTheme'], ['buildings','buyBlueprint']]) {
    for (const entry of shop[group]) {
      const before = f.getCoins();
      if (!entry.owned) assert.equal(f[buy](entry.id).ok, true, entry.name);
      assert.equal(f.getCoins(), before - entry.price, entry.name);
      assert.equal(f[buy](entry.id).ok, group === 'themes', entry.name);
      assert.equal(f.getCoins(), before - entry.price, entry.name);
      assert.equal(f.getShopState()[group].find(item => item.id === entry.id).owned, true);
    }
  }
  assert.ok(f.buyTheme('pond').ok);
  const exact = await game({coins: 300});
  assert.equal(exact.buyItem('golden').ok, true);
  assert.equal(exact.getCoins(), 0);
  assert.match(exact.buyBlueprint('well').msg, /还差 110/);
  assert.equal(exact.getCoins(), 0);
});

test('Economy: harvest gates, soil prerequisites and insufficient funds never deduct money', async () => {
  const f = await game({coins: 420, harvests: 39});
  assert.equal(f.buySoil('star').ok, false);
  assert.match(f.buyCrop('starmelon').msg, /星露土/);
  assert.equal(f.getCoins(), 420);
  const g = await game({coins: 639, harvests: 70});
  assert.ok(g.buySoil('star').ok);
  assert.match(g.buyCrop('starmelon').msg, /还差 1 金币/);
  assert.equal(g.getCoins(), 419);
});

test('Economy: shop and shelf agree for all 24 crops, market and golden keycap stack before rounding', async () => {
  const f = await game({ownedItems: ['golden'], inventory: Object.fromEntries(CROPS.map(c => [c.id, { normal: 1 }]))});
  const date = new Date(2026, 11, 20);
  const {entries, market} = f.getInventory(date);
  const shop = f.getShopState(date).crops;
  assert.equal(shop.filter(c => c.hot).length, 2);
  for (const crop of shop) {
    const expected = Math.round(crop.baseValue * (market.some(c => c.id === crop.id) ? 1.4 : 1) * 1.3);
    assert.equal(crop.sale, expected);
    assert.equal(entries.find(e => e.crop.id === crop.id).unitPrice, expected);
  }
  assert.ok(f.sellAllStock(date).ok);
  assert.equal(f.getCoins(), 1000 + shop.reduce((sum, c) => sum + c.sale, 0));
});

const starterStock = () => Object.fromEntries(['carrot','mushroom','tomato'].map(id => [id, {normal: 1, giant: 1, shiny: 2}]));
test('Economy: weekly order pays actual selected stock plus tip once and survives reload', async () => {
  const f = await game({inventory: starterStock(), ownedItems:['golden']});
  assert.ok(f.acceptOrder(0).ok);
  const order = f.getOrders()[0];
  const value = f.getInventory().entries.filter(e => order.crops.includes(e.crop.id)).reduce((sum,e) => sum + e.unitPrice,0);
  assert.equal(f.getOrderReward(order), value + 30);
  assert.ok(f.deliverOrder(0).ok);
  assert.equal(f.getCoins(), 1030 + value);
  assert.equal(f.deliverOrder(0).ok, false);
  f.suspendStorage();
  const next = await writer();
  assert.equal(next.getCoins(), 1030 + value);
  assert.equal(next.getOrders()[0].complete, true);
  for (const id of order.crops) assert.deepEqual(JSON.parse(next.exportSave()).inventory[id], { shiny: 1 });
});

test('Economy: partial legacy order only consumes and pays for the outstanding units', async () => {
  const f = await game({inventory: starterStock()});
  assert.ok(f.acceptOrder(1).ok);
  const seed = JSON.parse(f.exportSave());
  seed.orders[1].progress = [3,2];
  assert.ok(f.importSave(JSON.stringify(seed)).ok);
  const [first, second] = f.getOrders()[1].crops;
  const unit = f.getShopState().crops.find(c => c.id === second).sale;
  assert.ok(f.deliverOrder(1).ok);
  assert.equal(f.countStock(first), 4);
  assert.equal(f.countStock(second), 3);
  assert.equal(f.getCoins(), 1030 + unit);
});

test('Economy: no payout on shortage, overflow or rejected storage write', async () => {
  for (const reason of ['shortage','overflow','write']) {
    const f = await game({inventory: reason === 'shortage' ? {} : starterStock(), coins: reason === 'overflow' ? Number.MAX_SAFE_INTEGER : 0});
    assert.ok(f.acceptOrder(0).ok);
    const before = f.exportSave();
    if (reason === 'write') localStorage.setItem = () => { throw Error('full'); };
    assert.equal(f.deliverOrder(0).ok, false);
    assert.equal(f.exportSave(), before);
  }
});

test('Economy: bouquet quote values actual quality, and an unsuccessful craft preserves flowers', async () => {
  const f = await game({ inventory: { daisy:{shiny:2}, tulip:{giant:1}, lavender:{shiny:1} } });
  const value = f.getInventory().entries.reduce((sum,e) => sum + e.count * e.unitPrice, 0);
  assert.ok(value > 55);
  assert.equal(f.getBouquetMaterialValue(), value);
  const before = f.exportSave();
  localStorage.setItem = () => { throw Error('full'); };
  assert.equal(f.craftBouquet().ok, false);
  assert.equal(f.exportSave(), before);
});

test('Daily partner: rotating starter, both layouts, once daily, no duplicate bonus or rain boost', async () => {
  const f = await game();
  const today = new Date();
  const daily = f.getDailyPartner(today).crop.id;
  const other = daily === 'carrot' ? 'tomato' : 'carrot';
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate()+1);
  assert.notEqual(f.getDailyPartner(tomorrow).crop.id, daily);
  for (const layout of ['65','108']) {
    const g = await game({ plots: { a:{c:daily,g:.1}, s:{c:other,g:.1}, d:{c:daily,g:.1}, l:{c:other,g:.1} } });
    g.setKeyboardLayout(layout);
    assert.equal(g.getWaterPreview('s').partner, 0);
    assert.equal(g.shakeGardenTree(), 3);
    assert.equal(g.shakeGardenTree(), 0);
    assert.equal(g.getDailyPartner(tomorrow).active, false);
    assert.equal(g.getWaterPreview('a').key, 1.2);
    assert.deepEqual(g.getWaterPreview('s'), { key:1.2, click:1.2, partner:20 });
    assert.equal(g.getWaterPreview('l').partner, 0);
    const a = g.getPlot('a').water, s = g.getPlot('s').water;
    g.onKeyPress('s', 0);
    assert.ok(Math.abs(g.getPlot('s').water - s - 1.2) < 1e-8);
    assert.ok(Math.abs(g.getPlot('a').water - a - .1) < 1e-8);
    g.suspendStorage();
    const next = await writer();
    assert.equal(next.shakeGardenTree(), 0);
    assert.equal(next.getWaterPreview('s').partner, 20);
  }
});

test('Daily partner: matching species and wilted plants do not help, previews match stacked direct water', async () => {
  const f = await game();
  const c = f.getDailyPartner().crop.id;
  const other = c === 'tomato' ? 'carrot' : 'tomato';
  const g = await game({ownedItems:['watering','scarecrow'], ownedSoils:['moist'], plots:{
    a:{c,g:.1}, s:{c,g:.1,soil:'moist'}, d:{c:other,g:1,fresh:0}
  }});
  g.shakeGardenTree();
  assert.equal(g.getWaterPreview('s').partner, 0);
  assert.equal(g.getWaterPreview('d'), null);
  g.onKeyPress('d', 0);
  const before = g.getPlot('s').water;
  const preview = g.getWaterPreview('s');
  assert.equal(preview.key, 1.5);
  assert.equal(preview.click, 1.25 * 1.5 * 2.5 * 1.2);
  g.interactPlot('s', 0);
  assert.ok(Math.abs(g.getPlot('s').water - before - preview.click) < 1e-8);
});

test('Automatic sales reserve overlapping active orders once, then sell extras in the same batch', async () => {
  const f = await game({autoSell:true});
  assert.ok(f.acceptOrder(0).ok);
  assert.ok(f.acceptOrder(1).ok);
  const seed = JSON.parse(f.exportSave());
  const [a, b] = seed.orders[0].crops;
  const c = seed.orders[1].crops[1];
  seed.inventory = { [a]:{normal:3}, [b]:{normal:4, giant:1}, [c]:{normal:3} };
  seed.plots = { a: {c:b,g:1}, s: {c:b,g:1}, d: {c:c,g:1} };
  assert.ok(f.importSave(JSON.stringify(seed)).ok);
  const price = id => f.getShopState().crops.find(crop => crop.id === id).sale;
  const value = price(b) + price(c);
  assert.deepEqual(f.harvestAll(0), {count:3, stored:1, value});
  assert.equal(f.countStock(b), 6);
  assert.equal(f.getCoins(), 1000 + value);
  assert.match(f.getBatch().label, /1 入库/);
  assert.ok(f.deliverOrder(0).ok);
  assert.equal(f.countStock(b), 3);
  assert.ok(f.deliverOrder(1).ok);
  assert.equal(f.countStock(b), 0);
});

test('Automatic sales ignore expired orders and safely store a harvest at the coin limit', async () => {
  const f = await game({autoSell:true});
  assert.ok(f.acceptOrder(0).ok);
  const seed = JSON.parse(f.exportSave());
  seed.week = '2001-1-1';
  const id = seed.orders[0].crops[0];
  seed.plots = { a: {c:id,g:1} };
  assert.ok(f.importSave(JSON.stringify(seed)).ok);
  f.onKeyPress('a', 0);
  assert.equal(f.countStock(id), 0);
  assert.ok(f.getCoins() > 1000);
  seed.coins = Number.MAX_SAFE_INTEGER;
  assert.ok(f.importSave(JSON.stringify(seed)).ok);
  f.onKeyPress('a', 0);
  assert.equal(f.getCoins(), Number.MAX_SAFE_INTEGER);
  assert.equal(f.countStock(id), 1);
  assert.ok(f.canPlay());
});

test('Economy: a failed shop save rolls back currency, unlocks and equipped theme in one write', async () => {
  const f = await game();
  const count = localStorage.writes.length;
  assert.ok(f.buyTheme('pond').ok);
  assert.equal(localStorage.writes.length, count + 1);
  const checkpoint = f.exportSave();
  const write = localStorage.setItem;
  localStorage.setItem = () => { throw Error('full'); };
  assert.equal(f.buyTheme('forest').ok, false);
  assert.equal(f.exportSave(), checkpoint);
  assert.equal(f.getTheme().id, 'pond');
  localStorage.setItem = write;
  assert.ok(f.retryStorage().ok);
  assert.ok(f.buyTheme('forest').ok);
  assert.equal(f.getCoins(), 500);
  assert.ok(f.buyTheme('pond').ok);
  assert.equal(f.getCoins(), 500);
});

test('Lv.9 saves chain through 10, 11 and 12 with one retained record and the correct value', async () => {
  const items = Array.from({length:8}, (_,i) => ({id:'tom-'+i,cropId:'tomato',tier:9,quality:'shiny',x:.5,y:.5}));
  const f = await game({warehouseItems:items,ownedItems:['golden']});
  const date = new Date(2026,11,20);
  const hot = f.getMarket(date).some(c=>c.id==='tomato');
  for (const [tier, factor] of [[10,2851],[11,6843],[12,16423]]) {
    const current = f.getWarehouseItems();
    for(let i=0;i<current.length;i+=2) {
      const merged = f.mergeWarehouseItems(current[i].id,current[i+1].id,.5,.5);
      assert.equal(merged.tier,tier);
      assert.equal(f.getWarehousePrice(merged,date),Math.round(8*2.5*factor*(hot?1.4:1)*1.3));
    }
    assert.ok(f.importSave(f.exportSave()).ok);
    assert.equal(f.getMergeRecord('tomato','shiny'),tier);
    assert.ok(f.collectWarehouseItems().ok);
    const entries=f.getInventory(date).entries;
    assert.equal(entries.length,1);
    assert.equal(entries[0].tier,tier);
    assert.equal(entries[0].count, 2**(12-tier));
    assert.ok(f.dropWarehouseStock('tomato','shiny',tier, entries[0].count).ok);
  }
  const before = f.getCoins();
  const unit = f.getWarehousePrice(f.getWarehouseItems()[0],date);
  assert.ok(f.sellWarehouseItems(2,date).ok);
  assert.equal(f.getCoins(),before+unit);
  assert.equal(f.getMergeRecord('tomato','shiny'),12);
  for(const field of [{mergeRecords:{'tomato/shiny':13}},{mergedInventory:[{cropId:'tomato',quality:'normal',tier:13,count:1}]}]){
    assert.equal(f.importSave(JSON.stringify({...JSON.parse(f.exportSave()),...field})).ok,false);
  }
});

test('All 792 merged shelf slots survive validation and bulk sale without clipping Lv.10–12', async () => {
  const mergedInventory = CROPS.flatMap(c => ['normal','giant','shiny'].flatMap(quality =>
    Array.from({length:11}, (_,i)=>({cropId:c.id,quality,tier:i+2,count:1}))));
  const farm = await game({mergedInventory});
  const date = new Date(2026,11,20);
  const entries = farm.getInventory(date).entries;
  assert.equal(entries.length,792);
  const sum = entries.reduce((total,item)=>total+item.unitPrice,0);
  assert.ok(farm.sellAllStock(date).ok);
  assert.equal(farm.getCoins(),1000+sum);
  assert.equal(farm.getInventory().entries.length,0);
});

test('Blueprint progression charges once for all matching buildings, survives rebuild, reload and export', async () => {
  const f = await game({coins:10000});
  assert.equal(f.upgradeBlueprint('windmill').ok,false);
  assert.equal(f.upgradeBlueprint('unknown').ok,false);
  for(const entry of f.getShopState().buildings) {
    const before=f.getCoins();
    assert.ok(f.buyBlueprint(entry.id).ok);
    assert.equal(f.getBlueprintLevel(entry.id),1);
    for(const level of [2,3]){
      const quote = f.getBlueprintInfo(entry.id).upgrade;
      assert.equal(quote.level,level);
      assert.equal(quote.cost,entry.price*(level===2?2:4));
      assert.ok(f.upgradeBlueprint(entry.id).ok);
      assert.equal(f.getBlueprintLevel(entry.id),level);
    }
    assert.equal(f.getBlueprintInfo(entry.id).upgrade,null);
    assert.equal(f.upgradeBlueprint(entry.id).ok,false);
    assert.equal(f.getCoins(),before-7*entry.price);
  }
  assert.equal(f.getCoins(),5660);
  assert.ok(f.placeBuilding('s','windmill',0).ok);
  assert.ok(f.removeBuilding('s').ok);
  assert.ok(f.placeBuilding('d','windmill',0).ok);
  f.suspendStorage();
  const reopened = await writer();
  assert.ok(reopened.importSave(reopened.exportSave()).ok);
  assert.equal(reopened.getBuilding('d'),'windmill');
  for (const b of reopened.getShopState().buildings) assert.equal(b.level,3);
});

test('Blueprint saves reject invalid levels and unowned types, blocked upgrades never spend currency',async () => {
  const f = await game({coins:180,blueprints:['windmill']});
  const seed = f.exportSave();
  for(const blueprintLevels of [{well:2},{windmill:4},{windmill:.5},{windmill:0},{unknown:3},null,[]]){
    assert.equal(f.importSave(JSON.stringify({...JSON.parse(seed),blueprintLevels})).ok,false);
    assert.equal(f.exportSave(),seed);
  }
  const write=localStorage.setItem;
  localStorage.setItem=()=>{throw Error('quota');};
  assert.equal(f.upgradeBlueprint('windmill').ok,false);
  assert.equal(f.exportSave(),seed);
  localStorage.setItem=write;
  assert.ok(f.retryStorage().ok);
  assert.ok(f.upgradeBlueprint('windmill').ok);
  assert.equal(f.getCoins(),0);
  assert.equal(f.upgradeBlueprint('windmill').ok,false);
  assert.equal(f.getBlueprintLevel('windmill'),2);
});

for(const layout of ['65','108']) test(layout+' building preview covers exactly the keys protected by upgraded doghouses',async () => {
  const keys = getKeyboardLayout(layout).keys.filter(key=>key.id!=='g');
  const plots = Object.fromEntries(keys.map(key=>[key.id,{c:'carrot',g:1,fresh:60000}]));
  const farm = await game({blueprints:['doghouse'],buildings:{g:'doghouse'},plots});
  farm.setKeyboardLayout(layout);
  let previous=0;
  for(const level of [1,2,3]){
    if(level>1)assert.ok(farm.upgradeBlueprint('doghouse').ok);
    const preview=farm.getBuildingRange('g','doghouse');
    assert.ok(preview.length>previous);
    previous=preview.length;
    const snapshot=farm.createSocialSnapshot('test');
    assert.equal(snapshot.plots.length,keys.length);
    for(const p of snapshot.plots)assert.equal(p.guarded,preview.includes(p.key),p.key);
    assert.equal(farm.nearBuilding('a','doghouse'),false);
    assert.equal(farm.nearBuilding('s','doghouse'),level===3);
  }
});

test('Upgraded windmills and wells scale direct water and rainy pulses without duplicate coverage',async () => {
  for (const weatherElapsed of [0,600000]) {
    for(const level of [2,3]) {
      const f = await game({blueprints:['well','windmill'],buildings:{s:'well',q:'well',w:'windmill',z:'windmill'},
        plots:{a:{c:'carrot',g:0}}, weatherElapsed,coins:5000});
      for(let i=1;i<level;i++){
        assert.ok(f.upgradeBlueprint('windmill').ok);
        assert.ok(f.upgradeBlueprint('well').ok);
      }
      const wind = weatherElapsed ? level === 2 ? 1.18 : 1.25 : level === 2 ? 1.32 : 1.4;
      assert.equal(f.getWaterPreview('a').key,wind);
      f.interactPlot('a',0);
      assert.equal(f.getPlot('a').water,wind);
      f.tick(30000);
      const well = (level===2?.75:1)*(weatherElapsed?2:1);
      const weather = weatherElapsed ? .125 : 0;
      assert.ok(Math.abs(f.getPlot('a').water - (1+.5+weather+well)*wind)<1e-8);
    }
  }
});

test('Upgraded cottage preservation follows its actual active level and does not multiply with house count', async () => {
  const f=await game({blueprints:['cottage'],buildings:{s:'cottage',d:'cottage'},plots:{a:{c:'carrot',g:1,fresh:60000}}});
  assert.ok(f.upgradeBlueprint('cottage').ok);
  f.tick(0); f.tick(14500);
  assert.equal(f.getPlot('a').fresh,50000);
  assert.ok(f.upgradeBlueprint('cottage').ok);
  f.tick(31000);
  assert.equal(f.getPlot('a').fresh,40000);
  assert.ok(f.removeBuilding('s').ok);
  assert.equal(f.getFreshMultiplier(),1.65);
  assert.ok(f.removeBuilding('d').ok);
  assert.equal(f.getFreshMultiplier(),1);
  assert.equal(f.getBlueprintLevel('cottage'),3);
});

test('Beehive Lv.2 and Lv.3 use advertised shiny and giant intervals for flowers only',async t=>{
  let roll=.5;
  t.mock.method(Math,'random',()=>roll);
  for(const [level,shiny,giant] of [[2,.07,.20],[3,.10,.25]]){
    for(const [chance,quality] of [[shiny-.001,'shiny'],[shiny,'giant'],[shiny+giant-.001,'giant'],[shiny+giant,'normal']]){
      const f=await game({blueprints:['beehive'],buildings:{s:'beehive',q:'beehive'},plots:{
        a:{c:'daisy',g:.99},d:{c:'tomato',g:.99},p:{c:'daisy',g:.99}}});
      for(let i=1;i<level;i++)assert.ok(f.upgradeBlueprint('beehive').ok);
      roll=chance;
      for(const key of ['a','d','p'])f.interactPlot(key,0);
      assert.equal(f.getPlot('a').quality,quality);
      assert.equal(f.getPlot('p').quality,chance<.1?'giant':'normal');
      assert.equal(f.getPlot('d').quality,f.getPlot('p').quality);
    }
  }
});

test('Night freezes active farmer work without losing position and daylight resumes once',async t=>{
  const f=await farmWithCottages(['s'],{a:carrot});
  const payments=farmerWater(t,f);
  const clock=farmClock(f);
  clock.until(()=>workerAt(f).action==='working');
  clock.run(500);
  const position=workerAt(f).position;
  const remaining=900000-JSON.parse(f.exportSave()).weatherElapsed;
  clock.jump(clock.now+remaining);
  assert.equal(f.getWeather(),'night');
  assert.equal(workerAt(f).action,'sleeping');
  assert.equal(f.getCottageJobStatus('s').action,'sleeping');
  assert.equal(workerAt(f).position,position);
  const water=f.getPlot('a').water;
  clock.run(299900);
  assert.equal(workerAt(f).position,position);
  assert.equal(payments.length,0);
  assert.equal(f.getPlot('a').water,water);
  clock.run(100);
  assert.equal(f.getWeather(),'sunny');
  assert.equal(workerAt(f).action,'working');
  clock.run(1700);
  assert.equal(payments.length,1);
});

test('Workers load and stay asleep at night, wells and growth keep running and invalidated work stays canceled',async t=>{
  const f=await farmWithCottages(['s'],{a:{c:'carrot',g:.25},p:{c:'carrot',g:.25}},
    {weatherElapsed:900000,buildings:{s:'cottage',q:'well'}});
  const clock=farmClock(f);
  const payments=farmerWater(t,f);
  assert.equal(workerAt(f).action,'sleeping');
  assert.match(cottageSummary(f,'s'),/睡觉中/);
  assert.ok(f.importSave(f.exportSave()).ok);
  f.setKeyboardLayout('108');
  assert.equal(workerAt(f).action,'sleeping');
  f.tick(0);
  clock.run(30000);
  assert.equal(payments.length,0);
  assert.ok(Math.abs(f.getPlot('a').water-f.getPlot('p').water-.5)<1e-8);
  assert.ok(f.getPlot('p').water>4.5);
  assert.ok(f.removeBuilding('s').ok);
  assert.equal(f.getFarmers().length,0);
});
