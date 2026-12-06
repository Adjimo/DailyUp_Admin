// Échéances (concours, partiels, examens…) : liste modifiable depuis l'Accueil et le Planning.
// Stockées dans le store `exams` ; les concours d'origine (id « exam-… ») se désactivent mais ne s'effacent pas.
import { dbDelete, dbPut } from '../core/db.js';
import { State } from '../core/state.js';
import { formatDate } from '../core/dates.js';
import { loadAll } from '../features/seed.js';
import { el, escapeHtml } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { addDays } from '../core/calendar.js';
import { fromMin, toMin } from '../features/planning.js';

// [icône, libellé, clé] : le type d'une échéance fixe son icône.
export const KINDS = [['building', 'Concours', 'concours'], ['pen', 'Examen', 'examen'], ['pencil', 'DS', 'ds'], ['book', 'Partiel', 'partiel'], ['target', 'Oral', 'oral'], ['disk', 'Rendu', 'rendu'], ['star', 'Autre', 'autre']];
const MODES = [['time', 'Heure'], ['day', 'Journée'], ['period', 'Période']];
export const examMode = (e) => e.mode || (e.endDate ? 'period' : 'day');
const isSeed = (e) => String(e.id).startsWith('exam-');
const rangeLabel = (e) => e.endDate ? `${new Date(e.date + 'T00:00:00').getDate()} – ${formatDate(e.endDate)}` : formatDate(e.date);

// Verrou de défilement : la classe reste tant qu'une fenêtre d'échéances est dans le DOM (fermeture par bouton, clic dehors,
// changement de page, geste retour…) ; l'observateur la retire dès que la dernière a disparu.
let lockObs = null;
function lockScroll() {
  document.documentElement.classList.add('scroll-lock'); document.body.classList.add('scroll-lock');
  if (lockObs) return;
  lockObs = new MutationObserver(() => {
    if (document.querySelector('.ech-overlay')) return;
    document.documentElement.classList.remove('scroll-lock'); document.body.classList.remove('scroll-lock');
    lockObs.disconnect(); lockObs = null;
  });
  lockObs.observe(document.body, { childList: true });
}
export function modal(title, body, onClose) {
  let closed = false;
  const close = () => { if (closed) return; closed = true; window.removeEventListener('popstate', close); overlay.remove(); onClose?.(); };
  const overlay = el('div', { class: 'gpx-preview-overlay ech-overlay', onclick: (e) => { if (e.target === overlay) close(); } }, [el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [el('div', { class: 'gpx-preview-title' }, title), el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })]),
    body
  ])]);
  document.body.appendChild(overlay);
  lockScroll();
  window.addEventListener('popstate', close);   // geste retour : ferme la fenêtre
  return close;
}
const field = (label, input) => el('label', { class: 'pl-field' }, [el('span', {}, label), input]);

// Liste de toutes les échéances : interrupteur (afficher / masquer) et accès à l'édition.
export function openEcheances(rerender) {
  const body = el('div', { class: 'pl-form' });
  let close;
  const draw = () => {
    body.replaceChildren();
    const all = [...State.exams].sort((a, b) => a.date.localeCompare(b.date));
    if (!all.length) body.appendChild(el('div', { class: 'pl-hint' }, 'Aucune échéance pour le moment.'));
    for (const e of all) {
      const on = e.enabled !== false;
      body.appendChild(el('div', { class: 'card ech-row' + (on ? '' : ' off') }, [
        el('button', { type: 'button', class: 'ech-main', onclick: isSeed(e) ? null : () => openEcheanceEditor(e, async () => { await loadAll(); draw(); rerender?.(); }) }, [
          el('span', { class: 'opt-pico', html: iconHtml(e.icon || 'calendar') }),
          el('div', {}, [el('b', {}, e.name), el('small', { class: 'mute', style: 'display:block' }, rangeLabel(e) + (isSeed(e) ? '' : ' · modifier'))])
        ]),
        el('button', { type: 'button', class: 'sw' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': e.name, onclick: async () => {
          await dbPut('exams', { ...e, enabled: !on }); await loadAll(); draw(); rerender?.();
        } }, [el('span', { class: 'sw-knob' })])
      ]));
    }
    // Une échéance est un élément du Planning : on ferme cette page et on ouvre le Planning, éditeur réglé sur « Échéance ».
    body.appendChild(el('button', { class: 'btn full', onclick: async () => {
      const [{ startNewEcheance }, { navigate }] = await Promise.all([import('./planning.js'), import('../ui/router.js')]);
      close(); startNewEcheance(); navigate('planning');
    } }, '+ Ajouter une échéance'));
  };
  draw();
  close = modal('Échéances', body, () => rerender?.());
}

// Formulaire d'échéance partagé (éditeur du Planning et fenêtre de modification) :
// type, intitulé, puis Heure (jour + début / fin ou durée), Journée entière, ou Période (plusieurs jours, horaires facultatifs par jour).
export function echeanceForm(exam, defaults = {}) {
  const cur = exam || {};
  let kind = cur.kind || KINDS.find(k => k[0] === cur.icon)?.[2] || 'examen';
  let mode = exam ? examMode(cur) : 'time';
  let perDay = !!(cur.days && Object.keys(cur.days).length);
  const days = { ...(cur.days || {}) };
  const inName = el('input', { type: 'text', value: cur.name || defaults.name || '', placeholder: 'Ex. Partiel de maths' });
  const inDate = el('input', { type: 'date', value: cur.date || defaults.date || '' });
  const inEndDate = el('input', { type: 'date', value: cur.endDate || '' });
  const inStart = el('input', { type: 'time', value: cur.start || '' });
  const inEnd = el('input', { type: 'time', value: cur.end || '' });
  const inDur = el('input', { type: 'number', min: '5', step: '5', inputmode: 'numeric', placeholder: 'min', value: cur.start && cur.end ? String(toMin(cur.end) - toMin(cur.start)) : '' });
  const kinds = el('div', { class: 'pl-cats', role: 'radiogroup', 'aria-label': 'Type' }, KINDS.map(([ic, label, k]) => el('button', {
    type: 'button', role: 'radio', 'data-k': k, class: 'pl-cat' + (k === kind ? ' on' : ''), 'aria-checked': String(k === kind),
    onclick: () => { kind = k; kinds.querySelectorAll('.pl-cat').forEach(b => { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
  }, [el('span', { html: iconHtml(ic) }), ' ' + label])));
  const modeBox = el('div', { class: 'pl-scope', role: 'radiogroup', 'aria-label': 'Durée' }, MODES.map(([m, label]) => el('button', {
    type: 'button', role: 'radio', 'data-m': m, class: 'pl-seg' + (m === mode ? ' active' : ''), 'aria-checked': String(m === mode), onclick: () => setMode(m)
  }, label)));
  // Heure : début + fin ou début + durée (l'autre se calcule)
  const syncEnd = () => { if (inStart.value && Number(inDur.value) > 0) inEnd.value = fromMin(Math.min(toMin(inStart.value) + Number(inDur.value), 23 * 60 + 59)); };
  const syncDur = () => { inDur.value = inStart.value && inEnd.value && inEnd.value > inStart.value ? String(toMin(inEnd.value) - toMin(inStart.value)) : ''; };
  inStart.addEventListener('change', () => { if (inDur.value) syncEnd(); else syncDur(); });
  inDur.addEventListener('input', syncEnd);
  inEnd.addEventListener('change', syncDur);
  const timeBox = el('div', { class: 'pl-form-in' }, [field('Date', inDate), el('div', { class: 'pl-row2' }, [field('Début', inStart), field('Fin', inEnd)]), field('Durée (min), l’autre se calcule', inDur)]);
  // Période : dates de début et de fin, horaires par jour facultatifs
  const rows = el('div', { class: 'pl-form-in' });
  const perDayBox = el('label', { class: 'pl-hint ech-check' }, []);
  const chk = el('input', { type: 'checkbox' }); chk.checked = perDay;
  chk.addEventListener('change', () => { perDay = chk.checked; drawRows(); });
  perDayBox.append(chk, ' Horaires différents selon les jours (épreuves)');
  const rangeDays = () => { const out = []; if (!inDate.value || !inEndDate.value || inEndDate.value <= inDate.value) return out; for (let d = inDate.value; d <= inEndDate.value && out.length < 31; d = addDays(d, 1)) out.push(d); return out; };
  function drawRows() {
    rows.replaceChildren();
    if (!perDay) return;
    const list = rangeDays();
    if (!list.length) { rows.appendChild(el('div', { class: 'pl-hint' }, 'Choisis d’abord les dates de début et de fin.')); return; }
    rows.appendChild(el('div', { class: 'pl-hint' }, 'Laisse vide pour une journée entière sans horaire.'));
    for (const d of list) {
      const st = el('input', { type: 'time', value: days[d]?.start || '', 'aria-label': 'Début' }), en = el('input', { type: 'time', value: days[d]?.end || '', 'aria-label': 'Fin' });
      const upd = () => { if (st.value || en.value) days[d] = { start: st.value, end: en.value }; else delete days[d]; };
      st.addEventListener('change', upd); en.addEventListener('change', upd);
      rows.appendChild(el('div', { class: 'pl-block-row' }, [el('span', { class: 'ech-dl' }, new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })), st, en]));
    }
  }
  inDate.addEventListener('change', drawRows); inEndDate.addEventListener('change', drawRows);
  const periodBox = el('div', { class: 'pl-form-in' }, [el('div', { class: 'pl-row2' }, [field('Du', inDate.cloneNode(true)), field('Au', inEndDate)]), perDayBox, rows]);
  // La date de début est un seul champ partagé : en mode Période on réutilise l'original (pas le clone)
  periodBox.firstChild.firstChild.replaceWith(field('Du', inDate));
  const dayBox = el('div', { class: 'pl-form-in' });
  const holder = el('div', { class: 'pl-form-in' });
  function setMode(m) {
    mode = m;
    modeBox.querySelectorAll('.pl-seg').forEach(b => { const on = b.dataset.m === m; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
    // chaque mode ré-héberge le champ « date » partagé
    const dateField = inDate.closest('label');
    if (m === 'time') { timeBox.prepend(dateField); holder.replaceChildren(timeBox); }
    else if (m === 'day') { dayBox.replaceChildren(dateField); holder.replaceChildren(dayBox); }
    else { periodBox.firstChild.prepend(dateField); holder.replaceChildren(periodBox); drawRows(); }
    dateField.querySelector('span').textContent = m === 'period' ? 'Du' : 'Date';
  }
  const node = el('div', { class: 'pl-form-in ech-form' }, [el('div', { class: 'pl-field' }, [el('span', {}, 'Type'), kinds]), field('Intitulé', inName), el('div', { class: 'pl-field' }, [el('span', {}, 'Quand'), modeBox]), holder]);
  timeBox.firstChild.replaceWith(field('Date', inDate));
  setMode(mode);
  const build = () => {
    const name = inName.value.trim();
    const bad = (x) => { x.classList.add('pl-bad'); return null; };
    if (!name) return bad(inName);
    if (!inDate.value) return bad(inDate);
    const icon = KINDS.find(k => k[2] === kind)[0];
    const rec = { name, short: name.length > 16 ? name.slice(0, 15) + '…' : name, kind, icon, mode, date: inDate.value, endDate: null, start: null, end: null, days: null };
    if (mode === 'time') {
      if (!inStart.value || !inEnd.value || inEnd.value <= inStart.value) return bad(inEnd);
      rec.start = inStart.value; rec.end = inEnd.value;
    } else if (mode === 'period') {
      if (!inEndDate.value || inEndDate.value <= inDate.value) return bad(inEndDate);
      rec.endDate = inEndDate.value;
      if (perDay) {
        const kept = {}; for (const d of rangeDays()) { const v = days[d]; if (!v || (!v.start && !v.end)) continue; if (!v.start || !v.end || v.end <= v.start) return bad(rows); kept[d] = v; }
        rec.days = Object.keys(kept).length ? kept : null;
      }
    }
    return rec;
  };
  return { node, build };
}

// Création / modification d'une échéance personnelle (fenêtre) ; `defaults.date` pré-remplit la date.
export function openEcheanceEditor(exam, done, defaults = {}) {
  const form = echeanceForm(exam, defaults);
  let close;
  const save = async () => {
    const rec = form.build(); if (!rec) return false;
    await dbPut('exams', { ...(exam || {}), ...rec, id: exam?.id || `ech-${Date.now()}`, enabled: exam ? exam.enabled !== false : true });
    close(); await done?.();
  };
  const remove = async () => { await dbDelete('exams', exam.id); close(); await done?.(); };
  close = modal(exam ? 'Modifier l\u2019échéance' : 'Nouvelle échéance', el('div', { class: 'pl-form' }, [
    form.node,
    el('button', { class: 'btn primary full', onclick: save }, 'Enregistrer'),
    exam && !isSeed(exam) ? el('button', { class: 'btn full danger', onclick: remove }, 'Supprimer') : null
  ]));
}
