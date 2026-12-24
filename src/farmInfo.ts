import { BUILDINGS, BUILDING_BY_ID, BOUQUET, COTTAGE_ECONOMY, CROPS, CROP_BY_ID, DIFFICULTIES, FARMER_RULES, MAX_WAREHOUSE_TIER, MERGE_MILESTONES, ORDER_TIP, PARTNER_PERCENT, SOILS, WAREHOUSE_CAPACITY } from './farmCatalog';
import { MARKET_MULTIPLIER, type FarmGame } from './farm';

const minute = 60_000;
const hourly = COTTAGE_ECONOMY.coinsPerCycle * 60 * minute / COTTAGE_ECONOMY.cycleMs;

export const cottageRate = `每座每 ${COTTAGE_ECONOMY.cycleMs / minute} 分钟自动入账 ${COTTAGE_ECONOMY.coinsPerCycle} 金币（每小时 ${hourly} 金币），单次离线最多计 ${COTTAGE_ECONOMY.offlineLimitMs / minute} 分钟`;
export const cottagePrice = `图纸 ${BUILDING_BY_ID.get('cottage')!.price} 金币。解锁后，当前没有农舍时建造免费，已有农舍时额外每座 ${COTTAGE_ECONOMY.additionalBuildCost} 金币。拆除无退款`;

export function handbook(farmerLimit: number) {
  const recipe = BOUQUET.recipe.map(([id, count]) => CROP_BY_ID.get(id)!.name + ' ×' + count).join('、');
  return [
    ['播种与收获', '敲键或点击地块会播种或浇水。达到所需水点后成熟，再敲该键或点击即可收获，也可以一键收获。枯萎后可敲键或单格点浇复苏。下茬规划从下一次播种生效。'],
    ['今日搭档', `每天在商店或庭院摇一次果树，得 3 金并激活当天的搭档作物。把它和不同品种种在相邻键上，双方的敲键与单格点浇水量增加 ${PARTNER_PERCENT}%，多个邻居不重复加成。枯萎株无法提供加成。午夜更换搭档。`],
    ['增益搭配', '选中生长中的地块可查看敲键和点浇倍率。相邻花卉进入生长期或成熟后，每株给蔬果增加 8% 花香，最多 24%。花香不影响被动供水和天气。不同来源的倍率相乘。'],
    ['植物与土地', `全场有 ${CROPS.length} 种植物，分为${Object.values(DIFFICULTIES).map(d => d.name).join('、')}${Object.keys(DIFFICULTIES).length} 档。${SOILS.length} 种土地及效果见下。稀有植物须先解锁星露土。`],
    ...SOILS.map((soil) => [soil.name, soil.description]),
    ['建筑升级', '在商店的建筑图纸页升级，或在建造模式选中已建建筑。Lv.2 和 Lv.3 分别花费图纸原价的 2 倍和 4 倍。所有同类建筑共享等级，拆除后保留。建造模式下描边的地块是图纸覆盖范围，农舍对全场生效。'],
    ...BUILDINGS.map((building) => [building.name, building.description + (building.id === 'cottage' ? `。${cottageRate}。${cottagePrice}。` : '。')]),
    ['农夫', `每座农舍提供一个岗位，全场最多 ${farmerLimit} 人。星夜时农夫睡觉，天亮接着干活。水井、作物和农舍收入照常运转。农夫会找已开始生长的作物，每次补 ${FARMER_RULES.water} 基础水点，${Math.round(FARMER_RULES.bonusChance * 100)}% 概率额外补 ${FARMER_RULES.bonusWater}。收获、出售、合成和交订单由你操作。`],
    ['市场、订单与仓库', `每天两种植物热销，价格 ×${MARKET_MULTIPLIER}。周订单要先接单，再从货架交付各 3 株 Lv.1 指定植物。交付按实际扣除作物的当日售价支付，另加 ${ORDER_TIP} 金小费。自动出售会先为已接订单留足货架库存。手动出售、合成和放入木箱仍会消耗货架库存。合成木箱容纳 ${WAREHOUSE_CAPACITY} 件，同品种、同等级、同品质碰撞可升一级，最高 Lv.${MAX_WAREHOUSE_TIER}。普通、巨型和异色分别合成；每种品质首次达到 Lv.${MERGE_MILESTONES.join('／')} 会在图鉴点亮永久纪念徽章，达到 Lv.${MAX_WAREHOUSE_TIER} 还会触发庆祝特效。花束材料为 ${recipe}，可陈列或售卖。`],
    ['好友拜访', '默认使用本机模拟好友。联机版会在打开好友页后同步昵称、地块和建筑等信息。拜访时可以帮忙浇水、复苏，或从允许偷取的成熟作物取一份入库。桌宠小键盘继续显示你自己的农场。'],
  ] as const;
}

const jobNames = { idle: '休息', sleeping: '睡觉中', searching: '寻找作物', walking: '前往地块', working: '正在浇水', returning: '返回农舍', paused: '暂停' } as const;
export function cottageSummary(farm: FarmGame, key?: string): string {
  const { houses, nextInMs } = farm.getCottageIncomeStatus(key);
  const { count, limit, action } = farm.getCottageJobStatus(key);
  const next = nextInMs === null ? '预计入账时间暂不可用'
    : nextInMs === 0 ? '即将自动入账'
      : `距${key ? '本座' : '全场'}下次入账约 ${Math.floor(Math.ceil(nextInMs / 1000) / 60)} 分 ${Math.ceil(nextInMs / 1000) % 60} 秒`;
  return [
    key ? `本座岗位：${action ? jobNames[action] : '全场岗位已满'}` : '',
    `全场农夫 ${count}／${limit} 人`,
    `已建农舍 ${houses} 座，全场每小时 ${houses * hourly} 金币`,
    houses ? next : '',
  ].filter(Boolean).join(' · ');
}

export function storageText(status: ReturnType<FarmGame['getStorageStatus']>): string {
  if (status.state === 'ready') return '自动保存已开启';
  if (status.state === 'saved') return '存档已保存';
  if (status.state === 'pending') return '有尚未保存的修改，将自动保存';
  if (status.state === 'waiting') return '只读 · ' + status.issue;
  if (status.state === 'failed' && status.pending) return status.issue + '。未保存的修改仍在此窗口，可在统计页导出。';
  return status.issue;
}

export function farmActionMessage(farm: FarmGame, message: string): string {
  const { state, pending } = farm.getStorageStatus();
  return state === 'failed' && pending && message
    ? message + ' · 有修改尚未保存，请查看存档状态' : message;
}
