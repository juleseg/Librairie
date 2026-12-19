# Passer sur le serveur dédié — procédure pas à pas

> Depuis le 19 décembre 2026, la version prête à l'emploi pour le TrueNAS est dans `docs/TRUENAS.md` et `server/` (tunnel Tailscale au lieu de Cloudflare, mots de passe repris sans réinitialisation). Ce document reste la référence générale.

Cible retenue (`MIGRATION.md` § 1, option A) : **Postgres + PostgREST + Better Auth** sur le serveur, derrière un tunnel HTTPS. Le front ne change que dans `js/config.js` et `js/data/neon-repo.js`. Compter une demi-journée, puis une semaine de fonctionnement en parallèle avant de couper Neon.

## 0. Avant de commencer

- Le serveur : Linux (Debian ou Ubuntu), 1 Go de mémoire suffit, Docker et Docker Compose installés.
- Un nom de domaine (par exemple `librairie.mon-domaine.fr`) géré chez Cloudflare (gratuit), pour le tunnel et le certificat HTTPS.
- Un compte d'envoi d'e-mails (par exemple Brevo ou Resend, offre gratuite) pour les codes à 6 chiffres.
- Prévenir les membres : ils devront choisir un nouveau mot de passe (§ 6).

## 1. Sauvegarde de départ

1. Console Neon > branche `main` > *Snapshot* (instantané manuel).
2. Export complet avec le script de `BACKUP.md` § 4 : fichier `librairie-AAAA-MM-JJ.dump`.
3. Vérifier la restauration à blanc sur un Postgres local (`BACKUP.md` § 6 et 7).

## 2. Installer les services

Un fichier `docker-compose.yml` sur le serveur, avec quatre services :

| Service | Image | Rôle |
|---|---|---|
| `db` | `postgres:18` | la base (volume persistant `/var/lib/postgresql/data`) |
| `rest` | `postgrest/postgrest` | remplace la Data API : `PGRST_DB_SCHEMAS=public`, `PGRST_DB_ANON_ROLE=anonymous`, `PGRST_JWT_SECRET` = clé publique JWKS de Better Auth |
| `auth` | petit service Node avec `better-auth` + plugins `emailOTP` et `jwt` | remplace Neon Auth (inscription, code à 6 chiffres, mot de passe oublié, jetons JWT) |
| `tunnel` | `cloudflare/cloudflared` | publie `https://librairie.mon-domaine.fr` sans ouvrir de port sur la box |

Le tunnel envoie `/auth/*` vers `auth` et `/rest/v1/*` vers `rest`. Les mots de passe et clés vont dans un fichier `.env` sur le serveur (droits 600), jamais dans Git.

## 3. Recréer la base

1. Créer les rôles : `anonymous` et `authenticated` (NOLOGIN), et un rôle `authenticator` (LOGIN) qui peut prendre les deux ; c'est celui de PostgREST.
2. Créer le schéma des comptes de Better Auth (ses migrations créent `user`, `session`, `account`, `verification`). Le placer dans un schéma `neon_auth` pour garder les clés étrangères telles quelles, ou adapter les trois références listées au § 4.
3. Créer `auth.user_id()` : renvoie le `sub` du JWT (`current_setting('request.jwt.claims', true)::jsonb ->> 'sub'`), exactement comme `db/tests/00_stub_neon.sql`.
4. Appliquer `db/migrations/*.sql` dans l'ordre.
5. Restaurer les données : `pg_restore --data-only --schema=public` puis les comptes (`neon_auth."user"` : id, name, email, emailVerified) en gardant **les mêmes identifiants** : toutes les librairies et tous les livres restent rattachés.
6. Lancer `db/tests/01` à `04` sur une base de test : ils doivent tous passer.

## 4. Les trois points propres à Neon (`MIGRATION.md` § 4)

1. `private.current_user_id()` : inchangée si `auth.user_id()` existe (§ 3.3).
2. La table des comptes `neon_auth."user"` : clés étrangères (`libraries`, `library_members`, `copies`), `private.current_user_email()`, et depuis l'étape 8 `private.display_name()`, `library_members_list()`, `create_invitation()`.
3. Les rôles `anonymous` / `authenticated` : recréés au § 3.1.

## 5. Brancher le front

1. `js/config.js` : `AUTH_URL = 'https://librairie.mon-domaine.fr/auth'`, `DATA_API_URL = 'https://librairie.mon-domaine.fr/rest/v1'`.
2. `js/data/neon-repo.js` : remplacer `createClient` de Neon par le client `better-auth` (même méthodes : `signUp.email`, `signIn.email`, `emailOtp.*`, `getSession`) et `@supabase/postgrest-js` pour `from()` / `rpc()` avec le JWT en en-tête. Les signatures de `neon` restent identiques : aucun autre fichier ne change.
3. Better Auth : origine de confiance = l'adresse du front ; PostgREST : CORS pour la même origine.
4. Clé Google Books : ajouter le nouveau domaine dans les restrictions (si le front change d'adresse).
5. Tester d'abord dans `preview/` (méthode habituelle), avec le test complet de `DEPLOY.md` § 3 à 3 sexies.

## 6. Bascule

1. Annoncer une heure de bascule ; pendant 30 minutes, ne plus scanner.
2. Nouvel export Neon, restauration sur le serveur (§ 3.5).
3. Publier le front pointant vers le serveur (racine).
4. Chaque membre fait « Mot de passe oublié » : les mots de passe hachés par Neon Auth ne sont pas garantis compatibles.
5. Garder Neon intact une semaine (lecture seule), puis le supprimer.

## 7. Après la bascule

- Sauvegarde quotidienne : le script de `BACKUP.md` en tâche `cron` à 3 h, copie hors du serveur (disque externe ou stockage en ligne), 30 jours gardés.
- Mises à jour : `docker compose pull && docker compose up -d` une fois par mois, après une sauvegarde.
- Surveillance : une alerte si `https://librairie.mon-domaine.fr/rest/v1/` ne répond plus (par exemple UptimeRobot, gratuit).
