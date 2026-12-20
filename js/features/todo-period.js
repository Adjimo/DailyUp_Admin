// To-do de période (onglet « Révisions » de To-do) : des TÂCHES modèles, posées pour des vacances ou des révisions,
// qui génèrent chacune des éléments de planTodo (`custom`, champs `pt` = id de la tâche, `ptDate` = jour d'origine).
// meta `todoPeriod` : { v:2, tasks:[{ id, label, subj, folder?, kind, date, wd, wk, n, on, from, to, skip }] }   (folder : nom de dossier libre, par matière)
//   kind 'once'  : un seul jour (`date`) ;
//   kind 'week'  : jours de la semaine `wd` [1..7], semaines `wk` 'all' | 'A' | 'B' ;
//   kind 'cycle' : cycle de `n` jours, actif aux positions `on` [0..n-1] (1 jour sur 2 = n 2, on [0] ; 2 jours sur 3 = n 3, on [0,1]).
// `from` / `to` bornent la tâche ; `skip` : jours retirés à la main (jamais recréés).
import { dbAll, dbDelete, dbGet, dbPut } from '../core/db.js';
import { addDays, mondayOf, parseKey, periodOf } from '../core/calendar.js';
import { todayKey } from '../core/dates.js';
import { weekParity } from './todo-recur.js';

const KEY = 'todoPeriod';
const isoDay = (k) => parseKey(k).getDay() || 7;
const isWork = (k) => periodOf(k)?.kind === 'simple';   // vacances ou révisions (planning simplifié)
const dayDiff = (a, b) => Math.round((parseKey(a) - parseKey(b)) / 86400000);
export const itemDate = (it) => addDays(it.weekKey, (it.day || 1) - 1);
export const isPeriodWeek = (monday) => [0, 1, 2, 3, 4, 5, 6].some(i => isWork(addDays(monday, i)));
export const isPeriodDay = isWork;

// Période en cours (ou qui commence dans les 7 jours) : { start, end, label, days }.
export function currentPeriod(today = todayKey()) {
  let hit = null;
  for (let i = 0; i <= 7; i++) { const k = addDays(today, i); if (isWork(k)) { hit = k; break; } }
  if (!hit) return null;
  let start = hit, end = hit;
  for (let i = 0; i < 60 && isWork(addDays(start, -1)); i++) start = addDays(start, -1);
  for (let i = 0; i < 60 && isWork(addDays(end, 1)); i++) end = addDays(end, 1);
  const days = [];
  for (let k = start > today ? start : today; k <= end && days.length < 60; k = addDays(k, 1)) days.push(k);
  return { start, end, label: periodOf(hit).label.split(' · ')[0], days };
}

// ── Jours off : les éléments non faits d'un jour off passent au reste de la semaine, sinon restent « non faits » ──
export async function dayOffDates() {
  return new Set((await dbAll('planOverrides')).filter(o => o.op === 'add' && o.fields?.type === 'dayoff').map(o => o.fields.date));
}
export async function applyDayOff(dateKey) {
  const off = await dayOffDates(); off.add(dateKey);
  const monday = mondayOf(dateKey), day = isoDay(dateKey);
  const later = [];
  for (let d = day + 1; d <= 7; d++) { const k = addDays(monday, d - 1); if (!off.has(k) && periodOf(k)?.kind !== 'rest') later.push(d); }
  for (const it of await dbAll('planTodo')) {
    if (it.weekKey !== monday || it.day !== day || it.done || it.carriedTo) continue;
    if (later.length) { it.day = later[0]; it.rolled = true; } else it.noCarry = true;   // plus de jour dans la semaine : reste non fait
    await dbPut('planTodo', it);
  }
}

// ── Tâches modèles ──
const clean = (t) => {
  const n = Math.max(2, Math.min(14, Math.round(Number(t.n) || 2)));
  const base = { id: String(t.id), label: String(t.label || 'Tâche'), subj: String(t.subj || 'maths'), kind: ['once', 'week', 'cycle'].includes(t.kind) ? t.kind : 'once', skip: Array.isArray(t.skip) ? t.skip : [] };
  const fo = String(t.folder || '').trim().slice(0, 30); if (fo) base.folder = fo;   // dossier (regroupement dans l'onglet Révisions, libre)
  base.from = t.from || t.date || todayKey(); base.to = t.to || t.date || base.from;
  if (base.kind === 'once') { base.date = t.date || base.from; base.from = base.to = base.date; }
  if (base.kind === 'week') { base.wd = [...new Set((t.wd || []).map(Number).filter(d => d >= 1 && d <= 7))].sort((a, b) => a - b); base.wk = ['A', 'B'].includes(t.wk) ? t.wk : 'all'; }
  if (base.kind === 'cycle') { base.n = n; base.on = [...new Set((t.on || [0]).map(Number).filter(p => p >= 0 && p < n))].sort((a, b) => a - b); }
  return base;
};
export async function loadTasks() { const v = (await dbGet('meta', KEY))?.value; return Array.isArray(v?.tasks) ? v.tasks.map(clean) : []; }
const saveTasks = (tasks) => dbPut('meta', { key: KEY, value: { v: 2, tasks } });
export const newTaskId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);

export function taskDue(t, k) {
  if (k < t.from || k > t.to || t.skip.includes(k)) return false;
  if (t.kind === 'once') return k === t.date;
  if (t.kind === 'week') return t.wd.includes(isoDay(k)) && (t.wk === 'all' || weekParity(mondayOf(k)) === t.wk);
  const p = ((dayDiff(k, t.from) % t.n) + t.n) % t.n;
  return t.on.includes(p);
}
export const taskDates = (t) => { const out = []; for (let k = t.from, g = 0; k <= t.to && g < 400; k = addDays(k, 1), g++) if (taskDue(t, k)) out.push(k); return out; };

// Texte court d'une tâche (liste des tâches).
export function taskSummary(t) {
  const fmt = (k) => parseKey(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  if (t.kind === 'once') return fmt(t.date);
  const range = `${fmt(t.from)} → ${fmt(t.to)}`;
  if (t.kind === 'week') { const L = ['L', 'M', 'M', 'J', 'V', 'S', 'D']; return `${t.wd.map(d => L[d - 1]).join(' ') || 'aucun jour'}${t.wk !== 'all' ? ' · sem. ' + t.wk : ''} · ${range}`; }
  return `${t.on.length} jour${t.on.length > 1 ? 's' : ''} sur ${t.n} · ${range}`;
}

const itemFor = (t, k, ord) => ({ id: `pt|${t.id}|${k}`, weekKey: mondayOf(k), subj: t.subj, key: null, label: t.label, done: false, doneAt: null, carried: false, origin: null, carriedTo: null, custom: true, noCarry: false, day: isoDay(k), ord, pt: t.id, ptDate: k });

// Fait coïncider planTodo avec les tâches : crée les éléments manquants (aujourd'hui et après, hors jours off) et retire les éléments non faits qui ne sont plus dus.
export async function syncPeriod(today = todayKey()) {
  const tasks = await loadTasks();
  const all = await dbAll('planTodo');
  const have = new Map(all.filter(i => i.pt).map(i => [i.id, i]));
  const off = await dayOffDates();
  const byId = new Map(tasks.map(t => [t.id, t]));
  for (const it of all) {   // tâche supprimée ou jour qui n'est plus dû : on retire les éléments non faits d'aujourd'hui et d'après
    if (!it.pt || it.done || it.ptDate < today) continue;
    const t = byId.get(it.pt);
    if (!t || !taskDue(t, it.ptDate)) await dbDelete('planTodo', it.id);
  }
  let n = 0;
  for (const t of tasks) for (const k of taskDates(t)) {
    if (k < today || off.has(k) || have.has(`pt|${t.id}|${k}`)) continue;
    await dbPut('planTodo', itemFor(t, k, Date.now() * 1000 + (n++ % 1000)));
  }
}
export async function saveTask(task) {
  const tasks = await loadTasks(), t = clean(task), i = tasks.findIndex(x => x.id === t.id);
  if (i >= 0) tasks[i] = t; else tasks.push(t);
  await saveTasks(tasks); await syncPeriod();
}
export async function removeTask(id) { await saveTasks((await loadTasks()).filter(t => t.id !== id)); await syncPeriod(); }
// Retire UN jour d'une tâche (✕ dans la liste du jour) : le jour est mémorisé, il n'est plus recréé.
export async function removeInstance(item) {
  const tasks = await loadTasks(), t = tasks.find(x => x.id === item.pt);
  if (t) { t.skip = [...new Set([...t.skip, item.ptDate])]; await saveTasks(tasks); }
  await dbDelete('planTodo', item.id);
}

// Non fait + jour passé (dans la période) → aujourd'hui, sauf jour off.
export async function rollPeriod(today = todayKey()) {
  const per = currentPeriod(today);
  if (!per || per.start > today || (await dayOffDates()).has(today)) return;
  const mon = mondayOf(today), day = isoDay(today);
  for (const it of await dbAll('planTodo')) {
    if (!it.custom || it.done || it.noCarry || it.carriedTo) continue;
    const k = itemDate(it);
    if (k >= today || k < per.start) continue;
    it.weekKey = mon; it.day = day; it.rolled = true;
    await dbPut('planTodo', it);
  }
}
