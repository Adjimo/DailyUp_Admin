// L8.3 — Écran « Ma formation sur mesure », partie 1 (cartes de compétences) : LOGIQUE DE L'ÉCRAN. Aucune écriture ici (l'écriture est `saveCustomDraft`, custom-apply.js, appelée par la page).
// Points de départ : page blanche, formation du catalogue (avec ses spécialités), formation actuelle (seulement si elle se relit sans perte). Cartes : modèle d'affichage, renommer (avec sa matière unique),
// icône (liste fermée), ajouter, supprimer. Les fonctions ne modifient jamais leur entrée. Les textes d'erreur viennent de custom-model.js (messages FIXES, jamais une valeur saisie).
import { createBlank, createFromFormation, renameCompetence, renameSubject, setLocked, setSubjectPct, pctRange, addSubject, removeSubject, renameDraft, setCompetenceIcon, addCompetence, removeCompetence, competencePct, subjectPct, totalPct, validateDraft,
  MIN_COMPETENCES, MAX_COMPETENCES, MIN_SUBJECTS, MAX_SUBJECTS, NAME_MAX, MSG as DMSG } from './custom-model.js';
import { resolveChosen } from './model-edit.js';
import { knownIdsOf } from './custom-apply.js';
import { formationPreview } from './formation-view.js';

export const SMSG = {
  BLANK_HINT: 'Deux compétences à remplir : tu les renommes, tu en ajoutes ou tu en retires.',
  CURRENT_HINT: 'Tu pars de ta formation actuelle et tu changes ce que tu veux.',
  CATALOG_HINT: 'Tu pars d’un exemple du catalogue : rien n’est figé.',
  START: 'Par quoi veux-tu commencer ?',
  MATTERS_HINT: 'Touche une matière pour régler sa part. Le total reste toujours à 100 %.',
  SUB_FULL: 'Huit matières au maximum par compétence.',
  ADD_FULL: 'Quatre compétences au maximum.',
  CANT_START: 'Impossible de partir de cette formation. Rien n’a été modifié.',
  NO_CURRENT: 'Ta formation actuelle ne peut pas servir de point de départ.',
  ARM_SAVE: 'Appuie encore une fois pour enregistrer. Ton historique et tes notes passées ne changent pas.',
  SAVE_BAD: 'Complète ton brouillon avant d’enregistrer.'
};

// Icônes proposées pour une compétence : des noms de la bibliothèque `ui/icons.js` (le test vérifie que chacun se dessine). Libellés courts, en français.
export const ICON_CHOICES = [
  ['book', 'Livre'], ['books', 'Cours'], ['sigma', 'Maths'], ['atom', 'Physique'], ['flask', 'Chimie'], ['chip', 'Technologie'], ['code', 'Code'], ['database', 'Données'],
  ['globe', 'Langues'], ['pen', 'Écriture'], ['column', 'Histoire'], ['scale', 'Droit'], ['people', 'Société'], ['chart', 'Économie'], ['briefcase', 'Métier'], ['building', 'Institutions'],
  ['cross', 'Santé'], ['stethoscope', 'Médecine'], ['dna', 'Biologie'], ['leaf', 'Nature'], ['wrench', 'Atelier'], ['palette', 'Arts'], ['music', 'Musique'], ['mic', 'Oral'],
  ['speech', 'Échanges'], ['target', 'Objectif'], ['lotus', 'Bien-être'], ['bolt', 'Énergie']
].map(([value, label]) => ({ value, label }));

const fixedText = (r) => (r && Array.isArray(r.problems) && r.problems.find((p) => Object.values(DMSG).includes(p))) || DMSG.DRAFT;
const pctFmt = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} %`;

// ── Lecture ──
// Cartes : une par compétence, dans l'ordre du brouillon. `pct` = somme de ses matières (D160 décision 3) ; les matières sont en LECTURE SEULE (leur réglage = L8.4).
export function cardsOf(d) {
  const many = d.competences.length > MIN_COMPETENCES;
  return d.competences.map((c) => ({
    id: c.id, label: c.label, icon: c.icon, pct: competencePct(c), pctText: pctFmt(competencePct(c)), canRemove: many, canAddSubject: c.subjects.length < MAX_SUBJECTS,
    subjects: c.subjects.map((s) => ({ id: s.id, label: s.label, pctText: pctFmt(subjectPct(s)), locked: !!s.locked }))
  }));
}
export const canAddCompetence = (d) => d.competences.length < MAX_COMPETENCES;
export function summaryOf(d) {
  const n = d.competences.length, problems = validateDraft(d);
  return { count: n, total: totalPct(d), text: `${n} compétence${n > 1 ? 's' : ''} · ${pctFmt(totalPct(d))}`, problems, ready: problems.length === 0, canAdd: canAddCompetence(d) };
}
// Texte de la confirmation avant de retirer une compétence (le nom saisi sert seulement de titre, posé en nœud texte par la page).
export function removeNote(d, id) {
  const c = d.competences.find((x) => x.id === id); if (!c) return null;
  const n = c.subjects.length;
  return `${n === 1 ? 'Sa matière sera retirée' : `Ses ${n} matières seront retirées`} et ${pctFmt(competencePct(c))} seront redistribués aux autres compétences. Rien n’est écrit tant que tu n’as pas enregistré.`;
}

// ── Modifications des cartes ──
const isDefaultSubject = (label, compLabel) => label === compLabel || /^Matière \d+$/.test(label);
// Renomme la compétence ; si elle n'a qu'UNE matière et que celle-ci porte encore le nom d'origine (nom de la compétence ou « Matière n »), la matière prend le nouveau nom (sinon un refus de doublon est ignoré : seul le nom de la compétence change).
export function renameCard(d, id, raw) {
  const c = d.competences.find((x) => x.id === id);
  const r = renameCompetence(d, id, raw); if (!r.ok) return { ok: false, text: fixedText(r) };
  let out = r.draft;
  if (c && c.subjects.length === 1 && isDefaultSubject(c.subjects[0].label, c.label)) {
    const rs = renameSubject(out, c.subjects[0].id, raw);
    if (rs.ok) out = rs.draft;
  }
  return { ok: true, draft: out };
}
export function renameFormation(d, raw) { const r = renameDraft(d, raw); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: fixedText(r) }; }
export function setIcon(d, id, icon) {
  if (!ICON_CHOICES.some((x) => x.value === icon)) return { ok: false, text: DMSG.ICON };
  const r = setCompetenceIcon(d, id, icon); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: fixedText(r) };
}
export function addCard(d, raw, icon = 'book') {
  if (!canAddCompetence(d)) return { ok: false, text: SMSG.ADD_FULL };
  if (!ICON_CHOICES.some((x) => x.value === icon)) return { ok: false, text: DMSG.ICON };
  const r = addCompetence(d, raw, { icon }); return r.ok ? { ok: true, draft: r.draft, id: r.id } : { ok: false, text: fixedText(r) };
}
export function removeCard(d, id) { const r = removeCompetence(d, id); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: fixedText(r) }; }

// ── L8.4 : matières (curseur, verrou, nom, ajout, retrait) ──
const findSubject = (d, id) => { for (const c of d.competences) { const s = c.subjects.find((x) => x.id === id); if (s) return { c, s }; } return null; };
// Modèle d'affichage du panneau d'une matière. `range` = plage du curseur EN POURCENTS ({ min, max }) ou null (verrouillée / toutes les autres verrouillées : curseur inactif, `why` dit pourquoi).
export function subjectOf(d, id) {
  const f = findSubject(d, id); if (!f) return null;
  const r = pctRange(d, id);
  const why = f.s.locked ? DMSG.LOCKED : (r ? '' : DMSG.ALL_LOCKED);
  return { id: f.s.id, label: f.s.label, pct: subjectPct(f.s), pctText: pctFmt(subjectPct(f.s)), locked: !!f.s.locked, comp: { id: f.c.id, label: f.c.label },
    range: r ? { min: r.min / 10, max: r.max / 10 } : null, why, canRemove: f.c.subjects.length > MIN_SUBJECTS };
}
const wrapOp = (r) => (r.ok ? { ok: true, draft: r.draft } : { ok: false, text: fixedText(r) });
// Part d'une matière, en POURCENTS (valeur hors plage ramenée à la limite : `clamped`) ; les autres matières NON verrouillées absorbent l'écart (custom-model.js).
export function setPct(d, id, value) { const r = setSubjectPct(d, id, value); return r.ok ? { ok: true, draft: r.draft, applied: r.applied, clamped: r.clamped } : { ok: false, text: fixedText(r) }; }
export function toggleLock(d, id) {
  const f = findSubject(d, id); if (!f) return { ok: false, text: DMSG.UNKNOWN };
  if (!f.s.locked && d.competences.flatMap((c) => c.subjects).filter((x) => !x.locked).length <= 1) return { ok: false, text: DMSG.ALL_LOCKED };   // jamais toutes verrouillées : plus rien ne pourrait bouger
  return wrapOp(setLocked(d, id));
}
export function renameSub(d, id, raw) { return wrapOp(renameSubject(d, id, raw)); }
export function addSub(d, compId, raw) {
  const c = d.competences.find((x) => x.id === compId);
  if (c && c.subjects.length >= MAX_SUBJECTS) return { ok: false, text: SMSG.SUB_FULL };
  const r = addSubject(d, compId, raw); return r.ok ? { ok: true, draft: r.draft, id: r.id } : { ok: false, text: fixedText(r) };
}
export function removeSub(d, id) { return wrapOp(removeSubject(d, id)); }
export function removeSubNote(d, id) {
  const f = findSubject(d, id); if (!f) return null;
  return `Sa part (${pctFmt(subjectPct(f.s))}) sera redistribuée aux autres matières non verrouillées. Rien n’est écrit tant que tu n’as pas enregistré.`;
}

// ── Points de départ ──
// L'époque la plus récente d'un modèle stocké (celle que l'écriture remplace ou prolonge, comme `applyCustomDraft`).
export function latestEpoch(m) {
  const es = [...(Array.isArray(m?.epochs) ? m.epochs : [])].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return es[es.length - 1] || null;
}
// Relecture SANS PERTE d'une époque : seulement si chaque identifiant de compétence et de matière vaut sa clé de stockage (profils neufs, formations du catalogue, sur mesure) et si les % totalisent 100.
// Un profil migré (clés d'avant) n'est pas relu : le départ « formation actuelle » n'est alors pas proposé. Retour : une « variante résolue » ou null.
export function resolvedFromEpoch(e) {
  if (!e || !Array.isArray(e.competences) || !e.competences.length) return null;
  let total = 0;
  const competences = [];
  for (const c of e.competences) {
    if (!c || typeof c.id !== 'string' || (c.storeKey !== undefined && c.storeKey !== c.id) || !Array.isArray(c.subjects) || !c.subjects.length) return null;
    const subjects = [];
    for (const s of c.subjects) {
      if (!s || typeof s.id !== 'string' || (s.workKey !== undefined && s.workKey !== s.id) || typeof s.pct !== 'number' || !Number.isFinite(s.pct) || s.pct < 0) return null;
      subjects.push({ id: s.id, label: s.label, pct: s.pct }); total += s.pct;
    }
    competences.push({ id: c.id, code: c.code, icon: c.icon, label: c.label, pct: subjects.reduce((t, s) => t + s.pct, 0), subjects });
  }
  if (Math.abs(total - 100) > 0.05) return null;
  const custom = e.custom && typeof e.custom.name === 'string' ? e.custom.name : null;
  const model = e.pack && typeof e.pack.model === 'string' && e.pack.model !== 'custom' ? e.pack.model : null;
  return { model, variant: model ? (e.pack.variant ?? null) : null, formation: model ? (e.pack.formation ?? null) : null, label: custom || 'Ma formation', competences, chosen: [] };
}
// Chaque départ rend { ok, draft } ou { ok:false, text }. `m` = modèle stocké (pour les identifiants déjà utilisés, D72).
const known = (m) => knownIdsOf(m);
export function startBlank(m, opts = {}) {
  const r = createBlank({ knownIds: known(m), ...opts }); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: fixedText(r) };
}
export async function startFromFormation(m, formationId, chosen = [], opts = {}) {
  let rc; try { rc = await resolveChosen(formationId, chosen); } catch { return { ok: false, text: SMSG.CANT_START }; }
  if (!rc.ok) return { ok: false, text: SMSG.CANT_START };
  let label = null; try { label = (await formationPreview(formationId))?.label || null; if (label && label.length > NAME_MAX) label = label.slice(0, NAME_MAX - 1).trimEnd() + '…'; } catch { label = null; }   // le nom de l'exemple (lecture seule), raccourci à 60 caractères avec « … » s'il est plus long (4 formations) ; sinon « Ma formation »
  const r = createFromFormation(rc.resolved, { knownIds: known(m), ...(label ? { name: label } : {}), ...opts }); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: SMSG.CANT_START };
}
export function startFromCurrent(m, opts = {}) {
  const res = resolvedFromEpoch(latestEpoch(m)); if (!res) return { ok: false, text: SMSG.NO_CURRENT };
  const r = createFromFormation(res, { knownIds: known(m), ...opts }); return r.ok ? { ok: true, draft: r.draft } : { ok: false, text: SMSG.NO_CURRENT };
}
export const canStartFromCurrent = (m) => startFromCurrent(m, { nonce: 'chk' }).ok;
