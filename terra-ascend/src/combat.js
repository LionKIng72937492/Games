import { B } from '../data/blocks.js';
import { BOSSES, CREATURES, ITEMS } from '../data/content.js';
import { count, removeAt } from './inventory.js';
import { clamp } from './math.js';
import { moveBody } from './physics.js';

export const DIFFICULTY = { casual: .7, normal: 1, expert: 1.38 };

function projectile(sim, x, y, dx, dy, speed, damage, color, friendly, gravity = 0, status = '') {
  if (sim.shots.length >= 110) return;
  const length = Math.hypot(dx, dy) || 1;
  sim.shots.push({ x, y, vx: dx / length * speed, vy: dy / length * speed, gravity, damage, color, friendly, status, life: 3.3 });
}
function strike(sim, creature, damage, face) {
  if (creature.hp <= 0) return;
  const critical = Math.random() < .12;
  creature.hp -= Math.round(damage * (critical ? 1.55 : 1));
  creature.flash = .18;
  if (!creature.boss) {
    creature.vx = face * 5.2;
    if (creature.onGround) creature.vy = -4;
    creature.stun = .16;
  }
  sim.burst(creature.x, creature.y - creature.h * .54, critical ? '#ffd196' : creature.def.color, critical ? 14 : 8);
  sim.sound('hit', critical ? 1.2 : 1);
}

export function attack(sim, item, aim) {
  const p = sim.player;
  if (sim.cooldown) return false;
  const dx = aim.x - p.x, dy = aim.y - (p.y - 1);
  const mode = item.mode || 'melee';
  p.face = Math.sign(dx) || p.face;
  if (item.mana && p.mana < item.mana) return false;
  if (mode === 'bow') {
    if (!count(p.slots, 'quiver')) { sim.note('Craft or buy reed arrows for this bow.'); sim.cooldown = .45; return false; }
    removeAt(p.slots, p.slots.findIndex(slot => slot?.id === 'quiver'));
    sim.changed();
  }
  p.mana -= item.mana || 0;
  sim.cooldown = item.cooldown || .36;
  sim.swing = .23;
  sim.attackMode = mode;
  sim.sound(mode === 'magic' || mode === 'summon' ? 'magic' : 'swing');
  if (mode === 'summon') sim.familiar = { damage: item.damage, color: item.color, next: 0, x: p.x, y: p.y - 2 };
  else if (mode === 'melee') {
    for (const enemy of sim.enemies) {
      const distance = enemy.x - p.x;
      if (distance * p.face < -.42 || Math.abs(distance) > 2.25 + enemy.w / 2 || Math.abs(enemy.y - enemy.h / 2 - (p.y - .9)) > 1.55 + enemy.h / 2) continue;
      if (sim.clearLine(p.x, p.y - 1, enemy.x, enemy.y - enemy.h * .58)) strike(sim, enemy, item.damage, p.face);
    }
  } else {
    projectile(sim, p.x, p.y - 1, dx, dy, mode === 'bow' ? 30 : 24, item.damage, item.color, true, mode === 'bow' ? 12 : 0);
  }
  return true;
}

export function callBoss(sim, id) {
  if (sim.enemies.some(enemy => enemy.boss)) return 'A boss is already present.';
  const p = sim.player, w = sim.world;
  const x = Math.floor(p.x) + 8 * p.face, y = Math.floor(p.y);
  if (!w.inside(x - 3, y) || !w.inside(x + 3, y)) return 'Move away from the edge of the world.';
  for (let dx = -2; dx <= 2; dx++) for (let dy = -5; dy < -1; dy++) {
    if (w.solid(x + dx, y + dy)) return 'Find an open area with room for the encounter.';
  }
  const def = BOSSES[id], hp = Math.round(def.hp * sim.difficulty);
  sim.enemies.push({ boss: id, def, x, y: y - 1, vx: 0, vy: 0, w: 3.2, h: id === 'coil' ? 2.8 : 3.6, hp, max: hp, t: 0, attack: 2.8, signal: 0, flash: 0, phase: 0, alternator: 0, ground: y });
  sim.note(def.name + ' has answered.');
  sim.sound('boss');
  return '';
}

function spawn(sim) {
  const p = sim.player, w = sim.world;
  if (sim.enemies.length >= 9 || p.grace > 0) return;
  for (let tries = 0; tries < 9; tries++) {
    const x = Math.floor(p.x) + (Math.random() < .5 ? -1 : 1) * (12 + Math.floor(Math.random() * 16));
    if (!w.inside(x, Math.floor(p.y))) continue;
    const surface = w.surface[x];
    const y0 = Math.abs(p.y - w.surface[Math.floor(p.x)]) < 9 ? surface - 5 : Math.floor(p.y) - 10;
    for (let y = y0; y < y0 + 20; y++) {
      if (w.solid(x, y - 1) || w.solid(x, y - 2) || !w.solid(x, y) || w.get(x, y - 1, 'liquid')) continue;
      if (Math.abs(x - w.start) < 20 && y <= surface + 4 && sim.light > .25) break;
      const surfaceRegion = w.region(x, y - 1);
      const candidates = CREATURES.filter(enemy => enemy.regions.includes(surfaceRegion) && (!enemy.night || sim.light < .33));
      if (!candidates.length) break;
      const def = candidates[Math.floor(Math.random() * candidates.length)];
      const hp = Math.round(def.hp * sim.difficulty);
      const altitude = def.behavior === 'fly' && !w.solid(x, y - 3) ? 2.6 : .05;
      sim.enemies.push({ def, x: x + .5, y: y - altitude, vx: 0, vy: 0, w: .74, h: def.behavior === 'fly' ? .85 : .92, hp, max: hp,
        t: Math.random() * 3, attack: Math.random(), stun: 0, flash: 0, face: 1 });
      return;
    }
  }
}

function creatureStep(sim, enemy, dt) {
  const p = sim.player, w = sim.world, behavior = enemy.def.behavior;
  const dx = p.x - enemy.x, dy = p.y - enemy.y;
  const distance = Math.hypot(dx, dy), face = Math.sign(dx) || 1;
  const alert = distance < (behavior === 'shy' ? 5 : 11);
  const dir = alert ? (behavior === 'shy' ? -face : face) : Math.sin(enemy.t * .63);
  enemy.face = Math.sign(dir) || 1;
  enemy.stun = Math.max(0, enemy.stun - dt);
  enemy.attack -= dt;
  if (behavior === 'fly') {
    if (!enemy.stun) {
      enemy.vx += (dir * (alert ? 4.1 : 1.4) - enemy.vx) * dt * 3.2;
      enemy.vy += (clamp((dy - 1 + Math.sin(enemy.t * 2) * .9) * 1.5, -3.8, 3.8) - enemy.vy) * dt * 3;
    }
  } else {
    const charge = behavior === 'charge' && alert && Math.abs(dy) < 2 && Math.sin(enemy.t * 2.9) > .3;
    const speed = charge ? 7.1 : alert ? (behavior === 'shy' ? 4.7 : 3.2) : 1.2;
    if (!enemy.stun) enemy.vx += (dir * speed - enemy.vx) * dt * 4;
    if (enemy.onGround && enemy.attack <= 0 && (enemy.wall || behavior === 'hop' || behavior === 'pounce' && alert || behavior === 'shy' && alert)) {
      enemy.vy = behavior === 'pounce' ? -10.5 : -7.5;
      enemy.onGround = false;
      enemy.attack = behavior === 'hop' ? 1.4 : .85;
    }
    enemy.vy = Math.min(21, enemy.vy + dt * 27);
  }
  if (behavior === 'fly') {
    const ny = Math.floor(enemy.y + enemy.vy * dt - .45);
    if (w.solid(Math.floor(enemy.x), ny)) enemy.vy = Math.sign(dy - .8) * -2.4;
  }
  moveBody(w, enemy, dt);
  if (behavior !== 'shy' && Math.abs(dx) < .89 && dy >= -enemy.h && dy < p.h) {
    const region = enemy.def.regions[0];
    sim.hurt(enemy.def.damage, face, true, region === 3 ? 'Chilled' : region === 8 ? 'Scorched' : '');
  }
}

function bossVolley(sim, boss) {
  const { player: p } = sim;
  const dx = p.x - boss.x, dy = p.y - 1 - (boss.y - boss.h / 2), face = Math.sign(dx) || 1;
  const { color, damage } = boss.def;
  const x = boss.x, y = boss.y - boss.h / 2;
  if (boss.boss === 'grove') {
    if (boss.alternator % 2 === 0) {
      for (let i = 0; i < (boss.phase ? 3 : 2); i++) {
        projectile(sim, x, boss.ground - .45 - i * .23, face, 0, 9 + i * 4, damage, color, false);
      }
    } else {
      for (let i = -2; i <= 2; i++) projectile(sim, x, y, face * (1 + i * .18), -.8 - i * .16, 10, damage, color, false, 13);
    }
  } else if (boss.boss === 'coil') {
    if (boss.alternator % 2 === 0) {
      const angle = Math.atan2(dy, dx);
      for (let i = -2 - boss.phase; i <= 2 + boss.phase; i++) {
        const aim = angle + i * .24;
        projectile(sim, x, y, Math.cos(aim), Math.sin(aim), 13, damage, color, false);
      }
    } else {
      for (let i = -2; i <= 2; i++) projectile(sim, boss.mark + i * 2, p.y - 8.5 - Math.abs(i), .1, 1, 12, damage, color, false, 5);
    }
  } else if (boss.alternator % 2 === 0) {
    const steps = 13 + boss.phase * 4;
    for (let i = 0; i < steps; i++) {
      const angle = i * Math.PI * 2 / steps + boss.t;
      projectile(sim, x, y, Math.cos(angle), Math.sin(angle), 10.5, damage, color, false, 0, 'Scorched');
    }
  } else {
    for (let i = -3; i <= 3; i++) projectile(sim, boss.mark + i * 2.35, p.y - 11, -.32, 1, 10, damage, color, false, 8, 'Scorched');
  }
  sim.burst(x, y, color, 21);
  sim.sound('boss', boss.phase ? 1.25 : 1);
  boss.alternator++;
}

function bossStep(sim, boss, dt) {
  const p = sim.player;
  const dx = p.x - boss.x;
  const face = Math.sign(dx);
  boss.face = face || 1;
  boss.phase = Number(boss.hp < boss.max * .47);
  const radius = boss.boss === 'grove' ? 4.1 : boss.boss === 'coil' ? 5.8 : 7.6;
  const speed = boss.boss === 'coil' ? 6.2 : boss.boss === 'grove' ? 4.1 : 4.7;
  const orbit = boss.boss === 'coil' ? Math.sin(boss.t * 1.38) * 1.65 : Math.sin(boss.t * 1.7) * .5;
  const gy = Math.floor(p.y);
  if (p.onGround) boss.ground = gy;
  if (boss.attack > 0 && !boss.signal) {
    boss.x += clamp(dx - face * radius, -1, 1) * speed * (1 + boss.phase * .4) * dt;
    const floor = boss.boss === 'grove' ? boss.ground : p.y - (boss.boss === 'coil' ? 1.65 : 3.4);
    boss.y += clamp(floor + orbit - boss.y, -3.2, 3.2) * dt * 2;
  }
  boss.x = clamp(boss.x, 2, sim.world.width - 2);
  boss.attack -= dt;
  if (boss.signal) {
    boss.signal = Math.max(0, boss.signal - dt);
    if (!boss.signal) {
      bossVolley(sim, boss);
      boss.attack = 2.65 - boss.phase * .84;
    }
  } else if (boss.attack <= 0) {
    boss.signal = .85 - boss.phase * .13;
    boss.mark = p.x + p.vx * .16;
    sim.sound('warn');
  }
  if (Math.abs(dx) < boss.w / 2 + .24 && p.y > boss.y - boss.h && p.y - p.h < boss.y) sim.hurt(boss.def.damage, face);
}

export function stepCombat(sim, dt) {
  const p = sim.player;
  sim.spawnTimer -= dt;
  if (sim.spawnTimer <= 0) {
    sim.spawnTimer = 1.7 + Math.random() * 2;
    spawn(sim);
  }
  for (let i = sim.enemies.length - 1; i >= 0; i--) {
    const enemy = sim.enemies[i];
    if (enemy.hp <= 0) {
      sim.burst(enemy.x, enemy.y - .5, enemy.def.color, enemy.boss ? 32 : 15);
      sim.achievement('firstFight');
      sim.drop('coin', enemy.boss ? 35 : 1 + Math.floor(Math.random() * 4), enemy.x, enemy.y - 1);
      if (enemy.boss) {
        sim.reward(enemy.def.reward, 2, p.x, p.y - .6);
        sim.victories.add(enemy.boss);
        sim.achievement(enemy.boss);
        sim.note(enemy.def.name + ' defeated.');
      } else sim.drop(enemy.def.drop, 1 + Number(Math.random() < .27), enemy.x, enemy.y - .5);
      sim.enemies.splice(i, 1);
      continue;
    }
    const distance = Math.abs(enemy.x - p.x) + Math.abs(enemy.y - p.y);
    if (!enemy.boss && distance > 76) { sim.enemies.splice(i, 1); continue; }
    if (distance > 46 && !enemy.boss) continue;
    enemy.t += dt;
    enemy.flash = Math.max(0, enemy.flash - dt);
    if (enemy.boss) bossStep(sim, enemy, dt);
    else creatureStep(sim, enemy, dt);
  }
  if (sim.familiar) {
    const pet = sim.familiar;
    pet.x += (p.x - p.face * 1.3 - pet.x) * dt * 5;
    pet.y += (p.y - 2 + Math.sin(sim.elapsed * 4) * .38 - pet.y) * dt * 4.5;
    pet.next -= dt;
    if (pet.next <= 0) {
      const target = sim.enemies.find(enemy => Math.hypot(enemy.x - pet.x, enemy.y - pet.y) < 9 && sim.clearLine(pet.x, pet.y, enemy.x, enemy.y - enemy.h / 2));
      if (target) {
        pet.next = 1.08;
        projectile(sim, pet.x, pet.y, target.x - pet.x, target.y - target.h / 2 - pet.y, 17, pet.damage, pet.color, true);
      }
    }
  }
  for (let i = sim.shots.length - 1; i >= 0; i--) {
    const shot = sim.shots[i];
    shot.life -= dt;
    shot.vy += shot.gravity * dt;
    shot.x += shot.vx * dt;
    shot.y += shot.vy * dt;
    if (shot.life <= 0 || sim.world.solid(Math.floor(shot.x), Math.floor(shot.y))) {
      sim.shots.splice(i, 1);
      continue;
    }
    if (shot.friendly) {
      const target = sim.enemies.find(enemy => enemy.hp > 0 && Math.abs(shot.x - enemy.x) < enemy.w / 2 + .16 && shot.y < enemy.y + .16 && shot.y > enemy.y - enemy.h - .16);
      if (!target) continue;
      strike(sim, target, shot.damage, Math.sign(shot.vx));
    } else {
      if (Math.abs(shot.x - p.x) >= p.w / 2 + .22 || shot.y > p.y || shot.y < p.y - p.h) continue;
      sim.hurt(shot.damage, Math.sign(shot.vx), true, shot.status);
    }
    sim.shots.splice(i, 1);
  }
}
