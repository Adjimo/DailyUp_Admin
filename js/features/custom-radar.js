// L8.5 — Aperçu du radar de la « formation sur mesure » : LOGIQUE PURE (aucune écriture, aucun accès à la base, aucun DOM).
// La toile = les compétences de travail du brouillon (2 à 4) + Sport + Discipline (D160, décision 1) : 4 à 6 branches.
// Un brouillon n'a pas de notes : la toile est dessinée à un niveau NEUTRE (12 = « objectif atteint » de l'échelle d'Orion), jamais à une note inventée.
// Le chiffre de chaque branche de travail = sa part du temps de travail (somme de ses matières) : il bouge pendant le curseur. Sport et Discipline : pas de chiffre.
// Même repère que la carte de l'Accueil (pages/caracs-card.js) : taille 320, échelle 0 → 20, sommets en haut puis dans le sens des aiguilles.
import { competencePct } from './custom-model.js';

export const RADAR = Object.freeze({ SIZE: 320, C: 160, RMAX: 20, R_OUT: 126, ICON_R: 144, LEVEL: 12, RINGS: [5, 10, 15, 20] });
export const SPORT_BRANCH = Object.freeze({ id: '__sport', label: 'Sport', icon: 'run', kind: 'sport' });
export const DISC_BRANCH = Object.freeze({ id: '__disc', label: 'Discipline', icon: 'lotus', kind: 'disc' });

const pctRound = (p) => `${Math.round(p)} %`;
// Branches dans l'ordre de la toile : compétences de travail, puis Sport, puis Discipline.
export function radarBranches(d) {
  if (!d || !Array.isArray(d.competences)) return [];
  const work = d.competences.map((c) => ({ id: c.id, label: c.label, icon: c.icon, kind: 'work', pct: competencePct(c), pctText: pctRound(competencePct(c)) }));
  return [...work, { ...SPORT_BRANCH, pct: null, pctText: '' }, { ...DISC_BRANCH, pct: null, pctText: '' }];
}
const angle = (i, n) => (-90 + i * 360 / n) * Math.PI / 180;
// Point de la branche i (sur n) à la valeur v (écrêtée à 0 → 20).
export function radarPoint(i, n, v, radius = RADAR.R_OUT) {
  const a = angle(i, n), r = radius * Math.min(RADAR.RMAX, Math.max(0, Number.isFinite(v) ? v : 0)) / RADAR.RMAX;
  return [RADAR.C + r * Math.cos(a), RADAR.C + r * Math.sin(a)];
}
const f1 = (x) => x.toFixed(1);
export const radarPolygon = (n, v) => Array.from({ length: n }, (_, i) => radarPoint(i, n, v).map(f1).join(',')).join(' ');
// Position d'une icône en pourcentages de la toile, et côté où s'écrit le chiffre (comme la carte de l'Accueil).
export function iconSpot(i, n) {
  const a = angle(i, n);
  return { left: +((RADAR.C + RADAR.ICON_R * Math.cos(a)) / RADAR.SIZE * 100).toFixed(2), top: +((RADAR.C + RADAR.ICON_R * Math.sin(a)) / RADAR.SIZE * 100).toFixed(2), side: Math.cos(a) < -0.05 ? 'l' : 'r' };
}
// Modèle de dessin complet : anneaux, axes, polygone neutre, points, icônes.
export function radarModel(d) {
  const branches = radarBranches(d), n = branches.length;
  if (n < 3) return null;
  return {
    n, branches,
    rings: RADAR.RINGS.map((v) => radarPolygon(n, v)),
    axes: branches.map((_, i) => radarPoint(i, n, RADAR.RMAX).map(f1)),
    poly: radarPolygon(n, RADAR.LEVEL),
    dots: branches.map((_, i) => radarPoint(i, n, RADAR.LEVEL).map(f1)),
    spots: branches.map((_, i) => iconSpot(i, n))
  };
}
export const RADAR_MSG = Object.freeze({ CAPTION: 'Aperçu de ta toile : la forme se remplira avec tes notes. Le chiffre est la part du temps de travail.', LABEL: 'Aperçu de la toile de ta formation' });
