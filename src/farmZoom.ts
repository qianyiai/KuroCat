import './farm.css';
import './farmZoom.css';
import { BUILDING_BY_ID, buildingEffect, CROP_BY_ID, DIFFICULTIES, PLANT_FILTERS, QUALITY_INFO, SOILS, SOIL_BY_ID, THEMES, type BuildingId, type PlantFilter, type SoilId } from './farmCatalog';
import { plotStage, WEATHER_NAMES, type FarmGame, type FarmFarmerView, type FarmSceneReader, type FarmWeather, type PlotState } from './farm';
import { preloadFarmArt } from './farmAssets';
import { drawFarmFeedback, drawPlotLife, drawFarmDecoration, drawFarmVisitors, type FarmRect } from './farmArt';
import { drawFarmAmbientLife, drawFarmAtmosphere, drawFarmScenery, poolArea } from './farmScenery';
import { farmCellPoint, farmFieldLayout } from './farmMap';
import { gardenLanes, paintGardenLanes, type GardenLane } from './farmLanes';
import { idleLand, paintFieldBank, paintFields, traceLand, type LandUse } from './farmTerrain';
import { drawVillageBuilding, drawRoadProp, layoutVillageSites, paintVillageGround, lamplight,
  villageBuildingDepth, type VillageSite } from './farmVillageArt';
import { drawFarmer, drawSleepingFarmers, projectFarmer } from './farmFarmerArt';
import { cottagePrice, cottageRate, cottageSummary, farmActionMessage, storageText } from './farmInfo';
import { drawFarmRain, drawYardEffect, drawYardFocus, drawYardLandmarks, drawYardVisitor, yardSpots, yardVisitors,
  type YardEffect, type YardPoint, type YardSpot, type YardVisitor } from './farmYard';
import { drawFarmAsset, getFarmAssetRevision, getFarmImage, getThemeAssetSlot, syncFarmSkin } from './farmSprites';
import type { FarmSnapshot, FarmSocialSession, FriendPlotSnapshot } from './farmSocial';
import { getKeyboardLayout, type KeyboardLayoutDef } from './keyboardLayout';
import { farmUiIcon, type FarmUiIcon } from './farmUiIcons';
import { FarmUiPicker, paintFarmUiArt, type FarmUiArt } from './farmUiPicker';
import { farmZoomMarkup } from './farmZoomUi';

const stageNames = { seed: '已播种', sprout: '发芽', growing: '生长中', ripe: '成熟', wilted: '枯萎' };
const weatherPreviews: (FarmWeather | null)[] = [null, 'sunny', 'breeze', 'rain', 'night'];
const weatherIcons: Record<FarmWeather, FarmUiIcon> = { sunny: 'sun', breeze: 'breeze', rain: 'rain', night: 'night' };
const ownWrites = new Set(['interact', 'construct', 'upgrade-blueprint', 'demolish', 'harvest', 'save', 'save-peers', 'letter']);
type FarmMode = 'view' | 'plant' | 'build';
type YardTarget = { kind: 'spot'; spot: YardSpot } | { kind: 'visitor'; visitor: YardVisitor } | { kind: 'ground' };

function syncText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

interface ZoomOptions {
  openShop: () => void;
  social: FarmSocialSession;
  onToggle?: (open: boolean) => void;
}

export class FarmZoomView {
  private readonly farmScene: FarmSceneReader;
  private overlay = document.createElement('div');
  private canvas = document.createElement('canvas');
  private scenery = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private sites: VillageSite[] = [];
  private lanes: GardenLane[] = [];
  private villageKey: string | null = null;
  private tile = 1;
  private terrainKey = '';
  private labels = false;
  private altHeld = false;
  private mode: FarmMode = 'view';
  private modeButtons: HTMLButtonElement[];
  private pickers: FarmUiPicker[];
  private building: FarmUiPicker;
  private keys: HTMLSelectElement;
  private soil: FarmUiPicker;
  private crop: FarmUiPicker;
  private category: FarmUiPicker;
  private board: HTMLElement;
  private weatherLabel: HTMLElement;
  private weatherIcon: HTMLElement;
  private title: HTMLElement;
  private harvestButton: HTMLButtonElement;
  private coins: HTMLElement;
  private ripe: HTMLElement;
  private plotIcon: HTMLElement;
  private plotName: HTMLElement;
  private plotMeta: HTMLElement;
  private stageLabel: HTMLElement;
  private plotAction: HTMLButtonElement;
  private plotActionLabel: HTMLElement;
  private visitButton: HTMLButtonElement;
  private visitActionLabel: HTMLElement;
  private hud: HTMLElement;
  private hoverDetail: HTMLElement;
  private buildingDetail: HTMLElement;
  private buildCost: HTMLElement;
  private buildEffect: HTMLElement;
  private construct: HTMLButtonElement;
  private upgrade: HTMLButtonElement;
  private demolish: HTMLButtonElement;
  private savePlan: HTMLButtonElement;
  private savePeers: HTMLButtonElement;
  private peerCount: HTMLElement;
  private planHint: HTMLElement;
  private storageNote: HTMLElement;
  private message: HTMLElement;
  private paw: HTMLButtonElement;
  private letter: HTMLButtonElement;
  private cells: ReadonlyMap<string, Readonly<FarmRect>> = new Map();
  private layoutId = '';
  private paintedTheme = '';
  private paintedAssets = -1;
  private paintedSkin = '';
  private previewWeather: FarmWeather | null = null;
  private previewSleep: { at: number; revision: number; farmers: readonly FarmFarmerView[] } | null = null;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private bounds: FarmRect = { x: 0, y: 0, w: 1, h: 1 };
  private field: FarmRect = this.bounds;
  private hoverKey = '';
  private yardTip: HTMLElement;
  private spots: YardSpot[] = [];
  private insects: YardVisitor[] = [];
  private caughtInsects = new Map<number, number>();
  private yardHover: YardTarget | null = null;
  private yardEffects: YardEffect[] = [];
  private brush = new Map<string, { at: number; force: number }>();
  private lastPointer: (YardPoint & { at: number; key: string }) | null = null;
  private raf = 0;
  private previousFocus: HTMLElement | null = null;
  private visit: FarmSnapshot | null = null;
  private visitPlots = new Map<string, { snapshot: FriendPlotSnapshot; view: PlotState }>();
  private ownKey = '';
  private visitTimer = 0;
  private visitRevision = 0;
  private visitRefresh: Promise<FarmSnapshot> | null = null;
  private visitBusy = false;

  constructor(private farm: FarmGame, private getLayout: () => KeyboardLayoutDef, private options: ZoomOptions) {
    this.farmScene = farm;
    void preloadFarmArt();
    this.overlay.className = 'kuro-farm-overlay kuro-farm-ui';
    this.overlay.hidden = true;
    this.overlay.dataset.mode = 'own';
    this.overlay.dataset.tool = 'view';
    this.overlay.dataset.skin = 'paper';
    this.overlay.innerHTML = farmZoomMarkup;
    const ui = <T extends HTMLElement>(query: string) => this.overlay.querySelector<T>(query)!;
    this.canvas.setAttribute('aria-label', '农场键位图');
    this.canvas.tabIndex = 0;
    this.board = ui('.kuro-farm-board');
    this.board.prepend(this.canvas);
    document.body.appendChild(this.overlay);

    this.ctx = this.canvas.getContext('2d')!;
    this.keys = ui('[data-field=key]');
    this.modeButtons = [...this.overlay.querySelectorAll<HTMLButtonElement>('[data-farm-mode]')];
    for (const button of this.modeButtons) {
      button.addEventListener('click', () => {
        if (this.visit) return;
        this.mode = button.dataset.farmMode as FarmMode;
        this.message.textContent = '';
        this.renderMode();
        this.loadPlan();
      });
    }
    this.soil = new FarmUiPicker(ui('[data-field=soil]'), '普通土', 'soil', () => this.loadCrops(this.crop.value));
    this.category = new FarmUiPicker(ui('[data-field=crop-category]'), '全部', 'category', () => this.loadCrops(this.crop.value));
    this.crop = new FarmUiPicker(ui('[data-field=crop]'), '随机', 'sprout', () => this.updatePlanControls());
    this.building = new FarmUiPicker(ui('[data-field=building]'), '选择图纸', 'hammer', () => this.updateBuildControls());
    this.pickers = [this.soil, this.category, this.crop, this.building];
    const categoryNames: Record<PlantFilter, string> = { all: PLANT_FILTERS.all, crop: '蔬果', flower: '花卉' };
    this.category.setOptions(Object.entries(categoryNames).map(([id, label]) => ({ id, label, art: { icon: 'category' } })), 'all');

    window.addEventListener('keydown', e => { if (this.isOpen() && e.key === 'Alt') this.altHeld = true; });
    window.addEventListener('keyup', e => { if (e.key === 'Alt') this.altHeld = false; });
    window.addEventListener('blur', () => { this.altHeld = false; });
    this.overlay.addEventListener('click', e => {
      for (const picker of this.pickers) if (!picker.element.contains(e.target as Node)) picker.close();
    });
    this.weatherLabel = ui('[data-weather-label]');
    this.weatherIcon = ui('[data-weather-icon]');
    this.yardTip = ui('[data-yard-tip]');
    this.title = ui('#farm-zoom-title');
    this.harvestButton = ui('[data-action=harvest]');
    this.coins = ui('[data-coins]');
    this.ripe = ui('[data-ripe]');
    this.plotIcon = ui('[data-plot-icon]');
    this.plotName = ui('[data-plot-name]');
    this.plotMeta = ui('[data-plot-meta]');
    this.stageLabel = ui('[data-stage-label]');
    this.plotAction = ui('[data-action=interact]');
    this.plotActionLabel = ui('[data-plot-action]');
    this.visitButton = ui('[data-action=visit-plot]');
    this.visitActionLabel = ui('[data-visit-action]');
    this.hud = ui('[data-hud-slot]');
    this.hoverDetail = ui('[data-hover-detail]');
    this.buildingDetail = ui('[data-building-detail]');
    this.buildCost = ui('[data-build-cost]');
    this.buildEffect = ui('[data-build-effect]');
    this.construct = ui('[data-action=construct]');
    this.upgrade = ui('[data-action=upgrade-blueprint]');
    this.demolish = ui('[data-action=demolish]');
    this.savePlan = ui('[data-action=save]');
    this.savePeers = ui('[data-action=save-peers]');
    this.peerCount = ui('[data-peer-count]');
    this.planHint = ui('[data-plan-hint]');
    this.storageNote = ui('[data-farm-storage]');
    this.message = ui('.kuro-farm-message');
    this.paw = ui('.paw');
    this.letter = ui('[data-action=letter]');

    this.overlay.addEventListener('click', (event) => {
      if (event.target === this.overlay) this.close();
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
      const action = button?.dataset.action;
      if (!button || !action || !this.isOpen()) return;
      if (this.visit && (ownWrites.has(action) || action === 'shop')) {
        this.message.textContent = '访客只能与好友作物互动，请先返回我的农场';
        return;
      }
      if (ownWrites.has(action) && !this.allowOwnWrite()) return;
      switch (action) {
        case 'labels':
          this.labels = !this.labels;
          button.setAttribute('aria-checked', String(this.labels));
          break;
        case 'upgrade-blueprint':
          if (this.mode !== 'build' || this.farm.getBuilding(this.keys.value) !== this.building.value) return;
          this.showActionMessage(this.farm.upgradeBlueprint(this.building.value).msg);
          this.loadPlan();
          break;
        case 'construct':
        case 'demolish':
          if (this.mode !== 'build') return;
          this.showActionMessage(action === 'construct'
            ? this.farm.placeBuilding(this.keys.value, this.building.value).msg
            : this.farm.removeBuilding(this.keys.value).msg);
          this.loadPlan();
          break;
        case 'close': this.close(); break;
        case 'return': this.returnToMyFarm(); break;
        case 'weather': {
          const next = (weatherPreviews.indexOf(this.previewWeather) + 1) % weatherPreviews.length;
          this.previewWeather = weatherPreviews[next];
          break;
        }
        case 'visit-plot': void this.interactWithFriend(this.keys.value); break;
        case 'interact':
          if (this.mode === 'view') this.interactOwnPlot(this.keys.value);
          break;
        case 'shop': this.options.openShop(); break;
        case 'harvest': {
          const { count } = this.farm.harvestAll();
          this.showActionMessage(count ? `收获 ${count} 株 · ${this.farm.getBatch()!.label}` : '还没有成熟的作物');
          break;
        }
        case 'save':
          if (this.mode === 'plant') this.showActionMessage(this.farm.setPlan(this.keys.value, this.soil.value as SoilId, this.crop.value).msg);
          break;
        case 'save-peers':
          if (this.mode === 'plant') this.showActionMessage(this.farm.setPlanForEmptyPeers(this.keys.value, this.soil.value as SoilId, this.crop.value).msg);
          break;
        case 'letter':
          if (this.farm.openLetter()) this.showActionMessage('收到 30 金币和猫爪邮戳');
          break;
      }
    });
    this.paw.addEventListener('click', () => {
      if (this.isOpen() && this.allowOwnWrite() && this.farm.tapPaw()) this.showActionMessage('松鼠送来了一封信');
    });
    this.keys.addEventListener('change', () => this.loadPlan());
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.isOpen()) return;
      const point = this.boardPoint(event);
      const key = this.keyAt(point) || this.siteKeyAt(point);
      if (!key) {
        this.interactYard(point, performance.now());
        return;
      }
      this.keys.value = key;
      if (this.visit) {
        void this.interactWithFriend(key);
        return;
      }
      this.loadPlan();
      if (this.mode === 'view' && this.allowOwnWrite()) this.interactOwnPlot(key);
    });
    this.canvas.addEventListener('pointermove', (event) => this.trackPointer(event));
    this.canvas.addEventListener('pointerleave', () => this.clearPointer());
    this.overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') event.stopPropagation();
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.close();
      }
    });
  }

  isOpen(): boolean {
    return !this.overlay.hidden;
  }

  isVisiting(): boolean {
    return this.visit !== null;
  }

  private allowOwnWrite(): boolean {
    if (this.visit) {
      this.message.textContent = '访客只能与好友作物互动，请先返回我的农场';
      return false;
    }
    if (!this.farm.canPlay()) {
      this.message.textContent = this.farm.getStorageIssue();
      return false;
    }
    if (!this.cells.has(this.keys.value)) {
      this.message.textContent = '请选择当前键盘上的键位';
      return false;
    }
    return true;
  }

  private showActionMessage(message: string): void {
    this.message.textContent = farmActionMessage(this.farm, message);
  }

  private interactOwnPlot(key: string): void {
    const effect = this.farm.interactPlot(key);
    this.showActionMessage(effect
      ? `${QUALITY_INFO[effect.quality].name}${effect.crop.name} ${effect.value ? '+' + effect.value + ' 金币' : '已入库'}`
      : '');
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  open(): void {
    if (this.isOpen()) return;
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.overlay.hidden = false;
    this.renderMode();
    this.message.textContent = '';
    this.updateLayout();
    this.loadPlan();
    this.options.onToggle?.(true);
    this.canvas.focus();
    const loop = (now: number) => {
      if (!this.isOpen()) return;
      this.draw(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  close(): void {
    if (!this.isOpen()) return;
    this.overlay.hidden = true;
    this.previewSleep = null;
    this.altHeld = false;
    for (const picker of this.pickers) picker.close();
    this.leaveVisit();
    this.clearPointer();
    this.brush.clear();
    this.yardEffects = [];
    cancelAnimationFrame(this.raf);
    this.options.onToggle?.(false);
    this.previousFocus?.focus();
  }

  refreshPlan(): void {
    if (this.isOpen() && !this.visit) this.loadPlan();
  }

  visitFriend(snapshot: FarmSnapshot): void {
    this.open();
    if (!this.visit) this.ownKey = this.keys.value;
    this.visitRevision++;
    this.visitBusy = false;
    this.visitRefresh = null;
    this.hoverKey = '';
    this.visitPlots.clear();
    this.buildingDetail.hidden = true;
    this.setVisitSnapshot(snapshot);
    this.updateLayout();
    this.keys.value = (snapshot.plots.find((plot) => plot.canSteal) ?? snapshot.plots[0])?.key ?? this.keys.value;
    this.message.textContent = '';
    this.renderMode();
    this.canvas.focus();
    window.clearInterval(this.visitTimer);
    this.visitTimer = window.setInterval(() => void this.refreshVisit(), 3_000);
  }

  private returnToMyFarm(): void {
    if (!this.visit) return;
    this.leaveVisit();
    this.message.textContent = '已返回我的农场';
    this.canvas.focus();
  }

  private leaveVisit(): void {
    if (!this.visit) return;
    window.clearInterval(this.visitTimer);
    this.visitRevision++;
    this.visitBusy = false;
    this.visitRefresh = null;
    this.visit = null;
    this.visitPlots.clear();
    this.hoverKey = '';
    this.updateLayout();
    if (this.cells.has(this.ownKey)) this.keys.value = this.ownKey;
    this.loadPlan();
    this.renderMode();
  }

  private renderMode(): void {
    const visiting = Boolean(this.visit);
    this.overlay.dataset.mode = visiting ? 'visit' : 'own';
    this.overlay.dataset.tool = visiting ? 'view' : this.mode;
    for (const picker of this.pickers) picker.close();
    for (const button of this.modeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.farmMode === this.mode));
    }
    this.title.textContent = this.visit ? `拜访 ${this.visit.owner.nickname} 的农场 · 访客` : '键盘农场';
    this.overlay.querySelectorAll<HTMLElement>('[data-own-control]').forEach((element) => { element.hidden = visiting; });
    this.overlay.querySelectorAll<HTMLElement>('[data-visit-control]').forEach((element) => { element.hidden = !visiting; });
    for (const mode of ['view', 'plant', 'build']) {
      this.overlay.querySelectorAll<HTMLElement>('[data-' + mode + ']').forEach(el => { el.hidden = visiting || this.mode !== mode; });
    }
    if (visiting) {
      this.paw.hidden = true;
      this.letter.hidden = true;
    }
  }

  private setVisitSnapshot(snapshot: FarmSnapshot): void {
    this.visit = snapshot;
    const next = new Map<string, { snapshot: FriendPlotSnapshot; view: PlotState }>();
    const now = performance.now();
    for (const plot of snapshot.plots) {
      const crop = CROP_BY_ID.get(plot.cropId);
      if (!crop) continue;
      const previous = this.visitPlots.get(plot.key);
      next.set(plot.key, { snapshot: plot, view: {
        crop, soil: plot.soil, water: plot.growth * crop.water, quality: plot.quality,
        fresh: plot.stage === 'ripe' ? 1 : 0, passiveWater: 0, revive: 0,
        stageAt: !previous ? -Infinity : previous.snapshot.stage === plot.stage ? previous.view.stageAt : now,
        wetAt: previous?.view.wetAt ?? -Infinity, pressedAt: -Infinity, sownAt: -Infinity,
        plantingId: plot.plantingId ?? '',
      } });
    }
    this.visitPlots = next;
    this.title.textContent = `拜访 ${snapshot.owner.nickname} 的农场 · 访客`;
  }

  private async refreshVisit(): Promise<void> {
    const owner = this.visit?.owner.id;
    if (!owner || this.visitBusy || this.visitRefresh) return;
    const revision = this.visitRevision;
    const refresh = this.options.social.provider.visitFriendFarm(owner);
    this.visitRefresh = refresh;
    try {
      const snapshot = await refresh;
      if (revision === this.visitRevision && snapshot.owner.id === owner) this.setVisitSnapshot(snapshot);
    } catch {
      if (revision === this.visitRevision && !this.message.textContent) this.message.textContent = '好友农场暂时无法刷新';
    } finally {
      if (this.visitRefresh === refresh) this.visitRefresh = null;
    }
  }

  private async interactWithFriend(key: string): Promise<void> {
    const visit = this.visit;
    if (!this.isOpen() || !visit || this.visitBusy) return;
    if (!this.farm.canPlay()) {
      this.message.textContent = this.farm.getStorageIssue();
      return;
    }
    if (!this.cells.has(key)) {
      this.message.textContent = '请选择好友农场中的键位';
      return;
    }
    const plot = this.visitPlots.get(key)?.snapshot;
    if (!plot) {
      this.message.textContent = this.visit?.buildings?.[key] ? this.visitPlotText(key) : '这个地块还没有种植';
      return;
    }
    const action = plot.stage === 'ripe' ? 'steal' : 'water';
    if (action === 'steal' ? !plot.canSteal : !plot.canWater) {
      this.message.textContent = this.visitPlotHint(plot);
      return;
    }
    const revision = ++this.visitRevision;
    this.visitBusy = true;
    try {
      const result = await this.options.social.interact(visit.owner.id, key, action);
      if (revision !== this.visitRevision) return;
      if (result.snapshot.owner.id !== visit.owner.id) throw new Error('好友农场已变化，请重新拜访');
      this.setVisitSnapshot(result.snapshot);
      const watered = this.visitPlots.get(key);
      if (action === 'water' && watered) watered.view.wetAt = performance.now();
      this.message.textContent = result.message;
    } catch (error) {
      if (revision === this.visitRevision) {
        this.message.textContent = error instanceof Error ? error.message : '互动暂时无法完成';
      }
    } finally {
      if (revision === this.visitRevision) this.visitBusy = false;
    }
  }

  private visitPlotHint(plot: FriendPlotSnapshot): string {
    if (plot.stage !== 'ripe') return plot.canWater ? (plot.stage === 'wilted' ? '帮忙复苏' : '帮忙浇水') : '今日浇水次数已用完';
    if (!plot.stealLeft) return plot.stolenBy.length ? '已有访客取过 · 主人保有一份' : '给主人保留';
    if (!plot.canSteal) return `偷菜冷却 ${Math.max(1, Math.ceil((this.visit?.stealCooldownMs ?? 0) / 1000))} 秒`;
    return `可偷 ${plot.stealLeft} 份 · ${plot.guarded ? '附近有看门狗' : '主人另有留存'}`;
  }

  private loadPlan(): void {
    if (this.visit || this.mode === 'view') return;
    const shop = this.farm.getShopState();
    if (this.mode === 'build') {
      const selected = this.farm.getBuilding(this.keys.value) ?? (this.building.value || shop.buildings.find(entry => entry.owned)?.id || '');
      this.building.setOptions(shop.buildings.map(entry => ({
        id: entry.id,
        label: entry.name,
        art: { slot: `building:${entry.id}`, icon: 'hammer' },
        note: entry.owned ? `图纸 Lv.${entry.level}` : `未解锁 · 图纸 ${entry.price} 金币`,
      })), selected);
      this.updateBuildControls();
      return;
    }
    const plan = this.farm.getPlan(this.keys.value);
    this.soil.setOptions(shop.soils.map(entry => ({
      id: entry.id,
      label: entry.name,
      art: { slot: `soil:${entry.id}:surface`, icon: 'soil', surface: true },
      note: !entry.owned ? `未解锁 · ${entry.price} 金币` : undefined,
      disabled: !entry.owned,
    })), plan.soil);
    this.loadCrops(plan.crop, shop.crops);
  }

  private loadCrops(current: string, catalog = this.farm.getShopState().crops): void {
    const category = this.category.value as PlantFilter;
    const partner = this.farm.getDailyPartner();
    const wanted = new Set(this.farm.previewOrders().filter(order => order.accepted && !order.complete)
      .flatMap(order => order.crops.filter((_, index) => order.progress[index] < 3)));
    const allowed = new Set(this.farm.getPlantableCrops(this.soil.value as SoilId).map(entry => entry.id));
    this.crop.setOptions([
      { id: '', label: '随机（全部）', art: { icon: 'sprout' } },
      ...catalog.filter(entry => category === 'all' || entry.category === category).map(entry => ({
        id: entry.id,
        label: entry.name,
        art: { slot: `crop:${entry.id}:ripe` as const, icon: 'sprout' as const },
        note: !entry.owned ? `未解锁 · ${entry.price} 金币` : !allowed.has(entry.id) ? '需要星露土'
          : [wanted.has(entry.id) ? '订单' : '', partner.active && entry.id === partner.crop.id ? '搭档' : '',
            `${entry.hot ? '热销' : '普通价'} ${entry.sale} 金`].filter(Boolean).join(' · '),
        disabled: !allowed.has(entry.id),
      })),
    ], current);
    this.updatePlanControls();
  }

  private updatePlanControls(): void {
    const key = this.keys.value;
    const blocked = !this.cells.has(key) || this.farmScene.getBuilding(key);
    const ready = this.farm.canPlay() && !blocked;
    const { count, group } = this.farm.getPlanPeerSummary(key);
    syncText(this.peerCount, count + ' 格');
    this.savePeers.title = `应用到 ${group}的 ${count} 格空地`;
    this.savePlan.disabled = !ready;
    this.savePeers.disabled = !ready || !count;
    const crop = CROP_BY_ID.get(this.crop.value);
    const sowing = crop ? `播种${crop.name}` : '随机播种';
    const next = this.farmScene.getPlot(key) ? `规划从下次播种开始，会${sowing}。` : `应用后，敲键或点击浇水即可${sowing}。`;
    syncText(this.planHint, blocked ? '请先拆除该键位的建筑。'
      : `${next}批量适用于${group}的 ${count} 格空地。`);
  }

  private updateBuildControls(): void {
    const key = this.keys.value;
    const selected = BUILDING_BY_ID.get(this.building.value);
    const current = this.farmScene.getBuilding(key);
    const canWrite = this.farm.canPlay() && this.cells.has(key);
    this.demolish.disabled = !canWrite || !current;
    if (!selected) {
      this.upgrade.hidden = true;
      this.construct.disabled = true;
      syncText(this.buildCost, '请在农场手册购买图纸');
      syncText(this.buildEffect, '');
      return;
    }
    const { level, upgrade, description, owned } = this.farm.getBlueprintInfo(selected.id);
    const cost = this.farm.getBuildingCost(key, selected.id);
    const plot = this.farmScene.getPlot(key);
    const inUse = Boolean(plot && plotStage(plot) !== 'ripe' && plot.water > 0);
    const available = this.farm.getCoins();
    this.construct.disabled = !canWrite || !owned || current === selected.id || inUse || available < cost;
    const plots = selected.id === 'cottage' ? [] : this.farm.getBuildingRange(key, selected.id).filter(id => !this.farm.getBuilding(id));
    const flowers = selected.id === 'beehive' ? ` · 已种花 ${plots.filter(id => this.farm.getPlot(id)?.crop.category === 'flower').length} 格` : '';
    const coverage = selected.id === 'cottage' ? '全场生效' : `覆盖 ${plots.length} 格${flowers}`;
    const caption = current === selected.id ? (upgrade ? '已建造' : '已满级')
      : `本次建造 ${cost ? cost + ' 金币' : '免费'}`;
    syncText(this.buildCost, !owned ? `未解锁 · 图纸 ${selected.price} 金币 · ${coverage}`
      : `Lv.${level} · ${caption} · ${coverage}`);
    this.upgrade.hidden = !upgrade || current !== selected.id;
    if (upgrade && current === selected.id) {
      this.upgrade.disabled = !canWrite || available < upgrade.cost;
      const gap = available < upgrade.cost ? `（差 ${upgrade.cost - available} 金）` : '';
      syncText(this.upgrade, `升级同类图纸至 Lv.${upgrade.level} · ${upgrade.cost} 金${gap} · ${upgrade.effect}`);
    }
    const placement = inUse ? '请选择空地或等待作物成熟。' : plot && plotStage(plot) === 'ripe' ? '建造前将收获成熟作物。' : '';
    const funds = owned && available < cost ? `还差 ${cost - available} 金币。` : '';
    const replacing = current && current !== selected.id ? `将替换${BUILDING_BY_ID.get(current)!.name}，原费用不退。` : '';
    syncText(this.buildEffect, [current === selected.id ? '' : description, replacing, placement, funds].filter(Boolean).join(' '));
  }

  private updateLayout(): void {
    const layout = this.displayedLayout();
    if (layout.id === this.layoutId) return;
    this.layoutId = layout.id;
    this.overlay.dataset.layout = layout.id;
    const current = this.keys.value;
    this.keys.options.length = 0;
    this.keys.append(...layout.keys.map((key) => new Option((key.bubble || key.label || key.id) + ' 键', key.id)));
    this.keys.value = layout.keys.some((key) => key.id === current) ? current : 'a';
    const { field, bounds, cells, tile } = farmFieldLayout(layout);
    this.field = field;
    this.bounds = bounds;
    this.cells = cells;
    this.tile = tile;
    this.spots = yardSpots(bounds.w, field);
    this.villageKey = null;
    this.clearPointer();
    this.brush.clear();
    this.canvas.width = this.bounds.w * 2;
    this.canvas.height = this.bounds.h * 2;
    this.scenery.width = this.canvas.width;
    this.scenery.height = this.canvas.height;
    this.paintedTheme = '';
    this.loadPlan();
  }

  private displayedLayout(): KeyboardLayoutDef {
    return this.visit ? getKeyboardLayout(this.visit.layoutId) : this.getLayout();
  }

  private boardPoint(event: PointerEvent): YardPoint {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / Math.max(1, rect.width) * this.bounds.w,
      y: (event.clientY - rect.top) / Math.max(1, rect.height) * this.bounds.h,
    };
  }

  private keyAt({ x, y }: YardPoint): string {
    for (const [id, cell] of this.cells) {
      if (x >= cell.x && x <= cell.x + cell.w && y >= cell.y && y <= cell.y + cell.h) return id;
    }
    return '';
  }

  private siteKeyAt({ x, y }: YardPoint): string {
    return this.sites.find(({ area }) =>
      x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h)?.key ?? '';
  }

  private yardAt(point: YardPoint): YardTarget | null {
    const visitor = this.insects.find(({ x, y }) => Math.hypot(point.x - x, point.y - y) <= 14);
    if (visitor) return { kind: 'visitor', visitor };
    const spot = this.spots.find(({ area }) => area.w > 0 && area.h > 0 && point.x >= area.x && point.x <= area.x + area.w
      && point.y >= area.y && point.y <= area.y + area.h);
    if (spot) return { kind: 'spot', spot };
    const { x, y, w, h } = this.field;
    if (this.paintedTheme === 'pond' || this.paintedTheme === 'beach') {
      const p=poolArea(this.bounds.w,this.field);
      if (Math.hypot((point.x-p.x-p.w/2)/(p.w/2),(point.y-p.y-p.h/2)/(p.h/2))<1) return {kind:'ground'};
    }
    return point.x > 1 && point.x < this.bounds.w - 1 && point.y >= y - 12 && point.y < this.bounds.h
      && (point.x < x - 12 || point.x > x + w + 12 || point.y > y + h + 15) ? { kind: 'ground' } : null;
  }

  private trackPointer(event: PointerEvent): void {
    const point = this.boardPoint(event);
    const now = performance.now();
    const key = this.keyAt(point);
    const previous = this.lastPointer;
    this.hoverKey = key || this.siteKeyAt(point);
    this.lastPointer = { ...point, at: now, key };
    this.updateYardHover(this.hoverKey ? null : this.yardAt(point));
    if (!previous || this.reducedMotion.matches || event.pointerType === 'touch') return;
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const distance = Math.hypot(dx, dy);
    const dt = now - previous.at;
    if (distance < 2 || dt > 160) return;
    const limit = Math.min(16, Math.max(1, Math.ceil(distance / 15)));
    const side = Math.abs(dx) > 1 ? Math.sign(dx) : Math.sign(dy);
    const force = side * Math.min(0.25, 0.07 + distance / Math.max(5, dt) * 0.069);
    let crossed = previous.key;
    for (let step = 1; step <= limit; step++) {
      const id = this.keyAt({ x: previous.x + dx * step / limit, y: previous.y + dy * step / limit });
      if (id === crossed) continue;
      crossed = id;
      const cell = this.cells.get(id);
      if (cell && now - (this.brush.get(id)?.at ?? -Infinity) > 135) {
        this.brush.set(id, { at: now, force });
        this.pushEffect({ kind: 'brush', x: cell.x + cell.w * 0.64, y: cell.y + cell.h * 0.32,
          at: now, direction: side, rain: this.board.dataset.weather === 'rain' });
      }
    }
  }

  private updateYardHover(target: YardTarget | null): void {
    this.yardHover = target;
    this.canvas.style.cursor = this.hoverKey || target ? 'pointer' : 'default';
    const text = target?.kind === 'spot' ? target.spot.label : target?.kind === 'visitor'
      ? target.visitor.kind === 'firefly' ? '轻触萤火虫' : '轻触蝴蝶'
      : target?.kind === 'ground' ? '轻触庭院边缘' : '';
    if (this.yardTip.textContent !== text) this.yardTip.textContent = text;
    if (this.yardTip.hidden !== !text) this.yardTip.hidden = !text;
  }

  private clearPointer(): void {
    this.hoverKey = '';
    this.lastPointer = null;
    this.updateYardHover(null);
  }

  private pushEffect(effect: YardEffect): void {
    if (this.yardEffects.length >= 35) this.yardEffects.shift();
    this.yardEffects.push(effect);
  }

  private nearestPlot(point: YardPoint, eligible: (plot: Readonly<PlotState>) => boolean): { key: string; point: YardPoint } | undefined {
    let closest: { key: string; point: YardPoint } | undefined;
    let distance = Infinity;
    for (const [key, cell] of this.cells) {
      const plot = this.visit ? this.visitPlots.get(key)?.view : this.farmScene.getPlot(key);
      if (!plot || !eligible(plot)) continue;
      const pos = farmCellPoint(cell, 0.5, 0.63);
      const len = Math.hypot(pos.x - point.x, pos.y - point.y);
      if (len < distance) {
        distance = len;
        closest = { key, point: pos };
      }
    }
    return closest;
  }

  private interactYard(point: YardPoint, now: number): void {
    const target = this.yardAt(point);
    if (!target) return;
    if (!this.visit && !this.farm.canPlay()) {
      this.message.textContent = this.farm.getStorageIssue();
      return;
    }
    const rain = this.board.dataset.weather === 'rain';
    if (target.kind === 'spot') {
      const { kind, area } = target.spot;
      const center = { x: area.x + area.w * 0.53, y: area.y + area.h * 0.57 };
      const coins = kind === 'tree' && !this.visit ? this.farm.shakeGardenTree() : 0;
      this.pushEffect({ ...center, kind, area, at: now, rain, text: coins ? `+${coins} 金币` : undefined,
        toward: kind === 'greenhouse' ? this.nearestPlot(center, (plot) => plot.crop.category === 'flower')?.point : undefined });
      this.message.textContent = kind === 'tree' ? coins ? `获得 ${coins} 金，今日搭档是${this.farm.getDailyPartner().crop.name}，与其他品种相邻种植可加速` : '枝叶轻轻晃动' : '庭院亮起暖光';
    } else if (target.kind === 'visitor') {
      const nearest = this.nearestPlot(point, (plot) => plot.water < plot.crop.water);
      const water = nearest && !this.visit ? this.farm.waterFromGarden(nearest.key, now) : 0;
      this.caughtInsects.set(target.visitor.id, now + 3500);
      this.insects = this.insects.filter(({ id }) => id !== target.visitor.id);
      const text = water ? `+${Number(water.toFixed(2))} 水点` : undefined;
      this.pushEffect({ ...point, kind: 'visitor', at: now, toward: nearest?.point, text, rain });
      this.message.textContent = text && nearest ? `${nearest.key.toUpperCase()} 地块获赠 ${text}` : '小访客轻轻飞走了';
    } else {
      const water = rain || this.paintedTheme === 'pond' || this.paintedTheme === 'beach';
      const toward = water ? undefined : this.nearestPlot(point, (plot) => plot.crop.category === 'flower')?.point
        ?? { x: this.field.x + this.field.w * 0.54, y: this.field.y - 28 };
      this.pushEffect({ ...point, kind: 'ground', at: now, toward, rain: water });
      this.message.textContent = water ? '水边泛起一圈涟漪' : '一只蝴蝶从草丛飞起';
    }
  }

  private draw(now: number): void {
    this.updateLayout();
    const { w, h } = this.bounds;
    const ctx = this.ctx;
    const visit = this.visit;
    const theme = visit ? THEMES.find((entry) => entry.id === visit.themeId) ?? THEMES[0] : this.farm.getTheme();
    const weather = this.previewWeather ?? (visit ? 'sunny' : this.farm.getWeather());
    const rain = weather === 'rain';
    const night = weather === 'night';
    const motion = !this.reducedMotion.matches;
    if (this.board.dataset.weather !== weather) this.board.dataset.weather = weather;
    syncText(this.weatherLabel, WEATHER_NAMES[weather] + (this.previewWeather ? ' · 预览' : ''));
    if (this.weatherIcon.dataset.weather !== weather) {
      this.weatherIcon.dataset.weather = weather;
      this.weatherIcon.innerHTML = farmUiIcon(weatherIcons[weather]);
    }
    const revision = getFarmAssetRevision();
    const skin = (this.overlay.dataset.skin ?? '') + '/' + revision;
    if (skin !== this.paintedSkin) {
      syncFarmSkin(this.overlay);
      for (const picker of this.pickers) picker.refreshArt();
      this.paintedSkin = skin;
    }
    const buildings = new Map<string, BuildingId>();
    const uses = new Map<string, LandUse>();
    for (const id of this.cells.keys()) {
      const building = visit ? visit.buildings?.[id] : this.farmScene.getBuilding(id);
      if (building) buildings.set(id, building);
      uses.set(id, building ? 'grass'
        : (visit ? this.visitPlots.get(id)?.view : this.farmScene.getPlot(id))?.soil ?? idleLand(id));
    }
    const hasPool = theme.id === 'pond' || theme.id === 'beach';
    const villageKey = hasPool + '/' + [...buildings].map(([id, kind]) => id + ':' + kind).join('|');
    const villageChanged = this.villageKey !== villageKey;
    if (villageChanged) {
      const reserved = this.spots.map(({ area }) => area);
      if (hasPool) reserved.push(poolArea(w, this.field));
      this.sites = layoutVillageSites(this.field, w, this.cells, buildings, reserved);
      this.lanes = gardenLanes(this.field, this.cells, this.sites.map(({ gate }) => gate));
      this.villageKey = villageKey;
    }
    const terrainKey = [...uses.values()].join('|');
    if (villageChanged || this.paintedTheme !== theme.id || this.paintedAssets !== revision || this.terrainKey !== terrainKey) {
      this.paintScenery(theme,uses);
      this.terrainKey = terrainKey;
      this.paintedAssets = revision;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.scenery, 0, 0);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    drawYardLandmarks(ctx, this.spots, now, motion, this.yardEffects);
    drawFarmAtmosphere(ctx, w, this.field, theme.id, motion ? now : 0);
    if (night || rain) {
      const twilight = ctx.createLinearGradient(0,0,0,h);
      twilight.addColorStop(0,'rgba(29,43,81,.59)');
      twilight.addColorStop(.66,'rgba(42,49,81,.38)');
      twilight.addColorStop(1,'rgba(48,52,75,.33)');
      ctx.fillStyle = night ? twilight : 'rgba(83,114,123,.14)';
      ctx.fillRect(0, 0, w, h);
    }

    const inspect = this.hoverKey || this.keys.value;
    const rainSoil: FarmRect[] = [];
    for (const [id, spring] of this.brush) {
      if (now - spring.at >= 650) this.brush.delete(id);
    }
    const allLabels = this.labels || this.altHeld || document.activeElement === this.keys;
    for (const key of this.displayedLayout().keys) {
      const cell = this.cells.get(key.id)!;
      const friendPlot = this.visitPlots.get(key.id);
      const plot = visit ? friendPlot?.view : this.farmScene.getPlot(key.id);
      const spring = motion ? this.brush.get(key.id) : undefined;
      const age = spring ? Math.max(0, now - spring.at) : 0;
      const lean = spring ? spring.force * Math.sin(age * 0.026) * Math.exp(-age / 186) : 0;
      drawPlotLife(ctx, cell, plot, visit ? undefined : this.farm.getEffect(key.id), now, true, true, motion, lean, rain);
      if (plot) {
        if (rain) rainSoil.push(cell);
        if (friendPlot?.snapshot.stolenBy.length) {
          ctx.beginPath();
          ctx.arc(cell.x + cell.w - 8, cell.y + 8, 3, 0, 2 * Math.PI);
          ctx.fillStyle = '#806549';
          ctx.fill();
        }
        if (night && plot.crop.trait === 'night-glow' && ['growing', 'ripe'].includes(plotStage(plot))) {
          const glow = 0.5 + 0.5 * Math.sin((motion ? now : 0) / 440 + cell.x * 0.1);
          ctx.save();
          ctx.globalAlpha = 0.53 + glow * 0.44;
          ctx.beginPath();
          ctx.arc(cell.x + cell.w * 0.74, cell.y + cell.h * 0.24,
            Math.max(0.1, Math.min(cell.w, cell.h) * (0.047 + 0.032 * glow)), 0, Math.PI * 2);
          ctx.fillStyle = '#fff1a5';
          ctx.fill();
          ctx.restore();
        }
      }
    }
    paintVillageGround(ctx, this.sites);
    // Each miniature stands on its assigned grass plot and shares the farmer depth order.
    // Freeze only the picture during a manual night preview. The real farm keeps its own clock.
    if (this.previewWeather !== 'night' || visit) this.previewSleep = null;
    else if (this.previewSleep?.revision !== this.farmScene.topologyRevision) {
      this.previewSleep = { at: now, revision: this.farmScene.topologyRevision, farmers: this.farmScene.getFarmers() };
    }
    const farmers = visit ? [] : (this.previewSleep?.farmers ?? this.farmScene.getFarmers())
      .map(farmer => projectFarmer(farmer, this.cells))
      .filter(pose => pose !== null).sort((a, b) => a.y - b.y);
    let nextFarmer = 0;
    for (const { key, cell, type } of this.sites) {
      while (!night && nextFarmer < farmers.length && farmers[nextFarmer].y < villageBuildingDepth(cell)) {
        drawFarmer(ctx, farmers[nextFarmer++], false, motion);
      }
      const age = motion && !visit ? now - this.farm.getBuildingPress(key) : Infinity;
      drawVillageBuilding(ctx, cell, type, motion ? now + cell.x * 4 : 0, age, night,
        visit ? 1 : this.farm.getBlueprintLevel(type));
    }
    if (!night) while (nextFarmer < farmers.length) drawFarmer(ctx, farmers[nextFarmer++], false, motion);
    if (!visit && this.mode === 'build') {
      const preview = BUILDING_BY_ID.get(this.building.value);
      if (preview && preview.id !== 'cottage') {
        ctx.save();
        for (const id of this.farm.getBuildingRange(this.keys.value, preview.id)) {
          const cell = this.cells.get(id);
          if (!cell || buildings.has(id)) continue;
          traceLand(ctx, cell);
          ctx.fillStyle = 'rgba(128, 241, 222, .14)';
          ctx.fill();
          ctx.strokeStyle = '#216757';
          ctx.lineWidth = 2.8;
          ctx.stroke();
          ctx.strokeStyle = '#befbe6';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    for (const key of this.displayedLayout().keys) {
      const cell = this.cells.get(key.id)!;
      const plot = visit ? this.visitPlots.get(key.id)?.view : this.farmScene.getPlot(key.id);
      if (key.id === this.hoverKey || key.id === this.keys.value) {
        traceLand(ctx, cell);
        ctx.strokeStyle = key.id === this.keys.value ? '#ffe299' : '#fff0bd';
        ctx.lineWidth = key.id === this.keys.value ? 2.25 : 1.6;
        ctx.stroke();
      }
      const planKey = !visit && this.mode === 'plant' && key.id === this.keys.value && !plot;
      if (!allLabels && key.id !== this.hoverKey && !planKey) continue;
      const fontSize = Math.max(8, Math.min(13, cell.h * 0.23));
      ctx.font = '750 ' + fontSize + 'px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const label = planKey ? key.bubble || key.label : key.label || key.bubble;
      const x = cell.x + Math.max(6, Math.min(9, cell.w * 0.19));
      const y = cell.y + cell.h - 6;
      const labelWidth = Math.max(10, cell.w - 11);
      ctx.strokeStyle = plot ? '#f7dfb8' : '#e2e4b9';
      ctx.lineWidth = fontSize * 0.18;
      ctx.strokeText(label, x, y, labelWidth);
      ctx.fillStyle = plot ? '#483224' : '#35482c';
      ctx.fillText(label, x, y, labelWidth);
    }
    drawFarmAsset(ctx, getThemeAssetSlot(theme.id, 'foreground'), 0, 0, w, h);
    if (night) {
      ctx.fillStyle = 'rgba(49,54,85,.15)';
      ctx.fillRect(0,0,w,h);
      const house = this.spots.find(s => s.kind === 'greenhouse')?.area;
      if (house && house.w > 0 && house.h > 0) {
        lamplight(ctx,house.x+house.w*.51,house.y+house.h*.67,house.w*.42,.45);
      }
    }
    for (const { gate, cell, type } of this.sites) {
      if (type === 'cottage' && cell.h > 26) {
        drawRoadProp(ctx, { kind: 'lamp', x: gate.x + cell.h * .49, y: gate.y + cell.h * .06 }, night, cell.h * .76);
      }
    }
    drawFarmAmbientLife(ctx, w, this.field, theme.id, motion ? now : 0, weather);
    for (const [id, until] of this.caughtInsects) if (now >= until) this.caughtInsects.delete(id);
    this.insects = yardVisitors(w, this.field, motion ? now : 0, night, rain).filter(({ id }) => !this.caughtInsects.has(id));
    for (const visitor of this.insects) drawYardVisitor(ctx, visitor, motion ? now : 0);
    if (rain) drawFarmRain(ctx, w, h, this.field, rainSoil, motion ? now : 0);
    if (this.lastPointer && !this.hoverKey) this.updateYardHover(this.yardAt(this.lastPointer));
    if (this.yardHover?.kind === 'spot') drawYardFocus(ctx, this.yardHover.spot.area);
    this.yardEffects = this.yardEffects.filter(({ at }) => now - at < 1250);
    for (const effect of this.yardEffects) drawYardEffect(ctx, effect, now, motion);

    const store = this.farm.getStorageStatus();
    const notice = store.issue ? storageText(store) : '';
    if (this.storageNote.textContent !== notice) this.storageNote.textContent = notice;
    this.storageNote.hidden = !notice;
    this.storageNote.dataset.state = store.state;
    if (visit) {
      this.updateVisitText(visit, inspect, theme.name);
      return;
    }
    drawFarmVisitors(ctx, this.farm, { ...this.field, h: this.field.h + 41 }, this.cells, now, true);
    drawFarmDecoration(ctx, this.farm.getDecoration(), w * 0.63, h - 13, 27);
    if (night) drawSleepingFarmers(ctx, farmers, this.previewSleep ? now - this.previewSleep.at : this.farm.getNightElapsed(), false, motion);
    const batch = this.farm.getBatch();
    if (batch) {
      const label = batch.label;
      drawFarmFeedback(ctx, label, w * 0.5, this.field.y - 26, 19, 1 - (now - batch.at) / 1100);
    }
    this.updateText(inspect);
    const letter = this.farm.getLetterState();
    this.paw.hidden = !letter.available || letter.state !== '';
    this.letter.hidden = letter.state !== 'ready';
  }

  private paintScenery(theme: ReturnType<FarmGame['getTheme']>, uses: ReadonlyMap<string,LandUse>): void {
    const ctx = this.scenery.getContext('2d')!;
    const { w, h } = this.bounds;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const meadow = getFarmImage(getThemeAssetSlot('basic','background-topdown'));
    drawFarmScenery(ctx, w, h, this.field, theme, meadow, this.spots.map(({ area }) => area));
    paintFieldBank(ctx, this.field, this.cells, this.tile);
    paintGardenLanes(ctx, this.field, this.cells, this.lanes);
    paintFields(ctx, this.cells, uses);
    this.paintedTheme = theme.id;
  }

  private updateText(id: string): void {
    const ready = this.farm.canPlay();
    const ripe = this.farm.getRipeCount();
    syncText(this.coins, String(this.farm.getCoins()));
    syncText(this.ripe, String(ripe));
    this.harvestButton.disabled = !ready || !ripe;
    const key = this.keys.value;
    const building = BUILDING_BY_ID.get(this.farmScene.getBuilding(key) ?? '');
    const plot = this.farmScene.getPlot(key);
    const stage = plot && plotStage(plot);
    const art = building ? this.buildingArt(building.id) : this.plotArtwork(plot, key);
    const level = building && this.farm.getBlueprintLevel(building.id);
    const metadata = building && level ? buildingEffect(building.id, level, this.mode === 'build') : (plot && stage ? this.ownPlotMeta(key, plot, stage)
      : this.mode === 'plant' ? '为此地块规划下一茬作物。'
      : this.mode === 'build' ? '选择图纸来建造建筑。' : '敲键或点地播种。');
    this.showPlotContext(art, building ? `${building.name} Lv.${level}` : plot?.crop.name ?? '空地', metadata, stage);
    const action = building ? '互动建筑' : !plot ? '点击播种'
      : stage === 'ripe' ? '点击收获' : stage === 'wilted' ? '点击复苏' : '点击浇水';
    syncText(this.plotActionLabel, action);
    this.plotAction.disabled = !ready || !this.cells.has(key);
    this.setHoverDetail(id === key ? '' : this.ownPlotText(id));
    const isCottage = building?.id === 'cottage' && this.mode === 'view';
    this.buildingDetail.hidden = !isCottage;
    if (isCottage) {
      syncText(this.buildingDetail.querySelector('span')!, `${cottageSummary(this.farm, key)}。 ${cottageRate}。 ${cottagePrice}。`);
    }
    if (this.mode === 'build') this.updateBuildControls();
    if (this.mode === 'plant') this.updatePlanControls();
  }

  private buildingArt(id: BuildingId): FarmUiArt {
    return { slot: `building:${id}`, icon: 'hammer' };
  }

  private plotArtwork(plot: Readonly<PlotState> | undefined, key: string): FarmUiArt {
    if (plot) return { slot: `crop:${plot.crop.id}:ripe`, icon: 'sprout' };
    const soil = this.visit ? 'basic' : this.farm.getPlan(key).soil;
    return { slot: `soil:${soil}:surface`, icon: 'soil', surface: true };
  }

  private showPlotContext(art: FarmUiArt, name: string, metadata: string, stage?: keyof typeof stageNames): void {
    paintFarmUiArt(this.plotIcon, art);
    syncText(this.plotName, name);
    syncText(this.plotMeta, metadata);
    this.plotMeta.hidden = !metadata;
    this.stageLabel.hidden = !stage;
    if (stage) {
      this.stageLabel.dataset.stage = stage;
      syncText(this.stageLabel, stageNames[stage]);
    }
    const keyLength = this.keys.selectedOptions[0]?.text.length ?? 3;
    const width = `${Math.max(5.5, keyLength * 1.04 + 1.65)}ch`;
    if (this.keys.style.inlineSize !== width) this.keys.style.inlineSize = width;
  }

  private ownPlotMeta(id: string, plot: Readonly<PlotState>, stage: keyof typeof stageNames): string {
    const soil = (SOIL_BY_ID.get(plot.soil) ?? SOILS[0]).name;
    const details: string[] = [soil];
    if (plot.quality !== 'normal') details.push(QUALITY_INFO[plot.quality].variant);
    if (stage === 'wilted') details.push(`再浇 ${DIFFICULTIES[plot.crop.difficulty].revive - plot.revive} 次复苏`);
    else if (stage === 'ripe') {
      details.push(`剩余保鲜 ${Math.ceil(plot.fresh * this.farm.getFreshMultiplier() / 60_000)} 分钟`);
    } else {
      const water = Math.floor(plot.water * 10 + 1e-6) / 10;
      details.push(`进度 ${Math.floor(plot.water / plot.crop.water * 100)}% · ${water}／${plot.crop.water} 水点`);
    }
    const preview = this.farm.getWaterPreview(id);
    if (preview) {
      details.push(`敲键 ×${+preview.key.toFixed(2)} · 点浇 ×${+preview.click.toFixed(2)}`);
      if (preview.partner) details.push(`搭档 +${preview.partner}%`);
    }
    const fragrance = this.farm.getFragranceBonus(id), habitat = this.farm.getHabitatBonus(id);
    if (this.farm.nearBuilding(id, 'windmill')) details.push('风车灌溉');
    if (preview && this.farm.nearBuilding(id, 'well')) details.push('井水补给');
    if (this.farm.nearBuilding(id, 'doghouse')) details.push('狗窝守护');
    if (plot.crop.category === 'flower' && this.farm.nearBuilding(id, 'beehive')) details.push('蜂箱授粉');
    if (fragrance) details.push(`邻键花香 +${fragrance}%`);
    if (habitat) details.push(`睡莲环境 +${habitat}%`);
    return details.join(' · ');
  }

  private ownPlotText(id: string): string {
    const key = this.getLayout().keys.find((entry) => entry.id === id);
    const name = key?.bubble || key?.label || id;
    const plot = this.farmScene.getPlot(id);
    const building = BUILDING_BY_ID.get(this.farmScene.getBuilding(id) ?? '');
    if (building) {
      const level = this.farm.getBlueprintLevel(building.id);
      return `${name} · ${building.name} Lv.${level} · ${buildingEffect(building.id, level, true)}`;
    }
    return plot ? name + ' · ' + plot.crop.name + ' · ' + stageNames[plotStage(plot)] : name + ' · 空地';
  }

  private updateVisitText(visit: FarmSnapshot, inspect: string, theme: string): void {
    const cooldown = Math.ceil(visit.stealCooldownMs / 1000);
    const totals = `${theme}庭院 · 今日可浇 ${visit.waterLeft} 次` + (cooldown ? ` · 偷菜冷却 ${cooldown} 秒` : '');
    syncText(this.hud, totals);
    const key = this.keys.value;
    const plot = this.visitPlots.get(key);
    const selected = plot?.snapshot;
    const building = BUILDING_BY_ID.get(visit.buildings?.[key] ?? '');
    const label = selected?.stage === 'ripe' ? '偷取一份（入库）' : selected?.stage === 'wilted' ? '帮忙复苏' : '帮忙浇水';
    syncText(this.visitActionLabel, label);
    this.visitButton.disabled = !this.farm.canPlay() || this.visitBusy
      || !(selected && (selected.stage === 'ripe' ? selected.canSteal : selected.canWater));
    const art = building ? this.buildingArt(building.id) : this.plotArtwork(plot?.view, key);
    this.showPlotContext(art, building?.name ?? plot?.view.crop.name ?? '空地',
      selected ? this.visitPlotHint(selected) : building?.description ?? '这个地块还没有种植', selected?.stage);
    this.setHoverDetail(inspect === key ? '' : this.visitPlotText(inspect));
  }

  private visitPlotText(id: string): string {
    const key = this.displayedLayout().keys.find((entry) => entry.id === id);
    const name = key?.bubble || key?.label || id;
    const building = BUILDING_BY_ID.get(this.visit?.buildings?.[id] ?? '');
    if (building) return name + ' · ' + building.name + ' · ' + building.description;
    const plot = this.visitPlots.get(id);
    return plot
      ? `${name} · ${SOIL_BY_ID.get(plot.snapshot.soil)?.name ?? SOILS[0].name} · ${plot.view.crop.name} · ${stageNames[plot.snapshot.stage]} · ${this.visitPlotHint(plot.snapshot)}`
      : name + ' · 空地';
  }

  private setHoverDetail(hover: string): void {
    syncText(this.hoverDetail, hover);
    this.hoverDetail.hidden = !hover;
  }
}
