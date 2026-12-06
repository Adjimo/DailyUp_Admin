// Garde-fous des époques d'emploi du temps (E5.7c) : liste, annulation d'une époque pas encore commencée, avertissements. Aucun écran.
// Une ÉPOQUE = une période pendant laquelle une table d'emploi du temps s'applique (voir core/timetable.js › past). Ici : lecture et annulation seulement ;
// la création d'une époque est dans features/timetable-edit.js (saveTimetable). Aucune valeur saisie n'est renvoyée dans les messages (identifiants et genres seulement).
import { dbPut } from '../core/db.js';
import { DEFAULT_DAY_RULES, getTimetable, setTimetable, validateTimetable } from '../core/timetable.js';
import { todayNow } from './timetable-edit.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

// Liste des époques, de la plus ancienne à la plus récente : { index, from, to, current }.
// from = lundi de début (null : depuis toujours) ; to = lundi de fin EXCLU (null : l'époque en cours, sans fin) ; current : une seule, la dernière.
export function listEpochs(table = getTimetable()) {
  const past = Array.isArray(table?.past) ? table.past : [];
  const out = past.map((e, i) => ({ index: i, from: i ? past[i - 1].until : null, to: e.until, current: false }));
  out.push({ index: past.length, from: past.length ? past[past.length - 1].until : null, to: null, current: true });
  return out;
}

// Annule la dernière époque si elle n'a PAS encore commencé (son lundi de début est postérieur à aujourd'hui) : l'emploi du temps archivé redevient la table en cours.
// Une époque déjà vécue ne s'annule jamais (D1 : le passé ne change pas). UNE écriture. Renvoie { ok:true, timetable, cancelledStart } ou { ok:false, reason: 'none' | 'started' | 'invalid' | 'write' }.
export async function cancelNextEpoch() {
  const cur = getTimetable(), past = Array.isArray(cur.past) ? cur.past : [];
  if (!past.length) return { ok: false, reason: 'none', problems: [] };
  const last = past[past.length - 1];
  if (last.until <= todayNow()) return { ok: false, reason: 'started', problems: [] };
  const restored = clone(last.table);
  if (past.length > 1) restored.past = clone(past.slice(0, -1));
  const v = validateTimetable(restored);
  if (!v.ok) return { ok: false, reason: 'invalid', problems: v.problems };
  try { await dbPut('meta', { key: 'timetable', value: restored }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  const r = setTimetable(restored);
  return r.ok ? { ok: true, timetable: restored, cancelledStart: last.until } : { ok: false, reason: 'invalid', problems: r.problems };
}

// Avertissements (D74), LECTURE SEULE : une modification du planning de portée « tous » désigne un cours (`c:id`) ou une pause (`p:jour:rang`) ; elle s'applique à TOUTES les époques.
// On signale celles dont la cible n'est pas la même d'une époque à l'autre : { targetId, kind: 'course' | 'pause', reason: 'absent' | 'different' }.
export function epochOverrideWarnings(overrides, table = getTimetable()) {
  const tables = [...(Array.isArray(table?.past) ? table.past.map(e => e.table) : []), table];
  if (tables.length < 2) return [];
  const out = [], seen = new Set();
  for (const ov of overrides || []) {
    if (!ov || ov.scope !== 'all' || typeof ov.targetId !== 'string' || seen.has(ov.targetId)) continue;
    let items = null, kind = null;
    let m = /^c:(.+)$/.exec(ov.targetId);
    if (m) { kind = 'course'; items = tables.map(t => (t.courses || []).find(c => c.id === m[1]) || null); }
    else if ((m = /^p:(\d+):(\d+)$/.exec(ov.targetId))) { kind = 'pause'; items = tables.map(t => ((t.dayRules || DEFAULT_DAY_RULES)[+m[1]]?.pauses || [])[+m[2]] || null); }
    if (!items) continue;
    seen.add(ov.targetId);
    const present = items.filter(Boolean);
    if (!present.length) continue;
    if (present.length < items.length) out.push({ targetId: ov.targetId, kind, reason: 'absent' });
    else if (present.some(x => JSON.stringify(x) !== JSON.stringify(present[0]))) out.push({ targetId: ov.targetId, kind, reason: 'different' });
  }
  return out;
}
