// Onglet « To-do » : cycles (matières à éléments pondérés) et éléments récurrents (jours + fréquence).
// Tout s'enregistre à chaque modification ; les changements comptent à partir de la semaine suivante.
import { DAY_LABELS } from '../features/planning.js';
import { currentPeriod, dayOffDates, loadTasks, newTaskId, removeInstance, removeTask, rollPeriod, saveTask, syncPeriod, taskDates, taskSummary } from '../features/todo-period.js';
import { dbAll } from '../core/db.js';
import { loadCycle, purgeDisabledTodo, removeTodo, saveCycle } from '../features/todo.js';
import { todoWorkSubjects } from '../features/todo-subjects.js';
import { loadRecur, newRecurId, saveRecur, weekParity } from '../features/todo-recur.js';
import { todayKey } from '../core/dates.js';
import { addDays, mondayOf, parseKey } from '../core/calendar.js';
import { dayBar } from '../ui/day-bar.js';
import { addBtn, el } from '../ui/helpers.js';
import { iconHtml, subjClass, subjColor, subjectIconName } from '../ui/icons.js';
import { askConfirm } from '../ui/sheet.js';

const subjIcon = (id) => `<span class="${subjClass(id)}">${iconHtml(subjectIconName(id))}</span>`;
const DAY_SHORT = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const stepper = (value, onChange, { min = 1, max = 99, fmt = String } = {}) => el('div', { class: 'cy-step' }, [
  el('button', { type: 'button', 'aria-label': 'Moins', disabled: value <= min ? 'disabled' : null, onclick: () => onChange(Math.max(min, value - 1)) }, '−'),
  el('span', { class: 'cy-val' }, fmt(value)),
  el('button', { type: 'button', 'aria-label': 'Plus', disabled: value >= max ? 'disabled' : null, onclick: () => onChange(Math.min(max, value + 1)) }, '+')
]);
const toggle = (on, onChange, label, size = '') => el('button', { type: 'button', class: 'sw' + size + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => onChange(!on) }, [el('span', { class: 'sw-knob' })]);

export async function renderTodoSettings(root) {
  const cycle = JSON.parse(JSON.stringify(await loadCycle()));
  const recur = JSON.parse(JSON.stringify(await loadRecur()));
  const per = currentPeriod();   // révisions / vacances en cours ou à venir : onglet « Révisions »
  let tab = per ? 'rev' : 'cycles', selDay = per ? per.days[0] : null, revMonday = null, drawTok = 0;
  const open = new Set();
  const page = el('div', { class: 'page' });
  const body = el('div', { class: 'ts-body' });
  const segs = el('div', { class: 'ts-segs' });
  page.append(el('div', { class: 'page-title' }, [el('h1', {}, 'To-do')]), segs, body);
  root.appendChild(page);

  const keepScroll = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };
  const saveC = async () => { await saveCycle(cycle); await purgeDisabledTodo(); };   // un élément désactivé quitte Aujourd'hui et les jours suivants
  const saveR = () => saveRecur(recur);

  // ── Cycles ────────────────────────────────────────────────────────────────
  function cycleCard(sub, si) {
    const isOpen = open.has(sub.id);
    const card = el('div', { class: 'ts-card' + (sub.enabled === false ? ' off' : '') });
    const total = sub.items.reduce((s, i) => s + i.w, 0);
    card.appendChild(el('div', { class: 'ts-head', onclick: () => { isOpen ? open.delete(sub.id) : open.add(sub.id); draw(); } }, [
      el('span', { class: 'ts-ico', html: subjIcon(sub.id) }),
      el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, sub.label)]), el('small', {}, `${sub.items.filter(i => i.enabled !== false).length === sub.items.length ? sub.items.length : sub.items.filter(i => i.enabled !== false).length + '/' + sub.items.length} éléments · ${sub.budget} pts / sem.`)]),
      el('span', { onclick: (e) => e.stopPropagation() }, [toggle(sub.enabled !== false, async (v) => { sub.enabled = v; await saveC(); keepScroll(draw); }, 'Activer le cycle')]),
      el('span', { class: 'ts-chev' + (isOpen ? ' open' : ''), html: iconHtml('chevr') })
    ]));
    if (!isOpen) return card;
    const b = el('div', { class: 'ts-inner' });
    b.appendChild(el('div', { class: 'cy-line' }, [
      el('span', { class: 'cy-lab' }, 'Points par semaine'),
      stepper(sub.budget, async (v) => { sub.budget = v; await saveC(); keepScroll(draw); }, { min: 1, max: 60 })
    ]));
    const list = el('div', { class: 'cy-list' });
    sub.items.forEach((it, i) => {
      const input = el('input', { class: 'cy-name', value: it.name, 'aria-label': 'Nom' });
      input.addEventListener('change', async () => { it.name = input.value.trim() || it.name; await saveC(); });
      list.appendChild(el('div', { class: 'cy-row' + (it.enabled === false ? ' off' : '') }, [
        input,
        el('button', { class: 'td-del', 'aria-label': 'Retirer', onclick: async () => { sub.items.splice(i, 1); await saveC(); keepScroll(draw); }, html: iconHtml('close') }),
        el('div', { class: 'cy-ctl' }, [
          el('div', { class: 'cy-move' }, [
            el('button', { 'aria-label': 'Monter', disabled: i === 0 ? 'disabled' : null, onclick: async () => { [sub.items[i - 1], sub.items[i]] = [sub.items[i], sub.items[i - 1]]; await saveC(); keepScroll(draw); }, html: iconHtml('chevu') }),
            el('button', { 'aria-label': 'Descendre', disabled: i === sub.items.length - 1 ? 'disabled' : null, onclick: async () => { [sub.items[i + 1], sub.items[i]] = [sub.items[i], sub.items[i + 1]]; await saveC(); keepScroll(draw); }, html: iconHtml('chevd') })
          ]),
          stepper(it.w, async (v) => { it.w = v; await saveC(); keepScroll(draw); }, { min: 1, max: 20 }),
          el('span', { class: 'cy-on' }, [el('small', {}, it.enabled === false ? 'Désactivé' : 'Actif'), toggle(it.enabled !== false, async (v) => { it.enabled = v; await saveC(); keepScroll(draw); }, 'Activer l\u2019élément', ' sm')])
        ])
      ]));
    });
    b.appendChild(list);
    b.appendChild(addBtn('Ajouter un élément', async () => { sub.items.push({ name: 'Nouvel élément', w: 3, enabled: true }); await saveC(); keepScroll(draw); }));
    // Séances : les jours où les éléments du cycle tombent (un par jour, le dernier jour reçoit le reste).
    b.appendChild(el('div', { class: 'ts-sub' }, 'Jours des séances'));
    b.appendChild(el('div', { class: 'ts-days' }, DAY_SHORT.map((l, i) => el('button', {
      type: 'button', class: 'ts-day' + (sub.days.includes(i + 1) ? ' active' : ''), 'aria-label': DAY_LABELS[i],
      onclick: async () => { sub.days = sub.days.includes(i + 1) ? sub.days.filter(d => d !== i + 1) : [...sub.days, i + 1].sort((a, c) => a - c); await saveC(); keepScroll(draw); }
    }, l))));
    card.appendChild(b);
    return card;
  }

  function drawCycles() {
    cycle.subjects.forEach((sub, i) => body.appendChild(cycleCard(sub, i)));
  }

  // ── Récurrents ────────────────────────────────────────────────────────────
  function recurCard(r, ri) {
    const isOpen = open.has(r.id);
    const card = el('div', { class: 'ts-card' + (r.enabled ? '' : ' off') });
    const when = r.days.length ? r.days.map(d => DAY_SHORT[d - 1]).join(' ') : 'aucun jour';
    const rhythm = r.every === 2 && r.phase ? `semaine ${r.phase}` : r.every > 1 ? `toutes les ${r.every} sem.` : 'chaque semaine';
    card.appendChild(el('div', { class: 'ts-head', onclick: () => { isOpen ? open.delete(r.id) : open.add(r.id); draw(); } }, [
      el('span', { class: 'ts-ico', html: subjIcon(r.subj) }),
      el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, r.label)]), el('small', {}, `${when} · ${rhythm}`)]),
      el('span', { onclick: (e) => e.stopPropagation() }, [toggle(r.enabled, async (v) => { r.enabled = v; await saveR(); keepScroll(draw); }, 'Activer l\u2019élément')]),
      el('span', { class: 'ts-chev' + (isOpen ? ' open' : ''), html: iconHtml('chevr') })
    ]));
    if (!isOpen) return card;
    const b = el('div', { class: 'ts-inner' });
    const name = el('input', { class: 'input', value: r.label, 'aria-label': 'Nom' });
    name.addEventListener('change', async () => { r.label = name.value.trim() || r.label; await saveR(); keepScroll(draw); });
    b.appendChild(name);
    b.appendChild(el('div', { class: 'ts-sub' }, 'Jours'));
    b.appendChild(el('div', { class: 'ts-days' }, DAY_SHORT.map((l, i) => el('button', {
      type: 'button', class: 'ts-day' + (r.days.includes(i + 1) ? ' active' : ''), 'aria-label': DAY_LABELS[i],
      onclick: async () => { r.days = r.days.includes(i + 1) ? r.days.filter(d => d !== i + 1) : [...r.days, i + 1].sort((a, c) => a - c); await saveR(); keepScroll(draw); }
    }, l))));
    b.appendChild(el('div', { class: 'cy-line' }, [
      el('span', { class: 'cy-lab' }, 'Répéter'),
      stepper(r.every, async (v) => { r.every = v; r.anchor = mondayOf(todayKey()); r.phase = v === 2 ? (r.phase || weekParity(mondayOf(todayKey()))) : null; await saveR(); keepScroll(draw); }, { min: 1, max: 12, fmt: (v) => v === 1 ? 'chaque sem.' : `${v} sem.` })
    ]));
    if (r.every === 2) {   // une semaine sur deux : choix de la semaine A ou B (la semaine en cours est indiquée)
      b.appendChild(el('div', { class: 'ts-sub' }, `Quelle semaine ? (actuelle : ${weekParity(mondayOf(todayKey()))})`));
      b.appendChild(el('div', { class: 'td-pick' }, ['A', 'B'].map(ph => el('button', { type: 'button', class: 'pl-seg' + (r.phase === ph ? ' active' : ''), onclick: async () => { r.phase = ph; await saveR(); keepScroll(draw); } }, `Semaine ${ph}`))));
    }
    b.appendChild(el('div', { class: 'ts-sub' }, 'Matière'));
    b.appendChild(el('div', { class: 'td-pick' }, todoWorkSubjects().map(s => el('button', { type: 'button', class: 'pl-seg' + (r.subj === s.id ? ' active' : ''), onclick: async () => { r.subj = s.id; await saveR(); keepScroll(draw); } }, s.label))));
    b.appendChild(el('div', { class: 'cy-line' }, [
      el('span', { class: 'cy-lab' }, 'Reporter si non fait'),
      toggle(!r.noCarry, async (v) => { r.noCarry = !v; await saveR(); keepScroll(draw); }, 'Reporter')
    ]));
    b.appendChild(el('button', { class: 'ts-danger', onclick: async () => { if (!(await askConfirm({ title: `Supprimer « ${r.label} » ?`, confirmLabel: 'Supprimer', danger: true }))) return; recur.items.splice(ri, 1); await saveR(); keepScroll(draw); } }, 'Supprimer cet élément'));
    card.appendChild(b);
    return card;
  }

  function drawRecur() {   // même boîte que les cycles : en-tête de matière (icône, titre, nombre d'éléments) puis contenu
    for (const sj of todoWorkSubjects()) {
      const mine = recur.items.map((r, i) => [r, i]).filter(([r]) => r.subj === sj.id);
      const key = 'rs:' + sj.id, isOpen = open.has(key);
      const card = el('div', { class: 'ts-card' + (mine.length && mine.every(([r]) => !r.enabled) ? ' off' : '') });
      card.appendChild(el('div', { class: 'ts-head', onclick: () => { isOpen ? open.delete(key) : open.add(key); draw(); } }, [
        el('span', { class: 'ts-ico', html: subjIcon(sj.id) }),
        el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, sj.label)]), el('small', {}, mine.length ? `${mine.length} élément${mine.length > 1 ? 's' : ''} · ${mine.filter(([r]) => r.enabled).length} actif${mine.filter(([r]) => r.enabled).length > 1 ? 's' : ''}` : 'Aucun élément')]),
        el('span', { class: 'ts-chev' + (isOpen ? ' open' : ''), html: iconHtml('chevr') })
      ]));
      if (isOpen) {
        const b = el('div', { class: 'ts-inner' });
        mine.forEach(([r, i]) => b.appendChild(recurCard(r, i)));
        b.appendChild(addBtn(`Ajouter en ${sj.label}`, async () => {
          const id = newRecurId();
          recur.items.push({ id, label: 'Nouvel élément', subj: sj.id, days: [parseKey(todayKey()).getDay() || 7], every: 1, anchor: mondayOf(todayKey()), enabled: true, noCarry: true });
          open.add(id); await saveR(); keepScroll(draw);
        }));
        card.appendChild(b);
      }
      body.appendChild(card);
    }
  }


  // ── Révisions (période) ───────────────────────────────────────────────────
  // Comme Planning : bandeau « semaine ‹ › » puis choix du jour. Ici on ne fait QUE planifier (les cases se cochent dans Aujourd'hui).
  // Une tâche = un jour, des jours de la semaine (semaines A / B possibles) ou un cycle de jours (1 jour sur 2, 2 jours sur 3…).
  const fmtD = (k) => parseKey(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const isoD = (k) => parseKey(k).getDay() || 7;
  const dayName = (k) => { const d = parseKey(k); return `${DAY_LABELS[(d.getDay() + 6) % 7].toLowerCase()} ${d.getDate()}`; };

  async function drawRev(tok) {
    const y = window.scrollY;
    await syncPeriod(); await rollPeriod();
    const tasks = await loadTasks(), all = await dbAll('planTodo'), off = await dayOffDates();
    if (tok !== drawTok) return;
    const today = todayKey(), first = mondayOf(per.start), last = mondayOf(per.end);
    if (!selDay || selDay < per.start || selDay > per.end) selDay = per.days[0];
    if (!revMonday || mondayOf(selDay) !== revMonday) revMonday = mondayOf(selDay);
    const dayItems = (k) => all.filter(i => i.custom && !i.carriedTo && i.weekKey === mondayOf(k) && i.day === isoD(k)).sort((a, b) => (a.ord || 0) - (b.ord || 0));
    const stage = el('div', { class: 'rv' });

    stage.appendChild(dayBar({
      monday: revMonday, selected: selDay, today,
      title: `Semaine ${Math.round((parseKey(revMonday) - parseKey(first)) / 604800000) + 1}`, mode: per.label,
      prevDisabled: revMonday <= first, nextDisabled: revMonday >= last,
      onWeek: (delta) => { revMonday = addDays(revMonday, delta * 7); selDay = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(revMonday, i)).find(k => k >= per.start && k <= per.end && k >= today) || [0, 1, 2, 3, 4, 5, 6].map(i => addDays(revMonday, i)).find(k => k >= per.start && k <= per.end); draw(); },
      onTitle: () => { selDay = per.days[0]; revMonday = mondayOf(selDay); draw(); },
      onDay: (k) => { selDay = k; draw(); },
      dayDisabled: (k) => k < per.start || k > per.end,
      dot: (k) => dayItems(k).length > 0
    }));

    // Jour choisi : lecture seule (on ne coche pas ici)
    const mine = dayItems(selDay);
    const head = el('div', { class: 'td-group-head' }, [
      el('span', {}, [dayName(selDay), off.has(selDay) ? el('span', { class: 'rv-off' }, 'jour off') : null]),
      el('span', { class: 'td-count' }, String(mine.length))
    ]);
    const gDay = el('div', { class: 'td-group' }, [head]);
    if (!mine.length) gDay.appendChild(el('div', { class: 'pl-note' }, off.has(selDay) ? 'Jour off : rien de prévu.' : 'Rien de prévu ce jour.'));
    mine.forEach(it => {
      const t = it.pt ? tasks.find(x => x.id === it.pt) : null;
      gDay.appendChild(el('div', { class: 'rv-row' + (it.done ? ' done' : ''), style: `--c:${subjColor(it.subj)}` }, [
        el('span', { class: 'rv-bar' }),
        el('span', { class: 'rv-ico', html: subjIcon(it.subj) }),
        el('div', { class: 'rv-txt', onclick: t ? () => openEditor(t) : null }, [el('b', {}, it.label), t && t.kind !== 'once' ? el('small', {}, taskSummary(t)) : null]),
        it.done ? el('span', { class: 'rv-ok', html: iconHtml('check') }) : null,
        el('button', { class: 'td-del', 'aria-label': 'Retirer ce jour', onclick: async () => { if (it.pt) await removeInstance(it); else await removeTodo(it.id); draw(); }, html: iconHtml('close') })
      ]));
    });
    stage.appendChild(gDay);
    stage.appendChild(addBtn('Ajouter une tâche', () => openEditor(null), 'pl-add'));

    // Mes tâches (modèles)
    if (tasks.length) {
      const gT = el('div', { class: 'td-group' }, [el('div', { class: 'td-group-head' }, [el('span', {}, 'Mes tâches'), el('span', { class: 'td-count' }, String(tasks.length))])]);
      [...tasks].sort((a, b) => a.subj.localeCompare(b.subj) || a.label.localeCompare(b.label)).forEach(t => gT.appendChild(el('div', { class: 'rv-row', style: `--c:${subjColor(t.subj)}`, onclick: () => openEditor(t) }, [
        el('span', { class: 'rv-bar' }), el('span', { class: 'rv-ico', html: subjIcon(t.subj) }),
        el('div', { class: 'rv-txt' }, [el('b', {}, t.label), el('small', {}, taskSummary(t))]),
        el('span', { class: 'ts-chev', html: iconHtml('chevr') })
      ])));
      stage.appendChild(gT);
    }
    body.replaceChildren(stage);
    window.scrollTo(0, y);
  }

  // Éditeur de tâche (feuille par-dessus la page)
  function openEditor(task) {
    const subjects = todoWorkSubjects();
    const t = task ? JSON.parse(JSON.stringify(task)) : { id: newTaskId(), label: '', subj: subjects[0]?.id || 'maths', kind: 'once', date: selDay, wd: [isoD(selDay)], wk: 'all', n: 2, on: [0], from: selDay, to: per.end, skip: [] };
    if (t.kind === 'once') { t.from = t.date; t.to = per.end; }
    const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } });
    const close = () => overlay.remove();
    const form = el('div', { class: 'pl-form rv-form' });
    const dateIn = (v, on) => { const i = el('input', { class: 'input', type: 'date', value: v }); i.addEventListener('change', () => { if (i.value) on(i.value); fill(); }); return i; };
    const fill = () => {
      form.innerHTML = '';
      const name = el('input', { class: 'input', value: t.label, placeholder: 'Nom de la tâche', maxlength: 60, 'aria-label': 'Nom' });
      name.addEventListener('input', () => { t.label = name.value; });
      form.appendChild(name);
      form.appendChild(el('div', { class: 'td-pick-head' }, 'Matière'));
      form.appendChild(el('div', { class: 'td-pick' }, subjects.map(s => el('button', { type: 'button', class: 'pl-seg rv-sj' + (t.subj === s.id ? ' active' : ''), style: `--c:${subjColor(s.id)}`, onclick: () => { t.subj = s.id; fill(); } }, s.label))));
      form.appendChild(el('div', { class: 'td-pick-head' }, 'Quand'));
      form.appendChild(el('div', { class: 'td-pick' }, [['once', 'Un jour'], ['week', 'Semaine'], ['cycle', 'Cycle de jours']].map(([k, l]) => el('button', { type: 'button', class: 'pl-seg' + (t.kind === k ? ' active' : ''), onclick: () => { t.kind = k; if (k === 'once') t.date = t.date || selDay; else { t.from = t.from || selDay; t.to = t.to || per.end; } fill(); } }, l))));
      if (t.kind === 'once') form.appendChild(dateIn(t.date, v => { t.date = v; }));
      if (t.kind === 'week') {
        form.appendChild(el('div', { class: 'ts-days' }, DAY_SHORT.map((l, i) => el('button', { type: 'button', class: 'ts-day' + (t.wd.includes(i + 1) ? ' active' : ''), 'aria-label': DAY_LABELS[i], onclick: () => { t.wd = t.wd.includes(i + 1) ? t.wd.filter(d => d !== i + 1) : [...t.wd, i + 1].sort((a, c) => a - c); fill(); } }, l))));
        form.appendChild(el('div', { class: 'td-pick' }, [['all', 'Chaque semaine'], ['A', 'Semaine A'], ['B', 'Semaine B']].map(([k, l]) => el('button', { type: 'button', class: 'pl-seg' + (t.wk === k ? ' active' : ''), onclick: () => { t.wk = k; fill(); } }, l))));
        form.appendChild(el('div', { class: 'rv-hint' }, `Semaine actuelle : ${weekParity(mondayOf(todayKey()))}`));
      }
      if (t.kind === 'cycle') {
        form.appendChild(el('div', { class: 'cy-line' }, [el('span', { class: 'cy-lab' }, 'Cycle de'), stepper(t.n, (v) => { t.n = v; t.on = t.on.filter(p => p < v); if (!t.on.length) t.on = [0]; fill(); }, { min: 2, max: 14, fmt: (v) => `${v} jours` })]));
        form.appendChild(el('div', { class: 'rv-cyc' }, Array.from({ length: t.n }, (_, p) => el('button', { type: 'button', class: 'ts-day' + (t.on.includes(p) ? ' active' : ''), onclick: () => { t.on = t.on.includes(p) ? t.on.filter(x => x !== p) : [...t.on, p].sort((a, c) => a - c); fill(); } }, `J${p + 1}`))));
        form.appendChild(el('div', { class: 'rv-hint' }, `${t.on.length} jour${t.on.length > 1 ? 's' : ''} sur ${t.n} · J1 = le 1er jour (« du »)`));
      }
      if (t.kind !== 'once') form.appendChild(el('div', { class: 'rv-range' }, [el('label', {}, ['Du', dateIn(t.from, v => { t.from = v; if (t.to < v) t.to = v; })]), el('label', {}, ['Au', dateIn(t.to, v => { t.to = v; if (t.from > v) t.from = v; })])]));
      const n = taskDates({ ...t, skip: [], from: t.kind === 'once' ? t.date : t.from, to: t.kind === 'once' ? t.date : t.to }).length;
      form.appendChild(el('div', { class: 'rv-hint' }, `${n} jour${n > 1 ? 's' : ''} au total`));
      form.appendChild(el('button', { type: 'button', class: 'btn', style: 'width:100%;margin-top:6px', onclick: async () => {
        if (!t.label.trim()) { name.focus(); return; }
        if ((t.kind === 'week' && !t.wd.length) || n === 0) return;
        t.label = t.label.trim(); await saveTask(t); close(); draw();
      } }, task ? 'Enregistrer' : 'Ajouter'));
      if (task) form.appendChild(el('button', { class: 'ts-danger', onclick: async () => { if (!(await askConfirm({ title: `Supprimer « ${task.label} » ?`, confirmLabel: 'Supprimer', danger: true }))) return; await removeTask(task.id); close(); draw(); } }, 'Supprimer cette tâche'));
    };
    overlay.appendChild(el('div', { class: 'gpx-preview-modal' }, [el('div', { class: 'gpx-preview-head' }, [el('div', { class: 'gpx-preview-title' }, task ? 'Modifier la tâche' : 'Nouvelle tâche'), el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })]), form]));
    document.body.appendChild(overlay);
    fill();
  }

  function draw() {
    const tok = ++drawTok;
    segs.replaceChildren(...[...(per ? [['rev', 'Révisions', 'check']] : []), ['cycles', 'Cycles', 'cycle'], ['recur', 'Récurrents', 'calendar']].map(([id, label, ico]) =>
      el('button', { class: 'ts-seg' + (tab === id ? ' active' : ''), onclick: () => { tab = id; draw(); } }, [el('span', { html: iconHtml(ico) }), label])));
    if (tab === 'rev') { drawRev(tok); return; }
    body.replaceChildren();
    tab === 'cycles' ? drawCycles() : drawRecur();
  }
  draw();
}
