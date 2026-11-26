import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { B, BLOCKS } from '../data/blocks.js';
import { BIOMES, BOSSES, CREATURES, ITEMS, RECIPES, STARTER } from '../data/content.js';
import { attack, callBoss, stepCombat } from '../src/combat.js';
import { inspectRoom } from '../src/housing.js';
import { add, count, craft, emptySlots, equip, move, transfer, unequip } from '../src/inventory.js';
import { blocked, moveBody, playerStep } from '../src/physics.js';
import { createRecord, decode, encode, validateWorld } from '../src/save.js';
import { Simulation } from '../src/simulation.js';
import { generate, World } from '../src/world.js';

const NO_INPUT = { left: false, right: false, up: false, down: false, jump: false };
const DT = 1 / 60;

function worldFor(seed = 'cedar-test', size = 'small') {
  const generator = generate(seed, size);
  let result, progress = -1;
  do {
    result = generator.next();
    if (!result.done) {
      assert.ok(result.value.value >= progress && result.value.value <= 1);
      progress = result.value.value;
    }
  } while (!result.done);
  assert.equal(progress, 1);
  return result.value;
}
function digest(world) {
  const hash = createHash('sha256');
  for (const chunk of world.chunks) hash.update(chunk.tiles).update(chunk.walls).update(chunk.liquid);
  return hash.digest('hex');
}
function adventure(world = worldFor()) {
  const record = createRecord({ name: 'Cedar Trial', seed: 'cedar-test', size: 'small', difficulty: 'normal',
    character: { id: 'qa-traveler', name: 'Aster', color: 1 } });
  return new Simulation(world, record, {
    note: () => {}, sound: () => {}, pickup: () => {}, trade: () => {}, inventory: () => {}, chest: () => {},
  });
}
function floorWorld() {
  const world = new World('physics', 'small');
  world.surface.fill(45);
  for (let x = 0; x < 32; x++) world.raw(x, 45, B.shale);
  world.spawn = { x: 5.5, y: 45 };
  return world;
}
function stackOf(id, count) { return { id, count }; }
const recipeFor = id => RECIPES.find(recipe => recipe.id === id);

test('generation is seed-deterministic and changes with the seed', () => {
  assert.equal(digest(worldFor('east')), digest(worldFor('east')));
  assert.notEqual(digest(worldFor('east')), digest(worldFor('west')));
});
test('all sizes contain the intended regions, ores, landmarks and a safe spawn', () => {
  for (const size of ['small', 'medium', 'large']) {
    const w = worldFor('wayfarer', size);
    const tiles = new Set();
    for (const chunk of w.chunks) for (const tile of chunk.tiles) tiles.add(tile);
    for (const id of [B.copper, B.iron, B.silver, B.gold, B.crystal, B.ember, B.astral]) assert.ok(tiles.has(id), size + ': ' + BLOCKS[id].name);
    assert.equal(new Set(w.regions).size, 6);
    assert.ok(w.landmarks.size >= 8);
    assert.ok(!blocked(w, { ...w.spawn, w: .68, h: 1.72 }));
    assert.equal(w.get(w.start, 63), B.moss);
  }
});
test('building and world generation content links refer to existing functional definitions', () => {
  assert.ok(BLOCKS.length - 1 >= 40 && BIOMES.length >= 8 && CREATURES.length >= 15 && Object.keys(ITEMS).length >= 100 && RECIPES.length >= 50);
  for (const block of BLOCKS.filter(Boolean)) if (block.drop !== null) assert.ok(ITEMS[block.drop || block.key]);
  for (const [id] of STARTER) assert.ok(ITEMS[id]);
  for (const recipe of RECIPES) {
    assert.ok(ITEMS[recipe.id]);
    for (const id of Object.keys(recipe.ingredients)) assert.ok(ITEMS[id]);
    if (recipe.station) assert.ok(BLOCKS[B[recipe.station]].station);
    if (recipe.boss) assert.ok(BOSSES[recipe.boss]);
  }
  for (const creature of CREATURES) assert.ok(ITEMS[creature.drop]);
});
test('inventory stacking, splitting, quick transfer, and full capacity conserve quantities', () => {
  const pack = emptySlots(2), chest = emptySlots(2);
  assert.equal(add(pack, 'loam', 2002), 4);
  assert.equal(transfer(pack, 0, chest), true);
  assert.equal(move(chest, 0, pack, 0, true), true);
  assert.equal(count(pack, 'loam'), 1499);
  assert.equal(count(chest, 'loam'), 499);
  assert.equal(move(pack, -1, chest, 0), false);
  assert.equal(add(pack, 'fake', 3), 3);
  assert.equal(add(pack, 'pick_trail', 1), 1);
});
test('equipment swaps atomically and refuses unequip into a full pack', () => {
  const pack = [stackOf('coat_iron', 1)], gear = { armor: 'coat_copper' };
  assert.ok(equip(pack, 0, gear));
  assert.equal(gear.armor, 'coat_iron');
  assert.deepEqual(pack[0], stackOf('coat_copper', 1));
  assert.equal(unequip(pack, gear, 'armor'), false);
  pack[0] = null;
  assert.ok(unequip(pack, gear, 'armor'));
  assert.equal(gear.armor, undefined);
});
test('crafting validates quantity, station, victories and output capacity before committing', () => {
  const pack = [stackOf('wood', 4)];
  const plank = recipeFor('plank'), part = structuredClone(pack);
  assert.equal(craft(pack, plank, 2, new Set(), new Set()), false);
  assert.deepEqual(pack, part);
  assert.equal(craft(pack, plank, -1, new Set(), new Set()), false);
  assert.equal(craft(pack, plank, 4, new Set(), new Set()), true);
  assert.deepEqual(pack, [stackOf('plank', 16)]);
  const bars = [stackOf('crystal', 2), stackOf('argentbar', 1)];
  assert.equal(craft(bars, recipeFor('lumenbar'), 1, new Set(), new Set(['grove'])), false);
  assert.equal(craft(bars, recipeFor('lumenbar'), 1, new Set(['forge']), new Set()), false);
  assert.equal(craft(bars, recipeFor('lumenbar'), 1, new Set(['forge']), new Set(['grove'])), true);
});
test('fixed-step collision, jump, and drop-through platforms behave at normal speeds', () => {
  const w = floorWorld();
  const p = { ...w.spawn, w: .68, h: 1.72, vx: 0, vy: 0, coyote: 0, buffer: 0, onGround: true };
  w.raw(8, 44, B.shale);
  for (let i = 0; i < 45; i++) playerStep(w, p, { ...NO_INPUT, right: true }, {}, DT);
  assert.ok(p.x < 8 && p.onGround && p.wall);
  playerStep(w, p, { ...NO_INPUT, jump: true, jumpPressed: true, right: true }, {}, DT);
  for (let i = 0; i < 52; i++) playerStep(w, p, { ...NO_INPUT, jump: true, right: true }, {}, DT);
  assert.ok(p.x > 8 && !blocked(w, p));
  w.raw(6, 43, B.platform);
  Object.assign(p, { x: 6.5, y: 42.9, vx: 0, vy: 9 });
  moveBody(w, p, DT, false);
  assert.equal(p.y, 43);
  p.vy = 9; moveBody(w, p, DT, true);
  assert.ok(p.y > 43);
});
test('mining enforces power and reach, placement consumes one item, and pickup returns it', () => {
  const w = floorWorld(), sim = adventure(w), p = sim.player;
  w.raw(7, 44, B.iron);
  const high = sim.target({ x: 7.5, y: 44.5 });
  sim.mine(high, ITEMS.pick_trail, 2);
  assert.equal(w.get(7, 44), B.iron);
  assert.equal(sim.target({ x: 15.5, y: 44.5 }).reachable, false);
  const at = { x: 6.5, y: 44.5 };
  sim.select(4);
  sim.use(sim.selectedItem, at, { secondary: true, secondaryPressed: true }, DT);
  assert.equal(w.get(6, 44), B.plank);
  assert.equal(count(p.slots, 'plank'), 15);
  assert.equal(sim.canPlace(sim.target({ x: p.x, y: p.y - .6 }), ITEMS.plank), false);
  sim.mine(sim.target(at), ITEMS.axe_trail, .7);
  assert.equal(w.get(6, 44), B.air);
  for (let i = 0; i < 60; i++) sim.stepDrops(DT);
  assert.equal(count(p.slots, 'plank'), 16);
});
test('a paired door opens, closes, and yields exactly one item when mined', () => {
  const w = floorWorld(), sim = adventure(w), index = 13;
  sim.player.slots[index] = stackOf('door', 1);
  move(sim.player.slots, index, sim.player.slots, 4);
  sim.select(4);
  const aim = { x: 7.5, y: 44.5 };
  sim.use(sim.selectedItem, aim, { secondary: true, secondaryPressed: true }, DT);
  assert.equal(w.get(7, 43), B.doorTop);
  sim.interact(sim.target({ x: 7.5, y: 43.5 }));
  assert.equal(w.get(7, 44), B.openDoor);
  sim.interact(sim.target(aim));
  assert.equal(w.get(7, 43), B.doorTop);
  sim.mine(sim.target(aim), ITEMS.axe_trail, 1);
  assert.equal(w.get(7, 43), B.air);
  assert.equal(sim.drops.filter(drop => drop.id === 'door').reduce((sum, drop) => sum + drop.amount, 0), 1);
});
test('housing checks enclosure, backed walls, lighting and essential furnishings', () => {
  const w = worldFor(), x = w.start - 7;
  assert.equal(inspectRoom(w, x, 62).text, undefined);
  w.set(x, 61, 0, 'walls');
  assert.match(inspectRoom(w, x, 62).text, /background walls/);
  w.set(x, 61, 5, 'walls');
  w.set(w.start - 12, 61, B.air);
  assert.match(inspectRoom(w, x, 62).text, /open/);
});
test('water flows down without duplicating volume and quenches lava to glass', () => {
  const w = floorWorld();
  w.set(6, 42, 8, 'liquid');
  w.stepLiquid(6, 42);
  assert.equal(w.get(6, 42, 'liquid'), 0);
  assert.equal(w.get(6, 43, 'liquid'), 8);
  w.set(6, 44, 24, 'liquid');
  w.stepLiquid(6, 43);
  assert.equal(w.get(6, 44), B.glassstone);
  assert.equal(w.get(6, 44, 'liquid'), 0);
});
test('bosses telegraph and resolve attacks, award progression, and refund a failed challenge', () => {
  for (const id of Object.keys(BOSSES)) {
    const sim = adventure(floorWorld()), p = sim.player;
    assert.equal(callBoss(sim, id), '');
    const boss = sim.enemies[0];
    assert.equal(callBoss(sim, id), 'A boss is already present.');
    boss.attack = -.01;
    stepCombat(sim, DT);
    assert.ok(boss.signal > 0);
    boss.signal = .01;
    stepCombat(sim, DT);
    assert.ok(sim.shots.length > 0);
    boss.x = p.x + 1.5;
    boss.y = p.y - .2;
    const previous = boss.hp;
    assert.ok(attack(sim, ITEMS.blade_trail, { x: boss.x, y: boss.y - 1 }));
    assert.ok(boss.hp < previous);
    boss.hp = 0;
    stepCombat(sim, DT);
    assert.ok(sim.victories.has(id) && sim.achievements.has(id));
    assert.ok(count(p.slots, BOSSES[id].reward) > 0);
    assert.equal(callBoss(sim, id), '');
    sim.respawn();
    assert.equal(count(p.slots, BOSSES[id].sigil), 1);
  }
});
test('versioned saves round-trip terrain edits, storage, equipment, quest state, and discovered tiles', () => {
  const w = worldFor('cedar-test'), sim = adventure(w);
  const x = w.start + 4, y = 61;
  w.set(x, y, B.torch);
  w.reveal(x, y);
  sim.chestSlots(w.start - 9, 62);
  sim.player.equipment.boots = 'boots_trail';
  sim.victories.add('grove');
  sim.achievements.add('grove');
  sim.time += 70;
  const saved = decode(encode(sim.snapshot()));
  const resumed = new Simulation(worldFor('cedar-test'), saved, sim.events);
  assert.equal(resumed.world.get(x, y), B.torch);
  assert.equal(resumed.world.revealed.size, w.revealed.size);
  assert.equal(resumed.player.equipment.boots, 'boots_trail');
  assert.ok(resumed.victories.has('grove'));
  assert.equal(resumed.time, sim.time);
  assert.equal(count(resumed.chestSlots(w.start - 9, 62), 'wood'), 14);
});
test('malformed saves fail validation and unsupported versions produce a clear error', () => {
  const snapshot = adventure().snapshot();
  snapshot.state.slots[0].count = 100;
  assert.throws(() => validateWorld(snapshot), /damaged/);
  assert.throws(() => validateWorld({ ...snapshot, generator: 99 }), /unsupported world generator/);
  assert.throws(() => decode('{"format":"other"}'), /adventure file/);
  assert.throws(() => validateWorld({ ...snapshot, schema: 99 }), /unsupported save version/);
});
