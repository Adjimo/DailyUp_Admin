// E6.5a — « Ma formation » : vue en LECTURE SEULE des époques de modèle (D134). Logique pure + lectures ; AUCUNE écriture, AUCUN écran.
// Contenu : formation en cours, époque à venir (annulable : le bouton viendra en E6.5b), toutes les époques avec libellé de formation et dates,
// valeurs archivées = trophées (meta.trophies, écrites à la clôture d'une époque par le rejeu : caracs.js › run / replayEpochs).
// Libellés : ceux du PACK ; seule exception, le NOM d'une formation sur mesure (L8.2, D165). Messages fixes : aucune valeur saisie, aucun identifiant dans un message.
// Profil MP* migré, sans changement de formation : UNE époque, sans trophée.
import { loadPacks } from '../core/packs.js';
import { MAX_EPOCHS } from '../core/timetable.js';
import { todayNow } from './timetable-edit.js';
import { listModelEpochs } from './model-switch.js';
import { loadTrophies } from './caracs.js';
import * as model from './model.js';

export const MSG = {
  UNKNOWN: 'Formation non identifiée.',        // identifiant absent du pack (pack mis à jour) ou pack illisible
  NO_TROPHY: 'Aucun trophée pour le moment.',
  NO_UPCOMING: 'Aucun changement de formation prévu.',
  LIMIT: 'Le nombre maximal de changements de formation est atteint.'
};
const lab = (l) => (l && (l.fr || l.en)) || '';
const dayText = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
const r1 = (v) => Math.round(v * 10) / 10;

// Libellé de la formation d'une époque : formation choisie → son libellé dans le pack ; époque de départ (migrée, sans formation) → libellé de la variante du pack.
function labelOf(ep, packs) {
  if (typeof ep.custom?.name === 'string' && ep.custom.name) return ep.custom.name;   // L8.2 (D165) : formation SUR MESURE : le nom écrit par la personne (posé en texte par les écrans, jamais en HTML) ; ne dépend pas du pack
  if (!packs) return MSG.UNKNOWN;
  const pk = ep.pack || {};
  if (pk.formation) return lab(packs.formations?.find((f) => f.id === pk.formation)?.label) || MSG.UNKNOWN;
  const m = packs.models?.find((x) => x.id === pk.model);
  return lab(m?.variants?.find((v) => v.id === pk.variant)?.label) || lab(m?.label) || MSG.UNKNOWN;
}
function specialtiesOf(ep, packs) {
  const m = packs?.models?.find((x) => x.id === ep.pack?.model);
  return (ep.pack?.chosen || []).map((id) => lab((m?.spe_catalog || []).find((s) => s.id === id)?.label)).filter(Boolean);
}

// PURE : m = modèle stocké (jamais modifié), opts = { packs (ou null), trophies, today }.
// Retour : { epochs:[{ id, start, end, state:'past'|'current'|'upcoming', formation, specialties, competences:[{id,label}], startText, endText, cancellable, trophies:[{ competence, label, value, weeks, closedAt }] }],
//            current, upcoming (ou null), count, limit, limitReached, messages:{ noTrophy, noUpcoming, limit } }
export function buildMyFormation(m, { packs = null, trophies = [], today = todayNow() } = {}) {
  const list = Array.isArray(m?.epochs) && m.epochs.length ? listModelEpochs(m, today) : [];
  const byId = Object.fromEntries((m?.epochs || []).map((e) => [e.id, e]));
  const epochs = list.map((l) => {
    const ep = byId[l.id];
    return {
      id: l.id, start: l.start, end: l.end, state: l.pending ? 'upcoming' : l.current ? 'current' : 'past',
      formation: labelOf(ep, packs), specialties: specialtiesOf(ep, packs),
      competences: (ep.competences || []).map((c) => ({ id: c.id, label: c.label })),
      startText: dayText(l.start), endText: dayText(l.end),
      cancellable: l.pending && list.length >= 2,
      trophies: (Array.isArray(trophies) ? trophies : []).filter((t) => t && t.epoch === l.id && Number.isFinite(t.value))
        .map((t) => ({ competence: t.competence, label: String(t.label ?? ''), value: r1(t.value), weeks: t.weeks, closedAt: t.closedAt }))
    };
  });
  return {
    epochs, current: epochs.find((e) => e.state === 'current') || null, upcoming: epochs.find((e) => e.state === 'upcoming') || null,
    count: epochs.length, limit: MAX_EPOCHS, limitReached: !epochs.some((e) => e.state === 'upcoming') && epochs.length - 1 >= MAX_EPOCHS,   // même règle que switchModel : MAX_EPOCHS époques ARCHIVÉES (hors l'époque en cours) ; remplacer l'époque à venir reste permis
    messages: { noTrophy: MSG.NO_TROPHY, noUpcoming: MSG.NO_UPCOMING, limit: MSG.LIMIT }
  };
}

// Lectures seules (modèle, trophées, pack) puis vue pure. Pack illisible → libellés « Formation non identifiée. », le reste est servi.
export async function loadMyFormation(today = todayNow()) {
  const [m, trophies] = await Promise.all([model.getModel(), loadTrophies().catch(() => [])]);
  let packs = null; try { packs = await loadPacks(); } catch { packs = null; }
  return buildMyFormation(m, { packs, trophies, today });
}

// E6.5b-1 — Textes de l'écran, PURS (le test les vérifie sans navigateur ; la page ne fait que les poser en nœuds texte, jamais en HTML).
// Retour : { current, upcoming, epochs (seulement s'il y en a plusieurs), texts } ; chaque époque : { id, state, name, specialties (texte ou ''), period, trophies:[{ label, text }] }.
const num = (v) => String(v).replace('.', ',');
const periodText = (e) => e.state === 'upcoming' ? `à partir du ${e.startText}` : e.state === 'current' ? `depuis le ${e.startText}` : `du ${e.startText} au ${e.endText}`;
export function screenModel(view) {
  const row = (e) => ({ id: e.id, state: e.state, name: e.formation, specialties: e.specialties.length ? `Spécialités : ${e.specialties.join(', ')}` : '', period: periodText(e),
    trophies: e.trophies.map((t) => ({ label: t.label, text: `${num(t.value)} / 20` })) });
  const rows = view.epochs.map(row);
  return {
    current: rows.find((r) => r.state === 'current') || null, upcoming: rows.find((r) => r.state === 'upcoming') || null,
    epochs: rows.length > 1 ? rows : [],
    texts: { current: 'Formation en cours', upcoming: 'À venir', history: 'Toutes les formations', noUpcoming: view.messages.noUpcoming, noTrophy: view.messages.noTrophy, unavailable: 'Vue indisponible.' }
  };
}
