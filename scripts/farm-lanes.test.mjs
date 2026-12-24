import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `
    export { gardenLanes, paintGardenLanes } from './src/farmLanes';
    export { farmFieldLayout } from './src/farmMap';
    export { getKeyboardLayout } from './src/keyboardLayout';
    export { layoutVillageSites } from './src/farmVillageArt';
    export { yardSpots } from './src/farmYard';
  `, resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { gardenLanes, paintGardenLanes, farmFieldLayout, getKeyboardLayout, layoutVillageSites, yardSpots } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

for (const layout of ['65', '108']) {
  test(`${layout} architectural paths stay in the gaps next to every actual key`, () => {
    const { field, cells, tile } = farmFieldLayout(getKeyboardLayout(layout));
    const gates = [...cells].map(([key, r], index) => {
      const center = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      const gate = index % 3 === 0 ? { x: center.x, y: field.y - .28 * tile }
        : index % 3 === 1 ? { x: field.x - .27 * tile, y: center.y }
          : { x: center.x, y: field.y + field.h + .28 * tile };
      return { key, ...gate };
    });
    const lanes = gardenLanes(field, cells, gates);
    assert.equal(lanes.length, cells.size, 'all upper, side and lower entrances reach their plot');
    for (const lane of lanes) {
      assert.equal(lane.points.length, lane.widths.length + 1);
      const gate = gates.find(g => g.key === lane.key);
      assert.ok(Math.hypot(gate.x - lane.points[0].x, gate.y - lane.points[0].y) < .001);
      const plot = cells.get(lane.key);
      const door = lane.points.at(-1);
      const gap = Math.max(plot.x - door.x, door.x - plot.x - plot.w, plot.y - door.y, door.y - plot.y - plot.h);
      assert.ok(Math.abs(gap - 1) < .001, `${lane.key} has a doorstep just outside its own plot`);
      for (let i = 0; i < lane.widths.length; i++) {
        const [a, b] = [lane.points[i], lane.points[i + 1]];
        const width = lane.widths[i];
        const horizontal = a.y === b.y;
        assert.ok(horizontal || a.x === b.x, 'the route follows an orthogonal seam');
        for (const r of cells.values()) {
          const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
          const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
          if (horizontal && right > r.x && left < r.x + r.w) {
            assert.ok(top + width / 2 < r.y || top - width / 2 > r.y + r.h,
              `${lane.key} horizontal stroke retains clearance at ${left}, ${top}`);
          } else if (!horizontal && bottom > r.y && top < r.y + r.h) {
            assert.ok(left + width / 2 < r.x || left - width / 2 > r.x + r.w,
              `${lane.key} vertical stroke retains clearance at ${left}, ${top}`);
          }
        }
      }
    }
  });
}

test('the draw pass clips caps and joins against the entire hit map', () => {
  const { field, cells } = farmFieldLayout(getKeyboardLayout('65'));
  const lanes = gardenLanes(field, cells, [{ key: 'space', x: 450, y: 110 }]);
  const clipRects = [];
  const strokes = [];
  let clipApplied = false;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, ellipse() {}, fill() {},
    rect(...rect) { clipRects.push(rect); },
    clip(rule) {
      assert.equal(rule, 'evenodd');
      clipApplied = true;
    },
    stroke() {
      assert.ok(clipApplied, 'all painting happens inside the inverse key clip');
      strokes.push(this.lineWidth);
    },
  };
  paintGardenLanes(ctx, field, cells, lanes);
  assert.ok(strokes.length);
  assert.equal(clipRects.length, cells.size + 1);
  [...cells.values()].forEach((cell, index) => {
    const [x, y, w, h] = clipRects[index + 1];
    assert.ok(x < cell.x && y < cell.y && x + w > cell.x + cell.w && y + h > cell.y + cell.h);
  });
});

test('every building stands on its assigned plot, with the entrance in a key gap', () => {
  for (const layout of ['65', '108']) {
    const { field, bounds, cells } = farmFieldLayout(getKeyboardLayout(layout));
    const reserved = yardSpots(bounds.w, field).map(spot => spot.area);
    const pond = { x: bounds.w * .39, y: field.y * .54, w: bounds.w * .2, h: field.y * .33 };
    const buildings = ['cottage', 'well', 'windmill', 'doghouse', 'beehive'];
    const roster = new Map([...cells.keys()].map((key, index) => [key, buildings[index % buildings.length]]));
    const sites = layoutVillageSites(field, bounds.w, cells, roster, [...reserved, pond]);
    assert.equal(sites.length, cells.size);
    for (const { key, type, cell, gate } of sites) {
      const plot = cells.get(key);
      assert.equal(type, roster.get(key));
      assert.equal(gate.key, key);
      assert.equal(cell.x + cell.w / 2, plot.x + plot.w / 2);
      assert.ok(cell.y + cell.h * .87 > plot.y && cell.y + cell.h * .87 < plot.y + plot.h,
        `${key} foundation is inside its grass plot`);
      assert.equal(gate.y, plot.y + plot.h + 1);
      assert.ok(![...cells.values()].some(rect => gate.x >= rect.x && gate.x <= rect.x + rect.w &&
        gate.y >= rect.y && gate.y <= rect.y + rect.h), `${key} entrance stays between keys`);
    }
  }
});
