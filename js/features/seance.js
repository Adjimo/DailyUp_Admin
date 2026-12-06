// E4.3 — Saisie « Séance » (sports autres que la course) : construction, contrôle, enregistrement, modification, suppression.
// Aucun écran ici (l'écran est dans pages/sport.js › openSeance) : tout est testable sans navigateur (tests/e4_3_seance.mjs).
// Une séance est une activité { id, date, sport, type:'seance', metrics:{…}, name, … } :
//  · `sport` = id du catalogue (jamais 'course' : la course garde sa saisie actuelle, inchangée) ;
//  · `metrics` = seulement les métriques du sport (catalogue : sports.js › metricsOf), valeurs numériques > 0 ;
//  · champs de compatibilité (distanceKm, elevGain, duration, avgPace, points…) pour que l'historique et les statistiques existants ne plantent pas ;
//  · aucun XP (xpAwarded 0) : le moteur d'XP est coupé en v4 (E3).
// Une séance compte comme UNE séance du sport dans le plan de la semaine (caracs.js › doneBySport lit `sport`).
import { dbGet, dbPut, dbDelete } from '../core/db.js';

const LIMITS = { min: 1440, km: 1000, m: 10000, kg: 1000, n: 100000 };   // plafonds de saisie par unité (anti-faute de frappe)
const labelFr = (x) => (x?.label && typeof x.label === 'object' ? x.label.fr : x?.label) || '';

// Champs à saisir pour un sport : métriques du catalogue, sauf les métriques calculées (allure). [] si le sport est inconnu ou est la course.
export function seanceFields(catalog, sport) {
  if (!catalog?.has(sport) || sport === 'course') return [];
  return catalog.metricsOf(sport).filter(m => !m.derived).map(m => ({
    id: m.id, label: labelFr(m), unit: m.unit,
    kind: m.unit === '1–10' ? 'scale' : (m.unit === 'n' ? 'count' : 'decimal')
  }));
}

// Sports proposés dans « Séance » : tout le catalogue sauf la course.
export const seanceSports = (catalog) => [...catalog.sports.values()].filter(s => s.id !== 'course').map(s => ({ id: s.id, label: labelFr(s), family: s.family }));

// Valeurs saisies (texte ou nombre) → { metrics } ; une case vide est ignorée. Virgule décimale acceptée.
export function parseValues(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (v === '' || v == null) continue;
    const x = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    out[k] = x;
  }
  return out;
}

// Contrôle : '' si tout va bien, sinon un message court en français.
export function checkSeance(catalog, { sport, date, values }, today) {
  if (!catalog?.has(sport) || sport === 'course') return 'Choisis un sport.';
  if (!date) return 'Choisis une date.';
  if (today && date > today) return 'La date ne peut pas être dans le futur.';
  const fields = seanceFields(catalog, sport), v = parseValues(values);
  for (const k of Object.keys(v)) if (!fields.some(f => f.id === k)) return 'Champ inconnu pour ce sport.';
  let any = false;
  for (const f of fields) {
    if (!(f.id in v)) continue;
    const x = v[f.id];
    if (!Number.isFinite(x) || x < 0) return `${f.label} : entre un nombre positif.`;
    if (f.kind === 'scale') { if (x !== 0 && (!Number.isInteger(x) || x < 1 || x > 10)) return `${f.label} : entre un nombre de 1 à 10.`; }
    else if (f.kind === 'count') { if (!Number.isInteger(x)) return `${f.label} : entre un nombre entier.`; if (x > LIMITS.n) return `${f.label} : valeur trop grande.`; }
    else if (x > (LIMITS[f.unit] ?? LIMITS.n)) return `${f.label} : valeur trop grande.`;
    if (x > 0 && f.kind !== 'scale') any = true;
  }
  if (!any) return 'Entre au moins une valeur (durée, séries, distance…).';
  return '';
}

// Séance → activité enregistrable. Lance une erreur si checkSeance refuse (jamais d'enregistrement invalide).
export function buildSeance(catalog, { sport, date, values, id }, today = null) {
  const err = checkSeance(catalog, { sport, date, values }, today);
  if (err) throw new Error(err);
  const v = parseValues(values), metrics = {};
  for (const f of seanceFields(catalog, sport)) if (v[f.id] > 0) metrics[f.id] = Math.round(v[f.id] * 100) / 100;
  const iso = new Date(date + 'T12:00:00').toISOString();
  const km = metrics.distance || 0, dMin = metrics.duree || 0;
  return {
    id: id || 'act-' + Date.now(), date: iso, sport, type: 'seance', manual: true, metrics,
    name: `${labelFr(catalog.get(sport))} · ${date.slice(8, 10)}/${date.slice(5, 7)}`,
    points: [], distance: Math.round(km * 1000), distanceKm: km, elevGain: metrics.denivele || 0, elevLoss: 0,
    duration: Math.round(dMin * 60), avgPace: km > 0 && dMin > 0 ? Math.round(dMin * 60 / km) : 0, avgSpeed: km > 0 && dMin > 0 ? Math.round(km / (dMin / 60) * 10) / 10 : 0,
    splits: [], intervals: null, xpAwarded: 0, skillsAwarded: {}
  };
}

// Résumé affichable d'une séance : « 45 min · 4 séries · 10 répétitions · 60 kg » (sans l'effort si absent).
export function seanceSummary(catalog, activity) {
  const m = activity?.metrics || {};
  return catalog.metricsOf(activity?.sport).filter(x => !x.derived && m[x.id] > 0).map(x => `${m[x.id]} ${x.unit === 'n' || x.unit === '1–10' ? labelFr(x).toLowerCase() : x.unit}`).join(' · ');
}

// ── Persistance (store activities) ──
export async function saveSeance(activity) { await dbPut('activities', activity); return activity; }
export async function updateSeance(catalog, id, patch, today = null) {
  const cur = await dbGet('activities', id);
  if (!cur || cur.type !== 'seance') throw new Error('Séance introuvable.');
  const next = buildSeance(catalog, {
    id, sport: patch.sport ?? cur.sport, date: patch.date ?? cur.date.slice(0, 10),
    values: patch.values ?? cur.metrics
  }, today);
  await dbPut('activities', next);
  return next;
}
export async function removeSeance(id) {
  const cur = await dbGet('activities', id);
  if (!cur || cur.type !== 'seance') return false;
  await dbDelete('activities', id);
  return true;
}
