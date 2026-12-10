// D185 (R25) — Poids (part du temps de travail) de chaque compétence, réglables dans le tutoriel d'un profil NEUF : logique PURE, aucune écriture, aucun DOM.
// La formation choisie n'est qu'un EXEMPLE de départ : `weightItems` lit ses parts, `setWeight` en déplace une (les autres se rééquilibrent, total toujours 100 %),
// `applyWeights` rend la variante résolue avec les nouveaux poids (IDENTIQUE à l'entrée si rien n'a changé : le profil MP* et les formations non touchées ne bougent pas).
// Tout est compté en DIXIÈMES de pour cent (1000 = 100 %), comme le brouillon sur mesure ; entrées jamais modifiées.
// `apportion` recopiée du module du brouillon sur mesure (méthode du plus grand reste ; un test interdit à d'autres modules de l'importer).
function apportion(weights, total) {
  const n = weights.length, W = weights.reduce((t, w) => t + w, 0);
  if (!n || !(W > 0) || !Number.isInteger(total) || total < 0) return null;
  const exact = weights.map(w => total * w / W), base = exact.map(Math.floor);
  let rest = total - base.reduce((t, b) => t + b, 0);
  const order = exact.map((e, i) => [e - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) base[order[k][1]]++;
  return base;
}

export const TOTAL_T = 1000;
export const COMP_MIN_T = 50;          // une compétence : au moins 5 %
export const WEIGHT_MSG = Object.freeze({ HINT: 'Ajuste la part de chaque compétence : le total reste à 100 %.', RESET: 'Rétablir', TOTAL: 'Total : 100 %' });

const num = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const validResolved = (r) => r && Array.isArray(r.competences) && r.competences.length >= 2 && r.competences.length <= 6
  && r.competences.every((c) => c && typeof c.id === 'string' && Array.isArray(c.subjects) && c.subjects.length >= 1 && c.subjects.every((s) => s && num(s.pct)) && num(c.pct));

// Minimum d'une compétence : 5 %, ou 1 % par matière si elle en a plus de 5.
const minOf = (c) => Math.max(COMP_MIN_T, c.subjects.length * 10);

// [{ id, label, icon, code, t, min }] ou null (variante inconnue, moins de 2 compétences, minimums impossibles). Les parts viennent de la SOMME des matières de chaque compétence.
export function weightItems(resolved) {
  if (!validResolved(resolved)) return null;
  const sums = resolved.competences.map((c) => c.subjects.reduce((t, s) => t + s.pct, 0));
  const t = apportion(sums, TOTAL_T);
  if (!t) return null;
  const items = resolved.competences.map((c, i) => ({ id: c.id, label: c.label, icon: c.icon, code: c.code, t: t[i], min: minOf(c) }));
  return items.reduce((a, x) => a + x.min, 0) <= TOTAL_T && items.every((x) => x.t >= x.min) ? items : null;
}

// Intervalle permis pour la compétence `id` : [min, TOTAL − somme des minimums des autres].
export function weightRange(items, id) {
  const it = items.find((x) => x.id === id);
  if (!it) return null;
  return { min: it.min, max: TOTAL_T - items.filter((x) => x.id !== id).reduce((a, x) => a + x.min, 0) };
}

// Déplace la part de `id` à `value` (dixièmes, entier, ramené dans l'intervalle) ; les autres se rééquilibrent au prorata de leur marge (valeur − minimum).
// Retour : NOUVEAU tableau (même ordre), somme exacte 1000 ; null si l'identifiant est inconnu ou la valeur n'est pas un nombre.
export function setWeight(items, id, value) {
  const r = weightRange(items, id);
  if (!r || typeof value !== 'number' || !Number.isFinite(value)) return null;
  const v = Math.max(r.min, Math.min(r.max, Math.round(value)));
  const others = items.filter((x) => x.id !== id);
  const D = TOTAL_T - v - others.reduce((a, x) => a + x.t, 0);     // à répartir sur les autres (> 0 : ils gagnent ; < 0 : ils perdent)
  let moved;
  if (D === 0) moved = others.map((x) => x.t);
  else if (D > 0) { const a = apportion(others.map((x) => x.t), D); moved = a && others.map((x, i) => x.t + a[i]); }
  else {
    const cap = others.map((x) => x.t - x.min);
    if (cap.some((c) => c < 0) || cap.reduce((a, c) => a + c, 0) < -D) return null;
    const a = apportion(cap, -D);
    moved = a && others.map((x, i) => x.t - a[i]);
  }
  if (!moved) return null;
  let k = 0;
  return items.map((x) => x.id === id ? { ...x, t: v } : { ...x, t: moved[k++] });
}

export const weightsChanged = (a, b) => !Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.some((x, i) => x.id !== b[i].id || x.t !== b[i].t);

// Variante résolue avec les poids `items`. Rien de changé (mêmes parts qu'au départ) → la MÊME variante, non copiée. Sinon : TOUTES les compétences sont réécrites au dixième (somme exacte 100,0), leurs matières se partagent la part
// au prorata de leurs parts d'origine (au dixième, somme exacte). Retour : variante (nouvel objet) ou null si les poids ne correspondent pas à la variante.
export function applyWeights(resolved, items) {
  const base = weightItems(resolved);
  if (!base || !Array.isArray(items) || items.length !== base.length || items.some((x, i) => x.id !== base[i].id || !Number.isInteger(x.t) || x.t < base[i].min)
    || items.reduce((a, x) => a + x.t, 0) !== TOTAL_T) return null;
  if (!weightsChanged(base, items)) return resolved;
  const competences = resolved.competences.map((c, i) => {
    const sub = apportion(c.subjects.map((s) => s.pct), items[i].t);
    return sub ? { ...c, pct: items[i].t / 10, subjects: c.subjects.map((s, j) => ({ ...s, pct: sub[j] / 10 })) } : null;
  });
  return competences.some((c) => !c) ? null : { ...resolved, competences };
}

// Brouillon minimal pour `radarPreview` (aperçu de la toile) : une matière factice par compétence portant sa part.
export const radarDraft = (items) => ({ competences: items.map((x) => ({ id: x.id, label: x.label, icon: x.icon, subjects: [{ id: x.id + '-p', label: x.label, t: x.t }] })) });
