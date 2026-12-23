# Journal des modifications

Les adresses `/v1/` ne changent pas : chaque version ajoute ou corrige, sans retirer ce qui existe.

## 2026-12-24

- Prêt pour une future version : quand le dépôt en annonce une, les propriétaires du document peuvent changer de version depuis l'éditeur, sans rien recopier. Rien ne s'affiche pour l'instant.
- Depuis votre dernier contrôle : partage ouvert, personnes ajoutées, règles retirées, tables exposées. L'état de référence est gardé dans `Controles_acces`, table réservée aux propriétaires, sans aucune adresse.
- Nouvelles tables reconnues : `Arguments`, `Avis_reunion`, `Indicateurs`, `Controles_acces`, `Propositions_deposees`, `Points_proposes`.
- Bandeau de chiffres harmonisé dans tous les widgets : même présentation, mêmes repères au téléphone et en thème sombre.

## 2026-12-23

- Tableau plus large que l'écran : il défile aussi au clavier dans Safari.
- Deux écrans : « Analyser » (toutes les alertes) et « Gérer les accès ».
- États « Lit », « En partie », « Ne lit pas » en badges du DSFR.
- Tables reconnues en plus : annuaire, votes et votants, codes de vote, charge vécue, affectations, présences, propositions reçues par formulaire. Rien n'est signalé quand la lecture par les personnes invitées est normale.
- Impression : la page n'est plus blanche.
- Clavier et lecteurs d'écran : à chaque changement d'écran, le titre reçoit le focus ; il est repris dans le titre de l'onglet du navigateur. Seuls les messages courts sont annoncés, pas la page entière.
- Thème clair, sombre ou automatique : un seul choix dans le pied de page, commun à tous les widgets.
- Pied de page : liens obligatoires (mentions légales, données personnelles, cookies) et déclaration d'accessibilité à renseigner dans « En-tête et pied » ; la déclaration suit le modèle officiel et s'affiche depuis la mention du pied de page. L'onglet Publication signale ce qui manque pour une page publique.
- Volets dépliants : présentation de l'accordéon du DSFR.
- Éditeur : la barre et ses rubriques suivent le DSFR (navigation principale, puis onglets posés sur le panneau) ; « Enregistrer » est centré dans sa ligne ; sur un écran étroit, la navigation passe dessous et défile.

## 2026-12-22 (corrections issues de l'audit)
- Réglages : fermer ou recharger la page avec des réglages non enregistrés demande une confirmation. (Changer de page dans Grist retire le widget sans prévenir : aucun widget ne peut l'empêcher.)
- Accessibilité des réglages : la rubrique ouverte est annoncée comme titre et comme zone principale de la page.
- Téléphone : les sous-rubriques des réglages s'affichent sous les onglets, et non plus au-dessus ; plus de débordement en largeur.
- Publication : contrôle rapide des pages (`tests/test_fumee.py`), étiquette à chaque version stable (`outils/publier-version.sh`) et retour arrière (`outils/revenir-version.sh`).

## 2026-12-18 (détail du compteur de visites)
- `commun/configuration.js` recopié (option facultative `detail` de l'onglet Statistiques, sans effet sur cet outil).

## 2026-12-15 (Correctif éditeur de page)
- Éditeur de page (bloc-marque, boutons, pied) : un clic sur un bouton n'est plus perdu quand un champ de saisie d'image vient de perdre le focus

## 2026-12-15 (bloc-marque par défaut)
- Bloc-marque « République française » affiché par défaut dès l'installation (en-tête et pied de page). Il se modifie ou se retire dans *En-tête et pied*. Un bloc-marque déjà vidé volontairement reste vide.

## 2026-12-15 (tables reconnues)
- Les tables `Budgets` et `Budget_lignes` de grist-budget sont reconnues à leurs colonnes : badge « reconnue : grist-budget », colonnes réservées signalées, plus de suggestion « à examiner » pour elles.
- Nouvelles alertes : table de budget sans règle d'accès (erreur si le document est public), colonnes réservées lisibles par le public, ou par tous les lecteurs au lieu de la seule équipe du budget. Avec les règles installées par grist-budget, aucune alerte.
- Liste déclarative des tables connues (`js/tables-connues.js`), à compléter pour d'autres outils.

## 2026-12-14 (gérer les accès)
- Nouvelle zone « Gérer les accès » : suggestions tirées des colonnes sensibles, restriction d'une table ou de colonnes pour un profil (public, lecteurs et public, éditeurs, tous sauf les propriétaires) et des permissions choisies, sans formule à écrire.
- Aperçu de l'effet avant toute écriture, confirmation, puis vérification après rechargement.
- Règles marquées « grist-acces » dans leur mémo, placées avant les règles existantes ; seules ces règles peuvent être retirées depuis le widget.
- Publication de totaux sans le détail : table `Totaux_<table>` à formules, avec fermeture facultative de la table source au public.
- Statut de chaque règle affiché : comprise, non interprétée, posée par le widget.
- Éditeurs qui modifient la structure : signalés (ils peuvent contourner les règles) ; règle proposée pour le leur retirer.

## 2026-12-14 (première version)
- Analyse en lecture seule des règles d'accès d'un document : pour chaque colonne, ce que lisent les propriétaires, les éditeurs, les lecteurs et le public sans compte, avec la règle qui décide.
- Partage du document lu dans Grist (rôle du public, nombre de personnes par rôle, sans aucune adresse), constaté en interrogeant le document comme un visiteur si le serveur refuse la liste des accès, ou indiqué dans les réglages.
- Contrôle direct d'un document public : chaque table est demandée comme un visiteur sans compte ; les écarts avec l'analyse sont signalés.
- Colonnes marquées sensibles (options de la vue) et alertes : colonnes sensibles lisibles par le public ou par les lecteurs, document public sans règle, téléchargement complet ouvert au public, document public en écriture, formulaires publiés, règles non interprétées, suggestions d'après le nom des colonnes.
- Liste des widgets personnalisés et des formulaires publiés, avec ce qu'ils peuvent montrer au public.
- Démonstration hors Grist avec un document fictif.
