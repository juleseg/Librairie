# Librairie

Appli web pour ranger ses livres (pièce > armoire > étagère). Front statique sans build, hébergé sur GitHub Pages ; comptes, données et sécurité sur Neon (Auth + Data API + Postgres).

**Étape actuelle (v0.2.0)** : structure de rangement. Page « Rangement » pour créer, renommer et supprimer des pièces, des armoires et des étagères (largeur en cm), en arbre repliable. Une suppression est refusée si l'élément n'est pas vide (à l'écran et dans la base). Avant : comptes (code à 6 chiffres par e-mail, connexion, mot de passe oublié), librairie personnelle créée automatiquement, interface FR/EN. Pas encore de livres ni de scan.

## Démarrer en local

```sh
python3 -m http.server 8000     # puis ouvrir http://localhost:8000
```

Neon Auth accepte `localhost`, mais le CORS de la Data API non : en local, la connexion marche, la lecture de la librairie échoue. Pour tester en entier, utiliser l'URL publique.

## Où est quoi

| Dossier | Contenu |
|---|---|
| `index.html`, `css/` | page et styles (mobile-first, thème clair) |
| `js/main.js` | démarrage et navigation |
| `js/config.js` | URL publiques de Neon Auth et de la Data API |
| `js/data/` | accès aux données : `repo.js` (porte d'entrée), `neon-repo.js` (seul fichier qui connaît Neon) |
| `js/ui/` | un fichier par groupe d'écrans (`auth.js`, `home.js`, `structure.js`) |
| `locales/` | textes `fr.json` et `en.json` |
| `vendor/neon.js` | SDK Neon figé (module ES, aucun CDN) |
| `db/` | schéma SQL versionné et tests |
| `docs/` | architecture, base, décisions, déploiement |

Déploiement et tests : `docs/DEPLOY.md`. Décisions : `docs/DECISIONS.md`.

## Projet Claude

Le projet Claude « Librairie Virtuelle » ne sait pas ranger un fichier à sa racine : un nom sans dossier (`README.md`, `index.html`) y est automatiquement placé dans `claude/`. Les deux copies du projet restent donc sous `claude/README.md` et `claude/index.html` ; elles sont identiques aux fichiers du dépôt. Tous les autres fichiers gardent leur chemin du dépôt. `vendor/neon.js` et `.nojekyll` ne sont que dans le dépôt.
