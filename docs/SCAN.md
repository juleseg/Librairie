# Plan de scan — code-barres ISBN (EAN-13)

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

## Sources

- Compatibilité : https://caniuse.com/mdn-api_barcodedetector
- barcode-detector : https://www.npmjs.com/package/barcode-detector
- Quagga2 : https://github.com/ericblade/quagga2
- html5-qrcode : https://github.com/mebjas/html5-qrcode
