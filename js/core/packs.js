// Packs de formation (data/dailyup_packs_v4.json) : chargement paresseux, lecture seule.
// P1 : l'app ne relit JAMAIS le pack à l'exécution pour calculer des notes ; elle s'en sert seulement
// pour PROPOSER une composition (onboarding, changement de modèle). La composition choisie est copiée dans meta.profileModel.
let cache = null;
let loader = async () => { const r = await fetch('./data/dailyup_packs_v4.json'); if (!r.ok) throw new Error('packs indisponibles'); return r.json(); };
export const setPacksLoader = (fn) => { loader = fn; cache = null; };      // tests (Node) : charge le fichier local
export async function loadPacks() { return cache || (cache = await loader()); }

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const lab = (l, lang = 'fr') => (l && (l[lang] || l.fr)) || '';

// Recherche de formation : tous les mots de la requête doivent se trouver dans le libellé, les tags ou l'id.
export async function searchFormations(query, lang = 'fr') {
  const p = await loadPacks(), words = norm(query).split(/\s+/).filter(Boolean);
  return p.formations.filter(f => {
    const hay = norm([lab(f.label, lang), ...(f.tags || []), f.id, f.category].join(' '));
    return words.every(w => hay.includes(w));
  });
}

export async function getFormation(id) { return (await loadPacks()).formations.find(f => f.id === id) || null; }

// Variante résolue d'une formation : { model, variant, competences:[{id,code,label,icon,pct,subjects:[{id,label,pct}]}] }
export async function resolveFormation(formationId, lang = 'fr') {
  const p = await loadPacks(), f = p.formations.find(x => x.id === formationId);
  if (!f) return null;
  const m = p.models.find(x => x.id === f.model), v = m?.variants.find(x => x.id === f.variant);
  if (!v) return null;
  return {
    formation: f.id, model: m.id, variant: v.id,
    competences: v.competences.map(c => ({
      id: c.id, code: c.code, icon: c.icon, label: lab(c.label, lang), pct: c.pct,
      subjects: c.subjects.map(s => ({ id: s.id, label: lab(s.label, lang), pct: s.pct }))
    }))
  };
}

// Variante de référence MP* (celle de l'utilisateur existant) + table de correspondance des ids historiques.
export async function legacyMpPreset(lang = 'fr') {
  const p = await loadPacks();
  const m = p.models.find(x => x.id === p.legacy_mp_mapping.preset.model);
  const v = m.variants.find(x => x.id === p.legacy_mp_mapping.preset.variant);
  return {
    model: m.id, variant: v.id, mapping: p.legacy_mp_mapping,
    competences: v.competences.map(c => ({ id: c.id, code: c.code, icon: c.icon, label: lab(c.label, lang), pct: c.pct,
      subjects: c.subjects.map(s => ({ id: s.id, label: lab(s.label, lang), pct: s.pct })) }))
  };
}
