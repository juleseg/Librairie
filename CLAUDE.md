# Consignes pour les sessions Claude du dépôt librairie

## Dashboard nuagepean (contrat d'échange)
- L'admin, la connexion unique et les tickets de librairie dépendent du dashboard
  (dépôt privé juleseg/dashboard, https://dashboard.nuagepean.fr). Le contrat est dans ce dépôt :
  contrats/librairie.md (règles communes : contrats/README.md).
- AVANT de toucher à l'admin (RPC admin_*, missing_report_*, resolve_missing_report, am_i_admin, private.admins),
  à l'auth (Better Auth, JWKS / jwks.json, plugin Generic OAuth `nuagepean`, secrets nuage_oidc_*, route
  /auth/admin-token et secret dashboard_admin_secret), au lien Tickets ou à la route de santé /auth/ok :
  lire contrats/librairie.md.
- APRÈS chaque changement de ces API (RPC créée, renommée, supprimée, signature ou forme de retour changée,
  route ou secret déplacé) : mettre à jour contrats/librairie.md dans le même travail, par une PR sur
  juleseg/dashboard qui ne touche que ce fichier (tu peux la fusionner toi-même), avec une ligne datée au journal.
- Ne jamais casser une signature listée : ajouter une nouvelle fonction, la noter, et ne retirer l'ancienne que
  quand le dashboard a passé la demande correspondante en « Fait ».
- Au début de chaque travail, lire « Demandes en attente » : me proposer les D-librairie-* à faire (ne pas les lancer
  sans mon accord), puis les passer en « Fait » (date + commit/PR). Pour demander quelque chose au dashboard
  (nouvel écran, nouvelle donnée), ajouter une ligne A-librairie-<n>.
- Si juleseg/dashboard est inaccessible : ne rien deviner, et finir la réponse par un bloc « CONTRAT librairie »
  (texte à coller dans le projet dashboard) qui décrit le changement.
- Jamais de secret dans le contrat (seulement des noms de fichiers ou de variables).
