// Plages de travail, pauses repas et titres de colles (E5.6d-3), dans la fenêtre « Emploi du temps ». Même style que le formulaire de cours (pages/timetable-form.js).
// Les valeurs saisies sont posées en `value` ou en nœuds texte, jamais en HTML. Les écritures passent TOUTES par features/availability-edit.js (une écriture, refus sans écriture).
import { el } from '../ui/helpers.js';
import { editableTimetable } from '../features/timetable-edit.js';
import { addRangeAndSave, updateRangeAndSave, removeRangeAndSave, setColleTitleAndSave, removeColleTitleAndSave } from '../features/availability-edit.js';
import { availabilityDays, colleRows, rangeToInput, titleToInput, rangeBadMessage, KIND_LABELS, PAUSE_RANK_NOTE, MAX_TEXT } from '../features/availability-form.js';
import { resultMessage } from '../features/timetable-form.js';

const field = (label, input, key) => el('label', { class: 'pl-field', 'data-f': key }, [el('span', {}, label), input]);
const btn = (label, attrs, onclick, cls = 'btn full') => el('button', { type: 'button', class: cls, ...attrs, onclick }, label);

// Deux boutons posés par la liste des cours (version modifiable seulement).
export const availabilityButtons = ({ onAvail, onTitles }) => el('div', { class: 'pl-row2', 'data-tt-avail-buttons': '1' }, [
  btn('Plages et pauses', { 'data-tt-avail': '1' }, onAvail), btn('Titres de colles', { 'data-tt-titles': '1' }, onTitles)
]);

// Écran des plages : une carte par jour, avec ses plages de travail puis ses pauses (par rang).
export function availabilityScreen({ table = editableTimetable(), message = '', onAdd, onEdit, onBack } = {}) {
  const body = el('div', { class: 'pl-form tt-list tt-avail' });
  if (message) body.appendChild(el('div', { class: 'pl-note tt-msg tt-ok', role: 'status', 'data-tt-saved': '1' }, message));
  body.appendChild(el('div', { class: 'pl-hint' }, 'Plages de travail et pauses repas de chaque jour (version modifiable).'));
  body.appendChild(el('div', { class: 'pl-hint', 'data-tt-pause-note': '1' }, PAUSE_RANK_NOTE));
  for (const d of availabilityDays(table)) {
    body.appendChild(el('h3', { class: 'tt-day', 'data-avail-day': d.day }, d.label));
    const rows = [...d.work, ...d.pauses];
    body.appendChild(el('div', { class: 'pl-list' }, rows.length
      ? rows.map(r => el('div', { class: 'pl-card', 'data-avail': `${d.day}:${r.kind}:${r.index}` }, [
        el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, r.label), el('div', { class: 'pl-meta' }, KIND_LABELS[r.kind])]),
        el('button', { type: 'button', class: 'btn tt-edit', 'data-tt-edit-range': `${d.day}:${r.kind}:${r.index}`, 'aria-label': 'Modifier cette plage', onclick: () => onEdit(d.day, r.kind, r) }, 'Modifier')
      ]))
      : [el('div', { class: 'pl-hint' }, 'Aucune plage ce jour-là.')]));
    body.appendChild(el('div', { class: 'pl-row2' }, [
      btn('+ Plage de travail', { 'data-tt-add-range': `${d.day}:work` }, () => onAdd(d.day, 'work')),
      btn('+ Pause repas', { 'data-tt-add-range': `${d.day}:pause` }, () => onAdd(d.day, 'pause'))
    ]));
  }
  body.appendChild(btn('Retour à l’emploi du temps', { 'data-tt-back': '1' }, () => onBack?.()));
  return body;
}

// Formulaire d'une plage : `item` = plage à modifier ({ index, start, end }) ; absent = ajout.
export function rangeForm({ day, kind, item = null, onDone, onCancel } = {}) {
  const inStart = el('input', { type: 'time', value: item?.start || '', 'aria-label': 'Début' }), inEnd = el('input', { type: 'time', value: item?.end || '', 'aria-label': 'Fin' });
  const msg = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-tt-msg': '1' });
  const say = (text, good) => { msg.hidden = false; msg.textContent = text; msg.classList.toggle('tt-ok', !!good); msg.classList.toggle('tt-err', !good); };
  const inputs = { start: inStart, end: inEnd };
  Object.values(inputs).forEach(i => { const off = () => { i.classList.remove('pl-bad'); if (msg.classList.contains('tt-err')) msg.hidden = true; }; i.addEventListener('input', off); i.addEventListener('change', off); });
  const save = async () => {
    Object.values(inputs).forEach(i => i.classList.remove('pl-bad'));
    const r = rangeToInput({ start: inStart.value, end: inEnd.value });
    if (!r.ok) { r.bad.forEach(k => inputs[k]?.classList.add('pl-bad')); say(rangeBadMessage(r.bad), false); return false; }
    const res = item ? await updateRangeAndSave(day, kind, item.index, r.input) : await addRangeAndSave(day, kind, r.input);
    const m = resultMessage(res);
    if (!m.ok) { say(m.text, false); return false; }
    onDone?.(m.text);
  };
  let armed = false;
  const del = item ? el('button', { type: 'button', class: 'btn full danger', 'data-tt-delete': '1', onclick: async () => {
    if (!armed) { armed = true; del.textContent = 'Confirmer la suppression'; say('Appuie encore une fois pour supprimer cette plage.', false); return false; }
    const m = resultMessage(await removeRangeAndSave(day, kind, item.index));
    if (!m.ok) { armed = false; del.textContent = 'Supprimer'; say(m.text, false); return false; }
    onDone?.(m.text);
  } }, 'Supprimer') : null;
  const node = el('div', { class: 'pl-form tt-form', 'data-tt-form': item ? 'range-edit' : 'range-add', 'data-range-kind': kind }, [
    el('div', { class: 'pl-hint' }, `${item ? 'Modifier' : 'Nouvelle'} ${KIND_LABELS[kind].toLowerCase()}`),
    el('div', { class: 'pl-row2' }, [field('Début', inStart, 'start'), field('Fin', inEnd, 'end')]),
    kind === 'pause' ? el('div', { class: 'pl-hint', 'data-tt-pause-note': '1' }, PAUSE_RANK_NOTE) : null,
    msg, btn('Enregistrer', { 'data-tt-save': '1' }, save, 'btn primary full'), del, btn('Retour', { 'data-tt-cancel': '1' }, () => onCancel?.())
  ]);
  return { node, save };
}

// Écran des titres de colles.
export function titlesScreen({ table = editableTimetable(), message = '', onEdit, onAdd, onBack } = {}) {
  const body = el('div', { class: 'pl-form tt-list tt-titles' });
  if (message) body.appendChild(el('div', { class: 'pl-note tt-msg tt-ok', role: 'status', 'data-tt-saved': '1' }, message));
  body.appendChild(el('div', { class: 'pl-hint' }, 'Titre affiché pour une colle, selon sa matière. Sans titre saisi, la matière garde son titre d’avant.'));
  body.appendChild(el('div', { class: 'pl-list' }, colleRows(table).map(r => el('div', { class: 'pl-card', 'data-colle': r.subject }, [
    el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, r.title), el('div', { class: 'pl-meta' }, [r.subject, r.custom ? 'titre saisi' : 'titre d’avant'].join(' · '))]),
    el('button', { type: 'button', class: 'btn tt-edit', 'data-tt-edit-title': r.subject, 'aria-label': 'Modifier ce titre', onclick: () => onEdit(r) }, 'Modifier')
  ]))));
  body.appendChild(btn('+ Autre matière', { 'data-tt-add-title': '1' }, () => onAdd()));
  body.appendChild(btn('Retour à l’emploi du temps', { 'data-tt-back': '1' }, () => onBack?.()));
  return body;
}

// Formulaire d'un titre : `row` = ligne à modifier (matière figée) ; absent = nouvelle matière.
export function titleForm({ row = null, onDone, onCancel } = {}) {
  const inSubj = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: row?.subject || '', placeholder: 'Ex. Informatique', ...(row ? { readonly: 'readonly' } : {}) });
  const inTitle = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: row?.title || '', placeholder: 'Ex. Colle d’info' });
  const msg = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-tt-msg': '1' });
  const say = (text, good) => { msg.hidden = false; msg.textContent = text; msg.classList.toggle('tt-ok', !!good); msg.classList.toggle('tt-err', !good); };
  const inputs = { subject: inSubj, title: inTitle };
  Object.values(inputs).forEach(i => { const off = () => { i.classList.remove('pl-bad'); if (msg.classList.contains('tt-err')) msg.hidden = true; }; i.addEventListener('input', off); i.addEventListener('change', off); });
  const save = async () => {
    Object.values(inputs).forEach(i => i.classList.remove('pl-bad'));
    const r = titleToInput({ subject: inSubj.value, title: inTitle.value });
    if (!r.ok) { r.bad.forEach(k => inputs[k]?.classList.add('pl-bad')); say(rangeBadMessage(r.bad), false); return false; }
    const m = resultMessage(await setColleTitleAndSave(r.subject, r.title));
    if (!m.ok) { say(m.text, false); return false; }
    onDone?.(m.text);
  };
  let armed = false;
  const del = row?.custom ? el('button', { type: 'button', class: 'btn full danger', 'data-tt-delete': '1', onclick: async () => {
    if (!armed) { armed = true; del.textContent = 'Confirmer'; say('Appuie encore une fois pour retrouver le titre d’avant.', false); return false; }
    const m = resultMessage(await removeColleTitleAndSave(row.subject));
    if (!m.ok) { armed = false; del.textContent = 'Retrouver le titre d’avant'; say(m.text, false); return false; }
    onDone?.(m.text);
  } }, 'Retrouver le titre d’avant') : null;
  const node = el('div', { class: 'pl-form tt-form', 'data-tt-form': row ? 'title-edit' : 'title-add' }, [
    el('div', { class: 'pl-hint' }, row ? 'Modifier le titre de cette colle' : 'Titre pour une autre matière'),
    field('Matière', inSubj, 'subject'), field('Titre affiché', inTitle, 'title'), msg,
    btn('Enregistrer', { 'data-tt-save': '1' }, save, 'btn primary full'), del, btn('Retour', { 'data-tt-cancel': '1' }, () => onCancel?.())
  ]);
  return { node, save };
}
