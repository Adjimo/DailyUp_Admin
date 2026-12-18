// Écran « Calendrier » (E5.6f-2) : choix d'une zone (A, B, C), aperçu des vacances, confirmation en DEUX appuis, application.
// Module réutilisable (E6 pourra l'intégrer au tutoriel), ouvert à la demande par un bouton provisoire du Planning (comme « Voir l'emploi du temps », D81/D96).
// Toute la logique (préréglages, résumé, aperçu, messages) est dans features/calendar-form.js (pure) ; la SEULE écriture est `applyCalendarPreset` (core/calendar-load.js),
// refusée avec un historique (D66) : l'écran est alors en LECTURE SEULE avec le message D97. Tous les textes sont posés en nœuds texte, jamais en HTML.
// E5.6f-3 : « Deux semestres » et « Calendrier libre » passent par un formulaire de dates (pages/calendar-custom.js), puis le même aperçu et la même confirmation en deux appuis.
import { el } from '../ui/helpers.js';
import { modal } from './echeances.js';
import { getCalendar } from '../core/calendar.js';
import { hasHistory, applyCalendarPreset } from '../core/calendar-load.js';
import { showToast } from '../ui/helpers.js';
import { recomputeCaracs } from '../features/caracs.js';
import { loadAll } from '../features/seed.js';
import { customForm } from './calendar-custom.js';
import { presetChoices, regionChoices, formToOptions, calendarSummary, previewPreset, applyMessage, OWN_DATES_HINT } from '../features/calendar-form.js';

export const SAVED_MESSAGE = 'Calendrier enregistré.';
const CHANGE_WARNING = 'Tes données sont gardées. Les bilans passés peuvent être recalculés avec les nouvelles vacances.';

// Résumé lisible (année, vacances, jours fériés, semaines propres à la prépa). Aucune écriture.
export function summaryNode(summary, { current = false } = {}) {
  const box = el('div', { class: 'pl-list cal-summary', 'data-cal-summary': current ? 'current' : 'preview' });
  if (summary.year) box.appendChild(el('div', { class: 'pl-card', 'data-cal-year': '1' }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, 'Année'), el('div', { class: 'pl-meta' }, summary.year.label)])]));
  for (const v of summary.vacations) box.appendChild(el('div', { class: 'pl-card', 'data-cal-vacation': '1' }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-meta' }, v.label)])]));
  const extra = [];
  if (summary.holidays) extra.push(summary.holidays === 1 ? '1 jour férié' : `${summary.holidays} jours fériés`);
  if (current && summary.special) extra.push(summary.special === 1 ? '1 semaine propre à la prépa (révisions, concours)' : `${summary.special} semaines propres à la prépa (révisions, concours)`);
  if (extra.length) box.appendChild(el('div', { class: 'pl-hint', 'data-cal-extra': '1' }, extra.join(' · ')));
  if (!summary.year && !summary.vacations.length) box.appendChild(el('div', { class: 'pl-hint', 'data-cal-empty': '1' }, 'Aucun calendrier lisible.'));
  return box;
}

// Ouvre la fenêtre. Options injectables pour les tests : `calendar` (calendrier actif), `history` (booléen), `apply` (remplace applyCalendarPreset).
export function openCalendarChoice(rerender, opts = {}) {
  if (document.querySelector('.cal-choice')) return () => {};   // double appui : une seule fenêtre
  let close = null;
  const host = el('div', { class: 'pl-form cal-choice' });
  const choices = presetChoices();
  const current = () => calendarSummary(opts.calendar || getCalendar());
  const apply = opts.apply || applyCalendarPreset;
  let locked = null, message = '', failed = false;   // locked : null = vérification en cours

  const msg = (text, bad) => (text ? el('div', { class: `pl-note tt-msg ${bad ? 'tt-err' : 'tt-ok'}`, role: bad ? 'alert' : 'status', 'data-cal-msg': bad ? 'err' : 'ok' }, text) : null);

  const list = () => {
    const nodes = [];
    const m = msg(message, failed); if (m) nodes.push(m);
    if (locked) nodes.push(el('div', { class: 'pl-note', 'data-cal-locked': '1', role: 'status' }, CHANGE_WARNING));
    nodes.push(el('details', { class: 'cal-current', 'data-cal-current': '1' }, [el('summary', { class: 'tt-day' }, 'Calendrier actuel'), summaryNode(current(), { current: true })]));   // D186 : replié par défaut (écran plus léger)
    if (locked === null) nodes.push(el('div', { class: 'pl-hint', 'data-cal-checking': '1' }, 'Vérification de ton profil…'));
    else {
      // D186 : choix par RÉGION ; la zone (A, B, C) en est déduite. Les semestres et le calendrier libre restent en repli, discrets.
      const byId = Object.fromEntries(choices.map((z) => [z.id, z]));
      nodes.push(el('h3', { class: 'tt-day' }, 'Ta région'));
      nodes.push(el('div', { class: 'pl-list' }, regionChoices().map((r) => el('button', {
        type: 'button', class: 'pl-card pl-tap cal-zone', 'data-cal-region': r.id, 'data-cal-zone': r.zone,
        onclick: () => preview({ ...byId[r.zone], label: `${r.label} · zone ${r.zoneLetter}` })
      }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, r.label), el('div', { class: 'pl-meta' }, r.hint)]), el('span', { class: 'pl-meta' }, `Zone ${r.zoneLetter}`)]))));
      nodes.push(el('h3', { class: 'tt-day' }, 'Autre calendrier'));
      nodes.push(el('div', { class: 'pl-hint' }, OWN_DATES_HINT));
      nodes.push(el('div', { class: 'pl-list' }, choices.filter((z) => z.kind !== 'zone').map((z) => el('button', {
        type: 'button', class: 'pl-card pl-tap cal-zone', 'data-cal-zone': z.id,
        onclick: () => (z.fields.length || z.vacations ? form(z) : preview(z))
      }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, z.label)])]))));
    }
    host.replaceChildren(...nodes);
  };

  // Formulaire de dates (semestres, libre) : l'aperçu n'écrit rien ; une saisie refusée reste affichée avec un message fixe.
  const form = (z, initial = {}) => {
    const f = customForm({ preset: z, initial, onBack: () => { if (opts.backCloses) { close?.(); return; } message = ''; failed = false; list(); }, onPreview: (vals) => {
      const p = previewPreset(z.id, vals);
      if (!p.ok) { f.say(p.message); return; }
      preview(z, vals);
    } });
    host.replaceChildren(f.node);
  };

  const preview = (z, vals = null) => {
    const p = previewPreset(z.id, vals || {});
    let armed = false;
    const nodes = [el('h3', { class: 'tt-day', 'data-cal-preview-title': '1' }, z.label)];
    const say = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-cal-say': '1' });
    const tell = (text, bad = true) => { say.hidden = false; say.textContent = text; say.classList.toggle('tt-err', bad); };
    if (!p.ok) nodes.push(el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-cal-msg': 'err' }, p.message));
    else nodes.push(summaryNode(p.summary));
    nodes.push(el('div', { class: 'pl-hint' }, 'Ce choix remplace le calendrier actuel. Tu pourras le changer à nouveau.'));
    const go = el('button', { type: 'button', class: 'btn full', 'data-cal-apply': z.id, ...(p.ok ? {} : { disabled: 'disabled' }), onclick: async () => {
      if (!armed && !opts.backCloses) { armed = true;   // dans l'introduction (profil neuf, rien à perdre) : un seul appui suffit
        go.textContent = 'Confirmer ce calendrier'; tell('Appuie encore une fois pour enregistrer ce calendrier.', false); return; }
      go.disabled = true;
      const res = await apply(z.id, formToOptions(z.id, vals || {}), { force: true });
      const m = applyMessage(res);
      if (m) { failed = true; message = m; list(); return; }
      if (locked) { await recomputeCaracs().catch(() => {}); await loadAll().catch(() => {}); }
      message = SAVED_MESSAGE;
      showToast({ type: 'xp', icon: 'check', title: SAVED_MESSAGE, text: z.label }, 3000);
      close?.();   // ferme tout : le rafraîchissement se fait à la fermeture
    } }, 'Appliquer ce calendrier');
    nodes.push(go, say, el('button', { type: 'button', class: 'btn ghost full', 'data-cal-back': '1', onclick: () => { if (opts.backCloses) { close?.(); return; } if (vals) { form(z, vals); return; } message = ''; failed = false; list(); } }, 'Retour'));
    host.replaceChildren(...nodes);
  };

  list();
  Promise.resolve(opts.history !== undefined ? opts.history : hasHistory()).then((h) => { locked = !!h; if (host.querySelector('[data-cal-checking]')) list(); }).catch(() => { locked = true; if (host.querySelector('[data-cal-checking]')) list(); });
  close = modal('Calendrier', host, () => rerender?.(message === SAVED_MESSAGE));
  return close;
}
