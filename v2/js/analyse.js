/*
 * grist-acces – moteur d'analyse des règles d'accès d'un document Grist.
 *
 * Lit les règles (tables _grist_ACLResources et _grist_ACLRules) et dit, pour chaque colonne de
 * chaque table, si un profil la lit : propriétaires, éditeurs, lecteurs, visiteur anonyme d'un
 * document public. Les formules des règles sont des expressions Python : seules les formes courantes
 * sont interprétées (user.Access, user.Email, comparaisons, and, or, not, in, listes). Une condition
 * qui dépend de la ligne (rec, newRec), de la personne (courriel, attributs d'utilisateur) ou qui
 * n'est pas comprise rend le résultat « en partie ».
 *
 * L'analyse est indicative : seul Grist applique les règles. Elle sert à repérer ce qui est ouvert,
 * pas à garantir ce qui est fermé.
 *
 * AnalyseAcces.preparer(ressources, regles) -> jeu de règles
 * AnalyseAcces.lecture(jeu, tableId, colId, profil) -> { etat: 'oui'|'non'|'partiel', raisons, regles }
 * AnalyseAcces.profils(rolePublic) -> profils types
 * Fichier sans dépendance : testé seul avec Node (tests/test_analyse.js).
 */
(function (global) {
  'use strict';

  var EMAIL_ANONYME = 'anon@getgrist.com';
  var CONSTANTES = { OWNER: 'owners', EDITOR: 'editors', VIEWER: 'viewers', True: true, False: false, None: null };
  var METHODES_TEXTE = { lower: function (s) { return s.toLowerCase(); }, upper: function (s) { return s.toUpperCase(); },
    strip: function (s) { return s.trim(); }, casefold: function (s) { return s.toLowerCase(); } };

  // ---------------------------------------------------------------------------
  // Lecture d'une formule (sous-ensemble de Python)
  // ---------------------------------------------------------------------------

  function decouper(s) {
    var jetons = [], i = 0, m;
    var re = /\s+|(\d+(?:\.\d+)?)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|([A-Za-z_][A-Za-z_0-9]*)|(==|!=|<=|>=|<|>|\(|\)|\[|\]|,|\.|\+|-|\*|\/|%|:)/y;
    while (i < s.length) {
      re.lastIndex = i;
      m = re.exec(s);
      if (!m || re.lastIndex === i) throw new Error('caractère inattendu');
      i = re.lastIndex;
      if (m[1]) jetons.push({ t: 'nb', v: parseFloat(m[1]) });
      else if (m[2]) jetons.push({ t: 'tx', v: m[2].slice(1, -1).replace(/\\(.)/g, '$1') });
      else if (m[3]) jetons.push({ t: 'id', v: m[3] });
      else if (m[4]) jetons.push({ t: 'op', v: m[4] });
    }
    return jetons;
  }

  function analyser(formule) {
    formule = String(formule || '').trim();
    if (!formule) return { t: 'lit', v: true };
    var j, p = 0;
    try { j = decouper(formule); } catch (e) { return { t: '?' }; }
    function voir(v) { var x = j[p]; return x && (v === undefined || x.v === v) ? x : null; }
    function prendre(v) { var x = voir(v); if (!x) throw new Error('attendu ' + v); p++; return x; }
    function motCle(v) { var x = j[p]; return x && x.t === 'id' && x.v === v; }

    function ou() { var xs = [et()]; while (motCle('or')) { p++; xs.push(et()); } return xs.length > 1 ? { t: 'ou', xs: xs } : xs[0]; }
    function et() { var xs = [non()]; while (motCle('and')) { p++; xs.push(non()); } return xs.length > 1 ? { t: 'et', xs: xs } : xs[0]; }
    function non() { if (motCle('not')) { p++; return { t: 'non', x: non() }; } return cmp(); }
    function operateur() {
      var x = j[p];
      if (!x) return null;
      if (x.t === 'op' && /^(==|!=|<=|>=|<|>)$/.test(x.v)) { p++; return x.v; }
      if (x.t === 'id' && x.v === 'in') { p++; return 'in'; }
      if (x.t === 'id' && x.v === 'not' && j[p + 1] && j[p + 1].v === 'in') { p += 2; return 'not in'; }
      if (x.t === 'id' && x.v === 'is') { p++; if (motCle('not')) { p++; return 'is not'; } return 'is'; }
      return null;
    }
    function cmp() {
      var a = terme(), op, liens = [];
      while ((op = operateur())) { var b = terme(); liens.push({ t: 'cmp', op: op, a: a, b: b }); a = b; }
      return !liens.length ? a : liens.length === 1 ? liens[0] : { t: 'et', xs: liens };
    }
    function terme() {
      var a = atome();
      while (voir('+') || voir('-') || voir('*') || voir('/') || voir('%')) { p++; atome(); a = { t: '?' }; }
      return a;
    }
    function suiteListe(fin) {
      var items = [];
      if (voir(fin)) { p++; return items; }
      for (;;) { items.push(ou()); if (voir(',')) { p++; if (voir(fin)) { p++; return items; } continue; } prendre(fin); return items; }
    }
    function atome() {
      var x = j[p];
      if (!x) throw new Error('fin inattendue');
      var n;
      if (x.t === 'nb' || x.t === 'tx') { p++; n = { t: 'lit', v: x.v }; }
      else if (x.v === '(') {
        p++;
        var items = suiteListe(')');
        n = items.length === 1 && j[p - 2] && j[p - 2].v !== ',' ? items[0] : { t: 'liste', items: items };
      } else if (x.v === '[') { p++; n = { t: 'liste', items: suiteListe(']') }; }
      else if (x.t === 'id') {
        p++;
        if (Object.prototype.hasOwnProperty.call(CONSTANTES, x.v)) n = { t: 'lit', v: CONSTANTES[x.v] };
        else {
          var chemin = [x.v];
          while (voir('.')) { p++; chemin.push(prendre().v); }
          n = { t: 'nom', chemin: chemin };
        }
      } else throw new Error('inattendu ' + x.v);
      // Appels et indices : seules les méthodes de texte courantes sont comprises.
      for (;;) {
        if (voir('(')) {
          p++; suiteListe(')');
          if (n.t === 'nom' && n.chemin.length > 1 && METHODES_TEXTE[n.chemin[n.chemin.length - 1]]) {
            n = { t: 'methode', nom: n.chemin[n.chemin.length - 1], cible: { t: 'nom', chemin: n.chemin.slice(0, -1) } };
          } else if (n.t === 'methode' || n.t === 'nom') {
            n = { t: 'fonction', cible: n };
          } else n = { t: '?' };
        } else if (voir('[')) { p++; suiteListe(']'); n = { t: 'fonction', cible: n }; }
        else if (voir('.') && n.t === 'methode') { p++; var m = prendre().v; n = { t: 'methode', nom: m, cible: n }; }
        else break;
      }
      return n;
    }
    try {
      var arbre = ou();
      if (p !== j.length) return { t: '?' };
      return arbre;
    } catch (e) { return { t: '?' }; }
  }

  // ---------------------------------------------------------------------------
  // Évaluation à trois valeurs : vrai, faux, ou « ça dépend » (et de quoi)
  // ---------------------------------------------------------------------------

  function connu(v) { return { c: true, v: v }; }
  function inconnu(raisons) { return { c: false, r: raisons || { inconnu: 1 } }; }
  function fusion() {
    var r = {};
    for (var i = 0; i < arguments.length; i++) { var x = arguments[i]; if (x && !x.c) Object.keys(x.r).forEach(function (k) { r[k] = 1; }); }
    if (!Object.keys(r).length) r.inconnu = 1;
    return r;
  }
  // Courriel d'une personne connectée : inconnu, mais jamais vide et jamais celui du visiteur anonyme.
  function courrielConnecte() { return { c: false, r: { personne: 1 }, courriel: true }; }

  function verite(x) {
    if (x.courriel) return true;
    if (!x.c) return null;
    var v = x.v;
    if (Array.isArray(v)) return v.length > 0;
    return !!v;
  }

  function nom(chemin, profil) {
    var racine = chemin[0];
    if (racine === 'rec' || racine === 'newRec') return inconnu({ lignes: 1 });
    if (racine !== 'user') return inconnu({ inconnu: 1 });
    var attr = chemin[1];
    if (chemin.length === 2 && Object.prototype.hasOwnProperty.call(profil.user, attr)) return connu(profil.user[attr]);
    if (chemin.length === 2 && attr === 'Email' && !profil.anonyme) return courrielConnecte();
    if (attr === 'LinkKey') return inconnu({ personne: 1 });
    return inconnu(profil.anonyme ? { inconnu: 1 } : { personne: 1 });
  }

  function egal(a, b) {
    if (a.c && b.c) return connu(JSON.stringify(normal(a.v)) === JSON.stringify(normal(b.v)));
    var s = a.courriel ? b : b.courriel ? a : null;
    if (s && s.c) {
      if (s.v === null || (typeof s.v === 'string' && s.v.toLowerCase() === EMAIL_ANONYME) || s.v === '') return connu(false);
      return inconnu({ personne: 1 });
    }
    return inconnu(fusion(a, b));
  }
  function normal(v) { return typeof v === 'string' ? v : v; }

  function dans(a, b) {
    if (a.c && b.c) {
      if (typeof b.v === 'string') return connu(typeof a.v === 'string' && b.v.indexOf(a.v) >= 0);
      if (Array.isArray(b.v)) return connu(b.v.some(function (x) { return JSON.stringify(x) === JSON.stringify(a.v); }));
      return inconnu({ inconnu: 1 });
    }
    if (a.courriel && b.c && Array.isArray(b.v)) {
      var autres = b.v.filter(function (x) { return typeof x === 'string' && x && x.toLowerCase() !== EMAIL_ANONYME; });
      return autres.length ? inconnu({ personne: 1 }) : connu(false);
    }
    return inconnu(fusion(a, b));
  }

  function evaluer(n, profil) {
    switch (n.t) {
      case 'lit': return connu(n.v);
      case 'nom': return nom(n.chemin, profil);
      case 'liste': {
        var vals = n.items.map(function (x) { return evaluer(x, profil); });
        return vals.every(function (v) { return v.c; }) ? connu(vals.map(function (v) { return v.v; })) : inconnu(fusion.apply(null, vals));
      }
      case 'methode': {
        var c = evaluer(n.cible, profil);
        if (c.courriel) return c;
        if (c.c && typeof c.v === 'string' && METHODES_TEXTE[n.nom]) return connu(METHODES_TEXTE[n.nom](c.v));
        return inconnu(c.c ? { inconnu: 1 } : fusion(c));
      }
      case 'fonction': {
        var f = evaluer(n.cible, profil);
        return inconnu(f.c || f.courriel ? { inconnu: 1 } : fusion(f));
      }
      case 'non': {
        var x = verite(evaluer(n.x, profil));
        return x === null ? inconnu(fusion(evaluer(n.x, profil))) : connu(!x);
      }
      case 'et': case 'ou': {
        var cherche = n.t === 'ou', doute = [];
        for (var i = 0; i < n.xs.length; i++) {
          var v = evaluer(n.xs[i], profil), b = verite(v);
          if (b === cherche) return connu(cherche);
          if (b === null) doute.push(v);
        }
        return doute.length ? inconnu(fusion.apply(null, doute)) : connu(!cherche);
      }
      case 'cmp': {
        var a = evaluer(n.a, profil), bb = evaluer(n.b, profil), r;
        switch (n.op) {
          case '==': return egal(a, bb);
          case '!=': r = egal(a, bb); return r.c ? connu(!r.v) : r;
          case 'in': return dans(a, bb);
          case 'not in': r = dans(a, bb); return r.c ? connu(!r.v) : r;
          case 'is': if (a.courriel || bb.courriel) return connu(false); return a.c && bb.c ? connu(a.v === bb.v) : inconnu(fusion(a, bb));
          case 'is not': if (a.courriel || bb.courriel) return connu(true); return a.c && bb.c ? connu(a.v !== bb.v) : inconnu(fusion(a, bb));
          default:
            if (a.c && bb.c && a.v !== null && bb.v !== null && typeof a.v === typeof bb.v) {
              return connu(n.op === '<' ? a.v < bb.v : n.op === '>' ? a.v > bb.v : n.op === '<=' ? a.v <= bb.v : a.v >= bb.v);
            }
            return inconnu(fusion(a, bb));
        }
      }
      default: return inconnu({ inconnu: 1 });
    }
  }

  // ---------------------------------------------------------------------------
  // Règles du document
  // ---------------------------------------------------------------------------

  // « +R-U », « all », « none » -> { C: '+', R: '+', U: '-', … }
  function permissions(texte) {
    texte = String(texte || '').trim();
    if (texte === 'all') texte = '+CRUDS';
    if (texte === 'none') texte = '-CRUDS';
    var res = {}, signe = null;
    for (var i = 0; i < texte.length; i++) {
      var ch = texte[i];
      if (ch === '+' || ch === '-') signe = ch;
      else if (signe && 'CRUDS'.indexOf(ch) >= 0) res[ch] = signe;
    }
    return res;
  }

  function listeIds(colIds) { return String(colIds || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); }

  function preparer(ressources, regles) {
    var parId = {}, jeu = { ressources: [], attributs: [], speciales: {}, nbRegles: 0, nbIncomprises: 0 };
    (ressources || []).forEach(function (r) { parId[r.id] = { id: r.id, tableId: r.tableId || '', colIds: r.colIds || '', regles: [] }; });
    (regles || []).forEach(function (r) {
      if (r.userAttributes) {
        try { var a = JSON.parse(r.userAttributes); if (a && a.name) jeu.attributs.push(a.name); } catch (e) { /* attribut illisible */ }
        return;
      }
      var res = parId[r.resource];
      if (!res || !r.permissionsText) return; // règle historique sans texte : ignorée par Grist aussi
      var arbre = analyser(r.aclFormula);
      var regle = { id: r.id, formule: r.aclFormula || '', texte: r.permissionsText, perms: permissions(r.permissionsText),
        pos: typeof r.rulePos === 'number' ? r.rulePos : 0, memo: r.memo || '', arbre: arbre, comprise: arbre.t !== '?' };
      res.regles.push(regle);
      jeu.nbRegles++;
      if (!regle.comprise) jeu.nbIncomprises++;
    });
    Object.keys(parId).forEach(function (k) {
      var res = parId[k];
      res.regles.sort(function (a, b) { return a.pos - b.pos; });
      if (res.tableId === '*SPECIAL') { jeu.speciales[res.colIds] = res; return; }
      if (!res.tableId) return; // ressource vide historique
      jeu.ressources.push(res);
    });
    jeu.ressources.sort(function (a, b) { return a.id - b.id; });
    return jeu;
  }

  function reglesPour(jeu, tableId, colId, sansColonnes) {
    var col = [], tab = [], defaut = [];
    jeu.ressources.forEach(function (r) {
      if (r.tableId === '*' && r.colIds === '*') defaut = defaut.concat(r.regles);
      else if (r.tableId === tableId && r.colIds === '*') tab = tab.concat(r.regles);
      else if (!sansColonnes && r.tableId === tableId && listeIds(r.colIds).indexOf(colId) >= 0) col = col.concat(r.regles);
    });
    return col.concat(tab, defaut);
  }

  // Suit les règles comme Grist : la première qui s'applique et fixe la permission décide ;
  // sans décision, le rôle donne la lecture. Une condition incertaine ouvre les deux possibilités.
  // Droit donné par le rôle quand aucune règle ne décide : tout le monde lit ; seuls les propriétaires
  // et les éditeurs écrivent.
  function parRole(profil, bit) {
    if (bit === 'R') return true;
    return profil.user.Access === 'owners' || profil.user.Access === 'editors';
  }
  function decider(liste, profil, bit) {
    var possibles = {}, raisons = {}, utiles = [];
    for (var i = 0; i < liste.length; i++) {
      var r = liste[i], s = r.perms[bit];
      if (!s) continue;
      var v = evaluer(r.arbre, profil), b = verite(v);
      if (b === false) continue;
      possibles[s] = 1;
      utiles.push({ regle: r, certaine: b === true, signe: s });
      if (b === true) return resultat(possibles, raisons, utiles, false);
      Object.keys(v.r || { inconnu: 1 }).forEach(function (k) { raisons[k] = 1; });
    }
    possibles[parRole(profil, bit) ? '+' : '-'] = 1;
    return resultat(possibles, raisons, utiles, true);
  }
  function resultat(possibles, raisons, utiles, parDefaut) {
    var etat = possibles['+'] && possibles['-'] ? 'partiel' : possibles['-'] ? 'non' : 'oui';
    return { etat: etat, raisons: etat === 'partiel' ? Object.keys(raisons) : [], regles: utiles, parDefaut: parDefaut };
  }

  function lecture(jeu, tableId, colId, profil, options) { return permission(jeu, tableId, colId, profil, 'R', options); }
  // Grist applique les règles de colonnes à la lecture et à la modification ; l'ajout et la suppression
  // de lignes ne dépendent que des règles de table.
  function permission(jeu, tableId, colId, profil, bit, options) {
    if (profil.sansAcces) return { etat: 'non', raisons: [], regles: [], sansAcces: true };
    // Une règle ne donne jamais plus que le rôle : un lecteur n'écrit pas, quelles que soient les règles.
    if (bit !== 'R' && !parRole(profil, bit)) return { etat: 'non', raisons: [], regles: [], parDefaut: true, parRole: true };
    var sansColonnes = (options && options.synthese) || bit === 'C' || bit === 'D';
    return decider(reglesPour(jeu, tableId, colId, sansColonnes), profil, bit);
  }

  // Modifier la structure (tables, colonnes, formules) : règles par défaut du document, bit S.
  // Grist l'accorde aux éditeurs tant qu'aucune règle ne le retire ; un éditeur qui l'a peut
  // contourner les règles d'accès qui le concernent.
  function structure(jeu, profil) {
    if (profil.sansAcces || !parRole(profil, 'S')) return { etat: 'non', raisons: [], regles: [], parDefaut: true };
    return decider(reglesPour(jeu, '\u0000defaut', '', true), profil, 'S');
  }

  // Copie complète (téléchargement du .grist, copie du document) : réservée à qui lit tout,
  // sauf règle spéciale « FullCopies » qui l'accorde.
  function copieComplete(jeu, profil, toutLu) {
    if (profil.sansAcces) return { etat: 'non' };
    var fc = jeu.speciales.FullCopies;
    if (fc && fc.regles.length) {
      var d = decider(fc.regles, profil, 'R');
      if (d.etat === 'oui' && !d.parDefaut) return { etat: 'oui', parRegle: true };
    }
    var dc = jeu.speciales.DocCopies;
    if (dc && dc.regles.length && decider(dc.regles, profil, 'R').etat === 'non') return { etat: 'non' };
    return { etat: toutLu };
  }

  function profils(rolePublic) {
    return [
      { id: 'proprietaire', libelle: 'Propriétaires', user: { Access: 'owners', IsLoggedIn: true } },
      { id: 'editeur', libelle: 'Éditeurs', user: { Access: 'editors', IsLoggedIn: true } },
      { id: 'lecteur', libelle: 'Lecteurs', user: { Access: 'viewers', IsLoggedIn: true } },
      { id: 'public', libelle: 'Public (sans compte)', anonyme: true, sansAcces: !rolePublic,
        user: { Access: rolePublic || null, Email: EMAIL_ANONYME, Name: 'Anonymous', IsLoggedIn: false } }
    ];
  }

  // Colonnes dont le nom évoque une donnée personnelle, financière ou interne (suggestion seulement).
  var MOTIFS_SENSIBLES = /(e[-_ ]?mail|courriel|telephone|^tel_|_tel$|^tel$|portable|mobile|adresse|naissance|^nir$|secu|iban|rib|salaire|remuneration|budget|montant|cout|engage|paye|depense|credit|commentaire|interne|confidentiel|sante|handicap|motif|note_)/;
  function semblesSensible(colId, libelle) {
    var t = (String(colId || '') + ' ' + String(libelle || '')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return t.split(/\s+/).some(function (m) { return MOTIFS_SENSIBLES.test(m); });
  }

  global.AnalyseAcces = {
    EMAIL_ANONYME: EMAIL_ANONYME,
    analyser: analyser, evaluer: evaluer, verite: verite, permissions: permissions,
    preparer: preparer, lecture: lecture, permission: permission, structure: structure, copieComplete: copieComplete, profils: profils, semblesSensible: semblesSensible
  };
})(typeof window !== 'undefined' ? window : globalThis);
