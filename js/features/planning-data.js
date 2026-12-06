// Version PUBLIQUE (E5.4) : aucune donnée personnelle (ni enseignants, ni groupes, ni prénoms, ni dates de planning).
// Même interface que variants/admin/js/features/planning-data.js : `legacyTimetable()` renvoie un emploi du temps VIDE ;
// il sert de valeur par défaut (core/timetable.js) et de contenu migré (features/migrate-v4.js). L'utilisateur saisit ses propres créneaux.
export function legacyTimetable() {
  return { version: 1, courses: [], weekStarts: [], ds: null, colleSlots: {}, programs: {} };
}
