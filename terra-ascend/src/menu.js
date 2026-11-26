import { ACHIEVEMENTS, BOSSES, ITEMS } from '../data/content.js';
import { $, button, el, field, keyLabel, select } from './dom.js';
import { RESIDENTS } from './housing.js';
import { CoverScene } from './landscape.js';
import { clamp, hash, random } from './math.js';
import { PackPanel } from './pack-ui.js';
import { renderMap } from './renderer.js';
import { BINDINGS, COLORS, createRecord, decode, DEFAULTS, newId, PRESETS, readAll, readWorld, validateWorld, writeRecord } from './save.js';
import { iconURL } from './sprites.js';

const INFO = {
  new: ['Adventure', 'New world'], worlds: ['Archive', 'Saved worlds'], characters: ['Adventure', 'Travelers'],
  settings: ['Preferences', 'Settings'], controls: ['Preferences', 'Controls'], achievements: ['Milestones', 'Achievements'],
  credits: ['Terra Ascend', 'Credits'], loading: ['World generation', 'Charting your world'],
  inventory: ['Pack & provisions', 'Inventory'], chest: ['Storage', 'Supply chest'], map: ['Explored terrain', 'World atlas'],
  journal: ['Exploration', 'Field journal'], pause: ['Adventure paused', 'Take a breath'], trade: ['Wayfarer settlement', 'Trading post'],
};
const ACTIONS = [
  ['Wheel or 1–0', 'Select a hotbar slot'], ['Left click', 'Mine, attack, or use a supply'],
  ['Right click', 'Place the selected item or interact'], ['Shift + right click', 'Remove a background wall'],
  ['S + Space', 'Drop through a platform'], ['Esc', 'Pause or close panel'],
];
const JOURNAL = [
  ['Supplies at Wayfarer Rest', 'Walk west to the lit wayhouse. Aim at its door and press Interact. The chest contains wood, fiber, and sunmarks.'],
  ['An opening in the eastern trail', 'Follow the torches east to find exposed copper, iron, and a descent into the Rootways. Bring rope and torches.'],
  ['Stock your camp', 'Place a Field Workbench and build a Kiln and Smithing Block. Turn two ore into one ingot. Copper tools mine iron, iron tools mine argent and lumen, and argent cuts Emberstone and Aether Prism.'],
  ['Make a room', 'Build a solid floor, walls and roof, with a two-tile door. Cover the interior in background walls. Add a chair, table or workbench, and a light. Use Survey Housing while standing inside to invite a resident.'],
  ['The Crown of Roots', 'Make a Grove Sigil at a workbench with timber, sap, and petals. Use it in a clearing. A win opens Prism Lathe recipes.'],
  ['The Coil of Lumen', 'Use a Coil Sigil from the Prism Lathe. Defeat the Coil to build an Aether Crucible and smelt Aether Alloy.'],
  ['The Bell of Cinders', 'Gather Emberstone from the deepest strata. Use a Cinder Sigil from the Aether Crucible. Its heart powers the Aether Knot.'],
];
const COATS = ['Amber', 'Juniper', 'Rose', 'Thistle', 'Fern'];
const sizeLabels = [['small', 'Small · 768 × 256'], ['medium', 'Medium · 1536 × 320'], ['large', 'Large · 2560 × 384']];
const difficulties = [['casual', 'Casual'], ['normal', 'Normal'], ['expert', 'Expert']];
const formatTime = duration => Math.floor(duration / 3600) > 0 ? Math.floor(duration / 3600) + 'h ' + Math.floor(duration / 60 % 60) + 'm' :
  Math.max(0, Math.floor(duration / 60)) + 'm ' + Math.floor(duration % 60) + 's';

export class Menu {
  constructor(app) {
    this.app = app;
    this.dialog = $('overlay');
    this.body = $('panel-body');
    this.message = $('panel-status');
    this.token = 0;
    this.profiles = new Map();
    this.cover = new CoverScene($('cover'));
    this.cover.draw(0);
    $('close-panel').addEventListener('click', () => this.close());
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
    this.dialog.addEventListener('close', () => { this.app.clearInput(); this.type = ''; this.rebind = ''; });
    document.addEventListener('click', event => {
      const target = event.target.closest('[data-open]');
      if (target) { this.app.audio.effect('ui'); void this.open(target.dataset.open); }
    });
  }
  status(text = '') {
    this.message.hidden = !text;
    this.message.textContent = text;
  }
  close() {
    if (this.type === 'loading') return;
    this.token++;
    this.type = ''; this.rebind = '';
    if (this.dialog.open) this.dialog.close();
    this.app.clearInput();
  }
  show(type, title = INFO[type][1]) {
    this.app.clearInput();
    this.type = type;
    this.rebind = '';
    this.token++;
    this.status();
    this.body.replaceChildren();
    this.dialog.className = ['inventory', 'chest', 'map'].includes(type) ? 'wide' : ['settings', 'worlds'].includes(type) ? 'medium' : '';
    $('panel-category').textContent = INFO[type][0];
    $('panel-title').textContent = title;
    $('close-panel').hidden = type === 'loading';
    if (!this.dialog.open) this.dialog.showModal();
    return this.token;
  }
  async open(type) {
    const token = this.show(type);
    try {
      const content = await this[type](token);
      if (token === this.token && content) this.body.replaceChildren(content);
    } catch (error) {
      if (token === this.token) this.status(error.message || 'Unable to open this panel.');
    }
  }
  async allProfiles() {
    try {
      for (const character of await readAll('characters')) this.profiles.set(character.id, character);
    } catch { /* The profile can still be exported through its adventure. */ }
    return [...this.profiles.values()];
  }
  profileEditor(action) {
    const name = el('input', { required: true, maxlength: 24, placeholder: 'Traveler name', autocomplete: 'off' });
    const color = select(COATS.map((label, i) => [i, label]), 0, { 'aria-label': 'Coat color' });
    const form = el('form', { class: 'form', onsubmit: async event => {
      event.preventDefault();
      if (!name.value.trim()) { this.status('Enter a traveler name.'); return; }
      const character = { id: newId(), name: name.value.trim(), color: Number(color.value) };
      this.profiles.set(character.id, character);
      let stored = true;
      try { await writeRecord('characters', character); } catch { stored = false; }
      await action(character);
      if (!stored) this.status('Browser storage is unavailable. Export the adventure to keep your traveler.');
    } },
    el('div', { class: 'form-row' }, field('Name', name), field('Coat color', color)),
    el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'primary' }, 'Create traveler')));
    return form;
  }
  async characters() {
    const profiles = await this.allProfiles();
    return el('div', { class: 'stack' },
      profiles.length ? el('div', { class: 'stack' }, ...profiles.map(character => {
        const dot = el('i', { class: 'color-dot' }); dot.style.background = COLORS[character.color];
        return el('div', { class: 'profile-row' }, el('span', {}, dot, character.name), button('Start world', () => {
          this.selectedProfile = character.id; void this.open('new');
        }));
      })) : el('p', { class: 'subtle' }, 'Create a traveler to use in new adventures. Each world keeps its own pack and equipment.'),
      this.profileEditor(async character => { this.selectedProfile = character.id; await this.open('characters'); }));
  }
  async new(token) {
    const profiles = await this.allProfiles();
    if (!profiles.length) {
      return el('div', { class: 'stack' }, el('p', { class: 'subtle' }, 'Create a traveler to begin your first adventure.'),
        this.profileEditor(async character => {
          if (token !== this.token) return;
          this.selectedProfile = character.id;
          await this.open('new');
        }));
    }
    const name = el('input', { required: true, maxlength: 36, value: 'Cedar Reach', autocomplete: 'off' });
    const seed = el('input', { maxlength: 64, placeholder: 'Blank generates a random seed', autocomplete: 'off' });
    const traveler = select(profiles.map(profile => [profile.id, profile.name]), this.selectedProfile || profiles[0].id);
    const size = select(sizeLabels, 'small');
    const difficulty = select(difficulties, 'normal');
    const seedNow = () => newId().slice(0, 8);
    return el('form', { class: 'form', onsubmit: event => {
      event.preventDefault();
      if (!name.value.trim()) { this.status('Enter a world name.'); return; }
      const character = this.profiles.get(traveler.value);
      if (!character) { this.status('Choose a traveler.'); return; }
      const record = createRecord({ name: name.value.trim(), seed: seed.value.trim() || seedNow(), size: size.value, difficulty: difficulty.value, character });
      void this.app.enter(record);
    } }, field('World name', name),
    el('div', { class: 'form-row' }, field('World seed', seed, 'seed'), button('Random seed', () => { seed.value = seedNow(); })),
    el('div', { class: 'form-row' }, field('World size', size), field('Difficulty', difficulty)),
    field('Traveler', traveler),
    el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'primary' }, 'Generate world'), button('Manage travelers', () => this.open('characters'))));
  }
  thumbnail(record) {
    const canvas = el('canvas', { width: 90, height: 50, 'aria-hidden': true });
    const ctx = canvas.getContext('2d');
    const seed = hash(record.seed);
    const color = record.state?.victories?.length || 0;
    ctx.drawImage(this.cover.back, 160 + Math.floor(random(seed, 5) * 180), 28, 390, 217, 0, 0, 90, 50);
    if (color) {
      ctx.fillStyle = '#f7cb82';
      for (let i = 0; i < color; i++) ctx.fillRect(6 + i * 6, 43, 3, 3);
    }
    return canvas;
  }
  async worlds(token) {
    let worlds = [];
    try { worlds = await readAll('worlds'); } catch { this.status('Browser storage is unavailable. You can import an adventure file.'); }
    const rows = worlds.sort((a, b) => b.updated - a.updated).map(record => {
      const victories = record.state?.victories?.length || 0;
      return el('article', { class: 'world-row' }, this.thumbnail(record),
        el('div', {}, el('strong', {}, record.name), el('small', {}, (record.character?.name || 'Traveler') + ' · ' + record.difficulty),
          el('small', {}, new Date(record.created).toLocaleDateString() + ' · ' + formatTime(record.state?.playtime || 0) + ' · ' + victories + '/3 bosses')),
        el('div', { class: 'actions' }, button('Play', async () => {
          try { const latest = validateWorld(await readWorld(record.id)); await this.app.enter(latest); }
          catch (error) { this.status(error.message); }
        }, 'primary'), button('Export', () => this.app.download(record))));
    });
    let importing = false;
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Import adventure file', onchange: async () => {
      const source = file.files[0];
      if (!source || importing) return;
      importing = true;
      try {
        if (source.size > 64 * 1024 * 1024) throw new Error('Adventure files must be smaller than 64 MB.');
        const record = decode(await source.text());
        if (token !== this.token) return;
        record.id = newId();
        record.updated = Date.now();
        const character = { ...record.character, id: newId() };
        record.character = character;
        this.profiles.set(character.id, character);
        try {
          await writeRecord('characters', character);
          await writeRecord('worlds', record);
          await this.open('worlds');
          this.status('Imported ' + record.name + ' as a new adventure.');
        } catch {
          await this.app.enter(record);
          this.app.note('Browser storage is unavailable. Export again before leaving.');
        }
      } catch (error) { this.status(error.message || 'This adventure could not be imported.'); }
      finally { importing = false; file.value = ''; }
    } });
    return el('div', { class: 'stack' },
      rows.length ? el('div', { class: 'world-list' }, ...rows) : el('p', { class: 'empty' }, 'Your adventures will appear here after the first save.'),
      el('div', { class: 'actions' }, button('New adventure', () => this.open('new'), 'primary'), button('Import adventure', () => file.click()), file),
      el('p', { class: 'subtle' }, 'Export a backup to move a world between browsers or keep it if you clear browser data.'));
  }
  loadingBar() {
    this.show('loading');
    const label = el('p', { class: 'subtle' }, 'Starting generation');
    const bar = el('progress', { class: 'progress', value: 0, max: 1, 'aria-label': 'World generation progress' });
    this.body.append(label, bar);
    return progress => {
      label.textContent = progress.label + ' · ' + Math.round(progress.value * 100) + '%';
      bar.value = progress.value;
    };
  }
  changes(key, value) {
    this.app.settings[key] = value;
    this.app.applySettings();
  }
  settings() {
    const settings = this.app.settings;
    const volume = ['master', 'music', 'effects', 'ambience'].map(key => field(key[0].toUpperCase() + key.slice(1),
      el('input', { type: 'range', min: 0, max: 1, step: .05, value: settings[key], oninput: e => this.changes(key, Number(e.target.value)) })));
    const presets = select(Object.keys(PRESETS).map(key => [key, key]), settings.preset, { onchange: e => {
      settings.preset = e.target.value; Object.assign(settings, PRESETS[settings.preset]); this.app.applySettings(); void this.open('settings');
    } });
    const cap = select([[60, '60 FPS'], [120, '120 FPS'], [144, '144 FPS'], [240, '240 FPS'], [0, 'Display refresh']], settings.cap,
      { onchange: e => this.changes('cap', Number(e.target.value)) });
    const slider = (key, min, max) => el('input', { type: 'range', min, max, step: '.05', value: settings[key], oninput: e => this.changes(key, Number(e.target.value)) });
    const checks = Object.entries({ lighting: 'Dynamic lighting', glow: 'Light bloom', weather: 'Weather and particles', parallax: 'Parallax scenery', shake: 'Camera shake', diagnostics: 'Performance diagnostics' })
      .map(([key, label]) => el('label', {}, el('input', { type: 'checkbox', checked: settings[key], onchange: e => this.changes(key, e.target.checked) }), label));
    return el('div', {},
      el('div', { class: 'settings' }, el('section', {}, el('h3', {}, 'Graphics'), field('Preset', presets), field('Frame rate limit', cap),
        field('Camera zoom', slider('zoom', .75, 1.65)), field('HUD scale', slider('ui', .8, 1.25))),
      el('section', {}, el('h3', {}, 'Audio'), ...volume)),
      el('div', { class: 'checks' }, ...checks),
      el('div', { class: 'actions' }, button('Toggle fullscreen', () => this.app.fullscreen()), button('Edit controls', () => this.open('controls')),
        button('Reset settings', () => {
          Object.assign(settings, DEFAULTS, { bindings: { ...DEFAULTS.bindings } }); this.app.applySettings(); void this.open('settings');
        })));
  }
  controls() {
    const labels = this.app.settings.bindings;
    const defaultAware = [
      [ACTIONS[0][0], ACTIONS[0][1]], [ACTIONS[1][0], ACTIONS[1][1]], [ACTIONS[2][0], ACTIONS[2][1]],
      [keyLabel(labels.smart) + ' + right click', ACTIONS[3][1]], [keyLabel(labels.down) + ' + ' + keyLabel(labels.jump), ACTIONS[4][1]], ACTIONS[5],
    ];
    return el('dl', { class: 'controls-list' }, ...Object.entries(BINDINGS).flatMap(([key, [, action]]) => [
      el('dt', {}, action), el('dd', {}, button(keyLabel(labels[key]), () => {
        this.rebind = key; this.status('Press a key for ' + action.toLowerCase() + '. Esc cancels.');
      }, 'utility', { 'aria-label': 'Rebind ' + action })),
    ]), ...defaultAware.flatMap(([key, label]) => [el('dt', {}, label), el('dd', {}, el('kbd', {}, key))]));
  }
  rebindKey(code) {
    const action = this.rebind;
    this.rebind = '';
    if (code === 'Escape') { this.status(); return; }
    if (/^Digit\d$/.test(code) || ['Tab', 'Enter', 'F5', 'F11'].includes(code)) {
      this.status('This key is reserved. Choose another key.'); return;
    }
    const binds = this.app.settings.bindings;
    for (const key of Object.keys(binds)) if (key !== action && binds[key] === code) binds[key] = binds[action];
    binds[action] = code;
    this.app.applySettings();
    void this.open('controls');
  }
  async achievements() {
    const sim = this.app.sim;
    const completed = new Set(sim?.achievements);
    if (!sim) try {
      for (const record of await readAll('worlds')) for (const id of record.state?.achievements || []) completed.add(id);
    } catch { /* The achievement descriptions still remain available. */ }
    return el('div', {},
      el('p', { class: 'subtle' }, completed.size + ' of ' + Object.keys(ACHIEVEMENTS).length + ' earned' + (sim ? ' in this world.' : ' across saved worlds.')),
      ...Object.entries(ACHIEVEMENTS).map(([id, [name, description]]) => el('div', { class: 'achievement' + (completed.has(id) ? ' done' : '') },
        el('i', { 'aria-hidden': true }), el('div', {}, el('strong', {}, name), el('small', {}, description)))));
  }
  credits() {
    return el('div', { class: 'stack' }, el('p', {}, 'Terra Ascend is an original browser sandbox built for My Game Hub.'),
      el('p', { class: 'subtle' }, 'Pixel art, item icons, creatures, landscapes, music, and effects are drawn or synthesized by the game. It uses Canvas 2D, Web Audio, and IndexedDB.'),
      el('a', { class: 'utility', href: '../index.html' }, 'Return to Game Hub'));
  }
  inventory() {
    return new PackPanel(this.app.sim, this.app.renderer.atlas, text => this.status(text), (...args) => this.app.audio.effect(...args)).root;
  }
  chest(slots, title) {
    this.show('chest', title || INFO.chest[1]);
    this.body.append(new PackPanel(this.app.sim, this.app.renderer.atlas, text => this.status(text), (...args) => this.app.audio.effect(...args), slots).root);
  }
  pause() {
    return el('div', { class: 'stack' }, el('p', { class: 'subtle' }, this.app.sim.record.name + ' · ' + this.app.sim.record.character.name),
      el('div', { class: 'actions' }, button('Resume', () => this.close(), 'primary'), button('Save world', () => this.app.save(true)),
        button('Export adventure', () => this.app.download(this.app.sim.snapshot()))),
      el('div', { class: 'actions' }, button('Settings', () => this.open('settings')), button('Controls', () => this.open('controls')),
        button('Achievements', () => this.open('achievements')), button('Save & return to title', () => this.app.leave())));
  }
  map() {
    const sim = this.app.sim, canvas = el('canvas', { id: 'atlas-map', width: 900, height: 440, 'aria-label': 'Map of discovered areas' });
    let x = sim.player.x, y = sim.player.y, zoom = 5, drag;
    const draw = () => renderMap(canvas, sim, x, y, zoom, true);
    const scale = factor => { zoom = clamp(zoom * factor, .65, 12); draw(); };
    canvas.addEventListener('wheel', event => { event.preventDefault(); scale(event.deltaY < 0 ? 1.18 : 1 / 1.18); }, { passive: false });
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const factor = canvas.width / canvas.clientWidth / zoom;
      x = clamp(x + (drag[0] - e.clientX) * factor, 0, sim.world.width);
      y = clamp(y + (drag[1] - e.clientY) * factor, 0, sim.world.height);
      drag = [e.clientX, e.clientY]; draw();
    });
    canvas.addEventListener('lostpointercapture', () => { drag = null; });
    draw();
    return el('div', { class: 'map-shell' }, canvas, el('div', { class: 'actions' },
      button('Zoom in', () => scale(1.2)), button('Zoom out', () => scale(1 / 1.2)),
      button('Center on traveler', () => { x = sim.player.x; y = sim.player.y; draw(); })),
    el('p', { class: 'subtle' }, 'Drag to explore the map. You can also scroll to zoom.'));
  }
  journal() {
    const sim = this.app.sim;
    const instructions = JOURNAL.map(([title, value]) => el('article', { class: 'journal-entry' },
      el('strong', {}, title), el('p', {}, value.replace('press Interact', 'press ' + keyLabel(this.app.settings.bindings.interact)))));
    return el('div', {},
      el('p', { class: 'subtle' }, 'Seed ' + sim.record.seed + ' · ' + sim.victories.size + ' / ' + Object.keys(BOSSES).length + ' guardians defeated'),
      ...instructions, el('div', { class: 'actions' }, button('Achievements', () => this.open('achievements'))));
  }
  trade(resident) {
    const sim = this.app.sim, npc = RESIDENTS[resident.role];
    this.show('trade', npc.name + ' · ' + npc.role);
    const forSale = () => sim.player.slots.flatMap((slot, index) => slot && slot.id !== 'coin' ? [[index, ITEMS[slot.id].name + ' ×' + slot.count]] : []);
    const sell = select(forSale(), forSale()[0]?.[0] ?? '');
    sell.setAttribute('aria-label', 'Item to sell');
    this.body.append(el('div', { class: 'stack' }, el('p', { class: 'subtle' }, npc.line),
      ...npc.stock.map(([id, qty, price]) => el('div', { class: 'trade-row' },
        el('img', { class: 'item-img', src: iconURL(ITEMS[id], this.app.renderer.atlas), alt: '' }), ITEMS[id].name + ' ×' + qty,
        button('Buy · ' + price + ' sunmarks', () => this.status(sim.buy(id, qty, price) || 'Added to your pack.')))),
      el('div', { class: 'form-row' }, field('Sell from your pack', sell), button('Sell one', () => {
        const index = sell.value === '' ? -1 : Number(sell.value);
        this.status(sim.sell(index));
        sell.replaceChildren(...forSale().map(([index, label]) => el('option', { value: index }, label)));
      }))));
  }
}
