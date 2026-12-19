# La Librairie sur le TrueNAS

Tout tourne sur le NAS : l'appli, les comptes et la base. Une seule adresse HTTPS publique, fournie par Tailscale Funnel (gratuit, sans nom de domaine ni port ouvert sur la box). Remplace `MIGRATION-SERVEUR.md` (même cible, version prête à l'emploi).

## Ce qui tourne (`server/compose.yaml`)

| Service | Image | Rôle |
|---|---|---|
| `source` | `alpine/git` | copie le dépôt GitHub public à chaque démarrage (appli, migrations, service de comptes) |
| `db` | `postgres:18-alpine` | la base, dans `${DATA_DIR}/db` sur le pool |
| `auth` | `node:22-alpine` + `server/auth/` | comptes (Better Auth, comme Neon Auth) ; applique `db/migrations/` au démarrage |
| `rest` | `postgrest/postgrest` | API de données (comme la Data API de Neon), protégée par la RLS |
| `web` | `caddy:2-alpine` | sert l'appli, relaie `/auth/*` et `/rest/v1/*` ; port 8480 sur le réseau local |
| `tunnel` | `tailscale/tailscale` | publie `https://librairie.<tailnet>.ts.net` |

Le front ne change pas : `js/config.js` prend Neon sur `juleseg.github.io` et le serveur partout ailleurs. Le SDK de `vendor/neon.js` parle à Better Auth comme à Neon Auth (mêmes routes, JWT dans l'en-tête `set-auth-jwt`).

Mise à jour de l'appli : pousser sur `main`, puis redémarrer l'app sur le TrueNAS (le service `source` recopie le dépôt ; les nouvelles migrations s'appliquent toutes seules).

## Réglages (variables à remplacer dans le YAML)

| Variable | Exemple | Note |
|---|---|---|
| `DATA_DIR` | `/mnt/tank/apps/librairie` | dataset du pool (sauvegardé par les instantanés TrueNAS) |
| `PUBLIC_URL` | `https://librairie.tail1234.ts.net` | adresse donnée par Tailscale, sans `/` final |
| `POSTGRES_PASSWORD`, `AUTHENTICATOR_PASSWORD`, `BETTER_AUTH_SECRET` | 32 caractères au hasard chacun | `openssl rand -hex 32` |
| `TS_AUTHKEY` | `tskey-auth-…` | clé Tailscale (Settings > Keys), réutilisable non, éphémère non |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | `smtp.gmail.com`, `465`, adresse Gmail, mot de passe d'application | envoi des codes à 6 chiffres ; sans SMTP, les codes ne vont que dans le journal de `auth` |
| `IMPORT_FROM_NEON_URL` | adresse Postgres de Neon | bascule seulement ; à vider ensuite |

## Installation

1. Tailscale : créer un compte (gratuit), activer **MagicDNS** et **HTTPS** (DNS > HTTPS Certificates), autoriser **Funnel** dans la politique d'accès (`nodeAttrs` avec `funnel`), puis créer une clé d'authentification.
2. TrueNAS : créer le dataset `DATA_DIR` (Datasets > Add Dataset), avec ses sous-dossiers `db` et `tailscale`.
3. Apps > Discover Apps > ⋮ > **Install via YAML** : nom `librairie`, coller `server/compose.yaml` avec les valeurs ci-dessus, *Save*.
4. Premier démarrage : `auth` crée les tables, applique les migrations et, si `IMPORT_FROM_NEON_URL` est rempli, recopie Neon (comptes avec leurs mots de passe, librairies, rangement, livres, invitations). Journal : Apps > librairie > `auth` > Logs.
5. Vérifier sur le réseau local `http://<ip-du-nas>:8480/` (l'écran de connexion s'affiche), puis l'adresse publique sur le téléphone.

## Bascule depuis Neon

1. Rien à faire côté comptes : les mots de passe hachés par Neon Auth (scrypt de Better Auth) sont repris tels quels. « Mot de passe oublié » reste possible.
2. L'import ne tourne que si la base du NAS est vide. Pour le refaire : arrêter l'app, vider `DATA_DIR/db`, relancer.
3. Pendant l'essai, GitHub Pages + Neon restent en service : ne pas ajouter de livres des deux côtés, Neon n'est pas resynchronisé.
4. Quand tout marche sur le NAS : vider `IMPORT_FROM_NEON_URL`, installer l'appli depuis la nouvelle adresse sur le téléphone, puis garder Neon une semaine avant de le supprimer.

## Essai en local (fait avant la bascule)

Postgres 16 local, `server/auth` (Node 22), PostgREST 14.9 et Caddy 2.10 avec `server/Caddyfile` : création de compte avec code, librairie personnelle, pièce, armoire de 3 étagères, livre, exemplaire rangé, Mes livres, invitation, rechargement de page (session gardée), déconnexion, mauvais mot de passe, mot de passe oublié. Import testé d'une base vers une autre : mêmes nombres de lignes et mêmes empreintes de mots de passe, connexion acceptée sur la copie.

## Après

- Sauvegarde : instantanés périodiques du dataset dans TrueNAS (Data Protection > Periodic Snapshot Tasks, quotidien, 30 jours) et, pour un export logique, `BACKUP.md` § 4 avec `docker exec` sur `db`.
- Mises à jour des images : changer les numéros de version dans le YAML de l'app, une fois par mois, après un instantané.
