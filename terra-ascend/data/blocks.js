export const B = { air: 0 };
export const BLOCKS = [null];

function block(key, name, color, kind, hardness = 0.5, extra = {}) {
  const id = BLOCKS.length;
  B[key] = id;
  BLOCKS.push({ id, key, name, color, kind, hardness, solid: ['earth', 'turf', 'rock', 'ore', 'brick', 'plank', 'gate'].includes(kind), ...extra });
}

block('loam', 'Loam', '#795443', 'earth', .38);
block('moss', 'Crown Moss', '#6b9c55', 'turf', .38, { drop: 'loam' });
block('shale', 'Slate', '#536477', 'rock', .8);
block('sand', 'Dune Sand', '#c89a61', 'earth', .32);
block('dune', 'Dune Grass', '#c49b59', 'turf', .38, { drop: 'sand' });
block('snow', 'Powder Snow', '#aacecf', 'turf', .34);
block('ice', 'Rime Ice', '#64aabb', 'rock', .58);
block('peat', 'Fern Peat', '#655349', 'earth', .4);
block('fern', 'Fern Mat', '#51976b', 'turf', .4, { drop: 'peat' });
block('shell', 'Shell Sand', '#cfad7b', 'earth', .38);
block('basalt', 'Basalt', '#75516a', 'rock', 1.3, { power: 2 });
block('geode', 'Geode Stone', '#546397', 'rock', 1.05, { power: 1 });
block('copper', 'Copper Ore', '#d88756', 'ore', .76);
block('iron', 'Iron Ore', '#9aacc0', 'ore', .94, { power: 1 });
block('silver', 'Argent Ore', '#8fe0d5', 'ore', 1.12, { power: 2 });
block('gold', 'Dawn Gold Ore', '#f0c166', 'ore', 1.26, { power: 2 });
block('crystal', 'Lumen Crystal', '#77ecdf', 'ore', 1.3, { power: 2, light: '#58dfeb' });
block('ember', 'Emberstone', '#ff7782', 'ore', 1.65, { power: 3, light: '#ff734a' });
block('astral', 'Aether Prism', '#bc9df7', 'ore', 1.6, { power: 3, light: '#b387ff' });
block('wood', 'Cedar Timber', '#97704c', 'trunk', .54);
block('cedar', 'Cedar Canopy', '#528e59', 'leaf', .24, { drop: 'leaf' });
block('goldleaf', 'Saffron Canopy', '#b99754', 'leaf', .24, { drop: 'leaf' });
block('snowleaf', 'White Needles', '#7baba5', 'leaf', .24, { drop: 'leaf' });
block('jungleleaf', 'Broadleaf Canopy', '#469d68', 'leaf', .25, { drop: 'leaf' });
block('reed', 'Wild Reeds', '#78ad67', 'sprig', .14, { drop: 'fiber' });
block('bloom', 'Sunbell', '#efcb80', 'flower', .14, { drop: 'flower' });
block('fungus', 'Lanterncap', '#b19aea', 'fungus', .18, { drop: 'mushroom', light: '#a387ed' });
block('bedrock', 'Worldroot', '#252737', 'rock', Infinity, { power: 99, drop: null });
block('glassstone', 'Quenched Glass', '#64587c', 'rock', 1.15, { power: 2 });
block('plank', 'Cedar Planks', '#b68358', 'plank');
block('darkplank', 'Sootwood Planks', '#725457', 'plank');
block('masonry', 'Slate Brick', '#718491', 'brick', .68);
block('sandbrick', 'Sandstone Brick', '#be9465', 'brick', .58);
block('rimebrick', 'Rime Brick', '#83bcbd', 'brick', .58);
block('emberbrick', 'Ember Brick', '#965b63', 'brick', .72);
block('roof', 'Clay Shingles', '#ba6d59', 'brick');
block('window', 'Glass Pane', '#90c4bf', 'window', .22, { solid: true });
block('platform', 'Cedar Platform', '#c49264', 'platform', .22, { platform: true });
block('rope', 'Climbing Rope', '#d3a862', 'rope', .16);
block('door', 'Cedar Door', '#a67652', 'gate', .24, { open: 'openDoor' });
block('openDoor', 'Open Cedar Door', '#a67652', 'gate', .24, { solid: false, close: 'door', drop: 'door' });
block('torch', 'Resin Torch', '#ffbd70', 'torch', .14, { light: '#ffc078' });
block('lamp', 'Lumen Lantern', '#97f2cd', 'lamp', .18, { light: '#9dfad5' });
block('chest', 'Supply Chest', '#c59052', 'chest', .26);
block('table', 'Cedar Table', '#be8e60', 'table', .24);
block('chair', 'Cedar Chair', '#be8e60', 'chair', .24);
block('bed', 'Trail Cot', '#b488a0', 'bed', .28);
block('bench', 'Field Workbench', '#bd8b53', 'bench', .25, { station: true });
block('furnace', 'Kiln', '#a58774', 'furnace', .36, { station: true, light: '#ff9d55' });
block('anvil', 'Smithing Block', '#95a8ba', 'anvil', .38, { station: true });
block('hearth', 'Cooking Hearth', '#bb9274', 'furnace', .34, { station: true, light: '#ffaa73' });
block('alchemy', 'Herbalist Table', '#a5ab7f', 'bench', .26, { station: true });
block('forge', 'Prism Lathe', '#a081c9', 'anvil', .48, { station: true, light: '#b685fa' });
block('starforge', 'Aether Crucible', '#b19067', 'furnace', .48, { station: true, light: '#ffc180' });
block('banner', 'Wayfarer Pennant', '#d9946a', 'banner', .22);
block('doorTop', 'Cedar Door', '#a67652', 'gate', .24, { open: 'openDoorTop', drop: 'door' });
block('openDoorTop', 'Open Cedar Door', '#a67652', 'gate', .24, { solid: false, close: 'doorTop', drop: 'door' });
block('spire', 'Lumen Cluster', '#7beda8', 'spire', .72, { power: 2, light: '#64e9c9', drop: 'crystal' });
block('ashbud', 'Cinder Bloom', '#f18e74', 'fungus', .24, { light: '#ff906a', drop: 'mushroom' });

export const WALLS = [null,
  { name: 'Earth Shadow', color: '#493731' }, { name: 'Cave Slate', color: '#343c4b' },
  { name: 'Crystal Veins', color: '#303958' }, { name: 'Volcanic Veins', color: '#3c293a' },
  { name: 'Cedar Wall', color: '#74543e', item: 'cedarwall' }, { name: 'Slate Wall', color: '#54616e', item: 'slatewall' },
  { name: 'Sandstone Wall', color: '#83694e', item: 'sandwall' }, { name: 'Rime Wall', color: '#4e747d', item: 'rimewall' },
  { name: 'Ember Wall', color: '#764b57', item: 'emberwall' },
];
