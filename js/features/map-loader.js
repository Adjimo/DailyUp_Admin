// E4.6 : MapLibre n'est plus chargé au démarrage de l'app mais à la demande,
// au premier affichage d'une carte (sortie avec points GPX, ou aperçu avant import).
// UNE seule fonction de chargement : loadMapLibre(). Aucun autre fichier ne doit toucher au <script> de MapLibre.
// Hors-ligne : sw.js garde ces deux URL dans son pré-cache (choix A, D52) ; elles doivent rester identiques (vérifié par tests/e4_6_maploader.mjs).
export const MAPLIBRE_VERSION = '4.7.1';
export const MAPLIBRE_CSS_URL = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;
export const MAPLIBRE_JS_URL = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;

let pending = null;

// Résout avec window.maplibregl ; rejette si le script ne se charge pas (hors-ligne sans cache). Un échec peut être retenté.
export function loadMapLibre() {
  if (typeof window !== 'undefined' && window.maplibregl) return Promise.resolve(window.maplibregl);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    // La feuille de style doit être prête avant la carte (sinon mise en page cassée) ; son échec seul ne bloque pas.
    let cssReady = Promise.resolve();
    if (!document.getElementById('maplibre-css')) {
      const link = document.createElement('link');
      link.id = 'maplibre-css';
      link.rel = 'stylesheet';
      link.href = MAPLIBRE_CSS_URL;
      cssReady = new Promise(r => { link.onload = r; link.onerror = r; });
      document.head.appendChild(link);
    }
    const script = document.createElement('script');
    script.id = 'maplibre-js';
    script.async = true;
    script.src = MAPLIBRE_JS_URL;
    const fail = () => { script.remove(); reject(new Error('MapLibre indisponible')); };
    script.onload = () => (window.maplibregl ? cssReady.then(() => resolve(window.maplibregl)) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  pending.catch(() => { pending = null; });
  return pending;
}
