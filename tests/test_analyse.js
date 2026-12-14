// Tests du moteur d'analyse (js/analyse.js), sans navigateur : node tests/test_analyse.js
require('../js/analyse.js');
var A = globalThis.AnalyseAcces;
var ok = 0, ko = 0;
function verifier(nom, cond) { if (cond) ok++; else { ko++; console.log('ÉCHEC ' + nom); } }

var P = A.profils('viewers'), parId = {};
P.forEach(function (p) { parId[p.id] = p; });
function v(formule, profil) { return A.verite(A.evaluer(A.analyser(formule), parId[profil])); }

// Formules courantes
verifier('vide = vrai', v('', 'lecteur') === true);
verifier('OWNER', v('user.Access == OWNER', 'proprietaire') === true && v('user.Access == OWNER', 'lecteur') === false);
verifier('!= OWNER', v('user.Access != OWNER', 'public') === true);
verifier('in liste', v('user.Access in [EDITOR, OWNER]', 'editeur') === true && v('user.Access in [EDITOR, OWNER]', 'lecteur') === false);
verifier('not in', v('user.Access not in [OWNER]', 'lecteur') === true);
verifier('tuple', v('user.Access in (OWNER, EDITOR)', 'editeur') === true);
verifier('courriel anonyme', v("user.Email == 'anon@getgrist.com'", 'public') === true && v("user.Email == 'anon@getgrist.com'", 'lecteur') === false);
verifier('courriel précis : selon la personne', v("user.Email == 'a@exemple.fr'", 'lecteur') === null && v("user.Email == 'a@exemple.fr'", 'public') === false);
verifier('IsLoggedIn', v('not user.IsLoggedIn', 'public') === true && v('not user.IsLoggedIn', 'lecteur') === false);
verifier('not user.Email', v('not user.Email', 'lecteur') === false);
verifier('lower()', v("user.Email.lower() == 'anon@getgrist.com'", 'public') === true);
verifier('rec : selon les lignes', v('rec.Public == True', 'public') === null);
verifier('et court-circuit', v('user.Access == OWNER and rec.X', 'lecteur') === false);
verifier('ou court-circuit', v('user.Access == VIEWER or rec.X', 'lecteur') === true);
verifier('not et parenthèses', v('not (user.Access == OWNER)', 'lecteur') === true);
verifier('attribut utilisateur : personne', A.evaluer(A.analyser('user.Equipe.Nom == rec.Equipe'), parId.lecteur).r.personne === 1);
verifier('fonction inconnue', v('len(user.Email) > 3', 'lecteur') === null);
verifier('formule illisible', A.analyser('user.Access ==').t === '?');
verifier('comparaison enchaînée', v('1 < 2 < 3', 'lecteur') === true);
verifier('permissions', JSON.stringify(A.permissions('+R-U')) === '{"R":"+","U":"-"}' && A.permissions('all').R === '+' && A.permissions('none').R === '-');

// Jeu de règles : ressources et ordre
var ressources = [{ id: 1, tableId: '', colIds: '' }, { id: 2, tableId: 'Budgets', colIds: '*' }, { id: 3, tableId: 'Projets', colIds: 'Note,Cout' },
  { id: 4, tableId: '*', colIds: '*' }, { id: 5, tableId: 'Projets', colIds: '*' }, { id: 6, tableId: '*SPECIAL', colIds: 'FullCopies' }];
var regles = [
  { id: 1, resource: 1, permissions: 63, permissionsText: '', aclFormula: '' },
  { id: 2, resource: 2, aclFormula: 'user.Access != OWNER', permissionsText: '-R', rulePos: 1, memo: 'Budget réservé' },
  { id: 3, resource: 3, aclFormula: 'user.Access == VIEWER', permissionsText: '-R', rulePos: 2 },
  { id: 4, resource: 3, aclFormula: 'user.Access == OWNER', permissionsText: '+R', rulePos: 1 },
  { id: 5, resource: 5, aclFormula: 'rec.Public != True and user.Email == "anon@getgrist.com"', permissionsText: '-R', rulePos: 3 },
  { id: 6, resource: 4, aclFormula: '', permissionsText: '+R-CUD', rulePos: 9 },
  { id: 7, resource: 4, aclFormula: 'user.Access in [EDITOR, OWNER]', permissionsText: '+S', rulePos: 4 },
  { id: 8, resource: 4, userAttributes: '{"name":"Equipe","tableId":"Equipes","charId":"Email","lookupColId":"Email"}' }
];
var jeu = A.preparer(ressources, regles);
function lec(t, c, p) { return A.lecture(jeu, t, c, parId[p]).etat; }
verifier('règles comptées', jeu.nbRegles === 6 && jeu.attributs[0] === 'Equipe' && jeu.speciales.FullCopies);
verifier('table bloquée sauf propriétaires', lec('Budgets', 'Montant', 'proprietaire') === 'oui' && lec('Budgets', 'Montant', 'lecteur') === 'non' && lec('Budgets', 'Montant', 'public') === 'non');
verifier('colonne : propriétaire passe avant le refus', lec('Projets', 'Note', 'proprietaire') === 'oui' && lec('Projets', 'Note', 'lecteur') === 'non');
verifier('colonne : éditeur retombe sur la table', lec('Projets', 'Note', 'editeur') === 'oui');
verifier('lignes : public en partie', lec('Projets', 'Nom', 'public') === 'partiel' && A.lecture(jeu, 'Projets', 'Nom', parId.public).raisons.indexOf('lignes') >= 0);
verifier('lignes : lecteur non concerné', lec('Projets', 'Nom', 'lecteur') === 'oui');
verifier('table sans règle : défaut', lec('Autre', 'X', 'public') === 'oui');
var prive = A.profils(null)[3];
verifier('document non public : aucun accès', A.lecture(jeu, 'Autre', 'X', prive).etat === 'non');
verifier('copie complète : propriétaire seulement via FullCopies vide -> selon lecture', A.copieComplete(jeu, parId.lecteur, 'non').etat === 'non');

// Règle « selon la personne »
var jeu2 = A.preparer([{ id: 1, tableId: 'Notes', colIds: '*' }], [{ id: 1, resource: 1, aclFormula: 'user.Email not in ["a@exemple.fr"]', permissionsText: '-R', rulePos: 1 }]);
var r2 = A.lecture(jeu2, 'Notes', 'Texte', parId.lecteur);
verifier('selon la personne', r2.etat === 'partiel' && r2.raisons.indexOf('personne') >= 0);
verifier('public : courriel anonyme exclu de la liste -> refusé', A.lecture(jeu2, 'Notes', 'Texte', parId.public).etat === 'non');

// Suggestions
verifier('suggestions', A.semblesSensible('Courriel') && A.semblesSensible('Montant_engage') && A.semblesSensible('X', 'Téléphone') && !A.semblesSensible('Nom') && !A.semblesSensible('Statut'));

console.log(ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
