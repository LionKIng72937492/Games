import { B, BLOCKS, WALLS } from '../data/blocks.js';
import { ITEMS } from '../data/content.js';
import { crystal, polygon } from './landscape.js';
import { random } from './math.js';

export const TILE = 16;
const VARIANTS = 8;

export function tint(color, shade) {
  const rgb = parseInt(color.slice(1), 16);
  return 'rgb(' + [16, 8, 0].map(offset => Math.max(0, Math.min(255, (rgb >> offset & 255) + shade))).join(',') + ')';
}
function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
}
function sediment(ctx, x, y, color, seed, kind) {
  if (kind === 'turf') {
    sediment(ctx, x, y, '#765641', seed, 'earth');
    rect(ctx, x, y, 16, 3, tint(color, -17));
    for (let i = 0; i < 16; i++) {
      const depth = Math.round(random(seed, i, 1) * 4);
      rect(ctx, x + i, y + 1, 1, 2 + depth, tint(color, -13 + depth * 3));
      if (i % 3 !== 1) rect(ctx, x + i, y, 2, 1, tint(color, 15 + depth * 4));
    }
    return;
  }
  rect(ctx, x, y, 16, 16, color);
  if (kind === 'plank' || kind === 'brick') {
    for (let row = 0; row < 16; row += kind === 'brick' ? 5 : 4) {
      const seam = (seed + row * 3) % 15;
      rect(ctx, x, y + row, 16, 1, tint(color, 20));
      rect(ctx, x, y + row + 3, 16, 1, tint(color, -25));
      rect(ctx, x + seam, y + row, 1, 3, tint(color, -21));
    }
  }
  for (let i = 0; i < 34; i++) {
    const a = random(seed, i), b = random(seed, i, 9);
    const dx = Math.floor(a * 15), dy = Math.floor(b * 15);
    const signed = (random(seed, i, 8) - .54) * (kind === 'rock' ? 52 : 37);
    const size = kind === 'rock' ? 2 + Math.floor(a * 4) : 1 + Math.floor(a * 3);
    rect(ctx, x + dx, y + dy, Math.min(16 - dx, size), i % 7 === 0 ? 2 : 1, tint(color, Math.floor(signed)));
  }
  if (kind === 'rock') for (let i = 0; i < 3; i++) {
    const px = x + 2 + Math.floor(random(seed, i, 10) * 10), py = y + i * 5 + 1;
    polygon(ctx, [[px - 1, py], [px + 3, py], [px + 5, py + 2], [px + 1, py + 4], [px - 2, py + 3]], tint(color, -15));
    rect(ctx, px, py, 4, 1, tint(color, 12));
  }
}
function objectTile(ctx, x, y, block, variant) {
  const { kind, color } = block;
  const r = (dx, dy, w, h, fill = color) => rect(ctx, x + dx, y + dy, w, h, fill);
  const dark = tint(color, -38), bright = tint(color, 29);
  if (kind === 'trunk') {
    r(4, 0, 9, 16, '#493934'); r(5, 0, 7, 16); r(5, 0, 2, 16, tint(color, 15));
    r(8, variant, 2, 8, dark); r(11, variant + 3, 1, 7, '#735640');
    if (variant % 3 === 0) { r(2, 8, 5, 2, dark); r(1, 5, 2, 4, '#635240'); }
    if (variant % 3 === 1) { r(12, 7, 3, 2, dark); r(14, 5, 2, 3, '#635240'); }
  } else if (kind === 'leaf') {
    r(0, 0, 16, 16, tint(color, -30));
    for (let i = 0; i < 37; i++) {
      const dx = Math.floor(random(variant, i) * 16), dy = Math.floor(random(variant + 3, i) * 16);
      r(dx, dy, 2 + i % 4, 1 + i % 2, tint(color, (i % 7) * 6 - 22));
      if (i % 5 === 0) r(dx, dy - 1, 2, 1, tint(color, 26));
    }
  } else if (kind === 'spire') {
    crystal(ctx, x + 4, y + 16, 7 + variant % 3, '#62b6b5');
    crystal(ctx, x + 12, y + 16, 7 + (variant + 1) % 4, '#69cbc6');
    crystal(ctx, x + 8, y + 16, 12 + variant % 3, color);
  } else if (kind === 'flower' || kind === 'sprig' || kind === 'fungus') {
    for (let i = 0; i < 4; i++) {
      const dx = 2 + i * 3, top = 8 + (i + variant) % 4;
      r(dx, top, 1, 16 - top, kind === 'fungus' ? '#a38b9e' : '#659553');
      r(dx - 1, top + 3, 2, 1, '#84aa64');
      r(dx + 1, top + 1, 1, 2, '#95bb73');
      if (kind === 'flower' && i % 2 || kind === 'fungus' && i < 3) {
        r(dx - 1, top - 2, 4, 2); r(dx, top - 3, 2, 1, bright);
        r(dx, top - 1, 1, 1, kind === 'fungus' ? '#e2cced' : '#987041');
      }
    }
  } else if (kind === 'gate') {
    if (block.close) { r(1, 0, 4, 16, dark); r(2, 0, 1, 16, bright); }
    else { r(0, 0, 16, 16, dark); r(2, 0, 12, 16); r(3, 0, 1, 16, bright); r(8, 0, 1, 16, dark); r(12, 7, 2, 2, '#efcc86'); }
  } else if (kind === 'torch') {
    r(7, 8, 3, 8, '#574037'); r(7, 8, 1, 8, '#a57956');
    r(6, 4, 5, 5, '#e39058'); r(7, 2, 3, 6, color); r(8, 3, 1, 4, '#fce6af');
  } else if (kind === 'lamp') {
    r(7, 0, 2, 4, '#6d6661'); r(4, 3, 8, 2, '#a39e7b');
    r(3, 5, 10, 7, '#355a56'); r(5, 5, 6, 7); r(7, 6, 2, 4, '#f3f6cf'); r(4, 12, 8, 2, '#8f9c7f');
  } else if (kind === 'chest') {
    r(1, 7, 14, 9, '#49382e'); r(2, 5, 12, 9); r(3, 5, 10, 2, bright);
    r(3, 7, 1, 8, dark); r(12, 7, 1, 8, dark); r(1, 9, 14, 1, '#634834'); r(7, 8, 3, 4, '#f1d394'); r(8, 9, 1, 2, '#66543a');
  } else if (kind === 'rope') {
    r(7, 0, 3, 16, dark);
    for (let i = 0; i < 16; i += 3) { r(6, i, 5, 1); r(7, i + 1, 1, 1, bright); }
  } else if (kind === 'platform') {
    r(0, 0, 16, 4, dark); r(0, 0, 16, 1, bright); r(2, 1, 13, 2);
    r(2, 4, 2, 3, dark); r(11, 4, 2, 3, dark);
  } else if (kind === 'window') {
    r(1, 1, 14, 14, '#a1a28a'); r(2, 2, 12, 12, '#53929280');
    r(2, 2, 12, 1, '#bde0c4'); r(7, 2, 1, 12, '#a4ac92'); r(2, 7, 12, 1, '#a4ac92'); r(4, 3, 2, 1, '#d1e5cb');
  } else if (kind === 'bed') {
    r(1, 7, 2, 9, '#a67b55'); r(2, 13, 13, 3, '#735237'); r(14, 11, 1, 5, '#9f795c');
    r(2, 10, 12, 3); r(3, 9, 4, 2, '#e2c8b1'); r(7, 9, 6, 1, bright);
  } else if (kind === 'furnace') {
    r(3, 5, 10, 11, dark); r(5, 3, 6, 2); r(2, 8, 12, 6);
    r(4, 12, 8, 3, '#463533'); r(6, 11, 4, 3, '#d67a53'); r(7, 12, 2, 2, '#ffce89');
    r(4, 6, 8, 1, bright); r(4, 9, 2, 1, bright); r(10, 9, 2, 1, bright);
  } else if (kind === 'anvil') {
    r(2, 6, 12, 3); r(2, 6, 12, 1, bright); r(5, 9, 5, 3, dark); r(7, 12, 2, 2); r(3, 14, 10, 2, '#483935');
  } else if (kind === 'banner') {
    r(2, 2, 12, 1, '#ae926a'); r(4, 3, 8, 9, dark); r(5, 3, 6, 9); r(6, 12, 4, 2); r(7, 5, 2, 4, '#edd6a0');
  } else {
    const top = kind === 'chair' ? 10 : 7;
    r(2, top, 12, 2); r(2, top, 12, 1, bright); r(3, top + 2, 2, 14 - top, dark); r(11, top + 2, 2, 14 - top, dark);
    if (kind === 'chair') { r(3, 4, 2, 7, dark); r(4, 4, 6, 2); }
    if (kind === 'bench') { r(4, 11, 8, 2); r(4, 4, 5, 3, '#6a5b4d'); r(5, 4, 5, 1, '#b4aa88'); }
  }
}

export class Atlas {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = TILE * VARIANTS;
    this.canvas.height = TILE * (BLOCKS.length + WALLS.length);
    const ctx = this.canvas.getContext('2d');
    for (let v = 0; v < VARIANTS; v++) {
      for (const tile of BLOCKS.slice(1)) {
        const x = v * TILE, y = tile.id * TILE;
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, TILE, TILE); ctx.clip();
        if (tile.kind === 'ore') {
          sediment(ctx, x, y, tile.id >= B.ember ? '#624c64' : '#4d5a6c', 7 + v * 11, 'rock');
          for (let i = 0; i < 6; i++) {
            const px = x + 2 + Math.floor(random(v + 75, i) * 10);
            const py = y + 2 + Math.floor(random(v + 8, i) * 11);
            polygon(ctx, [[px - 1,py + 1],[px + 1,py - 1],[px + 4,py],[px + 3,py + 3],[px,py + 3]], tile.color);
            rect(ctx, px + 1, py, 2, 1, tint(tile.color, 46));
          }
        } else if (['turf', 'rock', 'earth', 'plank', 'brick'].includes(tile.kind)) sediment(ctx, x, y, tile.color, 5 + v * 17, tile.kind);
        else objectTile(ctx, x, y, tile, v);
        ctx.restore();
      }
      for (let i = 1; i < WALLS.length; i++) {
        const y = (BLOCKS.length + i) * TILE;
        const x = v * TILE;
        sediment(ctx, x, y, WALLS[i].color, 101 + v * 13, WALLS[i].item ? (i === 5 ? 'plank' : 'brick') : 'rock');
        if (i === 3 || i === 4) {
          const vein = i === 3 ? '#5c6995' : '#754858', base = i === 3 ? '#3a4461' : '#52394a';
          for (let n = 0; n < 4; n++) {
            const lane = n * 4 + (v % 2), offset = (n % 2) * (2 + v % 4);
            rect(ctx, x + lane, y + offset, 3, 16 - offset, base);
            rect(ctx, x + lane, y + offset, 1, 9 - offset, vein);
          }
        }
      }
    }
  }
  draw(ctx, id, x, y, variant = 0, wall = false, scale = TILE) {
    ctx.drawImage(this.canvas, variant * TILE, (wall ? id + BLOCKS.length : id) * TILE, TILE, TILE, x, y, scale, scale);
  }
}

const iconCache = new Map();
export function iconURL(item, atlas) {
  if (iconCache.has(item.id)) return iconCache.get(item.id);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 20;
  const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const c = item.color, hi = tint(c, 36), lo = tint(c, -40);
  const p = (points, color = c) => polygon(ctx, points, color);
  if (item.tile || item.wall) atlas.draw(ctx, item.tile || item.wall, 2, 2, 2, !!item.wall);
  else if (['blade', 'axe', 'pick', 'staff', 'arrow'].includes(item.icon)) {
    p([[3,16],[14,5],[16,7],[5,18]], '#ad825d');
    p([[3,16],[6,13],[8,15],[5,18]], '#63504b');
    if (item.icon === 'blade') {
      p([[7,11],[13,4],[18,2],[16,8],[9,14]], c); p([[9,11],[17,3],[14,8],[10,13]], hi);
      p([[5,10],[11,16],[10,17],[4,11]], '#e5b881');
    }
    if (item.icon === 'pick') { p([[5,7],[9,3],[14,3],[18,7],[19,11],[14,7],[10,6]], c); p([[7,5],[12,3],[16,5],[13,5]], hi); }
    if (item.icon === 'axe') { p([[9,5],[13,3],[18,6],[16,11],[12,12],[10,9]], lo); p([[9,5],[13,3],[15,4],[12,7],[10,9]], hi); }
    if (item.icon === 'staff') { p([[11,4],[15,1],[19,5],[16,10],[12,9]], c); p([[13,4],[15,2],[17,5],[14,7]], hi); }
    if (item.icon === 'arrow') { p([[12,5],[18,2],[16,9]], hi); p([[2,14],[5,14],[6,17],[2,18]], c); }
  } else if (item.icon === 'bow') {
    p([[4,3],[13,3],[17,7],[17,12],[12,17],[5,18],[11,15],[15,11],[15,7],[11,5]], c);
    p([[4,3],[6,4],[6,17],[5,18]], '#e4d2b3');
  } else if (item.icon === 'coat') {
    p([[7,3],[13,3],[18,7],[15,11],[15,17],[5,17],[5,11],[2,7]], c);
    p([[7,4],[10,7],[13,4],[12,12],[8,12]], lo); rect(ctx, 6, 14, 8, 1, hi);
  } else if (item.icon === 'boots') {
    p([[5,3],[11,3],[12,11],[16,12],[17,17],[4,17],[4,9]], c);
    rect(ctx, 5, 5, 5, 2, hi); rect(ctx, 4, 15, 13, 2, lo);
  } else if (item.icon === 'potion') {
    p([[7,2],[13,2],[13,7],[16,10],[16,15],[13,17],[7,17],[4,15],[4,10],[7,7]], '#b5b3a8');
    p([[6,11],[14,10],[15,14],[12,16],[8,16],[5,14]], c);
    rect(ctx, 8, 2, 4, 2, '#8b634b'); rect(ctx, 6, 10, 1, 4, '#efe3ba');
  } else if (item.icon === 'bar') {
    p([[3,9],[7,5],[16,5],[18,9],[16,15],[3,15]], lo);
    p([[3,9],[7,5],[16,5],[18,9],[14,11],[5,11]], hi); rect(ctx, 5, 11, 10, 3, c);
  } else if (item.id === 'coin') {
    p([[7,2],[13,2],[17,6],[17,14],[13,18],[7,18],[3,14],[3,6]], '#895a3e');
    p([[7,3],[12,3],[15,6],[15,13],[12,16],[7,16],[4,13],[4,6]], c);
    p([[9,5],[12,8],[12,11],[9,14],[7,11],[7,8]], '#ae7b49'); rect(ctx, 6, 5, 4, 1, '#fff1ae');
  } else if (['leaf', 'fiber', 'flower'].includes(item.id)) {
    p([[4,16],[14,5],[15,7],[5,18]], '#9c8a5d');
    p([[6,12],[4,7],[8,6],[11,7],[11,4],[16,2],[18,6],[15,11],[12,10],[12,14],[8,15]], c);
    p([[6,8],[10,9],[10,11],[8,11]], hi); rect(ctx, 13, 4, 2, 2, hi);
  } else {
    p([[9,2],[14,4],[17,8],[16,13],[11,17],[6,16],[3,12],[4,6]], lo);
    p([[9,3],[14,5],[16,10],[11,15],[6,13],[5,7]], c);
    p([[9,3],[14,5],[10,9],[5,7]], hi); rect(ctx, 7, 5, 2, 2, '#fff3cb');
  }
  const url = canvas.toDataURL();
  iconCache.set(item.id, url);
  return url;
}

export function traveler(ctx, x, y, facing, speed, time, color, swing = 0, armor = '') {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(facing, 1);
  const stride = Math.abs(speed) > .3 ? Math.round(Math.sin(time * (11 + Math.abs(speed) * 1.3)) * 3) : 0;
  const hood = tint(color, -30), light = tint(color, 24);
  rect(ctx, -6, -5 + stride * .6, 5, 5, '#252d39'); rect(ctx, -5, -5 + stride * .6, 4, 2, '#736657');
  rect(ctx, 1, -5 - stride * .6, 5, 5, '#2a303e'); rect(ctx, 2, -5 - stride * .6, 4, 2, '#8f755e');
  polygon(ctx, [[-5,-19], [6,-18], [7,-12], [5,-5], [-5,-6], [-8,-11]], armor || '#557477');
  polygon(ctx, [[-6,-19],[-9,-18],[-10,-12],[-13 + stride,-8],[-7,-7],[-5,-13]], '#793f42');
  rect(ctx, -6, -10, 11, 2, '#423938'); rect(ctx, 1, -10, 3, 2, '#d7ae72');
  rect(ctx, -7, -22, 13, 3, color); rect(ctx, -6, -27, 11, 6, hood); rect(ctx, -4, -28, 8, 2, light); rect(ctx, -7, -25, 2, 4, color);
  rect(ctx, 0, -23, 7, 5, '#b68463'); rect(ctx, 3, -24, 5, 4, '#f4c79b'); rect(ctx, 6, -23, 1, 1, '#31363a');
  rect(ctx, -5, -19, 11, 2, light); rect(ctx, -7, -17, 5, 2, hood);
  rect(ctx, 5, -17, 4, 5, armor || '#728a7f'); rect(ctx, 7, -13, 3, 3, '#e6ae83');
  if (swing > 0) {
    ctx.save(); ctx.translate(8, -13); ctx.rotate(-1.65 + (1 - swing / .23) * 2.55);
    rect(ctx, -2, -5, 4, 2, '#dba879'); rect(ctx, 0, -14, 2, 13, '#947653'); rect(ctx, -3, -19, 7, 4, '#ecddab'); ctx.restore();
  }
  ctx.restore();
}

export function creature(ctx, enemy, x, y) {
  const { color, behavior, name } = enemy.def;
  const palette = enemy.flash ? '#fff2be' : color;
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  const flip = enemy.face || 1;
  ctx.scale(flip, 1);
  const p = (points, fill = palette) => polygon(ctx, points, fill);
  if (enemy.boss) {
    const bob = Math.round(Math.sin(enemy.t * 4) * 2);
    if (enemy.boss === 'grove') {
      const dark = '#543e3a', leaf = enemy.phase ? '#a56b59' : '#527950';
      p([[-26,-4],[-19,-15],[-23,-28],[-12,-42],[9,-44],[20,-33],[19,-15],[27,-2],[15,-4],[10,-15],[-7,-14],[-17,-3]], dark);
      p([[-19,-36],[-17,-49],[-25,-56],[-17,-55],[-12,-49],[-9,-57],[-4,-55],[-7,-39],[3,-42],[11,-52],[14,-62],[18,-58],[17,-51],[25,-55],[24,-49],[18,-44],[17,-34]], '#7c6949');
      p([[-25,-28],[-22,-39],[-15,-47],[-9,-40],[-2,-48],[10,-44],[18,-47],[23,-32],[10,-34],[2,-38],[-6,-34]], leaf);
      p([[-13,-27],[-4,-33],[9,-31],[15,-21],[9,-14],[-5,-13],[-14,-20]], '#a47b57');
      rect(ctx, -9, -25, 6, 3, palette); rect(ctx, 5, -25, 6, 3, palette);
      p([[0,-22],[5,-17],[0,-11],[-5,-16]], palette);
    } else if (enemy.boss === 'coil') {
      for (let i = 7; i >= 0; i--) {
        const sx = -i * 6 + 21, sy = -18 + Math.sin(enemy.t * 5 - i * .65) * (4 + i);
        p([[sx - 7,sy],[sx - 1,sy - 10],[sx + 7,sy - 6],[sx + 8,sy + 5],[sx,sy + 9]], i % 2 ? '#407a83' : palette);
        p([[sx - 4,sy - 4],[sx,sy - 9],[sx + 5,sy - 4],[sx + 1,sy]], '#d8fbec');
      }
      p([[4,-35],[14,-43],[28,-39],[34,-29],[29,-24],[17,-22],[8,-27]], '#65b2ac');
      p([[14,-39],[24,-36],[31,-29],[19,-27],[11,-31]], palette); rect(ctx, 21, -33, 5, 2, '#fff9ca');
    } else {
      p([[-28,-13],[-19,-21],[-16,-42],[-7,-49],[0,-57],[7,-49],[16,-42],[19,-21],[28,-13],[23,-9],[-23,-9]], '#653f4b');
      p([[-24,-15],[-16,-23],[-12,-41],[-3,-50],[3,-50],[12,-41],[16,-23],[24,-15]], '#a76755');
      p([[-18,-15],[-12,-25],[-7,-38],[-2,-42],[0,-20],[6,-37],[11,-25],[17,-15]], '#e08c66');
      rect(ctx, -23, -15, 46, 3, palette); rect(ctx, -5, -12, 10, 5, '#37323f');
      p([[0,-12],[5,-5 + bob],[0,3 + bob],[-5,-5 + bob]], palette);
      for (let index = 0; index < 4; index++) rect(ctx, -18 + index * 10, -13, 2, 4, '#ffd296');
    }
  } else if (behavior === 'fly') {
    const wing = Math.round(Math.sin(enemy.t * 20) * 4);
    p([[-1,-10],[-8,-15 + wing],[-12,-11 + wing],[-8,-4],[-2,-5]], tint(color, -27));
    p([[1,-9],[7,-15 - wing],[12,-11 - wing],[8,-5],[2,-4]], palette);
    p([[-3,-10],[1,-14],[5,-9],[4,-3],[0,-1],[-4,-5]], tint(color, -45));
    rect(ctx, 1, -9, 2, 2, '#f9ecc7');
    rect(ctx, -1, -11, 2, 2, palette);
  } else if (behavior === 'shy' || behavior === 'pounce') {
    const foot = Math.sin(enemy.t * 14) > 0 ? 2 : 0;
    p([[-8,-3],[-7,-9],[-2,-12],[6,-11],[10,-7],[8,-3],[3,-2],[3,foot - 2],[-3,-3],[-7,foot - 2]], tint(color, -36));
    p([[-7,-5],[-6,-9],[-1,-12],[4,-11],[5,-7],[1,-4]], palette);
    p([[1,-10],[0,-17],[2,-17],[5,-11],[6,-18],[8,-16],[8,-9]], palette);
    rect(ctx, 6, -9, 2, 2, '#fff0b2');
  } else {
    const shell = behavior === 'charge' || name === 'Tide Crawler';
    p([[-9,-2],[-9,-7],[-6,-10],[-2,-13],[4,-12],[8,-9],[11,-4],[8,-2]], tint(color, -43));
    p([[-8,-5],[-6,-9],[-2,-11],[4,-11],[8,-7],[7,-4],[-2,-5]], palette);
    rect(ctx, -3, -10, 4, 1, tint(color, 55));
    rect(ctx, 6, -7, 2, 2, '#fceec8'); rect(ctx, 8, -6, 1, 1, '#303944');
    if (shell) for (let i = 0; i < 4; i++) rect(ctx, -8 + i * 4, -3, 2, 3, tint(color, -53));
  }
  ctx.restore();
}

export function worldDrop(ctx, drop, x, y) {
  const c = ITEMS[drop.id].color;
  if (ITEMS[drop.id].rarity > 1) crystal(ctx, Math.round(x), Math.round(y), 8, c);
  else {
    rect(ctx, x - 3, y - 5, 6, 5, tint(c, -29)); rect(ctx, x - 2, y - 5, 4, 3, c); rect(ctx, x - 2, y - 5, 2, 1, tint(c, 35));
  }
}
