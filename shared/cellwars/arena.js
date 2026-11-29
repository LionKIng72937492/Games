import { Game, FIXED_STEP } from '../../cell-wars/game.js';

const quiet = new Proxy({}, { get: () => () => {} });
const round = Math.round;
const tenths = number => round(number * 10);

function foodRow(food, index) {
  return food.active ? [index, round(food.x), round(food.y), tenths(food.r), food.color, food.tier] : [index];
}

export class MatchArena {
  constructor(config) {
    const profile = { settings: { quality: 'low', particles: false }, owned: ['proto'], skin: 'proto' };
    this.game = new Game({ profile }, quiet);
    this.game.start({ name: 'Arena', skinId: 'proto', difficulty: config.difficulty,
      botCount: config.bots, players: config.roster });
    this.pilots = new Map(this.game.teams.filter(team => team.pilotId).map(team => [team.pilotId, team]));
    this.foodState = [];
    this.seq = 0;
  }

  move(player, direction, flags = 0) {
    const team = this.pilots.get(player);
    if (!team?.alive) return;
    team.moveInput = direction;
    if (direction && flags) {
      for (const cell of team.cells) {
        cell.aimX = direction.x;
        cell.aimY = direction.y;
      }
    }
    if (flags & 1) this.game.splitPlayer(team);
    if (flags & 2) this.game.ejectMass(team);
  }

  remove(player) {
    const team = this.pilots.get(player);
    if (!team) return;
    this.pilots.delete(player);
    this.game.teams = this.game.teams.filter(item => item !== team);
    if (this.game.player === team) this.game.player = this.game.teams.find(item => item.isPlayer) ?? null;
  }

  tick() { this.game.step(FIXED_STEP); }

  snapshot(match, now, phase, full = false) {
    const game = this.game;
    const food = [];
    for (const [index, item] of game.foods.entries()) {
      const old = this.foodState[index];
      if (full || !old || old.item !== item || old.active !== item.active || old.x !== item.x || old.y !== item.y ||
          old.color !== item.color || old.r !== item.r || old.tier !== item.tier) {
        food.push(foodRow(item, index));
        if (!full) this.foodState[index] = { item, active: item.active, x: item.x, y: item.y,
          color: item.color, r: item.r, tier: item.tier };
      }
    }
    return {
      type: 'state', match, seq: ++this.seq, at: now, phase, full, food,
      time: tenths(game.time),
      event: game.arenaEvent ? [round(game.arenaEvent.x), round(game.arenaEvent.y)] : null,
      teams: game.teams.map(team => [team.id, team.name, team.skinId, team.pilotId ?? null, team.kills, team.alive]),
      cells: game.activeCells().map(cell => [cell.id, cell.team.id, round(cell.x), round(cell.y),
        tenths(cell.mass), round(cell.aimX * 100), round(cell.aimY * 100), tenths(cell.mergeTimer), tenths(cell.mergeTotal), tenths(cell.splitAnim)]),
      viruses: game.viruses.filter(virus => virus.active).map(virus => [round(virus.x), round(virus.y),
        virus.radius, tenths(virus.rotation), tenths(virus.pulse)]),
      pellets: game.ejected.map(pellet => [round(pellet.x), round(pellet.y), round(pellet.vx), round(pellet.vy),
        tenths(pellet.r), tenths(pellet.age), tenths(pellet.life)])
    };
  }

  results() {
    return [...this.pilots.values()].map(team => ({
      name: team.name, player: team.pilotId, mass: round(this.game.teamMass(team)),
      best: round(team.bestMass), kills: team.kills, alive: team.alive
    })).sort((a, b) => Number(b.alive) - Number(a.alive) ||
      (b.alive ? b.mass - a.mass : b.best - a.best) || b.kills - a.kills || a.name.localeCompare(b.name));
  }
}
