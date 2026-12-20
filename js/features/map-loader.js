// E4.6 : MapLibre n'est plus chargé au démarrage de l'app mais à la demande,
// au premier affichage d'une carte (sortie avec points GPX, ou aperçu avant import).
// UNE seule fonction de chargement : loadMapLibre(). Aucun autre fichier ne doit toucher au <script> de MapLibre.
// Hors-ligne : sw.js garde ces deux URL dans son pré-cache (choix A, D52) ; elles doivent rester identiques (vérifié par tests/e4_6_maploader.mjs).
export const MAPLIBRE_VERSION = '4.7.1';
export const MAPLIBRE_CSS_URL = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;
export const MAPLIBRE_JS_URL = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;
// Copies locales (dossier vendor/, voir fetch_vendor.sh) essayées d'abord ; les URL internet ci-dessus servent de repli.
export const MAPLIBRE_LOCAL_CSS = 'vendor/maplibre-gl.css';
export const MAPLIBRE_LOCAL_JS = 'vendor/maplibre-gl.js';

let pending = null;

// Résout avec window.maplibregl ; rejette si le script ne se charge pas (hors-ligne sans cache). Un échec peut être retenté.
function loadCss(urls, id) {
  return new Promise(resolve => {
    const [url, ...rest] = urls;
    if (!url) return resolve();
    const link = document.createElement('link');
    link.id = id; link.rel = 'stylesheet'; link.href = url;
    link.onload = resolve;
    link.onerror = () => { link.remove(); loadCss(rest, id).then(resolve); };   // un échec seul ne bloque pas
    document.head.appendChild(link);
  });
}
function loadScript(urls, id) {
  return new Promise((resolve, reject) => {
    const [url, ...rest] = urls;
    if (!url) return reject(new Error('MapLibre indisponible'));
    const script = document.createElement('script');
    script.id = id; script.async = true; script.src = url;
    const next = () => { script.remove(); loadScript(rest, id).then(resolve, reject); };
    script.onload = () => (window.maplibregl ? resolve(window.maplibregl) : next());
    script.onerror = next;
    document.head.appendChild(script);
  });
}

// Résout avec window.maplibregl ; rejette si aucune source ne répond (hors-ligne sans copie locale ni cache). Un échec peut être retenté.
export function loadMapLibre() {
  if (typeof window !== 'undefined' && window.maplibregl) return Promise.resolve(window.maplibregl);
  if (pending) return pending;
  // La feuille de style doit être prête avant la carte (sinon mise en page cassée).
  const cssReady = document.getElementById('maplibre-css') ? Promise.resolve() : loadCss([MAPLIBRE_LOCAL_CSS, MAPLIBRE_CSS_URL], 'maplibre-css');
  pending = loadScript([MAPLIBRE_LOCAL_JS, MAPLIBRE_JS_URL], 'maplibre-js').then(m => cssReady.then(() => m));
  pending.catch(() => { pending = null; });
  return pending;
}
