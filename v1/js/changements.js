/*
 * grist-acces – ce qui a changé depuis le dernier contrôle.
 *
 * L'état gardé tient en une ligne de la table Controles_acces (réservée aux propriétaires) : partage, nombre de
 * personnes par rôle, règles d'accès, tables lisibles par le public. Aucune adresse : celles qui figurent dans une
 * règle sont remplacées par une empreinte courte, assez pour voir qu'une règle a changé, pas pour retrouver la personne.
 *
 * Fonctions pures, testées avec Node (tests/test_changements.js). Rien n'est surveillé : la comparaison se fait à l'ouverture.
 */
(function (global) {
  'use strict';
  var TABLE = 'Controles_acces', MEMO = 'grist-acces : contrôles gardés, réservés aux propriétaires';
  var COLONNES = [
    { id: 'Fait_le', type: 'DateTime:Europe/Paris', label: 'Fait le', isFormula: false, formula: 'NOW()' },
    { id: 'Partage', type: 'Text', label: 'Partage', isFormula: false, formula: '' },
    { id: 'Proprietaires', type: 'Int', label: 'Propriétaires', isFormula: false, formula: '' },
    { id: 'Editeurs', type: 'Int', label: 'Éditeurs', isFormula: false, formula: '' },
    { id: 'Lecteurs', type: 'Int', label: 'Lecteurs', isFormula: false, formula: '' },
    { id: 'Nb_regles', type: 'Int', label: 'Nombre de règles', isFormula: false, formula: '' },
    { id: 'Detail', type: 'Text', label: 'Détail (règles et tables, sans adresse)', isFormula: false, formula: '' }];

  function empreinte(t) { var h = 5381; t = String(t).toLowerCase(); for (var i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36).slice(0, 5); }
  function sansAdresse(t) { return String(t || '').replace(/[^\s"'<>(),;[\]=]+@[^\s"'<>(),;[\]=]+/g, function (a) { return 'adresse·' + empreinte(a); }); }
  function pluriel(n, s, p) { return n + ' ' + (n > 1 ? (p || s + 's') : s); }

  // brut : { ressources, regles } ; analyse : résultat de calculer() (partage, tables).
  function photographier(brut, analyse) {
    var res = {}; (brut.ressources || []).forEach(function (r) { res[r.id] = r; });
    var regles = (brut.regles || []).filter(function (r) { return res[r.resource] && res[r.resource].tableId !== TABLE && (r.permissionsText || r.aclFormula); }).map(function (r) {
      var x = res[r.resource];
      return { t: x.tableId, c: x.colIds, f: sansAdresse(r.aclFormula), p: r.permissionsText || '', m: sansAdresse(r.memo).slice(0, 160) };
    });
    var tables = {};
    analyse.tables.forEach(function (t) { if (t.tableId !== TABLE && !t.synthese) tables[t.tableId] = t.resume.public; });
    var p = analyse.partage || {}, c = p.comptes || null;
    return { partage: p.etat === 'public' ? 'public:' + (p.role || 'viewers') : p.etat || 'inconnu', comptes: c ? { owners: c.owners, editors: c.editors, viewers: c.viewers } : null, regles: regles, tables: tables };
  }
  function versLigne(e) {
    var c = e.comptes || {};
    return { Partage: e.partage, Proprietaires: e.comptes ? c.owners : null, Editeurs: e.comptes ? c.editors : null, Lecteurs: e.comptes ? c.viewers : null, Nb_regles: e.regles.length, Detail: JSON.stringify({ regles: e.regles, tables: e.tables }) };
  }
  function depuisLigne(l) {
    var d; try { d = JSON.parse(l.Detail || '{}'); } catch (e) { return null; }
    if (!Array.isArray(d.regles) || !d.tables) return null;
    return { le: l.Fait_le, partage: l.Partage || 'inconnu', comptes: typeof l.Lecteurs === 'number' && typeof l.Proprietaires === 'number' ? { owners: l.Proprietaires, editors: l.Editeurs, viewers: l.Lecteurs } : null, regles: d.regles, tables: d.tables };
  }
  function dernier(lignes) { return (lignes || []).filter(function (l) { return l.Detail; }).sort(function (a, b) { return (b.Fait_le || 0) - (a.Fait_le || 0) || b.id - a.id; }).map(depuisLigne).filter(Boolean)[0] || null; }

  function nomRegle(r) { return (r.m ? '« ' + r.m.replace(/^grist-acces : /, '') + ' »' : 'la règle « ' + (r.f || 'tout le monde') + ' : ' + r.p + ' »') + ' (' + (r.t === '*' ? 'tout le document' : r.t + (r.c === '*' ? '' : '.' + r.c.replace(/,/g, ', '))) + ')'; }
  function cle(r) { return [r.t, r.c, r.f, r.p].join('|'); }
  function moins(a, b) { // a sans b, en tenant compte des doublons
    var n = {}; b.forEach(function (r) { var k = cle(r); n[k] = (n[k] || 0) + 1; });
    return a.filter(function (r) { var k = cle(r); if (n[k]) { n[k]--; return false; } return true; });
  }

  // -> [{ type: 'error' | 'warning' | 'info' | 'success', badge, texte }]. Du plus grave au moins grave ; toujours une dernière ligne qui conclut.
  function comparer(avant, apres) {
    var l = [], ouvert = function (p) { return p.indexOf('public') === 0; };
    if (avant.partage !== apres.partage) {
      if (apres.partage === 'inconnu' || avant.partage === 'inconnu') l.push({ type: 'info', badge: 'Partage non comparé', texte: 'Le partage n\'a pas pu être lu ' + (apres.partage === 'inconnu' ? 'aujourd\'hui' : 'au dernier contrôle') + '.' });
      else if (ouvert(apres.partage) && !ouvert(avant.partage)) l.push({ type: 'error', badge: 'Partage ouvert', texte: 'Le document est devenu ' + (apres.partage === 'public:viewers' ? 'lisible' : 'modifiable') + ' par toute personne qui a le lien.' });
      else if (!ouvert(apres.partage)) l.push({ type: 'success', badge: 'Partage fermé', texte: 'Le document n\'est plus public.' });
      else l.push(apres.partage === 'public:viewers' ? { type: 'success', badge: 'Partage réduit', texte: 'Le public lit encore le document, mais ne le modifie plus.' } : { type: 'error', badge: 'Partage élargi', texte: 'Le public peut maintenant modifier le document.' });
    }
    var perdues = moins(avant.regles, apres.regles), ajoutees = moins(apres.regles, avant.regles);
    if (perdues.length) l.push({ type: 'warning', badge: pluriel(perdues.length, 'règle retirée', 'règles retirées'), texte: perdues.slice(0, 6).map(nomRegle).join(' ; ') + (perdues.length > 6 ? ' ; et ' + (perdues.length - 6) + ' autres' : '') + '.' });
    var exposees = Object.keys(apres.tables).filter(function (t) { return avant.tables[t] === 'non' && apres.tables[t] !== 'non'; });
    if (exposees.length) l.push({ type: ouvert(apres.partage) ? 'error' : 'warning', badge: pluriel(exposees.length, 'table exposée', 'tables exposées'), texte: exposees.join(', ') + (exposees.length > 1 ? ' étaient fermées' : ' était fermée') + ' au public et ne l\'' + (exposees.length > 1 ? 'sont' : 'est') + ' plus entièrement' + (ouvert(apres.partage) ? '.' : ' : sans effet tant que le document n\'est pas public.') });
    if (avant.comptes && apres.comptes) {
      var noms = { owners: ['propriétaire', 'propriétaires'], editors: ['éditeur', 'éditeurs'], viewers: ['lecteur', 'lecteurs'] }, plus = 0, det = [];
      Object.keys(noms).forEach(function (r) { var a = avant.comptes[r], b = apres.comptes[r]; if (a !== b) { plus += b - a; det.push(noms[r][1] + ' : ' + a + ', puis ' + b); } });
      if (det.length) { var t = det.join(' ; '); l.push({ type: apres.comptes.owners > avant.comptes.owners || apres.comptes.editors > avant.comptes.editors ? 'warning' : 'info', badge: plus > 0 ? pluriel(plus, 'personne ajoutée', 'personnes ajoutées') : plus < 0 ? pluriel(-plus, 'personne retirée', 'personnes retirées') : 'Rôles modifiés', texte: t.charAt(0).toUpperCase() + t.slice(1) + '.' }); }
    } else if (avant.comptes || apres.comptes) l.push({ type: 'info', badge: 'Personnes non comparées', texte: 'Le nombre de personnes invitées n\'a pas pu être lu ' + (apres.comptes ? 'au dernier contrôle' : 'aujourd\'hui') + '.' });
    if (ajoutees.length) l.push({ type: 'info', badge: pluriel(ajoutees.length, 'règle ajoutée', 'règles ajoutées'), texte: ajoutees.slice(0, 6).map(nomRegle).join(' ; ') + (ajoutees.length > 6 ? ' ; et ' + (ajoutees.length - 6) + ' autres' : '') + '.' });
    var neuves = Object.keys(apres.tables).filter(function (t) { return !(t in avant.tables); }), parties = Object.keys(avant.tables).filter(function (t) { return !(t in apres.tables); });
    if (neuves.length) { var vues = neuves.filter(function (t) { return apres.tables[t] !== 'non'; }); l.push({ type: vues.length && ouvert(apres.partage) ? 'warning' : 'info', badge: pluriel(neuves.length, 'nouvelle table', 'nouvelles tables'), texte: neuves.join(', ') + '.' + (vues.length && ouvert(apres.partage) ? ' Le public lit : ' + vues.join(', ') + '.' : '') }); }
    if (parties.length) l.push({ type: 'info', badge: pluriel(parties.length, 'table supprimée', 'tables supprimées'), texte: parties.join(', ') + '.' });
    var ordre = { error: 0, warning: 1, info: 2, success: 3 };
    l = l.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return ordre[a[0].type] - ordre[b[0].type] || a[1] - b[1]; }).map(function (x) { return x[0]; });
    var memes = apres.regles.length - ajoutees.length, mt = Object.keys(apres.tables).length - neuves.length;
    l.push({ type: 'success', badge: l.length ? 'Le reste est identique' : 'Rien n\'a changé', texte: pluriel(memes, 'règle') + ' et ' + pluriel(mt, 'table') + ' sans changement.' + (avant.comptes || apres.comptes ? '' : ' Ici, Grist ne donne pas le nombre de personnes invitées : il n\'est pas comparé.') });
    return l;
  }

  // Première fois : la table, sa règle d'accès et l'état partent dans un seul envoi : la table n'existe jamais sans sa règle.
  function planGarder(meta, etat, existe) {
    var ajout = ['AddRecord', TABLE, null, versLigne(etat)];
    if (existe) return { actions: [ajout], ressources: meta.ressources, regles: meta.regles };
    var pos = Math.max.apply(null, (meta.regles || []).map(function (r) { return typeof r.rulePos === 'number' ? r.rulePos : 0; }).concat([0])) + 1;
    return { creation: true, actions: [['AddTable', TABLE, COLONNES],
      ['BulkAddRecord', '_grist_ACLResources', [-1], { tableId: [TABLE], colIds: ['*'] }],
      ['BulkAddRecord', '_grist_ACLRules', [null], { resource: [-1], aclFormula: ['user.Access != OWNER'], permissionsText: ['none'], rulePos: [pos], memo: [MEMO], userAttributes: [''] }], ajout] };
  }

  global.ChangementsAcces = { TABLE: TABLE, photographier: photographier, versLigne: versLigne, depuisLigne: depuisLigne, dernier: dernier, comparer: comparer, planGarder: planGarder, sansAdresse: sansAdresse };
})(typeof window !== 'undefined' ? window : globalThis);
