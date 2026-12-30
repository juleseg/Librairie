# Base de données — Librairie Virtuelle

Postgres 18 sur Neon (projet `librairie`, Francfort), avec Neon Auth et la Data API. Tout le schéma est dans `db/migrations/`, à appliquer dans l'ordre des noms de fichiers. Rien n'est créé à la main dans la console.

Branches Neon : `main` (production) et `test-migrations` (essais, avec 3 comptes de test).

## 1. Tables

| Table | Rôle | Colonnes |
|---|---|---|
| `libraries` | Une librairie (un foyer) | id, name, created_by, created_at |
| `library_members` | Qui a accès à quelle librairie | library_id, user_id, role (`owner` ou `member`), created_at |
| `rooms` | Pièces | id, library_id, name, sort_order |
| `cabinets` | Armoires | id, room_id, name, sort_order, shelf_width_cm (largeur commune des étagères, 1 à 500, défaut 80) |
| `shelves` | Étagères | id, cabinet_id, name (repli rempli par la base, voir § 3 bis), width_cm, sort_order (numéro 1, 2, 3…) |
| `books` | Catalogue commun (une fiche par ISBN) | id, isbn, title, authors, cover_url, pages, source, publisher, published_year, collection, summary, summary_source, details_at, created_at |
| `copies` | Exemplaires physiques | id, library_id, book_id, shelf_id, position, thickness_cm, added_by, created_at |
| `invitations` | Invitations à rejoindre une librairie | id, library_id, email, token, status, created_at |

Tous les identifiants sont des UUID, y compris ceux des comptes Neon Auth.

## 2. Relations

```
neon_auth."user" ─┬─< library_members >── libraries ─┬─< rooms ──< cabinets ──< shelves
                  │                                   ├─< invitations             │
                  │                                   └─< copies >────────────────┘ (shelf_id, facultatif)
                  └── (created_by, added_by)                │
                                                            └──> books (catalogue commun)
```

- `neon_auth."user"` est la table des comptes, gérée par Neon Auth (lecture seule pour nous).
- Supprimer une librairie supprime ses pièces, armoires, étagères, exemplaires, membres et invitations.
- Supprimer un compte supprime ses liens `library_members` ; `created_by` et `added_by` passent à vide.
- **Suppressions refusées par la base** : une pièce qui contient des armoires ; une armoire dont une étagère contient des livres (D-029, migration `20261203150000`) ; une étagère qui contient des livres ou qui n'est pas la dernière de son armoire (D-028). Une armoire sans livre peut être supprimée : ses étagères vides partent avec elle. Seule la suppression de la librairie entière emporte tout son contenu.
- Un livre peut rester sans étagère (`shelf_id` vide) : c'est un choix de rangement, pas une conséquence d'une suppression.
- Une fiche `books` ne peut pas être supprimée tant qu'un exemplaire l'utilise.

## 3. Règles de contenu

- **ISBN** : 13 chiffres (le front convertit les ISBN-10). Unique et **obligatoire** depuis 0.22.0 (contrainte `books_isbn_required`, `NOT VALID` : les anciennes fiches sans ISBN restent).
- **cover_url** : doit commencer par `https://`. Construite par le front avec l'identifiant de couverture Open Library : `https://covers.openlibrary.org/b/id/<cover_i>-M.jpg`. Jamais à partir de l'ISBN.
- **source** : `bnf`, `openlibrary`, `googlebooks`, `web` (fiche vérifiée par l'admin depuis un site sans API, 0.19.0) ou `manual`.
- **width_cm** : obligatoire, supérieur à 0 (la base accepte jusqu'à 10 000, 1 décimale). Le front et les fonctions `create_cabinet` / `set_shelf_count` imposent de 1 à 500 cm, 80 par défaut. **shelf_width_cm** (armoire) : de 1 à 500, 80 par défaut ; c'est la largeur des étagères ajoutées.
- **thickness_cm** : vide = le front estime (pages × 0,006 cm, ou 2,5 cm). Rempli = valeur saisie à la main, prioritaire.
- **shelf_id** vide = livre non rangé (prêté, en attente).
- **sort_order** : rempli automatiquement (dernier + 1 dans le même parent) à la création. Pièces et armoires : modifiable (pas d'écran de réordonnancement pour l'instant). **Étagères : c'est le numéro, toujours continu (1, 2, 3… sans trou) et non modifiable** (§ 3 bis).
- **name** (pièce, armoire) : 1 à 100 caractères après suppression des espaces. Pour une étagère, voir § 3 bis.

## 3 bis. Étagères numérotées (étape 6, migration `20261203150000`)

- **Numéro** : `shelves.sort_order`, de 1 à 30, continu dans l'armoire. Garanti par un index unique `(cabinet_id, sort_order)` et le trigger `shelves_before_insert` : le numéro d'une nouvelle étagère est toujours « dernier + 1 » (la valeur envoyée est ignorée) ; une armoire a 30 étagères au plus (erreur `max_shelves`, SQLSTATE 23514). Un verrou par armoire évite deux numéros identiques en cas d'ajouts simultanés.
- **Nom** : l'interface calcule « Étagère N » / « Shelf N » à partir du numéro et de la langue. La colonne `shelves.name` n'est conservée que pour la version publiée, qui la lit : la base la remplit (« Étagère N », en français) à chaque insertion et mise à jour, quoi qu'on lui envoie. À supprimer quand la racine ne la lit plus.
- **Non modifiable** : ni le numéro ni l'armoire d'une étagère (droits `UPDATE` retirés sur `sort_order` et `cabinet_id`, et trigger `shelves_before_update`). Seule la largeur (`width_cm`) se modifie.
- **Suppression directe** (trigger `shelves_before_delete`) : refusée si l'étagère contient des livres (`not_empty: shelves=N`) ou si ce n'est pas la dernière de l'armoire (`not_last: shelves=N`). Quand l'armoire elle-même est supprimée (cascade), aucun contrôle : l'armoire n'existe déjà plus.
- **`create_cabinet(p_room_id, p_name, p_shelf_count default 5, p_width_cm default 80)`** → identifiant de l'armoire. Crée l'armoire et ses étagères 1 à N, toutes à la largeur commune, en une transaction. Erreurs : `bad_name`, `bad_shelf_count`, `bad_width` (23514), `not_found` (P0002, pièce absente ou d'une autre librairie).
- **`set_shelf_count(p_cabinet_id, p_count)`** : ajoute à la suite (largeur = `cabinets.shelf_width_cm`) ou retire les dernières ; si une étagère à retirer contient des livres, rien n'est retiré et l'erreur est `not_empty: shelves=4,5` (numéros concernés). Mêmes erreurs de bornes (1 à 30) et `not_found`.
- Les deux fonctions s'exécutent avec les droits de l'appelant (la RLS s'applique) ; exécution réservée au rôle `authenticated`. Elles sont appelées par l'appli via `js/data/repo.js` (`createCabinet`, `setShelfCount`).
- **Migration des données** : les étagères existantes de chaque armoire sont renumérotées 1, 2, 3… dans l'ordre `(sort_order, id)` ; les exemplaires (`copies.shelf_id`) pointent sur l'identifiant de l'étagère, donc les livres restent à leur place. La largeur commune d'une armoire existante est la largeur la plus fréquente de ses étagères (80 si elle n'en a pas).
- **Armoire sans étagère** : possible pour une armoire créée avant l'étape 6 (la base n'impose pas de minimum en insertion directe) ; l'appli permet d'en ajouter avec « nombre d'étagères ».

## 4. Sécurité (RLS) en français simple

La RLS est activée sur les 8 tables. La Data API n'expose que le schéma `public` et n'accorde que ce que ces règles autorisent.

**Qui est qui** : une seule fonction, `private.current_user_id()`, lit l'identifiant de la personne connectée. Elle appelle `auth.user_id()` (fournie par Neon, renvoie l'identifiant du JWT en texte) et le convertit en UUID. Toutes les règles passent par elle. Elle est en SECURITY DEFINER car le rôle `authenticated` n'a pas accès au schéma `auth`.

**Visiteur non connecté** (rôle `anonymous`) : aucun accès, à aucune table ni fonction.

**Personne connectée** (rôle `authenticated`) :

- **Librairies** : je vois celles dont je suis membre. Je peux en créer. Seul le propriétaire peut renommer ou supprimer.
- **Membres** : je vois les membres de mes librairies. Le propriétaire peut retirer quelqu'un ; un membre peut partir. Depuis l'étape 8, les rôles ne se modifient plus et une librairie garde toujours son propriétaire (il ne peut ni partir ni être retiré). Personne ne peut s'ajouter soi-même : on entre uniquement par sa librairie personnelle ou par une invitation acceptée.
- **Pièces, armoires, étagères, exemplaires** : tout membre d'une librairie (propriétaire ou non) peut lire, ajouter, modifier et supprimer ce qui s'y trouve. Rien n'est visible d'une autre librairie.
- **Garde-fous** : un exemplaire ne peut être rangé que sur une étagère de sa librairie ; une armoire ou une étagère ne peut pas être déplacée vers une autre librairie ; une pièce ne change pas de librairie ; l'auteur d'un ajout (`added_by`) ne se modifie pas.
- **Suppression d'un emplacement non vide** : refusée par trois triggers `BEFORE DELETE` (`rooms_refuse_delete`, `cabinets_refuse_delete`, `shelves_refuse_delete`, fonction `private.refuse_delete_not_empty()`, SECURITY DEFINER pour voir tout le contenu). Erreur SQLSTATE `23503`, message `not_empty: …`. Le refus ne joue que pour une suppression directe : quand le parent n'existe déjà plus (suppression de la librairie, cascade), la suppression passe. Les clés étrangères `ON DELETE CASCADE` / `SET NULL` ne changent pas.
- **Catalogue `books`** : tout le monde connecté lit et ajoute. Personne n'écrit directement sur une fiche existante : les modifications passent par `update_book` et `save_book_details` (§ 4 ter).
- **Invitations** : seul le propriétaire invite, voit, révoque ou supprime les invitations de sa librairie. La personne invitée voit les invitations en attente adressées à son e-mail, à condition que cet e-mail soit vérifié (`neon_auth."user"."emailVerified"`).

**Accepter une invitation** : le front appelle `accept_invitation(token)`. La fonction vérifie que l'invitation est en attente, a moins de 14 jours et vise l'e-mail vérifié de la personne connectée. Elle ajoute alors la personne comme `member` et passe l'invitation à `accepted`. Un jeton ne sert qu'une fois.

**Droits (GRANT)** : écrits explicitement dans chaque migration. `anonymous` n'a rien. `authenticated` n'a que les colonnes utiles (par exemple, on ne peut pas modifier `library_id` d'une pièce ni `added_by` d'un exemplaire). Pas de `service_role` sur Neon : le propriétaire de la base (`neondb_owner`) contourne la RLS et sert à l'administration.

## 4 bis. Partage entre comptes (étape 8, migration `20261218100000`)

Fonctions appelées par l'appli (`POST <Data API>/rpc/<nom>`), toutes en SECURITY DEFINER, avec leur propre contrôle d'accès. Leurs erreurs commencent par un code stable que l'appli traduit (`forbidden:`, `bad_email:`, `already_member:`, `invitation_invalid:`, `invitation_wrong_email:`, `email_not_verified:`, `owner_cannot_leave:`, `not_found:`).

| Fonction | Qui | Ce qu'elle fait |
|---|---|---|
| `my_libraries()` | tout compte | mes librairies : id, nom, mon rôle, personnelle ou non, nom du propriétaire, nombre de membres (la personnelle d'abord) |
| `library_members_list(librairie)` | membres | nom, e-mail, rôle, « c'est moi » de chaque membre |
| `create_invitation(librairie, e-mail)` | propriétaire | renvoie le jeton du lien ; réutilise une invitation valide pour la même adresse, remplace une expirée ; refuse une adresse déjà membre |
| `invitation_info(jeton)` | tout compte connecté | nom de la librairie et du propriétaire, adresse invitée, état (`pending`, `accepted`, `revoked`, `declined`, `expired`, `member`), adresse qui correspond ou non |
| `my_invitations()` | tout compte | invitations valides adressées à mon e-mail confirmé (affichées sur l'accueil) |
| `accept_invitation(jeton)` | invité | rejoint la librairie comme membre (jeton à usage unique, 14 jours, e-mail confirmé identique) |
| `decline_invitation(jeton)` | invité | invitation `declined` |
| `leave_library(librairie)` | membre | quitte la librairie (refusé au propriétaire) |
| `remove_member(librairie, compte)` | propriétaire | retire un membre |

Autres changements : trigger `library_members_keep_owner` (une librairie garde son propriétaire, sauf suppression de la librairie entière) ; `update` sur `library_members` retiré à `authenticated` ; statut d'invitation `declined` ajouté. Ce que range un membre reste dans la librairie après son départ. Annuler une invitation = la passer à `revoked` (droit existant du propriétaire).

## 4 ter. Base commune des livres (0.22.0, migration `20261223100000`)

- `save_book_details(p_book_id, p_publisher, p_year, p_collection, p_summary, p_summary_source, p_done)` : réponse des catalogues extérieurs. Ne remplit que les champs vides ; `p_done` marque `details_at`, après quoi la fonction ne change plus rien.
- `update_book(p_book_id, p_changes jsonb)` : correction par un utilisateur. `p_changes` ne contient que les champs modifiés (`title`, `authors`, `pages`, `publisher`, `published_year`, `collection`, `summary`). `isbn` n'est accepté que pour une ancienne fiche qui n'en a pas (clé de contrôle vérifiée) ; s'il est déjà connu, l'ancienne fiche est fondue dans la fiche commune.
- Les deux demandent que le compte ait le livre dans une de ses librairies (sinon 42501) et renvoient la fiche à jour.
- `private.book_edits` : une ligne par modification d'une fiche (trigger `books_log_edit`), `changes = {champ: {old, new}}`. Non lisible par l'appli. Dernières modifications : `select e.edited_at, u.name, b.isbn, e.changes from private.book_edits e join public.books b on b.id = e.book_id left join neon_auth."user" u on u.id = e.user_id order by e.id desc limit 50;`
- Test `db/tests/16_shared_book_base.sql`.

## 5. Librairie personnelle

Neon n'autorise pas de trigger sur la table des comptes (D-016). Après chaque connexion, le front appelle :

```
POST <Data API>/rpc/ensure_personal_library   {"p_name": "Ma librairie"}
```

- Si le compte n'a encore créé aucune librairie : elle est créée avec ce nom (dans la langue du téléphone ; vide = « Ma librairie ») et le compte en devient propriétaire.
- Sinon : rien ne change ; la fonction renvoie l'identifiant de sa plus ancienne librairie.
- Appels simultanés sans risque de doublon (verrou par utilisateur).

## 6. Points d'attention

- **Vérification d'e-mail** : doit rester obligatoire dans Neon Auth (code OTP). Elle empêche quelqu'un de créer un compte avec l'adresse d'une autre personne pour voler son invitation.
- **Origine autorisée** : `https://juleseg.github.io` (Neon Auth et CORS de la Data API). À ajuster si l'appli change de domaine ; `localhost` est autorisé par Neon Auth pour le développement, mais pas par le CORS de la Data API.
- **Dernier propriétaire** : rien n'empêche un propriétaire de se retirer de sa propre librairie partagée. Les membres restants gardent l'accès, mais plus personne ne peut inviter ni renommer.
- **Fiche de catalogue erronée** : corrigeable dans l'appli (« Corriger la fiche », § 4 ter).
- **Stockage d'objets** : présent par défaut sur la branche, non utilisé (aucun bucket).

## 7. Dépendances à Neon (test de portabilité)

Le schéma n'utilise ni fonctions Neon, ni Realtime, ni stockage. Il dépend de Neon en trois points seulement :

1. `private.current_user_id()` appelle `auth.user_id()` (extension `pg_session_jwt`).
2. Les clés étrangères vers `neon_auth."user"` (`created_by`, `user_id`, `added_by`) et la lecture de l'e-mail vérifié (`private.current_user_email()`).
3. Les noms de rôles `anonymous` / `authenticated`.

`ensure_personal_library()` est du SQL standard. Changer de fournisseur = réécrire ces trois points ; le reste (tables, règles, GRANT, contraintes) se reprend tel quel.

## 8. Tests

`db/tests/01_rls_two_users.sql` : deux utilisateurs, isolation complète, refus des écritures croisées, accès anonyme refusé, invitation, compte non vérifié. À rejouer après chaque nouvelle migration, avec le propriétaire de la base.

`db/tests/02_refuse_delete_not_empty.sql` : refus de suppression d'une pièce, d'une armoire, d'une étagère non vides ; suppression acceptée des éléments vides ; la cascade de suppression d'une librairie reste possible. Même mode d'emploi que le test 01 (le script annule tout à la fin).

`db/tests/04_sharing.sql` : trois comptes (A propriétaire, B invité, C étranger non confirmé) : invitation (adresse nettoyée, réutilisée, invalide, déjà membre), le propriétaire ne part pas, C ne voit rien et ne peut pas accepter, B voit l'invitation, l'accepte (usage unique), voit les membres, range mais n'invite pas, ne renomme pas, ne retire personne, ne change pas de rôle ; B part (ce qu'il a rangé reste) ; refus, nouvelle invitation, retrait par le propriétaire, invitation expirée remplacée, suppression d'une librairie entière. Il compare aux librairies existantes des comptes (rejouable sur la branche). Il exige que B ait une adresse confirmée : sur la branche `test-migrations`, `b@test.invalid` a été marqué confirmé le 18 décembre 2026 (`update neon_auth."user" set "emailVerified" = true`, branche de test uniquement).

`db/tests/03_shelves_numbering.sql` : création d'une armoire de 4 étagères (numéros 1 à 4, noms, largeur commune), valeurs par défaut (5 étagères, 80 cm), bornes refusées (0, 31, largeur 0 ou 501, nom vide), ajout de 2 étagères, retrait d'une étagère vide, retrait refusé avec le numéro des étagères qui contiennent des livres, suppression directe refusée pour une étagère qui n'est pas la dernière ou qui contient un livre, numéro et nom imposés par la base, maximum de 30, suppression d'une armoire (refusée avec livres, acceptée sans), autre compte refusé. Le test lance `perform auth.user_id()` en premier pour charger l'extension JWT de la session. Les tests 01 et 02 ont été adaptés à la numérotation (numéro non modifiable, armoire avec livre).

`db/tests/10_friend_settings.sql` (0.15.0) et `db/tests/11_shared_cabinets.sql` (0.17.0) : voir les sections correspondantes plus bas.

`db/tests/09_hide_books.sql` (0.14.0) : un livre caché (`copies.hidden_from_friends`) disparaît de `friend_books` et du nombre de livres de `my_friends`, ne peut pas être demandé en prêt, et seul le propriétaire peut le cacher.

**En local** (Postgres nu, Neon simulé par `00_stub_neon.sql`, qui crée aussi les 3 comptes) :

```sh
psql "$LOCAL_DB" -f db/tests/00_stub_neon.sql
for f in db/migrations/*.sql; do psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f "$f"; done
psql "$LOCAL_DB" -f db/tests/01_rls_two_users.sql
```

**Sur une branche Neon** : créer les comptes `a@test.invalid`, `b@test.invalid`, `c@test.invalid` (console > Auth > Users, ou API), appliquer les migrations, puis lancer `01_rls_two_users.sql`. Les comptes créés par la console ont un e-mail non vérifié : la partie « B accepte l'invitation » est alors ignorée (message `IGNORÉ`). Elle est couverte par le test local.

Particularité : sans JWK (simulation par `request.jwt.claims`), le tout premier `auth.user_id()` d'une connexion neuve appelé sous le rôle `authenticated` renvoie NULL. Le script fait donc un appel d'amorçage en propriétaire. La Data API n'est pas concernée (elle valide le vrai JWT).


## Administration (0.9.0)

Les comptes administrateurs (page « Livres introuvables ») sont dans `private.admins`, que l'appli ne peut pas modifier. Pour en ajouter un, avec le propriétaire de la base (sur le NAS : shell du conteneur `db`, `psql -U postgres librairie` ou équivalent) :

```sql
insert into private.admins (user_id)
select id from neon_auth."user" where email = '<adresse du compte>';
```

Dashboard nuagepean (0.16.0) : `POST /auth/admin-token` délivre un jeton de 5 minutes au nom d'un compte de cette table, pour que le dashboard appelle `admin_stats`, `admin_users`, `admin_announce`, `missing_report_list` et `resolve_missing_report` (voir CHANGELOG 0.16.0).

Fonctions ajoutées pour le dashboard (0.17.1, migration `20261221190000`, demande D-librairie-3, serveur du NAS seulement) : `admin_missing_reporters(p_isbn)` (qui a signalé un ISBN), `admin_announcements(p_limit default 50)` (une ligne par annonce envoyée, avec le nombre de destinataires et de lectures), `admin_set_admin(p_user, p_on)` (nommer ou retirer un administrateur depuis le dashboard ; refus avec `hint` `self`, `last_admin` ou `gone`). Test `db/tests/12_admin_dashboard.sql`. Signatures exactes : contrat `contrats/librairie.md` du dépôt juleseg/dashboard.

Livre retrouvé (0.18.0, migration `20261221200000`) : `admin_book_found(p_isbn, p_title, p_authors, p_cover_url, p_pages, p_source)`, appelée par le dashboard quand l'admin valide une fiche trouvée pour un ISBN signalé. Crée la fiche ou complète une fiche `manual`, ajoute un exemplaire non rangé dans la librairie personnelle de chaque signaleur qui ne l'a pas déjà, marque les signalements traités, notifie (`book_found`). Renvoie le nombre de comptes où le livre a été ajouté. Test `db/tests/13_book_found.sql`.

Catalogues interrogés à chaque scan : BnF (SRU `catalogue.bnf.fr/api/SRU`, CORS ouvert, sans clé), Open Library, Google Books (sans clé, quota limité). Autres catalogues étudiés, non branchés : Sudoc (bibliothèques universitaires, bon complément pour les livres français), ISBNdb (payant), Electre/Dilicom (professionnels, payants), Decitre, Fnac, Amazon (pas d'API ouverte).

Modérateurs (0.20.0, migration `20261221230000`) : table `private.moderators` (comme `private.admins`). Un modérateur traite les livres introuvables depuis le dashboard : `missing_report_list`, `resolve_missing_report`, `admin_missing_reporters`, `admin_book_found` (contrôle `private.is_staff()` = admin ou modérateur). Tout le reste (comptes, statistiques, annonces, admins, modérateurs) reste aux administrateurs. `admin_my_role()` renvoie `admin`, `moderator` ou null ; `admin_set_moderator(p_user, p_on)` et `admin_moderators()` sont réservées aux admins. `/auth/admin-token` donne aussi un jeton aux modérateurs et renvoie `role`. Test `db/tests/15_moderators.sql`.

## Amis, prêts et notifications (0.11.0, migration `20261220100000`)

Demande de Jules : rester très simple. Aucune de ces tables n'est lisible directement : tout passe par des fonctions `security definer` qui vérifient les droits (test `db/tests/06_friends_loans.sql`).

| Table | Rôle |
|---|---|
| `friendships` | demande d'ami par e-mail (`addressee_email`), même sans compte ; `addressee` rempli quand le compte existe ou à l'acceptation ; `status` pending / accepted |
| `cabinets.hidden_from_friends` | meuble caché : ni lui ni ses livres ne sont visibles des amis |
| `copies.hidden_from_friends` | livre caché (0.14.0, migration `20261221100000`) : invisible des amis même dans un meuble visible |
| `loans` | prêt d'un exemplaire à un ami (`borrower`) ou à quelqu'un sans compte (`borrower_name` seul). L'exemplaire **garde son étagère et sa place** : prêté, il est seulement masqué des étagères par l'appli ; au retour il réapparaît où il était. Un seul prêt ouvert par exemplaire |
| `loan_requests` | « Je peux te l'emprunter ? » d'un ami au propriétaire de la bibliothèque ; accepter crée le prêt |
| `notifications` | notifications dans l'appli (pas d'e-mail) ; effacées après 180 jours une fois lues |
| `reads` | « Lu » : une ligne par compte et par livre, privée |

Ce que voit un ami : les bibliothèques dont l'autre est **propriétaire**, sauf les meubles cachés ; les livres non rangés sont visibles. Lecture seule.

Fonctions : `add_friend`, `my_friends`, `answer_friend`, `remove_friend`, `friend_shelves`, `friend_books`, `lend_copy`, `return_loan`, `ask_return` (une fois par jour au plus), `library_loans`, `my_borrowed`, `request_loan`, `my_loan_requests`, `answer_loan_request`, `my_notifications`, `unread_count`, `mark_notifications_read`, `my_reads`, `set_read`. Administration : `admin_users` (chiffres seulement, jamais la liste des livres d'un compte), `admin_stats`, `admin_announce` (notification à tous les comptes).

Depuis 0.25.0 (migration `20261227220000`, test `db/tests/18_loans_outside.sql`) : `loans.note` (500 caractères, prêts hors appli seulement), `lend_copy(…, p_note)`, `update_loan(prêt, nom, note)`, `my_loan_names()` ; `library_loans` renvoie aussi `note` et `can_manage`. Pour un prêt hors appli (`borrower` null), `private.manages_loan` limite le nom, la note, la correction et le retour à la personne à qui est le livre (`copies.added_by`) et à celle qui a noté le prêt (`lender`).

## Pseudo et code ami (0.12.0, migration `20261220160000`)

`profiles` : un code ami par compte (8 caractères sans 0/O/1/I/L, créé au premier appel de `my_profile`) et un pseudo facultatif (`set_username`, 3 à 20 caractères `[a-z0-9_.]`), tous deux uniques. `add_friend` accepte un e-mail, un pseudo ou un code ; par pseudo ou code, `user_not_found` si personne ne l'a. `friendships.addressee_email` est vide pour une demande par pseudo ou code ; `my_friends` ne renvoie l'e-mail que pour une demande que l'on a faite soi-même par e-mail.

## Notifications sur le téléphone (0.13.0, migration `20261220180000`)

- `private.vapid` : une seule ligne, la paire de clés VAPID du serveur, créée par le service de comptes au premier démarrage. Jamais lisible par l'appli, sauf la clé publique via `push_public_key()`.
- `public.push_subscriptions` : un abonnement par appareil (`endpoint` fourni par le navigateur, clés `p256dh` et `auth`, langue `fr`/`en`). RLS sans droits : seulement `save_push_subscription(endpoint, p256dh, auth, lang)` (l'appareil passe au compte connecté) et `delete_push_subscription(endpoint)` (seulement le sien).
- Déclencheur `notifications_push` sur `public.notifications` : `pg_notify('librairie_push', id)` pour chaque notification, même sans appareil abonné (depuis 0.29.0). Le service de comptes écoute ce canal, demande au dashboard si la personne la veut (`server/auth/src/notifs.mjs`), compose le texte (FR/EN) et envoie ; réponses 404/410 : abonnement effacé.
- Sur Neon (GitHub Pages) : rien n'écoute et `push_public_key()` renvoie null ; l'appli n'affiche pas l'option.

## Réglages des amis (0.15.0, migration `20261221140000`)

- `profiles.share_books` (vrai par défaut) : faux = `friend_shelves`, `friend_books` ne renvoient rien, `my_friends.books` vaut 0, `request_loan` répond `not_found`.
- `profiles.allow_requests` (vrai par défaut) : faux = `request_loan` répond `requests_off` ; `my_friends.asks_ok` le dit à l'avance.
- `set_friend_settings(p_share_books, p_allow_requests)` (null = inchangé) ; `my_profile()` renvoie aussi les deux réglages.

## Meubles partagés (0.17.0, migration `20261221160000`)

- Un **lieu partagé** est une librairie ordinaire avec `libraries.shared_space = true`, nommée « A & B », dont les membres sont les personnes qui partagent. Le partage de librairie (étape 8) fait donc tout le travail de droits : chaque membre lit et écrit les meubles et livres du lieu.
- `share_cabinet(p_cabinet_id, p_friend)` : réservé à un membre propriétaire du meuble, ami obligatoire. Trouve ou crée le lieu partagé avec cet ami, déplace le meuble dans une pièce du même nom (`private.move_cabinet`, qui lève `keep_same_library` le temps du déplacement via `librairie.moving`), garde l'origine dans `cabinets.shared_from`, ajoute l'ami comme membre et le prévient (`shared_with_you`). `share_room` fait de même pour tous les meubles d'une pièce.
- `copies.added_by` dit à qui est un livre. `lend_copy` prévient `added_by` quand quelqu'un d'autre prête son livre (`lent_your_book`).
- `unshare_cabinet(p_cabinet_id)` : le meuble revient dans `shared_from` (ou dans ma librairie personnelle) ; les exemplaires des autres repartent dans leur librairie personnelle, sans étagère ; le lieu est supprimé quand il n'a plus de meuble.
- `private.visible_library_ids(user)` = librairies possédées + lieux partagés dont il est membre : base de `friend_shelves`, `friend_books`, `my_friends`, `request_loan` (la demande va au membre ami du demandeur qui accepte les demandes).
- `my_libraries()` renvoie aussi `shared_space` et `shared_with` (noms des autres membres). Le front affiche les lieux partagés fusionnés dans « Ma maison », jamais comme librairie active.
- Test `db/tests/11_shared_cabinets.sql` (comptes a, b et D ami de B seulement).

## Partage simplifié (0.24.0, migration `20261227100000`)

- `share_with(p_friend, p_cabinet)` et `stop_sharing(p_user, p_cabinet)` : réservés au propriétaire ; `p_cabinet` null = toute la maison. `leave_sharing(p_host, p_cabinet)` : l'invité part. `my_sharing()` : une ligne par personne et par maison (`cabinet_id` null) ou meuble partagé à part.
- `private.settle_cabinet(meuble, personnes)` place un meuble là où exactement ces personnes le voient : la maison du propriétaire ou un lieu partagé qui a ces membres-là. Les livres de ceux qui partent retournent chez eux, sans étagère.
- `share_cabinet`, `unshare_cabinet` et `remove_friend` : mêmes signatures, nouvelles règles ; `remove_friend` arrête aussi les partages.
- `share_links` : liens d'invitation, sans accès direct (RLS sans politique). `create_share_link(p_scope, p_cabinet)` (`friend`, `home` ou `cabinet` ; 50 par jour) renvoie un code de 10 caractères ; `share_link_info(p_code)` est lisible sans compte (nom de l'invitant, meuble, quelques couvertures, état) ; `accept_share_link(p_code)` crée l'amitié et le partage, une seule fois, pendant 7 jours. Notification `link_accepted`.
- Test `db/tests/17_simple_sharing.sql`.

## Amis communs nuagepean (0.26.0, migration `20261228100000`)

Appelées par le service de comptes seulement (`server/auth/src/amis.mjs`), fermées à l'API. Test : `db/tests/19_nuage_friends.sql`.

- `private.nuage_friends (a, b, depuis, applied_at)` : amitiés du dashboard déjà reprises, `a < b` ; une ligne reste après un retrait dans la Librairie, pour ne pas recréer l'amitié.
- `private.nuage_user(sub)` : compte relié (`neon_auth.account`, `providerId = 'nuagepean'`), ou null.
- `private.nuage_sync(amis, retires)` → `(created, removed)` : défait les amitiés plus anciennes que leur retrait (et les partages, comme `remove_friend`), puis crée celles pas encore reprises. Une paire dont un compte n'est pas relié est ignorée sans être notée.
- `private.nuage_pairs()` → `(a, b)` : amitiés acceptées entre comptes reliés, envoyées au dashboard.
