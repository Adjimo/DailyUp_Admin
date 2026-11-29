// Échéances (concours, partiels, examens…) : liste modifiable depuis l'Accueil et le Planning.
// Stockées dans le store `exams` ; les concours d'origine (id « exam-… ») se désactivent mais ne s'effacent pas.
import { dbDelete, dbPut } from '../core/db.js';
import { State } from '../core/state.js';
import { formatDate } from '../core/dates.js';
import { loadAll } from '../features/seed.js';
import { el, escapeHtml } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';

export const KINDS = [['building', 'Concours'], ['book', 'Partiel'], ['pen', 'Examen'], ['star', 'Autre']];
const isSeed = (e) => String(e.id).startsWith('exam-');
const rangeLabel = (e) => e.endDate ? `${new Date(e.date + 'T00:00:00').getDate()} – ${formatDate(e.endDate)}` : formatDate(e.date);

function modal(title, body, onClose) {
  const close = () => { overlay.remove(); onClose?.(); };
  const overlay = el('div', { class: 'gpx-preview-overlay', onclick: (e) => { if (e.target === overlay) close(); } }, [el('div', { class: 'gpx-preview-modal' }, [
    el('div', { class: 'gpx-preview-head' }, [el('div', { class: 'gpx-preview-title' }, title), el('button', { class: 'gpx-preview-close', 'aria-label': 'Fermer', onclick: close, html: iconHtml('close') })]),
    body
  ])]);
  document.body.appendChild(overlay);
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
    body.appendChild(el('button', { class: 'btn full', onclick: () => openEcheanceEditor(null, async () => { await loadAll(); draw(); rerender?.(); }) }, '+ Ajouter une échéance'));
  };
  draw();
  close = modal('Échéances', body, () => rerender?.());
}

// Création / modification d'une échéance personnelle ; `defaults.date` pré-remplit la date (depuis le Planning).
export function openEcheanceEditor(exam, done, defaults = {}) {
  const cur = exam || { name: defaults.name || '', date: defaults.date || '', endDate: '', icon: 'book' };
  let icon = cur.icon || 'book';
  const inName = el('input', { type: 'text', value: cur.name || '', placeholder: 'Ex. Partiel de maths' });
  const inDate = el('input', { type: 'date', value: cur.date || '' });
  const inEnd = el('input', { type: 'date', value: cur.endDate || '' });
  const kinds = el('div', { class: 'pl-cats', role: 'radiogroup', 'aria-label': 'Type' }, KINDS.map(([ic, label]) => el('button', {
    type: 'button', role: 'radio', 'data-k': ic, class: 'pl-cat' + (ic === icon ? ' on' : ''), 'aria-checked': String(ic === icon),
    onclick: () => { icon = ic; kinds.querySelectorAll('.pl-cat').forEach(b => { const on = b.dataset.k === ic; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
  }, [el('span', { html: iconHtml(ic) }), ' ' + label])));
  let close;
  const save = async () => {
    const name = inName.value.trim();
    if (!name || !inDate.value) { (name ? inDate : inName).classList.add('pl-bad'); return; }
    const end = inEnd.value && inEnd.value > inDate.value ? inEnd.value : null;
    await dbPut('exams', { ...(exam || {}), id: exam?.id || `ech-${Date.now()}`, name, short: name.length > 16 ? name.slice(0, 15) + '…' : name, date: inDate.value, endDate: end, icon, enabled: exam ? exam.enabled !== false : true });
    close(); await done?.();
  };
  const remove = async () => { await dbDelete('exams', exam.id); close(); await done?.(); };
  close = modal(exam ? 'Modifier l\u2019échéance' : 'Nouvelle échéance', el('div', { class: 'pl-form' }, [
    el('div', { class: 'pl-field' }, [el('span', {}, 'Type'), kinds]), field('Intitulé', inName),
    el('div', { class: 'pl-row2' }, [field('Date (ou début)', inDate), field('Fin (facultatif)', inEnd)]),
    el('button', { class: 'btn primary full', onclick: save }, 'Enregistrer'),
    exam && !isSeed(exam) ? el('button', { class: 'btn full danger', onclick: remove }, 'Supprimer') : null
  ]));
}
