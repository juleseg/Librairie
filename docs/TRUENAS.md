# La Librairie sur le TrueNAS

Tout tourne sur le NAS : l'appli, les comptes et la base. Une seule adresse HTTPS publique, **https://librairie.nuagepean.fr**, fournie par le tunnel Cloudflare « truenas » déjà en place (app cloudflared du NAS, comme pour Vocab). Version prête à l'emploi de `MIGRATION-SERVEUR.md`.

Le NAS (i3-530, 8 Go) fait aussi tourner Vocab : Postgres est réglé petit (64 Mo de cache, 30 connexions) et le service de comptes limité à 128 Mo.

## Ce qui tourne (`server/compose.yaml`)

| Service | Image | Rôle |
|---|---|---|
| `source` | `alpine/git` | copie le dépôt GitHub public à chaque démarrage (appli, migrations, service de comptes) |
| `db` | `postgres:18-alpine` | la base, dans `${DATA_DIR}/db` sur le pool |
| `auth` | `node:22-alpine` + `server/auth/` | comptes (Better Auth, comme Neon Auth) ; applique `db/migrations/` au démarrage |
| `rest` | `postgrest/postgrest` | API de données (comme la Data API de Neon), protégée par la RLS |
| `web` | `caddy:2-alpine` | sert l'appli, relaie `/auth/*` et `/rest/v1/*` ; port 8480 du NAS, cible du tunnel |

Aucun autre port n'est publié : Postgres, PostgREST et le service de comptes ne sont joignables qu'entre conteneurs (pas de conflit avec la pile de Vocab).

Le front ne change pas : `js/config.js` prend Neon sur `juleseg.github.io` et le serveur partout ailleurs. Le SDK de `vendor/neon.js` parle à Better Auth comme à Neon Auth (mêmes routes, JWT dans l'en-tête `set-auth-jwt`).

Mise à jour de l'appli : pousser sur `main`, puis redémarrer l'app sur le TrueNAS (le service `source` recopie le dépôt ; les nouvelles migrations s'appliquent toutes seules).

## Réglages

Le YAML ne contient aucun mot de passe interne : le service `secrets` les tire au sort au premier démarrage dans `/mnt/MainPool/apps/librairie/secrets` (Postgres, rôle `authenticator` de PostgREST, clé de Better Auth). Les garder : les effacer rend la base inaccessible.

À saisir dans *Modifier* de l'app, service `auth` :

| Variable | Valeur | Note |
|---|---|---|
| `SMTP_PASS` | mot de passe d'application Gmail de `nuagepean@gmail.com` | compte Google > Sécurité > Validation en deux étapes > Mots de passe des applications ; vide = codes seulement dans le journal |
| `IMPORT_FROM_NEON_URL` | adresse Postgres de Neon (console Neon > *Connect*) | bascule seulement ; à vider ensuite |

`PUBLIC_URL` vaut `https://librairie.nuagepean.fr` (ancre `x-public-url` en tête du YAML).

## Connexion unique (dashboard nuagepean)

Le dashboard https://dashboard.nuagepean.fr est le fournisseur d'identité (D-039). Côté dashboard : *Administration › Applis › Librairie › Connexion unique*, URL de retour **`https://librairie.nuagepean.fr/auth/callback/nuagepean`**. Il donne un `client_id` et un `client_secret`, à poser dans le dossier des secrets sans que le secret s'affiche (shell du TrueNAS, *System › Shell*) :

```sh
cd /mnt/MainPool/apps/librairie/secrets
printf 'client_id : '; read -r CID
printf '%s' "$CID" | sudo tee nuage_oidc_client_id >/dev/null
stty -echo; printf 'client_secret (ne s affiche pas) : '; read -r CSEC; stty echo; echo
printf '%s' "$CSEC" | sudo tee nuage_oidc_client_secret >/dev/null; unset CID CSEC
sudo chmod 600 nuage_oidc_client_id nuage_oidc_client_secret
# secret partagé pour l'admin du dashboard (créé aussi par le service « secrets » du YAML à jour)
sudo sh -c 'umask 077; [ -s dashboard_admin_secret ] || head -c 32 /dev/urandom | od -An -tx1 | tr -d " \n" > dashboard_admin_secret'
sudo ls -l
```

Puis redémarrer l'app (*Apps › librairie › Redémarrer*) : le journal de `auth` affiche `connexion via nuagepean : activée`. Sans ces fichiers, l'appli marche comme avant (pas de bouton). Pour couper : effacer les deux fichiers `nuage_oidc_*` et redémarrer.

## Clé Google Books (0.18.1)

Sans clé, Google Books répond « quota dépassé ». La clé est une **clé de navigateur** (elle part dans les requêtes du téléphone), donc restreinte chez Google : *Restrictions d'application* = sites web `https://librairie.nuagepean.fr/*` ; *Restrictions d'API* = Books API seulement. Elle n'est jamais dans Git : le serveur la lit dans `secrets/google_books_key` et la donne au front par `GET /auth/client-config`. Pose-la sans qu'elle s'affiche (shell du TrueNAS) :

```sh
cd /mnt/MainPool/apps/librairie/secrets
stty -echo; printf 'clé Google Books (ne s affiche pas) : '; read -r GK; stty echo; echo
printf '%s' "$GK" | sudo tee google_books_key >/dev/null; unset GK
sudo chmod 600 google_books_key
```

Puis redémarrer l'app : le journal de `auth` affiche `clé Google Books : présente`. Pour couper : effacer le fichier et redémarrer.

## Journal du dashboard (0.19.0)

Le service `auth` envoie ses événements (inscriptions, erreurs, échecs d'e-mail ou de push, migrations…) au journal du dashboard nuagepean, avec la clé d'API de la Librairie (dashboard : *Administration › Applis › Librairie › Clé d'API*). Pose-la sans qu'elle s'affiche (shell du TrueNAS, en root) :

```sh
cd /mnt/MainPool/apps/librairie/secrets
stty -echo; printf 'clé d API du dashboard (ne s affiche pas) : '; read -r K; stty echo; echo
printf '%s' "$K" > dashboard_api_key; unset K; chmod 600 dashboard_api_key
```

Puis redémarrer l'app : le journal de `auth` affiche `journal du dashboard : activé`. Les événements se lisent dans le dashboard, *Administration › Journal*, filtre Applis + Librairie. Pour couper : effacer le fichier et redémarrer.

## Installation

1. Cloudflare : Zero Trust > Networks > Tunnels > « truenas » > *Public Hostname* > ajouter `librairie.nuagepean.fr` → `HTTP` `192.168.1.159:8480`.
2. TrueNAS : créer le dataset `MainPool/apps/librairie` (Datasets > Add Dataset), avec les sous-dossiers `db` et `secrets`.
3. Applications > Découvrir des applications > ⋮ > **Installer via YAML** : nom `librairie`, coller `server/compose.yaml`, *Enregistrer*.
4. Premier démarrage : `auth` crée les tables, applique les migrations et, si `IMPORT_FROM_NEON_URL` est rempli, recopie Neon (comptes avec leurs mots de passe, librairies, rangement, livres, invitations). Journal : Apps > librairie > `auth` > Logs.
5. Vérifier sur le réseau local `http://192.168.1.159:8480/` (l'écran de connexion s'affiche), puis l'adresse publique sur le téléphone.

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
