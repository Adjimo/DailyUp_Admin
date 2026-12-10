// E6.5b-2 — Changer de formation et annuler le changement à venir : les SEULES écritures de « Ma formation ». UNE écriture de meta.profileModel par opération (switchModel / cancelNextModel).
// Messages FIXES : jamais une valeur saisie (identifiant, nom…). Le % de travail et le sport sont repris EXPLICITEMENT de l'époque la plus récente : sans historique, switchModel délègue à setChosenModel,
// qui désactiverait le sport si on ne le passait pas. Jamais d'écriture sans passer par ces deux fonctions.
import { switchModel, switchResolvedModel, cancelNextModel } from './model-switch.js';
import { resolveChosen } from './model-edit.js';
import { applyWeights } from './onboarding-weights.js';
import { MSG } from './my-formation.js';
import * as model from './model.js';

export const CMSG = {
  NOT_READY: 'Choisis d’abord une formation (et tes spécialités si on te les demande).',
  ARM_CHANGE: 'Appuie encore une fois pour confirmer. Ton historique et tes notes passées ne changent pas.',
  ARM_CANCEL: 'Appuie encore une fois pour annuler le changement de formation prévu.',
  SAME: 'C’est déjà ta formation : rien n’a été modifié.',
  REVERTED: 'Retour à ta formation actuelle : plus aucun changement prévu.',
  SAVED_NOW: 'Formation enregistrée.',
  CANCELLED: 'Changement annulé : tu gardes ta formation actuelle.',
  NONE: 'Aucun changement à annuler.',
  STARTED: 'Ce changement a déjà commencé : il ne peut plus être annulé.',
  UNKNOWN: 'Cette formation n’est pas disponible. Rien n’a été modifié.',
  CHOICE: 'Vérifie le choix des spécialités. Rien n’a été modifié.',
  WRITE: 'Enregistrement impossible. Rien n’a été modifié.',
  NOMODEL: 'Ton profil doit d’abord être mis à jour. Rien n’a été modifié.',
  OTHER: 'Changement impossible. Rien n’a été modifié.'
};
const dayText = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
const clone = (x) => JSON.parse(JSON.stringify(x));

// Résultat de switchModel → { ok, text }. Jamais de valeur saisie dans `text` (seulement la date du prochain lundi, calculée par l'app).
export function changeMessage(r) {
  if (!r || typeof r !== 'object') return { ok: false, text: CMSG.OTHER };
  if (r.ok) {
    if (r.unchanged) return { ok: true, text: CMSG.SAME };
    if (r.reverted) return { ok: true, text: CMSG.REVERTED };
    if (r.startsOn) return { ok: true, text: `Changement enregistré : ta nouvelle formation commence le lundi ${dayText(r.startsOn)}.` };
    return { ok: true, text: CMSG.SAVED_NOW };
  }
  const t = { unknown: CMSG.UNKNOWN, choice: CMSG.CHOICE, limit: MSG.LIMIT, write: CMSG.WRITE, nomodel: CMSG.NOMODEL }[r.reason];
  return { ok: false, text: t || CMSG.OTHER };
}
export function cancelChangeMessage(r) {
  if (r?.ok) return { ok: true, text: CMSG.CANCELLED };
  return { ok: false, text: { none: CMSG.NONE, started: CMSG.STARTED, write: CMSG.WRITE }[r?.reason] || CMSG.OTHER };
}

// choice = { formationId, chosen:[ids de spécialités] }. Retour { ok, text }. Tout refus = RIEN d'écrit.
export async function changeFormation(choice) {
  if (!choice || typeof choice.formationId !== 'string' || !choice.formationId) return { ok: false, text: CMSG.NOT_READY };
  let m; try { m = await model.getModel(); } catch { return { ok: false, text: CMSG.WRITE }; }
  const es = [...(m?.epochs || [])].sort((a, b) => a.start.localeCompare(b.start)), last = es[es.length - 1];
  if (!last) return { ok: false, text: CMSG.NOMODEL };
  const opts = { chosen: Array.isArray(choice.chosen) ? [...choice.chosen] : [], workPct: last.workPct, sport: clone(last.sport) };
  // D190 : parts des compétences réglées dans le panneau (curseurs du tutoriel, D185). Sans réglage (ou parts d'origine) : exactement comme avant.
  if (Array.isArray(choice.items)) {
    const rr = await resolveChosen(choice.formationId, opts.chosen).catch(() => null);
    if (!rr || !rr.ok) return changeMessage(rr || { ok: false, reason: 'unknown' });
    const resolved = applyWeights(rr.resolved, choice.items);
    if (!resolved) return { ok: false, text: CMSG.OTHER };
    return changeMessage(await switchResolvedModel(resolved, opts));
  }
  return changeMessage(await switchModel(choice.formationId, opts));
}
export async function cancelChange() { return cancelChangeMessage(await cancelNextModel()); }
