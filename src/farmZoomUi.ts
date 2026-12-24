import { farmUiIcon as icon } from './farmUiIcons';

export const farmZoomMarkup = `
  <section class="kuro-farm-zoom kuro-farm-surface--panel" role="dialog" aria-labelledby="farm-zoom-title">
    <header class="kuro-farm-zoom-head">
      <div class="kuro-farm-brand">${icon('cat')}<h2 id="farm-zoom-title">键盘农场</h2></div>
      <div class="kuro-farm-resources">
        <span class="kuro-farm-resource" data-own-control>${icon('coin')}<span>金币 <b data-coins></b></span></span>
        <span class="kuro-farm-resource" data-own-control>${icon('sprout')}<span>成熟 <b data-ripe></b></span></span>
        <span class="kuro-farm-resource" data-visit-control hidden><span data-hud-slot></span></span>
        <button type="button" class="kuro-farm-resource kuro-farm-weather" data-action="weather"
          title="切换天气预览，农场结算按实际天气">
          <span data-weather-icon>${icon('sun')}</span><span data-weather-label></span>
        </button>
      </div>
      <div class="kuro-farm-zoom-actions">
        <button type="button" data-action="harvest" class="primary" data-own-control>${icon('basket')}<span>一键收获</span></button>
        <button type="button" data-action="shop" data-own-control>${icon('book')}<span>农场手册</span></button>
        <button type="button" data-action="return" class="primary" data-visit-control hidden>${icon('back')}<span>返回我的农场</span></button>
        <button type="button" class="kuro-farm-close" data-action="close" aria-label="关闭农场" title="关闭农场">${icon('close')}</button>
      </div>
    </header>
    <p class="kuro-farm-note kuro-farm-storage" data-farm-storage role="status" hidden></p>
    <div class="kuro-farm-board">
      <span class="kuro-farm-yard-tip kuro-farm-plan-hover" data-hover-detail hidden></span>
      <span class="kuro-farm-yard-tip" data-yard-tip hidden></span>
      <button class="paw" type="button" title="猫爪" aria-label="猫爪" hidden>${icon('paw')}</button>
    </div>
    <div class="kuro-farm-commandbar">
      <div class="kuro-farm-mode-group" role="group" aria-label="农场操作" data-own-control>
        <button type="button" class="kuro-farm-mode" data-farm-mode="view" aria-pressed="true">${icon('water')}<span>浇水</span></button>
        <button type="button" class="kuro-farm-mode" data-farm-mode="plant" aria-pressed="false">${icon('plan')}<span>下茬规划</span></button>
        <button type="button" class="kuro-farm-mode" data-farm-mode="build" aria-pressed="false">${icon('hammer')}<span>建造</span></button>
      </div>
      <p class="kuro-farm-visit-help" data-visit-control hidden>拜访时可以浇水、复苏或取走一份可收获作物。</p>
      <button type="button" class="kuro-farm-key-switch" data-action="labels" role="switch" aria-checked="false" title="按住 Alt 临时显示">
        ${icon('eye')}<span>显示键位</span><span class="kuro-farm-switch-track" aria-hidden="true"></span>
      </button>
      <button type="button" data-action="letter" hidden>${icon('paw')}<span>打开来信</span></button>
    </div>
    <div class="kuro-farm-inspector kuro-farm-surface--planner">
      <div class="kuro-farm-plot-context">
        <span class="kuro-farm-plot-icon" data-plot-icon aria-hidden="true"></span>
        <div class="kuro-farm-plot-copy">
          <div class="kuro-farm-plot-heading">
            <select class="kuro-farm-key-picker" data-field="key" aria-label="当前键位"></select>
            <span data-plot-name></span>
            <span class="kuro-farm-stage" data-stage-label hidden></span>
          </div>
          <p class="kuro-farm-plot-meta" data-plot-meta hidden></p>
        </div>
      </div>
      <div class="kuro-farm-view-actions" data-view>
        <button type="button" class="kuro-farm-plot-action" data-action="interact">${icon('hand')}<span data-plot-action></span></button>
      </div>
      <div class="kuro-farm-view-actions" data-visit-control hidden>
        <button type="button" class="kuro-farm-plot-action" data-action="visit-plot">${icon('hand')}<span data-visit-action></span></button>
      </div>
      <div class="kuro-farm-fields" data-plant hidden>
        <div class="kuro-farm-picker" data-field="soil" data-label="土地"></div>
        ${icon('chevron', 'kuro-farm-field-divider')}
        <div class="kuro-farm-picker" data-field="crop-category" data-label="分类"></div>
        ${icon('chevron', 'kuro-farm-field-divider')}
        <div class="kuro-farm-picker" data-field="crop" data-label="作物"></div>
      </div>
      <div class="kuro-farm-apply-actions" data-plant hidden>
        <button type="button" class="primary" data-action="save">${icon('check')}<span>应用到本格</span></button>
        <button type="button" data-action="save-peers">${icon('layers')}<span>批量应用到同类空地</span><span class="kuro-farm-count" data-peer-count></span></button>
      </div>
      <p class="kuro-farm-guidance" data-plant hidden>${icon('info')}<span data-plan-hint></span></p>
      <div class="kuro-farm-fields kuro-farm-build-fields" data-build hidden>
        <div class="kuro-farm-picker" data-field="building" data-label="建筑图纸"></div>
        <div class="kuro-farm-build-summary">
          <strong data-build-cost></strong>
          <p data-build-effect></p>
          <button type="button" data-action="upgrade-blueprint" hidden></button>
        </div>
      </div>
      <div class="kuro-farm-apply-actions" data-build hidden>
        <button type="button" class="primary" data-action="construct">${icon('hammer')}<span>建造</span></button>
        <button type="button" data-action="demolish">${icon('close')}<span>拆除</span></button>
      </div>
      <p class="kuro-farm-guidance" data-building-detail hidden>${icon('info')}<span></span></p>
    </div>
    <p class="kuro-farm-message" role="status"></p>
  </section>
`;
