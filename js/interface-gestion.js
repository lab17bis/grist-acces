/*
 * grist-acces – interface « Gérer les accès ».
 *
 * Suggestions tirées de l'analyse, formulaire de restriction (table ou colonnes, profil, permissions),
 * publication de totaux sans le détail, liste des règles posées par le widget.
 * Rien n'est écrit sans aperçu de l'effet puis confirmation. Après écriture, l'analyse est relancée
 * et l'effet attendu est vérifié.
 *
 * InterfaceGestion.monter({ zone, etat(), meta(), appliquer(actions) -> Promise, rendre(), esc })
 */
(function (global) {
  'use strict';

  var A = global.AnalyseAcces, G = global.GestionAcces;
  var CLE_ATTENDU = 'ga-attendu';
  var BITS_TABLE = ['R', 'C', 'U', 'D'], BITS_COL = ['R', 'U'];
  // [singulier, pluriel] pour : accordé, refusé, en partie
  var VERBES = {
    R: [['lira', 'liront'], ['ne lira plus', 'ne liront plus'], ['lira en partie', 'liront en partie']],
    C: [['pourra ajouter des lignes à', 'pourront ajouter des lignes à'], ['ne pourra plus ajouter de lignes à', 'ne pourront plus ajouter de lignes à'], ['pourra en partie ajouter des lignes à', 'pourront en partie ajouter des lignes à']],
    U: [['pourra modifier', 'pourront modifier'], ['ne pourra plus modifier', 'ne pourront plus modifier'], ['pourra en partie modifier', 'pourront en partie modifier']],
    D: [['pourra supprimer des lignes de', 'pourront supprimer des lignes de'], ['ne pourra plus supprimer de lignes de', 'ne pourront plus supprimer de lignes de'], ['pourra en partie supprimer des lignes de', 'pourront en partie supprimer des lignes de']]
  };

  var ctx = null;
  var forme = { table: '', portee: 'table', colonnes: [], cible: 'public', bits: 'R' };
  var totaux = { table: '', colonnes: [], fermerSource: true };
  var apercu = null;   // { type: 'regle'|'totaux'|'retrait', plan, effets, erreur, titre }
  var occupe = false;

  function esc(v) { return ctx.esc(v); }
  function tablesUtiles(a) { return a.tables.filter(function (t) { return !t.synthese; }); }
  function tableDe(a, id) { return a.tables.filter(function (t) { return t.tableId === id; })[0] || null; }

  // ---------------------------------------------------------------------------
  // Effet d'un plan : différences de permissions, avant et après, pour chaque profil
  // ---------------------------------------------------------------------------

  function effets(a, plan) {
    var avant = A.preparer(ctx.meta().ressources, ctx.meta().regles), apres = A.preparer(plan.ressources, plan.regles);
    var groupes = {};
    tablesUtiles(a).concat(plan.nouvelleTable ? [plan.nouvelleTable] : []).forEach(function (t) {
      a.profils.forEach(function (p) {
        BITS_TABLE.forEach(function (bit) {
          var cols = bit === 'C' || bit === 'D' ? [{ colId: '' }] : t.colonnes;
          cols.forEach(function (c) {
            var x = t.nouvelle ? { etat: 'non' } : A.permission(avant, t.tableId, c.colId, p, bit);
            var y = A.permission(apres, t.tableId, c.colId, p, bit);
            if (x.etat === y.etat) return;
            var k = p.id + '|' + bit + '|' + y.etat;
            var g = groupes[k] = groupes[k] || { profil: p, bit: bit, apres: y.etat, elements: [] };
            g.elements.push(c.colId ? t.tableId + '.' + c.colId : t.tableId);
          });
        });
      });
    });
    var liste = Object.keys(groupes).map(function (k) { return groupes[k]; });
    var ed = a.profils.filter(function (p) { return p.id === 'editeur'; })[0];
    var s0 = A.structure(avant, ed).etat, s1 = A.structure(apres, ed).etat;
    if (s0 !== s1) liste.push({ profil: ed, bit: 'S', apres: s1, elements: [] });
    return liste;
  }
  function texteEffet(g) {
    if (g.bit === 'S') return '<strong>' + esc(g.profil.libelle) + '</strong> ' + (g.apres === 'non' ? 'ne pourront plus modifier la structure (tables, colonnes, formules) ni contourner les règles' : 'pourront modifier la structure');
    var v = VERBES[g.bit][g.apres === 'oui' ? 0 : g.apres === 'non' ? 1 : 2][g.profil.id === 'public' ? 0 : 1];
    var l = g.elements.slice(0, 6).map(function (x) { return '<code>' + esc(x) + '</code>'; }).join(', ') + (g.elements.length > 6 ? ' et ' + (g.elements.length - 6) + ' autres' : '');
    return '<strong>' + esc(g.profil.libelle) + '</strong> ' + v + ' ' + l;
  }
  // Contrôles à refaire après écriture : chaque changement attendu doit se retrouver dans l'analyse.
  function attendus(liste) {
    var res = [];
    liste.forEach(function (g) {
      if (g.bit === 'S') { res.push({ s: true, p: g.profil.id, e: g.apres }); return; }
      g.elements.forEach(function (e) { var p = e.split('.'); res.push({ t: p[0], c: p[1] || '', p: g.profil.id, b: g.bit, e: g.apres }); });
    });
    return res.slice(0, 200);
  }

  // ---------------------------------------------------------------------------
  // Suggestions
  // ---------------------------------------------------------------------------

  function suggestions(a) {
    var l = [];
    var contournables = a.tables.some(function (t) { return t.colonnes.some(function (c) { return c.lecture.editeur.raisons.indexOf('structure') >= 0; }); });
    if (a.structureEditeurs && contournables) l.push({ titre: 'Empêcher les éditeurs de modifier la structure', table: 'document', structure: true,
      texte: 'Sans cela, les éditeurs peuvent contourner les règles qui leur refusent des données. Ils pourront toujours saisir et modifier les lignes.' });
    tablesUtiles(a).forEach(function (t) {
      var pub = t.colonnes.filter(function (c) { return c.sensible && (c.lecture.public.etat !== 'non' || c.recuParPublic); });
      var lec = t.colonnes.filter(function (c) { return c.sensible && c.lecture.lecteur.etat !== 'non'; });
      if (pub.length && a.partage.etat !== 'prive') l.push({ titre: 'Fermer au public', table: t.tableId, cible: 'public', colonnes: pub.map(function (c) { return c.colId; }), bits: 'R',
        texte: 'Colonnes sensibles lisibles par le public : ' + pub.map(function (c) { return c.colId; }).join(', ') + '.' });
      if (lec.length) l.push({ titre: 'Cacher aux lecteurs et au public', table: t.tableId, cible: 'lecteurs', colonnes: lec.map(function (c) { return c.colId; }), bits: 'R',
        texte: 'Colonnes sensibles lisibles par les lecteurs : ' + lec.map(function (c) { return c.colId; }).join(', ') + '.' });
      var nums = pub.filter(function (c) { return /^(Numeric|Int)$/.test(c.type); });
      if (nums.length) l.push({ titre: 'Publier des totaux sans le détail', table: t.tableId, totaux: true, colonnes: nums.map(function (c) { return c.colId; }),
        texte: 'Montrer au public la somme de ' + nums.map(function (c) { return c.colId; }).join(', ') + ' sans ouvrir les lignes.' });
    });
    return l;
  }

  // ---------------------------------------------------------------------------
  // Affichage
  // ---------------------------------------------------------------------------

  function radio(nom, valeur, courant, libelle, aide, attr) {
    var id = 'gg-' + nom + '-' + valeur;
    return '<div class="fr-fieldset__element fr-fieldset__element--inline"><div class="fr-radio-group fr-radio-group--sm"><input type="radio" id="' + id + '" name="gg-' + nom + '" value="' + esc(valeur) + '" ' + attr + (courant === valeur ? ' checked' : '') + '>' +
      '<label class="fr-label" for="' + id + '">' + esc(libelle) + (aide ? '<span class="fr-hint-text">' + esc(aide) + '</span>' : '') + '</label></div></div>';
  }
  function caseC(id, libelle, coche, attr, inactif, aide) {
    return '<div class="fr-fieldset__element fr-fieldset__element--inline"><div class="fr-checkbox-group fr-checkbox-group--sm"><input type="checkbox" id="' + id + '" ' + attr + (coche ? ' checked' : '') + (inactif ? ' disabled' : '') + '>' +
      '<label class="fr-label" for="' + id + '">' + esc(libelle) + (aide ? '<span class="fr-hint-text">' + esc(aide) + '</span>' : '') + '</label></div></div>';
  }
  function selectTable(id, courant, tables, attr) {
    return '<div class="fr-select-group gg-table"><label class="fr-label" for="' + id + '">Table</label><select class="fr-select" id="' + id + '" ' + attr + '>' +
      '<option value="">Choisir une table</option>' + tables.map(function (t) { return '<option value="' + esc(t.tableId) + '"' + (t.tableId === courant ? ' selected' : '') + '>' + esc(t.tableId) + '</option>'; }).join('') + '</select></div>';
  }

  function vueApercu(type) {
    if (!apercu || apercu.type !== type) return '';
    if (apercu.erreur) return '<div class="fr-alert fr-alert--error fr-alert--sm gg-apercu" role="alert"><p>' + esc(apercu.erreur) + '</p></div>';
    var l = apercu.effets;
    return '<div class="fr-callout gg-apercu" role="status"><h4 class="fr-callout__title fr-h6">Effet prévu</h4>' +
      (apercu.titre ? '<p class="fr-text--sm">' + apercu.titre + '</p>' : '') +
      (l.length ? '<ul class="fr-text--sm">' + l.map(function (g) { return '<li>' + texteEffet(g) + '</li>'; }).join('') + '</ul>'
        : '<p class="fr-text--sm">Aucun changement de permission d\'après l\'analyse.' + (type === 'totaux' ? ' La table de totaux sera tout de même créée.' : '') + '</p>') +
      '<ul class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--sm">' +
      '<li><button type="button" class="fr-btn" data-gg="confirmer"' + (occupe || (!l.length && type !== 'totaux') ? ' disabled' : '') + '>' + (type === 'retrait' ? 'Retirer la règle' : type === 'totaux' ? 'Créer la table de totaux' : 'Appliquer la règle') + '</button></li>' +
      '<li><button type="button" class="fr-btn fr-btn--secondary" data-gg="annuler">Annuler</button></li></ul></div>';
  }

  function vueFormulaire(a) {
    var t = tableDe(a, forme.table), parCol = forme.portee === 'colonnes';
    var h = '<form class="gg-form" data-gg-form="regle" novalidate><h3 class="fr-h6">Restreindre un accès</h3>' +
      '<p class="fr-text--sm gg-aide">Dans Grist, le rôle donne les droits (propriétaire, éditeur, lecteur) ; une règle ne peut que les restreindre. Pour donner un accès, invitez la personne avec le bon rôle (<em>Partager</em>) ou retirez une restriction ci-dessous.</p>' +
      selectTable('gg-table', forme.table, tablesUtiles(a), 'data-gg-champ="table"');
    if (t) {
      h += '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Portée</legend>' +
        radio('portee', 'table', forme.portee, 'Toute la table', '', 'data-gg-champ="portee"') +
        radio('portee', 'colonnes', forme.portee, 'Certaines colonnes', '', 'data-gg-champ="portee"') + '</fieldset>';
      if (parCol) {
        h += '<fieldset class="fr-fieldset gg-colonnes"><legend class="fr-fieldset__legend fr-text--regular">Colonnes</legend>' +
          t.colonnes.map(function (c) { return caseC('gg-col-' + c.colId, c.libelle + (c.sensible ? ' (sensible)' : ''), forme.colonnes.indexOf(c.colId) >= 0, 'data-gg-col="' + esc(c.colId) + '"'); }).join('') + '</fieldset>';
      }
      h += '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Pour qui</legend>' +
        Object.keys(G.CIBLES).map(function (k) {
          var aide = { public: 'Visiteurs sans compte d\'un document public', lecteurs: 'Le public a aussi le rôle de lecteur', editeurs: 'Les propriétaires gardent tous leurs droits', autres: 'Éditeurs, lecteurs et public' }[k];
          return radio('cible', k, forme.cible, G.CIBLES[k].libelle, aide, 'data-gg-champ="cible"');
        }).join('') + '</fieldset>' +
        '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Permissions retirées</legend>' +
        BITS_TABLE.map(function (b) {
          var hors = parCol && BITS_COL.indexOf(b) < 0;
          return caseC('gg-bit-' + b, G.PERMISSIONS[b].nom, forme.bits.indexOf(b) >= 0 && !hors, 'data-gg-bit="' + b + '"', hors);
        }).join('') + (parCol ? '<p class="fr-hint-text gg-indication">Sur des colonnes, Grist ne règle que la lecture et la modification ; l\'ajout et la suppression se règlent sur toute la table.</p>' : '') + '</fieldset>' +
        '<button type="button" class="fr-btn fr-btn--secondary fr-btn--sm" data-gg="voir-regle">Voir l\'effet</button>';
    }
    return h + vueApercu('regle') + '</form>';
  }

  function vueTotaux(a) {
    var t = tableDe(a, totaux.table);
    var h = '<form class="gg-form" data-gg-form="totaux" novalidate><h3 class="fr-h6">Publier des totaux sans le détail</h3>' +
      '<p class="fr-text--sm gg-aide">Crée une table d\'une ligne dont les colonnes sont des formules (nombre de lignes, sommes). Grist les calcule sur toutes les données : le public ne reçoit que les totaux, même si la table source lui est fermée.</p>' +
      selectTable('gg-t-table', totaux.table, tablesUtiles(a), 'data-gt-champ="table"');
    if (t) {
      var nums = t.colonnes.filter(function (c) { return /^(Numeric|Int)$/.test(c.type) && !c.formule; });
      h += '<fieldset class="fr-fieldset"><legend class="fr-fieldset__legend fr-text--regular">Colonnes à additionner</legend>' +
        (nums.length ? nums.map(function (c) { return caseC('gt-col-' + c.colId, c.libelle, totaux.colonnes.indexOf(c.colId) >= 0, 'data-gt-col="' + esc(c.colId) + '"'); }).join('')
          : '<p class="fr-text--sm">Aucune colonne numérique : la table de totaux comptera seulement les lignes.</p>') + '</fieldset>' +
        '<fieldset class="fr-fieldset"><legend class="fr-sr-only">Table source</legend>' + caseC('gt-fermer', 'Fermer aussi la table ' + t.tableId + ' au public', totaux.fermerSource, 'data-gt-champ="fermer"') + '</fieldset>' +
        '<button type="button" class="fr-btn fr-btn--secondary fr-btn--sm" data-gg="voir-totaux">Voir l\'effet</button>';
    }
    return h + vueApercu('totaux') + '</form>';
  }

  function vueRegles(a) {
    var meta = ctx.meta(), parRes = {};
    (meta.ressources || []).forEach(function (r) { parRes[r.id] = r; });
    var miennes = (meta.regles || []).filter(G.estDuWidget);
    var h = '<h3 class="fr-h6">Règles posées par le widget</h3>';
    if (!miennes.length) return h + '<p class="fr-text--sm gg-aide">Aucune pour l\'instant. Les règles posées à la main restent dans Permissions avancées : le widget ne les modifie jamais.</p>';
    return h + '<ul class="gg-regles">' + miennes.map(function (r) {
      var res = parRes[r.resource] || {};
      return '<li><span><strong>' + esc(res.tableId || '?') + (res.colIds && res.colIds !== '*' ? '.' + esc(res.colIds) : '') + '</strong> : ' + esc(r.memo.replace(/^grist-acces : /, '')) + ' <code>' + esc(r.aclFormula) + '</code></span>' +
        '<button type="button" class="fr-btn fr-btn--tertiary fr-btn--sm fr-icon-delete-line fr-btn--icon-left" data-gg="retirer" data-regle="' + r.id + '">Retirer</button></li>';
    }).join('') + '</ul>' + vueApercu('retrait');
  }

  function vue(a) {
    var s = suggestions(a);
    return '<div class="gg">' +
      (s.length ? '<h2 class="fr-h6">Suggestions</h2><div class="gg-suggestions">' + s.map(function (x, i) {
        return '<div class="gg-suggestion"><p class="gg-suggestion__titre">' + esc(x.titre) + (x.structure ? '' : ' · <code>' + esc(x.table) + '</code>') + '</p><p class="fr-text--sm">' + esc(x.texte) + '</p>' +
          '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-gg="suggestion" data-i="' + i + '">Préparer</button></div>';
      }).join('') + '</div>' : '<p class="fr-text--sm gg-aide">Aucune suggestion : marquez les colonnes sensibles dans l\'écran Analyser pour en obtenir.</p>') +
      vueFormulaire(a) + vueTotaux(a) + vueRegles(a) + '</div>';
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  function preparerRegle(a) {
    var p = G.planRegle(ctx.meta(), { table: forme.table, colonnes: forme.portee === 'colonnes' ? forme.colonnes : '*', cible: forme.cible, bits: forme.bits });
    apercu = p.erreur ? { type: 'regle', erreur: p.erreur } : { type: 'regle', plan: p, effets: effets(a, p) };
  }
  function preparerTotaux(a) {
    var t = tableDe(a, totaux.table);
    if (!t) { apercu = { type: 'totaux', erreur: 'Choisissez une table.' }; return; }
    var p = G.planTotaux(ctx.meta(), { table: totaux.table, colonnes: totaux.colonnes, fermerSource: totaux.fermerSource, nomsTables: a.tables.map(function (x) { return x.tableId; }) });
    if (p.erreur) { apercu = { type: 'totaux', erreur: p.erreur }; return; }
    var cols = p.actions[0][2].map(function (c) { return { colId: c.id }; });
    p.nouvelleTable = { tableId: p.table, colonnes: cols, nouvelle: true };
    apercu = { type: 'totaux', plan: p, effets: effets(a, p), titre: 'Nouvelle table <code>' + esc(p.table) + '</code> : ' + cols.map(function (c) { return '<code>' + esc(c.colId) + '</code>'; }).join(', ') + '.' };
  }
  function preparerRetrait(a, id) {
    var p = G.planRetrait(ctx.meta(), id);
    apercu = p.erreur ? { type: 'retrait', erreur: p.erreur } : { type: 'retrait', plan: p, effets: effets(a, p) };
  }

  function confirmer() {
    if (!apercu || !apercu.plan || occupe) return;
    occupe = true;
    var attendu = { texte: apercu.type === 'retrait' ? 'Règle retirée.' : apercu.type === 'totaux' ? 'Table de totaux créée.' : 'Règle appliquée.', controles: attendus(apercu.effets) };
    try { sessionStorage.setItem(CLE_ATTENDU, JSON.stringify(attendu)); } catch (e) { /* stockage indisponible */ }
    ctx.appliquer(apercu.plan).then(function () {
      occupe = false; apercu = null;
      ctx.recharger();
    }, function (err) {
      occupe = false;
      try { sessionStorage.removeItem(CLE_ATTENDU); } catch (e) { /* stockage indisponible */ }
      apercu = { type: apercu.type, erreur: 'Grist a refusé la modification : ' + ((err && err.message) || err) + '. Rien n\'a été changé.' };
      ctx.rendre();
    });
  }

  // Après rechargement : le changement annoncé a-t-il bien eu lieu ?
  function verifierAttendu(a) {
    var x;
    try { x = JSON.parse(sessionStorage.getItem(CLE_ATTENDU) || 'null'); sessionStorage.removeItem(CLE_ATTENDU); } catch (e) { return null; }
    if (!x) return null;
    var jeu = A.preparer(ctx.meta().ressources, ctx.meta().regles), prof = {};
    a.profils.forEach(function (p) { prof[p.id] = p; });
    var rates = (x.controles || []).filter(function (c) { return prof[c.p] && (c.s ? A.structure(jeu, prof[c.p]) : A.permission(jeu, c.t, c.c, prof[c.p], c.b)).etat !== c.e; });
    return rates.length
      ? { type: 'error', texte: x.texte + ' Mais l\'analyse ne retrouve pas ' + rates.length + ' des changements attendus : vérifiez dans Permissions avancées.' }
      : { type: 'success', texte: x.texte + ' L\'analyse relancée confirme l\'effet prévu' + (x.controles && x.controles.length ? ' (' + x.controles.length + ' contrôle' + (x.controles.length > 1 ? 's' : '') + ').' : '.') };
  }

  function surClic(e) {
    var b = e.target.closest('[data-gg]');
    if (!b) return;
    var a = ctx.etat(), act = b.getAttribute('data-gg');
    if (act === 'suggestion') {
      var s = suggestions(a)[+b.getAttribute('data-i')];
      if (s.structure) { var ps = G.planStructure(ctx.meta()); apercu = ps.erreur ? { type: 'regle', erreur: ps.erreur } : { type: 'regle', plan: ps, effets: effets(a, ps) }; }
      else if (s.totaux) { totaux = { table: s.table, colonnes: s.colonnes.slice(), fermerSource: true }; preparerTotaux(a); }
      else { forme = { table: s.table, portee: 'colonnes', colonnes: s.colonnes.slice(), cible: s.cible, bits: s.bits }; preparerRegle(a); }
      ctx.rendre();
      var cible = document.querySelector('.gg-apercu');
      if (cible) { cible.scrollIntoView({ block: 'nearest' }); var bt = cible.querySelector('button'); if (bt) bt.focus(); }
      return;
    }
    if (act === 'voir-regle') preparerRegle(a);
    if (act === 'voir-totaux') preparerTotaux(a);
    if (act === 'retirer') preparerRetrait(a, +b.getAttribute('data-regle'));
    if (act === 'annuler') apercu = null;
    if (act === 'confirmer') { confirmer(); return; }
    ctx.rendre();
    var ap = document.querySelector('.gg-apercu button, .gg-apercu');
    if (ap && act !== 'annuler') ap.focus && ap.focus();
  }
  function surChangement(e) {
    var el = e.target;
    if (!el.closest('.gg')) return false;
    if (el.hasAttribute('data-gg-champ')) {
      var k = el.getAttribute('data-gg-champ');
      forme[k] = el.value;
      if (k === 'table') { forme.colonnes = []; }
    } else if (el.hasAttribute('data-gg-col')) {
      var c = el.getAttribute('data-gg-col');
      forme.colonnes = forme.colonnes.filter(function (x) { return x !== c; });
      if (el.checked) forme.colonnes.push(c);
    } else if (el.hasAttribute('data-gg-bit')) {
      var bt = el.getAttribute('data-gg-bit');
      forme.bits = forme.bits.replace(bt, '') + (el.checked ? bt : '');
    } else if (el.hasAttribute('data-gt-champ')) {
      if (el.getAttribute('data-gt-champ') === 'table') { totaux.table = el.value; totaux.colonnes = []; }
      else totaux.fermerSource = el.checked;
    } else if (el.hasAttribute('data-gt-col')) {
      var tc = el.getAttribute('data-gt-col');
      totaux.colonnes = totaux.colonnes.filter(function (x) { return x !== tc; });
      if (el.checked) totaux.colonnes.push(tc);
    } else return false;
    // Toute modification du formulaire périme l'aperçu affiché.
    if (apercu && apercu.type !== 'retrait') apercu = null;
    ctx.rendre();
    return true;
  }

  function monter(c) {
    ctx = c;
    c.zone.addEventListener('click', surClic);
  }

  global.InterfaceGestion = { monter: monter, vue: vue, surChangement: surChangement, verifierAttendu: verifierAttendu, suggestions: suggestions, effets: effets };
})(window);
