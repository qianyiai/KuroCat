import { getFarmImage, type FarmAssetSlot } from './farmSprites';
import { farmUiIcon, type FarmUiIcon } from './farmUiIcons';

export type FarmUiArt = { icon: FarmUiIcon; slot?: FarmAssetSlot; surface?: boolean };

export function paintFarmUiArt(host: HTMLElement, art: FarmUiArt): void {
  const image = art.slot ? getFarmImage(art.slot) : undefined;
  const source = image?.currentSrc || image?.src;
  const key = source ? source + (art.surface ? ':surface' : '') : art.icon;
  if (host.dataset.art === key) return;
  host.dataset.art = key;
  host.classList.toggle('is-texture', Boolean(source && art.surface));
  if (source) {
    const preview = document.createElement('img');
    preview.src = source;
    preview.alt = '';
    host.replaceChildren(preview);
  } else {
    host.innerHTML = farmUiIcon(art.icon);
  }
}

export type FarmChoice = {
  id: string;
  label: string;
  art: FarmUiArt;
  note?: string;
  disabled?: boolean;
};

/** Artwork-rich listbox shared by the planner and the building controls. */
export class FarmUiPicker {
  private readonly trigger: HTMLButtonElement;
  private readonly list: HTMLDivElement;
  private readonly preview: HTMLElement;
  private readonly label: HTMLElement;
  private options: readonly FarmChoice[] = [];
  private selected: FarmChoice | undefined;

  constructor(readonly element: HTMLElement, private readonly placeholder: string,
    private readonly icon: FarmUiIcon, onChange: () => void) {
    const field = 'farm-choice-' + element.dataset.field;
    const name = element.dataset.label!;
    element.innerHTML = `
      <span class="kuro-farm-choice-label" id="${field}-name">${name}</span>
      <div class="kuro-farm-choice">
        <button class="kuro-farm-choice-trigger" type="button" data-choice-trigger aria-haspopup="listbox"
          aria-expanded="false" aria-controls="${field}-options" aria-labelledby="${field}-name ${field}-value">
          <span class="kuro-farm-choice-icon" aria-hidden="true">${farmUiIcon(icon)}</span>
          <span id="${field}-value" data-choice-label>${placeholder}</span>
          ${farmUiIcon('chevron', 'kuro-farm-choice-arrow')}
        </button>
        <div class="kuro-farm-choice-list" id="${field}-options" role="listbox" aria-labelledby="${field}-name" hidden></div>
      </div>
    `;
    this.trigger = element.querySelector('[data-choice-trigger]')!;
    this.list = element.querySelector('[role=listbox]')!;
    this.preview = this.trigger.querySelector('.kuro-farm-choice-icon')!;
    this.label = element.querySelector('[data-choice-label]')!;
    this.trigger.addEventListener('click', () => {
      if (this.list.hidden) this.open();
      else this.close();
    });
    this.list.addEventListener('click', e => {
      const option = (e.target as Element).closest<HTMLButtonElement>('[data-choice-value]');
      const selected = this.options.find(entry => entry.id === option?.dataset.choiceValue);
      if (!selected || selected.disabled) return;
      this.select(selected);
      this.close(true);
      onChange();
    });
    element.addEventListener('keydown', e => {
      if (e.key !== 'Tab' && e.key !== 'Alt' && (e.key !== 'Escape' || !this.list.hidden)) e.stopPropagation();
      if (e.key === 'Tab') {
        this.close(true);
      } else if (e.key === 'Escape' && !this.list.hidden) {
        e.preventDefault();
        this.close(true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        if (this.list.hidden) {
          this.open(e.key === 'End');
          return;
        }
        const choices = [...this.list.querySelectorAll<HTMLButtonElement>('[role=option]')];
        const index = choices.findIndex(choice => choice === document.activeElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1
          : Math.max(0, Math.min(choices.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
        choices[next]?.focus();
      }
    });
  }

  get value(): string {
    return this.selected?.id ?? '';
  }

  setOptions(options: readonly FarmChoice[], value: string): void {
    this.close();
    this.options = options;
    this.trigger.disabled = !options.length;
    const selected = options.find(entry => entry.id === value && !entry.disabled) ?? options.find(entry => !entry.disabled);
    if (selected) {
      this.select(selected);
    } else {
      this.selected = undefined;
      delete this.trigger.dataset.value;
      this.label.textContent = this.placeholder;
      paintFarmUiArt(this.preview, { icon: this.icon });
    }
  }

  refreshArt(): void {
    if (this.selected) paintFarmUiArt(this.preview, this.selected.art);
  }

  close(restoreFocus = false): void {
    if (this.list.hidden) return;
    if (restoreFocus) this.trigger.focus({ preventScroll: true });
    this.list.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    this.element.classList.remove('is-open');
  }

  private select(choice: FarmChoice): void {
    this.selected = choice;
    this.label.textContent = choice.label;
    this.trigger.dataset.value = choice.id;
    this.refreshArt();
  }

  private open(last = false): void {
    if (!this.options.length) return;
    const buttons = this.options.map(choice => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'kuro-farm-choice-option';
      button.tabIndex = -1;
      button.dataset.choiceValue = choice.id;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(this.selected?.id === choice.id));
      if (choice.disabled) button.setAttribute('aria-disabled', 'true');
      button.innerHTML = '<span class="kuro-farm-choice-icon" aria-hidden="true"></span><span class="kuro-farm-choice-copy"><strong></strong><small hidden></small></span>';
      paintFarmUiArt(button.firstElementChild as HTMLElement, choice.art);
      button.querySelector('strong')!.textContent = choice.label;
      if (choice.note) {
        const note = button.querySelector('small')!;
        note.textContent = choice.note;
        note.hidden = false;
      }
      return button;
    });
    this.list.replaceChildren(...buttons);
    this.list.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.element.classList.add('is-open');
    const active = last ? buttons[buttons.length - 1]
      : buttons.find(button => button.dataset.choiceValue === this.value) ?? buttons[0];
    active.focus({ preventScroll: true });
    const offset = active.getBoundingClientRect().top - this.list.getBoundingClientRect().top;
    this.list.scrollTop = Math.max(0, offset - this.list.clientHeight / 2);
    this.list.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
