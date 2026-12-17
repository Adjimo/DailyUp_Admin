// Page Options (rouage de l'Accueil). 5 dépliants : Ma formation (formation, sports), Mon rythme (calendrier, emploi du temps, horaires, objectifs, rappels : tout ce qui dépend
// du temps libre), Apparence, Fonctionnalités (interrupteurs, chrono, Mode Focus), Sauvegarde. v5.5.7 : Objectifs et Rappels rangés avec les Horaires dont ils dépendent. Rien de supprimé.
import { el, showToast } from '../ui/helpers.js';
import { openPanel } from '../ui/sheet.js';
import { iconHtml } from '../ui/icons.js';
import { navigate } from '../ui/router.js';
import { renderCaracsSettings } from './caracs-settings.js';
import { renderProfileSections } from './profile.js';
import { hoursEditor } from './hours-editor.js';
import { loadAll } from '../features/seed.js';
import { DEFAULT_HOURS, loadPrefs, prefsNow, savePrefs } from '../features/prefs.js';
import { startOnboarding } from './onboarding.js';
import { stopTimer } from '../features/timer.js';
import { PROFILES, nativeAvailable, nativeRequest, nativePick, nativePlatform, nativeListApps, nativeStop } from '../features/focus.js';
import { renderMySports } from './my-sports.js';
import { renderMyFormation } from './my-formation.js';
import { recomputeCaracs } from '../features/caracs.js';
import { APP_VERSION, IS_ADMIN } from '../core/state.js';

export function renderOptions(root) {
  const page = el('div', { class: 'page' });
  // D200 : les dépliants (et « Réglages avancés ») gardent leur état ouvert/fermé quand la page se redessine (interrupteur, bouton, rechargement), ainsi que la position de défilement.
  const KEY = 'dupOptOpen', openSet = () => { try { return new Set(JSON.parse(sessionStorage.getItem(KEY) || '[]')); } catch (e) { return new Set(); } };
  const keyOf = (d) => d.querySelector(':scope > summary')?.textContent.trim().slice(0, 60);
  page.addEventListener('toggle', (e) => {
    const d = e.target, k = d instanceof HTMLDetailsElement ? keyOf(d) : null;
    if (!k) return;
    const s = openSet(); d.open ? s.add(k) : s.delete(k);
    try { sessionStorage.setItem(KEY, JSON.stringify([...s])); } catch (err) { /* stockage indisponible : l'état n'est pas gardé */ }
  }, true);
  const restoreOpen = (n) => { const s = openSet(); for (const d of [n, ...(n.querySelectorAll ? n.querySelectorAll('details') : [])]) if (d instanceof HTMLDetailsElement && !d.open && s.has(keyOf(d))) d.open = true; };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(restoreOpen))).observe(page, { childList: true, subtree: true });
  page.appendChild(el('div', { class: 'flex between mb-3' }, [
    el('button', { class: 'btn ghost sm', onclick: () => navigate('home') }, '← Accueil'),
    el('h1', { class: 'opt-title', html: iconHtml('gear') + ' Options' })
  ]));
  const keepScroll = async (go) => { const v = document.getElementById('view'), y = [window.scrollY, v?.scrollTop || 0]; await go(); window.scrollTo(0, y[0]); if (v) v.scrollTop = y[1]; };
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
  formationFold.appendChild(el('div', { class: 'cs-card' }, [sub('Formation'), formationHolder, sportsSec]));   // D196 : chaque catégorie a son intitulé
  const refreshSports = () => {   // D194 : « Mes sports », seulement si le sport est activé
    sportsSec.replaceChildren();
    if (!prefsNow().sport) return;
    sportsSec.append(sub('Mes sports'), sportsHolder);
    return renderMySports(sportsHolder);
  };
  loadPrefs().then(refreshSports).catch(err => console.error('Mes sports', err));
  page.appendChild(formationFold);
  // 2. Mon rythme : calendrier, emploi du temps, horaires (E7 L3 : calendrier et emploi du temps s'ouvrent d'ici).
  const rerenderHere = () => keepScroll(() => navigate('options'));
  const linkRow = (attr, icon, title, hint, open) => el('button', { type: 'button', class: 'opt-link-row', [attr]: '1', 'aria-label': `${title} : ${hint}`, onclick: open }, [
    el('span', { html: iconHtml(icon) }), el('span', { class: 'opt-link-t' }, [el('b', {}, title), el('small', { class: 'mute' }, hint)]), el('span', { class: 'opt-link-go', html: iconHtml('chevr') })
  ]);
  const scheduleHolder = el('div', {}, [
    linkRow('data-open-calendar', 'calendar', 'Calendrier', 'Région et vacances', () => import('./calendar-choice.js').then(m => m.openCalendarChoice(rerenderHere))),
    linkRow('data-open-timetable', 'books', 'Emploi du temps', 'Tes cours', () => import('./timetable-list.js').then(m => m.openTimetable(rerenderHere)))
  ]);
  const rhythmFold = fold('calendar', 'Mon rythme', null, { 'data-opt-rhythm': '1' });
  // Ordre de cause à effet : horaires (temps libre) → objectifs (part du temps libre) → rappels (calés sur la fin de travail et le coucher).
  rhythmFold.appendChild(el('div', { class: 'cs-card' }, [sub('Organisation'), scheduleHolder, sub('Horaires'), hoursHolder, sub('Objectifs'), goalsHolder, sub('Rappels'), remindersHolder]));
  page.appendChild(rhythmFold);
  // Apparence : mode sombre (par défaut) ou clair, puis palette d'accent (E7 L3b, R11 : « Couleurs » n'est plus un dépliant à part). Rechargement pour tout recolorer d'un coup.
  page.appendChild(fold('sunrise', 'Apparence', () => {
    const cur = prefsNow().theme, pal = prefsNow().palette;
    const seg = (val, label) => el('button', { type: 'button', class: 'pl-seg' + (cur === val ? ' active' : ''), 'aria-pressed': String(cur === val), onclick: async (e) => { const me = e.currentTarget, row = me.parentNode; await savePrefs({ theme: val }); row.querySelectorAll('.pl-seg').forEach(b => { const on = b === me; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }); } }, label);   // D201 : thème appliqué sur place
    return [
      el('div', { class: 'opt-sub' }, 'Thème'),
      el('div', { class: 'pl-scope opt-theme' }, [seg('dark', 'Sombre'), seg('light', 'Clair')]),
      el('div', { class: 'opt-sub' }, 'Couleur'),
      el('div', { class: 'pal-grid', role: 'radiogroup', 'aria-label': 'Palette de couleurs' }, (window.DUPalette?.list || []).map(p => el('button', {
        type: 'button', role: 'radio', class: 'pal-opt' + (p.id === pal ? ' on' : ''), 'aria-checked': String(p.id === pal), 'aria-label': p.label,
        onclick: async () => { if (p.id === pal) return; await savePrefs({ palette: p.id, planColors: {}, planColorsPal: null }); location.reload(); }
      }, [el('span', { class: 'pal-dot', style: `--pc:${p.accent}` }), el('span', { class: 'pal-name' }, p.label)]))),
      el('div', { class: 'cs-hint' }, 'iPhone : réinstalle l’app pour changer son icône.')
    ];
  }));
  // Gamification, Prochaine échéance, Sport : un seul dépliant « Fonctionnalités » (E7 L3b, R11) ; mêmes interrupteurs, mêmes réglages.
  // Fenêtre d'information avec accord explicite (Google Play l'exige avant le service d'accessibilité). Renvoie true si accepté.
  const askConsent = (title, lines, yes) => new Promise((resolve) => {
    const done = (v) => { overlay.remove(); resolve(v); };
    const overlay = el('div', { class: 'gpx-preview-overlay', role: 'dialog', 'aria-label': title }, [
      el('div', { class: 'gpx-preview-modal focus-modal' }, [
        el('h3', {}, title),
        ...lines.map(t => el('p', {}, t)),
        el('button', { type: 'button', class: 'btn primary', style: 'width:100%', onclick: () => done(true) }, yes),
        el('button', { type: 'button', class: 'btn', style: 'width:100%; margin-top: 8px;', onclick: () => done(false) }, 'Non merci')
      ])
    ]);
    document.body.appendChild(overlay);
  });
  // Activation du blocage (interrupteur ou profil Strict) : information, puis permission. Renvoie true si accordée.
  const enableStrict = async () => {
    if (!nativeAvailable()) return false;
    const ios = nativePlatform() === 'ios';
    const agreed = !!localStorage.getItem('dailyup-focus-consent') || (ios
      ? await askConsent('Avant d’activer le blocage', ['Coche DailyUp dans la liste, sinon tu ne pourras plus arrêter le chrono.'], 'J’ai compris, continuer')
      : await askConsent('Autoriser le blocage', ['DailyUp utilise l’accessibilité d’Android pour lire le nom de l’app ouverte pendant ton chrono, et rien d’autre. Rien n’est envoyé.'], 'Accepter'));
    if (!agreed) return false;
    localStorage.setItem('dailyup-focus-consent', '1');
    if (!(await nativeRequest())) {
      showToast({ type: 'xp', icon: 'target', title: 'Blocage non activé', text: ios ? 'Permission non accordée : tu peux réessayer quand tu veux.' : 'Active « DailyUp Focus » dans les réglages d’accessibilité, puis réessaie.' }, 5000);
      return false;
    }
    if (ios) await nativePick();
    return true;
  };
  // Android : exceptions au blocage, dans un panneau avec recherche ; prises en compte au prochain lancement du chrono.
  const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const focusApps = () => {
    const count = el('small', { class: 'mute' }, '');
    const upd = () => { const n = (prefsNow().focus.allowed || []).length; count.textContent = n ? `${n} choisie${n > 1 ? 's' : ''}` : 'Aucune choisie'; };
    upd();
    const open = () => openPanel('Apps autorisées', () => {
      const search = el('input', { type: 'search', class: 'input ap-input', placeholder: 'Rechercher une app', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Rechercher une app' });
      const list = el('div', { style: 'height:45vh; overflow-y:auto;' }, 'Chargement…');
      let rows = [];
      search.addEventListener('input', () => { const q = norm(search.value.trim()); rows.forEach(r => { r.node.style.display = r.key.includes(q) ? 'flex' : 'none'; }); });
      search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });
      nativeListApps().then((found) => {
        const allowed = new Set(prefsNow().focus.allowed || []);
        const apps = [...new Map(found.map(a => [a.id, a])).values()].sort((a, b) => (allowed.has(b.id) - allowed.has(a.id)) || a.name.localeCompare(b.name, 'fr'));
        list.textContent = apps.length ? '' : 'Liste indisponible : ferme puis rouvre.';
        rows = apps.map((app) => {
          const box = el('input', { type: 'checkbox', style: 'width:22px; height:22px; accent-color:var(--accent);', onchange: async () => {
            const set = new Set(prefsNow().focus.allowed || []);
            if (box.checked) set.add(app.id); else set.delete(app.id);
            await savePrefs({ focus: { ...prefsNow().focus, allowed: [...set] } }); upd();
          } });
          box.checked = allowed.has(app.id);
          const node = el('label', { class: 'flex between', style: 'gap:10px; align-items:center; padding:12px 2px; border-bottom:1px solid var(--border);' }, [el('span', {}, app.name), box]);
          list.appendChild(node);
          return { node, key: norm(app.name) };
        });
        search.dispatchEvent(new Event('input'));
      });
      return el('div', { class: 'ap-sheet-body' }, [search, list]);
    });
    return el('button', { type: 'button', class: 'opt-link-row', 'data-focus-apps': '1', onclick: open }, [
      el('span', { html: iconHtml('target') }), el('span', { class: 'opt-link-t' }, [el('b', {}, 'Apps autorisées'), count]), el('span', { class: 'opt-link-go', html: iconHtml('chevr') })
    ]);
  };
  const focusProfiles = (onChange) => {
    const row = el('div', { class: 'flex', style: 'gap:8px; padding: 6px 0;', role: 'group', 'aria-label': 'Profil du Mode Focus' });
    const btns = {};
    for (const [id, p] of Object.entries(PROFILES)) {
      if (p.strict && !nativeAvailable()) continue;
      btns[id] = el('button', { type: 'button', class: 'btn' + (prefsNow().focus.profile === id ? ' primary' : ''), style: 'flex:1', onclick: async () => {
        const strict = p.strict && (prefsNow().focus.strict || await enableStrict());
        const profile = id === 'strict' && nativeAvailable() && !strict ? 'custom' : id;   // permission refusée
        await savePrefs({ focus: { ...prefsNow().focus, awake: p.awake, remind: p.remind, strict, profile } });
        if (!strict) await nativeStop();
        Object.entries(btns).forEach(([k, b]) => b.classList.toggle('primary', k === profile));
        onChange?.();   // « Apps autorisées » ne sert qu'au profil Strict : la liste apparaît ou disparaît
      } }, p.label);
      row.appendChild(btns[id]);
    }
    return row;
  };
  const focusGuide = () => el('details', { class: 'cs-hint', style: 'padding: 6px 0;' }, [
    el('summary', {}, 'Bloquer les autres apps sans app native'),
    el('div', {}, [
      el('p', {}, 'iPhone : Réglages > Concentration > + > Travail.'),
      el('p', {}, 'Android : Réglages > Bien-être numérique > Mode Concentration.')
    ])
  ]);
  const swLine = (key, icon, title, after, isFocus) => {   // isFocus : interrupteur général du Mode Focus (prefs.focus.on)
    const on = isFocus ? prefsNow().focus?.on : prefsNow()[key];
    return el('div', { class: 'flex between opt-sw-line', style: 'align-items:center; padding: 8px 0;' }, [
      el('span', { class: 'opt-sw-label', style: 'display:flex; align-items:center; gap:10px;' }, [el('span', { html: iconHtml(icon) }), el('span', {}, title)]),
      el('button', { type: 'button', class: 'sw' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': title, onclick: async (e) => {
        const b = e.currentTarget;   // D201 : mise à jour sur place, la page ne se redessine pas
        if (isFocus) await savePrefs({ focus: { ...prefsNow().focus, on: !prefsNow().focus.on } }); else await savePrefs({ [key]: !prefsNow()[key] });
        if (isFocus && !prefsNow().focus.on) await nativeStop();
        const v = !!(isFocus ? prefsNow().focus.on : prefsNow()[key]);
        b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v));
        if (after) await after();
        if (key === 'sport') refreshSports();
      } }, [el('span', { class: 'sw-knob' })])
    ]);
  };
  const chronoBlock = () => {
    const box = el('div', {});
    const draw = () => {
      if (!prefsNow().timer) { box.replaceChildren(); return; }
      const os = nativePlatform();
      box.replaceChildren(swLine('focus', 'target', 'Mode Focus pendant le chrono', draw, true), ...(prefsNow().focus?.on ? [
        focusProfiles(draw),
        ...(!os ? [focusGuide()] : []),   // sans app native : le blocage des autres apps est seulement expliqué
        ...(!prefsNow().focus?.strict ? [] : os === 'ios' ? [el('button', { type: 'button', class: 'btn', style: 'width:100%; margin: 6px 0;', onclick: async () => { await nativePick(); } }, 'Apps autorisées (coche DailyUp)')] : []),
        ...(!prefsNow().focus?.strict ? [] : os === 'android' ? [focusApps()] : [])
      ] : []));
    };
    draw();
    return [swLine('timer', 'stopwatch', 'Chronomètre de travail', async () => {
      if (!prefsNow().timer) { await stopTimer().catch(() => {}); await nativeStop(); await loadAll().catch(() => {}); }
      draw();
    }), box];
  };
  page.appendChild(fold('sparkles', 'Fonctionnalités', () => [
    sub('Affichage'),
    swLine('gamify', 'sparkles', 'Gamification'),
    swLine('deadline', 'calendar', 'Prochaine échéance'),
    swLine('sport', 'run', 'Sport', () => recomputeCaracs().catch(() => {})),
    sub('Chrono et Mode Focus'),
    ...chronoBlock()
  ]));
  page.appendChild(profileHolder);   // 5. Sauvegarde (et message après migration)
  loadPrefs().then(() => {   // section Horaires : fin de travail (fin du temps libre) et coucher, par jour
    const hours = (prefsNow().hours || DEFAULT_HOURS()).map(h => ({ ...h }));
    let pending = null;   // enregistrement automatique, comme les interrupteurs (un seul recalcul après le dernier geste)
    const flush = async () => {
      if (!pending) return;
      clearTimeout(pending); pending = null;
      await savePrefs({ hours });
      await recomputeCaracs().catch(() => {});
      await loadAll().catch(() => {});
    };
    const saveHours = () => { clearTimeout(pending); pending = setTimeout(flush, 700); };
    window.addEventListener('pagehide', flush, { once: true });
    hoursHolder.appendChild(el('div', { 'data-opt-hours': '1' }, [
      hoursEditor(hours, saveHours),
      el('div', { class: 'cs-hint' }, 'La fin de travail fixe tes objectifs ; le coucher, le sommeil. Enregistré automatiquement.')
    ]));
  }).catch(() => {});
  renderCaracsSettings(goalsHolder, false, { embedded: true }).catch(() => {});   // section Objectifs
  try { renderMyFormation(formationHolder, { embedded: true }); } catch (e) { /* vue indisponible : le reste des Options reste utilisable */ }   // section Ma formation (E6.5b)
  try { renderProfileSections(profileHolder, { remindersInto: remindersHolder }); } catch (e) { /* rappels / sauvegarde indisponibles */ }   // Rappels (dans Mon rythme) et dépliant Sauvegarde

  // Tutoriel : carte toujours visible, juste sous les dépliants, avec son logo.
  if (IS_ADMIN) page.appendChild(el('button', { type: 'button', class: 'card mb-3 opt-pref opt-tuto', onclick: () => startOnboarding() }, [
    el('div', { class: 'opt-pref-t' }, [
      el('span', { class: 'opt-pico', html: iconHtml('sparkles') }),
      el('div', {}, [el('b', {}, 'Relancer le tutoriel'), el('small', { class: 'mute', style: 'display:block' }, 'Sans perdre tes données')])
    ]),
    el('span', { class: 'opt-tuto-go', html: iconHtml('chevr') })
  ]));
  page.appendChild(el('div', { class: 'dim text-xs mt-5', style: 'text-align:center; padding-top: 12px; border-top: 1px solid var(--border);' }, `DailyUp v${APP_VERSION}`));
  root.appendChild(page);
}
