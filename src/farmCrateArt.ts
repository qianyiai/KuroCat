import { rounded } from './farmArt';
import { drawFarmAsset } from './farmSprites';

// Frame margins sit outside the simulation. The inside edges and floor share
// WALL with the solver, including when the entire canvas is scaled for DPR.
export const CRATE_WIDTH = 540, CRATE_HEIGHT = 340, WALL = 12;
export const FRAME_X = 30, FRAME_Y = 10, FRAME_WIDTH = 600, FRAME_HEIGHT = 365;
type Ctx = CanvasRenderingContext2D;

function gradient(c: Ctx, y: number, bottom: number, colors: string[]) {
  const fill = c.createLinearGradient(0, y, 0, bottom);
  colors.forEach((color,i) => fill.addColorStop(i / (colors.length - 1), color));
  return fill;
}

function face(c: Ctx, points: number[][], fill: string | CanvasGradient, stroke: string, weight = 1.8) {
  c.beginPath();
  points.forEach(([x,y],i) => i ? c.lineTo(x,y) : c.moveTo(x,y));
  c.closePath();
  c.fillStyle = fill; c.fill();
  c.lineJoin = 'round'; c.strokeStyle = stroke; c.lineWidth = weight; c.stroke();
}

function nail(c: Ctx, x: number, y: number) {
  c.beginPath(); c.arc(x,y,2.6,0,Math.PI*2); c.fillStyle = '#885727'; c.fill();
  c.beginPath(); c.arc(x-.4,y-.85,1.45,0,Math.PI*2); c.fillStyle = '#edc88a'; c.fill();
}

function leaf(c: Ctx, x: number, y: number, angle: number, scale: number) {
  c.save(); c.translate(x,y); c.rotate(angle); c.scale(scale,scale);
  c.beginPath(); c.moveTo(0,0); c.quadraticCurveTo(-9,-9,1,-18); c.quadraticCurveTo(9,-7,0,0);
  c.fillStyle = '#a3bb4f'; c.fill(); c.strokeStyle = '#7d8136'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(0,-2); c.lineTo(1,-13); c.stroke(); c.restore();
}

function daisies(c: Ctx, x: number, y: number) {
  c.save(); c.translate(x,y);
  for (let i=0; i<5; i++) {
    c.rotate(2*Math.PI/5); c.beginPath(); c.ellipse(0,-3.6,2.6,3.6,0,0,Math.PI*2);
    c.fillStyle = '#fff5d2'; c.fill(); c.strokeStyle = '#af8a47'; c.lineWidth = .65; c.stroke();
  }
  c.beginPath(); c.arc(0,0,2.5,0,Math.PI*2); c.fillStyle = '#edaf37'; c.fill(); c.restore();
}

export function paintCrateBack(c: Ctx) {
  if (drawFarmAsset(c,'crate:background',0,0,CRATE_WIDTH,CRATE_HEIGHT)) return;
  const right = CRATE_WIDTH-WALL, floor = CRATE_HEIGHT-WALL;
  c.save();
  c.fillStyle = '#a3713b'; c.fillRect(WALL-1,4,right-WALL+2,floor);
  c.beginPath(); c.rect(WALL,5,right-WALL,floor-5); c.clip();
  const colors = ['#bb8149','#c68c51','#c58a50','#c78e55','#c98d50','#be8149'];
  for (let i=0; i<6; i++) {
    const top = 5+i*55;
    c.fillStyle = gradient(c,top,top+55,[colors[i],'#c58a52',colors[i]]);
    c.fillRect(WALL,top,right-WALL,55);
    c.fillStyle = '#935d3370'; c.fillRect(WALL,top,right-WALL,1.5);
    c.fillStyle = '#f6c48785'; c.fillRect(WALL,top+2,right-WALL,.9);
    for (let j=0;j<4;j++) {
      const x = 17+(i*79+j*131)%436, y = top+10+(i*5+j*11)%37;
      c.beginPath(); c.moveTo(x,y); c.bezierCurveTo(x+25,y-3,x+51,y+1.8,x+78+(i%3)*11,y-.8);
      c.strokeStyle = j%2 ? '#9b633635' : '#eeb47765'; c.lineWidth = .9; c.stroke();
    }
  }
  for (const [x,y] of [[116,94],[419,237],[266,174]]) {
    c.beginPath(); c.moveTo(x-22,y); c.bezierCurveTo(x-7,y+1,x-2,y-5,x+6,y-2);
    c.bezierCurveTo(x+18,y+2,x+19,y,x+28,y); c.strokeStyle='#9d65334a'; c.stroke();
    c.beginPath(); c.ellipse(x+1,y,5,1.4,0,0,Math.PI*2); c.stroke();
  }
  const side = c.createLinearGradient(WALL,0,right,0);
  for (const [stop,color] of [[0,'#57331666'],[.09,'#71411e15'],[.48,'#ffcd8e18'],[.9,'#71411e12'],[1,'#57331669']] as const) side.addColorStop(stop,color);
  c.fillStyle=side; c.fillRect(WALL,5,right-WALL,floor);
  c.fillStyle=gradient(c,7,67,['#6435137d','#8a542600']); c.fillRect(WALL,7,right-WALL,60);
  c.fillStyle=gradient(c,floor-22,floor,['#854d2700','#60351575']); c.fillRect(WALL,floor-22,right-WALL,22);
  c.restore();
  for (const mirror of [false,true]) {
    c.save(); if(mirror) {c.translate(CRATE_WIDTH,0); c.scale(-1,1);}
    face(c,[[4,1],[WALL,8],[WALL,floor],[-12,341],[-25,196]],gradient(c,0,340,['#86502a','#c5894f','#ad6e3b']),'#784724');
    face(c,[[-25,196],[4,1],[9,5],[-17,196],[-6,335],[-12,341]],'#efb778','#966330',1.4);
    c.beginPath(); c.moveTo(6,33); c.lineTo(-12,197); c.lineTo(-4,310); c.strokeStyle='#e5aa6e'; c.stroke();
    c.beginPath(); c.moveTo(-22,195); c.lineTo(WALL,173); c.moveTo(-16,270); c.lineTo(WALL,251); c.strokeStyle='#966035'; c.stroke();
    c.restore();
  }
  rounded(c,-2,-5,544,17,4); c.fillStyle=gradient(c,-5,12,['#ffe0a0','#d59a58','#ab713b']); c.fill(); c.strokeStyle='#834e29'; c.lineWidth=2; c.stroke();
  c.fillStyle='#ffdc9c'; c.fillRect(4,-2,532,1.4);
  for(const x of [11,112,426,528]) nail(c,x,3);
}

export function paintCrateFront(c: Ctx) {
  if (drawFarmAsset(c,'crate:foreground',0,0,CRATE_WIDTH,CRATE_HEIGHT)) return;
  const floor=CRATE_HEIGHT-WALL;
  face(c,[[-12,341],[WALL,floor],[CRATE_WIDTH-WALL,floor],[552,341]],gradient(c,floor,342,['#ffe1a1','#e8aa63']),'#91602e');
  rounded(c,-13,339,566,11,3); c.fillStyle=gradient(c,338,351,['#eeb675','#b97b42','#91552e']); c.fill(); c.strokeStyle='#86532d'; c.lineWidth=1.8; c.stroke();
  c.fillStyle='#ffe2a0'; c.fillRect(0,340,540,1.5);
  for(const x of [8,183,358,532]) nail(c,x,344);
  for(const [x,y,a,s] of [[1,335,-.83,.95],[2,337,.5,.82],[-8,203,-.32,.7],[539,336,.81,.97],[537,337,-.43,.7],[546,214,.20,.7]]) leaf(c,x,y,a,s);
  daisies(c,3,333); daisies(c,537,333);
}
