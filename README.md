# grist-acces

> **Widget pour Grist, au Système de design de l'État (DSFR).** Il montre qui peut lire chaque colonne d'un document Grist : propriétaires, éditeurs, lecteurs et public sans compte. Il alerte quand une colonne que vous marquez sensible est lisible par le public ou par les lecteurs, propose les règles qui corrigent, et les pose pour vous, sans formule à écrire.

**Rien sans votre accord** : le widget n'écrit une règle d'accès qu'à votre demande, après un aperçu de son effet. Il ne modifie ni ne retire jamais une règle posée à la main ou par un autre outil. Tout se règle dans Grist, sans toucher au code. Le dépôt ne contient que le code : aucune donnée réelle.

Démonstration avec un document fictif (rien n'est enregistré) : <https://lab17bis.github.io/grist-acces/v1/>

## À quoi ça sert

Un document Grist partagé publiquement est lisible **en entier** par toute personne qui a son lien, quelles que soient les pages et les widgets qu'on lui montre. Masquer une colonne dans une vue, ou un bouton de téléchargement dans un widget, ne protège rien : seules les **règles d'accès** de Grist filtrent les données avant qu'elles quittent le serveur. Ce widget rend ces règles lisibles.

| Zone | Ce qu'elle montre |
| --- | --- |
| **Synthèse** | Le partage du document (public en lecture, public en écriture, réservé aux personnes invitées), le nombre de personnes par rôle, le nombre de règles, les colonnes sensibles et combien sont lisibles par le public |
| **Alertes** | Colonnes sensibles lisibles par le public ou par les lecteurs ; éditeurs qui peuvent contourner les règles en modifiant la structure ; écarts entre l'analyse et ce que le public reçoit vraiment (contrôle direct) ; document public sans règle ; téléchargement complet ouvert au public ; document public en écriture ; formulaires publiés ; règles que le widget n'a pas su lire ; colonnes qui semblent sensibles sans être marquées |
| **Lecture par colonne** | Pour chaque table et chaque colonne : *Lit*, *Ne lit pas* ou *En partie*, pour chacun des quatre profils, avec la règle qui décide. Filtres : colonnes sensibles, lisibles par le public, à examiner ; recherche |
| **Gérer les accès** | Suggestions tirées des colonnes sensibles ; restriction d'une table ou de colonnes pour un profil (public, lecteurs et public, éditeurs, tous sauf les propriétaires) et des permissions (lire, ajouter, modifier, supprimer) ; publication de totaux sans le détail ; liste des règles posées par le widget, avec retrait |
| **Règles par table** | Les règles propres à chaque table, dans l'ordre où Grist les applique, traduites en clair, avec leur statut : *comprise*, *non interprétée*, *posée par le widget* |
| **Widgets et formulaires** | Chaque widget personnalisé (page, adresse, table, accès demandé) et ce qu'il peut montrer au public ; chaque formulaire publié |

*En partie* signifie que la règle dépend de la ligne (condition sur `rec`), de la personne (courriel précis, attribut d'utilisateur) ou d'une formule que le widget ne sait pas lire. Les états ne reposent jamais sur la couleur seule : chaque case porte un symbole et un texte.

## Le brancher en 3 minutes

1. **Être propriétaire du document.** Grist ne montre les règles d'accès qu'aux propriétaires : pour toute autre personne, le widget affiche seulement un message.
2. **Ajouter le widget** sur une page à part : *Ajouter › Ajouter un widget à la page › Personnalisé*, sur n'importe quelle table. Dans le panneau de droite, choisissez *URL personnalisée*, saisissez `https://lab17bis.github.io/grist-acces/v1/` et donnez l'**accès complet au document** (pour lire les règles, les pages et les widgets).
3. **Marquer les colonnes sensibles** : cochez *Sensible* dans le tableau (données personnelles, montants, notes internes…). Le widget signale aussi les colonnes dont le nom évoque une donnée sensible ; il ne les marque pas à votre place.

Placez cette page dans un document où elle n'est visible que des propriétaires, ou cachez-la aux autres par une règle : elle décrit les failles possibles du document.

## Le régler

*Réglages* (en bas du widget, ou dans le panneau de Grist) :

- **Partage du document** : par défaut, le widget lit le partage dans Grist, ou le constate en interrogeant le document comme un visiteur. S'il n'y arrive pas (serveur injoignable), indiquez-le : *partagé publiquement en lecture* ou *réservé aux personnes invitées*. Tant que le partage est inconnu, la colonne *Public* montre ce que lirait un visiteur si le document était public.
- **Signaler les colonnes qui semblent sensibles** : suggestions d'après le nom des colonnes (courriel, téléphone, adresse, montants, commentaires internes…).
- **En-tête et pied** et **Publication** : les mêmes onglets que les autres widgets de la famille. Le widget n'a pas de page publique.

Les colonnes marquées et les réglages sont enregistrés avec la vue, dans le document. Ils ne modifient ni les tables ni les règles.

## Gérer les accès

Dans Grist, le rôle donne les droits (propriétaire, éditeur, lecteur ; le public sans compte a le rôle de lecteur). Une règle d'accès ne peut que les **restreindre**. Pour donner un accès, invitez la personne avec le bon rôle (*Partager*) ou retirez une restriction.

1. **Partir d'une suggestion** (*Préparer*) ou remplir le formulaire *Restreindre un accès* : la table, toute la table ou certaines colonnes, le profil, les permissions retirées. Sur des colonnes, Grist ne règle que la lecture et la modification ; l'ajout et la suppression se règlent sur toute la table.
2. **Voir l'effet** : le widget simule la règle et liste ce qui change (« Public (sans compte) ne lira plus Contacts.Courriel »). Rien n'est encore écrit.
3. **Appliquer** : la règle est posée, l'analyse relancée, et le widget confirme que l'effet prévu est bien là (ou signale l'écart).

Règles posées :

| Profil | Condition écrite |
| --- | --- |
| Public (sans compte) | `not user.IsLoggedIn` |
| Lecteurs et public | `user.Access == VIEWER` |
| Éditeurs | `user.Access == EDITOR` |
| Tous sauf les propriétaires | `user.Access != OWNER` |

- Chaque règle porte dans son mémo la mention `grist-acces`. Le widget ne retire que ces règles-là, jamais les autres.
- Une nouvelle règle est placée **avant** les règles existantes de la même table ou colonne, pour qu'aucune règle plus ancienne ne l'annule.
- Une règle de colonne est posée colonne par colonne. Si une colonne partage déjà un groupe de règles avec d'autres colonnes, le widget refuse et renvoie vers *Permissions avancées* (Grist interdit qu'une colonne figure dans deux groupes).
- Aucune règle ne retire de droits aux propriétaires.
- **Empêcher les éditeurs de modifier la structure** : par défaut, Grist laisse les éditeurs modifier tables, colonnes et formules, ce qui leur permet de contourner les règles qui leur refusent des données. Le widget le signale (les colonnes concernées passent à *En partie*, « contournable ») et propose la règle `user.Access != OWNER` → structure refusée, la même que la case de Grist dans *Permissions avancées*. Les éditeurs gardent la saisie et la modification des lignes.
- **Publier des totaux sans le détail** crée une table `Totaux_<table>` d'une ligne : nombre de lignes et sommes des colonnes choisies, en formules. Option : fermer la table source au public dans le même envoi. C'est la seule action qui crée une table, et seulement à votre demande.

Les règles sur mesure (conditions par équipe, par personne, attributs d'utilisateur, conditions sur les lignes) restent à poser dans *Permissions avancées*.

## Ce qui a changé depuis le dernier contrôle

*Garder cet état comme référence* enregistre le partage, le nombre de personnes par rôle, les règles et les tables lisibles par le public. À la visite suivante, le widget compare et dit ce qui a changé, du plus grave au moins grave.

- La table `Controles_acces` est créée au premier clic, dans le même envoi que sa règle d'accès : seuls les propriétaires la lisent.
- **Aucune adresse** n'est gardée. Celles qui figurent dans une règle sont remplacées par une empreinte : on voit que la règle a changé, pas de qui il s'agit.
- Le widget compare à l'ouverture de la page. **Il ne surveille pas le document en continu.**
- Selon le serveur Grist, le nombre de personnes invitées n'est pas toujours lisible : le widget le dit alors et compare le reste.

## Protéger une colonne : la méthode qui fonctionne

1. **Refuser la lecture par une règle.** *Permissions avancées › Ajouter des règles de table* (ou de colonnes), condition par exemple `user.Access != OWNER` ou `not user.IsLoggedIn`, permission *Lecture* refusée.
2. **Publier des totaux sans le détail.** Pour montrer au public un montant global sans ouvrir les lignes, créez une **table de diffusion** dont les colonnes sont des formules (par exemple `SUM(Budget.all.Engage)`), fermez la table détaillée au public et laissez la table de diffusion lisible. Grist calcule les formules sur toutes les données ; le public ne reçoit que le résultat.
3. **Vérifier** : *Permissions avancées › Voir en tant que* un lecteur, puis en navigation privée pour le public. Relancez le widget (*Actualiser*).

Quand un visiteur ne peut pas lire toutes les données, Grist lui refuse aussi le téléchargement du document complet.

## Fonctionnement et sécurité

- Le widget lit les tables internes de Grist : tables et colonnes, règles d'accès (`_grist_ACLResources`, `_grist_ACLRules`), pages et sections. Il écrit ses propres options et, à votre demande seulement, ses règles d'accès et les tables de totaux. Quand les règles changent, Grist recharge le document et le widget : c'est normal.
- **Partage** : il interroge l'API du document (`/access`) avec le jeton temporaire que Grist donne au widget, en lecture seule. Il ne garde que le rôle du public et le **nombre** de personnes par rôle : aucune adresse n'est affichée ni enregistrée. Si le serveur refuse cette liste au jeton (c'est le cas de certains serveurs Grist), le widget interroge le document **sans être connecté**, comme un visiteur : une réponse veut dire que le document est public, un refus qu'il ne l'est pas. Le nombre de personnes invitées n'est alors pas connu.
- **Contrôle direct** (document public seulement) : chaque table est demandée comme le ferait un visiteur sans compte, une ligne au plus. Le widget compare ce qu'il reçoit à son analyse : une table ou une colonne reçue alors que l'analyse prévoyait un refus est signalée comme un écart (règle sans l'effet attendu). Les colonnes reçues portent la mention *reçue en direct*. Le contenu reçu n'est ni affiché ni conservé : seuls les noms de colonnes servent.
- Aucune donnée ne quitte le document : pas de service extérieur, pas de statistiques de visite.
- **Comment il lit les règles** : comme Grist, règle par règle, des règles de colonnes aux règles de table puis aux règles par défaut ; la première règle qui s'applique décide. Sans règle, le rôle donne la lecture. Les profils types : propriétaire, éditeur, lecteur (connectés), et visiteur anonyme (`anon@getgrist.com`, non connecté, avec le rôle du partage public).

## Limites

- **Analyse indicative.** Elle repère ce qui est ouvert ; elle ne garantit pas ce qui est fermé. Seul Grist applique les règles : contrôlez avec *Voir en tant que*. Le contrôle direct confirme ce que reçoit le public, mais seulement sur la première ligne visible de chaque table : une règle qui ne cache qu'une partie des lignes n'est pas contrôlée ligne à ligne.
- Les conditions comprises : rôle (`user.Access`), courriel, nom, connexion (`user.IsLoggedIn`), comparaisons, `and`, `or`, `not`, `in`, listes, `lower()`. Une condition sur la ligne, sur une personne précise ou sur un attribut d'utilisateur donne *En partie*. Une formule plus complexe est signalée comme non interprétée.
- Les tables de synthèse suivent les règles de leur table source au niveau de la table ; leurs colonnes sont analysées sans les règles de colonnes de la source.
- Le tableau par colonne porte sur la lecture. L'aperçu d'une règle tient aussi compte de l'écriture (ajout, modification, suppression).
- La table de totaux ne regroupe pas par catégorie : elle donne des totaux généraux. Pour des totaux par catégorie, créez une table de synthèse dans une table ouverte, ou des formules à la main.
- Aucun audit RGAA n'a été mené.

## Version stable et version en cours

Dans Grist, utilisez l'adresse de la **version stable** : `https://lab17bis.github.io/grist-acces/v1/`. Elle ne change que pour corriger un défaut, sans toucher aux réglages. Une évolution qui les modifie paraît sous une nouvelle adresse (`v2/`).

### Annoncer une nouvelle version

Le fichier `versions.json`, à la racine du dépôt, permet d'annoncer une future version (`v2/`) aux documents en service. Tant que `proposer` vaut `false`, rien ne s'affiche. Une fois à `true`, les propriétaires d'un document voient un bandeau dans l'éditeur du widget : ils lisent les nouveautés, puis changent de version d'un clic, pour ce widget ou pour tous ceux du document. Seule l'adresse du widget change dans les vues ; les données, les tables, les réglages et les règles d'accès restent en place, et le retour en arrière est possible. Le format du fichier est décrit au début de `commun/migration.js`.

L'adresse sans numéro (`https://lab17bis.github.io/grist-acces/`) suit la version en cours de développement. Elle sert à essayer les nouveautés ; ne l'utilisez pas pour un document en service.

Pour publier une nouvelle version stable : essayez d'abord à l'adresse sans numéro, puis lancez `sh outils/publier-version.sh 1` (ou `2` pour une version qui change les tables). Le script contrôle les pages, copie la version, pose une étiquette et publie. En cas de problème, `sh outils/revenir-version.sh <étiquette>` (ou `<commit> 1`) remet la version stable dans un état antérieur.

Tests : `node tests/test_analyse.js` (moteur d'analyse) et `node tests/test_gestion.js` (préparation des règles), puis, avec un serveur à la racine du dépôt (`python3 -m http.server 8795`), `PORT=8795 python3 tests/test_dans_grist.py` (démonstration et API Grist simulée).

## Tables reconnues des autres outils

Certaines tables posées par d'autres outils de la famille sont reconnues à leurs colonnes (pas seulement à leur nom) : leurs colonnes réservées sont connues sans avoir à les marquer, et des alertes propres s'ajoutent.

| Outil | Table | Colonnes réservées | Alertes |
| --- | --- | --- | --- |
| grist-budget | `Budget_lignes` | toutes | table sans règle ; colonne lisible par le public ; colonne lisible par tous les lecteurs (au lieu de la seule équipe du budget) |
| grist-budget | `Budgets` | toutes sauf les colonnes qu'un budget communiqué montre (intitulé, projet, volet, exercice, communication, message et montants publics) | mêmes alertes |

Une colonne lisible « en partie » (selon la ligne, par exemple par l'équipe d'un budget) ne déclenche pas d'alerte. La liste est déclarative (`js/tables-connues.js`) : pour reconnaître un autre outil, ajoutez une entrée.

## Données partagées avec les autres outils

Ce que fait cet outil : il ne modifie aucune table. Il s'installe sur n'importe quelle table et analyse tout le document, y compris les tables des autres outils de la famille. Il ne crée une table (`Totaux_<table>`) que si vous lui demandez de publier des totaux.

## Autres outils de la même famille

- [grist-questionnaire](https://github.com/lab17bis/grist-questionnaire) : questionnaires au DSFR avec logique conditionnelle.
- [grist-catalogue](https://github.com/lab17bis/grist-catalogue) : catalogue public de fiches au DSFR.
- [grist-graphique](https://github.com/lab17bis/grist-graphique) : tableaux de bord et graphiques au DSFR.
- [grist-projet](https://github.com/lab17bis/grist-projet) : espace d'équipe pour gérer des projets.
- [grist-reunion](https://github.com/lab17bis/grist-reunion) : réunions : ordre du jour, séance, compte rendu et suivi des actions.
- [grist-management](https://github.com/lab17bis/grist-management) : écran de management visuel d'équipe.
- [grist-consultation](https://github.com/lab17bis/grist-consultation) : consultations : boîte à idées, valorisation des réalisations, votes et suites données.
- [grist-annuaire](https://github.com/lab17bis/grist-annuaire) : annuaire des personnes et des structures d'un document.
- [grist-carte](https://github.com/lab17bis/grist-carte) : carte interactive des lignes d'une table.
- [grist-graphe](https://github.com/lab17bis/grist-graphe) : cartographie des acteurs et de leurs liens.

## Écosystème

- **[Grist](https://grist.numerique.gouv.fr)** : tableur-base de données libre ([gristlabs/grist-core](https://github.com/gristlabs/grist-core)), proposé aux agents publics par la [DINUM](https://www.numerique.gouv.fr/) dans [La Suite numérique](https://lasuite.numerique.gouv.fr/). Documentation des règles d'accès : [support.getgrist.com/access-rules](https://support.getgrist.com/access-rules/).
- **[Système de design de l'État (DSFR)](https://www.systeme-de-design.gouv.fr/)** ([GouvernementFR/dsfr](https://github.com/GouvernementFR/dsfr)). Son usage est réservé aux sites des services de l'État.
- **[Communauté Grist francophone](https://forum.grist.libre.sh/)**.

## Mots-clés

Grist, widget Grist, règles d'accès, permissions avancées, droits d'accès, audit, contrôle d'accès, données personnelles, RGPD, protection des données, partage public, document public, formulaire publié, DSFR, Système de design de l'État, La Suite numérique, DINUM, service public, logiciel libre.

## Licence

Code sous licence MIT (voir `LICENSE`). Le DSFR embarqué dans `vendor/dsfr/` conserve sa propre licence. Réutilisation, adaptation et contributions bienvenues.

Conçu par le Lab 17 bis, laboratoire d'innovation publique de l'académie de Reims. Contact : <lab17bis@ac-reims.fr>
