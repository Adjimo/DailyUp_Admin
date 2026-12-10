// Écran « Calendrier » (E5.6f-1) : logique PURE (aucun écran, aucune écriture, aucune lecture de la base).
// Préréglages → liste lisible ; calendrier actif → résumé (année, vacances, jours fériés) ; saisie du formulaire → options pour
// `buildCalendarFromPreset` ; aperçu d'un préréglage sans l'appliquer ; messages de refus. Les messages ne contiennent JAMAIS de valeur saisie
// (ni date, ni nom de vacances). L'application reste `applyCalendarPreset` (core/calendar-load.js) : seule écriture, refusée avec un historique (D66, D97).
import { calendarPresets, buildCalendarFromPreset } from '../core/calendar-presets.js';
import { dateLabel } from './timetable-view.js';

export const MAX_VACATIONS = 12;       // même limite que le constructeur (core/calendar-presets.js)
export const MAX_NAME = 40;
export const HISTORY_LOCK_MESSAGE = 'Le calendrier ne peut plus changer : tu as déjà des données.';
export const SOURCE_NOTE = 'Dates des zones : 2026-2027 seulement.';
const KEY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

const FIELD_LABELS = Object.freeze({
  s1Start: 'Début du 1er semestre', s1End: 'Fin du 1er semestre', s2Start: 'Début du 2e semestre', s2End: 'Fin du 2e semestre',
  yearStart: 'Début de l’année', yearEnd: 'Fin de l’année'
});
const HINTS = Object.freeze({
  'zone-a': 'Vacances officielles de la zone A.', 'zone-b': 'Vacances officielles de la zone B.', 'zone-c': 'Vacances officielles de la zone C.',
  semestres: 'Tu donnes les dates de tes deux semestres.', libre: 'Tu donnes l’année et tes propres vacances.'
});

// Liste des préréglages pour l'écran : `fields` = champs de date à saisir ({ key, label }), `vacations` = vacances nommées saisissables (libre seulement).
export function presetChoices() {
  return calendarPresets().map((p) => ({
    id: p.id, label: p.label, kind: p.kind, hint: HINTS[p.id] || '',
    fields: p.needs.map((key) => ({ key, label: FIELD_LABELS[key] || key })),
    vacations: p.id === 'libre'
  }));
}

// D186 : liste de RÉGIONS (la zone A, B ou C en est déduite). Source : education.gouv.fr, page « Calendrier scolaire », section « Depuis 1996 »
// (arrêté du 21 janvier 2014) : zone A = Besançon, Bordeaux, Clermont-Ferrand, Dijon, Grenoble, Limoges, Lyon, Poitiers ; zone B = Aix-Marseille, Amiens, Lille,
// Nancy-Metz, Nantes, Nice, Normandie, Orléans-Tours, Reims, Rennes, Strasbourg ; zone C = Créteil, Montpellier, Paris, Toulouse, Versailles. Chaque région
// administrative ne contient que des académies d'UNE seule zone. Corse (calendrier propre) et outre-mer : « Mes propres dates ». Aucune date ici.
export const REGIONS = Object.freeze([
  { id: 'ara', label: 'Auvergne-Rhône-Alpes', academies: ['Clermont-Ferrand', 'Grenoble', 'Lyon'], zone: 'zone-a' },
  { id: 'bfc', label: 'Bourgogne-Franche-Comté', academies: ['Besançon', 'Dijon'], zone: 'zone-a' },
  { id: 'bre', label: 'Bretagne', academies: ['Rennes'], zone: 'zone-b' },
  { id: 'cvl', label: 'Centre-Val de Loire', academies: ['Orléans-Tours'], zone: 'zone-b' },
  { id: 'ges', label: 'Grand Est', academies: ['Nancy-Metz', 'Reims', 'Strasbourg'], zone: 'zone-b' },
  { id: 'hdf', label: 'Hauts-de-France', academies: ['Amiens', 'Lille'], zone: 'zone-b' },
  { id: 'idf', label: 'Île-de-France', academies: ['Créteil', 'Paris', 'Versailles'], zone: 'zone-c' },
  { id: 'nor', label: 'Normandie', academies: ['Normandie'], zone: 'zone-b' },
  { id: 'naq', label: 'Nouvelle-Aquitaine', academies: ['Bordeaux', 'Limoges', 'Poitiers'], zone: 'zone-a' },
  { id: 'occ', label: 'Occitanie', academies: ['Montpellier', 'Toulouse'], zone: 'zone-c' },
  { id: 'pdl', label: 'Pays de la Loire', academies: ['Nantes'], zone: 'zone-b' },
  { id: 'paca', label: 'Provence-Alpes-Côte d’Azur', academies: ['Aix-Marseille', 'Nice'], zone: 'zone-b' }
]);
export const ZONE_LETTER = Object.freeze({ 'zone-a': 'A', 'zone-b': 'B', 'zone-c': 'C' });
export const OWN_DATES_HINT = 'Corse, outre-mer ou autre calendrier : saisis tes propres dates.';
export const regionChoices = () => REGIONS.map((r) => ({ ...r, academies: [...r.academies], zoneLetter: ZONE_LETTER[r.zone], hint: r.academies.join(', ') }));
export const zoneOfRegion = (id) => { const r = REGIONS.find((x) => x.id === id); return r ? r.zone : null; };

// Calendrier (forme stockée { version, periods }) → résumé lisible. Ne modifie rien ; une entrée étrange donne un résumé vide, jamais une erreur.
export function calendarSummary(cal) {
  const P = isObj(cal) && Array.isArray(cal.periods) ? cal.periods.filter(isObj) : [];
  const year = P.find((p) => p.type === 'year') || null;
  const range = (p) => (p.from === p.to ? dateLabel(p.from, true) : `${dateLabel(p.from)} – ${dateLabel(p.to, true)}`);
  const vacations = P.filter((p) => p.type === 'vacation').sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    .map((p) => ({ name: String(p.name ?? ''), from: p.from, to: p.to, label: `${p.name ?? ''} : ${range(p)}` }));
  const holidays = P.filter((p) => p.type === 'holiday').length;
  // `special` : semaines propres à une prépa (révisions, concours, repos…) : visibles pour que la personne sache ce qu'elle remplace.
  const special = P.filter((p) => ['rest', 'mode', 'dynamic'].includes(p.type)).length;
  return {
    year: year ? { from: year.from, to: year.to, label: `${dateLabel(year.from, true)} – ${dateLabel(year.to, true)}` } : null,
    vacations, holidays, special
  };
}

// Saisie du formulaire (texte) → options du constructeur. Retire les blancs, ignore les lignes de vacances entièrement vides, ne contrôle PAS les dates
// (le constructeur le fait : une seule validation). `form` = { <champ>: 'AAAA-MM-JJ', vacations: [{ name, from, to }] }.
export function formToOptions(id, form) {
  const f = isObj(form) ? form : {};
  const preset = presetChoices().find((p) => p.id === id);
  if (!preset) return {};
  const o = {};
  for (const fd of preset.fields) o[fd.key] = str(f[fd.key]);
  if (preset.vacations) {
    const rows = Array.isArray(f.vacations) ? f.vacations : [];
    o.vacations = rows.filter(isObj).map((v) => ({ name: str(v.name), from: str(v.from), to: str(v.to) })).filter((v) => v.name || v.from || v.to);
  }
  return o;
}

// Raison du refus du constructeur → message FIXE (les textes du constructeur citent des noms de vacances saisis : jamais renvoyés tels quels).
export function problemMessage(problems) {
  const t = Array.isArray(problems) ? problems.join(' | ') : '';
  if (/inconnu/.test(t)) return 'Ce calendrier n’existe pas.';
  if (/manquante ou irréelle|irréelle|dates réelles/.test(t)) return 'Une date est manquante ou n’existe pas. Vérifie les dates.';
  if (/chevauchent/.test(t)) return 'Deux vacances se chevauchent. Change leurs dates.';
  if (/hors de l'année|hors de l’année/.test(t)) return 'Une période sort de l’année. Change ses dates.';
  if (/12 au plus/.test(t)) return `Au plus ${MAX_VACATIONS} vacances.`;
  if (/nom de 1 à 40/.test(t)) return `Chaque vacances a un nom de 1 à ${MAX_NAME} caractères.`;
  if (/finit avant|après la fin/.test(t)) return 'Les dates doivent se suivre : début, puis fin.';
  return 'Ce calendrier n’est pas valable. Vérifie les dates.';
}

// Aperçu d'un préréglage SANS l'appliquer : { ok, summary, message }. `message` est vide quand c'est valable.
export function previewPreset(id, form) {
  const b = buildCalendarFromPreset(id, formToOptions(id, form));
  return b.ok ? { ok: true, summary: calendarSummary(b.calendar), message: '' } : { ok: false, summary: null, message: problemMessage(b.problems) };
}

// Résultat d'`applyCalendarPreset` → message (vide = succès). 'history' = D97 (écran en lecture seule).
export function applyMessage(result) {
  if (result && result.ok) return '';
  const r = result && result.reason;
  if (r === 'history') return HISTORY_LOCK_MESSAGE;
  if (r === 'write') return 'Le calendrier n’a pas pu être enregistré. Rien n’a changé.';
  if (r === 'invalid') return problemMessage(result.problems);
  return 'Le calendrier n’a pas pu être changé. Rien n’a changé.';
}

// Une date de saisie plausible pour un champ natif de date (rien d'autre n'est vérifié ici).
export const looksLikeDate = (v) => typeof v === 'string' && KEY.test(v.trim());
