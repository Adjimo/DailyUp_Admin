// E4.1 — Sport multi-sports : données seulement (aucun écran, aucun calcul de note, non branché au reste de l'app).
//  · catalogue des sports lu du pack (sport.catalog / families / metrics) ;
//  · sport d'une activité (défaut 'course' : toutes les sorties existantes) ;
//  · plan de séances par semaine, stocké dans meta.sportPlans : { 'AAAA-MM-JJ' (lundi): { planned:{sport:n}, lockedAt } }.
// Règles (C_architecture §4.3, D12) : plan proposé = plan de la dernière semaine planifiée avant celle-ci, sinon epoch.sport.defaultPlan ;
// modifiable seulement AVANT le lundi de la semaine ; verrouillé dès ce lundi ; une semaine passée n'est jamais modifiée.
// Poids d'un sport = séances annoncées / total des séances annoncées (décision C3a, confirmée en D35).
// Les fonctions « pures » ne touchent pas à la base ; seules load/saveSportPlans lisent et écrivent meta.sportPlans.
import { dbGet, dbPut } from '../core/db.js';
import { loadPacks } from '../core/packs.js';

const MONDAY = /^\d{4}-\d{2}-\d{2}$/;
const clone = (x) => JSON.parse(JSON.stringify(x));

// ── Catalogue ──
export function buildSportCatalog(packSport) {
  const sports = new Map((packSport?.catalog || []).map(s => [s.id, s]));
  const families = new Map((packSport?.families || []).map(f => [f.id, f]));
  const metrics = new Map((packSport?.metrics || []).map(m => [m.id, m]));
  return {
    sports, families, metrics, maxSports: packSport?.rules?.max_sports ?? null,
    has: (id) => sports.has(id),
    get: (id) => sports.get(id) || null,
    familyOf: (id) => sports.get(id)?.family ?? null,
    metricsOf: (id) => (sports.get(id)?.metrics || []).map(m => metrics.get(m)).filter(Boolean),   // saisie « Séance » par famille de métriques (E4.3)
    gpx: (id) => !!sports.get(id)?.gpx
  };
}
export async function getSportCatalog() { return buildSportCatalog((await loadPacks()).sport); }

// ── Sport d'une activité ──
export const sportOf = (activity) => activity?.sport || 'course';

// ── Plans ──
// Un plan = { sport: nombre entier de séances ≥ 1 }. Les zéros sont retirés ; un id inconnu du catalogue est refusé.
export function normalizePlan(planned, catalog = null) {
  const out = {};
  for (const [id, raw] of Object.entries(planned || {})) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) return { ok: false, reason: 'count', sport: id };
    if (catalog && !catalog.has(id)) return { ok: false, reason: 'unknown-sport', sport: id };
    if (n > 0) out[id] = n;
  }
  if (catalog?.maxSports != null && Object.keys(out).length > catalog.maxSports) return { ok: false, reason: 'too-many-sports' };
  return { ok: true, plan: out };
}

export const planTotal = (planned) => Object.values(planned || {}).reduce((a, b) => a + b, 0);

// Poids par sport = p_s / Σp ; null si aucun sport annoncé (la branche Sport est alors ignorée cette semaine).
export function weightsFromPlan(planned) {
  const tot = planTotal(planned);
  if (!tot) return null;
  return Object.fromEntries(Object.entries(planned).filter(([, n]) => n > 0).map(([id, n]) => [id, n / tot]));
}

// Plan de la semaine `mondayKey` : stocké s'il existe, sinon proposé (dernière semaine planifiée avant, sinon plan par défaut de l'époque).
// `locked` : vrai dès le lundi de la semaine (mondayKey ≤ lundi courant).
export function planForWeek(plans, epoch, mondayKey, todayMondayKey, opts = {}) {
  const stored = plans?.[mondayKey];
  const locked = weekPlanLocked(plans, mondayKey, todayMondayKey, opts);
  if (stored) return { planned: { ...stored.planned }, locked, source: 'stored', lockedAt: stored.lockedAt ?? null };
  const out = basePlan(plans, epoch, mondayKey);
  // D194 : sports ajoutés / retirés dans les Options, à partir de leur semaine d'effet (sans changement : identique à avant).
  const k0 = out.source === 'previous' ? out.key : '';
  for (const c of plans?._changes || []) {
    if (c.from > mondayKey || c.from <= k0) continue;
    if (!c.on) { delete out.planned[c.id]; if (c.id === 'course') out.noCourse = true; }
    else { if (Object.keys(out.planned).length || out.emptied) out.planned[c.id] = out.planned[c.id] || 1; if (c.id === 'course') delete out.noCourse; }
    if (!c.on && !Object.keys(out.planned).length) out.emptied = true;
  }
  const { key, emptied, ...info } = out;
  return { ...info, locked, lockedAt: null };
}

export function hiddenSports(plans) {
  const last = new Map((plans?._changes || []).map((c) => [c.id, c.on]));
  return new Set([...last].filter(([, on]) => !on).map(([id]) => id));
}

function basePlan(plans, epoch, mondayKey) {
  const before = Object.keys(plans || {}).filter(k => k < mondayKey && MONDAY.test(k)).sort();
  if (before.length) return { planned: { ...plans[before[before.length - 1]].planned }, source: 'previous', key: before[before.length - 1] };
  return { planned: { ...(epoch?.sport?.defaultPlan || {}) }, source: 'default' };
}

// D47 — verrou d'une semaine (un seul endroit, utilisé par planForWeek et setWeekPlan) :
//  · semaine passée → verrouillée ; semaine à venir → verrouillée seulement si son entrée porte `lockedAt` ;
//  · semaine EN COURS → modifiable tant qu'AUCUN plan n'est enregistré pour elle ET qu'aucune activité n'est saisie cette semaine
//    (`opts.hasActivity`) ; verrou dès le premier enregistrement ou la première activité.
export function weekPlanLocked(plans, mondayKey, todayMondayKey, opts = {}) {
  const stored = plans?.[mondayKey];
  if (mondayKey < todayMondayKey) return true;
  if (mondayKey === todayMondayKey) return !!stored || !!opts.hasActivity;
  return !!stored?.lockedAt;
}

// E4.4 (D45) — Objectif de sorties COURSE d'une semaine : le plan est l'unique réglage.
//  · plan enregistré pour la semaine : son nombre de séances de course (0 = la course n'est pas dans le plan) ;
//  · sinon, objectif de sorties déjà choisi pour cette semaine (ancien réglage, `legacyGoal`) : conservé tel quel (historique inchangé) ;
//  · sinon plan de la semaine précédente (course absente = 0) ;
//  · sinon plan par défaut : l'objectif de sorties existant (`questDefault`) reste l'objectif par défaut ; un plan par défaut sans course = 0.
export function courseGoal(planInfo, legacyGoal, questDefault) {
  const planned = planInfo?.planned || {};
  if (planInfo?.noCourse) return 0;   // D194 : course retirée dans les Options
  const has = Object.values(planned).some(n => n > 0);            // un plan sans aucune séance (vide, zéros) équivaut à « pas de plan »
  if (planInfo?.source === 'stored' && has) return planned.course || 0;
  if (legacyGoal >= 1) return legacyGoal;
  if (planInfo?.source === 'previous' && has) return planned.course || 0;
  return has && !planned.course ? 0 : questDefault;
}

// Enregistre le plan d'une semaine. Refus si elle est verrouillée (voir weekPlanLocked : passée, plan déjà enregistré pour la semaine en cours, activité déjà saisie cette semaine) : { ok:false, reason:'locked' }.
// Retourne un NOUVEL objet de plans (l'ancien n'est pas modifié).
export function setWeekPlan(plans, mondayKey, planned, todayMondayKey, catalog = null, opts = {}) {
  if (!MONDAY.test(mondayKey)) return { ok: false, reason: 'date' };
  if (weekPlanLocked(plans, mondayKey, todayMondayKey, opts)) return { ok: false, reason: 'locked' };
  const n = normalizePlan(planned, catalog);
  if (!n.ok) return n;
  return { ok: true, plans: { ...clone(plans || {}), [mondayKey]: { planned: n.plan, lockedAt: null } } };
}

// E7 L5b (R17, D155) — Révision JUSTIFIÉE du plan de la semaine EN COURS déjà verrouillée : seules les séances restantes changent.
// Refus : semaine autre que la courante ('week'), semaine non verrouillée ('open'), raison hors liste ('reason'), nombre de séances d'un sport inférieur à ce qui est déjà fait ('done', problems = [ids]), plan invalide.
// Garde `lockedAt` ; ajoute { reason, at } à `revisions`. Retourne un NOUVEL objet de plans.
export const REVISION_REASONS = ['blessure', 'maladie', 'vacances', 'autre', 'indisponible'];   // D188 : « vacances » remplace « indisponible » à l'écran ; « indisponible » reste accepté (révisions déjà enregistrées)
export function reviseWeekPlan(plans, mondayKey, planned, todayMondayKey, doneBySport, reason, nowIso, catalog = null, opts = {}) {
  if (mondayKey !== todayMondayKey) return { ok: false, reason: 'week' };
  if (!weekPlanLocked(plans, mondayKey, todayMondayKey, opts)) return { ok: false, reason: 'open' };
  if (!REVISION_REASONS.includes(reason)) return { ok: false, reason: 'reason' };
  const n = normalizePlan(planned, catalog);
  if (!n.ok) return n;
  const low = Object.entries(doneBySport || {}).filter(([id, d]) => d > 0 && (n.plan[id] || 0) < d).map(([id]) => id);
  if (low.length) return { ok: false, reason: 'done', problems: low };
  const cur = plans?.[mondayKey];
  const entry = { planned: n.plan, lockedAt: cur?.lockedAt ?? nowIso, revisions: [...(cur?.revisions || []), { reason, at: nowIso }] };
  return { ok: true, plans: { ...clone(plans || {}), [mondayKey]: entry } };
}

// Verrouille la semaine courante : crée l'entrée (plan proposé) si absente, pose lockedAt si absent. Ne touche JAMAIS une autre semaine.
// Retourne { plans, changed } ; changed=false si rien à écrire.
export function lockCurrentWeek(plans, epoch, todayMondayKey, nowIso) {
  const cur = plans?.[todayMondayKey];
  if (cur?.lockedAt) return { plans, changed: false };
  const planned = cur ? { ...cur.planned } : planForWeek(plans, epoch, todayMondayKey, todayMondayKey).planned;
  return { plans: { ...clone(plans || {}), [todayMondayKey]: { planned, lockedAt: nowIso } }, changed: true };
}

// ── Persistance (meta.sportPlans) ──
export async function loadSportPlans() { return clone((await dbGet('meta', 'sportPlans'))?.value || {}); }
export async function saveSportPlans(plans) { await dbPut('meta', { key: 'sportPlans', value: clone(plans) }); }
