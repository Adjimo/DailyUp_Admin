// Tutoriel d'inscription (v5) : pages courtes, sans clavier.
// PROFIL EXISTANT (avec historique ou plusieurs époques) : 0 Pseudo · 1 Sport ? · 2 Gamifier ? · 3 Horaires par jour (coucher + fin de travail) · 4 Volume de travail (%) · 5 Emploi du temps (programme de colles, seulement si le profil en a).
//   Ces pages et l'écriture finale sont INCHANGÉES : aucune page Formation / Sport / Aperçu, le modèle et l'historique ne sont jamais touchés (D110).
// PROFIL NEUF (E6.4 b ; sans historique et au plus une époque) : 0 Pseudo · Formation · Sport (séances) · Aperçu · Gamifier ? · Horaires · Rythme (volume de travail, départ = part de la catégorie) · Emploi du temps (si le profil en a).
//   UNE écriture de modèle (`setChosenModel`), faite AVANT le reste ; un refus n'écrit rien et laisse terminer sans choisir de formation.
// Relançable à tout moment depuis Options (bouton admin) sans toucher aux données d'un profil qui a un historique.
import { el } from '../ui/helpers.js';
import { IS_ADMIN, State } from '../core/state.js';
import { dbGet, dbPut } from '../core/db.js';
import { iconHtml } from '../ui/icons.js';
import { navigate } from '../ui/router.js';
import { DEFAULT_HOURS, prefsNow, savePrefs } from '../features/prefs.js';
import { seedReminderTimesFromMonday } from '../features/backup.js';
import { buildWeek, formatDuration } from '../features/planning.js';
import { getCaracSettings, recomputeCaracs, saveCaracSettings } from '../features/caracs.js';
import { hoursEditor } from './hours-editor.js';
import { loadAll } from '../features/seed.js';
import { mondayOf } from '../core/calendar.js';
import { todayKey } from '../core/dates.js';
import { hasPrograms, programs } from '../core/timetable.js';
import { hasHistory } from '../core/calendar-load.js';
import { disableSeededExams } from '../features/exams.js';
import { getModel } from '../features/model.js';
import { resolveChosen, setResolvedModel, WORK_PCT_MIN, WORK_PCT_MAX } from '../features/model-edit.js';
import { weightItems, applyWeights } from '../features/onboarding-weights.js';
import { weightsPanel } from './onboarding-weights.js';
import { sportChoices, checkOnboardingChoice, sportProblems, planTotal } from '../features/onboarding-choice.js';
import { formationPreview } from '../features/formation-view.js';
import { previewNode } from './formation-search.js';
import { newChoiceState, formationStep, sportStep, formationReady, sportReady } from './onboarding-steps.js';

const PAGES = [
  { key: 'name', type: 'name', icon: 'pencil', title: 'Comment t’appelles-tu ?', text: 'Choisis ton pseudo : il s’affichera sur l’accueil. Tu pourras le modifier plus tard.' },
  { key: 'sport', type: 'yesno', icon: 'run', title: 'Veux-tu suivre ton sport ?', text: 'Sorties, Dextérité et onglet Sport. Tu pourras le changer dans Options.' },
  { key: 'gamify', type: 'yesno', icon: 'sparkles', title: 'Veux-tu gamifier ton travail ?', text: 'Toile des caractéristiques et notes /20. Sinon : une simple liste de compétences avec barres de progression.' },
  { key: 'hours', type: 'hours', icon: 'moon', title: 'Tes horaires', text: 'Choisis un jour, puis règle l’heure de fin de travail et l’heure du coucher (qui sert à la quête sommeil et au rappel).' },
  { key: 'workPct', type: 'pct', icon: 'target', title: 'Ton volume de travail', text: 'Quelle part de ton temps libre veux-tu consacrer au travail ?' },
  { key: 'who', type: 'who', icon: 'calendar', title: 'Ton emploi du temps', text: 'Cours, TD, TP et DS de la classe sont prêts. Pour les colles, choisis le programme à reprendre (groupe et ordre de passage inclus).' }
];


// E6.4 (b) : pages d'un profil NEUF. Le sport (oui / non) est remplacé par la brique Sport ; Gamifier, Horaires, Volume (« Rythme ») et Emploi du temps restent.
const page = (key) => PAGES.find(pg => pg.key === key);
const NEW_PAGES = [
  page('name'),
  { key: 'formation', type: 'formation', icon: 'books', title: 'Ta formation', text: '' },
  { key: 'sportNew', type: 'sportNew', icon: 'run', title: 'Veux-tu suivre ton sport ?', text: '' },
  { key: 'apercu', type: 'apercu', icon: 'chart', title: 'Ton aperçu', text: '' },
  { key: 'calendar', type: 'calendar', icon: 'calendar', title: 'Ton calendrier', text: 'Choisis ta zone de vacances (A, B ou C) ou tes semestres. Tu pourras le changer dans Options.' },   // E7 L3 (R13)
  page('gamify'),
  page('hours'),
  { ...page('workPct'), title: 'Ton rythme de travail', text: 'Quelle part de ton temps libre veux-tu consacrer au travail ? Le point de départ est une estimation pour ta formation.' },
  page('who')
];
export const onboardingPagesNew = () => NEW_PAGES.filter(pg => pg.type !== 'who' || hasPrograms());

// Profil NEUF : aucun historique (les lignes `completions` à zéro écrites au premier lancement ne comptent pas, D84) ET au plus une époque.
// En cas de doute (lecture impossible), le profil est traité comme un profil EXISTANT : le tutoriel d'avant, sans rien changer au modèle.
export async function isNewProfile() {
  try {
    if (await hasHistory()) return false;
    const m = await getModel();
    return Array.isArray(m?.epochs) && m.epochs.length <= 1;
  } catch { return false; }
}
const clampPct = (v) => Math.max(WORK_PCT_MIN, Math.min(WORK_PCT_MAX, Math.round(v / 5) * 5));
// Messages fixes (jamais une valeur saisie) selon la raison du refus de `setChosenModel`.
const REFUSALS = {
  history: 'Ton profil contient déjà un historique : le tutoriel ne peut pas changer ta formation.',
  epochs: 'Ton profil a déjà plusieurs versions de formation : le tutoriel ne peut pas la changer.',
  write: 'L’enregistrement a échoué. Réessaie.',
  invalid: 'Ces choix ne sont pas valables.',
  unknown: 'Cette formation n’est pas disponible.',
  choice: 'Les spécialités choisies ne sont pas valables.'
};

// E5.4 : sans programme de colles (profil sans emploi du temps), la page « Ton emploi du temps » n'existe pas.
export const onboardingPages = () => PAGES.filter(pg => pg.type !== 'who' || hasPrograms());

let starting = false;
export async function startOnboarding() {
  if (starting || document.querySelector('.ob-overlay')) return;
  starting = true;
  try { await runOnboarding(); } finally { starting = false; }
}

// Relance depuis Options (admin) : un profil NEUF refait le vrai tutoriel ; un profil avec historique voit le NOUVEAU tutoriel en APERÇU (rien n'est écrit, ni modèle ni réglages).
async function runOnboarding() {
  const fresh = await isNewProfile();
  const preview = !fresh && IS_ADMIN;
  let sportOpts = null;
  let freshOk = fresh || preview;
  if (fresh || preview) { try { sportOpts = await sportChoices(); } catch { freshOk = false; } }   // fichier de packs illisible : tutoriel d'avant, modèle intact
  const pages = freshOk ? onboardingPagesNew() : onboardingPages();
  const cfg = await getCaracSettings();
  const draft = { sport: prefsNow().sport, gamify: prefsNow().gamify, hours: prefsNow().hours || DEFAULT_HOURS(), workPct: cfg.workPct, who: prefsNow().who, name: (State.profile?.name && State.profile.name !== 'Toi') ? State.profile.name : '' };
  draft.hours = draft.hours.map(h => ({ ...h }));
  const choice = newChoiceState();   // profil neuf : formation, spécialités, sport choisis (rien n'est écrit avant la fin)
  let pctTouched = false, err = null, busy = false, seq = 0;
  let i = 0;
  const overlay = el('div', { class: 'ob-overlay' + (freshOk ? ' ob-new' : ''), role: 'dialog', 'aria-modal': 'true' });
  document.body.appendChild(overlay);
  if (freshOk) document.body.classList.add('ob-open');   // la fenêtre de recherche de formation passe devant le tutoriel

  // D185 : parts des compétences réglées dans l'Aperçu ; remises à l'exemple dès que la formation ou les spécialités changent.
  let wState = null;
  const wKey = () => `${choice.formationId}|${choice.chosen.join(',')}`;
  const weightsFor = (resolved) => (wState && wState.key === wKey() && wState.items ? wState.items : null);
  const weightsInit = (resolved) => {
    if (wState && wState.key === wKey()) return wState;
    const base = weightItems(resolved);
    wState = base ? { key: wKey(), base, items: base.map((x) => ({ ...x })) } : null;
    return wState;
  };
  const currentChoice = () => ({ formationId: choice.formationId, chosen: [...choice.chosen], sport: { enabled: choice.sportEnabled, plan: { ...choice.sportPlan } } });
  // Profil neuf : contrôle à blanc PUIS l'unique écriture du modèle. Tout refus = rien d'écrit.
  const commitModel = async () => {
    let chk;
    try { chk = await checkOnboardingChoice(currentChoice(), { start: cfg.start }); } catch { return { ok: false, problems: [REFUSALS.unknown] }; }
    if (!chk.ok) return { ok: false, problems: chk.problems };
    // D185 : même écriture qu'avant (résolution puis UNE écriture), avec les parts réglées dans l'Aperçu ; parts non touchées = variante identique.
    const rr = await resolveChosen(choice.formationId, chk.opts.chosen).catch(() => null);
    if (!rr || !rr.ok) return { ok: false, problems: [REFUSALS.unknown] };
    const wk = weightsFor(rr.resolved);
    const resolved = wk ? applyWeights(rr.resolved, wk) : rr.resolved;
    if (!resolved) return { ok: false, problems: [REFUSALS.invalid] };
    const r = await setResolvedModel(resolved, { sport: chk.opts.sport, workPct: draft.workPct });
    return r.ok ? { ok: true } : { ok: false, problems: r.problems && r.problems.length ? r.problems : [REFUSALS[r.reason] || REFUSALS.write] };
  };

  const finish = async (withoutModel = false) => {
    if (busy) return;
    busy = true;
    if (preview) { document.body.classList.remove('ob-open'); overlay.remove(); busy = false; return; }   // aperçu : aucune écriture
    let modelDone = false;
    if (withoutModel && !pctTouched) draft.workPct = cfg.workPct;   // sans formation choisie, la valeur suggérée par la catégorie n'est pas enregistrée
    if (freshOk && !withoutModel) {
      const c = await commitModel();
      if (!c.ok) { err = c.problems; busy = false; paint(); return; }
      modelDone = true; draft.sport = choice.sportEnabled;   // le sport des réglages suit le choix du modèle
      const pv = await formationPreview(choice.formationId).catch(() => null);   // E6.4b-3a : hors prépa, les concours de prépa écrits au premier lancement sont désactivés (réversible)
      if (pv && !String(pv.category).startsWith('cpge')) await disableSeededExams().catch(() => {});
    }
    await savePrefs({ sport: draft.sport, gamify: draft.gamify, hours: draft.hours, colles: true, who: draft.who, onboarded: true });
    await seedReminderTimesFromMonday().catch(() => {});
    if (!modelDone && draft.workPct !== cfg.workPct) await saveCaracSettings({ workPct: draft.workPct }).catch(() => {});
    const pseudo = draft.name.trim();
    if (pseudo) { const prof = await dbGet('profile', 'me'); if (prof) { prof.name = pseudo.slice(0, 24); await dbPut('profile', prof); } }
    await recomputeCaracs().catch(() => {});
    await loadAll().catch(() => {});
    document.body.classList.remove('ob-open');
    overlay.remove();
    busy = false;
    navigate('home');
  };
  let animating = false;
  const next = () => { if (animating) return; err = null; return i === pages.length - 1 ? finish() : (i++, paint(1)); };
  // Point de départ du volume de travail = part de la catégorie de la formation choisie, tant que la personne n'a pas touché au curseur.
  const seedPct = async () => {
    if (pctTouched || !choice.formationId) return;
    const pv = await formationPreview(choice.formationId).catch(() => null);
    if (pv?.workPct && !pctTouched) draft.workPct = clampPct(pv.workPct.value);
  };
  const nextButton = (ready) => { const b = el('button', { type: 'button', class: 'btn primary', 'data-ob-next': '1', onclick: next }, 'Suivant'); b.disabled = !ready; return b; };

  const body = (pg) => {
    if (pg.type === 'name') {
      const input = el('input', { type: 'text', class: 'input ob-name', maxlength: 24, placeholder: 'Ton pseudo', value: draft.name, autocomplete: 'nickname', 'aria-label': 'Pseudo' });
      input.addEventListener('input', () => { draft.name = input.value; });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { draft.name = input.value; next(); } });
      return el('div', {}, [input, el('div', { class: 'ob-actions' }, [el('button', { class: 'btn primary', onclick: () => { draft.name = input.value; next(); } }, 'Suivant')])]);
    }
    if (pg.type === 'yesno') return el('div', { class: 'ob-actions' }, [
      el('button', { class: 'btn primary', onclick: () => { draft[pg.key] = true; next(); } }, 'Oui'),
      el('button', { class: 'btn ghost', onclick: () => { draft[pg.key] = false; next(); } }, 'Non')
    ]);
    if (pg.type === 'hours') return el('div', {}, [hoursEditor(draft.hours), el('div', { class: 'ob-actions' }, [el('button', { class: 'btn primary', onclick: async () => { if (!preview) await savePrefs({ hours: draft.hours }); next(); } }, 'Suivant')])]);
    if (pg.type === 'pct') {
      const out = el('b', { class: 'ob-big' }, draft.workPct + ' %');
      const est = el('small', { class: 'mute', style: 'display:block;min-height:1.4em' }, '');
      const upd = async () => {
        const wk = await buildWeek(mondayOf(todayKey()));
        est.textContent = `≈ ${formatDuration(Math.round(wk.freeMinutes * draft.workPct / 100 / 15) * 15)} de travail par semaine (sur ${formatDuration(wk.freeMinutes)} libres)`;
      };
      const input = el('input', { type: 'range', class: 'ob-range', min: 30, max: 100, step: 5, value: draft.workPct, 'aria-label': 'Part du temps libre travaillée' });
      input.addEventListener('input', () => { pctTouched = true; draft.workPct = +input.value; out.textContent = draft.workPct + ' %'; upd(); });
      upd();
      return el('div', {}, [out, input, est, el('div', { class: 'ob-actions' }, [el('button', { class: 'btn primary', onclick: next }, 'Suivant')])]);
    }
    if (pg.type === 'calendar') {   // choix direct dans la page (pas de fenêtre) : on touche sa région (elle se met en évidence), puis « Valider » ; « Retour » est en bas
      const state = el('div', { class: 'pl-hint', 'data-ob-calendar-state': '1' }, 'Touche ta région, puis valide. Si tu te trompes, touche-en une autre.');
      if (preview) return el('div', {}, [el('div', { class: 'pl-hint' }, 'Aperçu : ton calendrier n’est pas modifié.'), el('div', { class: 'ob-actions' }, [nextButton(true)])]);
      const list = el('div', { class: 'pl-list' });
      const say = el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', hidden: 'hidden' });
      let picked = null, busy = false, cf = null, cl = null;
      const ok = el('button', { type: 'button', class: 'btn primary', 'data-ob-next': '1' }, 'Valider');
      ok.disabled = true;
      const mark = () => list.querySelectorAll('[data-cal-region]').forEach(b => { const on = b.dataset.calRegion === picked?.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.style.outline = on ? '2px solid var(--accent)' : ''; });
      ok.addEventListener('click', async () => {
        if (!picked || busy) return; busy = true; ok.disabled = true; say.hidden = true;
        let msg = '';
        try { msg = cf.applyMessage(await cl.applyCalendarPreset(picked.zone, cf.formToOptions(picked.zone, {}), { force: true })); } catch (e) { msg = 'Calendrier non enregistré. Réessaie.'; }
        busy = false;
        if (msg) { say.textContent = msg; say.hidden = false; ok.disabled = false; return; }
        next();
      });
      Promise.all([import('../features/calendar-form.js'), import('../core/calendar-load.js')]).then(([f, l]) => {
        cf = f; cl = l;
        list.replaceChildren(...cf.regionChoices().map((r) => el('button', {
          type: 'button', class: 'pl-card pl-tap cal-zone', 'data-cal-region': r.id, 'data-cal-zone': r.zone, 'aria-pressed': 'false',
          onclick: () => { picked = r; ok.disabled = false; state.textContent = `Région choisie : ${r.label} (zone ${r.zoneLetter}). Valide, ou touche-en une autre.`; mark(); }
        }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, r.label), el('div', { class: 'pl-meta' }, r.hint)]), el('span', { class: 'pl-meta' }, `Zone ${r.zoneLetter}`)])));
      }).catch(() => { list.replaceChildren(el('div', { class: 'pl-hint' }, 'Les régions ne se sont pas chargées : tu pourras choisir ton calendrier plus tard dans Planning.')); });
      const other = el('button', { type: 'button', class: 'btn full', 'data-ob-calendar': '1', onclick: () => import('./calendar-choice.js').then(m => m.openCalendarChoice((saved) => { if (saved) next(); }, { backCloses: true })) }, 'Autre calendrier (semestres, dates libres)');
      const skip = nextButton(true); skip.classList.replace('primary', 'ghost'); skip.textContent = 'Passer';
      return el('div', {}, [state, list, say, el('div', { class: 'ob-actions' }, [ok, skip]), other]);
    }
    if (pg.type === 'formation') {
      const btn = nextButton(formationReady(choice));
      const step = formationStep(choice, () => { btn.disabled = !formationReady(choice); seedPct(); });
      return el('div', {}, [step, el('div', { class: 'ob-actions' }, [btn])]);
    }
    if (pg.type === 'sportNew') {
      const btn = nextButton(sportReady(choice));
      const step = sportStep(choice, sportOpts, () => { btn.disabled = !sportReady(choice); });
      return el('div', {}, [step, el('div', { class: 'ob-actions' }, [btn])]);
    }
    if (pg.type === 'apercu') {
      const host = el('div', { class: 'ob-apercu', 'data-ob-apercu': '1' }, [el('div', { class: 'pl-hint' }, 'Chargement…')]);
      const btn = nextButton(false), mine = seq;
      (async () => {
        let pv = null, chk;
        try { pv = await formationPreview(choice.formationId); } catch { pv = null; }
        try { chk = await checkOnboardingChoice(currentChoice(), { start: cfg.start }); } catch { chk = { ok: false, problems: [REFUSALS.unknown] }; }
        if (mine !== seq) return;   // la page a changé entre-temps
        const nodes = [];
        if (!pv) nodes.push(el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-ob-error': '1' }, 'Cette formation n’est pas disponible pour le moment.'));
        else {
          const r = await resolveChosen(choice.formationId, choice.chosen).catch(() => null);
          if (mine !== seq) return;
          if (choice.chosen.length) {   // lycée général : l'aperçu montre les spécialités CHOISIES (tronc + parts égales), pas la liste à choisir
            if (r && r.ok) { pv.competences = r.resolved.competences.map(c => ({ id: c.id, code: c.code, icon: c.icon, label: c.label, pct: c.pct, subjects: c.subjects.map(x => ({ id: x.id, label: x.label, pct: x.pct })) })); pv.specialties = null; }
          }
          nodes.push(previewNode(pv));
          const ws = r && r.ok ? weightsInit(r.resolved) : null;
          if (ws) nodes.push(weightsPanel(ws));
        }
        const n = Object.keys(choice.sportPlan).length;
        nodes.push(el('div', { class: 'pl-hint', 'data-ob-sport-sum': '1' }, choice.sportEnabled ? `Sport : ${n} sport${n > 1 ? 's' : ''}, ${planTotal(choice.sportPlan)} séance${planTotal(choice.sportPlan) > 1 ? 's' : ''} par semaine.` : 'Sport : non suivi.'));
        const small = choice.sportEnabled ? sportProblems({ enabled: true, plan: choice.sportPlan }, null, 99).small : [];
        if (small.length) nodes.push(el('div', { class: 'pl-hint', 'data-ob-sport-small': '1' }, `Moins de 5 % des séances pour : ${small.map(id => sportOpts.sports.find(x => x.id === id)?.label || '').filter(Boolean).join(', ')}. Ces sports compteront très peu.`));
        if (!chk.ok) nodes.push(el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-ob-error': '1' }, chk.problems.join(' ')));
        host.replaceChildren(...nodes);
        btn.disabled = !(pv && chk.ok);
      })();
      return el('div', {}, [host, el('div', { class: 'ob-actions' }, [btn])]);
    }
    return el('div', { class: 'ob-actions', style: 'flex-direction:column' }, Object.entries(programs()).map(([id, p]) =>   // page 5 : un bouton par programme
      el('button', { class: 'btn primary', onclick: () => { draft.who = id; next(); } }, `${p.label} · groupe ${p.group}`)));
  };

  // dir : 1 = Suivant, -1 = Retour, 0 = sans animation. Même mouvement que le changement d'onglet (glissement court + fondu).
  const paint = (dir = 0) => {
    seq++;
    const pg = pages[i];
    const nodes = [
      el('div', { class: 'ob-dots' }, pages.map((_, k) => el('span', { class: 'ob-dot' + (k === i ? ' on' : '') }))),
      el('div', { class: 'ob-card' }, [
        ...(preview ? [el('small', { class: 'mute', style: 'display:block' }, 'Aperçu du nouveau tutoriel : rien n’est enregistré')] : []),
        el('div', { class: 'ob-ico', html: iconHtml(pg.icon) }),
        el('h2', {}, pg.title),
        ...(pg.text ? [el('p', { class: 'mute' }, pg.text)] : []),
        body(pg),
        ...(err ? [el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-ob-error': '1', style: 'margin-top:14px' }, err.join(' ')),
          el('button', { type: 'button', class: 'btn ghost full', 'data-ob-skip': '1', style: 'margin-top:10px', onclick: () => { err = null; finish(true); } }, 'Terminer sans choisir de formation')] : [])
      ]),
      ...(i > 0 ? [el('button', { class: 'btn ghost sm ob-back', onclick: () => { if (animating) return; err = null; i--; paint(-1); } }, 'Retour')] : [])
    ];
    const swap = () => { overlay.replaceChildren(...nodes); overlay.scrollTop = 0; };   // chaque page s'ouvre en haut (les pages longues défilent)
    const old = overlay.querySelector('.ob-card');
    if (!dir || !old || !old.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { swap(); return; }
    animating = true;
    const out = old.animate([{ opacity: 1, transform: 'translate3d(0,0,0)' }, { opacity: 0, transform: `translate3d(${-dir * 14}px,0,0)` }], { duration: 120, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    out.finished.catch(() => {}).then(() => {
      swap(); animating = false;
      const inn = overlay.querySelector('.ob-card').animate([{ opacity: 0, transform: `translate3d(${dir * 20}px,0,0)` }, { opacity: 1, transform: 'translate3d(0,0,0)' }], { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' });
      inn.finished.then(() => inn.cancel()).catch(() => {});
    });
  };
  paint();
}
