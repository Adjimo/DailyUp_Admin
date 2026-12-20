// Heure saisie AU CLAVIER partout dans l'app (à la place du sélecteur natif AM/PM) :
// « 8 » → 08:00, « 830 » → 08:30, « 1730 » → 17:30, « 8h30 » → 08:30. Clavier numérique sur téléphone, tout est sélectionné à la prise de focus,
// Entrée valide, heure refusée si > 23:59 (le champ reprend l'ancienne valeur). `.value` renvoie toujours « HH:MM » ou '' (vide / invalide),
// comme un <input type="time"> : le code qui lisait `.value` ou écoutait `change` / `input` continue de marcher tel quel.
import { el } from './helpers.js';

export function parseTime(txt) {
  const d = String(txt ?? '').replace(/\D/g, '').slice(0, 4);
  if (!d) return null;
  const h = d.length <= 2 ? Number(d) : Number(d.slice(0, d.length - 2)), m = d.length <= 2 ? 0 : Number(d.slice(-2));
  return h <= 23 && m <= 59 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null;
}

const NATIVE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

// Transforme un <input> existant (ex. type="time" posé par un gabarit HTML) en champ d'heure au clavier.
export function keyboardTime(inp) {
  if (!inp || inp.dataset.kbTime) return inp;
  inp.dataset.kbTime = '1';
  inp.type = 'text';
  inp.setAttribute('inputmode', 'numeric'); inp.setAttribute('autocomplete', 'off'); inp.setAttribute('maxlength', '5');
  if (!inp.placeholder) inp.placeholder = '08:00';
  inp.classList.add('time-kb');
  Object.defineProperty(inp, 'value', {
    configurable: true,
    get() { return parseTime(NATIVE.get.call(inp)) || ''; },
    set(v) { NATIVE.set.call(inp, v == null ? '' : v); inp.classList.remove('bad', 'pl-bad'); }
  });
  let prev = parseTime(NATIVE.get.call(inp)) || '', fresh = false;
  inp.addEventListener('focus', () => { prev = parseTime(NATIVE.get.call(inp)) || ''; inp.select(); fresh = true; });
  inp.addEventListener('mouseup', (e) => { if (fresh) { e.preventDefault(); fresh = false; } });
  inp.addEventListener('input', () => { const d = NATIVE.get.call(inp).replace(/\D/g, '').slice(0, 4); if (d !== NATIVE.get.call(inp)) NATIVE.set.call(inp, d); inp.classList.remove('bad'); });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
  inp.addEventListener('blur', () => {
    const raw = NATIVE.get.call(inp);
    if (!raw.trim()) { NATIVE.set.call(inp, ''); inp.classList.remove('bad'); return; }
    const v = parseTime(raw);
    if (v) { NATIVE.set.call(inp, v); inp.classList.remove('bad'); }
    else { NATIVE.set.call(inp, prev); inp.classList.add('bad'); setTimeout(() => inp.classList.remove('bad'), 1400); }
  });
  return inp;
}

export const timeField = (value = '', label = '') => keyboardTime(el('input', { type: 'text', value, 'aria-label': label || null }));
