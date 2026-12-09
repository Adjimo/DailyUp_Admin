// L8.5 — dessin de l'aperçu du radar (même classes CSS que la carte de l'Accueil : cr-wrap, cr-ring, cr-axis, cr-poly, cr-dot, cr-ico, cr-val). Aucun accès à la base ; tous les textes en nœuds texte.
import { el } from '../ui/helpers.js';
import { COLORS, iconHtml } from '../ui/icons.js';
import { radarModel, RADAR, RADAR_MSG } from '../features/custom-radar.js';

const NS = 'http://www.w3.org/2000/svg';
// D179 (b) : pas de vert dans l'aperçu (rôle « lettres » = vert clair en Cuivre) : l'accent à la place. Palettes Forêt et Lagon : le vert est le thème choisi, rien ne change.
const isGreen = (h, max = 170) => {
  if (!/^#[0-9a-f]{6}$/i.test(h || '')) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const d = g - Math.min(r, b);
  if (g < r || g < b || !d) return false;
  const hue = g === Math.max(r, b) ? 60 : 120 + 60 * (b - r) / d;
  return hue >= 70 && hue <= max;
};
const greenTheme = () => isGreen(window.DUPalette?.tint('#c8814a'), 190);   // couleur d'origine teintée = accent de la palette
const colorOf = (b) => { const c = COLORS[b.icon]; return !c || (isGreen(c) && !greenTheme()) ? 'var(--accent)' : c; };
function svgEl(tag, attrs) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; }

export function radarPreview(draft) {
  const m = radarModel(draft);
  if (!m) return null;
  const svg = svgEl('svg', { viewBox: `0 0 ${RADAR.SIZE} ${RADAR.SIZE}`, role: 'img', 'aria-label': RADAR_MSG.LABEL });
  m.rings.forEach((p) => svg.appendChild(svgEl('polygon', { points: p, class: 'cr-ring' })));
  m.axes.forEach(([x, y]) => svg.appendChild(svgEl('line', { x1: RADAR.C, y1: RADAR.C, x2: x, y2: y, class: 'cr-axis' })));
  svg.appendChild(svgEl('polygon', { points: m.poly, class: 'cr-poly' }));
  m.dots.forEach(([x, y], i) => svg.appendChild(svgEl('circle', { cx: x, cy: y, r: 5, fill: colorOf(m.branches[i]), class: 'cr-dot' })));
  const wrap = el('div', { class: 'cr-wrap cf-radar-wrap', 'data-cf-radar-wrap': '1' });
  wrap.appendChild(svg);
  m.branches.forEach((b, i) => {
    const s = m.spots[i];
    const ico = el('span', { class: 'cr-ico cf-ico-r', 'data-cf-radar-branch': b.id, style: `left:${s.left}%;top:${s.top}%` });
    ico.innerHTML = iconHtml(b.icon);
    if (ico.firstElementChild) ico.firstElementChild.style.color = colorOf(b);
    if (b.pctText) ico.appendChild(el('span', { class: `cr-val ${s.side}`, style: `color:${colorOf(b)}`, 'data-cf-radar-pct': b.id }, b.pctText));
    wrap.appendChild(ico);
  });
  return el('div', { class: 'cf-radar', 'data-cf-radar': '1' }, [wrap, el('div', { class: 'pl-hint cf-radar-cap' }, RADAR_MSG.CAPTION)]);
}
