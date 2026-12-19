// Mode Focus (PWA) — pendant le chronomètre de travail : écran gardé allumé, détection des sorties de l'application,
// message à chaque retour et bilan en fin de session. UNE PWA NE PEUT PAS bloquer les autres apps du téléphone :
// c'est un blocage « souple » (conscience + statistiques). Le blocage natif (iOS Screen Time / Android) exige une app
// native (Capacitor) : voir PROMPT_SUIVANT_FOCUS.md. Données : meta.focusSession, uniquement dans l'appareil.
import { dbGet, dbPut } from '../core/db.js';
import { prefsNow, savePrefs } from './prefs.js';

const KEY = 'focusSession', MIN_AWAY = 5;   // une sortie de moins de 5 s (notification, geste) n'est pas comptée
export const FOCUS_DEFAULTS = { on: false, awake: true, remind: true, profile: 'moderate', strict: false, allowed: [] };
// Profils : préréglages des sous-réglages. « strict » demande en plus le blocage natif (si l'app native est installée).
export const PROFILES = {
  light: { label: 'Léger', awake: false, remind: false, strict: false },
  moderate: { label: 'Modéré', awake: true, remind: true, strict: false },
  strict: { label: 'Strict', awake: true, remind: true, strict: true }
};
// Pont natif FACULTATIF : plugin Capacitor « DailyUpFocus » (à écrire : iOS Screen Time, Android service d'accessibilité).
// Absent dans la PWA : tout reste inactif et l'option est seulement expliquée dans Options.
let _pl = null;
const plugin = () => { try { const c = window.Capacitor; if (!_pl && c) _pl = c.Plugins?.DailyUpFocus || (c.isPluginAvailable?.('DailyUpFocus') && c.registerPlugin?.('DailyUpFocus')) || null; } catch { _pl = null; } return _pl; };   // pas de bundler : le pont natif remplit Capacitor.Plugins
export const nativeAvailable = () => !!plugin();
export const nativePlatform = () => (plugin() ? window.Capacitor.getPlatform?.() || '' : '');   // 'ios' | 'android' | ''
// Apps toujours autorisées (non retirables) ; le reste est bloqué par défaut. `allowed` = exceptions choisies par l'utilisateur.
export const ALWAYS_ALLOWED = ['phone', 'messages', 'maps', 'music', 'emergency'];
// Permission (service d'accessibilité Android / autorisation Screen Time iOS) : demandée seulement quand l'utilisateur active « Bloquer les autres apps ».
export async function nativeRequest() { try { const ok = !!(await plugin()?.requestPermission())?.granted; if (ok) await restoreFocusApps(); return ok; } catch { return false; } }
// Mémoire des apps autorisées : copie hors de l'app (Android), remise automatiquement après une réinstallation (liste vide) dès que l'app est relancée / le blocage autorisé.
export async function persistFocusApps() { try { await plugin()?.persistAllowed?.({ packages: focusCfg().allowed || [] }); } catch {} }
export async function restoreFocusApps() {
  try {
    const p = plugin();
    if (!p?.restoreAllowed || nativePlatform() !== 'android' || (focusCfg().allowed || []).length) return false;
    const saved = (await p.restoreAllowed())?.packages || [];
    if (!saved.length) return false;
    const installed = new Set((await nativeListApps()).map(a => a.id));
    const keep = installed.size ? saved.filter(id => installed.has(id)) : saved;   // on ne remet que les apps présentes sur le téléphone
    if (!keep.length) return false;
    await savePrefs({ focus: { ...prefsNow().focus, allowed: keep } });
    return true;
  } catch { return false; }
}
export const nativePick = async () => { try { return await plugin()?.pickApps?.(); } catch { return null; } };   // iOS : sélecteur système des apps autorisées
export const nativeListApps = async () => { try { return (await plugin()?.listApps?.())?.apps || []; } catch { return []; } };   // Android
export const nativePause = async (minutes = 5) => { try { await plugin()?.emergencyPause({ minutes }); return true; } catch { return false; } };
// Couleurs du thème choisi, converties en #rrggbb pour l'écran de blocage natif.
function themeColors() {
  const css = getComputedStyle(document.body), ctx = document.createElement('canvas').getContext('2d'), out = {};
  for (const [k, name] of [['bg', '--bg-0'], ['text', '--text'], ['dim', '--text-dim'], ['accent', '--accent']]) {
    ctx.fillStyle = '#000'; ctx.fillStyle = css.getPropertyValue(name).trim();
    if (ctx.fillStyle.startsWith('#') && css.getPropertyValue(name).trim()) out[k] = ctx.fillStyle;
  }
  return out;
}
async function nativeStart() { try { const c = focusCfg(); if (c.strict && plugin()) await plugin().start({ always: ALWAYS_ALLOWED, allowed: c.allowed || [], emergencyMinutes: 5, theme: themeColors() }); } catch {} }
export async function nativeStop() { try { await plugin()?.stop(); } catch {} }
export const focusCfg = () => ({ ...FOCUS_DEFAULTS, ...(prefsNow().focus || {}) });
export const focusOn = () => focusCfg().on === true;
// Pause d'urgence : l'heure de fin est gardée dans la session (le bouton la retrouve après un changement d'écran).
export const blockingOn = () => focusOn() && focusCfg().strict && nativeAvailable();
export async function focusPause(minutes = 5) {
  if (!(await nativePause(minutes))) return 0;
  const s = await getSession(), until = Date.now() + minutes * 60000;
  if (s) await putSession({ ...s, pausedUntil: until });
  return until;
}
export const focusPausedUntil = async () => (await getSession())?.pausedUntil || 0;
// iOS : la minuterie native ne tourne pas quand l'app est en arrière-plan. Une pause terminée est donc relancée ici (Android gère seul).
export async function focusResume() {
  const s = await getSession();
  if (!s?.pausedUntil || s.pausedUntil > Date.now() || nativePlatform() !== 'ios') return;
  delete s.pausedUntil; await putSession(s); await nativeStart();
}

const getSession = async () => { const v = (await dbGet('meta', KEY))?.value; return v && v.start ? v : null; };
const putSession = (v) => dbPut('meta', { key: KEY, value: v });

let wake = null;
async function holdScreen() {
  try { if (focusCfg().awake && 'wakeLock' in navigator && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { wake = null; }
}
const freeScreen = () => { try { wake?.release(); } catch {} wake = null; };

// Appelé au démarrage du chrono (timer.js) : ouvre la session Focus si le mode est activé.
export async function focusBegin() {
  if (!focusOn()) return;
  await putSession({ start: new Date().toISOString(), hiddenAt: null, leaves: [] });
  await holdScreen(); await nativeStart();
}
// Appelé à l'arrêt du chrono : ferme la session et renvoie le bilan { leaves, awaySeconds } (null si le mode était inactif).
export async function focusEnd() {
  const s = await getSession(); freeScreen(); await nativeStop();
  if (!s) return null;
  await putSession(null);
  const res = { leaves: s.leaves.length, awaySeconds: s.leaves.reduce((a, l) => a + l.away, 0) };
  try { await addHistory({ start: s.start, end: new Date().toISOString(), ...res }); } catch {}
  return res;
}
// Historique des sessions (meta.focusHistory, 200 dernières) : reste dans l'appareil et suit l'export / import JSON (toute la table meta).
const HKEY = 'focusHistory';
export const getHistory = async () => { const v = (await dbGet('meta', HKEY))?.value; return Array.isArray(v) ? v : []; };
async function addHistory(h) { await dbPut('meta', { key: HKEY, value: [...(await getHistory()), h].slice(-200) }); }
// Résumé pour Stats : sessions, sessions sans sortie, sorties totales, temps passé ailleurs.
export async function focusSummary() {
  const h = await getHistory();
  return { sessions: h.length, clean: h.filter(x => !x.leaves).length, leaves: h.reduce((a, x) => a + x.leaves, 0), awaySeconds: h.reduce((a, x) => a + x.awaySeconds, 0) };
}
// Branche les écouteurs (une fois, au démarrage). onReturn({ away, leaves, awaySeconds }) est appelé au retour dans l'app.
export function initFocus(onReturn) {
  document.addEventListener('visibilitychange', async () => {
    let s = await getSession(); if (!s || !focusOn()) return;
    if (document.visibilityState === 'hidden') {
      if (!s.hiddenAt) { s.hiddenAt = new Date().toISOString(); await putSession(s); }
      freeScreen();
      return;
    }
    await holdScreen(); await focusResume(); s = (await getSession()) || s;
    if (!s.hiddenAt) return;
    const away = Math.round((Date.now() - new Date(s.hiddenAt).getTime()) / 1000); s.hiddenAt = null;
    if (away >= MIN_AWAY) { s.leaves.push({ at: new Date().toISOString(), away }); await putSession(s); if (focusCfg().remind && !blockingOn()) onReturn?.({ away, leaves: s.leaves.length, awaySeconds: s.leaves.reduce((a, l) => a + l.away, 0) }); }
    else await putSession(s);
  });
  // Filet de sécurité : au lancement, si AUCUN chrono n'est en cours, on lève tout blocage natif resté actif (app tuée, chrono arrêté ailleurs, Focus désactivé).
  (async () => {
    const timer = (await dbGet('meta', 'workTimer'))?.value;
    const s = await getSession();
    if (!timer?.start || !s || !focusOn()) { await nativeStop(); if (s && !timer?.start) await putSession(null); }
    else { holdScreen(); await focusResume(); }
  })().catch(() => {});   // session reprise après fermeture de l'app
}
export const awayText = (sec) => sec < 90 ? `${sec} s` : `${Math.round(sec / 60)} min`;

// Icône du lanceur Android assortie à la palette (sans effet ailleurs).
export function nativeIcon(palette) { try { if (window.Capacitor?.getPlatform?.() === 'android') plugin()?.setIcon?.({ palette })?.catch?.(() => {}); } catch { /* pont absent */ } }
