import { B, BLOCKS, WALLS } from '../data/blocks.js';

export const RESIDENTS = [
  { name: 'Mara Reed', role: 'Merchant', line: 'A pocket of rope has saved more expeditions than a fine blade.', stock: [['rope', 12, 3], ['torch', 12, 4], ['quiver', 30, 6]] },
  { name: 'Ivo Fenn', role: 'Healer', line: 'Even the deepest wounds mend when there is a roof above you.', stock: [['mushroom', 4, 4], ['tonic', 2, 7], ['stew', 2, 9]] },
  { name: 'Sable Flint', role: 'Smith', line: 'Copper opens the iron seams. Argent can cut into the Aether ore.', stock: [['copperbar', 2, 9], ['ironbar', 2, 13], ['goldbar', 2, 17]] },
  { name: 'Orin Wren', role: 'Explorer', line: 'Follow ropes beneath the east trail, or build skyward toward a drifting sanctuary.', stock: [['platform', 30, 5], ['rope', 30, 7], ['satchel', 1, 23]] },
  { name: 'Tess Moss', role: 'Alchemist', line: 'Lanterncaps grow where the roots give way to stone.', stock: [['flower', 5, 6], ['elixir', 2, 17], ['gel', 4, 8]] },
  { name: 'Nim Larch', role: 'Architect', line: 'If every interior tile has a wall, travelers will see the room as a home.', stock: [['window', 12, 6], ['roof', 24, 8], ['banner', 2, 5]] },
];

export function inspectRoom(world, x, y) {
  if (!world.inside(x, y) || world.solid(x, y)) return { text: 'Stand inside an enclosed room.' };
  const queue = [[x, y]], checked = new Set([world.key(x, y)]);
  const found = { door: false, light: false, chair: false, table: false, backed: true };
  let anchor = world.key(x, y), bed = false;
  for (let index = 0; index < queue.length; index++) {
    if (queue.length > 110) return { text: 'The room is open or larger than 110 interior tiles.' };
    const [tx, ty] = queue[index];
    if (!world.inside(tx, ty)) return { text: 'The room needs a continuous floor, walls, and roof.' };
    const id = world.get(tx, ty);
    if (!WALLS[world.get(tx, ty, 'walls')]?.item) found.backed = false;
    if (BLOCKS[id]?.light) found.light = true;
    if (id === B.chair) found.chair = true;
    if (id === B.table || id === B.bench) found.table = true;
    if (id === B.bed) bed = true;
    anchor = Math.min(anchor, world.key(tx, ty));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      const edge = BLOCKS[world.get(nx, ny)];
      if (edge?.kind === 'gate') { found.door = true; continue; }
      if (edge?.solid) continue;
      const key = world.key(nx, ny);
      if (!checked.has(key)) { checked.add(key); queue.push([nx, ny]); }
    }
  }
  if (queue.length < 12) return { text: 'A home needs at least 12 interior tiles.' };
  const missing = [['door', 'a door'], ['light', 'a light'], ['chair', 'a chair'], ['table', 'a table or workbench'], ['backed', 'background walls']]
    .filter(([key]) => !found[key]).map(([, label]) => label);
  return missing.length ? { text: 'This room needs ' + missing.join(', ') + '.' } : { anchor, bed, x, y };
}
