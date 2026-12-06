// Lecture de l'emploi du temps pour l'écran « Emploi du temps » (E5.6d) : cours par jour, libellé des règles, époques. Module PUR : aucune écriture, aucun écran.
// Aucune valeur n'est inventée : seuls les champs de la table sont repris ; les textes saisis (titre, enseignant, salle) sont renvoyés tels quels (l'écran les pose en texte, jamais en HTML).
import { getTimetable } from '../core/timetable.js';
import { mondayOf } from '../core/calendar.js';
import { todayKey } from '../core/dates.js';
import { listEpochs } from './timetable-epochs.js';

export const DAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const KEY = /^\d{4}-\d{2}-\d{2}$/;
const clone = (x) => JSON.parse(JSON.stringify(x));

// « 2026-12-14 » → « 14 décembre » (avec l'année si `withYear`). Date invalide → chaîne vide (l'écran n'affiche alors rien de faux).
export function dateLabel(k, withYear = false) {
  if (typeof k !== 'string' || !KEY.test(k)) return '';
  const [y, m, d] = k.split('-').map(Number);
  if (m < 1 || m > 12) return '';
  return `${d === 1 ? '1er' : d} ${MONTHS[m - 1]}${withYear ? ' ' + y : ''}`;
}

// Règle d'un cours (forme stockée) → texte. Absente = chaque semaine.
export function ruleLabel(rule) {
  if (rule === null || rule === undefined) return 'Chaque semaine';
  if (rule.type === 'until') return rule.date ? `Chaque semaine, jusqu’au ${dateLabel(rule.date, true)}` : 'Règle inconnue';
  if (rule.type === 'every') {
    const n = Number.isInteger(rule.days) ? rule.days : 0, start = rule.anchor ? mondayOf(rule.anchor) : '';
    const from = start ? `, dont la semaine du ${dateLabel(start)}` : '';
    if (n === 7) return 'Chaque semaine';
    if (n === 14) return `Une semaine sur deux${from}`;
    if (n > 14 && n % 7 === 0) return `Une semaine sur ${n / 7}${from}`;
    return n > 0 ? `Tous les ${n} jours` : 'Règle inconnue';
  }
  if (rule.type === 'indexParity') return 'Certaines semaines numérotées (selon le programme)';
  return 'Règle inconnue';
}

const byTime = (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title, 'fr');
// Cours d'une table groupés par jour (1 = lundi … 7), triés par horaire. Les jours sans cours sont omis. La table reçue n'est jamais modifiée.
export function courseGroups(table) {
  const list = Array.isArray(table?.courses) ? table.courses : [];
  const out = [];
  for (let day = 1; day <= 7; day++) {
    const cs = list.filter(c => c && c.day === day).map(c => ({
      id: c.id, day, start: c.start, end: c.end, title: c.title, subj: c.subj, teacher: c.teacher || '', room: c.room || '', rule: c.rule ?? null, ruleLabel: ruleLabel(c.rule)
    })).sort(byTime);
    if (cs.length) out.push({ day, label: DAY_NAMES[day - 1], courses: cs });
  }
  return out;
}

// Époques lisibles : { index, from, to, state: 'past' | 'now' | 'next', label, table }.
//   now = celle qui s'applique à la semaine d'aujourd'hui ; next = pas encore commencée (lundi de début dans le futur) ; past = déjà finie.
// L'époque « en cours » de listEpochs (la dernière) peut être « next » : elle commence au lundi d'archivage de la précédente (D77).
export function epochViews(table = getTimetable(), today = todayKey()) {
  const monday = mondayOf(today), past = Array.isArray(table?.past) ? table.past : [];
  const latest = clone(table || {}); delete latest.past;
  return listEpochs(table).map((e) => {
    const tb = e.index < past.length ? clone(past[e.index].table) : latest;
    const state = e.from !== null && e.from > monday ? 'next' : (e.to !== null && e.to <= monday ? 'past' : 'now');
    const label = state === 'next' ? `À partir du lundi ${dateLabel(e.from)}`
      : state === 'past' ? (e.from ? `Du lundi ${dateLabel(e.from)} au ${dateLabel(e.to)}` : `Jusqu’au ${dateLabel(e.to)}`)
      : 'En ce moment';
    return { index: e.index, from: e.from, to: e.to, state, label, table: tb };
  });
}

// Vue complète pour l'écran : époques, époque affichée par défaut (celle de maintenant), époque à venir s'il y en a une, mention en clair.
export function timetableView(table = getTimetable(), today = todayKey()) {
  const epochs = epochViews(table, today);
  const now = epochs.find(e => e.state === 'now') || epochs[epochs.length - 1];
  const next = epochs.find(e => e.state === 'next') || null;
  return {
    epochs, defaultIndex: now.index, next,
    nextNotice: next ? `Une nouvelle version de l’emploi du temps commence le lundi ${dateLabel(next.from)}. Les semaines d’avant gardent l’ancienne.` : '',
    groupsOf: (index) => courseGroups(epochs.find(e => e.index === index)?.table)
  };
}
