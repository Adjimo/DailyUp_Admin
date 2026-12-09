// L2 : saisies dans le style de l'app (panneau du bas) à la place des fenêtres et menus natifs du téléphone.
// pickOption (choix dans une liste), pickGrid (choix dans une grille d'icônes, L8.3), askText (saisie d'un texte), askConfirm (confirmation), enhanceSelect(s) (habille un <select> existant).
// Aucune donnée n'est touchée ici : ces fonctions ne font que poser la question et rendre la réponse.
import { el } from './helpers.js';

let openCount = 0;

// Panneau du bas générique. build(close) renvoie le contenu ; close(valeur) ferme et rend la valeur à la promesse.
function openSheet(title, build, cancelValue, variant = '') {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') { resolve(cancelValue); return; }
    const prevFocus = document.activeElement;
    let done = false;
    const close = (v) => {
      if (done) return; done = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.classList.add('ap-out');
      const end = () => { overlay.remove(); openCount--; try { prevFocus?.focus?.({ preventScroll: true }); } catch { /* focus perdu : sans conséquence */ } resolve(v); };
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) end(); else setTimeout(end, 160);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(cancelValue); } };
    const closeBtn = el('button', { type: 'button', class: 'ap-sheet-x', 'aria-label': 'Fermer', onclick: () => close(cancelValue) }, '×');
    const panel = el('div', { class: 'ap-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      el('div', { class: 'ap-sheet-grip', 'aria-hidden': 'true' }),
      el('div', { class: 'ap-sheet-head' }, [el('div', { class: 'ap-sheet-title' }, title), closeBtn]),
      build(close)
    ]);
    const overlay = el('div', { class: 'ap-sheet-overlay' + (variant ? ' ' + variant : ''), onclick: (e) => { if (e.target === overlay) close(cancelValue); } }, [panel]);
    document.body.appendChild(overlay);
    openCount++;
    document.addEventListener('keydown', onKey, true);
    const first = panel.querySelector('[data-ap-focus]') || panel.querySelector('button.ap-opt, button.btn');
    setTimeout(() => { try { first?.focus?.({ preventScroll: true }); } catch { /* sans conséquence */ } }, 30);
  });
}

// Choix dans une liste. options : [{ value, label, hint? }] ; rend la valeur choisie, ou null si on referme sans choisir.
export function pickOption({ title, options, value }) {
  return openSheet(title || 'Choisir', (close) => el('div', { class: 'ap-sheet-body ap-list', role: 'listbox' }, options.map(o =>
    el('button', { type: 'button', class: 'ap-opt' + (String(o.value) === String(value) ? ' on' : ''), role: 'option', 'aria-selected': String(o.value) === String(value) ? 'true' : 'false', 'data-ap-value': String(o.value), onclick: () => close(o.value) }, [
      el('span', { class: 'ap-opt-main' }, [el('span', { class: 'ap-opt-label' }, o.label), o.hint ? el('span', { class: 'ap-opt-hint' }, o.hint) : null]),
      el('span', { class: 'ap-opt-check', 'aria-hidden': 'true' }, String(o.value) === String(value) ? '✓' : '')
    ]))), null);
}

// L8.3 : choix dans une GRILLE (bibliothèque d'icônes). options : [{ value, label, html? }] ; `html` = pictogramme SVG de l'app (iconHtml : jamais une saisie de la personne).
// Rend la valeur choisie, ou null si on referme sans choisir.
export function pickGrid({ title, options, value, columns = 4 }) {
  const n = Math.min(6, Math.max(2, columns | 0));
  return openSheet(title || 'Choisir', (close) => el('div', { class: 'ap-sheet-body ap-grid', role: 'listbox', style: `--cols:${n}` }, options.map(o => {
    const on = String(o.value) === String(value);
    return el('button', { type: 'button', class: 'ap-cell' + (on ? ' on' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false', 'aria-label': o.label, 'data-ap-value': String(o.value), onclick: () => close(o.value) }, [
      el('span', { class: 'ap-cell-ico', html: o.html || '' }), el('span', { class: 'ap-cell-label' }, o.label)
    ]);
  })), null);
}

// L8.4 : panneau du bas à contenu libre (curseur de part d'une matière). `build(close)` rend le corps ; rend la valeur passée à close(), ou null si on referme.
export function openPanel(title, build) { return openSheet(title || 'Réglage', build, null); }

// Saisie d'un texte. Rend le texte (sans espaces autour) ou null si on annule ou si c'est vide.
export function askText({ title, value = '', placeholder = '', maxLength = 40, confirmLabel = 'Enregistrer' }) {
  return openSheet(title || 'Saisie', (close) => {
    const input = el('input', { type: 'text', class: 'input ap-input', value, placeholder, maxlength: String(maxLength), autocomplete: 'off', enterkeyhint: 'done', 'aria-label': title || 'Saisie', 'data-ap-focus': '1' });
    const ok = () => { const v = String(input.value || '').trim(); if (!v) { input.classList.add('is-shake'); setTimeout(() => input.classList.remove('is-shake'), 450); return false; } close(v); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    setTimeout(() => { try { input.focus({ preventScroll: true }); input.select?.(); } catch { /* sans conséquence */ } }, 60);
    return el('div', { class: 'ap-sheet-body' }, [input, el('div', { class: 'ap-actions' }, [
      el('button', { type: 'button', class: 'btn ghost', onclick: () => close(null) }, 'Annuler'),
      el('button', { type: 'button', class: 'btn primary', onclick: ok }, confirmLabel)
    ])]);
  }, null, 'ap-top');
}

// Confirmation. Rend true seulement si on confirme.
export function askConfirm({ title, text = '', confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false }) {
  return openSheet(title || 'Confirmer', (close) => el('div', { class: 'ap-sheet-body' }, [
    text ? el('p', { class: 'ap-text' }, text) : null,
    el('div', { class: 'ap-actions' }, [
      el('button', { type: 'button', class: 'btn ghost', onclick: () => close(false) }, cancelLabel),
      el('button', { type: 'button', class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => close(true) }, confirmLabel)
    ])
  ]), false);
}

// Habille un <select> existant : le vrai <select> reste dans la page (valeur, événement « change », formulaires et tests inchangés), invisible ;
// un bouton dans le style de l'app affiche le choix courant et ouvre le panneau. Sans DOM complet (tests à DOM minimal) : ne fait rien.
export function enhanceSelect(sel, opts = {}) {
  if (sel && sel.__apSel) return sel.__apWrap || sel;
  if (!sel || typeof sel.addEventListener !== 'function' || typeof sel.querySelectorAll !== 'function' || typeof document === 'undefined' || typeof document.createElement !== 'function') return sel;
  const label = () => { const o = [...sel.querySelectorAll('option')].find(x => x.value === sel.value) || sel.querySelector('option'); return o ? o.textContent : ''; };
  const text = el('span', { class: 'ap-select-text' }, label());
  const btn = el('button', { type: 'button', class: 'ap-select', 'aria-haspopup': 'dialog', 'aria-label': (sel.getAttribute('aria-label') || opts.title || 'Choisir') + ' : ' + label() }, [text, el('span', { class: 'ap-select-chev', 'aria-hidden': 'true' }, '▾')]);
  const wrap = el('span', { class: 'ap-sel' }, [btn]);
  const sync = () => { text.textContent = label(); btn.setAttribute('aria-label', (sel.getAttribute('aria-label') || opts.title || 'Choisir') + ' : ' + label()); btn.classList.toggle('is-empty', !sel.value); };
  btn.addEventListener('click', async () => {
    if (btn.classList.contains('is-open')) return;
    btn.classList.add('is-open');
    const options = [...sel.querySelectorAll('option')].filter(o => !(opts.skipEmpty && o.value === '')).map(o => ({ value: o.value, label: o.textContent }));
    const v = await pickOption({ title: opts.title || sel.getAttribute('aria-label') || 'Choisir', options, value: sel.value });
    btn.classList.remove('is-open');
    if (v === null || v === undefined || v === sel.value) return;
    sel.value = v;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
  });
  sel.addEventListener('change', sync);
  if (typeof MutationObserver === 'function') new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true });
  sel.classList.add('ap-native'); sel.setAttribute('tabindex', '-1'); sel.setAttribute('aria-hidden', 'true');
  sel.__apSel = true; sel.__apWrap = wrap;
  if (sel.parentNode) sel.parentNode.replaceChild(wrap, sel);
  wrap.appendChild(sel);
  sync();
  return wrap;
}

// Habille tous les <select> d'un conteneur (gabarits HTML dessinés d'un coup).
export function enhanceSelects(root, opts = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('select').forEach(s => { if (!s.__apSel) enhanceSelect(s, opts); });
}

// Habillage automatique : tout <select> qui entre dans la page prend le style de l'app (les écrans à gabarit HTML n'ont rien à appeler).
// Le titre du panneau vient de l'étiquette du champ (aria-label, sinon le texte qui précède). À appeler une fois au démarrage.
function titleOf(sel) {
  const a = sel.getAttribute('aria-label'); if (a) return a;
  const prev = sel.previousElementSibling; const t = prev && prev.tagName !== 'SELECT' ? String(prev.textContent || '').trim() : '';
  return t && t.length <= 40 ? t : 'Choisir';
}
export function autoEnhanceSelects(root = document.body) {
  if (typeof MutationObserver !== 'function' || !root) return;
  const run = (n) => { if (n.nodeType !== 1) return; if (n.tagName === 'SELECT') { if (!n.__apSel && n.isConnected) enhanceSelect(n, { title: titleOf(n), skipEmpty: n.classList.contains('pl-add') }); } else n.querySelectorAll?.('select').forEach(run); };
  new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach(run); }).observe(root, { childList: true, subtree: true });
  root.querySelectorAll('select').forEach(run);
}
