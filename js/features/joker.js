// Soirée off (ex-joker) : banalise UNE soirée de travail de la semaine en cours (le jour même, avant ou après).
// La soirée disparaît du temps libre du jour ; objectifs du jour et de la semaine (temps libre × %) sont donc recalculés,
// ainsi que les quêtes de travail et les caractéristiques. Stocké comme un créneau de planning de type « joker »
// (planOverrides, portée « cette semaine »), donc le planning, les objectifs et les malus le voient sans code en plus.
import { addDays, getCalendar, mondayOf } from '../core/calendar.js';
import { dbGet } from '../core/db.js';
import { todayKey, weekKey } from '../core/dates.js';
import { awardXp, removeXp } from '../core/xp.js';
import { recomputeCaracs } from './caracs.js';
import { PENALTIES_START, arePenaltiesActive, dailyWorkMalusXp } from './penalties.js';
import { DAY_OFF_KEEP, EXTRA_OFF_KEEP_MAX, EXTRA_OFF_KEEP_START, EXTRA_OFF_KEEP_STEP, fromMin, removeOverride, saveOverride, toMin } from './planning.js';
import { recomputeAutoQuests } from './quests.js';
import { dailyGoalHours } from './work-goals.js';

import { L } from './labels.js';
export const JOKERS_PER_WEEK = 1;
export const JOKER_TITLE = L.dayOffTitle;
const EVENING_FROM = 19 * 60;   // la soirée de travail commence au plus tôt à 19 h

export const jokerEvents = (week) => week.days.flatMap(d => d.events).filter(e => e.type === 'joker');

// ── Jours off (en plus de la soirée off) ─────────────────────────────────────
// Réservés aux semaines de vacances et aux 2 semaines qui les précèdent. Un jour off n'est pas un jour sans objectif :
// le temps libre compté du jour est réduit à DAY_OFF_KEEP (planning.js), donc l'objectif et le malus sont plus faibles, pas supprimés.
// Stocké comme un créneau de planning de type « dayoff » (planOverrides, portée « cette semaine »).
export const DAYS_OFF_BEFORE_VACATION = 1;   // par semaine, pour chacune des 2 semaines qui précèdent des vacances
export const DAYS_OFF_IN_VACATION = 2;       // par semaine de vacances
export const WEEKS_BEFORE_VACATION = 2;
export const dayOffEvents = (week) => week.days.map(d => d.dayOff).filter(Boolean);

// Nombre de jours off permis cette semaine (0 = semaine ordinaire) et raison affichée.
export function dayOffQuota(week) {
  const vacs = getCalendar().periods.filter(p => p.type === 'vacation');
  const days = week.days.map(d => d.date);
  if (vacs.some(v => days.some(k => k >= v.from && k <= v.to))) return { n: DAYS_OFF_IN_VACATION, why: 'vacances' };
  for (const v of vacs) {
    const first = mondayOf(v.from);
    if (week.monday < first && week.monday >= addDays(first, -7 * WEEKS_BEFORE_VACATION)) return { n: DAYS_OFF_BEFORE_VACATION, why: 'avant les vacances' };
  }
  return { n: 0, why: '' };
}

// Part du temps libre comptée pour le PROCHAIN jour off de la semaine : DAY_OFF_KEEP dans le quota, puis 50 %, 65 %, 80 %… (plafond 95 %) au-delà.
// Fixée à la pose (fields.keep) : retirer un jour off ne change pas les autres.
export function nextDayOffKeep(week) {
  const n = dayOffEvents(week).length, q = dayOffQuota(week).n;
  return n < q ? DAY_OFF_KEEP : Math.min(EXTRA_OFF_KEEP_MAX, EXTRA_OFF_KEEP_START + EXTRA_OFF_KEEP_STEP * (n - q));
}

// Jours où un jour off peut être posé : pas de concours, pas déjà off, pas de soirée off ce jour-là, du temps libre à alléger.
export function dayOffChoices(week) {
  const withJoker = new Set(jokerEvents(week).map(e => e.date));
  return week.days.filter(d => d.period?.kind !== 'rest' && !d.dayOff && !withJoker.has(d.date) && d.rawFreeMinutes >= 30);
}
export const isCurrentWeek = (monday) => monday === mondayOf(todayKey());

// Soirée de travail d'un jour (créneaux de temps libre à partir de 19 h) : { start, end, minutes } ou null.
export function eveningWindow(day) {
  const blocks = day.free.filter(b => toMin(b.end) > EVENING_FROM);
  if (!blocks.length) return null;
  const minutes = blocks.reduce((s, b) => s + toMin(b.end) - Math.max(toMin(b.start), EVENING_FROM), 0);
  if (minutes < 30) return null;
  return { start: fromMin(Math.max(toMin(blocks[0].start), EVENING_FROM)), end: blocks[blocks.length - 1].end, minutes };
}

// Jours où le joker peut servir : semaine en cours, soirée de travail présente.
export function jokerChoices(week) {
  return week.days.filter(d => !d.dayOff).map(d => ({ day: d, eve: eveningWindow(d) })).filter(x => x.eve);
}

// Applique un changement de planning sur un jour et remet tout d'équerre : malus quotidien d'un jour déjà évalué,
// quêtes de la semaine, caractéristiques. Les malus / bonus de la semaine en cours seront calculés à sa clôture.
async function withRecalc(date, change) {
  const lastDaily = (await dbGet('meta', 'lastDailyPenalty'))?.value || '';
  const dayFinal = arePenaltiesActive() && date >= PENALTIES_START && date < todayKey() && lastDaily >= date;
  const log = dayFinal ? await dbGet('workLog', date) : null;
  const before = dayFinal ? await dailyGoalHours(date) : 0;
  await change();
  if (dayFinal) {
    const delta = dailyWorkMalusXp(log, await dailyGoalHours(date)) - dailyWorkMalusXp(log, before);
    if (delta > 0) await removeXp(delta, { discipline: Math.round(delta * 0.08) });
    else if (delta < 0) await awardXp(-delta, { discipline: Math.round(-delta * 0.08) });
  }
  await recomputeAutoQuests(weekKey(new Date(date + 'T12:00:00')));
  recomputeCaracs().catch(err => console.error('Caracs failed', err));
}

export async function addJoker(week, date) {
  const day = week.days.find(d => d.date === date);
  const eve = day && eveningWindow(day);
  if (!eve) throw new Error('Pas de soirée de travail ce jour-là.');
  if (jokerEvents(week).length >= JOKERS_PER_WEEK) throw new Error(L.dayOffUsed);
  await withRecalc(date, () => saveOverride({
    id: `jk-${Date.now()}`, scope: 'week', weekKey: week.monday, op: 'add',
    fields: { type: 'joker', date, start: eve.start, end: eve.end, title: JOKER_TITLE }, createdAt: new Date().toISOString()
  }));
}

export async function removeJoker(ev) {
  const id = String(ev.id).split(':')[1];   // `x:${id}:${date}`
  await withRecalc(ev.date, () => removeOverride(id));
}

export async function addDayOff(week, date) {
  const day = week.days.find(d => d.date === date);
  if (!day || !dayOffChoices(week).some(d => d.date === date)) throw new Error('Ce jour ne peut pas être un jour off.');
  const keep = nextDayOffKeep(week);   // au-delà du quota : permis, mais l'allègement diminue
  await withRecalc(date, () => saveOverride({
    id: `do-${Date.now()}`, scope: 'week', weekKey: week.monday, op: 'add',
    fields: { type: 'dayoff', date, start: '00:00', end: '23:59', title: L.fullOffTitle, keep }, createdAt: new Date().toISOString()
  }));
}

export async function removeDayOff(ev) {
  const id = String(ev.id).split(':')[1];
  await withRecalc(ev.date, () => removeOverride(id));
}
