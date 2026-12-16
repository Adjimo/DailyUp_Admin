// Mode Focus : message affiché au retour dans l'app pendant le chrono (peu contraignant : un seul bouton, toujours possible d'arrêter).
import { el } from '../ui/helpers.js';
import { awayText } from '../features/focus.js';
import { getTimer, timerSeconds, clockText } from '../features/timer.js';

export async function showFocusReturn({ away, leaves }) {
  if (document.querySelector('.focus-return')) return;
  const t = await getTimer();
  const close = () => overlay.remove();
  const overlay = el('div', { class: 'gpx-preview-overlay focus-return', role: 'dialog', 'aria-label': 'Retour à ta session' }, [
    el('div', { class: 'gpx-preview-modal focus-modal' }, [
      el('h3', {}, 'Bon retour !'),
      el('p', {}, `Tu as quitté l’app ${awayText(away)}.`),
      t ? el('p', { class: 'dim' }, `Session en cours : ${clockText(timerSeconds(t))} · sortie n° ${leaves}`) : null,
      el('button', { class: 'btn primary', style: 'width:100%', onclick: () => { close(); } }, 'Reprendre ma session')
    ])
  ]);
  document.body.appendChild(overlay);
}
