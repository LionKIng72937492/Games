import { B, BLOCKS } from '../data/blocks.js';
import { BIOMES } from '../data/content.js';
import { clamp, hash, lerp, noise, random } from './math.js';

export const CHUNK = 32;
export const SIZES = { small: [768, 256], medium: [1536, 320], large: [2560, 384] };
export const GENERATOR = 1;
const SPAN = CHUNK * CHUNK;
const SEA = 67;

export class World {
  constructor(seed, size) {
    this.seed = hash(seed);
    [this.width, this.height] = SIZES[size];
    this.cols = this.width / CHUNK;
    this.chunks = Array.from({ length: this.cols * this.height / CHUNK }, () => ({
      tiles: new Uint8Array(SPAN), walls: new Uint8Array(SPAN), liquid: new Uint8Array(SPAN), revision: 0,
    }));
    this.surface = new Uint16Array(this.width);
    this.regions = new Uint8Array(this.width);
    this.edits = new Map();
    this.activeFluid = new Set();
    this.revealed = new Set();
    this.landmarks = new Map();
    this.chests = new Map();
    this.revision = 0;
    this.start = Math.floor(this.width / 2);
    this.spawn = { x: this.start + .5, y: 62 };
  }
  key(x, y) { return x + y * this.width; }
  inside(x, y) { return x >= 0 && x < this.width && y >= 0 && y < this.height; }
  chunkId(x, y) { return (x >> 5) + (y >> 5) * this.cols; }
  offset(x, y) { return (x & 31) + (y & 31) * CHUNK; }
  get(x, y, field = 'tiles') {
    if (y < 0) return 0;
    if (!this.inside(x, y)) return field === 'tiles' ? B.bedrock : 0;
    return this.chunks[this.chunkId(x, y)][field][this.offset(x, y)];
  }
  solid(x, y) { return !!BLOCKS[this.get(x, y)]?.solid; }
  raw(x, y, id, field = 'tiles') {
    if (this.inside(x, y)) this.chunks[this.chunkId(x, y)][field][this.offset(x, y)] = id;
  }
  set(x, y, value, field = 'tiles') {
    if (!this.inside(x, y) || this.get(x, y, field) === value) return false;
    this.raw(x, y, value, field);
    const key = this.key(x, y);
    this.edits.set(key, this.get(x, y) | (this.get(x, y, 'walls') << 8) | (this.get(x, y, 'liquid') << 16));
    if (field !== 'liquid') {
      this.revision++;
      this.chunks[this.chunkId(x, y)].revision++;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (this.inside(x + dx, y + dy) && this.chunkId(x, y) !== this.chunkId(x + dx, y + dy)) {
          this.chunks[this.chunkId(x + dx, y + dy)].revision++;
        }
      }
    }
    this.wake(x, y);
    return true;
  }
  wake(x, y) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
      if (this.get(x + dx, y + dy, 'liquid')) this.activeFluid.add(this.key(x + dx, y + dy));
    }
  }
  restore(entries) {
    for (const [key, packed] of entries) {
      const x = key % this.width, y = Math.floor(key / this.width);
      this.raw(x, y, packed & 255);
      this.raw(x, y, (packed >> 8) & 255, 'walls');
      this.raw(x, y, (packed >> 16) & 255, 'liquid');
      this.edits.set(key, packed);
      this.wake(x, y);
    }
  }
  region(x, y) {
    x = clamp(Math.floor(x), 0, this.width - 1);
    if (y < 32 && y < this.surface[x] - 16) return 9;
    const depth = y - this.surface[x];
    if (y > this.height * .81) return 8;
    if (y > this.height * .62) return 7;
    if (depth > 31) return 6;
    if (depth > 6) return 10;
    return this.regions[x];
  }
  reveal(x, y) {
    for (let dy = -10; dy <= 10; dy++) {
      for (let dx = -16; dx <= 16; dx++) {
        if (dx * dx / 256 + dy * dy / 100 > 1 || !this.inside(x + dx, y + dy)) continue;
        this.revealed.add(this.key(x + dx, y + dy));
      }
    }
  }
  stepLiquid(px, py) {
    let budget = 100;
    const batch = [];
    for (const key of this.activeFluid) {
      if (budget-- === 0) break;
      this.activeFluid.delete(key);
      batch.push(key);
    }
    for (const key of batch) {
      const x = key % this.width, y = Math.floor(key / this.width);
      const liquid = this.get(x, y, 'liquid');
      if (!liquid || this.solid(x, y)) continue;
      if (Math.abs(px - x) > 85 || Math.abs(py - y) > 50) {
        this.activeFluid.add(key);
        continue;
      }
      const type = liquid & 16;
      let level = liquid & 15;
      const transfer = (tx, ty, even) => {
        if (this.solid(tx, ty) || !this.inside(tx, ty) || !level) return;
        const other = this.get(tx, ty, 'liquid');
        if (other && ((other & 16) !== type)) {
          const lavaX = type ? x : tx, lavaY = type ? y : ty;
          this.set(lavaX, lavaY, 0, 'liquid');
          this.set(lavaX, lavaY, B.glassstone);
          if (type) level = 0;
          return;
        }
        const amount = other & 15;
        const moved = even ? Math.max(0, Math.floor((level - amount) / 2)) : Math.min(level, 8 - amount);
        if (moved) {
          level -= moved;
          this.set(tx, ty, (amount + moved) | type, 'liquid');
        }
      };
      transfer(x, y + 1, false);
      const side = (x + y) % 2 ? 1 : -1;
      if (level) transfer(x + side, y, true);
      if (level) transfer(x - side, y, true);
      this.set(x, y, level ? level | type : 0, 'liquid');
    }
  }
}

function soilPass(world, x) {
  const { width, height, start, seed } = world;
  const distance = Math.abs(x - start);
  const region = x < width * .095 || x > width * .905 ? 5
    : x < width * .26 ? 2 : x < width * .40 ? 1 : x < width * .61 ? 0 : x < width * .76 ? 3 : 4;
  const biome = BIOMES[region];
  const elevation = (noise(seed + 1, x / 116) - .5) * 28 + (noise(seed, x / 21) - .5) * 11;
  const peaks = region === 3 ? 11 + 19 * noise(seed + 12, x / 52) : 0;
  const beach = region === 5 ? Math.max(0, 15 - Math.min(x, width - x - 1) / 4) : 0;
  const ground = Math.floor(lerp(63, 64 + elevation + beach - peaks, clamp((distance - 13) / 30, 0, 1)));
  world.surface[x] = ground;
  world.regions[x] = region;
  for (let y = ground; y < height; y++) {
    const depth = y - ground;
    const wall = depth < 13 ? 1 : y > height * .81 ? 4 : y > height * .62 ? 3 : 2;
    world.raw(x, y, wall, 'walls');
    if (y >= height - 3) { world.raw(x, y, B.bedrock); continue; }
    if (depth === 0) { world.raw(x, y, biome.top); continue; }
    const cave = depth > 4 && noise(seed + 2, x / 12, y / 8) * .64 + noise(seed + 3, x / 31, y / 19) * .36 > (depth < 11 ? .72 : .57);
    if (cave) {
      const lava = y > height * .9 && noise(seed + 7, x / 18, y / 24) > .62;
      const water = depth > 15 && y < height * .78 && y % 22 > 13 && noise(seed + 31, x / 31, y / 22) > .71;
      if (lava || water) world.raw(x, y, lava ? 24 : 8, 'liquid');
      continue;
    }
    const base = depth < 6 + 5 * noise(seed + 6, x / 20) ? biome.soil : y > height * .81 ? B.basalt : y > height * .62 ? B.geode : B.shale;
    const vein = noise(seed + 44, x / 4.1, y / 3.4);
    const streak = noise(seed + 21, x / 14, y / 8);
    let ore = 0;
    if (depth > 5 && vein > .7 && streak > .32) {
      if (y > height * .83) ore = streak > .62 ? B.astral : B.ember;
      else if (y > height * .63) ore = streak > .57 ? B.crystal : B.silver;
      else if (depth > 37) ore = streak > .73 ? B.gold : B.silver;
      else if (depth > 15) ore = streak > .52 ? B.iron : B.copper;
      else ore = B.copper;
    }
    world.raw(x, y, ore || base);
  }
  if (region === 5 && ground > SEA) for (let y = SEA; y < ground; y++) world.raw(x, y, 8, 'liquid');
}

function tree(world, x, y, leaf, height) {
  for (let dy = 1; dy <= height + 1; dy++) world.raw(x, y - dy, B.wood);
  const radius = leaf === B.jungleleaf ? 5 : leaf === B.snowleaf ? 3 : 4;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const ty = y - height + dy;
      const spread = leaf === B.snowleaf ? radius - Math.max(0, 1 - dy) * .65 : radius;
      const shape = dx * dx / (spread * spread) + dy * dy / 10;
      if ((shape < .85 || shape < 1.15 && random(world.seed, x + dx, ty) > .28) &&
          !world.get(x + dx, ty)) world.raw(x + dx, ty, leaf);
    }
  }
}

function cabin(world, x, y, width, height, name, loot, { starter = false, material = B.plank, roof = B.roof, wall = 5 } = {}) {
  for (let dx = 0; dx <= width; dx++) {
    for (let dy = -height; dy <= 0; dy++) {
      const shell = dx === 0 || dx === width || dy === 0 || dy === -height;
      world.raw(x + dx, y + dy, shell ? (dy === -height ? roof : material) : B.air);
      world.raw(x + dx, y + dy, 0, 'liquid');
      if (!shell) world.raw(x + dx, y + dy, wall, 'walls');
    }
  }
  const doorX = x + width;
  world.raw(doorX, y - 1, B.door);
  world.raw(doorX, y - 2, B.doorTop);
  world.raw(x + 2, y - 1, B.chest);
  world.raw(x + width - 2, y - 1, starter ? B.bench : B.table);
  world.raw(x + 4, y - 3, B.torch);
  world.raw(x + 2, y - 3, B.window);
  world.raw(x + 3, y - 3, B.window);
  world.landmarks.set(world.key(x + 2, y - 1), name);
  world.chests.set(world.key(x + 2, y - 1), loot);
}

function structures(world) {
  const { start, seed, height, width } = world;
  const entrance = start + 25;
  const ground = world.surface[entrance];
  for (let step = -5; step <= 83; step++) {
    const x = entrance + step;
    const roof = ground - 3 + Math.floor(Math.max(0, step) * .31 + Math.sin(step / 7) * 2);
    const caveHeight = step > 59 ? 12 : 4 + Math.floor(random(seed + 5, Math.floor(step / 7)) * 3);
    for (let y = roof; y < roof + caveHeight; y++) world.raw(x, y, B.air);
    if (step % 5 === 2 && step > 0 && step < 36) world.raw(x, roof + caveHeight, step > 20 ? B.iron : B.copper);
    if (step === 5 || step === 15 || step === 25) world.raw(x, roof + 2, B.torch);
  }
  for (let x = entrance + 67; x < entrance + 75; x++) {
    for (let y = ground + 23; y < height - 6; y++) {
      const offset = Math.round(Math.sin(y / 12) * 4 + Math.sin(y / 27) * 6);
      world.raw(x + offset, y, x === entrance + 69 ? B.rope : B.air);
      world.raw(x + offset, y, 0, 'liquid');
    }
  }
  for (const [fraction, depth, name, loot, material, wall] of [
    [.16, -2, 'Saffron Wayhouse', [['goldbar', 2], ['quiver', 34]], B.sandbrick, 7],
    [.29, 26, 'Buried Wayhouse', [['ironbar', 3], ['torch', 20]], B.darkplank, 5],
    [.63, 52, 'Slate Archives', [['coin', 18], ['coat_copper', 1]], B.masonry, 6],
    [.70, -1, 'Frostspine Observatory', [['argentbar', 4], ['boots_iron', 1]], B.rimebrick, 8],
    [.82, Math.floor(height * .53), 'Lumen Reliquary', [['crystal', 5], ['tonic', 4]], B.geode, 6],
    [.42, Math.floor(height * .68), 'Cinder Cache', [['ember', 5], ['aetherbar', 1]], B.emberbrick, 9],
  ]) {
    const x = Math.floor(width * fraction + (random(seed, Math.floor(fraction * 100)) - .5) * 26);
    const y = clamp(world.surface[x] + depth, 18, height - 8);
    cabin(world, x, y, 9, 5, name, loot, { material, wall, roof: material });
    for (let dy = 1; dy <= 4; dy++) for (let dx = 10; dx < 17; dx++) {
      world.raw(x + dx, y - dy, B.air);
      world.raw(x + dx, y - dy, 0, 'liquid');
    }
  }
  for (let center = 74; center < width - 44; center += 146) {
    const cx = center + Math.floor(random(seed, center) * 40);
    const top = Math.floor(15 + random(seed + 1, center) * 10);
    for (let dx = -21; dx <= 21; dx++) {
      const h = Math.round(Math.sqrt(1 - (dx / 22) ** 2) * 9);
      for (let dy = 0; dy <= h; dy++) {
        world.raw(cx + dx, top + dy, dy === 0 ? B.moss : dy > 4 && random(seed, cx + dx, top + dy) > .87 ? B.astral : B.shale);
      }
    }
    tree(world, cx - 8, top, B.goldleaf, 6);
    cabin(world, cx + 1, top, 8, 4, 'Drift Sanctuary', [['astral', 2], ['coin', 18], ['rope', 25]]);
  }
  const waterfall = Math.floor(width * .713);
  for (let x = waterfall; x < waterfall + 5; x++) {
    const y = world.surface[x];
    world.raw(x, y - 4, 8, 'liquid');
    world.wake(x, y - 4);
  }
  cabin(world, start - 12, 63, 8, 5, 'Wayfarer Rest', [['wood', 14], ['fiber', 12], ['coin', 6], ['flower', 2]], { starter: true });
  world.raw(start - 5, 62, B.chair);
  world.raw(start - 10, 62, B.table);
  world.raw(start - 11, 62, B.bed);
  world.raw(start - 6, 59, B.banner);
  for (let level = 1; level <= 3; level++) {
    for (let dx = level; dx <= 8 - level; dx++) {
      const edge = dx === level || dx === 8 - level || level === 3;
      world.raw(start - 12 + dx, 58 - level, edge ? B.roof : B.air);
      if (!edge) world.raw(start - 12 + dx, 58 - level, 5, 'walls');
    }
  }
  world.raw(start - 8, 56, B.window);
  // Give the starter chest its own cell alongside the table and cot.
  world.raw(start - 9, 62, B.chest);
  const oldKey = world.key(start - 10, 62), newKey = world.key(start - 9, 62);
  world.chests.set(newKey, world.chests.get(oldKey));
  world.chests.delete(oldKey);
  world.landmarks.set(newKey, world.landmarks.get(oldKey));
  world.landmarks.delete(oldKey);
}

export function* generate(seed, size = 'small') {
  const world = new World(seed, size);
  yield { value: 0, label: 'Surveying the seed' };
  for (let x = 0; x < world.width; x++) {
    soilPass(world, x);
    if ((x & 31) === 31) yield { value: .76 * (x + 1) / world.width, label: 'Shaping the strata' };
  }
  for (let x = 4; x < world.width - 4; x++) {
    const y = world.surface[x], region = world.regions[x], biome = BIOMES[region];
    const clear = Math.abs(x - world.start) > 13;
    const trail = x > world.start + 17 && x < world.start + 109;
    if (clear && !trail && (x % 9 === 0 || x % 11 === 0) && random(world.seed, x, 7) < biome.density && !world.get(x, y - 1, 'liquid')) {
      tree(world, x, y, biome.tree, 6 + Math.floor(random(world.seed, x, 4) * (region === 4 ? 7 : 4)));
    } else if (((clear && random(world.seed, x, 21) < .57) || x === world.start + 4 || x === world.start + 7) && !world.get(x, y - 1) && !world.get(x, y - 1, 'liquid')) {
      world.raw(x, y - 1, random(world.seed, x, 22) > .72 || x === world.start + 7 ? B.bloom : B.reed);
    }
    for (let cy = y + 8; cy < world.height - 4; cy++) {
      const region = world.region(x, cy);
      if (random(world.seed + 11, x, cy) > (region === 7 ? .78 : .93) &&
          !world.get(x, cy) && world.solid(x, cy + 1) && !world.get(x, cy, 'liquid')) {
        world.raw(x, cy, region === 7 ? B.spire : region === 8 ? B.ashbud : B.fungus);
      }
    }
    if ((x & 127) === 127) yield { value: .76 + .19 * (x + 1) / world.width, label: 'Sowing the wilds' };
  }
  structures(world);
  yield { value: 1, label: 'Charting the wayhouses' };
  return world;
}
