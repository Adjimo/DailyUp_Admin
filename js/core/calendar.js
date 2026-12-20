// Calendrier scolaire et périodes de l'année (E5.1). Module pur : aucune dépendance. Dates = clés « YYYY-MM-DD ».
// Les périodes sont des DONNÉES (meta.calendar, chargées en mémoire au démarrage par core/calendar-load.js) ; l'API reste
// SYNCHRONE. Sans meta.calendar (avant migration, ou données invalides) : calendrier générique (zone B) SANS périodes de prépa ; celles-ci sont écrites dans meta.calendar pour une filière MP*.

export const pad2 = (n) => String(n).padStart(2, '0');
export const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
export function diffDays(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pa[0], pa[1] - 1, pa[2]) - Date.UTC(pb[0], pb[1] - 1, pb[2])) / 86400000);
}
// Lundi (clé) de la semaine contenant la date `k`.
export function mondayOf(k) { const d = parseKey(k); d.setDate(d.getDate() - ((d.getDay() || 7) - 1)); return dateKey(d); }

// ── Valeurs par défaut = anciennes constantes MP* (2026-2027, zone B) ────────
const D = {
  SCHOOL_START: '2026-09-01', EDT_END: '2027-03-28', YEAR_END: '2027-07-03',
  REVISION_START: '2027-03-29', CONCOURS_START: '2027-04-12', ALLEGE_START: '2027-05-10',
  REST_FROM: '2027-04-11', PERIOD_FROM: '2026-11-16',
  VACATIONS: [
    { name: 'Toussaint', from: '2026-10-17', to: '2026-11-01' },
    { name: 'Noël',      from: '2026-12-19', to: '2027-01-03' },
    { name: 'Hiver',     from: '2027-02-20', to: '2027-03-07' },
    { name: 'Printemps', from: '2027-04-17', to: '2027-05-02' }
  ],
  HOLIDAYS: [
    { date: '2026-11-11', name: 'Armistice' }, { date: '2026-12-25', name: 'Noël' },
    { date: '2027-01-01', name: 'Jour de l\u2019an' }, { date: '2027-03-29', name: 'Lundi de Pâques' },
    { date: '2027-05-06', name: 'Ascension' }, { date: '2027-05-17', name: 'Lundi de Pentecôte' }
  ]
};

// Format meta.calendar : { version: 1, periods: [ { type, from, to?, name?, mode?, label? } ] }
//   year       : année scolaire (from = 1er jour, to = dernier jour de l'année)
//   timetable  : période de l'emploi du temps fixe
//   vacation   : { name, from, to } ; holiday : { name, from = to = date }
//   mode       : { mode: 'revision' | 'concours' | 'allege', from } — mode des semaines dont le lundi est ≥ from (le plus récent gagne)
//   rest       : { label, from, to } jours de repos (aucun objectif) ; dynamic : { from } début des périodes « simplifiées »
// Périodes propres à la prépa à concours (révisions, concours, repos, période « simplifiée ») : NE FONT PAS partie du calendrier par défaut.
// Elles sont écrites dans meta.calendar (la sauvegarde de la personne) seulement pour une filière listée ici ; elles s'affichent ensuite comme avant.
// PC : à ajouter plus tard (dates de concours propres à la filière).
export const PREPA_CONCOURS_FORMATIONS = ['cpge-mp'];
const PREPA_TYPES = ['mode', 'rest', 'dynamic'];
export const hasPrepaPeriods = (cal) => !!cal && Array.isArray(cal.periods) && cal.periods.some(p => PREPA_TYPES.includes(p.type));
const clone = (o) => JSON.parse(JSON.stringify(o));

// Calendrier générique (année, vacances zone B, jours fériés) : aucun mode de semaine, aucun repos, aucune période « dynamique ».
export function defaultCalendar() {
  const P = [
    { type: 'year', from: D.SCHOOL_START, to: D.YEAR_END },
    { type: 'timetable', from: D.SCHOOL_START, to: D.YEAR_END },
    ...D.VACATIONS.map(v => ({ type: 'vacation', name: v.name, from: v.from, to: v.to })),
    ...D.HOLIDAYS.map(h => ({ type: 'holiday', name: h.name, from: h.date, to: h.date }))
  ];
  return { version: 1, periods: P };
}
// Calendrier MP* d'avant (révisions 29/03, concours 12/04, allégé 10/05, repos, période dynamique, emploi du temps jusqu'au 28/03).
export function mpCalendar() {
  const P = defaultCalendar().periods.filter(p => p.type !== 'timetable');
  P.splice(1, 0, { type: 'timetable', from: D.SCHOOL_START, to: D.EDT_END });
  P.push(
    { type: 'mode', mode: 'revision', from: D.REVISION_START },
    { type: 'mode', mode: 'concours', from: D.CONCOURS_START },
    { type: 'mode', mode: 'allege', from: D.ALLEGE_START },
    { type: 'rest', label: 'Concours', from: D.REST_FROM, to: addDays(D.ALLEGE_START, -1) },
    { type: 'dynamic', from: D.PERIOD_FROM }
  );
  return { version: 1, periods: P };
}
// Retire les périodes de prépa d'un calendrier (copie) ; l'emploi du temps court jusqu'à la fin de l'année.
export function withoutPrepaPeriods(cal) {
  const c = clone(cal), yr = c.periods.find(p => p.type === 'year');
  c.periods = c.periods.filter(p => !PREPA_TYPES.includes(p.type));
  const tt = c.periods.find(p => p.type === 'timetable');
  if (tt && yr) tt.to = yr.to;
  return c;
}
// Ajoute (ou remet) les périodes de prépa MP* à un calendrier (copie), vacances et fériés du calendrier conservés.
export function withPrepaPeriods(cal) {
  const mp = mpCalendar().periods, c = clone(cal);
  c.periods = c.periods.filter(p => !PREPA_TYPES.includes(p.type) && p.type !== 'timetable');
  c.periods.splice(1, 0, clone(mp.find(p => p.type === 'timetable')));
  c.periods.push(...clone(mp.filter(p => PREPA_TYPES.includes(p.type))));
  return c;
}
// Change le calendrier de base (ex. une autre zone) en gardant les périodes de prépa du calendrier actuel `cur` s'il en a.
export function carryPrepaPeriods(next, cur) {
  if (!hasPrepaPeriods(cur)) return next;
  const c = clone(next);
  c.periods = c.periods.filter(p => !PREPA_TYPES.includes(p.type) && p.type !== 'timetable');
  const tt = cur.periods.find(p => p.type === 'timetable');
  if (tt) c.periods.splice(1, 0, clone(tt));
  c.periods.push(...clone(cur.periods.filter(p => PREPA_TYPES.includes(p.type))));
  return c;
}

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const MODES = ['revision', 'concours', 'allege'];
// Valide un calendrier ; renvoie { ok, problems }. Ne modifie rien.
export function validateCalendar(cal) {
  const bad = [];
  if (!cal || typeof cal !== 'object' || cal.version !== 1 || !Array.isArray(cal.periods)) return { ok: false, problems: ['format'] };
  const count = {};
  cal.periods.forEach((p, i) => {
    if (!p || typeof p !== 'object') { bad.push(`#${i} : pas un objet`); return; }
    count[p.type] = (count[p.type] || 0) + 1;
    if (!['year', 'timetable', 'vacation', 'holiday', 'mode', 'rest', 'dynamic'].includes(p.type)) { bad.push(`#${i} : type inconnu`); return; }
    if (typeof p.from !== 'string' || !KEY.test(p.from)) bad.push(`#${i} : from invalide`);
    if (p.type !== 'mode' && p.type !== 'dynamic' && (typeof p.to !== 'string' || !KEY.test(p.to) || p.to < p.from)) bad.push(`#${i} : to invalide`);
    if (p.type === 'mode' && !MODES.includes(p.mode)) bad.push(`#${i} : mode inconnu`);
    if ((p.type === 'vacation' || p.type === 'holiday') && typeof p.name !== 'string') bad.push(`#${i} : nom manquant`);
  });
  if (count.year !== 1) bad.push('exactement 1 période « year » attendue');
  if (count.timetable !== 1) bad.push('exactement 1 période « timetable » attendue');
  if ((count.dynamic || 0) > 1) bad.push('au plus 1 période « dynamic »');
  return { ok: bad.length === 0, problems: bad };
}

// Calendrier actif en mémoire (structure dérivée, lecture synchrone).
let CAL = null;
function derive(cal) {
  const P = cal.periods, of = (t) => P.filter(p => p.type === t);
  return {
    raw: cal,
    year: of('year')[0], tt: of('timetable')[0],
    vacations: of('vacation'),
    holidays: of('holiday'),
    modes: of('mode').slice().sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0)),   // le plus récent d'abord
    rests: of('rest'),
    dynFrom: of('dynamic')[0]?.from || '0000-01-01'
  };
}
// Active un calendrier. Invalide → refusé (le calendrier actif ne change pas) et renvoie la liste des problèmes.
export function setCalendar(cal) {
  const v = validateCalendar(cal);
  if (!v.ok) return v;
  CAL = derive(JSON.parse(JSON.stringify(cal)));
  return v;
}
export function resetCalendar() { CAL = derive(defaultCalendar()); }
export const getCalendar = () => (CAL || (resetCalendar(), CAL)).raw;
const cal = () => CAL || (resetCalendar(), CAL);

export const schoolStart = () => cal().year.from;   // 1er jour de l'année scolaire
export const yearEnd = () => cal().year.to;         // dernier jour de l'année
export const edtStart = () => cal().tt.from;
export const edtEnd = () => cal().tt.to;            // dernier jour de l'emploi du temps fixe

export const MODE_LABELS = {
  normal: '', revision: 'Révisions', concours: 'Semaine de concours', allege: 'Emploi du temps allégé'
};

export function weekMode(monday) {
  const m = cal().modes.find(p => monday >= p.from);
  return m ? m.mode : 'normal';
}

export function dayInfo(k) {
  const c = cal();
  const vac = c.vacations.find(v => k >= v.from && k <= v.to);
  const hol = c.holidays.find(h => h.from === k);
  return { vacation: vac ? vac.name : null, holiday: hol ? hol.name : null };
}

// ── Périodes à horaires particuliers ─────────────────────────────────────────
// Repos (concours) : aucun objectif de travail ; une journée de repos n'est jamais une journée de vacances.
// Vacances et révisions : planning simplifié, à partir de la 1re semaine « dynamique » (avant : historique inchangé).
export const isRestDay = (k) => cal().rests.some(r => k >= r.from && k <= r.to);
export function periodOf(k) {
  const c = cal();
  const rest = c.rests.find(r => k >= r.from && k <= r.to);
  if (rest) return { kind: 'rest', label: rest.label || 'Concours' };
  if (k < c.dynFrom) return null;
  const vac = dayInfo(k).vacation;
  if (vac) return { kind: 'simple', label: `Vacances · ${vac}` };
  if (weekMode(mondayOf(k)) === 'revision') return { kind: 'simple', label: 'Révisions' };
  return null;
}
