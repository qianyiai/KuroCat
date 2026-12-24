import type { BuildingId } from './farmCatalog';
import { getFarmImage } from './farmSprites';
import type { MapProp } from './farmMap';
import type { FarmRect } from './farmArt';

type Brush = CanvasRenderingContext2D;
const ink = '#695842';

function polygon(c: Brush, points: number[], paper: string, shadow: string) {
  const wash = c.createLinearGradient(-8, -12, 9, 11);
  wash.addColorStop(0, paper);
  wash.addColorStop(1, shadow);
  c.fillStyle = wash;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
  c.strokeStyle = ink;
  c.stroke();
}
function oval(c: Brush, x: number, y: number, w: number, h: number, color: string) {
  c.beginPath();
  c.ellipse(x, y, Math.max(.1,w), Math.max(.1,h), 0, 0, 2*Math.PI);
  c.fillStyle = color;
  c.fill();
}
export function lamplight(c: Brush, x: number, y: number, r: number, strength = .54, rgb = '255,220,100') {
  const g = c.createRadialGradient(x,y,0,x,y,Math.max(.1,r));
  g.addColorStop(0, `rgba(${rgb},${strength})`);
  g.addColorStop(.35, `rgba(${rgb},${strength * .58})`);
  g.addColorStop(1,'rgba(255,213,126,0)');
  c.fillStyle = g;
  c.fillRect(x-r,y-r,r*2,r*2);
}

export const villageBuildingDepth = (cell: Readonly<FarmRect>) => cell.y + cell.h * .87;

export type VillageSite = {
  key: string;
  type: BuildingId;
  cell: FarmRect;
  area: FarmRect;
  gate: { key: string; x: number; y: number };
};

const yardSizes: Record<BuildingId, number> = { cottage: 1, windmill: .95, well: .79, doghouse: .78, beehive: .77 };

function villageSite(key: string, type: BuildingId, x: number, y: number, size: number): VillageSite {
  const unit = size * yardSizes[type];
  const tall = type === 'windmill';
  return {
    key, type,
    cell: { x: x - unit * .61, y: y - unit * .87, w: unit * 1.22, h: unit },
    area: { x: x - unit * .63, y: y - unit * (tall ? 1.40 : 1.23), w: unit * 1.26, h: unit * (tall ? 1.45 : 1.28) },
    gate: { key, x: x - unit * (type === 'cottage' ? .045 : 0), y: y + unit * .075 },
  };
}

function plotVillageSites(cells: ReadonlyMap<string, FarmRect>, buildings: ReadonlyMap<string, BuildingId>): VillageSite[] {
  return [...buildings].flatMap(([key, type]) => {
    const source = cells.get(key);
    if (!source) return [];
    const unit = Math.min(source.h * .88, source.w * .88 / 1.22);
    const x = source.x + source.w * .5;
    const y = source.y + source.h * .84;
    const site = villageSite(key, type, x, y, unit / yardSizes[type]);
    // The doorway is in the seam immediately below the occupied plot.
    site.gate = { key, x, y: source.y + source.h + 1 };
    return [site];
  }).sort((a, b) => a.gate.y - b.gate.y || a.gate.x - b.gate.x);
}

/** Keep every building rooted in the grass plot occupied by its real key. */
export function layoutVillageSites(_field: FarmRect, _width: number, cells: ReadonlyMap<string, FarmRect>,
  buildings: ReadonlyMap<string, BuildingId>, _reserved: readonly FarmRect[]): VillageSite[] {
  return plotVillageSites(cells, buildings);
}

/** The compact keyboard shares the same plot-anchored building placement. */
export function layoutCompactVillageSites(cells: ReadonlyMap<string, FarmRect>, buildings: ReadonlyMap<string, BuildingId>,
  _width: number, _edge: number, _rowHeight: number): VillageSite[] {
  return plotVillageSites(cells, buildings);
}

export function paintVillageGround(c: Brush, sites: readonly VillageSite[]): void {
  for (const { cell } of sites) {
    const { h: size } = cell;
    const x = cell.x + cell.w / 2;
    const y = villageBuildingDepth(cell);
    c.save();
    c.translate(x, y);
    c.scale(size * .77, size * .27);
    const contact = c.createRadialGradient(0, -.18, .18, 0, -.18, 1);
    contact.addColorStop(0, '#a09560a1');
    contact.addColorStop(.65, '#a4ac68a2');
    contact.addColorStop(1, '#a4ac6800');
    c.fillStyle = contact;
    c.fillRect(-1, -1.2, 2, 2.1);
    c.restore();

    c.beginPath();
    c.moveTo(x - size * .48, y - size * .067);
    c.bezierCurveTo(x - size * .38, y - size * .18, x + size * .28, y - size * .23, x + size * .49, y - size * .087);
    c.bezierCurveTo(x + size * .58, y - size * .034, x + size * .42, y + size * .078, x + size * .20, y + size * .079);
    c.bezierCurveTo(x - size * .02, y + size * .08, x - size * .38, y + size * .105, x - size * .48, y - size * .011);
    c.closePath();
    c.fillStyle = '#9daf63';
    c.fill();
    c.strokeStyle = 'rgba(86,111,49,.38)';
    c.lineWidth = Math.max(.6, size * .018);
    c.stroke();
    if (size > 35) for (const side of [-1, 1]) {
      oval(c, x + side * size * .52, y + size * .022, size * .087, size * .034, '#91a059');
      oval(c, x + side * size * .55, y - size * .003, size * .046, size * .030, '#b6c378');
    }
  }
}

export function drawKeyboardBuilding(c: Brush, x: number, y: number, size: number, type: BuildingId) {
  if (size <= 0) return;
  c.save();
  c.translate(x, y);
  c.scale(size / 12, size / 12);
  c.lineWidth = 1.35;
  c.lineJoin = 'round';
  if (type === 'windmill') {
    polygon(c, [-3,0,-2,-8,2,-8,3,0], '#f4e0ba', '#c3a479');
    polygon(c, [-6,-11,-4,-13,0,-9,4,-13,6,-11,2,-7,6,-3,4,-1,0,-5,-4,-1,-6,-3,-2,-7],
      '#fff0ca', '#b59774');
  } else if (type === 'well') {
    polygon(c, [-5,-5,5,-5,4,0,-4,0], '#e4d6bd', '#a49483');
    oval(c, 0, -5, 5.6, 2.6, ink);
    oval(c, 0, -5.4, 4.1, 1.45, '#91c4bf');
  } else if (type === 'beehive') {
    polygon(c, [-5,0,-6,-3,-5,-7,-2,-10,2,-10,5,-7,6,-3,5,0], '#f5d580', '#bc863c');
    oval(c, 0, -2, 2.2, 1.1, ink);
  } else {
    const dog = type === 'doghouse';
    polygon(c, [-5,0,-5,-6,0,-11,5,-6,5,0], '#f9e2ad', '#caaf87');
    polygon(c, [-6,-6,0,-12,6,-6,5,-5,0,-9,-5,-5], dog ? '#a7b291' : '#c77f61', dog ? '#68764f' : '#985944');
    oval(c, 0, -1.15, dog ? 2.3 : 1.3, dog ? 1.8 : 1.35, ink);
  }
  c.restore();
}

// Anchor the painted foundation at the clearing or compact site. Fixture coordinates follow the sprite.
function drawMiniature(c: Brush, cell: FarmRect, type: BuildingId, t: number, pulse: number, night: boolean): boolean {
  const body = getFarmImage(`building:${type}`);
  const sails = type === 'windmill' ? getFarmImage('building:sails') : undefined;
  if (!body || (type === 'windmill' && !sails)) return false;
  const unit = Math.min(cell.w,cell.h);
  const maxHeight = unit * (type === 'windmill' ? 1.37 : 1.22);
  const maxWidth = Math.min(cell.w * 1.14,unit * 1.40);
  const scale = Math.min(maxHeight/body.naturalHeight,maxWidth/body.naturalWidth);
  const w = body.naturalWidth*scale, h = body.naturalHeight*scale;
  const foot = villageBuildingDepth(cell);
  const left = cell.x+(cell.w-w)/2, top = foot-h;
  c.save();
  oval(c,left+w*.54,foot-unit*.055,w*.45,unit*.105,'rgba(69,62,39,.22)');
  c.translate(left,top);
  c.drawImage(body,0,0,w,h);
  if (sails) {
    c.translate(w*.49,h*.47);
    c.rotate(t/2200-2*Math.PI*pulse);
    const diameter = unit*1.16;
    c.drawImage(sails,-diameter/2,-diameter/2,diameter,diameter);
  } else if (type === 'cottage') {
    if(night){
      for (const [x,y] of [[.31,.785],[.467,.756],[.776,.744]]) {
        lamplight(c,w*x,h*y,w*.16,.62);
      }
    } else {
      for(let i=0;i<3;i++){
        const u=(t/2300+i/3)%1;
        oval(c,w*.71+Math.sin(u*3)*unit*.09,h*.355-u*unit*.27,
          unit*(.021+.043*u),unit*(.022+.035*u),`rgba(245,235,216,${(1-u)*(.56+pulse*.22)})`);
      }
    }
  } else if(type==='well'){
    const u=(t/1600)%1;
    c.beginPath();
    c.ellipse(w*.51,h*.671,Math.max(.1,w*(.035+u*.11)),Math.max(.1,h*(.008+u*.018)),0,0,Math.PI*2);
    c.strokeStyle=`rgba(220,250,238,${1-u})`;c.lineWidth=.7;c.stroke();
    if(pulse>.05)for(let i=0;i<3;i++) oval(c,w*(.44+i*.07),h*.66-unit*(1-pulse)*(.12+.06*(i%2)),unit*.018*pulse,unit*.027*pulse,'#b5ebe1');
  } else if(type==='doghouse'){
    c.translate(w*.40,h*.869);c.scale(unit/33,unit/33);
    // The painted puppy is part of the kennel. A wag and a rising heart respond to a tap.
    if(pulse>.05) oval(c,5.6+Math.sin(t/65)*pulse,1.6,1.8,.85,'#dc9c56');
    if(pulse>.1){
      const y=-4-(1-pulse)*6;
      c.fillStyle='#dc9291';c.beginPath();c.moveTo(5,y+2.8);c.bezierCurveTo(-.7,y-1,3,y-3.8,5,y-1.4);
      c.bezierCurveTo(7,y-3.8,10.7,y-1,5,y+2.8);c.fill();
    }
  } else if(type==='beehive'){
    if(night) lamplight(c,w*.42,h*.74,unit*.39,.23,'255,176,89');
    for(let i=0;i<(night?0:2);i++){
      const a=t/680+i*2.8;
      const x=w*.45+Math.cos(a)*w*(.4+pulse*.13),y=h*(.47+Math.sin(2*a)*.21);
      oval(c,x,y-unit*.033,unit*.054,unit*.034,'#fff4d5');
      oval(c,x,y,unit*.052,unit*.036,'#6c4828');
      oval(c,x+unit*.012,y,unit*.025,unit*.027,'#f6bd47');
    }
  }
  c.restore();
  return true;
}

export function drawVillageBuilding(c: Brush, cell: FarmRect, type: BuildingId, t: number, age: number, night: boolean, level = 1) {
  drawStructure(c, cell, type, t, age, night);
  if (level < 2) return;
  // An enamel pennant on the foundation stays legible at both keyboard scales.
  const unit = Math.min(cell.w, cell.h);
  c.save();
  c.translate(cell.x + cell.w / 2 + unit * .33, villageBuildingDepth(cell) - unit * .18);
  c.scale(unit / 36, unit / 36);
  c.lineWidth = 1;
  polygon(c, [-5,-6, 5,-6, 5,3, 0,6, -5,3], level === 3 ? '#ffcf59' : '#acf1dd', level === 3 ? '#e68d33' : '#459f93');
  c.fillStyle = '#56331e';
  for (let i = 0; i < level; i++) c.fillRect((i - (level - 1) / 2) * 2.6 - .75, -3, 1.5, 5.5);
  c.restore();
}

function drawStructure(c: Brush, cell: FarmRect, type: BuildingId, t: number, age: number, night: boolean) {
  const scale = Math.min(cell.w,cell.h)/34;
  const pulse = Math.exp(-Math.max(0,age)/430);
  if (drawMiniature(c,cell,type,t,pulse,night)) return;
  c.save();
  c.translate(cell.x+cell.w/2,cell.y+cell.h*.53);
  c.scale(scale,scale);
  c.lineWidth = .95;
  c.lineJoin = 'round';
  oval(c,1,10,13,3.2,'rgba(76,66,47,.30)');
  if (type === 'well') {
    polygon(c,[-10,-1,10,-1,9,8,5,11,-6,11,-10,7], '#d4ceae','#a39a84');
    oval(c,0,-1,11,4.4,ink);
    oval(c,0,-1.2,8.8,2.8,'#8bbab4');
    oval(c,0,-1.2,2+(t/760%1)*5,.63,'#d6e8d9');
    c.fillStyle='#8e7960';
    c.fillRect(-9,-10,1.7,11); c.fillRect(8,-10,1.7,11);
    polygon(c,[-13,-9,-6,-15,8,-15,13,-9,1,-7],'#b9bf9b','#829378');
    for(let i=0;i<3;i++) oval(c,-5+i*5,-2-pulse*(7+i%2*3),pulse,1.4*pulse,'#cdf2e6');
  } else if (type === 'beehive') {
    if(night) lamplight(c,0,4,17,.27,'255,176,89');
    polygon(c,[-8,6,9,6,9,11,7,11,7,8,-6,8,-6,11,-8,11],'#c6a17a','#927351');
    for(let i=0;i<4;i++) {
      const half = 5+Math.sin(i*.76)*4;
      polygon(c,[-half,-9+i*4,half,-9+i*4,half+1,-5+i*4,-half-1,-5+i*4],'#f9d58b','#ca9959');
    }
    oval(c,1,3,2,1.7,ink);
    for(let i=0;i<2;i++){
      const a=t/680+i*2.5;
      const x=Math.cos(a)*(11+pulse*2), y=-7+Math.sin(2*a)*3;
      oval(c,x,y-1.2,1.5,1.2,'#f1efd9'); oval(c,x,y,1.7,.95,'#805b34');
    }
  } else if (type === 'windmill') {
    polygon(c,[-6,-8,5,-8,9,10,-9,10],'#fbebc9','#beaa86');
    polygon(c,[-8,-8,0,-14,8,-8],'#b98268','#996c51');
    oval(c,1,7,2.1,3.1,ink);
    c.translate(0,-5);
    c.rotate(t/1900 - 2*Math.PI*pulse);
    for(let i=0;i<4;i++) {
      polygon(c,[-.5,0,-1,-12,-4.6,-10,-3.2,-4,.3,-3],'#fff0c9','#c7ad83');
      c.rotate(Math.PI/2);
    }
    oval(c,0,0,1.6,1.6,ink);
  } else {
    const dog = type === 'doghouse';
    if(!dog) {
      polygon(c,[5,-13,8,-13,8,-5,5,-5],'#c3977a','#996e59');
      if(!night) for(let i=0;i<3;i++) {
        const u=(t/2300+i/3)%1;
        oval(c,7+Math.sin(u*4)*2,-13-u*7,1+1.8*u,1+u,`rgba(237,229,212,${(1-u)*.58})`);
      }
    }
    polygon(c,[-10,-4,1,-11,11,-4,10,9,-9,10],'#f4dcb2','#bc9d77');
    polygon(c,[-13,-4,-2,-14,4,-14,14,-5,10,-3,0,-10,-9,-2],
      dog?'#afbf99':'#d5a18b',dog?'#849472':'#ae7561');
    if(dog) {
      oval(c,0,6,5.7,5.4,'#695540');
      const bob=Math.sin(t/420)*.55-pulse*2;
      oval(c,4.5+Math.sin(t/190)*pulse*2,7,2.8,1.4,'#ce9f6c');
      oval(c,0,5+bob,4.4,3.8,'#e5b87d');
      for(const side of [-1,1]) {
        oval(c,side*3.4,3.4+bob,1.4,2.3,'#996848');
        oval(c,side*1.6,4.8+bob,.5,.55,ink);
      }
      oval(c,0,6+bob,.9,.7,ink);
      if(pulse>.08) {
        const y=-6-6*(1-pulse);
        oval(c,7,y,1.6,1.4,'#d88c82'); oval(c,9,y,1.6,1.4,'#d88c82');
        polygon(c,[5.8,y,10.2,y,8,y+3],'#e9aca0','#d88c82');
      }
    } else {
      polygon(c,[-7,1,-3,1,-3,9,-7,9],'#aa8965','#856949');
      c.fillStyle=night?'#ffe49a':'#9fbbab'; c.fillRect(1,-1,6,5);
      c.fillStyle=ink; c.fillRect(3.5,-1,.7,5); c.fillRect(1,1,6,.65);
      if(night) lamplight(c,4,1,21,.45);
    }
  }
  c.restore();
}

export function drawRoadProp(c: Brush, p: MapProp, night: boolean, unit: number) {
  c.save();
  c.translate(p.x,p.y);
  oval(c,0,0,4.5,1.5,'rgba(76,66,46,.32)');
  c.lineWidth=.8;
  if(p.kind==='lamp'){
    const lamp=getFarmImage(night?'prop:lamppost-night':'prop:lamppost');
    if(lamp){
      const h=unit*.57,w=h*lamp.naturalWidth/lamp.naturalHeight;
      c.drawImage(lamp,-w/2,-h,w,h);
      if(night) lamplight(c,0,-h*.59,unit*.75,.49);
      c.restore();return;
    }
  }
  if(p.kind==='pot'){
    polygon(c,[-4,-6,4,-6,3,0,-2.6,0],'#daa786','#ac785e');
    for(let i=0;i<3;i++) oval(c,-2+i*2,-7-i%2*2,1.8,2.8,['#85936b','#9fad7c','#92a17b'][i]);
  } else {
    c.fillStyle='#6b6252'; c.fillRect(-1,-12,2,12);
    if(p.kind==='lamp'){
      polygon(c,[-3.4,-13,3.4,-13,2,-7,-2,-7],night?'#fff2ad':'#d6d6b7',night?'#f2c673':'#abae95');
      polygon(c,[-4.5,-13,0,-17,4.5,-13],'#8c9482','#666d60');
      if(night) lamplight(c,0,-10,unit*1.65,.60);
    } else polygon(c,[-5,-12,2,-12,5,-10,2,-8,-5,-8],'#d8bd95','#b79468');
  }
  c.restore();
}
