import { B, BLOCKS } from '../data/blocks.js';
import { AudioEngine } from './audio.js';
import { $, el, keyLabel } from './dom.js';
import { RESIDENTS } from './housing.js';
import { Menu } from './menu.js';
import { updateHotbar } from './pack-ui.js';
import { regionName, renderMap, Renderer } from './renderer.js';
import { encode, loadPreferences, saveWorld, writePreferences } from './save.js';
import { DAY_LENGTH, Simulation } from './simulation.js';
import { generate } from './world.js';

const STEP = 1 / 60;
const AUTOSAVE = 24;

class Adventure {
  constructor() {
    this.settings = loadPreferences();
    this.audio = new AudioEngine(this.settings);
    this.canvas = $('game');
    this.renderer = new Renderer(this.canvas, this.settings);
    this.menu = new Menu(this);
    this.held = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, active: false, primary: false, secondary: false };
    this.saveQueue = Promise.resolve();
    this.previousFrame = 0;
    this.lastDraw = 0;
    this.drawBudget = 0;
    this.accumulator = 0;
    this.avgMs = 16.7;
    this.lastHud = -Infinity;
    this.hotbarVersion = -1;
    this.wireInput();
    this.applySettings(false);
    requestAnimationFrame(time => this.frame(time));
  }
  wireInput() {
    const pointer = event => Object.assign(this.mouse, { x: event.clientX, y: event.clientY, active: true });
    this.canvas.addEventListener('pointermove', pointer);
    this.canvas.addEventListener('pointerleave', () => { this.mouse.active = false; });
    this.canvas.addEventListener('pointerdown', event => {
      if (!this.sim || this.menu.dialog.open || event.button > 2 || event.button === 1) return;
      pointer(event);
      const action = event.button === 0 ? 'primary' : 'secondary';
      this.mouse[action] = true;
      this.pressed.add(action);
      event.preventDefault();
    });
    window.addEventListener('pointerup', event => {
      if (event.button === 0) this.mouse.primary = false;
      if (event.button === 2) this.mouse.secondary = false;
    });
    window.addEventListener('pointercancel', () => this.clearInput());
    this.canvas.addEventListener('contextmenu', event => event.preventDefault());
    $('play-screen').addEventListener('wheel', event => {
      if (!this.sim || this.menu.dialog.open || event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      this.select(this.sim.selected + Math.sign(event.deltaY));
    }, { passive: false });
    document.addEventListener('keydown', event => this.keydown(event));
    document.addEventListener('keyup', event => this.held.delete(event.code));
    document.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    window.addEventListener('blur', () => this.clearInput());
    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { this.clearInput(); if (this.sim) void this.save(false); }
    });
    window.addEventListener('pagehide', () => { if (this.sim) void this.save(false); });
    $('minimap-button').addEventListener('click', () => this.menu.open('map'));
  }
  keydown(event) {
    const { code } = event, { bindings } = this.settings;
    this.audio.unlock();
    if (this.menu.rebind) { event.preventDefault(); this.menu.rebindKey(code); return; }
    if (code === 'Escape' && (this.menu.dialog.open || this.sim)) {
      event.preventDefault();
      if (!event.repeat) this.menu.dialog.open ? this.menu.close() : void this.menu.open('pause');
      return;
    }
    if (!this.sim || event.metaKey || event.ctrlKey || event.altKey) return;
    const editing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
    if (editing) return;
    const panel = ['inventory', 'map', 'journal'].find(key => bindings[key] === code);
    if (panel && !event.repeat) {
      if (this.menu.dialog.open && (this.menu.type === panel || this.menu.type === 'chest' && panel === 'inventory')) this.menu.close();
      else if (!this.menu.dialog.open) void this.menu.open(panel);
      event.preventDefault();
      return;
    }
    if (this.menu.dialog.open) return;
    if (/^Digit\d$/.test(code) && !event.repeat) this.select((Number(code.at(-1)) + 9) % 10);
    if (Object.values(bindings).includes(code) || code === 'ShiftRight' && bindings.smart === 'ShiftLeft') {
      event.preventDefault();
      if (!this.held.has(code)) this.pressed.add(code);
      this.held.add(code);
    }
  }
  clearInput() {
    this.held.clear();
    this.pressed.clear();
    this.mouse.primary = this.mouse.secondary = false;
  }
  input() {
    const keys = this.settings.bindings, held = key => this.held.has(keys[key]), pressed = key => this.pressed.has(keys[key]);
    const smart = held('smart') || keys.smart === 'ShiftLeft' && this.held.has('ShiftRight');
    return {
      left: held('left'), right: held('right'), up: held('up'), down: held('down'), run: smart, smart,
      jump: held('jump'), jumpPressed: pressed('jump'), interact: pressed('interact'), survey: pressed('survey'),
      primary: this.mouse.primary || this.pressed.has('primary'), secondary: this.mouse.secondary || this.pressed.has('secondary'),
      primaryPressed: this.pressed.has('primary'), secondaryPressed: this.pressed.has('secondary'), aimActive: this.mouse.active,
    };
  }
  applySettings(persist = true) {
    const { settings } = this;
    document.documentElement.style.setProperty('--ui', settings.ui);
    $('diagnostics').hidden = !settings.diagnostics;
    $('map-key').textContent = keyLabel(settings.bindings.map);
    $('journal-key').textContent = keyLabel(settings.bindings.journal);
    $('hud-shortcuts').replaceChildren(...[
      [keyLabel(settings.bindings.left) + ' / ' + keyLabel(settings.bindings.right), ' Move'],
      [keyLabel(settings.bindings.jump), ' Jump'], [keyLabel(settings.bindings.inventory), ' Inventory'],
      [keyLabel(settings.bindings.interact), ' Interact'],
    ].flatMap(([key, label], i) => [i ? '　' : '', el('kbd', {}, key), label]));
    this.audio.update();
    this.renderer.resize();
    if (persist) try { writePreferences(settings); } catch { this.menu.status('Settings changed for this session. Browser storage is unavailable.'); }
  }
  async enter(record) {
    if (this.entering || this.sim) return;
    this.entering = true;
    $('menu-status').textContent = '';
    const progress = this.menu.loadingBar(), started = performance.now();
    try {
      const generator = generate(record.seed, record.size);
      let result = generator.next();
      while (!result.done) {
        progress(result.value);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const frame = performance.now();
        do { result = generator.next(); } while (!result.done && result.value.value < 1 && performance.now() - frame < 8);
      }
      this.generationMs = performance.now() - started;
      const world = result.value;
      const events = {
        note: text => this.note(text), sound: (...args) => this.audio.effect(...args),
        pickup: (name, amount) => this.note('+' + amount + ' ' + name, true),
        inventory: () => void this.menu.open('inventory'),
        chest: (slots, title) => this.menu.chest(slots, title),
        trade: resident => this.menu.trade(resident),
      };
      const sim = new Simulation(world, record, events);
      sim.savedAt = record.state ? record.updated : undefined;
      this.sim = sim;
      this.autosaveAt = sim.playtime + AUTOSAVE;
      this.menu.type = 'ready';
      this.menu.close();
      $('title-screen').hidden = true;
      $('play-screen').hidden = false;
      $('notices').replaceChildren();
      this.renderer.resize();
      this.renderer.reset(world);
      this.lastHud = -Infinity;
      this.hotbarVersion = -1;
      this.accumulator = 0;
      this.mouse.active = false;
      this.backupFor = '';
      if (!record.state) {
        this.note('Follow the torches east, or open the field journal for your first steps.');
        void this.save(false);
      }
    } catch (error) {
      this.sim = null;
      this.menu.type = 'error';
      this.menu.close();
      $('play-screen').hidden = true; $('title-screen').hidden = false;
      $('menu-status').textContent = error.message || 'The world could not be created.';
    } finally { this.entering = false; }
  }
  save(announce = false) {
    if (!this.sim) return Promise.resolve(false);
    const owner = this.sim, data = owner.snapshot();
    const pending = this.saveQueue.then(async () => { owner.savedAt = await saveWorld(data, owner.savedAt); });
    this.saveQueue = pending.catch(() => {});
    return pending.then(() => {
      if (announce && this.sim === owner) this.menu.status('World saved.');
      return true;
    }, error => {
      const message = error.message?.includes('saved elsewhere') ? error.message : 'World storage failed. Export a backup to keep your progress.';
      if (this.sim === owner && !this.saveError) {
        this.saveError = true;
        this.note(message);
      }
      if (announce && this.sim === owner) this.menu.status(message);
      return false;
    });
  }
  async leave() {
    const owner = this.sim;
    const success = await this.save(true);
    if (this.sim !== owner || !success && this.backupFor !== owner.record.id) return;
    this.sim = null;
    this.saveError = false;
    this.renderer.cache.clear();
    this.renderer.world = null;
    this.menu.close();
    $('play-screen').hidden = true;
    $('title-screen').hidden = false;
    $('menu-status').textContent = success ? 'Your adventure was saved.' : 'Your adventure was exported.';
  }
  download(record) {
    const blob = new Blob([encode(record)], { type: 'application/json' });
    const address = URL.createObjectURL(blob);
    const title = record.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'world';
    const anchor = el('a', { download: 'terra-' + title + '.json', href: address });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
    this.backupFor = record.id;
    this.menu.status('Adventure backup prepared.');
  }
  fullscreen() {
    const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    if (!action) { this.menu.status('Fullscreen is unavailable in this browser.'); return; }
    void action.then(() => {
      this.renderer.resize();
      this.menu.status(document.fullscreenElement ? 'Fullscreen is active.' : 'Windowed mode is active.');
    }, () => this.menu.status('Fullscreen is unavailable in this browser window.'));
  }
  select(index) {
    this.sim.select(index);
    this.audio.effect('ui', .85);
  }
  note(text, pickup = false) {
    const notices = $('notices'), node = el('div', { class: 'notice' + (pickup ? ' pickup' : '') }, text);
    notices.append(node);
    while (notices.children.length > 4) notices.firstElementChild.remove();
    setTimeout(() => node.remove(), pickup ? 1950 : 5000);
  }
  aim() {
    const p = this.sim.player;
    return this.mouse.active ? this.renderer.viewAim(this.mouse.x, this.mouse.y) : { x: p.x + p.face * 2, y: p.y - .9 };
  }
  frame(now) {
    requestAnimationFrame(time => this.frame(time));
    const elapsed = this.previousFrame ? Math.min(.1, (now - this.previousFrame) / 1000) : STEP;
    this.previousFrame = now;
    const sim = this.sim, paused = this.menu.dialog.open;
    this.audio.tick(sim, paused);
    if (!sim) { this.menu.cover.draw(now / 1000); return; }
    this.accumulator = paused ? 0 : this.accumulator + elapsed;
    while (this.accumulator >= STEP && !this.menu.dialog.open) {
      sim.step(STEP, this.input(), this.aim());
      this.pressed.clear();
      this.accumulator -= STEP;
    }
    if (sim.playtime >= this.autosaveAt) {
      this.autosaveAt = sim.playtime + AUTOSAVE;
      void this.save(false);
    }
    this.drawBudget += elapsed * 1000;
    const target = this.settings.cap ? 1000 / this.settings.cap : 0;
    if (this.drawBudget + .65 < target) return;
    this.drawBudget = target ? Math.max(0, Math.min(target, this.drawBudget - target)) : 0;
    const since = this.lastDraw ? Math.min(.1, (now - this.lastDraw) / 1000) : STEP;
    this.lastDraw = now;
    this.avgMs += (since * 1000 - this.avgMs) * .15;
    this.renderer.render(sim, paused ? 1 : Math.min(this.accumulator / STEP, 1), since, this.aim(), this.input());
    if (this.hotbarVersion !== sim.inventoryVersion) {
      updateHotbar(sim, this.renderer.atlas, index => this.select(index));
      this.hotbarVersion = sim.inventoryVersion;
    }
    if (now - this.lastHud > 110) {
      this.hud();
      this.lastHud = now;
    }
  }
  hud() {
    const sim = this.sim, p = sim.player, w = sim.world;
    $('region').textContent = regionName(w, p.x, p.y - .7);
    const day = Math.floor(sim.time / DAY_LENGTH) + 1, clock = sim.time / DAY_LENGTH % 1;
    const daylight = clock < .22 || clock > .75 ? 'Night' : clock < .30 ? 'Dawn' : clock < .43 ? 'Morning' :
      clock < .63 ? 'Daylight' : clock < .69 ? 'Sunset' : 'Twilight';
    $('clock').textContent = 'Day ' + day + ' · ' + daylight + (p.condition ? ' · ' + p.condition.name : '');
    $('health-number').textContent = Math.ceil(p.health) + ' / 100';
    $('mana-number').textContent = Math.ceil(p.mana) + ' / ' + sim.maxMana;
    $('health-fill').style.width = p.health + '%';
    $('mana-fill').style.width = p.mana / sim.maxMana * 100 + '%';
    renderMap($('minimap'), sim, p.x, p.y - 1, 3);
    const context = sim.context(this.mouse.active ? this.aim() : null), resident = !context?.pointed && sim.residentNear(p.x, p.y), line = $('context');
    const tile = context && BLOCKS[w.get(context.x, context.y)];
    line.hidden = !(tile || resident);
    if (!line.hidden) {
      const text = resident ? 'Talk to ' + RESIDENTS[resident.role].name :
        tile.kind === 'gate' ? (tile.close ? 'Close' : 'Open') + ' door' :
        tile.id === B.bed ? 'Set camp' : tile.id === B.chest ? 'Open chest' : 'Use ' + tile.name;
      line.replaceChildren(el('kbd', {}, keyLabel(this.settings.bindings.interact)), ' ', text);
    }
    const boss = sim.enemies.find(enemy => enemy.boss);
    $('boss-hud').hidden = !boss;
    if (boss) {
      $('boss-name').textContent = boss.def.name;
      $('boss-move').textContent = boss.signal ? boss.def.moves[boss.alternator % 2] : boss.phase ? 'Enraged' : 'Guardian';
      $('boss-fill').style.width = Math.max(0, boss.hp / boss.max * 100) + '%';
    }
    if (this.settings.diagnostics) {
      $('diagnostics').textContent = (1000 / this.avgMs).toFixed(0) + ' FPS · ' + this.avgMs.toFixed(1) + ' ms/frame\n' +
        sim.enemies.length + ' creatures · ' + this.renderer.visibleChunks + ' chunks\n' +
        'Lighting ' + this.renderer.lighting.ms.toFixed(2) + ' ms · Generation ' + this.generationMs.toFixed(0) + ' ms';
    }
  }
}

new Adventure();
