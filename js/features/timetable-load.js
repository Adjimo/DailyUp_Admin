// Chargement de l'emploi du temps (meta.timetable) en mémoire — E5.3. Lecture seule : aucune écriture ici.
// Absent ou invalide → valeurs d'avant (constantes de planning-data.js converties, actives par défaut dans core/timetable.js) :
// le planning garde le même comportement.
import { dbGet } from '../core/db.js';
import { resetTimetable, setTimetable } from '../core/timetable.js';

export async function loadTimetable() {
  let raw = null;
  try { raw = (await dbGet('meta', 'timetable'))?.value || null; } catch { raw = null; }
  if (!raw) { resetTimetable(); return { source: 'default', problems: [] }; }
  const r = setTimetable(raw);
  if (r.ok) return { source: 'meta', problems: [] };
  resetTimetable();
  return { source: 'default', problems: r.problems };
}
