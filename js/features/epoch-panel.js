// Panneau « version à venir » de l'écran « Emploi du temps » (E5.6d-4) : état (annulable ? plafond ? avertissements D74) et textes. Module PUR : aucune écriture, aucun écran.
// L'annulation elle-même est dans features/timetable-epochs.js (cancelNextEpoch) ; l'écran est dans pages/epoch-panel.js.
// Aucune valeur saisie n'est reprise dans les textes (genres et nombres seulement).
import { MAX_EPOCHS } from '../core/timetable.js';
import { dateLabel } from './timetable-view.js';
import { epochOverrideWarnings } from './timetable-epochs.js';

// Une version à venir existe seulement si la dernière époque est « next » (lundi de début dans le futur) : c'est la seule qui s'annule.
export function epochPanelModel(view, overrides = [], max = MAX_EPOCHS) {
  const epochs = Array.isArray(view?.epochs) ? view.epochs : [];
  const last = epochs[epochs.length - 1] || null;
  const next = last && last.state === 'next' ? last : null;
  const archived = Math.max(0, epochs.length - 1);                       // époques archivées (celles de `past`)
  const atCap = archived >= max;
  const tables = epochs.length > 1 ? { ...(last.table || {}), past: epochs.slice(0, -1).map(e => ({ until: e.to, table: e.table })) } : null;
  const warnings = tables ? epochOverrideWarnings(Array.isArray(overrides) ? overrides : [], tables) : [];
  return {
    canCancel: !!next, startsOn: next ? next.from : null,
    startsLabel: next ? dateLabel(next.from) : '',
    // Au plafond, une modification qui demanderait une NOUVELLE version est refusée ; si une version à venir existe, elle est simplement remplacée.
    capNotice: atCap && !next ? capText(max) : '',
    warnings
  };
}

export const capText = (max = MAX_EPOCHS) => `Il y a déjà ${max} versions de l’emploi du temps : impossible d’en ajouter une nouvelle. Les modifications ne sont plus possibles tant que l’une d’elles n’est pas annulée.`;

const WHAT = { course: ['un cours', 'des cours'], pause: ['une pause repas', 'des pauses repas'] };
const WHY = { absent: ['n’existe pas dans toutes les versions', 'n’existent pas dans toutes les versions'], different: ['n’est pas le même d’une version à l’autre', 'ne sont pas les mêmes d’une version à l’autre'] };
// Avertissements D74 → lignes de texte, regroupées par genre et par raison (jamais de valeur saisie).
export function warningLines(warnings) {
  const groups = new Map();
  for (const w of warnings || []) { const k = `${w.kind}:${w.reason}`; groups.set(k, (groups.get(k) || 0) + 1); }
  return [...groups].map(([k, n]) => {
    const [kind, reason] = k.split(':'), i = n === 1 ? 0 : 1;
    const why = kind === 'pause' && n === 1 && reason === 'different' ? 'n’est pas la même d’une version à l’autre' : WHY[reason][i];
    return `${n === 1 ? 'Une modification' : `${n} modifications`} du planning « pour toutes les semaines » ${n === 1 ? 'vise' : 'visent'} ${WHAT[kind][i]} qui ${why}.`;
  });
}

// Résultat de cancelNextEpoch → { ok, text }. Jamais de valeur saisie.
export function cancelMessage(res) {
  if (res && res.ok) return { ok: true, text: `La version qui devait commencer le lundi ${dateLabel(res.cancelledStart)} est annulée : l’emploi du temps d’avant continue.` };
  if (res?.reason === 'none') return { ok: false, text: 'Aucune version à venir à annuler.' };
  if (res?.reason === 'started') return { ok: false, text: 'Cette version a déjà commencé : elle ne s’annule pas.' };
  if (res?.reason === 'write') return { ok: false, text: 'Enregistrement impossible pour le moment : rien n’a été modifié. Réessaie.' };
  const p = Array.isArray(res?.problems) && res.problems.length ? ` (${res.problems.join(' ; ')})` : '';
  return { ok: false, text: `Refusé : rien n’a été modifié${p}.` };
}
