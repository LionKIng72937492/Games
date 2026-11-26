export const $ = id => document.getElementById(id);

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}
export function button(label, action, style = 'utility', extra = {}) {
  return el('button', { type: 'button', class: style, onclick: action, ...extra }, label);
}
export function field(label, control, css = '') {
  return el('label', { class: 'field ' + css }, el('span', {}, label), control);
}
export function select(options, value, extra = {}) {
  const control = el('select', extra, ...options.map(([key, label]) => el('option', { value: key }, label)));
  control.value = value;
  return control;
}
export function keyLabel(code) {
  return ({ Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl' })[code] ||
    code.replace(/^(Key|Digit)/, '').replace(/^Arrow/, '') || '—';
}
