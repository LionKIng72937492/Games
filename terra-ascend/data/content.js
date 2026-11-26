import { B, BLOCKS, WALLS } from './blocks.js';

export const BIOMES = [
  { name: 'Cedar Reach', top: B.moss, soil: B.loam, tree: B.cedar, density: .58, color: '#9bc388', sky: '#87bca9' },
  { name: 'Goldgrass Downs', top: B.moss, soil: B.loam, tree: B.goldleaf, density: .19, color: '#c9c27a', sky: '#b1c39e' },
  { name: 'Saffron Dunes', top: B.dune, soil: B.sand, tree: B.goldleaf, density: .13, color: '#dfac66', sky: '#d8b79d' },
  { name: 'Frostspine', top: B.snow, soil: B.ice, tree: B.snowleaf, density: .48, color: '#a2cfd9', sky: '#a5c8dc' },
  { name: 'Verdant Tangle', top: B.fern, soil: B.peat, tree: B.jungleleaf, density: .86, color: '#72c198', sky: '#96c2ab' },
  { name: 'Pearl Coast', top: B.shell, soil: B.shell, tree: B.goldleaf, density: .19, color: '#a0d4c7', sky: '#a2cbd1' },
  { name: 'The Hollow', color: '#a3a6b6' },
  { name: 'Lumen Vaults', color: '#79dedc' },
  { name: 'Cinder Deep', color: '#f09178' },
  { name: 'Aether Drift', color: '#cfb8f4' },
  { name: 'Rootways', color: '#b3bb88' },
];

export const ITEMS = Object.create(null);
export const RECIPES = [];

function item(id, name, category, color, extra = {}) {
  ITEMS[id] = { id, name, category, color, icon: extra.icon || category, stack: 999, rarity: 0, value: 1, description: '', ...extra };
}
function recipe(id, count, ingredients, station = '', boss = '') {
  RECIPES.push({ id, count, ingredients, station, boss });
}

for (const block of BLOCKS.slice(1)) {
  if (block.drop !== undefined || block.id === B.bedrock) continue;
  const placeable = block.kind !== 'ore';
  item(block.key, block.name, placeable ? 'Building' : 'Material', block.color, {
    icon: placeable ? 'tile' : 'gem', tile: placeable ? block.id : undefined,
    rarity: block.power || 0, value: block.power ? block.power + 1 : 1,
    description: block.station ? 'Place nearby to unlock station recipes.' : placeable ? 'Place in the world with secondary use.' : 'Refine at a crafting station.',
  });
}
WALLS.forEach((wall, id) => {
  if (wall?.item) item(wall.item, wall.name, 'Building', wall.color, { icon: 'wall', wall: id, description: 'Covers the background inside a shelter.' });
});
for (const [id, name, color, description, rarity] of [
  ['leaf', 'Cedar Frond', '#87b36d', 'A flexible branch used for medicine and garden crafts.', 0],
  ['fiber', 'Wild Fiber', '#acb67a', 'Twist into rope or weave into cloth.', 0],
  ['flower', 'Sunbell Petal', '#ffd68a', 'An herb used in remedies and summoning charms.', 0],
  ['mushroom', 'Lanterncap', '#bc9bf1', 'Restores 12 vitality when eaten.', 0],
  ['gel', 'Spirit Sap', '#8fd7ab', 'A resin used in torches and guardian charms.', 0],
  ['shard', 'Resonant Scale', '#92f7ed', 'A trophy from the Coil of Lumen. Unlocks the Aether Crucible.', 3],
  ['barkheart', 'Grove Heart', '#ffc37a', 'A trophy from the Crown of Roots. Unlocks prism crafting.', 2],
  ['coalheart', 'Cinder Heart', '#ff9870', 'A trophy from the Bell of Cinders.', 4],
  ['cloth', 'Trailcloth', '#b5a68b', 'Woven padding for armor and furniture.', 0],
  ['brickclay', 'Baked Clay', '#b77a61', 'Used in roofing and hearths.', 0],
  ['coin', 'Sunmark', '#ffd47b', 'Trade with resident wayfarers.', 0],
  ['quiver', 'Reed Arrow', '#d4aa77', 'Ammunition for a bow.', 0],
]) item(id, name, id === 'mushroom' ? 'Supply' : 'Material', color, { icon: id === 'quiver' ? 'arrow' : id === 'coin' ? 'coin' : 'gem', description, rarity, heal: id === 'mushroom' ? 12 : 0 });

const materials = [
  ['trail', 'Trail', '#b89979', 'wood', '', '', 0],
  ['copper', 'Copper', '#e49a68', 'copperbar', 'anvil', '', 1],
  ['iron', 'Iron', '#bac7cc', 'ironbar', 'anvil', '', 2],
  ['argent', 'Argent', '#a7e3dc', 'argentbar', 'anvil', '', 3],
  ['lumen', 'Lumen', '#7cf1df', 'lumenbar', 'forge', 'grove', 4],
  ['aether', 'Aether', '#c6a9f6', 'aetherbar', 'starforge', 'coil', 5],
];
for (const [materialKey, name, color, material, station, boss, tier] of materials) {
  for (const [type, suffix, category, cost, attrs] of [
    ['pick', 'Pick', 'Tool', 5, { tool: 'pick', power: tier, speed: 1 + tier * .52, damage: 7 + tier * 4 }],
    ['axe', 'Hatchet', 'Tool', 4, { tool: 'axe', power: tier, speed: 1.6 + tier * .5, damage: 9 + tier * 4 }],
    ['blade', 'Blade', 'Weapon', 5, { mode: 'melee', damage: 17 + tier * 11, cooldown: .33 }],
    ['bow', 'Bow', 'Weapon', 5, { mode: 'bow', damage: 15 + tier * 9, cooldown: .47 }],
    ['staff', 'Focus', 'Weapon', 6, { mode: 'magic', damage: 14 + tier * 10, cooldown: .41, mana: 8 }],
    ['coat', 'Mantle', 'Equipment', 6, { slot: 'armor', defense: 3 + tier * 4 }],
    ['boots', 'Treads', 'Equipment', 4, { slot: 'boots', speed: .08 + tier * .055, jump: .03 + tier * .04 }],
    ['charm', 'Lens', 'Equipment', 4, { slot: 'charm', reach: .4 + tier * .35, manaBonus: 8 + tier * 5 }],
  ]) {
    const id = type + '_' + materialKey;
    const description = [attrs.tool && (attrs.tool === 'axe' ? 'Fast against wood and foliage.' : 'Mine stone and ore.'), attrs.damage && attrs.damage + ' damage', attrs.power !== undefined && 'Mining power ' + attrs.power, attrs.defense && attrs.defense + ' armor', attrs.jump && '+' + Math.round(attrs.speed * 100) + '% running speed', attrs.reach && '+' + attrs.reach.toFixed(1) + ' tile reach', attrs.mode === 'bow' && 'Uses reed arrows', attrs.mana && attrs.mana + ' mana per cast'].filter(Boolean).join(' · ');
    item(id, name + ' ' + suffix, category, color, { icon: type, stack: 1, rarity: tier, value: cost + tier * 4, description, ...attrs });
    recipe(id, 1, { [material]: cost, [tier ? 'wood' : 'fiber']: tier ? 2 : 1 }, station, boss);
  }
}

for (const [id, name, color, ingredients, station, boss] of [
  ['copperbar', 'Copper Ingot', '#e29a69', { copper: 2 }, 'furnace'],
  ['ironbar', 'Iron Ingot', '#bdc7ce', { iron: 2 }, 'furnace'],
  ['argentbar', 'Argent Ingot', '#9fdbd8', { silver: 2 }, 'furnace'],
  ['goldbar', 'Dawn Gold Ingot', '#f7c97c', { gold: 2 }, 'furnace'],
  ['lumenbar', 'Lumen Alloy', '#7df6d7', { crystal: 2, argentbar: 1 }, 'forge', 'grove'],
  ['aetherbar', 'Aether Alloy', '#d3b4ef', { astral: 1, ember: 2, lumenbar: 1 }, 'starforge', 'coil'],
]) {
  item(id, name, 'Material', color, { icon: 'bar', rarity: boss ? 3 : 1, value: 4, description: 'A refined material for equipment and construction.' });
  recipe(id, 1, ingredients, station, boss);
}

for (const [id, name, color, attrs, ingredients, station, boss] of [
  ['tonic', 'Sunbell Tonic', '#e5a77a', { heal: 32 }, { flower: 2, leaf: 1 }, 'alchemy'],
  ['stew', 'Lanterncap Stew', '#d9a47c', { heal: 45 }, { mushroom: 2, fiber: 1 }, 'hearth'],
  ['elixir', 'Lumen Elixir', '#8ee8dd', { heal: 65, manaRestore: 45 }, { mushroom: 1, crystal: 1, flower: 1 }, 'alchemy'],
  ['familiar', 'Wisp Knot', '#b9e8a2', { mode: 'summon', damage: 17, cooldown: .8, mana: 15, stack: 1 }, { gel: 3, fiber: 4, flower: 2 }, 'alchemy'],
  ['aetherwisp', 'Aether Knot', '#dabfff', { mode: 'summon', damage: 46, cooldown: .8, mana: 20, stack: 1, rarity: 4 }, { coalheart: 1, aetherbar: 2, familiar: 1 }, 'starforge', 'bell'],
  ['bulwark', 'Sunshield', '#eac483', { slot: 'guard', defense: 8, stack: 1, rarity: 2 }, { goldbar: 3, cloth: 2 }, 'anvil'],
  ['satchel', 'Explorer Satchel', '#b59a75', { expand: 10, stack: 1 }, { cloth: 5, wood: 4 }, 'bench'],
  ['grovesigil', 'Grove Sigil', '#e6c480', { summon: 'grove' }, { gel: 4, wood: 8, flower: 2 }, 'bench'],
  ['coilsigil', 'Coil Sigil', '#7aebd6', { summon: 'coil', rarity: 2 }, { crystal: 5, argentbar: 2 }, 'forge', 'grove'],
  ['bellsigil', 'Cinder Sigil', '#ff906e', { summon: 'bell', rarity: 3 }, { ember: 4, aetherbar: 1 }, 'starforge', 'coil'],
]) {
  const category = attrs.slot ? 'Equipment' : attrs.mode ? 'Weapon' : 'Supply';
  const description = attrs.summon ? 'Use in a clear field to call the boss. After a defeat, retry with the returned sigil.' :
    attrs.heal ? 'Restores ' + attrs.heal + ' vitality' + (attrs.manaRestore ? ' and ' + attrs.manaRestore + ' mana.' : '.') :
    attrs.mode ? 'Calls a wisp that fires at nearby creatures.' : attrs.expand ? 'Adds one row to the backpack. Up to six rows.' : 'Adds 8 armor when equipped.';
  item(id, name, category, color, { icon: attrs.mode || (attrs.slot ? 'coat' : attrs.heal ? 'potion' : 'gem'), value: 8, description, ...attrs });
  recipe(id, 1, ingredients, station, boss);
}
for (const [id, count, ingredients, station, boss] of [
  ['plank', 4, { wood: 1 }], ['darkplank', 4, { wood: 1, peat: 1 }], ['platform', 4, { wood: 1 }], ['rope', 5, { fiber: 2 }],
  ['torch', 6, { wood: 1, fiber: 1 }], ['bench', 1, { wood: 6 }], ['cloth', 1, { fiber: 3 }],
  ['quiver', 12, { wood: 1, shale: 1 }], ['cedarwall', 8, { wood: 2 }], ['masonry', 4, { shale: 2 }, 'bench'],
  ['sandbrick', 4, { sand: 2 }, 'bench'], ['rimebrick', 4, { ice: 2 }, 'bench'], ['emberbrick', 4, { basalt: 2 }, 'furnace'],
  ['slatewall', 8, { masonry: 2 }], ['sandwall', 8, { sandbrick: 2 }], ['rimewall', 8, { rimebrick: 2 }], ['emberwall', 8, { emberbrick: 2 }],
  ['door', 1, { plank: 4 }, 'bench'], ['chair', 1, { plank: 2 }, 'bench'], ['table', 1, { plank: 4 }, 'bench'],
  ['chest', 1, { plank: 5 }, 'bench'], ['bed', 1, { plank: 4, cloth: 2 }, 'bench'], ['banner', 2, { cloth: 1, flower: 1 }, 'bench'],
  ['brickclay', 2, { loam: 3 }, 'furnace'], ['roof', 4, { brickclay: 2 }, 'bench'], ['window', 4, { shell: 2 }, 'furnace'],
  ['furnace', 1, { shale: 12, torch: 2 }, 'bench'], ['anvil', 1, { copperbar: 3, shale: 4 }, 'bench'],
  ['hearth', 1, { masonry: 4, torch: 1 }, 'bench'], ['alchemy', 1, { plank: 6, flower: 2 }, 'bench'],
  ['lamp', 2, { crystal: 1, copperbar: 1 }, 'anvil'], ['forge', 1, { crystal: 4, argentbar: 3 }, 'anvil', 'grove'],
  ['starforge', 1, { lumenbar: 3, basalt: 6 }, 'forge', 'coil'],
]) recipe(id, count, ingredients, station, boss);

export const STARTER = [
  ['pick_trail', 1], ['axe_trail', 1], ['blade_trail', 1], ['torch', 12], ['plank', 16], ['platform', 10],
  ['rope', 16], ['mushroom', 3], ['bench', 1], ['cedarwall', 12],
];

export const CREATURES = [
  ['Mossling', '#8abf75', 'hop', 24, 7, 'gel', [0, 1]],
  ['Bramble Hare', '#dab479', 'shy', 20, 4, 'fiber', [0, 1]],
  ['Dusk Wisp', '#ac9be9', 'fly', 29, 9, 'gel', [0, 1, 4], true],
  ['Dune Carapace', '#dfa762', 'charge', 42, 12, 'copper', [2]],
  ['Saffron Skater', '#f2c486', 'fly', 30, 8, 'flower', [2]],
  ['Rime Prowler', '#a1d7e0', 'pounce', 53, 14, 'ice', [3]],
  ['Snow Veil', '#b6e9df', 'fly', 47, 13, 'silver', [3], true],
  ['Thornback', '#58b38f', 'charge', 50, 15, 'leaf', [4]],
  ['Orchid Glider', '#e0a0c7', 'fly', 37, 11, 'flower', [4]],
  ['Tide Crawler', '#80c6ba', 'hop', 31, 9, 'shell', [5]],
  ['Slate Scarab', '#a2adc5', 'charge', 48, 12, 'iron', [6, 10]],
  ['Root Lantern', '#d7a582', 'fly', 36, 10, 'mushroom', [10]],
  ['Quartz Moth', '#79e5dc', 'fly', 65, 17, 'crystal', [7]],
  ['Gem Warden', '#afa3ee', 'pounce', 85, 19, 'silver', [7]],
  ['Coal Revenant', '#ec846f', 'charge', 100, 24, 'ember', [8]],
  ['Ash Kite', '#e29d72', 'fly', 76, 22, 'basalt', [8]],
  ['Halo Ray', '#c6a9fa', 'fly', 76, 18, 'astral', [9]],
].map(([name, color, behavior, hp, damage, drop, regions, night]) => ({ name, color, behavior, hp, damage, drop, regions, night }));

export const BOSSES = {
  grove: { name: 'The Crown of Roots', hp: 440, color: '#f1bb72', reward: 'barkheart', sigil: 'grovesigil', moves: ['Creeping Roots', 'Canopy Burst'], damage: 17 },
  coil: { name: 'The Coil of Lumen', hp: 780, color: '#8aefdc', reward: 'shard', sigil: 'coilsigil', moves: ['Prism Fan', 'Falling Shards'], damage: 26 },
  bell: { name: 'The Bell of Cinders', hp: 1200, color: '#ff9a6e', reward: 'coalheart', sigil: 'bellsigil', moves: ['Cinder Rings', 'Cinder Rain'], damage: 33 },
};
export const ACHIEVEMENTS = {
  firstMine: ['Under the Surface', 'Gather your first block.'],
  firstCraft: ['Made by Hand', 'Craft an item.'],
  firstRoom: ['A Light in the Window', 'Make a furnished, lit room.'],
  firstCache: ['The Hidden Atlas', 'Open a world cache.'],
  firstFight: ['Into the Fray', 'Defeat a creature.'],
  grove: ['A Crown Laid Down', 'Defeat the Crown of Roots.'],
  coil: ['Prism Breaker', 'Defeat the Coil of Lumen.'],
  bell: ['Dawn Above the Ash', 'Defeat the Bell of Cinders.'],
};
