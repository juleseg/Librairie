# Feuille de route — prochaines fonctions

Classées par rapport valeur / effort. Valeur : ce que ça change au quotidien. Effort : S (une étape courte), M (une étape), L (plusieurs étapes).

| # | Fonction | Valeur | Effort | Note |
|---|---|---|---|---|
| 1 | **Clé Google Books** (Q-07) | haute | S | à créer par Jules (5 min) ; meilleure couverture des livres français |
| 2 | **Sauvegarde planifiée** | haute | S | script `BACKUP.md` en tâche quotidienne ; aujourd'hui 6 h d'historique seulement |
| 3 | **Corriger une fiche** (titre, auteur, couverture) pour sa librairie | haute | M | répond aussi au risque « catalogue commun » (`AUDIT.md` n° 3) : la correction vaut pour la librairie, pas pour tous |
| 4 | **Ranger par auteur ou par genre** (suggestion « à côté des livres du même auteur ») | haute | M | prolonge D-005 ; garde « premier emplacement libre » en secours |
| 5 | **Export CSV** de Mes livres (et import d'un CSV) | moyenne | S | utile pour assurance, inventaire, passage vers un autre outil |
| 6 | **Scan en lot** : scanner plusieurs livres à la suite, rangement proposé à la fin | moyenne | M | pour la première saisie d'une grande bibliothèque |
| 7 | **Vue visuelle des étagères** (dos des livres, place libre en couleur) | moyenne | M | écartée au cadrage pour la V1 (design « mobile-first, très sobre ») |
| 8 | **Prêts** : « prêté à … le … », rappel | moyenne | M | nouvelle table `loans` rattachée à `copies` |
| 9 | **Livres lus / à lire**, note personnelle | moyenne | S | par compte, pas par librairie |
| 10 | **Supprimer `shelves.name`** et nettoyer les anciens triggers | faible | S | `AUDIT.md` n° 5 |
| 11 | **Passage sur le serveur dédié** | moyenne | L | `MIGRATION-SERVEUR.md` ; à faire quand le serveur est prêt |
| 12 | **Mode hors ligne complet** (scanner sans réseau, envoi au retour) | faible | L | demande une file d'attente locale et la gestion des conflits |

Ordre conseillé : 1 et 2 tout de suite (Jules), puis 3, 4, 5, puis le reste selon l'envie.
