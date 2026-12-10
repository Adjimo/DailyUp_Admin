// D194 : un curseur ne bouge que si le doigt part de SON bouton (toucher la barre ne téléporte plus la valeur).
// Le curseur natif ne reçoit plus le toucher (style.css : pointer-events none) ; le glissement est fait ici. Clavier et lecteur d'écran inchangés.
const THUMB = 20, REACH = 24;
const num = (v, d) => (v === '' || v == null ? d : Number(v));
function thumbX(i, r) {
  const min = num(i.min, 0), max = num(i.max, 100), f = max > min ? (Number(i.value) - min) / (max - min) : 0;
  return r.left + THUMB / 2 + f * (r.width - THUMB);
}
export function grabbedRange(doc, x, y) {
  const hit = doc.elementFromPoint(x, y);
  if (!hit) return null;
  for (const i of hit.querySelectorAll('input[type=range]:not(:disabled)')) {
    const r = i.getBoundingClientRect(), tx = thumbX(i, r);
    if (r.width && Math.abs(x - tx) <= REACH && y >= r.top - 8 && y <= r.bottom + 8) return { input: i, offset: x - tx, start: i.value };
  }
  return null;
}
export function initRangeGuard(doc = document) {
  let drag = null;
  const begin = (e, p) => {
    drag = grabbedRange(doc, p.clientX, p.clientY);
    if (drag) { e.preventDefault(); e.stopPropagation(); }   // ni défilement ni balayage d'onglet pendant la prise
  };
  const move = (e, p) => {
    if (!drag) return;
    e.preventDefault();
    const i = drag.input, r = i.getBoundingClientRect(), min = num(i.min, 0), max = num(i.max, 100);
    const f = Math.min(1, Math.max(0, (p.clientX - drag.offset - r.left - THUMB / 2) / (r.width - THUMB)));
    const before = i.value;
    i.value = String(min + f * (max - min));
    if (i.value !== before) i.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const end = () => {
    if (drag && drag.input.value !== drag.start) drag.input.dispatchEvent(new Event('change', { bubbles: true }));
    drag = null;
  };
  const opts = { capture: true, passive: false };
  doc.addEventListener('touchstart', (e) => { if (e.touches.length === 1) begin(e, e.touches[0]); }, opts);
  doc.addEventListener('touchmove', (e) => move(e, e.touches[0]), opts);
  doc.addEventListener('touchend', end, true);
  doc.addEventListener('touchcancel', end, true);
  doc.addEventListener('mousedown', (e) => { if (e.button === 0) begin(e, e); }, true);
  doc.addEventListener('mousemove', (e) => move(e, e), true);
  doc.addEventListener('mouseup', end, true);
}
