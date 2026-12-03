# Librairie

Appli web pour ranger ses livres (pièce > armoire > étagère). Front statique sans build, hébergé sur GitHub Pages ; comptes, données et sécurité sur Neon (Auth + Data API + Postgres).

**Étape actuelle (v0.1.0)** : squelette, comptes et mise en ligne. Inscription avec code à 6 chiffres reçu par e-mail, connexion, déconnexion, mot de passe oublié, création automatique de la librairie personnelle, page d'accueil vide, interface FR/EN.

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
| `js/ui/` | un fichier par groupe d'écrans |
| `locales/` | textes `fr.json` et `en.json` |
| `vendor/neon.js` | SDK Neon figé (module ES, aucun CDN) |
| `db/` | schéma SQL versionné et tests |
| `docs/` | architecture, base, décisions, déploiement |

Déploiement et tests : `docs/DEPLOY.md`. Décisions : `docs/DECISIONS.md`.
