# Journal des versions

## 0.29.0 — 30 décembre 2026 (notifications réglées dans le dashboard, D-librairie-12, D-044)

- **Réglages communs** : avant chaque notification, la Librairie demande au dashboard nuagepean si la personne la veut, et respecte son maximum par jour. Cinq sujets : prêts et demandes, amis, partage, livres retrouvés, annonces. Au départ : notification dans l'appli, pas d'e-mail (choix de Jules).
- **« Régler mes notifications »** dans les Réglages ouvre `https://dashboard.nuagepean.fr/notifications.html`. L'interrupteur « Notifications » de l'appareil reste.
- L'e-mail, si la personne le choisit, est envoyé par le dashboard. Il ne contient ni le petit mot écrit par un ami, ni le nom d'une personne hors de l'appli.
- Dashboard en panne, ou compte sans nuagepean : la notification part comme avant. La liste de l'onglet Amis ne change pas.
- Service de comptes : `server/auth/src/notifs.mjs`, même clé `secrets/dashboard_api_key`. Tests `server/auth/test/notifs.test.mjs`.
- Migration `20261230200000_push_always_signal.sql` (NAS seulement) : remplace une fonction interne, aucune donnée touchée. Aucune fonction d'admin ne change.
- Cache de l'appli en `librairie-v31`.

## 0.28.0 — 30 décembre 2026 (« Continuer avec Google », D-librairie-13)

- **Écran de connexion** : sous « Se connecter avec nuagepean », un bouton « Continuer avec Google ». Il passe par nuagepean (`https://dashboard.nuagepean.fr/avec-google`) : même compte, mêmes droits, même retour dans l'appli. Aucun client Google dans la Librairie.
- Les deux boutons n'apparaissent que si le serveur est relié au dashboard. Corrigé au passage : le bouton nuagepean restait visible même sans cette liaison. La connexion par e-mail et mot de passe ne change pas.
- Cache de l'appli en `librairie-v30`. Aucune migration, serveur inchangé.

## 0.27.0 — 29 décembre 2026 (logo nuagepean, D-librairie-14)

- **Logo nuagepean dans l'en-tête de tous les écrans** (connexion, installation, invitation, Ma maison, meuble, Amis, scanner, À propos) : un clic ouvre le dashboard, dans la même page. Zone à toucher de 44 px, image `icons/nuagepean.svg` gardée hors ligne.
- Sur téléphone, le nom d'un meuble s'affiche sous les boutons de l'en-tête, pour rester lisible.
- Pendant un tri d'étagère pas enregistré, le navigateur demande avant de quitter la page (comme pour tout départ).
- Cache de l'appli en `librairie-v29`. Aucune migration, serveur inchangé.

## 0.26.1 — 28 décembre 2026 (Neon supprimé)

- Projet Neon supprimé comme prévu (D-038) : aucune écriture depuis le 7/12, le NAS fonctionnait. Récupérable chez Neon jusqu'au 4/1/2027.
- `js/config.js` : plus d'adresses Neon ; comptes et données toujours sur le même serveur que l'appli.

## 0.26.0 — 28 décembre 2026 (code de profil visible, amis communs avec nuagepean, D-librairie-11, D-043)

- **« Mon code de profil » en haut de l'onglet Amis**, avec Copier, Envoyer et QR code. Compte relié à nuagepean : son code nuagepean, valable dans toutes les applis. Sinon, ou si le dashboard ne répond pas : le code ami de la Librairie ; son QR code est alors un lien d'invitation, valable une fois.
- **« J'ai un code »** accepte aussi un code nuagepean ou son lien collé. La demande s'accepte dans le dashboard. Les anciens codes, pseudos et e-mails marchent comme avant.
- **Amis communs** : une amitié acceptée dans le dashboard existe ici en 5 minutes au plus, ou dès que l'une des deux personnes ouvre l'onglet Amis. Retirée dans le dashboard, elle est défaite ici, partages compris. Retirée ici, elle ne revient pas.
- Une panne du dashboard ne change rien aux amis.
- Service de comptes : `server/auth/src/amis.mjs`, routes `GET /auth/amis` et `POST /auth/amis/demandes`, clé `secrets/dashboard_api_key` (déjà en place).
- Migration `20261228100000_nuage_friends.sql` (NAS seulement, ajoute une table et trois fonctions internes), tests `db/tests/19_nuage_friends.sql` et `server/auth/test/amis.test.mjs`. Aucune fonction d'admin ne change.
- Cache de l'appli en `librairie-v28`.

## 0.25.0 — 27 décembre 2026 (prêts à quelqu'un hors de l'appli, ticket 4)

- **Prêter à « Quelqu'un hors de l'appli »** : un nom, la date, et maintenant une note facultative. Les noms déjà saisis sont proposés. La personne n'a pas de compte et ne reçoit rien.
- **« Modifier le prêt »** sur la fiche du livre : corriger le nom ou la note tant que le livre n'est pas rendu.
- **Vie privée** : le nom et la note ne sont lisibles que par la personne à qui est le livre et par celle qui a noté le prêt. Les autres personnes d'un meuble partagé voient « Prêté depuis le … » ; un ami voit seulement « Prêté ». Mêmes personnes pour corriger ou marquer rendu, contrôle fait par la base.
- Les prêts entre amis, les demandes et les notifications ne changent pas.
- Migration `20261227220000_loans_outside.sql` (NAS seulement, ajoute sans modifier les prêts existants), test `db/tests/18_loans_outside.sql`. `admin_stats.open_loans` et `admin_users.loans` comptent les prêts hors appli, comme avant.
- Cache de l'appli en `librairie-v27`.

## 0.24.0 — 27 décembre 2026 (partage et interface simplifiés, D-042)

- **Partager** : toute la maison ou un meuble, rien d'autre. Un bouton « Partager » sur chaque meuble et en bas de Ma maison, un interrupteur par ami. « Partager » = ranger, scanner et prêter ensemble ; chacun garde ses livres. Un meuble partagé avec quelqu'un n'ouvre plus les autres meubles du même groupe.
- **Un lien à envoyer** : `/i/CODE`, valable une fois, 7 jours, sans adresse e-mail à taper. La personne voit qui l'invite et à quoi avant de créer son compte ; accepter rend amis et active le partage. Sur téléphone, ce lien s'ouvre dans le navigateur, puis l'installation est proposée (exception à D-040).
- **Arrêter** : par le propriétaire ou par l'invité (« Ne plus ranger ici »). Les livres de celui qui part retournent chez lui, dans « À ranger ». Retirer un ami arrête aussi les partages.
- **Ma maison** : recherche et réglages sur la même page (plus d'onglet Chercher) ; les meubles des autres sont regroupés sous « Chez X ». **Meuble** : étagères à plat, un « + » par étagère, un menu « … » (renommer, étagères, trier par auteur ou titre, cacher, supprimer). **Fiche livre** : Déplacer et Prêter d'abord, le reste derrière « … ».
- **Amis** : une ligne par ami avec ce qu'on partage, les demandes en haut, un seul bouton « Inviter un ami ». Chez un ami : ses couvertures, sans ses meubles.
- Retirés : partage par pièce, liste « Nouveautés » des amis, effet carrousel des étagères, réglage « titre sous le livre ».
- Migration `20261227100000_simple_sharing.sql` (NAS seulement), test `db/tests/17_simple_sharing.sql`, `preview/tests/sharing.test.mjs` refait. Les anciennes fonctions gardent leur signature. Contrat du dashboard inchangé.
- Cache de l'appli en `librairie-v26`.

## 0.23.0 — 23 décembre 2026 (scan plus fluide : flash, mise au point, ISBN-10 = ISBN-13)

- **Flash** : bouton dans l'image de la caméra, s'il existe sur l'appareil. Il reste allumé d'un livre à l'autre et s'éteint en quittant le scanner.
- **Mise au point** : toucher l'image la fait à cet endroit (l'automatique reprend après 3 secondes) ; le bouton « Mise au point » la verrouille jusqu'à un nouvel appui. Chrome Android seulement : Safari (iPhone) ne donne pas ce réglage aux sites, le bouton n'y apparaît pas.
- **Lecture plus rapide** : une image toutes les 100 ms au lieu de 150, caméra demandée en 1920×1080 mais seule la partie visible est lue ; une image floue entre deux lectures n'oblige plus à recommencer.
- **Un livre = un ISBN-13**, qu'il soit lu ou tapé en 10 ou en 13 chiffres, avec tirets, espaces ou « ISBN » devant. Bouton « X » pour les ISBN-10 qui finissent par X (absent du clavier à chiffres). La recherche (la mienne et chez un ami) accepte les deux formes, et la fiche du livre affiche les deux numéros.
- **Autres codes lus** : QR code, Data Matrix, Code 128 et Code 39, seulement s'ils contiennent un ISBN. Un ISBN-10 n'y est pris que s'il est annoncé ou écrit avec ses tirets, pour ne pas ajouter un mauvais livre.
- ISBN obligatoire : déjà en place depuis la 0.22.0, vérifié sur tous les chemins d'ajout (scan, photo, saisie, import, fiche à la main) et dans la base.
- 6 tests Node de plus. Cache de l'appli en `librairie-v25`. Rien ne change dans la base ni dans le contrat du dashboard.

## 0.22.1 — 23 décembre 2026 (auteur collé au titre)

- **Fiches de la BnF** : quand la notice n'a pas de « / », le nom de l'auteur restait collé à la fin du titre (« … (Nouvelle éd. mise à jour) Mojang »). Il est retiré, seulement après une parenthèse fermée pour ne pas abîmer un titre comme « Vie de Molière ». Vaut pour les prochains livres ; une fiche déjà enregistrée se corrige avec « Corriger la fiche ».
- Cache de l'appli en `librairie-v24`. Rien ne change dans la base.

## 0.22.0 — 23 décembre 2026 (base commune des livres, D-041)

- **Une seule recherche par livre, pour tout le monde** : la fiche complète (titre, auteurs, pages, couverture, et maintenant éditeur, année, collection, résumé) est dans notre base. Un livre déjà connu n'interroge plus aucun catalogue extérieur, ni au scan ni à l'ouverture de la fiche.
- **Livres déjà là** : leurs résumés sont complétés en arrière-plan à l'ouverture de l'appli (40 livres au plus à chaque fois, un toutes les 1,5 s), puis gardés pour tous les comptes.
- **« Corriger la fiche »** : titre, auteurs, éditeur, année, collection, pages, résumé. La correction est visible par tous les comptes au prochain chargement. Il faut avoir le livre chez soi. Les catalogues n'écrasent jamais une correction, et chaque modification est gardée dans un historique (qui, quand, avant, après).
- **ISBN obligatoire** : le lien « Livre sans ISBN » disparaît ; à l'import, une ligne sans ISBN est refusée et listée. Les anciennes fiches sans ISBN restent visibles ; l'ISBN est demandé à la première correction, et si le livre est déjà connu, les deux fiches n'en font plus qu'une.
- Migration `20261223100000_shared_book_base.sql` (NAS seulement), test `db/tests/16_shared_book_base.sql`, 5 tests dans `preview/tests/bookedit.test.mjs`. Aucune fonction d'admin ne change (contrat du dashboard inchangé).
- Cache de l'appli en `librairie-v23`.

## 0.21.0 — 22 décembre 2026 (appli installée sur téléphone, D-librairie-10)

- **Sur téléphone et tablette, l'appli installée seulement** (demande de Jules, pour toutes ses applis ; D-040) : dans un navigateur, un écran « Installe l'appli Librairie » remplace l'appli, avec le bouton d'installation quand Chrome le propose, sinon les étapes (Chrome Android, Safari iPhone et iPad). Rien ne change sur ordinateur ni dans l'appli installée.
- Restent ouverts dans un navigateur de téléphone : le retour de connexion nuagepean (`?nuage=1`, ou `?error=…` en cas de refus) et la page « À propos ».
- Lien d'invitation ouvert dans le navigateur : l'écran le dit, et l'invitation se retrouve sur l'accueil de l'appli (elle est liée à l'adresse e-mail).
- `js/domain/install.js`, `js/ui/install.js`, 3 tests. Cache de l'appli en `librairie-v22`. Rien ne change dans la base ni sur le serveur.

## 0.20.1 — 22 décembre 2026 (tri d'une étagère, ticket n°1)

- **Valider sans remonter** : pendant le tri d'une étagère, « Annuler » et « Terminé » restent en bas de l'écran, à la place des onglets.
- **Défilement pendant le tri** : un geste rapide fait défiler la page ; pour déplacer un livre, on le maintient un court instant (à la souris, rien ne change). La page défile seule quand le livre approche du haut ou du bas. Cause du blocage : `touch-action: none` sur toute la grille, et le bouton « Terminé » seulement en haut.
- **Plus de tri perdu en silence** : quitter avec un ordre modifié (flèche, bouton Retour du téléphone, notification) demande « Enregistrer / Abandonner ».
- Corrigé aussi : un tri abandonné restait en mémoire et pouvait s'appliquer au tri suivant, sur une autre étagère.
- Cache de l'appli en `librairie-v21`. Rien ne change dans la base.

## 0.20.0 — 21 décembre 2026 (rôle modérateur)

- **Modérateurs** (demande de Jules) : un modérateur traite les livres introuvables dans le dashboard (voir les signalements et qui les a faits, valider une fiche trouvée, marquer traité), sans accès aux comptes, aux statistiques, aux annonces ni à la nomination des admins ou modérateurs. Les admins gardent tout et nomment les modérateurs.
- Migration `20261221230000_moderators.sql` (NAS seulement) : `private.moderators`, `admin_my_role()`, `admin_set_moderator(p_user, p_on)`, `admin_moderators()` ; les 4 fonctions des introuvables acceptent les modérateurs (signatures inchangées). `/auth/admin-token` accepte les modérateurs et renvoie `role`. Test `db/tests/15_moderators.sql`. Contrat `contrats/librairie.md` du dashboard mis à jour (demandes A-librairie-2 et 3 pour le dashboard, PR 25).
- Rien ne change dans l'appli (pas de nouveau cache).

## 0.19.0 — 21 décembre 2026 (admin dans le dashboard, journal, D-librairie-4 à 7)

- **Écran Administration retiré de l'appli** (D-librairie-4) : tout se fait dans le dashboard nuagepean (livres introuvables, comptes, annonces, admins). Les fonctions SQL d'admin, `private.admins`, `am_i_admin` et `/auth/admin-token` restent (le dashboard les appelle). Fichier `js/ui/admin.js` supprimé.
- **« Écrire à l'admin »** dans les Réglages, à côté de « Tickets » (D-librairie-7) : ouvre la messagerie du dashboard.
- **Journal du dashboard** (D-librairie-6) : le service `auth` envoie au journal du dashboard (`POST /api/v1/journal`) les inscriptions, suppressions de compte, connexions nuagepean refusées, erreurs, échecs d'e-mail et de push, migrations appliquées. Envoi groupé et non bloquant, jamais de mot de passe, code ni jeton. Activé si le fichier `secrets/dashboard_api_key` existe (`docs/TRUENAS.md` § Journal du dashboard).
- **Source « web »** (D-librairie-5) : fiche trouvée sur un site sans API (Livres Hebdo, Libraires Ensemble…) et vérifiée par l'admin ; acceptée par `admin_book_found`. Migration `20261221220000_web_source.sql`, test `db/tests/14_web_source.sql`.
- Cache de l'appli en `librairie-v20`.

## 0.18.1 — 21 décembre 2026 (clé Google Books)

- **Google Books avec une clé** : le quota anonyme de Google est épuisé (« quota dépassé » au scan et dans les fiches). La clé vit sur le NAS (`secrets/google_books_key`, jamais dans Git) ; le front la lit une fois par `GET /auth/client-config` (module `js/books/gkey.js`), pour le scan et pour le résumé des fiches. Sans fichier, rien ne change. Procédure : `docs/TRUENAS.md` § Clé Google Books.
- Cache de l'appli en `librairie-v19`.

## 0.18.0 — 21 décembre 2026 (livre introuvable retrouvé, A-librairie-1)

- **Livre retrouvé** : quand l'admin valide dans le dashboard une fiche trouvée pour un ISBN signalé introuvable, le livre arrive tout seul dans « À ranger » de chaque compte qui l'avait signalé (sauf s'il l'avait déjà, saisi à la main par exemple), et chacun reçoit la notification « Bonne nouvelle : la fiche de « … » a été retrouvée » (aussi en Web Push). Une fiche saisie à la main est complétée (titre, auteurs, couverture, pages, catalogue) ; une fiche venue d'un catalogue n'est pas écrasée.
- Migration `20261221200000_book_found.sql` (NAS seulement) : fonction `admin_book_found(p_isbn, p_title, p_authors, p_cover_url, p_pages, p_source)`, notification `book_found`. Test `db/tests/13_book_found.sql`. Contrat `contrats/librairie.md` du dashboard mis à jour.
- Cache de l'appli en `librairie-v18`.

## 0.17.1 — 21 décembre 2026 (admin du dashboard, D-librairie-3)

- Trois fonctions pour l'écran admin de la Librairie dans le dashboard nuagepean (rien ne change dans l'appli) : **`admin_missing_reporters(p_isbn)`** (« Qui l'a signalé ? » : compte, note, date, traité ou non), **`admin_announcements(p_limit)`** (« Annonces envoyées » : date, message, auteur, nombre de comptes, nombre de lectures) et **`admin_set_admin(p_user, p_on)`** (écran Admins : nommer ou retirer un administrateur ; impossible de se retirer soi-même ou de retirer le dernier).
- Migration `20261221190000_admin_dashboard.sql` (serveur du NAS seulement, pas Neon), test `db/tests/12_admin_dashboard.sql`. Contrat `contrats/librairie.md` du dashboard mis à jour.

## 0.17.0 — 21 décembre 2026 (meuble partagé, demande de Biboune)

- **Partager un meuble avec un ami** : réglages du meuble (« … ») › Partage › « Partager ce meuble », puis choisir l'ami. Option « Toute la pièce » pour partager tous les meubles d'une pièce d'un coup. L'ami est prévenu (notification « … partage « … » avec toi ») et voit le meuble tout de suite dans sa maison, dans une pièce du même nom marquée « partagé avec … ». Un petit pictogramme « deux personnes » signale le meuble partagé.
- Chacun peut y ranger, déplacer et prêter des livres. **Chaque livre reste à celle ou celui qui l'a ajouté** (la fiche affiche « Appartient à … »). Prêter le livre de l'autre est permis ; la propriétaire reçoit une notification.
- Plus de deux personnes : « Partager avec un autre ami » dans les réglages d'un meuble déjà partagé.
- Un meuble partagé est visible des amis de chacun des membres (sauf s'il est caché) ; une demande de livre va au membre ami du demandeur.
- **Arrêter de partager** : le meuble revient chez celui qui l'avait partagé ; les livres des autres repartent chez eux, dans « À ranger ».
- Migration `20261221160000_shared_cabinets.sql` : « lieu partagé » = une librairie `libraries.shared_space` par groupe d'amis, `cabinets.shared_from`, fonctions `share_cabinet`, `share_room`, `unshare_cabinet`, `my_libraries` (colonnes `shared_space`, `shared_with`), `lend_copy`, `request_loan`, `friend_shelves`, `friend_books`, `my_friends` revues, notifications `shared_with_you` et `lent_your_book` (aussi en Web Push). Test `db/tests/11_shared_cabinets.sql`.
- Cache de l'appli en `librairie-v17`.

## 0.16.0 — 21 décembre 2026 (connexion via le dashboard nuagepean, étape 1)

- **« Se connecter avec nuagepean »** : gros bouton en haut de l'écran de connexion (serveur TrueNAS seulement, et seulement si le client est déclaré). La page part vers dashboard.nuagepean.fr et revient connectée, sans fenêtre surgissante, donc aussi dans l'appli installée. Un compte Librairie existant est retrouvé par son e-mail vérifié (même compte, mêmes livres) ; sinon le compte est créé, e-mail déjà vérifié. Refus avec un message clair si l'e-mail n'est pas vérifié sur nuagepean ou si le compte n'a pas accès à la Librairie (`nuage_apps`). La connexion par e-mail et mot de passe reste.
- **Signaler un bug / proposer une idée** (Réglages) : ouvre `https://dashboard.nuagepean.fr/tickets/nouveau?app=librairie&page=<page courante>`.
- Serveur (`server/auth`) : plugin Generic OAuth (découverte OIDC, id_token RS256 vérifié, `client_secret_basic`, PKCE), liaison des comptes (`account.accountLinking`, `trustedProviders: ["nuagepean"]`), contrôle `user.validateUserInfo`. Le client est lu dans `secrets/nuage_oidc_client_id` et `secrets/nuage_oidc_client_secret` ; absents = rien ne change. `GET /auth/sso-providers` dit au front s'il doit montrer le bouton. Jetons de PostgREST inchangés (`definePayload` intact). URL de retour : `https://librairie.nuagepean.fr/auth/callback/nuagepean`.
- **`POST /auth/admin-token`** pour le futur écran admin du dashboard : en-tête `Authorization: Bearer <secret>` (fichier `secrets/dashboard_admin_secret`, comparaison à temps constant ; fichier absent = 404), corps `{ "email": "…" }` ; renvoie `{ token, expires_in: 300 }` si le compte est dans `private.admins` (sinon 403), jeton signé comme les autres (RS256, même `iss`/`aud`, `role: authenticated`). Le service `secrets` du compose crée `dashboard_admin_secret`.
- Module `js/sso.js`, test `server/auth/test/sso.test.mjs`. Cache de l'appli en `librairie-v16`.

## 0.15.0 — 21 décembre 2026 (réglages des amis)

- Roue dentée dans l'onglet Amis : **Réglages des amis**, avec deux interrupteurs (allumés par défaut) : « Mes amis voient mes livres » (éteint : toute la bibliothèque est cachée aux amis) et « Mes amis peuvent me demander un livre » (éteint : ils voient les livres mais sans bouton de demande). L'interrupteur « Notifications sur ce téléphone » y est aussi.
- Chez un ami qui ne prend pas de demandes, la fiche d'un livre le dit au lieu d'afficher le formulaire.
- Migration `20261221140000_friend_settings.sql` (`profiles.share_books`, `profiles.allow_requests`, `set_friend_settings`, `my_profile` et `my_friends` (colonne `asks_ok`) revus, `friend_shelves`, `friend_books`, `request_loan` en tiennent compte), test `db/tests/10_friend_settings.sql`.

## 0.14.0 — 21 décembre 2026 (retours de Biboune)

- **« Visible à mes amis » dès la création d'un meuble** : interrupteur dans « Ajouter un meuble » (activé par défaut). Éteint, le meuble est créé déjà caché.
- **« + » sur une étagère qui a déjà des livres** : petit bouton rond en haut à droite de l'étagère, qui ouvre le scan pour y ranger d'autres livres (avant, seule une étagère vide le proposait).
- **Ordre des meubles** : Réglages › « Ordre des meubles ». Flèches ↑ ↓ pour déplacer un meuble, et « Trier de A à Z » par pièce. L'ordre est enregistré dans la base (`cabinets.sort_order`), donc le même sur tous les téléphones et chez les amis.
- **Cacher un livre à ses amis** : interrupteur « Caché à mes amis » sur la fiche d'un livre, même dans un meuble visible (plus besoin de créer chaque meuble en double). Le réglage par meuble reste. Migration `20261221100000_hide_books.sql` (`copies.hidden_from_friends`, `friend_books`, `my_friends`, `request_loan` revus), test `db/tests/09_hide_books.sql`.
- **Importer des livres** : Réglages › « Importer des livres ». Fichier d'export **Goodreads** (Export Library), **The StoryGraph** (Export StoryGraph Library) ou n'importe quel **CSV** avec des colonnes Titre / Auteur / ISBN (Booknode n'a pas d'export officiel). Option « Seulement les livres que je possède » quand le fichier le dit (Goodreads : Owned Copies ou étagère « owned » ; StoryGraph : Owned?). Chaque ISBN est cherché comme au scan ; sinon la fiche est faite avec le titre et l'auteur du fichier. Les livres arrivent dans « À ranger », les doublons sont ignorés, 2000 livres au plus par import. Modules `js/books/importfile.js` (lecture du fichier, testée) et `js/ui/import.js`.
- Cache de l'appli en `librairie-v14`.

## 0.13.1 — 21 décembre 2026 (GitHub Pages renvoie vers le NAS)

- L'ancienne adresse juleseg.github.io/Librairie/ renvoie vers https://librairie.nuagepean.fr (même page, `/preview/` compris), pour n'avoir qu'une seule base (D-038).
- Le cache de l'appli passe en `librairie-v13` pour que les téléphones prennent la redirection.
- Neon reste intact jusqu'au 28/12/2026, puis il est supprimé.

## 0.13.0 — 20 décembre 2026 (notifications sur le téléphone)

- **Notifications sur le téléphone** (serveur TrueNAS seulement, pas sur GitHub Pages) : demandes d'ami, de prêt, de retour, prêts et annonces arrivent comme une vraie notification Android. Toucher la notification ouvre l'onglet Amis.
- Activation : petite carte « Être prévenu sur ce téléphone ? » en haut de l'onglet Amis (Activer / Plus tard), et interrupteur « Notifications sur ce téléphone » dans les Réglages. Sur iPhone, seulement depuis l'appli installée (iOS 16.4 et plus).
- Se déconnecter coupe les notifications de ce compte sur ce téléphone.
- Serveur : le service de comptes crée ses clés VAPID au premier démarrage (`private.vapid`), écoute `librairie_push` et envoie avec `web-push` ; un abonnement expiré est effacé. `PUSH=off` dans l'environnement du service le coupe.
- Migration `20261220180000_push.sql` (table `push_subscriptions`, `push_public_key`, `save_push_subscription`, `delete_push_subscription`, déclencheur sur `notifications`), test `db/tests/08_push.sql`, modules `js/push.js` et `server/auth/src/push.mjs`.

## 0.12.0 — 20 décembre 2026 (ajout d'ami par pseudo ou code)

- Chaque profil a un **code ami** aléatoire (8 caractères, affiché « K7M2-9QXA ») et peut choisir un **pseudo** (3 à 20 caractères). Carte « Mon profil » dans l'onglet Amis, avec « Partager mon code ».
- **Ajouter un ami** : un seul champ qui accepte un e-mail, un pseudo (« @marie » ou « marie ») ou un code (avec ou sans tiret). Une même personne demandée de plusieurs façons ne reçoit qu'une demande.
- L'e-mail d'un ami n'est plus montré, sauf pour une demande qu'on a faite soi-même par e-mail ; le pseudo est affiché à la place.
- Migration `20261220160000_friend_codes.sql` (table `profiles`, `my_profile`, `set_username`, `add_friend` et `my_friends` revus), test `db/tests/07_friend_codes.sql`.

## 0.11.1 — 20 décembre 2026

- Barre du bas : **4 onglets et le scan au milieu** (Ma maison, Rechercher, [Scanner], Amis, Réglages). Les Paramètres passent de la roue dentée de Ma maison au 4e onglet « Réglages ».

## 0.11.0 — 20 décembre 2026 (amis et prêts)

- Nouvel onglet **Amis** (4e bouton en bas, pastille rouge quand il y a du nouveau) : ajouter un ami par son e-mail (la demande attend s'il n'a pas encore de compte), accepter ou refuser, retirer un ami.
- **Bibliothèque d'un ami**, en lecture seule : ses meubles, ses étagères, ses livres, avec une recherche. « Demander à {ami} » sur un livre, avec un petit mot facultatif.
- **Cacher un meuble** à ses amis : interrupteur « Caché à mes amis » dans les réglages du meuble (icône d'œil barré sur la carte du meuble).
- **Prêter** un livre depuis sa fiche : à un ami ou à quelqu'un sans compte (un prénom), avec la date du prêt. Le livre sort des étagères et apparaît dans « Prêtés » sur Ma maison ; sa place est gardée. « Il est rendu » (sur la fiche ou en scannant le livre) le remet à sa place et montre l'étagère. « Demander le retour » prévient l'ami (une fois par jour au plus).
- **Demandes d'emprunt** reçues : « Prêter » (le prêt est créé) ou « Pas maintenant ». Emprunts en cours visibles dans l'onglet Amis.
- **Notifications dans l'appli** seulement (pas d'e-mail), vérifiées toutes les 2 minutes et au retour sur l'appli.
- **« Lu »** : simple interrupteur discret sur la fiche d'un livre, privé.
- **Administration** (Paramètres, administrateurs seulement) : trois volets, Introuvables, Comptes (chiffres par compte et totaux, sans le détail des livres), Annonce (message envoyé à tous les comptes dans l'onglet Amis).
- Page publique **À propos** (`about.html`, FR et EN) à partager, avec bouton « Partager l'appli » ; accessible depuis la connexion et les Paramètres.
- Migration `20261220100000_friends_loans.sql`, test `db/tests/06_friends_loans.sql`, module `js/ui/friends.js`.

## 0.10.0 — 20 décembre 2026

- Fiche d'un livre : **résumé (4e de couverture)**, éditeur, année et collection, cherchés à l'ouverture de la fiche : BnF (notice UNIMARC, zone 330, résumé de l'éditeur souvent fourni par Electre), puis Open Library (description de l'œuvre), puis Google Books. Rien n'est ajouté à la base ; le résultat est gardé dans le navigateur. Résumé long replié avec « Lire la suite ». Module `js/books/details.js`.

## 0.9.1 — 19 décembre 2026

- Bouton « œil » sur les champs mot de passe (connexion, inscription, nouveau mot de passe) pour afficher ou masquer ce qui est tapé.

## 0.9.0 — 19 décembre 2026 (catalogues et livres introuvables)

- Recherche d'un ISBN dans **trois catalogues en même temps** : **BnF** (catalogue général, API SRU sans clé ; dépôt légal, donc BD, mangas, petits éditeurs), **Open Library**, **Google Books**. Livre édité en France (978-2, 979-10) : la fiche de la BnF passe en premier ; sinon Open Library, Google Books, puis BnF. Auteurs, pages et couverture manquants sont complétés par les autres catalogues ; la couverture retenue est la première qui se charge vraiment. Notices anciennes : nouvel essai avec l'ISBN à 10 chiffres. Module `js/books/bnf.js`, fusion dans `js/books/sources.js`.
- Exemples : Les Profs « En vacances » (9782818909775) et « Gladys, prof d'anglais » (9782818903391), absents d'Open Library et de Google Books, sont trouvés par la BnF avec leur couverture.
- Provenance affichée sur la fiche d'un livre (« Fiche : BnF », « Open Library », « Google Books », « saisie à la main »). `books.source` accepte `bnf`.
- **Livre introuvable** : bouton « Signaler l'absence » ; un livre saisi à la main après une recherche sans résultat est signalé d'office avec le titre tapé.
- **Page d'administration** « Livres introuvables » (Paramètres, visible des seuls administrateurs) : ISBN signalés, nombre de signalements, notes, état dans la base, « Chercher à nouveau » (résultat de chaque catalogue), « Marquer traité », recherche web.
- Migration `20261219200000_sources_reports.sql` (table `missing_reports`, `private.admins`, fonctions `report_missing`, `am_i_admin`, `missing_report_list`, `resolve_missing_report`), test `db/tests/05_reports.sql`.

## 0.8.0 — 19 décembre 2026 (refonte de l'ergonomie)

- Nouvelle interface en trois onglets en bas de l'écran : **Ma maison**, **Scanner** (gros bouton central), **Rechercher**. Paramètres derrière la roue crantée (affichage, pièces, bibliothèque, partage, langue, installation, déconnexion). Maquette validée par Jules dans l'artefact « Librairie, nouvelle ergonomie ».
- Noms : Maison > (Pièce) > Meuble > Étagère. Les pièces sont masquées tant qu'il n'y en a qu'une (comme Google Home) ; un réglage les affiche. Emplacement écrit « Salon · Billy gauche · Étagère 3 » (pièce seulement si les pièces sont affichées). Étagères numérotées de haut en bas.
- **Ma maison** : un dessin par meuble (une ligne par étagère, une barre par livre), bandeau « À ranger » avec les couvertures, « + Meuble ».
- **Un meuble** : les étagères empilées, défilement vertical ; sur chaque étagère les couvertures défilent de gauche à droite, le livre du milieu de face, les voisins vus sur la tranche (effet carrousel 3D). Réglage : couvertures ou tranches, titre et auteur sous le livre du milieu. Appui long sur un livre : réordonner l'étagère en glissant (enregistré dans `copies.position`). Étagère vide : un appui ouvre le scanner en mode « je range cette étagère ».
- **Scanner** : la caméra s'allume seule et lit les livres à la suite (même ISBN ignoré 15 s). Livre déjà présent : « Déjà chez toi » + dessin du meuble avec l'étagère et le livre surlignés + « Voir sur l'étagère ». Nouveau livre : ajouté tout de suite « à ranger », avec « Ranger maintenant » et « Annuler l'ajout ». Mode « Je range une étagère… » : tout ce qui est scanné va sur cette étagère. Vibration et son différents selon le cas. Photo du code-barres, saisie de l'ISBN et saisie à la main restent possibles.
- Pas de doublon : un livre déjà présent n'est jamais ajouté une 2e fois (2e exemplaire éventuellement plus tard).
- **Épaisseur supprimée** : plus de calcul de place ni d'épaisseur (`domain/thickness.js`, `domain/placement.js` et leurs tests retirés). La largeur des étagères reste en base (80 cm par défaut) sans être utilisée.
- Couvertures : image du catalogue, sinon Open Library par ISBN, sinon couverture dessinée (4 modèles) ; à l'ajout, si Open Library n'a pas de couverture, celle de Google Books est reprise.
- Bouton Retour du téléphone : ferme le panneau ouvert, ou revient du meuble à la maison. Thème sombre suivant le téléphone.
- Anciens écrans Accueil, Rangement et Mes livres remplacés (`ui/lib.js`, `ui/scan.js`, `data/library.js`). Partage et invitations inchangés.
- Aucune migration de base. Service worker : cache `librairie-v5`. Tests Node verts ; parcours complet essayé dans Chromium avec des données simulées (caméra factice comprise).

## 0.7.0 — 19 décembre 2026 (passage sur le TrueNAS, préparé)

- Nouveau dossier `server/` : tout l'hébergement sur le NAS en un seul fichier `compose.yaml` (Postgres, PostgREST, comptes Better Auth, relais Caddy ; adresse https://librairie.nuagepean.fr par le tunnel Cloudflare du NAS). Mode d'emploi : `docs/TRUENAS.md` (D-037).
- `server/auth` : service de comptes compatible Neon Auth (mêmes routes, code à 6 chiffres par e-mail, JWT RS256 lu par PostgREST) ; applique `db/migrations/` au démarrage ; copie unique depuis Neon, mots de passe compris.
- Front : `js/config.js` choisit Neon sur `juleseg.github.io` et le serveur ailleurs ; le service worker ne met jamais `/auth` ni `/rest` en cache (cache `librairie-v4`). Aucun autre fichier de l'appli ne change.
- Essai complet en local (compte, code, rangement, livre, Mes livres, invitation, session, mot de passe oublié, import). Aucune migration de base. Neon reste la base en service tant que le NAS n'est pas validé.

## 0.6.1 — 18 décembre 2026 (étape 9 : revue globale)

- Revue de sécurité, robustesse, accessibilité et performance : `docs/AUDIT.md`. Aucun point critique. Base `main` vérifiée : RLS sur les 8 tables, aucun droit pour les visiteurs non connectés, 12 fonctions réservées aux comptes connectés, toutes avec `search_path` vide.
- Correction : le service worker sert la copie en cache si le réseau ne répond pas en 4 secondes (D-035) ; essai hors ligne dans Chrome : l'appli s'ouvre depuis le cache (37 fichiers).
- Nouveaux documents : `MIGRATION-SERVEUR.md` (passage pas à pas sur le serveur dédié), `ROADMAP.md` (12 fonctions classées), `MIGRATION.md` mis à jour (points propres à Neon depuis l'étape 8).
- Aucune migration de base.

## 0.6.0 — 18 décembre 2026 (étape 8 : partage entre comptes)

- Accueil : bouton **Partager la librairie** (propriétaire) ou **Membres de la librairie** (membre) ; sélecteur **Librairie affichée** dès qu'on fait partie de plusieurs librairies ; invitations reçues affichées avec « Voir l'invitation » (D-034).
- **Partager** : liste des membres (nom, e-mail, Propriétaire / Membre) ; renommer la librairie ; inviter par adresse e-mail → lien à envoyer (bouton de partage du téléphone) ou à copier ; invitations en attente avec « Copier le lien » et « Annuler » ; retirer un membre avec confirmation. Pour un membre : « Quitter cette librairie » (D-032, D-033).
- **Lien d'invitation** : gardé pendant la connexion ou la création de compte, puis écran « X t'invite à rejoindre … » avec Rejoindre / Refuser. Messages clairs : autre adresse, déjà membre, lien utilisé, annulé, refusé, expiré, inexistant.
- Base : migration `20261218100000_sharing.sql` (9 fonctions, trigger « toujours un propriétaire », rôles non modifiables, statut `declined`). Testée en local et sur la branche Neon `test-migrations` (test `db/tests/04_sharing.sql`, 3 comptes ; tests 01 à 03 toujours verts en local), puis appliquée sur `main` ; corps des fonctions vérifiés identiques (empreintes) entre local, branche de test et `main`.
- Données : `repo.js` gagne `loadLibraries`, `renameLibrary`, `listMembers`, `listInvitations`, `createInvitation`, `revokeInvitation`, `invitationInfo`, `myInvitations`, `acceptInvitation`, `declineInvitation`, `leaveLibrary`, `removeMember` ; `loadPersonalLibrary` disparaît.
- Textes FR/EN, 25 tests Node, essai complet dans Chrome avec des données simulées (lien ouvert, rejoindre, changer de librairie, inviter, adresse déjà membre, copier, retirer, renommer, quitter, anglais). Service worker : cache `librairie-v2`.
- Publication : `preview/` puis racine le même jour.

## 0.5.0 — 18 décembre 2026 (étape 7 : Mes livres + appli installable)

- Accueil : nouveau bouton **Mes livres**.
- **Mes livres** : liste avec couverture, titre, auteur et emplacement en toutes lettres (« Salon > Armoire A > Étagère 2 », ou « Sans emplacement »). Recherche instantanée par titre, auteur ou ISBN (accents et majuscules ignorés). Filtre par pièce, armoire, étagère ou « sans emplacement ». Tri par titre. Chargement par 50 avec « Afficher N livres de plus » (D-030).
- **Fiche d'un livre** : grande couverture, auteurs, pages, épaisseur, ISBN, emplacement. **Déplacer** (liste des étagères avec la place libre, ou « Retirer de l'étagère ») et **Retirer de la librairie** avec confirmation.
- **Appli installable** depuis Chrome : manifeste, icônes, service worker « réseau d'abord », bouton « Installer l'appli sur ce téléphone » sur l'accueil ; consigne sur iPhone (D-031).
- Données : `repo.js` gagne `loadMyBooks`, `moveCopy`, `removeCopy` ; `neon-repo.js` gagne `selectCopies`, `selectBooks`. Aucune migration (droits déjà en place sur `copies`).
- Textes FR/EN ; erreurs visibles (réseau, élément disparu, droits). 22 tests Node (`node --test preview/tests/*.test.mjs`) et essai complet de la page dans Chrome avec des données simulées (60 livres, recherche, filtre, déplacement, retrait, passage en anglais).
- Publication : poussé dans `preview/` puis recopié à la racine le même jour, à la demande de Jules (« tu continues tout en autonomie »).

## 0.4.0 — 3 décembre 2026 (étape 6 : gestion des étagères) — publié à la racine le 18 décembre 2026

- **Création d'une armoire** : nom, nombre d'étagères (1 à 30, défaut 5) et largeur commune (1 à 500 cm, défaut 80). Les étagères sont créées automatiquement et numérotées : « Étagère 1 », « Étagère 2 »… (« Shelf 1 »… en anglais). Le nom affiché est calculé à partir du numéro et de la langue, jamais lu en base (D-027).
- **Les étagères ne se renomment plus et ne se créent plus une à une** ; leur largeur reste modifiable étagère par étagère.
- **Changer le nombre d'étagères d'une armoire** : ajout à la suite avec la largeur commune ; retrait des seules dernières étagères, et seulement si elles sont vides, sinon refus qui nomme l'étagère contenant des livres (D-028). Contrôle à l'écran puis dans la base.
- **Supprimer une armoire** : refusé seulement si elle contient des livres ; ses étagères vides partent avec elle (D-029).
- Page Rangement, écran de confirmation du scan (« Salon > Armoire A > Étagère 2 ») et liste « Choisir une autre étagère » : noms calculés. Textes FR/EN, erreurs visibles (nombre invalide, largeur invalide, étagères non vides, élément disparu, réseau).
- Base : migration `20261203150000_shelves_numbering.sql` — renumérotation des étagères existantes (les livres restent à leur place), colonne `cabinets.shelf_width_cm`, index unique `(cabinet_id, sort_order)`, triggers sur `shelves`, fonctions `create_cabinet` et `set_shelf_count`. Testée sur la branche Neon `test-migrations` (test `db/tests/03_shelves_numbering.sql`, tests 01 et 02 adaptés), puis appliquée sur `main`. La colonne `shelves.name` est conservée pour la version publiée.
- Version publiée (0.3.0) : vérifiée après la migration sur `main` (lecture, création d'étagères une à une, modification de largeur). Seul changement visible : supprimer une étagère qui n'est pas la dernière est refusé.
- Données : `repo.js` gagne `createRoom`, `createCabinet`, `setShelfCount`, `updateShelfWidth` ; `createNode` disparaît, `updateNode` et `deleteNode` ne servent plus que pour pièces et armoires. Logique dans `js/domain/shelves.js` ; 15 tests Node (`node --test preview/tests/domain.test.mjs`).

## 0.3.0 — 3 décembre 2026 (étape 5 : scan et rangement) — publié à la racine

- Méthode : version de test `preview/` sur https://juleseg.github.io/Librairie/preview/ avec bandeau « Version de test » ; la racine (0.2.0) n'a changé qu'après validation (D-023). Essai d'artefact Claude abandonné et artefact supprimé.
- Accueil : gros bouton **Scanner un livre**.
- Page Scanner : caméra en direct (caméra arrière, deux lectures identiques, arrêt automatique), photo du code-barres, saisie de l'ISBN (ISBN-10 converti). Moteur `barcode-detector` 3.2.5 + `zxing_reader.wasm` dans `vendor/`, sans CDN (D-024).
- Recherche : catalogue de la base → Open Library → Google Books ; introuvable → fiche manuelle avec ISBN pré-rempli (D-025).
- Confirmation : couverture (ou titre sur fond de couleur), titre, auteur, épaisseur modifiable, emplacement proposé en toutes lettres ; Ranger ici / Choisir une autre étagère (place libre) / Ranger plus tard. Doublon signalé (D-026).
- Logique dans `js/domain/thickness.js` et `placement.js` ; 11 tests Node (`node --test preview/tests/`).
- Données : `repo.js` gagne `findBookByIsbn`, `saveBook`, `countCopies`, `addCopy` ; `loadStructure` renvoie aussi les exemplaires posés (place occupée). Aucune migration.
- Textes FR/EN ; erreurs visibles : caméra refusée/absente/occupée, photo illisible ou sans ISBN, ISBN invalide, réseau absent, catalogues indisponibles.
- Connu : Google Books sans clé renvoie 429 (quota commun épuisé) → clé à ajouter dans `config.js`.
- Publication : `preview/` recopié à la racine après « valide, pousse sur Git » (3 décembre 2026) ; `preview/` reste en place pour l'étape suivante.

## 0.2.0 — 3 décembre 2026 (étape 4 : structure de rangement)

- Nouvelle page **Rangement** (bouton sur l'accueil) : pièces, armoires dans une pièce, étagères dans une armoire. Créer, renommer, supprimer ; étagères : largeur en cm modifiable (obligatoire, 1 à 500, défaut 80).
- Affichage en arbre repliable avec le nombre d'éléments enfants ; écran vide « Créez votre première pièce ».
- `sort_order` rempli automatiquement dans l'ordre de création ; pas de réordonnancement.
- Suppression avec confirmation ; refusée avec un message clair si l'élément contient des armoires, des étagères ou des livres.
- Base : migration `20261203080000_refuse_delete_not_empty.sql` (3 triggers, rien d'autre ne change), testée sur la branche Neon `test-migrations` puis appliquée sur `main`. Test `db/tests/02_refuse_delete_not_empty.sql`.
- Accès aux données : `js/data/repo.js` (`loadStructure`, `createNode`, `updateNode`, `deleteNode`) et `neon-repo.js` ; interface dans `js/ui/structure.js`.
- Textes FR/EN dans `locales/` ; erreurs visibles à l'écran : réseau, droits, nom vide, largeur invalide, élément non vide, session expirée.
- Décisions D-021 et D-022.
- Projet Claude : le dossier `claude/` n'a pas pu être supprimé (voir README § Projet Claude).

## 0.1.0 — 3 décembre 2026 (étape 3 bis)

- Rangement : `index.html` et `README.md` à la racine, `CHANGELOG.md` dans `docs/`, dossier `claude/` supprimé.
- `vendor/neon.js` régénéré (il manquait dans la copie du projet) ; `.nojekyll` ajouté.
- Dépôt `juleseg/librairie` : contenu poussé sur `main`. GitHub Pages activé ; page publiée vérifiée sur https://juleseg.github.io/Librairie/ (majuscule).
- Aucune nouvelle fonction.

## 0.1.0 — 3 décembre 2026 (étape 3)

- Squelette de l'appli selon `docs/ARCHITECTURE.md`.
- Inscription (e-mail + mot de passe), écran « code à 6 chiffres » avec bouton « renvoyer le code ».
- Connexion, déconnexion, mot de passe oublié (code par e-mail, puis nouveau mot de passe).
- Après chaque connexion : `ensure_personal_library(nom)` puis lecture de la librairie ; page d'accueil vide avec son nom.
- Langue du téléphone par défaut, sélecteur FR/EN mémorisé.
- Messages d'erreur clairs : code faux ou expiré, réseau absent, e-mail déjà utilisé, mot de passe incorrect, trop d'essais.
- SDK Neon (`@neon/neon-js` 0.10.2) figé dans `vendor/neon.js` (D-018).
- Migrations `db/migrations/` inchangées (6 fichiers).
