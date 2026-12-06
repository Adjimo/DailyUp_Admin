// Saisie d'un calendrier « Deux semestres » ou « Calendrier libre » (E5.6f-3), dans la fenêtre « Calendrier ».
// Champs de date natifs (type=date) ; pour « libre », vacances nommées (ajout / retrait de lignes, au plus MAX_VACATIONS). Les valeurs saisies sont posées en `value`,
// jamais en HTML. AUCUNE validation ici et AUCUNE écriture : la saisie part vers `previewPreset` / `formToOptions` (features/calendar-form.js), puis `applyCalendarPreset`.
import { el } from '../ui/helpers.js';
import { MAX_VACATIONS, MAX_NAME } from '../features/calendar-form.js';

// `preset` = élément de presetChoices() ; `initial` = saisie précédente { <champ>, vacations } (retour depuis l'aperçu) ; `onPreview(form)` ; `onBack()`.
export function customForm({ preset, initial = {}, onPreview, onBack } = {}) {
  const node = el('div', { class: 'pl-form cal-custom', 'data-cal-form': preset.id });
  const inputs = {};
  node.appendChild(el('h3', { class: 'tt-day' }, preset.label));
  if (preset.hint) node.appendChild(el('div', { class: 'pl-hint' }, preset.hint));
  for (const f of preset.fields) {
    inputs[f.key] = el('input', { type: 'date', value: typeof initial[f.key] === 'string' ? initial[f.key] : '', 'aria-label': f.label, 'data-cal-field': f.key });
    node.appendChild(el('label', { class: 'pl-field', 'data-f': f.key }, [el('span', {}, f.label), inputs[f.key]]));
  }
  const rows = [];   // { name, from, to, node }
  const rowsHost = el('div', { class: 'cal-vacs' });
  const addBtn = el('button', { type: 'button', class: 'btn ghost sm full', 'data-cal-add-vac': '1', onclick: () => addRow() }, 'Ajouter des vacances');
  const refresh = () => { addBtn.disabled = rows.length >= MAX_VACATIONS; };
  function addRow(v = {}) {
    if (rows.length >= MAX_VACATIONS) return;
    const name = el('input', { type: 'text', maxlength: String(MAX_NAME), value: v.name || '', placeholder: 'Nom (ex. Toussaint)', 'aria-label': 'Nom des vacances', 'data-cal-vac-name': '1' });
    const from = el('input', { type: 'date', value: v.from || '', 'aria-label': 'Premier jour de vacances', 'data-cal-vac-from': '1' });
    const to = el('input', { type: 'date', value: v.to || '', 'aria-label': 'Dernier jour de vacances', 'data-cal-vac-to': '1' });
    const row = { name, from, to };
    row.node = el('div', { class: 'pl-card cal-vac', 'data-cal-vac': '1' }, [el('div', { class: 'pl-body' }, [
      el('label', { class: 'pl-field' }, [el('span', {}, 'Nom'), name]),
      el('label', { class: 'pl-field' }, [el('span', {}, 'Premier jour'), from]),
      el('label', { class: 'pl-field' }, [el('span', {}, 'Dernier jour (inclus)'), to]),
      el('button', { type: 'button', class: 'btn ghost sm', 'data-cal-del-vac': '1', onclick: () => { rows.splice(rows.indexOf(row), 1); row.node.remove(); refresh(); } }, 'Retirer')
    ])]);
    rows.push(row); rowsHost.appendChild(row.node); refresh();
  }
  if (preset.vacations) {
    node.appendChild(el('h3', { class: 'tt-day' }, 'Vacances'));
    node.appendChild(rowsHost); node.appendChild(addBtn);
    for (const v of (Array.isArray(initial.vacations) ? initial.vacations : [])) addRow(v);
  }
  const msg = el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', hidden: 'hidden', 'data-cal-form-msg': '1' });
  const values = () => ({ ...Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])), ...(preset.vacations ? { vacations: rows.map((r) => ({ name: r.name.value, from: r.from.value, to: r.to.value })) } : {}) });
  node.addEventListener('input', () => { msg.hidden = true; });
  node.addEventListener('change', () => { msg.hidden = true; });
  node.append(
    el('button', { type: 'button', class: 'btn full', 'data-cal-preview': preset.id, onclick: () => onPreview?.(values()) }, 'Voir l’aperçu'),
    msg,
    el('button', { type: 'button', class: 'btn ghost full', 'data-cal-back': '1', onclick: () => onBack?.() }, 'Retour')
  );
  return { node, values, say: (text) => { msg.hidden = false; msg.textContent = text; } };
}
