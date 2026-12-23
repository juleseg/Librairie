# Scan — code-barres ISBN (EAN-13)

État au 3 décembre 2026 (étape 5) : option A retenue et codée dans `preview/` (D-024). Le § 7 décrit ce qui est en place.

## 1. Contexte

- L'API native `BarcodeDetector` marche sur Chrome Android. Sur iOS Safari elle est désactivée par défaut, et Firefox ne l'a pas.
- Sur iPhone, tous les navigateurs utilisent le moteur de Safari : il faut un repli.
- Un ISBN-13 est un EAN-13 qui commence par 978 ou 979.

## 2. Options comparées

| | A. `barcode-detector` | B. Quagga2 |
|---|---|---|
| Principe | même API que le navigateur, moteur ZXing-C++ en WebAssembly | décodeur JavaScript pur, codes 1D seulement |
| EAN-13 | oui | oui |
| iOS Safari | oui | oui |
| Caméra | à écrire (≈ 50 lignes) | gérée par la bibliothèque |
| Sans build | oui (module ES) | oui (balise script) |
| Poids | un fichier .wasm en plus | JavaScript seul |
| Entretien | actif (versions 3.x) | fork communautaire, rythme variable |
| Licence | MIT | MIT |

Écartée : **html5-qrcode**, en mode maintenance, dernière version en avril 2023.

## 3. Recommandation : A, `barcode-detector`

- Le code est écrit une seule fois, contre l'API standard.
- Natif quand le navigateur l'a, WebAssembly sinon.
- Le jour où Safari l'active, rien à changer.
- Contreparties : la boucle caméra est à écrire, et le fichier .wasm doit être hébergé dans `vendor/` (par défaut il est téléchargé depuis un CDN).

## 4. Déroulé prévu

1. Bouton « Scanner » → demande de caméra arrière (`facingMode: environment`).
2. Choix du moteur : natif si `BarcodeDetector` existe et annonce `ean_13`, sinon repli WebAssembly.
3. Lecture d'une image toutes les 150 ms environ, format `ean_13` seul.
4. Validation : 13 chiffres, préfixe 978 ou 979, clé de contrôle correcte, deux lectures identiques de suite.
5. Arrêt de la caméra, retour visuel, lancement de la recherche du livre.
6. Toujours visibles : saisie manuelle de l'ISBN, et prise de photo si la caméra en direct est refusée.

## 5. Pièges connus

- La caméra ne s'ouvre qu'en HTTPS et après un geste de l'utilisateur.
- Sur iOS, la vidéo doit être en `playsinline`, sinon elle passe en plein écran.
- Second code-barres sur la couverture (prix, étiquette de magasin) → le filtre 978/979 l'écarte.
- Livres anciens sans code-barres → saisie manuelle, ISBN-10 converti en ISBN-13.

## 6. Tests avant de valider

- iPhone (Safari) et Android (Chrome).
- Faible lumière, couverture brillante, code abîmé.
- Dix livres réels, dont deux anciens.

## 7. Ce qui est en place (étape 5)

Fichiers : `js/scan/scanner.js` (moteur, caméra, photo), `js/books/isbn.js` (validation, ISBN-10 → 13), `js/ui/scan.js` (écrans), `vendor/barcode-detector.js` + `vendor/zxing_reader.wasm`.

- **Moteur** : `BarcodeDetector` natif s'il annonce `ean_13` (Chrome Android), sinon `barcode-detector` 3.2.5 (ZXing-C++ en WebAssembly). Le module et le `.wasm` ne sont chargés que si le natif manque ; le `.wasm` vient de `vendor/` (aucun CDN, vérifié : aucune requête hors du site pendant une lecture).
- **Trois entrées, toujours visibles** sur la page Scanner :
  1. *Scanner avec la caméra* : caméra arrière (`facingMode: environment`, 1280×720 idéal), vidéo `playsinline` et muette, une image toutes les 150 ms, `ean_13` seul ; un code n'est accepté qu'après **deux lectures identiques de suite** ; caméra coupée dès la lecture, en quittant la page, ou quand le téléphone se verrouille.
  2. *Prendre une photo du code-barres* : champ fichier `accept="image/*" capture="environment"` (ouvre l'appareil photo du téléphone) ; même moteur ; essai sur l'image réduite à 1600 px, puis en taille réelle.
  3. *Saisie de l'ISBN* : 10 ou 13 chiffres, tirets et espaces acceptés ; ISBN-10 converti en ISBN-13.
- **Filtre** : 13 chiffres, préfixe 978/979, clé de contrôle ; un autre EAN-13 (prix, magasin) est ignoré.
- **Erreurs affichées** : caméra refusée, absente, occupée, indisponible ; lecteur qui ne démarre pas ; photo illisible ; aucun ISBN sur la photo ; ISBN invalide. Dans tous les cas, photo et saisie restent possibles.

Tests faits le 3 décembre 2026 (Chromium sans détecteur natif, donc repli WebAssembly) :

- code-barres ISBN net → lu ; EAN-13 non livre (`4006381333931`) → ignoré ; photo 3000×4000 px avec code penché de 4° → lu ;
- caméra simulée filmant un code-barres → livre trouvé, caméra coupée ;
- sans caméra → « Aucune caméra trouvée » ; fichier qui n'est pas une image → « Impossible d'ouvrir cette photo ».

Reste à faire (§ 6) : iPhone Safari et Android Chrome réels, faible lumière, couverture brillante, dix livres dont deux anciens.

## 8. Flash, mise au point, autres codes (0.23.0)

- `cameraControls(track)` dans `js/scan/scanner.js`. Les boutons n'apparaissent que si `track.getCapabilities()` annonce le réglage (relu après 0,5 s et 1,5 s : certains téléphones l'annoncent en retard).
- Flash : `torch` (Chrome Android ; Safari iOS, constaté à partir de 17.5). Mise au point : `focusMode` `single-shot` + `pointsOfInterest`, sinon `manual` + distance actuelle ; retour en `continuous`. Safari iOS ne propose aucun réglage de mise au point.
- Tout l'état est envoyé dans un seul bloc `advanced`, pour qu'un réglage n'en efface pas un autre.
- Lecture : partie visible de la vidéo seulement (`visibleRect`), EAN-13 à chaque image, autres codes (`qr_code`, `data_matrix`, `code_128`, `code_39`) une image sur quatre ; deux lectures identiques en moins de 1,5 s.
- Le contenu d'un code passe par `isbnFromCode` (`js/books/isbn.js`), toujours rendu en ISBN-13.
- Testé avec une caméra simulée (EAN-13 et QR code) et des réglages simulés ; flash et mise au point réels à essayer sur téléphone.

## Sources

- Flash dans Safari : https://bugs.webkit.org/show_bug.cgi?id=243075
- Mise au point dans Chrome Android : https://github.com/w3c/mediacapture-image/blob/main/implementation-status.md

- Compatibilité : https://caniuse.com/mdn-api_barcodedetector
- barcode-detector : https://www.npmjs.com/package/barcode-detector
- Quagga2 : https://github.com/ericblade/quagga2
- html5-qrcode : https://github.com/mebjas/html5-qrcode
