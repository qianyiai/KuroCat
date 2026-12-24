import { BUILDINGS, CROPS, SOILS } from './farmCatalog';
import { getFarmImage, getThemeAssetSlot, registerFarmImage, MAP_TILES, STAGE_SPRITES, YARD_SPRITES, type FarmAssetSlot } from './farmSprites';

// Vite resolves these URLs for the bundled website and the Tauri asset protocol.
const bundled = import.meta.glob<string>([
  './assets/farm/*/*.webp',
  '!./assets/farm/scenery/*.webp',
  '!./assets/farm/buildings/sails.webp',
  '!./assets/farm/tiles/grass-[123].webp',
], {
  eager: true, import: 'default', query: '?url',
});
const farmerPath = './assets/farm/farmer/farmer.local.png';
const privateFarmer = import.meta.glob<string>('./assets/farm/farmer/farmer.local.png', {
  eager: true, import: 'default', query: '?url',
});

function decodeUrl(slot: FarmAssetSlot, url: string | undefined)
  : Promise<readonly [FarmAssetSlot, HTMLImageElement] | undefined> {
  if (!url || getFarmImage(slot)) return Promise.resolve(undefined);
  const image = new Image();
  image.decoding = 'async';
  return new Promise((resolve) => {
    image.onerror = () => resolve(undefined);
    image.onload = async () => {
      try {
        if (typeof image.decode === 'function') await image.decode();
        resolve([slot, image]);
      } catch {
        resolve(undefined);
      }
    };
    image.src = url;
  });
}

function decode(slot: FarmAssetSlot, path: string) {
  return decodeUrl(slot, bundled[`./assets/farm/${path}.webp`]);
}

let preloading: Promise<void> | undefined;

export function preloadFarmArt(): Promise<void> {
  preloading ??= Promise.all([
    ...BUILDINGS.map(({id}) => decode(`building:${id}`, `buildings/${id}`)),
    decode('building:sails','buildings/windmill-blades'),
    ...CROPS.map(({ id }) => decode(`crop:${id}:ripe`, `crops/${id}`)),
    ...['carrot', 'tomato'].map(id => decode(`crop:${id}:planted`, `crops/${id}-planted`)),
    ...SOILS.map(({ id }) => decode(`soil:${id}:surface`, `soils/${id}`)),
    decode(getThemeAssetSlot('basic','background-topdown'), 'background/topdown-base'),
    decode('prop:lamppost','props/lamppost'),
    decode('prop:lamppost-night','props/lamppost-night'),
    decode('prop:fruit-tree','props/fruit-tree'),
    decode('prop:greenhouse','props/greenhouse'),
    ...STAGE_SPRITES.map((name) => decode(`stage:${name}`, `stages/${name}`)),
    ...MAP_TILES.map((name) => decode(`tile:${name}`, `tiles/${name}`)),
    ...YARD_SPRITES.map((name) => decode(`yard:${name}`, `ui/${name}`)),
    decodeUrl('farmer:atlas', privateFarmer[farmerPath]),
  ]).then((images) => {
    // Publish decoded art together. Rendering keeps its vector layer until this pass completes.
    for (const image of images) {
      if (image && !getFarmImage(image[0])) registerFarmImage(...image);
    }
  });
  return preloading;
}
