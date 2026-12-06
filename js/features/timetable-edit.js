// Édition de l'emploi du temps (E5.6b) : cours récurrents. Logique PURE (aucun écran, aucune écriture) + UNE fonction d'enregistrement.
// Les fonctions pures ne modifient jamais la table reçue ; elles renvoient { ok, timetable, id?, problems } (`problems` ne contient jamais de valeur saisie).
//
// Un cours saisi = { day (1 = lundi … 7), start, end, title, subj, teacher?, room?, rule? }
//   rule (forme de saisie)  : null / absente = chaque semaine
//                             { kind: 'weekly' }                         chaque semaine
//                             { kind: 'biweekly', anchor: 'YYYY-MM-DD' } une semaine sur deux ; la date d'ancrage tombe le MÊME jour de la semaine que le cours
//                             { kind: 'until', date: 'YYYY-MM-DD' }      chaque semaine jusqu'à cette date incluse
//   rule (forme stockée, relue) : { type: 'every', anchor, days } / { type: 'until', date } sont acceptées aussi ; { type: 'indexParity' } n'est jamais CRÉÉE ici
//   (elle dépend des programmes) : elle n'est conservée que si la modification ne touche pas à la règle.
// Identifiants : jamais réutilisés (les modifications du planning — planOverrides — désignent un cours par son identifiant) : `u` + horodatage + compteur.
// Enregistrement : validateTimetable + contrôles d'édition, UNE écriture de meta.timetable, puis la table active est rechargée. Un refus n'écrit rien et ne change pas la table active.
// Profil SANS historique : la table est remplacée. Profil AVEC historique (E5.7b, D76 / D77 ; remplace le refus de D70) : jamais de recalcul du passé (D1) → la table en cours est
// archivée dans `past` ({ until: prochain lundi, table }) et la nouvelle s'applique à partir du PROCHAIN lundi (jamais choisi) ; tant que cette époque n'a pas commencé,
// une nouvelle modification la remplace (rien n'est archivé de nouveau) ; une modification qui ne change rien n'écrit rien.
import { dbPut } from '../core/db.js';
import { hasHistory } from '../core/calendar-load.js';
import { MAX_EPOCHS, getTimetable, setTimetable, validateTimetable } from '../core/timetable.js';
import { addDays, mondayOf } from '../core/calendar.js';
import { todayKey } from '../core/dates.js';

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_TEXT = 100;   // limite d'édition (titre, matière, enseignant, salle) ; ne s'applique pas aux données déjà stockées
const FIELDS = ['day', 'start', 'end', 'title', 'subj', 'teacher', 'room', 'rule'];

// Vraie date « YYYY-MM-DD » (le format seul laisserait passer 2026-02-31). Jour de la semaine : 1 = lundi … 7 = dimanche.
function realDate(k) {
  if (typeof k !== 'string' || !KEY.test(k)) return null;
  const d = new Date(k + 'T12:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== k ? null : d;
}
export function weekdayOf(k) { const d = realDate(k); return d ? ((d.getUTCDay() + 6) % 7) + 1 : null; }
// Première date à partir de `fromKey` (incluse) qui tombe le jour `day` : sert à proposer une date d'ancrage valide (écran E5.6d).
export function alignAnchor(day, fromKey) {
  const d = realDate(fromKey);
  if (!d || !Number.isInteger(day) || day < 1 || day > 7) return null;
  const shift = (day - weekdayOf(fromKey) + 7) % 7;
  d.setUTCDate(d.getUTCDate() + shift);
  return d.toISOString().slice(0, 10);
}

const clone = (x) => JSON.parse(JSON.stringify(x));
const text = (v) => (typeof v === 'string' ? v.trim() : v);
let COUNTER = 0;
export function newCourseId(table, now = Date.now()) {
  const used = new Set((Array.isArray(table?.courses) ? table.courses : []).map(c => c?.id));
  let id;
  do { id = `u${Number(now).toString(36)}${(COUNTER++).toString(36)}`; } while (used.has(id));
  return id;
}

// Règle saisie ou stockée → règle stockée (ou null = chaque semaine). Renvoie { rule } ou { problem }.
function normalizeRule(r, previous) {
  if (r === null || r === undefined) return { rule: null };
  if (typeof r !== 'object' || Array.isArray(r)) return { problem: 'règle invalide' };
  if (r.kind === 'weekly') return { rule: null };
  if (r.kind === 'biweekly') return { rule: { type: 'every', anchor: r.anchor, days: 14 } };
  if (r.kind === 'until') return { rule: { type: 'until', date: r.date } };
  if (r.type === 'every') return { rule: { type: 'every', anchor: r.anchor, days: r.days } };
  if (r.type === 'until') return { rule: { type: 'until', date: r.date } };
  if (r.type === 'indexParity') {
    // jamais créée ici : seulement la même règle, déjà stockée sur ce cours
    return previous && JSON.stringify(previous) === JSON.stringify(r) ? { rule: clone(r) } : { problem: 'règle « parité des semaines » non modifiable ici' };
  }
  return { problem: 'type de règle inconnu' };
}

// Contrôles propres à l'édition d'UN cours (en plus de validateTimetable) : textes, vraies dates, ancre du bon jour.
function courseProblems(c) {
  const bad = [];
  for (const k of ['title', 'subj']) if (typeof c[k] === 'string' && c[k].length > MAX_TEXT) bad.push(`${k === 'title' ? 'titre' : 'matière'} trop long`);
  for (const k of ['teacher', 'room']) if (typeof c[k] === 'string' && c[k].length > MAX_TEXT) bad.push(`${k === 'teacher' ? 'enseignant' : 'salle'} trop long`);
  const r = c.rule;
  if (r && r.type === 'every') {
    if (!realDate(r.anchor)) bad.push('date d’ancrage invalide');
    else if (weekdayOf(r.anchor) !== c.day) bad.push('date d’ancrage : pas le jour du cours');
    if (!Number.isInteger(r.days) || r.days < 7 || r.days % 7 !== 0) bad.push('répétition : multiple de 7 jours attendu');
  }
  if (r && r.type === 'until' && !realDate(r.date)) bad.push('date de fin invalide');
  return bad;
}

// Construit le cours stocké à partir d'une saisie (champs nettoyés : espaces retirés, enseignant / salle vides omis).
function buildCourse(id, input, previous) {
  const unknown = Object.keys(input).filter(k => !FIELDS.includes(k));
  if (unknown.length) return { problems: ['champ inconnu'] };
  const c = { id, day: input.day, start: input.start, end: input.end, title: text(input.title), subj: text(input.subj) };
  for (const k of ['teacher', 'room']) { const v = text(input[k]); if (v) c[k] = v; else if (v != null && typeof v !== 'string') c[k] = v; }
  const nr = normalizeRule(input.rule, previous?.rule);
  if (nr.problem) return { problems: [nr.problem] };
  if (nr.rule) c.rule = nr.rule;
  return { course: c };
}

const verdict = (t, extra = []) => {
  const v = validateTimetable(t);
  const problems = [...extra, ...(v.ok ? [] : v.problems)];
  return { ok: problems.length === 0, problems };
};
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const refuse = (problems) => ({ ok: false, timetable: null, problems });
const noCourses = (table) => !isObj(table) || !Array.isArray(table.courses);

export function addCourse(table, input, opts = {}) {
  if (noCourses(table)) return refuse(['table : liste de cours attendue']);
  if (!isObj(input)) return refuse(['cours : objet attendu']);
  const id = opts.id || newCourseId(table, opts.now);
  const b = buildCourse(id, input, null);
  if (b.problems) return refuse(b.problems);
  if (table.courses.some(c => c.id === id)) return refuse(['identifiant déjà utilisé']);
  const next = clone(table);
  next.courses.push(b.course);
  const v = verdict(next, courseProblems(b.course));
  return v.ok ? { ok: true, timetable: next, id, problems: [] } : refuse(v.problems);
}

// `patch` : seuls les champs présents changent ; `rule: null` = chaque semaine ; `teacher: ''` / `room: ''` = effacer. L'identifiant ne change jamais.
export function updateCourse(table, id, patch) {
  if (noCourses(table)) return refuse(['table : liste de cours attendue']);
  if (!isObj(patch)) return refuse(['modification : objet attendu']);
  const i = table.courses.findIndex(c => c.id === id);
  if (i < 0) return refuse(['cours inconnu']);
  const old = table.courses[i];
  const merged = { day: old.day, start: old.start, end: old.end, title: old.title, subj: old.subj, teacher: old.teacher, room: old.room, rule: old.rule ?? null };
  for (const k of Object.keys(patch)) merged[k] = patch[k];   // un champ inconnu (ou `id`) est refusé par buildCourse
  const b = buildCourse(id, merged, old);
  if (b.problems) return refuse(b.problems);
  const next = clone(table);
  next.courses[i] = b.course;
  const v = verdict(next, courseProblems(b.course));
  return v.ok ? { ok: true, timetable: next, id, problems: [] } : refuse(v.problems);
}

export function removeCourse(table, id) {
  if (noCourses(table)) return refuse(['table : liste de cours attendue']);
  const i = table.courses.findIndex(c => c.id === id);
  if (i < 0) return refuse(['cours inconnu']);
  const next = clone(table);
  next.courses.splice(i, 1);
  const v = verdict(next);
  return v.ok ? { ok: true, timetable: next, id, problems: [] } : refuse(v.problems);
}

// ── Enregistrement : UNE écriture, refus sans écriture ──────────────────────────────────────────────────────────────────────────────
// Renvoie { ok:true, timetable, startsOn, unchanged? } ou { ok:false, reason: 'invalid' | 'write' | 'limit', problems }  (limit : MAX_EPOCHS époques archivées déjà atteint).
//   startsOn = lundi à partir duquel la modification s'applique (null : profil sans historique, la table est remplacée) ; unchanged = rien n'a changé, rien n'a été écrit.
// L'ordre des refus : table invalide (aucune lecture de la base) → écriture. La lecture de l'historique impossible compte comme « historique » (le passé est protégé).
let TODAY = () => todayKey();
export function setTodayProvider(fn) { TODAY = typeof fn === 'function' ? fn : () => todayKey(); }   // tests : date du jour injectable
export const todayNow = () => TODAY();   // E5.7c : même date du jour pour l'annulation d'une époque
const withoutPast = (t) => { const c = clone(t); delete c.past; return c; };
const sameTable = (a, b) => JSON.stringify(withoutPast(a)) === JSON.stringify(withoutPast(b));
export async function saveTimetable(next) {
  const v = validateTimetable(next);
  if (!v.ok) return { ok: false, reason: 'invalid', problems: v.problems };
  let toWrite = clone(next), startsOn = null;
  if (await hasHistory()) {
    const cur = getTimetable(), past = clone(cur.past || []);
    if (sameTable(next, cur)) return { ok: true, timetable: clone(cur), startsOn: null, unchanged: true };
    startsOn = addDays(mondayOf(TODAY()), 7);
    const last = past.length ? past[past.length - 1].until : null;
    if (last !== null && last > startsOn) return { ok: false, reason: 'invalid', problems: ['date : une époque commence déjà plus tard'] };   // horloge reculée : on ne touche à rien
    if (last !== startsOn && past.length >= MAX_EPOCHS) return { ok: false, reason: 'limit', problems: [] };
    if (last !== startsOn) past.push({ until: startsOn, table: withoutPast(cur) });   // sinon : l'époque en cours n'a pas encore commencé, elle est remplacée
    else if (sameTable(next, past[past.length - 1].table)) past.pop();                // …et si on retrouve la table d'avant : plus d'époque (retour exact, comme D73)
    toWrite = withoutPast(next);
    if (past.length) toWrite.past = past;
    const v2 = validateTimetable(toWrite);
    if (!v2.ok) return { ok: false, reason: 'invalid', problems: v2.problems };
  }
  try { await dbPut('meta', { key: 'timetable', value: toWrite }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  const r = setTimetable(toWrite);
  return r.ok ? { ok: true, timetable: toWrite, startsOn } : { ok: false, reason: 'invalid', problems: r.problems };
}

// Table active (valeurs d'avant comprises) copiée pour l'édition : on part toujours de ce que la personne voit.
export const editableTimetable = () => clone(getTimetable());

export async function saveResult(result) {   // E5.6c : partagé avec features/availability-edit.js (même enregistrement, même refus)
  if (!result.ok) return { ok: false, reason: 'invalid', problems: result.problems };
  const s = await saveTimetable(result.timetable);
  return s.ok ? { ok: true, id: result.id, timetable: s.timetable, startsOn: s.startsOn, ...(s.unchanged ? { unchanged: true } : {}) } : s;
}
export const addCourseAndSave = (input, opts) => saveResult(addCourse(editableTimetable(), input, opts));
export const updateCourseAndSave = (id, patch) => saveResult(updateCourse(editableTimetable(), id, patch));
export const removeCourseAndSave = (id) => saveResult(removeCourse(editableTimetable(), id));
