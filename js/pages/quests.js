// Page Quêtes
import { MODE_LABELS, addDays, isRestDay, mondayOf, weekMode } from '../core/calendar.js';
import { L } from '../features/labels.js';
import { weekIndexOf } from '../core/timetable.js';
import { dayBar } from '../ui/day-bar.js';
import { dayKeyFromDate, formatDate, prevWeekKey, todayKey, weekKey, weekStartDate } from '../core/dates.js';
import { dbAll, dbGet } from '../core/db.js';
import { ghostBefore } from '../core/thresholds.js';

import { State } from '../core/state.js';
import { bedLabelFor, sportOn, gamifyOn, timerOn } from '../features/prefs.js';

import { PENALTIES_START, arePenaltiesActive, cancelExcuse, excuseQuestWeek, getMalusExcuses, saveMalusExcuses, setSubjectMinutesSmart } from '../features/penalties.js';
import { recomputeAutoQuests } from '../features/quests.js';
import { DAYS, SPORT_TYPES, isSeanceActivity } from '../features/schedule.js';

import { loadAll } from '../features/seed.js';

import { getSleepLog, runsGoalFor, toggleSleepNight } from '../features/weekly-goals.js';

import { workEntryKeys, workEntryMeta } from '../features/todo-subjects.js';
import { SUBJECTS, computeWorkXp, formatHours, formatMinutes, parseTimeInput } from '../features/work.js';

import { el, escapeHtml, showToast, onAction } from '../ui/helpers.js';

import { iconHtml } from '../ui/icons.js';
import { render } from '../ui/router.js';

import { renderDayTodo } from '../ui/todo-widgets.js';

import { dailyGoalHours } from '../features/work-goals.js';
import { blockingOn, focusOn, focusPause, focusPausedUntil, focusResume } from '../features/focus.js';
import { clockText, getTimer, startTimer, stopTimer, timerSeconds } from '../features/timer.js';
import { askConfirm, enhanceSelect, pickOption } from '../ui/sheet.js';


// Page « Aujourd'hui » : tableau de bord du jour (sport, temps de travail par matière) + to-do du jour.
export function renderToday(root) {
  const page = el('div', { class: 'page' });
  page.appendChild(el('div', { class: 'page-title' }, [el('h1', {}, 'Aujourd\'hui')]));
  const dashWrap = el('div', { class: 'mb-3' });
  page.appendChild(dashWrap);
  const todoWrap = el('div', { class: 'mb-5' });
  page.appendChild(todoWrap);
  root.appendChild(page);
  // La to-do du jour est construite hors écran, puis posée en même temps que le tableau de bord (pas de bloc qui apparaît après coup).
  const todo = {
    build: async (dateKey) => { const t = el('div'); await renderDayTodo(t, dateKey, todoWrap); return t; },
    mount: (t) => todoWrap.replaceChildren(...t.childNodes)
  };
  return renderDayDashboard(dashWrap, todo);
}


// Justification d'une semaine sans séance (malus). Utilisée par le bloc « Séances par semaine » de la page Sport.
// D188 : un MOTIF à choisir dans une liste (blessure, maladie, vacances, autre) ; le motif n'est qu'une étiquette (aucun effet sur le calcul : excuseQuestWeek inchangée).
// La semaine en cours se justifie ici en deux appuis ; une semaine passée passe par « Autre semaine » (fenêtre ci-dessous, inchangée sur le fond).
const MOTIFS = [['blessure', 'Blessure'], ['maladie', 'Maladie'], ['vacances', 'Vacances'], ['autre', 'Autre']];
const motifValue = (r) => r === 'malade' ? 'maladie' : (MOTIFS.some(m => m[0] === r) ? r : 'autre');   // « malade » = ancienne valeur déjà enregistrée
const motifLabel = (r) => MOTIFS.find(m => m[0] === motifValue(r))[1];

// D189 (S3) : UN seul bouton « Justifier une semaine sans sortie » : choix de la SEMAINE (la semaine en cours d'abord), puis du MOTIF.
// Semaines proposées : la semaine en cours, les semaines déjà justifiées (pour changer le motif ou retirer la justification) et les semaines passées où l'objectif de sorties n'a pas été atteint
// (0 sortie OU moins que l'objectif : un malus s'applique aussi à une semaine partielle). Une semaine où l'objectif est atteint n'est pas proposée : la justifier changerait la note sans raison.
const CANCEL = '__cancel';
async function justifyWeek(q) {
  const startWk = weekKey(new Date(PENALTIES_START + 'T00:00:00'));
  const excuses = await getMalusExcuses();
  const comps = await dbAll('completions');
  const cur = weekKey(), opts = [];
  let w = cur;
  while (w >= startWk && opts.length < 30) {
    const ex = excuses[`${w}|${q.id}`];
    const done = comps.find(x => x.questId === q.id && x.weekKey === w)?.actualValue || 0;
    let goal = 0; if (w !== cur && !ex) goal = await runsGoalFor(w, q);
    if (w === cur || ex || done < goal) {
      const d = weekStartDate(w).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
      const hint = ex ? 'Justifiée : ' + motifLabel(ex.reason) : (w === cur ? 'En cours' : (goal ? `${done} sortie${done > 1 ? 's' : ''} sur ${goal}` : ''));
      opts.push({ value: w, label: (w === cur ? 'Cette semaine · ' : 'Sem. du ') + d, hint });
    }
    w = prevWeekKey(w);
  }
  const wk = await pickOption({ title: 'Quelle semaine ?', options: opts, value: cur });
  if (!wk) return;
  const ex = excuses[`${wk}|${q.id}`];
  const choices = MOTIFS.map(([value, label]) => ({ value, label }));
  if (ex) choices.push({ value: CANCEL, label: 'Retirer le motif', hint: 'La semaine comptera de nouveau dans la note Sport' });
  const reason = await pickOption({ title: ex ? 'Motif de cette semaine' : 'Pourquoi pas de séance ?', options: choices, value: ex ? motifValue(ex.reason) : undefined });
  if (!reason) return;
  if (reason === CANCEL) {
    if (!await askConfirm({ title: 'Retirer le motif ?', text: 'La semaine comptera de nouveau dans la note Sport.', confirmLabel: 'Oui, retirer', cancelLabel: 'Garder' })) return;
    await cancelExcuse(q.id, wk);
    showToast({ type: 'xp', title: L.excusedCancelled, text: 'La semaine compte de nouveau dans la note.' });
  } else if (ex) {
    if (reason === motifValue(ex.reason)) return;
    const all = await getMalusExcuses(); const k = `${wk}|${q.id}`;
    if (all[k]) { all[k] = { ...all[k], reason }; await saveMalusExcuses(all); }   // changer le motif : étiquette seule, ni XP ni malus touchés
    showToast({ type: 'xp', title: 'Motif modifié', text: motifLabel(reason) }, 3000);
  } else {
    await excuseQuestWeek(q.id, wk, reason, '');
    showToast({ type: 'xp', title: L.excusedWeek, text: 'Cette semaine est ignorée dans la note Sport.' });
  }
  await loadAll();
  render();
}

export async function buildRunsExcuse(q, wk = weekKey()) {
  const wrap = el('div', { class: 'hq-runs-ctl' });
  if (arePenaltiesActive() && wk === weekKey()) {
    const cur = (await getMalusExcuses())[`${wk}|${q.id}`];
    const row = el('div', { class: 'hq-excuse-row' });
    row.innerHTML = cur ? `<span class="hq-excused">${iconHtml('tick')} Cette semaine : justifiée (${motifLabel(cur.reason)})</span>` : '<span></span>';
    const eb = el('button', { class: 'btn ghost sm', type: 'button' }, 'Justifier une semaine sans sortie');
    eb.addEventListener('click', () => justifyWeek(q));
    row.appendChild(eb);
    wrap.appendChild(row);
  }
  return wrap;
}

export async function renderDayDashboard(root, todo) {
  // Jour affiché : aujourd'hui par défaut, ou un jour choisi (entre ghostBefore() et aujourd'hui).
  let dateKey = State.dashDate || todayKey();
  if (dateKey > todayKey() || dateKey < ghostBefore()) dateKey = todayKey();
  State.dashDate = dateKey === todayKey() ? null : dateKey;
  const isToday = dateKey === todayKey();
  const dayDate = new Date(dateKey + 'T12:00:00');
  const sched = await dbAll('schedule');
  const todayPlan = sched.find(s => s.id === dayKeyFromDate(dayDate));
  if (!todayPlan) return;
  const inCurrentWeek = weekKey(dayDate) === weekKey();
  const dayName = DAYS.find(d => d.key === dayKeyFromDate(dayDate))?.label || '';
  const dayLabel = isToday ? dayName : `${dayName} ${dayDate.getDate()} ${dayDate.toLocaleDateString('fr-FR', { month: 'long' })}`;
  const workLog = await dbGet('workLog', dateKey);
  const slept = !!(await getSleepLog())[dateKey];       // case cochée = couché avant 23h30 la veille au soir
  const actualMinutes = workLog?.totalMinutes || 0;
  const goalHours = await dailyGoalHours(dateKey);          // % du temps libre du jour (cf. work-goals.js)
  const rest = isRestDay(dateKey);                          // jour de concours : repos, objectif nul
  const wi = computeWorkXp(actualMinutes, goalHours);
  const progress = goalHours > 0 ? Math.min(1, actualMinutes / (goalHours * 60)) : 0;
  // On affiche le sport du jour pour required ET weekend (sortie longue flexible).
  const showSport = sportOn() && isToday && (todayPlan.sport === 'required' || todayPlan.sport === 'weekend');
  const todayActs = State.activities.filter(a => a.date.slice(0, 10) === dateKey);
  const sportDone = todayActs.some(a => !isSeanceActivity(a));   // E4.4 : une séance d'un autre sport n'est pas une « sortie validée »
  const seanceToday = todayActs.some(isSeanceActivity);

  const barColor = wi.ratio < 0.5 ? '#7d7664' : wi.ratio < 1 ? (window.DUPalette?.tint('#E3B089') || '#E3B089') : (window.DUPalette?.tint('#D08A4E') || '#D08A4E');

  let sportBlock = '';
  if (showSport) {
    const sportMeta = SPORT_TYPES[todayPlan.sportType] || SPORT_TYPES.footing;
    const isWeekend = todayPlan.sport === 'weekend';
    const subtitle = sportDone
      ? iconHtml('tick') + ' Sortie validée' + (seanceToday ? ' · séance enregistrée' : '')
      : isWeekend
        ? 'Sortie longue à caser samedi ou dimanche'
        : seanceToday ? 'Séance enregistrée · sortie à venir' : 'Importe ton GPX quand c\'est fait';
    sportBlock = `
      <div class="block sport ${sportDone ? 'done' : ''}">
        <div class="block-icon">${iconHtml(sportMeta.icon)}</div>
        <div class="block-body">
          <div class="block-title">${sportMeta.label}<span class="pill warm" style="margin-left:8px;">${isWeekend ? 'Week-end' : 'Sport du jour'}</span></div>
          <div class="dim text-xs">${subtitle}</div>
        </div>
      </div>
    `;
  }

  const sleepBlock = `
      <div class="block sleep ${slept ? 'done' : ''}">
        <div class="block-icon">${iconHtml('moon')}</div>
        <div class="block-body">
          <div class="block-title">Couché avant ${bedLabelFor(addDays(dateKey, -1))}</div>
          <div class="dim text-xs">${isToday ? 'Hier soir' : 'La veille de ce jour'} · alimente la Discipline</div>
        </div>
        <button type="button" class="td-check${slept ? ' on' : ''}" id="sleep-toggle" aria-label="Couché à l'heure" aria-pressed="${slept}"></button>
      </div>`;

  let workBlock = '';
  if (rest) {
    // Concours : aucun objectif de travail ; la saisie reste possible, elle compte en bonus sur les caractéristiques.
    workBlock = `
      <div class="block work">
        <div class="block-icon">${iconHtml('lotus')}</div>
        <div class="block-body">
          <div class="block-title">Travail · repos</div>
          <div class="dim text-xs mt-1">Pas d’objectif pendant les concours. Ce que tu travailles compte en plus${actualMinutes ? ` · ${formatMinutes(actualMinutes)} saisis` : ''}.</div>
        </div>
        <div class="subjects-grid" id="subjects-grid"></div>
      </div>`;
  } else if (goalHours > 0) {
    const workDone = wi.ratio >= 1;
    workBlock = `
      <div class="block work ${workDone ? 'done' : ''}">
        <div class="block-icon">${iconHtml('books')}</div>
        <div class="block-body">
          <div class="flex between">
            <div class="block-title">Travail · objectif ${formatHours(goalHours)}${workDone ? ` <span class="pill warm" style="margin-left:8px;">${iconHtml('tick')}</span>` : ''}</div>
            <div class="work-pct" style="color:${barColor};">${Math.round(wi.ratio * 100)}%</div>
          </div>
          <div class="work-bar">
            <div class="work-fill" style="width:${Math.min(100, progress * 100)}%; background:${barColor};"></div>
          </div>
          <div class="dim text-xs mt-1">
            ${formatMinutes(actualMinutes)} / ${formatHours(goalHours)}
            
          </div>
        </div>
        <div class="subjects-grid" id="subjects-grid"></div>
      </div>
    `;
  }

  const box = document.createElement('div');
  box.innerHTML = `
    <div class="dash">
      <div class="dash-head">
        <div class="dim text-xs">${isToday ? dayLabel : 'Jour modifié · ' + dayLabel}</div>
        ${wi.ratio >= 1 ? `<span class="text-xs" style="color:var(--accent);">Objectif atteint ${iconHtml('tick')}</span>` : ''}
      </div>
      ${!isToday && !inCurrentWeek ? '<div class="dim text-xs day-warn">Semaine passée : quêtes et notes de cette semaine sont recalculées automatiquement.</div>' : ''}
      ${sportBlock}
      ${sleepBlock}
      ${workBlock}
    </div>
  `;

  // Bandeau de choix du jour : le même que dans le Planning (semaine ‹ › + 7 jours) ; pas de jour futur.
  const gotoDay = async (key) => {
    State.dashDate = key >= todayKey() ? null : key;
    await renderDayDashboard(root, todo);
  };
  const monday = mondayOf(dateKey), nowKey = todayKey();
  box.prepend(dayBar({
    monday, selected: dateKey, today: nowKey,
    title: weekIndexOf(monday) !== null ? `Semaine ${weekIndexOf(monday)}` : '', mode: MODE_LABELS[weekMode(monday)] || '',
    prevDisabled: monday <= mondayOf(ghostBefore()), nextDisabled: monday >= mondayOf(nowKey),
    onWeek: (delta) => { const t = addDays(dateKey, delta * 7); gotoDay(t > nowKey ? nowKey : t < ghostBefore() ? ghostBefore() : t); },
    onTitle: () => gotoDay(nowKey),
    onDay: gotoDay,
    dayDisabled: (k) => k > nowKey || k < ghostBefore()
  }));

  // Case sommeil : mise à jour sur place (pas de re-rendu de la page), pour que la case, le liseré de la carte
  // et l'animation « pop » partent ensemble, comme pour les cases de la to-do.
  const sleepBox = box.querySelector('#sleep-toggle');
  let sleepBusy = false;
  sleepBox?.addEventListener('click', async () => {
    if (sleepBusy) return;
    const block = sleepBox.closest('.block');
    const on = !sleepBox.classList.contains('on');
    const paint = (v) => { sleepBox.classList.toggle('on', v); sleepBox.setAttribute('aria-pressed', String(v)); block.classList.toggle('done', v); };
    paint(on);
    block.classList.remove('pop');
    if (on) { void block.offsetWidth; block.classList.add('pop'); }
    sleepBusy = true;
    try { await toggleSleepNight(dateKey); await loadAll(); }
    catch (err) { console.error('Sleep toggle failed', err); paint(!on); block.classList.remove('pop'); }
    sleepBusy = false;
  });

  if (goalHours > 0 || rest) {
    const grid = box.querySelector('#subjects-grid');
    // Matières = sous-compétences de catégorie travail (Maths, Physique, SI / Info, Anglais, Français) ; « Autre » seulement s'il a déjà du temps saisi.
    const keys = workEntryKeys(workLog?.bySubject);
    const useTimer = timerOn() && dateKey === todayKey();   // D199 : chronomètre à la place de la saisie, pour aujourd'hui seulement
    const timerState = { running: useTimer ? await getTimer() : null, actual: actualMinutes };
    const rows = {};   // D201 : tout se met à jour sur place (pas de re-rendu de la page)
    const ICON_PLAY = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 8l6 4-6 4z" fill="currentColor"/></svg>';
    const ICON_STOP = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="currentColor"/><rect x="8.5" y="8.5" width="7" height="7" rx="1" fill="#1a1a1a"/></svg>';
    const applyTotals = () => {
      const blockEl = grid.closest('.block.work'); if (!blockEl || !goalHours) return;   // (box est vidé une fois la page posée)
      const ratio = timerState.actual / (goalHours * 60), col = ratio < 0.5 ? '#7d7664' : ratio < 1 ? (window.DUPalette?.tint('#E3B089') || '#E3B089') : (window.DUPalette?.tint('#D08A4E') || '#D08A4E');
      const pct = blockEl.querySelector('.work-pct'), fill = blockEl.querySelector('.work-fill'), txt = blockEl.querySelector('.block-body .dim.text-xs');
      if (pct) { pct.textContent = Math.round(ratio * 100) + '%'; pct.style.color = col; }
      if (fill) { fill.style.width = Math.min(100, ratio * 100) + '%'; fill.style.background = col; }
      if (txt) txt.textContent = `${formatMinutes(timerState.actual)} / ${formatHours(goalHours)}`;
      blockEl.classList.toggle('done', ratio >= 1);
    };
    // Pause d'urgence : visible seulement pendant un chrono avec blocage natif actif.
    const pauseBtn = el('button', { type: 'button', class: 'btn', style: 'grid-column: 1 / -1; width: 100%; display: none;' }, 'Pause d’urgence 5 min');
    let pauseEnd;
    const paintPause = async () => {
      const show = useTimer && !!timerState.running && blockingOn();
      pauseBtn.style.display = show ? '' : 'none';
      if (!show) return;
      await focusResume();
      const until = await focusPausedUntil(), paused = until > Date.now();
      pauseBtn.disabled = paused;
      pauseBtn.textContent = paused ? `Blocage en pause jusqu’à ${new Date(until).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : 'Pause d’urgence 5 min';
      clearTimeout(pauseEnd); if (paused) pauseEnd = setTimeout(paintPause, until - Date.now() + 500);
    };
    pauseBtn.addEventListener('click', async () => {
      if (!(await focusPause(5))) showToast({ type: 'xp', title: 'Pause impossible', text: 'Arrête le chrono pour lever le blocage.' });
      await paintPause();
    });
    for (const key of keys) {
      const meta = workEntryMeta(key, SUBJECTS);
      const sub = el('div', { class: 'sub' });
      sub.innerHTML = `<label class="sub-label">${iconHtml(meta.icon)} ${meta.label}</label>`;
      if (useTimer) {
        const row = rows[key] = { minutes: workLog?.bySubject?.[key] || 0 };
        const btn = row.btn = el('button', { type: 'button', class: 'sub-timer' });
        row.paint = () => {
          const on = timerState.running?.subject === key;
          btn.classList.toggle('on', on); sub.classList.toggle('timing', on); sub.classList.toggle('focusing', on && focusOn());
          btn.setAttribute('aria-label', `${on ? 'Arrêter' : 'Lancer'} le chronomètre ${meta.label}`);
          btn.innerHTML = `<span class="st-t">${on ? clockText(timerSeconds(timerState.running)) : (row.minutes ? formatMinutes(row.minutes) : '0')}</span>${on ? ICON_STOP : ICON_PLAY}`;
        };
        row.paint();
        const iv = setInterval(() => { if (!btn.isConnected) return clearInterval(iv); if (timerState.running?.subject === key) row.paint(); }, 1000);
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const cur = timerState.running; let res = null;
          if (cur) {
            res = await stopTimer(); timerState.running = null;
            if (res?.minutes && rows[res.subject]) { rows[res.subject].minutes += res.minutes; timerState.actual += res.minutes; applyTotals(); }
          }
          if (!cur || cur.subject !== key) { await startTimer(key); timerState.running = await getTimer(); }
          Object.values(rows).forEach(r => r.paint());
          paintPause().catch(() => {});
          loadAll().catch(() => {});
          if (res) showToast({ type: 'xp', title: res.minutes ? 'Temps ajouté' : 'Trop court', text: (res.minutes ? `${workEntryMeta(res.subject, SUBJECTS).label} : +${formatMinutes(res.minutes)}` : 'Moins d’une minute, non compté.') + (res.focus ? (res.focus.leaves ? ` · Focus : ${res.focus.leaves} sortie${res.focus.leaves > 1 ? 's' : ''} de l’app` : ' · Focus : aucune sortie, bravo') : '') });
        });
        sub.addEventListener('click', () => btn.click());   // toute la ligne est touchable
        sub.appendChild(btn); grid.appendChild(sub);
        continue;
      }
      const minutes = workLog?.bySubject?.[key] || 0;
      const input = el('input', {
        class: 'sub-input',
        type: 'text',
        placeholder: '0',
        value: minutes ? formatMinutes(minutes) : ''
      });
      input.addEventListener('blur', async () => {
        const newMin = parseTimeInput(input.value);
        await setSubjectMinutesSmart(dateKey, key, newMin, goalHours);
        await recomputeAutoQuests();
        await loadAll();
        // Re-render entier de la vue : maintient header + sections principales/secondaires.
        render();
        showToast({ type: 'xp', title: 'Mis à jour', text: `${meta.label}: ${formatMinutes(newMin)}` });
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
      sub.appendChild(input);
      grid.appendChild(sub);
    }
    if (useTimer) { grid.appendChild(pauseBtn); paintPause().catch(() => {}); }
  }

  // Pose atomique : tableau de bord + to-do d'un seul coup (rien ne clignote, rien n'arrive après).
  const todoNode = todo ? await todo.build(dateKey) : null;
  root.replaceChildren(...box.childNodes);
  if (todoNode) todo.mount(todoNode);
}
