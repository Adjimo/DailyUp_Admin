// Écran des disponibilités (E5.6d-3) : logique PURE (aucun écran, aucune écriture, aucune lecture de la base).
// Table d'emploi du temps → liste lisible des plages de travail et des pauses repas par jour (D74 : une pause est repérée par son RANG dans la journée) et des titres de colles ;
// saisie du formulaire → saisie pour `availability-edit.js` ; les messages d'enregistrement sont ceux des cours (`resultMessage`). Les messages ne contiennent JAMAIS de valeur saisie.
import { DEFAULT_COLLE_TITLES } from '../core/timetable.js';
import { dayRulesOf, DAY_KINDS } from './availability-edit.js';
import { DAY_NAMES } from './timetable-view.js';
import { MAX_TEXT } from './timetable-edit.js';

export { MAX_TEXT };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export const KIND_LABELS = Object.freeze({ work: 'Plage de travail', pause: 'Pause repas' });
export const PAUSE_RANK_NOTE = 'Les pauses sont repérées par leur rang dans la journée (1re, 2e…) : en ajouter ou en supprimer une peut décaler les modifications du planning déjà faites sur les pauses suivantes.';

// Plages d'une table, jour par jour (1 = lundi … 7), triées comme stockées. `index` = rang dans la liste (celui qu'attend availability-edit.js).
// Les valeurs d'avant s'affichent tant que la table n'a pas de `dayRules` ; la table reçue n'est jamais modifiée.
export function availabilityDays(table) {
  const rules = dayRulesOf(table);
  return rules.map((r, i) => ({
    day: i + 1, label: DAY_NAMES[i],
    work: (r.work || []).map((x, k) => ({ kind: 'work', index: k, start: x[0], end: x[1], label: `${x[0]} – ${x[1]}` })),
    pauses: (r.pauses || []).map((x, k) => ({ kind: 'pause', index: k, start: x[0], end: x[1], rank: k + 1, label: `Pause ${k + 1} : ${x[0]} – ${x[1]}` }))
  }));
}

// Matières de colle connues : celles d'avant, celles qui ont un titre saisi ; titre actuel (saisi, sinon celui d'avant).
export function colleRows(table) {
  const stored = isObj(table?.colleTitles) ? table.colleTitles : {};
  const subjects = [...new Set([...Object.keys(DEFAULT_COLLE_TITLES), ...Object.keys(stored)])];
  return subjects.map((subject) => {
    const custom = Object.prototype.hasOwnProperty.call(stored, subject);
    const title = custom ? stored[subject] : DEFAULT_COLLE_TITLES[subject];   // une matière listée est soit saisie, soit l'une de celles d'avant
    return { subject, title, custom, fallback: DEFAULT_COLLE_TITLES[subject] ?? null };
  });
}

// Saisie d'une plage (début, fin) → { ok, input, bad }. Le chevauchement et les autres refus viennent d'availability-edit.js (validation unique).
export function rangeToInput(v) {
  const bad = [], s = str(v?.start), e = str(v?.end);
  if (!TIME.test(s)) bad.push('start');
  if (!TIME.test(e) || (TIME.test(s) && e <= s)) bad.push('end');
  return bad.length ? { ok: false, input: null, bad } : { ok: true, input: { start: s, end: e }, bad: [] };
}
// Saisie d'un titre de colle → { ok, subject, title, bad }.
export function titleToInput(v) {
  const bad = [], subject = str(v?.subject), title = str(v?.title);
  if (!subject || subject.length > MAX_TEXT) bad.push('subject');
  if (!title || title.length > MAX_TEXT) bad.push('title');
  return bad.length ? { ok: false, subject: null, title: null, bad } : { ok: true, subject, title, bad: [] };
}
export const RANGE_LABELS = { start: 'début', end: 'fin (après le début)', subject: 'matière', title: 'titre' };
export const rangeBadMessage = (bad) => `À corriger : ${bad.map(k => RANGE_LABELS[k] || k).join(', ')}.`;
export { DAY_KINDS };
