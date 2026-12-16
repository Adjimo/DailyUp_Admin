# DailyUp natif — blocage des autres apps (FACULTATIF)

La PWA reste la version principale ; ce dossier ajoute une enveloppe Capacitor + un plugin « DailyUpFocus ».
Sans ce plugin, l'interrupteur « Bloquer les autres apps » est grisé : rien ne change pour la PWA.

STATUT : code écrit mais NON compilé, NON testé (pas de Xcode / Android Studio / réseau dans la session de rédaction). Attends-toi à corriger des erreurs de compilation.

## Mise en route
1. `cd phase_E/app/native && npm install && npx cap add ios && npx cap add android`
2. `npm run sync` (construit dist/user puis copie dans les projets natifs). Le service worker est inutile en natif mais inoffensif.
- Avant de compiler : le plugin est en Kotlin (ajouter `classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:<version>'` dans `android/build.gradle` si Gradle ne le trouve pas) et vise iOS 16 (`platform :ios, '16.0'` dans `ios/App/Podfile`, même cible dans Xcode).
3. iOS : ouvrir `ios/App` dans Xcode ; ajouter la capability « Family Controls » ; demander à Apple l'entitlement « Family Controls (Distribution) » (formulaire développeur, délai de plusieurs jours) ; en développement, la capability de dev suffit sur appareil réel (pas le simulateur). Ajouter `NSFamilyControlsUsageDescription` dans Info.plist.
4. Android : ouvrir `android` dans Android Studio ; le service d'accessibilité est déclaré dans le manifeste du plugin ; l'utilisateur l'active lui-même (Réglages > Accessibilité).

## Comportement
- Tout est désactivé par défaut ; permission demandée seulement quand l'utilisateur active « Bloquer les autres apps » ; refus = rien ne se passe.
- iOS : tout bloqué sauf les apps choisies via le sélecteur système (« Choisir les apps autorisées »). Téléphone / Messages / Réglages ne sont pas bloquables (Apple).
- Android : écran de friction (10 s, 3 passages de 5 min par session), exceptions toujours autorisées (téléphone, messages, cartes, urgences). Retour à DailyUp possible à tout moment ; l'arrêt du chrono lève le blocage.
- Pause d'urgence 5 min : bouton sous les matières dans Aujourd'hui (quests.js). Sur iOS, si l'app est fermée ou en arrière-plan, le blocage revient à la réouverture de DailyUp.

- Le blocage ne démarre QUE par le lancement d'un chrono (timer.js > startTimer > focusBegin) et s'arrête à l'arrêt du chrono ; au lancement de l'app, s'il n'y a aucun chrono en cours, tout blocage natif est levé (focus.js, initFocus).
- iOS : l'app DailyUp doit être cochée dans « Choisir les apps autorisées », sinon elle est bloquée aussi et on ne peut plus arrêter le chrono (à vérifier sur appareil ; à signaler dans l'UI).

## Points à vérifier avant publication
- Google Play : le service d'accessibilité exige le formulaire « Déclaration d'utilisation d'AccessibilityService » + vidéo de démonstration ; la description doit être honnête (aucune lecture de contenu, aucune donnée envoyée). Risque de refus réel : prévoir une distribution hors Play (APK) si besoin.
- App Store : texte de confidentialité (Screen Time reste sur l'appareil) ; l'entitlement peut être refusé.
- Mettre à jour la politique de confidentialité.
