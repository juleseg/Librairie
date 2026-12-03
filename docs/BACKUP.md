# Sauvegarde de la base — Librairie Virtuelle

Projet Neon `librairie` (offre gratuite, Francfort). Neon garde un historique court et permet un instantané ; une copie hors de Neon reste nécessaire.

## 1. Ce que Neon fait déjà (offre gratuite)

- **Restauration instantanée** : retour de la branche à n'importe quel moment des **6 dernières heures** (limité à 1 Go de modifications), depuis la console. Utile après une mauvaise manipulation, inutile pour un incident découvert le lendemain.
- **Instantané (snapshot)** : **1 instantané manuel** possible. Le prendre avant chaque nouvelle migration, en remplaçant le précédent. Les sauvegardes planifiées ne sont pas disponibles sur l'offre gratuite.
- **Branches** : une branche est une copie instantanée de `main`. Avant une opération risquée, créer une branche, tester dessus, puis appliquer sur `main` (procédure suivie à l'étape 2 bis). Limite : 10 branches par projet.

## 2. Ce qu'on sauvegarde soi-même

- Le **schéma** : déjà dans `db/migrations/` (Git).
- Les **données** : schémas `public` (librairies, livres…) et `neon_auth` (comptes). Sans `neon_auth`, on perd la correspondance entre les identifiants et les adresses e-mail.
- **Exclus volontairement** : données de `neon_auth.jwks` (clés privées de signature), `neon_auth.session` et `neon_auth.verification` (jetons en cours). Ce sont des secrets inutiles pour une restauration.

## 3. Prérequis

- `pg_dump` en version **18** ou plus (même version majeure que la base Neon, ou plus récente).
- La chaîne de connexion **directe** (sans `-pooler` dans le nom d'hôte), à copier depuis le bouton *Connect* de la console. Rôle `neondb_owner`, base `neondb`, branche `main`.
- Le mot de passe n'est jamais écrit dans le dépôt. Le garder dans `~/.pgpass` (droits 600) ou une variable d'environnement sur la machine qui sauvegarde.

## 4. Export (une commande)

```sh
#!/bin/sh
# backup-librairie.sh — export des données de la Librairie Virtuelle (Neon)
set -eu
DB_URL="${LIBRAIRIE_DB_URL:?définir LIBRAIRIE_DB_URL}"
DEST="${HOME}/sauvegardes/librairie"
mkdir -p "$DEST"
FICHIER="$DEST/librairie-$(date +%Y-%m-%d).dump"

pg_dump "$DB_URL" \
  --format=custom \
  --schema=public --schema=private --schema=neon_auth \
  --exclude-table-data='neon_auth.jwks' \
  --exclude-table-data='neon_auth.session' \
  --exclude-table-data='neon_auth.verification' \
  --no-owner --no-privileges \
  --file="$FICHIER"

# Garder les 8 dernières sauvegardes
ls -1t "$DEST"/librairie-*.dump | tail -n +9 | xargs -r rm --
echo "OK : $FICHIER"
```

Le fichier contient les e-mails et les mots de passe chiffrés : le garder hors de tout dépôt public.

## 5. Fréquence et emplacement

- **Une fois par semaine** au minimum, et avant chaque nouvelle migration (en plus de l'instantané Neon).
- Lancer le script depuis une machine personnelle (PC ou serveur maison) par une tâche planifiée, par exemple le dimanche à 3 h :
  `0 3 * * 0 LIBRAIRIE_DB_URL=... /chemin/backup-librairie.sh`
- Garder **une copie hors de cette machine** (disque externe, autre site).
- Ne **pas** passer par les artefacts GitHub Actions d'un dépôt public : ils sont téléchargeables par d'autres comptes.
- L'export compte dans le transfert réseau gratuit (5 Go par mois) : négligeable pour cette base.

## 6. Vérifier une sauvegarde

Au moins une fois par mois, restaurer dans un Postgres local jetable et compter les lignes :

```sh
createdb test_restore
pg_restore --no-owner -d test_restore librairie-AAAA-MM-JJ.dump
psql test_restore -c "select count(*) from public.books;"
```

Une sauvegarde jamais testée n'est pas une sauvegarde.

## 7. Restaurer

- **Incident de moins de 6 heures** : restauration instantanée de `main` depuis la console.
- **Retour à l'état d'avant une migration** : restaurer l'instantané.
- **Projet perdu, nouveau projet Neon** :
  1. Créer le projet, activer Neon Auth et la Data API, appliquer `db/migrations/` dans l'ordre.
  2. Les comptes ne se réimportent pas : `neon_auth` est géré par Neon et n'accepte pas d'écriture SQL. Chaque personne recrée son compte avec la même adresse e-mail.
  3. Les données `public` font référence aux anciens identifiants de comptes : il faut les remapper (ancien identifiant → nouveau, via l'adresse e-mail présente dans la sauvegarde) avant de les recharger. Prévoir un script le jour venu.
  4. Mettre à jour les deux URL dans `js/config.js`.

## 8. Mise en veille (pas de mise en pause)

- La base se met en **veille après 5 minutes** sans requête (non désactivable sur l'offre gratuite). Elle **se réveille automatiquement** à la requête suivante ; la première requête après une veille est simplement un peu plus lente.
- Pas de mise en pause du projet après une semaine d'inactivité, contrairement à Supabase : rien à relancer à la main.
- Limites mensuelles de l'offre gratuite : 100 heures de calcul (CU-heures) et 5 Go de transfert par projet. Si l'une est atteinte, la base est suspendue jusqu'au mois suivant (aucune donnée supprimée). Stockage : 1 Go par projet ; au-delà, les écritures échouent.
