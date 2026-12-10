// Données statiques du planning : groupe 8, option SI (MP* lycée Malherbe 2026-2027).
// Sources : emploi du temps annuel MPET + planning des DS et des colles.
// E5.3 : ces constantes ne sont plus lues par le moteur. Elles servent UNIQUEMENT à produire `legacyTimetable()` (migration vers meta.timetable
// et valeurs par défaut des profils non migrés, via features/timetable-load.js). Données personnelles : à sortir de la version publique en E5.4.

// Jour : 1 = lundi … 6 = samedi.
// rule : null (chaque semaine) | 'tdsi' (une semaine sur deux) | 'itcTP' | 'itcCours'.
export const BASE_COURSES = [
  { id: 'lun-maths',   day: 1, start: '08:00', end: '10:00', title: 'Mathématiques', subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'lun-tipe',    day: 1, start: '10:00', end: '12:00', title: 'TIPE',          subj: 'tipe',     teacher: 'Caldara G., Pinguet A.' },
  { id: 'lun-physique',day: 1, start: '13:00', end: '15:00', title: 'Physique',      subj: 'physique', teacher: 'Caldara G.' },
  { id: 'mar-maths',   day: 2, start: '08:00', end: '10:00', title: 'Mathématiques', subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'mar-anglais', day: 2, start: '10:00', end: '12:00', title: 'Anglais',       subj: 'anglais',  teacher: 'Fontan E.' },
  { id: 'mar-francais',day: 2, start: '13:00', end: '15:00', title: 'Français',      subj: 'francais', teacher: 'Tribouillard S.' },
  { id: 'mar-tpitc',   day: 2, start: '15:00', end: '17:00', title: 'TP ITC',        subj: 'itc',      teacher: 'Le Berre A.', rule: 'itcTP' },
  { id: 'mer-tpphys',  day: 3, start: '08:00', end: '10:00', title: 'TP de physique',subj: 'tp-physique', teacher: 'Caldara G.' },
  { id: 'mer-tdmaths', day: 3, start: '10:00', end: '12:00', title: 'TD de maths',   subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'jeu-maths',   day: 4, start: '08:00', end: '10:00', title: 'Mathématiques', subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'jeu-physique',day: 4, start: '10:00', end: '13:00', title: 'Physique',      subj: 'physique', teacher: 'Caldara G.' },
  { id: 'jeu-si',      day: 4, start: '14:00', end: '15:00', title: 'Sciences industrielles', subj: 'si', teacher: 'Le Bail J.' },
  { id: 'jeu-itc',     day: 4, start: '15:00', end: '16:00', title: 'ITC',           subj: 'itc',      teacher: 'Le Berre A.', rule: 'itcCours' },
  { id: 'ven-physique',day: 5, start: '08:00', end: '10:00', title: 'Physique',      subj: 'physique', teacher: 'Caldara G.' },
  { id: 'ven-maths',   day: 5, start: '10:00', end: '12:00', title: 'Mathématiques', subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'sam-maths',   day: 6, start: '08:00', end: '10:00', title: 'Mathématiques', subj: 'maths',    teacher: 'Pinguet A.', room: 'R 032' },
  { id: 'sam-tdsi',    day: 6, start: '10:00', end: '12:00', title: 'TD de SI',      subj: 'si',       teacher: 'Le Bail J.', rule: 'tdsi' }
];

export const TDSI_ANCHOR = '2026-11-14';      // samedi avec TD de SI, puis toutes les 2 semaines
export const ITC_COURS_END = '2027-01-24';    // ITC : semestre 1 (hypothèse : jusqu'à fin janvier)
export const ITC_TP_LAST_INDEX = 14;          // TP ITC du groupe 8 (pair) : semaines paires 0 à 14
export const DS_DAY = 3;                      // mercredi
export const DS_START = '13:00';

// Lundis des semaines numérotées du planning des DS (la semaine 19 = concours blanc).
export const WEEK_STARTS = [
  '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-11-02', '2026-11-09',
  '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2027-01-04', '2027-01-11',
  '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15', '2027-03-08', '2027-03-15'
];

// Durées en heures : null = non communiquée.
const DUR = { physique: 3, maths: 3, anglais: 4, si: 2, francais: null, blanc: null };
// Un DS par index de semaine (indexé comme WEEK_STARTS ; 20 = aucun).
export const DS_BY_INDEX = [
  ['Physique', DUR.physique], ['Mathématiques (simulation)', DUR.maths], ['Français', DUR.francais],
  ['Mathématiques', DUR.maths], ['Physique', DUR.physique], ['Anglais', DUR.anglais],
  ['Mathématiques', DUR.maths], ['Français', DUR.francais], ['Physique', DUR.physique],
  ['Mathématiques', DUR.maths], ['SI', DUR.si], ['Anglais', DUR.anglais], ['Physique', DUR.physique],
  ['Français', DUR.francais], ['Mathématiques', DUR.maths], ['Physique', DUR.physique],
  ['Anglais', DUR.anglais], ['Mathématiques', DUR.maths], ['Physique', DUR.physique],
  ['Concours blanc', DUR.blanc], null
];

// Créneaux de colles (durée supposée : 1 h). day/start null = créneau personnel à choisir.
const h = (day, hour, who, room, subject) => ({ day, start: `${String(hour).padStart(2, '0')}:00`, teacher: who, room: room || null, subject });
export const COLLE_SLOTS = {
  M0: { day: 1, start: '07:20', teacher: 'M. Pinguet', room: 'R 032', subject: 'Mathématiques', note: 'Oral blanc (1er passage, lundi 7h20)' },
  M1: { day: 4, start: '07:20', teacher: 'M. Pinguet', room: 'R 032', subject: 'Mathématiques', note: 'Oral blanc (1er passage, jeudi 7h20)' },
  M2: h(1, 15, 'M. Pétel', '148', 'Mathématiques'),   M3: h(1, 16, 'M. Pétel', '148', 'Mathématiques'),
  M4: h(5, 13, 'M. Bardet', '407', 'Mathématiques'),  M5: h(5, 14, 'M. Bardet', '407', 'Mathématiques'),
  M6: h(5, 15, 'M. Bardet', '407', 'Mathématiques'),  M7: h(5, 14, 'M. Durdek', '153', 'Mathématiques'),
  M8: h(5, 15, 'M. Durdek', '153', 'Mathématiques'),  M9: h(5, 13, 'M. Fontaine', '410', 'Mathématiques'),
  M10: h(5, 14, 'M. Fontaine', '410', 'Mathématiques'), M11: h(2, 15, 'M. Pontreau', '410', 'Mathématiques'),
  M12: h(2, 16, 'M. Pontreau', '410', 'Mathématiques'), M13: h(2, 17, 'M. Pontreau', '410', 'Mathématiques'),
  P0: h(1, 15, 'M. Caldara', null, 'Physique'),    P1: h(1, 16, 'M. Caldara', null, 'Physique'),
  P2: h(4, 16, 'M. Caldara', null, 'Physique'),    P3: h(1, 17, 'M. Macquaire', null, 'Physique'),
  P4: h(2, 15, 'Mme Colombier', null, 'Physique'), P5: h(5, 14, 'M. Guillaume', null, 'Physique'),
  P6: h(5, 15, 'M. Guillaume', null, 'Physique'),
  A0: h(4, 16, 'Mme Fontan', '309', 'Anglais'),    A1: h(4, 17, 'Mme Fontan', '309', 'Anglais'),
  A2: h(5, 15, 'Mme Fontan', '148', 'Anglais'),    A3: h(1, 16, 'M. Menou', '108', 'Anglais'),
  A4: h(2, 16, 'M. Menou', '109', 'Anglais'),      A5: h(5, 13, 'Mme Zimmerman', '152', 'Anglais'),
  A6: h(5, 14, 'Mme Zimmerman', '152', 'Anglais'),
  F0: h(2, 15, 'Mme Tribouillard', null, 'Français')
};

// Rotation du groupe 8, par index de semaine (0-18, 20 ; la 19 n'a pas de colle).
export const COLLES_G8 = {
  0: ['M1', 'P3'], 1: ['M11', 'A3'], 2: ['M10', 'P6'], 3: ['M2', 'A4'], 4: ['M6', 'P1'],
  5: ['M7', 'A2', 'F0'], 6: ['M13', 'P5'], 7: ['M0', 'A4'], 8: ['M5', 'P2'], 9: ['M12', 'A6'],
  10: ['M10', 'P0'], 11: ['M7', 'A4'], 12: ['M5', 'P6'], 13: ['M3', 'A0'], 14: ['M1', 'P1'],
  15: ['M11', 'A4'], 16: ['M6', 'P3'], 17: ['M8', 'A1'], 18: ['M10', 'P4'], 20: ['M6', 'A6']
};

// Rotation du groupe 11 (Daphné Myoux, 1re de son trio : 1re plage des oraux blancs M0 = lundi 7h20, M1 = jeudi 7h20).
// Source : planning_2026-2027_5.pdf. La colle de français (F0) tombe la semaine 10.
export const COLLES_G11 = {
  0: ['M10', 'P0'], 1: ['M5', 'A1'], 2: ['M12', 'P3'], 3: ['M8', 'A6'], 4: ['M1', 'P5'],
  5: ['M2', 'A0'], 6: ['M11', 'P2'], 7: ['M6', 'A3'], 8: ['M7', 'P4'], 9: ['M10', 'A1'],
  10: ['M3', 'P5', 'F0'], 11: ['M0', 'A2'], 12: ['M13', 'P1'], 13: ['M6', 'A6'], 14: ['M7', 'P3'],
  15: ['M13', 'A3'], 16: ['M10', 'P1'], 17: ['M5', 'A2'], 18: ['M0', 'P6'], 20: ['M8', 'A4']
};

// Rotation du groupe 10 (Valentin Jehan, 2e de son trio : 2e plage des oraux blancs, M0 = mardi 7h20, M1 = samedi 7h20).
// Source : planning_2026-2027_5.pdf. La colle de français (F0) tombe la semaine 13.
export const COLLES_G10 = {
  0: ['M4', 'A2'], 1: ['M12', 'P4'], 2: ['M7', 'A5'], 3: ['M9', 'P1'], 4: ['M4', 'A3'],
  5: ['M11', 'P6'], 6: ['M0', 'A5'], 7: ['M3', 'P0'], 8: ['M8', 'A5'], 9: ['M9', 'P3'],
  10: ['M5', 'A2'], 11: ['M13', 'P4'], 12: ['M8', 'A5'], 13: ['M1', 'P2', 'F0'], 14: ['M9', 'A0'],
  15: ['M6', 'P5'], 16: ['M2', 'A5'], 17: ['M11', 'P1'], 18: ['M9', 'A1'], 20: ['M0', 'P6']
};

// Rotation du groupe 2 (Zoé Foucault, 1re de son trio : 1re plage des oraux blancs, M0 = lundi 7h20, M1 = jeudi 7h20).
// Source : planning_2026-2027_5.pdf (lecture vérifiée en rejouant le même découpage sur les groupes 8 et 11 : identique aux rotations ci-dessus).
// La colle de français (F0) tombe la semaine 1.
export const COLLES_G2 = {
  0: ['M3', 'A1'], 1: ['M6', 'P5', 'F0'], 2: ['M8', 'A6'], 3: ['M10', 'P4'], 4: ['M13', 'A2'],
  5: ['M5', 'P1'], 6: ['M1', 'A3'], 7: ['M12', 'P6'], 8: ['M2', 'A0'], 9: ['M7', 'P2'],
  10: ['M6', 'A6'], 11: ['M11', 'P3'], 12: ['M0', 'A1'], 13: ['M7', 'P4'], 14: ['M10', 'A3'],
  15: ['M5', 'P0'], 16: ['M13', 'A2'], 17: ['M3', 'P5'], 18: ['M1', 'A6'], 20: ['M5', 'P0']
};

// Programmes proposés au tutoriel : groupe, rotation de colles et parité du TP ITC (groupes pairs : semaines paires ; impairs : semaines impaires).
export const COLLE_PROGRAMS = {
  thomas: { label: 'Thomas', group: 8, rotation: COLLES_G8, itcParity: 0 },     // Thomas Bailloux, groupe 8, 1er du trio
  daphne: { label: 'Daphné', group: 11, rotation: COLLES_G11, itcParity: 1 },   // Daphné Myoux, groupe 11, 1re du trio
  zoe: { label: 'Zoé', group: 2, rotation: COLLES_G2, itcParity: 0 },           // Zoé Foucault, groupe 2, 1re du trio
  // Valentin Jehan, groupe 10, 2e du trio : les oraux blancs passent à la 2e plage (`slots` remplace le créneau de COLLE_SLOTS).
  valentin: { label: 'Valentin', group: 10, rotation: COLLES_G10, itcParity: 0,
    slots: {
      M0: { day: 2, note: 'Oral blanc (2e passage, mardi 7h20)' },
      M1: { day: 6, note: 'Oral blanc (2e passage, samedi 7h20)' }
    } }
};

// ── E5.3 : conversion des constantes ci-dessus en emploi du temps en données (format : core/timetable.js) ────────────────
// Aucune valeur n'est recalculée : chaque constante est recopiée telle quelle (le test d'or compare 24 combinaisons × 47 semaines à l'ancien moteur figé).
const RULES = {
  tdsi: { type: 'every', anchor: TDSI_ANCHOR, days: 14 },
  itcTP: { type: 'indexParity', key: 'itcParity', last: ITC_TP_LAST_INDEX },
  itcCours: { type: 'until', date: ITC_COURS_END }
};
export function legacyTimetable() {
  const t = {
    version: 1,
    courses: BASE_COURSES.map(({ rule, ...c }) => (rule ? { ...c, rule: RULES[rule] } : { ...c })),
    weekStarts: [...WEEK_STARTS],
    ds: {
      day: DS_DAY, start: DS_START, approxEnd: '17:00',
      byIndex: DS_BY_INDEX.map(d => (d ? { title: d[0] === 'Concours blanc' ? d[0] : `DS ${d[0]}`, hours: d[1] || null } : null))
    },
    colleSlots: Object.fromEntries(Object.entries(COLLE_SLOTS).map(([k, v]) => [k, { ...v }])),
    programs: Object.fromEntries(Object.entries(COLLE_PROGRAMS).map(([id, p]) => [id, {
      label: p.label, group: p.group, itcParity: p.itcParity,
      rotation: Object.fromEntries(Object.entries(p.rotation).map(([i, codes]) => [i, [...codes]])),
      ...(p.slots ? { slots: Object.fromEntries(Object.entries(p.slots).map(([k, v]) => [k, { ...v }])) } : {})
    }]))
  };
  return JSON.parse(JSON.stringify(t));   // données pures (même forme qu'après un aller-retour par la base)
}
