// Page Options (rouage de l'Accueil). D190 : 5 dépliants dans un ordre logique : Ma formation (formation + objectifs), Mon rythme (calendrier, emploi du temps, horaires),
// Apparence, Fonctionnalités (interrupteurs + rappels), Sauvegarde. Mêmes réglages qu'avant, rien de supprimé.
import { el, showToast } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { navigate } from '../ui/router.js';
import { renderCaracsSettings } from './caracs-settings.js';
import { renderProfileSections } from './profile.js';
import { hoursEditor } from './hours-editor.js';
import { loadAll } from '../features/seed.js';
import { DEFAULT_HOURS, loadPrefs, prefsNow, savePrefs } from '../features/prefs.js';
import { startOnboarding } from './onboarding.js';
import { renderMySports } from './my-sports.js';
import { renderMyFormation } from './my-formation.js';
import { recomputeCaracs } from '../features/caracs.js';
import { APP_VERSION, IS_ADMIN } from '../core/state.js';

export function renderOptions(root) {
  const page = el('div', { class: 'page' });
  page.appendChild(el('div', { class: 'flex between mb-3' }, [
    el('button', { class: 'btn ghost sm', onclick: () => navigate('home') }, '← Accueil'),
    el('h1', { class: 'opt-title', html: iconHtml('gear') + ' Options' })
  ]));
  // Dépliant standard : bande + contenu rempli une fois les préférences chargées
  const fold = (icon, title, fill, attrs = {}) => {
    const d = el('details', { class: 'card mb-3 cs-fold opt-fold', ...attrs }, [el('summary', { class: 'cs-fold-head', html: iconHtml(icon) + '<span>' + title + '</span>' })]);
    if (fill) loadPrefs().then(() => d.appendChild(el('div', { class: 'cs-card' }, fill()))).catch(() => {});
    return d;
  };
  const sub = (title) => el('div', { class: 'opt-sub opt-sub-sec' }, title);   // intitulé de section dans un dépliant
  // Ordre fixe : conteneurs créés d'avance, remplis ensuite (un bloc en erreur ne bloque jamais les autres).
  const holders = ['hours', 'goals', 'profile', 'formation', 'reminders'].map(() => el('div', {}));
  const [hoursHolder, goalsHolder, profileHolder, formationHolder, remindersHolder] = holders;
  // 1. Ma formation : la formation puis ses objectifs (part du temps libre, répartition par matière).
  const formationFold = fold('star', 'Ma formation', null, { 'data-opt-formation': '1' });
  const sportsHolder = el('div', { 'data-my-sports': '1' });
  const sportsSec = el('div', {});
  formationFold.appendChild(el('div', { class: 'cs-card' }, [formationHolder, sub('Objectifs'), goalsHolder]));
  formationFold.lastChild.appendChild(sportsSec);
  loadPrefs().then(() => {   // D194 : « Mes sports », seulement si le sport est activé
    if (!prefsNow().sport) return;
    sportsSec.append(sub('Mes sports'), sportsHolder);
    return renderMySports(sportsHolder);
  }).catch(err => console.error('Mes sports', err));
  page.appendChild(formationFold);
  // 2. Mon rythme : calendrier, emploi du temps, horaires (E7 L3 : calendrier et emploi du temps s'ouvrent d'ici).
  const rerenderHere = () => navigate('options');
  const linkRow = (attr, icon, title, hint, open) => el('button', { type: 'button', class: 'opt-link-row', [attr]: '1', 'aria-label': `${title} : ${hint}`, onclick: open }, [
    el('span', { html: iconHtml(icon) }), el('span', { class: 'opt-link-t' }, [el('b', {}, title), el('small', { class: 'mute' }, hint)]), el('span', { class: 'opt-link-go', html: iconHtml('chevr') })
  ]);
  const scheduleHolder = el('div', {}, [
    linkRow('data-open-calendar', 'calendar', 'Calendrier', 'Région et zone de vacances', () => import('./calendar-choice.js').then(m => m.openCalendarChoice(rerenderHere))),
    linkRow('data-open-timetable', 'books', 'Emploi du temps', 'Cours récurrents et versions à venir', () => import('./timetable-list.js').then(m => m.openTimetable(rerenderHere)))
  ]);
  const rhythmFold = fold('calendar', 'Mon rythme', null, { 'data-opt-rhythm': '1' });
  rhythmFold.appendChild(el('div', { class: 'cs-card' }, [scheduleHolder, sub('Horaires'), hoursHolder]));
  page.appendChild(rhythmFold);
  // Apparence : mode sombre (par défaut) ou clair, puis palette d'accent (E7 L3b, R11 : « Couleurs » n'est plus un dépliant à part). Rechargement pour tout recolorer d'un coup.
  page.appendChild(fold('sunrise', 'Apparence', () => {
    const cur = prefsNow().theme, pal = prefsNow().palette;
    const seg = (val, label) => el('button', { type: 'button', class: 'pl-seg' + (cur === val ? ' active' : ''), 'aria-pressed': String(cur === val), onclick: async () => { await savePrefs({ theme: val }); location.reload(); } }, label);
    return [
      el('div', { class: 'opt-sub' }, 'Thème'),
      el('div', { class: 'pl-scope opt-theme' }, [seg('dark', 'Sombre'), seg('light', 'Clair')]),
      el('div', { class: 'opt-sub' }, 'Couleur'),
      el('div', { class: 'pal-grid', role: 'radiogroup', 'aria-label': 'Palette de couleurs' }, (window.DUPalette?.list || []).map(p => el('button', {
        type: 'button', role: 'radio', class: 'pal-opt' + (p.id === pal ? ' on' : ''), 'aria-checked': String(p.id === pal), 'aria-label': p.label,
        onclick: async () => { if (p.id === pal) return; await savePrefs({ palette: p.id, planColors: {}, planColorsPal: null }); location.reload(); }
      }, [el('span', { class: 'pal-dot', style: `--pc:${p.accent}` }), el('span', { class: 'pal-name' }, p.label)]))),
      el('div', { class: 'cs-hint' }, 'Icône de l’écran d’accueil : sur iPhone, supprime puis réajoute l’app pour qu’elle change.')
    ];
  }));
  // Gamification, Prochaine échéance, Sport : un seul dépliant « Fonctionnalités » (E7 L3b, R11) ; mêmes interrupteurs, mêmes réglages.
  const swLine = (key, icon, title, after) => {
    const on = prefsNow()[key];
    return el('div', { class: 'flex between opt-sw-line', style: 'align-items:center; padding: 8px 0;' }, [
      el('span', { class: 'opt-sw-label', style: 'display:flex; align-items:center; gap:10px;' }, [el('span', { html: iconHtml(icon) }), el('span', {}, title)]),
      el('button', { type: 'button', class: 'sw' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': title, onclick: async () => {
        await savePrefs({ [key]: !prefsNow()[key] });
        if (after) await after();
        navigate('options');
      } }, [el('span', { class: 'sw-knob' })])
    ]);
  };
  page.appendChild(fold('sparkles', 'Fonctionnalités', () => [
    swLine('gamify', 'sparkles', 'Gamification'),
    swLine('deadline', 'calendar', 'Prochaine échéance'),
    swLine('sport', 'run', 'Sport', () => recomputeCaracs().catch(() => {})),
    sub('Rappels'), remindersHolder
  ]));
  page.appendChild(profileHolder);   // 5. Sauvegarde (et message après migration)
  loadPrefs().then(() => {   // section Horaires : fin de travail (fin du temps libre) et coucher, par jour
    const hours = (prefsNow().hours || DEFAULT_HOURS()).map(h => ({ ...h }));
    hoursHolder.appendChild(el('div', { 'data-opt-hours': '1' }, [
      hoursEditor(hours),
      el('div', { class: 'cs-hint' }, 'La fin de travail délimite ton temps libre (donc tes objectifs) ; le coucher sert à la quête sommeil et à son rappel.'),
      el('button', { class: 'btn primary', style: 'width:100%', onclick: async () => {
        await savePrefs({ hours });
        await recomputeCaracs().catch(() => {});
        await loadAll().catch(() => {});
        showToast({ type: 'xp', icon: 'check', title: 'Horaires enregistrés', text: 'Objectifs recalculés.' }, 3000);
      } }, 'Enregistrer les horaires')
    ]));
  }).catch(() => {});
  renderCaracsSettings(goalsHolder, false, { embedded: true }).catch(() => {});   // section Objectifs
  try { renderMyFormation(formationHolder, { embedded: true }); } catch (e) { /* vue indisponible : le reste des Options reste utilisable */ }   // section Ma formation (E6.5b)
  try { renderProfileSections(profileHolder, { remindersInto: remindersHolder }); } catch (e) { /* rappels / sauvegarde indisponibles */ }   // Rappels (dans Fonctionnalités) et dépliant Sauvegarde

  // Tutoriel : carte toujours visible, juste sous les dépliants, avec son logo.
  if (IS_ADMIN) page.appendChild(el('button', { type: 'button', class: 'card mb-3 opt-pref opt-tuto', onclick: () => startOnboarding() }, [
    el('div', { class: 'opt-pref-t' }, [
      el('span', { class: 'opt-pico', html: iconHtml('sparkles') }),
      el('div', {}, [el('b', {}, 'Relancer le tutoriel'), el('small', { class: 'mute', style: 'display:block' }, 'Revoir les pages d\u2019accueil, sans perdre tes données')])
    ]),
    el('span', { class: 'opt-tuto-go', html: iconHtml('chevr') })
  ]));
  page.appendChild(el('div', { class: 'dim text-xs mt-5', style: 'text-align:center; padding-top: 12px; border-top: 1px solid var(--border);' }, `DailyUp v${APP_VERSION}`));
  root.appendChild(page);
}
