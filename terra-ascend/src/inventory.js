import { ITEMS, STARTER } from '../data/content.js';

export const MIN_SLOTS = 40;
export const MAX_SLOTS = 70;
export const EQUIPMENT = ['armor', 'boots', 'charm', 'guard'];
export const emptySlots = (length = MIN_SLOTS) => Array(length).fill(null);

export function starterSlots() {
  const slots = emptySlots();
  STARTER.forEach(([id, count], i) => { slots[i] = { id, count }; });
  return slots;
}
export function count(slots, id) {
  return slots.reduce((sum, slot) => sum + (slot?.id === id ? slot.count : 0), 0);
}
export function add(slots, id, quantity) {
  if (!ITEMS[id] || !Number.isSafeInteger(quantity) || quantity < 0) return quantity;
  const maximum = ITEMS[id].stack;
  for (let pass = 0; pass < 2 && quantity; pass++) {
    for (let i = 0; i < slots.length && quantity; i++) {
      const slot = slots[i];
      if (pass === 0 ? slot?.id !== id : slot !== null) continue;
      const have = slot?.count || 0, moved = Math.min(maximum - have, quantity);
      if (moved) slots[i] = { id, count: have + moved };
      quantity -= moved;
    }
  }
  return quantity;
}
export function removeAt(slots, index, quantity = 1) {
  const slot = slots[index];
  if (!slot || !Number.isSafeInteger(quantity) || quantity < 1 || slot.count < quantity) return false;
  slots[index] = slot.count === quantity ? null : { id: slot.id, count: slot.count - quantity };
  return true;
}
function remove(slots, id, quantity) {
  for (let i = 0; i < slots.length && quantity; i++) {
    if (slots[i]?.id !== id) continue;
    const moved = Math.min(slots[i].count, quantity);
    removeAt(slots, i, moved);
    quantity -= moved;
  }
}
export function craft(slots, recipe, quantity, stations, victories) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) return false;
  if (recipe.station && !stations.has(recipe.station) || recipe.boss && !victories.has(recipe.boss)) return false;
  const requirements = Object.entries(recipe.ingredients);
  if (requirements.some(([id, cost]) => count(slots, id) < cost * quantity)) return false;
  const next = slots.slice();
  for (const [id, cost] of requirements) remove(next, id, cost * quantity);
  if (add(next, recipe.id, recipe.count * quantity)) return false;
  slots.splice(0, slots.length, ...next);
  return true;
}
export function move(source, from, dest, to, split = false) {
  if (!Number.isInteger(from) || from < 0 || from >= source.length ||
      !Number.isInteger(to) || to < 0 || to >= dest.length || source === dest && from === to) return false;
  const hand = source[from], target = dest[to];
  if (!hand) return false;
  const quantity = split ? Math.ceil(hand.count / 2) : hand.count;
  if (!target || target.id === hand.id) {
    const moved = Math.min(quantity, ITEMS[hand.id].stack - (target?.count || 0));
    if (!moved) return false;
    dest[to] = { id: hand.id, count: (target?.count || 0) + moved };
    return removeAt(source, from, moved);
  }
  if (split) return false;
  source[from] = target;
  dest[to] = hand;
  return true;
}
export function transfer(source, from, dest) {
  const slot = source[from];
  if (!slot || source === dest) return false;
  const remaining = add(dest, slot.id, slot.count);
  return removeAt(source, from, slot.count - remaining);
}
export function sortPack(slots) {
  const rest = slots.slice(10).filter(Boolean).sort((a, b) => ITEMS[a.id].category.localeCompare(ITEMS[b.id].category) ||
    ITEMS[b.id].rarity - ITEMS[a.id].rarity || ITEMS[a.id].name.localeCompare(ITEMS[b.id].name));
  const sorted = emptySlots(slots.length - 10);
  for (const slot of rest) add(sorted, slot.id, slot.count);
  slots.splice(10, sorted.length, ...sorted);
}
export function equip(slots, index, equipment) {
  const slot = slots[index], key = ITEMS[slot?.id]?.slot;
  if (!key) return false;
  slots[index] = equipment[key] ? { id: equipment[key], count: 1 } : null;
  equipment[key] = slot.id;
  return true;
}
export function unequip(slots, equipment, key) {
  if (!equipment[key] || add(slots, equipment[key], 1)) return false;
  delete equipment[key];
  return true;
}
