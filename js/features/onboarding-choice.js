// E6.4 (a) — Choix de la formation (+ spécialités) et du sport pour un profil NEUF : logique PURE, AUCUNE écriture.
// Produit exactement ce que `setChosenModel(formationId, { chosen, sport })` attend (E6.1) ; l'écriture unique et le branchement dans le tutoriel viennent en E6.4 (b).
// Messages fixes (jamais de valeur saisie). Un sport sous 5 % des séances est signalé (règle du pack), pas refusé.
import { loadPacks } from '../core/packs.js';
import { resolveChosen, buildChosenEpoch } from './model-edit.js';

export const MAX_SESSIONS = 7;                 // séances par semaine et par sport (borne de buildChosenEpoch)
export const MIN_SPORT_SHARE = 0.05;           // pack : sport.rules.min_weight_pct
// Total et parts des séances (même règle que sports.js : poids = séances annoncées / total ; recopié ici pour ne pas brancher sports.js sur le tutoriel, voir le test E4.1).
export const planTotal = (plan) => Object.values(plan || {}).reduce((a, b) => a + b, 0);
const weightsFromPlan = (plan) => { const tot = planTotal(plan); return tot ? Object.fromEntries(Object.entries(plan).filter(([, n]) => n > 0).map(([id, n]) => [id, n / tot])) : null; };
const lab = (l) => (l && (l.fr || l.en)) || '';

// Spécialités à choisir pour une formation : { slots, min, tronc, catalog:[{id,label}] } ; null si la formation n'en demande pas (ou est inconnue).
export async function specialtyInfo(formationId) {
  const p = await loadPacks(), f = p.formations.find((x) => x.id === formationId), m = f && p.models.find((x) => x.id === f.model);
  if (!m || !m.choose) return null;
  return { slots: m.choose.slots?.[f.variant] ?? null, min: m.choose.min_selected || 1, tronc: m.choose.tronc_pct, catalog: (m.spe_catalog || []).map((s) => ({ id: s.id, label: lab(s.label) })) };
}

// Ajoute ou retire une spécialité (jamais plus que `slots`). Retourne un NOUVEAU tableau.
export function toggleSpecialty(chosen, id, slots) {
  const cur = Array.isArray(chosen) ? chosen : [];
  if (cur.includes(id)) return cur.filter((x) => x !== id);
  return cur.length >= slots ? [...cur] : [...cur, id];
}

// Sports du pack : [{ id, label, family }] dans l'ordre du pack, et le plafond du nombre de sports.
export async function sportChoices() {
  const s = (await loadPacks()).sport;
  return { sports: (s.catalog || []).map((x) => ({ id: x.id, label: lab(x.label), family: x.family })), maxSports: s.rules?.max_sports ?? 8 };
}

// Plan = { sportId: séances par semaine }. Retournent un NOUVEAU plan.
export function toggleSport(plan, id, maxSports = 8) {
  const cur = { ...(plan || {}) };
  if (id in cur) { delete cur[id]; return cur; }
  if (Object.keys(cur).length >= maxSports) return cur;
  cur[id] = 1; return cur;
}
export function setSessions(plan, id, n) {
  const cur = { ...(plan || {}) };
  if (!(id in cur)) return cur;
  cur[id] = Math.max(1, Math.min(MAX_SESSIONS, Math.round(Number(n)) || 1)); return cur;
}

// Contrôle du sport choisi : { ok, problems:[messages fixes], small:[sports sous 5 %] }.
export function sportProblems(sport, known = null, maxSports = 8) {
  const problems = [], plan = (sport && sport.plan) || {};
  if (!sport || typeof sport.enabled !== 'boolean') return { ok: false, problems: ['Choix du sport invalide.'], small: [] };
  if (!sport.enabled) return { ok: true, problems: [], small: [] };
  const ids = Object.keys(plan);
  if (!ids.length) problems.push('Choisis au moins un sport, ou désactive le sport.');
  if (ids.length > maxSports) problems.push('Trop de sports choisis.');
  if (ids.some((id) => !Number.isInteger(plan[id]) || plan[id] < 1 || plan[id] > MAX_SESSIONS)) problems.push('Nombre de séances invalide.');
  if (known && ids.some((id) => !known.includes(id))) problems.push('Sport inconnu.');
  const w = problems.length ? null : weightsFromPlan(plan);
  return { ok: problems.length === 0, problems, small: w ? Object.entries(w).filter(([, v]) => v < MIN_SPORT_SHARE).map(([id]) => id) : [] };
}

// Contrôle COMPLET d'un choix avant l'écriture (E6.4 b) : refait la résolution du pack et la construction de l'époque à blanc.
// choice : { formationId, chosen:[ids de spécialités], sport:{ enabled, plan } }. Retour : { ok, problems, opts:{ chosen, sport:{ enabled, defaultPlan } } } pour setChosenModel.
export async function checkOnboardingChoice(choice, { start = '2026-01-05' } = {}) {
  const c = choice || {};
  const r = await resolveChosen(c.formationId, c.chosen || []);
  if (!r.ok) return { ok: false, problems: r.problems, opts: null };
  const sp = c.sport || { enabled: false, plan: {} }, known = (await sportChoices());
  const sc = sportProblems(sp, known.sports.map((s) => s.id), known.maxSports);
  if (!sc.ok) return { ok: false, problems: sc.problems, opts: null };
  const opts = { chosen: [...(c.chosen || [])], sport: { enabled: sp.enabled, defaultPlan: sp.enabled ? { ...sp.plan } : {} } };
  const b = buildChosenEpoch(r.resolved, { start, sport: opts.sport });
  return b.ok ? { ok: true, problems: [], opts } : { ok: false, problems: b.problems, opts: null };
}

