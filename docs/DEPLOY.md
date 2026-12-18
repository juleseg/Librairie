# Déploiement, tests et configuration

## 0. Méthode de travail : `preview/` d'abord, racine après validation (D-023)

- **Version publiée** : https://juleseg.github.io/Librairie/ (racine du dépôt). Ne change qu'après validation.
- **Version de test** : https://juleseg.github.io/Librairie/preview/ (dossier `preview/`). Même `config.js`, même base Neon (`main`), même compte : les livres ajoutés en test sont de vrais livres. Un bandeau « Version de test » s'affiche en haut (il dépend du chemin `/preview/` et disparaît tout seul à la racine).
- Pas de réglage Neon à faire : l'origine `https://juleseg.github.io` est la même pour les deux.

Procédure :

1. Claude développe uniquement dans `preview/` et ne pousse que `preview/` (`git add preview`).
2. Jules teste sur son téléphone l'URL `/Librairie/preview/`.
3. Après le message « valide, pousse sur Git », Claude recopie `preview/` vers la racine, puis pousse :
   ```sh
   # depuis la racine du dépôt : remplace uniquement les fichiers de l'appli (db/, docs/, preview/ ne sont pas touchés)
   for d in css js locales vendor icons; do rm -rf "./$d" && cp -r "preview/$d" "./$d"; done
   cp preview/index.html preview/manifest.webmanifest preview/sw.js ./
   git add index.html manifest.webmanifest sw.js css js locales vendor icons docs README.md && git commit && git push
   ```
   Le bandeau disparaît à la racine ; `preview/` reste en place pour l'étape suivante. Les documents de `docs/` sont poussés à ce moment-là.

Cache : depuis l'étape 7, le service worker redemande chaque fichier au réseau (D-031), ce qui évite le mélange d'ancienne et de nouvelle version ; avant lui, GitHub Pages faisait garder les fichiers 10 minutes par le navigateur. Juste après une mise à jour, un mélange d'ancien et de nouveau fichiers peut casser une page. Attendre 10 minutes, ou recharger sans cache (ordinateur : Ctrl+Maj+R ; téléphone : fermer l'onglet et le rouvrir, ou vider le cache du site).

L'artefact Claude a été essayé puis abandonné (D-023) : le cadre de l'artefact bloque les connexions vers Neon et vers les catalogues, et la caméra.

## 1. Déployer (GitHub Pages)

Le dépôt est public : `juleseg/librairie` (GitHub a renommé le dépôt `Librairie` : l'URL Pages contient la majuscule). Aucun build : les fichiers du dépôt sont ceux qui sont servis.

État au 3 décembre 2026 : contenu poussé sur `main`, Pages activé et page vérifiée (écran de connexion, FR/EN, tous les fichiers en 200). Pour réactiver Pages si besoin :

1. Ouvrir https://github.com/juleseg/librairie/settings/pages (connecté à GitHub).
2. *Build and deployment* > Source : **Deploy from a branch**.
3. Branch : **main**, dossier **/ (root)**, puis *Save*.
4. Attendre 1 à 2 minutes. URL publique : **https://juleseg.github.io/Librairie/** (majuscule obligatoire : la version en minuscules renvoie 404)

Le fichier `.nojekyll` à la racine désactive Jekyll : GitHub sert les fichiers tels quels.

### Déposer les fichiers à la main (si besoin)

Sur le site GitHub : dépôt > *Add file* > *Upload files*, glisser **le contenu** du dossier du projet (pas le dossier lui-même ; les sous-dossiers `css`, `js`, `locales`, `vendor`, `db`, `docs` sont conservés), vérifier que `.nojekyll` est inclus (fichier caché : activer l'affichage des fichiers cachés), puis *Commit changes* sur `main`. Ou en ligne de commande : `git init`, `git add .`, `git commit`, `git branch -M main`, `git remote add origin https://github.com/juleseg/librairie.git`, `git push -u origin main`.

Mettre à jour = modifier les fichiers puis pousser sur `main`. Si le téléphone montre l'ancienne version, recharger la page sans cache.

## 2. Autoriser l'origine (déjà fait le 2 décembre 2026)

Seule l'origine compte (`https://juleseg.github.io`, sans chemin) :

- **Neon Auth** : *trusted origins* contient `https://juleseg.github.io`.
- **Data API** : CORS autorisé = `https://juleseg.github.io`.

Contrôle : console Neon > Auth > Configuration ; Data API > Settings. Si l'appli change de domaine, ajouter la nouvelle origine aux deux endroits.

## 3. Tester

Test réel sur l'URL publique, avec une vraie adresse e-mail :

1. Ouvrir l'URL, *Créer un compte*, saisir e-mail et mot de passe (8 caractères minimum).
2. Saisir le code à 6 chiffres reçu par e-mail (vérifier les courriers indésirables : l'expéditeur est `auth@mail.myneon.app`).
3. L'accueil affiche « Ma librairie » (ou « My library » si le téléphone est en anglais).
4. Se déconnecter, se reconnecter 2 fois : le nom reste le même et rien n'est créé en double. Contrôle en SQL (console Neon, éditeur SQL) :
   ```sql
   select u.email, count(l.id) as librairies
   from neon_auth."user" u left join public.libraries l on l.created_by = u.id
   group by u.email;
   ```
   Chaque compte doit avoir `1`.
5. Mot de passe oublié : *Mot de passe oublié ?*, saisir l'e-mail, recevoir le code, choisir un nouveau mot de passe, se connecter avec.
6. Erreurs à vérifier : mauvais code, e-mail déjà utilisé, mauvais mot de passe, mode avion (message « pas de connexion »).

En cas d'écran d'erreur, renvoyer : le message affiché, une capture d'écran, et la console du navigateur (F12 > Console, lignes préfixées `[repo]`). Sur téléphone : capture + heure approximative suffisent, la console se relit depuis un ordinateur.

État de la base le 3 décembre 2026 (vérifié avant le premier test) : 8 tables dans `public`, fonctions `ensure_personal_library` et `accept_invitation` présentes, 0 compte, 0 librairie.

## 3 bis. Tester le rangement (étape 4)

Sur https://juleseg.github.io/Librairie/ (majuscule), connecté :

1. Accueil > **Rangement** : l'écran vide dit « Créez votre première pièce ».
2. Créer 2 pièces, puis dans chacune 1 armoire, puis 3 étagères dans la première armoire (largeur 80 par défaut).
3. Renommer une pièce, une armoire, une étagère ; modifier une largeur (essayer 0, 501, « abc » : message d'erreur).
4. Supprimer une pièce qui contient une armoire : refus avec message. Supprimer une étagère vide : bouton « Supprimer », confirmation « Oui, supprimer ».
5. Mode avion, puis créer une pièce : message « Pas de connexion ».

Contrôle SQL (console Neon, branche `main`, éditeur SQL) — tout doit être rattaché à ta librairie :

```sql
select u.email, l.name as librairie, r.name as piece, c.name as armoire, s.name as etagere, s.width_cm
from public.libraries l
join neon_auth."user" u on u.id = l.created_by
left join public.rooms r on r.library_id = l.id
left join public.cabinets c on c.room_id = r.id
left join public.shelves s on s.cabinet_id = c.id
order by r.sort_order, c.sort_order, s.sort_order;

-- Aucune ligne orpheline (doit renvoyer 0 partout) :
select (select count(*) from public.cabinets c where not exists (select 1 from public.rooms r where r.id = c.room_id)) as armoires_orphelines,
       (select count(*) from public.shelves s where not exists (select 1 from public.cabinets c where c.id = s.cabinet_id)) as etageres_orphelines;
```

Isolation : se connecter avec un 2e compte (autre e-mail, code reçu) : le Rangement doit être vide, avec « Créez votre première pièce ».

## 3 ter. Tester le scan et le rangement (étape 5)

Sur https://juleseg.github.io/Librairie/ (ou `/preview/` pour une version de test), connecté, avec au moins une pièce, une armoire et deux étagères :

1. Accueil > **Scanner un livre** > **Scanner avec la caméra** : autoriser la caméra, viser le code-barres. Le livre est trouvé après deux lectures identiques et la caméra s'éteint.
2. Écran « Où ranger ce livre ? » : couverture, titre, auteur, épaisseur estimée, emplacement proposé en toutes lettres. **Ranger ici** → « Rangé : Pièce > Armoire > Étagère ».
3. **Scanner un autre livre** > **Prendre une photo du code-barres** : même résultat.
4. Saisie : un ISBN-10 (par exemple `2070612759`) doit trouver le même livre que `9782070612758` ; un ISBN faux affiche « ISBN invalide ».
5. Rescanner le même livre : « Déjà dans ta librairie… 2e exemplaire ? ».
6. Modifier l'épaisseur (par exemple 30) : la suggestion change ; **Choisir une autre étagère** liste la place libre, « trop juste » en rouge.
7. **Ranger plus tard** : « Ajouté sans emplacement ».
8. ISBN inconnu (par exemple `9791000000022`) : formulaire avec l'ISBN pré-rempli ; titre obligatoire ; pages entre 1 et 20 000.
9. Refuser la caméra : message clair, la photo et la saisie restent possibles. Mode avion : message « Pas de connexion ».

Contrôle SQL (console Neon, branche `main`) :

```sql
select b.isbn, b.title, b.source, b.pages, c.thickness_cm, s.name as etagere, c.created_at
from public.copies c join public.books b on b.id = c.book_id
left join public.shelves s on s.id = c.shelf_id
order by c.created_at desc limit 20;
```

`thickness_cm` n'est rempli que si l'épaisseur a été modifiée à la main (D-008) ; `etagere` vide = rangé plus tard.

## 3 quater. Tester les étagères (étape 6)

Sur https://juleseg.github.io/Librairie/preview/, connecté, avec au moins une pièce :

1. Accueil > **Rangement** > ouvrir la pièce > **+ Ajouter une armoire** : les champs « Nombre d'étagères » (5) et « Largeur de chaque étagère » (80) sont préremplis. Saisir un nom, 4 étagères, largeur 70, **Créer**. L'armoire affiche « 4 étagères » ; en la dépliant : Étagère 1 à Étagère 4, toutes à 70 cm. Il n'y a ni bouton « Ajouter une étagère » ni « Renommer » sur une étagère.
2. Dans l'armoire, champ « Nombre d'étagères » : saisir 6, **Appliquer** → « l'armoire a maintenant 6 étagères », Étagère 5 et 6 à 70 cm.
3. Saisir 5 → la dernière (vide) disparaît.
4. Ranger un livre sur l'Étagère 5 (Scanner un livre > ISBN > Choisir une autre étagère), puis revenir et saisir 3 : refus « Impossible de retirer des étagères : Étagère 5 contient des livres… », rien n'est retiré.
5. Modifier la largeur d'une étagère (Modifier) : essayer 0, 501, « abc » (message d'erreur).
6. Supprimer l'armoire : refusée tant qu'elle contient un livre.
7. Passer la langue en **EN** (sélecteur en haut) : Shelf 1, Shelf 2…, et « Shelf 5 has books on it » dans le message de refus. L'écran de confirmation du scan affiche « Living room > Cabinet > Shelf 2 ».
8. Armoire créée avant l'étape 6 et sans étagère (ex. « Bibliothèque 1 ») : saisir un nombre d'étagères pour lui en donner.

Si la création d'armoire ou le changement de nombre échoue avec une erreur du type « function not found » (PGRST202) : la Data API n'a pas encore rechargé son schéma ; console Neon > Data API > rafraîchir le schéma, puis réessayer.

Contrôle SQL (console Neon, branche `main`) — la numérotation doit être continue (aucune ligne ne doit sortir) :

```sql
select cabinet_id, count(*) as nb, max(sort_order) as dernier
from public.shelves group by cabinet_id
having count(*) <> max(sort_order) or min(sort_order) <> 1;
```

## 3 quinquies. Tester « Mes livres » et l'installation (étape 7)

Sur https://juleseg.github.io/Librairie/, connecté, avec quelques livres scannés dont un « rangé plus tard » :

1. Accueil > **Mes livres** : chaque livre avec sa couverture, son auteur et son emplacement (« Salon > Armoire A > Étagère 2 » en bleu, ou « Sans emplacement »). Compteur « N livres sur N ».
2. Taper une partie du titre, puis un nom d'auteur sans accent : la liste se filtre à chaque lettre.
3. Filtre **Emplacement** : choisir une étagère, puis « Sans emplacement ».
4. Toucher un livre : fiche avec grande couverture. **Déplacer** > choisir une autre étagère : « Déplacé : … », l'emplacement change. **Déplacer** > « Retirer de l'étagère » : « Sans emplacement ».
5. **Retirer de la librairie** > « Oui, retirer » : retour à la liste, le livre n'y est plus. Le rescanner : il est retrouvé tout de suite (fiche gardée au catalogue).
6. Passer en EN : textes et noms d'étagères (« Shelf 2 ») en anglais.
7. Mode avion puis ouvrir Mes livres : message « Pas de connexion » et bouton Réessayer.
8. **Installer** (Chrome sur Android) : sur l'accueil, bouton « Installer l'appli sur ce téléphone » (ou menu ⋮ > « Installer l'application » / « Ajouter à l'écran d'accueil »). L'icône bleue aux livres apparaît sur l'écran d'accueil et l'appli s'ouvre sans barre d'adresse. Sur ordinateur : icône d'installation dans la barre d'adresse de Chrome. Sur iPhone (Safari) : Partager > « Sur l'écran d'accueil ».

Le bouton n'apparaît pas si l'appli est déjà installée, ou au tout premier chargement le temps que Chrome valide le service worker : recharger la page une fois.

## 3 sexies. Tester le partage (étape 8)

Il faut deux comptes avec deux adresses e-mail (par exemple le tien et celui de Jieun).

1. Compte 1 : Accueil > **Partager la librairie**. Toi en « Propriétaire ». Saisir l'adresse du compte 2 > **Créer le lien d'invitation** > **Envoyer le lien** (ou Copier).
2. Sur l'autre téléphone (ou une fenêtre privée), ouvrir le lien. Se connecter (ou créer le compte) avec l'adresse invitée : écran « … t'invite à rejoindre … » > **Rejoindre la librairie**. L'accueil affiche la librairie partagée, « partagée par … », et le sélecteur **Librairie affichée**.
3. Compte 2 : scanner un livre, il arrive dans la librairie partagée ; il apparaît dans Mes livres du compte 1. Basculer sur sa propre librairie avec le sélecteur : elle est intacte.
4. Compte 2 : **Membres de la librairie** : pas de formulaire d'invitation ; **Quitter cette librairie** > Oui : retour sur sa librairie, le sélecteur disparaît. Le livre scanné reste chez le compte 1.
5. Compte 1 : réinviter, puis **Annuler** l'invitation : le lien affiche « invitation annulée ». Réinviter, le compte 2 rejoint, puis **Retirer ce membre**.
6. Ouvrir un lien avec le mauvais compte : « prévue pour … » et **Me déconnecter**. Inviter sa propre adresse ou celle d'un membre : « fait déjà partie de la librairie ».
7. Compte 2 connecté, sans ouvrir le lien : l'invitation apparaît sur l'accueil (« Voir l'invitation »).

Contrôle SQL (console Neon, `main`) :

```sql
select l.name, u.email, m.role from public.library_members m
join public.libraries l on l.id = m.library_id join neon_auth."user" u on u.id = m.user_id order by l.name, m.role desc;
select email, status, created_at from public.invitations order by created_at desc;
```

## 4. Changer la configuration

- URL de Neon Auth et de la Data API : `js/config.js` uniquement. Ce sont des URL publiques, sans secret.
- Les valeurs actuelles correspondent au projet Neon `librairie`, branche `main`.
- Clé Google Books : `GOOGLE_BOOKS_KEY` dans `js/config.js` (vide = sans clé). Sans clé, Google applique un quota commun à tous les sites, épuisé en pratique (erreur 429 constatée le 3 décembre 2026) : une clé est nécessaire pour que le secours fonctionne. Créer la clé dans Google Cloud Console (API « Books API » activée), et la restreindre aux référents HTTP `https://juleseg.github.io/*` et à l'API Books seule. Ce n'est pas un secret (elle est visible dans la page), la restriction empêche son usage ailleurs.
- Changer de branche Neon (par exemple pour des essais) : remplacer les deux URL par celles de la branche, et ajouter l'origine utilisée dans Auth et Data API de cette branche.

## 5. Régénérer `vendor/neon.js`

```sh
mkdir sdk && cd sdk && npm init -y
npm i @neon/neon-js@0.10.2 esbuild
printf "export { createClient } from '@neon/neon-js';\n" > entry.js
npx esbuild entry.js --bundle --format=esm --minify --platform=browser --outfile=neon.js
```

Copier `neon.js` dans `vendor/`. Ne pas changer de version sans refaire le test du § 3. Le fichier a été régénéré ainsi le 3 décembre 2026 (étape 3 bis, ~636 Ko), car il manquait dans la copie du projet Claude.

## 5 bis. Régénérer `vendor/barcode-detector.js` et `vendor/zxing_reader.wasm`

```sh
mkdir bd && cd bd && npm init -y
npm i barcode-detector@3.2.5 esbuild
printf "export { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';\n" > entry.js
npx esbuild entry.js --bundle --format=esm --minify --platform=browser --outfile=barcode-detector.js
cp barcode-detector.js node_modules/zxing-wasm/dist/reader/zxing_reader.wasm ../vendor/
```

Versions figées le 3 décembre 2026 : barcode-detector 3.2.5, zxing-wasm 3.1.8 (`zxing_reader.wasm`, ~925 Ko, sha256 `8451d7fe…8188f3d`). `js/scan/scanner.js` indique au module où trouver le `.wasm` (`locateFile`) : sans cela, il le téléchargerait depuis un CDN.

## 6. Problèmes connus

- Un e-mail non vérifié qui se connecte reçoit un nouveau code automatiquement.
- Le mot de passe oublié suppose que l'envoi de code `forget-password` est actif dans Neon Auth ; à confirmer au premier essai réel.
- En local (`localhost`), la lecture de la librairie échoue : le CORS de la Data API n'autorise que `juleseg.github.io`.
- Google Books sans clé : quota commun épuisé (429). Tant qu'il n'y a pas de clé, seuls le catalogue de la base et Open Library répondent ; un livre absent d'Open Library passe par la saisie manuelle, avec le message « Un des deux catalogues n'a pas répondu ».
- Tests automatiques de la logique : `node --test preview/tests/domain.test.mjs` (épaisseur, placement, ISBN). Avec Node 22, il faut donner le nom du fichier : le dossier seul échoue.
