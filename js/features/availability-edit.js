// Édition des disponibilités (E5.6c) : plages de travail et pauses repas d'un jour (`dayRules`), titres de colles (`colleTitles`).
// Logique PURE (aucun écran, aucune écriture) + fonctions « …AndSave » qui passent par saveTimetable (features/timetable-edit.js) :
// une écriture de meta.timetable, refus sans écriture, même règle d'historique (D70). Aucune écriture ici (pas de dbPut).
// Les fonctions pures ne modifient jamais la table reçue ; elles renvoient { ok, timetable, index?, problems } (`problems` ne contient jamais de valeur saisie).
//
// Un jour = 1 (lundi) … 7 (dimanche) ; une liste = 'work' (plages de travail) ou 'pause' (pauses repas) ; une plage saisie = { start: 'HH:MM', end: 'HH:MM' }
// (stockée [start, end]). Dans une liste : début < fin, triée, sans chevauchement (deux plages qui se touchent sont permises, comme dans validateDayRules).
// Une liste peut devenir vide (jour sans plage de travail). `index` = rang dans la liste TRIÉE ; ajouter / modifier renvoient le rang final de la plage.
// Point de départ : les valeurs d'avant (DEFAULT_DAY_RULES) tant que la table n'a pas de `dayRules` ; `dayRules` n'est écrit qu'à la première modification réelle, avec
// les 7 jours, et il est RETIRÉ de la table quand il redevient égal aux valeurs d'avant (même planning, même table qu'avant).
// Les pauses sont repérées dans les modifications du planning par leur rang (`p:jour:rang`) : en ajouter ou en supprimer une décale les suivantes (limite D74).
// Titres de colles : par matière ; une matière sans titre saisi garde son titre d'avant (puis « Colle de <matière> ») ; un titre retiré = on retrouve celui d'avant ;
// `colleTitles` est retiré de la table quand il devient vide.
import { DEFAULT_DAY_RULES, validateTimetable } from '../core/timetable.js';
import { MAX_TEXT, editableTimetable, saveResult } from './timetable-edit.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DAY_KINDS = Object.freeze(['work', 'pause']);
const LIST = { work: 'work', pause: 'pauses' };
const clone = (x) => JSON.parse(JSON.stringify(x));
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const refuse = (problems) => ({ ok: false, timetable: null, problems });
const noTable = (t) => !isObj(t) || t.version !== 1;

// Plages actives (copie) : celles de la table, sinon les valeurs d'avant.
export const dayRulesOf = (table) => clone(Array.isArray(table?.dayRules) ? table.dayRules : DEFAULT_DAY_RULES);
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function checkRange(r) {
  const bad = [];
  if (!isObj(r)) return ['plage : objet attendu'];
  if (Object.keys(r).some(k => k !== 'start' && k !== 'end')) bad.push('champ inconnu');
  if (typeof r.start !== 'string' || !TIME.test(r.start) || typeof r.end !== 'string' || !TIME.test(r.end)) bad.push('horaires invalides');
  else if (r.start >= r.end) bad.push('le début doit précéder la fin');
  return bad;
}
const overlaps = (list, r, skip) => list.some((x, i) => i !== skip && x[0] < r[1] && r[0] < x[1]);

function prepare(table, day, kind) {
  if (noTable(table)) return { bad: ['table : format invalide'] };
  if (!Number.isInteger(day) || day < 1 || day > 7) return { bad: ['jour invalide'] };
  if (!DAY_KINDS.includes(kind)) return { bad: ['type de plage invalide (travail ou pause)'] };
  const rules = dayRulesOf(table);
  return { rules, list: rules[day - 1][LIST[kind]] };
}
// Table résultante : `dayRules` retiré s'il est redevenu celui d'avant ; contrôle final = validateTimetable.
function finish(table, rules, index) {
  const next = clone(table);
  if (sameJSON(rules, DEFAULT_DAY_RULES)) delete next.dayRules; else next.dayRules = rules;
  const v = validateTimetable(next);
  return v.ok ? { ok: true, timetable: next, index, problems: [] } : refuse(v.problems);
}

export function addRange(table, day, kind, range) {
  const p = prepare(table, day, kind); if (p.bad) return refuse(p.bad);
  const bad = checkRange(range); if (bad.length) return refuse(bad);
  const r = [range.start, range.end];
  if (overlaps(p.list, r, -1)) return refuse(['chevauchement avec une autre plage']);
  p.list.push(r); p.list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return finish(table, p.rules, p.list.findIndex(x => x[0] === r[0] && x[1] === r[1]));
}
export function updateRange(table, day, kind, index, range) {
  const p = prepare(table, day, kind); if (p.bad) return refuse(p.bad);
  if (!Number.isInteger(index) || index < 0 || index >= p.list.length) return refuse(['plage inconnue']);
  const bad = checkRange(range); if (bad.length) return refuse(bad);
  const r = [range.start, range.end];
  if (overlaps(p.list, r, index)) return refuse(['chevauchement avec une autre plage']);
  p.list[index] = r; p.list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return finish(table, p.rules, p.list.findIndex(x => x[0] === r[0] && x[1] === r[1]));
}
export function removeRange(table, day, kind, index) {
  const p = prepare(table, day, kind); if (p.bad) return refuse(p.bad);
  if (!Number.isInteger(index) || index < 0 || index >= p.list.length) return refuse(['plage inconnue']);
  p.list.splice(index, 1);
  return finish(table, p.rules, null);
}

// ── Titres de colles ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const subjectProblem = (s) => (typeof s !== 'string' || !s.trim() ? 'matière manquante' : s.trim().length > MAX_TEXT ? 'matière trop longue' : (s.trim() in {}) ? 'matière non utilisable' : null);
function finishTitles(table, titles) {
  const next = clone(table);
  if (Object.keys(titles).length === 0) delete next.colleTitles; else next.colleTitles = titles;
  const v = validateTimetable(next);
  return v.ok ? { ok: true, timetable: next, problems: [] } : refuse(v.problems);
}
export function setColleTitle(table, subject, title) {
  if (noTable(table)) return refuse(['table : format invalide']);
  const sp = subjectProblem(subject); if (sp) return refuse([sp]);
  const t = typeof title === 'string' ? title.trim() : title;
  if (typeof t !== 'string' || !t) return refuse(['titre manquant']);
  if (t.length > MAX_TEXT) return refuse(['titre trop long']);
  const titles = isObj(table.colleTitles) ? clone(table.colleTitles) : {};
  titles[subject.trim()] = t;
  return finishTitles(table, titles);
}
export function removeColleTitle(table, subject) {
  if (noTable(table)) return refuse(['table : format invalide']);
  const sp = subjectProblem(subject); if (sp) return refuse([sp]);
  const titles = isObj(table.colleTitles) ? clone(table.colleTitles) : {};
  if (!Object.prototype.hasOwnProperty.call(titles, subject.trim())) return refuse(['titre inconnu']);
  delete titles[subject.trim()];
  return finishTitles(table, titles);
}

// ── Enregistrement : part de la table ACTIVE (valeurs d'avant comprises), puis saveTimetable (une écriture, refus sans écriture) ──────
const go = (r) => saveResult(r).then(s => (s.ok && r.index !== undefined ? { ...s, index: r.index } : s));
export const addRangeAndSave = (day, kind, range) => go(addRange(editableTimetable(), day, kind, range));
export const updateRangeAndSave = (day, kind, index, range) => go(updateRange(editableTimetable(), day, kind, index, range));
export const removeRangeAndSave = (day, kind, index) => go(removeRange(editableTimetable(), day, kind, index));
export const setColleTitleAndSave = (subject, title) => go(setColleTitle(editableTimetable(), subject, title));
export const removeColleTitleAndSave = (subject) => go(removeColleTitle(editableTimetable(), subject));
