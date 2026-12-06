// Chargement des seuils (meta.thresholds) en mémoire — E5.2. Lecture seule : aucune écriture ici.
// Absent ou invalide → valeurs d'avant (anciennes constantes).
import { dbGet } from './db.js';
import { resetThresholds, setThresholds } from './thresholds.js';

export async function loadThresholds() {
  let raw = null;
  try { raw = (await dbGet('meta', 'thresholds'))?.value || null; } catch { raw = null; }
  if (!raw) { resetThresholds(); return { source: 'default', problems: [] }; }
  const r = setThresholds(raw);
  if (!r.ok) { resetThresholds(); return { source: 'default', problems: r.problems }; }
  return { source: 'meta', problems: [] };
}
