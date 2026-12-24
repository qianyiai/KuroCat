import { CROP_BY_ID, THEMES, type BuildingId, type HarvestQuality, type SoilId } from './farmCatalog';
import type { FarmGame, Stage } from './farm';
import type { KeyboardLayoutId } from './keyboardLayout';

import { neighborhood } from './farmNeighborhood';

type ThemeId = typeof THEMES[number]['id'];

export interface PlayerProfile {
  readonly id: string;
  readonly friendCode: string;
  readonly nickname: string;
  readonly catBreed: string;
}

export interface FarmPlotSnapshot {
  readonly key: string;
  readonly cropId: string;
  readonly plantingId?: string;
  readonly guarded?: boolean;
  readonly soil: SoilId;
  readonly stage: Stage;
  readonly growth: number;
  readonly quality: HarvestQuality;
}

export interface FriendPlotSnapshot extends FarmPlotSnapshot {
  readonly guarded: boolean;
  readonly stealLeft: number;
  readonly stolenBy: readonly string[];
  readonly canSteal: boolean;
  readonly canWater: boolean;
}

export interface FarmSnapshot {
  readonly owner: PlayerProfile;
  readonly themeId: ThemeId;
  readonly layoutId: KeyboardLayoutId;
  readonly buildings: Readonly<Record<string, BuildingId>>;
  readonly plots: readonly FriendPlotSnapshot[];
  readonly waterLeft: number;
  readonly stealCooldownMs: number;
}

export interface FriendSummary {
  readonly profile: PlayerProfile;
  readonly themeId: ThemeId;
  readonly stealablePlots: number;
  readonly waterablePlots: number;
}

export interface SocialStanding {
  readonly profile: PlayerProfile;
  readonly steals: number;
  readonly flowerSteals: number;
}

export const SOCIAL_MEDALS = [
  { id: 'little-thief', name: '田园小飞贼', count: 5, kind: 'steals' },
  { id: 'flower-thief', name: '采花大盗', count: 10, kind: 'flowerSteals' },
  { id: 'harvest-thief', name: '丰收怪盗', count: 30, kind: 'steals' },
] as const;

export function earnedSocialMedals(standing: Pick<SocialStanding, 'steals' | 'flowerSteals'>) {
  return SOCIAL_MEDALS.filter(medal => standing[medal.kind] >= medal.count);
}

export interface SocialEventLog {
  readonly id: string;
  readonly type: 'water' | 'steal';
  readonly actor: Pick<PlayerProfile, 'id' | 'nickname'>;
  readonly owner: Pick<PlayerProfile, 'id' | 'nickname'>;
  readonly key: string;
  readonly cropId: string;
  readonly at: number;
}

export interface MyFarmSnapshot {
  readonly themeId: ThemeId;
  readonly layoutId: KeyboardLayoutId;
  readonly buildings: Readonly<Record<string, BuildingId>>;
  readonly plots: readonly FarmPlotSnapshot[];
  readonly rewardCursor: number;
}

export type SocialReward = { readonly sequence: number } & (
  | { readonly type: 'crop'; readonly cropId: string; readonly quality: HarvestQuality }
  | { readonly type: 'coins'; readonly amount: number }
  | { readonly type: 'water'; readonly key: string; readonly plantingId: string; readonly amount: number }
);

export interface SocialActionResult {
  readonly snapshot: FarmSnapshot;
  readonly message: string;
}

export interface SocialProvider {
  getProfile(): Promise<PlayerProfile>;
  updateNickname(name: string): Promise<PlayerProfile>;
  addFriendByCode(code: string): Promise<FriendSummary>;
  removeFriend(id: string): Promise<void>;
  listFriends(): Promise<readonly FriendSummary[]>;
  getLeaderboard(): Promise<readonly SocialStanding[]>;
  visitFriendFarm(friendId: string): Promise<FarmSnapshot>;
  waterFriendPlot(friendId: string, key: string): Promise<SocialActionResult>;
  stealFriendPlot(friendId: string, key: string): Promise<SocialActionResult>;
  // Rewards are returned in sequence order until the client reports its persisted cursor.
  syncMySnapshot(snapshot: MyFarmSnapshot): Promise<readonly SocialReward[]>;
  getLogs(): Promise<readonly SocialEventLog[]>;
}

export class FarmSocialSession {
  private syncQueue = Promise.resolve();
  private backgroundTimer: ReturnType<typeof setInterval> | null = null;

  constructor(readonly provider: SocialProvider, private farm: FarmGame) {}

  startBackgroundSync(): void {
    if (this.backgroundTimer) return;
    this.backgroundTimer = setInterval(() => {
      if (this.farm.canPlay() && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
        void this.sync().catch(() => {});
      }
    }, 30_000);
  }

  sync(): Promise<void> {
    const next = this.syncQueue.then(async () => {
      if (!this.farm.canPlay()) return;
      const profile = await this.provider.getProfile();
      if (!this.farm.canPlay()) return;
      const rewards = await this.provider.syncMySnapshot(this.farm.createSocialSnapshot(profile.id));
      this.farm.applySocialRewards(profile.id, rewards);
    });
    this.syncQueue = next.catch(() => {});
    return next;
  }

  async interact(friendId: string, key: string, action: 'water' | 'steal'): Promise<SocialActionResult> {
    if (!this.farm.canPlay()) throw new Error(this.farm.getStorageIssue());
    const result = await (action === 'water'
      ? this.provider.waterFriendPlot(friendId, key)
      : this.provider.stealFriendPlot(friendId, key));
    try {
      await this.sync();
      return result;
    } catch {
      return { ...result, message: '互动已记录，奖励将在下次同步时入账' };
    }
  }
}

export const LOCAL_TEST_FRIEND_CODE = 'KURO-DEMO';
const STORE_KEY = 'kurocat-farm-social-v1';
const WATER_LIMIT = 5;
const WATER_COINS = 2;
const STEAL_COOLDOWN = 8_000;
const GROW_MS = 180_000;
const RIPE_MS = 300_000;
const WILT_MS = 90_000;
const CYCLE_MS = GROW_MS + RIPE_MS + WILT_MS;
const YIELD_PER_PLANT = 2;
const OWNER_RESERVE = 1;
const PLOT_STEAL_LIMIT = 1;

type MockSeed = [key: string, cropId: string, soil: SoilId, stage: 'ripe' | 'growing' | 'wilted', quality?: HarvestQuality];
interface MockFriend {
  profile: PlayerProfile;
  themeId: ThemeId;
  layoutId: KeyboardLayoutId;
  buildings: Record<string, BuildingId>;
  seeds: MockSeed[];
}

const NPCS: readonly MockFriend[] = [
  {
    profile: { id: 'npc-momo', friendCode: 'KURO-MOMO', nickname: '桃桃', catBreed: 'ragdoll' },
    themeId: 'flower', layoutId: '65', buildings: { h: 'beehive', y: 'cottage' },
    seeds: [
      ['q', 'daisy', 'basic', 'growing'], ['w', 'tulip', 'fertile', 'ripe'], ['e', 'lavender', 'fertile', 'ripe'],
      ['r', 'hydrangea', 'moist', 'growing'], ['t', 'sakura', 'fertile', 'growing'], ['a', 'sunflower', 'fertile', 'ripe'],
      ['s', 'daisy', 'basic', 'wilted'], ['d', 'tulip', 'fertile', 'ripe'], ['f', 'lavender', 'fertile', 'growing'],
      ['g', 'hydrangea', 'moist', 'ripe'], ['z', 'carrot', 'basic', 'growing'], ['x', 'daisy', 'basic', 'ripe'],
    ],
  },
  {
    profile: { id: 'npc-lotus', friendCode: 'KURO-LOTO', nickname: '荷叶', catBreed: 'black' },
    themeId: 'pond', layoutId: '108', buildings: { h: 'well', p: 'cottage' },
    seeds: [
      ['u', 'waterlily', 'moist', 'ripe'], ['i', 'waterlily', 'moist', 'growing'], ['o', 'waterlily', 'moist', 'wilted'],
      ['j', 'blueberry', 'moist', 'growing'], ['k', 'hydrangea', 'moist', 'ripe'], ['l', 'pea', 'basic', 'ripe'],
      ['m', 'lettuce', 'moist', 'ripe'], ['n', 'waterlily', 'moist', 'growing'],
    ],
  },
  {
    profile: { id: 'npc-pine', friendCode: 'KURO-PINE', nickname: '松果', catBreed: 'dafeiyu' },
    themeId: 'forest', layoutId: '65', buildings: { z: 'doghouse', g: 'windmill' },
    seeds: [
      ['q', 'mushroom', 'moss', 'growing'], ['w', 'corn', 'fertile', 'wilted'], ['a', 'pumpkin', 'fertile', 'ripe', 'giant'],
      ['s', 'corn', 'fertile', 'ripe'], ['d', 'mushroom', 'moss', 'growing'], ['f', 'carrot', 'basic', 'ripe'],
      ['c', 'firefly', 'star', 'ripe', 'shiny'], ['v', 'moonbell', 'star', 'growing'],
    ],
  },
  {
    profile: { id: 'npc-demo', friendCode: LOCAL_TEST_FRIEND_CODE, nickname: '橘子汽水', catBreed: 'ragdoll' },
    themeId: 'beach', layoutId: '65', buildings: { j: 'doghouse' },
    seeds: [
      ['a', 'pineapple', 'fertile', 'ripe'], ['s', 'strawberry', 'moist', 'growing'],
      ['d', 'tulip', 'basic', 'wilted'], ['f', 'grape', 'fertile', 'ripe'], ['g', 'carrot', 'basic', 'growing'],
    ],
  },
];

interface MockPlot {
  key: string;
  cropId: string;
  soil: SoilId;
  quality: HarvestQuality;
  ripeAt: number;
  stolenBy: string[];
}

interface MockState {
  version: 1;
  profile: PlayerProfile;
  friendIds: string[];
  plots: Record<string, MockPlot[]>;
  snapshot: MyFarmSnapshot | null;
  watering: { day: string; used: number };
  nextStealAt: number;
  logs: SocialEventLog[];
  rewards: SocialReward[];
  sequence: number;
  stealCount?: number;
  flowerStealCount?: number;
}

interface MockOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: () => number;
  catBreed?: () => string;
}

function dayKey(now: number): string {
  const date = new Date(now);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

function randomCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const codes = new Set(NPCS.map(({ profile }) => profile.friendCode));
  let code: string;
  do {
    code = 'KURO-' + Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => alphabet[byte % alphabet.length]).join('');
  } while (codes.has(code));
  return code;
}

function seedPlots(friend: MockFriend, now: number): MockPlot[] {
  return friend.seeds.map(([key, cropId, soil, stage, quality = 'normal'], index) => ({
    key, cropId, soil, quality,
    ripeAt: now + (stage === 'ripe' ? -25_000 : stage === 'wilted' ? -RIPE_MS - 18_000 : 60_000) + index * 1_500,
    stolenBy: [],
  }));
}

function readyPlot(plot: MockPlot, now: number): MockPlot {
  const nextCycle = plot.ripeAt + RIPE_MS + WILT_MS;
  if (now < nextCycle) return plot;
  const cycles = Math.floor((now - nextCycle) / CYCLE_MS) + 1;
  return { ...plot, ripeAt: plot.ripeAt + cycles * CYCLE_MS, stolenBy: [] };
}

function dogGuards(friend: MockFriend, key: string): boolean {
  return !!neighborhood(friend.layoutId, key)?.radius.some(k => friend.buildings[k] === 'doghouse');
}

function toPlotSnapshot(friend: MockFriend, plot: MockPlot, actorId: string, now: number, waterLeft: number, stealCooldownMs: number): FriendPlotSnapshot {
  const growth = Math.max(0, Math.min(1, 1 - (plot.ripeAt - now) / GROW_MS));
  const stage = growth === 1 ? (now < plot.ripeAt + RIPE_MS ? 'ripe' : 'wilted')
    : growth >= 0.45 ? 'growing' : growth >= 0.2 ? 'sprout' : 'seed';
  const stealLeft = stage === 'ripe'
    ? Math.max(0, Math.min(PLOT_STEAL_LIMIT, YIELD_PER_PLANT - OWNER_RESERVE) - plot.stolenBy.length) : 0;
  return {
    key: plot.key, cropId: plot.cropId, soil: plot.soil, stage, growth, quality: plot.quality,
    guarded: dogGuards(friend, plot.key), stealLeft, stolenBy: [...plot.stolenBy],
    canSteal: stealLeft > 0 && stealCooldownMs === 0 && !plot.stolenBy.includes(actorId),
    canWater: stage !== 'ripe' && waterLeft > 0,
  };
}

export class LocalMockSocialProvider implements SocialProvider {
  constructor(private options: MockOptions = {}) {}

  // Web Locks serialize local tabs where available. A real provider must use server transactions,
  // authenticated identity, server time, and idempotent requests for all mutations and reward grants.
  private async access<T>(work: (data: MockState, now: number) => T, write = false): Promise<T> {
    const run = () => {
      const storage = this.options.storage ?? localStorage;
      const now = (this.options.now ?? Date.now)();
      const raw = storage.getItem(STORE_KEY);
      let data: MockState;
      try {
        data = raw === null ? this.createState(now) : JSON.parse(raw) as MockState;
      } catch {
        throw new Error('无法读取本地好友数据');
      }
      if (data?.version !== 1 || !Array.isArray(data.friendIds) || !Array.isArray(data.rewards)) {
        throw new Error('无法读取本地好友数据');
      }
      const result = work(data, now);
      if (write || raw === null) storage.setItem(STORE_KEY, JSON.stringify(data));
      return result;
    };
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(STORE_KEY, run) : run();
  }

  private createState(now: number): MockState {
    return {
      version: 1,
      profile: {
        id: 'local-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
        friendCode: randomCode(), nickname: '我的小猫', catBreed: 'black',
      },
      friendIds: NPCS.slice(0, 3).map(({ profile }) => profile.id),
      plots: Object.fromEntries(NPCS.map((npc) => [npc.profile.id, seedPlots(npc, now)])),
      snapshot: null, watering: { day: dayKey(now), used: 0 }, nextStealAt: 0, logs: [], rewards: [], sequence: 0,
      stealCount: 0, flowerStealCount: 0,
    };
  }

  private profile(data: MockState): PlayerProfile {
    return { ...data.profile, catBreed: this.options.catBreed?.() ?? data.profile.catBreed };
  }

  getProfile(): Promise<PlayerProfile> {
    return this.access((data) => this.profile(data));
  }

  updateNickname(name: string): Promise<PlayerProfile> {
    return this.access((data) => {
      const nickname = name.trim();
      if (!nickname || Array.from(nickname).length > 20 || /[\u0000-\u001f\u007f]/.test(nickname)) {
        throw new Error('昵称须为 1 至 20 个字，且不能包含控制字符');
      }
      data.profile = { ...this.profile(data), nickname };
      return this.profile(data);
    }, true);
  }

  addFriendByCode(code: string): Promise<FriendSummary> {
    return this.access((data, now) => {
      // Online: resolve codes using an authenticated, rate-limited lookup and enforce friendship permissions.
      const normalized = code.trim().toUpperCase();
      if (!/^KURO-[A-Z0-9]{4}$/.test(normalized)) throw new Error('好友码格式为 KURO-XXXX');
      if (normalized === data.profile.friendCode) throw new Error('这是你自己的好友码');
      const npc = NPCS.find(({ profile }) => profile.friendCode === normalized);
      if (!npc) throw new Error('未找到此好友码');
      if (data.friendIds.includes(npc.profile.id)) throw new Error('这位玩家已经是好友');
      data.friendIds.push(npc.profile.id);
      return this.summary(this.snapshot(data, npc, now));
    }, true);
  }

  removeFriend(id: string): Promise<void> {
    return this.access((data) => {
      this.requireFriend(data, id);
      data.friendIds = data.friendIds.filter((friendId) => friendId !== id);
    }, true);
  }

  listFriends(): Promise<readonly FriendSummary[]> {
    return this.access((data, now) => data.friendIds.map((id) =>
      this.summary(this.snapshot(data, this.requireFriend(data, id), now))));
  }

  getLeaderboard(): Promise<readonly SocialStanding[]> {
    return this.access((data) => {
      const priorSteals = data.logs.filter(log => log.type === 'steal' && log.actor.id === data.profile.id);
      const self = { profile: this.profile(data), steals: data.stealCount ?? priorSteals.length,
        flowerSteals: data.flowerStealCount ?? priorSteals.filter(log => CROP_BY_ID.get(log.cropId)?.category === 'flower').length };
      return [self, ...data.friendIds.map(id => ({ profile: this.requireFriend(data, id).profile,
        steals: 0, flowerSteals: 0 }))].sort((a, b) => b.steals - a.steals || b.flowerSteals - a.flowerSteals
          || a.profile.nickname.localeCompare(b.profile.nickname) || a.profile.id.localeCompare(b.profile.id));
    });
  }

  visitFriendFarm(friendId: string): Promise<FarmSnapshot> {
    return this.access((data, now) => this.snapshot(data, this.requireFriend(data, friendId), now));
  }

  waterFriendPlot(friendId: string, key: string): Promise<SocialActionResult> {
    return this.act(friendId, key, 'water');
  }

  stealFriendPlot(friendId: string, key: string): Promise<SocialActionResult> {
    return this.act(friendId, key, 'steal');
  }

  syncMySnapshot(snapshot: MyFarmSnapshot): Promise<readonly SocialReward[]> {
    return this.access((data) => {
      // Online: treat the uploaded snapshot as a projection, never as authority for yield or rewards.
      // Validate ownership, versions and reward acknowledgments against the server's cross-device state.
      if (!Number.isSafeInteger(snapshot.rewardCursor) || snapshot.rewardCursor < 0 || snapshot.rewardCursor > data.sequence) {
        throw new Error('好友奖励同步进度无效');
      }
      const rewards = data.rewards.filter((reward) => reward.sequence > snapshot.rewardCursor);
      data.snapshot = snapshot;
      data.rewards = rewards;
      return rewards;
    }, true);
  }

  getLogs(): Promise<readonly SocialEventLog[]> {
    return this.access((data) => data.logs);
  }

  private requireFriend(data: MockState, id: string): MockFriend {
    const friend = NPCS.find(({ profile }) => profile.id === id);
    if (!friend || !data.friendIds.includes(id)) throw new Error('这位玩家已不在好友列表中');
    return friend;
  }

  private waterLeft(data: MockState, now: number): number {
    return WATER_LIMIT - (data.watering.day === dayKey(now) ? data.watering.used : 0);
  }

  private snapshot(data: MockState, friend: MockFriend, now: number): FarmSnapshot {
    const waterLeft = this.waterLeft(data, now);
    const stealCooldownMs = Math.max(0, data.nextStealAt - now);
    return {
      buildings: { ...friend.buildings }, owner: { ...friend.profile }, themeId: friend.themeId, layoutId: friend.layoutId, waterLeft, stealCooldownMs,
      plots: data.plots[friend.profile.id].map((plot) =>
        toPlotSnapshot(friend, readyPlot(plot, now), data.profile.id, now, waterLeft, stealCooldownMs)),
    };
  }

  private summary(snapshot: FarmSnapshot): FriendSummary {
    return {
      profile: snapshot.owner, themeId: snapshot.themeId,
      stealablePlots: snapshot.plots.filter((plot) => plot.canSteal).length,
      waterablePlots: snapshot.plots.filter((plot) => plot.canWater).length,
    };
  }

  private act(friendId: string, key: string, action: SocialEventLog['type']): Promise<SocialActionResult> {
    return this.access((data, now) => {
      // Online: load the current planting from the server, enforce quota/cooldown and reserve,
      // then commit crop changes, event and reward together. The UI cannot authorize an action.
      const friend = this.requireFriend(data, friendId);
      const plots = data.plots[friendId];
      const index = plots.findIndex((plot) => plot.key === key);
      if (index < 0) throw new Error('这个地块还没有种植');
      const plot = readyPlot(plots[index], now);
      const view = toPlotSnapshot(friend, plot, data.profile.id, now, this.waterLeft(data, now), Math.max(0, data.nextStealAt - now));
      const name = CROP_BY_ID.get(plot.cropId)!.name;
      const sequence = data.sequence + 1;
      let message: string;
      if (action === 'water') {
        if (view.stage === 'ripe') throw new Error('作物已经成熟，无需浇水');
        if (!view.canWater) throw new Error('今天的好友浇水次数已用完');
        plot.ripeAt = view.stage === 'wilted' ? now : Math.max(now, plot.ripeAt - 36_000);
        data.watering = { day: dayKey(now), used: WATER_LIMIT - this.waterLeft(data, now) + 1 };
        data.rewards.push({ sequence, type: 'coins', amount: WATER_COINS });
        message = view.stage === 'wilted' ? `已复苏${name}，获得 ${WATER_COINS} 金币` : `已给${name}浇水，获得 ${WATER_COINS} 金币`;
      } else {
        if (view.stage !== 'ripe') throw new Error('作物还未成熟');
        if (view.stolenBy.includes(data.profile.id)) throw new Error('这株作物你已经拿过了，给主人留一份');
        if (!view.stealLeft) throw new Error('剩余作物已给主人保留');
        if (!view.canSteal) throw new Error(`请等 ${Math.ceil((data.nextStealAt - now) / 1000)} 秒再偷菜`);
        data.nextStealAt = now + STEAL_COOLDOWN;
        // Online: roll from authoritative building locations inside the same cooldown transaction.
        if (view.guarded && Math.random() < 0.75) {
          return { snapshot: this.snapshot(data, friend, now), message: '小狗汪汪护住了作物' };
        }
        plot.stolenBy.push(data.profile.id);
        data.rewards.push({ sequence, type: 'crop', cropId: plot.cropId, quality: plot.quality });
        data.stealCount = (data.stealCount ?? data.logs.filter(log => log.type === 'steal' && log.actor.id === data.profile.id).length) + 1;
        if (CROP_BY_ID.get(plot.cropId)?.category === 'flower') {
          data.flowerStealCount = (data.flowerStealCount ?? data.logs.filter(log => log.type === 'steal'
            && log.actor.id === data.profile.id && CROP_BY_ID.get(log.cropId)?.category === 'flower').length) + 1;
        }
        message = `偷取 1 份${name}，同步后按 2 株入库`;
      }
      plots[index] = plot;
      data.sequence = sequence;
      data.logs.unshift({
        id: data.profile.id + '-' + sequence, type: action,
        actor: { id: data.profile.id, nickname: data.profile.nickname },
        owner: { id: friendId, nickname: friend.profile.nickname },
        key, cropId: plot.cropId, at: now,
      });
      data.logs.length = Math.min(50, data.logs.length);
      return { snapshot: this.snapshot(data, friend, now), message };
    }, true);
  }
}
