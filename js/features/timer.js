// D199 — Chronomètre de travail (option « Chronomètre de travail », Options > Fonctionnalités).
// Un seul chrono à la fois, gardé dans meta.workTimer ({ subject, start, date }) : il continue si on ferme l'application.
// À l'arrêt, les minutes écoulées (arrondies, plafonnées à 12 h) s'ajoutent à la matière du jour où il a démarré.
import { dbGet, dbPut } from '../core/db.js';
import { todayKey } from '../core/dates.js';
import { setSubjectMinutesSmart } from './penalties.js';
import { dailyGoalHours } from './work-goals.js';
import { recomputeAutoQuests } from './quests.js';
import { focusBegin, focusEnd } from './focus.js';   // Mode Focus : démarre / ferme avec le chrono

const KEY = 'workTimer', MAX_MIN = 12 * 60;
export async function getTimer() { const v = (await dbGet('meta', KEY))?.value; return v && v.subject && v.start ? v : null; }
export const timerSeconds = (t, now = Date.now()) => Math.max(0, Math.round((now - new Date(t.start).getTime()) / 1000));
export const clockText = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60, p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`; };
export async function startTimer(subject) { await dbPut('meta', { key: KEY, value: { subject, start: new Date().toISOString(), date: todayKey() } }); await focusBegin().catch(() => {}); }
export async function stopTimer() {
  const t = await getTimer();
  if (!t) return null;
  await dbPut('meta', { key: KEY, value: null });
  const focus = await focusEnd().catch(() => null);   // bilan du Mode Focus (null si inactif)
  const minutes = Math.min(MAX_MIN, Math.round(timerSeconds(t) / 60));
  if (minutes < 1) return { subject: t.subject, minutes: 0, date: t.date, focus };
  const before = (await dbGet('workLog', t.date))?.bySubject?.[t.subject] || 0;
  await setSubjectMinutesSmart(t.date, t.subject, before + minutes, await dailyGoalHours(t.date));
  await recomputeAutoQuests();
  return { subject: t.subject, minutes, date: t.date, focus };
}
