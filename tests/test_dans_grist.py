"""Tests de grist-acces : démonstration hors Grist, puis « dans Grist » avec une API simulée (tests/grist-mock.js).
Lancer un serveur à la racine du dépôt (python3 -m http.server PORT), puis : PORT=… python3 tests/test_dans_grist.py"""
import os, sys, json
from playwright.sync_api import sync_playwright
PORT = os.environ.get('PORT', '8795')
ok = ko = 0
def verifier(nom, cond):
    global ok, ko
    print(('OK   ' if cond else 'ÉCHEC ') + nom); ok += bool(cond); ko += (not cond)

def col(**k): return k
def meta_tables(regles, ressources, sections=None, vues=None):
    """Tables de métadonnées ajoutées au document simulé (lues par fetchTable comme les autres)."""
    t = {
        '_grist_ACLResources': {'colonnes': {'tableId': {}, 'colIds': {}}, 'lignes': ressources},
        '_grist_ACLRules': {'colonnes': {'resource': {}, 'aclFormula': {}, 'permissionsText': {}, 'rulePos': {}, 'memo': {}, 'userAttributes': {}}, 'lignes': regles},
        '_grist_Views': {'colonnes': {'name': {}}, 'lignes': vues or [{'id': 1, 'name': 'Accès'}]},
        '_grist_Views_section': {'colonnes': {'parentId': {}, 'tableRef': {}, 'parentKey': {}, 'title': {}, 'options': {}, 'shareOptions': {}}, 'lignes': sections or []},
    }
    return t

DOC = {
    'Agents': {'colonnes': {'Nom': {'type': 'Text'}, 'Courriel': {'type': 'Text'}, 'Service': {'type': 'Text'}}, 'lignes': [{'id': 1, 'Nom': 'A', 'Courriel': 'a@exemple.fr', 'Service': 'S1'}]},
    'Budget': {'colonnes': {'Ligne': {'type': 'Text'}, 'Montant': {'type': 'Numeric'}}, 'lignes': [{'id': 1, 'Ligne': 'L1', 'Montant': 10}]},
}
REGLES = [{'id': 1, 'resource': 2, 'aclFormula': 'user.Access != OWNER', 'permissionsText': '-R', 'rulePos': 1, 'memo': 'Budget réservé', 'userAttributes': ''}]
RESSOURCES = [{'id': 1, 'tableId': '*', 'colIds': '*'}, {'id': 2, 'tableId': 'Budget', 'colIds': '*'}]
ACCES_PUBLIC = {'maxInheritedRole': 'owners', 'users': [
    {'id': 1, 'email': 'proprietaire@exemple.fr', 'name': 'P', 'access': 'owners', 'parentAccess': None},
    {'id': 2, 'email': 'lecteur@exemple.fr', 'name': 'L', 'access': 'viewers', 'parentAccess': None},
    {'id': 3, 'email': 'membre@exemple.fr', 'name': 'M', 'access': None, 'parentAccess': 'editors'},
    {'id': 4, 'email': 'everyone@getgrist.com', 'name': 'Public', 'access': 'viewers', 'parentAccess': None}]}

def ouvrir(b, mock, acces, erreurs):
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    mockjs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'grist-mock.js')).read()
    pg.route('https://docs.getgrist.com/grist-plugin-api.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=mockjs))
    if acces is None:
        pg.route('https://grist.test/**', lambda r: r.abort())
    elif callable(acces):
        pg.route('https://grist.test/**', acces)
    else:
        pg.route('https://grist.test/api/docs/doc-test/access**', lambda r: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(acces)))
    pg.goto(f'http://localhost:{PORT}/tests/hote.html')
    pg.evaluate('m => { window.MOCK = m; charger(); }', mock)
    return pg, pg.frame_locator('#w')

def mock(tables, options=None):
    t = dict(DOC); t.update(tables)
    return {'tables': json.loads(json.dumps(t)), 'table': 'Agents', 'options': options or {}, 'utilisateur': {'email': 'p@exemple.fr', 'nom': 'P'}}

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    erreurs = []

    # --- Démonstration hors Grist
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.route('https://docs.getgrist.com/**', lambda r: r.fulfill(status=200, body='', content_type='application/javascript'))
    pg.goto(f'http://localhost:{PORT}/')
    pg.locator('.ga-alertes').wait_for()
    titres = pg.locator('.ga-alertes .fr-alert__title').all_inner_texts()
    verifier('démo : alerte colonne sensible publique', 'Colonnes sensibles lisibles par le public' in titres)
    verifier('démo : alerte formulaire publié', any('Formulaire publié' in t for t in titres))
    verifier('démo : 4 tables, 4 profils', pg.locator('details.ga-table').count() == 4 and pg.locator('details.ga-table').first.locator('thead th').count() == 6)
    pg.select_option('#ga-vue', 'sensibles')
    verifier('démo : filtre colonnes sensibles', pg.locator('.ga-grille tbody tr').count() == 6)
    pg.select_option('#ga-vue', 'tout')
    # Marquer Projets.Nom : nouvelle colonne sensible publique (en partie)
    pg.locator('label[for="ga-s-1-Nom"]').click()
    verifier('démo : marque prise en compte', 'Projets.Nom' in pg.locator('.ga-alertes').inner_text())
    # Démarquer Budget_demande et Nom : plus d'alerte publique
    pg.locator('label[for="ga-s-1-Nom"]').click(); pg.locator('label[for="ga-s-1-Budget_demande"]').click()
    titres = pg.locator('.ga-alertes .fr-alert__title').all_inner_texts()
    verifier('démo : plus d\'alerte publique après démarquage', 'Colonnes sensibles lisibles par le public' not in titres)
    # Réglages : document réservé
    pg.locator('.cl-onglets button', has_text='Réglages').click()
    pg.locator('label[for=rg-partage-prive]').click(); pg.get_by_role('button', name='Enregistrer').click()
    pg.locator('.cl-onglets button', has_text='Aperçu').click()
    verifier('démo : partage réservé, public ne lit rien', 'Réservé aux personnes invitées' in pg.locator('.lab-chiffres').inner_text() and pg.locator('.ga-grille tbody tr td:last-child .ga-etat--success').count() == 0)
    pg.close()

    # --- Démonstration : gérer les accès
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    pg.on('pageerror', lambda e: erreurs.append(str(e)))
    pg.route('https://docs.getgrist.com/**', lambda r: r.fulfill(status=200, body='', content_type='application/javascript'))
    pg.goto(f'http://localhost:{PORT}/?demo#/gerer'); pg.locator('.gg').wait_for()
    def alertes():
        pg.locator('[data-ecran=analyse]').click(); t = pg.locator('.ga-alertes').inner_text(); pg.locator('[data-ecran=gerer]').click(); return t
    verifier('gérer : écran à part, titre et adresse', pg.locator('h1').inner_text() == 'Gérer les accès' and pg.locator('.ga-alertes').count() == 0)
    verifier('gérer : nombre d\'alertes rappelé, avec un lien', 'voir les alertes' in pg.locator('.ga-intro').inner_text())
    titres = pg.locator('.gg-suggestion__titre').all_inner_texts()
    verifier('gérer : quatre suggestions, dont la structure', len(titres) == 4 and titres[0].startswith('Empêcher les éditeurs') and titres[1].startswith('Fermer au public'))
    verifier('gérer : alerte de contournement par les éditeurs', 'Les éditeurs peuvent contourner les règles' in alertes())
    pg.locator('[data-gg=suggestion]').first.click()
    verifier('gérer : aperçu structure', 'ne pourront plus modifier la structure' in pg.locator('.gg-apercu').inner_text())
    pg.locator('[data-gg=confirmer]').click(); pg.locator('.ga-message').wait_for()
    verifier('gérer : structure verrouillée, alerte levée', "confirme l'effet prévu" in pg.locator('.ga-message').inner_text() and 'contourner' not in alertes())
    pg.locator('[data-gg=suggestion]').first.click()
    verifier('gérer : aperçu avant écriture', 'Public (sans compte) ne lira plus Projets.Budget_demande' in pg.locator('.gg-apercu').inner_text())
    pg.locator('[data-gg=confirmer]').click()
    pg.locator('.ga-message').wait_for()
    verifier('gérer : écriture vérifiée après coup', "confirme l'effet prévu" in pg.locator('.ga-message').inner_text())
    verifier('gérer : alerte publique levée', 'Colonnes sensibles lisibles par le public' not in alertes())
    verifier('gérer : règles listées comme posées par le widget', pg.locator('.gg-regles li').count() == 2)
    pg.locator('[data-gg=retirer]').nth(1).click()
    verifier('gérer : aperçu du retrait', 'lira en partie' in pg.locator('.gg-apercu').inner_text())
    pg.locator('[data-gg=confirmer]').click(); pg.wait_for_timeout(200)
    verifier('gérer : retrait fait', pg.locator('.gg-regles li').count() == 1 and 'Colonnes sensibles lisibles par le public' in alertes())
    # Formulaire : colonnes -> ajout et suppression grisés
    pg.select_option('#gg-table', 'Contacts'); pg.locator('label[for=gg-portee-colonnes]').click()
    verifier('gérer : ajout et suppression grisés sur des colonnes', pg.locator('#gg-bit-C').is_disabled() and pg.locator('#gg-bit-D').is_disabled() and not pg.locator('#gg-bit-U').is_disabled())
    pg.locator('[data-gg=voir-regle]').click()
    verifier('gérer : aucune colonne choisie', 'au moins une colonne' in pg.locator('.gg-apercu').inner_text())
    pg.locator('label[for=gg-portee-table]').click(); pg.locator('label[for=gg-cible-editeurs]').click()
    pg.locator('label[for=gg-bit-R]').click(); pg.locator('label[for=gg-bit-D]').click(); pg.locator('[data-gg=voir-regle]').click()
    verifier('gérer : éditeurs privés de suppression', 'Éditeurs ne pourront plus supprimer de lignes de Contacts' in pg.locator('.gg-apercu').inner_text())
    # Totaux
    pg.locator('[data-gg=suggestion]', has_text='Préparer').last.click()
    verifier('gérer : aperçu des totaux', 'Totaux_Projets' in pg.locator('.gg-apercu').inner_text())
    pg.locator('[data-gg=confirmer]').click(); pg.wait_for_timeout(200)
    pg.locator('[data-ecran=analyse]').click()
    verifier('gérer : table de totaux créée et lisible', any('Totaux_Projets' in t for t in pg.locator('.ga-table__nom').all_inner_texts()))
    pg.close()

    # --- Dans Grist : document public, règle sur Budget
    m = mock(meta_tables(REGLES, RESSOURCES, sections=[
        {'id': 1, 'parentId': 1, 'tableRef': 1, 'parentKey': 'custom', 'title': 'Tableau', 'options': json.dumps({'customView': json.dumps({'url': 'https://w.exemple.fr/x/', 'access': 'read table'})}), 'shareOptions': ''},
        {'id': 2, 'parentId': 1, 'tableRef': 2, 'parentKey': 'form', 'title': 'Saisie', 'options': '{}', 'shareOptions': json.dumps({'publish': True, 'form': True})}]),
        {'sensibles': {'Agents': ['Courriel'], 'Budget': ['Montant']}})
    pg, f = ouvrir(b, m, ACCES_PUBLIC, erreurs)
    f.locator('.ga-alertes').wait_for()
    tuiles = f.locator('.lab-chiffres').inner_text()
    verifier('grist : partage public lu', 'Public en lecture' in tuiles)
    verifier('grist : rôles comptés, rôle hérité compris', '1 propriétaire, 1 éditeur, 1 lecteur' in tuiles)
    page = f.locator('body').inner_text()
    verifier('grist : aucune adresse affichée', '@exemple.fr' not in page and 'everyone@' not in page)
    titres = f.locator('.ga-alertes .fr-alert__title').all_inner_texts()
    alertes = f.locator('.ga-alertes').inner_text()
    verifier('grist : Agents.Courriel public signalé, Budget.Montant non', 'Agents.Courriel' in alertes and 'Budget.Montant' not in alertes.split('lecteurs')[0])
    verifier('grist : formulaire publié signalé', any('Formulaire publié sur la table Budget' in t for t in titres))
    verifier('grist : widget listé', 'w.exemple.fr' in f.locator('body').inner_text())
    lignes = f.locator('#ga-t2 tbody tr')
    verifier('grist : Budget lisible par les seuls propriétaires', lignes.first.locator('td').nth(1).locator('.ga-etat--success').count() == 1 and lignes.first.locator('td').nth(3).locator('.ga-etat--neutre').count() == 1 and lignes.first.locator('td').nth(4).locator('.ga-etat--neutre').count() == 1)
    # Marque enregistrée dans les options de la vue
    f.locator('label[for="ga-s-1-Nom"]').click()
    pg.wait_for_function("window.MOCK.options && window.MOCK.options.sensibles.Agents.length === 2")
    verifier('grist : marque enregistrée', pg.evaluate('window.MOCK.options.sensibles.Agents') == ['Courriel', 'Nom'])
    verifier('grist : accès complet demandé', pg.evaluate('window.MOCK.ready.requiredAccess') == 'full')
    # Écrire une règle : fermer Agents.Courriel au public, puis vérifier après rechargement
    f.locator('[data-ecran=gerer]').click()
    f.locator('.gg-suggestion', has_text='Fermer au public').locator('[data-gg=suggestion]').click()
    f.locator('[data-gg=confirmer]').click()
    f.locator('.ga-message').wait_for()
    acl = pg.evaluate('window.MOCK.tables._grist_ACLRules.lignes')
    neuve = [r for r in acl if r.get('memo', '').startswith('grist-acces')]
    res = pg.evaluate('window.MOCK.tables._grist_ACLResources.lignes')
    cols = sorted(r['colIds'] for r in res if any(n['resource'] == r['id'] for n in neuve))
    verifier('grist : une règle par colonne, avec sa ressource', len(neuve) == 2 and all(n['aclFormula'] == 'not user.IsLoggedIn' and n['permissionsText'] == '-R' for n in neuve) and cols == ['Courriel', 'Nom'])
    verifier('grist : effet confirmé après rechargement', "confirme l'effet prévu" in f.locator('.ga-message').inner_text())
    verifier('grist : règles manuelles intactes', any(r.get('memo') == 'Budget réservé' for r in acl))
    pg.close()

    # --- Partage illisible : hypothèse publique, réglage manuel
    pg, f = ouvrir(b, mock(meta_tables(REGLES, RESSOURCES)), None, erreurs)
    f.locator('.ga-alertes').wait_for()
    verifier('grist : partage inconnu signalé', 'Partage du document inconnu' in f.locator('.ga-alertes').inner_text())
    verifier('grist : colonne Public en hypothèse', 'hypothèse' in f.locator('#ga-contenu').inner_text())
    pg.close()

    # --- Liste des accès refusée au jeton : le widget interroge le document comme un visiteur
    def serveur(budget_ouvert):
        def h(r):
            u = r.request.url; cors = {'Access-Control-Allow-Origin': '*'}
            if '/access' in u: return r.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps({'maxInheritedRole': 'owners', 'users': []}))
            if u.endswith('/api/docs/doc-test'): return r.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps({'id': 'doc-test', 'access': 'viewers'}))
            if '/tables/Agents/records' in u: return r.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps({'records': [{'id': 1, 'fields': {'Nom': 'A', 'Courriel': 'a@exemple.fr', 'Service': 'S1'}}]}))
            if '/tables/Budget/records' in u:
                if budget_ouvert: return r.fulfill(status=200, content_type='application/json', headers=cors, body=json.dumps({'records': [{'id': 1, 'fields': {'Ligne': 'L1', 'Montant': 10}}]}))
                return r.fulfill(status=403, headers=cors, body='{"error":"Blocked by table read access rules"}')
            return r.fulfill(status=404, headers=cors, body='{}')
        return h
    pg, f = ouvrir(b, mock(meta_tables(REGLES, RESSOURCES), {'sensibles': {'Agents': ['Courriel'], 'Budget': ['Montant']}}), serveur(False), erreurs)
    f.locator('.ga-alertes').wait_for()
    verifier('sonde : document public constaté comme visiteur', 'constaté comme visiteur' in f.locator('.lab-chiffres').inner_text())
    al = f.locator('.ga-alertes').inner_text()
    verifier('sonde : contrôle direct sans écart', 'Contrôle direct sans écart' in al and 'plus que prévu' not in al)
    verifier('sonde : colonne reçue signalée', f.locator('#ga-t1 .ga-recu').count() == 3 and 'refusée au public' in f.locator('details.ga-table').nth(1).locator('summary').inner_text())
    pg.close()
    pg, f = ouvrir(b, mock(meta_tables(REGLES, RESSOURCES), {'sensibles': {'Budget': ['Montant']}}), serveur(True), erreurs)
    f.locator('.ga-alertes').wait_for()
    al = f.locator('.ga-alertes').inner_text()
    verifier('sonde : écart détecté (règle sans effet)', 'plus que prévu' in al and 'Budget' in al and 'Budget.Montant' in al)
    pg.close()

    # --- Personne non propriétaire : règles invisibles
    pg, f = ouvrir(b, mock(meta_tables([], [])), ACCES_PUBLIC, erreurs)
    f.locator('.ga-alertes').wait_for()
    verifier('grist : non propriétaire averti', 'réservée aux propriétaires' in f.locator('.ga-alertes').inner_text() and f.locator('details.ga-table').count() == 0)
    pg.close()

    # --- Document public sans aucune règle
    pg, f = ouvrir(b, mock(meta_tables([], [{'id': 1, 'tableId': '', 'colIds': ''}])), ACCES_PUBLIC, erreurs)
    f.locator('.ga-alertes').wait_for()
    verifier('grist : public sans règle = alerte téléchargement', 'Document public sans règle' in f.locator('.ga-alertes').inner_text())
    pg.close()

    # --- Tables de grist-budget reconnues : sans règle, alerte ; avec les règles de grist-budget, aucune alerte propre
    BUDGET = {
        'Budgets': {'colonnes': {c: {'type': 'Text'} for c in ['Intitule', 'Exercice', 'Montant_alloue', 'Communication', 'Notes', 'Acces', 'Config_budget']}, 'lignes': [{'id': 1, 'Intitule': 'B1'}]},
        'Budget_lignes': {'colonnes': {c: {'type': 'Text'} for c in ['Budget', 'Libelle', 'Montant_prevu', 'Acces']}, 'lignes': [{'id': 1, 'Libelle': 'L1'}]}}
    t = meta_tables([], [{'id': 1, 'tableId': '', 'colIds': ''}]); t.update(BUDGET)
    pg, f = ouvrir(b, mock(t), ACCES_PUBLIC, erreurs)
    f.locator('.ga-alertes').wait_for()
    al = f.locator('.ga-alertes').inner_text()
    verifier('budget : tables reconnues sans règle signalées', 'Détail des budgets (grist-budget) sans règle' in al and 'Budgets (grist-budget) sans règle' in al)
    verifier('budget : badge « reconnue »', f.locator('details.ga-table', has_text='Budget_lignes').locator('.fr-badge', has_text='grist-budget').count() == 1)
    verifier('budget : montants non proposés « à examiner »', f.locator('details.ga-table', has_text='Budget_lignes').locator('.ga-suggestion').count() == 0)
    pg.close()
    regles_b = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'regles-budget.json')))
    res, reg = [{'id': 1, 'tableId': '', 'colIds': ''}], []
    for i, r in enumerate(regles_b):
        rid = next((x['id'] for x in res if x['tableId'] == r['table'] and x['colIds'] == r['cols']), None)
        if rid is None: rid = len(res) + 1; res.append({'id': rid, 'tableId': r['table'], 'colIds': r['cols']})
        reg.append({'id': i + 1, 'resource': rid, 'aclFormula': r['formule'], 'permissionsText': r['droits'], 'rulePos': i + 1, 'memo': '', 'userAttributes': ''})
    t = meta_tables(reg, res); t.update(BUDGET)
    pg, f = ouvrir(b, mock(t), ACCES_PUBLIC, erreurs)
    f.locator('.ga-alertes').wait_for()
    al = f.locator('.ga-alertes').inner_text()
    verifier('budget : règles de grist-budget installées, aucune alerte budget', 'grist-budget' not in al and 'réservées lisibles' not in al)
    pg.close()

    verifier('aucune erreur JavaScript', not erreurs)
    if erreurs: print(erreurs)
    b.close()
print(f'{ok} réussis, {ko} échoués'); sys.exit(1 if ko else 0)
