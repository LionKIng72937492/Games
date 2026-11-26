import { ITEMS, RECIPES, BOSSES } from '../data/content.js';
import { EQUIPMENT, count, craft, equip, move, sortPack, transfer, unequip } from './inventory.js';
import { $, button, el, field } from './dom.js';
import { iconURL } from './sprites.js';

const EQUIPMENT_LABELS = { armor: 'Armor', boots: 'Boots', charm: 'Lens', guard: 'Shield' };
const RARITIES = ['Common', 'Worked', 'Fine', 'Rare', 'Relic', 'Astral'];
const img = (item, atlas) => el('img', { src: iconURL(item, atlas), alt: '', draggable: 'false', class: 'item-img' });

function slotNode(slot, atlas, extra = {}, digit = '') {
  const item = ITEMS[slot?.id];
  const label = item ? item.name + (slot.count > 1 ? ' ×' + slot.count : '') : 'Empty slot';
  return el('button', { type: 'button', class: 'slot', 'aria-label': label, title: item ? item.name + ' · ' + item.description : label,
    'data-rarity': item?.rarity ?? 0, ...extra },
  item && img(item, atlas), digit && el('span', { class: 'digit' }, digit),
  slot?.count > 1 && el('span', { class: 'amount' }, String(slot.count)));
}
export function updateHotbar(sim, atlas, action) {
  $('hotbar').replaceChildren(...sim.player.slots.slice(0, 10).map((slot, index) => slotNode(slot, atlas, {
    class: 'slot' + (index === sim.selected ? ' active' : ''), 'aria-pressed': index === sim.selected ? 'true' : 'false',
    onclick: () => action(index),
  }, String((index + 1) % 10))));
  $('selected-name').textContent = sim.selectedItem?.name || 'Empty hand';
}

export class PackPanel {
  constructor(sim, atlas, status, sound, chest) {
    this.sim = sim;
    this.atlas = atlas;
    this.status = status;
    this.sound = sound;
    this.chest = chest;
    this.selected = null;
    this.grids = {
      pack: el('div', { class: 'slots', 'aria-label': 'Backpack' }),
      chest: el('div', { class: 'slots', 'aria-label': 'Storage chest' }),
    };
    this.equipment = el('div', { class: 'slots equipment' });
    this.itemDetail = el('div', { class: 'item-detail' }, 'Select an item for attributes and equipment comparison.');
    this.search = el('input', { type: 'search', placeholder: 'Find items…', 'aria-label': 'Find items', oninput: () => this.renderSlots() });
    this.root = el('div', { class: 'pack-layout' },
      el('section', {}, el('h3', {}, 'Backpack'),
        el('div', { class: 'pack-tools' }, this.search, button('Sort pack', () => { sortPack(sim.player.slots); this.selected = null; this.update(); })),
        this.grids.pack,
        el('p', { class: 'pack-help' }, chest ? 'Drag or click to move. Right-click splits, Shift-click transfers.' : 'Drag or click to move. Right-click splits, double-click equips.'),
        el('section', { class: 'pack-section' }, el('h3', {}, 'Equipment'), this.equipment), this.itemDetail),
      chest ? el('section', {}, el('h3', {}, 'Storage'), this.grids.chest,
        el('p', { class: 'pack-help' }, 'Take individual stacks or move everything that fits.'),
        el('div', { class: 'actions' }, button('Take all', () => {
          for (let i = 0; i < chest.length; i++) transfer(chest, i, sim.player.slots);
          this.selected = null;
          this.update();
        }))) : this.crafting());
    this.renderSlots();
    this.refreshRecipes();
  }
  slots(kind) { return kind === 'pack' ? this.sim.player.slots : this.chest; }
  update() {
    this.sim.changed();
    this.sound('ui');
    this.renderSlots();
    this.refreshRecipes();
  }
  showItem(slot) {
    const item = ITEMS[slot?.id];
    if (!item) return;
    const current = ITEMS[this.sim.player.equipment[item.slot]];
    const comparison = current && current.id !== item.id ? 'Equipped ' + current.name + ' · ' + current.description : '';
    this.itemDetail.replaceChildren(el('strong', {}, item.name),
      el('div', {}, RARITIES[item.rarity] + ' · ' + item.category + ' · ' + item.value + ' sunmark' + (item.value === 1 ? '' : 's')),
      el('div', {}, item.description), comparison && el('div', {}, comparison));
  }
  click(kind, index, event, split = false) {
    const slots = this.slots(kind);
    if (event.shiftKey && this.chest) {
      transfer(slots, index, this.slots(kind === 'pack' ? 'chest' : 'pack'));
      this.selected = null;
      this.update();
      return;
    }
    if (this.selected) {
      const { kind: from, index: i, split: half } = this.selected;
      if (from === kind && i === index) {
        const wasSplit = this.selected.split;
        this.selected = split && !wasSplit ? { kind, index, split: true } : null;
      } else {
        move(this.slots(from), i, slots, index, split || half);
        this.selected = null;
      }
      this.update();
    } else if (slots[index]) {
      this.selected = { kind, index, split };
      this.showItem(slots[index]);
      this.paintSelection();
    }
  }
  paintSelection() {
    for (const [kind, grid] of Object.entries(this.grids)) for (const slot of grid.children) {
      slot.classList.toggle('grabbed', this.selected?.kind === kind && Number(slot.dataset.index) === this.selected.index);
    }
  }
  renderSlots() {
    const atlas = this.atlas, term = this.search.value.trim().toLowerCase();
    for (const [kind, grid] of Object.entries(this.grids)) {
      if (!this.slots(kind)) continue;
      grid.replaceChildren(...this.slots(kind).map((slot, index) => {
        const filtered = term && slot && !ITEMS[slot.id].name.toLowerCase().includes(term);
        return slotNode(slot, atlas, {
          class: 'slot' + (filtered ? ' filtered' : ''), 'data-index': index, draggable: slot ? 'true' : 'false',
          onpointerenter: () => this.showItem(slot), onfocus: () => this.showItem(slot),
          onclick: event => this.click(kind, index, event),
          oncontextmenu: event => { event.preventDefault(); this.click(kind, index, event, true); },
          ondblclick: () => {
            if (kind === 'pack' && equip(this.slots(kind), index, this.sim.player.equipment)) {
              this.selected = null; this.update();
            }
          },
          ondragstart: event => {
            event.dataTransfer.setData('text/plain', kind + ':' + index);
            event.dataTransfer.effectAllowed = 'move';
            this.drag = { kind, index };
          },
          ondragend: () => { this.drag = null; },
          ondragover: event => { if (this.drag) event.preventDefault(); },
          ondrop: event => {
            event.preventDefault();
            if (!this.drag) return;
            move(this.slots(this.drag.kind), this.drag.index, this.slots(kind), index, event.shiftKey);
            this.drag = this.selected = null;
            this.update();
          },
        }, kind === 'pack' && index < 10 ? String((index + 1) % 10) : '');
      }));
    }
    this.paintSelection();
    this.equipment.replaceChildren(...EQUIPMENT.map(key => {
      const item = ITEMS[this.sim.player.equipment[key]];
      return el('button', { type: 'button', class: 'slot', title: item?.description || EQUIPMENT_LABELS[key],
        onpointerenter: () => this.showItem(item && { id: item.id }), onclick: () => {
          if (this.selected?.kind === 'pack' && ITEMS[this.sim.player.slots[this.selected.index]?.id]?.slot === key) {
            equip(this.sim.player.slots, this.selected.index, this.sim.player.equipment);
            this.selected = null; this.update(); return;
          }
          if (item && unequip(this.sim.player.slots, this.sim.player.equipment, key)) this.update();
          else if (item) this.status('Make room in the backpack first.');
        },
      }, item && img(item, atlas), EQUIPMENT_LABELS[key]);
    }));
  }
  crafting() {
    this.query = el('input', { type: 'search', placeholder: 'Find a recipe…', 'aria-label': 'Find a recipe', oninput: () => this.refreshRecipes() });
    this.readyOnly = el('input', { type: 'checkbox', onchange: () => this.refreshRecipes() });
    this.recipeList = el('div', { class: 'recipes', 'aria-label': 'Recipes' });
    this.detail = el('div', { class: 'recipe-detail' });
    this.quantity = el('input', { type: 'number', value: 1, min: 1, max: 99, 'aria-label': 'Craft amount', oninput: () => this.recipeDetail() });
    this.craftButton = button('Craft', () => {
      const sim = this.sim;
      if (craft(sim.player.slots, this.recipe, Number(this.quantity.value), sim.stations, sim.victories)) {
        sim.achievement('firstCraft'); this.status('Crafted ' + ITEMS[this.recipe.id].name + '.'); this.update();
      } else this.status('Check the ingredients, station, and pack space.');
    }, 'primary');
    return el('section', {}, el('h3', {}, 'Crafting'), this.query,
      el('label', { class: 'pack-help inline' }, this.readyOnly, 'Show craftable only'),
      this.recipeList, this.detail, el('div', { class: 'actions craft-actions' }, field('Batches', this.quantity), this.craftButton));
  }
  ready(recipe, quantity = 1) {
    const sim = this.sim;
    return (!recipe.station || sim.stations.has(recipe.station)) && (!recipe.boss || sim.victories.has(recipe.boss)) &&
      Object.entries(recipe.ingredients).every(([id, n]) => count(sim.player.slots, id) >= n * quantity);
  }
  refreshRecipes() {
    if (!this.recipeList) return;
    const query = this.query.value.toLowerCase().trim();
    const visible = RECIPES.filter(recipe => ITEMS[recipe.id].name.toLowerCase().includes(query) && (!this.readyOnly.checked || this.ready(recipe)));
    visible.sort((a, b) => Number(this.ready(b)) - Number(this.ready(a)));
    if (!visible.includes(this.recipe)) this.recipe = visible[0];
    const scroll = this.recipeList.scrollTop;
    this.recipeList.replaceChildren(...visible.map(recipe => {
      const item = ITEMS[recipe.id], recipeButton = el('button', {
        type: 'button', class: 'recipe' + (recipe === this.recipe ? ' active' : '') + (this.ready(recipe) ? '' : ' unavailable'),
        onclick: () => {
          this.recipe = recipe;
          this.recipeList.querySelector('.active')?.classList.remove('active');
          recipeButton.classList.add('active');
          this.recipeDetail();
        },
      }, img(item, this.atlas), item.name + (recipe.count > 1 ? ' ×' + recipe.count : ''),
      el('small', {}, recipe.station ? ITEMS[recipe.station].name : 'Hands'));
      return recipeButton;
    }));
    if (!visible.length) this.recipeList.append(el('p', { class: 'empty' }, 'No matching recipes.'));
    this.recipeList.scrollTop = scroll;
    this.recipeDetail();
  }
  recipeDetail() {
    const recipe = this.recipe, sim = this.sim, amount = Number(this.quantity.value);
    this.craftButton.disabled = !recipe || !Number.isInteger(amount) || amount < 1 || amount > 99 || !this.ready(recipe, amount);
    if (!recipe) { this.detail.replaceChildren(); return; }
    const n = Math.max(1, Math.min(99, amount || 1));
    this.detail.replaceChildren(el('p', {}, ITEMS[recipe.id].description),
      el('p', {}, ...Object.entries(recipe.ingredients).flatMap(([id, qty], index) => [
        index ? ' · ' : '', el('span', { class: count(sim.player.slots, id) < qty * n ? 'missing' : '' },
          ITEMS[id].name + ' ' + count(sim.player.slots, id) + '/' + qty * n),
      ])),
      recipe.station && !sim.stations.has(recipe.station) && el('p', { class: 'missing' }, 'Nearby ' + ITEMS[recipe.station].name + ' required.'),
      recipe.boss && !sim.victories.has(recipe.boss) && el('p', { class: 'missing' }, 'Defeat ' + BOSSES[recipe.boss].name + ' first.'));
  }
}
