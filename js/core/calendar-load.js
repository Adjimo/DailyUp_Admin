// Chargement du calendrier (meta.calendar) en mémoire — E5.1. Lecture seule : aucune écriture ici.
// Absent ou invalide → valeurs par défaut (anciennes constantes), le calendrier actif ne change pas de comportement.
import { dbAll, dbGet, dbPut } from './db.js';
import { resetCalendar, setCalendar, getCalendar, validateCalendar, hasPrepaPeriods, withPrepaPeriods, withoutPrepaPeriods, carryPrepaPeriods, PREPA_CONCOURS_FORMATIONS } from './calendar.js';
import { buildCalendarFromPreset } from './calendar-presets.js';

export async function loadCalendar() {
  let raw = null;
  try { raw = (await dbGet('meta', 'calendar'))?.value || null; } catch { raw = null; }
  if (!raw) { resetCalendar(); return { source: 'default', problems: [] }; }
  const r = setCalendar(raw);
  if (!r.ok) { resetCalendar(); return { source: 'default', problems: r.problems }; }
  return { source: 'meta', problems: [] };
}

// E5.5 — Choix d'un préréglage de calendrier. SEULEMENT pour un profil sans historique : changer les vacances d'un profil qui a déjà des notes
// recalculerait son passé (décision 1 : jamais de recalcul du passé). Un refus n'écrit RIEN et ne change pas le calendrier actif.
// Renvoie { ok, calendar } ou { ok:false, reason: 'invalid' | 'history' | 'write', problems }.
const HISTORY_STORES = ['caracHistory', 'completions', 'activities', 'workLog'];
// D84 (option A) : une ligne `completions` à zéro (actualValue 0 ET xp 0) est écrite par l'app elle-même au premier lancement (recomputeAutoQuests) ;
// elle ne change aucune note (la Discipline traite « ligne à zéro » comme « pas de ligne ») : elle ne compte donc pas comme un historique.
// Prudence : seule une ligne qui dit EXPLICITEMENT actualValue 0 et xp 0 est ignorée ; une ligne incomplète ou illisible compte comme un historique.
const isZeroCompletion = (c) => !!c && c.actualValue === 0 && c.xp === 0;
export async function hasHistory() {
  for (const s of HISTORY_STORES) {
    try {
      const rows = await dbAll(s);
      if (s === 'completions' ? rows.some(c => !isZeroCompletion(c)) : rows.length) return true;
    } catch { return true; }   // lecture impossible : par prudence, comme s'il y en avait
  }
  return false;
}
export async function applyCalendarPreset(id, opts, { force = false } = {}) {
  const b = buildCalendarFromPreset(id, opts);
  if (!b.ok) return { ok: false, reason: 'invalid', problems: b.problems };
  // Changer de zone garde les périodes de prépa (révisions, concours…) déjà présentes dans la sauvegarde ; sans elles, rien n'est ajouté.
  if (/^zone-/.test(String(id)) && hasPrepaPeriods(getCalendar())) {
    const merged = carryPrepaPeriods(b.calendar, getCalendar());
    if (validateCalendar(merged).ok) b.calendar = merged;
  }
  if (!force && await hasHistory()) return { ok: false, reason: 'history', problems: [] };
  try { await dbPut('meta', { key: 'calendar', value: b.calendar }); } catch { return { ok: false, reason: 'write', problems: [] }; }
  const r = setCalendar(b.calendar);
  return r.ok ? { ok: true, calendar: b.calendar } : { ok: false, reason: 'invalid', problems: r.problems };
}

// Filière choisie → périodes de prépa dans meta.calendar : ajoutées pour une filière de PREPA_CONCOURS_FORMATIONS, retirées sinon.
// Seulement sans historique (changer le calendrier d'un profil avec notes recalculerait son passé). Renvoie true si le calendrier a changé.
export async function syncPrepaCalendar(formationId) {
  try {
    if (await hasHistory()) return false;
    const cur = getCalendar(), want = PREPA_CONCOURS_FORMATIONS.includes(formationId);
    if (want === hasPrepaPeriods(cur)) return false;
    const next = want ? withPrepaPeriods(cur) : withoutPrepaPeriods(cur);
    if (!validateCalendar(next).ok) return false;
    await dbPut('meta', { key: 'calendar', value: next });
    return setCalendar(next).ok;
  } catch { return false; }
}
