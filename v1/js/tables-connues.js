/*
 * grist-acces – tables connues : tables posées par d'autres outils de la famille, reconnues à leurs colonnes.
 * Chaque entrée dit quelles colonnes doivent rester réservées. La liste est déclarative : pour reconnaître
 * un nouvel outil, ajoutez une entrée ; le reste du widget n'a pas à changer.
 */
(function (global) {
  'use strict';
  var CONNUES = [
    { table: 'Budget_lignes', signature: ['Budget', 'Montant_prevu'], outil: 'grist-budget', libelle: 'Détail des budgets',
      reservees: '*', equipe: 'l\'équipe du budget', regles: 'grist-budget, Réglages › Données › Règles d\'accès' },
    { table: 'Budgets', signature: ['Intitule', 'Montant_alloue', 'Communication'], outil: 'grist-budget', libelle: 'Budgets',
      // Colonnes qu'un budget communiqué montre au public ; toutes les autres sont réservées à l'équipe.
      ouvertes: ['Intitule', 'Projet', 'Volet', 'Projet_nom', 'Exercice', 'Communication', 'Message_public', 'Public_montant', 'Public_realise', 'Public_repartition', 'Config_budget'],
      equipe: 'l\'équipe du budget', regles: 'grist-budget, Réglages › Données › Règles d\'accès' }
  ];

  // tables : [{ tableId, colonnes: [{ colId }] }]. Renvoie { tableId: { connue, reservees: [colId] } }.
  function reconnaitre(tables, liste) {
    var res = {};
    (tables || []).forEach(function (t) {
      var ids = (t.colonnes || []).map(function (c) { return c.colId; });
      (liste || CONNUES).forEach(function (k) {
        if (k.table !== t.tableId || !k.signature.every(function (s) { return ids.indexOf(s) >= 0; })) return;
        var reservees = k.reservees === '*' ? ids.slice() : ids.filter(function (c) { return (k.ouvertes || []).indexOf(c) < 0; });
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
      if (!t.ressources.length) {
        l.push({ type: public_ ? 'error' : 'warning', titre: k.libelle + ' (' + k.outil + ') sans règle d\'accès',
          texte: 'La table <code>' + esc(t.tableId) + '</code> n\'a aucune règle : toute personne qui ouvre le document la lit en entier' + (public_ ? ', public compris' : '') + '. Installez les règles prévues depuis ' + esc(k.regles) + '.' });
        return;
      }
      var pub = res.filter(function (c) { return c.lecture.public.etat === 'oui' || c.recuParPublic; });
      if (pub.length && p.etat !== 'prive') {
        l.push({ type: public_ ? 'error' : 'warning', titre: k.libelle + ' : colonnes réservées lisibles ' + (public_ ? 'par le public' : 'si le document devient public'),
          texte: code(pub) + '. Elles devraient rester réservées à ' + esc(k.equipe) + '. Réinstallez les règles depuis ' + esc(k.regles) + '.' });
      }
      var lec = res.filter(function (c) { return c.lecture.lecteur.etat === 'oui'; });
      if (lec.length) {
        l.push({ type: 'warning', titre: k.libelle + ' : colonnes réservées lisibles par tous les lecteurs',
          texte: code(lec) + '. Tout lecteur du document les lit, pas seulement ' + esc(k.equipe) + '. Réinstallez les règles depuis ' + esc(k.regles) + '.' });
      }
    });
    return l;
  }

  global.TablesConnues = { CONNUES: CONNUES, reconnaitre: reconnaitre, alertes: alertes };
})(typeof window !== 'undefined' ? window : globalThis);
