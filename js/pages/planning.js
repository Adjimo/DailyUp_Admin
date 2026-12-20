// Page Planning : emploi du temps de la semaine (cours, colles, DS, temps de travail personnel)
import { MODE_LABELS, schoolStart, yearEnd, addDays, mondayOf, parseKey, periodOf } from '../core/calendar.js';

import { todayKey, weekKey } from '../core/dates.js';

import { iconHtml } from '../ui/icons.js';

import { DAY_LABELS, buildWeek, formatDuration, loadOverrides, removeOverride, saveOverride, toMin } from '../features/planning.js';

import { addBtn, el, showToast } from '../ui/helpers.js';
import { courses } from '../core/timetable.js';
import { dayBar } from '../ui/day-bar.js';
import { L } from '../features/labels.js';
import { JOKER_TITLE, JOKERS_PER_WEEK, addDayOff, addJoker, dayOffChoices, dayOffEvents, isCurrentWeek, jokerChoices, jokerEvents, removeDayOff, removeJoker } from '../features/joker.js';
import { loadAll } from '../features/seed.js';

import { dayGoalMinutes, getCaracSettings, recomputeCaracs, weekGoals } from '../features/caracs.js';
import { weekGoalsFor } from '../features/work-goals.js';
import { State } from '../core/state.js';
import { echeanceForm, examMode, openEcheanceEditor, openEcheances } from './echeances.js';
import { loadAll as loadAllData } from '../features/seed.js';
import { epochAt, getModel } from '../features/model.js';
import { DEFAULT_PERIOD_BLOCKS, PLAN_CATS, PLAN_SWATCHES, applyPlanColors, periodBlocksFor, planColor, prefsNow, savePrefs } from '../features/prefs.js';
import { enhanceSelect } from '../ui/sheet.js';


const view = { monday: null, day: null };
const minMonday = () => mondayOf(schoolStart());   // lus à chaque appel : le calendrier est chargé au démarrage
const maxMonday = () => mondayOf(yearEnd());

const hhmm = (t) => t.replace(':00', ' h').replace(':', ' h ');
const range = (a, b) => `${hhmm(a)} – ${hhmm(b)}`;

// Hauteur proportionnelle à la durée, mais compressée (plancher / plafond) pour garder une journée lisible.
const spanMin = (start, end) => Math.max(0, (end ? toMin(end) : toMin(start) + 60) - toMin(start));
const hCard = (min) => Math.round(Math.min(150, Math.max(58, 34 + min * 0.45)));
const hFree = (min) => Math.round(Math.min(150, Math.max(46, 30 + min * 0.4)));
const hPause = (min) => Math.round(Math.min(52, Math.max(30, 22 + min * 0.2)));
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const live = (day, start, end) => day.date === todayKey() && nowMin() >= toMin(start) && nowMin() < (end ? toMin(end) : toMin(start) + 60);

function timeCol(start, end) {
  return el('div', { class: 'pl-time' }, [el('span', {}, hhmm(start)), el('span', { class: 'pl-time-end' }, end ? hhmm(end) : '')]);
}

function eventCard(ev, onTap, day) {
  const meta = [ev.teacher, ev.room ? `salle ${ev.room}` : null].filter(Boolean).join(' · ');
  const min = spanMin(ev.start, ev.end);
  // Durée du DS = celle de la plage horaire affichée (suit les modifications de début / fin).
  const dur = ev.type === 'ds' ? ((ev.approx && ev.end === '17:00') || !ev.end ? 'durée à préciser' : formatDuration(min)) : null;
  const isLive = live(day, ev.start, ev.end);
  return el('div', { class: `pl-card pl-${ev.type} pl-tap${isLive ? ' pl-now' : ''}`, style: `min-height:${hCard(min)}px`, onclick: () => onTap(ev) }, [
    timeCol(ev.start, ev.end),
    el('div', { class: 'pl-body' }, [
      el('div', { class: 'pl-title' }, [ev.title, dur ? el('span', { class: 'pl-chip' }, dur) : null, isLive ? el('span', { class: 'pl-chip pl-chip-live' }, 'en cours') : null]),
      meta ? el('div', { class: 'pl-meta' }, meta) : null,
      (min >= 75 && ev.type !== 'ds') ? el('div', { class: 'pl-dur' }, formatDuration(min)) : null
    ])
  ]);
}

function freeCard(b, onTap, day, onFree) {
  const min = toMin(b.end) - toMin(b.start);
  const isLive = live(day, b.start, b.end);
  const cat = ['cours', 'td', 'ds', 'colle'].includes(b.ev?.cat) ? b.ev.cat : null;   // créneau de travail de période posé avec la couleur d'un cours / d'un examen
  return el('div', { class: `pl-card ${cat ? 'pl-' + cat : 'pl-free'}${b.ev || onFree ? ' pl-tap' : ''}${isLive ? ' pl-now' : ''}`, style: `min-height:${hFree(min)}px`, onclick: b.ev ? () => onTap(b.ev) : (onFree ? () => onFree(b) : null) }, [
    timeCol(b.start, b.end),
    el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, [b.title || (day?.period?.kind === 'simple' ? 'Travail' : 'Temps libre'), el('span', { class: 'pl-chip' }, formatDuration(min))])])
  ]);
}

// Pause : pas de boîte, une simple bande en fond (modifiable au toucher comme les autres créneaux).
function pauseCard(p, onTap) {
  const min = spanMin(p.start, p.end);
  const tint = '';
  return el('div', { class: 'pl-card pl-pause pl-tap', style: `min-height:${hPause(min)}px${tint}`, onclick: () => onTap(p) }, [
    timeCol(p.start, p.end),
    el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, p.title || 'Pause repas')])
  ]);
}

function dayList(day, mode, onTap, onFree) {
  if (day.dayOff) {   // jour off : une seule carte remplace tous les créneaux du jour (les créneaux reviennent si on retire le jour off)
    return el('div', { class: 'pl-list' }, [el('div', { class: 'pl-card pl-joker pl-tap', style: 'min-height:96px', onclick: () => onTap(day.dayOff) }, [
      el('div', { class: 'pl-time' }, [el('span', {}, 'Toute'), el('span', { class: 'pl-time-end' }, 'la journée')]),
      el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, [L.fullOffTitle, el('span', { class: 'pl-chip' }, 'aucun objectif')]), el('div', { class: 'pl-meta' }, 'Toucher pour retirer le jour off.')])
    ])]);
  }
  const items = [...day.events.map(e => ({ t: toMin(e.start), node: eventCard(e, onTap, day) })), ...day.free.map(b => ({ t: toMin(b.start), node: freeCard(b, onTap, day, onFree) })), ...day.pauses.map(p => ({ t: toMin(p.start), node: pauseCard(p, onTap) }))]
    .sort((a, b) => a.t - b.t).map(x => x.node);
  const wrap = el('div', { class: 'pl-list' });
  const note = day.period ? null : day.info.holiday ? `Jour férié · ${day.info.holiday}` : day.info.vacation ? `Vacances · ${day.info.vacation}` : null;
  if (note) wrap.appendChild(el('div', { class: 'pl-note' }, note));
  if (!day.events.length && !note && !day.period && mode !== 'normal') wrap.appendChild(el('div', { class: 'pl-note' }, 'Pas de cours : journée libre.'));
  items.forEach(n => wrap.appendChild(n));
  return wrap;
}

export async function renderPlanning(root) {
  if (!root.classList.contains('page')) { const pg = el('div', { class: 'page' }); root.innerHTML = ''; root.appendChild(pg); root = pg; }
  const host = root;
  // Rafraîchissement atomique : la nouvelle page est construite hors écran puis échangée d'un bloc (pas de page vide qui clignote).
  const refresh = async () => { const stage = el('div'); await buildPlanning(stage, refresh); host.replaceChildren(...stage.childNodes); };
  await buildPlanning(host, refresh);
}

async function buildPlanning(root, rerender) {
  const today = todayKey();
  if (!view.monday) view.monday = mondayOf(today);
  const week = await buildWeek(view.monday);
  if (view.day === null || view.day === undefined) view.day = (today >= week.monday && today <= addDays(week.monday, 6)) ? week.days.findIndex(d => d.date === today) : 0;

  const go = (delta) => {
    const next = addDays(view.monday, delta * 7);
    if (next < minMonday() || next > maxMonday()) return;
    view.monday = next; view.day = 0; rerender();
  };
  const title = week.index !== null ? `Semaine ${week.index}` : 'Semaine';
  root.appendChild(el('div', { class: 'page-title' }, [
    el('h1', {}, 'Planning'),
    el('button', { class: 'btn ghost sm', 'aria-label': 'Couleurs du planning', onclick: () => openColors(rerender), html: iconHtml('palette') })
  ]));
  root.appendChild(dayBar({
    monday: week.monday, selected: week.days[view.day].date, today,
    title: title !== 'Semaine' ? title : '', mode: MODE_LABELS[week.mode] || '',
    prevDisabled: addDays(view.monday, -7) < minMonday(), nextDisabled: addDays(view.monday, 7) > maxMonday(),
    onWeek: go,
    onTitle: () => { view.monday = mondayOf(today); view.day = null; rerender(); },
    onDay: (k) => { view.day = week.days.findIndex(d => d.date === k); rerender(); },
    dot: (k) => { const d = week.days.find(x => x.date === k); return d.events.length || d.dayOff || examsOn(k).length || (d.period?.kind !== 'rest' && (d.info.vacation || d.info.holiday)); }
  }));
  // Temps libre de la semaine et travail attendu (même calcul que les quêtes : temps libre × % des Options ;
  // avant la 1re semaine « dynamique », l'ancien objectif fixe).
  if (pendingEcheance) { pendingEcheance = false; setTimeout(() => openEditor(null, week, rerender, { cat: 'echeance' }), 350); }
  const goals = await weekGoalsFor(week.monday);
  const pct = (await getCaracSettings()).workPct;
  const allRest = week.days.every(d => d.period?.kind === 'rest');   // semaine de concours : repos
  const allWork = !allRest && week.days.every(d => ['simple', 'rest'].includes(d.period?.kind));   // révisions / vacances : le travail prévu EST l'objectif (pas de %)
  root.appendChild(el('div', { class: 'pl-stats' }, allRest ? [
    el('div', { class: 'pl-stat' }, [el('span', { class: 'pl-stat-l' }, 'Période'), el('b', { class: 'pl-stat-v' }, 'Concours')]),
    el('div', { class: 'pl-stat' }, [el('span', { class: 'pl-stat-l' }, 'Travail attendu'), el('b', { class: 'pl-stat-v accent' }, 'Repos · aucun')])
  ] : allWork ? [
    el('button', { type: 'button', class: 'pl-stat tap', 'aria-label': 'Travail prévu : modifier les horaires de travail', onclick: () => openPeriodHours(week.days[view.day], rerender) }, [el('span', { class: 'pl-stat-l' }, 'Travail prévu'), el('b', { class: 'pl-stat-v accent' }, formatDuration(week.freeMinutes)), el('span', { class: 'pl-stat-h' }, 'Modifier les horaires ›')])
  ] : [
    el('div', { class: 'pl-stat' }, [el('span', { class: 'pl-stat-l' }, 'Temps libre'), el('b', { class: 'pl-stat-v' }, formatDuration(week.freeMinutes))]),
    el('div', { class: 'pl-stat' }, [el('span', { class: 'pl-stat-l' }, goals.dynamic ? `Travail attendu · ${pct} %` : 'Travail attendu · objectif fixe'), el('b', { class: 'pl-stat-v accent' }, formatDuration(Math.round(goals.total)))])
  ]));
  const jokers = jokerEvents(week);

  // Légende : le temps libre est calculé (jamais ajouté à la main), il n'y figure pas.
  // Une formation CHOISIE n'a ni colles ni DS de prépa : ces deux entrées ne s'affichent que si la semaine en contient (E6.7b). Profil d'avant : légende inchangée.
  const chosenEpoch = epochAt(await getModel(), week.monday)?.source === 'formation';
  const usedTypes = new Set(week.days.flatMap(d => d.events.map(e => e.type)));
  root.appendChild(el('div', { class: 'pl-legend' }, PLAN_CATS.filter(c => c.key !== 'libre' && c.key !== 'td' && (!chosenEpoch || !['colle', 'ds'].includes(c.key) || usedTypes.has(c.key))).map(c => [c.label, `var(--ev-${c.key})`]).map(([l, c]) => el('span', { style: `--c:${c}` }, l))));

  if (week.unscheduled.length) {
    root.appendChild(el('div', { class: 'pl-card pl-colle pl-unsched pl-tap' }, [
      el('div', { class: 'pl-body' }, week.unscheduled.map(e => el('div', { onclick: () => openEditor(e, week, rerender) }, [
        el('div', { class: 'pl-title' }, [e.title, el('span', { class: 'pl-chip' }, 'créneau à choisir')]),
        el('div', { class: 'pl-meta' }, [e.teacher, e.note].filter(Boolean).join(' · '))
      ])))
    ]));
  }
  if (!courses().length) root.appendChild(el('div', { class: 'pl-hint', 'data-empty-timetable': '1' }, 'Aucun cours enregistré pour l’instant : ajoute tes créneaux avec « Ajouter un créneau ». Ton temps libre est compté sans cours.'));   // E5.4
  const banner = periodBanner(week.days[view.day], rerender);
  if (banner) root.appendChild(banner);
  for (const x of examsOn(week.days[view.day].date).filter(e => examMode(e) !== 'time')) {   // journées entières et périodes : bandeau (les horaires précis sont des blocs de la grille)
    const span = x.endDate ? `${parseKey(x.date).getDate()} – ${parseKey(x.endDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : null;
    root.appendChild(el('button', { type: 'button', class: 'pl-card pl-echeance pl-tap', onclick: () => openExam(x, rerender) }, [
      el('span', { class: 'pl-ech-ico', html: iconHtml(x.icon || 'calendar') }), el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, [x.name, el('span', { class: 'pl-chip' }, span || 'Journée')])])
    ]));
  }
  root.appendChild(dayList(week.days[view.day], week.mode, (ev) => (ev.type === 'joker' ? openJoker(week, goals, rerender, ev) : ev.type === 'dayoff' ? openDayOff(week, rerender, ev, goals) : ev.type === 'echeance' ? openExam(State.exams.find(x => x.id === ev.examId), rerender) : openEditor(ev, week, rerender)), (b) => openEditor(null, week, rerender, { start: b.start, end: b.end })));   // toucher « Travail » / « Temps libre » = ajouter un créneau à cet endroit
  root.appendChild(addBtn('Ajouter un créneau', () => openEditor(null, week, rerender), 'pl-add'));
  if (week.monday >= mondayOf(today) && (dayOffChoices(week).length || dayOffEvents(week).length)) {   // jours off : vacances, révisions et semaine précédente, sans limite
    root.appendChild(el('button', { type: 'button', class: 'add-btn pl-add pl-joker-btn', onclick: () => openDayOff(week, rerender, null, goals) }, [el('span', { class: 'add-plus', html: iconHtml('star') }), ' ' + L.fullOffUse]));
  }
  if (isCurrentWeek(week.monday) && (jokers.length || (jokers.length < JOKERS_PER_WEEK && jokerChoices(week).length))) {
    root.appendChild(el('button', { type: 'button', class: 'add-btn pl-add pl-joker-btn', onclick: () => openJoker(week, goals, rerender) }, [el('span', { class: 'add-plus', html: iconHtml('star') }), ' '+L.dayOffUse]));
  }
}

// ── Jour off : alloue un jour à objectif allégé (vacances et 2 semaines avant) ─
async function openDayOff(week, rerender, ev = null, goals = {}) {
  const close = () => overlay.remove();
  const body = el('div', { class: 'pl-form' });
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  overlay.appendChild(el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [
      el('div', { class: 'gpx-preview-title' }, [el('span', { class: 'gpx-preview-icon', html: iconHtml('star') }), el('span', {}, L.fullOff)]),
      el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })
    ]),
    body
  ]));
  document.body.appendChild(overlay);
  const fail = (e) => showToast({ type: 'err', title: L.fullOff, text: e.message }, 3500);
  if (ev) {
    const d = week.days.find(x => x.date === ev.date);
    body.append(
      el('div', { class: 'pl-hint' }, `${d.label} ${parseKey(d.date).getDate()} · aucun objectif ce jour-là.`),
      el('button', { class: 'btn full danger', onclick: async () => {
        try { await removeDayOff(ev); await loadAll(); close(); rerender(); showToast({ type: 'xp', title: L.fullOffRemoved, text: 'Objectifs recalculés.' }, 3000); } catch (e) { fail(e); }
      } }, L.fullOffRemove)
    );
    return;
  }
  const choices = dayOffChoices(week), cfg = await getCaracSettings();
  let pick = (choices.find(d => d.date === todayKey()) || choices[0])?.date || null;
  const offs = dayOffEvents(week);   // jours off déjà posés : affichés ici, dans une couleur ; toucher = retirer
  const info = el('div', { class: 'pl-hint' });
  const box = el('div', { class: 'pl-cats', role: 'radiogroup', 'aria-label': 'Jour off' });
  const addBtnEl = el('button', { class: 'btn full', onclick: async (e) => {
    e.currentTarget.disabled = true;
    try { await addDayOff(week, pick); await loadAll(); close(); rerender(); showToast({ type: 'xp', icon: 'star', title: L.fullOffTitle, text: 'Objectifs recalculés.' }, 3500); }
    catch (err) { fail(err); e.currentTarget.disabled = false; }
  } }, L.fullOffUse);
  const paint = () => {
    const chips = [...offs.map(o => ({ date: o.date, off: o })), ...choices.map(d => ({ date: d.date, d }))].sort((a, b) => a.date.localeCompare(b.date));
    box.replaceChildren(...chips.map(c => { const day = week.days.find(x => x.date === c.date); const txt = `${day.label.slice(0, 3)} ${parseKey(c.date).getDate()}`; return c.off
      ? el('button', { type: 'button', class: 'pl-cat off', 'aria-label': `${txt} : jour off posé, toucher pour retirer`, onclick: () => { close(); openDayOff(week, rerender, c.off, goals); } }, txt)
      : el('button', { type: 'button', role: 'radio', class: 'pl-cat' + (c.date === pick ? ' on' : ''), 'aria-checked': String(c.date === pick), onclick: () => { pick = c.date; paint(); } }, txt); }));
    addBtnEl.style.display = pick ? '' : 'none';
    if (!pick) { info.textContent = 'Tous les jours possibles sont déjà off.'; return; }
    const d = choices.find(x => x.date === pick);
    const less = dayGoalMinutes(cfg, d.rawGoalFree);   // travail attendu ce jour-là, entièrement retiré
    if (goals.dynamic) {
      const after = Math.round(weekGoals(cfg, week.monday, Math.max(0, week.goalFreeMinutes - d.rawGoalFree)).total);
      info.textContent = `Temps de travail −${formatDuration(less)} · attendu ${formatDuration(Math.round(goals.total))} → ${formatDuration(after)}`;
    } else info.textContent = `Temps de travail −${formatDuration(less)}`;
  };
  paint();
  body.append(offs.length ? el('div', { class: 'pl-hint' }, 'En couleur : jours off déjà posés (toucher pour retirer).') : null, box, info, addBtnEl);
}

// ── Soirée off : banalise une soirée de travail de la semaine en cours ───────────
async function openJoker(week, goals, rerender, ev = null) {
  const close = () => overlay.remove();
  const body = el('div', { class: 'pl-form' });
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  const modal = el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [
      el('div', { class: 'gpx-preview-title' }, [el('span', { class: 'gpx-preview-icon', html: iconHtml('star') }), el('span', {}, L.dayOff)]),
      el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })
    ]),
    body
  ]);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const fail = (e) => showToast({ type: 'err', title: L.dayOff, text: e.message }, 3500);

  if (ev) {   // joker déjà posé : on peut le retirer
    const d = week.days.find(x => x.date === ev.date);
    body.append(
      el('div', { class: 'pl-hint' }, `${d.label} ${parseKey(d.date).getDate()} · ${range(ev.start, ev.end)}`),
      el('button', { class: 'btn full danger', onclick: async () => {
        try { await removeJoker(ev); await loadAll(); close(); rerender(); showToast({ type: 'xp', title: L.dayOffRemoved, text: 'Objectifs recalculés.' }, 3000); } catch (e) { fail(e); }
      } }, L.dayOffRemove)
    );
    return;
  }

  const choices = jokerChoices(week);
  const jks = jokerEvents(week), canAdd = jks.length < JOKERS_PER_WEEK;   // soirées off déjà posées : affichées ici, dans une couleur ; toucher = retirer
  let pick = canAdd ? (choices.find(c => c.day.date === todayKey()) || choices[0])?.day.date || null : null;
  const cfg = await getCaracSettings();
  const info = el('div', { class: 'pl-hint' });
  const catBox = el('div', { class: 'pl-cats', role: 'radiogroup', 'aria-label': 'Soirée à banaliser' });
  const useBtn = el('button', { class: 'btn full', onclick: async (e) => {
    e.currentTarget.disabled = true;
    try { await addJoker(week, pick); await loadAll(); close(); rerender(); showToast({ type: 'xp', icon: 'star', title: JOKER_TITLE, text: 'Objectifs de la semaine recalculés.' }, 3500); }
    catch (err) { fail(err); e.currentTarget.disabled = false; }
  } }, L.dayOffUse);
  const paint = () => {
    const chips = [...jks.map(j => ({ date: j.date, off: j })), ...(canAdd ? choices.map(c => ({ date: c.day.date, c })) : [])].sort((a, b) => a.date.localeCompare(b.date));
    catBox.replaceChildren(...chips.map(c => { const day = week.days.find(x => x.date === c.date); const txt = `${day.label.slice(0, 3)} ${parseKey(c.date).getDate()}${c.c ? ' · ' + formatDuration(c.c.eve.minutes) : ''}`; return c.off
      ? el('button', { type: 'button', class: 'pl-cat off', 'aria-label': `${txt} : soirée off posée, toucher pour retirer`, onclick: () => { close(); openJoker(week, goals, rerender, c.off); } }, txt)
      : el('button', { type: 'button', role: 'radio', class: 'pl-cat' + (c.date === pick ? ' on' : ''), 'aria-checked': String(c.date === pick), onclick: () => { pick = c.date; paint(); } }, txt); }));
    useBtn.style.display = pick ? '' : 'none';
    if (!pick) { info.textContent = 'Ta soirée off de la semaine est déjà posée.'; return; }
    const eve = choices.find(c => c.day.date === pick).eve;
    if (goals.dynamic) {
      const after = Math.round(weekGoals(cfg, week.monday, Math.max(0, week.goalFreeMinutes - Math.round(eve.minutes * (choices.find(c => c.day.date === pick).day.goalFactor || 1)))).total);
      info.textContent = `Temps de travail −${formatDuration(eve.minutes)} · attendu ${formatDuration(Math.round(goals.total))} → ${formatDuration(after)}`;
    } else info.textContent = `Temps de travail −${formatDuration(eve.minutes)}`;
  };
  paint();
  body.append(jks.length ? el('div', { class: 'pl-hint' }, 'En couleur : soirée off déjà posée (toucher pour retirer).') : null, catBox, info, useBtn);
}

// ── Édition d'un créneau (sans jamais toucher à l'emploi du temps de base) ───
const field = (label, input) => el('label', { class: 'pl-field' }, [el('span', {}, label), input]);

// Toucher une échéance : les concours d'origine ouvrent la liste (interrupteurs), les autres leur éditeur.
function openExam(x, rerender) {
  if (!x) return;
  if (String(x.id).startsWith('exam-')) openEcheances(rerender);
  else openEcheanceEditor(x, async () => { await loadAllData(); rerender(); });
}
// Depuis « + Ajouter une échéance » (page échéances) : le Planning s'ouvre et l'éditeur est déjà sur la catégorie Échéance.
let pendingEcheance = false;
export function startNewEcheance() { pendingEcheance = true; }

const dbPutExam = (e) => import('../core/db.js').then(m => m.dbPut('exams', e));

function openEditor(ev, week, rerender, opts = {}) {
  const isNew = !ev;
  const cur = ev || { title: '', start: opts.start || '', end: opts.end || '', teacher: '', room: '', date: week.days[view.day].date };
  const dayIdx = cur.date ? Math.max(0, Math.round((parseKey(cur.date) - parseKey(week.monday)) / 86400000)) : view.day;
  const close = () => overlay.remove();
  const inTitle = el('input', { type: 'text', value: cur.title || '', placeholder: 'Intitulé' });
  const inDay = el('select', {}, DAY_LABELS.map((l, i) => el('option', i === dayIdx ? { value: i + 1, selected: 'selected' } : { value: i + 1 }, l)));
  const inStart = el('input', { type: 'time', value: cur.start || '' });
  const inEnd = el('input', { type: 'time', value: cur.end || '' });
  // Le temps libre est calculé, on ne l'ajoute pas à la main… sauf en révisions / vacances, où il s'appelle « Travail » et se place où on veut.
  const inPeriod = !!cur.date && periodOf(cur.date)?.kind === 'simple';
  // En période : catégories des compétences (Cours, TD, Examen = sujet) ; le créneau reste de type « libre » (calcul du temps) et porte `cat`.
  const PERIOD_CATS = ['cours', 'td', 'ds'];
  const ADD_CATS = inPeriod ? PLAN_CATS.filter(c => PERIOD_CATS.includes(c.key)).map(c => c.key === 'ds' ? { ...c, label: 'Examen (sujet)' } : c)
    : PLAN_CATS.filter(c => c.key !== 'td' && (c.key !== 'libre' || cur.type === 'libre')).map(c => c.key === 'libre' ? { ...c, label: 'Temps libre' } : c);
  const curKey = opts.cat || (cur.type === 'libre' ? cur.cat : cur.type);
  let curCat = ADD_CATS.some(c => c.key === curKey) ? curKey : (inPeriod ? 'cours' : (ADD_CATS.some(c => c.key === 'autre') ? 'autre' : ADD_CATS[0].key));
  const PRESETS = inPeriod ? [{ t: 'Sujet de concours', min: 240, k: 'ds' }, { t: 'Cours', k: 'cours' }, { t: 'TD', k: 'td' }] : [];
  const fm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const presetBox = el('div', { class: 'pl-field' }, [el('span', {}, 'Exemples'), el('div', { class: 'td-pick' }, PRESETS.map(pr => el('button', {
    type: 'button', class: 'pl-seg', onclick: () => {
      inTitle.value = pr.t; if (pr.k) setCat(pr.k);
      if (pr.min) { if (!inStart.value) inStart.value = '08:00'; inEnd.value = fm(toMin(inStart.value) + pr.min); }
    }
  }, pr.t)))]);
  const echForm = echeanceForm(null, { date: cur.date });
  const fTitle = field('Intitulé', inTitle), fDay = field('Jour', enhanceSelect(inDay, { title: 'Jour' }));
  const syncEch = () => { const e = curCat === 'echeance'; fTitle.hidden = fDay.hidden = timeRow.hidden = e; echForm.node.hidden = !e; if (scopeBox) scopeBox.hidden = hintScope.hidden = e; };
  // Catégories : pastille de couleur à gauche du nom ; les champs proposés dépendent de la catégorie.
  const catBox = el('div', { class: 'pl-cats', role: 'radiogroup', 'aria-label': 'Catégorie' }, ADD_CATS.map(c => el('button', {
    type: 'button', role: 'radio', 'data-k': c.key, class: 'pl-cat' + (c.key === curCat ? ' on' : ''), 'aria-checked': String(c.key === curCat), onclick: () => setCat(c.key)
  }, [el('span', { class: 'pl-cat-dot', style: `background:var(--ev-${c.key})` }), c.label])));
  const inTeacher = el('input', { type: 'text', value: cur.teacher || '', placeholder: 'Professeur' });
  const inRoom = el('input', { type: 'text', value: cur.room || '', placeholder: 'Salle' });
  const fTeacher = field('Professeur', inTeacher), fRoom = field('Salle', inRoom);
  const showsTeacher = () => curCat === 'cours' || curCat === 'colle';
  const showsRoom = () => curCat === 'cours' || curCat === 'colle' || curCat === 'ds';
  const timeRow = el('div', { class: 'pl-row2' }, [field('Début', inStart), field('Fin', inEnd)]);
  function setCat(k) {
    const prev = curCat; curCat = k;
    catBox.querySelectorAll('.pl-cat').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    fTeacher.hidden = !showsTeacher(); fRoom.hidden = !showsRoom(); presetBox.hidden = !inPeriod;
    syncEch();
    const DEF = { pause: 'Pause repas' };   // intitulé proposé pour ces catégories
    if (DEF[k] && (!inTitle.value.trim() || inTitle.value.trim() === DEF[prev])) inTitle.value = DEF[k];
    else if (!DEF[k] && DEF[prev] && inTitle.value.trim() === DEF[prev]) inTitle.value = '';
  }
  const recurring = isNew || !!ev.recurKey;
  let scope = 'week';
  const scopeBox = recurring ? el('div', { class: 'pl-scope' }, [
    el('button', { class: 'pl-seg active', onclick: (e) => setScope('week', e) }, 'Cette semaine'),
    el('button', { class: 'pl-seg', onclick: (e) => setScope('all', e) }, 'Toutes les semaines')
  ]) : null;
  const hintScope = el('div', { class: 'pl-hint' }, 'S\u2019applique à :'); if (!scopeBox) hintScope.hidden = true;
  function setScope(v, e) { scope = v; scopeBox.querySelectorAll('.pl-seg').forEach(b => b.classList.toggle('active', b === e.currentTarget)); }

  const fields = () => ({ type: inPeriod ? 'libre' : curCat, cat: inPeriod ? curCat : null, day: Number(inDay.value), start: inStart.value, end: inEnd.value, title: inTitle.value.trim(), teacher: showsTeacher() ? (inTeacher.value.trim() || null) : null, room: showsRoom() ? (inRoom.value.trim() || null) : null });
  const stamp = () => new Date().toISOString();
  const done = () => { close(); rerender(); };

  const save = async () => {
    const f = fields();
    if (f.type === 'echeance') {   // l'échéance rejoint le store exams (liste de l'Accueil) avec ses propres champs
      const rec = echForm.build(); if (!rec) return false;
      await dbPutExam({ ...rec, id: `ech-${Date.now()}`, enabled: true });
      await loadAllData(); done(); return true;
    }
    if (!f.title || !f.start || !f.end || f.end <= f.start) { inEnd.classList.add('pl-bad'); return false; }
    const id = `ov-${Date.now()}`;
    if (isNew) await saveOverride({ id, scope, weekKey: week.monday, op: 'add', fields: f, createdAt: stamp() });
    else await saveOverride({ id, scope, weekKey: week.monday, op: 'modify', targetId: scope === 'all' ? ev.recurKey : ev.id, fields: f, createdAt: stamp() });
    done();
  };
  const remove = async () => {
    await saveOverride({ id: `ov-${Date.now()}`, scope, weekKey: week.monday, op: 'delete', targetId: scope === 'all' ? ev.recurKey : ev.id, createdAt: stamp() });
    done();
  };
  const revert = async () => {
    for (const ov of await loadOverrides()) {
      if ((ov.scope === 'week' && ov.targetId === ev.id) || (ov.scope === 'all' && ov.targetId === ev.recurKey)) await removeOverride(ov.id);
    }
    done();
  };

  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  const modal = el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [
      el('div', { class: 'gpx-preview-title' }, isNew ? 'Nouveau créneau' : 'Modifier le créneau'),
      el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })
    ]),
    el('div', { class: 'pl-form' }, [
      el('div', { class: 'pl-field' }, [el('span', {}, 'Catégorie'), catBox]), presetBox, fTitle, fDay, echForm.node,
      timeRow,
      fTeacher, fRoom,
      hintScope, scopeBox,
      el('button', { class: 'btn full', onclick: save }, 'Enregistrer'),
      !isNew ? el('button', { class: 'btn full danger', onclick: remove }, 'Supprimer') : null,
      (!isNew && ev.modified) ? el('button', { class: 'btn full', onclick: revert }, 'Rétablir l\u2019original') : null
    ])
  ]);
  fTeacher.hidden = !showsTeacher(); fRoom.hidden = !showsRoom(); presetBox.hidden = !inPeriod;
  syncEch();
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// ── Couleurs du planning : une couleur par catégorie (cours, colle, DS, temps libre, autre) ──
const customPlanColor0 = () => !!prefsNow().planColorsPal && prefsNow().planColorsPal === window.DUPalette?.current();   // couleurs perso encore valables pour la palette affichée
function openColors(rerender) {
  const close = () => { overlay.remove(); rerender(); };
  const body = el('div', { class: 'pl-form' });
  const draw = () => {
    body.innerHTML = '';
    for (const c of PLAN_CATS) {
      const cur = planColor(c.key);
      const set = async (v) => { await savePrefs({ planColors: { ...(customPlanColor0() ? prefsNow().planColors : {}), [c.key]: v }, planColorsPal: window.DUPalette?.current() || null }); applyPlanColors(); draw(); };
      const picker = el('input', { type: 'color', class: 'pl-color-in', value: cur, 'aria-label': `Couleur personnalisée : ${c.label}` });
      picker.addEventListener('change', () => set(picker.value));
      body.appendChild(el('div', { class: 'pl-color-row' }, [
        el('div', { class: 'pl-color-name' }, [el('span', { class: 'pl-color-dot', style: `background:${cur}` }), c.label]),
        el('div', { class: 'pl-swatches' }, [
          ...PLAN_SWATCHES.map(h0 => { const h = window.DUPalette?.tint(h0) || h0; return el('button', { type: 'button', class: 'pl-sw' + (h.toLowerCase() === cur.toLowerCase() ? ' on' : ''), style: `background:${h}`, 'aria-label': h, onclick: () => set(h) }); }),
          picker
        ])
      ]));
    }
    body.appendChild(el('button', { class: 'btn full', onclick: async () => { await savePrefs({ planColors: {}, planColorsPal: null }); applyPlanColors(); draw(); } }, 'Couleurs d\u2019origine'));
  };
  draw();
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  overlay.appendChild(el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [
      el('div', { class: 'gpx-preview-title' }, 'Couleurs du planning'),
      el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })
    ]), body
  ]));
  document.body.appendChild(overlay);
}

// ── Périodes à horaires particuliers : bandeau du jour + réglage des horaires ───
// Concours : repos, aucun objectif. Vacances / révisions : planning simplifié, modèle commun + réglage jour par jour.
// Échéances actives couvrant une date (jour unique ou plage).
const examsOn = (date) => State.exams.filter(e => e.enabled !== false && date >= e.date && date <= (e.endDate || e.date));

function periodBanner(day, rerender) {
  const per = day.period;
  if (!per) return null;
  if (per.kind === 'rest') {
    return el('div', { class: 'pl-banner' }, [
      el('div', { class: 'pl-banner-t' }, 'Concours · repos'),
      el('div', { class: 'pl-banner-s' }, 'Aucun objectif de travail. Ce que tu travailles malgré tout compte en plus.')
    ]);
  }
  return null;   // vacances / révisions : plus de bandeau (les créneaux se posent directement dans la journée)
}

// Horaires de travail d'une période (vacances / révisions) : modèle commun ou jour unique. Base par défaut classique, tout est modifiable.
function openPeriodHours(day, rerender) {
  const close = () => overlay.remove();
  const hasDay = !!prefsNow().periodDays?.[day.date];
  const dl = parseKey(day.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const common = () => { close(); openBlocks({ title: 'Horaires de la période', sub: 'S’appliquent à tous les jours des vacances et des révisions (sauf ceux que tu as modifiés un par un).', blocks: prefsNow().periodTemplate || DEFAULT_PERIOD_BLOCKS, save: async (b) => { await savePrefs({ periodTemplate: b }); }, reset: async () => { await savePrefs({ periodTemplate: null }); }, resetLabel: 'Revenir aux horaires par défaut', rerender }); };
  const one = () => { close(); openBlocks({ title: 'Horaires de ce jour', sub: `Uniquement le ${dl}.`, blocks: periodBlocksFor(day.date), save: async (b) => { await savePrefs({ periodDays: { ...prefsNow().periodDays, [day.date]: b } }); }, reset: hasDay ? async () => { const d = { ...prefsNow().periodDays }; delete d[day.date]; await savePrefs({ periodDays: d }); } : null, resetLabel: 'Rétablir les horaires communs', rerender }); };
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  overlay.appendChild(el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [el('div', { class: 'gpx-preview-title' }, 'Horaires de travail'), el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })]),
    el('div', { class: 'pl-form' }, [
      el('div', { class: 'dim text-xs' }, hasDay ? 'Ce jour a ses propres horaires.' : 'Ce jour suit les horaires communs de la période.'),
      el('button', { class: 'btn full', onclick: one }, `Ce jour · ${dl}`),
      el('button', { class: 'btn full', onclick: common }, 'Tous les jours de la période')
    ])
  ]));
  document.body.appendChild(overlay);
}

// Éditeur de blocs : travail / pause. Tout ce qui est après le dernier bloc est de la soirée libre (ni affichée, ni comptée).
function openBlocks({ title, sub, blocks, save, reset, resetLabel, rerender }) {
  let rows = blocks.map(b => ({ ...b }));
  const body = el('div', { class: 'pl-form' });
  const close = () => overlay.remove();
  const valid = (r) => r.start && r.end && r.end > r.start;
  const mins = (r) => valid(r) ? toMin(r.end) - toMin(r.start) : 0;
  const total = () => rows.filter(r => r.kind === 'work').reduce((t, r) => t + mins(r), 0);
  const fromMinSafe = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const sumV = el('b', {}), msg = el('div', { class: 'pl-blocks-msg dim text-xs' });
  const upd = () => { sumV.textContent = formatDuration(total()); msg.textContent = ''; msg.classList.remove('pl-bad-t'); };

  // Heure saisie au clavier : « 8 » → 08:00, « 830 » → 08:30, « 1415 » → 14:15 (deux points ajoutés automatiquement).
  const parseT = (txt) => {
    const d = String(txt).replace(/\D/g, '').slice(0, 4); if (!d) return null;
    const h = d.length <= 2 ? Number(d) : Number(d.slice(0, d.length - 2)), m = d.length <= 2 ? 0 : Number(d.slice(-2));
    return h <= 23 && m <= 59 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null;
  };
  const timeInput = (r, f, label, onChange) => {
    const inp = el('input', { class: 'input pl-t', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '08:00', value: r[f], 'aria-label': label });
    let fresh = false;   // à la prise de focus tout est sélectionné : la saisie remplace l'heure
    inp.addEventListener('focus', () => { inp.select(); fresh = true; });
    inp.addEventListener('mouseup', (e) => { if (fresh) { e.preventDefault(); fresh = false; } });
    inp.addEventListener('input', () => { let d = inp.value.replace(/\D/g, ''); if (d.length > 4) d = d.slice(4); inp.value = d; inp.classList.remove('bad'); });   // chiffres seuls pendant la saisie, mise en forme HH:MM à la validation
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    inp.addEventListener('blur', () => { const v = parseT(inp.value); if (v) { r[f] = v; inp.classList.remove('bad'); } else inp.classList.add('bad'); inp.value = v || r[f]; onChange(); });
    return inp;
  };

  const draw = () => {
    body.innerHTML = '';
    body.appendChild(el('div', { class: 'dim text-xs' }, sub));
    body.appendChild(el('div', { class: 'pl-bk-sum' }, [el('span', {}, 'Temps de travail'), sumV]));
    rows.forEach((r, i) => {
      const chip = el('span', { class: 'pl-chip' });
      const card = el('div', { class: 'pl-bk ' + r.kind });
      const refresh = () => { card.className = 'pl-bk ' + r.kind; chip.textContent = valid(r) ? formatDuration(mins(r)) : '–'; seg.forEach(([k, bt]) => { bt.classList.toggle('active', r.kind === k); bt.setAttribute('aria-checked', String(r.kind === k)); }); upd(); };
      const seg = [['work', 'Travail'], ['pause', 'Pause']].map(([k, l]) => [k, el('button', { type: 'button', role: 'radio', class: 'pl-seg', onclick: () => { r.kind = k; refresh(); } }, l)]);
      card.append(
        el('div', { class: 'pl-bk-top' }, [
          el('div', { class: 'pl-bk-seg', role: 'radiogroup', 'aria-label': 'Type de plage' }, seg.map(x => x[1])),
          el('button', { type: 'button', class: 'pl-bk-del', 'aria-label': 'Supprimer cette plage', onclick: () => { rows.splice(i, 1); draw(); }, html: iconHtml('close') })
        ]),
        el('div', { class: 'pl-bk-times' }, [el('span', {}, 'De'), timeInput(r, 'start', 'Début', refresh), el('span', {}, 'à'), timeInput(r, 'end', 'Fin', refresh), chip])
      );
      body.appendChild(card); refresh();
    });
    body.appendChild(addBtn('Ajouter une plage', () => {
      const last = rows[rows.length - 1], kind = last?.kind === 'work' ? 'pause' : 'work', s0 = last ? last.end : '08:00';
      rows.push({ start: s0, end: fromMinSafe(Math.min(toMin(s0) + (kind === 'pause' ? 90 : 120), 23 * 60 + 59)), kind }); draw();
    }, 'pl-add'));
    body.appendChild(msg);
    body.appendChild(el('div', { class: 'pl-blocks-note dim text-xs' }, 'Après la dernière plage : soirée libre (non comptée comme travail). Tape les heures au clavier, par exemple 830.'));
    body.appendChild(el('button', { class: 'btn primary full', onclick: submit }, 'Enregistrer'));
    if (reset) body.appendChild(el('button', { class: 'btn full', onclick: async () => { await reset(); finish(); } }, resetLabel));
    upd();
  };
  const finish = () => { close(); recomputeCaracs().catch(() => {}); rerender(); };
  const submit = async () => {
    document.activeElement?.blur?.();   // valide l'heure en cours de saisie
    const ok = rows.every(valid);
    const sorted = [...rows].sort((a, b) => a.start.localeCompare(b.start));
    const overlap = sorted.some((r, i) => i > 0 && r.start < sorted[i - 1].end);
    if (!ok || overlap) { msg.textContent = !ok ? 'Chaque plage doit finir après son début.' : 'Les plages ne doivent pas se chevaucher.'; msg.classList.add('pl-bad-t'); return false; }
    await save(sorted.map(r => ({ start: r.start, end: r.end, kind: r.kind })));
    finish();
  };
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
  overlay.appendChild(el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [el('div', { class: 'gpx-preview-title' }, title), el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })]),
    body
  ]));
  draw();
  document.body.appendChild(overlay);
}
