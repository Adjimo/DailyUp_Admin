// Page « Nouveautés » : s'affiche une seule fois, au premier lancement après une mise à jour.
// meta `lastSeenVersion` = dernière version dont l'utilisateur a vu les nouveautés.
//  - nouvelle installation (tutoriel pas encore fait) : version mémorisée en silence, rien affiché ;
//  - version différente de APP_VERSION : la page s'ouvre (si RELEASE_NOTES correspond), la version n'est mémorisée qu'à la fermeture (OK ou ✕) ;
//  - même version : rien.
// À CHAQUE MISE À JOUR : changer APP_VERSION (core/state.js) ET réécrire RELEASE_NOTES ci-dessous (items courts : 1 ligne chacun).
import { APP_VERSION } from '../core/state.js';
import { dbGet, dbPut } from '../core/db.js';
import { prefsNow } from '../features/prefs.js';
import { escapeHtml, el } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';

export const RELEASE_NOTES = {
  version: '5.5',
  items: [
    { icon: 'star', title: 'Formations', text: 'Choisis ta formation parmi plus de 100, ou compose la tienne.' },
    { icon: 'target', title: 'Compétences', text: 'Règle toi-même la part de chaque compétence.' },
    { icon: 'run', title: 'Sport', text: 'Plusieurs sports, onglet refait, séances par semaine et « Mes sports ».' },
    { icon: 'books', title: 'Stats', text: 'Deux onglets séparés : Travail et Sport.' },
    { icon: 'calendar', title: 'Rythme', text: 'Calendrier par région et emploi du temps modifiable.' },
    { icon: 'gear', title: 'Options', text: 'Réorganisées en cinq rubriques.' },
    { icon: 'target', title: 'Mode Focus', text: 'Chrono : écran allumé, sorties de l’app comptées, bilan dans Stats.' },
    { icon: 'sparkles', title: 'Interface', text: 'Nouveau tutoriel, menus revus, Accueil et curseurs plus agréables.' },
  ],
};

// Ouvre la fenêtre ; la promesse se résout quand elle est fermée.
export function showWhatsNew(notes = RELEASE_NOTES) {
  return new Promise((resolve) => {
    const overlay = el('div', { class: 'gpx-preview-overlay wn-overlay' });
    const modal = el('div', { class: 'gpx-preview-modal' });
    const rows = notes.items.map(it => `
      <div class="rg-row wn-row">
        <span class="wn-ico">${iconHtml(it.icon)}</span>
        <span class="rg-reason"><b>${escapeHtml(it.title)}</b> · ${escapeHtml(it.text)}</span>
      </div>`).join('');
    modal.innerHTML = `
      <div class="gpx-preview-head">
        <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('sparkles')}</span><span>Nouveautés · v${escapeHtml(notes.version)}</span></div>
        <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
      </div>
      <div class="wn-scroll" style="padding: 16px 18px; overflow-y: auto;">
        <div class="rg-list">${rows}</div>
        <button class="btn primary sm mt-3 wn-ok" style="width:100%;">OK</button>
      </div>`;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    // Fenêtre verrouillée : on ne la ferme que par OK ou ✕ (pas de toucher à côté), et le geste « tirer pour rafraîchir »
    // est bloqué (page figée dessous, défilement interne seulement s'il y a de quoi défiler).
    document.documentElement.classList.add('scroll-lock'); document.body.classList.add('scroll-lock');
    const lock = (e) => { const sc = e.target.closest?.('.wn-scroll'); if (!sc || sc.scrollHeight <= sc.clientHeight + 1) e.preventDefault(); };
    overlay.addEventListener('touchmove', lock, { passive: false });
    const close = () => { overlay.remove(); document.documentElement.classList.remove('scroll-lock'); document.body.classList.remove('scroll-lock'); resolve(); };
    modal.querySelector('.gpx-preview-close').addEventListener('click', close);
    modal.querySelector('.wn-ok').addEventListener('click', close);
  });
}

// Au lancement : affiche les nouveautés si la version a changé depuis la dernière fois.
export async function showWhatsNewIfDue() {
  const seen = (await dbGet('meta', 'lastSeenVersion'))?.value || '';
  if (seen === APP_VERSION) return;
  const mark = () => dbPut('meta', { key: 'lastSeenVersion', value: APP_VERSION });
  if (!prefsNow().onboarded || RELEASE_NOTES.version !== APP_VERSION) { await mark(); return; }   // nouvelle installation (le tutoriel passe d'abord) ou pas de notes : rien à montrer
  await showWhatsNew();
  await mark();   // mémorisé seulement après OK / ✕ : si la page est rechargée avant, les nouveautés reviennent au lancement suivant
}
