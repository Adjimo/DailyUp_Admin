// Export / import JSON, sauvegarde automatique, rappels
import { nextWeekKey, prevWeekKey, todayKey, weekDateKeys, weekKey, weekStartDate } from '../core/dates.js';
import { dailyGoalHours, makeGoalCtx, questGoalHours } from './work-goals.js';
import { dbAll, dbAllLive, dbClear, dbDelete, dbGet, dbPut } from '../core/db.js';
import { augustEnd, ghostBefore } from '../core/thresholds.js';
import { State } from '../core/state.js';
import { awardXp } from '../core/xp.js';
import { xpEngineOn } from '../core/flags.js';
import { activityXp } from './gpx.js';
import { PENALTIES_START, applyPendingPenalties, applyXpDelta, arePenaltiesActive, computeWeekPenalties, dailyWorkMalusXp, getMalusExcuses } from './penalties.js';
import { computeCountXp, computeHoursXp, recomputeAutoQuests } from './quests.js';
import { loadAll } from './seed.js';
import { runsGoalFor } from './weekly-goals.js';
import { SUBJECTS, computeWorkXp } from './work.js';
import { recomputeAllRecords, recomputeAllXp } from '../pages/sport.js';
import { el, escapeHtml, showToast, onAction } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { markExport } from './storage.js';
import { bedLabelFor, bedMinFor, prefsNow } from './prefs.js';
import { DAY_LABELS, workEndMinFor } from './planning.js';
import { isRestDay } from '../core/calendar.js';
import { askConfirm } from '../ui/sheet.js';

// Construit le snapshot complet de l'app (utilisé par export et backup auto).
// `backups` lui-même est volontairement EXCLU pour éviter la récursion.
export async function buildSnapshot() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: await dbAll('profile'),
    quests: await dbAll('quests'),
    completions: await dbAll('completions'),
    activities: await dbAll('activities'),
    workLog: await dbAll('workLog'),
    exams: await dbAll('exams'),
    schedule: await dbAll('schedule'),
    records: await dbAll('records'),
    meta: await dbAll('meta'),
    planOverrides: await dbAll('planOverrides'),
    planTodo: await dbAll('planTodo'),
    caracHistory: await dbAll('caracHistory')
  };
}

// Enregistre un fichier texte. Dans l'app Android (APK) le téléchargement par lien ne marche pas : on écrit le fichier puis on ouvre le menu
// de partage du téléphone (Enregistrer dans Drive / Fichiers, envoyer…). Sur le web : téléchargement classique.
// Dernier recours (aucune méthode ne marche) : le contenu s'affiche pour être copié, les données ne sont donc jamais bloquées.
function nativePlugin(name) {
  try {
    const c = window.Capacitor; if (!c?.isNativePlatform?.()) return null;
    return c.registerPlugin?.(name) || c.Plugins?.[name] || null;   // registerPlugin : marche sans bundler, pour tout plugin natif installé
  } catch { return null; }
}
const isCancel = (e) => /cancel|dismiss|abort/i.test(String(e?.message || e?.name || e));

function showCopyFallback(name, text, reason) {
  document.getElementById('export-fallback')?.remove();
  const ta = el('textarea', { readonly: '', style: 'width:100%;height:42vh;font:12px monospace;background:var(--bg-0);color:var(--text);border:1px solid var(--border-strong);border-radius:10px;padding:8px;' });
  ta.value = text;
  const close = () => ov.remove();
  const copy = async () => { try { await navigator.clipboard.writeText(text); } catch { ta.focus(); ta.select(); try { document.execCommand('copy'); } catch {} } showToast({ type: 'xp', title: 'Copié', text: 'Colle-le dans un fichier ou un message à toi-même.' }, 2500); };
  const ov = el('div', { id: 'export-fallback', style: 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;' }, [
    el('div', { style: 'width:100%;background:var(--bg-2);border-radius:16px 16px 0 0;padding:16px;max-height:90vh;overflow:auto;' }, [
      el('div', { style: 'font-weight:600;margin-bottom:4px;' }, 'Sauvegarde : copie manuelle'),
      el('div', { class: 'dim text-xs', style: 'margin-bottom:8px;' }, `${name} — l'enregistrement automatique a échoué${reason ? ` (${reason})` : ''}. Copie le texte puis colle-le dans un fichier.`),
      ta,
      el('div', { style: 'display:flex;gap:8px;margin-top:10px;' }, [
        el('button', { class: 'btn primary', style: 'flex:1;justify-content:center;', onclick: copy }, 'Copier'),
        el('button', { class: 'btn', style: 'flex:1;justify-content:center;', onclick: close }, 'Fermer')
      ])
    ])
  ]);
  document.body.appendChild(ov);
}

async function saveTextFile(name, text) {
  let why = '';
  const OWN = nativePlugin('DailyUpFocus');   // notre propre plugin natif (déjà utilisé par le mode Focus) : écrit le fichier et ouvre le partage
  if (OWN) {
    try { await OWN.shareFile({ name, text }); return true; }
    catch (e) { if (isCancel(e)) return true; why = 'partage : ' + String(e?.message || e); console.warn('export DailyUpFocus', e); }
  }
  const FS = nativePlugin('Filesystem'), SH = nativePlugin('Share');
  if (FS && SH) {
    try {
      const w = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await SH.share({ title: name, dialogTitle: 'Enregistrer la sauvegarde', files: [w.uri] });
      return true;
    } catch (e) { if (isCancel(e)) return true; why = (why ? why + ' ; ' : '') + String(e?.message || e); console.warn('export natif', e); }
  } else if (window.Capacitor?.isNativePlatform?.() && !why) why = 'plugin d’export absent : reconstruis l’APK';
  try {   // partage de fichier du navigateur, quand il existe
    const f = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: name }); return true; }
  } catch (e) { if (isCancel(e)) return true; why = why || String(e?.message || e); }
  if (!window.Capacitor?.isNativePlatform?.()) {   // navigateur : téléchargement classique
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (e) { why = why || String(e?.message || e); }
  }
  showCopyFallback(name, text, why);
  return true;   // les données sont affichées : rien n'est perdu
}

export async function exportData() {
  try {
    const data = await buildSnapshot();
    const ok = await saveTextFile(`dailyup-backup-${todayKey()}.json`, JSON.stringify(data, null, 2));
    if (ok) await markExport();
  } catch (e) {
    showToast({ type: 'err', title: 'Export impossible', text: String(e?.message || e) }, 6000);
  }
}

// Sauvegarde auto au premier lancement de la journée. Stockée en IndexedDB
// (store `backups`), garde les 7 dernières. Idempotent : si une sauvegarde
// du jour existe déjà, ne fait rien.
export async function maybeAutoBackup() {
  try {
    const today = todayKey();
    const existing = await dbGet('backups', today);
    if (existing) return { skipped: true };

    const snapshot = await buildSnapshot();
    const json = JSON.stringify(snapshot);
    await dbPut('backups', { date: today, json, size: json.length, createdAt: new Date().toISOString() });

    // Garde les 7 dernières sauvegardes.
    const all = (await dbAll('backups')).filter(b => /^\d{4}-\d{2}-\d{2}$/.test(b.date));   // l'instantané pre-v4-… n'est jamais élagué
    all.sort((a, b) => b.date.localeCompare(a.date));
    for (let i = 7; i < all.length; i++) {
      await dbDelete('backups', all[i].date);
    }
    await dbPut('meta', { key: 'lastAutoBackup', value: today });
    return { created: true, date: today, size: json.length };
  } catch (err) {
    return { error: err.message };
  }
}

// Télécharge un backup automatique précédemment stocké.
export async function downloadAutoBackup(date) {
  const b = await dbGet('backups', date);
  if (!b) return false;
  return saveTextFile(`dailyup-backup-${date}.json`, b.json);
}

export async function onImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (!(await askConfirm({ title: 'Remplacer tes données ?', text: 'Importer va REMPLACER toutes tes données actuelles.', confirmLabel: 'Importer', danger: true }))) { try { e.target.value = ''; } catch { /* sans conséquence */ } return; }
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data.version) throw new Error('Fichier invalide');
    for (const store of ['profile', 'quests', 'completions', 'activities', 'workLog', 'exams', 'schedule', 'records', 'meta', 'planOverrides', 'planTodo', 'caracHistory']) {
      await dbClear(store);
      const items = data[store] || [];
      for (const it of items) await dbPut(store, it);
    }
    showToast({ type: 'xp', icon: 'check', title: 'Importé', text: 'Rechargement…' }, 1500);
    setTimeout(() => location.reload(), 1500);
  } catch (err) {
    showToast({ type: 'err', title: 'Erreur', text: err.message }, 4000);
  }
}

// BILAN DE FIN DE SEMAINE
// meta `weekReportSeen` : dernière semaine dont le bilan a été affiché.
export async function buildWeekReport(wk) {
  const pen = await computeWeekPenalties(wk);
  const [quests, completions, sched, excuses] = await Promise.all([
    dbAll('quests'), dbAll('completions'), dbAll('schedule'), getMalusExcuses()
  ]);
  // Malus quotidiens du travail (jours évalués, à partir de PENALTIES_START).
  const gctx = await makeGoalCtx();
  let dailyMalus = 0;
  const today = todayKey();
  for (const dk of weekDateKeys(wk)) {
    if (dk >= today || dk < PENALTIES_START) continue;
    const goalHours = await dailyGoalHours(dk, gctx);
    dailyMalus += dailyWorkMalusXp(await dbGet('workLog', dk), goalHours);
  }
  const bonusXp = pen.bonuses.reduce((a, b) => a + b.xp, 0);
  const malusTotal = dailyMalus + pen.malusXp + pen.selfXp;
  const net = pen.weekXp - malusTotal + bonusXp;
  const list = quests.map(q => {
    const c = completions.find(x => x.questId === q.id && x.weekKey === wk);
    const ratio = c?.ratio || 0;
    return { q, ratio, ok: ratio >= 1, excused: !!excuses[`${wk}|${q.id}`], bonus: pen.bonuses.find(b => b.questId === q.id)?.xp || 0 };
  }).sort((a, b) => (a.q.category === 'main' ? 0 : 1) - (b.q.category === 'main' ? 0 : 1));
  return { wk, gained: pen.weekXp, dailyMalus, weeklyMalus: pen.malusXp, selfMalus: pen.selfXp, bonusXp, malusTotal, net, list, okCount: list.filter(x => x.ok).length };
}

export async function showWeekReport(wk) {
  const r = await buildWeekReport(wk);
  const prev = await buildWeekReport(prevWeekKey(wk));
  const ws = weekStartDate(wk);
  const we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
  const fd = (d) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  const hasPrev = prev.list.some(x => x.ratio > 0);
  const dOk = r.okCount - prev.okCount;
  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  const rows = r.list.map(x => `
    <div class="rg-row wr-quest">
      <span class="wr-ico">${x.q.icon ? iconHtml(x.q.icon) : '•'}</span>
      <span class="rg-reason">${escapeHtml(x.q.title)}${x.excused ? ' <span class="dim text-xs">(justifiée)</span>' : ''}</span>
      <span class="mono text-xs ${x.ok ? 'wr-ok' : 'wr-ko'}">${Math.round(x.ratio * 100)}% ${iconHtml(x.ok ? 'tick' : 'close')}</span>
    </div>`).join('');
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('chart')}</span><span>Bilan · ${fd(ws)} – ${fd(we)}</span></div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px; overflow-y: auto;">
      <div class="wr-title">Objectifs de la semaine · ${r.okCount}/${r.list.length} réussis</div>
      <div class="rg-list">${rows}</div>
      <div class="wr-title">Vs semaine précédente</div>
      ${hasPrev ? `<div class="rg-row" style="margin-top:6px;"><span class="rg-reason">Objectifs réussis</span><span class="mono text-xs">${prev.okCount} → ${r.okCount} (${sign(dOk)})</span></div>`
        : '<div class="dim text-xs">Pas de semaine précédente à comparer.</div>'}
      <button class="btn primary sm mt-3 wr-close" style="width:100%;">Fermer</button>
    </div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  modal.querySelector('.gpx-preview-close').addEventListener('click', close);
  modal.querySelector('.wr-close').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
}

// Au lancement : si la semaine précédente vient d'être évaluée et que son bilan n'a pas été vu.
// ── Vérification hebdomadaire de l'XP ────────────────────────────────────────
// computeExpectedXp() : recalcule, SANS rien écrire, l'XP totale attendue d'après les
// données (activités, travail, complétions, malus/bonus déjà appliqués). Même logique que
// recomputeAllXp(), mais en lecture seule.
export async function computeExpectedXp() {
  const gctx = await makeGoalCtx();
  let total = 0;
  for (const a of await dbAllLive('activities')) total += activityXp(a, a.type || 'footing').xp || 0;
  for (const l of await dbAllLive('workLog')) {
    const totalMin = Object.values(l.bySubject || {}).reduce((s, m) => s + m, 0);
    if (totalMin > 0) total += computeWorkXp(totalMin, l.goalHours || 0).xp || 0;
  }
  const quests = await dbAll('quests');
  for (const c of await dbAllLive('completions')) {
    const q = quests.find(x => x.id === c.questId);
    if (!q) continue;
    const value = c.actualValue || 0;
    total += (q.type === 'weekly-hours'
      ? computeHoursXp(value, await questGoalHours(q, c.weekKey, gctx))
      : computeCountXp(value, q.id === 'wq-runs' ? await runsGoalFor(c.weekKey, q) : q.goalCount)).xp || 0;
  }
  if (arePenaltiesActive()) {
    // Malus quotidiens déjà appliqués (jusqu'à lastDailyPenalty inclus).
    const lastDaily = (await dbGet('meta', 'lastDailyPenalty'))?.value || '';
    const sched = await dbAll('schedule');
    for (const l of await dbAllLive('workLog')) {
      // Comme applyPendingPenalties : le jour PENALTIES_START lui-même n'est jamais évalué (le curseur démarre le lendemain).
      if (!l.date || l.date <= PENALTIES_START || l.date > lastDaily) continue;
      total -= dailyWorkMalusXp(l, await dailyGoalHours(l.date, gctx));
    }
    // Jours planifiés sans aucune saisie (malus sur 0 XP gagné = 0) : rien à retirer.
    // Malus / rigueur / bonus des semaines déjà évaluées.
    const lastWeekly = (await dbGet('meta', 'lastWeeklyPenalty'))?.value || '';
    const startWk = weekKey(new Date(PENALTIES_START + 'T00:00:00'));
    for (let wk = startWk; lastWeekly && wk <= lastWeekly; wk = nextWeekKey(wk)) {
      const pen = await computeWeekPenalties(wk);
      total -= pen.malusXp + pen.selfXp;
      total += pen.bonuses.reduce((a, b) => a + b.xp, 0);
    }
  }
  return Math.max(0, Math.round(total));
}

// Une fois par semaine (meta `xpCheckWeek`) : compare l'XP du profil à l'XP attendue.
// Si un écart existe, le total est corrigé et l'écart est mémorisé (meta `xpCheckResult`).
// ── Intégration unique des données du 15 au 31 août 2026 ─────────────────────
// Ces données étaient « fantômes » (XP à 0 / non comptées). Une seule fois (meta
// `augustIntegrated`), on leur accorde l'XP, on recalcule les quêtes des semaines concernées,
// les records et le VDOT. Les semaines à partir du 1er septembre ne sont pas recalculées
// (sauf la semaine du 31 août, dont la quête change car le 31 août devient compté).
// E5.2 : la fin de la plage vient des données (core/thresholds.js › augustEnd, meta.thresholds ; défaut = 1er septembre 2026).

export async function integrateAugustData() {
  if ((await dbGet('meta', 'augustIntegrated'))?.value) return null;
  if (!State.profile) return null;
  const inRange = (d) => { const k = String(d || '').slice(0, 10); return k >= ghostBefore() && k < augustEnd(); };
  const before = Math.round(State.profile.totalXp);
  const counts = { activities: 0, workLogs: 0, completions: 0 };

  // 1) Activités
  const acts = (await dbAll('activities')).filter(a => inRange(a.date)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const a of acts) {
    const { xp, skills } = activityXp(a, a.type || 'footing');
    a.xpAwarded = xp; a.skillsAwarded = skills;
    await dbPut('activities', a);
    if (xp > 0) await awardXp(xp, skills);
    counts.activities++;
  }
  // 2) Travail (même formule que recomputeAllXp)
  const logs = (await dbAll('workLog')).filter(l => inRange(l.date)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const l of logs) {
    const bySubject = l.bySubject || {};
    const totalMin = Object.values(bySubject).reduce((s, m) => s + m, 0);
    if (totalMin === 0) { l.lastXpAwarded = 0; l.lastSkillsAwarded = {}; await dbPut('workLog', l); continue; }
    const { xp: newXp } = computeWorkXp(totalMin, l.goalHours || 0);
    const sk = {};
    for (const [subj, mins] of Object.entries(bySubject)) {
      const meta = SUBJECTS[subj];
      if (!meta) continue;
      sk[meta.skill] = (sk[meta.skill] || 0) + Math.round(newXp * (mins / totalMin) * (meta.skillMult ?? 0.6));
    }
    sk.discipline = (sk.discipline || 0) + Math.round(newXp * 0.04);
    l.lastXpAwarded = newXp; l.lastSkillsAwarded = sk;
    await dbPut('workLog', l);
    if (newXp > 0) await awardXp(newXp, sk);
    counts.workLogs++;
  }
  // 3) Quêtes : les complétions datées d'août n'ont jamais été comptées → on repart de 0 XP
  //    puis recomputeAutoQuests accorde l'XP complète de chaque semaine.
  for (const c of (await dbAll('completions')).filter(c => inRange(c.date))) {
    c.lastXp = 0; c.lastSkillsXp = {}; c.xp = 0; c.skills = {};
    await dbPut('completions', c);
    counts.completions++;
  }
  const lastWk = weekKey(new Date(augustEnd() + 'T12:00:00'));
  for (let wk = weekKey(new Date(ghostBefore() + 'T12:00:00')); wk <= lastWk; wk = nextWeekKey(wk)) {
    await recomputeAutoQuests(wk);
  }
  // 4) Records et VDOT (le VDOT se déduit des activités rechargées)
  await recomputeAllRecords();
  await loadAll();
  const after = Math.round(State.profile.totalXp);
  const res = { before, after, delta: after - before, counts, at: new Date().toISOString() };
  await dbPut('meta', { key: 'augustIntegration', value: res });
  await dbPut('meta', { key: 'augustIntegrated', value: true });
  return res;
}

export async function weeklyXpCheck() {
  if (!xpEngineOn()) return null;   // v4 : plus de contrôle d'XP
  const wk = weekKey();
  if ((await dbGet('meta', 'xpCheckWeek'))?.value === wk) return;
  if (!State.profile) return;
  const expected = await computeExpectedXp();
  const actual = Math.round(State.profile.totalXp);
  const diff = actual - expected;
  if (diff !== 0) {
    await applyXpDelta(-diff, {});
    await loadAll();
  }
  await dbPut('meta', { key: 'xpCheckResult', value: { wk, diff, actual, expected } });
  await dbPut('meta', { key: 'xpCheckWeek', value: wk });
}

export async function showWeekReportIfDue() {
  if (!arePenaltiesActive()) return;
  const wk = prevWeekKey(weekKey());
  if (wk < weekKey(new Date(PENALTIES_START + 'T00:00:00'))) return;
  const lastWeekly = (await dbGet('meta', 'lastWeeklyPenalty'))?.value || '';
  const seen = (await dbGet('meta', 'weekReportSeen'))?.value || '';
  if (lastWeekly < wk || seen >= wk) return;
  await dbPut('meta', { key: 'weekReportSeen', value: wk });
  await showWeekReport(wk);
}

// RAPPELS (notifications locales)
// meta `reminders` : { mode: 'auto'|'manual', work: {on, time}, sleep: {on, time}, lastFired: { work: 'YYYY-MM-DD', sleep: ... } }
// mode 'auto' : travail = heure de fin de travail du jour ; sommeil = 15 min avant l'heure de coucher du jour.
// mode 'manual' : une heure fixe, la même chaque jour (initialisée d'après le lundi après l'inscription).
// Sans serveur push, l'app ne peut notifier QUE lorsqu'elle est ouverte (ou en arrière-plan récent).
// Notifications personnalisées (meta `customReminders`) : [{ id, label, time, days: [0..6, lundi = 0], repeat, on, pending: ['YYYY-MM-DD'], lastFired }].
// repeat = true : chaque semaine, les jours choisis. repeat = false : une seule fois par jour choisi (prochaine occurrence, `pending`), puis la notification disparaît.
// L'ancien format { daily, date } est converti à la lecture (`normCustom`).
export const REMINDER_DEFS = {
  work:  { icon: 'books', label: 'Fin de travail', title: 'DailyUp · Travail', body: "N'oublie pas de saisir ton travail d'aujourd'hui.", def: '21:30' },
  sleep: { icon: 'moon', label: 'Coucher − 15 min', title: 'DailyUp · Sommeil', body: 'Il est temps de se préparer : couché avant 23h30.', def: '23:15' },
};

export const REMINDER_WINDOW_MIN = 90;   // rattrapage : on déclenche jusqu'à 90 min après l'heure prévue

export async function getReminders() {
  const v = (await dbGet('meta', 'reminders'))?.value || {};
  const out = { mode: v.mode === 'auto' ? 'auto' : 'manual', lastFired: v.lastFired || {} };
  for (const k of Object.keys(REMINDER_DEFS)) out[k] = { on: !!v[k]?.on, time: v[k]?.time || REMINDER_DEFS[k].def };
  return out;
}

export async function saveReminders(r) { await dbPut('meta', { key: 'reminders', value: r }); }

export const SLEEP_LEAD_MIN = 15;
const hm = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

// Heure (minutes depuis minuit) d'un rappel pour le jour `dateKey`.
export function reminderMinFor(kind, r, dateKey) {
  if (r.mode === 'auto') {
    if (kind === 'work') return Math.min(1439, workEndMinFor(dateKey));
    return Math.min(1420, bedMinFor(dateKey) - SLEEP_LEAD_MIN);   // coucher après minuit : on prévient en fin de soirée
  }
  const c = r[kind];
  // Sommeil à l'heure par défaut (jamais réglée) : 15 min avant le coucher choisi pour CE soir.
  if (kind === 'sleep' && c.time === REMINDER_DEFS.sleep.def) return Math.min(1420, bedMinFor(dateKey) - SLEEP_LEAD_MIN);
  return timeToMin(c.time);
}

// Après l'inscription : heures fixes déduites du lundi (fin de travail ; coucher − 15 min). N'active rien.
export async function seedReminderTimesFromMonday() {
  const h = prefsNow().hours?.[0];
  if (!h) return;
  const r = await getReminders();
  r.work.time = hm(h.end);
  r.sleep.time = hm(Math.min(1420, h.bed - SLEEP_LEAD_MIN));
  await saveReminders(r);
}

export function timeToMin(t) { const [h, m] = String(t).split(':').map(Number); return (h || 0) * 60 + (m || 0); }

async function notify({ icon, title, body, tag }) {
  showToast({ type: 'xp', icon, title: title.replace('DailyUp · ', ''), text: body }, 6000);
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const opts = { body, icon: window.DUPalette?.icon('orion-192') || 'icons/app/orion-192.png', badge: 'icons/app/badge.png', tag };
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg?.showNotification) await reg.showNotification(title, opts);
      else new Notification(title, opts);
    }
  } catch (e) { /* silencieux */ }
}

export async function showReminderNotification(kind) {
  const d = REMINDER_DEFS[kind];
  const body = kind === 'sleep' ? `Il est temps de se préparer : couché avant ${bedLabelFor(todayKey())}.` : d.body;
  await notify({ icon: d.icon, title: d.title, body, tag: 'orion-' + kind });
}

const WD = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const wdIdx = (d) => (d.getDay() + 6) % 7;            // lundi = 0
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const dateOf = (k) => new Date(k + 'T00:00:00');
const sameDays = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Prochaine date (YYYY-MM-DD) de chaque jour choisi ; aujourd'hui seulement si l'heure n'est pas encore passée.
export function nextDatesFor(days, time, now = new Date()) {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const t = timeToMin(time);
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return days.map(d => {
    let off = (d - wdIdx(base) + 7) % 7;
    if (off === 0 && nowMin >= t) off = 7;
    return todayKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + off));
  }).sort();
}

function normCustom(c) {
  const base = { id: c.id, label: c.label, time: c.time || '09:00', lastFired: c.lastFired || '' };
  if (Array.isArray(c.days)) {
    const days = [...new Set(c.days.filter(n => Number.isInteger(n) && n >= 0 && n < 7))].sort((x, y) => x - y);
    return { ...base, days, repeat: !!c.repeat, on: c.on !== false, pending: Array.isArray(c.pending) ? c.pending : [] };
  }
  if (c.daily) return { ...base, days: ALL_DAYS, repeat: true, on: true, pending: [] };   // ancien format
  const d = c.date ? dateOf(c.date) : new Date();
  return { ...base, days: [wdIdx(d)], repeat: false, on: true, pending: c.date ? [c.date] : [] };
}

// Résumé lisible des jours (« Tous les jours », « Lun–Ven », « Lun · Mer · chaque semaine », « Lun 16/11 »…).
export function daysText(c) {
  const list = c.days.map(i => WD[i]).join(' · ');
  if (c.repeat) {
    if (c.days.length === 7) return 'Tous les jours';
    const s = sameDays(c.days, [0, 1, 2, 3, 4]) ? 'Lun–Ven' : sameDays(c.days, [5, 6]) ? 'Week-end' : list;
    return s + ' · chaque semaine';
  }
  if (c.on && c.pending.length) return c.pending.map(k => { const d = dateOf(k); return `${WD[wdIdx(d)]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; }).join(' · ');
  return list + ' · une fois';
}

export async function getCustomReminders() {
  const v = (await dbGet('meta', 'customReminders'))?.value;
  return Array.isArray(v) ? v.map(normCustom) : [];
}
export async function saveCustomReminders(list) { await dbPut('meta', { key: 'customReminders', value: list }); }

// Vérifie si un rappel doit partir maintenant (appelé au lancement, au retour au premier plan et toutes les 30 s).
export async function checkReminders() {
  const r = await getReminders();
  const now = new Date();
  const today = todayKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let changed = false;
  for (const kind of Object.keys(REMINDER_DEFS)) {
    const c = r[kind];
    if (!c.on || r.lastFired[kind] === today) continue;
    if (kind === 'work' && isRestDay(today)) continue;          // concours : pas de saisie de travail attendue
    const t = reminderMinFor(kind, r, today);
    if (nowMin < t || nowMin > t + REMINDER_WINDOW_MIN) continue;
    r.lastFired[kind] = today; changed = true;
    if (kind === 'work') {
      const log = await dbGet('workLog', today);
      if ((log?.totalMinutes || 0) > 0) continue;   // déjà saisi : pas de rappel
    }
    await showReminderNotification(kind);
  }
  if (changed) await saveReminders(r);

  // Notifications personnalisées : chaque semaine (jours choisis) ou une seule fois par jour choisi.
  const list = await getCustomReminders();
  const keep = []; let listChanged = false;
  const todayIdx = wdIdx(now);
  const fire = (c) => notify({ icon: 'bell', title: 'DailyUp · ' + c.label, body: c.label, tag: 'orion-c-' + c.id });
  for (const c of list) {
    if (!c.on) { keep.push(c); continue; }
    const t = timeToMin(c.time);
    const inWindow = nowMin >= t && nowMin <= t + REMINDER_WINDOW_MIN;
    if (c.repeat) {
      if (c.days.includes(todayIdx) && c.lastFired !== today && inWindow) { c.lastFired = today; listChanged = true; await fire(c); }
      keep.push(c);
      continue;
    }
    const before = c.pending.length;
    const rest = [];
    for (const k of c.pending) {
      if (k === today && inWindow) { await fire(c); continue; }                 // part maintenant
      if (k < today || (k === today && nowMin > t + REMINDER_WINDOW_MIN)) continue;   // passée : retirée sans notifier
      rest.push(k);
    }
    c.pending = rest;
    if (rest.length !== before) listChanged = true;
    if (rest.length) keep.push(c);   // plus aucune date à venir : la notification disparaît
  }
  if (listChanged) await saveCustomReminders(keep);
}

export let _reminderTimer = null;

export function startReminderLoop() {
  if (_reminderTimer) return;
  checkReminders().catch(() => {});
  _reminderTimer = setInterval(() => checkReminders().catch(() => {}), 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders().catch(() => {}); });
}

// Fenêtre « Ajouter / Modifier une notification » : motif, heure, jours de la semaine, répétition.
const NOTIF_MOTIFS = ['Saisir mon travail', 'Se coucher', 'Sortie running', 'Réviser', 'Préparer une colle', 'Rendre un devoir'];
const DAY_PRESETS = [['Tous les jours', ALL_DAYS], ['Semaine', [0, 1, 2, 3, 4]], ['Week-end', [5, 6]]];
const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

function openNotificationModal(existing, onDone) {
  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  const nextHour = new Date(Date.now() + 3600e3);
  const defTime = existing?.time || `${String(nextHour.getHours()).padStart(2, '0')}:00`;
  let days = existing ? [...existing.days] : [wdIdx(nextHour)];
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('bell')}</span><span>${existing ? 'Modifier la notification' : 'Nouvelle notification'}</span></div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px; overflow-y: auto;">
      <div class="dim text-xs mb-1">Motif</div>
      <input class="input nt-label" type="text" maxlength="60" placeholder="Ex. : Réviser les séries" style="width:100%;" />
      <div class="nt-chips mt-2">${NOTIF_MOTIFS.map(m => `<button type="button" class="nt-chip nt-motif">${m}</button>`).join('')}</div>
      <div class="dim text-xs mb-1 mt-3">Heure</div>
      <input class="input nt-time" type="time" value="${defTime}" />
      <div class="dim text-xs mb-1 mt-3">Jours</div>
      <div class="ob-days nt-days"></div>
      <div class="nt-chips">${DAY_PRESETS.map(([l], i) => `<button type="button" class="nt-chip nt-preset" data-i="${i}">${l}</button>`).join('')}</div>
      <label class="nt-daily mt-3"><input class="nt-repeat" type="checkbox" ${existing ? (existing.repeat ? 'checked' : '') : 'checked'} /> Répéter chaque semaine</label>
      <div class="dim text-xs mt-1 nt-sum"></div>
      <div class="dim text-xs mt-2 nt-err" style="color:var(--danger);"></div>
      ${existing ? `<button type="button" class="btn ghost sm nt-del mt-2">${iconHtml('close')} Supprimer cette notification</button>` : ''}
      <div class="cs-actions">
        <button class="btn ghost nt-cancel">Annuler</button>
        <button class="btn primary nt-ok">${existing ? 'Enregistrer' : 'Ajouter'}</button>
      </div>
    </div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  const input = modal.querySelector('.nt-label');
  const timeIn = modal.querySelector('.nt-time');
  const repeatIn = modal.querySelector('.nt-repeat');
  const pills = modal.querySelector('.nt-days');
  const sum = modal.querySelector('.nt-sum');
  input.value = existing?.label || '';
  const preview = () => {
    if (!days.length) { sum.textContent = ''; return; }
    const repeat = repeatIn.checked;
    const draft = { days, repeat, on: true, pending: repeat ? [] : nextDatesFor(days, timeIn.value || defTime) };
    sum.textContent = daysText(draft);
  };
  const drawDays = () => {
    pills.replaceChildren(...DAY_LETTERS.map((l, k) => el('button', {
      type: 'button', class: 'ob-pill' + (days.includes(k) ? ' on' : ''), 'aria-label': DAY_LABELS[k], 'aria-pressed': String(days.includes(k)),
      onclick: () => { days = days.includes(k) ? days.filter(x => x !== k) : [...days, k].sort((a, b) => a - b); drawDays(); },
    }, l)));
    modal.querySelectorAll('.nt-preset').forEach(b => b.classList.toggle('on', sameDays(days, DAY_PRESETS[+b.dataset.i][1])));
    preview();
  };
  drawDays();
  modal.querySelectorAll('.nt-motif').forEach(b => b.addEventListener('click', () => { input.value = b.textContent; input.focus(); }));
  modal.querySelectorAll('.nt-preset').forEach(b => b.addEventListener('click', () => { days = [...DAY_PRESETS[+b.dataset.i][1]]; drawDays(); }));
  repeatIn.addEventListener('change', preview);
  timeIn.addEventListener('input', preview);
  modal.querySelector('.gpx-preview-close').addEventListener('click', close);
  modal.querySelector('.nt-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  onAction(modal.querySelector('.nt-del'), async () => {
    await saveCustomReminders((await getCustomReminders()).filter(c => c.id !== existing.id));
    close(); onDone?.();
  });
  onAction(modal.querySelector('.nt-ok'), async () => {
    const err = modal.querySelector('.nt-err');
    const label = input.value.trim();
    const time = timeIn.value;
    if (!label) { err.textContent = 'Choisis ou écris un motif.'; return false; }
    if (!time) { err.textContent = 'Choisis une heure.'; return false; }
    if (!days.length) { err.textContent = 'Choisis au moins un jour.'; return false; }
    const repeat = repeatIn.checked;
    const pending = repeat ? [] : nextDatesFor(days, time);
    const list = await getCustomReminders();
    let item;
    if (existing) {
      item = list.find(c => c.id === existing.id);
      if (item) Object.assign(item, { label, time, days, repeat, on: true, pending, lastFired: '' });
    }
    if (!item) { item = { id: Date.now().toString(36), label, time, days, repeat, on: true, pending, lastFired: '' }; list.push(item); }
    await saveCustomReminders(list);
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
    close();
    showToast({ type: 'xp', icon: 'bell', title: existing ? 'Notification modifiée' : 'Notification ajoutée', text: `${label} · ${time} · ${daysText(item)}` }, 3500);
    onDone?.();
    checkReminders().catch(() => {});
  });
}

export async function renderRemindersCard(card) {
  const r = await getReminders();
  const custom = await getCustomReminders();
  const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
  const permTxt = perm === 'granted' ? 'Notifications autorisées' : perm === 'denied' ? 'Notifications bloquées sur cet appareil' : perm === 'unsupported' ? 'Notifications non disponibles ici' : 'Notifications non autorisées';
  const auto = r.mode === 'auto';
  const today = todayKey();
  const timeFor = (k) => hm(auto ? reminderMinFor(k, r, today) : timeToMin(r[k].time) );
  card.innerHTML = `
    <div class="opt-seg rem-mode" role="group" aria-label="Mode des rappels">
      <button type="button" class="btn ${auto ? 'primary' : ''}" data-mode="auto">Automatique</button>
      <button type="button" class="btn ${auto ? '' : 'primary'}" data-mode="manual">Heure fixe</button>
    </div>
    <div class="mt-2"></div>
    <div class="rem-list">
      ${Object.keys(REMINDER_DEFS).map(k => `
        <div class="rg-row rem-row" data-kind="${k}">
          <span class="rg-reason">${iconHtml(REMINDER_DEFS[k].icon)} ${REMINDER_DEFS[k].label}</span>
          <input class="input rem-time" type="time" value="${timeFor(k)}" ${auto ? 'disabled' : ''} />
          <input class="rem-on" type="checkbox" ${r[k].on ? 'checked' : ''} aria-label="Activer" />
        </div>`).join('')}
      ${custom.map(c => `
        <div class="rg-row rem-row" data-cid="${c.id}">
          <span class="rg-reason rem-edit" role="button" tabindex="0" aria-label="Modifier ${escapeHtml(c.label)}">${iconHtml('bell')} ${escapeHtml(c.label)}<span class="rem-sub">${escapeHtml(daysText(c))}</span></span>
          <input class="input rem-time" type="time" value="${c.time}" />
          <input class="rem-on" type="checkbox" ${c.on ? 'checked' : ''} aria-label="Activer" />
        </div>`).join('')}
    </div>
    <div class="rem-note mt-2">${permTxt}</div>
    <div class="rem-help dim text-xs mt-1" id="rem-help" hidden></div>
    <div class="save-actions mt-2">
      ${perm === 'default' ? '<button class="btn full" id="rem-perm">Autoriser les notifications</button>' : ''}
      <button class="btn full" id="rem-add">+ Ajouter une notification</button>
    </div>
  `;
  const askPermission = async () => {
    if (!('Notification' in window)) return 'unsupported';
    try { await Notification.requestPermission(); } catch (e) { /* silencieux */ }
    return Notification.permission;
  };
  const showHelp = (state) => {
    const h = card.querySelector('#rem-help');
    h.hidden = false;
    h.innerHTML = state === 'unsupported'
      ? 'Les notifications ne sont pas disponibles ici.'
      : 'Les notifications sont bloquées pour cette app. Autorise-les dans les réglages du téléphone, puis reviens ici.';
  };
  card.querySelectorAll('.rem-mode [data-mode]').forEach(b => b.addEventListener('click', async () => {
    const cur = await getReminders(); cur.mode = b.dataset.mode; cur.lastFired = {};
    const toAuto = cur.mode === 'auto';
    if (toAuto) { cur.work.on = true; cur.sleep.on = true; }   // « Automatique » suffit : plus de second bouton d'activation
    await saveReminders(cur);
    const st = toAuto && 'Notification' in window && Notification.permission === 'default' ? await askPermission() : null;
    await renderRemindersCard(card);
    if (st === 'denied') showHelp(st);
    checkReminders().catch(() => {});
  }));
  onAction(card.querySelector('#rem-perm'), async () => {
    const st = await askPermission();
    await renderRemindersCard(card);
    if (st === 'denied' || st === 'unsupported') showHelp(st);
  });
  card.querySelectorAll('.rem-row[data-kind]').forEach(row => {
    const k = row.dataset.kind;
    const save = async () => {
      const cur = await getReminders();
      cur[k].on = row.querySelector('.rem-on').checked;
      if (cur.mode !== 'auto') cur[k].time = row.querySelector('.rem-time').value || REMINDER_DEFS[k].def;
      delete cur.lastFired[k];
      await saveReminders(cur);
      if (cur[k].on && 'Notification' in window && Notification.permission === 'default') {
        await askPermission();
        renderRemindersCard(card);
      }
      checkReminders().catch(() => {});
    };
    row.querySelectorAll('input').forEach(i => i.addEventListener('change', save));
  });
  card.querySelector('#rem-add').addEventListener('click', () => openNotificationModal(null, () => renderRemindersCard(card)));
  card.querySelectorAll('.rem-row[data-cid]').forEach(row => {
    const id = row.dataset.cid;
    const edit = async () => {
      const c = (await getCustomReminders()).find(x => x.id === id);
      if (c) openNotificationModal(c, () => renderRemindersCard(card));
    };
    const label = row.querySelector('.rem-edit');
    label.addEventListener('click', edit);
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); } });
    const save = async () => {
      const list = await getCustomReminders();
      const c = list.find(x => x.id === id);
      if (!c) return;
      c.on = row.querySelector('.rem-on').checked;
      c.time = row.querySelector('.rem-time').value || c.time;
      c.lastFired = '';
      if (!c.repeat) c.pending = c.on ? nextDatesFor(c.days, c.time) : [];
      await saveCustomReminders(list);
      if (c.on && 'Notification' in window && Notification.permission === 'default') await askPermission();
      await renderRemindersCard(card);
      checkReminders().catch(() => {});
    };
    row.querySelectorAll('input').forEach(i => i.addEventListener('change', save));
  });
}
