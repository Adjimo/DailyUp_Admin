// Dans l'app native, le plugin est appelé via window.Capacitor.registerPlugin('DailyUpFocus') (features/focus.js) : ce fichier ne sert que si un bundler est ajouté un jour.
import { registerPlugin } from '@capacitor/core';
export const DailyUpFocus = registerPlugin('DailyUpFocus');
