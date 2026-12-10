// E4.4 — Plan de séances de la semaine : édition (logique, sans écran ; l'écran est pages/sport.js › planCard).
// Règles (D12, D35, D36, D47) : le plan de la semaine EN COURS est modifiable tant qu'aucun plan n'est enregistré pour elle et qu'aucune activité n'est saisie cette semaine ;
// verrou dès le premier enregistrement ou la première activité (sports.js › weekPlanLocked). Semaines passées : lecture seule.
// Plan proposé pour la semaine suivante = plan de la dernière semaine planifiée avant, sinon plan par défaut de l'époque (sports.js › planForWeek).
// Rien n'est écrit tant que la personne n'enregistre pas : afficher le plan n'écrit jamais (pas de verrou posé à l'affichage).
import { hiddenSports, getSportCatalog, weekPlanLocked, planForWeek, setWeekPlan, reviseWeekPlan, loadSportPlans, saveSportPlans, planTotal } from './sports.js';
import { dbAllLive } from '../core/db.js';
import { State } from '../core/state.js';
import { startOfWeek, todayKey } from '../core/dates.js';
import * as model from './model.js';

export { REVISION_REASONS, hiddenSports, loadSportPlans, getSportCatalog } from './sports.js';   // E7 L5b : l'écran Sport ne lit que plan-edit.js pour les plans
export const MAX_PER_SPORT = 7;   // même plafond que « sorties course » (RUNS_GOAL_MAX)
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export const nextMonday = (mondayKey) => addDays(mondayKey, 7);

// D189 (S2, S4) — Sports du profil = sports de SA formation (plan par défaut de l'époque) + ceux déjà présents dans les plans affichés (rien n'est perdu). Pur ; ordre : formation d'abord.
// On ne peut plus AJOUTER un sport hors de cette liste : l'écran propose seulement ces sports, chacun de 0 à MAX_PER_SPORT séances (1 par défaut, c'est le plan par défaut).
export function userSports(epoch, ...planneds) {
  const ids = Object.keys(epoch?.sport?.defaultPlan || {});
  for (const p of planneds) for (const id of Object.keys(p || {})) if (!ids.includes(id)) ids.push(id);
  return ids;
}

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

// E7 L5b (R17, D155) : séances déjà faites cette semaine, par sport (mêmes règles que l'écran Sport : les randonnées de course ne comptent pas). Pur.
export function doneBySportInWeek(activities, mondayKey) {
  const end = addDays(mondayKey, 6), done = {};
  for (const a of activities || []) {
    const d = String(a?.date || '').slice(0, 10);
    if (d < mondayKey || d > end) continue;
    const sp = a.sport || 'course';
    if (sp === 'course' && a.type === 'rando') continue;
    done[sp] = (done[sp] || 0) + 1;
  }
  return done;
}

// Révision justifiée du plan de la semaine en cours : UNE écriture (meta.sportPlans) ; activités relues dans la base. Refus : rien n'est écrit.
export async function savePlanRevision(catalog, mondayKey, planned, todayMonday, reason, nowIso = new Date().toISOString()) {
  if (!planTotal(planned)) return { ok: false, reason: 'empty' };
  const plans = await loadSportPlans();
  const acts = await dbAllLive('activities');
  const hasActivity = hasActivityInWeek(acts, mondayKey);
  const r = reviseWeekPlan(plans, mondayKey, planned, todayMonday, doneBySportInWeek(acts, mondayKey), reason, nowIso, catalog, { hasActivity });
  if (!r.ok) return r;
  await saveSportPlans(r.plans);
  return r;
}

// D194 — « Mes sports » (Options). Stocké dans meta.sportPlans, clé réservée `_changes` : [{ id, on, from: lundi }].
// Aucune séance n'est supprimée ; les semaines passées et la semaine en cours déjà verrouillée ne changent pas.
export function applySports(ids, plans) {
  const out = [...ids];
  for (const c of plans?._changes || []) {
    const i = out.indexOf(c.id);
    if (c.on && i < 0) out.push(c.id);
    if (!c.on && i >= 0) out.splice(i, 1);
  }
  return out;
}

export async function mySports(todayMonday = todayKey(startOfWeek())) {
  const epoch = model.epochAt(await model.getModel(), todayMonday);
  const v = await weekPlansView(epoch, todayMonday);
  return applySports(userSports(epoch, v.current.planned, v.next.planned), v.plans);
}

export async function prefetchHiddenSports() {
  try { State._hiddenSports = hiddenSports(await loadSportPlans()); } catch (e) { State._hiddenSports = new Set(); }
}

export async function setSport(id, on, todayMonday = todayKey(startOfWeek())) {
  const list = await mySports(todayMonday), catalog = await getSportCatalog();
  if (on === list.includes(id)) return { ok: false, reason: 'same' };
  if (!on && list.length <= 1) return { ok: false, reason: 'last' };
  if (on && (!catalog.has(id) || (catalog.maxSports != null && list.length >= catalog.maxSports))) return { ok: false, reason: 'max' };
  const plans = await loadSportPlans();
  const hasActivity = hasActivityInWeek(await dbAllLive('activities'), todayMonday);
  const from = weekPlanLocked(plans, todayMonday, todayMonday, { hasActivity }) ? nextMonday(todayMonday) : todayMonday;
  plans._changes = [...(plans._changes || []).filter((c) => !(c.id === id && c.from >= from)), { id, on, from }];
  for (const [wk, entry] of Object.entries(plans)) {   // plans déjà enregistrés pour des semaines à venir
    if (wk === '_changes' || wk < from) continue;
    if (on) entry.planned[id] = entry.planned[id] || 1; else delete entry.planned[id];
    if (!Object.keys(entry.planned).length) delete plans[wk];
  }
  await saveSportPlans(plans);
  return { ok: true, from, now: from === todayMonday };
}
