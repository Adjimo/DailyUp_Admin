// E6.2 — Changer de modèle AVEC historique : ouvre une NOUVELLE ÉPOQUE de modèle au PROCHAIN lundi (D77, jamais choisi à la main). Logique pure + UNE écriture. AUCUN écran.
// Le passé ne change jamais (décision 1) : l'ancienne époque est close la veille du lundi de début ; ses lignes caracHistory ne sont pas touchées (le rejeu par époques les relit
// ou les recalcule à l'identique). Report PAR ID : une compétence de la nouvelle formation qui a le même `id` qu'une compétence de l'ancienne garde sa clé (`storeKey`) et celles de ses
// matières (`workKey`) → sa valeur est reportée ; les compétences neuves partent à `initial` (10) ; à la clôture, les valeurs finales sont archivées (trophées, `replayEpochs`).
// Sans historique : on délègue à setChosenModel (E6.1), qui REMPLACE l'époque e0.
// Messages fixes : jamais une valeur saisie (identifiant de formation, nom…).
import { dbPut, dbGet } from '../core/db.js';
import { hasHistory } from '../core/calendar-load.js';
import { addDays, mondayOf } from '../core/calendar.js';
import { MAX_EPOCHS } from '../core/timetable.js';
import { todayNow } from './timetable-edit.js';
import * as model from './model.js';
import { buildChosenEpoch, resolveChosen, setResolvedModel } from './model-edit.js';

const RESERVED = ['dex', 'disc'];
const clone = (x) => JSON.parse(JSON.stringify(x));
const sorted = (m) => [...m.epochs].sort((a, b) => a.start.localeCompare(b.start));
const packKey = (e) => JSON.stringify([e?.pack?.model, e?.pack?.variant, e?.pack?.formation, [...(e?.pack?.chosen || [])], e?.custom?.name ?? null]);   // L8.2 : le NOM d'une formation sur mesure compte (null pour les autres)
const same = (a, b) => packKey(a) === packKey(b) && JSON.stringify(a.competences) === JSON.stringify(b.competences) && a.workPct === b.workPct && JSON.stringify(a.sport) === JSON.stringify(b.sport);
const nextId = (m) => 'e' + (Math.max(0, ...m.epochs.map(e => +/^e(\d+)$/.exec(e.id)?.[1] || 0)) + 1);

// Liste lecture seule des époques de modèle, de la plus ancienne à la plus récente : { id, start, end, current, pending }.
// current : celle d'aujourd'hui ; pending : pas encore commencée (annulable).
export function listModelEpochs(m, today = todayNow()) {
  const es = sorted(m), cur = model.epochAt(m, today);
  return es.map(e => ({ id: e.id, start: e.start, end: e.end ?? null, current: e.id === cur.id && e.start <= today, pending: e.start > today }));
}

// Reprend les clés de l'époque précédente pour les compétences et matières de même `id` (report par id) ; refuse les doublons.
function adoptKeys(next, prev) {
  for (const c of next.competences) {
    const o = prev.competences.find(x => x.id === c.id);
    if (!o) continue;
    c.storeKey = o.storeKey || o.id;
    for (const s of c.subjects) { const os = o.subjects.find(x => x.id === s.id); if (os) s.workKey = os.workKey; }
  }
  const keys = next.competences.map(c => c.storeKey), wk = next.competences.flatMap(c => c.subjects.map(s => s.workKey));
  if (new Set(keys).size !== keys.length || new Set(wk).size !== wk.length || keys.some(k => RESERVED.includes(k))) return false;
  return true;
}

// Matières de `base` (l'époque qui se ferme) dont la CLÉ DE TRAVAIL n'existe plus dans `next` (le temps déjà saisi est rangé par clé : une matière qui change de compétence mais perd sa clé compte comme supprimée) :
// { id, workKey, label, competence, competenceLabel, pct, epoch, since, competenceKept }.
// `pct` = part réelle dans l'époque fermée ; `since` = lundi où la nouvelle époque commence. Jamais de valeur saisie dans un message ; libellés posés en nœuds texte par les écrans.
function removedSubjects(base, next, since) {
  const out = [], nowKeys = new Set(next.competences.flatMap(c => c.subjects.map(s => s.workKey)));
  for (const c of base.competences) for (const s of c.subjects) {
    if (nowKeys.has(s.workKey)) continue;
    out.push({ id: s.id, workKey: s.workKey, label: s.label, competence: c.id, competenceLabel: c.label, pct: s.pct, epoch: base.id, since, competenceKept: next.competences.some(x => x.id === c.id) });
  }
  return out;
}

// opts : { chosen (spécialités), workPct, sport } ; par défaut : % de travail et sport de l'époque en cours. `start` n'existe pas : toujours le prochain lundi.
// Retour : { ok:true, epoch, startsOn, unchanged? , replaced? , reverted? } ou { ok:false, reason: 'unknown'|'choice'|'invalid'|'limit'|'write'|'nomodel'|…, problems }. Tout refus = RIEN d'écrit.
export async function switchModel(formationId, opts = {}) {
  const r = await resolveChosen(formationId, opts.chosen);
  if (!r.ok) return r;
  return switchResolvedModel(r.resolved, opts);
}
// L8.2 (D164) : même changement pour une variante DÉJÀ résolue (formation du catalogue ou sur mesure). Aucun changement de comportement pour switchModel.
// opts.archiveRemoved (sur mesure seulement) : les matières de l'époque qui se ferme et qui ne sont plus dans la nouvelle sont ARCHIVÉES dans `archivedSubjects` (même écriture, jamais de temps caché).
export async function switchResolvedModel(resolved, opts = {}) {
  let hist;
  try { hist = await hasHistory(); } catch { hist = true; }
  if (!hist) return setResolvedModel(resolved, opts);   // aucune semaine vécue : l'époque e0 est remplacée (E6.1) ; aucun temps saisi, rien à archiver
  let stored;
  try { stored = (await dbGet('meta', 'profileModel'))?.value; } catch { return { ok: false, reason: 'write', problems: [] }; }
  if (!stored?.epochs?.length) return { ok: false, reason: 'nomodel', problems: [] };   // modèle jamais migré : rien à clore
  const m = clone(stored), es = sorted(m), last = es[es.length - 1], startsOn = addDays(mondayOf(todayNow()), 7);
  if (last.start > startsOn) return { ok: false, reason: 'invalid', problems: ['Date : une époque commence déjà plus tard.'] };   // horloge reculée : on ne touche à rien
  const pending = last.start === startsOn, base = pending ? es[es.length - 2] : last;   // base = l'époque qui sera close (ou déjà close, si on remplace celle à venir)
  const b = buildChosenEpoch(resolved, { start: startsOn, workPct: opts.workPct === undefined ? last.workPct : opts.workPct, sport: opts.sport === undefined ? clone(last.sport) : opts.sport });
  if (!b.ok) return { ok: false, reason: 'invalid', problems: b.problems };
  const epoch = b.epoch;
  if (!adoptKeys(epoch, base)) return { ok: false, reason: 'invalid', problems: ['Identifiants de compétences en conflit avec l’ancienne formation.'] };
  if (!pending && es.length - 1 >= MAX_EPOCHS) return { ok: false, reason: 'limit', problems: [] };
  let epochs, reverted = false;
  if (pending && same(epoch, base)) {   // retour EXACT à l'époque d'avant (même formation, mêmes compétences, % et sport) : plus d'époque à venir
    epochs = es.slice(0, -1).map(e => e.id === base.id ? { ...e, end: null } : e);
    reverted = true;
  } else if (!pending && same(epoch, last)) {
    return { ok: true, epoch: clone(last), startsOn: null, unchanged: true };   // même formation, mêmes réglages : rien à écrire
  } else {
    epoch.id = pending ? last.id : nextId(m);
    const keep = pending ? es.slice(0, -1) : es;
    epochs = [...keep.map(e => e.id === base.id ? { ...e, end: addDays(startsOn, -1) } : e), epoch];
  }
  const next = { ...m, epochs, carryOver: m.carryOver || 'by-id' };
  if (m.archivedSubjects || opts.archiveRemoved) {   // clé absente tant qu'aucune matière n'a été archivée : le modèle d'avant reste identique
    const kept = (m.archivedSubjects || []).filter(a => a.since !== startsOn);
    next.archivedSubjects = [...kept, ...(!reverted && opts.archiveRemoved ? removedSubjects(base, epoch, startsOn) : [])];
    if (!next.archivedSubjects.length && !m.archivedSubjects) delete next.archivedSubjects;
  }
  const value = await model.toStoredModel(next);
  try { await dbPut('meta', { key: 'profileModel', value }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  model.invalidateModel();
  return reverted ? { ok: true, startsOn: null, reverted: true, epoch: null } : { ok: true, epoch, startsOn, replaced: pending || undefined };
}

// Annule l'époque de modèle qui n'a PAS encore commencé (début postérieur à aujourd'hui) : l'ancienne redevient l'époque en cours (sans fin). Une époque vécue ne s'annule jamais.
// Retour : { ok:true, cancelledStart } ou { ok:false, reason:'none'|'started'|'write' }. UNE écriture.
export async function cancelNextModel() {
  let stored;
  try { stored = (await dbGet('meta', 'profileModel'))?.value; } catch { return { ok: false, reason: 'write', problems: [] }; }
  const es = stored?.epochs?.length ? sorted(stored) : [];
  if (es.length < 2) return { ok: false, reason: 'none', problems: [] };
  const last = es[es.length - 1], prev = es[es.length - 2];
  if (last.start <= todayNow()) return { ok: false, reason: 'started', problems: [] };
  const epochs = [...es.slice(0, -2), { ...prev, end: null }];
  const out = { ...clone(stored), epochs };
  if (stored.archivedSubjects) {   // L8.2 : l'archive de l'époque annulée disparaît avec elle ; clé retirée si plus rien (le modèle d'avant redevient identique)
    const kept = stored.archivedSubjects.filter(a => a.since !== last.start);
    if (kept.length) out.archivedSubjects = kept; else delete out.archivedSubjects;
  }
  try { await dbPut('meta', { key: 'profileModel', value: out }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  model.invalidateModel();
  return { ok: true, cancelledStart: last.start };
}
