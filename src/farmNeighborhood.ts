import { getKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';

// Physical key centers in key-width units. Precompute once, including staggered rows and wide keys.
function measure(layout: KeyboardLayoutId) {
  const keys = getKeyboardLayout(layout).keys.map(k => ({
    id: k.id, x: k.uStart + k.uWidth / 2, y: (k.rowY ?? k.row) + (k.rowSpan ?? 1) / 2,
  }));
  return new Map(keys.map(k => {
    const nearby = keys.filter(other => other !== k)
      .map(other => ({ id: other.id, distance: Math.hypot(k.x - other.x, k.y - other.y) }))
      .filter(other => other.distance <= 3).sort((a, b) => a.distance - b.distance);
    return [k.id, {
      radius: nearby.filter(other => other.distance <= 2).map(other => other.id),
      radius25: nearby.filter(other => other.distance <= 2.5).map(other => other.id),
      radius3: nearby.map(other => other.id),
      well: nearby.filter(other => other.distance <= 1.65).slice(0, 8).map(other => other.id),
      adjacent: nearby.filter(other => other.distance <= 1.65).map(other => other.id),
    }];
  }));
}
const layouts = { '65': measure('65'), '108': measure('108') };
export function neighborhood(layout: KeyboardLayoutId, key: string) {
  return layouts[layout].get(key);
}
