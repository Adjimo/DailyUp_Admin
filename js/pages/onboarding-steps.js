// E6.4 (a) — Écrans « Formation » et « Sport » du tutoriel d'un profil NEUF : briques réutilisables, AUCUNE écriture.
// Chaque brique modifie l'objet `state` qu'on lui donne ({ formationId, formationLabel, spe, chosen, sportEnabled, sportPlan }) puis appelle `onChange()` ; le tutoriel (E6.4 b) lit `state`,
// valide avec `checkOnboardingChoice` et fait l'UNIQUE écriture (`setChosenModel`). Tous les textes sont posés en nœuds texte.
import { el } from '../ui/helpers.js';
import { openFormationSearch } from './formation-search.js';
import { formationPreview, pctText } from '../features/formation-view.js';
import { specialtyInfo, toggleSpecialty, toggleSport, setSessions, MAX_SESSIONS, planTotal } from '../features/onboarding-choice.js';

export const newChoiceState = () => ({ formationId: '', formationLabel: '', spe: null, chosen: [], sportEnabled: false, sportPlan: {} });

// Prêt à continuer ? (formation choisie ; spécialités en nombre valable quand la formation en demande)
export const formationReady = (s) => !!s.formationId && (!s.spe || (s.chosen.length >= s.spe.min && s.chosen.length <= s.spe.slots));
export const sportReady = (s) => !s.sportEnabled || Object.keys(s.sportPlan).length > 0;

export function formationStep(state, onChange = () => {}, extra = {}) {   // extra.onCustom (L8.3, facultatif) : ajoute au panneau de recherche le lien « formation sur mesure »
  const host = el('div', { class: 'ob-formation', 'data-ob-formation': '1' });
  const draw = () => {
    const nodes = [el('div', { class: 'pl-card ob-chosen' + (state.formationId ? ' on' : ''), 'data-ob-selected': state.formationId || '' }, [el('div', { class: 'pl-body' }, [
      el('div', { class: 'pl-title' }, state.formationId ? state.formationLabel : 'Aucune formation choisie')
    ])])];
    nodes.push(el('button', { type: 'button', class: 'btn full ob-big-btn' + (state.formationId ? ' ghost' : ' primary'), 'data-ob-pick': '1', onclick: () => {
      const close = openFormationSearch({ ...(typeof extra.onCustom === 'function' ? { onCustom: () => { close(); extra.onCustom(); } } : {}), onChoose: async (id) => {
        close();
        let pv = null; try { pv = await formationPreview(id); } catch { pv = null; }
        if (!pv) return;
        state.formationId = id; state.formationLabel = pv.label; state.chosen = [];
        try { state.spe = await specialtyInfo(id); } catch { state.spe = null; }
        draw(); onChange();
      } });
    } }, state.formationId ? 'Changer de formation' : 'Choisir ma formation'));
    if (state.formationId && state.spe) {
      const s = state.spe;
      nodes.push(el('h3', { class: 'tt-day' }, `Tes spécialités · ${state.chosen.length} sur ${s.slots}`));
      nodes.push(el('div', { class: 'ob-tiles' }, s.catalog.map((c) => {
        const on = state.chosen.includes(c.id);
        return el('button', { type: 'button', class: 'ob-tile ob-pick' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', 'data-ob-spe': c.id,
          onclick: () => { state.chosen = toggleSpecialty(state.chosen, c.id, s.slots); draw(); onChange(); } }, [el('span', { class: 'ob-tile-label' }, c.label), el('span', { class: 'ob-check', 'aria-hidden': 'true' }, on ? '✓' : '')]);
      })));
    }
    host.replaceChildren(...nodes);
  };
  draw();
  return host;
}

// `choices` = résultat de sportChoices() : { sports:[{id,label}], maxSports }
// E7 L1 (R6) : Oui / Non en deux grandes cartes ; chaque sport = une carte avec une case à cocher visible ; le nombre de séances apparaît DANS la carte choisie.
export function sportStep(state, choices, onChange = () => {}) {
  const host = el('div', { class: 'ob-sport', 'data-ob-sport': '1' });
  const draw = () => {
    const yn = (yes) => el('button', { type: 'button', class: 'ob-yn' + (state.sportEnabled === yes ? ' on' : ''), 'aria-pressed': state.sportEnabled === yes ? 'true' : 'false', [yes ? 'data-ob-sport-yes' : 'data-ob-sport-no']: '1',
      onclick: () => { state.sportEnabled = yes; draw(); onChange(); } }, [el('span', { class: 'ob-check', 'aria-hidden': 'true' }, state.sportEnabled === yes ? '✓' : ''), el('span', {}, yes ? 'Oui' : 'Non')]);
    const nodes = [el('div', { class: 'ob-yn-row' }, [yn(true), yn(false)])];
    if (state.sportEnabled) {
      const n = Object.keys(state.sportPlan).length;
      nodes.push(el('div', { class: 'ob-total', 'data-ob-sport-total': '1' }, n ? `${n} sport${n > 1 ? 's' : ''} · ${planTotal(state.sportPlan)} séance${planTotal(state.sportPlan) > 1 ? 's' : ''} par semaine` : `Touche les sports à suivre (jusqu’à ${choices.maxSports}).`));
      nodes.push(el('div', { class: 'ob-tiles' }, choices.sports.map((sp) => {
        const on = sp.id in state.sportPlan;
        const kids = [el('button', { type: 'button', class: 'ob-sp ob-tile-main', 'aria-pressed': on ? 'true' : 'false', 'data-ob-sp': sp.id,
          onclick: () => { state.sportPlan = toggleSport(state.sportPlan, sp.id, choices.maxSports); draw(); onChange(); } }, [el('span', { class: 'ob-tile-label' }, sp.label), el('span', { class: 'ob-check', 'aria-hidden': 'true' }, on ? '✓' : '')])];
        if (on) kids.push(el('span', { class: 'ob-step' }, [
          el('button', { type: 'button', class: 'ob-round', 'aria-label': `Une séance de moins : ${sp.label}`, 'data-ob-minus': sp.id, onclick: () => { state.sportPlan = setSessions(state.sportPlan, sp.id, state.sportPlan[sp.id] - 1); draw(); onChange(); } }, '−'),
          el('b', { 'data-ob-n': sp.id }, `${state.sportPlan[sp.id]} / sem.`),
          el('button', { type: 'button', class: 'ob-round', 'aria-label': `Une séance de plus : ${sp.label}`, 'data-ob-plus': sp.id, disabled: state.sportPlan[sp.id] >= MAX_SESSIONS ? 'disabled' : undefined, onclick: () => { state.sportPlan = setSessions(state.sportPlan, sp.id, state.sportPlan[sp.id] + 1); draw(); onChange(); } }, '+')
        ]));
        return el('div', { class: 'ob-tile' + (on ? ' on' : '') }, kids);
      })));
    }
    host.replaceChildren(...nodes);
  };
  draw();
  return host;
}
