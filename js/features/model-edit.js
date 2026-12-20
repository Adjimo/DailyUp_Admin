// E6.1 — Écrire un modèle CHOISI (une formation) pour un profil SANS historique. Logique pure + une écriture. AUCUN écran.
// P1 : la composition choisie est COPIÉE dans meta.profileModel (époque e0, source: 'formation') ; l'app ne relit plus le pack pour calculer.
// Un profil qui a un historique est REFUSÉ sans rien écrire (décision 1 : jamais de recalcul du passé) : il passera par une nouvelle époque (E6.2).
// Les messages d'erreur sont fixes : jamais une valeur saisie (identifiant de formation, nom…).
import { dbDelete, dbGet, dbPut } from '../core/db.js';
import { loadPacks, resolveFormation } from '../core/packs.js';
import { hasHistory, syncPrepaCalendar } from '../core/calendar-load.js';
import * as model from './model.js';

export const MODEL_SOURCE = 'formation';          // marque l'époque choisie : refreshSingleEpoch ne réécrit plus ses compétences (D109)
export const WORK_PCT_MIN = 30, WORK_PCT_MAX = 100;
const RESERVED = ['dex', 'disc'];                 // branches globales : jamais un identifiant de compétence de travail
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const lab = (l, lang = 'fr') => (l && (l[lang] || l.fr)) || '';
const tenths = (x) => Math.round(x * 10);

// ── Spécialités (modèles à choix, ex. lycée général) : tronc + une compétence par spécialité choisie, parts égales à 0,1 près ──
// Règle du pack (`choose.pct_rule`, `equal_split_0.1`) : (100 − tronc) / n arrondi à 0,1 ; le reste est réparti 0,1 par 0,1 en commençant par la première.
export function equalSplit(totalPct, n) {
  const t = tenths(totalPct), base = Math.floor(t / n), rest = t - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < rest ? 1 : 0)) / 10);
}

// Variante résolue d'une formation (+ spécialités choisies). Retour : { ok, resolved } ou { ok:false, reason:'unknown'|'choice', problems:[messages fixes] }.
export async function resolveChosen(formationId, chosen = [], lang = 'fr') {
  const base = typeof formationId === 'string' ? await resolveFormation(formationId, lang) : null;
  if (!base) return { ok: false, reason: 'unknown', problems: ['Formation inconnue.'] };
  const p = await loadPacks(), m = p.models.find(x => x.id === base.model);
  if (!m?.choose) {
    if (Array.isArray(chosen) && chosen.length) return { ok: false, reason: 'choice', problems: ['Cette formation n’a pas de spécialités à choisir.'] };
    return { ok: true, resolved: { ...base, chosen: [] } };
  }
  const slots = m.choose.slots?.[base.variant], tronc = m.choose.tronc_pct, min = m.choose.min_selected || 1;
  const ids = Array.isArray(chosen) ? chosen : null;
  if (!ids || !Number.isInteger(slots)) return { ok: false, reason: 'choice', problems: ['Choix de spécialités invalide.'] };
  if (ids.length < min || ids.length > slots) return { ok: false, reason: 'choice', problems: ['Nombre de spécialités invalide.'] };
  if (new Set(ids).size !== ids.length) return { ok: false, reason: 'choice', problems: ['Une spécialité est choisie deux fois.'] };
  const spes = ids.map(id => (m.spe_catalog || []).find(s => s.id === id));
  if (spes.some(s => !s)) return { ok: false, reason: 'choice', problems: ['Spécialité inconnue.'] };
  const parts = equalSplit(100 - tronc, ids.length);   // « rescale_if_fewer » : moins de spécialités que de places → elles se partagent (100 − tronc)
  const competences = [...base.competences, ...spes.map((s, i) => ({
    id: s.id, code: s.code, icon: s.icon, label: lab(s.label, lang), pct: parts[i],
    subjects: s.subjects.map(sub => ({ id: sub.id, label: lab(sub.label, lang), pct: Math.round(parts[i] * sub.share) / 100 }))
  }))];
  return { ok: true, resolved: { ...base, competences, chosen: [...ids] } };
}

// ── Construction PURE de l'époque e0 choisie (aucune lecture, aucune écriture, entrées non modifiées) ──
// opts : { start:'AAAA-MM-JJ' (obligatoire), workPct (30 à 100, défaut 80), sport:{ enabled, defaultPlan:{ sportId: séances/semaine } } (défaut : désactivé) }
// Retour : { ok, epoch } ou { ok:false, problems:[messages fixes] }.
export function buildChosenEpoch(resolved, opts = {}) {
  const problems = [];
  const workPct = opts.workPct === undefined ? 80 : opts.workPct;
  const sport = opts.sport === undefined ? { enabled: false, defaultPlan: {} } : opts.sport;
  if (!resolved || !Array.isArray(resolved.competences) || !resolved.competences.length || resolved.competences.length > 6) problems.push('Formation invalide.');
  if (typeof opts.start !== 'string' || !DATE_RE.test(opts.start) || Number.isNaN(Date.parse(opts.start + 'T12:00:00'))) problems.push('Date de début invalide.');
  if (typeof workPct !== 'number' || !Number.isFinite(workPct) || workPct < WORK_PCT_MIN || workPct > WORK_PCT_MAX) problems.push('Part de travail invalide.');
  const plan = sport && typeof sport === 'object' ? sport.defaultPlan : null;
  if (!sport || typeof sport.enabled !== 'boolean' || !plan || typeof plan !== 'object' || Array.isArray(plan)
    || Object.entries(plan).some(([k, v]) => !k || !Number.isInteger(v) || v < 1 || v > 7)) problems.push('Plan de séances invalide.');
  if (resolved && resolved.custom !== undefined) {   // L8.2 : { v:1, name (1 à 60 caractères), base:{model,variant,formation}|null }
    const c = resolved.custom, nm = c && typeof c === 'object' ? c.name : null;
    if (!c || typeof c !== 'object' || Array.isArray(c) || c.v !== 1 || typeof nm !== 'string' || !nm.trim() || nm.length > 60) problems.push('Formation invalide.');
  }
  if (problems.length) return { ok: false, problems };
  const comps = [];
  for (const c of resolved.competences) {
    const subjects = Array.isArray(c?.subjects) ? c.subjects : [];
    if (typeof c?.id !== 'string' || !c.id || RESERVED.includes(c.id) || !subjects.length) { problems.push('Compétence invalide.'); break; }
    comps.push({ id: c.id, storeKey: c.id, code: c.code, icon: c.icon, label: c.label,
      subjects: subjects.map(s => ({ id: s.id, label: s.label, workKey: s.id, pct: s.pct })) });   // workKey = id (profil neuf, C_architecture §2.1)
  }
  const subs = comps.flatMap(c => c.subjects), sum = subs.reduce((t, s) => t + (typeof s.pct === 'number' ? s.pct : NaN), 0);
  if (!problems.length) {
    if (new Set(comps.map(c => c.id)).size !== comps.length || new Set(subs.map(s => s.workKey)).size !== subs.length) problems.push('Identifiants en double.');
    else if (!Number.isFinite(sum) || Math.abs(sum - 100) > 0.05) problems.push('La répartition du travail ne fait pas 100 %.');
  }
  if (problems.length) return { ok: false, problems };
  const epoch = {
    id: 'e0', start: opts.start, end: null, scoring: 'v2', source: MODEL_SOURCE,
    pack: { model: resolved.model, variant: resolved.variant, formation: resolved.formation, chosen: [...(resolved.chosen || [])] },
    competences: comps, workPct,
    sport: { enabled: sport.enabled, defaultPlan: { ...plan } },
    questGoalKeys: { 'wq-work': 'total' }    // seule quête de travail commune à tous les profils ; les quêtes de matières MP* n'en font pas partie
  };
  if (resolved.custom !== undefined) epoch.custom = JSON.parse(JSON.stringify(resolved.custom));   // L8.2 (D164) : formation SUR MESURE ; absent pour une formation du catalogue (époque identique à avant)
  return { ok: true, epoch };
}

// ── Écriture : UNE écriture de meta.profileModel (+ le % de travail des réglages s'il diffère, avec retour arrière si elle échoue) ──
// Retour : { ok, epoch } ou { ok:false, reason:'unknown'|'choice'|'invalid'|'history'|'epochs'|'write', problems }. Tout refus = RIEN d'écrit.
export async function setChosenModel(formationId, opts = {}) {
  const r = await resolveChosen(formationId, opts.chosen);
  if (!r.ok) return r;
  return setResolvedModel(r.resolved, opts);
}
// L8.2 (D164) : même écriture pour une variante DÉJÀ résolue (formation du catalogue ou sur mesure). Aucun changement de comportement pour setChosenModel.
export async function setResolvedModel(resolved, opts = {}) {
  const { getCaracSettings, saveCaracSettings } = await import('./caracs.js');   // import dynamique : pas de cycle statique (comme model.js)
  const cfg = await getCaracSettings();
  const b = buildChosenEpoch(resolved, { start: opts.start === undefined ? cfg.start : opts.start, workPct: opts.workPct === undefined ? cfg.workPct : opts.workPct, sport: opts.sport });
  if (!b.ok) return { ok: false, reason: 'invalid', problems: b.problems };
  if (await hasHistory()) return { ok: false, reason: 'history', problems: [] };
  let before;
  try { before = await dbGet('meta', 'profileModel'); } catch { return { ok: false, reason: 'write', problems: [] }; }
  if (before?.value?.epochs?.length > 1) return { ok: false, reason: 'epochs', problems: [] };   // plusieurs époques : E6.2
  const value = await model.toStoredModel({ schema: 4, epochs: [b.epoch], carryOver: 'by-id' });
  try { await dbPut('meta', { key: 'profileModel', value }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  model.invalidateModel();
  if (b.epoch.workPct !== cfg.workPct) {
    try { await saveCaracSettings({ workPct: b.epoch.workPct }); }
    catch {
      try { if (before) await dbPut('meta', before); else await dbDelete('meta', 'profileModel'); } catch { /* retour arrière impossible : l'état est signalé par « write » */ }
      model.invalidateModel();
      return { ok: false, reason: 'write', problems: [] };
    }
  }
  await syncPrepaCalendar(resolved.formation);   // périodes de révisions / concours : seulement pour une filière MP* (non bloquant)
  try { const { purgeProgrammeTodo } = await import('./todo.js'); await purgeProgrammeTodo(); } catch { /* non bloquant : le modèle est écrit ; la to-do garde seulement ses éléments de prépa */ }   // E7 L4 (R16)
  return { ok: true, epoch: b.epoch };
}
