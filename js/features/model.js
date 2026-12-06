// Modèle de profil par ÉPOQUES — API unique lue par tout le reste de l'app (jamais le pack).
// E1 : LECTURE SEULE. Si meta.profileModel n'existe pas, l'époque e0 est DÉRIVÉE des réglages actuels
// (caracSettings, userPrefs, quête wq-runs) ; rien n'est écrit. Aucun changement de comportement.
// Ids : `id` = id du pack v4 (mat, phc, ing, ver) ; `storeKey` = clé utilisée dans caracHistory (math, phys, si, verb) :
// les clés historiques ne sont JAMAIS renommées (P3).
import { dbGet, dbAll, dbPut } from '../core/db.js';
import { legacyMpPreset, loadPacks } from '../core/packs.js';

let cache = null;
export const invalidateModel = () => { cache = null; };
export const modelIfLoaded = () => cache;   // E6.4b-3b : lecture synchrone du modèle déjà chargé (null sinon), pour la to-do

const roundQ = (min) => Math.round(min / 15) * 15;
const r1 = (x) => Math.round(x * 1000) / 1000;

// ── Construction pure de l'époque e0 depuis les réglages réels (aucune lecture de base ici) ──
export function buildLegacyEpoch({ settings: s, prefs, preset, runsGoal }) {
  const map = preset.mapping;
  const sumW = Object.values(s.subjectWeights).reduce((a, b) => a + b, 0) || 1;
  const competences = preset.competences.map(c => ({
    id: c.id, legacyId: Object.keys(map.competences).find(k => map.competences[k] === c.id), code: c.code, icon: c.icon, label: c.label,
    storeKey: Object.keys(map.competences).find(k => map.competences[k] === c.id),
    subjects: c.subjects.map(sub => {
      const workKey = map.work_keys[sub.id] || sub.id;
      return { id: sub.id, label: sub.label, workKey, pct: r1((s.subjectWeights[workKey] ?? 0) * 100 / sumW) };   // pct GLOBAL réel de l'utilisateur
    })
  }));
  return {
    id: 'e0', start: s.start, end: null, scoring: 'v1',
    pack: { model: preset.model, variant: preset.variant, chosen: [] },
    competences,
    workPct: s.workPct,
    sport: { enabled: prefs.sport !== false, defaultPlan: { course: runsGoal } },
    questGoalKeys: Object.fromEntries(Object.entries(map.quests || {}).filter(([, v]) => v === 'total' || map.work_keys[v])
      .map(([q, v]) => [q, v === 'total' ? 'total' : map.work_keys[v]])),   // id de quête → clé d'objectif (lue du pack, jamais codée en dur)
    legacy: { hoursGoal: { ...s.hoursGoal }, dynamicFrom: s.dynamicFrom },     // objectifs fixes d'avant dynamicFrom (comportement v5.3)
    engine: { alpha: s.alpha, initial: s.initial, scoreZero: s.scoreZero, goalScore: s.goalScore, overScore: s.overScore, overRatio: s.overRatio,
      scoreCap: s.scoreCap, regulariteWeeks: s.regulariteWeeks, weights: s.weights, neutralizeExcused: s.neutralizeExcused, prorateFirstWeek: s.prorateFirstWeek }
  };
}

export function buildLegacyModel(inputs) {
  return { schema: 4, derived: true, epochs: [buildLegacyEpoch(inputs)], carryOver: 'by-id' };
}

// ── Lecture : modèle stocké sinon dérivé (import dynamique de caracs.js : pas de cycle statique) ──
// Entrées de l'époque e0 dérivée : réglages réels, préférences, preset MP* du pack (structure seulement), objectif de sorties.
async function deriveInputs() {
  const { getCaracSettings } = await import('./caracs.js');
  const [settings, prefs, preset, quests] = [await getCaracSettings(), (await dbGet('meta', 'userPrefs'))?.value || {}, await legacyMpPreset(), await dbAll('quests')];
  return { settings, prefs, preset, runsGoal: quests.find(q => q.id === 'wq-runs')?.goalCount || 3 };
}
export async function getModel() {
  if (cache) return cache;
  const stored = (await dbGet('meta', 'profileModel'))?.value;
  if (stored?.epochs?.length) return (cache = stored);
  return (cache = buildLegacyModel(await deriveInputs()));
}

// ── E2.4 : modèle STOCKÉ (migration) ──
// Modèle e0 reconstruit depuis les réglages réels du moment, sans lire ni écrire le modèle stocké.
export const deriveModel = async () => buildLegacyModel(await deriveInputs());
// Forme écrite dans meta.profileModel : plus de drapeau `derived`, version du pack ajoutée.
export async function toStoredModel(m) {
  const { derived, ...rest } = m, p = await loadPacks();
  return { ...rest, schema: 4, packsVersion: `${p.schema}@${p.generated}` };
}
// Tant que le modèle migré n'a QUE l'époque e0 (aucune e1 : l'ouverture d'époques relève de E6), un changement de réglages
// (poids, % de travail, sport, objectif de sorties) met e0 à jour, comme en v5.3 : sans cela il resterait sans effet.
// Retourne true si le modèle stocké a été réécrit ; ne fait rien avant la migration.
export async function refreshSingleEpoch() {
  const stored = (await dbGet('meta', 'profileModel'))?.value;
  if (!stored?.epochs || stored.epochs.length !== 1) return false;
  const fresh = await toStoredModel(await deriveModel());
  const e0 = stored.epochs[0];
  if (e0.source === 'formation') {   // E6.1 (D109, D111) : formation CHOISIE : jamais réécrite depuis les réglages MP* ; seuls le % de travail et le sport (activé ou non) suivent les réglages
    const next = { ...e0, workPct: fresh.epochs[0].workPct, sport: { ...e0.sport, enabled: fresh.epochs[0].sport.enabled } };
    if (JSON.stringify(next) === JSON.stringify(e0)) return false;
    await dbPut('meta', { key: 'profileModel', value: { ...stored, epochs: [next] } });
    invalidateModel();
    return true;
  }
  await dbPut('meta', { key: 'profileModel', value: { ...stored, packsVersion: fresh.packsVersion, epochs: [{ ...e0, ...fresh.epochs[0], id: 'e0' }] } });
  invalidateModel();
  return true;
}

// ── Époques ──
const sortedEpochs = (model) => [...model.epochs].sort((a, b) => a.start.localeCompare(b.start));
export function epochAt(model, mondayKey) {
  const es = sortedEpochs(model);
  let cur = es[0];
  for (const e of es) if (e.start <= mondayKey) cur = e;
  return cur;
}
export const activeEpoch = (model, todayKey) => epochAt(model, todayKey);

// ── Compétences, matières, clés ──
export const competences = (epoch) => epoch.competences;
export const subjectsOf = (epoch, compId) => (epoch.competences.find(c => c.id === compId || c.storeKey === compId)?.subjects) || [];
export const allSubjects = (epoch) => epoch.competences.flatMap(c => c.subjects);
export const workKeyOf = (epoch, subjectId) => allSubjects(epoch).find(s => s.id === subjectId || s.workKey === subjectId)?.workKey;
export const workKeys = (epoch) => allSubjects(epoch).map(s => s.workKey);

// Branches de la toile, dans l'ordre historique de CARACS : sport (si activé), compétences de travail, discipline.
export function branches(epoch) {
  const work = epoch.competences.map(c => ({ id: c.id, storeKey: c.storeKey || c.id, kind: 'work' }));
  return [...(epoch.sport?.enabled ? [{ id: 'dex', storeKey: 'dex', kind: 'sport' }] : []), ...work, { id: 'disc', storeKey: 'disc', kind: 'disc' }];
}

// ── Objectifs d'une semaine (minutes) : remplace caracs.weekGoals ──
// Retour : { byComp:{storeKey:min}, bySubject:{workKey:min}, total, dynamic }.
// Avant dynamicFrom (ou temps libre inconnu) : objectifs fixes hérités (epoch.legacy.hoursGoal) ; une époque sans `legacy` renvoie 0.
export function weekGoals(epoch, mondayKey, freeMinutes) {
  const subjects = allSubjects(epoch);
  const dynFrom = epoch.legacy?.dynamicFrom ?? epoch.start;
  const dynamic = mondayKey >= dynFrom && freeMinutes != null;
  const bySubject = {};
  if (dynamic) {
    const total0 = freeMinutes * epoch.workPct / 100, sum = subjects.reduce((t, s) => t + (s.pct || 0), 0) || 1;
    for (const s of subjects) bySubject[s.workKey] = roundQ(total0 * (s.pct || 0) / sum);
  } else if (epoch.legacy?.hoursGoal) {
    const h = epoch.legacy.hoursGoal, ang = Math.round(h.verb * 2 / 3 * 4) / 4;
    Object.assign(bySubject, { maths: h.math * 60, physique: h.phys * 60, si: h.si * 60, langues: ang * 60, francais: (h.verb - ang) * 60 });
  } else for (const s of subjects) bySubject[s.workKey] = 0;
  const byComp = {};
  for (const c of epoch.competences) byComp[c.storeKey || c.id] = c.subjects.reduce((t, s) => t + (bySubject[s.workKey] || 0), 0);
  return { byComp, bySubject, total: Object.values(byComp).reduce((a, b) => a + b, 0), dynamic };
}

// Clés de matières de travail (ordre de l'époque) et table matières par compétence {storeKey: [workKey…]}.
export const subjectKeys = (epoch) => workKeys(epoch);
export const subjectsByComp = (epoch) => Object.fromEntries(epoch.competences.map(c => [c.storeKey || c.id, c.subjects.map(s => s.workKey)]));
export const questGoalKeys = (epoch) => epoch.questGoalKeys || {};

// Même forme que l'ancien caracs.weekGoals : { <storeKey>:min, <workKey>:min, verb…, total, dynamic } — pour les écrans existants.
export function weekGoalsLegacyShape(epoch, mondayKey, freeMinutes) {
  const g = weekGoals(epoch, mondayKey, freeMinutes);
  return { ...g.bySubject, ...g.byComp, total: g.total, dynamic: g.dynamic };
}

// E6.4b-2 — Une quête de MATIÈRE MP* (anglais, lettres, SI) ne vaut que pour une époque qui la déclare. Une formation CHOISIE (`source: 'formation'`) ne déclare que « wq-work » :
// sans ce filtre, ses quêtes de matières gardaient leur objectif d'origine et recevaient des malus (ou des bonus) sur des matières que la personne n'a pas.
// Une époque migrée (profil MP*, sans `source`) : TOUTES les quêtes valent, comme avant.
export const MATTER_QUESTS = ['wq-langues', 'wq-lettres', 'wq-si'];
export const questApplies = (quest, epoch) => !(epoch && epoch.source === 'formation' && MATTER_QUESTS.includes(quest.id) && !questGoalKeys(epoch)[quest.id]);
