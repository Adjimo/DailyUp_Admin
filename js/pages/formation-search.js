// E6.3 — Écran « Formation » : champ de recherche, catégorie, résultats, aperçu. LECTURE SEULE : rien n'est écrit.
// `opts.onChoose(formationId)` (facultatif) : si fourni, l'aperçu offre « Choisir cette formation » (utilisé par l'onboarding en E6.4) ; sinon aucun bouton d'action.
// Tous les textes viennent des packs et sont posés en nœuds texte, jamais en HTML.
import { el } from '../ui/helpers.js';
import { modal } from './echeances.js';
import { categoryChoices, listFormations, formationPreview, pctText, ESTIMATION_LABEL, ESTIMATION_NOTE } from '../features/formation-view.js';

export function previewNode(pv) {
  const box = el('div', { class: 'pl-list fm-preview', 'data-fm-preview': pv.id });
  box.appendChild(el('div', { class: 'pl-card' }, [el('div', { class: 'pl-body' }, [
    el('div', { class: 'pl-title', 'data-fm-title': '1' }, pv.label),
    el('div', { class: 'pl-meta' }, pv.categoryLabel),
    ...(pv.estimation ? [el('div', { class: 'pl-meta', 'data-fm-estimation': '1' }, ESTIMATION_LABEL)] : [])
  ])]));
  if (pv.workPct) box.appendChild(el('div', { class: 'pl-hint', 'data-fm-work': '1' }, `Part du temps libre consacrée au travail : environ ${pctText(pv.workPct.value)}` + (pv.workPct.min != null && pv.workPct.max != null ? ` (entre ${pctText(pv.workPct.min)} et ${pctText(pv.workPct.max)})` : '') + '.'));
  box.appendChild(el('h3', { class: 'tt-day' }, 'Compétences et répartition du travail'));
  for (const c of pv.competences) {
    box.appendChild(el('div', { class: 'pl-card', 'data-fm-comp': c.id }, [el('div', { class: 'pl-body' }, [
      el('div', { class: 'pl-title' }, `${c.label} · ${pctText(c.pct)}`),
      ...c.subjects.map((s) => el('div', { class: 'pl-meta', 'data-fm-subject': s.id }, `${s.label} · ${pctText(s.pct)}`))
    ])]));
  }
  if (pv.specialties) {
    const s = pv.specialties;
    box.appendChild(el('div', { class: 'pl-card', 'data-fm-spe': '1' }, [el('div', { class: 'pl-body' }, [
      el('div', { class: 'pl-title' }, `Tes spécialités · ${pctText(100 - s.tronc)}`),
      el('div', { class: 'pl-meta' }, `${s.slots === 1 ? '1 spécialité' : `${s.slots} spécialités`} à choisir ensuite parmi ${s.catalog.length}${s.each ? ` (environ ${pctText(s.each)} chacune)` : ''}.`),
      el('div', { class: 'pl-meta' }, s.catalog.join(' · '))
    ])]));
  }
  box.appendChild(el('div', { class: 'pl-hint' }, 'Le sport et la discipline s’ajoutent à ces compétences pour toutes les formations.'));
  if (pv.estimation) box.appendChild(el('div', { class: 'pl-hint', 'data-fm-note': '1' }, ESTIMATION_NOTE));
  return box;
}

export function openFormationSearch(opts = {}) {
  const host = el('div', { class: 'pl-form fm-search' });
  let query = '', category = '', seq = 0;
  const input = el('input', { type: 'search', class: 'fm-q', placeholder: 'Ex. PCSI, BTS, licence droit…', 'aria-label': 'Rechercher une formation', autocomplete: 'off', 'data-fm-query': '1' });
  const select = el('select', { 'aria-label': 'Catégorie', 'data-fm-category': '1' });
  const results = el('div', { class: 'pl-list', 'data-fm-results': '1' });
  const count = el('div', { class: 'pl-hint', 'data-fm-count': '1' });

  const refresh = async () => {
    const my = ++seq;
    let r;
    try { r = await listFormations({ query, category }); } catch { if (my === seq) { results.replaceChildren(el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-fm-error': '1' }, 'Les formations ne sont pas disponibles pour le moment. Vérifie ta connexion puis réessaie.')); count.textContent = ''; } return; }
    if (my !== seq) return;   // une recherche plus récente a pris le relais
    count.textContent = r.total === 0 ? 'Aucune formation trouvée.' : r.truncated ? `${r.total} formations : affine ta recherche pour voir les autres.` : (r.total === 1 ? '1 formation' : `${r.total} formations`);
    results.replaceChildren(...r.items.map((f) => el('button', { type: 'button', class: 'pl-card pl-tap fm-item', 'data-fm-item': f.id, onclick: () => showPreview(f.id) }, [el('div', { class: 'pl-body' }, [el('div', { class: 'pl-title' }, f.label), el('div', { class: 'pl-meta' }, f.categoryLabel)])])));
  };

  const draw = () => host.replaceChildren(el('label', { class: 'pl-field' }, [el('span', {}, 'Rechercher'), input]), el('label', { class: 'pl-field' }, [el('span', {}, 'Catégorie'), select]), count, results);

  const showPreview = async (id) => {
    let pv = null;
    try { pv = await formationPreview(id); } catch { pv = null; }
    const nodes = [];
    if (!pv) nodes.push(el('div', { class: 'pl-note tt-msg tt-err', role: 'alert', 'data-fm-error': '1' }, 'Cette formation n’est pas disponible pour le moment.'));
    else nodes.push(previewNode(pv));
    if (pv && typeof opts.onChoose === 'function') nodes.push(el('button', { type: 'button', class: 'btn full', 'data-fm-choose': pv.id, onclick: () => opts.onChoose(pv.id) }, 'Choisir cette formation'));
    nodes.push(el('button', { type: 'button', class: 'btn ghost full', 'data-fm-back': '1', onclick: () => { draw(); refresh(); } }, 'Retour'));
    host.replaceChildren(...nodes);
  };

  input.addEventListener('input', () => { query = input.value; refresh(); });
  select.addEventListener('change', () => { category = select.value; refresh(); });
  select.appendChild(el('option', { value: '' }, 'Toutes les catégories'));
  draw(); refresh();
  categoryChoices().then((cs) => { for (const c of cs) select.appendChild(el('option', { value: c.id }, `${c.label} (${c.count})`)); }).catch(() => {});
  return modal('Formation', host);
}
