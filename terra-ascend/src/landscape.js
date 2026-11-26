import { hash, lerp, noise, random, wrap } from './math.js';

const TAU = Math.PI * 2;
const palettes = [
  ['#234659', '#82a695', '#edba7b', '#779c96', '#588581', '#386c69', '#2a5352', '#20433f'],
  ['#273b49', '#8b9a78', '#edbe7a', '#899780', '#687f70', '#4e695b', '#3c5649', '#293f39'],
  ['#403343', '#ac8263', '#f4bc7d', '#b18879', '#906967', '#765956', '#674944', '#514037'],
  ['#233954', '#7597a7', '#cfdbca', '#94b7bd', '#7398a7', '#537790', '#3c6074', '#2b495e'],
  ['#153044', '#638d79', '#e0bf82', '#6e9a87', '#4c7d6d', '#35665b', '#225347', '#153f40'],
  ['#273850', '#639395', '#e4c99f', '#8bafab', '#69949a', '#477582', '#355d6d', '#244756'],
];
const night = ['#091322', '#17283e', '#464762', '#33465c', '#283b55', '#22334a', '#182a3d', '#122432'];
const peaks = [
  [[0,.82],[.05,.65],[.11,.48],[.16,.58],[.23,.29],[.30,.36],[.38,.57],[.44,.55],[.51,.18],[.57,.34],[.62,.29],[.71,.59],[.77,.45],[.84,.22],[.92,.37],[1,.57]],
  [[0,.72],[.07,.60],[.13,.64],[.20,.49],[.25,.55],[.34,.32],[.38,.41],[.46,.54],[.54,.48],[.61,.65],[.67,.53],[.78,.64],[.87,.47],[.95,.53],[1,.61]],
  [[0,.64],[.07,.68],[.16,.69],[.24,.75],[.32,.72],[.40,.66],[.49,.71],[.59,.64],[.68,.68],[.76,.61],[.84,.67],[.92,.58],[1,.62]],
];
const skySeed = hash('the-drift-at-dawn');
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function blend(a, b, t) {
  const from = Number.parseInt(a.slice(1), 16), to = Number.parseInt(b.slice(1), 16);
  return 'rgb(' + [16, 8, 0].map(shift => Math.round(lerp(from >> shift & 255, to >> shift & 255, t))).join(',') + ')';
}
export function polygon(ctx, points, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}
export function glow(ctx, x, y, radius, color, strength = 1) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  ctx.save();
  ctx.globalAlpha *= strength;
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}
function disk(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  for (let dy = -radius; dy <= radius; dy += 1) {
    const dx = Math.floor(Math.sqrt(Math.max(0, radius * radius - dy * dy)));
    ctx.fillRect(Math.round(x - dx), Math.round(y + dy), dx * 2 + 1, 1);
  }
}
function ridge(ctx, width, height, shift, layer, base, shade) {
  const source = peaks[layer];
  for (let section = -1; section <= 1; section++) {
    const offset = section * width + shift;
    const points = [];
    for (let i = 0; i < source.length - 1; i++) {
      const [x, y] = source[i], [nx, ny] = source[i + 1];
      const steps = Math.ceil((nx - x) * width / 7);
      for (let step = 0; step < steps; step++) {
        const t = step / steps, xx = Math.floor(lerp(x, nx, t) * width + offset);
        const yy = Math.floor((lerp(y, ny, t) + (random(layer + 50, i, step) - .5) * .024) * height);
        points.push([xx, yy]);
      }
    }
    points.push([offset + width, Math.floor(source.at(-1)[1] * height)]);
    polygon(ctx, [...points, [offset + width, height], [offset, height]], base);
    for (let i = 1; i < source.length - 1; i++) {
      const [x, y] = source[i], prev = source[i - 1], next = source[i + 1];
      if (y > prev[1] || y > next[1]) continue;
      const peak = [x * width + offset, y * height + 2];
      polygon(ctx, [peak, [lerp(x, next[0], .30) * width + offset, lerp(y, next[1], .30) * height],
        [(x + .078) * width + offset, (y + .31) * height], [(x + .018) * width + offset, (y + .17) * height],
        [(x + .024) * width + offset, (y + .095) * height]], shade);
    }
  }
}

export function pine(ctx, x, y, height, width, colors, seed, detail = false) {
  x = Math.round(x); y = Math.round(y);
  const top = y - height;
  ctx.fillStyle = colors[0];
  const trunk = Math.max(1, Math.floor(width / 7));
  ctx.fillRect(x - trunk, top + height * .1, trunk * 2, height * .9);
  if (detail) { ctx.fillStyle = colors[1]; ctx.fillRect(x - trunk, y - height * .4, 1, height * .4); }
  for (let tier = 0; tier < 5; tier++) {
    const ty = top + height * (.04 + tier * .13);
    const w = width * (.33 + tier * .14), reach = height * (.25 + tier * .022);
    polygon(ctx, [[x, ty], [x - w * .30, ty + reach * .37], [x - w * .62, ty + reach * .64], [x - w, ty + reach],
      [x - w * .38, ty + reach * .96], [x + w * .36, ty + reach * 1.05], [x + w, ty + reach],
      [x + w * .57, ty + reach * .70], [x + w * .27, ty + reach * .41]], colors[0]);
    polygon(ctx, [[x, ty + 1], [x - w * .52, ty + reach * .7], [x - w * .80, ty + reach * .93],
      [x - w * .40, ty + reach * .80], [x - w * .27, ty + reach * .91], [x + w * .05, ty + reach * .54]], colors[1]);
    if (!detail) continue;
    ctx.fillStyle = colors[2];
    for (let i = 0; i < w * 1.7; i++) {
      const n = random(seed + tier, i), py = ty + reach * (.45 + n * .45);
      const px = x - n * w * .67 + random(seed, i, tier) * w * .28;
      if (random(seed, i + 80, tier) > .23) ctx.fillRect(Math.floor(px), Math.floor(py), 1 + Math.floor(n * 2.7), 1);
    }
  }
}

function cloud(ctx, x, y, size, seed) {
  const left = Math.floor(x - size * .47), span = Math.floor(size * .94), stride = 3;
  const top = [], base = [], underside = [];
  const h = size * (.085 + random(seed, 5) * .06);
  for (let i = 0; i <= span; i += stride) {
    const t = i / span, taper = Math.sin(Math.PI * t) ** .58;
    const center = y + Math.sin(t * Math.PI * 2 + seed) * h * .36 + (noise(seed + 32, t * 5) - .5) * h * .66;
    const shape = taper * (.34 + .57 * noise(seed, t * 17) + .58 * noise(seed + 3, t * 4));
    const px = left + i;
    top.push([px, Math.floor(center - h * shape)]);
    base.push([px, Math.floor(center + h * shape * .18 + (noise(seed + 3, t * 23) - .5) * h * taper * .19)]);
    underside.push([px, Math.floor(center - h * shape * .22)]);
  }
  polygon(ctx, [...top, ...base.slice().reverse()], '#efdcba');
  polygon(ctx, [...underside, ...base.reverse()], '#93b3aa');
  ctx.fillStyle = '#d7d4ac';
  for (let i = 1; i < underside.length - 2; i += 2) {
    if (random(seed, i, 3) < .45) continue;
    const [px, py] = underside[i];
    ctx.fillRect(px, py + Math.floor(h * .19), 3 + (i % 8) * 2, 1);
  }
}

export function atmosphere(ctx, width, height, seconds, light, region = 0, travel = 0, parallax = true, cover = false) {
  const palette = palettes[region] || palettes[0];
  const colors = palette.map((color, index) => blend(night[index], color, light));
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, colors[0]); gradient.addColorStop(.57, colors[1]); gradient.addColorStop(1, colors[2]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const sunX = cover ? width * .73 : width * (.17 + .66 * wrap(seconds / 430 - .23, 1));
  const sunY = cover ? height * .31 : height * (.51 - Math.sin(wrap(seconds / 430 - .19, 1) * TAU) * .44);
  if (light > .18) {
    glow(ctx, sunX, sunY, height * .4, '#ffd391', light * .67);
    disk(ctx, sunX, sunY, Math.floor(height * (cover ? .085 : .055)), '#fae2ad');
    ctx.globalAlpha = .28;
    ctx.fillStyle = '#ffb978';
    for (let i = 0; i < 6; i++) ctx.fillRect(Math.floor(sunX - height * .08), Math.floor(sunY + height * (.02 + i * .01)), height * .16, 1);
    ctx.globalAlpha = 1;
  }
  if (light < .8) {
    ctx.globalAlpha = (1 - light) ** 2;
    for (let i = 0; i < 99; i++) {
      const xx = Math.floor(random(skySeed, i) * width), yy = Math.floor(random(skySeed, i, 1) * height * .56);
      ctx.fillStyle = i % 4 ? '#c9dfde' : '#f5d7a5';
      ctx.fillRect(xx, yy, i % 9 ? 1 : 2, 1);
    }
    disk(ctx, width * .26, height * .17, Math.floor(height * .035), '#e7d8bb');
    disk(ctx, width * .267, height * .163, Math.floor(height * .031), '#2b3f52');
    ctx.globalAlpha = 1;
  }
  if (!parallax) return;
  ctx.globalAlpha = .11 + light * .27;
  for (let i = 0; i < 7; i++) {
    const x = wrap(random(skySeed, i, 2) * (width + 160) + seconds * (cover ? .42 : .65), width + 160) - 80;
    cloud(ctx, x, height * (.10 + random(skySeed, i, 3) * .36), width * (.18 + random(skySeed, i, 4) * .19), skySeed + i);
  }
  ctx.globalAlpha = 1;
  for (let layer = 0; layer < peaks.length; layer++) {
    ridge(ctx, width, height, -wrap(travel * (layer + 1) * .56, width), layer, colors[layer + 3], colors[layer + 4]);
  }
  for (let layer = 0; layer < 2; layer++) {
    const base = height * ((cover ? .68 : .59) + layer * .068), stride = layer ? 12 : 8;
    const shift = travel * (3 + layer * 1.3), start = Math.floor(shift / stride);
    ctx.fillStyle = colors[6 + layer];
    ctx.fillRect(0, Math.round(base + 5), width, height - base);
    for (let i = -3; i < width / stride + 4; i++) {
      const n = start + i, x = i * stride - wrap(shift, stride);
      const level = base + Math.round(Math.sin(n * .19) * 5);
      const size = (12 + random(skySeed, n, layer) ** 2 * 52) * height / 390;
      pine(ctx, x, level + 6, size, size * .18, [colors[6 + layer], colors[6 + layer], colors[5]], n);
    }
  }
}

function cabin(ctx, x, y, width, floors, seed) {
  const inset = floors > 1 ? 11 : 0, wall = floors * 24 + 3, roof = y - wall;
  ctx.fillStyle = '#342e2e'; ctx.fillRect(x - 5, y - 6, width + 10, 13);
  ctx.fillStyle = '#6c6760';
  for (let i = 0; i < width + 7; i += 6) for (let j = 0; j < 12; j += 4) {
    if (random(seed, i, j) > .15) ctx.fillRect(x - 4 + i + (j % 3), y - 5 + j, 4, 2);
  }
  ctx.fillStyle = '#483a33'; ctx.fillRect(x, roof, width, wall);
  ctx.fillStyle = '#664c3e';
  for (let dy = 2; dy < wall - 1; dy += 3) ctx.fillRect(x + 1, roof + dy, width - 2, 1);
  ctx.fillStyle = '#33292a';
  for (let i = 0; i < width; i += Math.max(12, Math.floor(width / 3))) ctx.fillRect(x + i, roof, 3, wall);
  for (let floor = 1; floor < floors; floor++) {
    ctx.fillRect(x, roof + floor * 24, width, 4);
    ctx.fillStyle = '#83604a'; ctx.fillRect(x, roof + floor * 24, width, 1); ctx.fillStyle = '#33292a';
  }
  const peak = x + Math.round(width * .40), top = roof - Math.round(width * .42) - 4;
  polygon(ctx, [[x - 11, roof + 3], [peak, top - 2], [x + width + inset, roof + 3]], '#2c2a2c');
  polygon(ctx, [[x - 9, roof], [peak, top], [x + width + inset - 2, roof]], '#794b3d');
  for (let yy = top + 2; yy < roof; yy += 3) {
    const f = (yy - top) / (roof - top);
    const left = Math.floor(lerp(peak, x - 8, f)), right = Math.floor(lerp(peak, x + width + inset - 3, f));
    ctx.fillStyle = yy % 2 ? '#a76b4e' : '#9c5e48'; ctx.fillRect(left, yy, right - left, 1);
    ctx.fillStyle = '#5a4038';
    for (let xx = left + (yy % 4); xx < right; xx += 5) ctx.fillRect(xx, yy + 1, 1, 1);
  }
  ctx.fillStyle = '#5c5249'; ctx.fillRect(x + width - 14, top + 7, 7, Math.round(width * .30));
  ctx.fillStyle = '#8e7866'; ctx.fillRect(x + width - 16, top + 7, 11, 2);
  for (let floor = 0; floor < floors; floor++) for (let i = 0; i < Math.floor(width / 18); i++) {
    const wx = x + 6 + i * 17, wy = roof + 7 + floor * 24;
    if (floor === floors - 1 && i === 1) continue;
    ctx.fillStyle = '#2f2e2c'; ctx.fillRect(wx - 1, wy - 1, 10, 12);
    ctx.fillStyle = '#c5844d'; ctx.fillRect(wx, wy, 8, 10);
    ctx.fillStyle = '#f0c37c'; ctx.fillRect(wx + 1, wy + 1, 6, 7);
    ctx.fillStyle = '#765241'; ctx.fillRect(wx + 3, wy, 1, 10); ctx.fillRect(wx, wy + 5, 8, 1);
    glow(ctx, wx + 4, wy + 4, 18, '#e6a159', .32);
  }
  ctx.fillStyle = '#292b2c'; ctx.fillRect(x + 22, y - 17, 11, 17);
  ctx.fillStyle = '#8c6046'; ctx.fillRect(x + 23, y - 16, 1, 15);
  ctx.fillStyle = '#f2c285'; ctx.fillRect(x + 30, y - 7, 1, 2);
}

export function crystal(ctx, x, y, size, color = '#80e3d2') {
  polygon(ctx, [[x - size * .30, y], [x - size * .45, y - size * .62], [x - size * .15, y - size], [x + size * .21, y - size * .67], [x + size * .25, y]], '#3c6c7b');
  polygon(ctx, [[x - size * .30, y], [x - size * .45, y - size * .62], [x - size * .15, y - size], [x - size * .14, y - size * .46], [x - size * .10, y]], color);
  polygon(ctx, [[x - size * .15, y - size], [x + size * .21, y - size * .67], [x - size * .14, y - size * .46]], '#baf3de');
}

export class CoverScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.width = canvas.width;
    this.height = canvas.height;
    this.motion = !reducedMotion();
    this.back = document.createElement('canvas');
    this.back.width = this.width;
    this.back.height = this.height;
    const ctx = this.back.getContext('2d');
    ctx.save();
    ctx.scale(this.width / 704, this.height / 396);
    this.drawBase(ctx);
    ctx.restore();
    this.last = -Infinity;
  }
  drawBase(ctx) {
    atmosphere(ctx, 704, 396, 15, .81, 0, 32, true, true);
    const river = ctx.createLinearGradient(0, 242, 0, 385);
    river.addColorStop(0, '#849f85'); river.addColorStop(.29, '#4d7879'); river.addColorStop(1, '#244c58');
    polygon(ctx, [[0, 270], [309, 264], [426, 251], [470, 256], [444, 272], [473, 282], [554, 286], [573, 318], [499, 332], [474, 396], [0, 396]], river);
    for (let i = 0; i < 480; i++) {
      const x = Math.floor(100 + random(skySeed, i, 49) * 508), y = Math.floor(258 + random(skySeed, i, 50) * 129);
      ctx.fillStyle = i % 6 === 0 ? '#c2aa7e61' : i % 3 === 0 ? '#bed0aa4d' : '#183f4d43';
      ctx.fillRect(x, y, 3 + Math.floor(random(skySeed, i, 22) * Math.max(4, (y - 251) / 6)), 1);
    }
    this.bank(ctx, 0, 395, x => 306 + Math.sin(x / 63) * 22 + x * .16, '#182d33', '#456450', 17);
    this.bank(ctx, 436, 704, x => 281 - Math.min(1, (x - 436) / 142) * 66 + Math.sin(x / 22) * 4, '#202d37', '#6b8657', 8);
    for (const [x, y, h, w] of [[688,224,174,35],[646,218,144,27],[614,214,77,18],[581,223,49,13],[672,239,94,23],[501,266,63,15],[463,273,49,14],[29,320,177,38],[80,338,137,31],[137,365,95,25],[194,356,75,22],[368,384,59,14]]) {
      pine(ctx, x, y, h, w, ['#193a37', '#33594a', '#638051'], x, true);
    }
    cabin(ctx, 551, 218, 64, 2, 75);
    cabin(ctx, 609, 231, 31, 1, 85);
    ctx.fillStyle = '#232930'; ctx.fillRect(558, 239, 60, 8);
    ctx.fillStyle = '#856f52'; ctx.fillRect(560, 239, 55, 2); ctx.fillRect(566, 247, 2, 8); ctx.fillRect(606, 247, 2, 6);
    polygon(ctx, [[451, 396], [466, 367], [479, 354], [501, 344], [519, 350], [538, 316], [562, 304], [595, 319], [624, 316], [659, 286], [704, 280], [704, 396]], '#111d2a');
    polygon(ctx, [[558, 396], [571, 365], [601, 349], [611, 341], [642, 349], [671, 328], [704, 323], [704, 396]], '#162536');
    for (const [x, y, size] of [[541,365,13],[560,356,23],[574,361,15],[586,359,32],[595,365,13],[630,386,19],[648,380,34],[660,384,15],[671,376,20],[694,370,12]]) {
      glow(ctx, x, y - size / 2, size * 2, '#50d5c3', .26);
      crystal(ctx, x, y, size);
    }
    for (let i = 0; i < 680; i++) {
      const x = Math.floor(436 + random(skySeed, i, 18) * 268);
      const y = Math.floor(300 + random(skySeed, i, 19) * 96);
      if (y < (x < 530 ? 353 : 313) || (x > 530 && x < 610 && y > 331 && y < 367)) continue;
      ctx.fillStyle = ['#23374a', '#3a4c56', '#293f4f', '#607565'][i % 4] + '94';
      ctx.fillRect(x, y, 1 + i % 4, 1);
    }
    const vignette = ctx.createLinearGradient(0, 0, 704, 0);
    vignette.addColorStop(0, '#0c171d8a'); vignette.addColorStop(.42, '#10202233'); vignette.addColorStop(1, '#0b192116');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, 704, 396);
  }
  bank(ctx, left, right, heightAt, base, grass, seed) {
    const points = [];
    for (let x = left; x <= right; x += 2) points.push([x, Math.floor(heightAt(x) + (noise(seed, x / 14) - .5) * 12)]);
    polygon(ctx, [...points, [right, 396], [left, 396]], base);
    for (const [x, y] of points) {
      const r = random(seed, x);
      ctx.fillStyle = grass; ctx.fillRect(x, y, 2, r * 4 + 2);
      ctx.fillStyle = '#9da96a'; if (r > .78) ctx.fillRect(x, y - 1, 2, 1);
      for (let j = 0; j < 11; j++) {
        const h = random(seed + 4, x, j) * Math.min(73, 396 - y);
        ctx.fillStyle = j % 3 ? '#62726546' : '#92a07652';
        ctx.fillRect(x + r * 2, y + h, 1 + j % 4, 1);
      }
    }
  }
  draw(seconds) {
    if (seconds - this.last < (this.motion ? 1 / 28 : Infinity) && this.last !== -Infinity) return;
    this.last = seconds;
    const ctx = this.canvas.getContext('2d');
    ctx.drawImage(this.back, 0, 0);
    ctx.save();
    ctx.scale(this.width / 704, this.height / 396);
    for (let i = 0; i < 41; i++) {
      const x = 14 + random(skySeed, i, 27) * 690 + Math.sin(seconds * .4 + i) * 6;
      const y = 162 + random(skySeed, i, 28) * 222 + Math.cos(seconds * .64 + i) * 4;
      const pulse = .25 + Math.sin(seconds * 1.3 + i * 1.77) ** 2 * .65;
      ctx.globalAlpha = pulse;
      ctx.fillStyle = i % 4 === 0 ? '#9ddbbf' : '#e5c488';
      ctx.fillRect(Math.round(x), Math.round(y), i % 5 === 0 ? 2 : 1, 1);
    }
    ctx.restore();
  }
}
