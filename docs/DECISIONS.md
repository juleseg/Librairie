# Journal des décisions — Librairie Virtuelle

Format : décision, raison, conséquence. Une décision remplacée n'est pas effacée : elle est marquée « remplacée par D-xxx ».

## Décisions prises (enregistrées le 2 décembre 2026)

### D-001 — Stack : front statique + Supabase + GitHub Pages — *remplacée par D-015*
- Raison : aucun serveur à maintenir, coût nul.
- Conséquence : aucun secret dans le front ; toute la sécurité passe par la RLS.

### D-002 — Métadonnées : Open Library, puis Google Books
- Raison : deux catalogues gratuits qui se complètent.
- Conséquence : prévoir le cas « aucun résultat » (saisie manuelle).

### D-003 — Hiérarchie Bibliothèque > Pièce > Armoire > Étagère
- Raison : reflète le rangement physique.
- Conséquence : quatre niveaux fixes ; un livre se range sur une étagère, jamais plus haut.

### D-004 — Épaisseur estimée — *remplacée par D-008*
- Décision : épaisseur = pages × coefficient ; 2,5 cm par défaut si le nombre de pages est inconnu.
- ⚠ Coefficient noté 0,06 cm par page, irréaliste (300 pages = 18 cm). Corrigé dans D-008.

### D-005 — Suggestion « premier emplacement libre »
- Décision : à l'ajout, l'appli propose la première étagère où le livre tient.
- Raison : règle simple et prévisible.
- Conséquence : chaque étagère a une largeur utile (cm) et un ordre de parcours (voir D-009).

### D-006 — Interface FR / EN
- Raison : deux langues dès le départ.
- Conséquence : aucun texte en dur dans le code ; tout passe par `locales/`.

### D-007 — Mobile-first
- Raison : l'ajout se fait debout devant l'étagère, téléphone en main.
- Conséquence : écrans pensés pour une main, gros boutons ; le grand écran vient ensuite.

### D-008 — Épaisseur : 0,006 cm par page, saisie manuelle prioritaire (remplace D-004, clôt Q-01, intègre P-05)
- Décision : épaisseur = pages × 0,006 cm ; 2,5 cm si le nombre de pages est inconnu ; une épaisseur saisie à la main prime toujours.
- Raison : 300 pages ≈ 1,8 cm, 400 pages ≈ 2,4 cm, cohérent avec le défaut.
- Conséquence : le calcul est fait par le front (`thickness.js`) ; la base ne stocke que l'épaisseur saisie (`copies.thickness_cm`, vide sinon).

### D-009 — « Premier emplacement » = ordre de création (clôt Q-02)
- Décision : chaque pièce, armoire et étagère reçoit un `sort_order` rempli automatiquement dans l'ordre de création.
- Raison : aucun réglage à faire au départ.
- Conséquence : `sort_order` reste modifiable ; un écran de réordonnancement pourra venir plus tard sans changer le schéma.

### D-010 — Librairies privées + invitation d'un autre compte (clôt Q-03)
- Décision : chaque compte reçoit une librairie personnelle (voir D-016) ; le propriétaire peut inviter une adresse e-mail.
- Raison : partager le rangement d'un foyer sans tout rendre public.
- Conséquence : tables `library_members` (owner | member) et `invitations` ; acceptation par la fonction SQL `accept_invitation()` ; la base n'envoie aucun e-mail, le front partage le lien.

### D-011 — Langue : celle du téléphone par défaut, choix manuel possible (clôt Q-04)
- Raison : bonne langue dès la première ouverture, sans bloquer un autre choix.
- Conséquence : géré dans le front (`i18n.js`), rien en base.

### D-012 — Livre sans emplacement autorisé (clôt Q-05)
- Raison : livre prêté, ou pas encore rangé.
- Conséquence : `copies.shelf_id` peut être vide.

### D-013 — Identifiants UUID partout (valide P-04)
- Raison : migration et fusion de bases sans conflit d'identifiants.
- Conséquence : `gen_random_uuid()` par défaut ; aucun identifiant auto-incrémenté. Les comptes Neon Auth ont aussi des identifiants UUID.

### D-014 — Catalogue commun des livres
- Décision : `books` est partagé entre tous les comptes connectés (lecture et ajout), sans modification ni suppression ; les exemplaires (`copies`) restent privés à chaque librairie.
- Raison : un même ISBN n'est enregistré qu'une fois.
- Conséquence : une fiche erronée ne peut être corrigée que par l'administrateur (éditeur SQL de la console Neon depuis D-015) ; `cover_url` est construite à partir de l'identifiant de couverture Open Library, jamais de l'ISBN.

## Décisions prises (enregistrées le 2 décembre 2026, étape 2 bis)

### D-015 — Neon au lieu de Supabase (remplace D-001)
- Décision : front statique sur GitHub Pages + Neon (Postgres, Neon Auth, Data API). Projet Neon `librairie`, région AWS Francfort (`aws-eu-central-1`), offre gratuite.
- Raison : l'offre gratuite de Supabase est limitée à 2 projets ; Neon ne met pas un projet gratuit en pause après 7 jours d'inactivité (la base se met en veille après 5 min et se réveille seule à la requête suivante).
- Conséquence : schéma dans `db/migrations/` (nom neutre) ; `current_user_id()` s'appuie sur `auth.user_id()` ; comptes dans `neon_auth."user"` ; rôles API `anonymous` et `authenticated` (pas de `service_role`) ; ni stockage, ni Realtime, ni fonctions Neon. Anciennes migrations archivées dans `docs/archive/supabase/`.

### D-016 — Librairie personnelle créée à la première connexion
- Décision : la fonction SQL `ensure_personal_library(nom)` crée la librairie personnelle si le compte n'en a encore créé aucune. Le front l'appelle juste après chaque connexion, avec le nom dans la langue du téléphone.
- Raison : sur Neon, un trigger sur `neon_auth."user"` est impossible (pas de droit TRIGGER) et Neon Auth ne stocke pas de métadonnées d'inscription.
- Conséquence : appel idempotent, sans doublon. Si quelqu'un supprime toutes les librairies qu'il a créées, la suivante est recréée à la connexion suivante.

### D-017 — Connexion : e-mail + mot de passe, e-mail vérifié par code
- Décision : seule méthode active dans Neon Auth (Google retiré, organisations désactivées) ; vérification d'e-mail obligatoire, par code à 6 chiffres (OTP).
- Raison : l'envoi d'e-mails partagé de Neon n'accepte pas le lien de vérification ; la vérification protège les invitations (voir DATABASE.md § 6).
- Conséquence : le front doit prévoir un écran « saisir le code reçu par e-mail ».

## Décisions prises (3 décembre 2026, étape 3)

### D-018 — Client Neon : SDK `@neon/neon-js` figé dans `vendor/neon.js` (valide P-01 et la ligne « SDK Neon » d'ARCHITECTURE.md)
- Décision : utiliser le SDK officiel `@neon/neon-js` 0.10.2 (`createClient` avec les deux URL de `js/config.js`), empaqueté une fois en un seul module ES (esbuild, minifié, ~620 Ko) et commité dans `vendor/neon.js`. Aucun CDN à l'exécution, aucun build du site.
- Raison : la doc Neon (« Managed Better Auth and Data API SDK ») décrit ce client comme la voie prévue pour le navigateur. Il gère seul la session, le renouvellement du jeton et l'envoi du jeton à la Data API, y compris entre origines différentes (GitHub Pages ≠ domaine de Neon Auth). Appeler les points d'accès avec `fetch` obligerait à refaire cette gestion de jeton à la main, avec un risque d'erreur de sécurité. Le SDK npm n'est pas utilisable tel quel sans build (il importe des paquets nus), d'où le paquet unique.
- Conséquence : poids de page plus élevé au premier chargement (mis en cache ensuite). Recette de régénération dans `docs/DEPLOY.md` § 5. Seul `js/data/neon-repo.js` importe ce module ; changer de client = réécrire ce fichier.
- Non retenu : appels directs `fetch` (plus léger, mais gestion du jeton à maintenir soi-même).

### D-019 — Détails de l'écran de connexion
- Décision : le nom du compte envoyé à Neon à l'inscription est la partie de l'adresse avant le `@` (le formulaire ne demande que e-mail et mot de passe). Le nom de la librairie personnelle (« Ma librairie » / « My library ») vient de `locales/`, dans la langue active à la première connexion. Un compte non vérifié qui tente de se connecter reçoit un nouveau code et arrive sur l'écran du code. Mot de passe : 8 caractères minimum.
- Raison : formulaire le plus court possible sur téléphone.
- Conséquence : renommer la librairie viendra avec un écran dédié (plus tard).

### D-020 — Accès aux données : seulement par `js/data/`
- Décision : `repo.js` est la seule porte d'entrée pour l'interface ; `neon-repo.js` est le seul fichier qui importe le SDK. Les erreurs sont traduites en codes stables (`network`, `email_taken`, `bad_code`, `code_expired`, `bad_credentials`, `email_not_verified`, `too_many`, `weak_password`, `unknown`) que l'interface affiche via `locales/`. Valide P-03.
- Raison : changer de fournisseur revient à réécrire un fichier ; messages d'erreur homogènes.
- Conséquence : si Neon change le texte d'un message d'erreur, un cas peut retomber sur `unknown` ; le détail reste dans la console (`[repo]`).

## Décisions prises (3 décembre 2026, étape 4)

### D-021 — Suppression d'un emplacement non vide refusée par la base (précise D-003 et D-012)
- Décision : une pièce qui contient des armoires, une armoire qui contient des étagères, une étagère qui contient des livres ne peut pas être supprimée directement. Contrôle fait par trois triggers `BEFORE DELETE` (migration `20261203080000_refuse_delete_not_empty.sql`), en plus du contrôle à l'écran.
- Raison : sans cela, supprimer une pièce emportait en silence ses armoires et ses étagères (cascade), et supprimer une étagère rendait ses livres « non rangés » sans prévenir. Un contrôle seulement à l'écran se contourne (écran périmé, autre appareil, appel direct à l'API).
- Conséquence : on vide de bas en haut. La suppression d'une librairie entière reste possible (cascade) car le trigger ne bloque que si le parent existe encore. Les clés étrangères ne changent pas ; D-012 reste vrai (un livre peut n'avoir aucune étagère) mais ce n'est plus la conséquence d'une suppression d'étagère.

### D-022 — Page Rangement : choix d'interface
- Décision : arbre repliable Pièce > Armoire > Étagère ; une seule page pour les trois niveaux ; création, renommage et suppression sur place (pas de page par niveau) ; confirmation de suppression dans la page (pas de boîte `confirm()` du navigateur) ; largeur d'étagère de 1 à 500 cm (défaut 80, virgule acceptée, arrondie à 0,1) contrôlée dans le front.
- Raison : mobile-first (D-007), une main, et textes toujours traduits (D-006). Pas de borne 1–500 dans la base : elle reste à 0–10 000 pour ne pas toucher au schéma existant ; le front est la seule règle d'usage.
- Conséquence : `sort_order` n'est jamais envoyé par le front (D-009) ; il n'y a pas encore de réordonnancement. Le compteur de livres par étagère lit au plus 10 000 exemplaires par chargement : le contrôle de la base reste, lui, exact.

## Propositions à valider

- P-02 — Scan avec `barcode-detector` (voir SCAN.md).
- P-06 — Couvertures en URL ; métadonnées copiées en base à l'ajout.

Adoptées à l'étape 3 : P-01 (front sans build, modules ES), P-03 (une seule couche d'accès aux données).

## Questions ouvertes

- Q-06 — Mise en ligne et test réel de l'étape 3 : le dépôt `juleseg/librairie` est créé et le contenu poussé sur `main` (étape 3 bis). GitHub Pages est activé et la page de connexion vérifiée (URL avec majuscule : `/Librairie/`). Reste le test réel d'inscription par Jules (`docs/DEPLOY.md` § 3).
