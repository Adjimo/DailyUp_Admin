// L8.3 — Écran « Ma formation sur mesure », partie 1 : cartes de compétences. Saisies = panneau du bas de l'app (ui/sheet.js : askText, askConfirm, pickGrid), jamais de select / prompt / confirm natifs.
// Départ (page blanche, formation du catalogue, formation actuelle) → brouillon EN MÉMOIRE (features/custom-model.js) → cartes : renommer, icône, ajouter, retirer → « Enregistrer » en DEUX appuis.
// Le 1er appui n'écrit RIEN. La SEULE écriture est `saveCustomDraft` (features/custom-apply.js : profil neuf = remplace la formation, avec historique = nouvelle formation « à venir », jamais de recalcul du passé).
// L8.4 : chaque matière est un bouton qui ouvre un panneau (curseur de part, verrou, renommer, retirer) ; la carte se met à jour PENDANT le glissement ; « + Matière » par carte. Tous les textes (dont les noms saisis) sont posés en nœuds texte, jamais en HTML ; seul le dessin des icônes (iconHtml) passe en HTML.
// L8.5 : l'aperçu du radar (pages/custom-radar.js) se redessine à chaque paint(), donc pendant le glissement du curseur ; il ne lit que le brouillon.
// Options de test : `model` (modèle stocké), `draft` (brouillon de départ), `save` (remplace saveCustomDraft). `onDone(text)` après une écriture réussie.
import { el } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { askText, askConfirm, pickGrid, openPanel } from '../ui/sheet.js';
import { modal } from './echeances.js';
import { radarPreview } from './custom-radar.js';
import { saveCustomDraft } from '../features/custom-apply.js';
import { LABEL_MAX, NAME_MAX } from '../features/custom-model.js';
import { formationStep, newChoiceState, formationReady } from './onboarding-steps.js';
import * as model from '../features/model.js';
import * as S from '../features/custom-screen.js';

export function openCustomFormation(opts = {}) {
  const host = el('div', { class: 'pl-form cf', 'data-cf': '1' });
  let m = opts.model === undefined ? null : opts.model, draft = opts.draft || null, loadErr = false;
  let note = '', noteBad = false, armed = false, busy = false, catalog = null;
  let close = () => {};
  const say = (text, bad = true) => { note = text; noteBad = bad; armed = false; paint(); };
  const noteNode = () => (note ? el('div', { class: 'pl-note tt-msg' + (noteBad ? ' tt-err' : ''), role: noteBad ? 'alert' : 'status', 'data-cf-msg': noteBad ? 'err' : 'ok' }, note) : null);
  const take = (r) => { if (!r.ok) { say(r.text); return false; } draft = r.draft; note = ''; armed = false; paint(); return true; };

  // ── Écran de départ ──
  const startCard = (key, title, hint, onclick) => el('button', { type: 'button', class: 'pl-card pl-tap cf-start', 'data-cf-start': key, onclick }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, title), el('div', { class: 'pl-meta' }, hint)])]);
  const paintStart = () => {
    const nodes = [el('h3', { class: 'tt-day' }, S.SMSG.START)];
    nodes.push(startCard('blank', 'Page blanche', S.SMSG.BLANK_HINT, () => { take(S.startBlank(m)); }));
    if (S.canStartFromCurrent(m)) nodes.push(startCard('current', 'Ma formation actuelle', S.SMSG.CURRENT_HINT, () => { take(S.startFromCurrent(m)); }));
    nodes.push(startCard('catalog', 'Une formation du catalogue', S.SMSG.CATALOG_HINT, () => { catalog = catalog || { state: newChoiceState() }; paint(); }));
    if (catalog) {
      const go = el('button', { type: 'button', class: 'btn primary full', 'data-cf-catalog-go': '1', disabled: formationReady(catalog.state) ? undefined : 'disabled', onclick: async () => {
        if (!formationReady(catalog.state)) return false;
        const r = await S.startFromFormation(m, catalog.state.formationId, catalog.state.chosen);
        if (take(r)) catalog = null;
      } }, 'Partir de cette formation');
      const step = formationStep(catalog.state, () => { if (formationReady(catalog.state)) go.removeAttribute('disabled'); else go.setAttribute('disabled', 'disabled'); });
      nodes.push(el('div', { class: 'cf-catalog', 'data-cf-catalog': '1' }, [step, go]));
    }
    const n = noteNode(); if (n) nodes.push(n);
    host.replaceChildren(...nodes);
  };

  // ── Éditeur : cartes de compétences ──
  const rename = async (c) => {
    const v = await askText({ title: 'Nom de la compétence', value: c.label, maxLength: LABEL_MAX });
    if (v !== null) take(S.renameCard(draft, c.id, v));
  };
  const chooseIcon = async (c) => {
    const v = await pickGrid({ title: 'Icône de la compétence', value: c.icon, columns: 4, options: S.ICON_CHOICES.map((x) => ({ value: x.value, label: x.label, html: iconHtml(x.value) })) });
    if (v !== null && v !== c.icon) take(S.setIcon(draft, c.id, v));
  };
  const remove = async (c) => {
    const ok = await askConfirm({ title: `Retirer « ${c.label} » ?`, text: S.removeNote(draft, c.id) || '', confirmLabel: 'Retirer', danger: true });
    if (ok) take(S.removeCard(draft, c.id));
  };
  const add = async () => {
    const v = await askText({ title: 'Nouvelle compétence', placeholder: 'Ex. Langues, Projet…', maxLength: LABEL_MAX, confirmLabel: 'Ajouter' });
    if (v !== null) take(S.addCard(draft, v));
  };
  const addSubject = async (c) => {
    const v = await askText({ title: `Nouvelle matière : ${c.label}`, placeholder: 'Ex. Algèbre, Oral…', maxLength: LABEL_MAX, confirmLabel: 'Ajouter' });
    if (v !== null) take(S.addSub(draft, c.id, v));
  };
  // Panneau d'une matière : curseur (plage fournie par la logique), verrou, renommer, retirer. Le brouillon est mis à jour à chaque mouvement ; seul le texte du panneau change (le curseur n'est jamais recréé pendant le glissement).
  const openSubject = (sid) => openPanel('Régler une matière', (close) => {
    const box = el('div', { class: 'ap-sheet-body cf-sub', 'data-cf-panel': '1' });
    const err = el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', hidden: 'hidden', 'data-cf-sub-msg': '1' });
    const showErr = (text) => { err.textContent = text; if (text) err.removeAttribute('hidden'); else err.setAttribute('hidden', 'hidden'); };
    const changed = (r) => { draft = r.draft; note = ''; armed = false; paint(); };
    const draw = () => {
      const v = S.subjectOf(draft, sid); if (!v) { close(null); return; }
      const out = el('b', { class: 'cf-sub-pct', 'data-cf-sub-pct': '1' }, v.pctText), lim = el('div', { class: 'cs-hint', 'data-cf-sub-range': '1' }, v.range ? `De ${String(v.range.min).replace('.', ',')} % à ${String(v.range.max).replace('.', ',')} %` : v.why);
      const range = el('input', { type: 'range', class: 'cf-range', 'data-cf-range': '1', min: String(v.range ? v.range.min : 1), max: String(v.range ? v.range.max : 100), step: '0.1', value: String(v.pct), 'aria-label': `Part de ${v.label}`, disabled: v.range ? undefined : 'disabled' });
      range.addEventListener('input', () => {
        const r = S.setPct(draft, sid, Number(range.value)); if (!r.ok) { showErr(r.text); return; }
        showErr(''); changed(r); const n = S.subjectOf(draft, sid); out.textContent = n.pctText; range.setAttribute('aria-valuetext', n.pctText);
      });
      box.replaceChildren(
        el('div', { class: 'cf-sub-head' }, [el('div', { class: 'pl-body' }, [el('div', { class: 'cs-hint' }, v.comp.label), el('div', { class: 'pl-title cf-title', 'data-cf-sub-name': '1' }, v.label)]), out]),
        range, lim, err,
        el('button', { type: 'button', class: 'btn ghost full', 'data-cf-lock': '1', 'aria-pressed': v.locked ? 'true' : 'false', onclick: () => { const r = S.toggleLock(draft, sid); if (!r.ok) { showErr(r.text); return; } showErr(''); changed(r); draw(); } }, v.locked ? 'Déverrouiller la part' : 'Verrouiller la part'),
        el('div', { class: 'cf-actions' }, [
          el('button', { type: 'button', class: 'btn ghost sm', 'data-cf-sub-rename': '1', onclick: async () => {
            const nv = await askText({ title: 'Nom de la matière', value: v.label, maxLength: LABEL_MAX }); if (nv === null) return;
            const r = S.renameSub(draft, sid, nv); if (!r.ok) { showErr(r.text); return; } showErr(''); changed(r); draw();
          } }, 'Renommer'),
          el('button', { type: 'button', class: 'btn ghost sm danger', 'data-cf-sub-remove': '1', disabled: v.canRemove ? undefined : 'disabled', onclick: async () => {
            if (!(await askConfirm({ title: `Retirer « ${v.label} » ?`, text: S.removeSubNote(draft, sid) || '', confirmLabel: 'Retirer', danger: true }))) return;
            const r = S.removeSub(draft, sid); if (!r.ok) { showErr(r.text); return; } changed(r); close(null);
          } }, 'Retirer')
        ])
      );
    };
    draw(); return box;
  });
  const card = (c) => el('div', { class: 'pl-card cf-card', 'data-cf-card': c.id }, [
    el('button', { type: 'button', class: 'cf-ico', 'data-cf-icon': c.id, 'aria-label': `Changer l’icône : ${c.label}`, onclick: () => chooseIcon(c), html: iconHtml(c.icon) }),
    el('div', { class: 'pl-body' }, [
      el('div', { class: 'cf-head' }, [el('div', { class: 'pl-title cf-title', 'data-cf-title': c.id }, c.label), el('span', { class: 'cf-pct', 'data-cf-pct': c.id }, c.pctText)]),
      el('div', { class: 'fm-chips' }, c.subjects.map((s) => el('button', { type: 'button', class: 'fm-chip cf-chip' + (s.locked ? ' locked' : ''), 'data-cf-subject': s.id, 'aria-label': `Régler ${s.label}, ${s.pctText}${s.locked ? ', verrouillée' : ''}`, onclick: () => openSubject(s.id) }, `${s.label} · ${s.pctText}${s.locked ? ' 🔒' : ''}`))),
      el('div', { class: 'cf-actions' }, [
        el('button', { type: 'button', class: 'btn ghost sm', 'data-cf-rename': c.id, 'aria-label': `Renommer ${c.label}`, onclick: () => rename(c) }, 'Renommer'),
        el('button', { type: 'button', class: 'btn ghost sm', 'data-cf-add-subject': c.id, 'aria-label': `Ajouter une matière à ${c.label}`, disabled: c.canAddSubject ? undefined : 'disabled', onclick: () => addSubject(c) }, '+ Matière'),
        el('button', { type: 'button', class: 'btn ghost sm danger', 'data-cf-remove': c.id, 'aria-label': `Retirer ${c.label}`, disabled: c.canRemove ? undefined : 'disabled', onclick: () => remove(c) }, 'Retirer')
      ])
    ])
  ]);
  const save = async () => {
    if (busy) return false;
    const s = S.summaryOf(draft);
    if (!s.ready) { say(S.SMSG.SAVE_BAD); return false; }
    if (!armed) { armed = true; note = S.SMSG.ARM_SAVE; noteBad = false; paint(); return false; }
    busy = true;
    let r; try { r = await (opts.save || saveCustomDraft)(draft); } catch { r = { ok: false, text: 'Enregistrement impossible. Rien n’a été modifié.' }; }
    busy = false; armed = false;
    if (!r || !r.ok) { say(r?.text || 'Enregistrement impossible. Rien n’a été modifié.'); return false; }
    close(); opts.onDone?.(r.text);
  };
  const paintEditor = () => {
    const s = S.summaryOf(draft), cards = S.cardsOf(draft);
    const nodes = [
      el('div', { class: 'cf-name' }, [
        el('div', { class: 'pl-body' }, [el('div', { class: 'cs-hint' }, 'Nom de ma formation'), el('b', { 'data-cf-name': '1' }, draft.name)]),
        el('button', { type: 'button', class: 'btn ghost sm', 'data-cf-rename-name': '1', onclick: async () => {
          const v = await askText({ title: 'Nom de ma formation', value: draft.name, maxLength: NAME_MAX });
          if (v !== null) take(S.renameFormation(draft, v));
        } }, 'Renommer')
      ]),
      el('div', { class: 'cf-sum', 'data-cf-summary': '1' }, s.text),
      radarPreview(draft),
      ...cards.map(card),
      el('button', { type: 'button', class: 'btn ghost full', 'data-cf-add': '1', disabled: s.canAdd ? undefined : 'disabled', onclick: add }, '+ Ajouter une compétence')
    ];
    if (!s.canAdd) nodes.push(el('div', { class: 'pl-hint', 'data-cf-full': '1' }, S.SMSG.ADD_FULL));
    nodes.push(el('div', { class: 'pl-hint', 'data-cf-hint': '1' }, S.SMSG.MATTERS_HINT));
    if (!s.ready) nodes.push(el('div', { class: 'pl-note tt-msg tt-err', 'data-cf-problem': '1' }, s.problems[0]));
    const n = noteNode(); if (n) nodes.push(n);
    nodes.push(
      el('button', { type: 'button', class: 'btn primary full', 'data-cf-save': '1', disabled: s.ready ? undefined : 'disabled', onclick: save }, armed ? 'Confirmer encore une fois' : 'Enregistrer ma formation'),
      el('button', { type: 'button', class: 'btn ghost full', 'data-cf-restart': '1', onclick: async () => {
        if (await askConfirm({ title: 'Recommencer ?', text: 'Ton brouillon sera abandonné. Rien n’a été écrit.', confirmLabel: 'Recommencer', danger: true })) { draft = null; catalog = null; note = ''; armed = false; paint(); }
      } }, 'Recommencer')
    );
    host.replaceChildren(...nodes);
  };

  function paint() {
    if (m === null) { host.replaceChildren(el('div', { class: loadErr ? 'pl-note tt-msg tt-err' : 'pl-hint', 'data-cf-loading': '1' }, loadErr ? 'Ton profil n’est pas lisible pour le moment. Réessaie plus tard.' : 'Chargement…')); return; }
    if (draft) paintEditor(); else paintStart();
  }
  close = modal('Formation sur mesure', host);
  paint();
  if (m === null) model.getModel().then((x) => { m = x || { epochs: [] }; paint(); }).catch(() => { loadErr = true; paint(); });
  return () => close();
}
