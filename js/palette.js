// Palettes de couleurs (script classique, chargé dans <head> : appliqué avant l'affichage, sans flash).
// Une palette = une couleur d'accent ; toutes les teintes chaudes d'origine (cuivre) sont décalées vers elle
// (teinte, saturation, clarté) : le CSS les lit via var(--k-xxxxxx, repli) et les icônes via DUPalette.tint().
// Le fond reste sombre (ou clair) : seules les couleurs principales changent.
(function () {
  var LIST = [
    { id: 'cuivre',    label: 'Cuivre',      accent: '#C8814A', sec: { maths: '#E39A3B', physique: '#D2694B', si: '#D4735F', langues: '#D9728F', lettres: '#D68F86', sport: '#E0794A', nuit: '#E8D3A0', or: '#F0B93B' } },
    { id: 'ocean',     label: 'Océan',       accent: '#5B9BD5', sec: { maths: '#4FB3E8', physique: '#6C7FE0', si: '#3FB8B0', langues: '#E59AA8', lettres: '#A79BE6', sport: '#F2A65A', nuit: '#C9D8EA', or: '#F2CF6B' } },
    { id: 'foret',     label: 'Forêt',       accent: '#5FA77A', sec: { maths: '#A6C85A', physique: '#4FA3A0', si: '#D9A55B', langues: '#E08A6E', lettres: '#C7B27A', sport: '#7FC48F', nuit: '#D8E3C9', or: '#E9C46A' } },
    { id: 'amethyste', label: 'Améthyste',   accent: '#9B7BE0', sec: { maths: '#C77DDB', physique: '#6F8EF0', si: '#5BC0C8', langues: '#E58FB4', lettres: '#B9A7F0', sport: '#F0A26B', nuit: '#D9D0F2', or: '#F2CF6B' } },
    { id: 'rose',      label: 'Rose poudré', accent: '#D9728F', sec: { maths: '#E8956B', physique: '#B07AD9', si: '#6FB5C9', langues: '#F2A7B8', lettres: '#C98BA0', sport: '#F08A5D', nuit: '#F1DCD6', or: '#EFC27A' } },
    { id: 'lagon',     label: 'Lagon',       accent: '#3FB8B0', sec: { maths: '#4FA8E0', physique: '#7DD3A8', si: '#F0B05A', langues: '#EF8A7A', lettres: '#9FC7E8', sport: '#6FC27D', nuit: '#CFE9E6', or: '#F4D06F' } }
  ];
  var REF = '#C8814A';
  // Teintes d'origine du CSS à décaler (générées depuis style.css).
  var KEYS = '14100a 2a1a0f 2a2118 2b1f0a 3a2414 3c2814 5a3a22 8a5530 8e5128 9c6335 9c7424 a55f2b b0705a b3682f b5703b c8814a c8975a d08a4e d8c797 d9a06c ddd3c2 e3b089 e6c36a e8a13a e8a86e e8b25e e9e1d3 ebc29c ebcdb0 ede6d8 efe8da f1dec8 f3eee4 fbf8f2 ffe999 fffbf5 fffdf9'.split(' ');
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
    if (p.id === 'cuivre') { T = null; return; }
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
  // Couleur de rôle (matières, sport, nuit, or) propre à la palette ; null pour le Cuivre d'origine (couleurs historiques inchangées).
  // En thème clair, les teintes trop pâles sont assombries pour rester lisibles (contraste ≥ 3:1 sur le fond).
  function lum(rgb) { var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); }
  function role(name) {
    var hex = cur.sec && cur.id !== 'cuivre' ? cur.sec[name] : null;
    if (!hex) return null;
    if (document.documentElement.dataset.theme === 'light') {
      var h = toHsl(hex), l = h[2], rgb = hexRgb(hex);
      while (lum(rgb) > 0.25 && l > 0.2) { l -= 0.02; rgb = toRgb(h[0], h[1], l); }
      return '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]);
    }
    return hex;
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
  }
  // Icônes-images : PNG pré-générés par palette dans icons/app/, suffixe -<palette> (script generer_icones_palettes.py).
  function icon(name) { return 'icons/app/' + name + (cur.id === 'cuivre' ? '.png?v=8' : '-' + cur.id + '.png'); }
  // Splash, favicon, apple-touch-icon et manifeste (icône d'écran d'accueil Android) pointent vers la palette.
  // iOS fige l'icône d'écran d'accueil à l'installation : il faut réinstaller l'app pour la changer.
  function applyIcons() {
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf('dailyup-logo-') === 0) localStorage.removeItem(k); } } catch (e) {}   // anciens logos canvas
    var q = function (s) { return document.querySelector(s); };
    var splash = q('.splash-logo'), fav = q('link[rel="icon"]'), touch = q('link[rel="apple-touch-icon"]'), man = q('link[rel="manifest"]');
    if (splash) splash.src = icon('logo');
    if (fav) fav.href = icon('orion-favicon');
    if (touch) touch.href = icon('orion-192');
    if (cur.id !== 'cuivre') [].forEach.call(document.querySelectorAll('.tab-icon'), function (t) {   // onglets : PNG de la palette
      t.style.setProperty('--tm', (t.style.getPropertyValue('--tm') || '').replace(/icons\/ui\/(tab-[a-z]+)\.png(\?v=\d+)?/, 'icons/ui/$1-' + cur.id + '.png'));
    });
    if (cur.id === 'cuivre' || !man || !window.fetch || !window.Blob) return;
    // Manifeste dynamique : copie de manifest.json avec les icônes de la palette ; URLs absolues (un blob n'a pas de dossier).
    var base = man.href;
    fetch(base).then(function (r) { return r.json(); }).then(function (m) {
      var abs = function (u) { return new URL(u, base).href; };
      m.id = abs(m.id || './'); m.start_url = abs(m.start_url || './'); m.scope = abs(m.scope || './');
      m.icons = (m.icons || []).map(function (ic) {
        var c = {}; for (var k in ic) c[k] = ic[k];
        c.src = abs(icon(ic.src.split('/').pop().split('?')[0].replace('.png', '')));
        return c;
      });
      man.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
    }).catch(function () {});
  }
  window.DUPalette = { list: LIST, apply: apply, tint: tint, role: role, icon: icon, current: function () { return cur.id; } };
  var saved = 'cuivre'; try { saved = localStorage.getItem('dailyup-palette') || 'cuivre'; } catch (e) {}
  apply(saved);
  document.addEventListener('DOMContentLoaded', applyIcons);
})();
