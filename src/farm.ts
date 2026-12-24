import {
  BUILDINGS, BUILDING_BY_ID, BUILDING_LEVELS, buildingEffect, type BuildingId, type BuildingLevel, BOUQUET, COTTAGE_ECONOMY, CROPS, CROP_BY_ID, DIFFICULTIES, FARMER_RULES, HARVEST_QUALITIES, ITEMS, QUALITY_INFO, SOILS, SOIL_BY_ID, THEMES,
  ORDER_TIP, PARTNER_PERCENT, MAX_WAREHOUSE_TIER, WAREHOUSE_CAPACITY, WAREHOUSE_LEVELS, WAREHOUSE_TIERS, type CropDef, type HarvestQuality, type MergedTier, type SoilId,
  type WarehouseItem, type WarehouseTier,
} from './farmCatalog';
import { getKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';
import { DEFAULT_FARM_CLEARANCE, FarmNavigation, sampleFarmRoute, type FarmRoute, type FarmRouteEndpoint, type FarmRouteResult } from './farmNavigation';
import { FarmWorkers, needsFarmerWater, type FarmFarmerView } from './farmWorkers';
import { neighborhood } from './farmNeighborhood';
import type { MyFarmSnapshot, SocialReward } from './farmSocial';

const LEGACY_SAVE_KEY = 'kurocat-farm-v1';
const SAVE_KEY = 'kurocat-farm-v6';
const SAVE_LOCK = 'kurocat-farm-save';
export const MAX_FARM_SAVE_SIZE = 1024 * 1024;
const MINUTE = 60_000;
const MAX_WALL_TIME = 8_640_000_000_000_000;
const COTTAGE_UPDATE_MS = 1000;
const validWallTime = (ms: number) => Number.isSafeInteger(ms) && ms > 0 && ms <= MAX_WALL_TIME;
const MAX_FARMERS = 3;
const RAIN_WATER = 0.3;
const EPSILON = 1e-8;
const WEATHER = ['sunny', 'breeze', 'rain', 'night'] as const;
const WEATHER_PHASE = 5 * MINUTE;
const WEATHER_CYCLE = WEATHER.length * WEATHER_PHASE;
const WELL_PULSE_MS = 30_000;
export const WEATHER_NAMES = { sunny: '晴天', breeze: '微风', rain: '细雨', night: '星夜' } as const;
export type FarmWeather = keyof typeof WEATHER_NAMES;
export const MARKET_MULTIPLIER = 1.4;

type WaterSource = 'key' | 'click' | 'rain' | 'mouse-rain' | 'idle' | 'weather' | 'garden' | 'farmer';
type Result = { ok: boolean; msg: string };
type Stock = Partial<Record<HarvestQuality, number>>;
type MergedStock = Readonly<{ cropId: string; quality: HarvestQuality; tier: MergedTier; count: number }>;
type WarehousePosition = Pick<WarehouseItem, 'id' | 'x' | 'y'>;
export type PlotPlan = { soil: SoilId; crop: string };
export type Stage = 'seed' | 'sprout' | 'growing' | 'ripe' | 'wilted';

export interface PlotState {
  plantingId: string;
  crop: Readonly<CropDef>;
  soil: SoilId;
  water: number;
  passiveWater: number;
  fresh: number;
  revive: number;
  quality: HarvestQuality;
  stageAt: number;
  wetAt: number;
  pressedAt: number;
  sownAt: number;
}

type PlayerPlot = PlotState & { readonly batch: number };
export type { FarmFarmerView } from './farmWorkers';

export interface FarmSceneReader {
  readonly topologyRevision: number;
  getPlot(key: string): Readonly<PlotState> | undefined;
  getBuilding(key: string): BuildingId | undefined;
  getFarmers(): readonly FarmFarmerView[];
}

export interface HarvestEffect {
  key: string;
  crop: CropDef;
  soil: SoilId;
  quality: HarvestQuality;
  value: number;
  at: number;
  batch: boolean;
}

export interface Order {
  crops: [string, string];
  progress: [number, number];
  accepted: boolean;
  complete: boolean;
}

interface Visit {
  at: number;
  key: string;
}

interface SavedPlot {
  c: string;
  g: number;
  pid?: string;
  p?: number; // v1 growth counter
  soil?: SoilId;
  passive?: number;
  fresh?: number;
  revive?: number;
  giant?: boolean;
  quality?: HarvestQuality;
}

interface FarmSave {
  v: 1 | 2 | 3 | 4 | 5 | 6;
  blueprints?: BuildingId[];
  blueprintLevels?: Partial<Record<BuildingId, BuildingLevel>>;
  buildings?: Record<string, BuildingId>;
  coins: number;
  harvests: number;
  totalKeystrokes: number;
  plots: Record<string, SavedPlot>;
  keyPressCounts: Record<string, number>;
  theme?: string;
  ownedThemes?: string[];
  ownedItems?: string[];
  ownedCrops?: string[];
  ownedSoils?: SoilId[];
  plans?: Record<string, PlotPlan>;
  collection?: Record<string, number>;
  decoration?: string;
  fertilePumpkins?: number;
  giantTriggered?: boolean;
  moonDay?: string;
  gardenTreeDay?: string;
  letter?: 'ready' | 'opened';
  week?: string;
  orders?: Order[];
  inventory?: Record<string, Stock>;
  qualities?: Record<string, HarvestQuality[]>;
  autoSell?: boolean;
  bouquets?: number;
  weatherElapsed?: number;
  socialRewardCursors?: Record<string, number>;
  warehouseItems?: WarehouseItem[];
  mergedInventory?: MergedStock[];
  mergeRecords?: Record<string, number>;
  farmers?: FarmerSlot[];
  cottageIncome?: CottageIncome;
}

type FarmerSlot = { id: string; homeKey: string; slot: number };
type CottageIncome = {
  carryMs: number;
  earnedCycles: number;
  claimedCycles: number;
  settledThroughMs?: number;
  houseCarryMs?: Record<string, number>;
};
const emptyCottageIncome: Readonly<CottageIncome> = { carryMs: 0, earnedCycles: 0, claimedCycles: 0 };

const defaultPlan: PlotPlan = { soil: 'basic', crop: '' };
const starterCrops = CROPS.filter((crop) => crop.price === 0).map((crop) => crop.id);
const saveKeys = new Set([...getKeyboardLayout('65').keys, ...getKeyboardLayout('108').keys].map((key) => key.id));
const themeIds = new Set<string>(THEMES.map((theme) => theme.id));
const itemIds = new Set<string>(ITEMS.map((item) => item.id));
const qualityIds = new Set<string>(HARVEST_QUALITIES);
const socialPlayerId = /^[A-Za-z0-9_-]{1,128}$/;
const warehouseId = /^[A-Za-z0-9_-]{1,80}$/;

function stockKey(cropId: string, quality: HarvestQuality, tier: WarehouseTier): string {
  return `${cropId}/${quality}/${tier}`;
}

function mergeRecordKey(cropId: string, quality: HarvestQuality): string {
  return `${cropId}/${quality}`;
}

function legacyPlantingId(key: string, saved: SavedPlot): string {
  const source = `${key}/${saved.c}/${saved.g}/${saved.soil ?? 'basic'}`;
  const hex = [0, 1, 2, 3].map(salt => {
    let hash = (2166136261 + salt * 16777619) >>> 0;
    for (const char of source) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return hash.toString(16).padStart(8, '0');
  }).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomPlantingId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function plotGroup(key: string): string {
  if (key.startsWith('np_') || key === 'numlk') return '小键盘';
  if (/^[a-z]$/.test(key)) return '字母';
  if (/^\d$/.test(key)) return '数字';
  if (/^(f\d+|m_\w+|prt|scr|pau)$/.test(key)) return '功能键';
  if (/^(left|right|up|down|ins|home|pgup|del|end|pgdn)$/.test(key)) return '导航键';
  if (/^(grave|minus|equal|lb|rb|bslash|semi|quote|comma|dot|slash)$/.test(key)) return '符号键';
  return '控制键';
}

function elapsedRain(runtime: number): number {
  return Math.floor(runtime / WEATHER_CYCLE) * WEATHER_PHASE
    + Math.min(WEATHER_PHASE, Math.max(0, runtime % WEATHER_CYCLE - WEATHER_PHASE * 2));
}

function strongWindWellPulses(runtime: number): number {
  // The wraparound pulse is sunny. The pulse at the start of rain is already weak.
  const perCycle = WEATHER_PHASE * 2 / WELL_PULSE_MS;
  return Math.floor(runtime / WEATHER_CYCLE) * perCycle
    + Math.min(perCycle - 1, Math.floor((runtime % WEATHER_CYCLE) / WELL_PULSE_MS));
}

function freshDuration(crop: CropDef, soil: SoilId): number {
  const bonus = soil === 'star' && crop.difficulty === 'rare' ? 4 : 0;
  return (DIFFICULTIES[crop.difficulty].fresh + bonus) * MINUTE;
}

function dateKey(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

function weekKey(date: Date): string {
  const monday = new Date(date);
  monday.setDate(date.getDate() - (date.getDay() + 6) % 7);
  return dateKey(monday);
}

function invalidSave(path: string, reason: string): never {
  throw new Error(`存档字段 ${path} ${reason}`);
}

function saveObject(value: unknown, path: string, fields?: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidSave(path, '必须是对象');
  const record = value as Record<string, unknown>;
  if (fields) {
    for (const key of Object.keys(record)) {
      if (!fields.includes(key)) invalidSave(`${path}.${key}`, '不属于此版本');
    }
  }
  return record;
}

function saveNumber(value: unknown, path: string, max = Number.MAX_SAFE_INTEGER, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max
    || (integer && !Number.isSafeInteger(value))) {
    invalidSave(path, `必须是 0 至 ${max} 之间的${integer ? '整数' : '数值'}`);
  }
  return value;
}

function saveId(value: unknown, ids: { has(id: string): boolean }, path: string): string {
  if (typeof value !== 'string' || !ids.has(value)) invalidSave(path, '包含未知的标识');
  return value;
}

function saveIds(value: unknown, ids: { has(id: string): boolean }, path: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalidSave(path, '必须是数组');
  const result = value.map((id, i) => saveId(id, ids, `${path}[${i}]`));
  if (new Set(result).size !== result.length) invalidSave(path, '包含重复的标识');
  return result;
}

function saveDay(value: unknown, path: string): string {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(value)) invalidSave(path, '必须是有效日期');
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (dateKey(date) !== value) invalidSave(path, '必须是有效日期');
  return value;
}

function parseFarmSave(json: string): FarmSave {
  if (json.length > MAX_FARM_SAVE_SIZE) throw new Error('存档文件超过 1 MB');
  let raw: unknown;
  try {
    raw = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('无法读取存档，文件必须是有效的 JSON');
  }
  const version = saveObject(raw, '根对象').v;
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6) {
    throw new Error('不支持此农场存档版本，支持 v1 至 v6');
  }
  const data = saveObject(raw, '根对象', [
    'v', 'coins', 'harvests', 'totalKeystrokes', 'plots', 'keyPressCounts', 'theme', 'ownedThemes', 'ownedItems',
    'ownedCrops', 'ownedSoils', 'plans', 'collection', 'decoration', 'fertilePumpkins', 'giantTriggered',
    'moonDay', 'letter', 'week', 'orders',
    ...(version >= 3 ? ['inventory', 'qualities', 'autoSell', 'bouquets', 'weatherElapsed', 'socialRewardCursors'] : []),
    ...(version >= 5 ? ['blueprints', 'buildings'] : []),
    ...(version >= 4 ? ['warehouseItems', 'mergedInventory', 'gardenTreeDay'] : []),
    ...(version === 6 ? ['farmers', 'cottageIncome', 'mergeRecords', 'blueprintLevels'] : []),
  ]);
  for (const key of ['coins', 'harvests', 'totalKeystrokes']) saveNumber(data[key], key);
  if (data.fertilePumpkins !== undefined) saveNumber(data.fertilePumpkins, 'fertilePumpkins');
  if (data.giantTriggered !== undefined && typeof data.giantTriggered !== 'boolean') invalidSave('giantTriggered', '必须是布尔值');
  if (data.theme !== undefined) saveId(data.theme, themeIds, 'theme');
  saveIds(data.ownedThemes, themeIds, 'ownedThemes');
  saveIds(data.ownedItems, itemIds, 'ownedItems');
  const crops = new Set([...starterCrops, ...saveIds(data.ownedCrops, CROP_BY_ID, 'ownedCrops')]);
  const soils = new Set(['basic', ...saveIds(data.ownedSoils, SOIL_BY_ID, 'ownedSoils')]);

  for (const [key, value] of Object.entries(saveObject(data.plots, 'plots'))) {
    const path = `plots.${key}`;
    saveId(key, saveKeys, path);
    const plot = saveObject(value, path, [
      'c', 'g', 'soil', 'passive', 'fresh', 'revive', ...(version === 6 ? ['pid'] : []),
      ...(version >= 3 ? ['quality'] : ['giant']), ...(version === 1 ? ['p'] : []),
    ]);
    const crop = CROP_BY_ID.get(saveId(plot.c, CROP_BY_ID, `${path}.c`))!;
    if (plot.pid !== undefined && (typeof plot.pid !== 'string' || !/^[a-f0-9-]{36}$/.test(plot.pid))) invalidSave(`${path}.pid`, '播种标识无效');
    const soil = saveId(plot.soil === undefined ? 'basic' : plot.soil, soils, `${path}.soil`) as SoilId;
    if (crop.difficulty === 'rare' && (soil !== 'star' || !crops.has(crop.id))) invalidSave(path, '稀有作物必须已解锁并种在星露土');
    const growth = saveNumber(plot.g, `${path}.g`, 1, false);
    const fresh = plot.fresh === undefined ? undefined : saveNumber(plot.fresh, `${path}.fresh`,
      growth === 1 ? freshDuration(crop, soil) : 0, false);
    if (plot.passive !== undefined) saveNumber(plot.passive, `${path}.passive`, crop.water / 4 + EPSILON, false);
    if (plot.revive !== undefined) saveNumber(plot.revive, `${path}.revive`,
      growth === 1 && fresh === 0 ? DIFFICULTIES[crop.difficulty].revive - 1 : 0);
    if (plot.giant !== undefined && (typeof plot.giant !== 'boolean'
      || (plot.giant && (crop.id !== 'pumpkin' || soil !== 'fertile' || growth !== 1)))) invalidSave(`${path}.giant`, '与作物或地块状态不符');
    if (plot.quality !== undefined) {
      const quality = saveId(plot.quality, qualityIds, `${path}.quality`);
      if (quality !== 'normal' && growth !== 1) invalidSave(`${path}.quality`, '变种品质需要成熟后确定');
    }
    if (plot.p !== undefined) saveNumber(plot.p, `${path}.p`);
  }
  for (const [key, value] of Object.entries(saveObject(data.keyPressCounts, 'keyPressCounts'))) {
    saveId(key, saveKeys, `keyPressCounts.${key}`);
    saveNumber(value, `keyPressCounts.${key}`);
  }
  for (const [key, value] of Object.entries(saveObject(data.plans === undefined ? {} : data.plans, 'plans'))) {
    const path = `plans.${key}`;
    saveId(key, saveKeys, path);
    const plan = saveObject(value, path, ['soil', 'crop']);
    const soil = saveId(plan.soil, soils, `${path}.soil`);
    if (plan.crop !== '') {
      const crop = CROP_BY_ID.get(saveId(plan.crop, crops, `${path}.crop`))!;
      if (crop.difficulty === 'rare' && soil !== 'star') invalidSave(`${path}.soil`, '稀有作物需要星露土');
    }
  }
  const decorations = new Set(['']);
  for (const [id, value] of Object.entries(saveObject(data.collection === undefined ? {} : data.collection, 'collection'))) {
    saveId(id, CROP_BY_ID, `collection.${id}`);
    if (saveNumber(value, `collection.${id}`) >= 10) decorations.add(id);
  }
  if (saveDay(data.moonDay, 'moonDay')) decorations.add('moon');
  if (data.letter !== undefined && data.letter !== 'ready' && data.letter !== 'opened') invalidSave('letter', '必须是 ready 或 opened');
  if (data.letter === 'opened') decorations.add('postmark');
  if (version >= 3) decorations.add(BOUQUET.id);
  if (data.decoration !== undefined) saveId(data.decoration, decorations, 'decoration');

  const week = saveDay(data.week, 'week');
  const orders = data.orders === undefined ? [] : data.orders;
  if (!Array.isArray(orders) || orders.length !== (week ? 3 : 0)) invalidSave('orders', '与周订单日期或数量不符');
  for (const [index, value] of orders.entries()) {
    const path = `orders[${index}]`;
    const order = saveObject(value, path, ['crops', 'progress', 'accepted', 'complete']);
    if (saveIds(order.crops, crops, `${path}.crops`).length !== 2) invalidSave(`${path}.crops`, '必须有两种作物');
    if (!Array.isArray(order.progress) || order.progress.length !== 2) invalidSave(`${path}.progress`, '必须有两项进度');
    const progress = order.progress.map((count, i) => saveNumber(count, `${path}.progress[${i}]`, 3));
    if (typeof order.accepted !== 'boolean' || typeof order.complete !== 'boolean'
      || order.complete !== progress.every((count) => count === 3)
      || (!order.accepted && progress.some((count) => count > 0))) invalidSave(path, '接单状态与进度不符');
  }
  if (data.autoSell !== undefined && typeof data.autoSell !== 'boolean') invalidSave('autoSell', '必须是布尔值');
  if (data.bouquets !== undefined) saveNumber(data.bouquets, 'bouquets');
  // Earlier v3/v4 saves used a forty-minute weather cycle.
  if (data.weatherElapsed !== undefined) saveNumber(data.weatherElapsed, 'weatherElapsed', 40 * MINUTE, false);
  saveDay(data.gardenTreeDay, 'gardenTreeDay');
  for (const [id, stock] of Object.entries(saveObject(data.inventory === undefined ? {} : data.inventory, 'inventory'))) {
    const path = `inventory.${id}`;
    saveId(id, CROP_BY_ID, path);
    for (const [quality, count] of Object.entries(saveObject(stock, path, HARVEST_QUALITIES))) {
      saveNumber(count, `${path}.${quality}`);
    }
  }
  for (const [id, qualities] of Object.entries(saveObject(data.qualities === undefined ? {} : data.qualities, 'qualities'))) {
    saveId(id, CROP_BY_ID, `qualities.${id}`);
    saveIds(qualities, qualityIds, `qualities.${id}`);
  }
  if (version === 6 && data.mergeRecords !== undefined) {
    const records = saveObject(data.mergeRecords, 'mergeRecords');
    if (Object.keys(records).length > CROPS.length * HARVEST_QUALITIES.length) invalidSave('mergeRecords', '合成记录数量无效');
    for (const [key, tier] of Object.entries(records)) {
      const [cropId, quality, extra] = key.split('/');
      if (extra !== undefined || !CROP_BY_ID.has(cropId) || !qualityIds.has(quality)) invalidSave(`mergeRecords.${key}`, '作物或品质无效');
      if (saveNumber(tier, `mergeRecords.${key}`, MAX_WAREHOUSE_TIER) < 3) invalidSave(`mergeRecords.${key}`, '记录等级必须为 3 至 ' + MAX_WAREHOUSE_TIER);
    }
  }
  if (data.socialRewardCursors !== undefined) {
    for (const [id, cursor] of Object.entries(saveObject(data.socialRewardCursors, 'socialRewardCursors'))) {
      if (!socialPlayerId.test(id)) invalidSave('socialRewardCursors', '包含无效的玩家标识');
      saveNumber(cursor, `socialRewardCursors.${id}`);
    }
  }
  if (version >= 5) {
    const owned = new Set(saveIds(data.blueprints, BUILDING_BY_ID, 'blueprints'));
    const plots = saveObject(data.plots, 'plots');
    const rawBuildings = version === 5 && data.buildings === null ? undefined : data.buildings;
    const buildings = saveObject(rawBuildings === undefined ? {} : rawBuildings, 'buildings');
    for (const [key, id] of Object.entries(buildings)) {
      saveId(key, saveKeys, 'buildings.' + key);
      saveId(id, owned, 'buildings.' + key);
      if (Object.prototype.hasOwnProperty.call(plots, key)) invalidSave('buildings.' + key, '此键位已有作物');
    }
    if (version === 6) {
      validateCottageSave(data, buildings);
      if (data.blueprintLevels !== undefined) {
        for (const [id, level] of Object.entries(saveObject(data.blueprintLevels, 'blueprintLevels'))) {
          saveId(id, owned, 'blueprintLevels.' + id);
          if (saveNumber(level, 'blueprintLevels.' + id, 3) < 1) invalidSave('blueprintLevels.' + id, '图纸等级必须为 1 至 3');
        }
      }
    }
  }
  if (version >= 4) {
    const items = data.warehouseItems === undefined ? [] : data.warehouseItems;
    if (!Array.isArray(items) || items.length > WAREHOUSE_CAPACITY) invalidSave('warehouseItems', '木箱实例数量无效');
    const ids = new Set<string>();
    for (const [i, value] of items.entries()) {
      const path = `warehouseItems[${i}]`;
      const item = saveObject(value, path, ['id', 'cropId', 'tier', 'quality', 'x', 'y']);
      if (typeof item.id !== 'string' || !warehouseId.test(item.id) || ids.has(item.id)) invalidSave(`${path}.id`, '实例标识无效或重复');
      ids.add(item.id);
      saveId(item.cropId, CROP_BY_ID, `${path}.cropId`);
      if (saveNumber(item.tier, `${path}.tier`, MAX_WAREHOUSE_TIER) < 1) invalidSave(`${path}.tier`, '等级必须为 1 至 ' + MAX_WAREHOUSE_TIER);
      saveId(item.quality === undefined ? 'normal' : item.quality, qualityIds, `${path}.quality`);
      saveNumber(item.x, `${path}.x`, 1, false);
      saveNumber(item.y, `${path}.y`, 1, false);
    }
    const merged = data.mergedInventory === undefined ? [] : data.mergedInventory;
    if (!Array.isArray(merged) || merged.length > CROPS.length * HARVEST_QUALITIES.length * (MAX_WAREHOUSE_TIER - 1)) {
      invalidSave('mergedInventory', '合成货架数量无效');
    }
    const slots = new Set<string>();
    for (const [i, value] of merged.entries()) {
      const path = `mergedInventory[${i}]`;
      const stock = saveObject(value, path, ['cropId', 'tier', 'quality', 'count']);
      const crop = saveId(stock.cropId, CROP_BY_ID, `${path}.cropId`);
      const quality = saveId(stock.quality, qualityIds, `${path}.quality`) as HarvestQuality;
      const tier = saveNumber(stock.tier, `${path}.tier`, MAX_WAREHOUSE_TIER);
      if (tier < 2) invalidSave(`${path}.tier`, '合成货架等级必须为 2 至 ' + MAX_WAREHOUSE_TIER);
      const key = stockKey(crop, quality, tier as MergedTier);
      if (slots.has(key)) invalidSave(path, '含重复的货架种类');
      slots.add(key);
      if (!saveNumber(stock.count, `${path}.count`)) invalidSave(`${path}.count`, '库存数量必须大于零');
    }
  }
  return data as unknown as FarmSave;
}

function validateCottageSave(data: Record<string, unknown>, buildings: Record<string, unknown>): void {
  if (data.farmers !== undefined) {
    if (!Array.isArray(data.farmers) || data.farmers.length > MAX_FARMERS) invalidSave('farmers', '岗位数量无效');
    const ids = new Set<string>();
    const homes = new Set<string>();
    for (const [i, value] of data.farmers.entries()) {
      const path = `farmers[${i}]`;
      const farmer = saveObject(value, path, ['id', 'homeKey', 'slot']);
      if (typeof farmer.id !== 'string' || !warehouseId.test(farmer.id) || ids.has(farmer.id)) {
        invalidSave(`${path}.id`, '岗位标识无效或重复');
      }
      const home = saveId(farmer.homeKey, saveKeys, `${path}.homeKey`);
      if (buildings[home] !== 'cottage' || homes.has(home)) invalidSave(`${path}.homeKey`, '须对应一座有效且未占用的农舍');
      saveNumber(farmer.slot, `${path}.slot`, 0);
      ids.add(farmer.id);
      homes.add(home);
    }
  }
  if (data.cottageIncome !== undefined) {
    const ledger = saveObject(data.cottageIncome, 'cottageIncome', ['carryMs', 'earnedCycles', 'claimedCycles', 'settledThroughMs', 'houseCarryMs']);
    saveNumber(ledger.carryMs, 'cottageIncome.carryMs', COTTAGE_ECONOMY.cycleMs - 1);
    const earned = saveNumber(ledger.earnedCycles, 'cottageIncome.earnedCycles');
    saveNumber(ledger.claimedCycles, 'cottageIncome.claimedCycles', earned);
    if (ledger.settledThroughMs !== undefined) {
      if (!saveNumber(ledger.settledThroughMs, 'cottageIncome.settledThroughMs', MAX_WALL_TIME)) {
        invalidSave('cottageIncome.settledThroughMs', '必须是正时间戳');
      }
      if (ledger.carryMs !== 0 || ledger.claimedCycles !== earned) invalidSave('cottageIncome', '自动入账账本存在未结清的旧周期');
    }
    if (ledger.houseCarryMs !== undefined) {
      if (ledger.settledThroughMs === undefined) invalidSave('cottageIncome.houseCarryMs', '缺少结算时间');
      for (const [key, ms] of Object.entries(saveObject(ledger.houseCarryMs, 'cottageIncome.houseCarryMs'))) {
        if (buildings[key] !== 'cottage') invalidSave('cottageIncome.houseCarryMs.' + key, '没有对应农舍');
        saveNumber(ms, 'cottageIncome.houseCarryMs.' + key, COTTAGE_ECONOMY.cycleMs - 1);
      }
    }
  }
}

function migrateToV5(data: FarmSave): FarmSave {
  if (data.v === 5) return data;
  if (data.v === 4) return { ...data, v: 5, blueprints: [], buildings: {} };
  if (data.v === 3) return { ...data, v: 5, warehouseItems: [], mergedInventory: [] };
  return {
    ...data,
    v: 5,
    plots: Object.fromEntries(Object.entries(data.plots).map(([key, { p: _, giant, ...plot }]) => [
      key, { ...plot, quality: giant ? 'giant' : 'normal' },
    ])),
    qualities: Object.fromEntries(Object.entries(data.collection ?? {})
      .filter(([, count]) => count > 0).map(([id]) => [id, ['normal']])),
    inventory: {},
    autoSell: false,
    bouquets: 0,
    weatherElapsed: 0,
    warehouseItems: [],
    mergedInventory: [],
  };
}

function migrateSave(data: FarmSave): FarmSave {
  if (data.v === 6) return data;
  const legacy = migrateToV5(data);
  const buildings = legacy.buildings ?? {};
  // A save has no active layout. The full layout gives hidden cottages stable positions too.
  const farmers = getKeyboardLayout('108').keys.filter(({ id }) => buildings[id] === 'cottage')
    .slice(0, MAX_FARMERS).map(({ id }) => ({ id: `${id}-0`, homeKey: id, slot: 0 }));
  return { ...legacy, v: 6, buildings, farmers, cottageIncome: { ...emptyCottageIncome } };
}

export function plotStage(plot: Readonly<PlotState>): Stage {
  const fraction = plot.water / plot.crop.water;
  if (fraction >= 1) return plot.fresh > 0 ? 'ripe' : 'wilted';
  if (fraction >= 0.45 - EPSILON) return 'growing';
  if (fraction >= 0.2 - EPSILON) return 'sprout';
  return 'seed';
}

export class FarmGame implements FarmSceneReader {
  private blueprints = new Set<BuildingId>();
  private blueprintLevels: Partial<Record<BuildingId, BuildingLevel>> = {};
  private buildings = new Map<string, BuildingId>();
  private buildingPress = new Map<string, number>();
  private plots = new Map<string, PlayerPlot>();
  private plotBatch = 0;
  private plans = new Map<string, PlotPlan>();
  private keyPressCounts = new Map<string, number>();
  private collection = new Map<string, number>();
  private inventory = new Map<string, Stock>();
  private warehouseItems: WarehouseItem[] = [];
  private warehousePositionsDirty = false;
  private mergedInventory = new Map<string, MergedStock>();
  private mergeRecords = new Map<string, number>();
  private warehouseSerial = 0;
  private warehouseReset = 0;
  private qualities = new Map<string, HarvestQuality[]>();
  private socialRewardCursors = new Map<string, number>();
  private autoSell = false;
  private bouquets = 0;
  private weatherElapsed = 0;
  private gardenTreeDay = '';
  private gardenWaterAt = -Infinity;
  private layout: KeyboardLayoutId = '65';
  private topologyVersion = 0;
  private navigation?: FarmNavigation;
  private effects = new Map<string, HarvestEffect>();
  private lastClick = new Map<string, number>();
  private coins = 0;
  private harvests = 0;
  private totalKeystrokes = 0;
  private ripeCount = 0;
  private dirty = false;
  private lastTick: number | null = null;
  private saveElapsed = 0;
  private themes = new Set(['basic']);
  private items = new Set<string>();
  private crops = new Set(starterCrops);
  private soils = new Set<SoilId>(['basic']);
  private theme = 'basic';
  private decoration = '';
  private fertilePumpkins = 0;
  private giantTriggered = false;
  private moonDay = '';
  private letter: '' | 'ready' | 'opened' = '';
  private pawClicks: number[] = [];
  private week = '';
  private orders: Order[] = [];
  private butterfly: Visit | null = null;
  private squirrel: Visit | null = null;
  private moon: { at: number; keys: string[] } | null = null;
  private batch: { at: number; value: number; count: number; label: string } | null = null;
  private letterAt = -Infinity;
  private farmers: FarmerSlot[] = [];
  private workerClockActive = true;
  private workerClockReady = false;
  private readonly advanceWorkerGrowth = (elapsed: number, now: number) => this.advanceGrowth(elapsed, now);
  private readonly workers = new FarmWorkers({
    plots: () => this.plots,
    getPlot: (key) => this.plots.get(key),
    findRoute: (from, to) => this.findRoute(from, to),
    entrance: (endpoint) => this.getNavigation(DEFAULT_FARM_CLEARANCE).getEntrance(endpoint),
    sample: (route, travelled) => this.sampleRoute(route, travelled),
    isRouteCurrent: (route) => this.isRouteCurrent(route),
    recover: (route, stopped, goal) => this.getNavigation(route.clearance).recoverRoute(route, stopped, goal),
    water: ({ key, batch }, now) => {
      const plot = this.plots.get(key);
      if (!plot || plot.batch !== batch || !needsFarmerWater(plot)) return false;
      const previous = plot.water;
      const bonus = Math.random() < FARMER_RULES.bonusChance ? FARMER_RULES.bonusWater : 0;
      this.water(key, plot, FARMER_RULES.water + bonus, 'farmer', now);
      return plot.water > previous;
    },
  });
  private cottageIncome: CottageIncome = { ...emptyCottageIncome };
  private readonly incomeHomes = new Set<string>();
  private cottageDueAt = Infinity;
  private offlineIncomeRemaining: number = COTTAGE_ECONOMY.offlineLimitMs;
  private lockRequest?: AbortController;
  private releaseWriter?: () => void;
  private savedBytes: string | null | undefined;
  private recoveryBytes: string | null = null;
  private loadError = '';
  private writeError = '';
  private lockError = '';

  constructor(private readonly wallNow: () => number = () => Date.now()) {
    this.load(false);
    this.resumeStorage();
  }

  resumeStorage(): void {
    if (this.lockRequest) return;
    const request = new AbortController();
    this.lockRequest = request;
    this.lockError = '';
    try {
      const locks = globalThis.navigator?.locks;
      if (!locks) {
        this.lockError = '当前环境无法独占存档，农场以只读模式打开';
        return;
      }
      void locks.request(SAVE_LOCK, { signal: request.signal }, async () => {
        if (this.lockRequest !== request) return;
        const held = new Promise<void>((resolve) => { this.releaseWriter = resolve; });
        // Another page may have migrated or changed the save while this request was queued.
        this.load(true);
        await held;
      }).catch(() => {
        if (this.lockRequest !== request) return;
        this.lockRequest = undefined;
        this.releaseWriter = undefined;
        this.lockError = '无法取得存档写入权，农场以只读模式打开';
      });
    } catch {
      this.lockRequest = undefined;
      this.lockError = '无法取得存档写入权，农场以只读模式打开';
    }
  }

  suspendStorage(): void {
    this.workerClockReady = false;
    if (this.workerClockActive && this.incomeHomes.size) this.settleCottageIncome(true);
    this.save();
    const request = this.lockRequest;
    const release = this.releaseWriter;
    this.lockRequest = undefined;
    this.releaseWriter = undefined;
    if (release) release();
    else request?.abort();
  }

  refreshReadOnlySave(key: string | null): void {
    if (!this.releaseWriter && (key === null || key === SAVE_KEY || key === LEGACY_SAVE_KEY)) this.load(false);
  }

  getStorageIssue(): string {
    return this.loadError || this.writeError || this.lockError
      || (this.releaseWriter ? '' : '正在等待存档写入权。若已在其他页面打开农场，请先关闭该页面');
  }

  canPlay(): boolean {
    return !this.getStorageIssue();
  }

  getRecoverySave(): string | null {
    return this.recoveryBytes;
  }

  canRetryStorage(): boolean {
    return !!this.releaseWriter && (!!this.loadError || (!!this.writeError && this.savedBytes !== undefined));
  }

  getStorageStatus() {
    const issue = this.getStorageIssue();
    const state = this.loadError ? 'recovery' : this.writeError ? 'failed' : this.lockError ? 'readonly'
      : !this.releaseWriter ? 'waiting' : this.dirty ? 'pending' : this.savedBytes === null ? 'ready' : 'saved';
    return { state, issue, pending: this.dirty, canRetry: this.canRetryStorage(),
      canImport: !!this.releaseWriter && this.savedBytes !== undefined, hasRecovery: this.recoveryBytes !== null } as const;
  }

  retryStorage(): Result {
    if (!this.canRetryStorage()) return this.canPlay()
      ? { ok: true, msg: '存档当前可用' } : { ok: false, msg: this.getStorageIssue() };
    if (this.loadError) this.load(true);
    else if (this.writeError) this.persistProgress();
    return this.canPlay() ? { ok: true, msg: '存档已恢复正常' } : { ok: false, msg: this.getStorageIssue() };
  }

  onKeyPress(key: string, now: number, repeat = false): void {
    if (repeat || !this.canPlay()) return;
    this.advanceClock(now);
    this.totalKeystrokes++;
    this.keyPressCounts.set(key, (this.keyPressCounts.get(key) ?? 0) + 1);
    if (this.buildings.has(key)) {
      this.buildingPress.set(key, now);
      this.rain(RAIN_WATER, 'rain', now);
      this.dirty = true;
      return;
    }
    const plot = this.ensurePlot(key, now);
    plot.pressedAt = now;
    const harvested = plotStage(plot) === 'ripe';
    if (harvested) this.harvest(key, plot, now);
    else this.water(key, plot, 1, 'key', now);
    this.rain(RAIN_WATER, 'rain', now, key);
    this.dirty = true;
    if (harvested) this.save();
  }

  onMouseClick(now = performance.now()): void {
    if (!this.canPlay()) return;
    this.advanceClock(now);
    this.rain(RAIN_WATER, 'mouse-rain', now);
  }

  interactPlot(key: string, now = performance.now()): HarvestEffect | null {
    if (!this.canPlay()) return null;
    this.advanceClock(now);
    if (this.buildings.has(key)) {
      if (now - (this.lastClick.get(key) ?? -Infinity) >= 1000) {
        this.lastClick.set(key, now);
        this.buildingPress.set(key, now);
        this.rain(RAIN_WATER, 'mouse-rain', now);
      }
      return null;
    }
    const plot = this.ensurePlot(key, now);
    if (plotStage(plot) === 'ripe') {
      const harvest = this.harvest(key, plot, now);
      this.save();
      return harvest;
    }
    if (now - (this.lastClick.get(key) ?? -Infinity) < 1000) return null;
    this.lastClick.set(key, now);
    this.water(key, plot, 1, 'click', now);
    return null;
  }

  harvestAll(now = performance.now()) {
    if (!this.canPlay()) return { count: 0, value: 0, stored: 0 };
    this.advanceClock(now);
    let value = 0;
    let count = 0;
    let stored = 0;
    for (const [key, plot] of this.plots) {
      if (plotStage(plot) !== 'ripe') continue;
      const effect = this.harvest(key, plot, now, true);
      value += effect.value;
      if (!effect.value) stored++;
      count++;
    }
    if (count > 0) {
      const label = [value ? `+${value} 金` : '', stored ? `${stored} 入库` : ''].filter(Boolean).join(' · ');
      this.batch = { at: now, value, count, label };
      this.save();
    }
    return { count, value, stored };
  }

  private rain(amount: number, source: 'rain' | 'mouse-rain', now: number, except?: string): void {
    let count = 0;
    for (const [key, plot] of this.plots) {
      if (key !== except && plot.water < plot.crop.water) count++;
    }
    if (count === 0) return;
    for (const [key, plot] of this.plots) {
      if (key !== except && plot.water < plot.crop.water) this.water(key, plot, amount / count, source, now);
    }
  }

  private water(key: string, plot: PlotState, amount: number, source: WaterSource, now: number, wellWind?: number): void {
    const before = plotStage(plot);
    if (before === 'ripe' || amount <= 0) return;
    const direct = source === 'key' || source === 'click';
    if (direct || source === 'mouse-rain' || source === 'garden' || source === 'farmer') plot.wetAt = now;
    if (before === 'wilted') {
      if (!direct) return;
      plot.revive++;
      if (plot.revive >= DIFFICULTIES[plot.crop.difficulty].revive) {
        plot.revive = 0;
        this.markRipe(plot, now);
      }
      this.dirty = true;
      return;
    }

    amount *= this.waterMultiplier(key, plot, source, wellWind);
    if (source === 'idle') {
      amount = Math.min(amount, Math.max(0, plot.crop.water / 4 - plot.passiveWater));
      plot.passiveWater += amount;
    }
    if (amount === 0) return;

    plot.water = Math.min(plot.crop.water, plot.water + amount);
    if (plot.water >= plot.crop.water - EPSILON) {
      plot.water = plot.crop.water;
      this.markRipe(plot, now);
      if (plot.crop.id === 'pumpkin' && plot.soil === 'fertile' && this.fertilePumpkins >= 4 && !this.giantTriggered) {
        plot.quality = 'giant';
        this.giantTriggered = true;
      } else {
        const roll = Math.random();
        const pollinated = plot.crop.category === 'flower' && this.nearBuilding(key, 'beehive');
        const hive = BUILDING_LEVELS[this.getBlueprintLevel('beehive')];
        const shiny = pollinated ? hive.shiny : 2;
        const giant = pollinated ? hive.giant : 8;
        plot.quality = roll < shiny / 100 ? 'shiny' : roll < (shiny + giant) / 100 ? 'giant' : 'normal';
      }
    } else if (plotStage(plot) !== before) {
      plot.stageAt = now;
    }
    this.dirty = true;
  }

  getDailyPartner(date = new Date()) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
    const id = starterCrops[((day % starterCrops.length) + starterCrops.length) % starterCrops.length];
    return { crop: CROP_BY_ID.get(id)!, active: this.gardenTreeDay === dateKey(date) };
  }

  private partnerBonus(key: string, plot: PlotState): number {
    if (!this.gardenTreeDay) return 0;
    const { active, crop } = this.getDailyPartner();
    if (!active) return 0;
    for (const neighbor of neighborhood(this.layout, key)?.adjacent ?? []) {
      const other = this.plots.get(neighbor);
      if (other && other.crop.id !== plot.crop.id && (plot.crop.id === crop.id || other.crop.id === crop.id)
          && plotStage(other) !== 'wilted') return PARTNER_PERCENT;
    }
    return 0;
  }

  getWaterPreview(key: string) {
    const plot = this.plots.get(key);
    if (!plot || plot.water >= plot.crop.water) return null;
    return { key: this.waterMultiplier(key, plot, 'key'), click: this.waterMultiplier(key, plot, 'click'),
      partner: this.partnerBonus(key, plot) };
  }

  private waterMultiplier(key: string, plot: PlotState, source: WaterSource, wellWind?: number): number {
    let amount = 1;
    if (this.nearBuilding(key, 'windmill')) {
      const weather = this.getWeather();
      const rule = BUILDING_LEVELS[this.getBlueprintLevel('windmill')];
      amount *= wellWind ?? (1 + (weather === 'sunny' || weather === 'breeze' ? rule.clearWind : rule.wind) / 100);
    }
    if (this.items.has('scarecrow')) amount *= 1.25;
    if (this.items.has('watering') && (source === 'click' || source === 'mouse-rain')) amount *= 2.5;
    if (plot.soil === 'fertile') amount *= 1.15;
    if (plot.soil === 'moist' && source === 'click') amount *= 1.5;
    if (plot.soil === 'moss' && (source === 'rain' || source === 'mouse-rain')) amount *= 2;
    if (source !== 'idle' && source !== 'weather') amount *= 1 + this.getFragranceBonus(key) / 100;
    if (plot.crop.trait === 'water-loving') amount *= 1 + this.getHabitatBonus(key) / 100;
    if (source === 'key' || source === 'click') amount *= 1 + this.partnerBonus(key, plot) / 100;
    return amount;
  }

  private markRipe(plot: PlotState, now: number): void {
    plot.fresh = freshDuration(plot.crop, plot.soil);
    plot.stageAt = now;
    this.ripeCount++;
  }

  tick(now: number): void {
    if (!this.canPlay() || !Number.isFinite(now)) return;
    this.advanceClock(now);
    this.updateVisitors(now);
    for (const [key, effect] of this.effects) {
      if (now - effect.at > 950) this.effects.delete(key);
    }
    if (this.saveElapsed >= 5000) {
      this.saveElapsed %= 5000;
      this.save();
    }
  }

  setKeyboardLayout(layout: KeyboardLayoutId): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.topologyVersion++;
    this.syncWorkers();
  }

  get topologyRevision(): number {
    return this.topologyVersion;
  }

  findRoute(from: FarmRouteEndpoint, to: FarmRouteEndpoint, clearance = DEFAULT_FARM_CLEARANCE): FarmRouteResult {
    return this.getNavigation(clearance).findRoute(from, to);
  }

  private getNavigation(clearance: number): FarmNavigation {
    if (!this.navigation || this.navigation.layout !== this.layout
      || this.navigation.topologyRevision !== this.topologyRevision || this.navigation.clearance !== clearance) {
      this.navigation = new FarmNavigation(this.layout, this.topologyRevision, this.buildings, clearance);
    }
    return this.navigation;
  }

  isRouteCurrent(route: FarmRoute): boolean {
    return route.layout === this.layout && route.topologyRevision === this.topologyRevision;
  }

  sampleRoute(route: FarmRoute, travelled: number) {
    return this.isRouteCurrent(route) ? sampleFarmRoute(route, travelled) : null;
  }

  getFarmers(): readonly FarmFarmerView[] {
    return this.workers.getViews();
  }

  getCottageJobStatus(key?: string) {
    const assigned = key !== undefined && this.workers.hasJob(key);
    const farmer = assigned && this.getFarmers().find(({ homeKey }) => homeKey === key);
    const action = assigned ? (farmer && farmer.position && this.workerClockActive && this.canPlay()
      ? farmer.action : 'paused') : null;
    return { count: this.workers.getJobCount(), limit: MAX_FARMERS, action } as const;
  }

  setWorkerClockActive(active: boolean): void {
    if (this.workerClockActive === active) return;
    if (this.incomeHomes.size) this.settleCottageIncome(true, !this.workerClockActive);
    if (!active) this.offlineIncomeRemaining = COTTAGE_ECONOMY.offlineLimitMs;
    this.workerClockActive = active;
    this.workerClockReady = false;
    if (this.incomeHomes.size && this.canPlay()) this.save();
  }

  private syncWorkers(): void {
    // Shared keys take priority so a layout toggle can pause extra jobs without reassigning existing ones.
    const homes = [...saveKeys].filter(key => this.buildings.get(key) === 'cottage').slice(0, MAX_FARMERS);
    this.workers.setSleeping(this.getWeather() === 'night');
    this.workers.sync(this.layout, homes);
    this.workerClockReady = false;
  }

  getNightElapsed(): number {
    return Math.max(0, this.weatherElapsed - 3 * WEATHER_PHASE);
  }

  getWeather(): FarmWeather {
    return WEATHER[Math.floor(this.weatherElapsed / WEATHER_PHASE)];
  }

  shakeGardenTree(date = new Date()): number {
    if (!this.canPlay()) return 0;
    const today = dateKey(date);
    if (this.gardenTreeDay === today || this.coins > Number.MAX_SAFE_INTEGER - 3) return 0;
    this.gardenTreeDay = today;
    this.coins += 3;
    this.commit();
    return 3;
  }

  waterFromGarden(key: string, now = performance.now()): number {
    if (!this.canPlay()) return 0;
    this.advanceClock(now);
    const plot = this.plots.get(key);
    if (!plot || plot.water >= plot.crop.water || now - this.gardenWaterAt < 18_000) return 0;
    const previous = plot.water;
    this.water(key, plot, 1.25, 'garden', now);
    this.gardenWaterAt = now;
    this.commit();
    return plot.water - previous;
  }

  getFragranceBonus(key: string): number {
    if (this.plots.get(key)?.crop.category !== 'crop') return 0;
    let flowers = 0;
    for (const neighbor of neighborhood(this.layout, key)?.adjacent ?? []) {
      const plot = this.plots.get(neighbor);
      if (plot?.crop.category !== 'flower') continue;
      const stage = plotStage(plot);
      if (stage === 'growing' || stage === 'ripe') flowers++;
    }
    return Math.min(flowers, 3) * 8;
  }

  getHabitatBonus(key: string): number {
    const plot = this.plots.get(key);
    if (plot?.crop.trait !== 'water-loving') return 0;
    return (plot.soil === 'moist' ? 20 : 0) + (this.theme === 'pond' ? 20 : 0);
  }

  private advanceClock(now: number): void {
    if (!Number.isFinite(now)) return;
    const elapsed = this.lastTick === null ? 0 : now - this.lastTick;
    const eligibleMs = this.workerClockActive && this.workerClockReady && elapsed > 0 && elapsed <= FARMER_RULES.maxGapMs ? elapsed : 0;
    if (this.lastTick === null || elapsed > 0) this.workerClockReady = this.workerClockActive;
    if (this.lastTick === null || elapsed > 0) this.lastTick = now;
    if (elapsed <= 0) return;
    if (this.workerClockActive && this.incomeHomes.size) this.settleCottageIncome();
    this.saveElapsed += elapsed;
    if (!this.workers.advance(eligibleMs, now, this.advanceWorkerGrowth)) this.advanceGrowth(elapsed, now);
  }

  private advanceGrowth(elapsed: number, now: number): void {
    const end = this.weatherElapsed + elapsed;
    const rainWater = (elapsedRain(end) - elapsedRain(this.weatherElapsed)) / MINUTE * 0.25;
    // The cycle contains an integral number of 30s pulses, including the extra rainy pulses.
    const start = this.weatherElapsed;
    const wellPulses = Math.floor((end + elapsedRain(end)) / WELL_PULSE_MS)
      - Math.floor((start + elapsedRain(start)) / WELL_PULSE_MS);
    this.weatherElapsed = end % WEATHER_CYCLE;
    this.workers.setSleeping(this.getWeather() === 'night');
    if (this.plots.size > 0) this.dirty = true;
    const freshElapsed = elapsed / this.getFreshMultiplier();
    for (const [key, plot] of this.plots) {
      if (plot.fresh > 0) {
        plot.fresh = Math.max(0, plot.fresh - freshElapsed);
        if (plot.fresh === 0) {
          plot.stageAt = now;
          this.ripeCount--;
        }
        this.dirty = true;
      } else if (plot.water < plot.crop.water) {
        if (plot.passiveWater < plot.crop.water / 4) this.water(key, plot, elapsed / MINUTE, 'idle', now);
        if (rainWater > 0) this.water(key, plot, rainWater, 'weather', now);
      }
    }
    if (wellPulses > 0 && this.buildings.size) this.irrigateWells(wellPulses,
      strongWindWellPulses(end) - strongWindWellPulses(start), now);
  }

  private irrigateWells(pulses: number, strongPulses: number, now: number): void {
    const watered = new Set<string>();
    const mill = BUILDING_LEVELS[this.getBlueprintLevel('windmill')];
    const wind = 1 + (strongPulses * mill.clearWind + (pulses - strongPulses) * mill.wind) / (100 * pulses);
    const water = BUILDING_LEVELS[this.getBlueprintLevel('well')].water;
    for (const [well, type] of this.buildings) {
      if (type !== 'well') continue;
      for (const key of this.getBuildingRange(well, 'well')) {
        const plot = this.plots.get(key);
        if (plot && !watered.has(key) && plot.water < plot.crop.water) {
          this.water(key, plot, water * pulses, 'garden', now, wind);
          watered.add(key);
        }
      }
    }
  }

  private ensurePlot(key: string, now: number): PlotState {
    return this.plots.get(key) ?? this.sow(key, now);
  }

  private sow(key: string, now: number): PlayerPlot {
    const plan = this.getPlan(key);
    const options = this.getPlantableCrops(plan.soil);
    const crop = options.find((entry) => entry.id === plan.crop) ?? options[Math.floor(Math.random() * options.length)];
    const plot: PlayerPlot = {
      batch: ++this.plotBatch,
      plantingId: randomPlantingId(),
      crop, soil: plan.soil, water: 0, fresh: 0, revive: 0, quality: 'normal', passiveWater: 0,
      stageAt: now, sownAt: now, wetAt: -Infinity, pressedAt: -Infinity,
    };
    if (this.plots.has(key)) this.workers.invalidateTarget(key);
    this.plots.set(key, plot);
    this.dirty = true;
    return plot;
  }

  private harvest(key: string, plot: PlotState, now: number, batch = false): HarvestEffect {
    const { crop, soil, quality } = plot;
    const date = new Date();
    const sell = this.autoSell && this.countStock(crop.id) >= this.orderRequirement(crop.id, date);
    const price = sell ? this.unitPrice(crop, quality, this.getMarket(date)) : 0;
    const value = Number.isSafeInteger(this.coins + price) ? price : 0;
    if (value) this.coins += value;
    else this.storePlant(this.inventory, crop.id, quality);
    this.harvests++;
    this.ripeCount--;
    this.collection.set(crop.id, (this.collection.get(crop.id) ?? 0) + 1);
    const seen = this.qualities.get(crop.id) ?? [];
    if (!seen.includes(quality)) this.qualities.set(crop.id, [...seen, quality]);
    if (crop.id === 'pumpkin' && soil === 'fertile') this.fertilePumpkins++;
    const effect = { key, crop, soil, quality, value, at: now, batch };
    this.effects.set(key, effect);
    this.sow(key, now);
    return effect;
  }

  getPlan(key: string): Readonly<PlotPlan> {
    return this.plans.get(key) ?? defaultPlan;
  }

  setPlan(key: string, soil: SoilId, crop: string): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    if (!neighborhood(this.layout, key)) return { ok: false, msg: '请选择当前键盘上的键位' };
    if (this.buildings.has(key)) return { ok: false, msg: '请先拆除该键位的建筑' };
    const error = this.planError(soil, crop);
    if (error) return { ok: false, msg: error };
    this.plans.set(key, { soil, crop });
    this.commit();
    return { ok: true, msg: '下茬规划已应用，从下一次播种开始使用' };
  }

  setPlanForEmptyPeers(key: string, soil: SoilId, crop: string): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    if (this.buildings.has(key)) return { ok: false, msg: '请先拆除该键位的建筑' };
    const error = this.planError(soil, crop);
    if (error) return { ok: false, msg: error };
    const keys = getKeyboardLayout(this.layout).keys;
    if (!keys.some((entry) => entry.id === key)) return { ok: false, msg: '请选择当前键盘上的键位' };
    const group = plotGroup(key);
    const editable = this.emptyPlanPeers(group);
    if (!editable.length) return { ok: false, msg: `${group}没有空地` };
    for (const entry of editable) this.plans.set(entry.id, { soil, crop });
    this.commit();
    return { ok: true, msg: `已为 ${editable.length} 格${group}空地设置下茬` };
  }

  getPlanPeerSummary(key: string) {
    const group = plotGroup(key);
    return { group, count: this.emptyPlanPeers(group).length };
  }

  private emptyPlanPeers(group: string) {
    return getKeyboardLayout(this.layout).keys.filter(({ id }) =>
      plotGroup(id) === group && !this.plots.has(id) && !this.buildings.has(id));
  }

  private planError(soil: SoilId, crop: string): string {
    if (!this.soils.has(soil)) return '请先在商店解锁此土地';
    if (crop && !this.getPlantableCrops(soil).some((entry) => entry.id === crop)) {
      return '请先解锁作物，稀有作物需要星露土';
    }
    return '';
  }

  getPlantableCrops(soil: SoilId): CropDef[] {
    return CROPS.filter((crop) => this.crops.has(crop.id) && (crop.difficulty !== 'rare' || soil === 'star'));
  }

  getPlot(key: string): Readonly<PlotState> | undefined {
    return this.plots.get(key);
  }

  getEffect(key: string): Readonly<HarvestEffect> | undefined {
    return this.effects.get(key);
  }

  getBatch(): Readonly<{ at: number; value: number; count: number; label: string }> | null {
    return this.batch;
  }

  getCoins(): number {
    return this.coins;
  }

  getRipeCount(): number {
    return this.ripeCount;
  }

  getTheme() {
    return THEMES.find((theme) => theme.id === this.theme) ?? THEMES[0];
  }

  getStats() {
    return {
      coins: this.coins, harvests: this.harvests, totalKeystrokes: this.totalKeystrokes,
      plots: this.plots.size, ripe: this.ripeCount, theme: this.getTheme().name,
    };
  }

  getKeyHeat(): Array<{ key: string; count: number }> {
    return [...this.keyPressCounts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  }

  getShopState(date = new Date()) {
    const market = this.getMarket(date);
    return {
      buildings: BUILDINGS.map(b => this.getBlueprintInfo(b.id)),
      crops: CROPS.map((crop) => ({ ...crop, owned: this.crops.has(crop.id), hot: market.includes(crop),
        sale: this.unitPrice(crop, 'normal', market) })),
      soils: SOILS.map((soil) => ({ ...soil, owned: this.soils.has(soil.id) })),
      themes: THEMES.map((theme) => ({ ...theme, owned: this.themes.has(theme.id), active: this.theme === theme.id })),
      items: ITEMS.map((item) => ({ ...item, owned: this.items.has(item.id) })),
    };
  }

  buyBlueprint(id: string): Result {
    const entry = BUILDING_BY_ID.get(id);
    return entry ? this.purchase(entry, this.blueprints) : { ok: false, msg: '未知图纸' };
  }

  getBlueprintLevel(id: BuildingId): BuildingLevel {
    return this.blueprintLevels[id] ?? 1;
  }

  getBlueprintInfo(id: BuildingId) {
    const entry = BUILDING_BY_ID.get(id)!;
    const owned = this.blueprints.has(id);
    const level = this.getBlueprintLevel(id);
    const next = level === 1 ? 2 : level === 2 ? 3 : null;
    const upgrade = owned && next ? {
      level: next, cost: entry.price * (next === 2 ? 2 : 4), effect: buildingEffect(id, next, true),
    } : null;
    return { ...entry, owned, level, description: buildingEffect(id, level), upgrade };
  }

  upgradeBlueprint(id: string, now = performance.now()): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const entry = BUILDING_BY_ID.get(id);
    if (!entry || !this.blueprints.has(entry.id)) return { ok: false, msg: '请先解锁图纸' };
    const { upgrade } = this.getBlueprintInfo(entry.id);
    if (!upgrade) return { ok: false, msg: '图纸已满级' };
    if (this.coins < upgrade.cost) return { ok: false, msg: `还差 ${upgrade.cost - this.coins} 金币` };
    const coins = this.coins - upgrade.cost;
    const blueprintLevels = { ...this.blueprintLevels, [entry.id]: upgrade.level };
    try {
      this.writeSave({ ...this.snapshot(), coins, blueprintLevels });
    } catch {
      return { ok: false, msg: '存档写入失败，升级已取消，未扣金币' };
    }
    this.coins = coins;
    this.blueprintLevels = blueprintLevels;
    this.dirty = false;
    for (const [key, type] of this.buildings) if (type === entry.id) this.buildingPress.set(key, now);
    return { ok: true, msg: `${entry.name}图纸升至 Lv.${upgrade.level} · 花费 ${upgrade.cost} 金 · ${upgrade.effect}` };
  }

  getFreshMultiplier(): number {
    return this.hasCottage() ? 1 + BUILDING_LEVELS[this.getBlueprintLevel('cottage')].fresh / 100 : 1;
  }

  getBuildingRange(key: string, type: BuildingId): readonly string[] {
    const area = neighborhood(this.layout, key);
    if (!area) return [];
    if (type === 'well') return area.well;
    if (type === 'cottage') return getKeyboardLayout(this.layout).keys.filter(k => k.id !== key).map(k => k.id);
    if (type === 'doghouse') {
      const radius = BUILDING_LEVELS[this.getBlueprintLevel(type)].guard;
      return radius === 3 ? area.radius3 : radius === 2.5 ? area.radius25 : area.radius;
    }
    return area.radius;
  }

  getBuilding(key: string) { return this.buildings.get(key); }
  getBuildingPress(key: string) { return this.buildingPress.get(key) ?? -Infinity; }
  nearBuilding(key: string, type: BuildingId): boolean {
    if (!this.buildings.size) return false;
    // A well selects at most eight neighbors. On staggered rows that relation can be asymmetric.
    if (type === 'well') {
      for (const [site, building] of this.buildings) {
        if (building === type && this.getBuildingRange(site, type).includes(key)) return true;
      }
      return false;
    }
    return this.getBuildingRange(key, type).some(k => this.buildings.get(k) === type);
  }
  hasCottage(): boolean {
    for (const [key, type] of this.buildings) if (type === 'cottage' && neighborhood(this.layout, key)) return true;
    return false;
  }

  getCottageIncomeStatus(key?: string) {
    const ledger = this.cottageIncome;
    const wall = this.wallNow();
    const settled = ledger.settledThroughMs;
    const canEstimate = this.canPlay() && this.workerClockActive && validWallTime(wall)
      && settled !== undefined && wall >= settled && wall - settled <= COTTAGE_ECONOMY.maxClockGapMs;
    const due = key === undefined ? this.cottageDueAt : this.incomeHomes.has(key) && settled !== undefined
      ? settled + COTTAGE_ECONOMY.cycleMs - (ledger.houseCarryMs?.[key] ?? 0) : Infinity;
    return { houses: this.incomeHomes.size, ...COTTAGE_ECONOMY,
      nextInMs: canEstimate && Number.isFinite(due) ? Math.max(0, due - wall) : null };
  }

  getBuildingCost(key: string, id: string): number {
    return id === 'cottage' && this.buildings.get(key) !== 'cottage' && this.incomeHomes.size > 0
      ? COTTAGE_ECONOMY.additionalBuildCost : 0;
  }

  private updateCottageDueAt(): void {
    const ledger = this.cottageIncome;
    let mostProgress = 0;
    for (const key of this.incomeHomes) mostProgress = Math.max(mostProgress, ledger.houseCarryMs?.[key] ?? 0);
    this.cottageDueAt = this.incomeHomes.size && ledger.settledThroughMs !== undefined
      ? ledger.settledThroughMs + COTTAGE_ECONOMY.cycleMs - mostProgress : Infinity;
  }

  private settleCottageIncome(force = false, offline = false, wall = this.wallNow()): boolean {
    if (!this.canPlay() || !validWallTime(wall)) return false;
    const ledger = this.cottageIncome;
    const previous = ledger.settledThroughMs ?? wall;
    if (wall < previous || (ledger.settledThroughMs !== undefined && wall === previous)) return false;
    const elapsed = wall - previous;
    if (!force && ledger.settledThroughMs !== undefined && elapsed < COTTAGE_UPDATE_MS && wall < this.cottageDueAt) return false;
    // Always consume the whole wall interval, even when only part of it qualifies for income.
    const limit = offline ? this.offlineIncomeRemaining : COTTAGE_ECONOMY.offlineLimitMs;
    const credit = elapsed > COTTAGE_ECONOMY.maxClockGapMs ? 0 : Math.min(elapsed, limit);
    if (offline) this.offlineIncomeRemaining -= credit;
    const houseCarryMs: Record<string, number> = {};
    let cycles = 0;
    for (const key of this.incomeHomes) {
      const time = (ledger.houseCarryMs?.[key] ?? 0) + credit;
      cycles += Math.floor(time / COTTAGE_ECONOMY.cycleMs);
      const remainder = time % COTTAGE_ECONOMY.cycleMs;
      if (remainder) houseCarryMs[key] = remainder;
    }
    const payable = Math.min(cycles, Number.MAX_SAFE_INTEGER - ledger.earnedCycles,
      Math.floor((Number.MAX_SAFE_INTEGER - this.coins) / COTTAGE_ECONOMY.coinsPerCycle));
    const settled = ledger.earnedCycles + payable;
    this.coins += payable * COTTAGE_ECONOMY.coinsPerCycle;
    this.cottageIncome = { carryMs: 0, earnedCycles: settled, claimedCycles: settled, settledThroughMs: wall, houseCarryMs };
    this.updateCottageDueAt();
    this.dirty = true;
    return true;
  }

  private removeIncomeHome(key: string): void {
    this.incomeHomes.delete(key);
    if (this.cottageIncome.houseCarryMs) delete this.cottageIncome.houseCarryMs[key];
    this.farmers = this.farmers.filter(({ homeKey }) => homeKey !== key);
    this.updateCottageDueAt();
  }

  private rebaseImportedIncome(data: FarmSave): FarmSave {
    const ledger = data.cottageIncome ?? emptyCottageIncome;
    const previous = Math.max(ledger.settledThroughMs ?? 0, this.cottageIncome.settledThroughMs ?? 0);
    if (!previous && !Object.values(data.buildings ?? {}).includes('cottage')) return data;
    const wall = this.wallNow();
    if (!validWallTime(wall)) {
      if (previous) throw new Error('系统时间无效，暂时无法替换已开始结算的农舍账本');
      return data;
    }
    return { ...data, cottageIncome: { ...ledger, carryMs: 0, claimedCycles: ledger.earnedCycles,
      settledThroughMs: Math.max(previous, wall) } };
  }

  placeBuilding(key: string, id: string, now = performance.now()): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    if (!neighborhood(this.layout, key)) return { ok: false, msg: '请选择当前布局中的键位' };
    const entry = BUILDING_BY_ID.get(id);
    if (!entry || !this.blueprints.has(entry.id)) return { ok: false, msg: '请先在商店解锁图纸' };
    const previous = this.buildings.get(key);
    if (previous === entry.id) return { ok: true, msg: '此处已建造' + entry.name + '，无需重复建造' };
    const plot = this.plots.get(key);
    if (plot && plotStage(plot) !== 'ripe' && plot.water > 0) return { ok: false, msg: '此处已有作物，请在收获时建造或选择空地' };
    const addsCottage = entry.id === 'cottage';
    if (addsCottage || previous === 'cottage') {
      const wall = this.wallNow();
      if (!validWallTime(wall) && this.cottageIncome.settledThroughMs !== undefined) return { ok: false, msg: '系统时间无效，暂时无法变更农舍' };
      this.settleCottageIncome(true, !this.workerClockActive, wall);
    }
    const cost = this.getBuildingCost(key, id);
    if (this.coins < cost) return { ok: false, msg: '建造额外农舍还差 ' + (cost - this.coins) + ' 金币' };
    this.coins -= cost;
    if (plot && plotStage(plot) === 'ripe') this.harvest(key, plot, now, true);
    this.plots.delete(key);
    this.effects.delete(key);
    this.topologyVersion++;
    if (previous === 'cottage') this.removeIncomeHome(key);
    this.buildings.set(key, entry.id);
    if (addsCottage) {
      this.incomeHomes.add(key);
      this.updateCottageDueAt();
    }
    this.syncWorkers();
    this.buildingPress.set(key, now);
    this.commit();
    return { ok: true, msg: '已建造' + entry.name + (cost ? `，花费 ${cost} 金币` : '') };
  }

  removeBuilding(key: string): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const previous = this.buildings.get(key);
    if (!previous) return { ok: false, msg: '此处没有建筑' };
    if (previous === 'cottage') {
      const wall = this.wallNow();
      if (!validWallTime(wall) && this.cottageIncome.settledThroughMs !== undefined) return { ok: false, msg: '系统时间无效，暂时无法变更农舍' };
      this.settleCottageIncome(true, !this.workerClockActive, wall);
      this.removeIncomeHome(key);
    }
    this.buildings.delete(key);
    this.topologyVersion++;
    this.syncWorkers();
    this.buildingPress.delete(key);
    this.commit();
    return { ok: true, msg: '已拆除，费用不退还。下次敲键按原计划播种' };
  }

  buyCrop(id: string): Result {
    const crop = CROP_BY_ID.get(id);
    if (!crop) return { ok: false, msg: '未知作物' };
    if (crop.difficulty === 'rare' && !this.soils.has('star')) return { ok: false, msg: '请先购入星露土' };
    return this.purchase(crop, this.crops);
  }

  buySoil(id: string): Result {
    const soil = SOIL_BY_ID.get(id);
    return soil ? this.purchase(soil, this.soils) : { ok: false, msg: '未知土地' };
  }

  buyItem(id: string): Result {
    const item = ITEMS.find((entry) => entry.id === id);
    return item ? this.purchase(item, this.items) : { ok: false, msg: '未知道具' };
  }

  buyTheme(id: string): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const theme = THEMES.find((entry) => entry.id === id);
    if (!theme) return { ok: false, msg: '未知主题' };
    return this.purchase(theme, this.themes, true);
  }

  private purchase<Id extends string>(entry: { id: Id; name: string; price: number; harvests?: number }, owned: Set<Id>, equipTheme = false): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const alreadyOwned = owned.has(entry.id);
    if (alreadyOwned && !equipTheme) return { ok: false, msg: '已经拥有' };
    if (this.harvests < (entry.harvests ?? 0)) return { ok: false, msg: '累计收获需达到 ' + entry.harvests + ' 株' };
    const cost = alreadyOwned ? 0 : entry.price;
    if (this.coins < cost) return { ok: false, msg: '还差 ' + (cost - this.coins) + ' 金币' };
    const previousTheme = this.theme;
    this.coins -= cost;
    owned.add(entry.id);
    if (equipTheme) this.theme = entry.id;
    try {
      // Ownership, payment and immediate theme selection share one checkpoint.
      this.writeSave(this.snapshot());
      this.dirty = false;
    } catch {
      this.theme = previousTheme;
      this.coins += cost;
      if (!alreadyOwned) owned.delete(entry.id);
      return { ok: false, msg: '存档写入失败，购买或切换已取消，未扣金币' };
    }
    const action = equipTheme ? '已使用' + entry.name + '主题' : '已解锁' + entry.name;
    return { ok: true, msg: action + (cost ? ` · 花费 ${cost} 金` : '') };
  }

  getAlbum() {
    return CROPS.map((crop) => ({
      crop, count: this.collection.get(crop.id) ?? 0, qualities: this.qualities.get(crop.id) ?? [],
    }));
  }

  getDecorations(): Array<{ id: string; name: string }> {
    const decorations = this.getAlbum()
      .filter((entry) => entry.count >= 10)
      .map(({ crop }) => ({ id: crop.id, name: crop.name + '摆件' }));
    if (this.moonDay) decorations.push({ id: 'moon', name: '月光贴纸' });
    if (this.letter === 'opened') decorations.push({ id: 'postmark', name: '猫爪邮戳' });
    if (this.bouquets > 0 || this.decoration === BOUQUET.id) decorations.push(BOUQUET);
    return decorations;
  }

  getDecoration(): string {
    return this.decoration;
  }

  setDecoration(id: string): void {
    if (!this.canPlay()) return;
    if (id === this.decoration) return;
    if (id && !this.getDecorations().some((entry) => entry.id === id)) return;
    if (this.decoration === BOUQUET.id) this.bouquets++;
    if (id === BOUQUET.id) this.bouquets--;
    this.decoration = id;
    this.commit();
  }

  getMarket(date = new Date()): [CropDef, CropDef] {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / (24 * 60 * MINUTE);
    const seed = Math.imul(day ^ (day >>> 16), 0x45d9f3b) >>> 0;
    const first = seed % CROPS.length;
    const second = (first + 1 + ((seed >>> 8) % (CROPS.length - 1))) % CROPS.length;
    return [CROPS[first], CROPS[second]];
  }

  private unitPrice(crop: CropDef, quality: HarvestQuality, market: readonly CropDef[], tier: WarehouseTier = 1): number {
    const bonus = market.includes(crop) ? MARKET_MULTIPLIER : 1;
    return Math.round(crop.baseValue * QUALITY_INFO[quality].multiplier * WAREHOUSE_TIERS[tier].multiplier
      * bonus * (this.items.has('golden') ? 1.3 : 1));
  }

  getInventory(date = new Date()) {
    const market = this.getMarket(date);
    const entries = CROPS.flatMap((crop) => WAREHOUSE_LEVELS.flatMap((tier) => HARVEST_QUALITIES.flatMap((quality) => {
      const count = this.shelfCount(crop.id, quality, tier);
      return count > 0 ? [{ crop, quality, tier, count, unitPrice: this.unitPrice(crop, quality, market, tier) }] : [];
    })));
    return { entries, market, bouquets: this.bouquets, autoSell: this.autoSell };
  }

  getMergeRecord(cropId: string, quality: HarvestQuality): number {
    return this.mergeRecords.get(mergeRecordKey(cropId, quality)) ?? 0;
  }

  getWarehouseItems(): readonly WarehouseItem[] {
    return this.warehouseItems;
  }

  getWarehouseReset(): number {
    return this.warehouseReset;
  }

  getWarehousePrice(item: Pick<WarehouseItem, 'cropId' | 'quality' | 'tier'>, date = new Date()): number {
    const crop = CROP_BY_ID.get(item.cropId);
    return crop ? this.unitPrice(crop, item.quality, this.getMarket(date), item.tier) : 0;
  }

  dropWarehouseStock(cropId: string, quality: HarvestQuality, tier: WarehouseTier, quantity: number): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const crop = CROP_BY_ID.get(cropId);
    if (!crop || !qualityIds.has(quality) || !Number.isInteger(tier) || tier < 1 || tier > MAX_WAREHOUSE_TIER) {
      return { ok: false, msg: '请选择货架上的作物' };
    }
    const available = this.shelfCount(cropId, quality, tier);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > available) {
      return { ok: false, msg: '投放数量须为正整数，且不能超过货架库存' };
    }
    const count = Math.min(quantity, WAREHOUSE_CAPACITY - this.warehouseItems.length);
    if (!count) return { ok: false, msg: '木箱已满，作物留在货架' };
    const occupied = new Set(this.warehouseItems.map(({ id }) => id));
    const columns = Math.min(count, 8);
    const items = [...this.warehouseItems];
    for (let i = 0; i < count; i++) {
      let id: string;
      do { id = 'crate-' + (++this.warehouseSerial); } while (occupied.has(id));
      occupied.add(id);
      items.push({
        id, cropId, tier, quality,
        x: 0.5 + (i % columns - (columns - 1) / 2) * 0.042,
        y: 0.1,
      });
    }
    const inventory = new Map(this.inventory);
    const mergedInventory = new Map(this.mergedInventory);
    this.takeShelf(cropId, quality, tier, count, inventory, mergedInventory);
    if (!this.commitWarehouse(items, { inventory, mergedInventory })) return { ok: false, msg: '存档写入失败，作物仍在货架' };
    return { ok: true, msg: `已投放 ${count} 份${crop.name}` + (count < quantity ? `，其余 ${quantity - count} 份留在货架` : '') };
  }

  mergeWarehouseItems(firstId: string, secondId: string, x: number, y: number): WarehouseItem | undefined {
    if (firstId === secondId || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const a = this.warehouseItems.find(({ id }) => id === firstId);
    const b = this.warehouseItems.find(({ id }) => id === secondId);
    if (!a || !b || a.cropId !== b.cropId || a.tier !== b.tier || a.quality !== b.quality || a.tier >= MAX_WAREHOUSE_TIER) return;
    const item = { ...a, tier: (a.tier + 1) as MergedTier, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    const next = this.warehouseItems.filter(({ id }) => id !== secondId).map((entry) => entry.id === firstId ? item : entry);
    const key = mergeRecordKey(item.cropId, item.quality);
    const mergeRecords = new Map(this.mergeRecords);
    if (item.tier > (mergeRecords.get(key) ?? 0) && item.tier >= 3) mergeRecords.set(key, item.tier);
    if (this.commitWarehouse(next, { mergeRecords })) return item;
  }

  moveWarehouseItems(positions: readonly WarehousePosition[]): void {
    if (!this.canPlay()) return;
    const byId = new Map(positions.map((point) => [point.id, point]));
    let changed = false;
    const next = this.warehouseItems.map((item) => {
      const point = byId.get(item.id);
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return item;
      const x = Math.max(0, Math.min(1, point.x));
      const y = Math.max(0, Math.min(1, point.y));
      if (Math.abs(x - item.x) + Math.abs(y - item.y) < 0.0001) return item;
      changed = true;
      return { ...item, x, y };
    });
    if (changed) {
      this.warehouseItems = next;
      this.warehousePositionsDirty = true;
      this.dirty = true;
    }
  }

  collectWarehouseItems(): Result {
    if (!this.warehouseItems.length) return { ok: false, msg: '木箱为空' };
    const count = this.warehouseItems.length;
    const inventory = new Map(this.inventory);
    const mergedInventory = new Map(this.mergedInventory);
    for (const item of this.warehouseItems) {
      const { cropId, quality, tier } = item;
      if (tier === 1) {
        if ((inventory.get(cropId)?.[quality] ?? 0) >= Number.MAX_SAFE_INTEGER) return { ok: false, msg: '货架数量已达上限' };
        this.storePlant(inventory, cropId, quality);
      } else {
        const key = stockKey(cropId, quality, tier);
        const quantity = (mergedInventory.get(key)?.count ?? 0) + 1;
        if (!Number.isSafeInteger(quantity)) return { ok: false, msg: '货架数量已达上限' };
        mergedInventory.set(key, { cropId, quality, tier, count: quantity });
      }
    }
    if (!this.commitWarehouse([], { inventory, mergedInventory })) return { ok: false, msg: '存档写入失败，作物仍在木箱' };
    return { ok: true, msg: `已收起 ${count} 份作物，等级和品质已保留` };
  }

  sellWarehouseItems(minTier: 1 | 2, date = new Date()): Result {
    const sold = this.warehouseItems.filter((item) => item.tier >= minTier);
    if (!sold.length) return { ok: false, msg: minTier === 2 ? '木箱内没有 Lv.2 及以上作物' : '木箱为空' };
    const market = this.getMarket(date);
    const value = sold.reduce((sum, item) => sum + this.unitPrice(CROP_BY_ID.get(item.cropId)!, item.quality, market, item.tier), 0);
    return this.finishSale(this.warehouseItems.filter((item) => item.tier < minTier), value, `卖出木箱内 ${sold.length} 份作物`);
  }

  private commitWarehouse(items: WarehouseItem[], changes: {
    inventory?: Map<string, Stock>;
    mergedInventory?: Map<string, MergedStock>;
    mergeRecords?: Map<string, number>;
    coins?: number;
    bouquets?: number;
    orders?: Order[];
  } = {}): boolean {
    if (!this.canPlay()) return false;
    const { inventory = this.inventory, mergedInventory = this.mergedInventory, mergeRecords = this.mergeRecords,
      coins = this.coins, bouquets = this.bouquets, orders = this.orders } = changes;
    const save = {
      ...this.snapshot(), coins, bouquets, orders,
      inventory: Object.fromEntries(inventory), warehouseItems: items, mergedInventory: [...mergedInventory.values()],
      mergeRecords: mergeRecords.size ? Object.fromEntries(mergeRecords) : undefined,
    };
    try {
      // A transfer or merge changes the shelf and the crate in a single save write.
      this.writeSave(save);
    } catch {
      return false;
    }
    this.inventory = inventory;
    this.warehouseItems = items;
    this.mergedInventory = mergedInventory;
    this.mergeRecords = mergeRecords;
    this.coins = coins;
    this.bouquets = bouquets;
    this.orders = orders;
    this.dirty = false;
    return true;
  }

  private finishSale(items: WarehouseItem[], value: number, action: string, changes?: Parameters<FarmGame['commitWarehouse']>[1]): Result {
    const coins = this.coins + value;
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(coins)) return { ok: false, msg: '金币超过存档范围' };
    if (!this.commitWarehouse(items, { ...changes, coins })) return { ok: false, msg: '存档写入失败，作物未卖出' };
    return { ok: true, msg: `${action}，获得 ${value} 金币` };
  }

  createSocialSnapshot(playerId: string): MyFarmSnapshot {
    const visible = new Set(getKeyboardLayout(this.layout).keys.map(({ id }) => id));
    return {
      themeId: this.getTheme().id,
      layoutId: this.layout,
      buildings: Object.fromEntries([...this.buildings].filter(([key]) => visible.has(key))),
      rewardCursor: this.socialRewardCursors.get(playerId) ?? 0,
      plots: [...this.plots].filter(([key]) => visible.has(key)).map(([key, plot]) => ({
        key, cropId: plot.crop.id, soil: plot.soil, stage: plotStage(plot),
        growth: plot.water / plot.crop.water, quality: plot.quality, plantingId: plot.plantingId,
        guarded: this.nearBuilding(key, 'doghouse'),
      })),
    };
  }

  applySocialRewards(playerId: string, rewards: readonly SocialReward[]): void {
    if (!rewards.length) return;
    if (!this.canPlay()) throw new Error(this.getStorageIssue());
    if (!socialPlayerId.test(playerId)) throw new Error('好友奖励的玩家标识无效');
    const previous = this.socialRewardCursors.get(playerId) ?? 0;
    let cursor = previous;
    let coins = this.coins;
    const inventory = new Map(this.inventory);
    const oldPlots = this.plots;
    const oldRipe = this.ripeCount;
    const oldGiant = this.giantTriggered;
    const oldDirty = this.dirty;
    this.plots = new Map([...oldPlots].map(([key, plot]) => [key, { ...plot }]));
    try {
      for (const reward of rewards) {
        if (!Number.isSafeInteger(reward.sequence) || reward.sequence < 1) throw new Error('好友奖励序号无效');
        if (reward.sequence <= cursor) continue;
        if (reward.sequence !== cursor + 1) throw new Error('好友奖励序号不连续');
        if (reward.type === 'crop' && CROP_BY_ID.has(reward.cropId) && qualityIds.has(reward.quality)) {
          if ((inventory.get(reward.cropId)?.[reward.quality] ?? 0) > Number.MAX_SAFE_INTEGER - 2) {
            throw new Error('作物库存超过存档范围');
          }
          this.storePlant(inventory, reward.cropId, reward.quality, 2);
        } else if (reward.type === 'coins' && Number.isSafeInteger(reward.amount) && reward.amount > 0) {
          coins += reward.amount;
          if (!Number.isSafeInteger(coins)) throw new Error('金币超过存档范围');
        } else if (reward.type === 'water' && saveKeys.has(reward.key)
          && /^[a-f0-9-]{36}$/.test(reward.plantingId) && reward.amount === 20) {
          const plot = this.plots.get(reward.key);
          if (plot?.plantingId === reward.plantingId) {
            this.water(reward.key, plot, plot.crop.water * reward.amount / 100, 'click', performance.now());
          }
        } else {
          throw new Error('好友奖励无效');
        }
        cursor = reward.sequence;
      }
      if (cursor === previous) {
        this.plots = oldPlots;
        return;
      }
      const cursors = new Map(this.socialRewardCursors).set(playerId, cursor);
      const save = { ...this.snapshot(), coins, inventory: Object.fromEntries(inventory), socialRewardCursors: Object.fromEntries(cursors) };
      // Keep the receipt, crop loot and watering in one save write.
      this.writeSave(save);
      this.inventory = inventory;
      this.coins = coins;
      this.socialRewardCursors = cursors;
      this.dirty = false;
    } catch (error) {
      this.plots = oldPlots;
      this.ripeCount = oldRipe;
      this.giantTriggered = oldGiant;
      this.dirty = oldDirty;
      throw error;
    }
  }

  private storePlant(inventory: Map<string, Stock>, cropId: string, quality: HarvestQuality, quantity = 1): void {
    const stock = inventory.get(cropId);
    inventory.set(cropId, { ...stock, [quality]: (stock?.[quality] ?? 0) + quantity });
  }

  setAutoSell(enabled: boolean): void {
    if (!this.canPlay()) return;
    this.autoSell = enabled;
    this.commit();
  }

  countStock(id: string): number {
    const stock = this.inventory.get(id);
    return HARVEST_QUALITIES.reduce((total, quality) => total + (stock?.[quality] ?? 0), 0);
  }

  private shelfCount(id: string, quality: HarvestQuality, tier: WarehouseTier): number {
    return tier === 1 ? this.inventory.get(id)?.[quality] ?? 0 : this.mergedInventory.get(stockKey(id, quality, tier))?.count ?? 0;
  }

  private takeStock(id: string, quantity: number, quality: HarvestQuality | undefined, inventory: Map<string, Stock>, market?: readonly CropDef[]) {
    const stock = { ...inventory.get(id) };
    let value = 0;
    for (const kind of quality ? [quality] : HARVEST_QUALITIES) {
      const available = stock[kind] ?? 0;
      const take = Math.min(quantity, available);
      if (take > 0) {
        if (market) value += take * this.unitPrice(CROP_BY_ID.get(id)!, kind, market);
        if (take === available) delete stock[kind];
        else stock[kind] = available - take;
        quantity -= take;
      }
    }
    if (Object.keys(stock).length === 0) inventory.delete(id);
    else inventory.set(id, stock);
    return value;
  }

  // Price and consume exactly the same Lv.1 units, without changing live stock until saved.
  private prepareRecipe(recipe: readonly (readonly [string, number])[], date: Date) {
    const inventory = new Map(this.inventory);
    const market = this.getMarket(date);
    let value = 0;
    for (const [id, count] of recipe) {
      if (count > this.countStock(id)) return null;
      if (count) value += this.takeStock(id, count, undefined, inventory, market);
    }
    return { inventory, value };
  }

  getBouquetMaterialValue(date = new Date()) {
    return this.prepareRecipe(BOUQUET.recipe, date)?.value ?? null;
  }

  private takeShelf(id: string, quality: HarvestQuality, tier: WarehouseTier, quantity: number,
    inventory: Map<string, Stock>, mergedInventory: Map<string, MergedStock>): void {
    if (tier === 1) {
      this.takeStock(id, quantity, quality, inventory);
      return;
    }
    const key = stockKey(id, quality, tier);
    const stock = mergedInventory.get(key)!;
    if (stock.count === quantity) mergedInventory.delete(key);
    else mergedInventory.set(key, { ...stock, count: stock.count - quantity });
  }

  sellStock(id: string, quality: HarvestQuality, quantity: number, date = new Date(), tier: WarehouseTier = 1): Result {
    const crop = CROP_BY_ID.get(id);
    if (!crop || !qualityIds.has(quality) || !Number.isInteger(tier) || tier < 1 || tier > MAX_WAREHOUSE_TIER) {
      return { ok: false, msg: '该库存品种、品质或等级无效' };
    }
    const available = this.shelfCount(id, quality, tier);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > available) {
      return { ok: false, msg: '请输入有效数量，且不能超过当前库存' };
    }
    const value = this.unitPrice(crop, quality, this.getMarket(date), tier) * quantity;
    const inventory = new Map(this.inventory);
    const mergedInventory = new Map(this.mergedInventory);
    this.takeShelf(id, quality, tier, quantity, inventory, mergedInventory);
    return this.finishSale(this.warehouseItems, value, `卖出 ${quantity} 份${crop.name}`, { inventory, mergedInventory });
  }

  sellBouquets(quantity: number): Result {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > this.bouquets) {
      return { ok: false, msg: '请输入有效数量，且不能超过花束库存' };
    }
    const value = BOUQUET.price * quantity;
    return this.finishSale(this.warehouseItems, value, `卖出 ${quantity} 束精美花束`, { bouquets: this.bouquets - quantity });
  }

  sellAllStock(date = new Date()): Result {
    const { entries, bouquets } = this.getInventory(date);
    if (entries.length === 0 && bouquets === 0) return { ok: false, msg: '仓库没有可卖出的物品' };
    const value = entries.reduce((total, entry) => total + entry.unitPrice * entry.count, bouquets * BOUQUET.price);
    return this.finishSale(this.warehouseItems, value, '已卖出货架物品', {
      inventory: new Map(), mergedInventory: new Map(), bouquets: 0,
    });
  }

  craftBouquet(): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const prepared = this.prepareRecipe(BOUQUET.recipe, new Date());
    if (!prepared) return { ok: false, msg: '花朵库存不足，无法合成精美花束' };
    if (!Number.isSafeInteger(this.bouquets + 1)) return { ok: false, msg: '花束数量超过存档范围' };
    if (!this.commitWarehouse(this.warehouseItems, { inventory: prepared.inventory, bouquets: this.bouquets + 1 })) {
      return { ok: false, msg: '存档写入失败，花朵未扣除' };
    }
    return { ok: true, msg: '合成了 1 束精美花束，已放入仓库' };
  }

  // Only automatic sales reserve stock. Manual sales and crafting stay under the player's control.
  private orderRequirement(id: string, date: Date): number {
    if (!this.week || this.week !== weekKey(date)) return 0;
    let needed = 0;
    for (const order of this.orders) {
      if (!order.accepted || order.complete) continue;
      const index = order.crops.indexOf(id);
      if (index !== -1) needed += 3 - order.progress[index];
    }
    return needed;
  }

  getOrders(date = new Date()): readonly Readonly<Order>[] {
    if (!this.canPlay()) return this.orders;
    const week = weekKey(date);
    if (week !== this.week) {
      this.orders = [...this.previewOrders(date)];
      this.week = week;
      this.dirty = true;
    }
    return this.orders;
  }

  previewOrders(date = new Date()): readonly Readonly<Order>[] {
    if (!this.canPlay() || weekKey(date) === this.week) return this.orders;
    const pool = CROPS.filter((crop) => this.crops.has(crop.id));
    const offset = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7) / (7 * 86_400_000));
    const selected = Array.from({ length: 3 }, (_, i) => pool[(offset + i) % pool.length].id);
    return selected.map((id, i) => ({
      crops: [id, selected[(i + 1) % 3]], progress: [0, 0], accepted: false, complete: false,
    }));
  }

  acceptOrder(index: number): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    this.getOrders();
    const order = this.orders[index];
    if (!order || order.accepted) return { ok: false, msg: '该订单无法接取' };
    order.accepted = true;
    this.commit();
    return { ok: true, msg: this.autoSell ? '已接单，自动卖出会先留足订单所需作物' : '已接单，备齐库存后可一键交付' };
  }

  private prepareOrder(order: Readonly<Order>, date: Date) {
    if (order.complete) return null;
    return this.prepareRecipe(order.crops.map((id, i) => [id, 3 - order.progress[i]] as const), date);
  }

  getOrderReward(order: Readonly<Order>, date = new Date()) {
    const prepared = this.prepareOrder(order, date);
    return prepared ? prepared.value + ORDER_TIP : null;
  }

  deliverOrder(index: number): Result {
    if (!this.canPlay()) return { ok: false, msg: this.getStorageIssue() };
    const date = new Date();
    this.getOrders(date);
    const order = this.orders[index];
    if (!order?.accepted || order.complete) return { ok: false, msg: '该订单无法交付' };
    const prepared = this.prepareOrder(order, date);
    if (!prepared) return { ok: false, msg: '还没备齐订单所需植物' };
    const reward = prepared.value + ORDER_TIP;
    const coins = this.coins + reward;
    if (!Number.isSafeInteger(coins)) return { ok: false, msg: '金币超过存档范围' };
    const orders = [...this.orders];
    orders[index] = { ...order, progress: [3, 3], complete: true };
    if (!this.commitWarehouse(this.warehouseItems, { inventory: prepared.inventory, coins, orders })) {
      return { ok: false, msg: '存档写入失败，订单未交付' };
    }
    return { ok: true, msg: `订单已交付，货款 ${prepared.value} 金 ＋ 小费 ${ORDER_TIP} 金，共 ${reward} 金` };
  }

  getVisitors() {
    return { butterfly: this.butterfly, squirrel: this.squirrel, moon: this.moon };
  }

  private updateVisitors(now: number): void {
    if (this.ripeCount < 2) return;
    const cottage = this.hasCottage();
    const sinceButterfly = now - (this.butterfly?.at ?? -Infinity);
    const hasHive = sinceButterfly >= 65_000 * (cottage ? 0.9 : 1)
      && [...this.buildings.values()].includes('beehive');
    const pollinated = hasHive && [...this.plots].find(([k,p]) => p.fresh > 0 && p.crop.category === 'flower' && this.nearBuilding(k,'beehive'));
    const canButterfly = this.ripeCount >= (pollinated ? 2 : 3)
      && sinceButterfly >= (pollinated ? 65_000 : 90_000) * (cottage ? 0.9 : 1);
    const canSquirrel = this.ripeCount >= 2 && this.soils.has('moss') && now - (this.squirrel?.at ?? -Infinity) >= (cottage ? 270_000 : 300_000);
    const date = new Date();
    const canMoon = this.ripeCount >= 2 && date.getHours() >= 20 && this.moonDay !== dateKey(date);
    if (!canButterfly && !canSquirrel && !canMoon) return;
    const ripe = [...this.plots].filter(([, plot]) => plotStage(plot) === 'ripe');
    if (canButterfly) {
      const target = pollinated || ripe.find(([, plot]) => plot.crop.id === 'sunflower') || ripe[0];
      this.butterfly = { at: now, key: target[0] };
    }
    if (canSquirrel && [...this.plots.values()].some((plot) => plot.soil === 'moss')) {
      const corn = ripe.filter(([, plot]) => plot.crop.id === 'corn');
      if (corn.length >= 2) this.squirrel = { at: now, key: corn[0][0] };
    }
    if (canMoon) {
      const bells = ripe.filter(([, plot]) => plot.crop.id === 'moonbell');
      if (bells.length >= 2) {
        this.moonDay = dateKey(date);
        this.moon = { at: now, keys: bells.slice(0, 2).map(([key]) => key) };
        this.commit();
      }
    }
  }

  getLetterState() {
    return { available: this.harvests >= (this.hasCottage() ? 45 : 50), state: this.letter, at: this.letterAt };
  }

  tapPaw(now = performance.now()): boolean {
    if (!this.canPlay()) return false;
    if (this.harvests < (this.hasCottage() ? 45 : 50) || this.letter) return false;
    this.pawClicks = this.pawClicks.filter((time) => now - time <= 4000);
    this.pawClicks.push(now);
    if (this.pawClicks.length < 3) return false;
    this.letter = 'ready';
    this.letterAt = now;
    this.commit();
    return true;
  }

  openLetter(now = performance.now()): boolean {
    if (!this.canPlay()) return false;
    if (this.letter !== 'ready') return false;
    this.letter = 'opened';
    this.letterAt = now;
    this.coins += 30;
    this.commit();
    return true;
  }

  private commit(): void {
    this.dirty = true;
    this.save();
  }

  exportSave(): string {
    return JSON.stringify(this.snapshot(), null, 2);
  }

  importSave(json: string): Result {
    if (!this.releaseWriter || this.savedBytes === undefined) return { ok: false, msg: this.getStorageIssue() };
    let data: FarmSave;
    try {
      data = this.rebaseImportedIncome(migrateSave(parseFarmSave(json)));
      // Validate the migrated schema before treating an invalid import as a storage failure.
      parseFarmSave(JSON.stringify(data));
    } catch (error) {
      return { ok: false, msg: error instanceof Error ? error.message : '无法读取农场存档' };
    }
    try {
      this.writeSave(data);
    } catch {
      return { ok: false, msg: '无法写入存档，当前农场进度未更改' };
    }
    this.applySave(data);
    this.loadError = '';
    this.recoveryBytes = null;
    return { ok: true, msg: '已导入农场存档' };
  }

  private snapshot(): FarmSave {
    return {
      blueprintLevels: Object.keys(this.blueprintLevels).length ? this.blueprintLevels : undefined,
      v: 6, blueprints: [...this.blueprints], buildings: Object.fromEntries(this.buildings), coins: this.coins, harvests: this.harvests, totalKeystrokes: this.totalKeystrokes,
      plots: Object.fromEntries([...this.plots].map(([key, plot]) => [key, {
        c: plot.crop.id, g: plot.water / plot.crop.water, pid: plot.plantingId, soil: plot.soil, passive: plot.passiveWater,
        fresh: plot.fresh, revive: plot.revive, quality: plot.quality,
      }])),
      keyPressCounts: Object.fromEntries(this.keyPressCounts), theme: this.theme,
      ownedThemes: [...this.themes], ownedItems: [...this.items], ownedCrops: [...this.crops],
      ownedSoils: [...this.soils], plans: Object.fromEntries(this.plans), collection: Object.fromEntries(this.collection),
      decoration: this.decoration, fertilePumpkins: this.fertilePumpkins, giantTriggered: this.giantTriggered,
      moonDay: this.moonDay, letter: this.letter || undefined, week: this.week, orders: this.orders,
      inventory: Object.fromEntries(this.inventory), qualities: Object.fromEntries(this.qualities),
      autoSell: this.autoSell, bouquets: this.bouquets, weatherElapsed: this.weatherElapsed,
      socialRewardCursors: this.socialRewardCursors.size ? Object.fromEntries(this.socialRewardCursors) : undefined,
      warehouseItems: this.warehouseItems, mergedInventory: [...this.mergedInventory.values()],
      mergeRecords: this.mergeRecords.size ? Object.fromEntries(this.mergeRecords) : undefined,
      gardenTreeDay: this.gardenTreeDay || undefined,
      farmers: this.farmers, cottageIncome: this.cottageIncome,
    };
  }

  save(): void {
    if (this.dirty && this.releaseWriter && !this.loadError) this.persistProgress();
  }

  saveWarehousePositions(): void {
    if (this.warehousePositionsDirty) this.save();
  }

  private persistProgress(): void {
    try {
      this.writeSave(this.snapshot());
      this.dirty = false;
    } catch {
      // Keep the pending changes in memory and surface the failure in the farm panel.
    }
  }

  private writeSave(data: FarmSave, verify = false): void {
    try {
      if (!this.releaseWriter || this.savedBytes === undefined) throw new Error('无法确认当前存档，需重新打开农场');
      const candidate = JSON.stringify(data);
      parseFarmSave(candidate);
      // Web Locks serializes our writers. Check for changes from outside that protocol as well.
      if (localStorage.getItem(SAVE_KEY) !== this.savedBytes) {
        this.savedBytes = undefined;
        throw new Error('存档已被其他来源更改，需重新打开农场');
      }
      localStorage.setItem(SAVE_KEY, candidate);
      if (verify) {
        this.savedBytes = undefined;
        if (localStorage.getItem(SAVE_KEY) !== candidate) throw new Error('迁移存档回读校验失败');
      }
      this.savedBytes = candidate;
      this.warehousePositionsDirty = false;
      this.writeError = '';
    } catch (error) {
      this.writeError = '存档写入失败：' + (error instanceof Error ? error.message : '存储不可用');
      this.workerClockReady = false;
      throw new Error(this.writeError, { cause: error });
    }
  }

  private load(migrate: boolean): void {
    this.savedBytes = undefined;
    this.recoveryBytes = null;
    this.loadError = '';
    this.writeError = '';
    try {
      const current = localStorage.getItem(SAVE_KEY);
      // Do not permit import over a failed read of either key.
      const source = current === null ? localStorage.getItem(LEGACY_SAVE_KEY) : current;
      this.savedBytes = current;
      if (source === null) {
        this.applySave({ v: 6, coins: 0, harvests: 0, totalKeystrokes: 0, plots: {}, keyPressCounts: {} });
        return;
      }
      this.recoveryBytes = source;
      const data = parseFarmSave(source);
      const fromLegacyKey = current === null;
      if (fromLegacyKey ? data.v === 6 : data.v !== 6) throw new Error('存档版本与存储位置不符');
      const candidate = fromLegacyKey && !migrate ? migrateToV5(data) : fromLegacyKey
        ? this.rebaseImportedIncome(migrateSave(data)) : data;
      if (fromLegacyKey && migrate) this.writeSave(candidate, true);
      this.applySave(candidate);
      this.recoveryBytes = null;
      if (migrate && this.incomeHomes.size && this.settleCottageIncome(true, true)) this.save();
    } catch (error) {
      this.loadError = '农场存档以只读模式打开：' + (error instanceof Error ? error.message : '存储不可用');
    }
  }

  private applySave(data: FarmSave): void {
    this.workers.reset();
    this.topologyVersion++;
    this.blueprints = new Set(data.blueprints);
    this.blueprintLevels = data.blueprintLevels ?? {};
    this.buildings = new Map(Object.entries(data.buildings ?? {}));
    this.farmers = data.farmers ?? [];
    this.cottageIncome = data.cottageIncome ?? { ...emptyCottageIncome };
    this.incomeHomes.clear();
    for (const [key, type] of this.buildings) if (type === 'cottage') this.incomeHomes.add(key);
    this.offlineIncomeRemaining = COTTAGE_ECONOMY.offlineLimitMs;
    this.updateCottageDueAt();
    this.buildingPress.clear();
    this.coins = data.coins;
    this.harvests = data.harvests;
    this.totalKeystrokes = data.totalKeystrokes;
    this.theme = data.theme ?? 'basic';
    this.themes = new Set(['basic', this.theme, ...(data.ownedThemes ?? [])]);
    this.items = new Set(data.ownedItems);
    this.crops = new Set([...starterCrops, ...(data.ownedCrops ?? [])]);
    this.soils = new Set(['basic', ...(data.ownedSoils ?? [])]);

    this.plots.clear();
    this.ripeCount = 0;
    for (const [key, saved] of Object.entries(data.plots)) {
      const crop = CROP_BY_ID.get(saved.c)!;
      const soil = saved.soil ?? 'basic';
      const fresh = saved.g === 1 ? saved.fresh ?? freshDuration(crop, soil) : 0;
      this.plots.set(key, {
        batch: ++this.plotBatch,
        plantingId: saved.pid ?? legacyPlantingId(key, saved),
        crop, soil, water: saved.g * crop.water, fresh, passiveWater: saved.passive ?? 0,
        revive: saved.revive ?? 0, quality: saved.quality ?? 'normal',
        stageAt: -Infinity, wetAt: -Infinity, pressedAt: -Infinity, sownAt: -Infinity,
      });
      if (fresh > 0) this.ripeCount++;
    }
    this.keyPressCounts = new Map(Object.entries(data.keyPressCounts));
    this.collection = new Map(Object.entries(data.collection ?? {}));
    this.inventory = new Map(Object.entries(data.inventory ?? {}));
    this.warehouseItems = (data.warehouseItems ?? []).map((item) => ({ ...item, quality: item.quality ?? 'normal' }));
    this.warehousePositionsDirty = false;
    this.mergedInventory = new Map((data.mergedInventory ?? []).map((stock) => [stockKey(stock.cropId, stock.quality, stock.tier), stock]));
    this.mergeRecords = new Map(Object.entries(data.mergeRecords ?? {}));
    // Older saves have no record field. Existing high-level crops still count toward the gallery.
    for (const item of [...this.warehouseItems, ...this.mergedInventory.values()]) {
      if (item.tier < 3) continue;
      const key = mergeRecordKey(item.cropId, item.quality);
      this.mergeRecords.set(key, Math.max(this.mergeRecords.get(key) ?? 0, item.tier));
    }
    this.warehouseReset++;
    this.qualities = new Map(Object.entries(data.qualities ?? {}));
    this.socialRewardCursors = new Map(Object.entries(data.socialRewardCursors ?? {}));
    this.autoSell = data.autoSell ?? false;
    this.bouquets = data.bouquets ?? 0;
    this.weatherElapsed = (data.weatherElapsed ?? 0) % WEATHER_CYCLE;
    this.gardenTreeDay = data.gardenTreeDay ?? '';
    this.gardenWaterAt = -Infinity;
    this.plans = new Map(Object.entries(data.plans ?? {}));
    this.fertilePumpkins = data.fertilePumpkins ?? 0;
    this.giantTriggered = data.giantTriggered ?? false;
    this.moonDay = data.moonDay ?? '';
    this.letter = data.letter ?? '';
    this.decoration = data.decoration ?? '';
    this.week = data.week ?? '';
    this.orders = data.orders ?? [];

    this.effects.clear();
    this.lastClick.clear();
    this.pawClicks = [];
    this.butterfly = null;
    this.squirrel = null;
    this.moon = null;
    this.batch = null;
    this.letterAt = -Infinity;
    this.lastTick = null;
    this.saveElapsed = 0;
    this.dirty = false;
    this.syncWorkers();
  }
}
