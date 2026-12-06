// Formulaire d'ajout / modification / suppression d'un cours (E5.6d-2), posé dans la fenêtre « Emploi du temps ».
// Les valeurs saisies sont posées en `value` ou en nœuds texte, jamais en HTML. Les écritures passent TOUTES par features/timetable-edit.js (validation unique, une écriture, refus sans écriture).
import { el, addBtn } from '../ui/helpers.js';
import { addCourseAndSave, updateCourseAndSave, removeCourseAndSave, todayNow } from '../features/timetable-edit.js';
import { DAY_NAMES } from '../features/timetable-view.js';
import { RULE_KINDS, courseFields, reanchor, formToInput, badMessage, resultMessage, MAX_TEXT } from '../features/timetable-form.js';
import { enhanceSelect } from '../ui/sheet.js';

const field = (label, input, key) => el('label', { class: 'pl-field', 'data-f': key }, [el('span', {}, label), input]);

// Bouton « Ajouter un cours » et bouton « Modifier » d'une carte : posés par l'écran de liste.
export const addCourseButton = (onclick) => { const b = addBtn('Ajouter un cours', onclick); b.setAttribute('data-tt-add', '1'); return b; };

// Formulaire : `course` = cours à modifier (absent = ajout), `day` = jour proposé pour un ajout, `subjects` = matières déjà présentes (suggestions),
// `onDone(message)` après un enregistrement réussi, `onCancel()` pour revenir à la liste, `today` injectable (tests).
export function courseForm({ course = null, day = 1, subjects = [], onDone, onCancel, today = todayNow() } = {}) {
  const v = courseFields(course, day, today);
  const sel = el('select', { 'aria-label': 'Jour' }, DAY_NAMES.map((n, i) => el('option', { value: String(i + 1), ...(v.day === i + 1 ? { selected: 'selected' } : {}) }, n)));
  const inStart = el('input', { type: 'time', value: v.start, 'aria-label': 'Début' }), inEnd = el('input', { type: 'time', value: v.end, 'aria-label': 'Fin' });
  const inTitle = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: v.title, placeholder: 'Ex. Cours de maths' });
  const listId = 'tt-subj-' + Math.random().toString(36).slice(2, 8);
  const inSubj = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: v.subj, list: listId, placeholder: 'Ex. Maths' });
  const dl = el('datalist', { id: listId }, [...new Set(subjects)].filter(Boolean).map(s => el('option', { value: s })));
  const inTeacher = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: v.teacher }), inRoom = el('input', { type: 'text', maxlength: String(MAX_TEXT), value: v.room });
  const inAnchor = el('input', { type: 'date', value: v.anchor, 'aria-label': 'Date d’un cours de la série' }), inUntil = el('input', { type: 'date', value: v.until, 'aria-label': 'Dernier jour' });
  let kind = v.kind, auto = v.kind !== 'biweekly';   // `auto` : la date d'ancrage affichée est une proposition (pas une date saisie ni celle d'un cours existant)
  const seg = el('div', { class: 'pl-scope', role: 'radiogroup', 'aria-label': 'Règle' }, RULE_KINDS.map(([k, label]) => el('button', {
    type: 'button', role: 'radio', 'data-k': k, class: 'pl-seg' + (k === kind ? ' active' : ''), 'aria-checked': String(k === kind), onclick: () => setKind(k)
  }, label)));
  const anchorF = field('Date d’un cours de la série (même jour que le cours)', inAnchor, 'anchor'), untilF = field('Dernier jour (inclus)', inUntil, 'until');
  const lockedNote = el('div', { class: 'pl-hint', 'data-tt-locked': '1' }, 'Cette règle (semaines numérotées ou autre répétition) se lit mais ne se modifie pas ici : elle est conservée telle quelle.');
  function setKind(k) {
    kind = k;
    seg.querySelectorAll('.pl-seg').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
    anchorF.hidden = k !== 'biweekly'; untilF.hidden = k !== 'until';
  }
  const values = () => ({ day: sel.value, start: inStart.value, end: inEnd.value, title: inTitle.value, subj: inSubj.value, teacher: inTeacher.value, room: inRoom.value, kind, anchor: inAnchor.value, until: inUntil.value, locked: v.locked });
  inAnchor.addEventListener('change', () => { auto = false; });
  sel.addEventListener('change', () => { inAnchor.value = reanchor(inAnchor.value, Number(sel.value), today, auto); });   // l'ancrage suit le jour du cours
  const msg = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-tt-msg': '1' });
  const say = (text, good) => { msg.hidden = false; msg.textContent = text; msg.classList.toggle('tt-ok', !!good); msg.classList.toggle('tt-err', !good); };
  const inputs = { day: sel, start: inStart, end: inEnd, title: inTitle, subj: inSubj, anchor: inAnchor, until: inUntil };
  const clearBad = () => Object.values(inputs).forEach(i => i.classList.remove('pl-bad'));
  Object.values(inputs).forEach(i => { const off = () => { i.classList.remove('pl-bad'); if (msg.classList.contains('tt-err')) msg.hidden = true; }; i.addEventListener('input', off); i.addEventListener('change', off); });   // un champ corrigé n'est plus signalé

  const save = async () => {
    clearBad();
    const r = formToInput(values(), today);
    if (!r.ok) { r.bad.forEach(k => inputs[k]?.classList.add('pl-bad')); say(badMessage(r.bad), false); return false; }
    const res = course ? await updateCourseAndSave(course.id, r.input) : await addCourseAndSave(r.input);
    const m = resultMessage(res);
    if (!m.ok) { say(m.text, false); return false; }
    onDone?.(m.text);
  };
  let armed = false;
  const del = course ? el('button', { type: 'button', class: 'btn full danger', 'data-tt-delete': '1', onclick: async () => {
    if (!armed) { armed = true; del.textContent = 'Confirmer la suppression'; say('Appuie encore une fois pour supprimer ce cours.', false); return false; }
    const m = resultMessage(await removeCourseAndSave(course.id));
    if (!m.ok) { armed = false; del.textContent = 'Supprimer'; say(m.text, false); return false; }
    onDone?.(m.text);
  } }, 'Supprimer') : null;

  const node = el('div', { class: 'pl-form tt-form', 'data-tt-form': course ? 'edit' : 'add' }, [
    el('div', { class: 'pl-hint' }, course ? 'Modifier ce cours' : 'Nouveau cours'),
    field('Jour', enhanceSelect(sel, { title: 'Jour du cours' }), 'day'), el('div', { class: 'pl-row2' }, [field('Début', inStart, 'start'), field('Fin', inEnd, 'end')]),
    field('Titre', inTitle, 'title'), field('Matière', inSubj, 'subj'), dl,
    el('div', { class: 'pl-row2' }, [field('Enseignant (facultatif)', inTeacher, 'teacher'), field('Salle (facultatif)', inRoom, 'room')]),
    v.locked ? lockedNote : el('div', { class: 'pl-field' }, [el('span', {}, 'Répétition'), seg]), anchorF, untilF, msg,
    el('button', { type: 'button', class: 'btn primary full', 'data-tt-save': '1', onclick: save }, 'Enregistrer'),
    del,
    el('button', { type: 'button', class: 'btn full', 'data-tt-cancel': '1', onclick: () => onCancel?.() }, 'Retour à la liste')
  ]);
  if (!v.locked) setKind(kind); else { anchorF.hidden = true; untilF.hidden = true; }
  return { node, save, values };
}
