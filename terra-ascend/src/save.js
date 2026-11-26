import { BLOCKS, WALLS } from '../data/blocks.js';
import { ACHIEVEMENTS, BOSSES, ITEMS } from '../data/content.js';
import { DIFFICULTY } from './combat.js';
import { RESIDENTS } from './housing.js';
import { EQUIPMENT, MIN_SLOTS, MAX_SLOTS } from './inventory.js';
import { GENERATOR, SIZES } from './world.js';

export const SCHEMA = 1;
export const SAVE_FORMAT = 'terra-ascend-adventure';
const DB_NAME = 'terra-ascend-worlds';
const PREFERENCES = 'terra-ascend-preferences-v1';
const own = (obj, key) => Object.hasOwn(obj, key);
const object = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const real = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const string = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const id = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(value);
const timestamp = value => int(value, 0, 8640000000000000);

export const COLORS = ['#d4a05c', '#79bcb3', '#d38b94', '#ab9be8', '#a4bf74'];
export const BINDINGS = {
  left: ['KeyA', 'Move left'], right: ['KeyD', 'Move right'], jump: ['Space', 'Jump'],
  up: ['KeyW', 'Climb or swim up'], down: ['KeyS', 'Climb or drop down'],
  interact: ['KeyF', 'Interact'], inventory: ['KeyE', 'Inventory'], map: ['KeyM', 'World map'],
  survey: ['KeyH', 'Survey housing'], journal: ['KeyJ', 'Field journal'], smart: ['ShiftLeft', 'Run or smart cursor'],
};
export const PRESETS = {
  Low: { lighting: false, weather: false, glow: false, parallax: true },
  Medium: { lighting: true, weather: false, glow: false, parallax: true },
  High: { lighting: true, weather: true, glow: true, parallax: true },
  Ultra: { lighting: true, weather: true, glow: true, parallax: true },
};
export const DEFAULTS = {
  preset: 'High', ...PRESETS.High, shake: true, diagnostics: false, master: .65, music: .36, effects: .72, ambience: .48,
  cap: 60, zoom: 1, ui: 1, bindings: Object.fromEntries(Object.entries(BINDINGS).map(([key, [code]]) => [key, code])),
};
export function loadPreferences() {
  const result = { ...DEFAULTS, bindings: { ...DEFAULTS.bindings } };
  try {
    const data = JSON.parse(localStorage.getItem(PREFERENCES));
    if (!object(data)) return result;
    for (const key of ['lighting', 'weather', 'glow', 'parallax', 'shake', 'diagnostics']) if (typeof data[key] === 'boolean') result[key] = data[key];
    for (const key of ['master', 'music', 'effects', 'ambience']) if (real(data[key], 0, 1)) result[key] = data[key];
    if (own(PRESETS, data.preset)) result.preset = data.preset;
    if ([0, 60, 120, 144, 240].includes(data.cap)) result.cap = data.cap;
    if (real(data.zoom, .75, 1.65)) result.zoom = data.zoom;
    if (real(data.ui, .8, 1.25)) result.ui = data.ui;
    for (const key of Object.keys(BINDINGS)) {
      if (typeof data.bindings?.[key] === 'string' && /^[A-Za-z0-9]{1,25}$/.test(data.bindings[key])) result.bindings[key] = data.bindings[key];
    }
  } catch { /* A fresh profile can still play with browser storage disabled. */ }
  return result;
}
export function writePreferences(settings) { localStorage.setItem(PREFERENCES, JSON.stringify(settings)); }
export function newId() { return globalThis.crypto.randomUUID(); }

let openRequest;
function database() {
  if (!openRequest) openRequest = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      for (const name of ['worlds', 'characters']) request.result.createObjectStore(name, { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('World storage is blocked by another tab.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); openRequest = undefined; };
      resolve(db);
    };
  }).catch(error => { openRequest = undefined; throw error; });
  return openRequest;
}
async function transaction(name, write, run) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, write ? 'readwrite' : 'readonly');
    const request = run(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error('The storage transaction was interrupted.'));
  });
}
export function readAll(name) { return transaction(name, false, store => store.getAll()); }
export function readWorld(key) { return transaction('worlds', false, store => store.get(key)); }
export function writeRecord(name, record) { return transaction(name, true, store => store.put(record)); }
export async function saveWorld(record, expected) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('worlds', 'readwrite');
    const store = tx.objectStore('worlds'), current = store.get(record.id);
    let conflict;
    current.onsuccess = () => {
      if (current.result && current.result.updated !== expected) {
        conflict = new Error('This world was saved elsewhere. Export your current adventure before reopening it.');
        tx.abort();
        return;
      }
      record.updated = Math.max(record.updated, (expected || 0) + 1);
      store.put(record);
    };
    tx.oncomplete = () => resolve(record.updated);
    tx.onabort = () => reject(conflict || tx.error || new Error('The save transaction was interrupted.'));
  });
}

function validateCharacter(character) {
  return object(character) && id(character.id) && string(character.name, 1, 24) && int(character.color, 0, COLORS.length - 1);
}
export function createRecord({ name, seed, size, difficulty, character }) {
  return { id: newId(), schema: SCHEMA, generator: GENERATOR, name, seed, size, difficulty, character, created: Date.now(), updated: Date.now(), state: null };
}
function records(list, max, check) {
  return Array.isArray(list) && list.length <= max && list.every(check);
}
function pair(row, check) { return Array.isArray(row) && row.length === 2 && check(...row); }
function slots(list, min, max) {
  return records(list, max, item => item === null || object(item) && own(ITEMS, item.id) && int(item.count, 1, ITEMS[item.id].stack)) && list.length >= min;
}
function validState(data, width, height) {
  const cell = key => int(key, 0, width * height - 1);
  const pos = value => object(value) && real(value.x, 0, width - .001) && real(value.y, -70, height - .001);
  const packedCell = value => int(value, 0, 0xffffff) && (value & 255) < BLOCKS.length && ((value >> 8) & 255) < WALLS.length &&
    (((value >> 16) >= 0 && (value >> 16) <= 8) || ((value >> 16) >= 17 && (value >> 16) <= 24));
  return object(data) && pos(data.player) && real(data.player.health, 1, 100) && real(data.player.mana, 0, 150) &&
    pos(data.home) && int(data.selected, 0, 9) && real(data.time, 0, 1e10) && real(data.playtime, 0, 1e10) &&
    slots(data.slots, MIN_SLOTS, MAX_SLOTS) && data.slots.length % 10 === 0 &&
    object(data.equipment) && Object.entries(data.equipment).every(([key, item]) => EQUIPMENT.includes(key) && ITEMS[item]?.slot === key) &&
    records(data.edits, width * height, row => pair(row, (key, packed) => cell(key) && packedCell(packed))) &&
    records(data.revealed, width * height, cell) &&
    records(data.chests, width * height, row => pair(row, (key, list) => cell(key) && slots(list, 20, 20))) &&
    records(data.drops, 100000, drop => pos(drop) && own(ITEMS, drop.id) && int(drop.amount, 1, 999)) &&
    records(data.residents, RESIDENTS.length, row => pair(row, (key, resident) => cell(key) && pos(resident) && int(resident.role, 0, RESIDENTS.length - 1))) &&
    records(data.victories, Object.keys(BOSSES).length, key => own(BOSSES, key)) &&
    records(data.achievements, Object.keys(ACHIEVEMENTS).length, key => own(ACHIEVEMENTS, key)) &&
    (data.pendingSigil === '' || Object.values(BOSSES).some(boss => boss.sigil === data.pendingSigil));
}
export function migrate(record) {
  if (!object(record) || record.schema !== SCHEMA) throw new Error('This save uses an unsupported save version.');
  return record;
}
export function validateWorld(input) {
  const record = migrate(input);
  if (record.generator !== GENERATOR) throw new Error('This save uses an unsupported world generator.');
  if (!id(record.id) || !string(record.name, 1, 36) || !string(record.seed, 1, 64) || !own(SIZES, record.size) ||
      !own(DIFFICULTY, record.difficulty) || !timestamp(record.created) || !timestamp(record.updated) ||
      !validateCharacter(record.character) || !validState(record.state, ...SIZES[record.size])) throw new Error('The adventure data is incomplete or damaged.');
  return record;
}
export function encode(record) { return JSON.stringify({ format: SAVE_FORMAT, world: record }); }
export function decode(text) {
  const data = JSON.parse(text);
  if (data?.format !== SAVE_FORMAT) throw new Error('Choose a Terra Ascend adventure file.');
  return validateWorld(data.world);
}
