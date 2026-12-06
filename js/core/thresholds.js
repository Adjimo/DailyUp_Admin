// Seuils de dates en données — E5.2. Trois dates qui décidaient, en dur, ce qui est « compté » :
//   ghostBefore : tout ce qui précède reste stocké mais n'est ni affiché ni compté (données « fantômes») ;
//   statsFloor  : début le plus ancien de la période affichée dans les stats ;
//   augustEnd   : fin (exclue) de l'intégration unique des données fantômes (backup.js › integrateAugustData).
// Format meta.thresholds : { version: 1, ghostBefore, statsFloor, augustEnd } (dates 'AAAA-MM-JJ').
// Valeurs par défaut = anciennes constantes : un profil existant (v5.3 ou déjà migré) garde EXACTEMENT les mêmes seuils.
// Un profil NEUF reçoit des seuils neutres (neutralThresholds), écrits une seule fois à sa création.
// Les valeurs d'avant sont actives dès l'import du module (sans chargeur), comme pour l'emploi du temps (E5.3).
import { mondayOf } from './calendar.js';

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const LEGACY = Object.freeze({ version: 1, ghostBefore: '2026-08-15', statsFloor: '2026-08-15', augustEnd: '2026-09-01' });
export const legacyThresholds = () => ({ ...LEGACY });

// Date réelle ? ('2026-02-30' est refusée.)
function isRealDate(k) {
  if (typeof k !== 'string' || !KEY.test(k)) return false;
  const [y, m, d] = k.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}

// Valide un jeu de seuils ; renvoie { ok, problems }. Ne modifie rien. Aucun message ne contient de valeur saisie.
export function validateThresholds(t) {
  const bad = [];
  if (!t || typeof t !== 'object' || t.version !== 1) return { ok: false, problems: ['format'] };
  for (const f of ['ghostBefore', 'statsFloor', 'augustEnd']) if (!isRealDate(t[f])) bad.push(f + ' : date invalide');
  if (!bad.length) {
    if (t.statsFloor < t.ghostBefore) bad.push('statsFloor avant ghostBefore');   // les stats ne remontent pas dans le passé « fantôme »
    if (t.augustEnd < t.ghostBefore) bad.push('augustEnd avant ghostBefore');
  }
  return { ok: bad.length === 0, problems: bad };
}

// Seuils neutres d'un profil neuf : dérivés de sa date d'arrivée, jamais d'une date personnelle.
// Le lundi de la semaine d'arrivée est le premier jour compté (on peut saisir les jours déjà passés de cette semaine) ;
// aucune plage d'intégration (augustEnd = ghostBefore).
export function neutralThresholds(joinDate) {
  const j = isRealDate(joinDate) ? joinDate : null;
  if (!j) return legacyThresholds();   // pas de date fiable : valeurs d'avant (sûres)
  const m = mondayOf(j);
  return { version: 1, ghostBefore: m, statsFloor: m, augustEnd: m };
}

let ACTIVE = { ...LEGACY };
export const getThresholds = () => ({ ...ACTIVE });
export function setThresholds(t) {
  const v = validateThresholds(t);
  if (!v.ok) return v;   // refusé : les seuils actifs ne changent pas
  ACTIVE = { version: 1, ghostBefore: t.ghostBefore, statsFloor: t.statsFloor, augustEnd: t.augustEnd };
  return v;
}
export function resetThresholds() { ACTIVE = { ...LEGACY }; }

export const ghostBefore = () => ACTIVE.ghostBefore;
export const statsFloor = () => ACTIVE.statsFloor;
export const augustEnd = () => ACTIVE.augustEnd;

// Texte lisible de la date (« 15 août »), pour les messages : lit la donnée, jamais une date écrite en dur.
export function thresholdLabel(k) {
  if (!isRealDate(k)) return '';
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}
