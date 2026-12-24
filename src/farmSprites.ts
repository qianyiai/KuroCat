import type { BuildingId, HarvestQuality, WarehouseTier } from './farmCatalog';

type CropArt = 'thumb' | 'seed' | 'sprout' | 'growing' | 'ripe' | 'wilted' | 'planted'
  | `tier-${WarehouseTier}` | `tier-${WarehouseTier}-${HarvestQuality}`;
type Layer = 'background' | 'foreground' | 'background-topdown';
export const MAP_TILES = ['ridge-h','ridge-v','path-h','path-v','path-cross','grass-topdown','grass-topdown-2','grass-topdown-3'] as const;
export const STAGE_SPRITES = ['seed', 'sprout', 'leaf', 'vine', 'bud', 'fungi'] as const;
export const GRASS_SPRITES = ['grass-1', 'grass-2', 'grass-3'] as const;
export const YARD_SPRITES = ['wood', 'daisies', 'stones', 'ivy'] as const;
const surfaces = ['panel', 'toolbar', 'card', 'planner', 'badge', 'button'] as const;
type Surface = typeof surfaces[number];
export type FarmAssetSlot = `crop:${string}:${CropArt}` | `theme:${string}:${Layer}`
  | `building:${BuildingId | 'sails'}` | `soil:${string}:surface` | `crate:${Layer}` | `icon:${string}:${string}` | `ui:${string}:${Surface}`
  | `tile:${typeof MAP_TILES[number]}` | 'prop:lamppost' | 'prop:lamppost-night' | 'prop:fruit-tree' | 'prop:greenhouse' | 'farmer:atlas'
  | `stage:${typeof STAGE_SPRITES[number]}` | `tile:${typeof GRASS_SPRITES[number]}` | `yard:${typeof YARD_SPRITES[number]}`;

const images = new Map<FarmAssetSlot, HTMLImageElement>();
let revision = 0;

export function getFarmAssetRevision(): number {
  return revision;
}

// Register a preloaded image or an image that is still loading. Missing or failed images fall back to vectors.
export function registerFarmImage(slot: FarmAssetSlot, image: HTMLImageElement): () => void {
  images.set(slot, image);
  revision++;
  const loaded = () => { if (images.get(slot) === image) revision++; };
  image.addEventListener('load', loaded, { once: true });
  return () => {
    image.removeEventListener('load', loaded);
    if (images.get(slot) === image) {
      images.delete(slot);
      revision++;
    }
  };
}

export function getFarmImage(slot: FarmAssetSlot): HTMLImageElement | undefined {
  const image = images.get(slot);
  return image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0 ? image : undefined;
}

export function getCropThumbUrl(cropId: string): string | undefined {
  const image = getFarmImage(`crop:${cropId}:thumb`) ?? getFarmImage(`crop:${cropId}:tier-1`) ?? getFarmImage(`crop:${cropId}:ripe`);
  return image?.currentSrc || image?.src;
}

export function getThemeAssetSlot(themeId: string, layer: Layer = 'background'): FarmAssetSlot {
  return `theme:${themeId}:${layer}`;
}

export function drawFarmAsset(ctx: CanvasRenderingContext2D, slot: FarmAssetSlot,
  x: number, y: number, width: number, height: number): boolean {
  const image = getFarmImage(slot);
  if (!image || width <= 0 || height <= 0) return false;
  ctx.drawImage(image, x, y, width, height);
  return true;
}

/** Repeat a bitmap's painted surface at uniform scale for wide or tall keys and timber. */
export function drawFarmTexture(ctx: CanvasRenderingContext2D, slot: FarmAssetSlot,
  x: number, y: number, width: number, height: number): boolean {
  const image = getFarmImage(slot);
  if (!image || width <= 0 || height <= 0) return false;
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const tileWidth = image.naturalWidth * scale;
  const tileHeight = image.naturalHeight * scale;
  for (let dy = 0; dy < height - 0.01; dy += tileHeight) {
    for (let dx = 0; dx < width - 0.01; dx += tileWidth) {
      const w = Math.min(tileWidth, width - dx);
      const h = Math.min(tileHeight, height - dy);
      ctx.drawImage(image, 0, 0, w / scale, h / scale, x + dx, y + dy, w, h);
    }
  }
  return true;
}

export function syncFarmSkin(root: HTMLElement): void {
  const skin = root.dataset.skin ?? 'paper';
  for (const surface of surfaces) {
    const image = getFarmImage(`ui:${skin}:${surface}`);
    if (image) root.style.setProperty(`--farm-image-${surface}`, `url(${JSON.stringify(image.currentSrc || image.src)})`);
    else root.style.removeProperty(`--farm-image-${surface}`);
  }
}
