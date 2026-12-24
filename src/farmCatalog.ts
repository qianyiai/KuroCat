export const DIFFICULTIES = {
  easy: { name: '简单', fresh: 30, revive: 1 },
  medium: { name: '中等', fresh: 20, revive: 1 },
  hard: { name: '困难', fresh: 12, revive: 2 },
  rare: { name: '稀有', fresh: 8, revive: 2 },
} as const;

export type Difficulty = keyof typeof DIFFICULTIES;

export const FARMER_RULES = {
  maxGapMs: 5_000, stepMs: 100, moveKeysPerSecond: 2,
  workMs: 2_000, restMs: 60_000, retryMs: 3_000, pathProbes: 8,
  minimumGrowth: .2, water: 1, bonusChance: .1, bonusWater: .25,
} as const;

export const COTTAGE_ECONOMY = {
  cycleMs: 10 * 60_000,
  coinsPerCycle: 2,
  offlineLimitMs: 60 * 60_000,
  maxClockGapMs: 30 * 24 * 60 * 60_000,
  additionalBuildCost: 160,
} as const;
export const COTTAGE_FRESH_MULTIPLIER = 1.25;

export const PLANT_FILTERS = { all: '全部', crop: '蔬菜水果', flower: '花园花卉' } as const;
export type PlantFilter = keyof typeof PLANT_FILTERS;
export type PlantCategory = Exclude<PlantFilter, 'all'>;

export const HARVEST_QUALITIES = ['normal', 'giant', 'shiny'] as const;
export type HarvestQuality = typeof HARVEST_QUALITIES[number];
export const QUALITY_INFO = {
  normal: { name: '普通', variant: '普通', multiplier: 1 },
  giant: { name: '巨型', variant: '大丰收', multiplier: 2 },
  shiny: { name: '异色', variant: '闪光异色', multiplier: 2.5 },
} as const;

export const WAREHOUSE_TIERS = {
  1: { radius: 13, multiplier: 1, ring: '#b6ad8f' },
  2: { radius: 17, multiplier: 2.4, ring: '#83a573' },
  3: { radius: 21, multiplier: 6, ring: '#a291c7' },
  4: { radius: 26, multiplier: 15, ring: '#d79a48' },
  5: { radius: 31, multiplier: 36, ring: '#dfaa57' },
  6: { radius: 36, multiplier: 86, ring: '#e8b860' },
  7: { radius: 41, multiplier: 206, ring: '#f2c76b' },
  8: { radius: 46, multiplier: 495, ring: '#f6d77e' },
  9: { radius: 51, multiplier: 1188, ring: '#ffe59a' },
  10: { radius: 56, multiplier: 2851, ring: '#88e3dd' },
  11: { radius: 61, multiplier: 6843, ring: '#cfafff' },
  12: { radius: 66, multiplier: 16423, ring: '#ffb884' },
} as const;
export const WAREHOUSE_CAPACITY = 48;
export const WAREHOUSE_LEVELS = Object.keys(WAREHOUSE_TIERS).map(Number) as WarehouseTier[];
export const MAX_WAREHOUSE_TIER = Math.max(...WAREHOUSE_LEVELS);
export const MERGE_MILESTONES = [3, 5, 7, 9, MAX_WAREHOUSE_TIER] as const;
export type WarehouseTier = keyof typeof WAREHOUSE_TIERS;
export type MergedTier = Exclude<WarehouseTier, 1>;
export type WarehouseItem = Readonly<{
  id: string;
  cropId: string;
  tier: WarehouseTier;
  quality: HarvestQuality;
  // Normalized center coordinates are shared by the inline and expanded crate.
  x: number;
  y: number;
}>;

export const BOUQUET = {
  id: 'bouquet',
  name: '精美花束',
  price: 55,
  recipe: [['daisy', 2], ['tulip', 1], ['lavender', 1]],
} as const;

export interface CropDef {
  id: string;
  name: string;
  category: PlantCategory;
  trait?: 'water-loving' | 'night-glow';
  difficulty: Difficulty;
  price: number;
  harvests: number;
  water: number;
  baseValue: number;
  color: string;
  leaf: string;
}

export const CROPS: CropDef[] = [
  { id: 'carrot', name: '胡萝卜', category: 'crop', difficulty: 'easy', price: 0, harvests: 0, water: 18, baseValue: 6, color: '#ec9d57', leaf: '#719469' },
  { id: 'tomato', name: '番茄', category: 'crop', difficulty: 'easy', price: 0, harvests: 0, water: 22, baseValue: 8, color: '#e48074', leaf: '#71966c' },
  { id: 'mushroom', name: '蘑菇', category: 'crop', difficulty: 'easy', price: 0, harvests: 0, water: 16, baseValue: 5, color: '#d77d6d', leaf: '#eee0c9' },
  { id: 'lettuce', name: '生菜', category: 'crop', difficulty: 'easy', price: 12, harvests: 3, water: 14, baseValue: 5, color: '#b4c983', leaf: '#789d69' },
  { id: 'strawberry', name: '草莓', category: 'crop', difficulty: 'medium', price: 40, harvests: 6, water: 30, baseValue: 13, color: '#df7e8a', leaf: '#81a06b' },
  { id: 'sunflower', name: '向日葵', category: 'flower', difficulty: 'medium', price: 65, harvests: 10, water: 34, baseValue: 15, color: '#efd188', leaf: '#829d6f' },
  { id: 'pea', name: '豌豆', category: 'crop', difficulty: 'medium', price: 75, harvests: 12, water: 36, baseValue: 16, color: '#a9bd78', leaf: '#739865' },
  { id: 'blueberry', name: '蓝莓', category: 'crop', difficulty: 'medium', price: 90, harvests: 14, water: 38, baseValue: 17, color: '#8596c2', leaf: '#779475' },
  { id: 'eggplant', name: '茄子', category: 'crop', difficulty: 'medium', price: 105, harvests: 17, water: 42, baseValue: 20, color: '#a688b7', leaf: '#7f9b6e' },
  { id: 'corn', name: '玉米', category: 'crop', difficulty: 'hard', price: 120, harvests: 20, water: 46, baseValue: 23, color: '#edc573', leaf: '#789660' },
  { id: 'pumpkin', name: '南瓜', category: 'crop', difficulty: 'hard', price: 150, harvests: 25, water: 54, baseValue: 28, color: '#eaaa71', leaf: '#84986a' },
  { id: 'grape', name: '葡萄', category: 'crop', difficulty: 'hard', price: 185, harvests: 32, water: 62, baseValue: 33, color: '#a18bbe', leaf: '#849b6f' },
  { id: 'pineapple', name: '菠萝', category: 'crop', difficulty: 'hard', price: 215, harvests: 36, water: 68, baseValue: 37, color: '#e2bc75', leaf: '#829e76' },
  { id: 'moonbell', name: '月铃花', category: 'flower', trait: 'night-glow', difficulty: 'rare', price: 280, harvests: 45, water: 76, baseValue: 43, color: '#f6efdd', leaf: '#92a5a0' },
  { id: 'firefly', name: '萤火菇', category: 'crop', trait: 'night-glow', difficulty: 'rare', price: 340, harvests: 56, water: 84, baseValue: 50, color: '#a8cfb7', leaf: '#e3eddc' },
  { id: 'starmelon', name: '星蜜瓜', category: 'crop', trait: 'night-glow', difficulty: 'rare', price: 420, harvests: 70, water: 96, baseValue: 58, color: '#efd19a', leaf: '#889f73' },
  { id: 'daisy', name: '小雏菊', category: 'flower', difficulty: 'easy', price: 10, harvests: 2, water: 15, baseValue: 5, color: '#fff2d2', leaf: '#7a9b70' },
  { id: 'tulip', name: '郁金香', category: 'flower', difficulty: 'medium', price: 32, harvests: 5, water: 24, baseValue: 10, color: '#e48f8c', leaf: '#769c78' },
  { id: 'lavender', name: '薰衣草', category: 'flower', difficulty: 'medium', price: 55, harvests: 8, water: 29, baseValue: 13, color: '#ad91c9', leaf: '#819b85' },
  { id: 'hydrangea', name: '绣球花', category: 'flower', difficulty: 'hard', price: 105, harvests: 16, water: 44, baseValue: 22, color: '#95accb', leaf: '#698f76' },
  { id: 'waterlily', name: '睡莲', category: 'flower', trait: 'water-loving', difficulty: 'medium', price: 80, harvests: 12, water: 38, baseValue: 16, color: '#e5adb9', leaf: '#86a68b' },
  { id: 'sakura', name: '樱花盆栽', category: 'flower', difficulty: 'hard', price: 175, harvests: 28, water: 58, baseValue: 31, color: '#efb4bb', leaf: '#8b9e77' },
  { id: 'glow-lily', name: '夜光铃兰', category: 'flower', trait: 'night-glow', difficulty: 'rare', price: 305, harvests: 48, water: 78, baseValue: 45, color: '#b5d8d2', leaf: '#799e91' },
  { id: 'star-rose', name: '星辰玫瑰', category: 'flower', trait: 'night-glow', difficulty: 'rare', price: 390, harvests: 62, water: 90, baseValue: 54, color: '#d0a3cc', leaf: '#769684' },
];

export const CROP_BY_ID = new Map(CROPS.map((crop) => [crop.id, crop]));

export const SOILS = [
  { id: 'basic', name: '普通土', price: 0, harvests: 0, top: '#b89576', side: '#927058', accent: '#d5b997', description: '标准生长速度' },
  { id: 'fertile', name: '沃土', price: 80, harvests: 10, top: '#96705d', side: '#6c5047', accent: '#e8c482', description: '水点 ×1.15' },
  { id: 'moist', name: '湿润土', price: 110, harvests: 16, top: '#829487', side: '#657970', accent: '#a9ced0', description: '单格点浇 ×1.5' },
  { id: 'moss', name: '苔土', price: 160, harvests: 25, top: '#9a8872', side: '#776452', accent: '#a8bd7e', description: '敲键或鼠标分到的洒水 ×2，不含天气降雨' },
  { id: 'star', name: '星露土', price: 220, harvests: 40, top: '#9b8b9c', side: '#766984', accent: '#f3e4c6', description: '可播稀有作物，其保鲜延长 4 分钟' },
] as const;

export type SoilDef = typeof SOILS[number];
export type SoilId = SoilDef['id'];
export const SOIL_BY_ID = new Map<string, SoilDef>(SOILS.map((soil) => [soil.id, soil]));

export const THEMES = [
  { id: 'basic', name: '原野', emoji: '🌾', price: 0, ground: '#e7dbc8', accent: '#9ba977' },
  { id: 'pond', name: '池塘', emoji: '🪷', price: 200, ground: '#d8e4da', accent: '#7fb4a8' },
  { id: 'forest', name: '森林', emoji: '🌲', price: 300, ground: '#d9e0ce', accent: '#82966b' },
  { id: 'beach', name: '沙滩', emoji: '🏖️', price: 400, ground: '#eddfc6', accent: '#d8b078' },
  { id: 'flower', name: '花海', emoji: '🌸', price: 600, ground: '#eddae1', accent: '#bd93ae' },
] as const;

export const BUILDING_LEVELS = {
  1: { wind: 12, clearWind: 25, fresh: Math.round((COTTAGE_FRESH_MULTIPLIER - 1) * 100), guard: 2, water: .5, shiny: 5, giant: 15 },
  2: { wind: 18, clearWind: 32, fresh: 45, guard: 2.5, water: .75, shiny: 7, giant: 20 },
  3: { wind: 25, clearWind: 40, fresh: 65, guard: 3, water: 1, shiny: 10, giant: 25 },
} as const;
export type BuildingLevel = keyof typeof BUILDING_LEVELS;

const BLUEPRINTS = [
  { id: 'windmill', name: '风车磨坊', price: 90, symbol: '风' },
  { id: 'cottage', name: '猫猫农舍', price: 160, symbol: '舍' },
  { id: 'doghouse', name: '看门狗窝', price: 120, symbol: '犬' },
  { id: 'well', name: '石砌水井', price: 110, symbol: '井' },
  { id: 'beehive', name: '花香蜂箱', price: 140, symbol: '蜜' },
] as const;
export type BuildingId = typeof BLUEPRINTS[number]['id'];
export const BUILDINGS = BLUEPRINTS.map(entry => ({ ...entry, description: buildingEffect(entry.id, 1) }));
export const BUILDING_BY_ID = new Map<string, typeof BUILDINGS[number]>(BUILDINGS.map(entry => [entry.id, entry]));

export function buildingEffect(id: BuildingId, level: BuildingLevel, brief = false): string {
  const rule = BUILDING_LEVELS[level];
  switch (id) {
    case 'windmill': return brief ? `浇水 +${rule.wind}% · 晴天和微风 +${rule.clearWind}%`
      : `两格内浇水加成 ${rule.wind}%，晴天和微风提升至 ${rule.clearWind}%，多座覆盖同一作物时只加成一次`;
    case 'cottage': return brief ? `全场保鲜 +${rule.fresh}%`
      : `全场成熟作物保鲜延长 ${rule.fresh}%，多座不叠加。访客更常来，累计收获 45 株后可收到来信`;
    case 'doghouse': return brief ? `守护半径 ${rule.guard} 格`
      : `半径 ${rule.guard} 格内成熟作物受到守护，75% 概率拦截偷菜`;
    case 'well': return brief ? `每轮每格 +${rule.water} 水点`
      : `每 30 秒给相邻最多八格已播种的作物各补 ${rule.water} 水点，细雨时蓄水加快一倍。同一轮每格只受一次井水`;
    case 'beehive': return brief ? `花卉异色 ${rule.shiny}% · 巨型 ${rule.giant}%`
      : `两格内花卉异色率 ${rule.shiny}%、巨型率 ${rule.giant}%，更易引来蝴蝶`;
  }
}

export const ORDER_TIP = 30;
export const PARTNER_PERCENT = 20;
export const ITEMS = [
  { id: 'scarecrow', name: '稻草人', emoji: '🧑‍🌾', price: 150, description: '生长水点 ×1.25' },
  { id: 'golden', name: '金键帽', emoji: '🥇', price: 300, description: '作物售价 ×1.3，含自动出售、木箱与订单货款，不含花束和小费' },
  { id: 'watering', name: '喷壶', emoji: '🚿', price: 200, description: '单格点浇和鼠标洒水 ×2.5，不影响敲键' },
] as const;
