// D194 — Section « Mes sports » des Options : liste, ajout, retrait. La logique est dans features/plan-edit.js.
import { el, showToast } from '../ui/helpers.js';
import { askConfirm, pickOption } from '../ui/sheet.js';
import { formatDate } from '../core/dates.js';
import { getSportCatalog, mySports, setSport } from '../features/plan-edit.js';
import { recomputeCaracs } from '../features/caracs.js';

export async function renderMySports(holder) {
  const catalog = await getSportCatalog(), list = await mySports();
  const label = (id) => catalog.get(id)?.label?.fr || id;
  const apply = async (id, on) => {
    const r = await setSport(id, on);
    if (!r.ok) return;
    await recomputeCaracs().catch(() => {});
    showToast({ type: 'xp', icon: 'check', title: `${label(id)} ${on ? 'ajouté' : 'retiré'}`, text: r.now ? 'Dès cette semaine.' : `Le plan change le ${formatDate(r.from)}.` }, 3500);
    await renderMySports(holder);
  };
  const rows = list.map((id) => el('div', { class: 'flex between', 'data-sport-row': id, style: 'align-items:center; padding:6px 0;' }, [
    el('span', {}, label(id)),
    el('button', { type: 'button', class: 'btn ghost sm danger', 'data-sport-remove': id, 'aria-label': `Retirer ${label(id)}`, disabled: list.length <= 1 ? 'disabled' : undefined, onclick: async () => {
      if (await askConfirm({ title: `Retirer ${label(id)} ?`, text: 'Ce sport disparaît de Sport et de Stats. Tes séances sont gardées et reviennent si tu le rajoutes.', confirmLabel: 'Retirer', danger: true })) await apply(id, false);
    } }, 'Retirer')
  ]));
  const full = catalog.maxSports != null && list.length >= catalog.maxSports;
  const add = el('button', { type: 'button', class: 'btn ghost full mt-3', 'data-sport-add': '1', onclick: async () => {
    const id = await pickOption({ title: 'Ajouter un sport', options: [...catalog.sports.keys()].filter((i) => !list.includes(i)).map((i) => ({ value: i, label: label(i) })) });
    if (id) await apply(id, true);
  } }, '+ Ajouter un sport');
  holder.replaceChildren(...rows, full ? el('div', { class: 'cs-hint' }, `Maximum ${catalog.maxSports} sports.`) : add);
}
