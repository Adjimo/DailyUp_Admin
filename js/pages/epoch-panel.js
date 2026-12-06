// Panneau « version à venir » (E5.6d-4), dans la fenêtre « Emploi du temps » : annulation d'une version PAS ENCORE COMMENCÉE (deux appuis), avertissement D74, message au plafond.
// L'écriture passe TOUTE par features/timetable-epochs.js (cancelNextEpoch : une écriture, jamais une époque vécue). Les textes sont posés en nœuds texte, jamais en HTML.
import { el } from '../ui/helpers.js';
import { cancelNextEpoch } from '../features/timetable-epochs.js';
import { warningLines, cancelMessage } from '../features/epoch-panel.js';

// `model` = epochPanelModel(...) ; `onDone(text)` après une annulation réussie. Renvoie null s'il n'y a rien à montrer.
export function epochPanel({ model, onDone } = {}) {
  if (!model || (!model.canCancel && !model.capNotice && !model.warnings.length)) return null;
  const node = el('div', { class: 'pl-form tt-epoch', 'data-tt-epoch-panel': '1' });
  const msg = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-tt-msg': '1' });
  const say = (text) => { msg.hidden = false; msg.textContent = text; msg.classList.add('tt-err'); };
  if (model.capNotice) node.appendChild(el('div', { class: 'pl-note', 'data-tt-cap': '1' }, model.capNotice));
  for (const line of warningLines(model.warnings)) node.appendChild(el('div', { class: 'pl-hint', 'data-tt-warn': '1' }, line));
  if (model.warnings.length) node.appendChild(el('div', { class: 'pl-hint', 'data-tt-warn-more': '1' }, 'Ces modifications s’appliquent à toutes les versions : vérifie-les dans le Planning.'));
  if (model.canCancel) {
    let armed = false;
    const cancel = el('button', { type: 'button', class: 'btn full danger', 'data-tt-cancel-epoch': '1', onclick: async () => {
      if (!armed) { armed = true; cancel.textContent = 'Confirmer l’annulation'; say(`Appuie encore une fois pour annuler la version du lundi ${model.startsLabel}.`); return false; }
      const m = cancelMessage(await cancelNextEpoch());
      if (!m.ok) { armed = false; cancel.textContent = 'Annuler la version à venir'; say(m.text); return false; }
      onDone?.(m.text);
    } }, 'Annuler la version à venir');
    node.appendChild(cancel);
  }
  node.appendChild(msg);
  return node;
}
