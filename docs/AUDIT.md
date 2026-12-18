# Revue globale — 18 décembre 2026 (étape 9, version 0.6.0)

Relecture du dépôt (front, `db/migrations/`, tests) et de la base Neon `main` (droits, RLS, fonctions). Classement : **critique** (à corriger avant toute autre chose), **important** (à traiter bientôt), **mineur**.

## Résultat

Aucun point critique trouvé. Deux points importants sont corrigés dans cette étape, deux autres sont des risques acceptés tant qu'il n'y a pas de serveur à nous (voir la feuille de route `ROADMAP.md`).

## Ce qui a été vérifié

| Domaine | Vérification | Résultat |
|---|---|---|
| RLS | toutes les tables de `public` ont la RLS active (requête sur `pg_class.relrowsecurity`) | ✅ 8/8 |
| Droits | aucun droit de table pour `anonymous` ni `PUBLIC` dans `public` | ✅ |
| Fonctions | les 12 fonctions de `public` refusées à `anonymous`, accordées à `authenticated` ; toutes avec `search_path = ''` ; les SECURITY DEFINER font leur propre contrôle d'accès (membre ou propriétaire) | ✅ |
| Schéma `private` | pas d'accès pour `anonymous` ; non exposé par la Data API | ✅ |
| Secrets | `js/config.js` ne contient que des URL publiques ; aucune clé de service dans le dépôt | ✅ |
| XSS | tout texte venant de la base ou des catalogues (titres, auteurs, noms de pièces, d'armoires, de librairies, e-mails) passe par `esc()` avant `innerHTML`, ou par `textContent` ; les couvertures n'acceptent que `https://` (contrôle en base) | ✅ |
| Isolation | tests SQL 01 à 04 (2 puis 3 comptes) : rien ne fuit d'une librairie à l'autre ; un membre ne peut ni inviter, ni renommer, ni supprimer, ni retirer | ✅ |
| Erreurs | réseau coupé, session expirée, catalogue indisponible, caméra refusée ou absente, élément disparu : message clair partout | ✅ |
| Mobile | une colonne, gros boutons, chargement par 50 livres, couvertures en `loading="lazy"`, appli installable | ✅ |
| Accessibilité | champs avec étiquette, langue de la page, contraste du texte, contour de focus visible, messages en `role="alert"` / `status` | ✅ (voir mineurs) |

## Points relevés

### Important — corrigé

1. **Réseau très lent** : l'appli installée attendait le réseau sans limite avant d'ouvrir un écran. Le service worker sert maintenant la copie en cache au bout de 4 secondes si le réseau ne répond pas (D-035, cache `librairie-v3`).
2. **Portabilité** : les fonctions de partage (étape 8) lisent aussi la table des comptes `neon_auth."user"` (nom, e-mail). La liste des points à changer pour quitter Neon (`MIGRATION.md` § 4) est mise à jour.

### Important — risque accepté pour l'instant

3. **Catalogue commun modifiable par tous** : tout compte connecté peut ajouter une fiche `books`, et l'ISBN est unique. Un compte malveillant pourrait enregistrer en premier une fausse fiche pour un ISBN ; tous les comptes la verraient ensuite au scan (la base est interrogée avant Open Library). Sans serveur à nous, impossible de vérifier une fiche côté base. Contournements prévus : fiche corrigeable par librairie, ou ajout réservé à un service serveur (`ROADMAP.md`). Risque faible tant que l'appli n'est utilisée que par des proches.
4. **Sauvegardes** : l'offre gratuite de Neon ne garde que 6 heures d'historique. La procédure d'export existe (`BACKUP.md`) mais n'est pas planifiée. À faire par Jules sur un ordinateur ou le futur serveur.

### Mineur

5. Colonne `shelves.name` : conservée à l'étape 6 pour l'ancienne version publique, qui n'existe plus depuis la 0.4.0. Peut être supprimée (avec le trigger qui la remplit) dans une prochaine migration.
6. Changement d'écran : le focus clavier n'est pas replacé sur le titre du nouvel écran (gênant seulement avec un lecteur d'écran).
7. Clé Google Books absente (Q-07) : la recherche passe par Open Library seule quand Google renvoie « quota dépassé ».
8. Si un membre est retiré pendant qu'il a l'appli ouverte, ses écrans restent vides jusqu'au retour à l'accueil (la liste des librairies est relue à chaque connexion).
9. Plus de 10 000 exemplaires dans une librairie : Mes livres et la place libre ne liraient que les 10 000 premiers (pagination côté base à prévoir).

## Reprendre le projet sans Jules

Point d'entrée : `README.md` (ce que fait l'appli, où est quoi), puis `docs/ARCHITECTURE.md`, `DATABASE.md`, `DECISIONS.md` (D-001 à D-035), `DEPLOY.md` (méthode preview → racine, tests sur téléphone pour chaque étape), `BACKUP.md`, `MIGRATION-SERVEUR.md`. Tests : `node --test preview/tests/*.test.mjs` et `db/tests/` (mode d'emploi dans `DATABASE.md` § 8).
