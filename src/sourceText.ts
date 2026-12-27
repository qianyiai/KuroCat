/**
 * Translation of strings that are written directly in the code instead of being looked up by key.
 * The source text itself is the key into `locales/source/<locale>.json`; `{0}`, `{1}`… stand for
 * interpolated values. `i18n.ts` installs the catalog of the active locale. Locales without such a
 * catalog show the source text.
 *
 * This module has no imports so that data modules stay loadable on their own (see scripts/test-*.mjs).
 */
type SourceCatalog = Record<string, string>;

let activeCatalog: SourceCatalog | undefined;

export function setSourceCatalog(catalog: SourceCatalog | undefined): void {
  activeCatalog = catalog;
}

export function lookupSource(source: string): string | undefined {
  return activeCatalog && Object.prototype.hasOwnProperty.call(activeCatalog, source)
    ? activeCatalog[source]
    : undefined;
}

/**
 * Whether code that offers only a Chinese and an English text should take the Chinese one.
 * Korean does, because its source catalog translates the Chinese text; every other locale that is
 * not Chinese keeps the English text.
 */
export function usesZhText(locale: string): boolean {
  return /^(zh|ko)/i.test(locale);
}

/** Translate a source string. `args` fill `{0}`, `{1}`… in the translation (or in the source). */
export function tx(source: string, ...args: unknown[]): string {
  const template = lookupSource(source) ?? source;
  if (!args.length) return template;
  return template.replace(/\{(\d+)\}/g, (match, index) =>
    Number(index) < args.length ? String(args[Number(index)]) : match,
  );
}

interface MessagePattern {
  regex: RegExp;
  order: number[];
  target: string;
}

const messagePatterns = new WeakMap<Record<string, string>, MessagePattern[]>();

function getMessagePatterns(catalog: Record<string, string>): MessagePattern[] {
  const cached = messagePatterns.get(catalog);
  if (cached) return cached;
  const patterns = Object.entries(catalog)
    .filter(([source]) => /\{\d+\}/.test(source) && !source.includes('<'))
    .map(([source, target]) => ({ source, target, literal: source.replace(/\{\d+\}/g, '') }))
    // A template that is almost only placeholders would match unrelated messages.
    .filter(({ literal }) => (literal.match(/\p{Script=Han}/gu)?.length ?? 0) >= 3)
    .sort((a, b) => b.literal.length - a.literal.length)
    .map(({ source, target }) => {
      const order: number[] = [];
      const body = source
        .split(/(\{\d+\})/)
        .map((part) => {
          const slot = /^\{(\d+)\}$/.exec(part);
          if (!slot) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          order.push(Number(slot[1]));
          return '([\\s\\S]*?)';
        })
        .join('');
      return { regex: new RegExp(`^${body}$`), order, target };
    });
  messagePatterns.set(catalog, patterns);
  return patterns;
}

/**
 * Translate a finished message whose values are already filled in, such as an error returned by
 * the backend. Unknown messages are returned unchanged.
 */
export function txMsg(message: unknown): string {
  const text = String(message ?? '');
  if (!activeCatalog || !text) return text;
  const exact = lookupSource(text);
  if (exact !== undefined) return exact;
  if (text.startsWith('Error: ')) return txMsg(text.slice('Error: '.length));
  if (!/\p{Script=Han}/u.test(text)) return text;
  for (const { regex, order, target } of getMessagePatterns(activeCatalog)) {
    const match = regex.exec(text);
    if (!match) continue;
    const values: string[] = [];
    order.forEach((slot, i) => {
      values[slot] = txMsg(match[i + 1]);
    });
    return target.replace(/\{(\d+)\}/g, (whole, index) => values[Number(index)] ?? whole);
  }
  return text;
}
