# Journal des modifications

Les adresses `/v1/` ne changent pas : chaque version ajoute ou corrige, sans retirer ce qui existe.

## 2026-12-14 (première version)
- Analyse en lecture seule des règles d'accès d'un document : pour chaque colonne, ce que lisent les propriétaires, les éditeurs, les lecteurs et le public sans compte, avec la règle qui décide.
- Partage du document lu dans Grist (rôle du public, nombre de personnes par rôle, sans aucune adresse), constaté en interrogeant le document comme un visiteur si le serveur refuse la liste des accès, ou indiqué dans les réglages.
- Contrôle direct d'un document public : chaque table est demandée comme un visiteur sans compte ; les écarts avec l'analyse sont signalés.
- Colonnes marquées sensibles (options de la vue) et alertes : colonnes sensibles lisibles par le public ou par les lecteurs, document public sans règle, téléchargement complet ouvert au public, document public en écriture, formulaires publiés, règles non interprétées, suggestions d'après le nom des colonnes.
- Liste des widgets personnalisés et des formulaires publiés, avec ce qu'ils peuvent montrer au public.
- Démonstration hors Grist avec un document fictif.
