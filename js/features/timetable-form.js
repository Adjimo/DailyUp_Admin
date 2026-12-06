// Formulaire d'un cours (E5.6d-2) : logique PURE (aucun écran, aucune écriture, aucune lecture de la base).
// Saisie du formulaire (textes tels que tapés) → saisie pour `timetable-edit.js` ; règle d'un cours stocké → champs du formulaire ; résultat d'enregistrement → message en clair.
// Les messages ne contiennent JAMAIS de valeur saisie (titre, enseignant, salle) : seulement le nom du champ ou la raison du refus.
import { alignAnchor, weekdayOf, MAX_TEXT } from './timetable-edit.js';
import { dateLabel } from './timetable-view.js';
import { MAX_EPOCHS } from '../core/timetable.js';
import { mondayOf, addDays } from '../core/calendar.js';

export const RULE_KINDS = [['weekly', 'Chaque semaine'], ['biweekly', 'Une semaine sur deux'], ['until', 'Jusqu’à une date']];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Règle STOCKÉE d'un cours → champs du formulaire. `locked` = la règle n'est pas l'une des trois proposées (parité des semaines numérotées, « une semaine sur 3 »…) :
// elle reste lisible mais n'est pas modifiable ici (D71) ; le formulaire ne l'envoie pas, elle est donc conservée telle quelle.
export function ruleFields(rule, day, today) {
  const none = { kind: 'weekly', anchor: '', until: '', locked: false };
  if (rule === null || rule === undefined) return { ...none, anchor: alignAnchor(day, today) || '' };
  if (rule.type === 'until') return { ...none, kind: 'until', until: rule.date || '' };
  if (rule.type === 'every' && rule.days === 7) return { ...none, anchor: alignAnchor(day, today) || '' };
  if (rule.type === 'every' && rule.days === 14) return { ...none, kind: 'biweekly', anchor: rule.anchor || '' };
  return { ...none, locked: true };
}

// Valeurs initiales du formulaire : cours existant (modification) ou jour proposé (ajout).
export function courseFields(course, day = 1, today) {
  if (!course) return { day, start: '', end: '', title: '', subj: '', teacher: '', room: '', ...ruleFields(null, day, today) };
  return { day: course.day, start: course.start, end: course.end, title: course.title, subj: course.subj, teacher: course.teacher || '', room: course.room || '', ...ruleFields(course.rule, course.day, today) };
}

// Quand le jour change, la date d'ancrage doit tomber le même jour de la semaine.
//   `auto` = la date a été PROPOSÉE (jamais saisie ni lue sur un cours existant) : on propose la première date à partir d'aujourd'hui qui tombe le nouveau jour ;
//   sinon on garde la MÊME semaine (lundi → jour choisi) : changer le jour ne doit jamais faire passer la règle « une semaine sur deux » à l'autre parité.
export function reanchor(anchor, day, today, auto = true) {
  const real = typeof anchor === 'string' && KEY.test(anchor) && weekdayOf(anchor) !== null;
  if (real && weekdayOf(anchor) === day) return anchor;
  if (!auto && real) return addDays(mondayOf(anchor), day - 1);
  return alignAnchor(day, today) || '';
}

// Saisie du formulaire → { ok, input, bad } (bad = clés des champs à signaler). Ne contrôle que ce qui manque ; le reste est refusé par timetable-edit.js (validation unique).
//   `locked` : la règle n'est pas envoyée (conservée telle quelle).
export function formToInput(v, today) {
  const bad = [], day = Number(v.day);
  if (!Number.isInteger(day) || day < 1 || day > 7) bad.push('day');
  if (!TIME.test(str(v.start))) bad.push('start');
  if (!TIME.test(str(v.end)) || (TIME.test(str(v.start)) && str(v.end) <= str(v.start))) bad.push('end');
  if (!str(v.title)) bad.push('title');
  if (!str(v.subj)) bad.push('subj');
  const input = { day, start: str(v.start), end: str(v.end), title: str(v.title), subj: str(v.subj), teacher: str(v.teacher), room: str(v.room) };
  if (!v.locked) {
    if (v.kind === 'biweekly') {
      const a = str(v.anchor) || alignAnchor(day, today) || '';
      if (!KEY.test(a) || weekdayOf(a) !== day) bad.push('anchor');
      input.rule = { kind: 'biweekly', anchor: a };
    } else if (v.kind === 'until') {
      if (!KEY.test(str(v.until)) || weekdayOf(str(v.until)) === null) bad.push('until');
      input.rule = { kind: 'until', date: str(v.until) };
    } else input.rule = { kind: 'weekly' };
  }
  return bad.length ? { ok: false, input: null, bad } : { ok: true, input, bad: [] };
}

export const FIELD_LABELS = { day: 'jour', start: 'début', end: 'fin (après le début)', title: 'titre', subj: 'matière', anchor: 'date d’ancrage (même jour que le cours)', until: 'date de fin' };
export const badMessage = (bad) => `À corriger : ${bad.map(k => FIELD_LABELS[k] || k).join(', ')}.`;
export { MAX_TEXT };

// Résultat de saveResult → { ok, text }. Jamais de valeur saisie.
export function resultMessage(res) {
  if (res && res.ok) {
    if (res.unchanged) return { ok: true, text: 'Rien n’a changé : rien n’a été enregistré.' };
    return { ok: true, text: res.startsOn ? `Enregistré. Cela s’applique à partir du lundi ${dateLabel(res.startsOn)} ; les semaines d’avant gardent l’ancien emploi du temps.` : 'Enregistré.' };
  }
  if (res?.reason === 'limit') return { ok: false, text: `Il y a déjà ${MAX_EPOCHS} versions de l’emploi du temps : impossible d’en ajouter une nouvelle.` };
  if (res?.reason === 'write') return { ok: false, text: 'Enregistrement impossible pour le moment : rien n’a été modifié. Réessaie.' };
  const p = Array.isArray(res?.problems) && res.problems.length ? ` (${res.problems.join(' ; ')})` : '';
  return { ok: false, text: `Refusé : rien n’a été modifié${p}.` };
}
