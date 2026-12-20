// Moteur du planning : assemble cours, colles, DS, périodes et modifications d'une semaine.
import { dbAll, dbDelete, dbPut } from '../core/db.js';
import { L } from './labels.js';
import { State } from '../core/state.js';
import { addDays, dayInfo, edtEnd, edtStart, mondayOf, parseKey, periodOf, weekMode } from '../core/calendar.js';
import { colleProgramNow, endMinFor, periodBlocksFor, prefsNow } from './prefs.js';
import { colleSlotFor, colleTitleFor, courseActiveOn, courses, dayRules, dsAt, dsConfig, weekIndexOf, withTimetableAt } from '../core/timetable.js';   // E5.3 : emploi du temps en données (meta.timetable)

export const DAY_OFF_KEEP = 0;   // jour off : 100 % du travail en moins (plus aucun objectif ce jour-là)
export const DAY_LABELS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
// Fenêtre de la journée dans laquelle on calcule le temps libre.
const ALLEGE_SUBJECTS = ['maths', 'physique', 'tp-physique'];

export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export function formatDuration(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`) : `${m} min`;
}

const courseActive = (c, date, monday) => courseActiveOn(c, date, monday, colleProgramNow());

// Événements de base d'une semaine (avant modifications).
function baseEvents(monday, mode) {
  const events = [];
  if (mode === 'normal') {
    for (const c of courses()) {
      const date = addDays(monday, c.day - 1);
      if (date < edtStart() || date > edtEnd()) continue;
      const info = dayInfo(date);
      if (info.vacation || info.holiday || !courseActive(c, date, monday)) continue;
      events.push({ id: `c:${c.id}:${date}`, recurKey: `c:${c.id}`, type: 'cours', subj: c.subj, date, start: c.start, end: c.end, title: c.title, teacher: c.teacher, room: c.room || null });
    }
  } else if (mode === 'allege') {
    for (const c of courses()) {
      if (!ALLEGE_SUBJECTS.includes(c.subj)) continue;
      const date = addDays(monday, c.day - 1);
      if (dayInfo(date).vacation || dayInfo(date).holiday) continue;
      events.push({ id: `c:${c.id}:${date}`, recurKey: `c:${c.id}`, type: 'cours', subj: c.subj, date, start: c.start, end: c.end, title: c.title, teacher: c.teacher, room: c.room || null });
    }
  }
  const idx = weekIndexOf(monday);
  if (mode === 'normal' && idx !== null) {
    if (prefsNow().colles !== false) for (const code of colleProgramNow().rotation[idx] || []) {
      const s = colleSlotFor(code, colleProgramNow());   // plage d'oral blanc propre à l'élève (rang dans le trio)
      const date = s.day ? addDays(monday, s.day - 1) : null;
      events.push({
        id: `k:${monday}:${code}`, type: 'colle', subj: s.subject, code, date,
        start: s.start, end: s.start ? `${String(parseInt(s.start) + 1).padStart(2, '0')}:00` : null,
        title: colleTitleFor(s.subject), teacher: s.teacher, room: s.room, note: s.note || null
      });
    }
    const ds = dsAt(idx), cfg = dsConfig();
    if (ds && cfg) {
      const date = addDays(monday, cfg.day - 1);
      const hours = ds.hours;
      events.push({
        id: `d:${date}`, type: 'ds', date, start: cfg.start,
        end: hours ? `${String(parseInt(cfg.start) + hours).padStart(2, '0')}:00` : cfg.approxEnd, approx: !hours,
        title: ds.title, hours: hours || null
      });
    }
  }
  return events;
}

// Échéances horaires (store exams) : un bloc par jour ayant une heure de début et de fin (jour unique, ou jours d'une période avec horaires).
function examEvents(monday) {
  const out = [];
  for (const x of State.exams || []) {
    if (x.enabled === false) continue;
    for (let i = 0; i < 7; i++) {
      const date = addDays(monday, i);
      const t = x.mode === 'time' ? (date === x.date ? x : null) : x.mode === 'period' && x.days && date >= x.date && date <= x.endDate ? x.days[date] : null;
      if (t?.start && t?.end) out.push({ id: `e:${x.id}:${date}`, type: 'echeance', examId: x.id, icon: x.icon, date, start: t.start, end: t.end, title: x.name });
    }
  }
  return out;
}

// ── Modifications (planOverrides) ────────────────────────────────────────────
// { id, scope: 'all'|'week', weekKey, targetId, op: 'modify'|'delete'|'add', fields }
export async function loadOverrides() { return dbAll('planOverrides'); }
export async function saveOverride(ov) { await dbPut('planOverrides', ov); }
export async function removeOverride(id) { await dbDelete('planOverrides', id); }

function applyOverrides(events, monday, overrides) {
  const ordered = [...overrides].sort((a, b) => (a.scope === b.scope ? (a.createdAt || '').localeCompare(b.createdAt || '') : a.scope === 'all' ? -1 : 1));
  let out = events;
  for (const ov of ordered) {
    if (ov.scope === 'week' && ov.weekKey !== monday) continue;
    if (ov.op === 'add') {
      const f = ov.fields || {};
      const date = f.date || (f.day ? addDays(monday, f.day - 1) : null);
      if (date) out.push({ id: `x:${ov.id}:${date}`, recurKey: ov.scope === 'all' ? `x:${ov.id}` : null, type: f.type || 'autre', cat: f.cat || null, custom: true, date, start: f.start || null, end: f.end || null, title: f.title || 'Créneau', teacher: f.teacher || null, room: f.room || null, ...(f.keep != null ? { keep: f.keep } : {}) });
      continue;
    }
    out = out.filter(ev => {
      const hit = ov.scope === 'all' ? ev.recurKey === ov.targetId : ev.id === ov.targetId;
      if (!hit) return true;
      if (ov.op === 'delete') return false;
      const f = ov.fields || {};
      if (f.day) ev.date = addDays(monday, f.day - 1);
      for (const k of ['start', 'end', 'title', 'teacher', 'room', 'type']) if (f[k] !== undefined) ev[k] = f[k];
      ev.modified = true;
      return true;
    });
  }
  for (const ev of out) if (ev.type === 'joker') ev.title = L.dayOffTitle; else if (ev.type === 'dayoff') ev.title = L.fullOffTitle;   // v4 : libellé « jour off » même pour les anciens enregistrements (base inchangée)
  return out;
}

// ── Temps libre ──────────────────────────────────────────────────────────────
// Plages de travail personnel et pauses repas par jour (0 = lundi … 6 = dimanche) : voir core/timetable.js › dayRules.
// Le temps libre = plages de travail moins les événements ; une plage < 15 min est ignorée (le temps libre occupe toutes les autres plages non occupées).
// E5.6a : les plages de travail et pauses par jour viennent de l'emploi du temps (core/timetable.js › dayRules ; valeurs d'avant par défaut).

function subtractBusy(windows, busy, minLen) {
  const out = [];
  for (const [w0, w1] of windows) {
    let cur = w0;
    for (const [a, b] of busy) {
      if (b <= cur || a >= w1) continue;
      if (a - cur >= minLen) out.push({ start: fromMin(cur), end: fromMin(a) });
      cur = Math.max(cur, b);
    }
    if (w1 - cur >= minLen) out.push({ start: fromMin(cur), end: fromMin(w1) });
  }
  return out;
}

const mergeRanges = (rs) => {
  const out = [];
  for (const r of [...rs].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]);
  }
  return out;
};

// Pauses repas de base : de vrais créneaux (type « pause »), donc modifiables / supprimables comme les cours.
// Jour de concours (repos) : aucune pause automatique. Vacances / révisions : pauses du planning simplifié.
function basePauses(monday) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i), per = periodOf(date);
    if (per?.kind === 'rest') continue;
    if (per?.kind === 'simple') {
      periodBlocksFor(date).filter(b => b.kind === 'pause').forEach((b, n) => out.push({ id: `pt:${n}:${date}`, recurKey: `pt:${n}`, type: 'pause', date, start: b.start, end: b.end, title: 'Pause repas', teacher: null, room: null }));
      continue;
    }
    dayRules()[i].pauses.forEach(([a, b], n) => out.push({ id: `p:${i}:${n}:${date}`, recurKey: `p:${i}:${n}`, type: 'pause', date, start: fromMin(a), end: fromMin(b), title: 'Pause repas', teacher: null, room: null }));
  }
  return out;
}

// Fin de travail du jour (minutes) : fin du dernier bloc de travail du planning simplifié, sinon réglage habituel.
export function workEndMinFor(dateKey) {
  const per = periodOf(dateKey);
  if (per?.kind === 'simple') { const w = periodBlocksFor(dateKey).filter(b => b.kind === 'work'); return w.length ? toMin(w[w.length - 1].end) : 0; }
  return endMinFor(dateKey);
}

// Temps libre d'un jour : plages de travail (pauses d'origine incluses quand elles sont dans la journée de travail)
// moins les événements ET les pauses (qui peuvent donc être déplacées). Un créneau « Temps libre » ajouté s'ajoute aux plages.
function freeBlocks(events, pauses, libres, dayIndex, custom) {
  const busy = [...events, ...pauses].filter(e => e.start && e.end).map(e => [toMin(e.start), toMin(e.end)]).sort((x, y) => x[0] - y[0]);
  const rules = custom || dayRules()[dayIndex];
  const end = custom ? null : prefsNow().hours?.[dayIndex]?.end;   // fin de travail choisie (tutoriel) : remplace l'heure d'origine
  const first = rules.work[0]?.[0] ?? 0, lastEnd = rules.work.at(-1)?.[1] ?? 0;
  let work = mergeRanges([...rules.work, ...rules.pauses.filter(p => p[0] >= first && p[1] <= lastEnd)]);
  if (end) { work = work.filter(w => w[0] < end).map(w => [w[0], Math.min(w[1], end)]); const last = work[work.length - 1]; if (last && last[1] < end && lastEnd < end) last[1] = end; }
  work = mergeRanges([...work, ...libres.filter(l => l.start && l.end).map(l => [toMin(l.start), toMin(l.end)])]);
  let free = subtractBusy(work, busy, 15);
  if (custom) {   // révisions / vacances : les créneaux « Travail » collés l'un à l'autre (cours 1 h puis TD 2 h) restent deux cartes
    const cuts = [...new Set(libres.filter(l => l.start && l.end).flatMap(l => [toMin(l.start), toMin(l.end)]))].sort((x, y) => x - y);
    if (cuts.length) free = free.flatMap(f => {
      const a = toMin(f.start), b = toMin(f.end), pts = [a, ...cuts.filter(c => c > a && c < b), b];
      return pts.slice(0, -1).map((s, i) => ({ start: fromMin(s), end: fromMin(pts[i + 1]) }));
    });
  }
  for (const f of free) {
    const mid = (toMin(f.start) + toMin(f.end)) / 2;
    const l = libres.find(x => x.start && x.end && toMin(x.start) <= mid && mid < toMin(x.end));
    if (l) { f.title = l.title; f.ev = l; }
  }
  return free;
}

// Semaine complète : 7 jours, événements triés, temps libre (« travail personnel »).
export async function buildWeek(monday, overrides) {
  // Pendant les vacances et les révisions, l'objectif = 100 % du temps de travail fixé dans l'emploi du temps (chaque jour, pour la régularité) :
  // `goalFactor` ramène ce temps à « temps libre équivalent » (× 100 / %), car tous les objectifs sont calculés en % du temps libre.
  const workPct = Math.max(1, Number((await (await import('./caracs.js')).getCaracSettings()).workPct) || 100);
  const ovs = overrides || await loadOverrides();
  return withTimetableAt(monday, () => buildWeekSync(monday, ovs, workPct));   // E5.7a : la semaine se lit dans l'emploi du temps de son époque
}
function buildWeekSync(monday, ovs, workPct = 100) {
  const mode = weekMode(monday);
  const all = [...applyOverrides([...baseEvents(monday, mode), ...basePauses(monday)], monday, ovs), ...examEvents(monday)];
  for (const e of all) if (e.type === 'trajet') e.type = 'autre';   // catégorie « Trajet » supprimée : les anciens créneaux deviennent « Autre »
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const dayAll = all.filter(e => e.date === date && e.start).sort((a, b) => a.start.localeCompare(b.start));
    const isPause = (e) => e.type === 'pause';
    const dayOff = dayAll.find(e => e.type === 'dayoff') || null;   // jour off : n'occupe aucun créneau, il allège seulement l'objectif du jour
    const events = dayAll.filter(e => !isPause(e) && e.type !== 'libre' && e.type !== 'dayoff');
    const pauses = dayAll.filter(isPause);
    const libres = dayAll.filter(e => e.type === 'libre');
    const period = periodOf(date);
    let free;
    if (period?.kind === 'rest') free = [];                                  // concours : aucun temps de travail attendu
    else if (period?.kind === 'simple') {
      const bl = periodBlocksFor(date), mm = (b) => [toMin(b.start), toMin(b.end)];
      free = freeBlocks(events, pauses, libres, i, { work: bl.filter(b => b.kind === 'work').map(mm), pauses: bl.filter(b => b.kind === 'pause').map(mm) });
    } else free = freeBlocks(events, pauses, libres, i);
    const rawFree = free.reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0);
    // Jour off : aucun temps de travail compté (objectif du jour = 0). Vacances / révisions : objectif = 100 % du temps de travail du jour.
    const goalFactor = period?.kind === 'simple' ? 100 / workPct : 1, rawGoalFree = Math.round(rawFree * goalFactor);
    days.push({ date, index: i, label: DAY_LABELS[i], info: dayInfo(date), period, events, free, pauses, dayOff, rawFreeMinutes: rawFree, freeMinutes: dayOff ? 0 : rawFree, goalFactor, rawGoalFree, goalFreeMinutes: dayOff ? 0 : rawGoalFree });
  }
  return {
    monday, mode, index: weekIndexOf(monday), days,
    unscheduled: all.filter(e => !e.date || !e.start),
    freeMinutes: days.reduce((s, d) => s + d.freeMinutes, 0),
    goalFreeMinutes: days.reduce((s, d) => s + d.goalFreeMinutes, 0)   // base des objectifs (voir goalFactor)
  };
}

export { mondayOf, parseKey };
