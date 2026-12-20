// E2.4 — Migration v5.3 → v4 (C_architecture §8). Idempotente, vérifiée, annulable (P4).
//
// Ordre (rien n'est écrit tant que la vérification n'a pas réussi) :
//   1. instantané EN MÉMOIRE de toute la base (buildSnapshot) ;
//   2. modèle candidat : époque e0 construite depuis les réglages RÉELS (jamais le preset du pack, D15) ;
//   3. rejeu EN MÉMOIRE avec ce modèle, comparé à caracHistory stocké : mêmes semaines, écart ≤ 0,005 sur chaque note.
//      Sinon : ABANDON, aucune écriture, l'app reste sur le comportement actuel (le modèle e0 est alors dérivé à la volée) ;
//   4. écritures, dans cet ordre : instantané `pre-v4-AAAA-MM-JJ` (store backups) → meta.profileModel →
//      marquage epoch:'e0' (caracHistory) et sport:'course' (activities), seulement si absents → meta.flags (E3) → meta.calendar (E5.1) → meta.thresholds (E5.2, seulement si absent : un profil neuf l'a déjà reçu) → meta.timetable (E5.3) → meta.migration →
//      meta.schemaVersion = 4, TOUJOURS EN DERNIER.
// Si l'écriture est interrompue avant schemaVersion, l'état est « non migré » (marques e0 inoffensives) et la prochaine
// ouverture reprend : l'instantané existant n'est jamais écrasé. Calendrier (§6, E5.1) et emploi du temps (§7, E5.3) : écrits ici ;
// flags (xpEngine) → E3. Calendrier (E5.1) : meta.calendar écrit après meta.flags.
import { dbAll, dbGet, dbPut } from '../core/db.js';
import { todayKey } from '../core/dates.js';
import * as model from './model.js';
import { V4_FLAGS, loadFlags } from '../core/flags.js';
import { mpCalendar } from '../core/calendar.js';
import { loadCalendar } from '../core/calendar-load.js';
import { legacyThresholds } from '../core/thresholds.js';
import { loadThresholds } from '../core/thresholds-load.js';
import { legacyTimetable } from './planning-data.js';
import { loadTimetable } from './timetable-load.js';
import { replayInMemory } from './caracs.js';

export const MIGRATION_TOLERANCE = 0.005;
const PRE_PREFIX = 'pre-v4-';

// Compare l'historique stocké au rejeu (pur). Retourne { ok, weeks, maxDiff, problems:[…] } — `problems` ne contient jamais de valeur d'utilisateur.
export function compareHistory(stored, replayed, branchIds, tol = MIGRATION_TOLERANCE) {
  const problems = [];
  let maxDiff = 0;
  const byWeek = new Map(replayed.map(r => [r.week, r]));
  if (stored.length !== replayed.length) problems.push(`nombre de semaines : stocké ${stored.length}, rejoué ${replayed.length}`);
  for (const s of stored) {
    const f = byWeek.get(s.week);
    if (!f) { problems.push('semaine absente du rejeu : ' + s.week); continue; }
    for (const k of ['scores', 'values']) for (const id of branchIds) {
      const a = s[k]?.[id], b = f[k]?.[id];
      if (typeof a !== 'number' || typeof b !== 'number') { problems.push(`${s.week} ${k}.${id} absent`); continue; }
      const d = Math.abs(a - b);
      if (d > maxDiff) maxDiff = d;
      if (!(d <= tol)) problems.push(`${s.week} ${k}.${id} : écart ${d.toFixed(4)}`);
    }
  }
  return { ok: problems.length === 0, weeks: stored.length, maxDiff, problems };
}

// Retour : { status: 'already' | 'migrated' | 'abandoned', … }. Ne lève jamais : toute erreur avant les écritures = abandon.
export async function migrateToV4({ today = new Date() } = {}) {
  if (((await dbGet('meta', 'schemaVersion'))?.value || 0) >= 4) return { status: 'already' };
  let plan;
  try {
    // 1-3 : tout en mémoire.
    const { buildSnapshot } = await import('./backup.js');
    const snapshot = await buildSnapshot();
    const candidate = await model.toStoredModel(await model.deriveModel());
    const ep = candidate.epochs[0];
    const replayed = await replayInMemory(candidate, today);
    const stored = await dbAll('caracHistory');
    const check = compareHistory(stored, replayed, model.branches(ep).map(b => b.storeKey));
    if (!check.ok) return { status: 'abandoned', reason: 'écart avec l’historique stocké', checks: { weeks: check.weeks, maxDiff: check.maxDiff, problems: check.problems.slice(0, 5) } };
    plan = { snapshot, candidate, check };
  } catch (err) {
    return { status: 'abandoned', reason: 'erreur avant écriture : ' + (err?.message || err), checks: null };
  }

  // 4 : écritures (vérification réussie).
  const existing = (await dbAll('backups')).find(b => String(b.date).startsWith(PRE_PREFIX));   // reprise après interruption : on garde le 1er instantané
  const backupKey = existing ? existing.date : PRE_PREFIX + todayKey(today);
  if (!existing) {
    const json = JSON.stringify(plan.snapshot);
    await dbPut('backups', { date: backupKey, json, size: json.length, createdAt: new Date().toISOString() });
  }
  await dbPut('meta', { key: 'profileModel', value: plan.candidate });
  for (const row of await dbAll('caracHistory')) if (!row.epoch) await dbPut('caracHistory', { ...row, epoch: 'e0' });
  for (const a of await dbAll('activities')) if (!a.sport) await dbPut('activities', { ...a, sport: 'course' });
  await dbPut('meta', { key: 'flags', value: { ...V4_FLAGS } });         // E3 : moteur d'XP désactivé (données conservées)
  await dbPut('meta', { key: 'calendar', value: mpCalendar() });   // E5.1 : constantes MP* converties en périodes (profil d'avant = MP* ; une autre filière choisie les retire : syncPrepaCalendar)
  if (!(await dbGet('meta', 'thresholds'))) await dbPut('meta', { key: 'thresholds', value: legacyThresholds() });   // E5.2 : seuils d'avant (15 août / 1er septembre) pour un profil existant
  await dbPut('meta', { key: 'timetable', value: legacyTimetable() });   // E5.3 : constantes de l'emploi du temps converties en données
  const checks = { weeks: plan.check.weeks, maxDiff: plan.check.maxDiff };
  // Nouvelle installation (aucune saisie) : pas de message « Copie d'avant la mise à jour ».
  const hadData = (await Promise.all(['workLog', 'activities', 'completions', 'caracHistory'].map(s => dbAll(s)))).some(a => a.length > 0);
  await dbPut('meta', { key: 'migration', value: { from: '5.3', at: new Date().toISOString(), backupKey, checks, hadData } });
  await dbPut('meta', { key: 'schemaVersion', value: 4 });      // EN DERNIER
  model.invalidateModel(); await loadFlags(); await loadCalendar(); await loadThresholds(); await loadTimetable();
  return { status: 'migrated', backupKey, checks };
}
