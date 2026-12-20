// To-do de période (onglet « Révisions » de To-do) : tâches posées jour par jour pendant des révisions ou des vacances.
// Une tâche placée = élément libre de planTodo (custom) sur son jour ; une tâche « à placer » vit dans meta `todoPeriod` ({ items:[{ id, label }] }).
// Les tâches non faites d'un jour passé de la période passent au jour courant (comme « reporté »).
import { dbAll, dbGet, dbPut } from '../core/db.js';
import { addDays, mondayOf, parseKey, periodOf } from '../core/calendar.js';
import { todayKey } from '../core/dates.js';
import { addTodo, removeTodo } from './todo.js';

const KEY = 'todoPeriod';
const isoDay = (k) => parseKey(k).getDay() || 7;
const isWork = (k) => periodOf(k)?.kind === 'simple';   // vacances ou révisions (planning simplifié)
export const itemDate = (it) => addDays(it.weekKey, (it.day || 1) - 1);
export const isPeriodWeek = (monday) => [0, 1, 2, 3, 4, 5, 6].some(i => isWork(addDays(monday, i)));

// Période en cours (ou qui commence dans les 7 jours) : { start, end, label, days } ; days = de aujourd'hui (ou du début) à la fin, 21 jours max.
export function currentPeriod(today = todayKey()) {
  let hit = null;
  for (let i = 0; i <= 7; i++) { const k = addDays(today, i); if (isWork(k)) { hit = k; break; } }
  if (!hit) return null;
  let start = hit, end = hit;
  for (let i = 0; i < 60 && isWork(addDays(start, -1)); i++) start = addDays(start, -1);
  for (let i = 0; i < 60 && isWork(addDays(end, 1)); i++) end = addDays(end, 1);
  const days = [];
  for (let k = start > today ? start : today; k <= end && days.length < 21; k = addDays(k, 1)) days.push(k);
  return { start, end, label: periodOf(hit).label.split(' · ')[0], days };
}

const load = async () => { const v = (await dbGet('meta', KEY))?.value; return { items: Array.isArray(v?.items) ? v.items : [] }; };
const save = (r) => dbPut('meta', { key: KEY, value: r });
export const loadReserve = async () => (await load()).items;

export async function addReserve(label) {
  const r = await load();
  r.items.push({ id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), label });
  await save(r);
}
export async function removeReserve(id) { const r = await load(); r.items = r.items.filter(x => x.id !== id); await save(r); }
export const addToDay = (label, dateKey) => addTodo(mondayOf(dateKey), 'autre', null, label, isoDay(dateKey));
export async function placeReserve(id, dateKey) {
  const r = await load(), it = r.items.find(x => x.id === id);
  if (!it) return;
  r.items = r.items.filter(x => x.id !== id);
  await save(r);
  await addToDay(it.label, dateKey);
}
export async function unplace(item) { await removeTodo(item.id); await addReserve(item.label); }
export async function moveToDay(item, dateKey) {
  item.weekKey = mondayOf(dateKey); item.day = isoDay(dateKey); item.rolled = false; item.carried = false;
  await dbPut('planTodo', item);
}

// Non fait + jour passé (dans la période) → aujourd'hui.
export async function rollPeriod(today = todayKey()) {
  const per = currentPeriod(today);
  if (!per || per.start > today) return;
  const mon = mondayOf(today), day = isoDay(today);
  for (const it of await dbAll('planTodo')) {
    if (!it.custom || it.done || it.noCarry || it.carriedTo) continue;
    const k = itemDate(it);
    if (k >= today || k < per.start) continue;
    it.weekKey = mon; it.day = day; it.rolled = true;
    await dbPut('planTodo', it);
  }
}
