import './farm.css';
import './farmLedger.css';
import { FarmShelf } from './farmShelf';
import { farmUiIcon as icon, type FarmUiIcon } from './farmUiIcons';
import {
  BUILDING_BY_ID, BOUQUET, COTTAGE_ECONOMY, CROP_BY_ID, DIFFICULTIES, HARVEST_QUALITIES, MAX_WAREHOUSE_TIER, MERGE_MILESTONES,
  ORDER_TIP, PARTNER_PERCENT, PLANT_FILTERS, QUALITY_INFO, THEMES, type HarvestQuality, type PlantFilter,
} from './farmCatalog';
import { MAX_FARM_SAVE_SIZE, type FarmGame } from './farm';
import { earnedSocialMedals, SOCIAL_MEDALS, type FarmSnapshot, type FarmSocialSession,
  type FriendSummary, type SocialEventLog, type SocialStanding } from './farmSocial';
import { drawCropSprite } from './farmArt';
import { getCropThumbUrl, getFarmAssetRevision, getFarmImage, syncFarmSkin } from './farmSprites';
import { FarmWarehouseView } from './farmWarehouse';
import { cottageSummary, farmActionMessage, handbook, storageText } from './farmInfo';

const tabs = { shop: '商店', inventory: '仓库', orders: '周订单', album: '图鉴', friends: '好友', stats: '统计' } as const;
const tabIcons: Record<keyof typeof tabs, FarmUiIcon> = { shop: 'stall', inventory: 'crate', orders: 'plan', album: 'book', friends: 'friends', stats: 'stats' };
const catalogs = { crops: '作物', soils: '土地', buildings: '建筑图纸', extras: '主题与道具' } as const;
const farmActions = new Set(['shake-tree', 'crop', 'soil', 'theme', 'blueprint', 'upgrade-blueprint', 'item', 'order', 'deliver', 'auto-sell',
  'sell-stock', 'sell-all', 'craft-bouquet', 'decorate', 'crate-drop', 'crate-collect', 'crate-sell-high', 'crate-sell-all']);
type Tab = keyof typeof tabs;
type Catalog = keyof typeof catalogs;
type CardIcon = { kind: 'crop' | 'soil' | 'theme' | 'item' | 'decoration' | 'building'; id: string; placeholder?: string; color?: string };

interface PanelOptions {
  openFarm: () => void;
  social: FarmSocialSession;
  visitFarm: (snapshot: FarmSnapshot) => void;
  testFriendCode?: string;
  embedded?: boolean;
  onToggle?: (open: boolean) => void;
}

export class FarmPanel {
  private panel = document.createElement('section');
  private saveFileInput = document.createElement('input');
  private launcher: HTMLButtonElement | null = null;
  private tab: Tab = 'shop';
  private catalog: Catalog = 'crops';
  private message = '';
  private orderMarkup = '';
  private shopRevision = '';
  private shelf: FarmShelf;
  private shade = document.createElement('div');
  private albumFilter: PlantFilter = 'all';
  private mergeQuality: HarvestQuality = 'normal';
  private previousFocus: HTMLElement | null = null;
  private updateTimer = 0;
  private socialBusy = false;
  private socialRefreshAt = 0;
  private socialRequest = 0;
  private socialReading = 0;
  private warehouse: FarmWarehouseView;
  private warehouseExpanded = false;
  private paintedSkin = '';

  constructor(private farm: FarmGame, private options: PanelOptions) {
    this.panel.className = 'kuro-farm-panel kuro-farm-surface--panel' + (options.embedded ? ' embedded' : '');
    this.panel.dataset.skin = 'paper';
    this.shelf = new FarmShelf(farm);
    this.shade.className = 'ledger-shade';
    this.shade.hidden = true;
    this.shade.addEventListener('click', () => this.close());
    this.warehouse = new FarmWarehouseView(farm, (item, milestone) => {
      const name = CROP_BY_ID.get(item.cropId)!.name;
      this.showMessage(milestone
        ? `新合成徽章：${QUALITY_INFO[item.quality].name}${name} Lv.${item.tier}${item.tier === MAX_WAREHOUSE_TIER ? '，满级闪耀！' : ''}`
        : `已合成 ${name} Lv.${item.tier}`);
      this.updateInventory();
    });
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-label', '农场手册');
    this.saveFileInput.type = 'file';
    this.saveFileInput.accept = '.json,application/json';
    this.saveFileInput.hidden = true;
    this.saveFileInput.addEventListener('change', () => {
      const file = this.saveFileInput.files?.[0];
      this.saveFileInput.value = '';
      if (file) this.importFile(file);
    });
    document.body.append(this.shade, this.panel, this.saveFileInput);

    if (!options.embedded) {
      this.launcher = document.createElement('button');
      this.launcher.type = 'button';
      this.launcher.className = 'kuro-farm-button';
      this.launcher.textContent = '键盘农场';
      this.launcher.addEventListener('click', () => this.options.openFarm());
      document.body.appendChild(this.launcher);
    }

    this.panel.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button');
      if (button) this.handleButton(button);
    });
    this.panel.addEventListener('submit', (event) => {
      const form = event.target as HTMLFormElement;
      const action = form.dataset.socialForm;
      if (!action) return;
      event.preventDefault();
      const input = form.querySelector('input')!;
      void this.handleSocial(action, input.value, input);
    });
    this.panel.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        const controls = [...this.panel.querySelectorAll<HTMLElement>('button:enabled, input:enabled, summary, select:enabled, [tabindex="0"]')]
          .filter(el => el.getClientRects().length && !el.closest('details:not([open]) > :not(summary)'));
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (this.warehouseExpanded) this.setWarehouseExpanded(false);
        else this.close();
      }
    });
    this.panel.addEventListener('input', (event) => {
      if (this.tab === 'inventory' && (event.target as Element).matches('[data-stock-quantity]')) this.updateInventory();
    });
  }

  isOpen(): boolean {
    return !this.panel.hidden;
  }

  open(): void {
    if (this.isOpen()) return;
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.shade.hidden = this.panel.hidden = false;
    this.message = '';
    this.render();
    this.options.onToggle?.(true);
    this.panel.querySelector<HTMLButtonElement>('[data-action="close"]')?.focus();
    this.updateTimer = window.setInterval(() => this.update(), 500);
  }

  close(): void {
    if (!this.isOpen()) return;
    window.clearInterval(this.updateTimer);
    this.warehouse.stop();
    this.setWarehouseExpanded(false);
    this.shade.hidden = this.panel.hidden = true;
    this.options.onToggle?.(false);
    this.previousFocus?.focus();
  }

  private handleButton(button: HTMLButtonElement): void {
    const { action, id } = button.dataset;
    if (!action || !this.isOpen()) return;
    if (action === 'close') {
      this.close();
      return;
    }
    if (action === 'shelf-select' || action === 'shelf-filter') {
      this.shelf.choose(action, id!);
      return;
    }
    if (action === 'crate-help') {
      const guide = this.panel.querySelector<HTMLElement>('#crate-guide')!;
      guide.hidden = !guide.hidden;
      button.setAttribute('aria-expanded', String(!guide.hidden));
      return;
    }
    if (action.startsWith('social-')) {
      void this.handleSocial(action, id ?? '', button);
      return;
    }
    if (farmActions.has(action) && !this.farm.canPlay()) {
      this.showMessage(this.farm.getStorageIssue());
      return;
    }
    if (action.startsWith('crate-')) {
      this.handleCrate(action);
      return;
    }
    const preserveScroll = action !== 'tab' && action !== 'catalog';
    switch (action) {
      case 'tab': if (this.tab === id) return; this.tab = id as Tab; this.message = ''; break;
      case 'catalog': this.catalog = id as Catalog; break;
      case 'shake-tree': {
        const coins = this.farm.shakeGardenTree();
        this.message = coins ? `果树掉落 ${coins} 金，今日搭档已激活` : '今天的果树没有掉落金币';
        break;
      }
      case 'crop': this.message = this.farm.buyCrop(id!).msg; break;
      case 'soil': this.message = this.farm.buySoil(id!).msg; break;
      case 'theme': this.message = this.farm.buyTheme(id!).msg; break;
      case 'blueprint': this.message = this.farm.buyBlueprint(id!).msg; break;
      case 'upgrade-blueprint': this.message = this.farm.upgradeBlueprint(id!).msg; break;
      case 'item': this.message = this.farm.buyItem(id!).msg; break;
      case 'order': this.message = this.farm.acceptOrder(Number(id)).msg; break;
      case 'deliver': this.message = this.farm.deliverOrder(Number(id)).msg; break;
      case 'album-filter': this.albumFilter = id as PlantFilter; break;
      case 'merge-quality': this.mergeQuality = id as HarvestQuality; break;
      case 'auto-sell': {
        if (!this.farm.canPlay()) break;
        const enabled = !this.farm.getInventory().autoSell;
        this.farm.setAutoSell(enabled);
        this.message = enabled ? '先留够已接订单所需作物，其余自动卖出' : '收获时将放入仓库';
        break;
      }
      case 'sell-stock': this.sellSelectedStock(); break;
      case 'sell-all': this.message = this.farm.sellAllStock().msg; break;
      case 'craft-bouquet': this.message = this.farm.craftBouquet().msg; break;
      case 'decorate':
        if (this.farm.canPlay()) {
          this.farm.setDecoration(id ?? '');
          this.message = id ? '已摆放装饰' : '已收起装饰';
        }
        break;
      case 'export-save': this.exportFile(this.farm.getRecoverySave()); break;
      case 'export-recovery': {
        const raw = this.farm.getRecoverySave();
        if (raw !== null) this.exportFile(raw);
        break;
      }
      case 'retry-save': this.message = this.farm.retryStorage().msg; break;
      case 'import-save':
        if (!this.farm.getStorageStatus().canImport) this.showMessage(this.farm.getStorageIssue());
        else this.saveFileInput.click();
        return;
    }
    if (farmActions.has(action)) this.message = farmActionMessage(this.farm, this.message);
    if (this.tab === 'inventory' && preserveScroll) {
      this.showMessage(this.message);
      this.update();
      return;
    }
    const top = preserveScroll ? this.panel.scrollTop : 0;
    const contentTop = preserveScroll ? this.panel.querySelector<HTMLElement>('[data-content]')?.scrollTop ?? 0 : 0;
    this.render();
    this.panel.scrollTop = top;
    this.panel.querySelector<HTMLElement>('[data-content]')!.scrollTop = contentTop;
    const replacement = [...this.panel.querySelectorAll<HTMLButtonElement>('button')].find((el) => el.dataset.action === action && el.dataset.id === id);
    if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
  }

  private sellSelectedStock(): void {
    const { id, quality, tier, quantity } = this.shelf.selection();
    const result = id === BOUQUET.id
      ? this.farm.sellBouquets(quantity)
      : this.farm.sellStock(id, quality, quantity, new Date(), tier);
    this.message = result.msg;
  }

  private showMessage(message: string): void {
    this.message = message;
    this.panel.querySelector('.kuro-farm-message')!.textContent = message;
  }

  private setWarehouseExpanded(expanded: boolean): void {
    this.warehouseExpanded = expanded;
    this.panel.classList.toggle('warehouse-expanded', expanded);
    const button = this.panel.querySelector<HTMLButtonElement>('[data-action=crate-expand]');
    if (button) {
      button.textContent = expanded ? '返回双页' : '放大木箱';
      button.setAttribute('aria-expanded', String(expanded));
    }
  }

  private handleCrate(action: string): void {
    if (this.tab !== 'inventory') return;
    if (farmActions.has(action)) this.warehouse.flush();
    switch (action) {
      case 'crate-expand': this.setWarehouseExpanded(!this.warehouseExpanded); break;
      case 'crate-drop': {
        const { id, quality, tier, quantity } = this.shelf.selection();
        this.showMessage(this.warehouse.drop(id, quality, tier, quantity).msg);
        break;
      }
      case 'crate-shake':
        if (!this.farm.canPlay()) return;
        this.warehouse.shake();
        this.showMessage('已摇晃木箱');
        break;
      case 'crate-collect': this.showMessage(this.farm.collectWarehouseItems().msg); break;
      case 'crate-sell-high': this.showMessage(this.farm.sellWarehouseItems(2).msg); break;
      case 'crate-sell-all': this.showMessage(this.farm.sellWarehouseItems(1).msg); break;
    }
    this.update();
  }

  private exportFile(raw: string | null): void {
    const url = URL.createObjectURL(new Blob([raw ?? this.farm.exportSave()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = raw === null ? 'kurocat-farm-backup.json' : 'kurocat-farm-recovery.json';
    this.panel.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    this.message = '已发起存档下载';
  }

  private importFile(file: File): void {
    const showResult = (message: string) => {
      this.message = message;
      if (this.isOpen()) this.render();
    };
    if (file.size > MAX_FARM_SAVE_SIZE) {
      showResult('存档文件超过 1 MB');
      return;
    }
    const prompt = this.farm.getRecoverySave() !== null
      ? '导入存档将替换当前农场进度。请先导出原始存档以便恢复。继续导入吗？'
      : '导入存档将替换当前农场进度。请先导出需要保留的进度。继续导入吗？';
    if (!window.confirm(prompt)) return;

    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') {
        showResult('无法读取所选存档文件');
        return;
      }
      showResult(this.farm.importSave(reader.result).msg);
    });
    reader.addEventListener('error', () => showResult('无法读取所选存档文件'));
    reader.readAsText(file);
  }

  private update(): void {
    if (this.tab === 'shop' && this.shopRevision !== this.getShopRevision()) {
      const content = this.panel.querySelector<HTMLElement>('[data-content]')!;
      const top = content.scrollTop;
      const focus = document.activeElement as HTMLElement | null;
      const action = focus?.dataset.action, id = focus?.dataset.id;
      const guide = content.querySelector<HTMLDetailsElement>('[data-farm-guide]');
      const guideFocused = guide?.contains(focus) ?? false;
      this.renderShop(content, guide?.open ?? false);
      this.paintedSkin = '';
      content.scrollTop = top;
      const replacement = guideFocused ? content.querySelector('summary')
        : action && focus && !focus.isConnected ? [...content.querySelectorAll('button')].find(b =>
          b.dataset.action === action && b.dataset.id === id) : null;
      replacement?.focus({ preventScroll: true });
    }
    this.updateArt();
    const storageStatus = this.panel.querySelector<HTMLElement>('[data-storage-status]')!;
    const storage = this.farm.getStorageStatus();
    const notice = storageText(storage);
    if (storageStatus.textContent !== notice) storageStatus.textContent = notice;
    storageStatus.dataset.state = storage.state;
    this.panel.querySelector<HTMLButtonElement>('[data-action=export-recovery]')!.hidden = !storage.hasRecovery;
    this.panel.querySelector<HTMLButtonElement>('[data-action=retry-save]')!.hidden = !storage.canRetry;
    const importButton = this.panel.querySelector<HTMLButtonElement>('[data-action=import-save]');
    if (importButton) importButton.disabled = !storage.canImport;
    const hud = this.panel.querySelector('.kuro-farm-hud');
    const text = this.farm.getCoins() + ' 金币 · ' + (this.tab === 'shop'
      ? '累计收获 ' + this.farm.getStats().harvests + ' 株' : this.farm.getRipeCount() + ' 成熟');
    if (hud && hud.textContent !== text) hud.textContent = text;
    const cottage = this.panel.querySelector('[data-cottage-income]');
    if (cottage) {
      const income = cottageSummary(this.farm);
      if (cottage.textContent !== income) cottage.textContent = income;
    }

    if (this.tab === 'inventory') this.updateInventory();
    if (this.tab === 'friends' && !this.socialBusy && !this.socialReading && Date.now() >= this.socialRefreshAt) {
      void this.refreshFriends();
    }
    if (this.tab === 'orders') {
      const rows = this.panel.querySelector('.kuro-farm-list');
      const content = this.orderCards();
      if (rows && this.orderMarkup !== content) {
        const focused = (document.activeElement as HTMLElement | null)?.dataset;
        rows.innerHTML = content;
        this.orderMarkup = content;
        if (focused?.id) [...rows.querySelectorAll<HTMLButtonElement>('button')]
          .find((button) => button.dataset.id === focused.id && button.dataset.action === focused.action)
          ?.focus({ preventScroll: true });
      }
    }
  }

  private render(): void {
    const guideOpen = this.panel.querySelector<HTMLDetailsElement>('[data-farm-guide]')?.open ?? false;
    if (this.tab !== 'inventory') {
      this.warehouse.stop();
      this.setWarehouseExpanded(false);
    }
    this.paintedSkin = '';
    this.panel.dataset.page = this.tab;
    this.panel.innerHTML = `
      <div class="ledger-binding" aria-hidden="true"></div>
      <header class="ledger-header">
        <h2 class="ledger-sign">${icon('paw')} 农场手册</h2>
        <nav class="ledger-tabs" aria-label="农场手册">${(Object.keys(tabs) as Tab[]).map(id =>
          `<button type="button" data-action="tab" data-id="${id}" aria-pressed="${id === this.tab}">${icon(tabIcons[id])}${tabs[id]}</button>`).join('')}</nav>
        <button type="button" class="ledger-close" data-action="close" aria-label="关闭农场手册">${icon('close')}</button>
      </header>
      <div class="kuro-farm-content-slot" data-content></div>
      <footer class="ledger-footer">
        <span class="kuro-farm-hud" data-hud-slot></span>
        <p class="kuro-farm-message" role="status"></p>
        <p class="kuro-farm-note kuro-farm-storage" data-storage-status></p>
        <button type="button" data-action="export-recovery" hidden>导出原始存档</button>
        <button type="button" data-action="retry-save" hidden>重试存档</button>
      </footer>`;
    this.panel.querySelector('.kuro-farm-message')!.textContent = this.message;
    const content = this.panel.querySelector<HTMLElement>('[data-content]')!;
    if (this.tab === 'shop') this.renderShop(content, guideOpen);
    else if (this.tab === 'inventory') this.renderInventory(content);
    else if (this.tab === 'orders') {
      this.orderMarkup = this.orderCards();
      content.innerHTML = `<p class="kuro-farm-note">每周一刷新。两种 Lv.1 植物各 3 株，优先扣普通品质。按本次交付时的售价结算，另加 ${ORDER_TIP} 金小费。自动卖出会先为已接订单留够作物，手动出售和合成仍会消耗库存。</p><div class="kuro-farm-list">` + this.orderMarkup + '</div>';
    } else if (this.tab === 'album') this.renderAlbum(content);
    else if (this.tab === 'friends') this.renderFriends(content);
    else this.renderStats(content);
    this.update();
  }

  private tabButton(action: string, id: string, label: string, active: string): string {
    return '<button type="button" data-action="' + action + '" data-id="' + id + '" aria-pressed="' + (id === active) + '">' + label + '</button>';
  }

  private iconSlot({ kind, id, placeholder = '', color }: CardIcon): string {
    return `<span class="kuro-farm-icon-slot" aria-hidden="true" data-icon-kind="${kind}" data-icon-id="${id}" data-placeholder="${placeholder}"`
      + (color ? ` style="--farm-icon-color:${color}"` : '') + `>${placeholder}</span>`;
  }

  private updateArt(): void {
    const revision = (this.panel.dataset.skin ?? '') + '/' + getFarmAssetRevision();
    if (revision === this.paintedSkin) return;
    this.paintedSkin = revision;
    syncFarmSkin(this.panel);
    for (const slot of this.panel.querySelectorAll<HTMLElement>('.kuro-farm-icon-slot')) {
      const { iconKind, iconId } = slot.dataset;
      const building = iconKind === 'building' && BUILDING_BY_ID.get(iconId ?? '');
      const url = building ? getFarmImage(`building:${building.id}`)?.src
        : iconKind === 'crop' ? getCropThumbUrl(iconId!) : getFarmImage(`icon:${iconKind}:${iconId}`)?.src;
      if (url) {
        const image = document.createElement('img');
        image.alt = '';
        image.src = url;
        slot.replaceChildren(image);
      } else if (iconKind === 'crop') {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d')!;
        ctx.translate(32, 32);
        drawCropSprite(ctx, iconId!, 1, 54);
        slot.replaceChildren(canvas);
      } else {
        slot.textContent = slot.dataset.placeholder ?? slot.textContent;
      }
    }
  }

  private card(name: string, description: string, action: string, id: string, label: string, disabled = false, icon?: CardIcon): string {
    const slot = icon ? this.iconSlot(icon) : '';
    const button = `<button type="button" data-action="${action}" data-id="${id}"${disabled ? ' disabled' : ''}>${label}</button>`;
    return `<div class="kuro-farm-card kuro-farm-surface--card${icon ? ' kuro-farm-catalog-card' : ''}">${slot}`
      + `<div class="kuro-farm-card-copy"><strong>${name}</strong><small>${description}</small></div>`
      + (icon ? `<div class="kuro-farm-card-actions">${button}</div>` : button) + '</div>';
  }

  private getShopRevision() {
    const { coins, harvests } = this.farm.getStats();
    return [coins, harvests, new Date().toDateString(), this.farm.canPlay()].join('/');
  }

  private renderShop(content: HTMLElement, guideOpen: boolean): void {
    this.shopRevision = this.getShopRevision();
    const shop = this.farm.getShopState();
    const { coins, harvests } = this.farm.getStats();
    const partner = this.farm.getDailyPartner();
    const hot = shop.crops.filter(c => c.hot).map(c => `${c.name} ${c.sale} 金`).join('、');
    const hasStar = shop.soils.some(soil => soil.id === 'star' && soil.owned);
    const offer = (item: { price: number; harvests?: number; difficulty?: string }): [string, boolean] => {
      const missing = [];
      if (item.difficulty === 'rare' && !hasStar) missing.push('先买星露土');
      if (item.harvests && item.harvests > harvests) missing.push(`还需收 ${item.harvests - harvests} 株`);
      if (item.price > coins) missing.push(`差 ${item.price - coins} 金`);
      return [[item.price + ' 金', ...missing].join(' · '), missing.length > 0 || !this.farm.canPlay()];
    };
    const unlocked: [string, boolean] = ['已解锁', true];
    const nav = Object.entries(catalogs).map(([id, label]) => this.tabButton('catalog', id, label, this.catalog)).join('');
    let cards: string;
    if (this.catalog === 'crops') {
      cards = shop.crops.map((crop) => {
        let description = PLANT_FILTERS[crop.category] + ' · ' + DIFFICULTIES[crop.difficulty].name
          + ' · ' + crop.water + ' 水点 · ' + (crop.hot ? '<b class="farm-hot">热销</b> ' : '')
          + `今日普通售价 ${crop.sale} 金`;
        if (crop.harvests && !crop.owned) description += ' · 累计收 ' + crop.harvests + ' 株';
        if (crop.difficulty === 'rare') description += ' · 星露土';
        if (crop.trait === 'water-loving') description += ' · 湿润土与池塘增益';
        if (crop.trait === 'night-glow') description += ' · 星夜发光';
        return this.card(crop.name, description, 'crop', crop.id, ...(crop.owned ? unlocked : offer(crop)), { kind: 'crop', id: crop.id });
      }).join('');
    } else if (this.catalog === 'soils') {
      cards = shop.soils.map((soil) => {
        const requirement = soil.harvests && !soil.owned ? ' · 累计收 ' + soil.harvests + ' 株' : '';
        return this.card(soil.name, soil.description + requirement, 'soil', soil.id, ...(soil.owned ? unlocked : offer(soil)), { kind: 'soil', id: soil.id, color: soil.top });
      }).join('');
    } else if (this.catalog === 'buildings') {
      cards = shop.buildings.map(b => {
        const description = b.id === 'cottage' ? b.description
          + `。每座提供一个岗位，每 ${COTTAGE_ECONOMY.cycleMs / 60000} 分钟得 ${COTTAGE_ECONOMY.coinsPerCycle} 金。增建每座 ${COTTAGE_ECONOMY.additionalBuildCost} 金`
          : b.description;
        const next = b.upgrade;
        const name = b.owned ? `${b.name} · Lv.${b.level}` : b.name;
        const hint = next ? `<br><b class="farm-blueprint-next">Lv.${next.level} · ${next.effect}</b>` : '';
        const button: [string, boolean] = !b.owned ? offer(b) : !next ? ['图纸已满级', true]
          : [`升级图纸 · ${next.cost} 金` + (coins < next.cost ? ` · 差 ${next.cost - coins} 金` : ''), coins < next.cost || !this.farm.canPlay()];
        return this.card(name, description + hint, b.owned ? 'upgrade-blueprint' : 'blueprint', b.id, ...button,
          { kind: 'building', id: b.id, placeholder: b.symbol });
      }).join('');
    } else {
      cards = shop.themes.map((theme) => this.card(theme.name, theme.id === 'pond' ? '睡莲水点 +20%，与湿润土合计 +40%' : '庭院外观', 'theme', theme.id,
        ...(theme.owned ? [theme.active ? '使用中' : '切换', theme.active] as [string, boolean] : offer(theme)),
        { kind: 'theme', id: theme.id, placeholder: theme.emoji })).join('');
      cards += shop.items.map((item) => this.card(item.name, item.description, 'item', item.id,
        ...(item.owned ? ['已拥有', true] as [string, boolean] : offer(item)), { kind: 'item', id: item.id, placeholder: item.emoji })).join('');
    }
    const guide = handbook(this.farm.getCottageJobStatus().limit)
      .map(([title, detail]) => `<div><dt>${title}</dt><dd>${detail}</dd></div>`).join('');
    content.innerHTML = `<details class="kuro-farm-guide" data-farm-guide${guideOpen ? ' open' : ''}><summary>玩法指南</summary><dl>${guide}</dl></details>`
      + `<div class="farm-partner" data-active="${partner.active}"> ${this.iconSlot({ kind: 'crop', id: partner.crop.id })}<div><strong>今日搭档 · ${partner.crop.name}</strong>
        <small>与其他品种相邻种植，双方敲键和点浇水量 +${PARTNER_PERCENT}%，同格只加一次。</small></div>
        <div class="farm-hot"><strong>今日热销</strong><small>${hot}</small></div>
        <button type="button" data-action="shake-tree" ${partner.active || !this.farm.canPlay() ? 'disabled' : ''}>${partner.active ? '已激活至午夜' : '摇树激活 ＋3 金'}</button></div>`
      + '<nav class="kuro-farm-row kuro-farm-tabs" aria-label="商店分类">' + nav + '</nav>'
      + (this.catalog === 'buildings' ? '<p class="kuro-farm-note">图纸升至 Lv.3 后满级，同类建筑共享等级，拆除后保留。多座覆盖不重复加成。</p><p class="kuro-farm-note" data-cottage-income></p>' : '')
      + '<div class="kuro-farm-catalog-grid">' + cards + '</div>';
  }

  private renderInventory(content: HTMLElement): void {
    this.shelf.mount(content, this.warehouse.element);
    this.setWarehouseExpanded(this.warehouseExpanded);
    this.warehouse.start();
  }

  private updateInventory(): void {
    this.shelf.update();
  }

  private orderCards(): string {
    return this.farm.previewOrders().map((order, index) => {
      const names = order.crops.map((id) => CROP_BY_ID.get(id)?.name ?? '');
      const stocks = order.crops.map((id) => this.farm.countStock(id));
      const progress = order.progress.map((count, i) => {
        const needed = 3 - count;
        if (!needed) return names[i] + ' 已交付';
        return `${names[i]} ${Math.min(stocks[i], needed)}／${needed} ${stocks[i] >= needed ? '备齐' : '还差 ' + (needed - stocks[i]) + ' 株'}`;
      }).join(' · ');
      const reward = this.farm.getOrderReward(order);
      const quote = reward === null ? '' : ` · 可得 ${reward} 金`;
      return this.card(names.join('与') + quote, progress, order.accepted ? 'deliver' : 'order', String(index),
        order.complete ? '已完成' : order.accepted ? '一键交付' : '接单', order.complete || (order.accepted && reward === null));
    }).join('');
  }

  private renderAlbum(content: HTMLElement): void {
    const album = this.farm.getAlbum().filter(({ crop }) => this.albumFilter === 'all' || crop.category === this.albumFilter);
    const unlocked = album.filter((entry) => entry.count > 0).length;
    const decorations = this.farm.getDecorations();
    const equipped = this.farm.getDecoration();
    const collected = album.map(({ crop, count, qualities }) => {
      const best = this.farm.getMergeRecord(crop.id, this.mergeQuality);
      const medals = MERGE_MILESTONES.map(tier => {
        const earned = best >= tier;
        return `<span class="merge-medal" data-tier="${tier}" data-earned="${earned}" aria-label="${QUALITY_INFO[this.mergeQuality].name}${crop.name} Lv.${tier} ${earned ? '已达成' : '未达成'}" title="Lv.${tier} ${earned ? '已达成' : '未达成'}"><span aria-hidden="true">✦</span>Lv.${tier}</span>`;
      }).join('');
      return '<div class="kuro-farm-card kuro-farm-catalog-card kuro-farm-surface--card">'
      + this.iconSlot({ kind: 'crop', id: crop.id }) + '<div class="kuro-farm-card-copy"><strong>' + crop.name + '</strong><small>'
      + (count ? '已收获 ' + count + ' 株' : '待首次收获') + ' · ' + (count < 10 ? '摆件 ' + count + '／10' : '摆件已获得')
      + '</small></div><small class="kuro-farm-card-actions">' + HARVEST_QUALITIES.map((quality) =>
        `<span class="kuro-farm-quality" data-seen="${qualities.includes(quality)}">${QUALITY_INFO[quality].variant} ${qualities.includes(quality) ? '已点亮' : '未点亮'}</span>`).join(' ')
      + `</small><div class="merge-medals" aria-label="${crop.name}合成里程碑">${medals}</div></div>`;
    }).join('');
    let display = decorations.map((item) => this.card(item.name, '', 'decorate', item.id, equipped === item.id ? '摆放中' : '摆放',
      equipped === item.id, { kind: CROP_BY_ID.has(item.id) ? 'crop' : 'decoration', id: item.id, placeholder: '✦' })).join('');
    if (equipped) display += this.card('当前装饰', '', 'decorate', '', '收起', false,
      { kind: CROP_BY_ID.has(equipped) ? 'crop' : 'decoration', id: equipped, placeholder: '✦' });
    const filters = Object.entries(PLANT_FILTERS).map(([id, label]) => this.tabButton('album-filter', id, label, this.albumFilter)).join('');
    const qualityFilters = HARVEST_QUALITIES.map(quality => this.tabButton('merge-quality', quality,
      QUALITY_INFO[quality].name, this.mergeQuality)).join('');
    const earned = album.reduce((total, { crop }) => total + MERGE_MILESTONES.filter(tier =>
      this.farm.getMergeRecord(crop.id, this.mergeQuality) >= tier).length, 0);
    content.innerHTML = '<nav class="kuro-farm-row kuro-farm-tabs" aria-label="植物分类">' + filters + '</nav>'
      + '<p class="kuro-farm-note">已点亮 ' + unlocked + '／' + album.length + ' 种。每种收满 10 株解锁摆件。</p>'
      + (display ? '<div class="kuro-farm-catalog-grid">' + display + '</div>' : '')
      + '<section class="merge-gallery" aria-label="合成里程碑"><div class="merge-gallery-head"><h3>合成里程碑</h3><span>已获得 ' + earned + '／' + album.length * MERGE_MILESTONES.length + ' 枚</span></div>'
      + '<p class="kuro-farm-note">同品种、同品质首次合成到 Lv.' + MERGE_MILESTONES.join('／') + '，即可点亮纪念徽章。卖出作物后徽章仍会保留。</p>'
      + '<nav class="merge-quality-tabs" aria-label="合成品质">' + qualityFilters + '</nav></section>'
      + '<div class="kuro-farm-catalog-grid">' + collected + '</div>';
  }

  private renderFriends(content: HTMLElement): void {
    this.socialRefreshAt = 0;
    this.socialReading = 0;
    content.innerHTML = `
      <div class="kuro-farm-row kuro-farm-social-form">
        <label>我的好友码 <input type="text" data-my-friend-code readonly></label>
        <button type="button" data-action="social-copy" disabled>复制好友码</button>
      </div>
      <form class="kuro-farm-row kuro-farm-social-form" data-social-form="social-name">
        <label>昵称 <input type="text" data-social-name maxlength="40" required></label>
        <button type="submit">保存昵称</button>
      </form>
      <form class="kuro-farm-row kuro-farm-social-form" data-social-form="social-add">
        <label>添加好友 <input type="text" placeholder="KURO-XXXXXXXXXXXX" maxlength="17" autocomplete="off" required></label>
        <button type="submit">添加</button>
      </form>
      <p class="kuro-farm-note" data-social-hint></p>
      <p class="kuro-farm-note" data-social-status role="status">正在加载好友…</p>
      <div class="kuro-farm-row"><h3 class="kuro-farm-social-title">好友偷菜榜</h3></div>
      <p class="kuro-farm-note">成功偷菜计 1 次，作物同步后按 2 株入库。小狗拦截不计入成绩。</p>
      <div class="social-rank-list" data-social-ranking></div>
      <p class="kuro-farm-note">纪念勋章：${SOCIAL_MEDALS.map(medal => `${medal.name}（${medal.kind === 'flowerSteals' ? '偷花' : '偷菜'} ${medal.count} 次）`).join(' · ')}</p>
      <div class="kuro-farm-list" data-social-friends></div>
      <div class="kuro-farm-row"><h3 class="kuro-farm-social-title">互动日志</h3>
        <button type="button" data-action="social-sync">同步好友奖励</button></div>
      <div class="kuro-farm-list" data-social-logs></div>
    `;
    if (this.options.testFriendCode) {
      content.querySelector('[data-social-hint]')!.textContent = `好友为本机模拟，互动记录留在当前设备 · 测试好友码 ${this.options.testFriendCode}`;
    } else {
      content.querySelector('[data-social-hint]')!.textContent = '联机好友 · 昵称和农场快照会同步到本版本配置的服务器';
    }
  }

  private async refreshFriends(): Promise<void> {
    const content = this.panel.querySelector<HTMLElement>('[data-content]')!;
    const request = ++this.socialRequest;
    this.socialReading = request;
    const active = () => this.isOpen() && this.tab === 'friends' && content.isConnected && request === this.socialRequest;
    this.socialRefreshAt = Date.now() + 20_000;
    const status = content.querySelector('[data-social-status]')!;
    const { provider } = this.options.social;
    try {
      this.options.social.startBackgroundSync();
      await this.options.social.sync();
      const [profile, friends, standings, logs] = await Promise.all([
        provider.getProfile(), provider.listFriends(), provider.getLeaderboard(), provider.getLogs(),
      ]);
      if (!active()) return;
      content.querySelector<HTMLInputElement>('[data-my-friend-code]')!.value = profile.friendCode;
      content.querySelector<HTMLButtonElement>('[data-action=social-copy]')!.disabled = false;
      const input = content.querySelector<HTMLInputElement>('[data-social-name]')!;
      if (input.value === input.defaultValue && document.activeElement !== input) input.value = profile.nickname;
      input.defaultValue = profile.nickname;
      this.renderLeaderboard(content.querySelector('[data-social-ranking]')!, standings, profile.id);
      const ranked = [...standings].sort((a, b) => b.steals - a.steals || b.flowerSteals - a.flowerSteals
        || a.profile.nickname.localeCompare(b.profile.nickname) || a.profile.id.localeCompare(b.profile.id));
      const position = new Map(ranked.map((entry, index) => [entry.profile.id, index]));
      this.renderFriendList(content.querySelector('[data-social-friends]')!, [...friends].sort((a, b) =>
        (position.get(a.profile.id) ?? Infinity) - (position.get(b.profile.id) ?? Infinity)));
      this.renderSocialLogs(content.querySelector('[data-social-logs]')!, logs, profile.id);
      status.textContent = '';
    } catch (error) {
      if (active()) status.textContent = error instanceof Error ? error.message : '好友数据暂时无法加载';
    } finally {
      if (this.socialReading === request) this.socialReading = 0;
    }
  }

  private async handleSocial(action: string, value: string, source: HTMLElement): Promise<void> {
    if (this.socialBusy || this.tab !== 'friends' || !this.isOpen()) return;
    const content = this.panel.querySelector<HTMLElement>('[data-content]')!;
    const status = this.panel.querySelector('.kuro-farm-message')!;
    const { provider } = this.options.social;
    this.socialBusy = true;
    this.socialRequest++;
    if (source instanceof HTMLButtonElement) source.disabled = true;
    try {
      switch (action) {
        case 'social-sync':
          if (!this.farm.canPlay()) throw new Error(this.farm.getStorageIssue());
          await this.options.social.sync();
          status.textContent = '好友奖励同步完成';
          break;
        case 'social-copy':
          status.textContent = await this.copyFriendCode(content) ? '好友码已复制' : '好友码已选中，可手动复制';
          break;
        case 'social-name': {
          const profile = await provider.updateNickname(value);
          const input = source as HTMLInputElement;
          input.value = input.defaultValue = profile.nickname;
          status.textContent = '昵称已保存';
          break;
        }
        case 'social-add': {
          const friend = await provider.addFriendByCode(value);
          (source as HTMLInputElement).value = '';
          status.textContent = `已添加好友「${friend.profile.nickname}」`;
          break;
        }
        case 'social-remove':
          await provider.removeFriend(value);
          status.textContent = '已移除好友';
          break;
        case 'social-visit': {
          const snapshot = await provider.visitFriendFarm(value);
          if (this.isOpen() && this.tab === 'friends' && content.isConnected) {
            this.close();
            this.options.visitFarm(snapshot);
          }
          break;
        }
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : '互动暂时无法完成';
    } finally {
      if (source instanceof HTMLButtonElement) source.disabled = false;
      this.socialBusy = false;
      if (this.isOpen() && this.tab === 'friends') void this.refreshFriends();
    }
  }

  private async copyFriendCode(content: HTMLElement): Promise<boolean> {
    const input = content.querySelector<HTMLInputElement>('[data-my-friend-code]')!;
    try {
      await navigator.clipboard.writeText(input.value);
      return true;
    } catch {
      input.focus();
      input.select();
      try {
        return document.execCommand('copy');
      } catch {
        return false;
      }
    }
  }

  private renderFriendList(list: HTMLElement, friends: readonly FriendSummary[]): void {
    const signature = JSON.stringify(friends);
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : undefined;
    list.replaceChildren(...friends.map(({ profile, themeId, stealablePlots, waterablePlots }) => {
      const card = document.createElement('div');
      card.className = 'kuro-farm-card';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = profile.nickname;
      const availability = document.createElement('small');
      const theme = THEMES.find((entry) => entry.id === themeId)?.name ?? '庭院';
      availability.textContent = `${theme} · 可偷 ${stealablePlots} 格 · 可浇 ${waterablePlots} 格`;
      details.append(name, availability);
      const buttons = document.createElement('div');
      buttons.className = 'kuro-farm-row';
      for (const [action, label] of [['social-visit', '拜访'], ['social-remove', '移除']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = action;
        button.dataset.id = profile.id;
        button.textContent = label;
        button.setAttribute('aria-label', label + profile.nickname);
        buttons.append(button);
      }
      card.append(details, buttons);
      return card;
    }));
    if (!friends.length) list.textContent = '还没有好友';
    if (focused) [...list.querySelectorAll('button')]
      .find((button) => button.dataset.action === focused.action && button.dataset.id === focused.id)?.focus();
  }

  private renderLeaderboard(list: HTMLElement, standings: readonly SocialStanding[], playerId: string): void {
    const sorted = [...standings].sort((a, b) => b.steals - a.steals || b.flowerSteals - a.flowerSteals
      || a.profile.nickname.localeCompare(b.profile.nickname) || a.profile.id.localeCompare(b.profile.id));
    const signature = JSON.stringify(sorted);
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    list.replaceChildren(...sorted.map((entry, index) => {
      const row = document.createElement('div');
      row.className = 'social-rank-row';
      if (entry.profile.id === playerId) row.dataset.self = 'true';
      const rank = document.createElement('strong');
      rank.className = 'social-rank-number';
      rank.textContent = String(index + 1);
      const identity = document.createElement('div');
      identity.className = 'social-rank-identity';
      const name = document.createElement('strong');
      name.textContent = entry.profile.id === playerId ? `${entry.profile.nickname}（我）` : entry.profile.nickname;
      const detail = document.createElement('small');
      detail.textContent = `成功偷菜 ${entry.steals} 次 · 偷花 ${entry.flowerSteals} 次`;
      identity.append(name, detail);
      const medals = document.createElement('div');
      medals.className = 'social-rank-medals';
      for (const medal of earnedSocialMedals(entry)) {
        const badge = document.createElement('span');
        badge.className = 'social-rank-medal';
        badge.textContent = `✦ ${medal.name}`;
        medals.append(badge);
      }
      row.append(rank, identity, medals);
      return row;
    }));
    if (!sorted.length) list.textContent = '暂无排行';
  }

  private renderSocialLogs(list: HTMLElement, logs: readonly SocialEventLog[], playerId: string): void {
    const signature = JSON.stringify(logs);
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    list.replaceChildren(...logs.map((log) => {
      const row = document.createElement('div');
      row.className = 'kuro-farm-card';
      const detail = document.createElement('small');
      const actor = log.actor.id === playerId ? '你' : log.actor.nickname;
      const owner = log.owner.id === playerId ? '你' : log.owner.nickname;
      const name = CROP_BY_ID.get(log.cropId)?.name ?? '作物';
      detail.textContent = log.type === 'water'
        ? `${actor}帮${owner}浇了${name}（${log.key.toUpperCase()}）`
        : `${actor}偷取了${owner}的${name}（${log.key.toUpperCase()}）`;
      const time = document.createElement('small');
      time.textContent = new Date(log.at).toLocaleString();
      row.append(detail, time);
      return row;
    }));
    if (!logs.length) list.textContent = '还没有互动记录';
  }

  private renderStats(content: HTMLElement): void {
    const stats = this.farm.getStats();
    content.innerHTML = '<p class="kuro-farm-note">有效敲击 ' + stats.totalKeystrokes + ' 次 · 累计收获 ' + stats.harvests
      + ' 株 · 已播种 ' + stats.plots + ' 格 · ' + stats.theme + '</p>'
      + '<p class="kuro-farm-note" data-cottage-income></p>'
      + '<div class="kuro-farm-row"><button type="button" data-action="export-save">导出存档</button>'
      + '<button type="button" data-action="import-save">导入存档</button></div><div class="kuro-farm-list"></div>';
    const list = content.querySelector('.kuro-farm-list')!;
    const keys = this.farm.getKeyHeat().slice(0, 12);
    for (const entry of keys) {
      const row = document.createElement('div');
      row.className = 'kuro-farm-card';
      const name = document.createElement('strong');
      name.textContent = entry.key.toUpperCase();
      const count = document.createElement('small');
      count.textContent = String(entry.count);
      const bar = document.createElement('span');
      bar.className = 'kuro-farm-heat';
      bar.style.width = Math.round(entry.count / keys[0].count * 65) + '%';
      row.append(name, bar, count);
      list.appendChild(row);
    }
  }
}
