// Caractéristiques « façon D&D » : 6 valeurs recalculées UNE FOIS PAR SEMAINE CLOSE.
// Indépendant de l'XP, des malus et des niveaux : on part des données brutes
// (activités, temps de travail, quêtes, sommeil).
//
// Règles :
//  - semaine = lundi → dimanche ; une semaine n'est calculée qu'une fois close
//    (lundi suivant). Aucune valeur provisoire pendant la semaine.
//  - valeur(n) = α × valeur(n-1) + (1-α) × S(n), α réglable (0,75 par défaut) ;
//    toute modification de α recalcule tout l'historique depuis la date de départ.
//  - Score S d'une part, selon le ratio r = réalisé / objectif de la semaine :
//      r = 0 → 4 ; r = 1 (objectif atteint) → 15 ; r = 1,25 → 18 ; plafond 20 (≈ r = 1,42).
//    Interpolation linéaire entre ces points. Tout est réglable (Options › Échelle des scores).
//  - La to-do ne compte plus dans le calcul. L'allure (VO2max) ne compte plus non plus.
//  - Maths, Physique, SI / Info, Verbe : 100 % heures de travail vs objectif de la semaine.
//  - Dextérité : 60 % volume (sorties de la semaine / objectif de sorties) + 40 % régularité
//    (moyenne, sur les 4 dernières semaines non justifiées, de sorties / objectif de chaque semaine).
//  - Discipline : quêtes tenues (49 %) + to-do faite (30 %) + sommeil (21 %, 7 nuits sur 7 avant 23h30 = objectif atteint = 15).
//    To-do = éléments cochés dans la semaine / tous les éléments de la semaine (reportés compris). Semaine sans to-do
//    (avant novembre 2026, révisions, concours) : part ignorée, poids renormalisés = ancien calcul 70 % quêtes / 30 % sommeil.
//  - sorties justifiées (wq-runs) : volume et régularité ignorés ; la semaine sort de la fenêtre de
//    régularité ; si rien n'est mesurable, la valeur reste inchangée.
//  - sommeil : max(cases cochées, compteur de la quête wq-sleep) car l'historique des cases ne commence qu'en nov. 2026.
//  - quêtes justifiées (meta `malusExcuses`) : ignorées dans la Discipline (réglage `neutralizeExcused`).
//  - semaine partielle (jours < 7) : objectifs d'heures, de sorties et de nuits proratisés par
//    jours comptés / 7 (réglage `prorateFirstWeek`).
//  - recalcul déterministe depuis `start` (1er septembre 2026) : même données → mêmes valeurs.
import { weekKey } from '../core/dates.js';
import { addDays, isRestDay, mondayOf, parseKey } from '../core/calendar.js';
import { dbAll, dbAllLive, dbDelete, dbGet, dbPut } from '../core/db.js';
import { getMalusExcuses } from './penalties.js';
import { buildWeek, loadOverrides } from './planning.js';
import { isRunActivity } from './schedule.js';
import { getRunsGoals, getSleepLog } from './weekly-goals.js';
import { COLORS } from '../ui/icons.js';
import { categoryOf } from './competences.js';
import { sportOn } from './prefs.js';
import { JOIN_DATE } from '../core/join.js';
import * as model from './model.js';
import { S as S_v2, update as update_v2, sportWeek } from './scoring.js';   // scoring v2 (notes lisses), port de maths_notes.py
import { sportOf, planForWeek as sportPlanForWeek, loadSportPlans, courseGoal } from './sports.js';   // E4.2 : plan de séances par sport (lecture seule)

// ── Définition des 6 caractéristiques (icônes et couleurs du pack : chaud, sans bleu/violet/vert)
const CARAC_META = {   // présentation par clé historique (storeKey) ; une compétence inconnue prend celle de l'époque
  dex:  { label: 'Dextérité',  short: 'DEX', icon: 'run',   color: COLORS.run },
  math: { label: 'Maths',      short: 'MAT', icon: 'sigma', color: COLORS.sigma },
  phys: { label: 'Physique',   short: 'PHY', icon: 'atom',  color: COLORS.atom },
  si:   { label: 'SI / Info',  short: 'SI',  icon: 'chip',  color: COLORS.chip },
  verb: { label: 'Verbe',      short: 'VER', icon: 'pen',   color: COLORS.pen },
  disc: { label: 'Discipline', short: 'DIS', icon: 'lotus', color: COLORS.lotus }
};
const caracOf = (id, comp) => { const m = CARAC_META[id] || {}; return { id, label: m.label || comp?.label || id, short: m.short || comp?.code || id.slice(0, 3).toUpperCase(), icon: m.icon || comp?.icon || 'sigma', color: m.color || COLORS.sigma, cat: categoryOf(id) }; };
// Tableau MUTÉ SUR PLACE (les imports gardent la même référence) : dex (seulement si le sport est activé dans l'époque), compétences de l'époque, disc.
export const CARACS = ['dex', 'math', 'phys', 'si', 'verb', 'disc'].map(id => caracOf(id));

// Caractéristiques affichées : sans sport, la Dextérité disparaît (5 branches au lieu de 6). Les valeurs restent calculées.
export const activeCaracs = () => CARACS.filter(c => c.id !== 'dex' || sportOn());

// ── Réglages (meta `caracSettings`), tous modifiables ; toute modification → recalcul complet.
const SETTINGS_VERSION = 2;       // v2 : échelle 4/15/18, sans to-do ni allure (les réglages plus anciens sont ignorés, sauf α)
export const DEFAULT_SETTINGS = {
  start: '2026-09-01',          // 1er septembre (la semaine du 31/08 ne compte que depuis le 01/09)
  initial: 10,                  // valeur de départ
  alpha: 0.7,                   // poids de la valeur précédente (le reste va au score de la semaine)
  hoursGoal: { math: 19, phys: 11, si: 1, verb: 3 },   // ANCIEN objectif fixe (h/semaine), gardé pour les semaines avant dynamicFrom
  workPct: 80,                  // % du temps libre (emploi du temps) qu'on veut travailler : objectif de la semaine ET de chaque jour
  subjectWeights: { maths: 56, physique: 32, si: 3, langues: 6, francais: 3 },   // répartition (%) du travail entre matières = proportions des anciens objectifs
  dynamicFrom: '2026-11-16',    // 1er lundi du calcul « temps libre × % » (avant : objectifs fixes, pour ne pas toucher à l'historique ni à l'XP)
  neutralizeExcused: true,      // quêtes justifiées (maladie…) : ignorées au lieu d'être comptées ratées
  prorateFirstWeek: true,       // semaine partielle (début le 01/09) : objectifs proratisés au nombre de jours comptés
  weights: {                    // pondérations (en %, normalisées si une part manque)
    dex:  { volume: 60, regularite: 40 },
    disc: { quetes: 49, todo: 30, sommeil: 21 }   // la to-do prend 30 % ; le reste garde le découpage 70/30
  },
  scoreZero: 4,                 // score quand rien n'est fait (et plancher de tout score)
  goalScore: 15,                // score quand l'objectif est atteint
  overScore: 18,                // score quand l'objectif est dépassé de 25 %
  overRatio: 1.25,
  scoreCap: 20,                 // score maximum
  regulariteWeeks: 4            // fenêtre de la régularité (semaines)
};

export async function getCaracSettings() {
  const stored = (await dbGet('meta', 'caracSettings'))?.value || {};
  const s = stored.ver === SETTINGS_VERSION ? stored
    : { alpha: stored.alpha, neutralizeExcused: stored.neutralizeExcused, prorateFirstWeek: stored.prorateFirstWeek };
  const clean = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== undefined && k !== 'ver'));
  if (clean.weights?.disc && clean.weights.disc.todo === undefined) delete clean.weights.disc;   // réglage d'avant la to-do : valeurs par défaut (30 % to-do)
  return {
    ...DEFAULT_SETTINGS, ...clean,
    hoursGoal: { ...DEFAULT_SETTINGS.hoursGoal, ...(clean.hoursGoal || {}) },
    subjectWeights: { ...DEFAULT_SETTINGS.subjectWeights, ...(clean.subjectWeights || {}) },
    weights: Object.fromEntries(Object.entries(DEFAULT_SETTINGS.weights).map(([k, v]) => [k, { ...v }])),
    // v5 : poids de l'historique (70 %), échelle des scores et pondérations sont fixes (plus modifiables).
    alpha: DEFAULT_SETTINGS.alpha, scoreZero: DEFAULT_SETTINGS.scoreZero, goalScore: DEFAULT_SETTINGS.goalScore, overScore: DEFAULT_SETTINGS.overScore,
    // Le calcul démarre le jour d'arrivée (jamais avant le 1er septembre).
    ...(JOIN_DATE ? { start: JOIN_DATE > DEFAULT_SETTINGS.start ? JOIN_DATE : DEFAULT_SETTINGS.start } : {})
  };
}

// Modifie un ou plusieurs réglages puis recalcule tout l'historique.
export async function saveCaracSettings(patch) {
  const cur = await getCaracSettings();
  const next = { ...cur, ...patch, ver: SETTINGS_VERSION };
  await dbPut('meta', { key: 'caracSettings', value: next });
  await model.refreshSingleEpoch();              // modèle migré à une seule époque : e0 suit les réglages (comme en v5.3)
  model.invalidateModel();                       // l'époque e0 dérivée suit les réglages
  return recomputeCaracs();
}

// ── Objectifs de travail : temps libre × % travaillé, réparti selon les poids des matières ──────────
const roundQ = (min) => Math.round(min / 15) * 15;                      // au quart d'heure
export const SUBJECT_KEYS = ['maths', 'physique', 'si', 'langues', 'francais'];   // muté sur place par syncCaracs
// Aligne CARACS et SUBJECT_KEYS sur l'époque active (model.branches / model.subjectKeys) : mêmes ids, ordre et storeKey pour e0.
export function syncCaracs(mdl, todayKey = keyOf(new Date())) {
  const ep = model.epochAt(mdl, todayKey);
  const ids = model.branches(ep).map(b => b.storeKey);          // dex seulement si le sport est activé dans l'époque (D20 inversée)
  CARACS.splice(0, CARACS.length, ...ids.map(id => caracOf(id, ep.competences.find(c => (c.storeKey || c.id) === id))));
  SUBJECT_KEYS.splice(0, SUBJECT_KEYS.length, ...model.subjectKeys(ep));
}
async function syncModel() { const m = await model.getModel(); syncCaracs(m); return m; }
// Objectif d'UNE journée (minutes) : % du temps libre de la journée.
export const dayGoalMinutes = (cfg, freeMinutes) => roundQ((freeMinutes || 0) * cfg.workPct / 100);
// Objectifs d'UNE semaine (minutes), indépendants des autres semaines : { math, phys, si, verb, langues, francais, total }.
// Avant dynamicFrom (ou sans temps libre connu) : anciens objectifs fixes (hoursGoal).
// `mdl` (modèle d'époques, facultatif) : si fourni, les objectifs viennent de model.weekGoals(époque) — mêmes résultats pour e0.
export function weekGoals(cfg, monday, freeMinutes, mdl = null) {
  if (mdl) return model.weekGoalsLegacyShape(model.epochAt(mdl, monday), monday, freeMinutes);
  let g;
  if (monday >= cfg.dynamicFrom && freeMinutes != null) {
    const total0 = freeMinutes * cfg.workPct / 100;
    const sw = cfg.subjectWeights, sum = SUBJECT_KEYS.reduce((t, k) => t + (sw[k] || 0), 0) || 1;
    const m = Object.fromEntries(SUBJECT_KEYS.map(k => [k, roundQ(total0 * (sw[k] || 0) / sum)]));
    g = { math: m.maths, phys: m.physique, si: m.si, langues: m.langues, francais: m.francais };
  } else {
    const h = cfg.hoursGoal, ang = Math.round(h.verb * 2 / 3 * 4) / 4;
    g = { math: h.math * 60, phys: h.phys * 60, si: h.si * 60, langues: ang * 60, francais: (h.verb - ang) * 60 };
  }
  g.verb = g.langues + g.francais;
  g.total = g.math + g.phys + g.si + g.verb;
  g.dynamic = monday >= cfg.dynamicFrom && freeMinutes != null;
  return g;
}

// ── Outils de calcul ─────────────────────────────────────────────────────────
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// Score de base d'un ratio réalisé / objectif : 0 → rien (4), 1 → objectif (15), 1,25 → dépassé (18), plafonné (20).
export function baseScore(ratio, cfg = DEFAULT_SETTINGS) {
  const r = Math.max(0, ratio || 0), z = cfg.scoreZero, g = cfg.goalScore, o = cfg.overScore, ro = cfg.overRatio;
  const s = r <= 1 ? z + (g - z) * r : g + (o - g) * (r - 1) / (ro - 1);
  return clamp(s, z, cfg.scoreCap);
}

// Combine des parts { key, w, score|null } : une part absente (null) est ignorée et les poids sont renormalisés.
export function combine(parts, cap = DEFAULT_SETTINGS.scoreCap) {
  const ok = parts.filter(p => p.score != null && p.w > 0);
  const tw = ok.reduce((s, p) => s + p.w, 0);
  const comps = parts.map(p => ({ key: p.key, w: p.w, score: p.score, share: (p.score != null && tw > 0 && p.w > 0) ? p.w / tw : 0, contrib: (p.score != null && tw > 0 && p.w > 0) ? (p.w / tw) * p.score : 0, note: p.note || '', info: p.info || null }));
  const S = clamp(comps.reduce((s, c) => s + c.contrib, 0), 0, cap);
  return { S, comps, empty: ok.length === 0 };   // empty : aucune part mesurable → la valeur n'est pas mise à jour
}

// ── Chargement des données brutes (une seule fois par recalcul) ───────────────
async function loadRaw(cfg) {
  const [acts, logs, comps, quests, sleep, runsGoals, excuses, todo] = await Promise.all([
    dbAllLive('activities'), dbAllLive('workLog'), dbAll('completions'),
    dbAll('quests'), getSleepLog(), getRunsGoals(), getMalusExcuses(), dbAll('planTodo')
  ]);
  // Temps libre (planning) de chaque semaine depuis dynamicFrom jusqu'à la semaine en cours : sert aux objectifs de la semaine.
  const freeByWeek = {};
  const ovs = await loadOverrides(), last = mondayOf(keyOf(new Date()));
  for (let m = mondayOf(cfg.dynamicFrom); m <= last; m = addDays(m, 7)) freeByWeek[m] = (await buildWeek(m, ovs)).goalFreeMinutes;
  const sportPlans = await loadSportPlans();                    // E4.2 : lecture seule de meta.sportPlans ({} tant qu'aucun plan n'est écrit)
  return { acts: acts.filter(isRunActivity), actsAll: acts, sportPlans, logs, comps, quests, sleep, runsGoals, excuses, todo, freeByWeek, model: await syncModel() };
}

const sumMinutes = (logs, days, subjects) => logs
  .filter(l => days.includes(l.date))
  .reduce((s, l) => s + subjects.reduce((t, k) => t + (l.bySubject?.[k] || 0), 0), 0);

// E4.2 — Plan de séances de la semaine SI il comporte un sport autre que la course ; sinon null : chemin historique (course seule), inchangé.
// Un plan absent ou course seule ne change donc jamais une note (test d'or). Plan lu par sports.js › planForWeek (jamais écrit ici).
// D45 : objectif de sorties course de la semaine (le plan est l'unique réglage ; voir sports.js › courseGoal). `info` = plan lu (jamais écrit ici).
export function courseGoalOfWeek(raw, epoch, monday) {
  const wk = weekKey(parseKey(monday));
  const info = sportPlanForWeek(raw.sportPlans, epoch, monday, monday);
  const q = raw.quests.find(x => x.id === 'wq-runs');
  return { info, goal: courseGoal(info, raw.runsGoals?.[wk], q?.goalCount || 3) };
}
export function multiSportPlan(raw, epoch, monday) {
  const { info, goal } = courseGoalOfWeek(raw, epoch, monday);
  const pl = { ...(info.planned || {}) };
  if (!Object.entries(pl).some(([s, p]) => s !== 'course' && p > 0)) return null;
  if (goal > 0) pl.course = goal; else delete pl.course;       // course absente du plan : seuls les sports choisis comptent
  return pl;
}
// Séances faites par sport dans les jours donnés (course : mêmes exclusions qu'avant, randonnée non comptée ; autres sports : champ `sport`).
function doneBySport(raw, days) {
  const done = {};
  for (const a of (raw.actsAll || raw.acts)) {
    if (!days.includes(String(a.date).slice(0, 10))) continue;
    const s = sportOf(a);
    if (s === 'course' && !isRunActivity(a)) continue;
    done[s] = (done[s] || 0) + 1;
  }
  return done;
}

// ── Score S d'une semaine ─────────────────────────────────────────────────────
// ctx : { monday, days, raw, cfg, prevRunRatios (sorties / objectif des semaines précédentes non justifiées) }
export function scoreWeek(ctx) {
  const { monday, days, raw, cfg } = ctx;
  const wk = weekKey(parseKey(monday));
  const W = cfg.weights;
  const out = {};
  const epW = model.epochAt(raw.model, monday), hasDex = model.branches(epW).some(b => b.id === 'dex');   // sport activé dans l'époque ?
  const v2 = epW.scoring === 'v2';                               // version de notation de l'époque (e0 = v1 : échelle linéaire par morceaux)
  const bs = v2 ? ((r) => S_v2(r)) : ((r) => baseScore(r, cfg));
  const f = cfg.prorateFirstWeek ? days.length / 7 : 1;          // facteur de proratisation (1 = semaine complète)

  // Dextérité : volume (sorties de la semaine vs objectif) + régularité (moyenne glissante des mêmes ratios)
  let runsExcused = false, runsGoalFull = 0;
  if (hasDex) {
    const plan = multiSportPlan(raw, epW, monday);               // null = course seule (chemin v1 exact)
    const runs = raw.acts.filter(a => days.includes(String(a.date).slice(0, 10)));
    const runsQuest = raw.quests.find(q => q.id === 'wq-runs');
    runsGoalFull = courseGoalOfWeek(raw, epW, monday).goal;
    if (!plan && runsGoalFull < 1) runsGoalFull = runsQuest?.goalCount || 3;   // course seule sans objectif : jamais de division par 0
    const runsGoal = f < 1 ? Math.max(1, Math.round(runsGoalFull * f)) : runsGoalFull;
    runsExcused = !!cfg.neutralizeExcused && !!raw.excuses?.[`${wk}|wq-runs`];   // sorties justifiées (maladie…)
    let runsN = runs.length, goalN = runsGoal, ratio = Math.min(runs.length / runsGoal, cfg.overRatio), volScore = null, bySport = null;
    if (!plan) volScore = bs(runs.length / runsGoal);
    else {                                                       // E4.2 : plusieurs sports, poids = séances annoncées / total (C3a)
      const pl = f < 1 ? Object.fromEntries(Object.entries(plan).filter(([, p]) => p > 0).map(([s, p]) => [s, Math.max(1, Math.round(p * f))])) : plan;
      const done = doneBySport(raw, days), P = Object.values(pl).reduce((a, b) => a + b, 0);
      goalN = P; runsN = Object.values(done).reduce((a, b) => a + b, 0);
      ratio = Object.entries(pl).reduce((t, [s, p]) => t + (p > 0 ? (p / P) * Math.min((done[s] || 0) / p, cfg.overRatio) : 0), 0);   // ratio pondéré : alimente la régularité
      volScore = v2 ? sportWeek(pl, done)                         // v2 : note lisse par sport + séances en plus (scoring.js)
        : Object.entries(pl).reduce((t, [s, p]) => t + (p / P) * bs((done[s] || 0) / p), 0);   // v1 : moyenne pondérée des notes par sport (séances non annoncées non comptées)
      bySport = Object.fromEntries(Object.entries(pl).map(([s, p]) => [s, { planned: p, done: done[s] || 0 }]));
    }
    // Fenêtre = les (N-1) dernières semaines CALENDAIRES + la semaine en cours ; les semaines justifiées (null) en sont retirées
    // sans reculer vers des semaines plus anciennes : une maladie ne laisse donc pas de vieilles semaines faibles retomber dans la moyenne.
    const past = ctx.prevRunRatios.slice(-(cfg.regulariteWeeks - 1)).filter(x => x != null);
    const win = runsExcused ? past : [...past, ratio];             // semaine justifiée : régularité conservée telle qu'avant
    const regAvg = win.length ? win.reduce((s, x) => s + x, 0) / win.length : 0;
    const exNote = runsExcused ? 'sorties justifiées' : '';
    out.dex = combine([
      { key: 'volume', w: W.dex.volume, score: runsExcused ? null : volScore, note: exNote, info: { kind: 'count', value: runsN, goal: goalN, unit: plan ? 'séances' : 'sorties', excused: runsExcused, ...(bySport ? { bySport } : {}) } },
      { key: 'regularite', w: W.dex.regularite, score: runsExcused ? null : bs(regAvg), note: exNote, info: { kind: 'pct', value: regAvg, window: win.length, excused: runsExcused } }
    ], cfg.scoreCap);
    out.dex.meta = { runRatio: ratio, runsExcused, runs: runsN, runsGoal: goalN, ...(bySport ? { bySport } : {}) };
  }

  // Matières : 100 % heures de travail vs objectif de la matière ; objectifs propres à CETTE semaine (temps libre × %, cf. weekGoals)
  const ep = model.epochAt(raw.model, monday);
  const G = weekGoals(cfg, monday, raw.freeByWeek?.[monday], raw.model);
  const subj = model.subjectsByComp(ep);                          // { math:['maths'], phys:['physique'], si:['si'], verb:['langues','francais'] } lu de l'époque
  // Semaine de concours (7 jours de repos) : aucun objectif de travail, la valeur ne bouge pas. Le travail saisi reste possible :
  // il donne un petit BONUS, au même rapport que d'habitude (temps travaillé / objectif habituel de la matière) et avec la même
  // pente que le dépassement d'objectif (+0,25 de ratio ⇒ +(overScore − goalScore) sur le score, pondéré par 1 − alpha sur la valeur).
  const restWeek = days.length > 0 && days.every(isRestDay);
  const REF = weekGoals(cfg, monday, null, raw.model);                        // objectifs habituels (fixes) : référence des bonus
  for (const id of Object.keys(subj)) {
    if (restWeek) {
      const minutes = sumMinutes(raw.logs, days, subj[id]);
      const parts = subj[id].map(k => ({ key: k, minutes: sumMinutes(raw.logs, days, [k]), goal: 0 }));
      const bonus = REF[id] > 0 ? Math.round((minutes / REF[id]) * ((cfg.overScore - cfg.goalScore) / (cfg.overRatio - 1)) * (1 - cfg.alpha) * 100) / 100 : 0;
      out[id] = combine([{ key: 'heures', w: 100, score: null, info: { kind: 'minutes', value: minutes, goal: 0, parts, rest: true, bonus } }], cfg.scoreCap);
      out[id].meta = { minutes, goalMin: 0, parts, rest: true, bonus };
      continue;
    }
    const goal = G[id] * (G.dynamic ? 1 : f);                    // 1re semaine partielle : proratisation seulement pour les anciens objectifs fixes
    const minutes = sumMinutes(raw.logs, days, subj[id]);
    const parts = subj[id].map(k => ({ key: k, minutes: sumMinutes(raw.logs, days, [k]), goal: G[k] * (G.dynamic ? 1 : f) }));
    out[id] = combine([{ key: 'heures', w: 100, score: goal > 0 ? bs(minutes / goal) : null, info: { kind: 'minutes', value: minutes, goal, parts } }], cfg.scoreCap);
    out[id].meta = { minutes, goalMin: goal, parts };
  }

  // Discipline : quêtes réussies + nuits avant 23h30 (7/7 = objectif)
  const isExcused = (q) => cfg.neutralizeExcused && !!raw.excuses?.[`${wk}|${q.id}`];
  const workKey = model.questGoalKeys(ep);                       // id de quête → clé d'objectif (lu de l'époque)
  // Quêtes de matières (Anglais, Lettres, SI) : comptées seulement si l'époque les déclare (D112) ; sinon la matière n'existe pas dans ce modèle.
  const SUBJECT_QUESTS = ['wq-langues', 'wq-lettres', 'wq-si'];
  const allQs = raw.quests.filter(q => (q.category === 'main' || q.category === 'secondary') && (hasDex || q.id !== 'wq-runs') && (q.id !== 'wq-runs' || runsGoalFull > 0) && (!SUBJECT_QUESTS.includes(q.id) || workKey[q.id]));   // sans sport dans l'époque : pas de quête de sorties
  const noGoal = (q) => workKey[q.id] && q.type === 'weekly-hours' && G[workKey[q.id]] <= 0 && restWeek;   // concours : pas d'objectif, donc ni réussie ni ratée
  const qs = allQs.filter(q => !isExcused(q) && !noGoal(q));   // quêtes justifiées ou sans objectif neutralisées (hors dénominateur)
  const nbExcused = allQs.length - qs.length;
  const done = qs.filter(q => {
    const c = raw.comps.find(x => x.questId === q.id && x.weekKey === wk);
    const hoursKey = workKey[q.id];                              // lu de l'époque (D112), plus de table codée en dur
    const goal = q.id === 'wq-runs' ? runsGoalFull : (q.type === 'weekly-hours' ? (hoursKey ? G[hoursKey] : q.goalHours * 60) : q.goalCount);
    return c && goal > 0 && (c.actualValue || 0) >= goal;
  }).length;
  // Nuits : cases cochées (sleepLog, seulement depuis nov. 2026) ; avant, seul le compteur de la quête
  // sommeil de la semaine existe → on retient le plus grand des deux (jamais plus que les jours comptés).
  const sleepComp = raw.comps.find(x => x.questId === 'wq-sleep' && x.weekKey === wk);
  const nights = Math.min(days.length, Math.max(days.filter(d => raw.sleep[d]).length, Math.round(sleepComp?.actualValue || 0)));
  // To-do : éléments de la semaine (reportés compris) cochés / total. Aucun élément (avant la to-do, révisions, concours) : part ignorée.
  const todoItems = (raw.todo || []).filter(i => i.weekKey === monday);   // planTodo.weekKey = lundi de la semaine
  const todoDone = todoItems.filter(i => i.done).length;
  const disc = combine([
    { key: 'quetes', w: W.disc.quetes, score: qs.length ? bs(done / qs.length) : null, note: nbExcused ? `${nbExcused} quête(s) justifiée(s) ignorée(s)` : '', info: { kind: 'count', value: done, goal: qs.length, unit: 'quêtes' } },
    { key: 'todo', w: W.disc.todo, score: todoItems.length ? bs(todoDone / todoItems.length) : null, info: { kind: 'count', value: todoDone, goal: todoItems.length, unit: 'éléments' } },
    { key: 'sommeil', w: W.disc.sommeil, score: bs(nights / days.length), info: { kind: 'count', value: nights, goal: days.length, unit: 'nuits' } }
  ], cfg.scoreCap);
  out.disc = disc;
  out.disc.meta = { nights, nightsDays: days.length, done, total: qs.length, todoDone, todoTotal: todoItems.length };
  return out;
}

// ── Recalcul complet, déterministe, des semaines CLOSES uniquement ───────────
let lock = null;
export function recomputeCaracs(today = new Date()) {
  if (!lock) lock = run(today).finally(() => { lock = null; });
  return lock;
}

const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const r2 = (x) => Math.round(x * 100) / 100;
const epochOfRow = (o) => o.epoch || 'e0';                       // lignes d'avant la migration : époque e0
// Réglages d'une époque : réglages de base + moteur propre à l'époque (e0 dérivée : identique aux réglages réels).
const cfgOf = (cfg, ep) => ({ ...cfg, ...(ep.engine || {}) });
// Valeurs de départ d'une époque : valeurs finales de l'époque précédente pour les compétences de même clé (report « by-id »), sinon `initial`.
const startValues = (ep, carry, cfg) => Object.fromEntries(model.branches(ep).map(b => [b.storeKey, carry?.[b.storeKey] ?? cfg.initial]));

// Rejoue UNE époque, semaine par semaine (pur : aucune écriture). `weeks` = lundis de l'époque, `values` = valeurs de départ.
function replayEpoch(cfg, raw, ep, weeks, values) {
  const ids = model.branches(ep).map(b => b.storeKey);
  const v2 = ep.scoring === 'v2';
  const hist = [], prevRunRatios = [];
  for (const monday of weeks) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(d => d >= cfg.start);
    const res = scoreWeek({ monday, days, raw, cfg, prevRunRatios });
    const scores = {}, nextValues = {}, details = {};
    for (const id of ids) {
      const S = res[id].empty ? values[id] : clamp(res[id].S, cfg.scoreZero, cfg.scoreCap);   // plancher / plafond ; rien de mesurable : valeur inchangée
      scores[id] = r2(S);
      nextValues[id] = res[id].empty ? r2(values[id]) : v2 ? r2(update_v2(values[id], S)) : r2(cfg.alpha * values[id] + (1 - cfg.alpha) * S);
      const bonus = v2 ? 0 : (res[id].meta?.bonus || 0);       // semaine de concours : bonus de travail (v1 seulement ; v2 : valeur inchangée)
      if (bonus > 0) nextValues[id] = r2(clamp(values[id] + bonus, cfg.scoreZero, cfg.scoreCap));
      details[id] = res[id].comps.map(x => ({ key: x.key, score: x.score == null ? null : r2(x.score), contrib: r2(x.contrib), note: x.note }));
    }
    if (res.dex) prevRunRatios.push(res.dex.meta.runsExcused ? null : res.dex.meta.runRatio);   // semaine justifiée : place gardée dans la fenêtre, mais ignorée (null)
    values = nextValues;
    hist.push({ week: monday, epoch: ep.id, scores, values: { ...values }, details, alpha: cfg.alpha });
  }
  return { hist, values, prevRunRatios };
}

// Rejeu PAR ÉPOQUES AVEC GEL (C_architecture §4.1). Pur : `stored` = lignes caracHistory actuelles ; aucune écriture.
//  - une époque est CLOSE si end < lundi courant ; elle est GELÉE si close ET toutes ses semaines sont stockées : lues, jamais réécrites ;
//  - sinon elle est rejouée avec SES réglages et SA version de notation ;
//  - départ d'une époque = valeurs finales de la précédente (même clé), sinon cfg.initial ;
//  - à la clôture d'une époque, ses valeurs finales sont archivées (trophies).
// Retour : { hist (toutes époques, ordre chronologique), written (lignes à écrire), replayed (ids), frozen (ids), trophies, states, carry }
export function replayEpochs(cfg, raw, lastClosed, stored = [], todayMonday = addDays(lastClosed, 7)) {
  const mdl = raw.model;
  const epochs = [...mdl.epochs].sort((a, b) => a.start.localeCompare(b.start));
  const mondays = [];
  for (let m = mondayOf(cfg.start); m <= lastClosed; m = addDays(m, 7)) mondays.push(m);
  const out = { hist: [], written: [], replayed: [], frozen: [], trophies: [], states: {}, carry: null };
  for (const ep of epochs) {
    const weeks = mondays.filter(m => model.epochAt(mdl, m).id === ep.id);
    if (!weeks.length) continue;
    const c = cfgOf(cfg, ep);
    const closed = !!ep.end && ep.end < todayMonday;
    const rows = stored.filter(o => epochOfRow(o) === ep.id);
    const frozen = closed && weeks.every(w => rows.some(r => r.week === w));
    let res;
    if (frozen) {
      const hist = weeks.map(w => rows.find(r => r.week === w));
      res = { hist, values: hist[hist.length - 1].values, prevRunRatios: [] };
      out.frozen.push(ep.id);
    } else {
      res = replayEpoch(c, raw, ep, weeks, startValues(ep, out.carry, c));
      out.written.push(...res.hist); out.replayed.push(ep.id);
    }
    out.hist.push(...res.hist);
    out.states[ep.id] = { values: res.values, prevRunRatios: res.prevRunRatios };
    out.carry = res.values;
    if (closed) for (const b of model.branches(ep).filter(x => x.kind === 'work')) {   // trophées : compétences de travail seulement (dex et disc sont globales)
      const comp = ep.competences.find(x => (x.storeKey || x.id) === b.storeKey);
      out.trophies.push({ epoch: ep.id, competence: b.storeKey, label: caracOf(b.storeKey, comp).label, value: res.values[b.storeKey], weeks: weeks.length, closedAt: ep.end });
    }
  }
  return out;
}

// Test seulement : chargement des données brutes.
export const _loadRaw = (cfg) => loadRaw(cfg);

// E2.4 : rejeu EN MÉMOIRE (aucune écriture, historique stocké ignoré) avec un modèle candidat. Sert à vérifier la migration avant d'écrire.
export async function replayInMemory(mdl, today = new Date()) {
  const cfg = await getCaracSettings();
  const raw = { ...(await loadRaw(cfg)), model: mdl };
  const todayMonday = mondayOf(keyOf(today));
  return replayEpochs(cfg, raw, addDays(todayMonday, -7), [], todayMonday).hist;
}

export async function loadTrophies() { return (await dbGet('meta', 'trophies'))?.value || []; }

async function run(today) {
  const cfg = await getCaracSettings();
  const raw = await loadRaw(cfg);
  const todayMonday = mondayOf(keyOf(today));
  const lastClosed = addDays(todayMonday, -7);                    // dernier lundi dont la semaine est terminée
  const old = await dbAll('caracHistory');
  const r = replayEpochs(cfg, raw, lastClosed, old, todayMonday);
  // On ne remplace QUE les lignes des époques rejouées (déterministe : mêmes données ⇒ mêmes valeurs) ; les époques gelées ne sont jamais touchées.
  for (const o of old) if (r.replayed.includes(epochOfRow(o)) && !r.written.some(h => h.week === o.week)) await dbDelete('caracHistory', o.week);
  for (const h of r.written) await dbPut('caracHistory', h);
  // Trophées : une entrée (époque, compétence) déjà archivée n'est jamais réécrite ; n'écrit que s'il y a du nouveau.
  const have = await loadTrophies(), key = (t) => `${t.epoch}|${t.competence}`;
  const fresh = r.trophies.filter(t => !have.some(h => key(h) === key(t)));
  if (fresh.length) await dbPut('meta', { key: 'trophies', value: [...have, ...fresh] });
  return r.hist;
}

// Projection de la semaine EN COURS (lecture seule, rien n'est stocké) : note actuelle, et note
// qu'on aurait si la semaine s'arrêtait maintenant. Sert aux panneaux de Hebdo.
export async function projectCurrentWeek(today = new Date()) {
  const cfg0 = await getCaracSettings();
  const raw = await loadRaw(cfg0);
  const monday = mondayOf(keyOf(today));
  const r = replayEpochs(cfg0, raw, addDays(monday, -7), await dbAll('caracHistory'), monday);
  const ep = model.epochAt(raw.model, monday), cfg = cfgOf(cfg0, ep), v2 = ep.scoring === 'v2';
  const st = r.states[ep.id] || { values: startValues(ep, r.carry, cfg), prevRunRatios: [] };   // 1re semaine d'une époque : départ = report
  const values = st.values, prevRunRatios = st.prevRunRatios;
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(d => d >= cfg.start);
  const res = scoreWeek({ monday, days, raw, cfg, prevRunRatios });
  const out = {};
  for (const c of CARACS) {
    const x = res[c.id];
    if (!x) continue;                                             // branche absente de l'époque
    const S = x.empty ? values[c.id] : clamp(x.S, cfg.scoreZero, cfg.scoreCap);
    let projected = x.empty ? r2(values[c.id]) : v2 ? r2(update_v2(values[c.id], S)) : r2(cfg.alpha * values[c.id] + (1 - cfg.alpha) * S);
    const bonus = v2 ? 0 : (x.meta?.bonus || 0);
    if (bonus > 0) projected = r2(clamp(values[c.id] + bonus, cfg.scoreZero, cfg.scoreCap));
    out[c.id] = { current: values[c.id], projected, S, meta: x.meta || {}, comps: x.comps };
  }
  return out;
}

export async function loadCaracHistory() {
  return (await dbAll('caracHistory')).sort((a, b) => a.week.localeCompare(b.week));
}
