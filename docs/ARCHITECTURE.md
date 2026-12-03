# Architecture — Librairie Virtuelle

Cadrage du 2 décembre 2026, backend mis à jour à l'étape 2 bis (Neon, D-015). Le front n'est pas encore codé. Les lignes marquées *(proposition)* restent à valider.

## 1. Composants

```
           Téléphone / navigateur
┌──────────────────────────────────────────┐
│ Front statique (HTML, CSS, JS)           │
│ écrans · scan · i18n · calculs           │
└──┬──────────┬──────────────┬──────────┬──┘
   │ fichiers │ connexion    │ données  │ métadonnées
   ▼          ▼              ▼          ▼
GitHub     Neon Auth      Neon       API livres
Pages      e-mail + mdp   Data API   1. Open Library
(HTTPS)    code e-mail    (REST)     2. Google Books
           │ JWT ───────▶ │             (secours)
           ▼              ▼
     ┌─────────────────────────────┐
     │ Neon Postgres (Francfort)   │
     │ neon_auth : comptes         │
     │ public    : données + RLS   │
     │ private   : fonctions RLS   │
     └─────────────────────────────┘
```

- **Front statique** : toute l'interface et toute la logique (épaisseur, placement, scan, langues).
- **GitHub Pages** : sert les fichiers en HTTPS. Aucun code serveur.
- **Neon Auth** : inscription et connexion par e-mail + mot de passe, vérification de l'e-mail par code. Délivre un JWT. Les comptes sont stockés dans la base (`neon_auth."user"`).
- **Neon Data API** : API REST au-dessus de Postgres (compatible PostgREST). Vérifie le JWT, exécute la requête avec le rôle `authenticated` ; la RLS décide de ce qui est visible.
- **Neon Postgres** : données, droits ligne par ligne (RLS). Mise en veille après 5 min sans requête, réveil automatique.
- **Open Library** : première source pour les métadonnées et les couvertures, sans clé.
- **Google Books** : source de secours quand Open Library ne trouve rien. Demande une clé d'API.

Non utilisés : stockage d'objets, Realtime et fonctions Neon.

## 2. Flux « ajouter un livre »

1. Scan du code-barres ou saisie de l'ISBN.
2. Recherche Open Library, puis Google Books si rien.
3. Fiche pré-remplie, corrigeable à la main.
4. Calcul de l'épaisseur, suggestion d'étagère.
5. Enregistrement via la Data API : les métadonnées sont copiées en base.

Flux « première connexion » : inscription, saisie du code reçu par e-mail, puis appel `ensure_personal_library(nom)` (D-016).

## 3. Arborescence du dépôt

```
librairie-virtuelle/
├─ index.html
├─ manifest.webmanifest
├─ css/
│  └─ app.css
├─ js/
│  ├─ main.js          démarrage, navigation
│  ├─ config.js        URL de Neon Auth et de la Data API
│  ├─ i18n.js          chargement des textes
│  ├─ ui/              un fichier par écran
│  ├─ data/
│  │  ├─ repo.js           seule porte d'accès aux données
│  │  └─ neon-repo.js      seul fichier qui connaît Neon
│  ├─ books/
│  │  ├─ lookup.js         Open Library → Google Books → manuel
│  │  ├─ openlibrary.js
│  │  ├─ googlebooks.js
│  │  └─ isbn.js           validation, ISBN-10 → ISBN-13
│  ├─ scan/
│  │  └─ scanner.js        caméra + lecture du code-barres
│  └─ domain/
│     ├─ thickness.js      épaisseur estimée
│     └─ placement.js      premier emplacement libre
├─ locales/
│  ├─ fr.json
│  └─ en.json
├─ vendor/             bibliothèques figées (SDK Neon, barcode-detector, .wasm)
├─ db/
│  ├─ migrations/      schéma SQL versionné (tables, RLS, GRANT)
│  └─ tests/           test RLS à deux utilisateurs
├─ docs/
│  ├─ ARCHITECTURE.md
│  ├─ DATABASE.md
│  ├─ DECISIONS.md
│  ├─ MIGRATION.md
│  ├─ BACKUP.md
│  ├─ SCAN.md
│  └─ archive/supabase/  anciennes migrations et tests (Supabase)
└─ README.md
```

## 4. Choix techniques

- **Front sans étape de build** *(proposition)* : les fichiers du dépôt sont ceux qui sont servis, donc rien à compiler ni à casser.
- **Modules ES natifs** *(proposition)* : un fichier par responsabilité, sans outil supplémentaire.
- **GitHub Pages** : gratuit, HTTPS d'office, publication par simple push.
- **Neon (Auth + Data API + Postgres)** : comptes et synchro entre appareils sans écrire de serveur ; pas de mise en pause d'un projet gratuit (D-015).
- **SDK Neon (`@neon/neon-js`) figé dans `vendor/`** *(proposition)* : API proche de celle de Supabase pour la connexion et les requêtes `from()`.
- **RLS activée sur toutes les tables** : l'URL de la Data API est publique, la sécurité doit donc être dans la base.
- **Schéma en fichiers SQL versionnés** : la base se reconstruit ailleurs à l'identique.
- **Une seule couche d'accès aux données (`js/data/`)** *(proposition)* : changer de backend revient à réécrire un fichier.
- **Open Library en premier** : gratuit et sans clé.
- **Google Books en secours** : second catalogue pour combler les trous du premier.
- **Métadonnées copiées en base à l'ajout** : une fois le livre enregistré, l'appli ne dépend plus des API.
- **Couvertures stockées comme URL** : pas de stockage d'images à gérer ni à migrer.
- **Scan avec `barcode-detector`** *(proposition, voir SCAN.md)* : même API que le navigateur, avec repli WebAssembly sur iPhone.
- **Bibliothèques figées dans `vendor/`** *(proposition)* : pas de CDN à l'exécution, versions maîtrisées.
- **Textes dans `locales/fr.json` et `en.json`** : ajouter une langue, c'est ajouter un fichier.
- **CSS mobile-first sans framework** *(proposition)* : feuille légère, les grands écrans sont traités en complément.
