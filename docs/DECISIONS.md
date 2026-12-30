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

### D-021 — Suppression d'un emplacement non vide refusée par la base (précise D-003 et D-012) — *règles « armoire » et « étagère » remplacées par D-028 et D-029*
- Décision : une pièce qui contient des armoires, une armoire qui contient des étagères, une étagère qui contient des livres ne peut pas être supprimée directement. Contrôle fait par trois triggers `BEFORE DELETE` (migration `20261203080000_refuse_delete_not_empty.sql`), en plus du contrôle à l'écran.
- Raison : sans cela, supprimer une pièce emportait en silence ses armoires et ses étagères (cascade), et supprimer une étagère rendait ses livres « non rangés » sans prévenir. Un contrôle seulement à l'écran se contourne (écran périmé, autre appareil, appel direct à l'API).
- Conséquence : on vide de bas en haut. La suppression d'une librairie entière reste possible (cascade) car le trigger ne bloque que si le parent existe encore. Les clés étrangères ne changent pas ; D-012 reste vrai (un livre peut n'avoir aucune étagère) mais ce n'est plus la conséquence d'une suppression d'étagère.

### D-022 — Page Rangement : choix d'interface — *étagères : voir D-027 et D-028*
- Décision : arbre repliable Pièce > Armoire > Étagère ; une seule page pour les trois niveaux ; création, renommage et suppression sur place (pas de page par niveau) ; confirmation de suppression dans la page (pas de boîte `confirm()` du navigateur) ; largeur d'étagère de 1 à 500 cm (défaut 80, virgule acceptée, arrondie à 0,1) contrôlée dans le front.
- Raison : mobile-first (D-007), une main, et textes toujours traduits (D-006). Pas de borne 1–500 dans la base : elle reste à 0–10 000 pour ne pas toucher au schéma existant ; le front est la seule règle d'usage.
- Conséquence : `sort_order` n'est jamais envoyé par le front (D-009) ; il n'y a pas encore de réordonnancement. Le compteur de livres par étagère lit au plus 10 000 exemplaires par chargement : le contrôle de la base reste, lui, exact.

## Décisions prises (3 décembre 2026, étape 5)

### D-023 — Tester dans `preview/` sur GitHub Pages, publier à la racine après validation
- Décision voulue au départ : « artefact Claude d'abord, GitHub après validation ». Essayée puis abandonnée le jour même : le cadre de l'artefact refuse toute connexion vers un autre site (Neon Auth, Data API, Open Library, Google Books) et l'accès à la caméra. L'artefact a été supprimé.
- Décision retenue : le développement se fait dans `preview/`, copie complète de l'appli servie sur https://juleseg.github.io/Librairie/preview/, avec un bandeau « Version de test ». Même `config.js`, même base Neon, même origine (aucun réglage Neon). Seul `preview/` est poussé pendant le développement ; après « valide, pousse sur Git », `preview/` est recopié à la racine (procédure : `DEPLOY.md` § 0).
- Raison : tester dans les vraies conditions (HTTPS, caméra, base, catalogues) sans toucher la version publiée.
- Conséquence : les données créées en test sont réelles (même base). Les documents de `docs/` ne sont poussés qu'avec la validation. Le bandeau dépend du chemin `/preview/`, donc la copie à la racine n'a rien à retirer.

### D-024 — Scan : `barcode-detector` + photo en secours (valide P-02)
- Décision : moteur natif `BarcodeDetector` quand il lit `ean_13`, sinon `barcode-detector` 3.2.5 (ZXing en WebAssembly) figé dans `vendor/` avec `zxing_reader.wasm`. Trois entrées toujours visibles : caméra en direct, photo (champ fichier avec capture caméra, même moteur), saisie de l'ISBN. Validation : `ean_13`, 978/979, clé de contrôle, deux lectures identiques de suite.
- Raison : la caméra en direct peut être refusée ou indisponible ; la photo passe par l'appareil photo du téléphone et marche partout.
- Conséquence : ~44 Ko de JavaScript et ~925 Ko de WebAssembly chargés seulement si le détecteur natif manque (iPhone). Régénération : `DEPLOY.md` § 5 bis.

### D-025 — Recherche du livre et catalogue (valide P-06, précise D-002 et D-014)
- Décision : ordre table `books` (cache) → Open Library → Google Books → saisie manuelle (ISBN pré-rempli, jamais bloquante). La fiche n'est écrite dans `books` qu'au moment de ranger (ou « ranger plus tard »), pas pendant la recherche. Couverture Open Library : URL par identifiant de couverture (`/b/id/<id>-M.jpg`). Couverture Google Books : vignette du volume (identifiant Google, pas l'ISBN), passée en `https`. Sans couverture : titre sur fond de couleur.
- Raison : pas de fiche orpheline si l'ajout est abandonné ; respect de la règle « jamais d'URL par ISBN ».
- Conséquence : Google Books exige une clé en pratique (quota commun épuisé, 429 constaté le 3 décembre 2026) : `GOOGLE_BOOKS_KEY` dans `js/config.js`. Si un seul catalogue échoue et que l'autre ne trouve rien, l'écran manuel le signale.

### D-026 — Confirmation et rangement
- Décision : l'épaisseur affichée est l'estimation (D-008), modifiable ; elle n'est enregistrée dans `copies.thickness_cm` que si elle a été modifiée. Place restante = largeur − somme des épaisseurs des exemplaires posés (saisie, sinon estimation par les pages, sinon 2,5 cm). « Choisir une autre étagère » liste toutes les étagères avec leur place libre ; celles où le livre ne tient pas sont marquées « trop juste » mais restent choisissables (l'estimation peut se tromper). Doublon : détecté quand l'ISBN est déjà au catalogue et qu'un exemplaire existe dans la librairie ; l'appli demande s'il s'agit d'un exemplaire de plus.
- Raison : l'utilisateur voit le vrai rayonnage et garde le dernier mot ; la règle de suggestion reste simple (D-005).
- Conséquence : logique isolée dans `js/domain/thickness.js` et `placement.js`, testée par `node --test preview/tests/` ; aucune migration nécessaire (`books` et `copies` avaient déjà tout).

## Décisions prises (3 décembre 2026, étape 6)

### D-027 — Étagères numérotées, nom calculé par l'interface (précise D-003 et D-009, remplace la partie « étagère renommable » de D-022)
- Décision : une étagère n'a plus de nom propre. Son numéro est `sort_order` (1, 2, 3… sans trou, par armoire) ; l'interface affiche « Étagère 2 » ou « Shelf 2 » selon la langue (`shelf.name` dans `locales/`). Les étagères ne se renomment pas, ne se créent pas une à une et ne se déplacent pas ; seule leur largeur se modifie. Vocabulaire : l'« armoire » est le meuble (le « meuble bibliothèque ») et garde ce mot dans l'interface ; la « librairie » reste le foyer.
- Raison : des noms libres donnaient des étagères difficiles à situer et des doublons ; un numéro suffit pour retrouver un livre, et la langue de l'interface change le nom sans toucher aux données.
- Conséquence : la base garantit la numérotation (index unique `(cabinet_id, sort_order)`, trigger d'insertion qui attribue « dernier + 1 », numéro non modifiable). Les étagères existantes ont été renumérotées dans leur ordre actuel ; les livres restent à leur place (ils pointent sur l'identifiant de l'étagère). **La colonne `shelves.name` est conservée** parce que la version publiée la lit encore : la base la remplit (« Étagère N », en français) et ignore toute valeur envoyée ; la nouvelle interface ne la lit jamais. Elle sera supprimée quand la racine n'en dépendra plus. Les noms personnalisés des étagères existantes sont donc écrasés (aucun n'existait sur `main` : une armoire sans étagère).

### D-028 — Armoire créée avec ses étagères ; nombre d'étagères modifiable (précise D-005)
- Décision : on crée une armoire avec son nom, son nombre d'étagères (1 à 30, défaut 5) et une largeur commune (1 à 500 cm, défaut 80), enregistrée dans `cabinets.shelf_width_cm`. Changer le nombre ensuite : ajout à la suite avec la largeur commune ; retrait seulement des dernières étagères, et seulement si elles sont vides, sinon refus avec le numéro des étagères qui contiennent des livres. Deux fonctions de la base font ce travail en une seule transaction : `create_cabinet(pièce, nom, nombre, largeur)` et `set_shelf_count(armoire, nombre)` ; l'interface contrôle d'abord à l'écran, la base refuse de toute façon (écran périmé, autre appareil).
- Raison : ajouter une armoire de 5 étagères ne doit pas demander 5 créations ; les règles de retrait doivent tenir même si l'écran n'est pas à jour.
- Conséquence : une suppression directe d'étagère n'est acceptée par la base que pour la dernière de l'armoire et si elle est vide ; 30 étagères au plus, aussi par insertion directe. La limite basse de 1 n'est contrôlée que par les fonctions : une armoire créée avant l'étape 6 peut avoir 0 étagère (c'est le cas de « Bibliothèque 1 » sur `main`), on lui en donne avec le champ « nombre d'étagères ». La largeur commune n'est pas modifiable après coup (non demandé) ; les largeurs restent modifiables étagère par étagère.
- Version publiée : elle continue de fonctionner (création d'étagères une à une, modification de largeur). Seul changement visible tant que la racine n'est pas mise à jour : supprimer une étagère qui n'est pas la dernière est refusé par la base (message d'erreur générique).

### D-029 — Suppression d'une armoire : refusée seulement si elle contient des livres (remplace la règle « armoire avec étagères » de D-021)
- Décision : une armoire dont les étagères sont toutes vides peut être supprimée ; ses étagères partent avec elle (cascade). Refus (SQLSTATE 23503, message `not_empty:`) si au moins une de ses étagères contient un livre.
- Raison : avec la création automatique, toute armoire a des étagères ; refuser sa suppression « tant qu'elle a des étagères » l'aurait rendue impossible, puisqu'on ne peut plus retirer la dernière étagère à la main.
- Conséquence : on vide l'armoire de ses livres, puis on la supprime. La règle pour les pièces (refus si elles contiennent des armoires) ne change pas.

## Décisions prises (18 décembre 2026, étape 7)

### D-030 — Page « Mes livres » : tout est lu une fois, recherche et filtre à l'écran
- Décision : la page lit en une fois tous les exemplaires de la librairie (`copies`), leurs fiches (`books`, par paquets de 100) et l'arbre de rangement. Recherche instantanée (titre, auteurs ou ISBN, sans accents ni majuscules, tous les mots saisis), filtre par pièce, armoire, étagère ou « sans emplacement », tri alphabétique par titre. Affichage par 50, bouton « Afficher N livres de plus ». Une ligne = un exemplaire : deux exemplaires du même livre apparaissent deux fois, chacun avec son emplacement.
- Fiche : grande couverture, auteurs, pages, épaisseur (saisie ou estimée), ISBN, emplacement en toutes lettres. « Déplacer » liste les étagères avec leur place libre (« trop juste » en rouge, déplacement possible quand même, comme au scan) et propose « Retirer de l'étagère ». « Retirer de la librairie » supprime l'exemplaire après confirmation ; la fiche reste au catalogue commun (D-014).
- Raison : une librairie personnelle compte quelques centaines à quelques milliers de livres ; tout lire est rapide, et la recherche reste instantanée sans requête à chaque lettre. Pas de migration : les droits `update`/`delete` sur `copies` existaient déjà (RLS par librairie).
- Conséquence : logique dans `js/domain/books.js` (7 tests dans `preview/tests/books.test.mjs`), écran dans `js/ui/books.js`, couverture partagée avec le Scanner dans `js/ui/cover.js`. Au-delà de 10 000 exemplaires il faudra paginer côté base.

### D-031 — Appli installable depuis Chrome (PWA)
- Décision (demande de Jules) : `manifest.webmanifest` (nom « Librairie », plein écran sans barre d'adresse, bleu `#1f4fd8`), icônes dans `icons/` (192, 512, « maskable » pour Android, icône iPhone, favicon) et service worker `sw.js`. L'accueil affiche « Installer l'appli sur ce téléphone » quand Chrome le permet ; sur iPhone, une consigne (Partager > Sur l'écran d'accueil).
- Service worker « réseau d'abord » : chaque fichier de l'appli est demandé au réseau, la copie en cache ne sert que hors ligne. Les appels à Neon et aux catalogues (autres domaines) ne passent jamais par lui. Ainsi une mise à jour poussée sur GitHub est vue tout de suite et le cache ne peut pas servir une vieille version.
- Raison : appli « téléchargeable » sans magasin d'applications ni build ; GitHub Pages sert en HTTPS, condition nécessaire.
- Conséquence : la racine et `preview/` ont chacune leur service worker (portées `/Librairie/` et `/Librairie/preview/`), donc deux applis installables distinctes. Hors ligne, l'écran s'ouvre mais les données ne se chargent pas (message « Pas de connexion »). Ajouter un nouveau fichier JS : l'ajouter aussi à la liste `SHELL` de `sw.js` et changer `CACHE` (`librairie-v2`…).

## Décisions prises (18 décembre 2026, étape 8)

### D-032 — Inviter par un lien à partager, lié à une adresse e-mail (précise Q-03)
- Décision : le propriétaire saisit l'adresse e-mail de la personne ; l'appli crée un lien `…/Librairie/?invite=<jeton>` qu'il envoie lui-même (bouton « Envoyer le lien » du téléphone, ou « Copier le lien »). La personne ouvre le lien, se connecte ou crée son compte **avec cette adresse** (confirmée par le code à 6 chiffres), puis voit « X t'invite à rejoindre … » : Rejoindre ou Refuser. Le jeton est gardé dans le téléphone pendant la connexion ou l'inscription. Lien à usage unique, valable 14 jours, annulable par le propriétaire. Les invitations reçues s'affichent aussi sur l'accueil, même sans le lien.
- Raison : ni la base ni Neon Auth n'envoient d'e-mail personnalisé (aucun serveur à nous) ; un lien que l'on envoie soi-même par message suffit. Lier l'invitation à l'adresse empêche qu'un lien transféré fasse entrer quelqu'un d'autre.
- Conséquence : un lien ouvert avec un autre compte affiche « cette invitation est prévue pour … » et propose de se déconnecter. L'écran de connexion rappelle qu'un lien est en attente.

### D-033 — Droits : propriétaire et membres
- Décision : le propriétaire renomme la librairie, invite, annule une invitation, retire un membre ; il ne peut pas quitter sa librairie ni perdre son rôle (trigger). Un membre voit les membres, scanne, range, déplace, retire des livres et modifie le rangement (comme le propriétaire), et peut quitter la librairie. Il ne peut ni inviter, ni renommer, ni supprimer la librairie, ni retirer quelqu'un. Les rôles ne se modifient plus. Ce qu'un membre a rangé reste dans la librairie après son départ.
- Raison : demande initiale (« un membre peut ranger et déplacer, mais pas supprimer la librairie ni inviter ») ; une librairie sans propriétaire ne pourrait plus être gérée.
- Conséquence : migration `20261218100000_sharing.sql` (fonctions de la base, DATABASE.md § 4 bis), test `db/tests/04_sharing.sql` à 3 comptes.

### D-034 — Plusieurs librairies : librairie active choisie sur l'accueil
- Décision : chaque compte garde sa librairie personnelle et peut être membre d'autres librairies. L'accueil affiche la librairie active, avec un sélecteur « Librairie affichée » dès qu'il y en a plusieurs (« Chez Léa (partagée par Léa) »). Scanner, Mes livres, Rangement et Partager portent sur la librairie active. Le choix est mémorisé sur le téléphone ; par défaut, la librairie personnelle.
- Raison : un seul écran à la fois, pas de mélange de livres de deux foyers.
- Conséquence : `my_libraries()` remplace la lecture de la seule librairie personnelle ; logique dans `js/domain/sharing.js` (3 tests), écrans `js/ui/share.js` et `js/ui/invite.js`.

## Décisions prises (18 décembre 2026, étape 9)

### D-035 — Service worker : 4 secondes de patience, puis la copie en cache
- Décision : chaque fichier de l'appli est toujours demandé au réseau d'abord (D-031), mais si le réseau ne répond pas en 4 secondes et qu'une copie existe en cache, c'est elle qui s'affiche. Cache `librairie-v3`.
- Raison : revue globale (`AUDIT.md`) : avec un réseau très lent, l'appli installée restait sur un écran blanc.
- Conséquence : une mise à jour publiée peut apparaître au chargement suivant (et non immédiatement) quand le réseau est très lent.

### D-036 — Revue globale et suite du projet
- Décision : rapport `AUDIT.md` (aucun point critique, deux importants corrigés, deux risques acceptés), procédure `MIGRATION-SERVEUR.md` (Postgres + PostgREST + Better Auth derrière un tunnel Cloudflare), feuille de route `ROADMAP.md`. Le plan de départ (étapes 0 à 8 du document « Prompts par étape », devenues 0 à 9 avec l'étape des étagères) est terminé.
- Conséquence : les prochaines étapes se choisissent dans `ROADMAP.md`.

### D-037 — Hébergement sur le TrueNAS de Jules
- Décision : tout sur le NAS (appli, comptes, base) derrière une seule adresse HTTPS, https://librairie.nuagepean.fr, publiée par le tunnel Cloudflare déjà utilisé pour Vocab ; Better Auth configuré comme Neon Auth pour garder `vendor/neon.js` et `neon-repo.js` tels quels ; schéma des comptes `neon_auth` conservé ; migrations appliquées au démarrage par le service de comptes ; dépôt recopié depuis GitHub à chaque démarrage.
- Conséquence : le front choisit son backend selon l'adresse (GitHub Pages → Neon, sinon le serveur) ; les deux tournent en parallèle pendant l'essai, puis Neon est supprimé après une semaine.

### D-038 — Fin de GitHub Pages + Neon
- Décision (Jules, 21/12/2026, après réception des codes par e-mail depuis le NAS) : l'adresse GitHub Pages renvoie vers https://librairie.nuagepean.fr (même chemin, `/preview/` compris) ; le projet Neon est supprimé le 28/12/2026 si rien ne casse d'ici là.
- Conséquence : plus de saisie possible dans Neon ; une seule base, celle du NAS. Le code Neon de `js/config.js` peut être retiré après la suppression.

### D-039 — Connexion unique via le dashboard nuagepean (étape 1)
- Décision (Jules, 21/12/2026) : le dashboard https://dashboard.nuagepean.fr est le fournisseur d'identité (OpenID Connect) de toutes ses applis. La Librairie garde son propre Better Auth comme émetteur des jetons lus par PostgREST et ajoute le dashboard comme fournisseur externe (plugin Generic OAuth, `providerId` `nuagepean`). Un compte existant est relié par e-mail vérifié (même id, mêmes livres) ; connexion refusée si `email_verified` n'est pas vrai ou si `librairie` n'est pas dans `nuage_apps`. Pas de proxy d'authentification devant l'appli (hors ligne gardé). La connexion e-mail + mot de passe reste pendant la transition.
- Tickets : « Signaler un bug / proposer une idée » ouvre la page de ticket du dashboard ; la Librairie n'en stocke aucun.
- Admin centralisée : route `POST /auth/admin-token` (secret partagé `dashboard_admin_secret`) qui délivre au dashboard un jeton de 5 minutes au nom d'un compte de `private.admins`. L'écran Administration de l'appli reste jusqu'à l'étape 2.

### D-040 — Sur téléphone, l'appli installée obligatoire
- Décision (Jules, 22/12/2026, pour toutes ses applis) : dans un navigateur de téléphone ou de tablette, la Librairie affiche seulement comment l'installer. Sur ordinateur, le site reste ouvert à tous.
- Exceptions : le retour de connexion nuagepean, qui peut arriver hors de la fenêtre de l'appli, et `about.html`, la page qu'on partage pour présenter l'appli.
- Conséquence : un iPhone ne partage pas le stockage de Safari avec l'appli installée ; on s'y connecte donc une première fois après l'installation.

### D-041 — Base commune des livres, corrigeable par tous
- Décision (Jules, 23/12/2026) : les livres connus vivent dans notre base, pour ne plus dépendre des API ; une donnée saisie par un utilisateur vaut pour tous ; l'ISBN est obligatoire. Remplace D-014 sur un point (les fiches se modifient maintenant) et la ligne 3 de `ROADMAP.md` (correction par librairie).
- Garde-fous choisis : seul un compte qui a le livre peut corriger sa fiche ; les catalogues ne remplissent que les champs vides, une seule fois ; historique complet dans `private.book_edits` pour revenir en arrière.
- Conséquence : un livre sans ISBN (souvent d'avant 1970) ne peut plus être ajouté.

### D-042 — Partage simplifié : la maison ou un meuble, par un lien
- Décision (Jules, 27/12/2026, après une maquette) : on partage toute la maison ou un meuble ; sans rien partager, les amis voient mes livres sans pouvoir y toucher ; on invite par un lien valable une fois ; toute l'interface est réduite à deux onglets et le scanner.
- Seul le propriétaire règle le partage d'un meuble ; un invité peut partir. Un meuble est vu exactement par les personnes choisies pour lui.
- Exception de plus à D-040 : un lien d'invitation s'ouvre dans le navigateur du téléphone (voir, créer son compte, accepter), puis l'installation est demandée.
- Conséquence : le lien suffit pour entrer, sans vérifier l'adresse e-mail (remplace l'invitation par e-mail de l'étape 8, dont les anciens liens marchent encore) ; d'où l'usage unique et les 7 jours.

### D-043 — Un seul code de profil, amis communs aux applis nuagepean
- Décision (Jules, 28/12/2026) : voir son code en ouvrant Amis, et être amis une fois pour toutes les applis. Règles : `contrats/amis.md` du dépôt dashboard.
- Le service de comptes interroge le dashboard, jamais le navigateur : la clé d'API reste sur le serveur et la personne vient de sa session.
- `private.nuage_friends` retient la date (`depuis`) de chaque amitié déjà reprise : c'est ce qui empêche un ami retiré ici de revenir. L'amitié créée porte cette date, pour qu'un retrait fait dans le dashboard soit toujours plus récent qu'elle.
- Le code ami de la Librairie reste valable : c'est celui des comptes sans nuagepean.

### D-044 — Notifications réglées dans le dashboard, envoyées par la Librairie
- Décision (Jules, 28 et 29/12/2026) : un seul endroit pour régler les notifications de toutes ses applis, avec un maximum par jour ; chaque appli envoie les siennes. Au départ, la Librairie prévient dans l'appli et n'envoie pas d'e-mail. Règles : `contrats/notifications.md` du dépôt dashboard.
- Le dashboard est interrogé une fois par notification, même sans appareil abonné. Sans réponse en 5 secondes ou en cas d'erreur, la notification part comme avant.
- Le texte donné au dashboard peut partir par e-mail : il ne contient ni les petits mots entre amis, ni le nom d'une personne hors de l'appli.

## Propositions à valider

Aucune en attente.

Adoptées à l'étape 3 : P-01 (front sans build, modules ES), P-03 (une seule couche d'accès aux données). Adoptées à l'étape 5 : P-02 (scan, D-024), P-06 (couvertures en URL, métadonnées copiées à l'ajout, D-025).

## Questions ouvertes

- Q-07 — Clé Google Books : à créer par Jules et à mettre dans `js/config.js` (voir `DEPLOY.md` § 4).

- Q-06 — Mise en ligne et test réel de l'étape 3 : le dépôt `juleseg/librairie` est créé et le contenu poussé sur `main` (étape 3 bis). GitHub Pages est activé et la page de connexion vérifiée (URL avec majuscule : `/Librairie/`). Reste le test réel d'inscription par Jules (`docs/DEPLOY.md` § 3).
