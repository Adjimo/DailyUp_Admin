// DailyUp v4 — scoring v2 (notes lisses, modèle v2c). Port FIDÈLE de phase_C/maths_notes.py.
// Fonctions pures, aucune dépendance, aucune écriture. Parité JS↔Python testée à 1e-9 (tests/parity_scoring.mjs).
// scoring v1 (ancien moteur v5.3) reste dans caracs.js tant que E2.3 n'a pas branché la version par époque.
export const FLOOR = 4.0, TARGET = 15.0, CEIL = 20.0;
export const ALPHA = 0.5, K = 0.30, M = 4.0, Q = 6, R = 3;
export const E0 = 1.0, EMAX = 3.0, FMAX = 1.0, KAPPA = 0.5521;
const _C = -Math.log(1 - (TARGET - FLOOR) / (CEIL - FLOOR));
const sig = (x) => 1 / (1 + Math.exp(-x));

/** Partie positive lisse. */
export const pos = (x) => x * sig(M * x);

/** Note d'UNE semaine selon le ratio r = réalisé / objectif. S(0)=4, S(1)=15, tend vers 20. */
export function S(r) {
  r = Math.max(0, r);
  return FLOOR + (CEIL - FLOOR) * (1 - Math.exp(-_C * (ALPHA * r + (1 - ALPHA) * r * r)));
}

/** Gain de la montée lente (calé : ratio 4/3 depuis 15 = +1,00). */
export const A = 1.0 / (EMAX * Math.tanh((S(4 / 3) - TARGET) / EMAX));

/** Inverse de S par dichotomie (80 itérations, comme en Python). */
export function S_inv(s, hi = 60.0) {
  s = Math.min(Math.max(s, FLOOR), CEIL - 1e-9);
  let lo = 0.0;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (S(mid) < s) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Nouvelle note v' à partir de la note v et de la note de semaine s. */
export function update(v, s, kappa = null) {
  kappa = kappa === null || kappa === undefined ? KAPPA : kappa;
  const e = pos(s - TARGET);
  const gate = Math.exp(-((e / E0) ** 2));
  const Sc = TARGET - pos(TARGET - s);
  const d = Sc - v;
  const upLow = K * pos(d);
  const xv = pos(v - TARGET);
  const loss = K * (pos(v - Sc) - xv) + FMAX * Math.tanh((kappa * xv) / FMAX);
  const x = xv / 5;
  const rise = A * (1 - x ** Q) ** R * EMAX * Math.tanh(e / EMAX);
  return v + upLow - gate * loss + rise;
}

/** Calage de KAPPA (−0,50 après +1 séance puis une semaine à l'objectif). */
export function calibrerKappa() {
  let lo = 0.05, hi = 3.0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const v1 = update(15, S(4 / 3), mid);
    if (update(v1, 15, mid) - v1 > -0.5) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** D41 (option C) : poids des séances en plus tant qu'un sport annoncé est manqué. */
export const EXTRA_MANQUE = 0.5;

/** Sport : plan = {sport: séances annoncées}, done = {sport: séances faites}. null si plan vide.
 *  D40 : d_s plafonné à p_s dans la moyenne pondérée. Séances en trop + non annoncées = extra, ajouté sur l'échelle des ratios (extra / P).
 *  D41 (option C) : tant qu'un sport annoncé est manqué, extra ne compte qu'à EXTRA_MANQUE : une séance en plus compense un peu, sans rattraper. */
export function sportWeek(plan, done) {
  const P = Object.values(plan).reduce((a, b) => a + b, 0);
  if (P <= 0) return null;
  let base = 0, extra = 0, manque = false;
  for (const [s, p] of Object.entries(plan)) {
    if (p > 0) { const d = done[s] || 0; base += (p / P) * S(Math.min(d, p) / p); extra += Math.max(0, d - p); if (d < p) manque = true; }
  }
  for (const [s, n] of Object.entries(done)) if ((plan[s] || 0) <= 0) extra += n;
  return S(S_inv(base) + (manque ? EXTRA_MANQUE : 1) * extra / P);
}

/** Version de notation d'une époque : 'v1' (ancien, e0) ou 'v2' (lisse). Fonction de sélection pour E2.3. */
export function updateByVersion(version, v, s) {
  if (version === 'v2') return update(v, s);
  throw new Error("scoring v1 : utiliser le moteur existant (caracs.js) — non porté ici");
}
