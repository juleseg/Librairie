# Architecture — Librairie Virtuelle

Cadrage du 2 décembre 2026, backend mis à jour à l'étape 2 bis (Neon, D-015), front codé aux étapes 3 à 5. Les lignes marquées *(proposition)* restent à valider. Depuis l'étape 5, le développement se fait dans `preview/`, copie complète de l'appli publiée sous `/Librairie/preview/` (D-023).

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
- **Connexion unique (0.16.0, serveur)** : le dashboard nuagepean est un fournisseur OpenID Connect externe du Better Auth de la Librairie (Generic OAuth). Le Better Auth de la Librairie reste seul émetteur des jetons lus par PostgREST (D-039).
- **Neon Data API** : API REST au-dessus de Postgres (compatible PostgREST). Vérifie le JWT, exécute la requête avec le rôle `authenticated` ; la RLS décide de ce qui est visible.
- **Neon Postgres** : données, droits ligne par ligne (RLS). Mise en veille après 5 min sans requête, réveil automatique.
- **Open Library** : première source pour les métadonnées et les couvertures, sans clé.
- **Google Books** : source de secours quand Open Library ne trouve rien. Demande une clé d'API.

Non utilisés : stockage d'objets, Realtime et fonctions Neon.

## 2. Flux « ajouter un livre » (en place à l'étape 5)

1. Page Scanner : caméra en direct, photo, ou saisie de l'ISBN (`js/scan/scanner.js`, `js/books/isbn.js`).
2. Recherche (`js/books/lookup.js`) : table `books` de la base (cache) → Open Library → Google Books. Rien trouvé → formulaire manuel, ISBN pré-rempli.
3. Doublon : si la fiche est déjà au catalogue et qu'un exemplaire existe dans la librairie, l'appli demande s'il s'agit d'un exemplaire de plus.
4. Épaisseur (`js/domain/thickness.js`) et suggestion « premier emplacement libre » (`js/domain/placement.js`), calculées dans le navigateur à partir de l'arbre lu par `repo.loadStructure`.
5. Confirmation : Ranger ici / Choisir une autre étagère / Ranger plus tard. Alors seulement : fiche ajoutée à `books` si elle n'y est pas (`repo.saveBook`), puis exemplaire ajouté à `copies` (`repo.addCopy`).

Flux « première connexion » : inscription, saisie du code reçu par e-mail, puis appel `ensure_personal_library(nom)` (D-016).

## 3. Arborescence du dépôt

```
librairie-virtuelle/
├─ index.html          version publiée (racine)
├─ preview/            version de test : même arborescence que la racine (+ tests/), D-023
├─ manifest.webmanifest  appli installable (D-031)
├─ sw.js               service worker « réseau d'abord » (D-031)
├─ icons/              icônes de l'appli installée
├─ css/
│  └─ app.css
├─ js/
│  ├─ main.js          démarrage, navigation
│  ├─ config.js        URL de Neon Auth et de la Data API
│  ├─ i18n.js          chargement des textes
│  ├─ pwa.js           service worker et bouton « Installer l'appli »
│  ├─ ui/              un fichier par écran
│  ├─ data/
│  │  ├─ repo.js           seule porte d'accès aux données
│  │  └─ neon-repo.js      seul fichier qui connaît Neon
│  ├─ books/
│  │  ├─ lookup.js         base (cache) → Open Library → Google Books → manuel
│  │  ├─ http.js           lecture JSON avec délai maximum et erreurs typées
│  │  ├─ openlibrary.js
│  │  ├─ googlebooks.js
│  │  └─ isbn.js           validation, ISBN-10 → ISBN-13
│  ├─ scan/
│  │  └─ scanner.js        caméra + lecture du code-barres
│  ├─ domain/
│  │  ├─ thickness.js      épaisseur estimée
│  │  ├─ placement.js      premier emplacement libre
│  │  ├─ shelves.js        nombre d'étagères (1 à 30), retrait des dernières étagères vides
│  │  ├─ books.js          Mes livres : lignes, recherche, filtre, pages de 50
│  │  └─ sharing.js        liens d'invitation, qui partage quoi
│  └─ ui/scan.js        page Scanner et confirmation ; ui/books.js : Mes livres ; ui/cover.js : couverture ; ui/sharing.js : Partager ; ui/invite.js : invitation reçue
├─ locales/
│  ├─ fr.json
│  └─ en.json
├─ vendor/             bibliothèques figées : neon.js, barcode-detector.js, zxing_reader.wasm
├─ tests/              (dans preview/) tests Node de la logique : node --test preview/tests/*.test.mjs
├─ db/
│  ├─ migrations/      schéma SQL versionné (tables, RLS, GRANT)
│  └─ tests/           test RLS à deux utilisateurs
├─ docs/
│  ├─ ARCHITECTURE.md
│  ├─ DATABASE.md
│  ├─ DECISIONS.md
│  ├─ MIGRATION.md
│  ├─ MIGRATION-SERVEUR.md  passage pas à pas sur le serveur dédié
│  ├─ AUDIT.md          revue globale (étape 9)
│  ├─ ROADMAP.md        prochaines fonctions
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
- **Scan avec `barcode-detector`** (D-024, voir SCAN.md) : même API que le navigateur, avec repli WebAssembly sur iPhone ; photo en secours avec le même moteur.
- **Bibliothèques figées dans `vendor/`** : pas de CDN à l'exécution, versions maîtrisées (`neon.js`, `barcode-detector.js`, `zxing_reader.wasm`).
- **Textes dans `locales/fr.json` et `en.json`** : ajouter une langue, c'est ajouter un fichier.
- **CSS mobile-first sans framework** *(proposition)* : feuille légère, les grands écrans sont traités en complément.
- **Test avant publication** (D-023) : `preview/` sur GitHub Pages, même base ; la racine n'est mise à jour qu'après validation. L'artefact Claude ne convient pas (connexions externes et caméra bloquées).
