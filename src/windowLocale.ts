import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { applyDomTranslations, getActiveLocale, setActiveLocaleAsync } from './i18n';

async function applyAppLocale(): Promise<void> {
  // `get_resolved_locale` is the system language; the user's own choice is in the settings.
  const [settings, systemLocale] = await Promise.all([
    invoke<{ language?: string } | null>('get_settings').catch(() => null),
    invoke<string>('get_resolved_locale').catch(() => ''),
  ]);
  await setActiveLocaleAsync(settings?.language, systemLocale || null);
  applyDomTranslations();
}

/**
 * Show a secondary window in the app language and keep it there when the user changes the setting.
 * Resolves once the first translation is in place; `onChange` re-renders text built in code.
 */
export async function followAppLocale(onChange?: () => void): Promise<void> {
  await applyAppLocale();
  await listen<{ language?: string }>('kuro-settings', () => {
    const previous = getActiveLocale();
    void applyAppLocale().then(() => {
      if (getActiveLocale() !== previous) onChange?.();
    });
  }).catch(() => {});
}
