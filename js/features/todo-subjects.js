// Matières de la to-do et des cycles (E6.4b-3b, D129).
// Profil MP* (ou toute époque SANS `source: 'formation'`) : les 5 matières de catégorie « travail » de competences.js, exactement comme avant.
// Formation CHOISIE : les matières de l'époque active (id = id de la matière du modèle).
// Lecture synchrone du modèle déjà chargé ; modèle pas encore chargé = comportement d'avant.
import { todayKey } from '../core/dates.js';
import { WORK_KEYS, WORK_SUBJECTS } from './competences.js';
import { allSubjects, epochAt, modelIfLoaded } from './model.js';
import { subjectIconName } from '../ui/icons.js';

const activeEpochNow = () => {
  const m = modelIfLoaded();
  return m?.epochs?.length ? epochAt(m, todayKey()) : null;
};
export const isChosenFormation = () => activeEpochNow()?.source === 'formation';

// [{ id, label, work }] : même forme que WORK_SUBJECTS.
export function todoWorkSubjects() {
  const e = activeEpochNow();
  if (e?.source !== 'formation') return WORK_SUBJECTS;
  return allSubjects(e).map(s => ({ id: s.id, label: s.label, work: s.workKey }));
}
// Empreinte des matières : change quand le modèle change de matières (invalide le cycle en mémoire).
export const todoSubjectsSig = () => (isChosenFormation() ? 'F:' : 'M:') + todoWorkSubjects().map(s => s.id).join(',');

// E6.4b-3b (3) : lignes de la saisie du temps de travail. Profil MP* : les 5 clés d'avant (+ « autre » s'il a du temps) ; formation choisie : les clés de l'époque, « autre » s'il a du temps,
// et toute clé inconnue qui a déjà du temps saisi (jamais de temps caché).
export function workEntryKeys(bySubject = {}) {
  const logged = (k) => (bySubject?.[k] || 0) > 0;
  if (!isChosenFormation()) return [...WORK_KEYS, ...(logged('autre') ? ['autre'] : [])];
  const mine = todoWorkSubjects().map(x => x.work);
  const extra = Object.keys(bySubject || {}).filter(k => k !== 'autre' && !mine.includes(k) && logged(k));
  return [...mine, ...extra, ...(logged('autre') ? ['autre'] : [])];
}
// Libellé et icône d'une ligne : ceux de `SUBJECTS` si la clé y est, sinon ceux de la matière de l'époque.
// L8.2 : une matière sur mesure supprimée (archivée dans le modèle) garde son NOM pour le temps déjà saisi ; sans archive, la clé comme avant.
const archivedLabel = (key) => modelIfLoaded()?.archivedSubjects?.find(a => a.workKey === key || a.id === key)?.label;
export const workEntryMeta = (key, SUBJECTS) => SUBJECTS[key] || { label: todoWorkSubjects().find(x => x.work === key)?.label || archivedLabel(key) || key, icon: subjectIconName(key) };   // D158 : icône par mots-clés (livre si inconnue)

// E6.4b-3c : lignes du graphique de répartition par matière (Stats). Profil MP* : exactement l'ancien calcul (libellé de SUBJECTS ou la clé, couleur de la palette ou #999).
// Formation CHOISIE : libellé de la matière de l'époque, et une couleur distincte par clé inconnue de la palette (jamais le même gris pour toutes).
export function subjectChartRows(totals, SUBJECTS, palette, extraColors = []) {
  const entries = Object.entries(totals || {}).filter(([, m]) => m > 0);
  if (!isChosenFormation()) return entries.map(([key, m]) => ({ key, minutes: m, label: SUBJECTS[key]?.label || key, color: palette[key] || '#999' }));
  const used = new Set(entries.map(([k]) => palette[k]).filter(Boolean));
  const pool = extraColors.filter(c => c && !used.has(c));
  let i = 0;
  return entries.map(([key, m]) => ({
    key, minutes: m, label: workEntryMeta(key, SUBJECTS).label,
    color: palette[key] || (pool.length ? pool[i++ % pool.length] : '#999')
  }));
}
