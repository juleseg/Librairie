# Journal des versions

## 0.3.0 — 3 décembre 2026 (étape 5 : scan et rangement) — publié à la racine

- Méthode : version de test `preview/` sur https://juleseg.github.io/Librairie/preview/ avec bandeau « Version de test » ; la racine (0.2.0) n'a changé qu'après validation (D-023). Essai d'artefact Claude abandonné et artefact supprimé.
- Accueil : gros bouton **Scanner un livre**.
- Page Scanner : caméra en direct (caméra arrière, deux lectures identiques, arrêt automatique), photo du code-barres, saisie de l'ISBN (ISBN-10 converti). Moteur `barcode-detector` 3.2.5 + `zxing_reader.wasm` dans `vendor/`, sans CDN (D-024).
- Recherche : catalogue de la base → Open Library → Google Books ; introuvable → fiche manuelle avec ISBN pré-rempli (D-025).
- Confirmation : couverture (ou titre sur fond de couleur), titre, auteur, épaisseur modifiable, emplacement proposé en toutes lettres ; Ranger ici / Choisir une autre étagère (place libre) / Ranger plus tard. Doublon signalé (D-026).
- Logique dans `js/domain/thickness.js` et `placement.js` ; 11 tests Node (`node --test preview/tests/`).
- Données : `repo.js` gagne `findBookByIsbn`, `saveBook`, `countCopies`, `addCopy` ; `loadStructure` renvoie aussi les exemplaires posés (place occupée). Aucune migration.
- Textes FR/EN ; erreurs visibles : caméra refusée/absente/occupée, photo illisible ou sans ISBN, ISBN invalide, réseau absent, catalogues indisponibles.
- Connu : Google Books sans clé renvoie 429 (quota commun épuisé) → clé à ajouter dans `config.js`.
- Publication : `preview/` recopié à la racine après « valide, pousse sur Git » (3 décembre 2026) ; `preview/` reste en place pour l'étape suivante.

## 0.2.0 — 3 décembre 2026 (étape 4 : structure de rangement)

- Nouvelle page **Rangement** (bouton sur l'accueil) : pièces, armoires dans une pièce, étagères dans une armoire. Créer, renommer, supprimer ; étagères : largeur en cm modifiable (obligatoire, 1 à 500, défaut 80).
- Affichage en arbre repliable avec le nombre d'éléments enfants ; écran vide « Créez votre première pièce ».
- `sort_order` rempli automatiquement dans l'ordre de création ; pas de réordonnancement.
- Suppression avec confirmation ; refusée avec un message clair si l'élément contient des armoires, des étagères ou des livres.
- Base : migration `20261203080000_refuse_delete_not_empty.sql` (3 triggers, rien d'autre ne change), testée sur la branche Neon `test-migrations` puis appliquée sur `main`. Test `db/tests/02_refuse_delete_not_empty.sql`.
- Accès aux données : `js/data/repo.js` (`loadStructure`, `createNode`, `updateNode`, `deleteNode`) et `neon-repo.js` ; interface dans `js/ui/structure.js`.
- Textes FR/EN dans `locales/` ; erreurs visibles à l'écran : réseau, droits, nom vide, largeur invalide, élément non vide, session expirée.
- Décisions D-021 et D-022.
- Projet Claude : le dossier `claude/` n'a pas pu être supprimé (voir README § Projet Claude).

## 0.1.0 — 3 décembre 2026 (étape 3 bis)

- Rangement : `index.html` et `README.md` à la racine, `CHANGELOG.md` dans `docs/`, dossier `claude/` supprimé.
- `vendor/neon.js` régénéré (il manquait dans la copie du projet) ; `.nojekyll` ajouté.
- Dépôt `juleseg/librairie` : contenu poussé sur `main`. GitHub Pages activé ; page publiée vérifiée sur https://juleseg.github.io/Librairie/ (majuscule).
- Aucune nouvelle fonction.

## 0.1.0 — 3 décembre 2026 (étape 3)

- Squelette de l'appli selon `docs/ARCHITECTURE.md`.
- Inscription (e-mail + mot de passe), écran « code à 6 chiffres » avec bouton « renvoyer le code ».
- Connexion, déconnexion, mot de passe oublié (code par e-mail, puis nouveau mot de passe).
- Après chaque connexion : `ensure_personal_library(nom)` puis lecture de la librairie ; page d'accueil vide avec son nom.
- Langue du téléphone par défaut, sélecteur FR/EN mémorisé.
- Messages d'erreur clairs : code faux ou expiré, réseau absent, e-mail déjà utilisé, mot de passe incorrect, trop d'essais.
- SDK Neon (`@neon/neon-js` 0.10.2) figé dans `vendor/neon.js` (D-018).
- Migrations `db/migrations/` inchangées (6 fichiers).
