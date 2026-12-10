// Objectifs de sorties et compteur de sommeil
import { startOfWeek, todayKey, weekKey, weekStartDate } from '../core/dates.js';
import { dbAll, dbGet, dbPut } from '../core/db.js';
import { ghostBefore } from '../core/thresholds.js';
import { withWeekRecalc } from './penalties.js';
import { getCurrentCompletion } from './quests.js';
import { planForWeek, loadSportPlans, courseGoal } from './sports.js';

// ── Sommeil : une case par soir (« couché avant 23h30 ») ─────────────────────
// meta `sleepLog` : { 'YYYY-MM-DD': true } — le soir du jour indiqué.
// ── Objectif « Sorties course » d'une semaine ───────────────────────────────
// E4.4 (D45) : le réglage est le PLAN de séances (pages/sport.js › carte « Plan de séances ») ; plus de réglage séparé.
// meta `runsGoal` : { 'YYYY-Www': n } = ancien réglage, LU seulement (historique conservé, jamais écrit) ; voir sports.js › courseGoal.
export const RUNS_GOAL_MAX = 7;

export async function getRunsGoals() { return (await dbGet('meta', 'runsGoal'))?.value || {}; }

export async function runsGoalFor(wk, quest) {
  const monday = todayKey(weekStartDate(wk));
  const plans = await loadSportPlans();
  let epoch = null;
  if (plans._changes) { const m = await import('./model.js'); epoch = m.epochAt(await m.getModel(), monday); }   // D194
  const info = planForWeek(plans, epoch, monday, monday);
  return courseGoal(info, (await getRunsGoals())[wk], quest?.goalCount || 3);
}

export async function getSleepLog() { return (await dbGet('meta', 'sleepLog'))?.value || {}; }

export async function saveSleepLog(m) { await dbPut('meta', { key: 'sleepLog', value: m }); }

export async function toggleSleepNight(dateKey) {
  if (dateKey > todayKey() || dateKey < ghostBefore()) return;
  const wk = weekKey(new Date(dateKey + 'T12:00:00'));
  await withWeekRecalc(wk, async () => {
    const log = await getSleepLog();
    if (log[dateKey]) delete log[dateKey]; else log[dateKey] = true;
    await saveSleepLog(log);
  });
}

// Import unique : l'ancien compteur de la semaine en cours devient des soirs cochés
// (les premiers soirs de la semaine), pour ne rien perdre au passage aux cases.
export async function migrateSleepCounter() {
  if ((await dbGet('meta', 'sleepLogImported'))?.value) return;
  const q = (await dbAll('quests')).find(x => x.id === 'wq-sleep');
  const c = q ? await getCurrentCompletion(q) : null;
  const n = Math.min(7, Math.round(c?.actualValue || 0));
  if (n > 0) {
    const log = await getSleepLog();
    const ws = startOfWeek();
    for (let i = 0; i < n; i++) {
      const d = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i);
      const k = todayKey(d);
      if (k <= todayKey() && k >= ghostBefore()) log[k] = true;
    }
    await saveSleepLog(log);
  }
  await dbPut('meta', { key: 'sleepLogImported', value: true });
}
