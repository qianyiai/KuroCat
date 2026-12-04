import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { Group } from 'three';

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false },
});
after(() => vite.close());

const { CatNameTag3D } = await vite.ssrLoadModule('/src/catNameTag3d.ts');
const { KuroCatEngine3D } = await vite.ssrLoadModule('/src/catEngine3d.ts');

test('3D name-tag straps follow the same neck radius as ordinary collars', () => {
  for (const [bodyChubbiness, neckRadius] of [[1.22, 0.57], [0.8, 0.44], [1, 0.5]]) {
    const collarR = 0.5;
    const collarY = 1.32;
    const tag = new CatNameTag3D(collarR);
    // The plaque text needs a canvas; strap geometry and scene transforms do not.
    tag.rebuildMeshes = () => {};
    tag.setConfig({ enabled: true });
    const ordinaryCollar = new Group();
    const engine = Object.assign(Object.create(KuroCatEngine3D.prototype), {
      collarR,
      collarY,
      collarGroup: ordinaryCollar,
      nameTag3d: tag,
      headRot: { pitch: -0.06, yaw: 0, roll: 0 },
      headMount: new Group(),
      bellGroup: new Group(),
      outlineSamplePts: [{ x: neckRadius, y: 1.2 }, { x: neckRadius, y: 1.5 }],
      currentContour: { bodyChubbiness },
      bend: { x: 0, z: 0, squash: 0, bellySwell: 0 },
      sleepAmt: 0,
      scruffAmt: 0,
      scruffSwing: 0,
    });
    try {
      engine.placeHeadAndCollar();
      engine.updateNameTag3D(1 / 60);
      const strap = tag.collarTagRoot.children[0];
      assert.equal(strap.scale.x, ordinaryCollar.scale.x, 'strap fit at chubbiness ' + bodyChubbiness);
      assert.equal(strap.scale.z, ordinaryCollar.scale.z);
    } finally {
      tag.dispose();
    }
  }
});
