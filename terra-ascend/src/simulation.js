import { B, BLOCKS, WALLS } from '../data/blocks.js';
import { ACHIEVEMENTS, BOSSES, ITEMS } from '../data/content.js';
import { attack, callBoss, DIFFICULTY, stepCombat } from './combat.js';
import { inspectRoom, RESIDENTS } from './housing.js';
import { add, count, emptySlots, MAX_SLOTS, removeAt, starterSlots } from './inventory.js';
import { clamp } from './math.js';
import { blocked, intersects, moveBody, playerStep } from './physics.js';

export const DAY_LENGTH = 430;

export class Simulation {
  constructor(world, record, events) {
    this.world = world;
    this.record = record;
    this.events = events;
    this.difficulty = DIFFICULTY[record.difficulty];
    const data = record.state;
    const pos = data?.player || world.spawn;
    this.player = { x: pos.x, y: pos.y, px: pos.x, py: pos.y, vx: 0, vy: 0, w: .68, h: 1.72, face: 1,
      health: data?.player.health ?? 100, mana: data?.player.mana ?? 50,
      slots: data?.slots || starterSlots(), equipment: data?.equipment || {}, coyote: 0, buffer: 0, grace: 3 };
    this.selected = data?.selected || 0;
    this.home = data?.home || world.spawn;
    this.time = data?.time ?? DAY_LENGTH * .32;
    this.playtime = data?.playtime || 0;
    this.elapsed = 0;
    this.enemies = [];
    this.shots = [];
    this.drops = data?.drops?.map(drop => ({ ...drop, w: .22, h: .24, vx: 0, vy: 0, age: .4 })) || [];
    this.particles = [];
    this.freeParticles = [];
    this.victories = new Set(data?.victories);
    this.achievements = new Set(data?.achievements);
    this.residents = new Map(data?.residents);
    this.cooldown = 0;
    this.swing = 0;
    this.spawnTimer = 4;
    this.stationTimer = 0;
    this.stations = new Set();
    this.lastMapCell = -1;
    this.mining = null;
    this.inventoryVersion = 0;
    if (data) {
      world.restore(data.edits);
      for (const key of data.revealed) world.revealed.add(key);
      for (const [key, slots] of data.chests) world.chests.set(key, slots);
    }
    this.updateLight();
    this.recoverPosition(this.player, this.home);
    this.scanStations();
    if (data?.pendingSigil) this.reward(data.pendingSigil, 1, this.player.x, this.player.y - .6);
  }
  get selectedItem() { return ITEMS[this.player.slots[this.selected]?.id]; }
  get maxMana() { return 50 + (ITEMS[this.player.equipment.charm]?.manaBonus || 0); }
  get reach() { return 5.5 + (ITEMS[this.player.equipment.charm]?.reach || 0); }
  changed() { this.inventoryVersion++; }
  note(message) { this.events.note(message); }
  sound(name, pitch) { this.events.sound(name, pitch); }
  achievement(id) {
    if (this.achievements.has(id)) return;
    this.achievements.add(id);
    this.note('Achievement · ' + ACHIEVEMENTS[id][0]);
    this.sound('reward');
  }
  updateLight() {
    this.light = clamp(.14 + .91 * Math.sin((this.time / DAY_LENGTH - .21) * 2 * Math.PI), .08, 1);
    this.weather = Math.floor(this.time / 58) % 7 === 5 ? 'rain' : Math.floor(this.time / 58) % 7 === 6 ? 'fog' : '';
  }
  select(index) { this.selected = (index + 10) % 10; this.mining = null; this.changed(); }
  scanStations() {
    const px = Math.floor(this.player.x), py = Math.floor(this.player.y - .7);
    const next = new Set();
    for (let dy = -4; dy <= 4; dy++) for (let dx = -5; dx <= 5; dx++) {
      const tile = BLOCKS[this.world.get(px + dx, py + dy)];
      if (tile?.station) next.add(tile.key);
    }
    if (next.size !== this.stations.size || [...next].some(id => !this.stations.has(id))) this.changed();
    this.stations = next;
  }
  recoverPosition(body, fallback) {
    const original = { x: body.x, y: body.y };
    for (const point of [original, fallback, this.world.spawn]) {
      body.x = point.x;
      for (let i = 0; i < 30; i++) {
        body.y = point.y - i;
        if (!blocked(this.world, body)) {
          body.px = body.x;
          body.py = body.y;
          return;
        }
      }
    }
  }
  clearLine(ax, ay, bx, by) {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 3);
    for (let step = 1; step < steps; step++) {
      const x = Math.floor(ax + (bx - ax) * step / steps), y = Math.floor(ay + (by - ay) * step / steps);
      if (x === Math.floor(bx) && y === Math.floor(by)) return true;
      if (this.world.solid(x, y)) return false;
    }
    return true;
  }
  target(aim, snap = false) {
    const p = this.player;
    let x = Math.floor(aim.x), y = Math.floor(aim.y);
    if (snap && !this.world.get(x, y)) {
      const neighbors = [[0, 1], [1, 0], [-1, 0], [0, -1]];
      const near = neighbors.find(([dx, dy]) => this.world.get(x + dx, y + dy) && Math.hypot(x + dx + .5 - p.x, y + dy + .5 - (p.y - .9)) <= this.reach);
      if (near) { x += near[0]; y += near[1]; }
    }
    return { x, y, reachable: this.world.inside(x, y) && Math.hypot(x + .5 - p.x, y + .5 - (p.y - .9)) <= this.reach &&
      this.clearLine(p.x, p.y - .92, x + .5, y + .5) };
  }
  canPlace(target, item) {
    const { x, y, reachable } = target;
    if (!reachable || !item) return false;
    const w = this.world;
    if (item.wall) return w.get(x, y, 'walls') !== item.wall && !w.solid(x, y);
    if (!item.tile || w.get(x, y)) return false;
    if (item.tile === B.door && (w.get(x, y - 1) || !w.inside(x, y - 1) ||
        intersects(this.player, x, y - 1) || w.get(x, y - 1, 'liquid') || this.residentNear(x + .5, y, .8))) return false;
    if (BLOCKS[item.tile].solid && (intersects(this.player, x, y) || this.residentNear(x + .5, y + 1, .8))) return false;
    return !BLOCKS[item.tile].solid || !w.get(x, y, 'liquid');
  }
  mine(target, item, dt) {
    const { x, y, reachable } = target;
    const w = this.world, tile = BLOCKS[w.get(x, y)];
    if (!reachable || !tile || !Number.isFinite(tile.hardness)) { this.mining = null; return; }
    if ((tile.power || 0) > item.power) {
      if (this.mining?.invalid !== w.key(x, y)) this.note('Requires mining power ' + tile.power + '.');
      this.mining = { invalid: w.key(x, y) };
      return;
    }
    const key = w.key(x, y);
    const match = ['trunk', 'leaf', 'plank'].includes(tile.kind) === (item.tool === 'axe');
    const speed = item.speed * (match ? 1 : .36);
    if (this.mining?.key !== key) this.mining = { key, x, y, progress: 0, nextSound: 0 };
    const work = this.mining;
    work.progress += dt * speed / tile.hardness;
    if (this.elapsed >= work.nextSound) {
      this.sound('mine', 1 + tile.hardness * .18);
      this.burst(x + .5, y + .4, tile.color, 4);
      work.nextSound = this.elapsed + .17;
    }
    if (work.progress >= 1) {
      if (tile.id === B.chest && this.chestSlots(x, y).some(Boolean)) {
        this.note('Empty this chest before moving it.');
      } else if (tile.kind === 'trunk' && item.tool === 'axe' && !w.solid(x, y - 1)) {
        this.chop(x, y);
      } else {
        if (tile.id === B.chest) w.chests.delete(key);
        w.set(x, y, B.air);
        if (tile.kind === 'gate') for (const [cy] of this.doorColumn(x, y, tile.id)) w.set(x, cy, B.air);
        if (tile.drop !== null) this.drop(tile.drop || tile.key, 1, x + .5, y + .7);
      }
      this.burst(x + .5, y + .5, tile.color, 9);
      this.achievement('firstMine');
      this.mining = null;
      this.cooldown = .07;
    }
  }
  chop(x, y) {
    const w = this.world;
    let bottom = y, top = y;
    while (w.get(x, bottom + 1) === B.wood) bottom++;
    while (w.get(x, top - 1) === B.wood) top--;
    for (let ty = top; ty <= bottom; ty++) w.set(x, ty, B.air);
    for (let dy = -1; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      if (BLOCKS[w.get(x + dx, top + dy)]?.kind !== 'leaf') continue;
      w.set(x + dx, top + dy, B.air);
      this.burst(x + dx + .5, top + dy + .5, '#8cb272', 1);
    }
    this.drop('wood', bottom - top + 1, x + .5, bottom + .5);
    this.drop('leaf', Math.max(1, Math.floor((bottom - top) / 2)), x + .5, bottom + .5);
  }
  use(item, aim, input, dt) {
    const target = this.target(aim, input.smart && !input.secondary);
    const { x, y, reachable } = target;
    const p = this.player, w = this.world;
    if (input.secondary && !this.cooldown) {
      if (input.smart && reachable && w.get(x, y, 'walls')) {
        const wall = WALLS[w.get(x, y, 'walls')];
        if (w.set(x, y, 0, 'walls') && wall.item) this.drop(wall.item, 1, x + .5, y + .5);
        this.cooldown = .13;
        return;
      }
      if (this.canPlace(target, item)) {
        const field = item.wall ? 'walls' : 'tiles';
        if (w.set(x, y, item.wall || item.tile, field)) {
          if (item.tile === B.door) w.set(x, y - 1, B.doorTop);
          removeAt(p.slots, this.selected);
          this.changed();
          this.sound('place');
          this.cooldown = .12;
        }
      } else if (input.secondaryPressed && reachable) this.interact(target);
    }
    if (!input.primary || !item || this.cooldown) { if (!input.primary) this.mining = null; return; }
    if (item.tool) {
      const enemy = this.enemies.find(e => Math.hypot(e.x - aim.x, e.y - e.h / 2 - aim.y) < e.w / 2 + .4 && Math.abs(e.x - p.x) < 2.8);
      if (enemy && input.primaryPressed) attack(this, item, aim);
      else this.mine(target, item, dt);
      return;
    }
    if (item.mode) { attack(this, item, aim); return; }
    if (input.primaryPressed && item.heal && (p.health < 100 || item.manaRestore && p.mana < this.maxMana)) {
      p.health = Math.min(100, p.health + item.heal);
      p.mana = Math.min(this.maxMana, p.mana + (item.manaRestore || 0));
      this.consume('reward');
    }
    if (input.primaryPressed && item.expand && p.slots.length < MAX_SLOTS) {
      p.slots.push(...emptySlots(Math.min(item.expand, MAX_SLOTS - p.slots.length)));
      this.consume('reward');
    }
    if (input.primaryPressed && item.summon) {
      const error = callBoss(this, item.summon);
      if (error) this.note(error);
      else this.consume('magic');
    }
  }
  consume(sound) {
    removeAt(this.player.slots, this.selected);
    this.changed();
    this.sound(sound);
    this.cooldown = .28;
  }
  chestSlots(x, y) {
    const key = this.world.key(x, y);
    const existing = this.world.chests.get(key);
    if (existing?.length === 20) return existing;
    const slots = emptySlots(20);
    for (const [id, qty] of existing || []) add(slots, id, qty);
    this.world.chests.set(key, slots);
    return slots;
  }
  residentNear(x, y, distance = 2.4) {
    for (const resident of this.residents.values()) {
      if (Math.hypot(resident.x - x, resident.y - y) < distance) return resident;
    }
  }
  context(aim) {
    const target = aim && this.target(aim);
    if (target?.reachable && this.interactable(target.x, target.y)) return { ...target, pointed: true };
    const p = this.player;
    let nearest = null, distance = 2.65;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = Math.floor(p.x) + dx, y = Math.floor(p.y - .7) + dy;
      const score = Math.hypot(x + .5 - p.x, y + .5 - (p.y - .8));
      if (score < distance && this.interactable(x, y) && this.clearLine(p.x, p.y - .9, x + .5, y + .5)) {
        distance = score;
        nearest = { x, y, reachable: true };
      }
    }
    return nearest;
  }
  interactable(x, y) {
    const id = this.world.get(x, y), tile = BLOCKS[id];
    return id === B.chest || id === B.bed || tile?.kind === 'gate' || tile?.station;
  }
  doorColumn(x, y, tile) {
    const top = tile === B.doorTop || tile === B.openDoorTop;
    const open = tile === B.openDoor || tile === B.openDoorTop;
    const partner = top ? (open ? B.openDoor : B.door) : (open ? B.openDoorTop : B.doorTop);
    const neighbor = y + (top ? 1 : -1), column = [[y, tile]];
    if (this.world.get(x, neighbor) === partner) column.push([neighbor, partner]);
    return column;
  }
  interact(target, nearby = false) {
    const p = this.player, w = this.world;
    const resident = nearby && !target?.pointed && this.residentNear(p.x, p.y);
    if (resident) { this.events.trade(resident); return; }
    if (!target?.reachable) return;
    const { x, y } = target, tile = w.get(x, y);
    if (tile === B.chest) {
      const key = w.key(x, y);
      if (w.landmarks.has(key)) this.achievement('firstCache');
      this.events.chest(this.chestSlots(x, y), w.landmarks.get(key));
    } else if (BLOCKS[tile]?.kind === 'gate') {
      const column = this.doorColumn(x, y, tile);
      if (BLOCKS[tile].close && column.some(([cy]) => intersects(p, x, cy) || w.get(x, cy, 'liquid'))) return;
      for (const [cy, id] of column) w.set(x, cy, B[BLOCKS[id].close || BLOCKS[id].open]);
      this.sound('place');
    } else if (tile === B.bed) {
      const room = inspectRoom(w, x, y);
      if (!room.anchor && room.text) { this.note(room.text); return; }
      this.home = { x: x + .5, y: y + 1 };
      if (this.light < .35 && !this.enemies.some(enemy => enemy.boss || Math.abs(enemy.x - p.x) < 9 && Math.abs(enemy.y - p.y) < 4)) {
        this.time = Math.floor((this.time / DAY_LENGTH) + (this.time % DAY_LENGTH > DAY_LENGTH * .23 ? 1 : 0)) * DAY_LENGTH + DAY_LENGTH * .25;
        this.updateLight();
        this.note('You wake at dawn. Camp set.');
      } else this.note('Respawn camp set.');
      this.sound('reward');
    } else if (BLOCKS[tile]?.station) {
      this.scanStations();
      this.events.inventory();
    }
  }
  survey() {
    const p = this.player;
    const room = inspectRoom(this.world, Math.floor(p.x), Math.floor(p.y - .85));
    if (room.text) { this.note(room.text); return; }
    this.achievement('firstRoom');
    for (const resident of this.residents.values()) {
      const existing = inspectRoom(this.world, Math.floor(resident.x), Math.floor(resident.y - .7));
      if (!existing.text && existing.anchor === room.anchor) { this.note('This room belongs to ' + RESIDENTS[resident.role].name + '.'); return; }
    }
    const role = RESIDENTS.findIndex((_, i) => ![...this.residents.values()].some(r => r.role === i));
    if (role < 0) { this.note('All six residents have settled.'); return; }
    if (role > 0 && this.achievements.size < role + 2) { this.note('Earn more field journal achievements to attract the next resident.'); return; }
    const resident = { role, x: p.x, y: p.y };
    this.residents.set(room.anchor, resident);
    this.note(RESIDENTS[role].name + ' has moved in.');
    this.sound('reward');
  }
  buy(id, qty, price) {
    const next = this.player.slots.slice();
    if (count(next, 'coin') < price) return 'You need ' + price + ' sunmarks.';
    let left = price;
    for (let i = 0; i < next.length && left; i++) if (next[i]?.id === 'coin') {
      const spent = Math.min(left, next[i].count);
      removeAt(next, i, spent);
      left -= spent;
    }
    if (add(next, id, qty)) return 'Your pack is full.';
    this.player.slots.splice(0, next.length, ...next);
    this.changed();
    this.sound('reward');
    return '';
  }
  sell(index) {
    const p = this.player, slot = p.slots[index];
    if (!slot) return 'Choose an item to sell.';
    if (slot.id === 'coin') return 'Sunmarks are used for payment.';
    const next = p.slots.slice();
    removeAt(next, index);
    const price = ITEMS[slot.id].value;
    if (add(next, 'coin', price)) return 'Your pack is full.';
    p.slots.splice(0, next.length, ...next);
    this.changed();
    this.sound('reward');
    return 'Sold one ' + ITEMS[slot.id].name + ' for ' + price + ' sunmarks.';
  }
  drop(id, amount, x, y) {
    if (!ITEMS[id] || amount < 1) return;
    const merged = this.drops.find(drop => drop.id === id && Math.hypot(drop.x - x, drop.y - y) < .8 && drop.amount + amount <= 999);
    if (merged) { merged.amount += amount; return; }
    this.drops.push({ id, amount, x, y, w: .22, h: .24, vx: (Math.random() - .5) * 3, vy: -2.6, age: 0 });
  }
  reward(id, amount, x, y) {
    const remaining = add(this.player.slots, id, amount);
    if (remaining !== amount) this.changed();
    if (remaining) this.drop(id, remaining, x, y);
  }
  burst(x, y, color, amount) {
    for (let i = 0; i < amount && this.particles.length < 230; i++) {
      const bit = this.freeParticles.pop() || {};
      Object.assign(bit, { x, y, color, vx: (Math.random() - .5) * 5, vy: -Math.random() * 4, life: .3 + Math.random() * .4 });
      this.particles.push(bit);
    }
  }
  hurt(damage, direction, scaled = true, status = '') {
    const p = this.player;
    if (p.grace > 0) return;
    const defense = (ITEMS[p.equipment.armor]?.defense || 0) + (ITEMS[p.equipment.guard]?.defense || 0);
    p.health -= Math.max(1, Math.round(damage * (scaled ? this.difficulty : 1) - defense * (scaled ? .64 : 0)));
    if (status) p.condition = { name: status, time: 2.5 };
    p.grace = .75;
    p.vx = direction * 8;
    if (direction) p.vy = -4.5;
    this.burst(p.x, p.y - .8, '#fadc9b', 10);
    this.sound('hurt');
  }
  respawn() {
    const p = this.player;
    for (const boss of this.enemies) if (boss.boss) this.reward(BOSSES[boss.boss].sigil, 1, this.home.x, this.home.y - .8);
    this.enemies.length = this.shots.length = 0;
    this.familiar = null;
    p.x = this.home.x;
    p.y = this.home.y;
    p.vx = p.vy = 0;
    p.health = 100;
    p.mana = this.maxMana;
    p.condition = null;
    p.grace = 5;
    this.recoverPosition(p, this.world.spawn);
    this.note('Returned to camp. Your pack is safe.');
  }
  step(dt, input, aim) {
    const p = this.player, w = this.world;
    this.elapsed += dt; this.playtime += dt; this.time += dt;
    this.updateLight();
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.swing = Math.max(0, this.swing - dt);
    p.grace = Math.max(0, p.grace - dt);
    p.mana = Math.min(this.maxMana, p.mana + dt * 6.2);
    if (!p.lava && !p.grace && !p.condition && !this.enemies.some(enemy => enemy.boss || Math.abs(enemy.x - p.x) < 6 && Math.abs(enemy.y - p.y) < 3)) {
      p.health = Math.min(100, p.health + dt * (this.difficulty < 1 ? 4 : 2.0));
    }
    p.px = p.x; p.py = p.y;
    const { impact, splash } = playerStep(w, p, input, ITEMS[p.equipment.boots], dt);
    if (impact > 18.7) this.hurt((impact - 17.4) * 4, 0, false);
    if (p.lava) this.hurt(23, 0, true, 'Scorched');
    if (p.condition) {
      p.condition.time -= dt;
      if (p.condition.name === 'Scorched') p.health -= 2.4 * dt;
      if (p.condition.time <= 0) p.condition = null;
    }
    if (splash) { this.sound('splash'); this.burst(p.x, p.y - .2, '#7fd5eb', 18); }
    if (p.onGround && Math.abs(p.vx) > 1 && this.elapsed - (this.footstep || 0) > .24) {
      this.footstep = this.elapsed;
      const surface = BLOCKS[w.get(Math.floor(p.x), Math.floor(p.y + .03))];
      this.sound('step', surface?.kind === 'rock' || surface?.kind === 'brick' ? 1.4 : .83);
      if (input.run) this.burst(p.x, p.y, surface?.color || '#888', 2);
    }
    if (input.interact) this.interact(this.context(input.aimActive ? aim : null), true);
    if (input.survey) this.survey();
    this.use(this.selectedItem, aim, input, dt);
    stepCombat(this, dt);
    if (p.health <= 0) this.respawn();
    const cellX = Math.floor(p.x), cellY = Math.floor(p.y - .8), key = w.key(cellX, cellY);
    if (key !== this.lastMapCell) {
      w.reveal(cellX, cellY);
      this.lastMapCell = key;
    }
    this.stationTimer -= dt;
    if (this.stationTimer <= 0) {
      this.stationTimer = .16;
      this.scanStations();
      w.stepLiquid(p.x, p.y);
    }
    this.stepDrops(dt);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const bit = this.particles[i];
      bit.life -= dt;
      bit.vy += dt * 10; bit.x += bit.vx * dt; bit.y += bit.vy * dt;
      if (bit.life <= 0) {
        this.freeParticles.push(bit);
        this.particles[i] = this.particles.at(-1);
        this.particles.pop();
      }
    }
  }
  stepDrops(dt) {
    const p = this.player, w = this.world;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      if (Math.abs(drop.x - p.x) > 35 || Math.abs(drop.y - p.y) > 25) continue;
      drop.age += dt;
      const distance = Math.hypot(drop.x - p.x, drop.y - (p.y - .72));
      if (distance < 1.45 && drop.age > .25 && this.clearLine(p.x, p.y - .72, drop.x, drop.y)) {
        const previous = drop.amount;
        drop.amount = add(p.slots, drop.id, drop.amount);
        if (previous !== drop.amount) {
          this.changed();
          this.sound('pickup');
          this.events.pickup(ITEMS[drop.id].name, previous - drop.amount);
        }
        if (!drop.amount) { this.drops.splice(i, 1); continue; }
      }
      drop.vy = Math.min(14, drop.vy + dt * 25);
      drop.vx *= 1 - dt * 3;
      moveBody(w, drop, dt);
    }
  }
  snapshot() {
    const p = this.player, w = this.world;
    return { ...this.record, updated: Date.now(), state: {
      player: { x: p.x, y: p.y, health: clamp(p.health, 1, 100), mana: p.mana },
      selected: this.selected, home: { ...this.home }, slots: p.slots.map(s => s && { ...s }), equipment: { ...p.equipment },
      time: this.time, playtime: this.playtime, edits: [...w.edits], revealed: [...w.revealed],
      chests: [...w.chests].filter(([, slots]) => slots.length === 20).map(([key, slots]) => [key, slots.map(s => s && { ...s })]),
      drops: this.drops.map(({ id, amount, x, y }) => ({ id, amount, x: clamp(x, 0, w.width - .01), y: clamp(y, -16, w.height - .01) })),
      victories: [...this.victories], achievements: [...this.achievements], residents: [...this.residents].map(([key, resident]) => [key, { ...resident }]),
      pendingSigil: this.enemies.find(e => e.boss)?.def.sigil || '',
    } };
  }
}
