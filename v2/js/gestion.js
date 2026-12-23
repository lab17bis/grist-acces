/*
 * grist-acces – préparation des règles d'accès posées par le widget.
 *
 * Le widget ne pose que des règles simples, sans formule à écrire : « refuser telle permission à tel
 * profil, sur telle table ou telles colonnes ». Chaque règle porte dans son mémo la mention
 * « grist-acces », qui permet de la retrouver et de la retirer sans toucher aux autres règles.
 *
 * Fonctions pures (aucun appel à Grist) : elles rendent les actions à envoyer et une copie des
 * règles telles qu'elles seraient après l'action, pour l'aperçu.
 * Testé seul avec Node (tests/test_gestion.js).
 */
(function (global) {
  'use strict';

  var MARQUE = 'grist-acces';

  // Profils visés, du plus restreint au plus large. La condition s'applique aussi à ceux qui ont
  // moins de droits : refuser aux lecteurs refuse aussi au public, qui a le rôle de lecteur.
  var CIBLES = {
    public: { libelle: 'Public (sans compte)', formule: 'not user.IsLoggedIn', profils: ['public'] },
    lecteurs: { libelle: 'Lecteurs et public', formule: 'user.Access == VIEWER', profils: ['lecteur', 'public'] },
    editeurs: { libelle: 'Éditeurs', formule: 'user.Access == EDITOR', profils: ['editeur'] },
    autres: { libelle: 'Tous sauf les propriétaires', formule: 'user.Access != OWNER', profils: ['editeur', 'lecteur', 'public'] }
  };
  var PERMISSIONS = {
    R: { verbe: 'lire', nom: 'Lire' },
    C: { verbe: 'ajouter des lignes', nom: 'Ajouter' },
    U: { verbe: 'modifier', nom: 'Modifier' },
    D: { verbe: 'supprimer des lignes', nom: 'Supprimer' }
  };
  var ORDRE_BITS = 'CRUD';

  function estDuWidget(r) { return String((r && r.memo) || '').indexOf(MARQUE) === 0; }
  function copie(x) { return JSON.parse(JSON.stringify(x)); }
  function idsColonnes(c) { return String(c || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); }

  function texteDroits(bits) {
    return '-' + ORDRE_BITS.split('').filter(function (b) { return bits.indexOf(b) >= 0; }).join('');
  }

  function memo(demande) {
    var noms = ORDRE_BITS.split('').filter(function (b) { return demande.bits.indexOf(b) >= 0; }).map(function (b) { return PERMISSIONS[b].nom.toLowerCase(); });
    return MARQUE + ' : ' + noms.join(', ') + ' refusé à ' + CIBLES[demande.cible].libelle.toLowerCase();
  }

  // Position d'une nouvelle règle : avant les règles existantes de sa ressource, pour qu'aucune
  // règle antérieure ne l'annule ; sinon après toutes les règles du document.
  function position(regles, resId) {
    var toutes = regles.map(function (r) { return typeof r.rulePos === 'number' ? r.rulePos : 0; });
    var max = toutes.length ? Math.max.apply(null, toutes) : 0;
    var propres = regles.filter(function (r) { return r.resource === resId && typeof r.rulePos === 'number'; }).map(function (r) { return r.rulePos; });
    if (!resId || !propres.length) return max + 1;
    var min = Math.min.apply(null, propres);
    var avant = toutes.filter(function (p) { return p < min; });
    return avant.length ? (Math.max.apply(null, avant) + min) / 2 : min - 1;
  }

  /*
   * demande : { table, colonnes: '*' | [colId…], cible: 'public'|'lecteurs'|'editeurs'|'autres', bits: 'RU…' }
   * meta : { ressources, regles, colonnesDe: function(tableId) -> [colId] }
   * -> { erreur } ou { actions, ressources, regles (après), memo, nb }
   */
  function planRegle(meta, demande) {
    var cible = CIBLES[demande.cible];
    if (!cible) return { erreur: 'Profil inconnu.' };
    if (!demande.table) return { erreur: 'Choisissez une table.' };
    var parCol = demande.colonnes !== '*';
    var bits = String(demande.bits || '').split('').filter(function (b) { return (parCol ? 'RU' : 'CRUD').indexOf(b) >= 0; }).join('');
    if (!bits) return { erreur: parCol ? 'Choisissez au moins une permission : sur des colonnes, Grist ne règle que la lecture et la modification.' : 'Choisissez au moins une permission.' };
    var cols = parCol ? (demande.colonnes || []) : ['*'];
    if (!cols.length) return { erreur: 'Choisissez au moins une colonne.' };
    var ressources = copie(meta.ressources || []), regles = copie(meta.regles || []);
    // Une colonne ne peut appartenir qu'à un seul groupe de règles (Grist refuse les doublons).
    if (parCol) {
      var conflits = cols.filter(function (c) {
        return ressources.some(function (r) { var ids = idsColonnes(r.colIds); return r.tableId === demande.table && r.colIds !== '*' && ids.length > 1 && ids.indexOf(c) >= 0; });
      });
      if (conflits.length) return { erreur: 'Les colonnes ' + conflits.join(', ') + ' ont déjà des règles communes avec d\'autres colonnes. Réglez-les dans Permissions avancées.' };
    }
    var texte = texteDroits(bits), m = memo({ cible: demande.cible, bits: bits }), actions = [], nouvellesRes = [], neg = 0;
    var aAjouter = [];
    cols.forEach(function (c) {
      var res = ressources.filter(function (r) { return r.tableId === demande.table && r.colIds === c; })[0];
      if (res && regles.some(function (x) { return x.resource === res.id && x.aclFormula === cible.formule && x.permissionsText === texte; })) return; // déjà en place
      var resId;
      if (res) resId = res.id;
      else { resId = --neg; nouvellesRes.push({ id: resId, tableId: demande.table, colIds: c }); ressources.push({ id: resId, tableId: demande.table, colIds: c }); }
      var pos = position(regles, res ? res.id : null);
      var r = { id: -1000 - aAjouter.length, resource: resId, aclFormula: cible.formule, permissionsText: texte, rulePos: pos, memo: m, userAttributes: '' };
      regles.push(r);
      aAjouter.push(r);
    });
    if (!aAjouter.length) return { erreur: 'Cette règle est déjà en place.' };
    if (nouvellesRes.length) actions.push(['BulkAddRecord', '_grist_ACLResources', nouvellesRes.map(function (r) { return r.id; }), {
      tableId: nouvellesRes.map(function (r) { return r.tableId; }), colIds: nouvellesRes.map(function (r) { return r.colIds; }) }]);
    actions.push(['BulkAddRecord', '_grist_ACLRules', aAjouter.map(function () { return null; }), {
      resource: aAjouter.map(function (r) { return r.resource; }), aclFormula: aAjouter.map(function (r) { return r.aclFormula; }),
      permissionsText: aAjouter.map(function (r) { return r.permissionsText; }), rulePos: aAjouter.map(function (r) { return r.rulePos; }),
      memo: aAjouter.map(function (r) { return r.memo; }), userAttributes: aAjouter.map(function () { return ''; }) }]);
    return { actions: actions, ressources: ressources, regles: regles, memo: m, nb: aAjouter.length };
  }

  // Retrait d'une règle du widget (jamais d'une autre) ; sa ressource part avec elle si elle n'a plus de règle.
  function planRetrait(meta, idRegle) {
    var regles = copie(meta.regles || []), ressources = copie(meta.ressources || []);
    var r = regles.filter(function (x) { return x.id === idRegle; })[0];
    if (!r) return { erreur: 'Règle introuvable : actualisez l\'analyse.' };
    if (!estDuWidget(r)) return { erreur: 'Cette règle n\'a pas été posée par le widget : retirez-la dans Permissions avancées.' };
    regles = regles.filter(function (x) { return x.id !== idRegle; });
    var actions = [['RemoveRecord', '_grist_ACLRules', idRegle]];
    var reste = regles.some(function (x) { return x.resource === r.resource; });
    var res = ressources.filter(function (x) { return x.id === r.resource; })[0];
    if (!reste && res && res.tableId !== '*' && res.tableId !== '*SPECIAL') {
      actions.push(['RemoveRecord', '_grist_ACLResources', r.resource]);
      ressources = ressources.filter(function (x) { return x.id !== r.resource; });
    }
    return { actions: actions, ressources: ressources, regles: regles };
  }

  /*
   * Totaux publics : une table d'une ligne dont les colonnes sont des formules sur la table source
   * (nombre de lignes, sommes). Grist calcule ces formules sur toutes les données ; si la table
   * source est fermée au public, le public ne reçoit que les totaux.
   * demande : { table, colonnes: [colId numériques], fermerSource: bool, nomsTables: [tableId existants] }
   */
  function nomTable(base, existants) {
    var n = base, i = 2;
    while (existants.indexOf(n) >= 0) n = base + '_' + (i++);
    return n;
  }
  function planTotaux(meta, demande) {
    if (!demande.table) return { erreur: 'Choisissez une table.' };
    var nom = nomTable('Totaux_' + demande.table, demande.nomsTables || []);
    var cols = [{ id: 'Nombre_de_lignes', type: 'Int', isFormula: true, formula: 'len(' + demande.table + '.all)', label: 'Nombre de lignes' }];
    (demande.colonnes || []).forEach(function (c) {
      cols.push({ id: 'Total_' + c, type: 'Numeric', isFormula: true, formula: 'SUM(' + demande.table + '.all.' + c + ')', label: 'Total ' + c });
    });
    var actions = [['AddTable', nom, cols], ['AddRecord', nom, null, {}]];
    var res = { actions: actions, table: nom, ressources: copie(meta.ressources || []), regles: copie(meta.regles || []) };
    if (demande.fermerSource) {
      var p = planRegle(meta, { table: demande.table, colonnes: '*', cible: 'public', bits: 'R' });
      if (!p.erreur) { res.actions = actions.concat(p.actions); res.ressources = p.ressources; res.regles = p.regles; }
    }
    return res;
  }

  // Empêcher les éditeurs de modifier la structure : règle « -S » sur les règles par défaut du document,
  // comme le fait la case de Grist dans Permissions avancées.
  var FORMULE_STRUCTURE = 'user.Access != OWNER';
  function planStructure(meta) {
    var ressources = copie(meta.ressources || []), regles = copie(meta.regles || []), actions = [];
    var res = ressources.filter(function (r) { return r.tableId === '*' && r.colIds === '*'; })[0], resId;
    if (res && regles.some(function (x) { return x.resource === res.id && x.aclFormula === FORMULE_STRUCTURE && x.permissionsText === '-S'; })) return { erreur: 'Cette règle est déjà en place.' };
    if (res) resId = res.id;
    else {
      resId = -1; ressources.push({ id: -1, tableId: '*', colIds: '*' });
      actions.push(['BulkAddRecord', '_grist_ACLResources', [-1], { tableId: ['*'], colIds: ['*'] }]);
    }
    var r = { id: -1000, resource: resId, aclFormula: FORMULE_STRUCTURE, permissionsText: '-S', rulePos: position(regles, res ? res.id : null),
      memo: MARQUE + ' : modifier la structure refusé à tous sauf les propriétaires', userAttributes: '' };
    regles.push(r);
    actions.push(['BulkAddRecord', '_grist_ACLRules', [null], { resource: [r.resource], aclFormula: [r.aclFormula], permissionsText: ['-S'], rulePos: [r.rulePos], memo: [r.memo], userAttributes: [''] }]);
    return { actions: actions, ressources: ressources, regles: regles, structure: true };
  }

  global.GestionAcces = {
    MARQUE: MARQUE, CIBLES: CIBLES, PERMISSIONS: PERMISSIONS,
    estDuWidget: estDuWidget, texteDroits: texteDroits, position: position,
    planRegle: planRegle, planRetrait: planRetrait, planTotaux: planTotaux, planStructure: planStructure
  };
})(typeof window !== 'undefined' ? window : globalThis);
