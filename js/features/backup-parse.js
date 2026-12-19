// Lecture d'un fichier de sauvegarde (pur : aucune écriture, aucune dépendance). Testable seul.
// Renvoie { ok: true, data } ou { ok: false, message }. L'import n'efface RIEN tant que ce contrôle n'a pas réussi.
export const BACKUP_STORES = { profile: 'id', quests: 'id', completions: 'id', activities: 'id', workLog: 'date', exams: 'id', schedule: 'id', records: 'id', meta: 'key', planOverrides: 'id', planTodo: 'id', caracHistory: 'week' };

export function parseBackup(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) return { ok: false, message: 'Le fichier est vide ou illisible. Choisis un fichier dailyup-backup-….json.' };
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, message: 'Ce fichier n’est pas une sauvegarde DailyUp (JSON illisible).' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, message: 'Ce fichier n’est pas une sauvegarde DailyUp.' };
  const known = Object.keys(BACKUP_STORES).filter((s) => Array.isArray(data[s]));
  if (!known.length) {
    if (Array.isArray(data.apps)) return { ok: false, message: 'Ce fichier est la mémoire des apps du mode Focus, pas une sauvegarde. Choisis le fichier dailyup-backup-….json.' };
    return { ok: false, message: 'Ce fichier n’est pas une sauvegarde DailyUp (aucune donnée reconnue).' };
  }
  for (const s of known) {   // une ligne sans clé ferait échouer l'écriture en plein milieu, après l'effacement : on refuse avant
    const k = BACKUP_STORES[s];
    const bad = data[s].findIndex((it) => !it || typeof it !== 'object' || it[k] === undefined || it[k] === null);
    if (bad >= 0) return { ok: false, message: `Sauvegarde abîmée : « ${s} » contient une ligne sans « ${k} » (n° ${bad + 1}). Rien n’a été modifié.` };
  }
  return { ok: true, data };
}

// Lecture du fichier choisi : file.text() échoue sur certains WebView Android (fichier fourni par le sélecteur) → repli FileReader.
export async function readFileText(file) {
  try { if (typeof file.text === 'function') return await file.text(); } catch { /* repli */ }
  return await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error || new Error('Lecture impossible'));
    r.readAsText(file);
  });
}
