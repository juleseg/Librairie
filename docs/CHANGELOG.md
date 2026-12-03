# Journal des versions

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
