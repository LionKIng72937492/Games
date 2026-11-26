import { B, BLOCKS, WALLS } from '../data/blocks.js';
import { BIOMES, ITEMS } from '../data/content.js';
import { atmosphere, glow } from './landscape.js';
import { Lighting } from './lighting.js';
import { clamp, lerp, random, wrap } from './math.js';
import { COLORS } from './save.js';
import { Atlas, creature, TILE, traveler, worldDrop } from './sprites.js';
import { CHUNK } from './world.js';

const CHUNK_PX = CHUNK * TILE;
const newCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

export class Renderer {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.atlas = new Atlas();
    this.sky = newCanvas(1, 1);
    this.lighting = new Lighting();
    this.cache = new Map();
    this.camera = { x: 0, y: 0 };
    this.visibleChunks = 0;
    this.resize();
  }
  resize() {
    const { clientWidth, clientHeight } = this.canvas;
    const height = Math.min(this.settings.preset === 'Ultra' ? 880 : this.settings.preset === 'Low' ? 420 : 620, Math.max(300, Math.floor(clientHeight / 1.45)));
    const width = Math.min(2100, Math.max(380, Math.round(height * clientWidth / Math.max(1, clientHeight))));
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width; this.canvas.height = height;
    this.sky.width = width; this.sky.height = height;
    this.skyKey = '';
  }
  reset(world) {
    this.world = world;
    this.cache.clear();
    this.skyKey = '';
    this.lighting = new Lighting();
    this.initial = true;
  }
  viewAim(clientX, clientY) {
    const bounds = this.canvas.getBoundingClientRect();
    const z = this.settings.zoom;
    return { x: ((clientX - bounds.left) * this.canvas.width / bounds.width / z + this.camera.x) / TILE,
      y: ((clientY - bounds.top) * this.canvas.height / bounds.height / z + this.camera.y) / TILE };
  }
  chunk(cx, cy) {
    const world = this.world, key = cx + cy * world.cols;
    const info = world.chunks[key], old = this.cache.get(key);
    if (old?.revision === info.revision) return old;
    const canvas = old?.canvas || newCanvas(CHUNK_PX, CHUNK_PX);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CHUNK_PX, CHUNK_PX);
    const lights = [];
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
      const index = i + j * CHUNK, tile = BLOCKS[info.tiles[index]], wall = info.walls[index];
      const tx = cx * CHUNK + i, ty = cy * CHUNK + j, x = i * TILE, y = j * TILE;
      const variant = Math.floor(random(world.seed, tx, ty) * 8);
      if (wall && (!tile?.solid || tile.kind === 'gate')) {
        this.atlas.draw(ctx, wall, x, y, variant, true);
        if (!world.solid(tx, ty - 1) && !world.get(tx, ty - 1, 'walls')) {
          ctx.fillStyle = '#141e2945'; ctx.fillRect(x, y, TILE, 3);
        }
      }
      if (!tile) continue;
      if (tile.kind === 'leaf') this.drawCanopy(ctx, world, tile.id, tx, ty, x, y, variant);
      else this.atlas.draw(ctx, tile.id, x, y, variant);
      if (tile.solid && tile.kind !== 'gate') {
        if (!world.solid(tx, ty - 1) && tile.kind !== 'turf') {
          ctx.fillStyle = '#f2e0bf29'; ctx.fillRect(x, y, TILE, 1);
          ctx.fillStyle = '#e6e0b01d'; ctx.fillRect(x + variant, y + 1, 5, 1);
        }
        if (!world.solid(tx - 1, ty)) { ctx.fillStyle = '#efe4ca21'; ctx.fillRect(x, y + 1, 1, TILE - 1); }
        if (!world.solid(tx, ty + 1)) { ctx.fillStyle = '#17162966'; ctx.fillRect(x, y + TILE - 2, TILE, 2); }
      }
      if (tile.light) lights.push({ tx, ty, color: tile.light, major: ['torch', 'lamp', 'furnace'].includes(tile.kind), torch: tile.kind === 'torch' });
    }
    const chunk = { canvas, revision: info.revision, lights };
    this.cache.set(key, chunk);
    return chunk;
  }
  drawCanopy(ctx, world, id, tx, ty, x, y, variant) {
    const leafy = (dx, dy) => BLOCKS[world.get(tx + dx, ty + dy)]?.kind === 'leaf';
    const top = !leafy(0, -1), left = !leafy(-1, 0), bottom = !leafy(0, 1), right = !leafy(1, 0);
    const tip = 2 + variant % 4;
    const borders = [
      [top && left ? tip : 0, 0], [16 - (top && right ? tip : 0), 0],
      [16, top && right ? tip : 0], [16, 16 - (bottom && right ? tip : 0)],
      [16 - (bottom && right ? tip : 0), 16], [bottom && left ? tip : 0, 16],
      [0, 16 - (bottom && left ? tip : 0)], [0, top && left ? tip : 0],
    ];
    ctx.save();
    ctx.beginPath();
    borders.forEach(([dx, dy], i) => i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy));
    ctx.closePath(); ctx.clip();
    this.atlas.draw(ctx, id, x, y, variant);
    if (top || bottom) {
      ctx.fillStyle = top ? '#b3c48345' : '#192d3d44';
      ctx.fillRect(x, y + (top ? 0 : 12), 16, top ? 2 : 4);
    }
    ctx.restore();
  }
  render(sim, alpha, dt, aim, input) {
    const { ctx, canvas, settings, world } = this;
    const width = canvas.width, height = canvas.height, zoom = settings.zoom;
    const viewW = width / zoom, viewH = height / zoom, p = sim.player;
    const px = lerp(p.px, p.x, alpha), py = lerp(p.py, p.y, alpha);
    const nextX = clamp((px + p.vx * .16) * TILE - viewW / 2, 0, Math.max(0, world.width * TILE - viewW));
    const nextY = clamp(py * TILE - viewH * .62, -110, Math.max(0, world.height * TILE - viewH));
    const rate = this.initial ? 1 : 1 - Math.exp(-dt * 9);
    this.initial = false;
    this.camera.x = lerp(this.camera.x, nextX, rate); this.camera.y = lerp(this.camera.y, nextY, rate);
    const jitter = settings.shake && p.grace < .72 && p.grace > .63 ? 1 : 0;
    const x = Math.round(this.camera.x + Math.sin(sim.elapsed * 100) * jitter * 2);
    const y = Math.round(this.camera.y + Math.cos(sim.elapsed * 100) * jitter);
    const left = Math.floor(x / TILE), top = Math.floor(y / TILE), right = Math.ceil((x + viewW) / TILE), bottom = Math.ceil((y + viewH) / TILE);
    const region = world.regions[clamp(Math.floor(px), 0, world.width - 1)];
    const skyKey = [width, height, Math.round(sim.light * 40), Math.round(x / 20), Math.floor(sim.time / 1.7), region, settings.parallax].join(',');
    if (skyKey !== this.skyKey) {
      atmosphere(this.sky.getContext('2d'), width, height, sim.time, sim.light, region, x / 16, settings.parallax);
      this.skyKey = skyKey;
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.sky, 0, 0, width, height);
    ctx.save();
    ctx.scale(zoom, zoom); ctx.translate(-x, -y);
    const lights = [];
    const cx0 = Math.max(0, Math.floor(left / CHUNK)), cx1 = Math.min(world.cols - 1, Math.floor(right / CHUNK));
    const cy0 = Math.max(0, Math.floor(top / CHUNK)), cy1 = Math.min(world.height / CHUNK - 1, Math.floor(bottom / CHUNK));
    this.visibleChunks = 0;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const chunk = this.chunk(cx, cy);
      ctx.drawImage(chunk.canvas, cx * CHUNK_PX, cy * CHUNK_PX);
      this.visibleChunks++;
      if (settings.glow) for (const light of chunk.lights) {
        if (light.tx >= left - 4 && light.tx <= right + 4 && light.ty >= top - 4 && light.ty <= bottom + 4) lights.push(light);
      }
    }
    if (this.cache.size > 44) for (const key of this.cache.keys()) {
      const cx = key % world.cols, cy = Math.floor(key / world.cols);
      if (cx < cx0 - 1 || cx > cx1 + 1 || cy < cy0 - 1 || cy > cy1 + 1) this.cache.delete(key);
    }
    this.liquids(sim, left, top, right, bottom, lights);
    for (const drop of sim.drops) if (drop.x >= left && drop.x <= right && drop.y >= top && drop.y <= bottom) {
      worldDrop(ctx, drop, drop.x * TILE, drop.y * TILE - 2 + Math.sin(sim.elapsed * 5 + drop.x) * 1.5);
    }
    for (const resident of sim.residents.values()) {
      if (resident.x < left - 2 || resident.x > right + 2 || resident.y < top || resident.y > bottom) continue;
      traveler(ctx, resident.x * TILE, resident.y * TILE, p.x < resident.x ? -1 : 1, 0, sim.elapsed, COLORS[(resident.role + 1) % COLORS.length]);
    }
    for (const enemy of sim.enemies) {
      if (enemy.x < left - 6 || enemy.x > right + 6 || enemy.y < top || enemy.y > bottom + 6) continue;
      creature(ctx, enemy, enemy.x * TILE, enemy.y * TILE);
      if (enemy.boss && enemy.signal > 0) {
        const bx = enemy.x * TILE, by = (enemy.y - enemy.h * .5) * TILE;
        glow(ctx, bx, by, 65, enemy.def.color, .30 + Math.sin(enemy.signal * 24) ** 2 * .37);
        ctx.strokeStyle = enemy.def.color; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(bx, by, 34 + enemy.signal * 25, 0, Math.PI * 2); ctx.stroke();
        if (enemy.alternator % 2) {
          ctx.fillStyle = enemy.def.color + '60';
          ctx.fillRect(enemy.mark * TILE - 3, p.y * TILE - 112, 6, 123);
        }
      }
    }
    for (const shot of sim.shots) {
      ctx.fillStyle = shot.color + '70'; ctx.fillRect(shot.x * TILE - shot.vx * .35 - 2, shot.y * TILE - shot.vy * .35 - 2, 5, 5);
      ctx.fillStyle = shot.color; ctx.fillRect(shot.x * TILE - 2, shot.y * TILE - 2, 5, 5);
      ctx.fillStyle = '#fff3ce'; ctx.fillRect(shot.x * TILE, shot.y * TILE - 1, 2, 2);
    }
    if (sim.familiar) {
      const pet = sim.familiar;
      glow(ctx, pet.x * TILE, pet.y * TILE, 16, pet.color, .77);
      ctx.fillStyle = pet.color; ctx.fillRect(pet.x * TILE - 2, pet.y * TILE - 2, 5, 4);
    }
    if (p.grace > .8 || Math.floor(p.grace * 22) % 2 === 0) {
      traveler(ctx, px * TILE, py * TILE, p.face, p.vx, sim.elapsed, COLORS[sim.record.character.color], sim.swing, ITEMS[p.equipment.armor]?.color);
    }
    for (const bit of sim.particles) {
      ctx.globalAlpha = Math.min(1, bit.life * 3);
      ctx.fillStyle = bit.color;
      ctx.fillRect(Math.round(bit.x * TILE), Math.round(bit.y * TILE), 2, 2);
    }
    ctx.globalAlpha = 1;
    if (settings.lighting) this.lighting.draw(ctx, sim, left, top, right, bottom);
    if (settings.glow) {
      ctx.globalCompositeOperation = 'screen';
      for (const { tx, ty, color, major, torch } of lights.slice(0, 72)) {
        const dx = tx + .5, dy = ty + .43;
        glow(ctx, dx * TILE, dy * TILE, major ? 39 : 15, color, major ? .25 + Math.sin(sim.elapsed * 11 + tx) ** 2 * .09 : .19);
        if (torch) {
          const progress = wrap(sim.elapsed * .91 + tx * .047, 1);
          ctx.fillStyle = '#ffe3a5'; ctx.globalAlpha = 1 - progress;
          ctx.fillRect(Math.round(dx * TILE + Math.sin(progress * 7) * 3), Math.round(dy * TILE - progress * 12), 1, 1);
          ctx.globalAlpha = 1;
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (aim && input.aimActive) this.cursor(sim, aim, input);
    ctx.restore();
    if (settings.weather) this.weather(sim, width, height);
  }
  liquids(sim, left, top, right, bottom, lights) {
    const { ctx, world } = this;
    for (let y = Math.max(0, top); y <= Math.min(world.height - 1, bottom); y++) for (let x = left; x <= right; x++) {
      const value = world.get(x, y, 'liquid');
      if (!value || world.solid(x, y)) continue;
      const level = value & 15, lava = !!(value & 16);
      const upper = world.get(x, y - 1, 'liquid'), surface = !upper;
      const height = Math.floor(2 * level), wave = surface ? Math.round(Math.sin(x * 1.1 + sim.elapsed * 3) * 1.5) : 0;
      ctx.fillStyle = lava ? '#b8545bcf' : '#3d8ab4ad';
      ctx.fillRect(x * TILE, (y + 1) * TILE - height - wave, TILE, height + wave);
      if (surface) {
        ctx.fillStyle = lava ? '#ffa471' : '#8cc8ce';
        ctx.fillRect(x * TILE, (y + 1) * TILE - height - wave, TILE, 1);
        if (lava) lights.push({ tx: x, ty: y, color: '#ff9763', major: false });
      }
      if (random(87, x, y) > .87) {
        const move = wrap(sim.elapsed * 8 + x, TILE);
        ctx.fillStyle = lava ? '#f8ac73' : '#a4dbdd88';
        ctx.fillRect(x * TILE + 6, (y + 1) * TILE - move, 2, 1);
      }
    }
  }
  cursor(sim, aim, input) {
    const { ctx } = this;
    const item = sim.selectedItem, showingPlacement = item?.tile || item?.wall;
    const target = sim.target(aim, input.smart && item?.tool);
    if (!item?.tool && !showingPlacement && !input.smart) return;
    const valid = target.reachable && (showingPlacement ? sim.canPlace(target, item) : true);
    const x = target.x * TILE, y = target.y * TILE;
    if (showingPlacement && valid && !input.smart) {
      ctx.globalAlpha = .55;
      this.atlas.draw(ctx, item.tile || item.wall, x, y, 0, !!item.wall);
      if (item.tile === B.door) this.atlas.draw(ctx, item.tile, x, y - TILE, 0);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = valid ? '#f1d090' : '#deb0a084'; ctx.lineWidth = 1;
    ctx.strokeRect(x + .5, y + .5, TILE - 1, TILE - 1);
    if (sim.mining?.progress > 0) {
      const { progress, x: tx, y: ty } = sim.mining, lx = tx * TILE, ly = ty * TILE;
      ctx.strokeStyle = '#171b24'; ctx.beginPath(); ctx.moveTo(lx + 2, ly + 2); ctx.lineTo(lx + 7, ly + 7);
      ctx.lineTo(lx + 5, ly + 9); ctx.lineTo(lx + 11, ly + 13); if (progress > .48) ctx.lineTo(lx + 13, ly + 16); ctx.stroke();
      ctx.fillStyle = '#251d25'; ctx.fillRect(lx + 2, ly + 13, 12, 2);
      ctx.fillStyle = '#f3d198'; ctx.fillRect(lx + 2, ly + 13, Math.ceil(progress * 12), 2);
    }
  }
  weather(sim, width, height) {
    const { ctx, world } = this;
    const region = world.region(sim.player.x, sim.player.y);
    const underground = region === 6 || region === 7 || region === 8 || region === 10;
    const snow = region === 3 && sim.weather === 'rain', rain = region !== 3 && !underground && sim.weather === 'rain';
    if (!underground && sim.weather === 'fog') {
      const veil = ctx.createLinearGradient(0, height * .2, 0, height * .85);
      veil.addColorStop(0, 'transparent'); veil.addColorStop(.6, '#b4c4b141'); veil.addColorStop(1, 'transparent');
      ctx.fillStyle = veil; ctx.fillRect(0, 0, width, height);
    }
    const count = rain ? 116 : snow ? 95 : this.settings.preset === 'Ultra' ? 65 : 35, time = sim.elapsed;
    for (let i = 0; i < count; i++) {
      const rx = random(79, i), ry = random(93, i);
      const xx = wrap(rx * width + time * (rain ? -41 : -6) + Math.sin(time * (rain ? 0 : .7) + i) * 8, width);
      const yy = wrap(ry * height + time * (rain ? 460 + rx * 190 : snow ? 22 + rx * 17 : 5 + rx * 8), height);
      ctx.fillStyle = rain ? '#a4c3cf59' : snow ? '#dcefeeac' : underground ? '#85c5bd47' : '#efcf8a80';
      ctx.fillRect(Math.round(xx), Math.round(yy), i % 7 ? 1 : 2, rain ? 10 : i % 6 ? 1 : 2);
    }
    if (rain && wrap(time, 37) < .12) { ctx.fillStyle = '#e7eafa53'; ctx.fillRect(0, 0, width, height); }
    if (!underground && sim.light < .22 && wrap(time, 13) < .8) {
      const step = wrap(time, 13);
      ctx.fillStyle = '#fff0be';
      ctx.fillRect(width * .75 - step * 100, height * .19 + step * 32, 7, 1);
    }
  }
}

export function renderMap(canvas, sim, x, y, zoom = 2, full = false) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas, w = sim.world, p = sim.player;
  const left = Math.floor(x - width / zoom / 2), top = Math.floor(y - height / zoom / 2);
  ctx.fillStyle = '#0d1b22'; ctx.fillRect(0, 0, width, height);
  for (let j = Math.max(top, 0); j < Math.min(w.height, top + height / zoom); j++) for (let i = Math.max(left, 0); i < Math.min(w.width, left + width / zoom); i++) {
    const key = w.key(i, j);
    if (!w.revealed.has(key)) continue;
    const tile = BLOCKS[w.get(i, j)], wall = WALLS[w.get(i, j, 'walls')];
    ctx.fillStyle = tile?.color || (w.get(i, j, 'liquid') ? '#527d90' : wall?.color || '#2e4c4e');
    ctx.fillRect(Math.floor((i - left) * zoom), Math.floor((j - top) * zoom), Math.ceil(zoom), Math.ceil(zoom));
  }
  if (full) for (const [key, name] of w.landmarks) {
    if (!w.revealed.has(key)) continue;
    const lx = (key % w.width - left) * zoom, ly = (Math.floor(key / w.width) - top) * zoom;
    if (lx < 0 || ly < 0 || lx > width || ly > height) continue;
    ctx.fillStyle = '#f0ca8a'; ctx.fillRect(lx - 2, ly - 2, 5, 5);
    ctx.font = '11px sans-serif'; ctx.fillText(name, lx + 8, ly + 4);
  }
  const mx = (p.x - left) * zoom, my = (p.y - top - .7) * zoom;
  ctx.fillStyle = '#382c30'; ctx.fillRect(mx - 3, my - 3, 7, 7);
  ctx.fillStyle = '#ffdc96'; ctx.fillRect(mx - 2, my - 2, 5, 5);
}

export function regionName(world, x, y) { return BIOMES[world.region(x, y)].name; }
