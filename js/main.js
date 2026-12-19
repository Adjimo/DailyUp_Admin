// Point d'entrée : splash et initialisation
import { dbGet, dbPut } from './core/db.js';
import { initTapFeedback } from './ui/tap-feedback.js';
import { initRangeGuard } from './ui/range-guard.js';
import { ghostBefore, thresholdLabel } from './core/thresholds.js';
import { loadThresholds } from './core/thresholds-load.js';
import { integrateAugustData, maybeAutoBackup, showWeekReportIfDue, startReminderLoop, weeklyXpCheck } from './features/backup.js';
import { recomputeCaracs } from './features/caracs.js';
import { ensureTodo } from './features/todo.js';
import { applyPendingPenalties, setPenaltiesStart } from './features/penalties.js';
import { backupReminder, ensurePersistentStorage } from './features/storage.js';
import { recomputeAutoQuests } from './features/quests.js';
import { initSeed, loadAll } from './features/seed.js';
import { migrateSleepCounter } from './features/weekly-goals.js';
import { recomputeAllRecords, recomputeAllXp } from './pages/sport.js';
import { applyPrefsToShell, loadPrefs } from './features/prefs.js';
import { startOnboarding } from './pages/onboarding.js';
import { prefsNow } from './features/prefs.js';
import { showToast, initPressFeedback } from './ui/helpers.js';
import { autoEnhanceSelects } from './ui/sheet.js';
import { hydrateStaticIcons } from './ui/icons.js';
import { initSwipeNav, navigate } from './ui/router.js';
import { IS_ADMIN, State } from './core/state.js';
import { initJoinDate } from './core/join.js';
import { loadFlags, xpEngineOn } from './core/flags.js';
import { loadCalendar } from './core/calendar-load.js';
import { loadTimetable } from './features/timetable-load.js';
import { migrationNotice } from './features/migration-notice.js';
import { showWhatsNewIfDue } from './pages/whatsnew.js';
import { initFocus, persistFocusApps, restoreFocusApps } from './features/focus.js';
import { showFocusReturn } from './pages/focus-return.js';

export function showSplash() {
  const splash = document.getElementById('splash');
  const content = splash.querySelector('.splash-content');
  // Version administrateur : « DailyUp Administrateur » au lancement (seul IS_ADMIN, dans core/state.js, distingue les deux builds).
  if (IS_ADMIN && !content.querySelector('.splash-admin')) {
    const sub = document.createElement('div');
    sub.className = 'splash-admin';
    sub.textContent = 'Administrateur';
    content.querySelector('.splash-title')?.after(sub);
    document.title = 'DailyUp Administrateur';
  }
  setTimeout(() => content.classList.add('show'), 50);
  setTimeout(() => splash.classList.add('fade-out'), 900);
  setTimeout(() => splash.classList.add('hidden'), 1300);
  splash.addEventListener('click', () => {
    splash.classList.add('fade-out');
    setTimeout(() => splash.classList.add('hidden'), 250);
  });
}

export async function init() {
  initRangeGuard();   // D194 : curseurs saisis par leur bouton seulement
  initTapFeedback();      // E7 L1 (R8) : cercle de retour à chaque appui
  hydrateStaticIcons();   // icônes SVG du pack Orion pour les emplacements statiques
  showSplash();
  await loadTimetable();   // E5.3 : meta.timetable en mémoire AVANT les préférences (le programme de colles choisi y est validé)
  await loadPrefs();
  applyPrefsToShell();
  initFocus(showFocusReturn);
  restoreFocusApps().then((back) => { if (!back) persistFocusApps(); });   // réinstallation : apps autorisées du Focus remises ; sinon copie de sécurité à jour   // Mode Focus : sorties de l'app pendant le chrono
  const joinDate = await initJoinDate();   // avant initSeed : distingue une nouvelle installation d'une installation existante
  await initSeed();
  await loadFlags();   // après la migration : meta.flags (moteur d'XP désactivé en v4)
  await loadThresholds();   // E5.2 : meta.thresholds en mémoire AVANT loadAll (qui filtre les jours fantômes) ; absent → valeurs d'avant
  await loadCalendar();   // E5.1 : meta.calendar en mémoire (absent → valeurs d'avant)
  setPenaltiesStart(joinDate);             // malus et caractéristiques partent de max(1er septembre, arrivée)
  await loadAll();
  ensurePersistentStorage().catch(() => {});

  // Bascule « données fantômes » : une seule fois, on recalcule XP, niveaux et
  // records en ignorant tout ce qui précède ghostBefore() (rien n'est supprimé).
  // Le recalcul global ne tourne qu'une seule fois (installation sans flag). Quand ghostBefore()
  // recule (1er sept. → 15 août), c'est integrateAugustData() qui s'en charge, sans tout refaire.
  const ghostFlag = await dbGet('meta', 'ghostCutoffApplied');
  if (!ghostFlag?.value) {
    try {
      if (xpEngineOn()) await recomputeAllXp();
      await recomputeAllRecords();
      await dbPut('meta', { key: 'ghostCutoffApplied', value: ghostBefore() });
      await dbPut('meta', { key: 'augustIntegrated', value: true });   // déjà inclus dans ce recalcul
      await loadAll();
    } catch (err) { console.error('Ghost recompute failed', err); }
  }
  try {
    const aug = await integrateAugustData();
    if (aug) showToast({ type: 'xp', title: `Données du ${thresholdLabel(ghostBefore())} intégrées`, text: 'Historique mis à jour.' }, 7000);
  } catch (err) { console.error('August integration failed', err); }
  await migrateSleepCounter();
  await recomputeAutoQuests();

  // Applique les malus/bonus pour les jours/semaines déjà passés depuis la rentrée.
  await applyPendingPenalties();
  await loadAll();
  // Migration abandonnée : on le dit au démarrage (la carte du profil reste affichée), données intactes.
  const mig = State.migration?.status === 'abandoned' ? migrationNotice({ status: 'abandoned' }) : null;
  if (mig) showToast({ title: mig.title, text: 'Tes données sont intactes. Exporte-les (Accueil, Sauvegarde).' }, 9000);
  try { await weeklyXpCheck(); } catch (err) { console.error('Weekly check failed', err); }

  // To-do du Planning : génération de la semaine et report des éléments non cochés.
  await ensureTodo();

  // Caractéristiques : recalcul des semaines closes uniquement (jamais de valeur provisoire).
  await recomputeCaracs().catch(err => console.error('Caracs failed', err));

  // Sauvegarde automatique : 1× par jour au premier lancement.
  // Silencieuse : on ne notifie que si elle a réellement créé un snapshot.
  maybeAutoBackup().catch(() => {});

  document.getElementById('app').classList.remove('hidden');
  document.getElementById('tabbar').classList.remove('hidden');

  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => {
      if (t.dataset.route === State.currentRoute) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }   // déjà sur cet onglet : on remonte, sans redessiner la page (évite le clignotement)
      navigate(t.dataset.route);
    });
  });

  initSwipeNav();
  initPressFeedback();
  autoEnhanceSelects();
  navigate('home');
  if (!prefsNow().onboarded) setTimeout(startOnboarding, 300);   // tutoriel d'inscription, une seule fois
  // Rappel d'export JSON (au plus une fois par jour), après les autres notifications de lancement.
  setTimeout(async () => {
    const r = await backupReminder().catch(() => null);
    if (r) showToast({ type: 'xp', title: r.title, text: r.text }, 6000);
  }, 7000);
  startReminderLoop();
  // Nouveautés d'abord (une seule fois par version), puis le bilan hebdomadaire s'il est dû.
  setTimeout(async () => {
    await showWhatsNewIfDue().catch(() => {});
    await showWeekReportIfDue().catch(() => {});
  }, 1200);
}

document.addEventListener('DOMContentLoaded', init);
