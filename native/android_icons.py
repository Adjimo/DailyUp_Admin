# Lancé par apk.yml depuis native/, après « cap sync » : icône du lanceur selon le thème (activity-alias) et écran de démarrage DailyUp.
import glob, os, re, shutil

MAIN = 'android/app/src/main'
RES = MAIN + '/res'
ICONS = '../icons/app'
PALETTES = ['cuivre', 'ocean', 'foret', 'amethyste', 'rose', 'lagon']   # mêmes id que js/palette.js ; le 1er est actif à l'installation

def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w', encoding='utf-8').write(text)

def copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy(src, dst)

def sub(pattern, repl, text, what):
    new, n = re.subn(pattern, repl, text, count=1, flags=re.S)
    if not n: raise SystemExit('Introuvable dans le projet Android : ' + what)
    return new

# 1. Une icône adaptative (+ image de secours Android 7) par palette
for p in PALETTES:
    copy(f'{ICONS}/orion-maskable-512-{p}.png', f'{RES}/drawable-nodpi/du_fg_{p}.png')
    copy(f'{ICONS}/orion-192-{p}.png', f'{RES}/mipmap-xxxhdpi/du_{p}.png')
    write(f'{RES}/mipmap-anydpi-v26/du_{p}.xml',
          '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/du_icon_bg"/>'
          f'<foreground><inset android:drawable="@drawable/du_fg_{p}" android:inset="8%"/></foreground></adaptive-icon>')

# 2. Manifeste : l'entrée du lanceur passe de MainActivity à un alias par palette
path = MAIN + '/AndroidManifest.xml'
m = open(path, encoding='utf-8').read()
FILTER = r'\s*<intent-filter>(?:(?!</intent-filter>).)*?android\.intent\.category\.LAUNCHER.*?</intent-filter>'
m = sub(FILTER, '', m, 'filtre LAUNCHER')
aliases = ''.join(f'''
        <activity-alias android:name=".Icon_{p}" android:targetActivity=".MainActivity" android:exported="true"
            android:enabled="{'true' if p == PALETTES[0] else 'false'}" android:icon="@mipmap/du_{p}" android:roundIcon="@mipmap/du_{p}" android:label="@string/app_name">
            <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
        </activity-alias>''' for p in PALETTES)
m = sub(r'(</activity>)', r'\1' + aliases.replace('\\', r'\\'), m, 'fin de MainActivity')
write(path, m)

# 3. Écran de démarrage : logo DailyUp centré sur fond sombre
for f in glob.glob(RES + '/drawable*/splash.png'): os.remove(f)
copy(f'{ICONS}/logo.png', f'{RES}/drawable-nodpi/du_logo.png')
write(f'{RES}/drawable/du_logo_splash.xml',
      '<inset xmlns:android="http://schemas.android.com/apk/res/android" android:drawable="@drawable/du_logo" android:inset="18%"/>')
write(f'{RES}/drawable/splash.xml',
      '<layer-list xmlns:android="http://schemas.android.com/apk/res/android"><item android:drawable="@color/du_icon_bg"/>'
      '<item android:width="160dp" android:height="160dp" android:gravity="center" android:drawable="@drawable/du_logo"/></layer-list>')
path = RES + '/values/styles.xml'
s = open(path, encoding='utf-8').read()
s = sub(r'(<style name="AppTheme\.NoActionBarLaunch"[^>]*>)', r'\1\n        <item name="windowSplashScreenBackground">@color/du_icon_bg</item>'
        r'\n        <item name="windowSplashScreenAnimatedIcon">@drawable/du_logo_splash</item>', s, 'thème de démarrage')
write(path, s)
print('ICONES ET ECRAN DE DEMARRAGE : OK')
