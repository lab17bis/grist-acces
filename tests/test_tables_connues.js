// Tests des tables connues (js/tables-connues.js) avec le moteur d'analyse : node tests/test_tables_connues.js
// tests/regles-budget.json : règles telles que grist-budget les installe (pour Budgets et Budget_lignes).
require('../js/analyse.js');
require('../js/tables-connues.js');
var A = globalThis.AnalyseAcces, T = globalThis.TablesConnues;
var REGLES_BUDGET = require('./regles-budget.json');
var ok = 0, ko = 0;
function verifier(nom, cond) { if (cond) ok++; else { ko++; console.log('ÉCHEC ' + nom); } }

var COLS = {
  Budgets: ['Intitule', 'Projet', 'Exercice', 'Montant_alloue', 'Gestionnaires', 'Communication', 'Message_public', 'Notes', 'Cree_par', 'Acces', 'Public_montant', 'Config_budget'],
  Budget_lignes: ['Budget', 'Libelle', 'Nature', 'Montant_prevu', 'Montant_realise', 'Acces'],
  Notes_diverses: ['Texte']
};
// Construit l'objet d'analyse que lit TablesConnues.alertes, comme le fait app.js.
function analyse(regles, partage) {
  var ressources = [], liste = [], n = 0;
  regles.forEach(function (r, i) {
    var res = ressources.filter(function (x) { return x.tableId === r.table && x.colIds === r.cols; })[0];
    if (!res) { res = { id: ressources.length + 1, tableId: r.table, colIds: r.cols }; ressources.push(res); }
    liste.push({ id: ++n, resource: res.id, aclFormula: r.formule, permissionsText: r.droits, rulePos: i + 1 });
  });
  var jeu = A.preparer(ressources, liste), profils = A.profils(partage.etat === 'public' ? 'viewers' : null);
  var tables = Object.keys(COLS).map(function (tid) {
    var cols = COLS[tid].map(function (c) {
      var lec = {}; profils.forEach(function (p) { lec[p.id] = A.lecture(jeu, tid, c, p); });
      return { colId: c, lecture: lec };
    });
    var conn = T.reconnaitre([{ tableId: tid, colonnes: cols }])[tid];
    if (conn) cols.forEach(function (c) { c.reservee = conn.reservees.indexOf(c.colId) >= 0; });
    return { tableId: tid, colonnes: cols, connue: conn ? conn.connue : null, ressources: jeu.ressources.filter(function (r) { return r.tableId === tid; }) };
  });
  return { partage: partage, tables: tables };
}
var titres = function (l) { return l.map(function (x) { return x.type + ' ' + x.titre; }); };

// Reconnaissance
var rec = T.reconnaitre([{ tableId: 'Budgets', colonnes: COLS.Budgets.map(function (c) { return { colId: c }; }) },
  { tableId: 'Budget_lignes', colonnes: COLS.Budget_lignes.map(function (c) { return { colId: c }; }) },
  { tableId: 'Budgets', colonnes: [{ colId: 'Nom' }] }]);
verifier('Budgets reconnue, colonnes publiques exclues', rec.Budgets && rec.Budgets.reservees.indexOf('Montant_alloue') >= 0 && rec.Budgets.reservees.indexOf('Intitule') < 0 && rec.Budgets.reservees.indexOf('Public_montant') < 0);
verifier('Budget_lignes : toutes les colonnes réservées', rec.Budget_lignes && rec.Budget_lignes.reservees.length === COLS.Budget_lignes.length);
verifier('une table Budgets sans la signature n\'est pas reconnue', T.reconnaitre([{ tableId: 'Budgets', colonnes: [{ colId: 'Nom' }] }]).Budgets === undefined);

// Règles de grist-budget installées : aucune alerte, document public ou non
var l1 = T.alertes(analyse(REGLES_BUDGET, { etat: 'public', role: 'viewers' }));
verifier('règles grist-budget, document public : aucune alerte', l1.length === 0 || console.log(titres(l1)));
verifier('règles grist-budget, document privé : aucune alerte', T.alertes(analyse(REGLES_BUDGET, { etat: 'prive' })).length === 0);
// Avec « Par défaut : rien » en plus (documents de grist-projet)
var avecDefaut = REGLES_BUDGET.concat([{ table: '*', cols: '*', formule: 'user.Access != OWNER', droits: '-CRUD' }]);
verifier('règles grist-budget + refus par défaut : aucune alerte', T.alertes(analyse(avecDefaut, { etat: 'public', role: 'viewers' })).length === 0);

// Sans règle : alerte par table, erreur si public
var l2 = T.alertes(analyse([], { etat: 'public', role: 'viewers' }));
verifier('sans règle, public : 2 erreurs (Budgets, Budget_lignes)', l2.length === 2 && l2.every(function (x) { return x.type === 'error' && /sans règle/.test(x.titre); }));
var l3 = T.alertes(analyse([], { etat: 'prive' }));
verifier('sans règle, privé : 2 avertissements', l3.length === 2 && l3.every(function (x) { return x.type === 'warning'; }));
verifier('la table non reconnue ne donne rien', !l2.some(function (x) { return /Notes_diverses/.test(x.texte); }));

// Règle trop large : Budget_lignes seulement fermée au public, ouverte à tous les lecteurs
var large = [{ table: 'Budget_lignes', cols: '*', formule: 'not user.IsLoggedIn', droits: '-R' }].concat(REGLES_BUDGET.filter(function (r) { return r.table === 'Budgets'; }));
var l4 = T.alertes(analyse(large, { etat: 'public', role: 'viewers' }));
verifier('règle trop large : lecteurs signalés, public non', l4.length === 1 && /tous les lecteurs/.test(l4[0].titre) && /Détail des budgets/.test(l4[0].titre));
// Montants ouverts à tous : public en erreur
var ouvert = REGLES_BUDGET.filter(function (r) { return r.table === 'Budget_lignes'; }).concat([{ table: 'Budgets', cols: '*', formule: 'user.Access == OWNER', droits: '+CRUD' }]);
var l5 = T.alertes(analyse(ouvert, { etat: 'public', role: 'viewers' }));
verifier('montants des budgets lisibles par le public : erreur', l5.some(function (x) { return x.type === 'error' && /Budgets : colonnes réservées lisibles par le public/.test(x.titre) && /Montant_alloue/.test(x.texte); }));

console.log(ok + ' OK, ' + ko + ' échec(s)');
process.exit(ko ? 1 : 0);
