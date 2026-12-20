// Préférences de l'utilisateur (meta `userPrefs`) : sport suivi ou non, gamification (v5, à venir).
// `sport` = false : plus d'onglet Sport, plus de compétence sport (Dextérité), plus de quête de sorties ni de malus associé.
// Les données déjà enregistrées ne sont jamais supprimées : elles sont seulement masquées.
import { dbGet, dbPut } from '../core/db.js';
import { hasPrograms, defaultWho, programNow, programs } from '../core/timetable.js';   // E5.3 : programmes de colles lus dans meta.timetable
import { refreshSingleEpoch } from './model.js';
import { nativeIcon } from './focus.js';

const KEY = 'userPrefs';
// hours : null = horaires d'origine ; sinon 7 jours (lundi → dimanche) { bed, end } en minutes depuis minuit (bed peut dépasser 1440).
// colles : false = emploi du temps de la classe sans les colles du groupe 8.
// theme : 'dark' (par défaut) | 'light'. planColors : couleurs du planning choisies par l'utilisateur (clé = catégorie).
const DEFAULTS = { v: 1, sport: true, gamify: true, onboarded: false, hours: null, colles: true, who: '', theme: 'dark', palette: 'cuivre', deadline: true, timer: false, focus: { on: false, awake: true, remind: true, profile: 'moderate', strict: false, allowed: [] }, planColors: {}, planColorsPal: null, periodTemplate: null, periodDays: {} };
// Planning simplifié des vacances et révisions : blocs { start, end, kind: 'work' | 'pause' } ; hors blocs = soirée libre (ni affichée ni comptée).
// periodTemplate : modèle commun à toutes ces périodes (null = modèle par défaut) ; periodDays : blocs propres à une date.
// Base « classique » proposée tant que la personne n'a rien réglé (modifiable à tout moment : Planning › toucher « Travail prévu »).
export const DEFAULT_PERIOD_BLOCKS = [
  { start: '08:00', end: '12:00', kind: 'work' },
  { start: '12:00', end: '14:00', kind: 'pause' },
  { start: '14:00', end: '16:00', kind: 'work' }
];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const validBlocks = (b) => Array.isArray(b) && b.every(x => x && TIME_RE.test(x.start) && TIME_RE.test(x.end) && x.start < x.end && (x.kind === 'work' || x.kind === 'pause')) ? b.map(x => ({ start: x.start, end: x.end, kind: x.kind })).sort((a, c) => a.start.localeCompare(c.start)) : null;
export const DEFAULT_HOURS = () => [22 * 60, 22 * 60, 22 * 60, 22 * 60, 22 * 60, 17 * 60 + 30, 18 * 60].map(end => ({ bed: 23 * 60 + 30, end }))   // fins de travail d'origine du planning;
let cache = null;

const cleanFocus = (v) => ({ on: v?.on === true, awake: v?.awake !== false, remind: v?.remind !== false, profile: ['light', 'moderate', 'strict', 'custom'].includes(v?.profile) ? v.profile : 'moderate', strict: v?.strict === true, allowed: Array.isArray(v?.allowed) ? [...new Set(v.allowed.filter(x => typeof x === 'string' && x))].slice(0, 200) : [] });   // Mode Focus (features/focus.js)
const clean = (v) => ({ ...DEFAULTS, ...(v || {}), v: 1, sport: v?.sport !== false, gamify: v?.gamify !== false, colles: v?.colles !== false, who: typeof v?.who === 'string' && (programs()[v.who] || !hasPrograms()) ? v.who : defaultWho(), hours: Array.isArray(v?.hours) && v.hours.length === 7 ? v.hours : null, theme: v?.theme === 'light' ? 'light' : 'dark', palette: typeof v?.palette === 'string' ? v.palette : 'cuivre', deadline: v?.deadline !== false, timer: v?.timer === true, focus: cleanFocus(v?.focus), planColors: (v?.planColors && typeof v.planColors === 'object') ? v.planColors : {}, planColorsPal: typeof v?.planColorsPal === 'string' ? v.planColorsPal : null, periodTemplate: validBlocks(v?.periodTemplate), periodDays: Object.fromEntries(Object.entries(v?.periodDays || {}).map(([k, b]) => [k, validBlocks(b)]).filter(([, b]) => b)) });

export async function loadPrefs() { if (!cache) cache = clean((await dbGet('meta', KEY))?.value); return cache; }
export const prefsNow = () => cache || (cache = clean(null));
export const sportOn = () => prefsNow().sport;
// Programme de colles choisi (identifiant d'un programme de meta.timetable ; vide si le profil n'en a aucun).
export const colleProgramNow = () => programNow(prefsNow().who);
export const gamifyOn = () => prefsNow().gamify;
export const deadlineOn = () => prefsNow().deadline;
export const timerOn = () => prefsNow().timer;   // D199

export async function savePrefs(patch) {
  cache = clean({ ...prefsNow(), ...patch });
  await dbPut('meta', { key: KEY, value: cache });
  if ('sport' in patch) await refreshSingleEpoch().catch(() => {});   // modèle migré à une seule époque : e0 suit le choix du sport
  applyPrefsToShell();
  return cache;
}

// Thème : posé sur <html data-theme>, recopié dans localStorage (lu par index.html avant l'affichage : pas de flash).
export const themeNow = () => prefsNow().theme;
export function applyTheme(t = themeNow()) {
  const light = t === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  try { localStorage.setItem('dailyup-theme', light ? 'light' : 'dark'); } catch {}
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? (window.DUPalette ? window.DUPalette.tint('#FFFDF9') : '#FFFDF9') : '#121212');
}

// Couleurs du planning : catégories modifiables (cours, colle, DS, temps libre) + « autre » pour les créneaux ajoutés.
export const PLAN_CATS = [
  { key: 'cours', label: 'Cours', def: '#8C8579' },
  { key: 'td', label: 'TD', def: '#B5703B' },
  { key: 'colle', label: 'Oral', def: '#C8814A' },
  { key: 'ds',    label: 'Examen', def: '#D95F36' },
  { key: 'echeance', label: 'Échéance', def: '#E3B089' },
  { key: 'pause', label: 'Pause repas', def: '#7A7468' },
  { key: 'libre', label: 'Temps libre', def: '#6F6859' },
  { key: 'autre', label: 'Autre', def: '#B0705A' }
];
export const PLAN_SWATCHES = ['#8C8579', '#C8814A', '#D95F36', '#B5703B', '#E3B089', '#B0705A', '#9C6335', '#C8975A', '#6F6859', '#B8453A'];
// Une couleur choisie à la main n'est valable que pour la palette où elle a été choisie (planColorsPal) : changer de palette, ou
// une ancienne couleur enregistrée sans palette, retombe sur les couleurs du thème (sinon l'Agenda garde les teintes de l'ancien thème).
const customPlanColor = (key) => (prefsNow().planColorsPal && prefsNow().planColorsPal === window.DUPalette?.current()) ? prefsNow().planColors?.[key] : null;
export const planColor = (key) => customPlanColor(key) || ({ ds: 'ds', echeance: 'or', autre: 'lettres' }[key] && window.DUPalette?.role({ ds: 'ds', echeance: 'or', autre: 'lettres' }[key])) || (key === 'ds' && '#D95F36') || (window.DUPalette?.tint(PLAN_CATS.find(c => c.key === key)?.def || '#8C8579')) || '#8C8579';
export function applyPlanColors() {
  const st = document.documentElement.style;
  for (const c of PLAN_CATS) st.setProperty(`--ev-${c.key}`, planColor(c.key));
}

// Onglet Sport masqué quand le sport est désactivé (le routeur ignore les onglets masqués).
export function applyPrefsToShell() {
  document.querySelectorAll('.tab[data-route="sport"]').forEach(t => { t.hidden = !sportOn(); });
  applyTheme();
  if (window.DUPalette && window.DUPalette.current() !== prefsNow().palette) { window.DUPalette.apply(prefsNow().palette); location.reload(); return; }   // palette des préférences ≠ celle affichée : on recolore tout
  nativeIcon(prefsNow().palette);
  applyPlanColors();
}

// Coucher choisi (tutoriel) pour le SOIR du jour `dateKey` (YYYY-MM-DD), en minutes depuis minuit (peut dépasser 1440). Sans réglage : 23h30.
export function bedMinFor(dateKey) {
  const h = prefsNow().hours;
  if (!h) return 23 * 60 + 30;
  return h[(new Date(dateKey + 'T12:00:00').getDay() + 6) % 7]?.bed ?? 23 * 60 + 30;
}
// Fin de travail choisie (tutoriel) pour le jour `dateKey`, en minutes depuis minuit. Sans réglage : fins d'origine du planning.
export function endMinFor(dateKey) {
  const h = prefsNow().hours || DEFAULT_HOURS();
  return h[(new Date(dateKey + 'T12:00:00').getDay() + 6) % 7]?.end ?? 22 * 60;
}
export function bedLabelFor(dateKey) {
  const m = bedMinFor(dateKey) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
}

// Blocs du planning simplifié pour une date : réglage du jour, sinon modèle commun, sinon modèle par défaut.
export const periodBlocksFor = (dateKey) => prefsNow().periodDays?.[dateKey] || prefsNow().periodTemplate || DEFAULT_PERIOD_BLOCKS;
