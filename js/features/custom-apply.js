// L8.2 — Du brouillon « formation sur mesure » à l'ÉPOQUE de modèle. Conversion pure + UNE écriture de meta.profileModel (par `switchResolvedModel`). AUCUN écran.
// Le brouillon (`custom-model.js`, L8.1) est validé, converti en variante « résolue » (comme une formation du catalogue), puis écrit par les chemins EXISTANTS :
//   - profil SANS historique : l'époque e0 est remplacée (`setResolvedModel`, E6.1) ;
//   - profil AVEC historique : nouvelle époque « à venir » au PROCHAIN lundi, ancienne close la veille, annulable (`switchResolvedModel`, E6.2, D137), jamais de recalcul du passé.
// Les matières de l'époque qui se ferme et absentes du brouillon sont ARCHIVÉES dans `meta.profileModel.archivedSubjects` (même écriture) : jamais de temps caché (D163).
// Messages FIXES : jamais une valeur saisie (nom, identifiant). Le % de travail et le sport sont repris EXPLICITEMENT de l'époque la plus récente (comme `changeFormation`).
import { draftToCompetences, validateDraft, MSG as DMSG } from './custom-model.js';
import { switchResolvedModel } from './model-switch.js';
import { changeMessage, CMSG } from './my-formation-change.js';
import * as model from './model.js';

export const CUSTOM_MODEL_ID = 'custom';   // `epoch.pack.model` d'une formation sur mesure (jamais un modèle du pack)
export const CUSTOM_VERSION = 1;
export const AMSG = {
  INVALID: 'Ce brouillon n’est pas utilisable. Rien n’a été modifié.',
  CONFLICT: 'Ce brouillon est en conflit avec ta formation actuelle. Rien n’a été modifié.'
};
const clone = (x) => JSON.parse(JSON.stringify(x));

// Identifiants DÉJÀ utilisés par les époques et l'archive d'un modèle stocké : à passer à `createBlank` / `createFromFormation` (`knownIds`) pour que rien ne soit réutilisé (D72).
// Retour : { competences:[ids, storeKey], subjects:[ids, workKey] }, sans doublon. Lecture pure.
export function knownIdsOf(m) {
  const c = new Set(), s = new Set();
  for (const e of Array.isArray(m?.epochs) ? m.epochs : []) for (const x of e.competences || []) {
    if (x.id) c.add(x.id); if (x.storeKey) c.add(x.storeKey);
    for (const y of x.subjects || []) { if (y.id) s.add(y.id); if (y.workKey) s.add(y.workKey); }
  }
  for (const a of Array.isArray(m?.archivedSubjects) ? m.archivedSubjects : []) { if (a.id) s.add(a.id); if (a.workKey) s.add(a.workKey); if (a.competence) c.add(a.competence); }
  return { competences: [...c], subjects: [...s] };
}

// PURE : brouillon → variante résolue { model:'custom', variant:null, formation:null, chosen:[], label, competences, custom:{ v, name, base } } (même forme que `resolveChosen`, plus `custom`).
// Retour : { ok, resolved } ou { ok:false, reason:'invalid', problems:[messages fixes de custom-model.js] }. Le brouillon n'est jamais modifié.
export function draftToResolved(draft) {
  const problems = validateDraft(draft);
  if (problems.length) return { ok: false, reason: 'invalid', problems };
  const name = draft.name.replace(/\s+/g, ' ').trim();
  const base = draft.base && typeof draft.base === 'object' ? { model: draft.base.model ?? null, variant: draft.base.variant ?? null, formation: draft.base.formation ?? null } : null;
  return { ok: true, resolved: { model: CUSTOM_MODEL_ID, variant: null, formation: null, chosen: [], label: name,
    competences: draftToCompetences(draft), custom: { v: CUSTOM_VERSION, name, base } } };
}

// Résultat de applyCustomDraft → { ok, text } (mêmes textes de réussite que `changeFormation`). Jamais de valeur saisie dans `text`.
export function applyMessage(r) {
  if (!r || typeof r !== 'object') return { ok: false, text: CMSG.OTHER };
  if (r.ok) return changeMessage(r);
  if (r.reason === 'invalid') {
    if (!r.fromDraft) return { ok: false, text: AMSG.CONFLICT };   // refus du moteur (identifiants en conflit avec l'époque qui se ferme, date…)
    const p = (r.problems || []).find(x => Object.values(DMSG).includes(x));   // un message FIXE de custom-model.js
    return { ok: false, text: p ? `${p} Rien n’a été modifié.` : AMSG.INVALID };
  }
  return changeMessage(r);
}

// L'écriture. opts : { workPct, sport } (par défaut : ceux de l'époque la plus récente). Retour : { ok, epoch, startsOn, … } comme `switchModel`, ou { ok:false, reason, problems }.
// Tout refus = RIEN d'écrit. `archiveRemoved` : toujours demandé ici.
export async function applyCustomDraft(draft, opts = {}) {
  const r = draftToResolved(draft);
  if (!r.ok) return { ...r, fromDraft: true };
  let m; try { m = await model.getModel(); } catch { return { ok: false, reason: 'write', problems: [] }; }
  const es = [...(m?.epochs || [])].sort((a, b) => a.start.localeCompare(b.start)), last = es[es.length - 1];
  if (!last) return { ok: false, reason: 'nomodel', problems: [] };
  return switchResolvedModel(r.resolved, {
    workPct: opts.workPct === undefined ? last.workPct : opts.workPct,
    sport: opts.sport === undefined ? clone(last.sport) : opts.sport,
    archiveRemoved: true
  });
}

// Écriture + message : { ok, text }. Utilisé par les écrans (L8.3 et suivants).
export async function saveCustomDraft(draft, opts = {}) { return applyMessage(await applyCustomDraft(draft, opts)); }
