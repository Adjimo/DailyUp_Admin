// Plages : fin de travail 18h30–23h30 en semaine, 12h–23h le week-end ; coucher 21h–00h ; pas de 15 min.
// Éditeur d'horaires partagé (tutoriel page 3 et Options) : pastilles L→D + curseurs fin de travail / coucher (pas de 15 min).
// Modifie `hours` (7 × { bed, end }, minutes depuis minuit) sur place ; la fin de travail ne dépasse jamais le coucher.
import { el } from '../ui/helpers.js';
import { timeField } from '../ui/time-field.js';
import { DAY_LABELS } from '../features/planning.js';

export const fmtMin = (m) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}h${String(x % 60).padStart(2, '0')}`; };
const SHORT = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

const fmtHM = (m) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const toM = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

// Curseur + heure tapée au clavier (« 1830 » → 18:30, limitée à la plage du curseur ; « 0 » / « 00:00 » = minuit pour le coucher).
function slider(label, min, max, value, onInput) {
  const out = timeField(fmtHM(value), label); out.classList.add('input', 'ob-tf');
  const input = el('input', { type: 'range', class: 'ob-range', min, max, step: 15, value, 'aria-label': label });
  const show = (m) => { out.value = fmtHM(m); };
  input.addEventListener('input', () => { show(+input.value); onInput(+input.value); });
  out.addEventListener('change', () => {
    if (!out.value) { show(+input.value); return; }
    let m = toM(out.value); if (m < min && m + 1440 <= max) m += 1440;
    m = Math.min(max, Math.max(min, m)); input.value = m; show(m); onInput(m);
  });
  return { wrap: el('div', { class: 'ob-slider' }, [el('div', { class: 'flex between' }, [el('span', { class: 'mute' }, label), out]), input]), input, out, show };
}

export function hoursEditor(hours, onChange = () => {}) {
  let day = 0;
  const root = el('div', {});
  const pills = el('div', { class: 'ob-days' });
  const panel = el('div', {});
  root.append(pills, panel);
  const draw = (applied = false) => {
    const h = hours[day];
    pills.replaceChildren(...SHORT.map((l, k) => el('button', { type: 'button', class: 'ob-pill' + (k === day ? ' on' : ''), 'aria-label': DAY_LABELS[k], onclick: () => { day = k; draw(); } }, l)));
    const wk = day >= 5;   // week-end
    const eMin = wk ? 12 * 60 : 18 * 60 + 30, eMax = wk ? 23 * 60 : 23 * 60 + 30;
    const clamp = (v, a, b) => Math.min(b, Math.max(a, Math.round(v / 15) * 15));
    h.end = clamp(h.end, eMin, eMax); h.bed = clamp(h.bed, 21 * 60, 24 * 60);
    const end = slider('Fin de travail', eMin, eMax, h.end, (v) => { h.end = v; if (h.bed < v) { h.bed = v; bed.input.value = v; bed.show(v); } onChange(); });
    const bed = slider('Coucher', 21 * 60, 24 * 60, h.bed, (v) => { h.bed = v; if (h.end > v) { h.end = v; end.input.value = v; end.show(v); } onChange(); });
    const applyAll = el('button', { type: 'button', class: 'btn ghost sm' + (applied ? ' is-done' : ''), onclick: () => { const c = { ...hours[day] }; hours.forEach((_, k) => { hours[k] = { ...c }; }); onChange(); draw(true); } }, 'Même chose tous les jours');
    if (applied) setTimeout(() => applyAll.classList.remove('is-done'), 1100);
    panel.replaceChildren(el('div', { class: 'ob-dayname' }, DAY_LABELS[day]), end.wrap, bed.wrap,
      applyAll);
  };
  draw();
  return root;
}
