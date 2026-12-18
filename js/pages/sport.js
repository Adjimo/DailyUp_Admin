// Page Sport
import { formatDate, startOfWeek, todayKey, weekKey } from '../core/dates.js';
import { dbAll, dbAllLive, dbClear, dbDelete, dbPut, isGhostDate } from '../core/db.js';
import { ghostBefore, thresholdLabel } from '../core/thresholds.js';
import { State } from '../core/state.js';
import { gamifyOn } from '../features/prefs.js';
import { awardXp, deriveLevel, removeXp } from '../core/xp.js';
import { activityTypeIcon, activityXp, analyseIntervals, defaultActivityName, detectActivityType, formatDuration, formatPace, parseGpx } from '../features/gpx.js';
import { recomputeCaracs } from '../features/caracs.js';
import { applyPendingPenalties, withWeekRecalc } from '../features/penalties.js';
import { computeCountXp, computeHoursXp, questSkillXp, recomputeAutoQuests } from '../features/quests.js';
import { RECORD_TYPES, checkAndUpdateRecords, recomputeSeanceRecords, computeSplits, formatRecordValue, renderActivityDetailHtml } from '../features/records.js';
import { SPORT_TYPES, isRunActivity } from '../features/schedule.js';
import { loadAll } from '../features/seed.js';
import { loadMapLibre } from '../features/map-loader.js';
import { getSportCatalog } from '../features/sports.js';
import { applySports, hiddenSports, loadSportPlans, MAX_PER_SPORT, REVISION_REASONS, planAdd, planRemove, planStep, savePlanForWeek, savePlanRevision, userSports, weekPlansView } from '../features/plan-edit.js';
import * as model from '../features/model.js';
import { buildSeance, checkSeance, removeSeance, saveSeance, seanceFields, seanceSports, seanceSummary, updateSeance } from '../features/seance.js';
import { runsGoalFor } from '../features/weekly-goals.js';
import { SUBJECTS, computeWorkXp } from '../features/work.js';
import { el, escapeHtml, showToast, onAction } from '../ui/helpers.js';
import { buildRunsExcuse } from './quests.js';
import { iconHtml } from '../ui/icons.js';
import { render } from '../ui/router.js';
import { askConfirm, enhanceSelects, pickOption } from '../ui/sheet.js';
const REASON_LABELS = { blessure: 'Blessure', maladie: 'Maladie', vacances: 'Vacances', indisponible: 'Indisponible cette semaine', autre: 'Autre' };
const REVISION_CHOICES = ['blessure', 'maladie', 'vacances', 'autre'];   // D188 : mêmes motifs que « Pas de séance cette semaine ? »   // E7 L5b (R17)

// Une sortie ajoutée, supprimée ou modifiée dans une semaine passée change les caractéristiques : on les recalcule (semaines closes, déterministe).
const refreshCaracs = () => recomputeCaracs().catch(err => console.error('Caracs failed', err));

// Catalogue des sports préchargé avant l'affichage de la page (D188 : la justification est construite dans le bloc des séances, d'un seul coup).
export async function prefetchSport() {
  try {   // D189 (S2) : sports du profil, connus avant l'affichage (un dépliant par sport choisi, même vide)
    const todayMonday = todayKey(startOfWeek()), mdl = await model.getModel(), epoch = model.epochAt(mdl, todayMonday);
    const v = await weekPlansView(epoch, todayMonday, null, State.activities);
    State._userSports = applySports(userSports(epoch, v.current.planned, v.next.planned), v.plans);
    State._hiddenSports = hiddenSports(v.plans);
  } catch (e) { State._userSports = null; }
  try { State._sportCatalog = await getSportCatalog(); } catch (e) { State._sportCatalog = null; }   // E4.3 : libellés des séances (absent = repli sur l'id du sport)
}

export async function renderSport(root) {
  const hidden = State._hiddenSports || new Set();   // D194 : sports retirés (séances gardées, non affichées)
  const shown = State.activities.filter(a => !hidden.has(a.sport || 'course'));
  const page = el('div', { class: 'page' });
  const title = el('div', { class: 'page-title' }, [el('h1', {}, 'Sport')]);
  // Un seul bouton « + Sortie » : un petit menu propose l'import d'un GPX ou la saisie manuelle.
  const fileInput = el('input', { type: 'file', accept: '.gpx', hidden: 'true' });
  fileInput.addEventListener('change', onGpxFile);
  const menu = el('div', { class: 'sp-add-menu hidden', role: 'menu' }, [
    ...(hidden.has('course') ? [] : [el('button', { type: 'button', class: 'sp-add-item', role: 'menuitem', onclick: () => { closeMenu(); fileInput.click(); }, html: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><span>Course : importer un GPX</span>' }),
    el('button', { type: 'button', class: 'sp-add-item', role: 'menuitem', onclick: () => { closeMenu(); openManualActivity(); }, html: iconHtml('pencil') + '<span>Course : saisie à la main</span>' })]),
    el('button', { type: 'button', class: 'sp-add-item', role: 'menuitem', onclick: () => { closeMenu(); openSeance(); }, html: iconHtml('bolt') + '<span>Autre sport : saisir une séance</span>' })
  ]);
  const addBtn = el('button', { type: 'button', class: 'btn-gpx', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Ajouter une séance' });
  addBtn.innerHTML = `<span style="font-size:1.15rem;font-weight:700;line-height:1;">+</span><span>Séance</span>`;
  const onDoc = (e) => { if (!addWrap.contains(e.target)) closeMenu(); };
  function closeMenu() { menu.classList.add('hidden'); addBtn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', onDoc, true); }
  addBtn.addEventListener('click', () => {
    if (!menu.classList.contains('hidden')) return closeMenu();
    menu.classList.remove('hidden'); addBtn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDoc, true);
  });
  const addWrap = el('div', { class: 'sp-add-wrap' }, [addBtn, menu, fileInput]);
  title.append(addWrap);
  page.appendChild(title);

  // E4.4 / D188 : UN seul bloc « Séances par semaine » (nombre de séances par sport + motif d'une semaine sans séance).
  const planBox = el('div', { class: 'card mb-3 sp-plan' });
  page.appendChild(planBox);
  const planDone = buildPlanCard(planBox).catch(err => { console.error('Plan failed', err); planBox.remove(); });   // attendu en fin de fonction : la page est posée d'un bloc (routeur)
  if (shown.length === 0) {
    const empty = el('div', { class: 'card center', style: 'padding:40px; text-align:center;', html: `
      <div class="text-2xl mb-2">${iconHtml('peak')}</div>
      <h3 class="mb-2">Aucune séance</h3>
      <div class="dim text-sm">Utilise « + Séance » en haut pour importer un GPX, saisir une course ou une séance d'un autre sport.</div>
    `});
    page.appendChild(empty);
  } else if (!State.currentActivity || hidden.has(State.currentActivity.sport || 'course')) State.currentActivity = [...shown].sort((a, b) => b.date.localeCompare(a.date))[0];   // par défaut : la dernière sortie
  const sel = shown.length ? State.currentActivity : null;

  // D189 (S1) : la carte et la fiche de la séance choisie se rangent DANS le dépliant de SON sport (une course ne s'affiche plus au-dessus de tout).
  const selNodes = [];
  if (sel) {
    if (sel.points?.length) selNodes.push(el('div', { class: 'map-wrap mb-3' }, [el('div', { class: 'map', id: 'sport-map' })]));
    const typeIcon = activityTypeIcon(sel.type);
    const detailHtml = sel.type === 'seance' ? '' : renderActivityDetailHtml(sel);
    const hasDetail = !!detailHtml && detailHtml.trim().length > 0;
    const isExpanded = !!State._detailsExpanded;
    const card = el('div', { class: 'card mb-4 sp-detail', style: `--sp:${sportColor(sel.sport || 'course')}`, html: `
      <div class="flex between mb-2">
        <div>
          <div class="text-lg" style="font-weight:600;">${iconHtml(typeIcon)} ${escapeHtml(sel.name)}</div>
          <div class="dim text-sm">${formatDate(sel.date)} · ${sel.type === 'seance' ? seanceLabel(sel.sport) : (SPORT_TYPES[sel.type]?.label || sel.type)}</div>
        </div>
        <div class="flex gap-2">
          <button class="btn ghost sm" id="edit-act" title="Modifier">${iconHtml('pencil')}</button>
          <button class="btn ghost sm danger" id="del-act">Suppr.</button>
        </div>
      </div>
      ${sel.type === 'seance' ? `<div class="dim text-sm">${escapeHtml(seanceLine(sel))}</div>` : `<div class="metrics">
        <div class="metric"><div class="m-val grad-text">${sel.distanceKm}</div><div class="m-lbl">km</div></div>
        <div class="metric"><div class="m-val grad-text">${sel.elevGain}</div><div class="m-lbl">m D+</div></div>
        <div class="metric"><div class="m-val grad-text">${formatDuration(sel.duration)}</div><div class="m-lbl">durée</div></div>
        <div class="metric"><div class="m-val grad-text">${formatPace(sel.avgPace)}</div><div class="m-lbl">allure</div></div>
      </div>`}
      ${hasDetail ? `
        <button class="details-toggle" id="details-toggle">
          <span>Détails</span>
          <span class="details-chevron">${isExpanded ? '▴' : '▾'}</span>
        </button>
        <div class="details-content ${isExpanded ? '' : 'hidden'}" id="details-content">
          ${detailHtml}
        </div>
      ` : ''}
    `});
    selNodes.push(card);
    setTimeout(() => {
      card.querySelector('#edit-act').addEventListener('click', () => editActivity(sel));
      onAction(card.querySelector('#del-act'), async () => {
        if (!(await askConfirm({ title: `Supprimer « ${sel.name} » ?`, text: 'La sortie sera retirée de tes sorties.', confirmLabel: 'Supprimer', danger: true }))) return false;
        const ok = await deleteActivity(sel);
        if (!ok) return;
        State.currentActivity = State.activities[0] || null;
        showToast({ type: 'xp', title: 'Sortie supprimée', text: 'Elle est retirée de tes sorties.' });
        render();
      });
      const toggle = card.querySelector('#details-toggle');
      if (toggle) {
        toggle.addEventListener('click', () => {
          State._detailsExpanded = !State._detailsExpanded;
          const content = card.querySelector('#details-content');
          const chev = card.querySelector('.details-chevron');
          content.classList.toggle('hidden', !State._detailsExpanded);
          chev.textContent = State._detailsExpanded ? '▴' : '▾';
        });
      }
    }, 0);
  }

  // D187 (R28, partie 2) : un DÉPLIANT PAR SPORT (replié par défaut) ; dedans, la liste des mois (par année, un dépliant d'année seulement s'il y en a plusieurs) ;
  // dans un mois, la liste de ses séances. Rien d'autre (ni distance ni durée ajoutées). Aucune donnée touchée : affichage seul.
  const sportIds = [...new Set([...(State._userSports || []), ...shown.map(a => a.sport || 'course')])].filter(id => !hidden.has(id));   // D189 (S2) : sports du profil d'abord, même sans séance
  const sportOf = (a) => a.sport || 'course';
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const open3 = State._histOpen = State._histOpen || {};   // clés : 's:<sport>', 'y:<sport>:<année>', 'm:<sport>:<AAAA-MM>'
  const dropdown = (key, titleHtml, countText, children, cls, onOpen = null) => {
    if (open3[key] === undefined) open3[key] = false;
    const isOpen = !!open3[key];
    const group = el('div', { class: cls || 'month-group', 'data-hist': key });
    const head = el('button', { type: 'button', class: 'month-head', 'aria-expanded': String(isOpen) });
    head.innerHTML = `<span class="month-name">${titleHtml}</span><span class="dim text-xs">${countText}</span><span class="month-chev">${isOpen ? '▴' : '▾'}</span>`;
    const body = el('div', { class: 'flex col gap-2 month-body' + (isOpen ? '' : ' hidden') }, children());
    head.addEventListener('click', () => {
      const now = body.classList.toggle('hidden') === false;
      open3[key] = now; head.setAttribute('aria-expanded', String(now));
      if (now && onOpen) onOpen();
      head.querySelector('.month-chev').textContent = now ? '▴' : '▾';
    });
    group.append(head, body);
    return group;
  };
  const nSeances = (n) => `${n} séance${n > 1 ? 's' : ''}`;
  const actButton = (a) => {
    const btn = el('button', { class: 'act' + (sel?.id === a.id ? ' sel' : ''), onclick: () => {
      State._detailsExpanded = State.currentActivity?.id === a.id ? !State._detailsExpanded : false;
      State.currentActivity = a; render();
    } });
    btn.innerHTML = `
      <div class="act-icon">${iconHtml(activityTypeIcon(a.type))}</div>
      <div class="act-body">
        <div class="act-title">${escapeHtml(a.name)}</div>
        <div class="act-meta">${formatDate(a.date)} • ${a.type === 'seance' ? escapeHtml(seanceLine(a)) : `${a.distanceKm} km • ${a.elevGain} m D+`}</div>
      </div>
      <div class="act-pace">${a.duration ? formatDuration(a.duration) : ''}</div>`;
    btn.classList.add('sp-act'); btn.style.setProperty('--sp', sportColor(sportOf(a)));
    return btn;
  };
  const monthGroups = (sp, acts) => {
    const byMonth = new Map();
    for (const a of [...acts].sort((x, y) => y.date.localeCompare(x.date))) { const ym = a.date.slice(0, 7); if (!byMonth.has(ym)) byMonth.set(ym, []); byMonth.get(ym).push(a); }
    return [...byMonth].map(([ym, list]) => dropdown(`m:${sp}:${ym}`, escapeHtml(cap(new Date(ym + '-01T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }))), nSeances(list.length), () => list.map(actButton)));
  };
  page.appendChild(el('h3', { class: 'mb-2' }, 'Mes séances'));
  const selSport = sel ? sportOf(sel) : null;
  for (const sp of sportIds) {
    const acts = State.activities.filter(a => sportOf(a) === sp);
    const years = [...new Set(acts.map(a => a.date.slice(0, 4)))].sort().reverse();
    const group = dropdown(`s:${sp}`, escapeHtml(seanceLabel(sp)), nSeances(acts.length), () => [
      ...(sp === selSport ? selNodes : []),
      ...(!acts.length ? [el('div', { class: 'dim text-sm', style: 'padding:6px 2px;' }, 'Aucune séance pour l’instant.')]
        : years.length > 1
        ? years.map(y => { const ya = acts.filter(a => a.date.startsWith(y)); return dropdown(`y:${sp}:${y}`, y, nSeances(ya.length), () => monthGroups(sp, ya)); })
        : monthGroups(sp, acts))
    ], 'month-group sp-sport', sp === selSport ? () => setTimeout(() => renderMap(sel), 50) : null);
    group.style.setProperty('--sp', sportColor(sp));
    page.appendChild(group);
  }

  root.appendChild(page);
  await planDone;   // le bloc « Séances par semaine » est prêt avant l'affichage : plus de clignotement

  // Render map (seulement si le dépliant du sport de la séance choisie est ouvert ; sinon à son ouverture)
  if (sel && State._histOpen?.[`s:${selSport}`]) setTimeout(() => renderMap(sel), 150);
}

// Style JSON MapLibre 100% custom Orion, en deux palettes (sombre / clair) alignées sur le thème de l'app.
// Source de tiles vectorielles : OpenFreeMap (gratuit, sans clé, basé sur OpenMapTiles).
const MAP_PALETTES = {
  dark: {
    bg: '#181818', water: '#0f0f0e', wood: '#2a2719', grass: '#25231a', building: '#2b2a26', buildingLine: '#333231',
    roadMinor: '#3d3a33', roadSecondary: '#5a5446', roadPrimary: '#8a7a4c', bounds: '#C8814A', label: '#C8814A', halo: '#121212',
    trackHalo: '#E3B089', trackGlow: '#B5703B', trackMain: '#EBC29C'
  },
  light: {
    bg: '#EDE6D8', water: '#D5CCBA', wood: '#DAD4B6', grass: '#E3DEC8', building: '#E0D6C3', buildingLine: '#CFC4AE',
    roadMinor: '#D2C8B4', roadSecondary: '#B9AD93', roadPrimary: '#B08A4A', bounds: '#A55F2B', label: '#8E5128', halo: '#F3EEE4',
    trackHalo: '#B3682F', trackGlow: '#B3682F', trackMain: '#8E5128'
  }
};
const MAP_TINTED = ['bg', 'water', 'wood', 'grass', 'building', 'buildingLine', 'roadMinor', 'roadSecondary', 'roadPrimary', 'bounds', 'label', 'halo', 'trackHalo', 'trackGlow', 'trackMain'];   // toute la carte suit la palette (les gris neutres ne bougent pas)
export const mapPalette = () => {
  const base = MAP_PALETTES[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'];
  return window.DUPalette ? { ...base, ...Object.fromEntries(MAP_TINTED.map(k => [k, window.DUPalette.tint(base[k])])) } : base;
};

export function buildMapStyle(c = mapPalette()) {
  return {
    version: 8,
    name: 'Orion',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
      // Eau : plus profonde que la terre
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
        paint: { 'fill-color': c.water, 'fill-opacity': 1 } },
      // Forêts et parcs : teinte discrète
      { id: 'wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
        filter: ['==', 'class', 'wood'],
        paint: { 'fill-color': c.wood, 'fill-opacity': 0.8 } },
      { id: 'grass', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
        filter: ['in', 'class', 'grass', 'park'],
        paint: { 'fill-color': c.grass, 'fill-opacity': 0.7 } },
      { id: 'buildings', type: 'fill', source: 'openmaptiles', 'source-layer': 'building',
        minzoom: 13,
        paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine } },
      // Routes : de discret à khaki selon l'importance
      { id: 'road-minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
        filter: ['in', 'class', 'minor', 'service', 'track'],
        minzoom: 12,
        paint: { 'line-color': c.roadMinor, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 18, 2.5] } },
      { id: 'road-secondary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
        filter: ['in', 'class', 'secondary', 'tertiary'],
        paint: { 'line-color': c.roadSecondary, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 18, 3.5] } },
      { id: 'road-primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        paint: { 'line-color': c.roadPrimary, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 18, 4.5], 'line-opacity': 0.9 } },
      { id: 'admin-bounds', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary',
        filter: ['<=', 'admin_level', 4],
        paint: { 'line-color': c.bounds, 'line-width': 0.7, 'line-opacity': 0.35, 'line-dasharray': [2, 2] } },
      { id: 'place-labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place',
        filter: ['in', 'class', 'city', 'town', 'village'],
        layout: {
          'text-field': ['get', 'name:latin'],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 9, 12, 14],
          'text-anchor': 'center'
        },
        paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.4, 'text-opacity': 0.9 } }
    ]
  };
}

// Rend une carte Orion-stylée dans un conteneur DOM. Renvoie l'instance MapLibre.
// E4.6 : MapLibre est chargé ici, à la demande (map-loader.js). Renvoie null si la carte n'a pas lieu d'être (conteneur retiré, `isStale()` vrai) ou si MapLibre est indisponible.
export async function renderMapInto(mapEl, activity, isStale = () => false) {
  if (!activity || !mapEl) return null;
  try { await loadMapLibre(); }
  catch { mapEl.textContent = 'Carte indisponible (hors ligne ?)'; mapEl.style.padding = '16px'; return null; }
  if (!mapEl.isConnected || isStale()) return null;
  const map = new maplibregl.Map({
    container: mapEl,
    style: buildMapStyle(),
    center: [2.5, 46.5],
    zoom: 5,
    attributionControl: false
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.AttributionControl({
    customAttribution: '© OSM · OpenMapTiles · OpenFreeMap',
    compact: true
  }), 'bottom-right');

  const coords = activity.points.map(p => [p.lon, p.lat]);

  map.on('load', () => {
    const pal = mapPalette();
    // Source GeoJSON pour le tracé.
    map.addSource('track', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }
    });

    // Halo doré diffus
    map.addLayer({
      id: 'track-halo', type: 'line', source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': pal.trackHalo, 'line-width': 12, 'line-opacity': 0.28, 'line-blur': 4 }
    });
    // Halo brun intermédiaire
    map.addLayer({
      id: 'track-glow', type: 'line', source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': pal.trackGlow, 'line-width': 7, 'line-opacity': 0.55 }
    });
    // Trait principal khaki clair
    map.addLayer({
      id: 'track-main', type: 'line', source: 'track',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': pal.trackMain, 'line-width': 3 }
    });

    // Markers départ (crème) et arrivée (brun)
    if (coords.length > 0) {
      const startEl = document.createElement('div');
      startEl.className = 'orion-marker orion-marker-start';
      new maplibregl.Marker({ element: startEl }).setLngLat(coords[0]).addTo(map);
      const endEl = document.createElement('div');
      endEl.className = 'orion-marker orion-marker-end';
      new maplibregl.Marker({ element: endEl }).setLngLat(coords[coords.length - 1]).addTo(map);
    }

    // Cadrer sur le tracé
    if (coords.length >= 2) {
      const lons = coords.map(c => c[0]);
      const lats = coords.map(c => c[1]);
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
                    { padding: 30, duration: 600 });
    }
  });

  return map;
}

export async function renderMap(activity) {
  const mapEl = document.getElementById('sport-map');
  if (State.map) { try { State.map.remove(); } catch {} State.map = null; }
  if (!mapEl || !activity?.points?.length) return;
  const map = await renderMapInto(mapEl, activity);   // pendant le chargement l'écran a pu changer : renderMapInto renvoie alors null
  if (map) State.map = map;
}

// Preview modale : montre la carte + métriques + XP attendu, demande confirmation.
// Résout à `true` si l'utilisateur confirme l'import, `false` sinon.
export function showGpxPreview(parsed, type, splits, xp) {
  return new Promise((resolve) => {
    const typeIcon = activityTypeIcon(type);
    const overlay = el('div', { class: 'gpx-preview-overlay' });
    const modal = el('div', { class: 'gpx-preview-modal' });
    modal.innerHTML = `
      <div class="gpx-preview-head">
        <div class="gpx-preview-title">
          <span class="gpx-preview-icon">${iconHtml(typeIcon)}</span>
          <span>${escapeHtml(parsed.name)}</span>
        </div>
        <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
      </div>
      <div class="gpx-preview-map" id="gpx-preview-map"></div>
      <div class="gpx-preview-metrics">
        <div class="metric"><div class="m-val grad-text">${parsed.distanceKm}</div><div class="m-lbl">km</div></div>
        <div class="metric"><div class="m-val grad-text">${parsed.elevGain}</div><div class="m-lbl">m D+</div></div>
        <div class="metric"><div class="m-val grad-text">${formatDuration(parsed.duration)}</div><div class="m-lbl">durée</div></div>
        <div class="metric"><div class="m-val grad-text">${formatPace(parsed.avgPace)}</div><div class="m-lbl">allure</div></div>
      </div>
      ${splits.best5k || splits.best10k ? `
        <div class="gpx-preview-splits">
          ${splits.best5k ? `<span>${iconHtml('bolt')} 5K · ${formatDuration(Math.round(splits.best5k))}</span>` : ''}
          ${splits.best10k ? `<span>${iconHtml('run')} 10K · ${formatDuration(Math.round(splits.best10k))}</span>` : ''}
        </div>
      ` : ''}
      <div class="gpx-preview-actions">
        <button class="btn ghost" id="gpx-cancel">Annuler</button>
        <button class="btn-gpx" id="gpx-confirm">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          Importer
        </button>
      </div>
    `;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    let map, closed = false;
    setTimeout(async () => {
      map = await renderMapInto(modal.querySelector('#gpx-preview-map'), { points: parsed.points }, () => closed);
    }, 30);

    const close = (ok) => {
      closed = true;
      if (map) map.remove();
      overlay.remove();
      resolve(ok);
    };
    modal.querySelector('.gpx-preview-close').addEventListener('click', () => close(false));
    modal.querySelector('#gpx-cancel').addEventListener('click', () => close(false));
    modal.querySelector('#gpx-confirm').addEventListener('click', () => close(true));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(false); });
  });
}

// ── E4.4 : plan de séances ──
// Brouillons : State._planDrafts[lundi] = { monday, planned } (semaine suivante, et semaine en cours tant qu'elle est modifiable, D47) ; rien n'est écrit avant « Enregistrer le plan ».
async function buildPlanCard(box) {
  const catalog = State._sportCatalog || (State._sportCatalog = await getSportCatalog());
  const todayMonday = todayKey(startOfWeek());
  const mdl = await model.getModel();
  const view = await weekPlansView(model.epochAt(mdl, todayMonday), todayMonday, null, State.activities);
  const runsQ0 = State.quests.find(q => q.id === 'wq-runs');
  if (view.current.source !== 'stored' && runsQ0) {             // semaine en cours sans plan enregistré : la course affichée = objectif appliqué aux notes
    const g = await runsGoalFor(weekKey(), runsQ0), pc = { ...view.current.planned };
    if (g > 0) pc.course = g; else delete pc.course;
    view.current.planned = pc;
  }
  const exCtl = runsQ0 ? await buildRunsExcuse(runsQ0) : null;   // D188 : justification d'une semaine sans séance, dans le même bloc (construite avant l'affichage : rien n'arrive après coup)
  const cur = view.current, nxt = view.next;
  // D47 : la semaine en cours est modifiable tant qu'aucun plan n'est enregistré pour elle et qu'aucune activité n'est saisie ; sinon lecture seule.
  const drafts = State._planDrafts || (State._planDrafts = {});
  const ensure = (wk, planned) => { if (drafts[wk]?.monday !== wk) drafts[wk] = { monday: wk, planned: { ...planned } }; return drafts[wk]; };
  const rev = State._revision && State._revision.monday === cur.monday && !cur.editable ? State._revision : null;   // E7 L5b (R17) : révision justifiée en cours
  if (State._revision && !rev) State._revision = null;
  if (!cur.editable && !rev) delete drafts[cur.monday];
  const dNext = ensure(nxt.monday, nxt.planned);
  const dCur = cur.editable || rev ? ensure(cur.monday, cur.planned) : null;
  const done = {};
  for (const a of State.activities) {
    if (weekKey(new Date(a.date)) !== weekKey()) continue;
    const sp = a.sport || 'course';
    if (sp === 'course' && a.type === 'rando') continue;
    done[sp] = (done[sp] || 0) + 1;
  }
  const lbl = (id) => escapeHtml(catalog.get(id)?.label?.fr || id);
  // Pictogramme par sport (tuile colorée) : choisi d'après l'identifiant ; « bolt » par défaut.
  const ico = (id) => {
    const k = String(id).toLowerCase();
    const n = /velo|cycl|vtt/.test(k) ? 'cycle' : /rando|marche|trek/.test(k) ? 'boot' : /escal|alpin|montag/.test(k) ? 'mountain'
      : /yoga|etir|stretch|pilates/.test(k) ? 'lotus' : /nata|swim|nage|aviron|voile/.test(k) ? 'wind'
      : /foot|basket|rugby|hand|volley|collect|tennis|badm/.test(k) ? 'people' : /cours|run|trail/.test(k) ? 'run' : 'bolt';
    return `<span class="sp-ico">${iconHtml(n)}</span>`;
  };
  State._planChanges = await loadSportPlans();
  let sumDone = 0, sumPlan = 0;
  const curRows = Object.entries(cur.planned).map(([id, n]) => {
    const d = done[id] || 0, ok = d >= n; sumDone += Math.min(d, n); sumPlan += n;
    return `<div class="sp-week${ok ? ' ok' : ''}" style="--sp:${sportColor(id)}" aria-label="${lbl(id)} : ${d} sur ${n} faite${d > 1 ? 's' : ''}">
    <div class="sp-head">${ico(id)}<span class="sp-title">${lbl(id)}${hiddenSports(State._planChanges).has(id) ? ' (retiré lundi)' : ''}</span><span class="sp-frac"><b>${d}</b>/${n}${ok ? ' ✓' : ''}</span></div>
    <div class="sp-bar"><i style="width:${n ? Math.min(100, Math.round(100 * d / n)) : 0}%"></i></div></div>`;
  }).join('');
  // D189 (S4) : l'éditeur ne liste que les sports de SA formation (plus de « + Ajouter un sport ») ; D190 : un sport de la formation reste à 1 au minimum, un ancien sport hors formation peut être retiré (« − » à 1).
  const ep = model.epochAt(mdl, todayMonday);
  const plansAll = await loadSportPlans(), off = hiddenSports(plansAll);
  const mine = applySports(userSports(ep, cur.planned, nxt.planned, dCur?.planned, dNext.planned), plansAll);
  if (rev) for (const id of Object.keys(dCur.planned)) if (!mine.includes(id)) mine.push(id);   // semaine verrouillée : son plan reste entier
  // D190 : les sports de la formation (compétence Sport) sont obligatoires : au moins 1 séance par semaine dans le plan qu'on édite (pas de retrait) ; une semaine sans séance se justifie par un motif.
  const required = new Set(applySports(Object.keys(ep?.sport?.defaultPlan || {}), plansAll).filter(id => catalog.has(id)));
  for (const d of [dNext, dCur]) if (d) for (const id of required) if (!(d.planned[id] > 0)) d.planned = { ...d.planned, [id]: 1 };
  const editor = (wk, draft, saveDisabled) => {
    const rows = mine.map(id => { const n = draft.planned[id] || 0, floor = required.has(id) ? 1 : 0; return `<div class="flex between sp-row" style="--sp:${sportColor(id)}">
      <span class="sp-name${n ? '' : ' dim'}">${ico(id)}${lbl(id)}</span>
      <span class="flex gap-2" style="align-items:center;">
        <button class="cnt-btn pl-step" data-w="${wk}" data-s="${id}" data-d="-1" aria-label="Moins de séances de ${lbl(id)}" ${n <= floor ? 'disabled' : ''}>−</button>
        <span class="cnt-val">${n}</span>
        <button class="cnt-btn plus pl-step" data-w="${wk}" data-s="${id}" data-d="1" aria-label="Plus de séances de ${lbl(id)}" ${n >= MAX_PER_SPORT ? 'disabled' : ''}>+</button>
      </span></div>`; }).join('') || '<div class="dim text-sm">Aucun sport dans ta formation.</div>';
    return `${rows}
    <div class="dim text-xs mt-1 pl-err" data-w="${wk}" style="color:var(--danger);"></div>
    <button class="btn-gpx pl-save mt-2${saveDisabled ? ' is-saved' : ''}" data-w="${wk}" ${Object.keys(draft.planned).length ? '' : 'disabled'}>${saveDisabled ? 'Plan enregistré ✓' : 'Enregistrer le plan'}</button>`;
  };
  const norm = (o) => JSON.stringify(Object.entries(o || {}).filter(([, n]) => n > 0).sort(([a], [b]) => a < b ? -1 : 1));
  const sameNext = norm(dNext.planned) === norm(nxt.planned) && nxt.source === 'stored';
  // D188 : un seul éditeur affiché à la fois : la semaine en cours tant qu'elle est modifiable (ou en révision justifiée), sinon sa progression puis la semaine suivante.
  const body = rev
    ? `<div class="dim text-xs mb-1">Cette semaine : modification justifiée (${escapeHtml(REASON_LABELS[rev.reason] || rev.reason)}). Les séances déjà faites restent comptées ; seules les séances restantes changent.</div>${editor(cur.monday, dCur, false).replace('class="btn-gpx pl-save mt-2"', 'class="btn-gpx pl-rev-save mt-2"').replace('>Enregistrer le plan<', '>Enregistrer la modification<')}<button class="btn ghost sm pl-rev-cancel mt-1" type="button">Annuler</button>`
    : dCur
    ? `<div class="dim text-xs mb-1">Cette semaine : nombre de séances par sport</div>${editor(cur.monday, dCur, false)}`
    : `<div class="dim text-xs mb-1">Cette semaine</div>${curRows}<button class="btn ghost sm pl-rev-open mt-1" type="button">Modifier pour une raison valable</button>
    <div class="dim text-xs mb-1 mt-3">Semaine du ${formatDate(nxt.monday)}${nxt.source === 'stored' ? '' : ' (proposé : même plan que la semaine précédente)'}</div>
    ${editor(nxt.monday, dNext, sameNext)}`;
  const chip = dCur ? `${Object.values(dCur.planned).reduce((a, b) => a + b, 0)} / sem.` : sumPlan ? `${sumDone}/${sumPlan} faites` : '';
  box.innerHTML = `<div class="sp-plan-head"><span class="sp-plan-ico">${iconHtml('bolt')}</span><span class="sp-plan-title">Séances par semaine</span>${chip ? `<span class="sp-plan-chip">${chip}</span>` : ''}</div>${body}`;
  if (exCtl && exCtl.childNodes.length) { const ex = el('div', { class: 'sp-excuse' }); ex.appendChild(exCtl); box.appendChild(ex); }
  const err = (wk, m) => { const n = box.querySelector(`.pl-err[data-w="${wk}"]`); if (n) n.textContent = m; };
  const apply = (wk, r) => { if (!r.ok) { err(wk, r.reason === 'too-many-sports' ? 'Nombre maximum de sports atteint.' : r.reason === 'max' ? 'Maximum atteint.' : ''); return; } drafts[wk].planned = r.plan; buildPlanCard(box); };
  box.querySelectorAll('.pl-step').forEach(b => b.addEventListener('click', () => {
    const pl = drafts[b.dataset.w].planned, id = b.dataset.s, d = Number(b.dataset.d), n = pl[id] || 0;
    if (d < 0 && required.has(id) && n <= 1) return;   // D190 : sport de la formation, jamais retiré
    apply(b.dataset.w, n === 0 ? planAdd(pl, id, catalog) : (n === 1 && d < 0 ? planRemove(pl, id) : planStep(pl, id, d)));
  }));
  box.querySelector('.pl-rev-open')?.addEventListener('click', async () => {
    const reason = await pickOption({ title: 'Pourquoi modifier le plan ?', options: REVISION_CHOICES.filter(v => REVISION_REASONS.includes(v)).map(v => ({ value: v, label: REASON_LABELS[v] })) });
    if (!reason) return;
    State._revision = { monday: cur.monday, reason }; delete drafts[cur.monday]; buildPlanCard(box);
  });
  box.querySelector('.pl-rev-cancel')?.addEventListener('click', () => { State._revision = null; delete drafts[cur.monday]; buildPlanCard(box); });
  box.querySelector('.pl-rev-save')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const r = await savePlanRevision(catalog, cur.monday, drafts[cur.monday].planned, todayMonday, State._revision.reason);
    if (!r.ok) { err(cur.monday, r.reason === 'done' ? `Impossible : tu as déjà fait plus de séances que prévu (${(r.problems || []).map(i => catalog.get(i)?.label?.fr || i).join(', ')}).` : 'Modification non enregistrée.'); e.target.disabled = false; return; }
    showToast({ type: 'xp', title: 'Plan modifié', text: REASON_LABELS[State._revision.reason] }, 3000);
    State._revision = null; delete drafts[cur.monday]; buildPlanCard(box);
  });
  box.querySelectorAll('.pl-save').forEach(btn => btn.addEventListener('click', async () => {
    const wk = btn.dataset.w;
    if (btn.classList.contains('is-saved')) { showToast({ type: 'xp', title: 'Plan déjà enregistré', text: 'Change un nombre de séances pour le modifier.' }, 2500); return; }
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    let r;
    try { r = await savePlanForWeek(catalog, wk, drafts[wk].planned, todayMonday); } catch (_) { r = { ok: false, reason: 'error' }; }
    delete btn.dataset.busy;
    if (!r.ok) { err(wk, r.reason === 'locked' ? 'Cette semaine est verrouillée.' : r.reason === 'empty' ? 'Ajoute au moins une séance.' : 'Plan non enregistré, réessaie.'); if (r.reason === 'locked') buildPlanCard(box); return; }
    showToast({ type: 'xp', title: 'Plan enregistré', text: `Semaine du ${formatDate(wk)}` }, 3000);
    if (wk === todayMonday) { delete drafts[wk]; }   // la semaine en cours se verrouille : les notes lisent désormais ce plan
    buildPlanCard(box);
  }));
}

// ── E4.3 : séances d'un autre sport ──
// Une couleur fixe par sport (repère visuel : bloc de la semaine, dépliants, séances).
// Une teinte par sport, tirée des couleurs du thème (elle suit donc le thème clair / sombre et la palette choisie) : repère discret, jamais criard.
const SPORT_HUES = ['var(--accent-2)', 'var(--gold)', 'color-mix(in srgb, var(--accent) 55%, var(--text-dim))', 'color-mix(in srgb, var(--gold) 55%, var(--accent-2))', 'color-mix(in srgb, var(--accent-2) 60%, var(--text-dim))', 'color-mix(in srgb, var(--accent) 70%, var(--gold))'];
const sportColor = (id) => id === 'course' ? 'var(--accent)' : SPORT_HUES[[...String(id)].reduce((h, c) => h + c.charCodeAt(0), 0) % SPORT_HUES.length];
const seanceLabel = (id) => State._sportCatalog?.get(id)?.label?.fr || id;
const seanceLine = (a) => (State._sportCatalog ? seanceSummary(State._sportCatalog, a) : '') || seanceLabel(a.sport);

// Fenêtre « Séance » : choix du sport, puis champs de ses métriques (catalogue). `existing` = séance à modifier.
async function openSeance(existing = null) {
  const catalog = State._sportCatalog || (State._sportCatalog = await getSportCatalog());
  const sports = seanceSports(catalog).filter(s => s.id === existing?.sport || !State._hiddenSports?.has(s.id));
  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  const today = todayKey(new Date());
  const cur = existing?.sport || sports[0]?.id;
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('bolt')}</span><span>${existing ? 'Modifier la séance' : 'Ajouter une séance'}</span></div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px; overflow-y: auto;">
      <div class="dim text-xs mb-1">Date</div>
      <input class="input se-date nt-time" type="date" value="${existing ? existing.date.slice(0, 10) : today}" max="${today}" style="width:100%;" />
      <div class="dim text-xs mb-1 mt-3">Sport</div>
      <select class="input se-sport" style="width:100%;">${sports.map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}</select>
      <div class="se-fields"></div>
      <div class="dim text-xs mt-1 se-err" style="color:var(--danger);"></div>
    </div>
    <div class="gpx-preview-actions">
      <button class="btn ghost" id="se-cancel">Annuler</button>
      <button class="btn-gpx" id="se-ok">${existing ? 'Enregistrer' : 'Ajouter'}</button>
    </div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  enhanceSelects(modal, { title: 'Sport de la séance' });
  const close = () => overlay.remove();
  const q = (c) => modal.querySelector(c);
  const drawFields = () => {
    const sport = q('.se-sport').value, keep = existing && existing.sport === sport ? existing.metrics || {} : {};
    q('.se-fields').innerHTML = seanceFields(catalog, sport).map(f => `
      <div class="dim text-xs mb-1 mt-3">${escapeHtml(f.label)} (${escapeHtml(f.unit)})</div>
      <input class="input se-f" data-m="${f.id}" type="text" inputmode="${f.kind === 'decimal' ? 'decimal' : 'numeric'}" autocomplete="off" value="${keep[f.id] ?? ''}" style="width:100%;" />`).join('');
  };
  const read = () => ({ sport: q('.se-sport').value, date: q('.se-date').value, values: Object.fromEntries([...modal.querySelectorAll('.se-f')].map(i => [i.dataset.m, i.value])) });
  q('.se-sport').addEventListener('change', () => { q('.se-err').textContent = ''; drawFields(); });
  modal.addEventListener('input', () => { q('.se-err').textContent = ''; });
  drawFields();
  q('.gpx-preview-close').addEventListener('click', close);
  q('#se-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  q('#se-ok').addEventListener('click', async () => {
    const v = read(), err = checkSeance(catalog, v, today);
    if (err) { q('.se-err').textContent = err; return; }
    q('#se-ok').disabled = true;
    try {
      const wk = weekKey(new Date(v.date + 'T12:00:00'));
      let act;
      await withWeekRecalc(wk, async () => {
        act = existing ? await updateSeance(catalog, existing.id, v, today) : await saveSeance(buildSeance(catalog, v, today));
        await recomputeSeanceRecords(await dbAllLive('activities'));   // E4.5 : records des séances (jamais ceux de la course) ; pas d'affichage ici
      });
      if (existing && weekKey(new Date(existing.date)) !== wk) await withWeekRecalc(weekKey(new Date(existing.date)), async () => {});
      await recomputeAutoQuests();
      await refreshCaracs();
      await loadAll();
      State.currentActivity = act;
      close();
      showToast({ type: 'xp', title: existing ? 'Séance mise à jour' : 'Séance enregistrée', text: seanceLine(act) }, 4000);
      render();
    } catch (e) {
      showToast({ type: 'err', title: 'Erreur', text: e.message }, 4000);
      q('#se-ok').disabled = false;
    }
  });
}

// Enregistre une sortie (GPX ou saisie à la main) : XP, records, quêtes, caractéristiques.
// Passe par withWeekRecalc : si la sortie tombe dans une semaine déjà évaluée, quêtes, malus et bonus de cette semaine sont recalculés.
async function commitActivity(activity, toastText) {
  const { xpAwarded: xp, skillsAwarded: skills } = activity;
  if (isGhostDate(activity.date)) {
    activity.xpAwarded = 0;
    activity.skillsAwarded = {};
    await dbPut('activities', activity);
    showToast({ type: 'xp', title: 'Sortie archivée', text: `Antérieure au ${thresholdLabel(ghostBefore())} : stockée mais non comptée.` }, 4000);
    await loadAll();
    render();
    return;
  }
  let result, broken;
  await withWeekRecalc(weekKey(new Date(activity.date)), async () => {
    await dbPut('activities', activity);
    result = await awardXp(xp, skills);
    broken = await checkAndUpdateRecords(activity);
  });
  await recomputeAutoQuests();
  await refreshCaracs();
  await loadAll();
  State.currentActivity = activity;

  if (broken.length > 0) showPRCelebration(broken);
  else showToast({
    type: 'xp',
    title: 'Sortie enregistrée',
    text: toastText
  }, 4000);
  render();
}

// Fenêtre « Ajouter une sortie » (sans GPX) : date, distance, durée, catégorie, D+ facultatif.
const MANUAL_CATS = ['footing', 'fractionne', 'sortie-longue', 'trail', 'rando'];
function openManualActivity() {
  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  const today = todayKey(new Date());
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title"><span class="gpx-preview-icon">${iconHtml('run')}</span><span>Ajouter une sortie</span></div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px; overflow-y: auto;">
      <div class="dim text-xs mb-1">Date</div>
      <input class="input ma-date nt-time" type="date" value="${today}" max="${today}" style="width:100%;" />
      <div class="dim text-xs mb-1 mt-3">Distance (km)</div>
      <input class="input ma-km" type="text" inputmode="decimal" autocomplete="off" placeholder="10" style="width:100%;" />
      <div class="dim text-xs mb-1 mt-3">Durée</div>
      <div class="flex gap-2">
        <input class="input ma-h" type="number" inputmode="numeric" min="0" max="23" placeholder="0" style="flex:1;" aria-label="Heures" /><span class="dim" style="align-self:center;">h</span>
        <input class="input ma-min" type="number" inputmode="numeric" min="0" max="59" placeholder="45" style="flex:1;" aria-label="Minutes" /><span class="dim" style="align-self:center;">min</span>
      </div>
      <div class="dim text-xs mb-1 mt-3">Catégorie</div>
      <select class="input ma-cat" style="width:100%;">${MANUAL_CATS.map(c => `<option value="${c}">${SPORT_TYPES[c]?.label || c}</option>`).join('')}</select>
      <div class="dim text-xs mb-1 mt-3">D+ (m, facultatif)</div>
      <input class="input ma-d" type="number" inputmode="numeric" min="0" step="1" placeholder="0" style="width:100%;" />
      <div class="dim text-xs mt-3 ma-sum"></div>
      <div class="dim text-xs mt-1 ma-err" style="color:var(--danger);"></div>
    </div>
    <div class="gpx-preview-actions">
      <button class="btn ghost" id="ma-cancel">Annuler</button>
      <button class="btn-gpx" id="ma-ok">Ajouter</button>
    </div>`;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  const q = (c) => modal.querySelector(c);
  const read = () => {
    const km = parseFloat(String(q('.ma-km').value).replace(',', '.')) || 0;
    const seconds = Math.round(((parseInt(q('.ma-h').value, 10) || 0) * 60 + (parseInt(q('.ma-min').value, 10) || 0)) * 60);
    const dPlus = Math.max(0, parseInt(q('.ma-d').value, 10) || 0);
    return { date: q('.ma-date').value, km: Math.round(km * 100) / 100, seconds, dPlus, cat: q('.ma-cat').value };
  };
  const build = ({ date, km, seconds, dPlus, cat }) => ({
    date: new Date(date + 'T12:00:00').toISOString(),
    points: [], manual: true,
    distance: Math.round(km * 1000), distanceKm: km, elevGain: dPlus, elevLoss: 0,
    duration: seconds, avgPace: Math.round(seconds / km), avgSpeed: Math.round(km / (seconds / 3600) * 10) / 10,
    type: cat
  });
  const check = (v) => {
    if (!v.date) return 'Choisis une date.';
    if (v.date > today) return 'La date ne peut pas être dans le futur.';
    if (!(v.km > 0) || v.km > 300) return 'Entre une distance en km.';
    if (v.seconds < 60) return 'Entre une durée.';
    const pace = v.seconds / v.km;
    if (pace < 120 || pace > 1800) return 'Distance et durée incohérentes.';
    return '';
  };
  const preview = () => {
    const v = read();
    if (check(v)) { q('.ma-sum').textContent = ''; return; }
    const parsed = build(v);
    q('.ma-sum').textContent = formatPace(parsed.avgPace);
  };
  modal.querySelectorAll('input, select').forEach(i => i.addEventListener('input', () => { q('.ma-err').textContent = ''; preview(); }));
  q('.gpx-preview-close').addEventListener('click', close);
  q('#ma-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  q('#ma-ok').addEventListener('click', async () => {
    const v = read();
    const err = check(v);
    if (err) { q('.ma-err').textContent = err; return; }
    q('#ma-ok').disabled = true;
    try {
      const parsed = build(v);
      const { xp, skills } = activityXp(parsed, v.cat);
      const activity = {
        id: 'act-' + Date.now(), ...parsed,
        name: defaultActivityName(v.cat, parsed.date),
        ...computeSplits(parsed), intervals: null,
        xpAwarded: xp, skillsAwarded: skills
      };
      close();
      await commitActivity(activity, `${v.km} km • ${formatDuration(v.seconds)}`);
    } catch (e) {
      showToast({ type: 'err', title: 'Erreur', text: e.message }, 4000);
      q('#ma-ok').disabled = false;
    }
  });
}

export async function onGpxFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseGpx(text);
    const splits = computeSplits(parsed);
    const type = detectActivityType(parsed);
    const { xp, skills } = activityXp(parsed, type);
    // Si fractionné, on calcule les intervalles maintenant pour les stocker.
    const intervals = type === 'fractionne' ? analyseIntervals(parsed.points) : null;
    const autoName = defaultActivityName(type, parsed.date);

    // Preview avant import : l'utilisateur peut annuler.
    const confirmed = await showGpxPreview({ ...parsed, name: autoName }, type, splits, xp);
    if (!confirmed) {
      e.target.value = '';
      return;
    }

    // On stocke ce qui a été gagné pour permettre une suppression réversible.
    const activity = {
      id: 'act-' + Date.now(),
      type,
      ...parsed,
      name: autoName,
      ...splits,
      intervals,
      xpAwarded: xp,
      skillsAwarded: skills
    };
    await commitActivity(activity, `${parsed.distanceKm} km • ${parsed.elevGain} m D+`);
  } catch (err) {
    showToast({ type: 'err', title: 'Erreur', text: err.message }, 4000);
  } finally {
    e.target.value = '';
  }
}

export function showPRCelebration(records) {
  const overlay = document.getElementById('pr-overlay');
  const list = document.getElementById('pr-list');
  list.innerHTML = records.map(r => `
    <div class="pr-item">
      <span class="pr-icon">${iconHtml(r.type.icon)}</span>
      <span class="pr-label">${r.type.label}</span>
      <span class="pr-value">${formatRecordValue(r.type, r.value)}</span>
    </div>
  `).join('');
  overlay.classList.remove('hidden');
  overlay.onclick = () => overlay.classList.add('hidden');
  setTimeout(() => overlay.classList.add('hidden'), 5500);
}

export async function recomputeAllRecords() {
  // Re-scanne toutes les activités et reconstruit le store records (utile après une suppression).
  const acts = await dbAllLive('activities');
  await dbClear('records');
  for (const t of RECORD_TYPES) {
    let best = null;
    for (const a of acts) {
      if (!isRunActivity(a)) continue;
      const v = a[t.metric];
      if (v == null || v === 0) continue;
      if (!best
        || (t.mode === 'max' && v > best.value)
        || (t.mode === 'min' && v < best.value)) {
        best = { id: t.id, value: v, activityId: a.id, date: a.date, previousValue: null };
      }
    }
    if (best) await dbPut('records', best);
  }
  await recomputeSeanceRecords(acts);   // E4.5 : dbClear a vidé le store, on remet aussi les records des séances
}

// Recalcule TOUT depuis zéro à partir de l'historique (workLogs + completions
// + activities), en appliquant les barèmes XP courants. Utile quand on a
// modifié les multiplicateurs (ex: passage de Montagne → Allure) et qu'on
// veut que les anciennes données rétroagissent.
//
// Étapes :
//  1) Reset profile.totalXp = 0 + reset chaque skill XP/level à 0/1.
//  2) Pour chaque activity : recalcule activityXp(act, type), met à jour
//     act.xpAwarded/skillsAwarded, applique au profil.
//  3) Pour chaque workLog : recalcule via computeWorkXp + portions
//     SUBJECTS, met à jour log.lastXpAwarded/lastSkillsAwarded, applique.
//  4) Pour chaque completion : recalcule selon le type de quête et
//     applique aussi.
//  5) Reset les meta.lastDailyPenalty/lastWeeklyPenalty pour que les malus/bonus
//     soient ré-évalués lors du prochain applyPendingPenalties().
export async function recomputeAllXp() {
  const profile = State.profile;
  if (!profile) return { success: false, reason: 'no profile' };

  // 1) Reset profil
  profile.totalXp = 0;
  profile.level = 1;
  for (const skillKey of Object.keys(profile.skills || {})) {
    profile.skills[skillKey] = { xp: 0, level: 1 };
  }
  await dbPut('profile', profile);
  // Recharge State.profile pour que les awardXp suivants opèrent sur l'objet à jour.
  State.profile = profile;

  let totalActivities = 0;
  let totalWorkLogs = 0;
  let totalCompletions = 0;
  let totalXp = 0;

  // 2) Activités : on recalcule l'XP pour chaque, on met à jour la fiche
  //    en base, puis on applique l'XP au profil.
  const acts = await dbAllLive('activities');
  // Trie chronologiquement pour que les level-ups soient cohérents.
  acts.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const a of acts) {
    const type = a.type || 'footing';
    const { xp, skills } = activityXp(a, type);
    a.xpAwarded = xp;
    a.skillsAwarded = skills;
    await dbPut('activities', a);
    if (xp > 0) {
      await awardXp(xp, skills);
      totalXp += xp;
    }
    totalActivities++;
  }

  // 3) Work logs : on recalcule chaque jour avec computeWorkXp +
  //    pondération par matière. On stocke le nouveau lastXpAwarded.
  const logs = await dbAllLive('workLog');
  logs.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const l of logs) {
    const bySubject = l.bySubject || {};
    const totalMin = Object.values(bySubject).reduce((s, m) => s + m, 0);
    if (totalMin === 0) {
      l.lastXpAwarded = 0;
      l.lastSkillsAwarded = {};
      await dbPut('workLog', l);
      continue;
    }
    const goalHours = l.goalHours || 0;
    const { xp: newXp } = computeWorkXp(totalMin, goalHours);
    const newSkillsXp = {};
    for (const [subj, mins] of Object.entries(bySubject)) {
      const meta = SUBJECTS[subj];
      if (!meta) continue;
      const portion = mins / totalMin;
      const mult = meta.skillMult ?? 0.6;
      newSkillsXp[meta.skill] = (newSkillsXp[meta.skill] || 0) + Math.round(newXp * portion * mult);
    }
    newSkillsXp.discipline = (newSkillsXp.discipline || 0) + Math.round(newXp * 0.04);
    l.lastXpAwarded = newXp;
    l.lastSkillsAwarded = newSkillsXp;
    await dbPut('workLog', l);
    if (newXp > 0) {
      await awardXp(newXp, newSkillsXp);
      totalXp += newXp;
    }
    totalWorkLogs++;
  }

  // 4) Completions hebdo : on recalcule chacune et on applique l'XP.
  //    On les trie par weekKey + questId pour stabilité.
  const completions = await dbAllLive('completions');
  const quests = await dbAll('quests');
  completions.sort((a, b) => (a.weekKey || '').localeCompare(b.weekKey || ''));
  for (const c of completions) {
    const q = quests.find(x => x.id === c.questId);
    if (!q) continue;
    const value = c.actualValue || 0;
    let xp, ratio;
    if (q.type === 'weekly-hours') {
      const r = computeHoursXp(value, q.goalHours);
      xp = r.xp; ratio = r.ratio;
    } else {
      const r = computeCountXp(value, q.id === 'wq-runs' ? await runsGoalFor(c.weekKey, q) : q.goalCount);
      xp = r.xp; ratio = r.ratio;
    }
    const skillsXp = questSkillXp(q, xp);
    // Met à jour la completion en base avec les nouvelles valeurs.
    c.lastXp = xp;
    c.lastSkillsXp = skillsXp;
    c.xp = xp;
    c.skills = skillsXp;
    c.ratio = ratio;
    await dbPut('completions', c);
    if (xp > 0) {
      await awardXp(xp, skillsXp);
      totalXp += xp;
    }
    totalCompletions++;
  }

  // 5) Reset les marqueurs de fin-de-période pour que les malus/bonus passés
  //    soient réappliqués lors du prochain applyPendingPenalties.
  await dbDelete('meta', 'lastDailyPenalty');
  await dbDelete('meta', 'lastWeeklyPenalty');

  // Recharge tout en mémoire et ré-applique les pénalités historiques.
  await loadAll();
  await applyPendingPenalties();
  await loadAll();

  return {
    success: true,
    totalActivities,
    totalWorkLogs,
    totalCompletions,
    finalXp: State.profile.totalXp,
    rawXpBeforePenalties: totalXp
  };
}

export async function deleteActivity(activity) {
  const profile = State.profile;
  const xpAwarded = activity.xpAwarded ?? 0;
  const skillsAwarded = activity.skillsAwarded ?? {};
  await withWeekRecalc(weekKey(new Date(activity.date)), async () => {
    await dbDelete('activities', activity.id);
    if (xpAwarded > 0) await removeXp(xpAwarded, skillsAwarded);
    await recomputeAllRecords();
  });
  await recomputeAutoQuests();
  await refreshCaracs();
  await loadAll();
  return true;
}

// Édite le nom et la catégorie d'une sortie passée. Si la catégorie change,
// l'XP est recalculé et le delta est appliqué (réversible).
export async function editActivity(activity) {
  if (activity.type === 'seance') return openSeance(activity);   // E4.3 : une séance se modifie par ses métriques
  const overlay = el('div', { class: 'gpx-preview-overlay' });
  const modal = el('div', { class: 'gpx-preview-modal' });
  // Liste des catégories de sport.
  const cats = ['footing', 'fractionne', 'sortie-longue', 'trail', 'rando'];
  modal.innerHTML = `
    <div class="gpx-preview-head">
      <div class="gpx-preview-title">
        <span class="gpx-preview-icon">${iconHtml('pencil')}</span>
        <span>Catégorie de la sortie</span>
      </div>
      <button class="gpx-preview-close" aria-label="Fermer">${iconHtml('close')}</button>
    </div>
    <div style="padding: 16px 18px;">
      <label class="dim text-xs" style="display:block; margin-bottom:6px;">Catégorie</label>
      <select class="input" id="edit-cat" style="width:100%;">
        ${cats.map(c => `<option value="${c}" ${c === activity.type ? 'selected' : ''}>${SPORT_TYPES[c]?.label || c}</option>`).join('')}
      </select>
      <p class="dim text-xs mt-3">Le nom de la sortie sera mis à jour automatiquement selon la catégorie. Les notes sont recalculées avec la nouvelle catégorie.</p>
    </div>
    <div class="gpx-preview-actions">
      <button class="btn ghost" id="edit-cancel">Annuler</button>
      <button class="btn-gpx" id="edit-save">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        Enregistrer
      </button>
    </div>
  `;
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  enhanceSelects(modal, { title: 'Catégorie de la sortie' });

  const close = () => overlay.remove();
  modal.querySelector('.gpx-preview-close').addEventListener('click', close);
  modal.querySelector('#edit-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  modal.querySelector('#edit-save').addEventListener('click', async () => {
    const newCat = modal.querySelector('#edit-cat').value;
    const newName = defaultActivityName(newCat, activity.date);
    const oldXp = activity.xpAwarded || 0;
    const oldSkills = activity.skillsAwarded || {};
    let updated = { ...activity, name: newName, type: newCat };
    await withWeekRecalc(weekKey(new Date(activity.date)), async () => {
    // Recalcule l'XP si la catégorie change.
    if (newCat !== activity.type) {
      const { xp, skills } = activityXp(activity, newCat);
      updated.xpAwarded = xp;
      updated.skillsAwarded = skills;
      const xpDelta = xp - oldXp;
      const skillsDelta = {};
      const allKeys = new Set([...Object.keys(oldSkills), ...Object.keys(skills)]);
      for (const k of allKeys) skillsDelta[k] = (skills[k] || 0) - (oldSkills[k] || 0);
      const posS = Object.fromEntries(Object.entries(skillsDelta).filter(([_, v]) => v > 0));
      const negS = Object.fromEntries(Object.entries(skillsDelta).filter(([_, v]) => v < 0).map(([k, v]) => [k, -v]));
      if (xpDelta > 0) await awardXp(xpDelta, posS);
      else if (xpDelta < 0) await removeXp(-xpDelta, negS);
      if (xpDelta === 0 && Object.keys(posS).length) await awardXp(0, posS);
      if (xpDelta === 0 && Object.keys(negS).length) await removeXp(0, negS);
    }
    await dbPut('activities', updated);
    });
    await recomputeAutoQuests();
    await refreshCaracs();
    await loadAll();
    State.currentActivity = updated;
    close();
    render();
    showToast({ type: 'xp', title: 'Catégorie mise à jour', text: newName });
  });
}
