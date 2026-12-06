// Drapeaux de version (meta.flags). Écrits par la migration v4 : { xpEngine: false, legacyLabels: false }.
// Avant migration (ou migration abandonnée) : comportement v5.3 conservé pour le moteur (l'XP continue d'être suivie en silence).
import { dbGet } from './db.js';

const DEFAULTS = { xpEngine: true, legacyLabels: true };
export const V4_FLAGS = { xpEngine: false, legacyLabels: false };
let cache = null;
export async function loadFlags() { cache = { ...DEFAULTS, ...((await dbGet('meta', 'flags'))?.value || {}) }; return cache; }
export const flagsNow = () => cache || DEFAULTS;
export const xpEngineOn = () => flagsNow().xpEngine !== false;
