// Reportés (a) et (b) : informer la personne après la migration v4.
//  (a) migration abandonnée (State.migration.status === 'abandoned') : rien n'a été modifié, on propose d'exporter les données ;
//  (b) migration réussie : on propose de télécharger la copie `pre-v4-…` conservée, tant que la personne n'a pas masqué le message.
// Afficher le message n'écrit RIEN ; la seule écriture est « Masquer » (meta.migrationNoticeSeen), déclenchée par un clic.
import { dbGet, dbPut } from '../core/db.js';
import { State } from '../core/state.js';

export const NOTICE_SEEN_KEY = 'migrationNoticeSeen';
const PRE_PREFIX = 'pre-v4-';

// Pur. Entrée : { status, migrationMeta (meta.migration), seen }. Sortie : null ou { kind, title, text, action, actionLabel, backupKey? }.
export function migrationNotice({ status, migrationMeta, seen } = {}) {
  if (status === 'abandoned') {
    return {
      kind: 'abandoned', title: 'Migration impossible',
      text: 'Tes données n’ont pas été modifiées et l’app continue comme avant. Exporte-les maintenant et garde le fichier : il permettra de corriger.',
      action: 'export', actionLabel: 'Exporter mes données',
    };
  }
  const key = migrationMeta?.backupKey;
  if (!seen && migrationMeta?.hadData !== false && typeof key === 'string' && key.startsWith(PRE_PREFIX)) {
    return {
      kind: 'migrated', title: 'Copie d’avant la mise à jour',
      text: 'Une copie de tes données d’avant la mise à jour est conservée sur cet appareil. Télécharge-la pour la garder en lieu sûr.',
      action: 'download', actionLabel: 'Télécharger la copie', backupKey: key,
    };
  }
  return null;
}

// Lecture seule.
export async function loadMigrationNotice(migration = State.migration) {
  const status = migration?.status;
  if (status === 'abandoned') return migrationNotice({ status });
  const migrationMeta = (await dbGet('meta', 'migration'))?.value;
  const seen = !!(await dbGet('meta', NOTICE_SEEN_KEY))?.value;
  return migrationNotice({ status, migrationMeta, seen });
}

// Une seule écriture, sur clic.
export async function dismissMigrationNotice() {
  await dbPut('meta', { key: NOTICE_SEEN_KEY, value: true });
}
