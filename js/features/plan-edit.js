// E4.4 — Plan de séances de la semaine : édition (logique, sans écran ; l'écran est pages/sport.js › planCard).
// Règles (D12, D35, D36, D47) : le plan de la semaine EN COURS est modifiable tant qu'aucun plan n'est enregistré pour elle et qu'aucune activité n'est saisie cette semaine ;
// verrou dès le premier enregistrement ou la première activité (sports.js › weekPlanLocked). Semaines passées : lecture seule.
// Plan proposé pour la semaine suivante = plan de la dernière semaine planifiée avant, sinon plan par défaut de l'époque (sports.js › planForWeek).
// Rien n'est écrit tant que la personne n'enregistre pas : afficher le plan n'écrit jamais (pas de verrou posé à l'affichage).
import { planForWeek, setWeekPlan, loadSportPlans, saveSportPlans, planTotal } from './sports.js';
import { dbAllLive } from '../core/db.js';

export const MAX_PER_SPORT = 7;   // même plafond que « sorties course » (RUNS_GOAL_MAX)
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export const nextMonday = (mondayKey) => addDays(mondayKey, 7);

// Modifications d'un plan en cours d'édition (pures : renvoient un NOUVEAU plan ou { ok:false, reason }).
export function planAdd(planned, sport, catalog = null) {
  if (catalog && !catalog.has(sport)) return { ok: false, reason: 'unknown-sport' };
  if (planned[sport]) return { ok: false, reason: 'already' };
  if (catalog?.maxSports != null && Object.keys(planned).length >= catalog.maxSports) return { ok: false, reason: 'too-many-sports' };
  return { ok: true, plan: { ...planned, [sport]: 1 } };
}
export function planStep(planned, sport, delta) {
  if (!planned[sport]) return { ok: false, reason: 'absent' };
  const n = planned[sport] + delta;
  if (n > MAX_PER_SPORT) return { ok: false, reason: 'max' };
  if (n < 1) return { ok: false, reason: 'min' };   // pour retirer un sport : planRemove
  return { ok: true, plan: { ...planned, [sport]: n } };
}
export function planRemove(planned, sport) {
  if (!planned[sport]) return { ok: false, reason: 'absent' };
  const plan = { ...planned }; delete plan[sport];
  return { ok: true, plan };
}

// D47 — vrai si au moins une activité (toute activité : sortie, randonnée, séance) est datée dans la semaine de `mondayKey`. Pur.
export function hasActivityInWeek(activities, mondayKey) {
  const end = addDays(mondayKey, 6);
  return (activities || []).some(a => { const d = String(a?.date || '').slice(0, 10); return d >= mondayKey && d <= end; });
}

// Vue pour l'écran : semaine en cours (modifiable ou verrouillée, D47) et semaine suivante (modifiable), sans rien écrire.
// `activities` : activités connues (par défaut : celles de la base, lecture seule).
export async function weekPlansView(epoch, todayMonday, plans = null, activities = null) {
  const all = plans || await loadSportPlans();
  const acts = activities || await dbAllLive('activities');
  const cur = planForWeek(all, epoch, todayMonday, todayMonday, { hasActivity: hasActivityInWeek(acts, todayMonday) });
  const nxtKey = nextMonday(todayMonday);
  const nxt = planForWeek(all, epoch, nxtKey, todayMonday);
  return { current: { monday: todayMonday, ...cur, editable: !cur.locked }, next: { monday: nxtKey, ...nxt, total: planTotal(nxt.planned) }, plans: all };
}

// Enregistre le plan d'une semaine : UNE écriture (meta.sportPlans). Refus (semaine passée, semaine en cours déjà planifiée ou déjà entamée, plan vide, sport inconnu…) : rien n'est écrit.
// L'état « activité saisie cette semaine » est relu dans la base au moment d'enregistrer (jamais déduit de l'affichage).
export async function savePlanForWeek(catalog, mondayKey, planned, todayMonday) {
  if (!planTotal(planned)) return { ok: false, reason: 'empty' };
  const plans = await loadSportPlans();
  const hasActivity = mondayKey === todayMonday && hasActivityInWeek(await dbAllLive('activities'), mondayKey);
  const r = setWeekPlan(plans, mondayKey, planned, todayMonday, catalog, { hasActivity });
  if (!r.ok) return r;
  await saveSportPlans(r.plans);
  return r;
}
