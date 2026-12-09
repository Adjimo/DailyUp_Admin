// L8.1 — Brouillon « Ma formation sur mesure » : LOGIQUE PURE. Aucun écran, aucune lecture de base, AUCUNE écriture, aucun import (rien à charger, rien à pré-charger).
// Un brouillon = un nom + des compétences (2 à 4) + des matières (1 à 8 par compétence) avec un pourcentage GLOBAL chacun (comme les packs : la somme de toutes les matières = 100 %,
// le % d'une compétence = la somme de ses matières, D160 décision 3). Les pourcentages sont gardés en DIXIÈMES entiers (1000 = 100,0 %) : aucune dérive de virgule, le total fait toujours EXACTEMENT 100,0.
// Les fonctions ne modifient jamais leur entrée : elles rendent { ok:true, draft, … } (un NOUVEAU brouillon) ou { ok:false, reason, problems:[messages fixes] } (rien n'est changé).
// Les messages sont fixes : jamais une valeur saisie (nom, identifiant…).
// Identifiants (D72) : jamais réutilisés. Une compétence ou une matière supprimée garde son identifiant dans `reserved` et son contenu dans `removed` (la conversion en époque, L8.2, l'ARCHIVE : jamais de temps caché).
// Les identifiants d'un exemple du catalogue sont conservés (report de l'historique par id, `model-switch.js`) ; les nouveaux sont `u` + nonce + `c`/`s` + compteur.
// Borne des compétences : 2 à 4 compétences DE TRAVAIL (règle des packs `competences_per_variant`) car la toile = travail + sport (dex) + discipline (disc) = 3 à 6 branches (D161).

export const MIN_COMPETENCES = 2, MAX_COMPETENCES = 4;
export const MIN_SUBJECTS = 1, MAX_SUBJECTS = 8;     // par compétence
export const TOTAL_T = 1000;                          // 100,0 % en dixièmes
export const PCT_MIN_T = 10;                          // une matière : au moins 1,0 %
export const LABEL_MAX = 60, NAME_MAX = 60;   // 60 : le plus long nom du catalogue en fait 52 (tout exemple du catalogue doit rester utilisable)
export const DRAFT_VERSION = 1;

const RESERVED_IDS = ['dex', 'disc'];                 // branches globales : jamais un identifiant de compétence ou de matière
const ID_RE = /^[a-z0-9][a-z0-9-]{0,59}$/, NONCE_RE = /^[a-z0-9]{1,8}$/, ICON_RE = /^[a-z0-9-]{1,30}$/;
const BAD_CHARS = /[\u0000-\u001f\u007f<>]/;

export const MSG = {
  NAME: 'Nom invalide (1 à 60 caractères, sans < ni >).',
  LABEL: 'Nom invalide (1 à 60 caractères, sans < ni >).',
  DUP: 'Ce nom est déjà utilisé.',
  ICON: 'Icône invalide.',
  UNKNOWN: 'Élément introuvable.',
  DRAFT: 'Brouillon invalide.',
  FORMATION: 'Formation invalide.',
  TOO_MANY_COMP: 'Quatre compétences au maximum.',
  TOO_FEW_COMP: 'Deux compétences au minimum.',
  TOO_MANY_SUB: 'Huit matières au maximum par compétence.',
  LAST_SUB: 'Une compétence garde au moins une matière : supprime la compétence à la place.',
  LOCKED: 'Cette matière est verrouillée.',
  ALL_LOCKED: 'Toutes les autres matières sont verrouillées : déverrouille-en une.',
  NO_ROOM: 'Plus de place : les autres matières sont à leur minimum ou verrouillées.',
  PCT: 'Pourcentage invalide.',
  SUM: 'La répartition ne fait pas 100 %.',
  MIN_PCT: 'Chaque matière compte au moins 1 %.',
  DOUBLE: 'Identifiants en double.',
  ID: 'Identifiant invalide.'
};

const clone = (x) => JSON.parse(JSON.stringify(x));
const fail = (reason, ...problems) => ({ ok: false, reason, problems });
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const norm = (s) => s.toLocaleLowerCase('fr');
export const cleanLabel = (raw, max = LABEL_MAX) => {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, ' ').trim();
  return s && s.length <= max && !BAD_CHARS.test(s) ? s : null;
};
const subsOf = (d) => d.competences.flatMap(c => c.subjects);
const findSub = (d, id) => { for (const c of d.competences) { const s = c.subjects.find(x => x.id === id); if (s) return { c, s }; } return null; };
const sumT = (xs) => xs.reduce((t, s) => t + s.t, 0);

// ── Répartition au dixième (méthode du plus grand reste : déterministe, somme EXACTE) ──
// `apportion(poids, total)` : entiers ≥ 0 dont la somme est `total`, proches de total × poids / somme(poids). Égalité de reste : le plus petit rang d'abord.
export function apportion(weights, total) {
  const n = weights.length, W = weights.reduce((t, w) => t + w, 0);
  if (!n || !(W > 0) || !Number.isInteger(total) || total < 0) return null;
  const exact = weights.map(w => total * w / W), base = exact.map(Math.floor);
  let rest = total - base.reduce((t, b) => t + b, 0);
  const order = exact.map((e, i) => [e - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) base[order[k][1]]++;
  return base;
}
// Répartit `delta` dixièmes sur les valeurs `values` (celles des matières NON verrouillées) sans passer sous `min`.
// delta > 0 : ajouté au prorata des valeurs ; delta < 0 : retiré au prorata de la marge (valeur − min). null si impossible.
export function spread(values, delta, min = PCT_MIN_T) {
  if (!values.length) return delta === 0 ? [] : null;
  if (delta === 0) return [...values];
  if (delta > 0) { const a = apportion(values, delta); return a && values.map((v, i) => v + a[i]); }
  const cap = values.map(v => v - min), D = -delta;
  if (cap.some(c => c < 0) || cap.reduce((t, c) => t + c, 0) < D) return null;
  const a = apportion(cap, D);
  return a && values.map((v, i) => v - a[i]);
}

// ── Identifiants jamais réutilisés (D72) ──
const usedIds = (d) => new Set([...d.competences.map(c => c.id), ...subsOf(d).map(s => s.id), ...d.reserved.c, ...d.reserved.s, ...RESERVED_IDS]);
function newId(d, kind) {
  const used = usedIds(d);
  for (;;) { const id = `u${d.nonce}${kind}${++d.seq}`; if (!used.has(id)) return id; }
}
const defaultNonce = () => Date.now().toString(36).slice(-8).toLowerCase();
function makeNonce(opts) {
  const n = opts.nonce === undefined ? defaultNonce() : opts.nonce;
  return typeof n === 'string' && NONCE_RE.test(n) ? n : null;
}
function knownIds(opts) {
  const k = opts.knownIds;
  const ok = (a) => Array.isArray(a) && a.every(x => typeof x === 'string' && ID_RE.test(x));
  if (k === undefined) return { c: [], s: [] };
  return isObj(k) && (k.competences === undefined || ok(k.competences)) && (k.subjects === undefined || ok(k.subjects)) ? { c: [...(k.competences || [])], s: [...(k.subjects || [])] } : null;
}

// ── Création ──
// Page blanche : 2 compétences, 1 matière chacune, 50 % / 50 %. opts : { name, nonce, knownIds:{competences,subjects} } (knownIds = ids déjà utilisés par les époques existantes).
export function createBlank(opts = {}) {
  const nonce = makeNonce(opts), known = knownIds(opts), name = opts.name === undefined ? 'Ma formation' : cleanLabel(opts.name, NAME_MAX);
  if (!nonce || !known || !name) return fail('invalid', !name ? MSG.NAME : MSG.DRAFT);
  const d = { v: DRAFT_VERSION, name, base: null, nonce, seq: 0, reserved: { c: [...known.c], s: [...known.s] }, removed: [], competences: [] };
  const labels = [['Compétence 1', 'Matière 1'], ['Compétence 2', 'Matière 2']];
  labels.forEach(([cl, sl], i) => d.competences.push({ id: newId(d, 'c'), code: 'LIB', icon: 'book', label: cl, subjects: [{ id: newId(d, 's'), label: sl, t: TOTAL_T / 2, locked: false }] }));
  return { ok: true, draft: d };
}
// Départ depuis une formation du catalogue : `resolved` = résultat de `resolveChosen(...).resolved` ({ model, variant, formation, competences:[{ id, code, icon, label, pct, subjects:[{ id, label, pct }] }], chosen }).
// Les identifiants du catalogue sont CONSERVÉS. Les % sont ramenés au dixième SANS changer le total des compétences (arrondi au plus grand reste, puis dans chaque compétence).
export function createFromFormation(resolved, opts = {}) {
  const nonce = makeNonce(opts), known = knownIds(opts);
  if (!nonce || !known) return fail('invalid', MSG.DRAFT);
  const cs = isObj(resolved) && Array.isArray(resolved.competences) ? resolved.competences : null;
  if (!cs || cs.length < MIN_COMPETENCES || cs.length > MAX_COMPETENCES) return fail('invalid', MSG.FORMATION);
  const num = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  const subjectsOk = (c) => isObj(c) && Array.isArray(c.subjects) && c.subjects.length >= MIN_SUBJECTS && c.subjects.length <= MAX_SUBJECTS
    && c.subjects.every(s => isObj(s) && typeof s.id === 'string' && ID_RE.test(s.id) && !RESERVED_IDS.includes(s.id) && cleanLabel(s.label) && num(s.pct));
  if (!cs.every(c => subjectsOk(c) && typeof c.id === 'string' && ID_RE.test(c.id) && !RESERVED_IDS.includes(c.id) && cleanLabel(c.label))) return fail('invalid', MSG.FORMATION);
  const all = cs.flatMap(c => c.subjects), total = all.reduce((t, s) => t + s.pct, 0);
  if (Math.abs(total - 100) > 0.05) return fail('invalid', MSG.SUM);
  if (new Set(cs.map(c => c.id)).size !== cs.length || new Set(all.map(s => s.id)).size !== all.length) return fail('invalid', MSG.DOUBLE);
  const name = opts.name === undefined ? cleanLabel(typeof resolved.label === 'string' ? resolved.label : 'Ma formation', NAME_MAX) : cleanLabel(opts.name, NAME_MAX);
  if (!name) return fail('invalid', MSG.NAME);
  const compT = apportion(cs.map(c => c.subjects.reduce((t, s) => t + s.pct, 0)), TOTAL_T);
  if (!compT) return fail('invalid', MSG.SUM);
  const competences = cs.map((c, i) => {
    const t = apportion(c.subjects.map(s => s.pct), compT[i]);
    return { id: c.id, code: typeof c.code === 'string' && c.code ? c.code : 'LIB', icon: typeof c.icon === 'string' && ICON_RE.test(c.icon) ? c.icon : 'book', label: cleanLabel(c.label),
      subjects: c.subjects.map((s, j) => ({ id: s.id, label: cleanLabel(s.label), t: t ? t[j] : -1, locked: false })) };
  });
  if (subsOf({ competences }).some(s => s.t < PCT_MIN_T)) return fail('invalid', MSG.MIN_PCT);
  const base = typeof resolved.model === 'string' ? { model: resolved.model, variant: resolved.variant ?? null, formation: resolved.formation ?? null } : null;
  const d = { v: DRAFT_VERSION, name, base, nonce, seq: 0, reserved: { c: [...known.c], s: [...known.s] }, removed: [], competences };
  return { ok: true, draft: d };
}

// ── Lecture ──
export const subjectPct = (s) => s.t / 10;
export const competencePct = (c) => sumT(c.subjects) / 10;
export const totalPct = (d) => sumT(subsOf(d)) / 10;
// Compétences au format attendu par `buildChosenEpoch` (pct en pourcentages, jamais de dixième flottant : t / 10 est exact au dixième).
export function draftToCompetences(d) {
  return d.competences.map(c => ({ id: c.id, code: c.code, icon: c.icon, label: c.label, pct: competencePct(c),
    subjects: c.subjects.map(s => ({ id: s.id, label: s.label, pct: subjectPct(s) })) }));
}
// Contrôle complet (aucun effet) : liste de messages fixes ; vide = brouillon utilisable.
export function validateDraft(d) {
  const p = [];
  if (!isObj(d) || d.v !== DRAFT_VERSION || !Array.isArray(d.competences) || !isObj(d.reserved) || !Array.isArray(d.reserved.c) || !Array.isArray(d.reserved.s) || !Array.isArray(d.removed)) return [MSG.DRAFT];
  if (!cleanLabel(d.name, NAME_MAX)) p.push(MSG.NAME);
  const cs = d.competences;
  if (cs.length < MIN_COMPETENCES) p.push(MSG.TOO_FEW_COMP);
  if (cs.length > MAX_COMPETENCES) p.push(MSG.TOO_MANY_COMP);
  if (cs.some(c => !isObj(c) || !Array.isArray(c.subjects))) return [...p, MSG.DRAFT];
  if (cs.some(c => c.subjects.length < MIN_SUBJECTS)) p.push(MSG.LAST_SUB);
  if (cs.some(c => c.subjects.length > MAX_SUBJECTS)) p.push(MSG.TOO_MANY_SUB);
  const subs = subsOf(d), ids = [...cs.map(c => c.id), ...subs.map(s => s.id)];
  if (ids.some(i => typeof i !== 'string' || !ID_RE.test(i) || RESERVED_IDS.includes(i))) p.push(MSG.ID);
  if (new Set(cs.map(c => c.id)).size !== cs.length || new Set(subs.map(s => s.id)).size !== subs.length) p.push(MSG.DOUBLE);
  if (cs.some(c => !cleanLabel(c.label)) || subs.some(s => !cleanLabel(s.label))) p.push(MSG.LABEL);
  const dup = (xs) => new Set(xs.map(x => norm(x.label))).size !== xs.length;
  if (dup(cs) || dup(subs)) p.push(MSG.DUP);
  if (subs.some(s => !Number.isInteger(s.t))) p.push(MSG.PCT);
  else {
    if (sumT(subs) !== TOTAL_T) p.push(MSG.SUM);
    if (subs.some(s => s.t < PCT_MIN_T)) p.push(MSG.MIN_PCT);
  }
  return [...new Set(p)];
}

// ── Modifications : noms et icône ──
export function renameDraft(d, raw) {
  const name = cleanLabel(raw, NAME_MAX); if (!name) return fail('invalid', MSG.NAME);
  const n = clone(d); n.name = name; return { ok: true, draft: n };
}
export function renameCompetence(d, id, raw) {
  const label = cleanLabel(raw); if (!label) return fail('invalid', MSG.LABEL);
  const n = clone(d), c = n.competences.find(x => x.id === id); if (!c) return fail('unknown', MSG.UNKNOWN);
  if (n.competences.some(x => x !== c && norm(x.label) === norm(label))) return fail('duplicate', MSG.DUP);
  c.label = label; return { ok: true, draft: n };
}
export function renameSubject(d, id, raw) {
  const label = cleanLabel(raw); if (!label) return fail('invalid', MSG.LABEL);
  const n = clone(d), f = findSub(n, id); if (!f) return fail('unknown', MSG.UNKNOWN);
  if (subsOf(n).some(x => x !== f.s && norm(x.label) === norm(label))) return fail('duplicate', MSG.DUP);
  f.s.label = label; return { ok: true, draft: n };
}
export function setCompetenceIcon(d, id, icon) {
  if (typeof icon !== 'string' || !ICON_RE.test(icon)) return fail('invalid', MSG.ICON);
  const n = clone(d), c = n.competences.find(x => x.id === id); if (!c) return fail('unknown', MSG.UNKNOWN);
  c.icon = icon; return { ok: true, draft: n };
}

// ── Verrou ──
export function setLocked(d, id, locked) {
  const n = clone(d), f = findSub(n, id); if (!f) return fail('unknown', MSG.UNKNOWN);
  f.s.locked = locked === undefined ? !f.s.locked : locked === true;
  return { ok: true, draft: n };
}

// ── Pourcentage d'une matière (le cœur : les autres, NON verrouillées, absorbent l'écart au prorata) ──
// Plage atteignable pour une matière (dixièmes) : [PCT_MIN_T ; 1000 − verrouillées − PCT_MIN_T × autres non verrouillées]. Retour : { min, max, free } ou null (introuvable / verrouillée / aucune autre libre).
export function pctRange(d, id) {
  const f = findSub(d, id); if (!f || f.s.locked) return null;
  const others = subsOf(d).filter(x => x.id !== id), free = others.filter(x => !x.locked);
  if (!free.length) return null;
  return { min: PCT_MIN_T, max: TOTAL_T - sumT(others.filter(x => x.locked)) - PCT_MIN_T * free.length, free: free.length };
}
// `value` en POURCENTS (ex. 12,5). Hors plage : ramené à la limite (clamped:true, applied = valeur retenue). Retour : { ok, draft, applied, clamped }.
export function setSubjectPct(d, id, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail('invalid', MSG.PCT);
  const f = findSub(d, id); if (!f) return fail('unknown', MSG.UNKNOWN);
  if (f.s.locked) return fail('locked', MSG.LOCKED);
  const r = pctRange(d, id); if (!r) return fail('allLocked', MSG.ALL_LOCKED);
  const want = Math.round(value * 10), t = Math.min(r.max, Math.max(r.min, want));
  const n = clone(d), g = findSub(n, id), free = subsOf(n).filter(x => x.id !== id && !x.locked);
  const next = spread(free.map(x => x.t), -(t - g.s.t));
  if (!next) return fail('noRoom', MSG.NO_ROOM);   // ne devrait pas arriver (t est dans la plage) : garde-fou
  g.s.t = t; free.forEach((x, i) => { x.t = next[i]; });
  return { ok: true, draft: n, applied: t / 10, clamped: t !== want };
}

// ── Ajout / suppression ──
// Insère une matière dans `comp` (déjà dans `n`) : part de départ = part égale (1000 / (nb de matières + 1)), reprise sur les matières non verrouillées. Retour : null ou un refus.
function insertSubject(n, comp, label) {
  if (comp.subjects.length >= MAX_SUBJECTS) return fail('limit', MSG.TOO_MANY_SUB);
  if (subsOf(n).some(x => norm(x.label) === norm(label))) return fail('duplicate', MSG.DUP);
  const all = subsOf(n), free = all.filter(x => !x.locked);
  if (all.length && !free.length) return fail('allLocked', MSG.ALL_LOCKED);
  let t = all.length ? 0 : TOTAL_T;
  if (all.length) {
    const max = sumT(free) - PCT_MIN_T * free.length;                       // ce que les libres peuvent céder
    t = Math.min(Math.round(TOTAL_T / (all.length + 1)), max);
    if (t < PCT_MIN_T) return fail('noRoom', MSG.NO_ROOM);
    const next = spread(free.map(x => x.t), -t); if (!next) return fail('noRoom', MSG.NO_ROOM);
    free.forEach((x, i) => { x.t = next[i]; });
  }
  comp.subjects.push({ id: newId(n, 's'), label, t, locked: false });
  return null;
}
export function addSubject(d, compId, raw) {
  const label = cleanLabel(raw); if (!label) return fail('invalid', MSG.LABEL);
  const n = clone(d), c = n.competences.find(x => x.id === compId); if (!c) return fail('unknown', MSG.UNKNOWN);
  const r = insertSubject(n, c, label); if (r) return r;
  return { ok: true, draft: n, id: c.subjects[c.subjects.length - 1].id };
}
// opts : { icon (défaut « book »), subject (nom de la 1re matière ; défaut = nom de la compétence) }
export function addCompetence(d, raw, opts = {}) {
  const label = cleanLabel(raw); if (!label) return fail('invalid', MSG.LABEL);
  const sub = opts.subject === undefined ? label : cleanLabel(opts.subject), icon = opts.icon === undefined ? 'book' : opts.icon;
  if (!sub) return fail('invalid', MSG.LABEL);
  if (typeof icon !== 'string' || !ICON_RE.test(icon)) return fail('invalid', MSG.ICON);
  const n = clone(d);
  if (n.competences.length >= MAX_COMPETENCES) return fail('limit', MSG.TOO_MANY_COMP);
  if (n.competences.some(x => norm(x.label) === norm(label))) return fail('duplicate', MSG.DUP);
  const c = { id: newId(n, 'c'), code: 'LIB', icon, label, subjects: [] };
  n.competences.push(c);
  const r = insertSubject(n, c, sub); if (r) return r;
  return { ok: true, draft: n, id: c.id };
}
// Libère `t` dixièmes sur les matières non verrouillées restantes (au prorata). Retour : null ou un refus.
function giveBack(n, t) {
  if (!t) return null;
  const free = subsOf(n).filter(x => !x.locked);
  if (!free.length) return fail('allLocked', MSG.ALL_LOCKED);
  const next = spread(free.map(x => x.t), t); if (!next) return fail('noRoom', MSG.NO_ROOM);
  free.forEach((x, i) => { x.t = next[i]; });
  return null;
}
const archive = (n, c, s) => { n.removed.push({ id: s.id, label: s.label, competence: c.id, competenceLabel: c.label, pct: s.t / 10 }); n.reserved.s.push(s.id); };
export function removeSubject(d, id) {
  const n = clone(d), f = findSub(n, id); if (!f) return fail('unknown', MSG.UNKNOWN);
  if (f.c.subjects.length <= MIN_SUBJECTS) return fail('lastSubject', MSG.LAST_SUB);
  f.c.subjects = f.c.subjects.filter(x => x.id !== id);
  const r = giveBack(n, f.s.t); if (r) return r;
  archive(n, f.c, f.s);
  return { ok: true, draft: n };
}
export function removeCompetence(d, id) {
  const n = clone(d), c = n.competences.find(x => x.id === id); if (!c) return fail('unknown', MSG.UNKNOWN);
  if (n.competences.length <= MIN_COMPETENCES) return fail('limit', MSG.TOO_FEW_COMP);
  n.competences = n.competences.filter(x => x !== c);
  const r = giveBack(n, sumT(c.subjects)); if (r) return r;
  c.subjects.forEach(s => archive(n, c, s)); n.reserved.c.push(c.id);
  return { ok: true, draft: n };
}
