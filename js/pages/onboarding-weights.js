// D185 (R25) — Curseurs des parts de compétences dans l'Aperçu du tutoriel (profil NEUF). Aucune écriture : modifie seulement `state.items` (voir features/onboarding-weights.js).
// Tous les textes sont posés en nœuds texte. Le curseur déplacé n'est jamais recréé (il garde le doigt) ; les autres suivent.
import { el } from '../ui/helpers.js';
import { iconHtml } from '../ui/icons.js';
import { weightRange, setWeight, weightsChanged, radarDraft, WEIGHT_MSG } from '../features/onboarding-weights.js';
import { radarPreview } from './custom-radar.js';

const fmt = (t) => `${String(t / 10).replace('.', ',')} %`;

// state : { base:[items d'origine], items:[items courants] } (modifié sur place) ; onChange() : prévient la page (ex. rien à faire de plus : la page lit state.items au moment d'écrire).
export function weightsPanel(state, onChange = () => {}) {
  const rows = new Map(), radarHost = el('div', { 'data-ob-radar': '1' });
  const drawRadar = () => { let r = null; try { r = radarPreview(radarDraft(state.items)); } catch { r = null; } radarHost.replaceChildren(...(r ? [r] : [])); };
  const reset = el('button', { type: 'button', class: 'btn ghost sm', 'data-ob-weights-reset': '1', onclick: () => { state.items = state.base.map((x) => ({ ...x })); sync(); onChange(); } }, WEIGHT_MSG.RESET);
  const sync = () => {
    for (const it of state.items) {
      const r = rows.get(it.id), rg = weightRange(state.items, it.id);
      r.out.textContent = fmt(it.t);
      r.input.min = String(Math.ceil(rg.min / 10)); r.input.max = String(Math.floor(rg.max / 10));
      if (document.activeElement !== r.input || +r.input.value * 10 !== it.t) r.input.value = String(it.t / 10);
    }
    reset.hidden = !weightsChanged(state.base, state.items);
    drawRadar();
  };
  const list = state.items.map((it) => {
    const out = el('b', { class: 'ob-w-val', 'data-ob-weight-val': it.id }, fmt(it.t));
    const input = el('input', { type: 'range', class: 'ob-range', step: 1, min: 0, max: 100, value: it.t / 10, 'data-ob-weight': it.id, 'aria-label': it.label });
    input.addEventListener('input', () => {
      const n = setWeight(state.items, it.id, +input.value * 10);
      if (n) { state.items = n; sync(); onChange(); }
    });
    rows.set(it.id, { out, input });
    const ico = el('span', { class: 'ob-w-ico' }); ico.innerHTML = iconHtml(it.icon);
    return el('div', { class: 'ob-w-row' }, [el('div', { class: 'ob-w-head' }, [ico, el('span', { class: 'ob-w-name' }, it.label), out]), input]);
  });
  const box = el('div', { class: 'ob-weights', 'data-ob-weights': '1' }, [el('div', { class: 'pl-hint' }, WEIGHT_MSG.HINT), radarHost, ...list, el('div', { class: 'ob-w-foot' }, [el('small', { class: 'mute' }, WEIGHT_MSG.TOTAL), reset])]);
  sync();
  return box;
}
