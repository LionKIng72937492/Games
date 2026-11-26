import { BLOCKS } from '../data/blocks.js';
import { clamp } from './math.js';
import { TILE } from './sprites.js';

export class Lighting {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.key = '';
    this.last = -Infinity;
    this.ms = 0;
  }
  draw(ctx, sim, left, top, right, bottom) {
    const pad = 9, x0 = left - pad, y0 = top - pad, width = right - left + pad * 2 + 1, height = bottom - top + pad * 2 + 1;
    const w = sim.world, p = sim.player, sx = Math.floor(p.x), sy = Math.floor(p.y - .9);
    const key = [x0, y0, width, height, sx, sy, Math.round(sim.light * 24), w.revision].join(',');
    const now = performance.now();
    if (key !== this.key && (now - this.last > 65 || this.revision !== w.revision)) {
      this.update(sim, x0, y0, width, height, sx, sy);
      this.x = x0;
      this.y = y0;
      this.key = key;
      this.last = now;
      this.revision = w.revision;
      this.ms = performance.now() - now;
    }
    if (!this.key) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, this.x * TILE, this.y * TILE, this.canvas.width * TILE, this.canvas.height * TILE);
    ctx.imageSmoothingEnabled = false;
  }
  update(sim, x0, y0, width, height, sx, sy) {
    const { world: w, light } = sim;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.values = new Float32Array(width * height);
      this.next = new Float32Array(width * height);
      this.opacity = new Uint8Array(width * height);
    }
    let values = this.values, next = this.next;
    const opaque = this.opacity;
    for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
      const x = x0 + dx, y = y0 + dy, index = dx + dy * width, tile = BLOCKS[w.get(x, y)];
      const depth = y - (w.surface[clamp(x, 0, w.width - 1)] || 64);
      const wall = w.get(x, y, 'walls');
      opaque[index] = Number(tile?.solid || false);
      values[index] = depth <= 0 && !wall ? .41 + light * .57 : clamp((.17 + light * .21) - depth * .025, .075, .55);
      if (tile?.light) values[index] = tile.kind === 'torch' || tile.kind === 'lamp' ? .98 : tile.kind === 'ore' ? .69 : .49;
      if (w.get(x, y, 'liquid') & 16) values[index] = .74;
      if (x === sx && y === sy) values[index] = Math.max(values[index], .73);
    }
    for (let step = 0; step < 10; step++) {
      next.set(values);
      for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
        const i = x + y * width;
        const loss = opaque[i] ? .22 : .085;
        next[i] = Math.max(values[i], values[i - width] - loss, values[i - 1] - loss, values[i + 1] - loss, values[i + width] - loss);
      }
      [values, next] = [next, values];
    }
    const ctx = this.canvas.getContext('2d');
    const image = ctx.createImageData(width, height);
    for (let index = 0; index < values.length; index++) {
      const i = index * 4;
      image.data[i] = 8; image.data[i + 1] = 13; image.data[i + 2] = 27;
      image.data[i + 3] = Math.round((1 - clamp(values[index], 0, 1)) * 249);
    }
    ctx.putImageData(image, 0, 0);
  }
}
