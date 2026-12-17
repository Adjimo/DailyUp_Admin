// E6.5b — Dépliant « Ma formation » (Options) : formation en cours, formation à venir, toutes les formations avec leurs trophées (vue en lecture seule, E6.5b-1)
// + « Changer de formation » et « Annuler le changement » (E6.5b-2) : DEUX appuis, le 1er n'écrit RIEN ; toute écriture passe par features/my-formation-change.js.
// Les textes viennent des features (screenModel, CMSG, MSG) ou du pack et sont posés en nœuds texte, jamais en HTML.
import { el } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { loadMyFormation, screenModel, MSG } from '../features/my-formation.js';
import { changeFormation, cancelChange, CMSG } from '../features/my-formation-change.js';
import { formationStep, newChoiceState, formationReady } from './onboarding-steps.js';
import { openCustomFormation } from './custom-formation.js';
import { resolveChosen } from '../features/model-edit.js';
import { weightItems, weightsChanged } from '../features/onboarding-weights.js';
import { weightsPanel } from './onboarding-weights.js';

const block = (title, r, texts) => el('div', { class: 'mf-block', 'data-mf-block': r.state }, [
  el('div', { class: 'cs-hint' }, title),
  el('b', { 'data-mf-name': '1' }, r.name),
  el('div', { class: 'mute text-xs' }, r.period),
  r.specialties ? el('div', { class: 'mute text-xs' }, r.specialties) : null,
  ...(r.trophies.length ? r.trophies.map((t) => el('div', { class: 'text-xs', 'data-mf-trophy': '1' }, `${t.label} : ${t.text}`)) : (r.state === 'past' ? [el('div', { class: 'mute text-xs' }, texts.noTrophy)] : []))
]);

// Panneau « Changer de formation » (en ligne dans le dépliant) : choix (recherche + spécialités, briques de l'onboarding) puis confirmation en deux appuis.
// `state` peut être fourni (tests) ; `onDone(text)` après une écriture réussie.
export function changePanel({ state = newChoiceState(), onDone } = {}) {
  const node = el('div', { class: 'pl-form-in mf-change', 'data-mf-change-panel': '1' });
  const msg = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-mf-msg': '1' });
  let armed = false;
  const say = (text, err = true) => { msg.hidden = false; msg.textContent = text; msg.className = 'pl-note tt-msg' + (err ? ' tt-err' : ''); };
  const confirm = el('button', { type: 'button', class: 'btn full', 'data-mf-confirm': '1', onclick: async () => {
    if (!formationReady(state)) { armed = false; confirm.textContent = 'Confirmer le changement'; say(CMSG.NOT_READY); return false; }
    if (!armed) { armed = true; confirm.textContent = 'Confirmer encore une fois'; say(CMSG.ARM_CHANGE, false); return false; }
    const ws = wState && wState.key === wKey() ? wState : null;
    const r = await changeFormation({ formationId: state.formationId, chosen: state.chosen, ...(ws && weightsChanged(ws.base, ws.items) ? { items: ws.items } : {}) });
    armed = false; confirm.textContent = 'Confirmer le changement';
    if (!r.ok) { say(r.text); return false; }
    onDone?.(r.text);
  } }, 'Confirmer le changement');
  // D190 : parts des compétences réglables (mêmes curseurs que le tutoriel, D185) dès que la formation est prête ; remises à l'exemple si la formation ou les spécialités changent.
  const wHost = el('div', { 'data-mf-weights': '1' });
  let wState = null, seq = 0;
  const wKey = () => `${state.formationId}|${(state.chosen || []).join(',')}`;
  const drawWeights = async () => {
    const mine = ++seq;
    if (!formationReady(state)) { wState = null; wHost.replaceChildren(); return; }
    if (wState && wState.key === wKey()) return;
    const rr = await resolveChosen(state.formationId, state.chosen).catch(() => null);
    if (mine !== seq) return;
    const base = rr && rr.ok ? weightItems(rr.resolved) : null;
    wState = base ? { key: wKey(), base, items: base.map((x) => ({ ...x })) } : null;
    wHost.replaceChildren(...(wState ? [weightsPanel(wState, () => { armed = false; confirm.textContent = 'Confirmer le changement'; })] : []));
  };
  const step = formationStep(state, () => { armed = false; confirm.textContent = 'Confirmer le changement'; msg.hidden = true; drawWeights(); }, { onCustom: () => openCustomFormation({ onDone }) });
  node.append(step, wHost, confirm, msg);
  drawWeights();
  return node;
}

// D190 : `embedded` = section sans dépliant (rangée par la page Options dans son dépliant « Ma formation »).
export function renderMyFormation(holder, { embedded = false } = {}) {
  const fold = embedded ? el('div', { class: 'opt-sec', 'data-my-formation': '1' }) : el('details', { class: 'card mb-3 cs-fold opt-fold', 'data-my-formation': '1' }, [el('summary', { class: 'cs-fold-head', html: iconHtml('star') + '<span>Ma formation</span>' })]);
  const body = el('div', { class: embedded ? 'opt-sec-body' : 'cs-card' }, []);
  fold.appendChild(body); holder.appendChild(fold);
  let note = '';
  const paint = async () => {
    let view; try { view = await loadMyFormation(); } catch { body.replaceChildren(el('div', { class: 'cs-hint' }, 'Vue indisponible.')); return; }
    const s = screenModel(view), t = s.texts, nodes = [];
    if (note) nodes.push(el('div', { class: 'pl-note', role: 'status', 'data-mf-note': '1' }, note));
    if (s.current) nodes.push(block(t.current, s.current, t));
    if (s.upcoming) nodes.push(block(t.upcoming, s.upcoming, t)); else nodes.push(el('div', { class: 'cs-hint', 'data-mf-none': '1' }, t.noUpcoming));
    const pastRows = s.epochs.filter((r) => r.state === 'past'); // D178 : la formation en cours et celle à venir sont déjà affichées au-dessus
    const history = [];   // v5.5.7 : rangé après les boutons « Changer de formation », pour ne pas les repousser loin sous une longue liste
    if (pastRows.length) {
      history.push(el('div', { class: 'cs-hint mt-3' }, t.history));
      for (const r of pastRows) history.push(block(r.state === 'past' ? 'Terminée' : r.state === 'current' ? t.current : t.upcoming, r, t));
    }
    const done = (text) => { note = text; paint(); };
    const slot = el('div', {});
    if (view.upcoming?.cancellable) {
      let armed = false;
      const cancel = el('button', { type: 'button', class: 'btn full danger mt-3', 'data-mf-cancel': '1', onclick: async () => {
        if (!armed) { armed = true; cancel.textContent = 'Confirmer l’annulation'; note2.hidden = false; note2.textContent = CMSG.ARM_CANCEL; return false; }
        const r = await cancelChange(); armed = false;
        if (!r.ok) { cancel.textContent = 'Annuler le changement'; note2.hidden = false; note2.textContent = r.text; return false; }
        done(r.text);
      } }, 'Annuler le changement');
      const note2 = el('div', { class: 'pl-note tt-msg', role: 'alert', hidden: 'hidden', 'data-mf-cancel-msg': '1' });
      nodes.push(cancel, note2);
    }
    if (view.limitReached && !view.upcoming) nodes.push(el('div', { class: 'pl-note', 'data-mf-limit': '1' }, MSG.LIMIT));
    else {
      const open = el('button', { type: 'button', class: 'btn ghost full mt-3', 'data-mf-change': '1', onclick: () => { slot.replaceChildren(changePanel({ onDone: done })); open.hidden = true; } }, view.upcoming ? 'Remplacer le changement prévu' : 'Changer de formation');
      const custom = el('button', { type: 'button', class: 'btn ghost full mt-3', 'data-mf-custom': '1', onclick: () => { openCustomFormation({ onDone: done }); } }, 'Créer / modifier sur mesure');   // L8.3
      nodes.push(open, slot, custom);
    }
    body.replaceChildren(...nodes, ...history);
  };
  paint();
}
