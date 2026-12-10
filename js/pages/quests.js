// Page Quêtes
import { MODE_LABELS, addDays, isRestDay, mondayOf, weekMode } from '../core/calendar.js';
import { L } from '../features/labels.js';
import { weekIndexOf } from '../core/timetable.js';
import { dayBar } from '../ui/day-bar.js';
import { dayKeyFromDate, formatDate, prevWeekKey, todayKey, weekKey, weekStartDate } from '../core/dates.js';
import { dbAll, dbGet } from '../core/db.js';
import { ghostBefore } from '../core/thresholds.js';

import { State } from '../core/state.js';
import { bedLabelFor, sportOn, gamifyOn } from '../features/prefs.js';

import { PENALTIES_START, arePenaltiesActive, cancelExcuse, excuseQuestWeek, getMalusExcuses, saveMalusExcuses, setSubjectMinutesSmart } from '../features/penalties.js';
import { recomputeAutoQuests } from '../features/quests.js';
import { DAYS, SPORT_TYPES, isSeanceActivity } from '../features/schedule.js';

import { loadAll } from '../features/seed.js';

import { getSleepLog, toggleSleepNight } from '../features/weekly-goals.js';

import { workEntryKeys, workEntryMeta } from '../features/todo-subjects.js';
import { SUBJECTS, computeWorkXp, formatHours, formatMinutes, parseTimeInput } from '../features/work.js';

import { el, escapeHtml, showToast, onAction } from '../ui/helpers.js';

import { iconHtml } from '../ui/icons.js';
import { render } from '../ui/router.js';

import { renderDayTodo } from '../ui/todo-widgets.js';

import { dailyGoalHours } from '../features/work-goals.js';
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

async function chooseExcuse(q, wk, cur) {
  if (!cur) {
    const c = (await dbAll('completions')).find(x => x.questId === q.id && x.weekKey === wk);
    if ((c?.actualValue || 0) > 0) { showToast({ type: 'xp', title: 'Rien à justifier', text: 'Tu as déjà fait une sortie cette semaine.' }, 3500); return; }
  }
  const reason = await pickOption({ title: 'Pourquoi pas de séance cette semaine ?', options: MOTIFS.map(([value, label]) => ({ value, label })), value: cur ? motifValue(cur.reason) : undefined });
  if (!reason) return;
  if (cur) {
    if (reason === motifValue(cur.reason)) return;
    const ex = await getMalusExcuses(); const k = `${wk}|${q.id}`;
    if (ex[k]) { ex[k] = { ...ex[k], reason }; await saveMalusExcuses(ex); }   // changer le motif : étiquette seule, ni XP ni malus touchés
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
    const excuses = await getMalusExcuses();
    const cur = excuses[`${wk}|${q.id}`];
    const row = el('div', { class: 'hq-excuse-row' });
    row.innerHTML = cur ? `<span class="hq-excused">${iconHtml('tick')} Semaine justifiée : ${motifLabel(cur.reason)}</span>` : '<span class="dim text-xs">Pas de séance cette semaine ?</span>';
    const eb = el('button', { class: 'btn ghost sm', type: 'button' }, cur ? 'Changer le motif' : 'Indiquer un motif');
    eb.addEventListener('click', () => chooseExcuse(q, wk, cur));
    row.appendChild(eb);
    if (cur) {
      const cb = el('button', { class: 'btn ghost sm', type: 'button' }, 'Annuler');
      cb.addEventListener('click', async () => {
        if (!await askConfirm({ title: 'Annuler la justification ?', text: 'La semaine comptera de nouveau dans la note Sport.', confirmLabel: 'Oui, annuler', cancelLabel: 'Garder' })) return;
        await cancelExcuse(q.id, wk);
        await loadAll(); render();
        showToast({ type: 'xp', title: L.excusedCancelled, text: 'La semaine compte de nouveau dans la note.' });
      });
      row.appendChild(cb);
    }
    const ob = el('button', { class: 'btn ghost sm', type: 'button' }, 'Autre semaine…');
    ob.addEventListener('click', () => showRunsExcuseModal(q));
    row.appendChild(ob);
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
    for (const key of keys) {
      const meta = workEntryMeta(key, SUBJECTS);
      const minutes = workLog?.bySubject?.[key] || 0;
      const sub = el('div', { class: 'sub' });
      sub.innerHTML = `<label class="sub-label">${iconHtml(meta.icon)} ${meta.label}</label>`;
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
  }

  // Pose atomique : tableau de bord + to-do d'un seul coup (rien ne clignote, rien n'arrive après).
  const todoNode = todo ? await todo.build(dateKey) : null;
  root.replaceChildren(...box.childNodes);
  if (todoNode) todo.mount(todoNode);
}

// Modal : choisir une semaine, un motif (Malade / Autre) et une note facultative.
export async function showRunsExcuseModal(q) {
  const startWk = weekKey(new Date(PENALTIES_START + 'T00:00:00'));
  const weeks = [];
  let wk = weekKey();
  while (wk >= startWk && weeks.length < 10) { weeks.push(wk); wk = prevWeekKey(wk); }
  if (!weeks.length) { showToast({ type: 'err', title: 'Aucune semaine', text: 'Les semaines justifiées démarrent le ' + formatDate(PENALTIES_START) }); return; }

  const excuses = await getMalusExcuses();
  const completions = await dbAll('completions');
  for (let i = weeks.length - 1; i >= 0; i--) {
    const c = completions.find(x => x.questId === q.id && x.weekKey === weeks[i]);
    if ((c?.actualValue || 0) > 0 && !excuses[`${weeks[i]}|${q.id}`]) weeks.splice(i, 1);
  }
  if (!weeks.length) { showToast({ type: 'xp', title: 'Rien à justifier', text: 'Tu as fait au moins une sortie chaque semaine.' }, 3500); return; }
  const logs = (await dbGet('meta', 'malusLog'))?.value || {};
  const label = (w) => {
    const d = weekStartDate(w);
    const base = 'Sem. du ' + d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    const ex = excuses[`${w}|${q.id}`];
    return base + (w === weekKey() ? ' (en cours)' : '') + (ex ? ' · justifié' : '');
  };

  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('stethoscope')}</span><span>Justifier une semaine sans sortie</span></div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px;">
      <label class="dim text-xs" style="display:block; margin-bottom:6px;">Semaine</label>
      <select class="input" id="ex-week" style="width:100%;">
        ${weeks.map(w => `<option value="${w}">${label(w)}</option>`).join('')}
      </select>
      <div id="ex-info" class="dim text-xs mt-2"></div>
      <label class="dim text-xs" style="display:block; margin:14px 0 6px;">Motif</label>
      <select class="input" id="ex-reason" style="width:100%;">
        ${MOTIFS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
      </select>
      <label class="dim text-xs" style="display:block; margin:14px 0 6px;">Précision (facultatif)</label>
      <input class="input" id="ex-note" type="text" placeholder="ex : grippe, voyage…" style="width:100%;" />
      <p class="dim text-xs mt-3">Cette semaine est ignorée dans la note Sport.</p>
    </div>
    <div class="gpx-preview-actions">
      <button class="btn ghost" id="ex-cancel-excuse">Annuler la semaine justifiée</button>
      <button class="btn primary" id="ex-save">Valider</button>
    </div>
  `;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  enhanceSelect(modal.querySelector('#ex-week'), { title: 'Semaine' }); enhanceSelect(modal.querySelector('#ex-reason'), { title: 'Motif' });
  const $ = (id) => modal.querySelector(id);
  const close = () => overlay.remove();
  $('.gpx-preview-close').addEventListener('click', close);

  const refresh = () => {
    const w = $('#ex-week').value;
    const ex = excuses[`${w}|${q.id}`];
    const entry = logs[w];
    const bits = [];
    if (ex) bits.push(`Déjà justifié (${motifLabel(ex.reason).toLowerCase()}${ex.note ? ' : ' + escapeHtml(ex.note) : ''})`);
    $('#ex-info').innerHTML = bits.join(' · ') || 'Cette semaine n’est pas justifiée.';
    $('#ex-cancel-excuse').style.display = ex ? '' : 'none';
    $('#ex-save').disabled = !!ex;
    if (ex) { $('#ex-reason').value = motifValue(ex.reason); $('#ex-note').value = ex.note || ''; }
  };
  $('#ex-week').addEventListener('change', refresh);
  refresh();

  onAction($('#ex-save'), async () => {
    const reason = $('#ex-reason').value;
    const note = $('#ex-note').value.trim();
    await excuseQuestWeek(q.id, $('#ex-week').value, reason, note);
    await loadAll();
    close();
    render();
    showToast({ type: 'xp', title: L.excusedWeek, text: 'Cette semaine est ignorée dans la note Sport.' });
  });
  onAction($('#ex-cancel-excuse'), async () => {
    await cancelExcuse(q.id, $('#ex-week').value);
    await loadAll();
    close();
    render();
    showToast({ type: 'xp', title: L.excusedCancelled, text: 'La semaine compte de nouveau dans la note.' });
  });
}
