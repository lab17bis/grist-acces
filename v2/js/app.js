/*
 * grist-acces – qui peut lire quoi dans un document Grist, au DSFR.
 *
 * Le widget lit, sans rien modifier, le partage du document, ses règles d'accès, ses widgets
 * personnalisés et ses formulaires publiés. Il montre, colonne par colonne, ce que lisent les
 * propriétaires, les éditeurs, les lecteurs et le public (visiteur sans compte d'un document public),
 * et alerte quand une colonne marquée sensible est lisible par le public ou par les lecteurs.
 *
 * Lecture seule : le widget n'écrit jamais de règle. Les seules écritures sont ses propres options
 * (colonnes marquées sensibles, réglages), enregistrées avec la vue.
 * Il faut être propriétaire du document : Grist ne montre les règles d'accès qu'aux propriétaires.
 * Hors de Grist, il affiche un document fictif (exemples/demo.json).
 */
(function () {
  'use strict';

  var A = window.AnalyseAcces;
  var OPTIONS_DEFAUT = { sensibles: {}, partage: 'auto', suggestions: true };
  var DEMO = window.self === window.top;
  var COLONNES_TECHNIQUES = /^(gristHelper_|manualSort$|id$)/;

  var options = JSON.parse(JSON.stringify(OPTIONS_DEFAUT));
  var brut = null;          // tables de métadonnées lues dans le document
  var partage = null;       // { etat: 'public'|'prive'|'inconnu', role, comptes, erreur }
  var direct = null;        // contrôle direct comme visiteur : { Table: { etat, lignes, colonnes } }
  var analyse = null;       // résultat de calculer()
  var controles = null;      // états gardés (table Controles_acces) ; null : table absente
  var filtre = { vue: 'tout', q: '' };
  var message = null;       // { type, texte } après un enregistrement
  var zone = document.getElementById('ga-contenu');

  // ---------------------------------------------------------------------------
  // Utilitaires
  // ---------------------------------------------------------------------------

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pluriel(n, s, p) { return n + ' ' + (n > 1 ? (p || s + 's') : s); }
  function lignes(cols) {
    if (!cols || !cols.id) return [];
    var cles = Object.keys(cols), res = [];
    for (var i = 0; i < cols.id.length; i++) { var l = {}; cles.forEach(function (k) { l[k] = cols[k][i]; }); res.push(l); }
    return res;
  }
  function json(t) { try { return typeof t === 'string' && t ? JSON.parse(t) : (t || {}); } catch (e) { return {}; } }
  function domaine(u) { try { return new URL(u).host; } catch (e) { return u || ''; } }
  function sansAccents(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  // ---------------------------------------------------------------------------
  // Lecture du document
  // ---------------------------------------------------------------------------

  var META = ['_grist_Tables', '_grist_Tables_column', '_grist_ACLResources', '_grist_ACLRules', '_grist_Views', '_grist_Views_section'];

  function chargerGrist() {
    return Promise.all(META.map(function (t) {
      return grist.docApi.fetchTable(t).then(lignes, function () { return null; });
    })).then(function (r) {
      brut = { tables: r[0] || [], colonnes: r[1] || [], ressources: r[2], regles: r[3], vues: r[4] || [], sections: r[5] || [] };
      if (!brut.tables.some(function (t) { return t.tableId === window.ChangementsAcces.TABLE; })) { controles = null; return lirePartage(); }
      return grist.docApi.fetchTable(window.ChangementsAcces.TABLE).then(lignes, function () { return []; }).then(function (l) { controles = l; return lirePartage(); });
    }).then(function (p) { partage = p; return controleDirect(); }).then(function (d) { direct = d; });
  }

  // Partage du document. D'abord la liste des accès (API Grist, avec le jeton du widget) : on n'en garde
  // que le rôle du public et le nombre de personnes par rôle, aucune adresse n'est affichée ni conservée.
  // Si le serveur refuse cette liste au jeton, on interroge le document sans être connecté, comme un
  // visiteur : une réponse veut dire que le document est public, un refus qu'il ne l'est pas.
  var adresseDoc = null;
  function lirePartage() {
    if (!grist.docApi.getAccessToken) return Promise.resolve({ etat: 'inconnu', erreur: 'jeton indisponible' });
    return grist.docApi.getAccessToken({ readOnly: true }).then(function (t) {
      adresseDoc = t.baseUrl;
      return fetch(t.baseUrl + '/access?auth=' + encodeURIComponent(t.token)).then(function (r) {
        if (!r.ok) throw new Error('réponse ' + r.status);
        return r.json();
      }).then(function (d) {
        // Certains serveurs ignorent le jeton sur cette adresse et répondent comme à un visiteur :
        // liste vide pour un document public. Une liste sans propriétaire n'est pas fiable.
        var res = lireAcces(d);
        if (!res.comptes.owners) throw new Error('liste des accès incomplète');
        return res;
      }).catch(function () { return sonderPublic(t.baseUrl); });
    }).catch(function (err) { return { etat: 'inconnu', erreur: String((err && err.message) || err) }; });
  }
  function anonyme(url) { return fetch(url, { credentials: 'omit', cache: 'no-store' }); }
  function sonderPublic(base) {
    return anonyme(base).then(function (r) {
      if (r.status === 401 || r.status === 403) return { etat: 'prive', sonde: true };
      if (!r.ok) throw new Error('réponse ' + r.status);
      return r.json().then(function (d) {
        return { etat: 'public', sonde: true, role: d.access === 'editors' || d.access === 'owners' ? d.access : 'viewers' };
      });
    });
  }
  // Contrôle direct, document public seulement : chaque table est demandée comme le ferait un visiteur
  // sans compte (une ligne au plus). On n'en garde que la réponse et le nom des colonnes reçues.
  function controleDirect() {
    if (DEMO || !adresseDoc || !partage || partage.etat !== 'public') return Promise.resolve(null);
    var tables = brut.tables.filter(function (t) { return t.tableId && !/^_grist/.test(t.tableId) && !t.summarySourceTable; });
    return Promise.all(tables.map(function (t) {
      return anonyme(adresseDoc + '/tables/' + encodeURIComponent(t.tableId) + '/records?limit=1').then(function (r) {
        if (r.status === 401 || r.status === 403) return [t.tableId, { etat: 'refuse' }];
        if (!r.ok) return [t.tableId, { etat: 'erreur' }];
        return r.json().then(function (d) {
          var rec = (d.records || [])[0];
          return [t.tableId, { etat: 'lit', lignes: !!rec, colonnes: rec ? Object.keys(rec.fields || {}) : [] }];
        });
      }, function () { return [t.tableId, { etat: 'erreur' }]; });
    })).then(function (l) { var res = {}; l.forEach(function (x) { res[x[0]] = x[1]; }); return res; });
  }
  var ORDRE = ['viewers', 'editors', 'owners'];
  function roleEffectif(u, max) {
    var herite = u.parentAccess || null;
    if (herite && max !== undefined) herite = max === null ? null : ORDRE[Math.min(ORDRE.indexOf(herite), ORDRE.indexOf(max))] || null;
    return [u.access, herite].filter(function (r) { return ORDRE.indexOf(r) >= 0; })
      .sort(function (a, b) { return ORDRE.indexOf(b) - ORDRE.indexOf(a); })[0] || null;
  }
  function lireAcces(d) {
    var comptes = { owners: 0, editors: 0, viewers: 0 }, rolePublic = null;
    (d.users || []).forEach(function (u) {
      var e = String(u.email || '').toLowerCase(), role = roleEffectif(u, d.maxInheritedRole);
      if (e === 'everyone@getgrist.com' || e === A.EMAIL_ANONYME) { if (role) rolePublic = role; return; }
      if (role) comptes[role]++;
    });
    return { etat: rolePublic ? 'public' : 'prive', role: rolePublic, comptes: comptes };
  }

  function chargerDemo() {
    return fetch('exemples/demo.json').then(function (r) { return r.json(); }).then(function (d) {
      brut = { tables: d.tables, colonnes: d.colonnes, ressources: d.ressources, regles: d.regles, vues: d.vues, sections: d.sections };
      partage = { etat: 'public', role: d.partage.public, comptes: d.partage.comptes };
      appliquerOptions(Object.assign({}, d.options));
      // Contrôle précédent fictif : l'état du jour, moins ce que l'exemple dit avoir changé.
      if (d.controle) {
        calculer();
        var e = window.ChangementsAcces.photographier(brut, analyse);
        e.partage = d.controle.partage; e.comptes = d.controle.comptes; e.regles = e.regles.concat(d.controle.regles_retirees || []);
        controles = [Object.assign({ id: 1, Fait_le: Date.now() / 1000 - 86400 * d.controle.jours }, window.ChangementsAcces.versLigne(e))];
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Analyse
  // ---------------------------------------------------------------------------

  function estSensible(t, c) { return (options.sensibles[t] || []).indexOf(c) >= 0; }

  function partageRetenu() {
    if (options.partage === 'public') return { etat: 'public', role: 'viewers', force: true, comptes: partage && partage.comptes };
    if (options.partage === 'prive') return { etat: 'prive', role: null, force: true, comptes: partage && partage.comptes };
    return partage || { etat: 'inconnu' };
  }

  function calculer() {
    var p = partageRetenu();
    var proprietaire = Array.isArray(brut.ressources) && brut.ressources.length > 0;
    // Statut inconnu : la colonne Public montre ce qui se passerait si le document était public en lecture.
    var rolePublic = p.etat === 'public' ? p.role : p.etat === 'inconnu' ? 'viewers' : null;
    var profils = A.profils(rolePublic);
    var jeu = A.preparer(brut.ressources || [], brut.regles || []);
    var editeur = profils.filter(function (x) { return x.id === 'editeur'; })[0];
    var structureEditeurs = A.structure(jeu, editeur).etat !== 'non';
    var parRef = {};
    brut.tables.forEach(function (t) { parRef[t.id] = t; });
    var tables = brut.tables.filter(function (t) { return t.tableId && !/^_grist/.test(t.tableId); }).map(function (t) {
      var source = t.summarySourceTable ? parRef[t.summarySourceTable] : null;
      var cols = brut.colonnes.filter(function (c) { return c.parentId === t.id && !COLONNES_TECHNIQUES.test(c.colId); }).map(function (c) {
        var lec = {};
        profils.forEach(function (pr) {
          var l = A.lecture(jeu, source ? source.tableId : t.tableId, c.colId, pr, { synthese: !!source });
          // Un éditeur qui modifie la structure peut contourner une règle qui lui refuse la lecture.
          if (pr.id === 'editeur' && structureEditeurs && l.etat === 'non') l = { etat: 'partiel', raisons: ['structure'], regles: l.regles };
          lec[pr.id] = l;
        });
        return { colId: c.colId, libelle: c.label || c.colId, formule: !!c.isFormula, type: c.type || '', lecture: lec,
          sensible: estSensible(t.tableId, c.colId), suggestion: options.suggestions && !estSensible(t.tableId, c.colId) && A.semblesSensible(c.colId, c.label) };
      });
      var conn = window.TablesConnues ? window.TablesConnues.reconnaitre([{ tableId: t.tableId, colonnes: cols }])[t.tableId] : null;
      if (conn) cols.forEach(function (c) { c.reservee = conn.reservees.indexOf(c.colId) >= 0; if (c.reservee) c.suggestion = false; });
      var resume = {};
      profils.forEach(function (pr) {
        var e = cols.map(function (c) { return c.lecture[pr.id].etat; });
        resume[pr.id] = !e.length ? 'oui' : e.every(function (x) { return x === 'oui'; }) ? 'oui' : e.every(function (x) { return x === 'non'; }) ? 'non' : 'partiel';
      });
      var regles = jeu.ressources.filter(function (r) { return r.tableId === (source ? source.tableId : t.tableId); });
      var dt = direct && !p.force ? direct[t.tableId] || null : null;
      if (dt && dt.etat === 'lit' && dt.lignes) cols.forEach(function (c) { c.recuParPublic = dt.colonnes.indexOf(c.colId) >= 0; });
      return { id: t.id, tableId: t.tableId, synthese: source ? source.tableId : null, connue: conn ? conn.connue : null, colonnes: cols, resume: resume, ressources: regles, direct: dt };
    });
    var copies = {};
    profils.forEach(function (pr) {
      var tout = tables.every(function (t) { return t.colonnes.every(function (c) { return c.lecture[pr.id].etat === 'oui'; }); });
      copies[pr.id] = A.copieComplete(jeu, pr, tout ? 'oui' : 'non').etat;
    });
    var vues = {};
    brut.vues.forEach(function (v) { vues[v.id] = v.name; });
    var widgets = [], formulaires = [];
    brut.sections.forEach(function (s) {
      var table = parRef[s.tableRef] ? parRef[s.tableRef].tableId : '';
      var so = json(s.shareOptions);
      if (so.publish && so.form) formulaires.push({ page: vues[s.parentId] || '', titre: s.title || '', table: table });
      if (s.parentKey !== 'custom' || !s.parentId) return;
      var o = json(s.options), cv = json(o.customView);
      widgets.push({ page: vues[s.parentId] || '', titre: s.title || '', table: table, url: cv.url || '', acces: cv.access || 'none',
        moiMeme: !DEMO && cv.url && location.href.split('#')[0].split('?')[0].indexOf(cv.url.split('#')[0].split('?')[0]) === 0 });
    });
    analyse = { structureEditeurs: structureEditeurs, partage: p, proprietaire: proprietaire, jeu: jeu, profils: profils, tables: tables, copies: copies, widgets: widgets, formulaires: formulaires };
    analyse.alertes = alertes(analyse);
  }

  function colonnesOu(a, test) {
    var res = [];
    a.tables.forEach(function (t) { t.colonnes.forEach(function (c) { if (test(c, t)) res.push({ table: t.tableId, colonne: c }); }); });
    return res;
  }
  function nomsColonnes(l, max) {
    max = max || 8;
    var h = l.slice(0, max).map(function (x) { return '<code>' + esc(x.table) + '.' + esc(x.colonne.colId) + '</code>'; }).join(', ');
    return h + (l.length > max ? ' et ' + (l.length - max) + ' autre' + (l.length - max > 1 ? 's' : '') : '');
  }

  function alertes(a) {
    var l = [], p = a.partage, public_ = p.etat === 'public', rolePublic = p.role === 'editors' ? 'modifier' : 'lire';
    if (!a.proprietaire) return [{ type: 'warning', titre: 'Analyse réservée aux propriétaires', texte: 'Grist ne montre les règles d\'accès qu\'aux propriétaires du document. Demandez à un propriétaire d\'ouvrir cette vue.' }];
    if (p.etat === 'inconnu') l.push({ type: 'warning', titre: 'Partage du document inconnu', texte: 'Le widget n\'a pas pu lire le partage du document' + (p.erreur ? ' (' + esc(p.erreur) + ')' : '') + '. Indiquez-le dans Réglages. En attendant, la colonne « Public » montre ce que lirait un visiteur si le document était partagé publiquement en lecture.' });
    if (public_ && a.jeu.nbRegles === 0) {
      l.push({ type: 'error', titre: 'Document public sans règle d\'accès', texte: 'Toute personne qui a le lien du document peut ' + rolePublic + ' toutes les tables et télécharger le document complet.' });
    } else if (public_ && a.copies.public === 'oui') {
      l.push({ type: 'error', titre: 'Téléchargement complet ouvert au public', texte: 'Un visiteur sans compte peut télécharger le document complet (fichier .grist), avec tout son historique.' });
    }
    if (public_ && p.role === 'editors') l.push({ type: 'error', titre: 'Document public en écriture', texte: 'Le public a le rôle d\'éditeur : toute personne qui a le lien peut modifier les données que les règles ne protègent pas.' });
    var pub = colonnesOu(a, function (c) { return c.sensible && (c.lecture.public.etat !== 'non' || c.recuParPublic); });
    if (pub.length && p.etat !== 'prive') {
      l.push({ type: public_ ? 'error' : 'warning', titre: public_ ? 'Colonnes sensibles lisibles par le public' : 'Colonnes sensibles lisibles si le document devient public',
        texte: nomsColonnes(pub) + '. Fermez-les au public, ou publiez seulement des totaux : voir <a href="#/gerer">Gérer les accès</a>.' });
    }
    var lec = colonnesOu(a, function (c) { return c.sensible && c.lecture.lecteur.etat !== 'non'; });
    if (lec.length) {
      var n = p.comptes ? p.comptes.viewers : null;
      l.push({ type: 'warning', titre: 'Colonnes sensibles lisibles par les lecteurs', texte: nomsColonnes(lec) + (n !== null && n !== undefined ? '. Le document compte ' + pluriel(n, 'lecteur invité', 'lecteurs invités') + '.' : '.') });
    }
    var ecartsT = a.tables.filter(function (t) { return t.direct && t.direct.etat === 'lit' && t.direct.lignes && t.resume.public === 'non'; });
    var ecartsC = colonnesOu(a, function (c) { return c.recuParPublic && c.lecture.public.etat === 'non'; });
    var controlees = a.tables.filter(function (t) { return t.direct && t.direct.etat !== 'erreur'; }).length;
    if (ecartsT.length || ecartsC.length) {
      l.push({ type: 'error', titre: 'Contrôle direct : le public lit plus que prévu', texte: (ecartsT.length ? 'Tables : ' + ecartsT.map(function (t) { return '<code>' + esc(t.tableId) + '</code>'; }).join(', ') + '. ' : '') +
        (ecartsC.length ? 'Colonnes : ' + nomsColonnes(ecartsC) + '. ' : '') + 'Le widget les a reçues en interrogeant le document sans compte. Une règle n\'a pas l\'effet attendu : vérifiez-la dans Permissions avancées.' });
    } else if (controlees) {
      l.push({ type: 'info', titre: 'Contrôle direct sans écart', texte: pluriel(controlees, 'table interrogée', 'tables interrogées') + ' comme un visiteur sans compte : ce que le public reçoit correspond à l\'analyse.' });
    }
    a.formulaires.forEach(function (f) {
      l.push({ type: 'warning', titre: 'Formulaire publié sur la table ' + f.table, texte: 'Le formulaire « ' + esc(f.titre || f.page) + ' » est ouvert à toute personne qui a son lien. Grist le laisse ajouter des lignes à la table <code>' + esc(f.table) + '</code>, dans toutes ses colonnes, sans tenir compte des règles d\'accès.' });
    });
    if (window.TablesConnues) l = l.concat(window.TablesConnues.alertes(a, esc));
    var contournables = colonnesOu(a, function (c) { return c.lecture.editeur.raisons.indexOf('structure') >= 0; });
    if (a.structureEditeurs && contournables.length) l.push({ type: 'warning', titre: 'Les éditeurs peuvent contourner les règles', texte: 'Grist laisse les éditeurs modifier la structure du document (tables, colonnes, formules) : ils peuvent ainsi lire ' + nomsColonnes(contournables) + ', que les règles leur refusent. Retirez-leur ce droit dans <a href="#/gerer">Gérer les accès</a>.' });
    if (a.jeu.nbIncomprises) l.push({ type: 'info', titre: pluriel(a.jeu.nbIncomprises, 'règle non interprétée', 'règles non interprétées'), texte: 'Leur condition dépasse ce que le widget sait lire : les colonnes concernées sont notées « En partie ». Vérifiez-les avec « Voir en tant que ».' });
    var sug = colonnesOu(a, function (c) { return c.suggestion; });
    if (sug.length) l.push({ type: 'info', titre: pluriel(sug.length, 'colonne semble sensible', 'colonnes semblent sensibles') + ' sans être marquée' + (sug.length > 1 ? 's' : ''), texte: nomsColonnes(sug) + '. D\'après leur nom seulement : cochez « Sensible » dans le tableau si c\'est le cas.' });
    var nbSens = colonnesOu(a, function (c) { return c.sensible; }).length;
    if (!l.some(function (x) { return x.type === 'error' || x.type === 'warning'; })) {
      l.unshift(nbSens ? { type: 'success', titre: 'Aucune alerte', texte: 'Les ' + pluriel(nbSens, 'colonne sensible', 'colonnes sensibles') + ' ne sont lisibles ni par le public ni par les lecteurs, d\'après les règles du document.' }
        : { type: 'info', titre: 'Aucune colonne marquée sensible', texte: 'Cochez « Sensible » pour les colonnes à protéger : le widget alertera si elles deviennent lisibles par le public ou par les lecteurs.' });
    }
    return l;
  }

  // ---------------------------------------------------------------------------
  // Affichage
  // ---------------------------------------------------------------------------

  var ETATS = {
    oui: { libelle: 'Lit', badge: 'fr-badge--success', classe: 'success' },
    non: { libelle: 'Ne lit pas', classe: 'neutre' },
    partiel: { libelle: 'En partie', badge: 'fr-badge--warning', classe: 'warning' }
  };
  var RAISONS = { lignes: 'selon les lignes', personne: 'selon la personne', inconnu: 'règle non interprétée', structure: 'contournable (structure)' };

  function explication(r, profil) {
    if (r.sansAcces) return 'Le document n\'est pas partagé publiquement.';
    if (r.etat === 'partiel') return 'Dépend de règles dont la condition varie : ' + r.raisons.map(function (k) { return RAISONS[k] || k; }).join(', ') + '.';
    var decisive = r.regles.filter(function (x) { return x.certaine; })[0];
    if (decisive) return (r.etat === 'oui' ? 'Accordé' : 'Refusé') + ' par la règle « ' + (decisive.regle.formule || 'tout le monde') + ' »' + (decisive.regle.memo ? ' (' + decisive.regle.memo + ')' : '') + '.';
    return profil.id === 'public' ? 'Aucune règle ne l\'interdit : le partage public donne la lecture.' : 'Aucune règle ne l\'interdit : le rôle donne la lecture.';
  }
  function pastille(r, profil) {
    var e = ETATS[r.etat], x = explication(r, profil);
    return '<span class="fr-badge fr-badge--sm ' + (e.badge || 'fr-badge--no-icon') + ' ga-etat ga-etat--' + e.classe + '" title="' + esc(x) + '">' + e.libelle + '</span>' +
      (r.etat === 'partiel' ? '<span class="ga-raison">' + esc(r.raisons.map(function (k) { return RAISONS[k] || k; }).join(', ')) + '</span>' : '') +
      '<span class="fr-sr-only">. ' + esc(x) + '</span>';
  }

  function vueSynthese(a) {
    var p = a.partage, c = p.comptes;
    var etatPartage = p.etat === 'public' ? (p.role === 'editors' ? 'Public en écriture' : 'Public en lecture') : p.etat === 'prive' ? 'Réservé aux personnes invitées' : 'Inconnu';
    var tuiles = [
      ['Partage du document', etatPartage, p.force ? 'indiqué dans les réglages' : p.etat === 'inconnu' ? 'à indiquer dans Réglages' : p.sonde ? 'constaté comme visiteur sans compte' : 'lu dans Grist'],
      ['Personnes invitées', c ? (c.owners + c.editors + c.viewers) : '–', c ? pluriel(c.owners, 'propriétaire') + ', ' + pluriel(c.editors, 'éditeur') + ', ' + pluriel(c.viewers, 'lecteur') : 'non lu'],
      ['Règles d\'accès', a.jeu.nbRegles, a.jeu.nbRegles ? pluriel(a.jeu.nbRegles - a.jeu.nbIncomprises, 'comprise') + ', ' + pluriel(a.jeu.nbIncomprises, 'non interprétée', 'non interprétées') +
        (a.jeu.attributs.length ? ', ' + pluriel(a.jeu.attributs.length, 'attribut d\'utilisateur', 'attributs d\'utilisateur') : '') : 'aucune règle'],
      ['Colonnes sensibles', colonnesOu(a, function (x) { return x.sensible; }).length, pluriel(colonnesOu(a, function (x) { return x.sensible && x.lecture.public.etat !== 'non'; }).length, 'lisible') + ' par le public']
    ];
    return window.NavLab.chiffres(tuiles.map(function (t) { return { n: t[1], lib: t[0], detail: t[2] }; }));
  }

  // Depuis le dernier contrôle : comparaison avec l'état que la personne a choisi de garder.
  function vueChangements(a) {
    var X = window.ChangementsAcces, d = X.dernier(controles), h = '<section class="ga-changements" aria-labelledby="ga-chg">';
    if (!d) {
      return h + '<h2 class="fr-h5 ga-section" id="ga-chg">Suivre les changements</h2><p class="fr-text--sm">Gardez l\'état d\'aujourd\'hui : à votre prochaine visite, le widget dira ce qui a changé (partage, personnes ajoutées, règles retirées, tables exposées). ' +
        (controles === null ? 'Il crée la table <code>' + X.TABLE + '</code>, réservée aux propriétaires par une règle d\'accès. ' : '') + 'Aucune adresse n\'est gardée.</p><button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-garder-etat>Garder cet état comme référence</button></section>';
    }
    var l = X.comparer(d, X.photographier(brut, a));
    return h + '<div class="ga-changements__tete"><h2 class="fr-h5 ga-section" id="ga-chg">Depuis votre dernier contrôle</h2><p class="fr-text--sm">' + esc(new Date(d.le * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })) + '</p></div>' +
      '<ul class="ga-changements__liste">' + l.map(function (x) { return '<li><p class="fr-badge fr-badge--sm fr-badge--' + x.type + ' fr-badge--no-icon">' + esc(x.badge) + '</p><p>' + esc(x.texte) + '</p></li>'; }).join('') + '</ul>' +
      '<button type="button" class="fr-btn fr-btn--sm fr-btn--secondary" data-garder-etat>Garder cet état comme référence</button><p class="fr-text--xs ga-note">Le widget compare quand vous ouvrez cette page : il ne surveille pas le document en continu.</p></section>';
  }
  function garderEtat() {
    var X = window.ChangementsAcces, etat = X.photographier(brut, analyse), plan = X.planGarder({ ressources: brut.ressources || [], regles: brut.regles || [] }, etat, controles !== null);
    var fini = function () { message = { type: 'success', texte: (DEMO ? 'Démonstration, rien n\'est enregistré. ' : '') + 'État gardé. Les prochaines visites compareront avec celui-ci.' }; rendre(); var t = document.getElementById('ga-chg'); if (t) { t.setAttribute('tabindex', '-1'); t.focus(); } };
    if (DEMO) { controles = (controles || []).concat([Object.assign({ id: 99, Fait_le: Date.now() / 1000 }, X.versLigne(etat))]); fini(); return; }
    grist.docApi.applyUserActions(plan.actions).catch(function (err) { if (!coupure(err)) throw err; }).then(chargerGrist).then(fini).catch(function (err) {
      message = { type: 'error', texte: 'État non gardé : il faut être propriétaire du document. (' + ((err && err.message) || err) + ')' }; rendre();
    });
  }
  zone.addEventListener('click', function (e) { var b = e.target.closest('[data-garder-etat]'); if (b) { b.disabled = true; garderEtat(); } });

  function vueAlertes(a) {
    return '<div class="ga-alertes">' + a.alertes.map(function (x) {
      return '<div class="fr-alert fr-alert--' + x.type + ' fr-alert--sm"><h3 class="fr-alert__title">' + esc(x.titre) + '</h3><p>' + x.texte + '</p></div>';
    }).join('') + '</div>';
  }

  function visible(t, c) {
    if (filtre.q) {
      var q = sansAccents(filtre.q);
      if (sansAccents(t.tableId + ' ' + c.colId + ' ' + c.libelle).indexOf(q) < 0) return false;
    }
    if (filtre.vue === 'sensibles') return c.sensible;
    if (filtre.vue === 'public') return c.lecture.public.etat !== 'non';
    if (filtre.vue === 'examiner') return c.suggestion || c.lecture.public.etat === 'partiel' || Object.keys(c.lecture).some(function (k) { return c.lecture[k].etat === 'partiel'; });
    return true;
  }

  function texteRegle(r) {
    var p = r.perms, l = [];
    if (p.R) l.push(p.R === '+' ? 'lecture accordée' : 'lecture refusée');
    var e = ['C', 'U', 'D'].filter(function (k) { return p[k]; });
    if (e.length) l.push('écriture ' + (e.every(function (k) { return p[k] === '+'; }) ? 'accordée' : e.every(function (k) { return p[k] === '-'; }) ? 'refusée' : 'en partie') + ' (' + e.join('') + ')');
    if (p.S) l.push(p.S === '+' ? 'structure modifiable' : 'structure verrouillée');
    return l.join(', ') || r.texte;
  }

  function vueTables(a) {
    var h = '', n = 0, pr = a.profils;
    a.tables.forEach(function (t) {
      var cols = t.colonnes.filter(function (c) { return visible(t, c); });
      if (!cols.length) return;
      n++;
      var ouvert = cols.some(function (c) { return c.sensible && (c.lecture.public.etat !== 'non' || c.lecture.lecteur.etat !== 'non'); });
      var idt = 'ga-t' + t.id;
      h += '<details class="ga-table"' + (ouvert || filtre.vue !== 'tout' || filtre.q ? ' open' : '') + '><summary><span class="ga-table__nom">' + esc(t.tableId) + '</span>' +
        (t.synthese ? ' <span class="fr-badge fr-badge--sm fr-badge--no-icon">synthèse de ' + esc(t.synthese) + '</span>' : '') +
        (t.connue ? ' <span class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon">reconnue : ' + esc(t.connue.outil) + '</span>' : '') +
        ' <span class="ga-table__public">Public : ' + ETATS[t.resume.public].libelle.toLowerCase() + '</span>' +
        ' <span class="ga-table__nb">' + pluriel(t.colonnes.length, 'colonne') + '</span>' +
        (t.direct ? ' <span class="ga-table__direct">Contrôle direct : ' + (t.direct.etat === 'refuse' ? 'refusée au public' : t.direct.etat === 'lit' ? (t.direct.lignes ? 'le public reçoit des lignes' : 'aucune ligne reçue') : 'sans réponse') + '</span>' : '') + '</summary>' +
        '<div class="fr-table fr-table--sm fr-table--no-caption ga-grille"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table id="' + idt + '">' +
        '<caption>Lecture des colonnes de ' + esc(t.tableId) + '</caption><thead><tr><th scope="col">Colonne</th><th scope="col">Marque</th>' +
        pr.map(function (p) { return '<th scope="col">' + esc(p.libelle) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        cols.map(function (c) {
          var idc = 'ga-s-' + t.id + '-' + c.colId;
          return '<tr' + (c.sensible ? ' class="ga-ligne--sensible"' : '') + '><th scope="row"><span class="ga-col__libelle">' + esc(c.libelle) + '</span>' +
            (c.libelle !== c.colId ? ' <code class="ga-col__id">' + esc(c.colId) + '</code>' : '') + (c.formule ? ' <span class="ga-col__formule">formule</span>' : '') + (c.reservee ? ' <span class="ga-col__formule">réservée à ' + esc(t.connue.equipe) + '</span>' : '') + '</th>' +
            '<td><div class="fr-checkbox-group fr-checkbox-group--sm"><input type="checkbox" id="' + esc(idc) + '" data-sensible="' + esc(t.tableId) + '|' + esc(c.colId) + '"' + (c.sensible ? ' checked' : '') + '>' +
            '<label class="fr-label" for="' + esc(idc) + '">Sensible<span class="fr-sr-only"> : ' + esc(c.libelle) + '</span>' + (c.suggestion ? '<span class="fr-hint-text ga-suggestion">à examiner</span>' : '') + '</label></div></td>' +
            pr.map(function (p) { return '<td>' + pastille(c.lecture[p.id], p) + (p.id === 'public' && c.recuParPublic ? '<span class="ga-raison ga-recu">reçue en direct</span>' : '') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div></div></div></div>' +
        (t.synthese ? '<p class="fr-text--xs ga-note">Table de synthèse : elle suit les règles de sa table source au niveau de la table. Vérifiez-la avec « Voir en tant que ».</p>' : '') +
        vueReglesTable(t) + '</details>';
    });
    if (!n) h = '<p class="ga-vide">Aucune colonne ne correspond au filtre.</p>';
    return h;
  }

  function vueReglesTable(t) {
    var r = [];
    t.ressources.forEach(function (res) { res.regles.forEach(function (x) { r.push({ res: res, x: x }); }); });
    if (!r.length) return '<p class="fr-text--xs ga-note">Aucune règle propre à cette table : les règles par défaut du document s\'appliquent.</p>';
    return '<div class="ga-regles"><p class="fr-text--sm fr-mb-1v"><strong>Règles propres à cette table</strong>, dans l\'ordre où Grist les applique :</p><ul class="fr-text--sm">' + r.map(function (e) {
      return '<li><span class="ga-regle__portee">' + (e.res.colIds === '*' ? 'Toute la table' : 'Colonnes ' + esc(e.res.colIds.split(',').join(', ')) + '') + '</span> : ' +
        '<code>' + esc(e.x.formule || 'tout le monde') + '</code> → ' + esc(texteRegle(e.x)) + (e.x.memo ? ' <em>(' + esc(e.x.memo) + ')</em>' : '') +
        (e.x.comprise ? ' <span class="fr-badge fr-badge--sm fr-badge--success fr-badge--no-icon">comprise</span>' : ' <span class="fr-badge fr-badge--sm fr-badge--warning fr-badge--no-icon">non interprétée</span>') +
        (window.GestionAcces.estDuWidget(e.x) ? ' <span class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon">posée par le widget</span>' : '') + '</li>';
    }).join('') + '</ul></div>';
  }

  function vueWidgets(a) {
    if (!a.widgets.length && !a.formulaires.length) return '<p class="ga-vide">Aucun widget personnalisé ni formulaire publié dans le document.</p>';
    var public_ = a.partage.etat !== 'prive';
    var ACCES = { none: 'aucun accès aux données', 'read table': 'lit sa table', full: 'accès complet au document' };
    var lignesW = a.widgets.map(function (w) {
      var t = a.tables.filter(function (x) { return x.tableId === w.table; })[0];
      var ouvert;
      if (!public_) ouvert = 'Document non public';
      else if (w.acces === 'none') ouvert = 'Aucune donnée';
      else if (w.acces === 'full') ouvert = 'Tout ce que le public lit (tableau ci-dessus)';
      else ouvert = t ? 'Table ' + w.table + ' : ' + ETATS[t.resume.public].libelle.toLowerCase() : '–';
      return '<tr><td>' + esc(w.page) + (w.titre ? ' › ' + esc(w.titre) : '') + (w.moiMeme ? ' <span class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon">ce widget</span>' : '') + '</td>' +
        '<td><code>' + esc(domaine(w.url)) + '</code></td><td>' + esc(w.table) + '</td><td>' + esc(ACCES[w.acces] || w.acces) + '</td><td>' + esc(ouvert) + '</td></tr>';
    });
    var lignesF = a.formulaires.map(function (f) {
      return '<tr><td>' + esc(f.page) + (f.titre && f.titre !== f.page ? ' › ' + esc(f.titre) : '') + '</td><td>Formulaire Grist publié</td><td>' + esc(f.table) + '</td><td>ajoute des lignes</td><td>Toute personne qui a le lien du formulaire</td></tr>';
    });
    return '<div class="fr-table fr-table--sm fr-table--no-caption"><div class="fr-table__wrapper"><div class="fr-table__container"><div class="fr-table__content"><table><caption>Widgets et formulaires</caption>' +
      '<thead><tr><th scope="col">Page</th><th scope="col">Adresse</th><th scope="col">Table</th><th scope="col">Accès demandé</th><th scope="col">Ouvert au public</th></tr></thead><tbody>' +
      lignesW.concat(lignesF).join('') + '</tbody></table></div></div></div></div>' +
      '<p class="fr-text--xs ga-note">Un widget ne lit que ce que Grist lui transmet : ce que lit le public dépend des règles d\'accès, pas du widget. Masquer un bouton ou une colonne dans un widget ne protège rien.</p>';
  }

  // Deux écrans : l'analyse (avec toutes les alertes) et la gestion des accès.
  var ecran = 'analyse';
  var adresse = window.ErgoLab.adresses({ lire: function () { return ecran === 'gerer' ? '/gerer' : ''; }, ouvrir: function (a) { allerEcran(a === '/gerer' ? 'gerer' : 'analyse'); } });
  if (adresse.initiale === '/gerer') ecran = 'gerer';
  function allerEcran(e) { if (e !== ecran) message = null; ecran = e; rendre(); }
  function navigation() {
    return window.NavLab.nav([{ libelle: 'Analyser', attributs: 'data-ecran="analyse"', actif: ecran === 'analyse' }, { libelle: 'Gérer les accès', attributs: 'data-ecran="gerer"', actif: ecran === 'gerer' }], { libelle: 'Écrans de l\'outil', classe: 'ga-nav' });
  }
  zone.addEventListener('click', function (e) {
    var el = e.target.closest('[data-ecran], a[href="#/gerer"], a[href="#/"]');
    if (!el || !zone.contains(el)) return;
    e.preventDefault();
    allerEcran(el.hasAttribute('data-ecran') ? el.getAttribute('data-ecran') : el.getAttribute('href') === '#/gerer' ? 'gerer' : 'analyse');
    window.scrollTo(0, 0);
  });

  function rendre() {
    if (!brut) return;
    calculer();
    rendreEcran();
    adresse.noter();
  }
  function rendreEcran() {
    var a = analyse, focus = document.activeElement && document.activeElement.id;
    var h = (a.proprietaire ? navigation() : '') + (message ? '<div class="fr-alert fr-alert--' + message.type + ' fr-alert--sm ga-message" role="status"><p>' + esc(message.texte) + '</p></div>' : '') +
      '<h1 class="fr-h4 ga-titre">Accès aux données</h1>' +
      '<p class="fr-text--sm ga-intro">Qui peut lire chaque colonne de ce document, d\'après son partage et ses règles d\'accès. Le widget n\'écrit une règle qu\'à votre demande, après un aperçu de son effet, et ne touche jamais aux règles posées à la main.</p>';
    if (!a.proprietaire) { zone.innerHTML = h + vueAlertes(a); return; }
    if (ecran === 'gerer') {
      var na = a.alertes.filter(function (x) { return x.type === 'error' || x.type === 'warning'; }).length;
      zone.innerHTML = h.replace(/<h1[\s\S]*$/, '') + '<h1 class="fr-h4 ga-titre">Gérer les accès</h1><p class="fr-text--sm ga-intro">Le widget n\'écrit une règle qu\'à votre demande, après un aperçu de son effet, et ne touche jamais aux règles posées à la main.' +
        (na ? ' L\'analyse compte ' + pluriel(na, 'alerte') + ' : <a href="#/">voir les alertes</a>.' : '') + '</p>' + window.InterfaceGestion.vue(a);
      if (focus) { var fg = document.getElementById(focus); if (fg) fg.focus(); }
      return;
    }
    h += vueSynthese(a) + vueChangements(a) + '<h2 class="fr-h5 ga-section">Alertes</h2>' + vueAlertes(a) +
      '<h2 class="fr-h5 ga-section">Lecture par colonne</h2>' +
      '<div class="ga-filtres"><div class="fr-select-group"><label class="fr-label" for="ga-vue">Afficher</label><select class="fr-select" id="ga-vue">' +
      [['tout', 'Toutes les colonnes'], ['sensibles', 'Colonnes sensibles'], ['public', 'Colonnes lisibles par le public'], ['examiner', 'Colonnes à examiner']].map(function (o) {
        return '<option value="' + o[0] + '"' + (filtre.vue === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="fr-input-group"><label class="fr-label" for="ga-q">Rechercher une table ou une colonne</label><input class="fr-input" id="ga-q" type="search" value="' + esc(filtre.q) + '"></div></div>' +
      (a.partage.etat === 'inconnu' ? '<p class="fr-text--xs ga-note">Colonne « Public » : hypothèse d\'un document partagé publiquement en lecture.</p>' : '') +
      vueTables(a) +
      '<h2 class="fr-h5 ga-section">Widgets et formulaires</h2>' + vueWidgets(a) +
      '<div class="fr-callout ga-limites"><h2 class="fr-callout__title fr-h6">Limites de l\'analyse</h2><p class="fr-callout__text fr-text--sm">L\'analyse lit les formes courantes des règles (rôle, courriel, conditions sur les lignes). Elle repère ce qui est ouvert ; elle ne garantit pas ce qui est fermé. Pour une vérification complète, ouvrez <strong>Permissions avancées</strong> dans Grist, puis <strong>Voir en tant que</strong> un lecteur ou le public.</p></div>';
    zone.innerHTML = h;
    if (focus) { var f = document.getElementById(focus); if (f) f.focus(); }
  }

  // ---------------------------------------------------------------------------
  // Options
  // ---------------------------------------------------------------------------

  function appliquerOptions(o) {
    options = Object.assign(JSON.parse(JSON.stringify(OPTIONS_DEFAUT)), o || {});
    options.sensibles = options.sensibles || {};
    if (window.PageDSFR && o && o.page && (o.page.titre || o.page.marque)) {
      var cible = window.PageDSFR.appliquer(o.page, { entete: document.getElementById('entete'), pied: document.getElementById('pied') });
      if (cible.entete) cible.entete.id = 'entete';
      if (cible.pied) cible.pied.id = 'pied';
    }
  }
  function enregistrerOptions(o) {
    if (DEMO) return Promise.resolve();
    if (window.BarreLab && window.BarreLab.modeEnregistre()) o = Object.assign({}, o, { modeLab: window.BarreLab.modeEnregistre() });
    return grist.setOptions(o);
  }
  function marquer(table, col, oui) {
    var o = JSON.parse(JSON.stringify(options)), l = (o.sensibles[table] || []).filter(function (c) { return c !== col; });
    if (oui) l.push(col);
    if (l.length) o.sensibles[table] = l; else delete o.sensibles[table];
    options = o;
    message = null;
    rendre();
    enregistrerOptions(o).catch(function (err) {
      message = { type: 'error', texte: 'Marque non enregistrée : il faut pouvoir modifier le document. (' + ((err && err.message) || err) + ')' };
      rendre();
    });
  }

  zone.addEventListener('change', function (e) {
    var el = e.target;
    if (window.InterfaceGestion.surChangement(e)) return;
    if (el.hasAttribute('data-sensible')) { var x = el.getAttribute('data-sensible').split('|'); marquer(x[0], x[1], el.checked); return; }
    if (el.id === 'ga-vue') { filtre.vue = el.value; rendre(); }
  });
  zone.addEventListener('input', function (e) {
    if (e.target.id === 'ga-q') {
      filtre.q = e.target.value;
      var pos = e.target.selectionStart;
      rendre();
      var q = document.getElementById('ga-q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (er) { /* champ de recherche */ } }
    }
  });

  // ---------------------------------------------------------------------------
  // Écriture des règles (onglet Gérer les accès)
  // ---------------------------------------------------------------------------

  function coupure(err) { return /disposed|closed|disconnect/i.test(String((err && err.message) || err)); }
  // Démonstration : le plan est appliqué à la copie en mémoire. Dans Grist : une seule action ;
  // Grist recharge le document (et le widget) quand les règles changent, la coupure n'est pas un échec.
  function appliquerPlan(plan) {
    if (DEMO) {
      var ids = {}, prochain = 1000 + brut.ressources.length + brut.regles.length;
      plan.ressources.forEach(function (r) { if (r.id < 0) ids[r.id] = ++prochain; });
      brut.ressources = plan.ressources.map(function (r) { return r.id < 0 ? Object.assign({}, r, { id: ids[r.id] }) : r; });
      brut.regles = plan.regles.map(function (r) { return r.id < 0 ? Object.assign({}, r, { id: ++prochain, resource: ids[r.resource] || r.resource }) : r; });
      if (plan.nouvelleTable) {
        var tid = ++prochain;
        brut.tables = brut.tables.concat([{ id: tid, tableId: plan.table, summarySourceTable: 0 }]);
        brut.colonnes = brut.colonnes.concat(plan.actions[0][2].map(function (c) { return { id: ++prochain, parentId: tid, colId: c.id, label: c.label, type: c.type, isFormula: true }; }));
      }
      return Promise.resolve();
    }
    return grist.docApi.applyUserActions(plan.actions).catch(function (err) { if (!coupure(err)) throw err; });
  }
  function recharger() {
    message = null;
    (DEMO ? Promise.resolve() : chargerGrist()).then(function () { rendre(); verifierApresEcriture(); });
  }
  function verifierApresEcriture() {
    if (!analyse) return;
    var m = window.InterfaceGestion.verifierAttendu(analyse);
    if (m) { message = { type: m.type, texte: (DEMO ? 'Démonstration, rien n\'est enregistré. ' : '') + m.texte }; rendre(); }
  }
  window.InterfaceGestion.monter({
    zone: zone, esc: esc, rendre: rendre, recharger: recharger, appliquer: appliquerPlan,
    etat: function () { return analyse; },
    meta: function () { return { ressources: brut.ressources || [], regles: brut.regles || [] }; }
  });

  // ---------------------------------------------------------------------------
  // Réglages (barre commune)
  // ---------------------------------------------------------------------------

  var configLab = null, brouillon = null, pageEditee = null;
  var zoneConfig = document.getElementById('ga-coque');
  function vueReglages() {
    var b = brouillon || options;
    var choix = [['auto', 'Le lire dans Grist (recommandé)', 'Le widget lit le partage du document. Il faut être propriétaire.'],
      ['public', 'Partagé publiquement en lecture', 'À choisir si le widget n\'arrive pas à lire le partage.'],
      ['prive', 'Réservé aux personnes invitées', 'Aucun accès public.']];
    return '<div class="cl-panneau"><p class="fr-text--sm">Les réglages sont propres à cette vue : ils sont enregistrés avec le widget dans le document. Les colonnes sensibles se marquent directement dans le tableau.</p>' +
      '<fieldset class="fr-fieldset" id="rg-partage-g"><legend class="fr-fieldset__legend fr-text--regular">Partage du document</legend>' +
      choix.map(function (c) {
        return '<div class="fr-fieldset__element"><div class="fr-radio-group"><input type="radio" id="rg-partage-' + c[0] + '" name="rg-partage" value="' + c[0] + '" data-reglage="partage"' + (b.partage === c[0] ? ' checked' : '') + '>' +
          '<label class="fr-label" for="rg-partage-' + c[0] + '">' + c[1] + '<span class="fr-hint-text">' + c[2] + '</span></label></div></div>';
      }).join('') + '</fieldset>' +
      '<div class="fr-checkbox-group"><input type="checkbox" id="rg-suggestions" data-reglage="suggestions"' + (b.suggestions ? ' checked' : '') + '>' +
      '<label class="fr-label" for="rg-suggestions">Signaler les colonnes qui semblent sensibles<span class="fr-hint-text">D\'après leur nom : courriel, téléphone, adresse, montants, commentaires internes…</span></label></div></div>';
  }
  function majBrouillon(el) {
    if (!brouillon) brouillon = JSON.parse(JSON.stringify(options));
    var k = el.getAttribute('data-reglage');
    brouillon[k] = el.type === 'checkbox' ? el.checked : el.value;
    if (configLab) configLab.modifie(true);
  }
  function monterCoque() {
    if (configLab || !zoneConfig || !window.ConfigLab) return;
    pageEditee = JSON.parse(JSON.stringify(options.page || { marque: 'République\nfrançaise', titre: 'Accès aux données', pied: { accessibilite: '' } }));
    configLab = window.ConfigLab.monter(zoneConfig, {
      nom: 'Widget accès',
      outil: 'grist-acces',
      statistiques: false,
      vue: { libelle: 'Accès', element: document.querySelector('.ga-cadre') },
      page: pageEditee,
      onglets: [{ id: 'reglages', libelle: 'Réglages', rendre: function (z) { z.innerHTML = vueReglages(); } }],
      publication: { mode: 'connecte', adresseWidget: location.href.split('#')[0].split('?')[0],
        texte: 'Il faut être <strong>propriétaire</strong> du document : Grist ne montre les règles d\'accès qu\'aux propriétaires. Ne publiez pas cette vue : elle décrit les failles possibles du document.' },
      surEnregistrer: function () {
        var o = brouillon || JSON.parse(JSON.stringify(options));
        o.page = pageEditee;
        enregistrerOptions(o).then(function () {
          brouillon = null;
          appliquerOptions(o);
          rendre();
          configLab.enregistre();
          configLab.message('success', DEMO ? 'Réglages appliqués (démonstration : non enregistrés).' : 'Réglages enregistrés.');
        }).catch(function (err) {
          configLab.message('error', 'Enregistrement impossible : il faut pouvoir modifier le document. (' + ((err && err.message) || err) + ')');
        });
      },
      surAnnuler: function () { brouillon = null; configLab.rafraichir('reglages'); }
    });
  }
  if (zoneConfig) {
    zoneConfig.addEventListener('change', function (e) { if (e.target.hasAttribute('data-reglage')) majBrouillon(e.target); });
  }
  function ouvrirReglages() { monterCoque(); if (configLab) configLab.onglet('reglages'); }
  document.getElementById('ga-reglages').addEventListener('click', ouvrirReglages);
  document.getElementById('ga-actualiser').addEventListener('click', function () {
    message = null;
    (DEMO ? Promise.resolve() : chargerGrist()).then(rendre);
  });

  // ---------------------------------------------------------------------------
  // Thème
  // ---------------------------------------------------------------------------

  // Commun à tous les widgets (commun/theme.js) ; le choix est dans le pied de page.
  function appliquerTheme() { window.ThemeLab.appliquer(); }

  // ---------------------------------------------------------------------------
  // Démarrage
  // ---------------------------------------------------------------------------

  appliquerTheme();
  if (DEMO) window.gaEtat = function () { return { options: options, analyse: analyse }; };

  function erreur(err) {
    zone.innerHTML = '<div class="fr-alert fr-alert--error"><p>Analyse impossible : ' + esc((err && err.message) || err) + '</p></div>';
  }
  if (DEMO) {
    document.getElementById('ga-demo').hidden = false;
    chargerDemo().then(function () { rendre(); monterCoque(); }).catch(erreur);
  } else {
    var charge = null;
    grist.ready({ requiredAccess: 'full', onEditOptions: function () { ouvrirReglages(); } });
    grist.onOptions(function (o) {
      appliquerOptions(o || {});
      if (!charge) charge = chargerGrist().then(function () { monterCoque(); }, erreur);
      charge.then(function () { rendre(); verifierApresEcriture(); });
    });
    // Sans options (vue toute neuve), Grist appelle quand même onOptions ; par sécurité, on lance l'analyse.
    setTimeout(function () { if (!charge) { charge = chargerGrist().then(function () { monterCoque(); }, erreur); charge.then(rendre); } }, 1500);
  }
})();
