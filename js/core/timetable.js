// Emploi du temps en données (E5.3). Module pur (seule dépendance : core/calendar.js, pur lui aussi). Dates = clés « YYYY-MM-DD ».
// L'emploi du temps est une DONNÉE (meta.timetable, chargée en mémoire au démarrage par features/timetable-load.js) ; l'API reste SYNCHRONE.
// Sans emploi du temps chargé (avant le chargeur, meta.timetable absent ou invalide) : VALEURS D'AVANT (planning-data.js converti), actives dès l'import du module,
// pour qu'aucun ordre d'appel ne puisse changer le comportement (objectifs de travail et notes dépendent du temps libre). Seul import de données personnelles : la version publique reçoit un fichier de même interface qui renvoie une table VIDE (E5.4).
//
// Format meta.timetable = {
//   version: 1,
//   courses:   [ { id, day (1 = lundi … 7), start, end, title, subj, teacher?, room?, rule? } ],
//       rule (absente = chaque semaine) :
//         { type: 'every', anchor: date, days: n }      une semaine sur deux = days 14, à partir de la date d'ancrage
//         { type: 'until', date }                        jusqu'à cette date incluse
//         { type: 'indexParity', key, last }             semaines numérotées de parité propre au programme (programme[key] = 0 ou 1), jusqu'à last + parité
//   weekStarts: [ lundis des semaines numérotées (index = numéro de semaine du planning des DS et des colles) ],
//   ds:        { day, start, approxEnd, byIndex: [ { title, hours | null } | null, … ] }   (indexé comme weekStarts)
//   colleSlots:{ code: { day | null, start | null, teacher, room | null, subject, note? } },
//   programs:  { id: { label, group, itcParity (0|1), rotation: { index: [codes] }, slots?: { code: { champs remplacés } } } }
//   dayRules?: [ 7 jours (0 = lundi … 6 = dimanche) : { work: [ [début, fin], … ], pauses: [ [début, fin], … ] } ]   (E5.6a) plages de travail et pauses repas ; absent = valeurs d'avant (DEFAULT_DAY_RULES)
//   colleTitles?: { matière: titre }   (E5.6a) titre affiché d'une colle selon sa matière ; absent = valeurs d'avant, matière par matière
//   past?: [ { until: lundi, table: <emploi du temps sans `past`> } ]   (E5.7a) ÉPOQUES passées, triées par `until` croissant : une semaine dont le lundi est AVANT `until`
//       se lit dans la première `table` dont `until` est postérieur ; toute autre semaine se lit dans la table elle-même (l'époque en cours). Absent = une seule époque (comportement d'avant).
// }
import { diffDays } from './calendar.js';
import { legacyTimetable } from '../features/planning-data.js';

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const isInt = (n) => Number.isInteger(n);
const str = (s) => typeof s === 'string' && s.length > 0;

// ── Disponibilités (E5.6a) : plages de travail, pauses repas, titres de colles ───────────────────────────────────────────────────────
// Valeurs d'avant (anciennes constantes en dur de features/planning.js) : actives tant que meta.timetable n'a pas de `dayRules` / `colleTitles`.
// Génériques (aucun nom, aucune donnée personnelle) : présentes aussi dans la version publique.
const EVE = ['18:30', '19:30'];
export const DEFAULT_DAY_RULES = Object.freeze([
  { work: [['08:00', '12:00'], ['12:30', '18:30'], ['19:30', '22:00']], pauses: [['12:00', '12:30'], EVE] },   // lundi
  { work: [['08:00', '12:00'], ['13:00', '18:30'], ['19:30', '22:00']], pauses: [['12:00', '13:00'], EVE] },   // mardi
  { work: [['08:00', '12:00'], ['13:00', '18:30'], ['19:30', '22:00']], pauses: [['12:00', '13:00'], EVE] },   // mercredi
  { work: [['08:00', '13:00'], ['14:00', '18:30'], ['19:30', '22:00']], pauses: [['13:00', '14:00'], EVE] },   // jeudi
  { work: [['08:00', '12:00'], ['12:30', '18:30'], ['19:30', '22:00']], pauses: [['12:00', '12:30'], EVE] },   // vendredi
  { work: [['08:00', '12:00'], ['13:30', '17:30']], pauses: [['12:00', '13:30'], ['19:30', '21:30']] },        // samedi
  { work: [['08:00', '12:00'], ['13:30', '18:00']], pauses: [['12:00', '13:30'], ['19:00', '20:00']] }         // dimanche
]);
export const DEFAULT_COLLE_TITLES = Object.freeze({ 'Mathématiques': 'Colle de maths', 'Physique': 'Colle de physique', 'Anglais': 'Colle d\u2019anglais', 'Français': 'Colle de français' });

// Liste de plages « HH:MM » valide : début < fin, triées, sans chevauchement.
const rangesOk = (a) => Array.isArray(a) && a.every(r => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string' && TIME.test(r[0]) && typeof r[1] === 'string' && TIME.test(r[1]) && r[0] < r[1])
  && a.every((r, i) => i === 0 || a[i - 1][1] <= r[0]);
export function validateDayRules(d) {
  if (!Array.isArray(d) || d.length !== 7) return false;
  return d.every(x => x && typeof x === 'object' && !Array.isArray(x) && rangesOk(x.work) && rangesOk(x.pauses));
}
const toM = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const RULES_CACHE = new WeakMap();

export const EMPTY_PROGRAM = Object.freeze({ label: '', group: null, itcParity: 0, rotation: Object.freeze({}), slots: Object.freeze({}) });

// Valide un emploi du temps ; renvoie { ok, problems }. Ne modifie rien. `problems` ne contient jamais de valeur d'utilisateur.
export function validateTimetable(t) {
  const bad = [];
  if (!t || typeof t !== 'object' || t.version !== 1) return { ok: false, problems: ['format'] };
  if (!Array.isArray(t.courses)) bad.push('courses : tableau attendu');
  if (!Array.isArray(t.weekStarts)) bad.push('weekStarts : tableau attendu');
  if (!t.colleSlots || typeof t.colleSlots !== 'object' || Array.isArray(t.colleSlots)) bad.push('colleSlots : objet attendu');
  if (!t.programs || typeof t.programs !== 'object' || Array.isArray(t.programs)) bad.push('programs : objet attendu');
  if (bad.length) return { ok: false, problems: bad };

  const ids = new Set();
  t.courses.forEach((c, i) => {
    if (!c || typeof c !== 'object') { bad.push(`cours #${i} : pas un objet`); return; }
    if (!str(c.id) || ids.has(c.id)) bad.push(`cours #${i} : identifiant manquant ou en double`); else ids.add(c.id);
    if (!isInt(c.day) || c.day < 1 || c.day > 7) bad.push(`cours #${i} : jour invalide`);
    if (typeof c.start !== 'string' || !TIME.test(c.start) || typeof c.end !== 'string' || !TIME.test(c.end) || c.start >= c.end) bad.push(`cours #${i} : horaires invalides`);
    if (!str(c.title) || !str(c.subj)) bad.push(`cours #${i} : titre ou matière manquant`);
    for (const k of ['teacher', 'room']) if (c[k] != null && typeof c[k] !== 'string') bad.push(`cours #${i} : ${k} invalide`);
    const r = c.rule;
    if (r != null) {
      if (typeof r !== 'object' || Array.isArray(r)) bad.push(`cours #${i} : règle invalide`);
      else if (r.type === 'every') { if (typeof r.anchor !== 'string' || !KEY.test(r.anchor) || !isInt(r.days) || r.days < 1) bad.push(`cours #${i} : règle « every » invalide`); }
      else if (r.type === 'until') { if (typeof r.date !== 'string' || !KEY.test(r.date)) bad.push(`cours #${i} : règle « until » invalide`); }
      else if (r.type === 'indexParity') { if (!str(r.key) || !isInt(r.last) || r.last < 0) bad.push(`cours #${i} : règle « indexParity » invalide`); }
      else bad.push(`cours #${i} : type de règle inconnu`);
    }
  });

  const seen = new Set();
  t.weekStarts.forEach((d, i) => {
    if (typeof d !== 'string' || !KEY.test(d)) bad.push(`weekStarts #${i} : date invalide`);
    else { if (seen.has(d)) bad.push(`weekStarts #${i} : date en double`); seen.add(d); if (new Date(d + 'T12:00:00').getDay() !== 1) bad.push(`weekStarts #${i} : pas un lundi`); }
  });
  for (let i = 1; i < t.weekStarts.length; i++) if (typeof t.weekStarts[i] === 'string' && typeof t.weekStarts[i - 1] === 'string' && t.weekStarts[i] <= t.weekStarts[i - 1]) { bad.push('weekStarts : ordre croissant attendu'); break; }

  if (t.ds != null) {
    const d = t.ds;
    if (typeof d !== 'object' || !isInt(d.day) || d.day < 1 || d.day > 7 || typeof d.start !== 'string' || !TIME.test(d.start) || typeof d.approxEnd !== 'string' || !TIME.test(d.approxEnd) || !Array.isArray(d.byIndex)) bad.push('ds : format invalide');
    else {
      if (d.byIndex.length > t.weekStarts.length) bad.push('ds : plus d\u2019entrées que de semaines');
      d.byIndex.forEach((x, i) => { if (x !== null && (!x || typeof x !== 'object' || !str(x.title) || !(x.hours === null || (typeof x.hours === 'number' && x.hours > 0 && x.hours < 12)))) bad.push(`ds #${i} : entrée invalide`); });
    }
  }

  const slotOk = (s, full) => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    if ('day' in s && s.day !== null && !(isInt(s.day) && s.day >= 1 && s.day <= 7)) return false;
    if ('start' in s && s.start !== null && !(typeof s.start === 'string' && TIME.test(s.start))) return false;
    for (const k of ['teacher', 'room', 'note', 'subject']) if (k in s && s[k] !== null && typeof s[k] !== 'string') return false;
    return !full || str(s.subject);
  };
  for (const [code, s] of Object.entries(t.colleSlots)) if (!slotOk(s, true)) bad.push('colleSlots : créneau invalide');
  for (const [id, p] of Object.entries(t.programs)) {
    if (!id || !p || typeof p !== 'object') { bad.push('programs : programme invalide'); continue; }
    if (!str(p.label)) bad.push('programs : nom manquant');
    if (!(p.group === null || p.group === undefined || isInt(p.group))) bad.push('programs : groupe invalide');
    if (p.itcParity !== 0 && p.itcParity !== 1) bad.push('programs : parité invalide');
    if (!p.rotation || typeof p.rotation !== 'object' || Array.isArray(p.rotation)) { bad.push('programs : rotation invalide'); continue; }
    for (const [idx, codes] of Object.entries(p.rotation)) {
      if (!/^\d+$/.test(idx) || !Array.isArray(codes)) { bad.push('programs : rotation invalide'); continue; }
      if (!seen.has(t.weekStarts[+idx]) ) bad.push('programs : rotation sur une semaine inconnue');
      for (const c of codes) if (!Object.prototype.hasOwnProperty.call(t.colleSlots, c)) bad.push('programs : colle inconnue');
    }
    if (p.slots != null) {
      if (typeof p.slots !== 'object' || Array.isArray(p.slots)) bad.push('programs : créneaux propres invalides');
      else for (const [code, s] of Object.entries(p.slots)) if (!Object.prototype.hasOwnProperty.call(t.colleSlots, code) || !slotOk(s, false)) bad.push('programs : créneau propre invalide');
    }
  }
  if (t.dayRules != null && !validateDayRules(t.dayRules)) bad.push('dayRules : 7 jours de plages valides attendus');
  if (t.colleTitles != null) {
    if (typeof t.colleTitles !== 'object' || Array.isArray(t.colleTitles) || !Object.values(t.colleTitles).every(str)) bad.push('colleTitles : objet de titres attendu');
  }
  if (t.past != null) {
    if (!Array.isArray(t.past)) bad.push('past : tableau attendu');
    else {
      let prev = '';
      t.past.forEach((e, i) => {
        if (!e || typeof e !== 'object' || Array.isArray(e)) { bad.push(`past #${i} : pas un objet`); return; }
        const okDate = typeof e.until === 'string' && KEY.test(e.until) && new Date(e.until + 'T12:00:00').getDay() === 1;
        if (!okDate) bad.push(`past #${i} : date de fin invalide (un lundi attendu)`);
        else { if (e.until <= prev) bad.push(`past #${i} : ordre croissant attendu`); prev = e.until; }
        if (!e.table || typeof e.table !== 'object' || Array.isArray(e.table)) bad.push(`past #${i} : table manquante`);
        else if ('past' in e.table) bad.push(`past #${i} : une époque ne contient pas d\u2019époques`);
        else if (!validateTimetable(e.table).ok) bad.push(`past #${i} : table invalide`);
      });
    }
  }
  return { ok: bad.length === 0, problems: bad };
}

// Emploi du temps actif en mémoire. CUSTOM = table chargée depuis meta.timetable ; sinon valeurs d'avant (DEFAULT, calculées une fois).
let CUSTOM = null, DEFAULT = null;
export const emptyTimetable = () => ({ version: 1, courses: [], weekStarts: [], ds: null, colleSlots: {}, programs: {} });
export function setTimetable(raw) {
  const v = validateTimetable(raw);
  if (!v.ok) return v;
  CUSTOM = JSON.parse(JSON.stringify(raw));   // copie : l'appelant ne peut plus modifier la table active
  return v;
}
export function resetTimetable() { CUSTOM = null; }   // retour aux valeurs d'avant
const BASE = () => CUSTOM || DEFAULT || (DEFAULT = JSON.parse(JSON.stringify(legacyTimetable())));
// E5.7c : nombre maximal d'époques ARCHIVÉES (D79, valeur proposée, à valider) ; atteint, une nouvelle époque est refusée (reason « limit ») ; une époque déjà archivée n'est jamais supprimée.
export const MAX_EPOCHS = 20;
// E5.7a : table qui s'applique à la semaine dont le lundi est `monday` (époques passées de `past`, sinon l'époque en cours). Sans `past` : toujours la table active.
export function tableAt(monday, base = BASE()) {
  if (typeof monday !== 'string' || !Array.isArray(base.past)) return base;
  for (const e of base.past) if (monday < e.until) return e.table;
  return base;
}
// Table lue par les accesseurs ci-dessous : celle de la semaine « en vue » (withTimetableAt), sinon l'époque en cours.
let VIEW = null;
const T = () => tableAt(VIEW);
// Lit l'emploi du temps tel qu'il était pour la semaine `monday` pendant `fn` (SYNCHRONE : une fonction asynchrone est refusée, le contexte ne doit jamais fuir).
export function withTimetableAt(monday, fn) {
  const before = VIEW;
  VIEW = monday;
  try {
    const r = fn();
    if (r && typeof r.then === 'function') throw new Error('withTimetableAt : fonction synchrone attendue');
    return r;
  } finally { VIEW = before; }
}
export const getTimetable = () => BASE();   // époque en cours (avec ses `past`) : sert à l'édition
export const isDefaultTimetable = () => CUSTOM === null;

export const courses = () => T().courses || [];
export const weekStarts = () => T().weekStarts || [];
export function weekIndexOf(monday) { const i = (tableAt(monday).weekStarts || []).indexOf(monday); return i < 0 ? null : i; }
export const dsConfig = () => T().ds || null;
export const dsAt = (idx) => T().ds?.byIndex?.[idx] || null;
export const colleSlots = () => T().colleSlots || {};
export const programs = () => T().programs || {};

// E5.6a : plages de travail / pauses (en MINUTES, 7 jours) et titre d'une colle. Valeurs d'avant si la table n'en a pas.
export function dayRules() {
  const src = T().dayRules || DEFAULT_DAY_RULES;
  let r = RULES_CACHE.get(src);
  if (!r) { r = src.map(d => ({ work: d.work.map(([a, b]) => [toM(a), toM(b)]), pauses: d.pauses.map(([a, b]) => [toM(a), toM(b)]) })); RULES_CACHE.set(src, r); }
  return r;
}
export const colleTitleFor = (subject) => T().colleTitles?.[subject] ?? DEFAULT_COLLE_TITLES[subject] ?? (subject ? `Colle de ${String(subject).toLowerCase()}` : 'Colle');

export const hasPrograms = () => Object.keys(programs()).length > 0;
// Programme par défaut : le premier de la table (E5.4 : plus aucun identifiant écrit en dur) ; chaîne vide si aucun (profil sans programme).
export const defaultWho = () => Object.keys(programs())[0] || '';
export const programNow = (who) => { const p = programs(); return p[who] || p[defaultWho()] || EMPTY_PROGRAM; };
// Créneau d'une colle pour un programme : créneau de base, champs propres au programme par-dessus.
export const colleSlotFor = (code, program) => ({ ...colleSlots()[code], ...(program?.slots?.[code] || {}) });

// Un cours a-t-il lieu ce jour-là ? (`date` = le jour du cours, `monday` = lundi de la semaine, `program` = programme de l'élève)
export function courseActiveOn(c, date, monday, program) {
  const r = c.rule;
  if (!r) return true;
  if (r.type === 'every') return diffDays(date, r.anchor) % r.days === 0;
  if (r.type === 'until') return date <= r.date;
  if (r.type === 'indexParity') {
    const i = weekIndexOf(monday), par = program?.[r.key] ?? 0;
    return i !== null && i % 2 === par && i <= r.last + par;
  }
  return true;
}
