// Concours : compte à rebours et progression de l'année
import { dbGet, dbPut } from '../core/db.js';

export const SEED_EXAMS = [
  // Écrits 2027 (dates confirmées) : X/ENS 12-16 avril, CCINP 19-23 avril, Centrale 26-29 avril, Mines-Ponts 30 avril puis 3-5 mai.
  { id: 'exam-x-ens',       name: 'X — ENS',         short: 'X/ENS',      date: '2027-04-12', endDate: '2027-04-16', icon: 'building', enabled: true },
  { id: 'exam-ccinp',       name: 'CCINP',           short: 'CCINP',      date: '2027-04-19', endDate: '2027-04-23', icon: 'chip', enabled: true },
  { id: 'exam-centrale',    name: 'Centrale-Supélec',short: 'Centrale',   date: '2027-04-26', endDate: '2027-04-29', icon: 'bolt', enabled: true },
  { id: 'exam-mines-ponts', name: 'Mines-Ponts',     short: 'Mines-Ponts',date: '2027-04-30', endDate: '2027-05-05', icon: 'pickaxe', enabled: true }
];

export function computeYearProgress(firstExamDateStr) {
  if (!firstExamDateStr) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const examDate = new Date(firstExamDateStr);
  examDate.setHours(0, 0, 0, 0);
  let candidateSept = new Date(examDate.getFullYear(), 8, 1);
  if (candidateSept > examDate) candidateSept = new Date(examDate.getFullYear() - 1, 8, 1);
  if (today < candidateSept) return 0;
  if (today >= examDate) return 1;
  const total = examDate - candidateSept;
  const elapsed = today - candidateSept;
  return total > 0 ? elapsed / total : 0;
}

// E6.4b-3a — Les 4 concours de prépa sont écrits au premier lancement pour TOUT profil. Quand une formation hors prépa est choisie, ils sont DÉSACTIVÉS (jamais supprimés :
// l'interrupteur de la page Échéances les réactive). Seule une échéance restée identique à celle d'origine et encore active est touchée ; une échéance modifiée ou ajoutée par la personne ne l'est jamais.
// Retourne le nombre d'échéances désactivées.
export async function disableSeededExams() {
  let n = 0;
  for (const seed of SEED_EXAMS) {
    const cur = await dbGet('exams', seed.id);
    if (cur && cur.enabled !== false && cur.name === seed.name && cur.date === seed.date && cur.endDate === seed.endDate) { await dbPut('exams', { ...cur, enabled: false }); n++; }
  }
  return n;
}
