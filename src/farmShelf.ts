import { BOUQUET, CROP_BY_ID, MAX_WAREHOUSE_TIER, MERGE_MILESTONES, QUALITY_INFO, WAREHOUSE_CAPACITY, type HarvestQuality, type WarehouseTier } from './farmCatalog';
import { MARKET_MULTIPLIER, type FarmGame } from './farm';
import { farmUiIcon as icon } from './farmUiIcons';
import { getCropThumbUrl } from './farmSprites';

const filters = { all: '全部', crop: '蔬果', flower: '花草', bouquet: '花束' } as const;
type ShelfFilter = keyof typeof filters;
type ShelfEntry = {
  key: string; id: string; name: string; category: ShelfFilter;
  quality: HarvestQuality; tier: WarehouseTier; count: number; price: number;
};

function picture(id: string) {
  const url = getCropThumbUrl(id);
  if (url) return `<img src="${url}" alt="" draggable="false">`;
  return icon(id === BOUQUET.id ? 'basket' : 'sprout');
}

function variant(entry: ShelfEntry) {
  return [entry.tier > 1 ? 'Lv.' + entry.tier : '', entry.quality !== 'normal' ? QUALITY_INFO[entry.quality].name : ''].filter(Boolean).join(' · ');
}

export class FarmShelf {
  private root!: HTMLElement;
  private filter: ShelfFilter = 'all';
  private selected = '';
  private listMarkup = '';
  private selectedMarkup = '';
  constructor(private farm: FarmGame) {}

  mount(content: HTMLElement, crate: HTMLElement): void {
    this.root = content;
    this.listMarkup = this.selectedMarkup = '';
    content.innerHTML = `
      <div class="ledger-spread">
        <section class="ledger-leaf shelf-page" aria-labelledby="shelf-heading">
          <header class="leaf-heading">${icon('crate')}<div><h3 id="shelf-heading">快捷货架</h3>
            <p>存放已收获的作物，供合成、订单与出售使用。</p></div></header>
          <nav class="shelf-filters" aria-label="货架分类">
            ${Object.entries(filters).map(([id,label]) => `<button type="button" data-action="shelf-filter" data-id="${id}">${id === 'crop' ? picture('carrot') : id === 'flower' ? picture('daisy') : ''}${label}</button>`).join('')}
          </nav>
          <div class="shelf-grid" data-stock-list aria-label="货架物品"></div>
          <details class="ledger-details"><summary>货架管理与花束</summary><div class="ledger-tools">
            <p data-market></p><button type="button" data-action="auto-sell"></button>
            <button type="button" data-action="sell-all">卖空整个货架</button>
            <p data-bouquet></p><button type="button" data-action="craft-bouquet">合成精美花束</button>
            <button type="button" data-action="decorate" data-id="bouquet">展示花束</button>
            <button type="button" data-action="decorate" data-id="">收起花束</button>
          </div></details>
        </section>
        <section class="ledger-leaf crate-page" aria-labelledby="farm-crate-heading">
          <header class="leaf-heading">${icon('crate')}<div><div class="crate-title"><h3 id="farm-crate-heading">合成木箱</h3>
            <button type="button" class="crate-help" data-action="crate-help" aria-label="木箱玩法" aria-expanded="false" aria-controls="crate-guide">?</button></div>
            <p>合到 Lv.${MERGE_MILESTONES.join('/')}，点亮图鉴徽章。</p></div>
            <strong class="crate-capacity">${icon('crate')}<span data-crate-count></span></strong></header>
          <p id="crate-guide" class="crate-guide" hidden>同品种、同等级、同品质作物碰撞可合成，普通、巨型和异色分别合成，最高 Lv.${MAX_WAREHOUSE_TIER}。按住作物拖动，松手抛出。摇一摇可以重新混合整箱作物。</p>
          <div class="drop-bar"><div class="drop-choice" data-current-stock></div>
            <label class="drop-quantity">数量<input type="number" value="1" min="1" step="1" aria-label="投放或出售数量" data-stock-quantity></label>
            <button type="button" class="ledger-primary" data-action="crate-drop">${icon('drop')} 投入木箱</button></div>
          <p class="crate-limit" data-crate-limit hidden></p>
          <div data-crate-mount></div>
          <div class="crate-foot"><div class="crate-actions">
            <button type="button" data-action="crate-collect">${icon('basket')} 全部收回货架</button>
            <button type="button" data-action="crate-shake">摇一摇</button>
          </div>
          <details class="ledger-details sale-details"><summary>${icon('coin')} 出售作物 <span data-unit-price></span></summary>
            <div class="ledger-tools"><button type="button" data-action="sell-stock"></button>
              <button type="button" data-action="crate-sell-high"></button>
              <button type="button" data-action="crate-sell-all"></button></div></details></div>
        </section>
      </div>`;
    content.querySelector('[data-crate-mount]')!.append(crate);
  }

  choose(action: string, id: string) {
    if (action === 'shelf-filter') {
      if (!(id in filters)) return;
      this.filter = id as ShelfFilter;
      this.root.querySelector('[data-stock-list]')!.scrollTop = 0;
      this.selected = '';
    } else this.selected = id;
    this.root.querySelector<HTMLInputElement>('[data-stock-quantity]')!.value = '1';
    this.update();
  }

  selection() {
    const [id, quality, level] = this.selected.split('/');
    return { id, quality: quality as HarvestQuality, tier: Number(level ?? 1) as WarehouseTier,
      quantity: this.root.querySelector<HTMLInputElement>('[data-stock-quantity]')!.valueAsNumber };
  }

  update() {
    const find = <T extends HTMLElement = HTMLElement>(selector: string) => this.root.querySelector<T>(selector)!;
    const button = (action: string) => find<HTMLButtonElement>(`[data-action="${action}"]`);
    const { entries, market, bouquets, autoSell } = this.farm.getInventory();
    const stock: ShelfEntry[] = entries.map(({crop, quality, tier, count, unitPrice}) => ({
      id: crop.id, key: [crop.id, quality, tier].join('/'), name: crop.name,
      category: crop.category, tier, quality, count, price: unitPrice,
    }));
    if (bouquets) stock.push({ id: BOUQUET.id, key: BOUQUET.id, name: BOUQUET.name,
      category: 'bouquet', quality: 'normal', tier: 1, count: bouquets, price: BOUQUET.price });
    const visible = stock.filter(entry => this.filter === 'all' || this.filter === entry.category);
    if (!this.selected) this.selected = visible[0]?.key ?? '';
    const item = visible.find(entry => entry.key === this.selected);
    for (const filter of this.root.querySelectorAll<HTMLButtonElement>('[data-action="shelf-filter"]')) {
      filter.hidden = filter.dataset.id === 'bouquet' && !bouquets && this.filter !== 'bouquet';
      filter.setAttribute('aria-pressed', String(this.filter === filter.dataset.id));
    }
    const list = find('[data-stock-list]');
    const cards = visible.map(entry => {
      const detail = variant(entry);
      return `<button type="button" data-action="shelf-select" data-id="${entry.key}" aria-pressed="${item === entry}">
        ${picture(entry.id)}<strong>${entry.name}</strong><b>× ${entry.count}</b>${detail ? `<small>${detail}</small>` : ''}</button>`;
    }).join('') || `<p class="shelf-empty">${stock.length ? '这个分类暂时没有库存。' : autoSell ? '货架为空。关闭自动卖出后，新收获的作物会留在这里。' : '货架为空。收获的作物会存放在这里。'}</p>`;
    if (cards !== this.listMarkup) {
      const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : '';
      list.innerHTML = this.listMarkup = cards;
      if (focused) list.querySelector<HTMLButtonElement>(`[data-id="${focused}"]`)?.focus({preventScroll: true});
    }
    const selection = item ? `${picture(item.id)}<span>${item.name} ×${item.count}<small>${variant(item)}</small></span>` : '请选择货架物品';
    if (selection !== this.selectedMarkup) find('[data-current-stock]').innerHTML = this.selectedMarkup = selection;
    const input = find<HTMLInputElement>('[data-stock-quantity]');
    input.max = String(item?.count ?? 0);
    input.disabled = !item;
    const qty = input.valueAsNumber;
    const valid = item && Number.isSafeInteger(qty) && qty > 0 && qty <= item.count;
    const crate = this.farm.getWarehouseItems();
    const writable = this.farm.canPlay();
    const full = crate.length >= WAREHOUSE_CAPACITY;
    const notice = !writable ? this.farm.getStorageIssue() : full ? '木箱已满，收回或出售后可以继续投放。'
      : !item && stock.length && this.selected ? '所选物品已用完或该分类暂无库存。' : item?.id === BOUQUET.id ? '花束可出售或展示。'
      : item && !valid ? `请输入 1 至 ${item.count}，当前货架有 ${item.count} 件。` : '';
    const limit = find('[data-crate-limit]');
    limit.textContent = notice;
    limit.hidden = !notice;
    find('[data-crate-count]').textContent = `${crate.length} / ${WAREHOUSE_CAPACITY}`;
    button('crate-drop').disabled = !writable || !valid || full || item?.id === BOUQUET.id;
    button('crate-shake').disabled = button('crate-collect').disabled = !writable || !crate.length;
    button('sell-stock').disabled = !writable || !valid;
    button('sell-stock').textContent = valid ? `卖出货架选中 ${qty} 件 · ${qty * item.price} 金` : '卖出货架选中物品';
    find('[data-unit-price]').textContent = item ? `货架单价 ${item.price} 金` : '';
    let total = 0, high = 0;
    for (const body of crate) {
      const price = this.farm.getWarehousePrice(body);
      total += price;
      if (body.tier >= 2) high += price;
    }
    button('crate-sell-high').disabled = !writable || !high;
    button('crate-sell-high').textContent = `卖箱内 Lv.2+ · ${high} 金`;
    button('crate-sell-all').disabled = !writable || !crate.length;
    button('crate-sell-all').textContent = `卖空整箱 · ${total} 金`;
    button('sell-all').disabled = !writable || !stock.length;
    const auto = button('auto-sell');
    auto.disabled = !writable;
    auto.setAttribute('aria-pressed', String(autoSell));
    auto.textContent = '收获自动卖出 · ' + (autoSell ? '开（先留订单）' : '关');
    find('[data-market]').textContent = `今日热销 ×${MARKET_MULTIPLIER} · ${market.map(crop => crop.name).join('、')}`;
    const recipe = BOUQUET.recipe.map(([id,count]) => `${CROP_BY_ID.get(id)!.name} ${this.farm.countStock(id)}/${count}`);
    const materials = this.farm.getBouquetMaterialValue();
    const comparison = materials === null ? '' : ` · 原料直售 ${materials} 金${materials > BOUQUET.price ? '，直售更赚' : ''}`;
    find('[data-bouquet]').textContent = `花束配方 · ${recipe.join('　')} · 花束 ${BOUQUET.price} 金${comparison}`;
    button('craft-bouquet').disabled = !writable || materials === null;
    const displayed = this.farm.getDecoration() === BOUQUET.id;
    find<HTMLButtonElement>('[data-action=decorate][data-id=bouquet]').disabled = !writable || !bouquets || displayed;
    find<HTMLButtonElement>('[data-action=decorate][data-id=""]').disabled = !writable || !displayed;
  }
}
