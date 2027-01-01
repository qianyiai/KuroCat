interface DeskOptions {
  keyboardLayout: string;
  whiteKeyboard?: boolean;
  trackpadEnabled?: boolean;
  pointerMode?: 'auto' | 'mouse' | 'trackpad';
}

export type PointerMode = 'auto' | 'mouse' | 'trackpad';

export function resolvePointerMode(
  settings: Pick<DeskOptions, 'pointerMode' | 'trackpadEnabled'>,
): PointerMode {
  if (
    settings.pointerMode === 'auto' ||
    settings.pointerMode === 'mouse' ||
    settings.pointerMode === 'trackpad'
  ) {
    return settings.pointerMode;
  }
  return settings.trackpadEnabled === true ? 'trackpad' : 'auto';
}

export function syncDeskOptions(settings: DeskOptions, mac: boolean, unavailable: boolean): void {
  const white = settings.whiteKeyboard === true;
  const pointerMode = resolvePointerMode(settings);
  document.querySelectorAll('[data-mac-finish]').forEach((el) => {
    el.classList.toggle('hidden', settings.keyboardLayout !== 'macbook');
  });
  document.querySelectorAll('[data-pad-options]').forEach((el) => {
    el.classList.toggle('hidden', !mac);
  });
  document.querySelectorAll('[data-pad-error]').forEach((el) => {
    el.classList.toggle('hidden', !mac || pointerMode !== 'trackpad' || !unavailable);
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-finish], [data-pointer]')) {
    const active =
      button.dataset.finish !== undefined
        ? button.dataset.finish === (white ? 'white' : 'black')
        : button.dataset.pointer === pointerMode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}
