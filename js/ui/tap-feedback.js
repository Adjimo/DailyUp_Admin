// E7 L1 (R8) : retour visuel à chaque appui sur un bouton, même quand l'écran ne change pas (enregistrement, coche déjà posée…).
// Petit cercle qui s'élargit à l'endroit touché, posé sur <body> : il survit au redessin de la page. Coupé si l'utilisateur réduit les animations.
export function initTapFeedback(doc = document) {
  if (!doc || doc.__tapFeedback) return;
  doc.__tapFeedback = true;
  const reduce = () => !!(doc.defaultView?.matchMedia && doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches);
  doc.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest || !t.closest('button, .btn, [role="button"], summary, .tab, .sub, .opt-row')) return;
    if (t.closest('button:disabled, .btn.disabled')) return;
    if (reduce()) return;
    const dot = doc.createElement('span');
    dot.className = 'tap-ripple';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.left = (e.clientX || 0) + 'px'; dot.style.top = (e.clientY || 0) + 'px';
    doc.body.appendChild(dot);
    setTimeout(() => dot.remove(), 480);
  }, true);
}
