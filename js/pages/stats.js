// Page Statistiques
import { focusSummary, awayText } from '../features/focus.js';
import { todayKey, weekKey, weekDateKeys } from '../core/dates.js';
import { JOIN_DATE } from '../core/join.js';
import { statsFloor } from '../core/thresholds.js';
import { dayInfo, weekMode } from '../core/calendar.js';

import { State } from '../core/state.js';
import { sportOn } from '../features/prefs.js';
import { isSeanceActivity } from '../features/schedule.js';

import { formatDuration } from '../features/gpx.js';

import { RECORD_TYPES, activityVO2maxPoints, formatRecordValue, getRollingRecords, seanceRecordRows } from '../features/records.js';
import { getSportCatalog } from '../features/sports.js';

import { SUBJECTS, formatMinutes } from '../features/work.js';

import { el, escapeHtml } from '../ui/helpers.js';

import { COLORS, iconHtml, subjColor } from '../ui/icons.js';
import { subjectChartRows, workEntryMeta } from '../features/todo-subjects.js';
import { render } from '../ui/router.js';


// Début de la période affichée dans les stats : arrivée dans l'app (ou première saisie si plus ancienne), jamais avant le plancher des seuils (meta.thresholds).
// E5.2 : le plancher vient des données (core/thresholds.js › statsFloor, meta.thresholds ; défaut = 15 août 2026).
export function statsStartKey(logs) {
  const first = logs.filter(l => (l.totalMinutes || 0) > 0).map(l => l.date).sort()[0];
  const floor = statsFloor();
  let start = JOIN_DATE || floor;
  if (first && first < start) start = first;
  return start < floor ? floor : start;
}
const tn = (c) => window.DUPalette ? window.DUPalette.tint(c) : c;
const longDate = (k) => new Date(k + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
// Semaine « de cours » : lundi → vendredi sans vacances ni jour férié, hors révisions / concours / allégé.
function isCourseWeek(wk) {
  const days = weekDateKeys(wk).slice(0, 5);
  if (weekMode(days[0]) !== 'normal') return false;
  return days.every(k => { const i = dayInfo(k); return !i.vacation && !i.holiday; });
}

export function renderStats(root) {
  const page = el('div', { class: 'page' });
  page.appendChild(el('div', { class: 'page-title' }, [el('h1', {}, 'Stats')]));

  // E7 L6 (R22) : deux onglets « Travail » et « Sport » (Sport seulement si le sport est activé) ; seul l'onglet choisi est construit.
  const tabOn = sportOn();
  const tab = tabOn && State._statsTab === 'sport' ? 'sport' : 'work';
  if (tabOn) {
    const bar = el('div', { class: 'flex gap-2 mb-3', role: 'tablist' });
    for (const [id, label] of [['work', 'Travail'], ['sport', 'Sport']]) {
      bar.appendChild(el('button', { type: 'button', role: 'tab', class: 'btn sp-tab', 'aria-selected': String(id === tab), onclick: () => { State._statsTab = id; render(); } }, label));
    }
    page.appendChild(bar);
  }
  const workPart = el('div'), sportPart = el('div');
  const shown = State.activities.filter(a => !State._hiddenSports?.has(a.sport || 'course'));   // D194 : sports retirés masqués
  const acts = shown.filter(a => !isSeanceActivity(a));   // E4.4 : « sorties », km, D+, durée et records = sorties (course, rando) ; les séances d'autres sports sont comptées à part
  const seances = shown.filter(isSeanceActivity);
  const logs = State.workLogs;

  // Travail
  const totalWorkMin = logs.reduce((s, l) => s + (l.totalMinutes || 0), 0);
  const bestDayMin = logs.reduce((m, l) => Math.max(m, l.totalMinutes || 0), 0);
  const workDays = logs.filter(l => (l.totalMinutes || 0) > 0).length;
  const workByWeek = {};
  for (const l of logs) {
    const wk = weekKey(new Date(l.date));
    workByWeek[wk] = (workByWeek[wk] || 0) + (l.totalMinutes || 0);
  }
  const bestWeekMin = Math.max(0, ...Object.values(workByWeek));
  const bestCourseWeekMin = Math.max(0, ...Object.entries(workByWeek).filter(([wk]) => isCourseWeek(wk)).map(([, v]) => v));
  const weekValues = Object.values(workByWeek);
  const avgWeekMin = weekValues.length > 0
    ? weekValues.reduce((s, v) => s + v, 0) / weekValues.length
    : 0;
  // Progression : moyenne des 4 dernières semaines vs les 4 précédentes
  const sortedWeeks = Object.entries(workByWeek).sort((a, b) => a[0].localeCompare(b[0]));
  const recent4 = sortedWeeks.slice(-4).map(e => e[1]);
  const prev4 = sortedWeeks.slice(-8, -4).map(e => e[1]);
  const recent4Avg = recent4.length > 0 ? recent4.reduce((s, v) => s + v, 0) / recent4.length : 0;
  const prev4Avg = prev4.length > 0 ? prev4.reduce((s, v) => s + v, 0) / prev4.length : 0;
  const trendPct = prev4Avg > 0 ? Math.round((recent4Avg - prev4Avg) / prev4Avg * 100) : 0;

  workPart.appendChild(el('h3', { class: 'section-h work', html: iconHtml('books') + ' Travail' }));
  workPart.appendChild(el('div', { class: 'card mb-3', html: `
    <div class="totals">
      <div><div class="t-val grad-text">${(totalWorkMin/60).toFixed(1).replace(".", ",")}</div><div class="t-lbl">heures cumulées</div></div>
      <div><div class="t-val grad-text">${(avgWeekMin/60).toFixed(1).replace(".", ",")}</div><div class="t-lbl">moy. / semaine (h)</div></div>
      <div><div class="t-val grad-text">${(totalWorkMin/60/Math.max(1,workDays)).toFixed(1).replace(".", ",")}</div><div class="t-lbl">moy. / jour actif (h)</div></div>
      <div><div class="t-val grad-text" style="color: ${trendPct >= 0 ? 'var(--accent)' : 'var(--danger)'}">${trendPct >= 0 ? '+' : ''}${trendPct}%</div><div class="t-lbl">tendance 4 sem.</div></div>
    </div>
  `}));

  // Heatmap calendaire — régularité par mois, historique complet (glissable)
  workPart.appendChild(el('div', { class: 'chart-card mb-3' }, [
    el('div', { class: 'chart-title', html: iconHtml('calendar') + ' Régularité · par mois' }),
    el('div', { class: 'work-heatmap', id: 'work-heatmap' })
  ]));

  // Graph: répartition matières (30 derniers jours)
  workPart.appendChild(el('div', { class: 'chart-card mb-3' }, [
    el('div', { class: 'chart-title', html: iconHtml('target') + ' Répartition des matières · depuis le ' + longDate(statsStartKey(logs)) }),
    el('div', { class: 'chart-wrap chart-wrap-donut' }, [el('canvas', { id: 'chart-work-subjects' })])
  ]));

  workPart.appendChild(el('h3', { class: 'sub-h mb-2', html: iconHtml('trophy') + ' Records de travail' }));
  workPart.appendChild(el('div', { class: 'card mb-5', html: `
    <div class="rec-row"><div class="rec-left"><span class="rec-icon">${iconHtml('calendar')}</span><span class="rec-label">Plus grosse journée</span></div><div class="rec-value">${bestDayMin > 0 ? formatMinutes(bestDayMin) : '—'}</div></div>
    <div class="rec-row"><div class="rec-left"><span class="rec-icon">${iconHtml('calendar')}</span><span class="rec-label">Plus grosse semaine (toutes)</span></div><div class="rec-value">${bestWeekMin > 0 ? (bestWeekMin/60).toFixed(1) + 'h' : '—'}</div></div>
    <div class="rec-row"><div class="rec-left"><span class="rec-icon">${iconHtml('books')}</span><span class="rec-label">Plus grosse semaine de cours</span></div><div class="rec-value">${bestCourseWeekMin > 0 ? (bestCourseWeekMin/60).toFixed(1) + 'h' : '—'}</div></div>
  `}));

  if (sportOn()) {   // sans sport : ni statistiques ni records sportifs
  // Sport — refonte complète : focus sur les métriques runner
  const totalKm = acts.reduce((s, a) => s + (a.distanceKm || 0), 0);
  const totalDplus = acts.reduce((s, a) => s + (a.elevGain || 0), 0);
  const totalDur = shown.reduce((s, a) => s + (a.duration || 0), 0);   // E7 L6 : temps de TOUTES les séances (course ou autre sport)
  const runs = acts.length > 0;   // E7 L6 (R21) : km, D+, sorties et records de course seulement pour qui a couru / marché

  const focusBox = el('div'); workPart.appendChild(focusBox);   // Mode Focus : bilan des sessions (rien si aucune)
  focusSummary().then(f => { if (!f.sessions) return; focusBox.appendChild(el('h3', { class: 'sub-h mb-2', html: iconHtml('target') + ' Mode Focus' })); focusBox.appendChild(el('div', { class: 'card mb-5', html: `<div class="dim text-xs">${f.sessions} session${f.sessions > 1 ? 's' : ''} · ${f.clean} sans sortie de l’app · ${f.leaves} sortie${f.leaves > 1 ? 's' : ''} · ${awayText(f.awaySeconds)} hors de l’app</div>` })); }).catch(() => {});
  sportPart.appendChild(el('h3', { class: 'section-h sport', html: iconHtml('run') + ' Sport' }));
  sportPart.appendChild(el('div', { class: 'card mb-3', html: `
    <div class="totals">
      ${runs ? `<div><div class="t-val grad-text">${totalKm.toFixed(1).replace(".", ",")}</div><div class="t-lbl">km cumulés</div></div>
      <div><div class="t-val grad-text">${Math.round(totalDplus)}</div><div class="t-lbl">m de D+</div></div>` : ''}
      <div><div class="t-val grad-text">${totalDur > 0 ? formatDuration(totalDur) : '0 h'}</div><div class="t-lbl">temps en sport</div></div>
      ${runs ? `<div><div class="t-val grad-text">${acts.length}</div><div class="t-lbl">sorties</div></div>` : ''}
      ${seances.length ? `<div><div class="t-val grad-text">${seances.length}</div><div class="t-lbl">séances</div></div>` : ''}
    </div>
  `}));

  if (runs) {   // E7 L6 (R21) : records de course seulement pour qui court
  // ── Records absolus / 30j / 90j ────────────────────────────────────────
  const r30 = getRollingRecords(acts, 30);
  const r90 = getRollingRecords(acts, 90);
  const rAll = getRollingRecords(acts, 99999);
  const fmtT = (s) => {
    if (!s) return '—';
    const m = Math.floor(s / 60), sec = Math.round(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };
  sportPart.appendChild(el('h3', { class: 'sub-h mt-4 mb-2', html: iconHtml('trophy') + ' Records glissants' }));
  sportPart.appendChild(el('div', { class: 'card mb-3', html: `
    <div class="rolling-table">
      <div class="rolling-header"><div></div><div>Absolu</div><div>90 j</div><div>30 j</div></div>
      <div class="rolling-row"><div class="rolling-dist">1 km</div><div class="mono">${fmtT(rAll.best1k)}</div><div class="mono">${fmtT(r90.best1k)}</div><div class="mono">${fmtT(r30.best1k)}</div></div>
      <div class="rolling-row"><div class="rolling-dist">5 km</div><div class="mono">${fmtT(rAll.best5k)}</div><div class="mono">${fmtT(r90.best5k)}</div><div class="mono">${fmtT(r30.best5k)}</div></div>
      <div class="rolling-row"><div class="rolling-dist">10 km</div><div class="mono">${fmtT(rAll.best10k)}</div><div class="mono">${fmtT(r90.best10k)}</div><div class="mono">${fmtT(r30.best10k)}</div></div>
      <div class="rolling-row"><div class="rolling-dist">Semi</div><div class="mono">${fmtT(rAll.bestSemi)}</div><div class="mono">${fmtT(r90.bestSemi)}</div><div class="mono">${fmtT(r30.bestSemi)}</div></div>
    </div>
  `}));

  // ── Records personnels (existant, fin de page) ─────────────────────────
  sportPart.appendChild(el('h3', { class: 'sub-h mt-4 mb-2', html: iconHtml('trophy') + ' Records sportifs' }));
  let recsHtml = '';
  for (const t of RECORD_TYPES) {
    const r = State.records[t.id];
    recsHtml += `
      <div class="rec-row">
        <div class="rec-left"><span class="rec-icon">${iconHtml(t.icon)}</span><span class="rec-label">${t.label}</span></div>
        <div class="rec-value">${r ? formatRecordValue(t, r.value) : '—'}</div>
      </div>
    `;
  }
  sportPart.appendChild(el('div', { class: 'card mb-3', html: recsHtml }));

  }
  // E4.5 / D50 : records par sport (séances d'un autre sport), mêmes lignes et mêmes classes que « Records sportifs » ; absent tant qu'aucune séance n'a de record.
  const sportRecs = el('div', { class: 'sport-recs' });
  sportPart.appendChild(sportRecs);
  const sportStats = el('div', { class: 'sport-stats' });
  sportPart.appendChild(sportStats);
  getSportCatalog().then(cat => {   // E7 L6 (R22) : récapitulatif par sport (séances d'un autre sport : nombre et temps)
    const by = {};
    for (const a of seances) { const k = a.sport || 'course'; (by[k] = by[k] || { n: 0, d: 0 }).n++; by[k].d += a.duration || 0; }
    const rows = Object.entries(by).sort((x, y) => y[1].n - x[1].n);
    if (rows.length) sportStats.innerHTML = `<h3 class="sub-h mt-4 mb-2">${iconHtml('run')} Par sport</h3><div class="card mb-3">${rows.map(([id, v]) => `<div class="rec-row"><div class="rec-left"><span class="rec-label">${escapeHtml(cat.get(id)?.label?.fr || id)}</span></div><div class="rec-value">${v.n} séance${v.n > 1 ? 's' : ''}${v.d > 0 ? ' · ' + formatDuration(v.d) : ''}</div></div>`).join('')}</div>`;
  }).catch(err => console.error('Stats par sport', err));
  getSportCatalog().then(cat => {
    const groups = seanceRecordRows(State.records, cat).filter(g => !State._hiddenSports?.has(g.sport));
    if (!groups.length) return;
    sportRecs.innerHTML = `<h3 class="sub-h mt-4 mb-2">${iconHtml('trophy')} Records par sport</h3>` + groups.map(g => `
      <div class="card mb-3">
        <div class="dim text-xs mb-1" style="font-weight:600; text-transform:uppercase; letter-spacing:.04em;">${escapeHtml(g.label)}</div>
        ${g.rows.map(r => `<div class="rec-row">
          <div class="rec-left"><span class="rec-icon">${iconHtml(r.metric === 'duree' ? 'stopwatch' : r.metric === 'denivele' ? 'mountain' : r.metric === 'distance' ? 'sunrise' : 'trophy')}</span><span class="rec-label">${escapeHtml(r.label)}</span></div>
          <div class="rec-value">${escapeHtml(r.text)}</div>
        </div>`).join('')}
      </div>`).join('');
  }).catch(err => console.error('Records par sport', err));
  }

  page.appendChild(tab === 'sport' ? sportPart : workPart);
  root.appendChild(page);

  // Graphes tracés tout de suite (le contenu est déjà dans la page) : rien ne saute après l'affichage.
  renderStatsCharts(logs, acts);
}

// Helpers de styling Chart.js cohérents avec la palette Orion.
const isLight = () => document.documentElement.dataset.theme === 'light';
export const CHART_COLORS = {
  get text() { return isLight() ? '#5E5242' : '#B8B2A7'; },
  get textMute() { return isLight() ? '#6B6150' : '#9A9388'; },
  get grid() { return isLight() ? 'rgba(90, 70, 40, 0.14)' : 'rgba(187, 166, 119, 0.12)'; },
  get gold() { return tn(isLight() ? '#8E5128' : '#E3B089'); },
  get goldFade() { const h = tn(isLight() ? '#8E5128' : '#E6C36A'); return `rgba(${parseInt(h.substr(1, 2), 16)},${parseInt(h.substr(3, 2), 16)},${parseInt(h.substr(5, 2), 16)},${isLight() ? 0.16 : 0.18})`; },
  get warm() { return tn('#D08A4E'); },
  get cool() { return tn('#C8814A'); },
  get violet() { return tn('#b0705a'); },
  get pink() { return tn('#B5703B'); },
  get bg() { return isLight() ? '#FBF8F2' : '#1E1E1E'; }
};

export function chartCommonOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: CHART_COLORS.text, font: { family: 'system-ui, -apple-system, sans-serif', size: 11 } } },
      tooltip: {
        backgroundColor: 'rgba(20,20,19,0.95)',
        titleColor: CHART_COLORS.gold,
        bodyColor: '#f0eee6',
        borderColor: (() => { const c = tn('#E6C36A'); return `rgba(${[1, 3, 5].map(i => parseInt(c.substr(i, 2), 16)).join(',')},0.2)`; })(),
        borderWidth: 1,
        padding: 10,
        displayColors: true,
        cornerRadius: 8
      }
    },
    scales: {
      x: {
        ticks: { color: CHART_COLORS.textMute, font: { size: 10 } },
        grid: { color: CHART_COLORS.grid, drawBorder: false }
      },
      y: {
        ticks: { color: CHART_COLORS.textMute, font: { size: 10 } },
        grid: { color: CHART_COLORS.grid, drawBorder: false },
        beginAtZero: true
      }
    }
  };
}

export function renderStatsCharts(logs, acts) {
  // Détruit les anciennes instances pour permettre un re-render propre.
  for (const inst of Object.values(State.charts || {})) {
    try { inst?.destroy(); } catch {}
  }
  State.charts = {};
  if (window.Chart) Chart.defaults.animation = false;   // pas de tracé animé : les graphes apparaissent déjà formés

  // Travail : heatmap calendaire + donut matières
  renderWorkHeatmap(logs);
  if (!window.Chart) {   // bibliothèque de graphes non chargée (premier lancement hors ligne) : message au lieu d'un cadre vide
    document.querySelectorAll('.chart-wrap').forEach(w => { w.innerHTML = '<div class="chart-empty">Graphique indisponible hors connexion.<br>Il s’affichera dès que l’app aura pu le charger.</div>'; });
    return;
  }
  renderSubjectsDonut(logs);

  // Sport : courbe VO2max
  if (sportOn()) renderVO2maxChart(acts);
}

// Courbe d'évolution du VO2max (extraite de chaque sortie chronométrée).
export function renderVO2maxChart(acts) {
  const ctx = document.getElementById('chart-vo2');
  if (!ctx) return;
  const points = activityVO2maxPoints(acts);
  if (points.length < 2) return;
  const labels = points.map(p => new Date(p.date).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }));
  const data = points.map(p => p.vo2);
  const ctxC = ctx.getContext('2d');
  const grad = ctxC.createLinearGradient(0, 0, 0, 160);
  { const c = tn('#C8814A'); const rgb = [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16)).join(','); grad.addColorStop(0, `rgba(${rgb}, 0.4)`); grad.addColorStop(1, `rgba(${rgb}, 0)`); }
  State.charts.vo2 = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'VO₂max',
        data,
        borderColor: CHART_COLORS.violet,
        backgroundColor: grad,
        borderWidth: 2.5,
        tension: 0.35,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: tn('#E3B089'),
        pointBorderColor: CHART_COLORS.bg,
        pointBorderWidth: 1.5,
        fill: true
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...chartCommonOptions().plugins.tooltip,
          callbacks: {
            labelColor: (c) => { const col = c.dataset.backgroundColor[c.dataIndex]; return { borderColor: col, backgroundColor: col, borderWidth: 0, borderRadius: 3 }; },
            label: (c) => `${c.parsed.y} ml/kg/min`,
            title: (items) => points[items[0].dataIndex].name || items[0].label
          }
        }
      },
      scales: {
        x: { ticks: { color: CHART_COLORS.textMute, font: { size: 10 }, maxRotation: 0 }, grid: { display: false } },
        y: { ticks: { color: CHART_COLORS.textMute, font: { size: 10 } }, grid: { color: CHART_COLORS.grid, drawBorder: false } }
      }
    }
  });
}

// Heatmap en blocs par mois, glissable, depuis l'arrivée dans l'app (jamais avant le plancher des seuils) : rien avant cette date.
// Grosses cases pour le doigt ; une ligne « total » par semaine ; le détail (jour / semaine / mois, avec les matières)
// s'affiche dans un panneau fixe SOUS la grille, qui ne cache jamais les cases.
export function renderWorkHeatmap(logs) {
  const root = document.getElementById('work-heatmap');
  if (!root) return;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayK = todayKey(today);
  const startK = statsStartKey(logs);
  const startDate = new Date(startK + 'T00:00:00');
  const mondayOf = (d) => { const m = new Date(d); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() + ((m.getDay() === 0 ? -6 : 1) - m.getDay())); return m; };
  const byDate = new Map(logs.map(l => [l.date, l]));
  const bucket = (h) => (h <= 0 ? 0 : h < 2 ? 1 : h < 4 ? 2 : h < 6 ? 3 : 4);
  const ymId = (d) => d.getFullYear() * 12 + d.getMonth();
  const startMonday = mondayOf(startDate);
  const nWeeks = Math.round((mondayOf(today) - startMonday) / (7 * 86400000)) + 1;

  // Semaines ENTIÈRES (lundi → dimanche), rangées sous le mois de leur jeudi. Les jours d'un mois voisin dans une semaine
  // de bord sont affichés pâles (`other`) mais comptés dans le total de la semaine ; le total du mois, lui, ne compte que ses vrais jours.
  const blocks = [];
  const monthKeys = {};
  for (let w = 0; w < nWeeks; w++) {
    const days = [];
    let weekMin = 0;
    for (let d = 0; d < 7; d++) {
      const date = new Date(startMonday); date.setDate(date.getDate() + w * 7 + d);
      const k = todayKey(date);
      const mins = byDate.get(k)?.totalMinutes || 0;
      const hidden = k < startK || k > todayK;
      if (!hidden) { weekMin += mins; (monthKeys[ymId(date)] ||= []).push(k); }
      days.push({ k, date, mins, level: bucket(mins / 60), hidden });
    }
    const thu = days[3].date, id = ymId(thu);
    days.forEach(c => { c.other = ymId(c.date) !== id; });
    let blk = blocks[blocks.length - 1];
    if (!blk || blk.id !== id) { blk = { id, date: thu, cols: [] }; blocks.push(blk); }
    blk.cols.push({ days, weekMin });
  }

  // Cumuls (minutes totales + par matière) sur une liste de dates.
  const sumKeys = (keys) => {
    const by = {}; let total = 0;
    for (const k of keys) {
      const l = byDate.get(k); if (!l) continue;
      total += l.totalMinutes || 0;
      for (const [sj, m] of Object.entries(l.bySubject || {})) by[sj] = (by[sj] || 0) + m;
    }
    return { total, by };
  };
  const validKeys = (days) => days.filter(d => !d.hidden).map(d => d.k);
  const fmtDay = (k) => new Date(k + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const monthName = (blk) => cap(blk.date.toLocaleDateString('fr-FR', { month: 'long' })) + (blk.date.getFullYear() !== today.getFullYear() ? ' ' + blk.date.getFullYear() : '');

  let html = '<div class="hm2"><div class="hm2-days"><div class="hm2-month-spacer"></div>';
  ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach(l => { html += `<div class="hm2-daylabel">${l}</div>`; });
  html += '<div class="hm2-daylabel hm2-sigma" title="Total de la semaine">Σ</div></div>';
  html += '<div class="hm2-scroll" id="hm2-scroll"><div class="hm2-track">';
  const detailOf = {};   // id → { title, sum }
  blocks.forEach((blk, bi) => {
    const mKeys = monthKeys[blk.id] || [];
    const mSum = sumKeys(mKeys);
    detailOf[`m${bi}`] = { title: monthName(blk), sub: 'Total du mois', sum: mSum };
    html += `<div class="hm2-block"><button type="button" class="hm2-month" data-d="m${bi}" aria-label="Total de ${monthName(blk)}">${monthName(blk)}<b>${mSum.total > 0 ? Math.round(mSum.total / 60) + ' h' : '–'}</b></button><div class="hm2-cols">`;
    blk.cols.forEach((col, ci) => {
      html += '<div class="hm2-col">';
      col.days.forEach(c => {
        if (c.hidden) { html += '<div class="heatmap-cell hm2-off"></div>'; return; }
        detailOf[c.k] = { title: cap(fmtDay(c.k)), sub: '', sum: sumKeys([c.k]) };
        html += `<button type="button" class="heatmap-cell lvl-${c.level}${c.other ? ' hm2-other' : ''}" data-d="${c.k}" aria-label="${fmtDay(c.k)} : ${(c.mins / 60).toFixed(1).replace(".", ",")} h"></button>`;
      });
      const id = `w${bi}-${ci}`;
      const first = col.days.find(d => !d.hidden), last = [...col.days].reverse().find(d => !d.hidden);
      detailOf[id] = { title: first ? `Semaine du ${longDate(first.k)} au ${longDate(last.k)}` : 'Semaine', sub: 'Total de la semaine entière', sum: sumKeys(validKeys(col.days)) };
      html += `<button type="button" class="hm2-total" data-d="${id}" aria-label="Total de la semaine">${col.weekMin > 0 ? Math.round(col.weekMin / 60) + 'h' : '–'}</button>`;
      html += '</div>';
    });
    html += '</div></div>';
  });
  html += '</div></div></div>';
  html += '<div class="hm2-detail" id="hm2-detail"><div class="hm2-hint-d">Touche un <b>mois</b> pour son total, un <b>Σ</b> pour le total d’une semaine, ou un jour.</div></div>';
  html += `<div class="heatmap-legend">
    <span class="hm2-hint">${nWeeks > 6 ? '← glisse pour remonter' : ''}</span>
    <span>moins</span>
    <div class="heatmap-cell lvl-0"></div><div class="heatmap-cell lvl-1"></div><div class="heatmap-cell lvl-2"></div><div class="heatmap-cell lvl-3"></div><div class="heatmap-cell lvl-4"></div>
    <span>plus</span>
  </div>`;
  root.innerHTML = html;
  const sc = root.querySelector('#hm2-scroll');
  if (sc) sc.scrollLeft = sc.scrollWidth;   // on arrive sur le mois en cours

  const panel = root.querySelector('#hm2-detail');
  const show = (id) => {
    const d = detailOf[id]; if (!d) return;
    const rows = Object.entries(d.sum.by).filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]).map(([k, m]) => {
      const meta = workEntryMeta(k, SUBJECTS);   // E6.4b-3c : libellé de l'époque pour une formation choisie ; MP* : SUBJECTS[k] ou la clé
      return `<div class="popover-subject"><span>${iconHtml(meta?.icon || 'book')} ${meta?.label || k}</span><span class="mono">${formatMinutes(m)}</span></div>`;
    }).join('');
    panel.innerHTML = `<div class="hm2-d-head"><div><div class="popover-head">${d.title}</div>${d.sub ? `<div class="hm2-d-sub">${d.sub}</div>` : ''}</div>
      <div class="popover-total">${d.sum.total > 0 ? formatMinutes(d.sum.total) : 'Aucun travail'}</div></div>${rows ? `<div class="popover-subjects">${rows}</div>` : ''}`;
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-d]'); if (!t || !root.contains(t)) return;
    root.querySelectorAll('.hm2-sel').forEach(n => n.classList.remove('hm2-sel'));
    t.classList.add('hm2-sel');
    show(t.dataset.d);
  });
}

export function renderSubjectsDonut(logs) {
  const ctx = document.getElementById('chart-work-subjects');
  if (!ctx) return;
  const today = new Date(); today.setHours(0,0,0,0);
  const cutoffK = statsStartKey(logs);   // depuis l'arrivée dans l'app (jamais avant le plancher des seuils)
  const totals = {};
  for (const l of logs) {
    if (l.date < cutoffK) continue;
    for (const [subj, mins] of Object.entries(l.bySubject || {})) {
      totals[subj] = (totals[subj] || 0) + mins;
    }
  }
  const entries = Object.entries(totals).filter(([_, m]) => m > 0);
  if (entries.length === 0) {
    ctx.parentElement.innerHTML = '<div class="chart-empty">Pas encore de données</div>';
    return;
  }
  const palette = {
    maths: subjColor('maths'),
    physique: subjColor('physique'),
    si: subjColor('si'),
    langues: subjColor('langues'),
    francais: subjColor('francais'),
    autre: '#7d7664'
  };
  const rows = subjectChartRows(totals, SUBJECTS, palette, [COLORS.target, COLORS.lotus, COLORS.pickaxe, COLORS.building]);   // E6.4b-3c
  const totalH = entries.reduce((s, [_, m]) => s + m, 0) / 60;
  State.charts.subjects = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: rows.map(r => r.label),
      datasets: [{
        data: entries.map(([_, m]) => Math.round(m / 60 * 10) / 10),
        backgroundColor: rows.map(r => r.color),
        hoverBackgroundColor: rows.map(r => r.color),   // la couleur ne s'éclaircit plus au toucher
        borderColor: CHART_COLORS.bg,
        borderWidth: 3,
        hoverOffset: 10,
        hoverBorderColor: CHART_COLORS.bg
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: {
        legend: { position: 'right', labels: { color: CHART_COLORS.text, font: { size: 11 }, boxWidth: 10, padding: 10, usePointStyle: true, pointStyle: 'circle' } },
        tooltip: {
          ...chartCommonOptions().plugins.tooltip,
          callbacks: {
            labelColor: (c) => { const col = c.dataset.backgroundColor[c.dataIndex]; return { borderColor: col, backgroundColor: col, borderWidth: 0, borderRadius: 3 }; },
            label: (c) => {
              const pct = totalH > 0 ? Math.round(c.parsed / totalH * 100) : 0;
              return `${c.label} · ${c.parsed} h (${pct}%)`;
            }
          }
        }
      }
    }
  });
}
