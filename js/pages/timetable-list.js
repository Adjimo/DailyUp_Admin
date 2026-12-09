// Écran « Emploi du temps » (E5.6d) : cours par jour avec leur règle ; mention de l'époque en cours et de celle qui commence au prochain lundi.
// E5.6d-2 : ajout / modification / suppression d'un cours, SEULEMENT sur la dernière version (celle que `saveTimetable` écrit) ; les écritures sont dans pages/timetable-form.js (jamais ici).
// E5.6d-3 : plages de travail, pauses repas et titres de colles (pages/availability-form.js), mêmes règles (dernière version seulement).
// E5.6d-4 : panneau « version à venir » (pages/epoch-panel.js) : annulation d'une version pas encore commencée, avertissement D74, message au plafond.
// Tous les textes saisis (titre, enseignant, salle) sont posés en texte (el : nœuds texte), jamais en HTML.
import { el } from '../ui/helpers.js';
import { modal } from './echeances.js';
import { loadOverrides } from '../features/planning.js';
import { timetableView } from '../features/timetable-view.js';
import { courseForm, addCourseButton } from './timetable-form.js';
import { epochPanelModel } from '../features/epoch-panel.js';
import { epochPanel } from './epoch-panel.js';
import { availabilityButtons, availabilityScreen, rangeForm, titlesScreen, titleForm } from './availability-form.js';
import { enhanceSelect } from '../ui/sheet.js';

// `actions` (facultatif) : { onAdd(day), onEdit(course), onAvail(), onTitles(), onCancelled(text) } ; `overrides` : modifications du planning (D74, lues par l'appelant) ; sans lui, lecture seule (comme avant). `message` : texte d'un enregistrement réussi.
export function renderTimetableBody(view, selected, onSelect, actions = null, message = '', overrides = []) {
  const body = el('div', { class: 'pl-form tt-list' });
  const cur = view.epochs.find(e => e.index === selected) || view.epochs.find(e => e.index === view.defaultIndex);
  if (message) body.appendChild(el('div', { class: 'pl-note tt-msg tt-ok', role: 'status', 'data-tt-saved': '1' }, message));
  if (view.nextNotice) body.appendChild(el('div', { class: 'pl-note', 'data-tt-next': '1' }, view.nextNotice));
  const panel = actions?.onCancelled ? epochPanel({ model: epochPanelModel(view, overrides), onDone: actions.onCancelled }) : null;
  if (panel) body.appendChild(panel);
  if (view.epochs.length > 1) {
    const sel = el('select', { 'aria-label': 'Version de l’emploi du temps' }, view.epochs.map(e => el('option', { value: String(e.index), ...(e.index === cur.index ? { selected: 'selected' } : {}) }, e.label)));
    sel.addEventListener('change', () => onSelect(Number(sel.value)));
    body.appendChild(el('label', { class: 'pl-field' }, [el('span', {}, 'Version affichée'), enhanceSelect(sel, { title: 'Version affichée' })]));
  }
  const last = view.epochs[view.epochs.length - 1], editable = !!actions && cur.index === last.index;
  if (actions && !editable) body.appendChild(el('div', { class: 'pl-hint', 'data-tt-readonly': '1' }, cur.state === 'past' ? 'Cette version est passée : elle ne se modifie pas.' : `Pour modifier, choisis la version « ${last.label} ».`));
  if (editable) body.appendChild(addCourseButton(() => actions.onAdd(1)));
  if (editable && actions.onAvail && actions.onTitles) body.appendChild(availabilityButtons(actions));
  const groups = view.groupsOf(cur.index);
  if (!groups.length) body.appendChild(el('div', { class: 'pl-hint', 'data-empty-timetable': '1' }, 'Aucun cours enregistré pour cette période.'));
  for (const g of groups) {
    body.appendChild(el('h3', { class: 'tt-day' }, g.label));
    body.appendChild(el('div', { class: 'pl-list' }, g.courses.map(c => el('div', { class: 'pl-card', 'data-course': c.id }, [
      el('div', { class: 'pl-time' }, [el('span', {}, c.start), el('span', { class: 'pl-time-end' }, c.end)]),
      el('div', { class: 'pl-body' }, [
        el('div', { class: 'pl-title' }, [c.title, el('span', { class: 'pl-chip' }, c.subj)]),
        el('div', { class: 'pl-meta' }, [c.ruleLabel, c.teacher, c.room].filter(Boolean).join(' · '))
      ]),
      editable ? el('button', { type: 'button', class: 'btn tt-edit', 'data-tt-edit': c.id, 'aria-label': 'Modifier ce cours', onclick: () => actions.onEdit(c) }, 'Modifier') : null
    ]))));
  }
  return body;
}

// Ouvre la fenêtre (même modèle que « Échéances »). `view` et `today` sont injectables pour les tests ; sinon lus au moment de l'ouverture.
// Après chaque enregistrement la vue est RELUE (opts.refresh, sinon la table active) : la liste montre toujours ce qui est réellement enregistré.
export function openTimetable(rerender, opts = {}) {
  let view = opts.view || timetableView(undefined, opts.today);
  const refresh = opts.refresh || (() => timetableView(undefined, opts.today));
  const host = el('div', { class: 'tt-host' });   // E7 L3b (R12) : le conteneur défile dans la fenêtre (sinon seul le début de la liste était visible)
  let selected = view.defaultIndex, message = '', overrides = opts.overrides || [];
  const subjects = () => [...new Set(view.epochs.flatMap(e => (e.table?.courses || []).map(c => c.subj)))];
  const list = () => host.replaceChildren(renderTimetableBody(view, selected, (i) => { selected = i; message = ''; list(); }, { onAdd: (day) => form(null, day), onEdit: (c) => form(c), onAvail: () => avail(), onTitles: () => titles(), onCancelled: (text) => { view = refresh(); selected = view.epochs[view.epochs.length - 1].index; message = text; list(); } }, message, overrides));
  // E5.6d-3 : écrans des plages / pauses et des titres de colles ; après un enregistrement la vue est relue, comme pour les cours.
  const back = () => { message = ''; list(); };
  const saved = (show) => (text) => { view = refresh(); selected = view.epochs[view.epochs.length - 1].index; show(text); };
  const avail = (text = '') => host.replaceChildren(availabilityScreen({ message: text, onBack: back, onAdd: (day, kind) => rform(day, kind, null), onEdit: (day, kind, item) => rform(day, kind, item) }));
  const rform = (day, kind, item) => host.replaceChildren(rangeForm({ day, kind, item, onCancel: () => avail(), onDone: saved(avail) }).node);
  const titles = (text = '') => host.replaceChildren(titlesScreen({ message: text, onBack: back, onAdd: () => tform(null), onEdit: (row) => tform(row) }));
  const tform = (row) => host.replaceChildren(titleForm({ row, onCancel: () => titles(), onDone: saved(titles) }).node);
  const form = (course, day = 1) => host.replaceChildren(courseForm({
    course: course ? { ...course, rule: course.rule } : null, day, subjects: subjects(), today: opts.today,
    onCancel: () => { message = ''; list(); },
    onDone: (text) => { view = refresh(); selected = view.epochs[view.epochs.length - 1].index; message = text; list(); }
  }).node);
  list();
  // D74 : les modifications du planning sont lues UNE fois à l'ouverture (lecture seule) ; sans elles l'écran s'affiche déjà, l'avertissement vient ensuite.
  if (!opts.overrides) loadOverrides().then((o) => { overrides = o; if (host.querySelector('.tt-list:not(.tt-avail):not(.tt-titles)')) list(); }).catch(() => {});
  return modal('Emploi du temps', host, () => rerender?.());
}
