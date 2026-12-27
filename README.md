# Librairie

Appli web pour ranger ses livres (pièce > armoire > étagère). Front statique sans build, hébergé sur GitHub Pages ; comptes, données et sécurité sur Neon (Auth + Data API + Postgres).

**Version actuelle (v0.6.0)** : scanner un livre (caméra, photo ou ISBN) et se faire proposer une étagère ; page « Mes livres » (liste, recherche, filtre par emplacement, fiche, déplacer, retirer) ; rangement pièces > armoires > étagères numérotées ; comptes, FR/EN ; partage d'une librairie avec d'autres comptes (invitation par lien, membres, librairie active). L'appli s'installe sur le téléphone depuis Chrome (bouton sur l'accueil).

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
| `js/ui/` | un fichier par groupe d'écrans (`auth.js`, `home.js`, `structure.js`, `scan.js`, `books.js`, `sharing.js`, `invite.js`) |
| `js/domain/` | logique pure testée : épaisseur, place libre, étagères, Mes livres |
| `manifest.webmanifest`, `sw.js`, `icons/` | appli installable (PWA) |
| `preview/` | version de test (même code + `tests/`) : https://juleseg.github.io/Librairie/preview/ |
| `locales/` | textes `fr.json` et `en.json` |
| `vendor/neon.js` | SDK Neon figé (module ES, aucun CDN) |
| `db/` | schéma SQL versionné et tests |
| `docs/` | architecture, base, décisions, déploiement |

Déploiement et tests : `docs/DEPLOY.md`. Décisions : `docs/DECISIONS.md`.

## Reprendre le projet

1. Lire `docs/ARCHITECTURE.md` (composants, arborescence), `docs/DATABASE.md` (tables, sécurité, fonctions, tests) et `docs/DECISIONS.md` (pourquoi chaque choix).
2. Méthode : modifier `preview/`, publier sur https://juleseg.github.io/Librairie/preview/, tester sur téléphone, puis recopier à la racine (`docs/DEPLOY.md` § 0). Migrations : branche Neon `test-migrations` d'abord, puis `main`.
3. Tests : `node --test preview/tests/*.test.mjs` (logique) et `db/tests/` (base, mode d'emploi dans `DATABASE.md` § 8).
4. État et suite : `docs/AUDIT.md` (revue du 18 décembre 2026), `docs/ROADMAP.md`, `docs/BACKUP.md`, `docs/MIGRATION-SERVEUR.md`.

## Projet Claude

Le projet Claude « Librairie Virtuelle » ne sait pas ranger un fichier à sa racine : un nom sans dossier (`README.md`, `index.html`) y est automatiquement placé dans `claude/`. Les deux copies du projet restent donc sous `claude/README.md` et `claude/index.html` ; elles sont identiques aux fichiers du dépôt. Tous les autres fichiers gardent leur chemin du dépôt. `vendor/neon.js` et `.nojekyll` ne sont que dans le dépôt.
