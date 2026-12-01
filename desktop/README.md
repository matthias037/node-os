# NØDE OS — application de bureau

L'application macOS et Windows de NØDE OS. C'est une fenêtre sur le produit en
ligne (`https://node-os.fr`), pas une copie : chaque livraison du site est
aussitôt dans l'application, sans mise à jour à installer sur les postes.

Construite avec Electron, qui embarque son propre moteur Chromium. Le produit
exige Safari 16.4 au minimum (Tailwind 4) ; une application fondée sur le
moteur web du système afficherait une interface cassée sur les Mac plus
anciens.

## Construire

```sh
npm install
npm run icone      # build/icone.svg → build/icon.png (1024 px, transparent)
npm run mac        # dist/NODE-OS-<version>-mac.dmg (Intel et Apple Silicon)
npm run windows    # dist/NODE-OS-<version>-windows.exe
npm run demarrer   # lancer sans empaqueter
```

## Publier sur le site

```sh
sh scripts/publier.sh
```

Les installateurs vont dans `/opt/nodeos/telechargements/` sur le serveur,
servis par Caddy sous `https://node-os.fr/telechargements/`. Le script refuse
de remplacer un fichier déjà publié : changer la version dans `package.json`
avant toute nouvelle construction. Reporter ensuite tailles et empreintes dans
`launcher/src/config/bureau.ts`, qui alimente la page `/telecharger`.

## Signature — ce qui manque pour une installation sans avertissement

Sans signature, l'application fonctionne, mais le système prévient à la
première ouverture. La page `/telecharger` explique comment passer outre.

**macOS.** Il faut un compte Apple Developer Program (99 $ par an), un
certificat « Developer ID Application », et la notarisation par Apple :

```sh
export CSC_LINK=/chemin/vers/certificat.p12
export CSC_KEY_PASSWORD=…
export APPLE_ID=…  APPLE_APP_SPECIFIC_PASSWORD=…  APPLE_TEAM_ID=…
npm run mac:signe
```

**Windows.** Il faut un certificat de signature de code — aujourd'hui
nécessairement sur module matériel ou service en ligne, par exemple Azure
Trusted Signing (`win.azureSignOptions` dans `electron-builder.yml`). Sans lui,
SmartScreen affiche « Windows a protégé votre ordinateur ».

⚠️ Ces certificats et mots de passe ne se versionnent jamais, ne s'écrivent
dans aucun fichier du dépôt, et restent sur le poste qui construit.

## Ce que l'application s'interdit

- **Aller ailleurs que sur node-os.fr.** Toute autre adresse est rouverte dans
  le navigateur du poste : une application sans barre d'adresse ne doit pas
  laisser taper un mot de passe sur un site inconnu. Seule exception, la
  connexion Microsoft, jusqu'au retour sur le produit.
- **Ouvrir autre chose que `https:` et `mailto:`** vers le système.
- **Donner la caméra.** Le micro seulement, et seulement à node-os.fr.
- **La connexion Google**, que la politique OAuth de Google interdit dans une
  application : l'application explique comment se connecter autrement.
- **Servir d'interpréteur Node, accepter une archive modifiée, garder la
  session en clair sur le disque** — les fusibles d'Electron
  (`electron-builder.yml`).
