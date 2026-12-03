# Base de données — Librairie Virtuelle

Postgres 18 sur Neon (projet `librairie`, Francfort), avec Neon Auth et la Data API. Tout le schéma est dans `db/migrations/`, à appliquer dans l'ordre des noms de fichiers. Rien n'est créé à la main dans la console.

Branches Neon : `main` (production) et `test-migrations` (essais, avec 3 comptes de test).

## 1. Tables

| Table | Rôle | Colonnes |
|---|---|---|
| `libraries` | Une librairie (un foyer) | id, name, created_by, created_at |
| `library_members` | Qui a accès à quelle librairie | library_id, user_id, role (`owner` ou `member`), created_at |
| `rooms` | Pièces | id, library_id, name, sort_order |
| `cabinets` | Armoires | id, room_id, name, sort_order |
| `shelves` | Étagères | id, cabinet_id, name, width_cm, sort_order |
| `books` | Catalogue commun (une fiche par ISBN) | id, isbn, title, authors, cover_url, pages, source, created_at |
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
- **Une pièce, une armoire ou une étagère non vide ne peut pas être supprimée** (pièce avec armoires, armoire avec étagères, étagère avec livres) : la base refuse (D-021, migration `20261203080000`). Il faut vider de bas en haut : livres, puis étagères, puis armoires, puis pièce. Seule la suppression de la librairie entière emporte tout son contenu.
- Un livre peut rester sans étagère (`shelf_id` vide) : c'est un choix de rangement, pas une conséquence d'une suppression.
- Une fiche `books` ne peut pas être supprimée tant qu'un exemplaire l'utilise.

## 3. Règles de contenu

- **ISBN** : 13 chiffres (le front convertit les ISBN-10). Facultatif pour un livre saisi à la main sans code-barres. Unique.
- **cover_url** : doit commencer par `https://`. Construite par le front avec l'identifiant de couverture Open Library : `https://covers.openlibrary.org/b/id/<cover_i>-M.jpg`. Jamais à partir de l'ISBN.
- **source** : `openlibrary`, `googlebooks` ou `manual`.
- **width_cm** : obligatoire, supérieur à 0 (la base accepte jusqu'à 10 000, 1 décimale). Le front impose de 1 à 500 cm, 80 par défaut.
- **thickness_cm** : vide = le front estime (pages × 0,006 cm, ou 2,5 cm). Rempli = valeur saisie à la main, prioritaire.
- **shelf_id** vide = livre non rangé (prêté, en attente).
- **sort_order** : rempli automatiquement (dernier + 1 dans le même parent) à la création, modifiable ensuite (pas d'écran de réordonnancement pour l'instant).
- **name** (pièce, armoire, étagère) : 1 à 100 caractères après suppression des espaces.

## 4. Sécurité (RLS) en français simple

La RLS est activée sur les 8 tables. La Data API n'expose que le schéma `public` et n'accorde que ce que ces règles autorisent.

**Qui est qui** : une seule fonction, `private.current_user_id()`, lit l'identifiant de la personne connectée. Elle appelle `auth.user_id()` (fournie par Neon, renvoie l'identifiant du JWT en texte) et le convertit en UUID. Toutes les règles passent par elle. Elle est en SECURITY DEFINER car le rôle `authenticated` n'a pas accès au schéma `auth`.

**Visiteur non connecté** (rôle `anonymous`) : aucun accès, à aucune table ni fonction.

**Personne connectée** (rôle `authenticated`) :

- **Librairies** : je vois celles dont je suis membre. Je peux en créer. Seul le propriétaire peut renommer ou supprimer.
- **Membres** : je vois les membres de mes librairies. Le propriétaire peut changer un rôle ou retirer quelqu'un ; un membre peut partir. Personne ne peut s'ajouter soi-même : on entre uniquement par sa librairie personnelle ou par une invitation acceptée.
- **Pièces, armoires, étagères, exemplaires** : tout membre d'une librairie (propriétaire ou non) peut lire, ajouter, modifier et supprimer ce qui s'y trouve. Rien n'est visible d'une autre librairie.
- **Garde-fous** : un exemplaire ne peut être rangé que sur une étagère de sa librairie ; une armoire ou une étagère ne peut pas être déplacée vers une autre librairie ; une pièce ne change pas de librairie ; l'auteur d'un ajout (`added_by`) ne se modifie pas.
- **Suppression d'un emplacement non vide** : refusée par trois triggers `BEFORE DELETE` (`rooms_refuse_delete`, `cabinets_refuse_delete`, `shelves_refuse_delete`, fonction `private.refuse_delete_not_empty()`, SECURITY DEFINER pour voir tout le contenu). Erreur SQLSTATE `23503`, message `not_empty: …`. Le refus ne joue que pour une suppression directe : quand le parent n'existe déjà plus (suppression de la librairie, cascade), la suppression passe. Les clés étrangères `ON DELETE CASCADE` / `SET NULL` ne changent pas.
- **Catalogue `books`** : tout le monde connecté lit et ajoute. Personne ne modifie ni ne supprime.
- **Invitations** : seul le propriétaire invite, voit, révoque ou supprime les invitations de sa librairie. La personne invitée voit les invitations en attente adressées à son e-mail, à condition que cet e-mail soit vérifié (`neon_auth."user"."emailVerified"`).

**Accepter une invitation** : le front appelle `accept_invitation(token)`. La fonction vérifie que l'invitation est en attente, a moins de 14 jours et vise l'e-mail vérifié de la personne connectée. Elle ajoute alors la personne comme `member` et passe l'invitation à `accepted`. Un jeton ne sert qu'une fois.

**Droits (GRANT)** : écrits explicitement dans chaque migration. `anonymous` n'a rien. `authenticated` n'a que les colonnes utiles (par exemple, on ne peut pas modifier `library_id` d'une pièce ni `added_by` d'un exemplaire). Pas de `service_role` sur Neon : le propriétaire de la base (`neondb_owner`) contourne la RLS et sert à l'administration.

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
- **Fiche de catalogue erronée** : corrigeable seulement depuis l'éditeur SQL de la console Neon.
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

**En local** (Postgres nu, Neon simulé par `00_stub_neon.sql`, qui crée aussi les 3 comptes) :

```sh
psql "$LOCAL_DB" -f db/tests/00_stub_neon.sql
for f in db/migrations/*.sql; do psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f "$f"; done
psql "$LOCAL_DB" -f db/tests/01_rls_two_users.sql
```

**Sur une branche Neon** : créer les comptes `a@test.invalid`, `b@test.invalid`, `c@test.invalid` (console > Auth > Users, ou API), appliquer les migrations, puis lancer `01_rls_two_users.sql`. Les comptes créés par la console ont un e-mail non vérifié : la partie « B accepte l'invitation » est alors ignorée (message `IGNORÉ`). Elle est couverte par le test local.

Particularité : sans JWK (simulation par `request.jwt.claims`), le tout premier `auth.user_id()` d'une connexion neuve appelé sous le rôle `authenticated` renvoie NULL. Le script fait donc un appel d'amorçage en propriétaire. La Data API n'est pas concernée (elle valide le vrai JWT).
