package app.dailyup.focus

import androidx.core.content.FileProvider

// FileProvider propre au plugin : l'app Capacitor déclare déjà « androidx.core.content.FileProvider » (autre autorité, autres chemins) ;
// un composant du même nom ne peut pas être fusionné deux fois. Cette sous-classe a un nom distinct, donc aucun conflit.
class DailyUpShareProvider : FileProvider()
