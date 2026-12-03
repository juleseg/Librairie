# Déploiement, tests et configuration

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

## 4. Changer la configuration

- URL de Neon Auth et de la Data API : `js/config.js` uniquement. Ce sont des URL publiques, sans secret.
- Les valeurs actuelles correspondent au projet Neon `librairie`, branche `main`.
- Changer de branche Neon (par exemple pour des essais) : remplacer les deux URL par celles de la branche, et ajouter l'origine utilisée dans Auth et Data API de cette branche.

## 5. Régénérer `vendor/neon.js`

```sh
mkdir sdk && cd sdk && npm init -y
npm i @neon/neon-js@0.10.2 esbuild
printf "export { createClient } from '@neon/neon-js';\n" > entry.js
npx esbuild entry.js --bundle --format=esm --minify --platform=browser --outfile=neon.js
```

Copier `neon.js` dans `vendor/`. Ne pas changer de version sans refaire le test du § 3. Le fichier a été régénéré ainsi le 3 décembre 2026 (étape 3 bis, ~636 Ko), car il manquait dans la copie du projet Claude.

## 6. Problèmes connus

- Un e-mail non vérifié qui se connecte reçoit un nouveau code automatiquement.
- Le mot de passe oublié suppose que l'envoi de code `forget-password` est actif dans Neon Auth ; à confirmer au premier essai réel.
- En local (`localhost`), la lecture de la librairie échoue : le CORS de la Data API n'autorise que `juleseg.github.io`.
