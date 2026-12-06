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

export function formationStep(state, onChange = () => {}) {
  const host = el('div', { class: 'ob-formation', 'data-ob-formation': '1' });
  const draw = () => {
    const nodes = [el('div', { class: 'pl-card', 'data-ob-selected': state.formationId || '' }, [el('div', { class: 'pl-body' }, [
      el('div', { class: 'pl-title' }, state.formationId ? state.formationLabel : 'Aucune formation choisie'),
      el('div', { class: 'pl-meta' }, state.formationId ? 'Tu pourras la changer plus tard.' : 'Cherche ta classe ou ta filière, puis regarde l’aperçu.')
    ])])];
    nodes.push(el('button', { type: 'button', class: 'btn primary full', 'data-ob-pick': '1', onclick: () => {
      const close = openFormationSearch({ onChoose: async (id) => {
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
      nodes.push(el('h3', { class: 'tt-day' }, `Tes spécialités (${state.chosen.length} sur ${s.slots})`));
      nodes.push(el('div', { class: 'pl-hint' }, `Choisis de ${s.min} à ${s.slots} spécialités : elles se partagent ${pctText(100 - s.tronc)} du travail.`));
      nodes.push(el('div', { class: 'pl-list' }, s.catalog.map((c) => {
        const on = state.chosen.includes(c.id);
        return el('button', { type: 'button', class: 'pl-card pl-tap ob-pick' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', 'data-ob-spe': c.id,
          onclick: () => { state.chosen = toggleSpecialty(state.chosen, c.id, s.slots); draw(); onChange(); } }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, (on ? '✓ ' : '') + c.label)])]);
      })));
    }
    host.replaceChildren(...nodes);
  };
  draw();
  return host;
}

// `choices` = résultat de sportChoices() : { sports:[{id,label}], maxSports }
export function sportStep(state, choices, onChange = () => {}) {
  const host = el('div', { class: 'ob-sport', 'data-ob-sport': '1' });
  const draw = () => {
    const nodes = [el('div', { class: 'ob-actions' }, [
      el('button', { type: 'button', class: 'btn' + (state.sportEnabled ? ' primary' : ' ghost'), 'aria-pressed': state.sportEnabled ? 'true' : 'false', 'data-ob-sport-yes': '1', onclick: () => { state.sportEnabled = true; draw(); onChange(); } }, 'Oui'),
      el('button', { type: 'button', class: 'btn' + (state.sportEnabled ? ' ghost' : ' primary'), 'aria-pressed': state.sportEnabled ? 'false' : 'true', 'data-ob-sport-no': '1', onclick: () => { state.sportEnabled = false; draw(); onChange(); } }, 'Non')
    ])];
    if (state.sportEnabled) {
      const n = Object.keys(state.sportPlan).length;
      nodes.push(el('div', { class: 'pl-hint', 'data-ob-sport-total': '1' }, n ? `${n} sport${n > 1 ? 's' : ''} · ${planTotal(state.sportPlan)} séance${planTotal(state.sportPlan) > 1 ? 's' : ''} par semaine` : `Choisis jusqu’à ${choices.maxSports} sports.`));
      nodes.push(el('div', { class: 'pl-list' }, choices.sports.map((sp) => {
        const on = sp.id in state.sportPlan;
        const row = [el('button', { type: 'button', class: 'pl-tap ob-sp' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', 'data-ob-sp': sp.id,
          onclick: () => { state.sportPlan = toggleSport(state.sportPlan, sp.id, choices.maxSports); draw(); onChange(); } }, (on ? '✓ ' : '') + sp.label)];
        if (on) row.push(el('span', { class: 'ob-step' }, [
          el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': `Une séance de moins : ${sp.label}`, 'data-ob-minus': sp.id, onclick: () => { state.sportPlan = setSessions(state.sportPlan, sp.id, state.sportPlan[sp.id] - 1); draw(); onChange(); } }, '−'),
          el('b', { 'data-ob-n': sp.id }, `${state.sportPlan[sp.id]} / sem.`),
          el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': `Une séance de plus : ${sp.label}`, 'data-ob-plus': sp.id, disabled: state.sportPlan[sp.id] >= MAX_SESSIONS ? 'disabled' : undefined, onclick: () => { state.sportPlan = setSessions(state.sportPlan, sp.id, state.sportPlan[sp.id] + 1); draw(); onChange(); } }, '+')
        ]));
        return el('div', { class: 'ob-sprow' }, row);
      })));
    }
    host.replaceChildren(...nodes);
  };
  draw();
  return host;
}
