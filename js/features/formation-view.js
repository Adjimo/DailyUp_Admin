// E6.3 — Recherche de formation et aperçu : logique PURE et LECTURE SEULE (aucune écriture, aucun accès à la base).
// S'appuie sur core/packs.js (fichier data/dailyup_packs_v4.json, mis en cache par le service worker donc disponible hors ligne).
// Toutes les formations du pack sont de confiance « basse » : l'écran affiche simplement « Estimation », sans promettre une exactitude.
import { loadPacks, searchFormations, resolveFormation } from '../core/packs.js';

export const ESTIMATION_LABEL = 'Estimation';
export const ESTIMATION_NOTE = 'Répartition estimée, à ajuster ensuite : elle n’a pas été vérifiée sur les textes officiels.';
export const MAX_RESULTS = 60;          // au-delà, l'écran demande d'affiner la recherche
const lab = (l) => (l && (l.fr || l.en)) || '';

// Catégories qui ont au moins une formation : [{ id, label, count }], dans l'ordre du pack.
export async function categoryChoices() {
  const p = await loadPacks(), n = {};
  for (const f of p.formations) n[f.category] = (n[f.category] || 0) + 1;
  return p.categories.filter((c) => n[c.id]).map((c) => ({ id: c.id, label: lab(c.label), count: n[c.id] }));
}

// Résultats : { items: [{ id, label, category, categoryLabel }], total, truncated }. Requête vide + catégorie vide = tout.
export async function listFormations({ query = '', category = '' } = {}) {
  const p = await loadPacks(), cats = Object.fromEntries(p.categories.map((c) => [c.id, lab(c.label)]));
  const found = String(query).trim() ? await searchFormations(query) : p.formations;
  const all = found.filter((f) => !category || f.category === category);
  const items = all.slice(0, MAX_RESULTS).map((f) => ({ id: f.id, label: lab(f.label), category: f.category, categoryLabel: cats[f.category] || '' }));
  return { items, total: all.length, truncated: all.length > items.length };
}

// Aperçu : compétences de travail (part de chaque compétence et de ses matières, en % du travail), part du temps libre consacrée au travail, mention « Estimation ».
// null si la formation ou sa variante n'existe pas.
export async function formationPreview(formationId) {
  const p = await loadPacks(), f = p.formations.find((x) => x.id === formationId);
  if (!f) return null;
  const r = await resolveFormation(formationId);
  if (!r) return null;
  const cat = p.categories.find((c) => c.id === f.category) || {};
  // Modèle « à choix » (lycée général) : le pack ne donne que le tronc commun ; le reste vient des spécialités que la personne choisira ensuite.
  const mod = p.models.find((x) => x.id === f.model), ch = mod && mod.choose;
  const specialties = ch ? { tronc: ch.tronc_pct, slots: ch.slots[f.variant] || null, each: (ch.each_pct && ch.each_pct[f.variant]) || null, catalog: (mod.spe_catalog || []).map((s) => lab(s.label)) } : null;
  return {
    id: f.id, label: lab(f.label), category: f.category, categoryLabel: lab(cat.label),
    estimation: f.confidence !== 'haute' && f.confidence !== 'moyenne',
    confidence: f.confidence,
    workPct: cat.work_pct == null ? null : { value: cat.work_pct, min: cat.work_pct_min ?? null, max: cat.work_pct_max ?? null },
    competences: r.competences.map((c) => ({ id: c.id, code: c.code, icon: c.icon, label: c.label, pct: c.pct, subjects: c.subjects.map((s) => ({ id: s.id, label: s.label, pct: s.pct })) })),
    specialties,
    total: Math.round(r.competences.reduce((a, c) => a + c.pct, 0) * 10) / 10
  };
}

// Texte d'une part en pourcentage, à la française : 36 → « 36 % », 12,5 → « 12,5 % ».
export const pctText = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} %`;
