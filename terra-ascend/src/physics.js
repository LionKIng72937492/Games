import { B, BLOCKS } from '../data/blocks.js';
import { clamp } from './math.js';

export function intersects(body, x, y) {
  return body.x + body.w / 2 > x && body.x - body.w / 2 < x + 1 &&
    body.y > y && body.y - body.h < y + 1;
}
export function blocked(world, body) {
  const left = Math.floor(body.x - body.w / 2 + .001), right = Math.floor(body.x + body.w / 2 - .001);
  for (let y = Math.floor(body.y - body.h + .001); y <= Math.floor(body.y - .001); y++) {
    for (let x = left; x <= right; x++) if (world.solid(x, y)) return true;
  }
  return false;
}
export function moveBody(world, body, dt, drop = false) {
  const dx = body.vx * dt, dy = body.vy * dt;
  body.onGround = false;
  body.wall = false;
  if (dx) {
    const edge = body.x + dx + Math.sign(dx) * (body.w / 2 - .001);
    const tx = Math.floor(edge);
    for (let y = Math.floor(body.y - body.h + .001); y <= Math.floor(body.y - .001); y++) {
      if (!world.solid(tx, y)) continue;
      body.x = dx > 0 ? tx - body.w / 2 : tx + 1 + body.w / 2;
      body.vx = 0;
      body.wall = true;
      break;
    }
    if (!body.wall) body.x += dx;
  }
  if (!dy) return 0;
  const edge = Math.floor(body.y + dy - (dy < 0 ? body.h : .001));
  const left = Math.floor(body.x - body.w / 2 + .001), right = Math.floor(body.x + body.w / 2 - .001);
  for (let x = left; x <= right; x++) {
    const tile = BLOCKS[world.get(x, edge)];
    if (tile?.solid || dy > 0 && !drop && body.y <= edge + .05 && tile?.platform) {
      const impact = body.vy;
      body.onGround = dy > 0;
      body.y = dy > 0 ? edge : edge + 1 + body.h;
      body.vy = 0;
      return dy > 0 ? impact : 0;
    }
  }
  body.y += dy;
  return 0;
}
export function playerStep(world, player, input, gear, dt) {
  const tx = Math.floor(player.x), ty = Math.floor(player.y - .9);
  const mid = world.get(tx, ty, 'liquid'), foot = world.get(tx, Math.floor(player.y - .07), 'liquid');
  const swim = (mid & 15) > 2 || (foot & 15) > 4;
  const climb = world.get(tx, ty) === B.rope || world.get(tx, Math.floor(player.y - .05)) === B.rope;
  const direction = Number(input.right) - Number(input.left);
  const slow = player.condition?.name === 'Chilled' ? .67 : 1;
  const maxSpeed = (input.run ? 8.6 : 6.5) * (1 + (gear?.speed || 0)) * (swim ? .66 : 1) * slow;
  player.vx += clamp(direction * maxSpeed - player.vx, -dt * 48, dt * 48);
  if (direction) player.face = direction;
  player.coyote = player.onGround ? .10 : Math.max(0, player.coyote - dt);
  player.buffer = input.jumpPressed ? .13 : Math.max(0, player.buffer - dt);
  const wasSwimming = player.swim;
  player.swim = swim;
  player.lava = !!((mid | foot) & 16);
  if (climb && (input.up || input.down)) {
    player.vy = (Number(input.down) - Number(input.up)) * 5.6;
  } else {
    if (player.buffer && (player.coyote || swim || climb)) {
      player.vy = swim ? -6 : -12.1 * (1 + (gear?.jump || 0));
      player.buffer = player.coyote = 0;
    }
    if (swim && (input.jump || input.up)) player.vy = Math.max(-5.2, player.vy - dt * 38);
    else player.vy = Math.min(swim ? 6 : 22, player.vy + dt * (swim ? 13 : player.vy < 0 && !input.jump ? 50 : 34));
  }
  const dropping = input.down && input.jump;
  if (dropping && player.onGround) player.vy = Math.max(1.7, player.vy);
  const impact = moveBody(world, player, dt, dropping);
  return { impact: swim ? 0 : impact, splash: !wasSwimming && swim };
}
