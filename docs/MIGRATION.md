# Note — Migration vers serveur dédié

But : pouvoir quitter Neon plus tard sans réécrire l'appli.

## 1. Deux cibles possibles

### A. Postgres + PostgREST + Better Auth, auto-hébergés
- Neon Auth est construit sur Better Auth et la Data API est compatible PostgREST : c'est la cible la plus proche.
- Le schéma `db/migrations/` se reprend en changeant les trois points listés au § 4.
- À ta charge : Postgres, PostgREST, un service Better Auth (Node), l'envoi des e-mails de vérification, les mises à jour et les sauvegardes.

### B. Postgres + API maison
- Plus léger, entièrement maîtrisé.
- À réécrire : `neon-repo.js`, l'authentification et la lecture de l'identité dans `current_user_id()`.

**Recommandation** : A d'abord (changement minimal). B seulement si le serveur est trop juste.

## 2. Ce qui changera dans tous les cas

- **HTTPS** obligatoire sur le nouveau domaine : sans certificat, plus de caméra.
- **Accès depuis l'extérieur** : derrière une box 5G, il n'y a en général pas d'adresse publique entrante. Prévoir un tunnel (type Cloudflare Tunnel ou Tailscale) ou un petit VPS en relais.
- **Sauvegardes** : à planifier soi-même (export quotidien + copie hors du serveur).
- **Comptes** : les mots de passe ne se transfèrent pas d'un service d'authentification à un autre si l'algorithme de hachage diffère. Prévoir une réinitialisation de mot de passe pour chaque compte.
- **Clé Google Books** : mettre à jour le domaine autorisé.
- Le front peut rester sur GitHub Pages ou être servi par le serveur : c'est indépendant.

## 3. À éviter dès maintenant

1. Appels au backend dispersés dans les écrans → tout passe par `js/data/`.
2. Tables créées à la main dans la console → tout dans `db/migrations/`, RLS et GRANT compris.
3. Fonctions propres à Neon (Functions, Realtime, stockage d'objets) → logique dans le front ou en SQL standard.
4. Images dans un stockage d'objets → URL de couverture seulement.
5. `auth.user_id()` répété dans chaque règle → une fonction SQL unique, `private.current_user_id()`, appelée par toutes les règles.
6. Connexion par Google ou Apple → e-mail + mot de passe uniquement.
7. URL en dur dans le code → `config.js` uniquement.
8. Identifiants auto-incrémentés → UUID.
9. Aucune sauvegarde → export régulier dès le début (voir BACKUP.md).

## 4. Test de portabilité

À chaque étape, se demander : « si Neon disparaissait demain, quels fichiers faudrait-il réécrire ? »

Réponse attendue :

- Front : `js/data/neon-repo.js` et `js/config.js`.
- Base : trois points, tous dans `db/migrations/` :
  1. `private.current_user_id()` (lit `auth.user_id()`) ;
  2. la table des comptes (`neon_auth."user"`) dans les clés étrangères, dans `private.current_user_email()` (colonne `"emailVerified"`) et, depuis l'étape 8, dans `private.display_name()`, `library_members_list()` et `create_invitation()` (colonnes `name`, `email`) ;
  3. les noms de rôles `anonymous` / `authenticated` dans les GRANT.

Si la liste s'allonge, corriger avant de continuer. Procédure complète : `MIGRATION-SERVEUR.md`.

Vérifié le 2 décembre 2026 lors du passage de Supabase à Neon : seuls ces points ont changé, plus la création de la librairie personnelle (trigger remplacé par `ensure_personal_library()`, D-016). L'ancienne version est dans `docs/archive/supabase/`.
