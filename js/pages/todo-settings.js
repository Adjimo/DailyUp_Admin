// Onglet « To-do » : cycles (matières à éléments pondérés) et éléments récurrents (jours + fréquence).
// Tout s'enregistre à chaque modification ; les changements comptent à partir de la semaine suivante.
import { DAY_LABELS } from '../features/planning.js';
import { currentPeriod, loadTasks, newTaskId, removeTask, rollPeriod, saveTask, syncPeriod, taskDates, taskSummary } from '../features/todo-period.js';
import { loadCycle, purgeDisabledTodo, saveCycle } from '../features/todo.js';
import { todoWorkSubjects } from '../features/todo-subjects.js';
import { loadRecur, newRecurId, saveRecur, weekParity } from '../features/todo-recur.js';
import { todayKey } from '../core/dates.js';
import { mondayOf, parseKey } from '../core/calendar.js';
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
  let tab = per ? 'rev' : 'cycles', drawTok = 0;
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
  // Même présentation que Cycles et Récurrents : une boîte par matière, des tâches dépliables, tout s'enregistre à chaque modification.
  // Une tâche = un jour, des jours de la semaine (semaines A / B possibles) ou un cycle de jours (1 jour sur 2, 2 jours sur 3…).
  // Les cases se cochent dans Aujourd'hui, pas ici.
  const isoD = (k) => parseKey(k).getDay() || 7;

  async function drawRev(tok) {
    const y = window.scrollY;
    await syncPeriod(); await rollPeriod();
    const tasks = await loadTasks();
    if (tok !== drawTok) return;
    const stage = [];
    const persist = async (t) => { await saveTask(t); keepScroll(draw); };
    const dateIn = (v, on) => { const i = el('input', { class: 'input', type: 'date', value: v }); i.addEventListener('change', async () => { if (i.value) await on(i.value); }); return i; };

    function taskCard(t) {
      const isOpen = open.has(t.id);
      const card = el('div', { class: 'ts-card' });
      card.appendChild(el('div', { class: 'ts-head', onclick: () => { isOpen ? open.delete(t.id) : open.add(t.id); draw(); } }, [
        el('span', { class: 'ts-ico', html: subjIcon(t.subj) }),
        el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, t.label)]), el('small', {}, taskSummary(t))]),
        el('span', { class: 'ts-chev' + (isOpen ? ' open' : ''), html: iconHtml('chevr') })
      ]));
      if (!isOpen) return card;
      const b = el('div', { class: 'ts-inner' });
      const name = el('input', { class: 'input', value: t.label, maxlength: 60, 'aria-label': 'Nom' });
      name.addEventListener('change', async () => { t.label = name.value.trim() || t.label; await persist(t); });
      b.appendChild(name);
      b.appendChild(el('div', { class: 'ts-sub' }, 'Quand'));
      b.appendChild(el('div', { class: 'td-pick' }, [['once', 'Un jour'], ['week', 'Jours de la semaine'], ['cycle', 'Cycle de jours']].map(([k, l]) => el('button', { type: 'button', class: 'pl-seg' + (t.kind === k ? ' active' : ''), onclick: async () => {
        if (t.kind === k) return;
        const first = t.kind === 'once' ? t.date : t.from;
        t.kind = k;
        if (k === 'once') t.date = first; else { t.from = first; t.to = t.to > first ? t.to : per.end; }
        if (k === 'week' && !(t.wd || []).length) t.wd = [isoD(first)];
        if (k === 'cycle') { t.n = t.n || 2; t.on = (t.on || []).length ? t.on : [0]; }
        await persist(t);
      } }, l))));
      b.appendChild(el('div', { class: 'rv-hint' }, { once: 'Une seule fois, à la date choisie.', week: 'Les mêmes jours de la semaine, du début à la fin de la période.', cycle: 'Un motif qui se répète tous les N jours (ex. 1 jour sur 2).' }[t.kind]));
      if (t.kind === 'once') b.appendChild(dateIn(t.date, async (v) => { t.date = v; await persist(t); }));
      if (t.kind === 'week') {
        b.appendChild(el('div', { class: 'ts-days' }, DAY_SHORT.map((l, i) => el('button', { type: 'button', class: 'ts-day' + (t.wd.includes(i + 1) ? ' active' : ''), 'aria-label': DAY_LABELS[i], onclick: async () => { t.wd = t.wd.includes(i + 1) ? t.wd.filter(d => d !== i + 1) : [...t.wd, i + 1].sort((a, c) => a - c); await persist(t); } }, l))));
        b.appendChild(el('div', { class: 'ts-sub' }, `Quelle semaine ? (actuelle : ${weekParity(mondayOf(todayKey()))})`));
        b.appendChild(el('div', { class: 'td-pick' }, [['all', 'Chaque semaine'], ['A', 'Semaine A'], ['B', 'Semaine B']].map(([k, l]) => el('button', { type: 'button', class: 'pl-seg' + (t.wk === k ? ' active' : ''), onclick: async () => { t.wk = k; await persist(t); } }, l))));
      }
      if (t.kind === 'cycle') {
        b.appendChild(el('div', { class: 'cy-line' }, [el('span', { class: 'cy-lab' }, 'Cycle de'), stepper(t.n, async (v) => { t.n = v; t.on = t.on.filter(p => p < v); if (!t.on.length) t.on = [0]; await persist(t); }, { min: 2, max: 14, fmt: (v) => `${v} jours` })]));
        b.appendChild(el('div', { class: 'rv-cyc' }, Array.from({ length: t.n }, (_, p) => el('button', { type: 'button', class: 'ts-day' + (t.on.includes(p) ? ' active' : ''), onclick: async () => { const on = t.on.includes(p) ? t.on.filter(x => x !== p) : [...t.on, p].sort((a, c) => a - c); if (!on.length) return; t.on = on; await persist(t); } }, `J${p + 1}`))));
        b.appendChild(el('div', { class: 'rv-hint' }, `${t.on.length} jour${t.on.length > 1 ? 's' : ''} sur ${t.n} · J1 = le 1er jour (« du »)`));
      }
      if (t.kind !== 'once') b.appendChild(el('div', { class: 'rv-range' }, [
        el('label', {}, ['Du', dateIn(t.from, async (v) => { t.from = v; if (t.to < v) t.to = v; await persist(t); })]),
        el('label', {}, ['Au', dateIn(t.to, async (v) => { t.to = v; if (t.from > v) t.from = v; await persist(t); })])
      ]));
      const n = taskDates({ ...t, skip: [] }).length;
      b.appendChild(el('div', { class: 'rv-hint' }, `${n} jour${n > 1 ? 's' : ''} au total`));
      const foldersOf = (subj) => [...new Set(tasks.filter(x => x.subj === subj && x.folder).map(x => x.folder))];
      b.appendChild(el('div', { class: 'ts-sub' }, 'Dossier'));
      b.appendChild(el('div', { class: 'td-pick' }, [['', 'Sans dossier'], ...foldersOf(t.subj).map(f => [f, f])].map(([f, l]) => el('button', { type: 'button', class: 'pl-seg' + ((t.folder || '') === f ? ' active' : ''), onclick: async () => { if (f) t.folder = f; else delete t.folder; await persist(t); } }, l))));
      b.appendChild(el('div', { class: 'ts-sub' }, 'Matière'));
      b.appendChild(el('div', { class: 'td-pick' }, todoWorkSubjects().map(s => el('button', { type: 'button', class: 'pl-seg' + (t.subj === s.id ? ' active' : ''), onclick: async () => { t.subj = s.id; delete t.folder; await persist(t); } }, s.label))));
      b.appendChild(el('button', { class: 'ts-danger', onclick: async () => { if (!(await askConfirm({ title: `Supprimer « ${t.label} » ?`, confirmLabel: 'Supprimer', danger: true }))) return; await removeTask(t.id); keepScroll(draw); } }, 'Supprimer cette tâche'));
      card.appendChild(b);
      return card;
    }

    const rank = (t) => (t.kind === 'once' ? 1 : 0);
    for (const sj of todoWorkSubjects()) {
      const mine = tasks.filter(t => t.subj === sj.id).sort((a, b) => rank(a) - rank(b) || (a.date || a.from).localeCompare(b.date || b.from));   // même jour : ordre de création conservé
      const key = 'vs:' + sj.id, isOpen = open.has(key);
      const card = el('div', { class: 'ts-card' });
      card.appendChild(el('div', { class: 'ts-head', onclick: () => { isOpen ? open.delete(key) : open.add(key); draw(); } }, [
        el('span', { class: 'ts-ico', html: subjIcon(sj.id) }),
        el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, sj.label)]), el('small', {}, mine.length ? `${mine.length} tâche${mine.length > 1 ? 's' : ''}` : 'Aucune tâche')]),
        el('span', { class: 'ts-chev' + (isOpen ? ' open' : ''), html: iconHtml('chevr') })
      ]));
      if (isOpen) {
        const b = el('div', { class: 'ts-inner' });
        // Dossiers : libres (créés / renommés / supprimés ici), propres à chaque matière, dans l'ordre où ils sont apparus ; les tâches sans dossier restent à plat.
        const folders = [...new Set(tasks.filter(t => t.subj === sj.id && t.folder).map(t => t.folder))];   // ordre de création (pas de tri par date)
        const newTask = (folder) => ({ id: newTaskId(), label: 'Nouvelle tâche', subj: sj.id, ...(folder ? { folder } : {}), kind: 'week', wd: [isoD(per.days[0])], wk: 'all', from: per.days[0], to: per.end, skip: [] });
        for (const fo of folders) {
          const inF = mine.filter(t => t.folder === fo), fkey = 'vf:' + sj.id + ':' + fo, fOpen = open.has(fkey);
          const fc = el('div', { class: 'ts-card fold' });
          fc.appendChild(el('div', { class: 'ts-head', onclick: () => { fOpen ? open.delete(fkey) : open.add(fkey); draw(); } }, [
            el('span', { class: 'ts-ico', html: iconHtml('folder') }),
            el('div', { class: 'ts-title' }, [el('div', { class: 't1' }, [el('b', {}, fo)]), el('small', {}, `${inF.length} tâche${inF.length > 1 ? 's' : ''}`)]),
            el('span', { class: 'ts-chev' + (fOpen ? ' open' : ''), html: iconHtml('chevr') })
          ]));
          if (fOpen) {
            const fb = el('div', { class: 'ts-inner' });
            const nm = el('input', { class: 'input', value: fo, maxlength: 30, 'aria-label': 'Nom du dossier' });
            nm.addEventListener('change', async () => { const v = nm.value.trim(); if (!v || v === fo) { nm.value = fo; return; } for (const t of inF) { t.folder = v; await saveTask(t); } open.delete(fkey); open.add('vf:' + sj.id + ':' + v); keepScroll(draw); });
            fb.appendChild(nm);
            inF.forEach(t => fb.appendChild(taskCard(t)));
            fb.appendChild(addBtn(`Ajouter dans ${fo}`, async () => { const t = newTask(fo); open.add(t.id); await saveTask(t); keepScroll(draw); }));
            fb.appendChild(el('button', { class: 'ts-danger', onclick: async () => { if (!(await askConfirm({ title: `Supprimer le dossier « ${fo} » ?`, text: `Ses ${inF.length} tâche${inF.length > 1 ? 's' : ''} seront supprimées.`, confirmLabel: 'Supprimer', danger: true }))) return; for (const t of inF) await removeTask(t.id); keepScroll(draw); } }, 'Supprimer ce dossier'));
            fc.appendChild(fb);
          }
          b.appendChild(fc);
        }
        mine.filter(t => !t.folder).forEach(t => b.appendChild(taskCard(t)));
        b.appendChild(addBtn(`Ajouter en ${sj.label}`, async () => { const t = newTask(null); open.add(t.id); await saveTask(t); keepScroll(draw); }));
        b.appendChild(addBtn('Nouveau dossier', async () => { let n = 'Nouveau dossier', i = 2; while (folders.includes(n)) n = `Nouveau dossier ${i++}`; const t = newTask(n); open.add(t.id); open.add('vf:' + sj.id + ':' + n); await saveTask(t); keepScroll(draw); }));
        card.appendChild(b);
      }
      stage.push(card);
    }
    body.replaceChildren(...stage);
    window.scrollTo(0, y);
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
