// Préréglages de calendrier (E5.5). Module PUR : aucune écriture, aucune base de données. Il construit un `meta.calendar` (format de core/calendar.js)
// à partir d'un préréglage ; l'écriture et l'activation sont dans core/calendar-load.js › applyCalendarPreset.
//
// Préréglages :
//   zone-a | zone-b | zone-c : calendrier scolaire 2026-2027 (métropole). Dates relevées sur service-public.gouv.fr (fiche A18563,
//                              « Découvrez les dates des vacances scolaires 2026-2027 », arrêté du 22 octobre 2025). Rien n'est saisi par la personne.
//   semestres                : deux semestres aux dates saisies par la personne (aucune date nationale : chaque établissement fixe les siennes).
//   libre                    : année et vacances aux dates saisies par la personne.
// Convention des dates (identique à core/calendar.js) : vacances `from` = 1er jour (le samedi, après les cours), `to` = DERNIER jour de vacances
// (la veille de la reprise). Ici les données gardent la date de REPRISE officielle (`reprise`) et `to` en est déduit.
// Aucun mode de semaine (révisions / concours / allégé), aucun repos, aucune période « dynamique » : ils sont propres à une prépa, pas à un préréglage.
import { addDays, dateKey, parseKey, validateCalendar } from './calendar.js';

const SCHOOL = {
  source: 'service-public.gouv.fr A18563 (arrêté du 22/10/2025, calendrier scolaire 2026-2027)',
  year: { from: '2026-09-01', to: '2027-07-03' },   // rentrée mardi 1er septembre 2026 ; vacances d'été à partir du samedi 3 juillet 2027 (après les cours)
  common: [
    { name: 'Toussaint', from: '2026-10-17', reprise: '2026-11-02' },
    { name: 'Noël', from: '2026-12-19', reprise: '2027-01-04' }
  ],
  zones: {
    A: [{ name: 'Hiver', from: '2027-02-13', reprise: '2027-03-01' }, { name: 'Printemps', from: '2027-04-10', reprise: '2027-04-26' }],
    B: [{ name: 'Hiver', from: '2027-02-20', reprise: '2027-03-08' }, { name: 'Printemps', from: '2027-04-17', reprise: '2027-05-03' }],
    C: [{ name: 'Hiver', from: '2027-02-06', reprise: '2027-02-22' }, { name: 'Printemps', from: '2027-04-03', reprise: '2027-04-19' }]
  },
  // Jours fériés de la période tombant un jour de semaine (fêtes légales, art. L. 3133-1 du Code du travail ; dates 2027 : service-public.gouv.fr F2405)
  // + vendredi 7 mai 2027 : « pas de classe » dans les zones A, B et C (service-public.gouv.fr A18563).
  holidays: [
    { date: '2026-11-11', name: 'Armistice' }, { date: '2026-12-25', name: 'Noël' },
    { date: '2027-01-01', name: 'Jour de l\u2019an' }, { date: '2027-03-29', name: 'Lundi de Pâques' },
    { date: '2027-05-06', name: 'Ascension' }, { date: '2027-05-07', name: 'Pont de l\u2019Ascension' },
    { date: '2027-05-17', name: 'Lundi de Pentecôte' }
  ]
};

const PRESETS = [
  { id: 'zone-a', label: 'Zone A · 2026-2027', kind: 'zone', zone: 'A', needs: [] },
  { id: 'zone-b', label: 'Zone B · 2026-2027', kind: 'zone', zone: 'B', needs: [] },
  { id: 'zone-c', label: 'Zone C · 2026-2027', kind: 'zone', zone: 'C', needs: [] },
  { id: 'semestres', label: 'Deux semestres', kind: 'semestres', needs: ['s1Start', 's1End', 's2Start', 's2End'] },
  { id: 'libre', label: 'Calendrier libre', kind: 'libre', needs: ['yearStart', 'yearEnd'] }
];

export const calendarPresetSource = () => SCHOOL.source;
// Liste publique (copie : l'appelant ne peut pas modifier les données).
export const calendarPresets = () => PRESETS.map(p => ({ id: p.id, label: p.label, kind: p.kind, needs: p.needs.slice() }));

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (k) => typeof k === 'string' && KEY.test(k) && dateKey(parseKey(k)) === k;

// Cohérence d'un calendrier (pur) : en plus de validateCalendar (format) — dates réelles, vacances / jours fériés / emploi du temps / repos dans l'année,
// vacances sans chevauchement. Ne modifie rien. N'est PAS appelé par le chargeur : un calendrier déjà enregistré n'est jamais refusé pour cette raison.
export function checkCalendarCoherence(cal) {
  const f = validateCalendar(cal);
  if (!f.ok) return f;
  const bad = [], P = cal.periods;
  P.forEach((p, i) => {
    if (!isRealDate(p.from)) bad.push(`#${i} : date de début irréelle`);
    if (p.to !== undefined && !isRealDate(p.to)) bad.push(`#${i} : date de fin irréelle`);
  });
  if (bad.length) return { ok: false, problems: bad };
  const year = P.find(p => p.type === 'year');
  const inYear = (p) => p.from >= year.from && p.to <= year.to;
  for (const p of P) {
    if (['timetable', 'vacation', 'holiday', 'rest'].includes(p.type) && !inYear(p)) bad.push(`${p.type}${p.name ? ' « ' + p.name + ' »' : ''} hors de l'année`);
  }
  const vac = P.filter(p => p.type === 'vacation').sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  for (let i = 1; i < vac.length; i++) if (vac[i].from <= vac[i - 1].to) bad.push(`vacances qui se chevauchent : « ${vac[i - 1].name} » et « ${vac[i].name} »`);
  return { ok: bad.length === 0, problems: bad };
}

const fail = (...problems) => ({ ok: false, calendar: null, problems });
const base = (from, to) => [{ type: 'year', from, to }, { type: 'timetable', from, to }];
const vacationOf = (v) => ({ type: 'vacation', name: v.name, from: v.from, to: v.to });

// Construit un calendrier valide à partir d'un préréglage. Renvoie { ok, calendar, problems } ; `calendar` est null si refusé. Pur.
export function buildCalendarFromPreset(id, opts) {
  const preset = typeof id === 'string' ? PRESETS.find(p => p.id === id) : null;
  if (!preset) return fail('préréglage inconnu');
  const o = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  let periods;
  if (preset.kind === 'zone') {
    const vac = [...SCHOOL.common, ...SCHOOL.zones[preset.zone]].map(v => ({ name: v.name, from: v.from, to: addDays(v.reprise, -1) }));
    periods = [
      ...base(SCHOOL.year.from, SCHOOL.year.to),
      ...vac.map(vacationOf),
      ...SCHOOL.holidays.map(h => ({ type: 'holiday', name: h.name, from: h.date, to: h.date }))
    ];
  } else if (preset.kind === 'semestres') {
    for (const k of preset.needs) if (!isRealDate(o[k])) return fail(`${k} : date manquante ou irréelle`);
    if (!(o.s1Start <= o.s1End)) return fail('le 1er semestre finit avant son début');
    if (!(o.s1End < o.s2Start)) return fail('le 2e semestre doit commencer après la fin du 1er');
    if (!(o.s2Start <= o.s2End)) return fail('le 2e semestre finit avant son début');
    periods = base(o.s1Start, o.s2End);
    const gapFrom = addDays(o.s1End, 1), gapTo = addDays(o.s2Start, -1);
    if (gapFrom <= gapTo) periods.push({ type: 'vacation', name: 'Entre les semestres', from: gapFrom, to: gapTo });
  } else {
    for (const k of preset.needs) if (!isRealDate(o[k])) return fail(`${k} : date manquante ou irréelle`);
    if (!(o.yearStart <= o.yearEnd)) return fail('l\u2019année finit avant son début');
    periods = base(o.yearStart, o.yearEnd);
    if (o.vacations !== undefined) {
      if (!Array.isArray(o.vacations) || o.vacations.length > 12) return fail('vacances : liste de 12 au plus attendue');
      for (const v of o.vacations) {
        if (!v || typeof v !== 'object' || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 40) return fail('vacances : nom de 1 à 40 caractères attendu');
        if (!isRealDate(v.from) || !isRealDate(v.to) || v.to < v.from) return fail('vacances : dates réelles attendues (début ≤ fin)');
        periods.push({ type: 'vacation', name: v.name.trim(), from: v.from, to: v.to });
      }
    }
  }
  const calendar = { version: 1, periods };
  const c = checkCalendarCoherence(calendar);
  return c.ok ? { ok: true, calendar, problems: [] } : fail(...c.problems);
}
