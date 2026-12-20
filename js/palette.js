// Palettes de couleurs (script classique, chargé dans <head> : appliqué avant l'affichage, sans flash).
// Une palette = une couleur d'accent ; toutes les teintes chaudes d'origine (cuivre) sont décalées vers elle
// (teinte, saturation, clarté) : le CSS les lit via var(--k-xxxxxx, repli) et les icônes via DUPalette.tint().
// Le fond reste sombre (ou clair) : seules les couleurs principales changent.
(function () {
  var LIST = [
    { id: 'cuivre', label: 'Cuivre', accent: '#C8906A', spread: 1.1 },
    { id: 'ocean', label: 'Océan', accent: '#72A1CB', spread: 1.2 },
    { id: 'foret', label: 'Forêt', accent: '#6AAF88', spread: 1.3 },
    { id: 'amethyste', label: 'Améthyste', accent: '#A68CD4', spread: 1.25 },
    { id: 'rose', label: 'Rose poudré', accent: '#D3889C', spread: 1.2 },
    { id: 'lagon', label: 'Lagon', accent: '#54B6B1', spread: 1.3 }
  ];
  var REF = '#C8814A';   // couleur d'origine (sources des icônes et du CSS) ; toutes les palettes, Cuivre compris, en sont décalées
  // Teintes d'origine du CSS à décaler (générées depuis style.css).
  var KEYS = '14100a 2a1a0f 2a2118 2b1f0a 3a2414 3c2814 5a3a22 8a5530 8e5128 9c6335 9c7424 a55f2b b0705a b3682f b5703b c8814a c8975a d08a4e d8c797 d9a06c ddd3c2 e3b089 e6c36a e8a13a e8a86e e8b25e e9e1d3 ebc29c ebcdb0 ede6d8 efe8da f1dec8 f3eee4 fbf8f2 ffe999 fffbf5 fffdf9 c2b6a0'.split(' ');
  var T = null, cur = LIST[0];
  var clamp = function (x) { return Math.max(0, Math.min(1, x)); };
  function toHsl(hex) {
    var r = parseInt(hex.substr(1, 2), 16) / 255, g = parseInt(hex.substr(3, 2), 16) / 255, b = parseInt(hex.substr(5, 2), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function toRgb(h, s, l) {
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  var hex2 = function (v) { return (v < 16 ? '0' : '') + v.toString(16); };
  function setParams(p) {
    var a = toHsl(p.accent), r = toHsl(REF);
    T = { dh: a[0] - r[0], rs: a[1] / r[1], dl: a[2] - r[2] };
  }
  // Décale une couleur (#rrggbb) vers la palette courante ; les gris neutres ne bougent pas.
  function tint(hex) { var c = tintRgb(hexRgb(hex)); return '#' + hex2(c[0]) + hex2(c[1]) + hex2(c[2]); }
  function hexRgb(hex) { return [parseInt(hex.substr(1, 2), 16), parseInt(hex.substr(3, 2), 16), parseInt(hex.substr(5, 2), 16)]; }
  function tintRgb(rgb) {
    if (!T) return rgb;
    var c = toHsl('#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]));
    if (c[1] < 0.12) return rgb;
    var f = 4 * c[2] * (1 - c[2]);   // décalage de clarté atténué près du blanc et du noir : les fonds (clair ou sombre) gardent leur clarté
    return toRgb((c[0] + T.dh + 360) % 360, clamp(c[1] * T.rs), clamp(c[2] + T.dl * f * f));
  }
  // Couleur de rôle (matières, sport, nuit, or) calculée autour de l'accent de la palette : teintes voisines (± 50°), saturation douce,
  // pour que toute l'app reste dans la même famille (avec un peu de diversité, voir spread). Sport = accent. En thème clair, les teintes trop pâles sont assombries (contraste ≥ 3:1).
  var ROLES = { maths: [0, 1, 0.70], physique: [-34, 0.95, 0.62], si: [34, 0.95, 0.77], langues: [-60, 0.9, 0.68], lettres: [56, 0.9, 0.74], nuit: [-8, 0.35, 0.84], or: [32, 0.95, 0.72], ds: [-8, 1.3, 0.58] };
  function lum(rgb) { var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); }
  function role(name) {
    var a = toHsl(cur.accent), r = ROLES[name] || [0, 1, a[2]];
    // Diversité : l'écart de teinte est élargi d'un facteur propre à chaque palette (spread) et la saturation ne descend pas sous 0,42
    // (Forêt et Lagon, plus ternes, rendaient des matières trop proches de l'accent). Les teintes restent voisines de l'accent.
    var sp = cur.spread || 1, h = (a[0] + r[0] * sp + 360) % 360, sat = clamp(Math.max(a[1], 0.42) * r[1]), l = name === 'sport' ? a[2] : r[2];
    var rgb = toRgb(h, sat, l);
    if (document.documentElement.dataset.theme === 'light') while (lum(rgb) > 0.17 && l > 0.15) { l -= 0.02; rgb = toRgb(h, sat, l); }
    return '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]);
  }
  // Thème clair : assombrit une couleur trop pâle pour rester lisible sur fond clair (contraste ≥ 4,5:1) ; sans effet en sombre.
  function fit(hex) {
    if (document.documentElement.dataset.theme !== 'light' || !hex || hex[0] !== '#' || hex.length !== 7) return hex;
    var c = toHsl(hex), l = c[2], rgb = hexRgb(hex);
    while (lum(rgb) > 0.17 && l > 0.15) { l -= 0.02; rgb = toRgb(c[0], c[1], l); }
    return '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]);
  }
  function apply(id) {
    cur = LIST.filter(function (p) { return p.id === id; })[0] || LIST[0];
    setParams(cur);
    try { localStorage.setItem('dailyup-palette', cur.id); } catch (e) {}
    var st = document.getElementById('du-palette');
    if (!st) { st = document.createElement('style'); st.id = 'du-palette'; document.head.appendChild(st); }
    st.textContent = T ? ':root{' + KEYS.map(function (k) {
      var c = tintRgb(hexRgb('#' + k));
      return '--k-' + k + ':#' + hex2(c[0]) + hex2(c[1]) + hex2(c[2]) + ';--k-' + k + '-rgb:' + c.join(',');
    }).join(';') + '}' : '';
    var tc = document.querySelector('meta[name="theme-color"]');   // barre d'état : même fond que l'app (clair) pour la palette
    if (tc && document.documentElement.dataset.theme === 'light') tc.setAttribute('content', tint('#FFFDF9'));
  }
  // Icônes-images : PNG pré-générés par palette dans icons/app/, suffixe -<palette> (script generer_icones_palettes.py).
  function icon(name) { return 'icons/app/' + name + ('-' + cur.id + '.png'); }
  // Splash, favicon, apple-touch-icon et manifeste (icône d'écran d'accueil Android) pointent vers la palette.
  // iOS fige l'icône d'écran d'accueil à l'installation : il faut réinstaller l'app pour la changer.
  function applyIcons() {
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf('dailyup-logo-') === 0) localStorage.removeItem(k); } } catch (e) {}   // anciens logos canvas
    var q = function (s) { return document.querySelector(s); };
    var splash = q('.splash-logo'), fav = q('link[rel="icon"]'), touch = q('link[rel="apple-touch-icon"]'), man = q('link[rel="manifest"]');
    // Secours : si l'image de la palette est introuvable (fichier -<palette>.png absent du déploiement, cache ancien…),
    // on garde l'image d'origine (sans suffixe) au lieu d'un cadre vide.
    var withFallback = function (apply, name) {
      var im = new Image();
      im.onerror = function () { apply('icons/app/' + name + '.png?v=8'); };
      im.src = icon(name);
      apply(icon(name));
    };
    if (splash) withFallback(function (u) { splash.src = u; }, 'logo');
    if (fav) withFallback(function (u) { fav.href = u; }, 'orion-favicon');
    if (touch) withFallback(function (u) { touch.href = u; }, 'orion-192');
    [].forEach.call(document.querySelectorAll('.tab-icon'), function (t) {   // onglets : PNG de la palette, sinon PNG d'origine
      var raw = t.style.getPropertyValue('--tm') || '', re = /icons\/ui\/(tab-[a-z]+)\.png(\?v=\d+)?/;
      if (!re.test(raw)) return;
      var m = raw.match(re), url = 'icons/ui/' + m[1] + '-' + cur.id + '.png';
      var im = new Image();
      im.onerror = function () { t.style.setProperty('--tm', raw); };
      im.src = url;
      t.style.setProperty('--tm', raw.replace(re, url));
    });
    if (!man || !window.fetch || !window.Blob) return;
    // Manifeste dynamique : copie de manifest.json avec les icônes de la palette ; URLs absolues (un blob n'a pas de dossier).
    var base = man.href;
    var probe = fetch(icon('orion-192'), { method: 'HEAD' }).then(function (r) { return r.ok; }).catch(function () { return false; });
    Promise.all([fetch(base).then(function (r) { return r.json(); }), probe]).then(function (res) {
      var m = res[0], pal = res[1];
      var abs = function (u) { return new URL(u, base).href; };
      m.id = abs(m.id || './'); m.start_url = abs(m.start_url || './'); m.scope = abs(m.scope || './');
      m.icons = (m.icons || []).map(function (ic) {
        var c = {}; for (var k in ic) c[k] = ic[k];
        c.src = pal ? abs(icon(ic.src.split('/').pop().split('?')[0].replace('.png', ''))) : abs(ic.src);
        return c;
      });
      man.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
    }).catch(function () {});
  }
  window.DUPalette = { list: LIST, apply: apply, tint: tint, fit: fit, role: role, icon: icon, current: function () { return cur.id; } };
  var saved = 'cuivre'; try { saved = localStorage.getItem('dailyup-palette') || 'cuivre'; } catch (e) {}
  apply(saved);
  document.addEventListener('DOMContentLoaded', applyIcons);
})();
