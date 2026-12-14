// Tests de la préparation des règles (js/gestion.js), avec le moteur d'analyse pour l'effet : node tests/test_gestion.js
require('../js/analyse.js'); require('../js/gestion.js');
var A = globalThis.AnalyseAcces, G = globalThis.GestionAcces;
var ok = 0, ko = 0;
function verifier(nom, cond) { if (cond) ok++; else { ko++; console.log('ÉCHEC ' + nom); } }
var P = {}; A.profils('viewers').forEach(function (p) { P[p.id] = p; });
function etat(plan, t, c, prof, bit) { return A.permission(A.preparer(plan.ressources, plan.regles), t, c, P[prof], bit || 'R').etat; }

var meta = {
  ressources: [{ id: 1, tableId: '*', colIds: '*' }, { id: 2, tableId: 'Projets', colIds: '*' }, { id: 3, tableId: 'Projets', colIds: 'Note,Cout' }],
  regles: [
    { id: 1, resource: 2, aclFormula: 'user.Access == VIEWER', permissionsText: '+R', rulePos: 3, memo: 'lecteurs lisent tout' },
    { id: 2, resource: 1, aclFormula: 'user.Access in [OWNER, EDITOR]', permissionsText: '+S', rulePos: 5, memo: '' }
  ]
};

// Fermer une table au public : la règle passe devant le +R existant
var p = G.planRegle(meta, { table: 'Projets', colonnes: '*', cible: 'public', bits: 'R' });
verifier('plan sans erreur', !p.erreur && p.nb === 1);
verifier('règle placée avant la règle existante', p.regles.filter(function (r) { return r.id < 0; })[0].rulePos < 3);
verifier('public ne lit plus, lecteur lit', etat(p, 'Projets', 'Nom', 'public') === 'non' && etat(p, 'Projets', 'Nom', 'lecteur') === 'oui');
verifier('mémo marqué', G.estDuWidget(p.regles.filter(function (r) { return r.id < 0; })[0]) && /^grist-acces : lire refusé à public/.test(p.memo));
verifier('action : une règle, pas de ressource', p.actions.length === 1 && p.actions[0][1] === '_grist_ACLRules');
verifier('déjà en place', G.planRegle({ ressources: p.ressources, regles: p.regles }, { table: 'Projets', colonnes: '*', cible: 'public', bits: 'R' }).erreur === 'Cette règle est déjà en place.');

// Colonnes : une ressource par colonne, conflit avec un groupe existant
var c = G.planRegle(meta, { table: 'Projets', colonnes: ['Budget', 'Courriel'], cible: 'lecteurs', bits: 'RCD' });
verifier('colonnes : deux ressources neuves, C et D ignorés', !c.erreur && c.actions[0][1] === '_grist_ACLResources' && c.actions[0][3].colIds.join() === 'Budget,Courriel' && c.actions[1][3].permissionsText.every(function (t) { return t === '-R'; }));
verifier('colonnes : lecteur et public refusés, éditeur lit', etat(c, 'Projets', 'Budget', 'lecteur') === 'non' && etat(c, 'Projets', 'Budget', 'public') === 'non' && etat(c, 'Projets', 'Budget', 'editeur') === 'oui' && etat(c, 'Projets', 'Nom', 'lecteur') === 'oui');
verifier('conflit de groupe de colonnes', /déjà des règles communes/.test(G.planRegle(meta, { table: 'Projets', colonnes: ['Note'], cible: 'public', bits: 'R' }).erreur));
verifier('colonnes sans permission utile', /lecture et la modification/.test(G.planRegle(meta, { table: 'Projets', colonnes: ['Budget'], cible: 'public', bits: 'CD' }).erreur));

// Écriture : éditeurs privés de suppression
var e = G.planRegle(meta, { table: 'Projets', colonnes: '*', cible: 'editeurs', bits: 'D' });
verifier('éditeur ne supprime plus, propriétaire si', etat(e, 'Projets', 'Nom', 'editeur', 'D') === 'non' && etat(e, 'Projets', 'Nom', 'proprietaire', 'D') === 'oui' && etat(e, 'Projets', 'Nom', 'editeur', 'U') === 'oui');
verifier('lecteur n\'écrit jamais', etat(e, 'Projets', 'Nom', 'lecteur', 'U') === 'non');

// Retrait : seulement les règles du widget, ressource retirée si vide
var apres = { ressources: c.ressources.map(function (r, i) { return r.id < 0 ? { id: 10 + i, tableId: r.tableId, colIds: r.colIds } : r; }), regles: [] };
var map = {}; c.ressources.forEach(function (r, i) { if (r.id < 0) map[r.id] = 10 + i; });
apres.regles = c.regles.map(function (r, i) { return Object.assign({}, r, { id: r.id < 0 ? 100 + i : r.id, resource: map[r.resource] || r.resource }); });
var idW = apres.regles.filter(function (r) { return G.estDuWidget(r); })[0].id;
var rt = G.planRetrait(apres, idW);
verifier('retrait : règle et ressource vide', rt.actions.length === 2 && rt.actions[1][1] === '_grist_ACLResources');
verifier('retrait refusé pour une règle manuelle', /n'a pas été posée/.test(G.planRetrait(apres, 1).erreur));

// Totaux publics
var t = G.planTotaux(meta, { table: 'Projets', colonnes: ['Budget'], fermerSource: true, nomsTables: ['Projets', 'Totaux_Projets'] });
verifier('totaux : table nommée sans collision', t.table === 'Totaux_Projets_2' && t.actions[0][0] === 'AddTable' && t.actions[0][2][1].formula === 'SUM(Projets.all.Budget)');
verifier('totaux : source fermée au public', etat(t, 'Projets', 'Budget', 'public') === 'non' && etat(t, 'Totaux_Projets_2', 'Total_Budget', 'public') === 'oui');

// Structure : les éditeurs la modifient par défaut ; la règle -S la leur retire
var jeu0 = A.preparer(meta.ressources, meta.regles);
verifier('structure : éditeurs par défaut', A.structure(jeu0, P.editeur).etat === 'oui' && A.structure(jeu0, P.lecteur).etat === 'non');
var st = G.planStructure(meta);
verifier('structure : règle avant le +S existant', !st.erreur && st.regles.filter(function (r) { return r.id < 0; })[0].rulePos < 5 && st.actions.length === 1);
verifier('structure : éditeurs privés, propriétaires gardent', A.structure(A.preparer(st.ressources, st.regles), P.editeur).etat === 'non' && A.structure(A.preparer(st.ressources, st.regles), P.proprietaire).etat === 'oui');
verifier('structure : ressource par défaut créée si absente', G.planStructure({ ressources: [], regles: [] }).actions[0][1] === '_grist_ACLResources');
verifier('position sans ressource : à la fin', G.position(meta.regles, null) === 6);
console.log(ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
