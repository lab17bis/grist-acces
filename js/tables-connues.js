/*
 * grist-acces – tables connues : tables posées par d'autres outils de la famille, reconnues à leurs colonnes.
 * Chaque entrée dit quelles colonnes doivent rester réservées. La liste est déclarative : pour reconnaître
 * un nouvel outil, ajoutez une entrée ; le reste du widget n'a pas à changer.
 *
 *   table, signature : nom de la table et colonnes qui la distinguent d'une table du même nom posée par quelqu'un d'autre
 *   reservees        : « * » (toutes) ou la liste des colonnes ; ouvertes : l'inverse, tout sauf ces colonnes
 *   lecteursPermis   : true si les lecteurs invités peuvent lire ces colonnes ; seul le public est alors en cause
 *   regles           : où installer les règles prévues par l'outil
 */
(function (global) {
  'use strict';
  var CONNUES = [
    { table: 'Budget_lignes', signature: ['Budget', 'Montant_prevu'], outil: 'grist-budget', libelle: 'Détail des budgets',
      reservees: '*', equipe: 'l\'équipe du budget', regles: 'grist-budget, Réglages › Données › Règles d\'accès' },
    { table: 'Budgets', signature: ['Intitule', 'Montant_alloue', 'Communication'], outil: 'grist-budget', libelle: 'Budgets',
      // Colonnes qu'un budget communiqué montre au public ; toutes les autres sont réservées à l'équipe.
      ouvertes: ['Intitule', 'Projet', 'Volet', 'Projet_nom', 'Exercice', 'Communication', 'Message_public', 'Public_montant', 'Public_realise', 'Public_repartition', 'Config_budget'],
      equipe: 'l\'équipe du budget', regles: 'grist-budget, Réglages › Données › Règles d\'accès' },

    // grist-annuaire : les personnes invitées consultent l'annuaire, jamais un visiteur sans compte.
    { table: 'Personnes', signature: ['Nom', 'Gestion_annuaire'], outil: 'grist-annuaire', libelle: 'Annuaire des personnes', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-annuaire, Réglages › Données › Règles d\'accès' },

    // grist-consultation : qui a voté, avec quelle adresse, et les codes de vote.
    { table: 'Votes', signature: ['Consultation', 'Proposition', 'Votant'], outil: 'grist-consultation', libelle: 'Votes', reservees: ['Votant', 'Code', 'Courriel'], lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-consultation, Réglages › Données' },
    { table: 'Votants', signature: ['Email', 'Nom'], outil: 'grist-consultation', libelle: 'Liste des votants', reservees: ['Email', 'Nom'], lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-consultation, Réglages › Données' },
    { table: 'Votes_publics', signature: ['Consultation', 'Proposition'], outil: 'grist-consultation', libelle: 'Votes du formulaire public', reservees: ['Code', 'Courriel'],
      equipe: 'les propriétaires', regles: 'grist-consultation, Réglages › Données' },
    { table: 'Codes_vote', signature: ['Code'], outil: 'grist-consultation', libelle: 'Codes de vote', reservees: '*',
      equipe: 'les propriétaires', regles: 'grist-consultation, Réglages › Données' },
    { table: 'Propositions_publiques', signature: ['Consultation', 'Titre'], outil: 'grist-consultation', libelle: 'Propositions à modérer', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes qui gèrent la consultation', regles: 'grist-consultation, Réglages › Données' },
    { table: 'Propositions_deposees', signature: ['Consultation', 'Titre'], outil: 'grist-consultation', libelle: 'Propositions à modérer', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes qui gèrent la consultation', regles: 'grist-consultation, Réglages › Données' },

    { table: 'Arguments', signature: ['Proposition', 'Sens', 'Depose_par'], outil: 'grist-consultation', libelle: 'Arguments d\'une consultation', reservees: ['Depose_par'], lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-consultation, Réglages › Données' },

    // grist-management : charge vécue par personne, équipes et managers.
    { table: 'Charge', signature: ['Saisi_par', 'Nominatif'], outil: 'grist-management', libelle: 'Charge vécue', reservees: ['Saisi_par', 'Nom'],
      equipe: 'chaque personne pour ses propres réponses', regles: 'grist-management, Réglages › Données' },
    { table: 'Affectations', signature: ['Email', 'Equipes', 'Manager_de'], outil: 'grist-management', libelle: 'Équipes et managers', reservees: ['Email', 'Equipes', 'Manager_de'],
      equipe: 'chaque personne pour sa propre ligne', regles: 'grist-management, Réglages › Données' },

    // grist-reunion : présences nominatives et propositions reçues par formulaire.
    { table: 'Presences', signature: ['Reunion'], outil: 'grist-reunion', libelle: 'Présences aux réunions', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes invitées', regles: null },
    { table: 'Avis_reunion', signature: ['Reunion', 'Note'], outil: 'grist-reunion', libelle: 'Utilité ressentie des réunions', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-reunion, Réglages › Données' },
    { table: 'Propositions_publiques', signature: ['Reunion', 'Titre'], outil: 'grist-reunion', libelle: 'Points proposés par formulaire', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-reunion, Réglages › Données' },
    { table: 'Points_proposes', signature: ['Reunion', 'Titre'], outil: 'grist-reunion', libelle: 'Points proposés par formulaire', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes invitées', regles: 'grist-reunion, Réglages › Données' },

    // grist-projet : mesures d'un projet, avec les mêmes droits que ses actions.
    { table: 'Indicateurs', signature: ['Projet', 'Cible', 'Releve_le'], outil: 'grist-projet', libelle: 'Indicateurs des projets', reservees: '*', lecteursPermis: true,
      equipe: 'les personnes qui voient le projet', regles: 'grist-projet, Réglages › Données' },

    // grist-acces : états gardés pour comparer.
    { table: 'Controles_acces', signature: ['Fait_le', 'Partage', 'Detail'], outil: 'grist-acces', libelle: 'Contrôles gardés', reservees: '*',
      equipe: 'les propriétaires', regles: null }
  ];

  // tables : [{ tableId, colonnes: [{ colId }] }]. Renvoie { tableId: { connue, reservees: [colId] } }.
  function reconnaitre(tables, liste) {
    var res = {};
    (tables || []).forEach(function (t) {
      var ids = (t.colonnes || []).map(function (c) { return c.colId; });
      (liste || CONNUES).forEach(function (k) {
        if (k.table !== t.tableId || !k.signature.every(function (s) { return ids.indexOf(s) >= 0; })) return;
        var reservees = k.reservees === '*' ? ids.slice() : k.reservees ? ids.filter(function (c) { return k.reservees.indexOf(c) >= 0; }) : ids.filter(function (c) { return (k.ouvertes || []).indexOf(c) < 0; });
        res[t.tableId] = { connue: k, reservees: reservees };
      });
    });
    return res;
  }

  // Alertes propres aux tables reconnues. a : analyse (tables avec colonnes, lecture par profil, ressources).
  function alertes(a, esc) {
    esc = esc || function (x) { return String(x); };
    var l = [], p = a.partage || {}, public_ = p.etat === 'public';
    a.tables.forEach(function (t) {
      if (!t.connue) return;
      var k = t.connue, res = t.colonnes.filter(function (c) { return c.reservee; });
      if (!res.length) return;
      var code = function (cs) { return cs.slice(0, 8).map(function (c) { return '<code>' + esc(t.tableId) + '.' + esc(c.colId) + '</code>'; }).join(', ') + (cs.length > 8 ? ' et ' + (cs.length - 8) + ' autre(s)' : ''); };
      var geste = function (verbe) { return k.regles ? verbe + ' les règles depuis ' + esc(k.regles) + '.' : 'Fermez-les au public dans <a href="#/gerer">Gérer les accès</a>.'; };
      // Document réservé aux personnes invitées, et colonnes qu'elles peuvent lire : rien à signaler.
      if (k.lecteursPermis && p.etat === 'prive') return;
      if (!t.ressources.length && res.some(function (c) { return !c.lecture || c.lecture.public.etat !== 'non' || c.recuParPublic || !k.lecteursPermis && c.lecture.lecteur.etat === 'oui'; })) {
        l.push({ type: public_ ? 'error' : 'warning', titre: k.libelle + ' (' + k.outil + ') sans règle d\'accès',
          texte: 'La table <code>' + esc(t.tableId) + '</code> n\'a aucune règle : toute personne qui ouvre le document la lit en entier' + (public_ ? ', public compris' : '') + '. ' + (k.regles ? 'Installez les règles prévues depuis ' + esc(k.regles) + '.' : 'Fermez-la au public dans <a href="#/gerer">Gérer les accès</a>.') });
        return;
      }
      var pub = res.filter(function (c) { return c.lecture.public.etat === 'oui' || c.recuParPublic; });
      if (pub.length && p.etat !== 'prive') {
        l.push({ type: public_ ? 'error' : 'warning', titre: k.libelle + ' : colonnes réservées lisibles ' + (public_ ? 'par le public' : 'si le document devient public'),
          texte: code(pub) + '. Elles devraient rester réservées : ' + esc(k.equipe) + '. ' + geste('Réinstallez') });
      }
      var lec = res.filter(function (c) { return c.lecture.lecteur.etat === 'oui'; });
      if (lec.length && !k.lecteursPermis) {
        l.push({ type: 'warning', titre: k.libelle + ' : colonnes réservées lisibles par tous les lecteurs',
          texte: code(lec) + '. Tout lecteur du document les lit, pas seulement ' + esc(k.equipe) + '. ' + geste('Réinstallez') });
      }
    });
    return l;
  }

  global.TablesConnues = { CONNUES: CONNUES, reconnaitre: reconnaitre, alertes: alertes };
})(typeof window !== 'undefined' ? window : globalThis);
