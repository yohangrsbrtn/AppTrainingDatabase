// ── Diète page ────────────────────────────────────────────────────────

let _dSubPage = 'list'; // 'list' | 'detail' | 'menus' | 'journal'
let _dDietes  = [];
let _dBrouillonEnAttente = false; // true : aucune diète publiée, mais au moins une existe encore en brouillon côté coach
let _dDetail  = null;
let _dNom     = '';

// ── Mes menus (aliments base coach + communauté, combinés en recettes perso) ──
let _dMenus      = null; // null = jamais chargé
let _dMenuVue    = 'liste'; // 'liste' | 'creation'
let _dMenuDraft  = null; // { nom, aliments: [] } en cours de construction

// ── Mon journal (jours perso, jusqu'à 7 repas, chacun = repas coach ou menu) ──
// Chaque jour peut avoir une "diète cible" (Type='cible' dans JournalDiete) : les repas du
// jour sont alors affichés en emplacements fixes "Repas 1"…"Repas N" (N = nb de repas de la
// diète cible), chacun avec la cible de macros du repas correspondant — pour faire des
// équivalences. Sans cible, 7 emplacements génériques sans cible affichée.
let _dJournal             = null; // null = jamais chargé, sinon liste brute de slots (incl. la ligne 'cible')
let _dJournalDateOuverte  = '';   // date (dd/MM/yyyy) du jour ouvert, '' = liste des jours
let _dJournalCibleEtape   = null; // null | 'choix' — sélection de la diète cible du jour
let _dJournalSlotEnEdition= null; // 1-7 : numéro du "Repas N" en cours de remplissage
let _dJournalAjoutEtape   = null; // null | 'choix' | 'coach-dietes' | 'coach-repas' | 'menu' | 'compose'
let _dJournalDerniereErreur = null; // message d'erreur persistant (survit au toast) affiché dans le picker diagnostiqué
let _dJournalDieteChoisie = null; // { ligne, col, nom, repas } — diète en cours de parcours (choix d'un repas coach)
let _dQuickEdit = false; // true : modification rapide de la quantité d'un aliment depuis la carte du journal → enregistre directement à la validation de la quantité
let _dJournalAppendMode  = false; // true : le choix coach-dietes/coach-repas/menu en cours doit AJOUTER ses aliments à _dMenuDraft (déjà ouvert en compose) au lieu d'écrire directement le slot — cf. "+ Ajouter un repas de ma diète"/"+ Ajouter un de mes menus" depuis l'écran Composer
let _dDieteDetailCache    = {};   // "ligne|col" -> détail chargerDieteParPosition (résolution cible + slots coach)

// ── Modale de recherche/ajout/création d'aliment (alimente _dMenuDraft) ──────
let _dBaseAliments          = null;
let _dAlimentsRecents       = null; // null=pas encore chargé, []=aucun
let _dAjoutEtape            = 'recherche'; // 'recherche' | 'quantite' | 'creation' | 'scan'
let _dAjoutSelection        = null;
let _dModifIndex            = null; // index dans _dMenuDraft.aliments en cours de modification (null = ajout d'un nouvel aliment)
let _dCreationNomPrerempli  = '';
let _dCreationPrefill       = null; // {kcal100,prot100,glu100,sucres100,fibres100,lip100,ags100} posé par un scan avec match Open Food Facts
let _dCreationOffInfo      = null; // {maj, marque, qte} de la fiche Open Food Facts scannée (affiché dans le formulaire)
let _dCreationCodeBarre     = null; // code-barres scanné en attente de rattachement au prochain aliment créé
let _dScanInstance          = null; // instance Html5Qrcode active (pour pouvoir l'arrêter proprement)
let _dScanStopPromise       = null; // promesse du stop() en cours (voir _arreterScan) — pour que le démarrage suivant attende la libération réelle de la caméra
let _dScanLibPromise        = null; // promesse de chargement du script CDN html5-qrcode (chargé une seule fois)
let _dScanTraitementEnCours = false; // verrou anti double-décodage pendant le traitement d'un scan (match local ou fetch OFF)
let _dScanTimerInterval     = null; // setInterval du compteur "Recherche en cours… Xs" (feedback pendant le scan)
let _dScanStartTs           = null;

// Garde-fou anti double-tap : un bouton "Créer"/"Ajouter"/"Enregistrer" tapé deux fois
// rapidement (avant la fin de l'appel réseau précédent) créait autant de lignes en
// double côté serveur (bug réel constaté sur la création d'aliment). Tous les boutons
// d'action de cette page passent par _guardAction(fn, this) au lieu d'appeler la fonction
// directement, pour n'exécuter qu'un seul appel à la fois — et pour griser visuellement
// le bouton tapé le temps de l'appel réseau (les gens re-tapent sinon, pensant que ça n'a
// pas marché). `this` dans un attribut onclick pointe l'élément cliqué, d'où l'appel
// _guardAction(fn, this) plutôt qu'un simple _guardAction(fn).
let _dActionEnCours = false;
let _dEditAliment = null; // { repasIdx, varIdx, alimIdx, ref: aliment }
async function _guardAction(fn, btn) {
  if (_dActionEnCours) return;
  _dActionEnCours = true;
  let htmlOriginal = null;
  if (btn) {
    htmlOriginal = btn.innerHTML;
    btn.style.opacity = '0.55';
    btn.style.pointerEvents = 'none';
    btn.innerHTML = '<span class="spin" style="width:15px;height:15px;border-width:2px;vertical-align:middle;"></span>';
  }
  try {
    await fn();
  } finally {
    _dActionEnCours = false;
    // Si l'action a réussi, setPage() a déjà remplacé tout le DOM (ce bouton n'existe
    // plus) — ne restaurer que si l'élément est toujours présent (cas d'erreur/annulation).
    if (btn && htmlOriginal !== null && document.body.contains(btn)) {
      btn.innerHTML = htmlOriginal;
      btn.style.opacity = '';
      btn.style.pointerEvents = '';
    }
  }
}

async function loadDiete() { return loadDieteSupabase(); }

async function loadDieteSupabase() {
  setPage('diete-loading');
  try {
    const cdRes = await fetch(
      `${SUPABASE_URL}/rest/v1/client_dietes?client_id=eq.${encodeURIComponent(S.client)}&actif=eq.true&brouillon=eq.false&order=created_at.asc&select=id,nom`,
      { headers: supaHeaders() }
    );
    const clientDietes = cdRes.ok ? await cdRes.json() : [];
    _dDietes = clientDietes.map(d => ({ id: d.id, nom: d.nom, _supabase: true }));
    _dBrouillonEnAttente = false;
    if (!_dDietes.length) {
      try {
        const brRes = await fetch(
          `${SUPABASE_URL}/rest/v1/client_dietes?client_id=eq.${encodeURIComponent(S.client)}&actif=eq.true&brouillon=eq.true&select=id&limit=1`,
          { headers: supaHeaders() }
        );
        _dBrouillonEnAttente = brRes.ok && (await brRes.json()).length > 0;
      } catch(e) {}
    }
    _dSubPage = 'list';
    setPage('diete');
  } catch(e) { setPage('home'); }
}

async function ouvrirDieteSupabase(templateNom, clientDieteId) {
  _dNom = templateNom;
  setPage('diete-loading');
  try {
    // Résout via client_dietes.diete_template_id (fiable, un par client) quand disponible.
    // Fallback par nom pour les diètes assignées avant l'ajout de cette colonne — peut
    // ramener le template d'un AUTRE client si le nom est partagé, voir project_architecture_dietes.
    let tmplId = null;
    if (clientDieteId) {
      const cdRes = await fetch(`${SUPABASE_URL}/rest/v1/client_dietes?id=eq.${clientDieteId}&select=diete_template_id`, { headers: supaHeaders() });
      const cd = cdRes.ok ? await cdRes.json() : [];
      if (cd.length && cd[0].diete_template_id) tmplId = cd[0].diete_template_id;
    }
    if (!tmplId) {
      const tmplRes = await fetch(
        `${SUPABASE_URL}/rest/v1/diete_templates?nom=eq.${encodeURIComponent(templateNom)}&order=id.desc&limit=1&select=id,nom`,
        { headers: supaHeaders() }
      );
      const templates = tmplRes.ok ? await tmplRes.json() : [];
      if (!templates.length) {
        _dDetail = { nom: templateNom, repas: [], _erreur: 'template_introuvable' };
        _dSubPage = 'detail'; setPage('diete'); return;
      }
      tmplId = templates[0].id;
    }
    // Commentaire coach sur la diète entière (diete_templates.description, resté interne
    // jusqu'ici — rendu visible ici pour la première fois, cf. demande coach 2026-08-09).
    let dieteCommentaire = '';
    try {
      const tplDescRes = await fetch(`${SUPABASE_URL}/rest/v1/diete_templates?id=eq.${tmplId}&select=description`, { headers: supaHeaders() });
      const tplDescArr = tplDescRes.ok ? await tplDescRes.json() : [];
      dieteCommentaire = (tplDescArr[0] && tplDescArr[0].description) || '';
    } catch(e) {}
    const repasRes = await fetch(
      `${SUPABASE_URL}/rest/v1/repas?template_id=eq.${tmplId}&order=ordre.asc,variante_index.asc` +
      `&select=id,nom,ordre,variante_index,commentaire,repas_aliments(quantite_g,nom,unite,kcal_par_100g,prot_par_100g,glu_par_100g,lip_par_100g,modifie)`,
      { headers: supaHeaders() }
    );
    const repasRaw = repasRes.ok ? await repasRes.json() : [];

    // Grouper par ordre ; variantes au même ordre = équivalences swipeables
    const grouped = {};
    repasRaw.forEach(r => {
      if (!grouped[r.ordre]) grouped[r.ordre] = [];
      grouped[r.ordre].push(r);
    });

    const toAliments = r => (r.repas_aliments || []).map(a => {
      const al = a.aliments_coach || {};
      const q  = a.quantite_g || 0;
      // Colonnes stockées "pour 100g" (2026-08-02) — converties ici en
      // équivalent "par gramme" pour que tout le reste du fichier (kcalPG,
      // calculs de totaux) continue de raisonner par gramme sans changement.
      // Les aliments en "unité/portion" (unite≠'g', ex: recette exportée) ne
      // sont eux jamais multipliés par 100 en base — pas de division ici.
      const diviseur = (a.unite || 'g') === 'g' ? 100 : 1;
      // Fallback sur colonnes directes pour aliments migrés (sans FK aliments_coach)
      const nom  = al.nom  || a.nom  || '?';
      const kcal = (al.kcal_par_100g ?? a.kcal_par_100g ?? 0) / diviseur;
      const prot = (al.prot_par_100g ?? a.prot_par_100g ?? 0) / diviseur;
      const glu  = (al.glu_par_100g  ?? a.glu_par_100g  ?? 0) / diviseur;
      const lip  = (al.lip_par_100g  ?? a.lip_par_100g  ?? 0) / diviseur;
      return { nom, qte: q, unite: a.unite || 'g',
        cals: Math.round(kcal*q),
        prot: Math.round(prot*q*10)/10,
        glu:  Math.round(glu*q*10)/10,
        lip:  Math.round(lip*q*10)/10,
        kcalPG: kcal, protPG: prot, gluPG: glu, lipPG: lip,
        modifie: !!a.modifie };
    });

    _dDetail = {
      nom: templateNom,
      commentaire: dieteCommentaire,
      repas: Object.keys(grouped).map(Number).sort((a,b)=>a-b).map(ordre => {
        const variants = grouped[ordre];
        const main = variants[0];
        return {
          nom: main.nom,
          commentaire: main.commentaire || '',
          aliments: toAliments(main),
          equivalences: variants.slice(1).map(v => ({ nom: v.nom, commentaire: v.commentaire || '', aliments: toAliments(v) }))
        };
      })
    };
    _dSubPage = 'detail';
    setPage('diete');
  } catch(e) { setPage('home'); }
}

async function switchDieteTab(tab) {
  _dSubPage = tab;
  if (tab === 'menus') _dMenuVue = 'liste';
  if (tab === 'journal') _dJournalAjoutEtape = null;
  const chargerMenus   = (tab === 'menus' || tab === 'journal') && _dMenus === null;
  const chargerJournal = tab === 'journal' && _dJournal === null;
  if (chargerMenus || chargerJournal) {
    setPage('diete-loading');
    // En parallèle (plus rapide) — et surtout, en cas d'échec réseau on laisse _dMenus/_dJournal
    // à null plutôt que de les remplacer par [] : un [] silencieux se rend exactement comme
    // "vraiment vide" (écran "Aucun jour enregistré"/"Aucun menu créé"), ce qui pouvait laisser
    // croire que rien n'avait été enregistré et pousser à recréer une entrée en double. null
    // déclenche à la place un écran "Erreur de chargement" avec un vrai bouton Réessayer.
    const taches = [];
    if (chargerMenus)   taches.push(_apiListerMenus().then(r => { _dMenus = r; }).catch(() => { _dMenus = null; }));
    if (chargerJournal) taches.push(_apiListerJournal().then(r => { _dJournal = r; }).catch(() => { _dJournal = null; }));
    await Promise.all(taches);
  }
  setPage('diete');
}

function _apiListerMenus()   { return sbListerMenus(); }
function _apiListerJournal() { return sbListerJournal(); }
function _apiSupprimerMenu(menuId) { return sbSupprimerMenu(menuId); }
function _apiCreerMenu(nom, aliments) { return sbCreerMenu(nom, aliments); }
function _apiModifierMenu(menuId, nom, aliments) { return sbModifierMenu(menuId, nom, aliments); }
function _apiAjouterSlotJournal(date, slot, type, ref, label) { return sbAjouterSlotJournal(date, slot, type, ref, label); }
function _apiSupprimerSlotJournal(ligne) { return sbSupprimerSlotJournal(ligne); }
function _apiChargerBaseAliments() { return sbChargerBaseAliments(); }
function _apiAjouterAlimentCommunaute(p) { return sbAjouterAlimentCommunaute(p); }
function _apiChargerAlimentsRecents() { return sbChargerAlimentsRecents(); }
function _apiEnregistrerAlimentRecent(nom, source) { return sbEnregistrerAlimentRecent(nom, source); }

function _sbDateToFr(iso)  { const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}`; }
function _sbDateToIso(fr)  { const [d,m,y] = fr.split('/'); return `${y}-${m}-${d}`; }

// Menu "temporaire" = repas composé à la volée depuis le journal, non enregistré par le client dans
// "Mes menus". Marqué par un préfixe invisible (U+200B) dans le nom (pas de colonne dédiée : pas de
// DDL possible depuis l'app) ; les anciens menus auto-créés ("Repas N du jj/mm/aaaa", "Repas N · …")
// sont reconnus par leur nom. Ils restent résolvables par le journal mais masqués de "Mes menus".
const _MENU_TEMP_MARK = '\u200B';
function _menuNomEstTemp(nom) {
  return !!nom && (nom.charAt(0) === _MENU_TEMP_MARK || /^Repas \d+ (du \d{2}\/\d{2}\/\d{4}|· )/.test(nom));
}
function _menusSauves() { return (_dMenus || []).filter(m => !m.temp); }

async function sbListerMenus() {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/client_menus?client_id=eq.${encodeURIComponent(S.client)}&order=created_at.asc` +
    `&select=id,nom,client_menu_aliments(nom,quantite_g,kcal,prot,glu,sucres,fibres,lip,ags,ordre)`,
    { headers: supaHeaders() }
  );
  if (!res.ok) throw new Error('fetch_menus');
  const rows = await res.json();
  return rows.map(m => ({
    menuId: String(m.id),
    nom: (m.nom || '').replace(/^\u200B/, ''),
    temp: _menuNomEstTemp(m.nom),
    aliments: (m.client_menu_aliments || []).slice().sort((a,b) => (a.ordre||0)-(b.ordre||0)).map(a => ({
      nom: a.nom, quantite: a.quantite_g, kcal: a.kcal, prot: a.prot, glu: a.glu,
      sucres: a.sucres, fibres: a.fibres, lip: a.lip, ags: a.ags
    }))
  }));
}

async function _sbSauverAlimentsMenu(menuId, aliments) {
  if (!aliments || !aliments.length) return;
  const rows = aliments.map((a, i) => ({
    menu_id: menuId, nom: a.nom, quantite_g: a.quantite, kcal: a.kcal, prot: a.prot, glu: a.glu,
    sucres: a.sucres != null ? a.sucres : null, fibres: a.fibres != null ? a.fibres : null,
    lip: a.lip, ags: a.ags != null ? a.ags : null, ordre: i
  }));
  await fetch(`${SUPABASE_URL}/rest/v1/client_menu_aliments`, { method: 'POST', headers: supaHeaders(), body: JSON.stringify(rows) });
}

async function sbCreerMenu(nom, aliments) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_menus`, {
    method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify({ client_id: S.client, nom })
  });
  if (!res.ok) return { ok: false };
  const [row] = await res.json();
  await _sbSauverAlimentsMenu(row.id, aliments);
  return { ok: true, menuId: String(row.id) };
}

async function sbModifierMenu(menuId, nom, aliments) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_menus?id=eq.${menuId}`, {
    method: 'PATCH', headers: supaHeaders(), body: JSON.stringify({ nom })
  });
  if (!res.ok) return { ok: false };
  await fetch(`${SUPABASE_URL}/rest/v1/client_menu_aliments?menu_id=eq.${menuId}`, { method: 'DELETE', headers: supaHeaders() });
  await _sbSauverAlimentsMenu(menuId, aliments);
  return { ok: true };
}

async function sbSupprimerMenu(menuId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_menus?id=eq.${menuId}`, { method: 'DELETE', headers: supaHeaders() });
  return { ok: res.ok };
}

async function sbListerJournal() {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/client_journal?client_id=eq.${encodeURIComponent(S.client)}&order=date.asc&select=id,date,slot,type,ref,label`,
    { headers: supaHeaders() }
  );
  if (!res.ok) throw new Error('fetch_journal');
  const rows = await res.json();
  return rows.map(r => ({ ligne: r.id, date: _sbDateToFr(r.date), slot: r.slot, type: r.type, ref: r.ref, label: r.label }));
}

async function sbDefinirDieteCibleJournal(dateFr, clientDieteId, nom) {
  const dateIso = _sbDateToIso(dateFr);
  await fetch(`${SUPABASE_URL}/rest/v1/client_journal?client_id=eq.${encodeURIComponent(S.client)}&date=eq.${dateIso}&type=eq.cible`, { method: 'DELETE', headers: supaHeaders() });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_journal`, {
    method: 'POST', headers: supaHeaders(),
    body: JSON.stringify({ client_id: S.client, date: dateIso, slot: null, type: 'cible', ref: 'sb|' + clientDieteId, label: nom })
  });
  return { ok: res.ok };
}

// Vérifie l'unicité (date, slot) côté client avant insertion (pas de contrainte UNIQUE
// exploitable simplement via PostgREST sans provoquer une erreur 409 à gérer) — même
// comportement observable que le GAS d'origine (erreur 'slot_deja_rempli').
async function sbAjouterSlotJournal(dateFr, slot, type, ref, label) {
  const dateIso = _sbDateToIso(dateFr);
  const existRes = await fetch(
    `${SUPABASE_URL}/rest/v1/client_journal?client_id=eq.${encodeURIComponent(S.client)}&date=eq.${dateIso}&slot=eq.${slot}&type=neq.cible&select=id`,
    { headers: supaHeaders() }
  );
  const existants = existRes.ok ? await existRes.json() : [];
  if (existants.length) return { ok: false, erreur: 'slot_deja_rempli' };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_journal`, {
    method: 'POST', headers: supaHeaders(),
    body: JSON.stringify({ client_id: S.client, date: dateIso, slot, type, ref, label })
  });
  return { ok: res.ok };
}

async function sbSupprimerSlotJournal(ligne) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_journal?id=eq.${ligne}`, { method: 'DELETE', headers: supaHeaders() });
  return { ok: res.ok };
}

// Résout une diète assignée au client (client_dietes) en {nom, repas:[{nom,aliments,equivalences}]} —
// même logique que ouvrirDieteSupabase(). Renvoie toutes les variantes (équivalences incluses) :
// utilisées pour choisir un repas à ajouter au journal (choisirDieteJournal). Pour la diète
// CIBLE du jour, seule la variante de base (equivalences[0], index 0) est utilisée par les
// appelants — une seule valeur de comparaison par repas a du sens pour une cible.
// Attention : lève une exception sur un échec réseau/HTTP plutôt que de renvoyer
// silencieusement { repas: [] } — le résultat est mis en cache indéfiniment par
// _resoudreDieteDetail (jamais invalidé pendant la session), donc masquer une panne
// réseau en "diète valide à 0 repas" la fige en cache pour tout le reste de la session
// (bug vécu : "aucun repas trouvé" / "seulement repas 1" alors que les données existent).
async function sbResoudreDieteDetail(clientDieteId) {
  const cdRes = await fetch(`${SUPABASE_URL}/rest/v1/client_dietes?id=eq.${clientDieteId}&select=nom,diete_template_id`, { headers: supaHeaders() });
  if (!cdRes.ok) throw new Error('client_dietes_' + cdRes.status);
  const cd = await cdRes.json();
  if (!cd.length) return { nom: '', repas: [] };
  const templateNom = cd[0].nom;
  // Résout via diete_template_id (fiable) quand présent. Fallback par nom uniquement pour
  // les diètes assignées avant l'ajout de cette colonne — peut ramener le template d'un
  // AUTRE client si le nom est partagé (voir mémoire project_architecture_dietes).
  let templateId = cd[0].diete_template_id || null;
  if (!templateId) {
    const tmplRes = await fetch(
      `${SUPABASE_URL}/rest/v1/diete_templates?nom=eq.${encodeURIComponent(templateNom)}&order=id.desc&limit=1&select=id`,
      { headers: supaHeaders() }
    );
    if (!tmplRes.ok) throw new Error('diete_templates_' + tmplRes.status);
    const templates = await tmplRes.json();
    if (!templates.length) return { nom: templateNom, repas: [] };
    templateId = templates[0].id;
  }
  // Pas de FK réelle entre repas_aliments et aliments_coach (macros migrées stockées
  // directement sur repas_aliments) — un embed imbriqué aliments_coach(...) échoue
  // systématiquement en 400 (PGRST200, relationship introuvable). On lit uniquement les
  // colonnes directes de repas_aliments, comme le fait déjà ouvrirDieteSupabase() plus haut.
  const repasRes = await fetch(
    `${SUPABASE_URL}/rest/v1/repas?template_id=eq.${templateId}&order=ordre.asc,variante_index.asc` +
    `&select=nom,ordre,variante_index,repas_aliments(quantite_g,nom,unite,kcal_par_100g,prot_par_100g,glu_par_100g,lip_par_100g)`,
    { headers: supaHeaders() }
  );
  if (!repasRes.ok) throw new Error('repas_' + repasRes.status);
  const repasRaw = await repasRes.json();
  const toAliments = r => (r.repas_aliments || []).map(a => {
    const q = a.quantite_g || 0;
    // Colonnes "pour 100g" — cf. toAliments() plus haut, même diviseur conditionnel.
    const diviseur = (a.unite || 'g') === 'g' ? 100 : 1;
    const kcal = (a.kcal_par_100g || 0) / diviseur;
    const prot = (a.prot_par_100g || 0) / diviseur;
    const glu  = (a.glu_par_100g  || 0) / diviseur;
    const lip  = (a.lip_par_100g  || 0) / diviseur;
    return { nom: a.nom || '?', unite: a.unite || 'g', qte: q, cals: kcal*q, prot: prot*q, glu: glu*q, lip: lip*q };
  });
  // Groupe par ordre : variantes au même ordre = équivalences (même logique que ouvrirDieteSupabase).
  const grouped = {};
  repasRaw.forEach(r => { (grouped[r.ordre] = grouped[r.ordre] || []).push(r); });
  const repas = Object.keys(grouped).map(Number).sort((a,b)=>a-b).map(ordre => {
    const variants = grouped[ordre];
    const main = variants[0];
    return { nom: main.nom, aliments: toAliments(main), equivalences: variants.slice(1).map(v => ({ nom: v.nom, aliments: toAliments(v) })) };
  });
  return { nom: templateNom, repas };
}

async function sbChargerBaseAliments() {
  const [coachRes, commRes, ciqualRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/aliments_coach?select=*&order=nom.asc`, { headers: supaHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/aliments_communaute?select=*&order=nom.asc`, { headers: supaHeaders() }),
    // ciqual_aliments (base ANSES officielle, macros + vitamines/minéraux) — table peut ne pas
    // encore exister selon l'avancement de l'import, échec silencieux dans ce cas (voir catch).
    fetch(`${SUPABASE_URL}/rest/v1/ciqual_aliments?select=id,nom,kcal_100g,prot_100g,glucides_100g,lipides_100g,sucres_100g,fibres_100g,ags_100g&order=nom.asc`, { headers: supaHeaders() }).catch(()=>null),
  ]);
  const coach = coachRes.ok ? await coachRes.json() : [];
  const comm  = commRes.ok  ? await commRes.json()  : [];
  const ciqual = (ciqualRes && ciqualRes.ok) ? await ciqualRes.json() : [];
  // Colonnes stockées "pour 100g" — reconverties ici en équivalent "par
  // gramme" (÷100), le reste du fichier (kcal/prot/glu/lip = valeur par
  // gramme à multiplier par la quantité) n'a pas besoin de changer. Aliments
  // en "unité/portion" (aliments_coach, recette exportée) jamais multipliés
  // par 100 en base — pas de division ici. aliments_communaute n'a pas de
  // notion d'unité (toujours au poids) — division inconditionnelle.
  return {
    // Base coach : pas de détail sucres/fibres/AGS (colonnes inexistantes) — cohérent avec
    // le comportement GAS d'origine (aDetail = a.sucres !== null dans la modale d'ajout).
    coach: coach.map(a => { const d = (a.unite||'g')==='g' ? 100 : 1; return { nom: a.nom, kcal: (a.kcal_par_100g||0)/d, prot: (a.prot_par_100g||0)/d, glu: (a.glu_par_100g||0)/d, lip: (a.lip_par_100g||0)/d, sucres: null, fibres: null, ags: null, codeBarre: null, source: 'coach', valide: true, portionG: a.portion_g || null, portionNom: a.portion_nom || '' }; }),
    communaute: comm.map(a => ({ nom: a.nom, kcal: (a.kcal_par_100g||0)/100, prot: (a.prot_par_100g||0)/100, glu: (a.glu_par_100g||0)/100, lip: (a.lip_par_100g||0)/100, sucres: a.sucres_par_100g!=null?a.sucres_par_100g/100:null, fibres: a.fibres_par_100g!=null?a.fibres_par_100g/100:null, ags: a.ags_par_100g!=null?a.ags_par_100g/100:null, codeBarre: a.code_barre, source: 'communaute', valide: a.valide, portionG: a.portion_g || null, portionNom: a.portion_nom || '' })),
    ciqual: ciqual.map(a => ({ nom: a.nom, kcal: (a.kcal_100g||0)/100, prot: (a.prot_100g||0)/100, glu: (a.glucides_100g||0)/100, lip: (a.lipides_100g||0)/100, sucres: a.sucres_100g!=null?a.sucres_100g/100:null, fibres: a.fibres_100g!=null?a.fibres_100g/100:null, ags: a.ags_100g!=null?a.ags_100g/100:null, codeBarre: null, source: 'ciqual', valide: true }))
  };
}

async function sbAjouterAlimentCommunaute(p) {
  // p.kcal/prot/glu/... arrivent déjà "pour 100g" depuis confirmerCreationAliment
  // (saisie utilisateur ou Open Food Facts, tous deux nativement pour 100g) —
  // stockage direct, plus de conversion ici.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/aliments_communaute`, {
    method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify({
      nom: p.nom, kcal_par_100g: p.kcal, prot_par_100g: p.prot, glu_par_100g: p.glu,
      sucres_par_100g: p.sucres || null, fibres_par_100g: p.fibres || null, lip_par_100g: p.lip,
      ags_par_100g: p.ags || null, code_barre: p.codeBarre || null, valide: false, created_by: S.client,
      ...(p.portionG > 0 ? { portion_g: p.portionG, portion_nom: p.portionNom || 'portion' } : {})
    })
  });
  if (!res.ok) return { ok: false };
  const [row] = await res.json();
  // Reconverti en "par gramme" pour usage interne immédiat (push dans
  // _dBaseAliments.communaute) — même logique que sbChargerBaseAliments.
  return { ok: true, aliment: { nom: row.nom, kcal: (row.kcal_par_100g||0)/100, prot: (row.prot_par_100g||0)/100, glu: (row.glu_par_100g||0)/100, lip: (row.lip_par_100g||0)/100, sucres: row.sucres_par_100g!=null?row.sucres_par_100g/100:null, fibres: row.fibres_par_100g!=null?row.fibres_par_100g/100:null, ags: row.ags_par_100g!=null?row.ags_par_100g/100:null, codeBarre: row.code_barre, source: 'communaute', valide: row.valide, portionG: row.portion_g || null, portionNom: row.portion_nom || '' } };
}

async function sbChargerAlimentsRecents() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_aliments_recents?client_id=eq.${encodeURIComponent(S.client)}&order=derniere_utilisation.desc&limit=8&select=aliment_nom,aliment_source`, { headers: supaHeaders() });
  return res.ok ? await res.json() : [];
}

// Upsert simple (client_id, nom, source) → juste réécrire derniere_utilisation à
// chaque usage, pas besoin de compteur : la récence seule suffit à alimenter la
// liste "récemment utilisés" du picker.
async function sbEnregistrerAlimentRecent(nom, source) {
  if (!nom || !source) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/client_aliments_recents?on_conflict=client_id,aliment_nom,aliment_source`, {
      method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal,resolution=merge-duplicates' }),
      body: JSON.stringify({ client_id: S.client, aliment_nom: nom, aliment_source: source, derniere_utilisation: new Date().toISOString() })
    });
  } catch(e) {}
}

// Identifie une diète (issue de _dDietes, GAS ou Supabase) pour la résolution/le cache des
// détails et pour l'encodage des ref des slots journal ('ligne|col[|idx]' en GAS,
// 'sb|clientDieteId[|idx]' en Supabase — le préfixe 'sb|' rend le format auto-descriptif,
// indépendant du mode courant au moment de la lecture).
function _refKeyForDiete(d) {
  return d._supabase ? { sb: true, id: d.id, cacheKey: 'sb|' + d.id } : { sb: false, ligne: d.ligne, col: d.col, cacheKey: d.ligne + '|' + d.col };
}

function _parseDieteRef(ref) {
  if (ref.startsWith('sb|')) {
    // 4e segment optionnel = index de variante (0=repas de base, N=equivalences[N-1]) —
    // absent sur les refs créées avant l'ajout du choix d'équivalence dans le journal (défaut 0).
    const [, id, idx, vi] = ref.split('|');
    return { sb: true, id, idx: idx !== undefined ? parseInt(idx) : undefined, vi: vi !== undefined ? parseInt(vi) : 0, cacheKey: 'sb|' + id };
  }
  const [ligne, col, idx] = ref.split('|');
  return { sb: false, ligne: parseInt(ligne), col: parseInt(col), idx: idx !== undefined ? parseInt(idx) : undefined, cacheKey: ligne + '|' + col };
}

// ── Render ────────────────────────────────────────────────────────────

// Style « aplats » (comptes de test) : classes vides pour les autres clients.
function _dSp()    { return typeof _spCl === 'function' ? _spCl() : ''; }
function _dSpFen() { return typeof _spFen === 'function' ? _spFen() : ''; }

function renderDietePage() {
  if (S.page === 'diete-loading') {
    return `<div id="app">${renderHeader('Ma Diète','',false)}<div class="page${_dSp()}">${renderSpinner()}</div>${renderNavBar('diete')}</div>`;
  }
  if (_dSubPage === 'detail' && _dDetail) return renderDieteDetail();
  if (_dSubPage === 'menus') return renderDieteMenus();
  if (_dSubPage === 'journal') return renderDieteJournal();
  return renderDieteList();
}


function renderDieteTabs(actif) {
  const tabs = [['list','Diètes'], ['menus','Mes menus'], ['journal','Mon journal']];
  return `<div class="sp-dt0${_dSp()}" style="padding:0 16px 8px;"><button class="sp-act" onclick="ouvrirEnvoiAlimentCoach()" style="width:100%;padding:9px;border-radius:10px;border:1px dashed #a78bfa88;background:transparent;color:#a78bfa;font-size:13px;font-weight:600;cursor:pointer;">${_emo('📷 ','photo')}Scanner un aliment pour mon coach</button></div>
  <div class="sp-dt${_dSp()}" style="display:flex;gap:6px;padding:0 16px 12px;">
    ${tabs.map(([key,label]) => `
      <button class="${actif===key?'on':''}" onclick="switchDieteTab('${key}')" style="flex:1;padding:9px 4px;border-radius:10px;border:1px solid ${actif===key?'#a78bfa':'var(--border)'};background:${actif===key?'#a78bfa22':'transparent'};color:${actif===key?'#a78bfa':'var(--muted)'};font-size:12px;font-weight:700;cursor:pointer;">${label}</button>`).join('')}
  </div>`;
}

function renderDieteList() {
  const body = (!_dDietes || _dDietes.length === 0)
    ? (_dBrouillonEnAttente
        ? `<div class="empty"><div class="empty-icon">${_tuile('🛠️', 'couverts', '#1fa65a', 60)}</div><div class="empty-text">Ton coach prépare ta diète, reviens bientôt !</div></div>`
        : `<div class="empty"><div class="empty-icon">${_tuile('🥗', 'couverts', '#1fa65a', 60)}</div><div class="empty-text">Aucune diète trouvée.</div></div>`)
    : _dDietes.map(d => {
      const nom = (d.nom||'').replace(/'/g,"\\'");
      return `<div class="diete-item" onclick="ouvrirDieteSupabase('${nom}',${d.id})">
        <div class="diete-bar"></div>
        <span style="padding-left:8px;font-size:15px;font-weight:700;">${esc(d.nom)}</span>
        <div class="diete-arrow">›</div>
      </div>`;
    }).join('');

  return `<div id="app">
    ${renderHeader('Ma Diète', '', false)}
    ${renderDieteTabs('list')}
    <div class="page${_dSp()}">${body}</div>
    ${renderNavBar('diete')}
  </div>`;
}

// Totaux par (repas, équivalence) — recalculés à chaque swipe pour mettre à
// jour les totaux du haut sans re-render complet. _dCurrentOpt[i] = index de
// l'équivalence actuellement affichée pour le repas i (0 = repas de base).
let _dOptionTotals = [];
let _dCurrentOpt   = [];
let _dOptionNoms   = []; // _dOptionNoms[i] = noms des options (repas de base + équivalences) du repas i

function _sommeAliments(aliments) {
  let cals = 0, prot = 0, glu = 0, lip = 0;
  (aliments || []).forEach(a => {
    cals += a.cals != null ? a.cals : (a.kcal || 0);
    prot += a.prot || 0;
    glu  += a.glu  || 0; lip  += a.lip  || 0;
  });
  return { cals, prot, glu, lip };
}

function dRepasSliderAller(idx, direction) {
  const slider = document.getElementById(`dSlider_${idx}`);
  if (!slider) return;
  const w = slider.clientWidth || 1;
  const nbOpts = (_dOptionTotals[idx] || []).length;
  const cur = Math.round(slider.scrollLeft / w);
  const next = Math.max(0, Math.min(nbOpts - 1, cur + direction));
  slider.scrollTo({ left: next * w, behavior: 'smooth' });
}

function _recalcDieteTotal() {
  let tCals = 0, tProt = 0, tGlu = 0, tLip = 0;
  _dOptionTotals.forEach((options, i) => {
    const t = options[_dCurrentOpt[i] || 0] || options[0];
    if (!t) return;
    tCals += t.cals; tProt += t.prot; tGlu += t.glu; tLip += t.lip;
  });
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = Math.round(v); };
  set('dTotKcal', tCals); set('dTotProt', tProt); set('dTotGlu', tGlu); set('dTotLip', tLip);
}

function renderDieteDetail() {
  const data = _dDetail;
  _dOptionTotals = [];
  _dCurrentOpt = [];
  _dOptionNoms = [];

  let repasHtml = '';
  if (!(data.repas || []).length) {
    const msg = data._erreur === 'template_introuvable'
      ? 'Diète non trouvée dans la base (template manquant). Contacte ton coach.'
      : 'Aucun repas dans cette diète.';
    repasHtml = `<div class="empty"><div class="empty-icon">${_tuile('🥗', 'couverts', '#1fa65a', 60)}</div><div class="empty-text">${msg}</div></div>`;
  }
  (data.repas || []).forEach((r, idx) => {
    const options = [r].concat(r.equivalences || []);
    const hasOpts = options.length > 1;

    _dOptionTotals[idx] = options.map(opt => _sommeAliments(opt.aliments));
    _dOptionNoms[idx] = options.map(opt => opt.nom);
    _dCurrentOpt[idx] = 0;

    repasHtml += `<div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:${r.commentaire?'2px':'10px'};gap:8px;">
        <div class="sp-n" style="font-size:15px;font-weight:600;">${esc(r.nom)}</div>
      </div>
      ${r.commentaire ? `<div id="dCommentaire_${idx}" class="sp-com" style="font-size:12.5px;color:var(--accent);background:rgba(79,110,247,.12);border-radius:10px;padding:6px 10px;margin-bottom:10px;white-space:pre-wrap;">${_emo('💬 ','bulle')}${esc(r.commentaire)}</div>` : ''}`;

    if (hasOpts) {
      // Même pattern que le sélecteur exercice/équivalent côté programme (flèches colorées +
      // libellé) — bien plus visible qu'un simple compteur "1/2" (demande coach, 2026-08-24).
      // Bleu = repas prévu (option 0), violet = équivalence(s) — cohérent avec ≡ déjà utilisé.
      repasHtml += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <button class="sp-fl" id="dEquivPrev_${idx}" onclick="dRepasSliderAller(${idx},-1)" style="width:30px;height:30px;border-radius:50%;background:#378ADD22;border:1px solid #378ADD55;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;touch-action:manipulation;-webkit-tap-highlight-color:transparent;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#378ADD" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <div class="sp-eq" id="dDots_${idx}" style="flex:1;text-align:center;font-size:11.5px;font-weight:700;color:#378ADD;">${esc(r.nom)}</div>
        <button class="sp-fl" id="dEquivNext_${idx}" onclick="dRepasSliderAller(${idx},1)" style="width:30px;height:30px;border-radius:50%;background:#a78bfa22;border:1px solid #a78bfa55;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;touch-action:manipulation;-webkit-tap-highlight-color:transparent;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>`;
      repasHtml += `<div id="dSlider_${idx}" style="display:flex;overflow-x:scroll;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none;gap:0;">`;
      options.forEach((opt) => {
        repasHtml += `<div style="min-width:100%;scroll-snap-align:start;box-sizing:border-box;">
          ${rendreCorpsRepas(opt, null, null)}
        </div>`;
      });
      repasHtml += `</div>`;
    } else {
      repasHtml += rendreCorpsRepas(options[0], null, null);
    }

    repasHtml += `</div>`;
  });

  const t0 = _dOptionTotals.reduce((acc, options) => {
    const t = options[0];
    acc.cals += t.cals; acc.prot += t.prot; acc.glu += t.glu; acc.lip += t.lip;
    return acc;
  }, { cals: 0, prot: 0, glu: 0, lip: 0 });

  const nRepas = (data.repas || []).length;
  setTimeout(() => {
    for (let idx = 0; idx < nRepas; idx++) {
      const slider = document.getElementById(`dSlider_${idx}`);
      const dots   = document.getElementById(`dDots_${idx}`);
      if (!slider) continue;
      const nbOpts = (_dOptionTotals[idx] || []).length;
      const prevBtn = document.getElementById(`dEquivPrev_${idx}`);
      const nextBtn = document.getElementById(`dEquivNext_${idx}`);
      const majLabelRepas = optIdx => {
        if (dots) {
          dots.textContent = (optIdx === 0 ? '' : '≡ ') + esc((_dOptionNoms[idx] || [])[optIdx] || '');
          dots.style.color = optIdx === 0 ? '#378ADD' : '#a78bfa';
        }
        if (prevBtn) prevBtn.style.visibility = optIdx === 0 ? 'hidden' : 'visible';
        if (nextBtn) nextBtn.style.visibility = optIdx === nbOpts - 1 ? 'hidden' : 'visible';
      };
      majLabelRepas(0);
      slider.addEventListener('scroll', () => {
        const optIdx = Math.min(nbOpts - 1, Math.round(slider.scrollLeft / (slider.clientWidth || 1)));
        if (_dCurrentOpt[idx] === optIdx) return;
        _dCurrentOpt[idx] = optIdx;
        majLabelRepas(optIdx);
        _recalcDieteTotal();
      }, { passive: true });
    }
  }, 150);

  return `<div id="app">
    ${renderHeader(esc(_dNom), 'Ma Diète', false)}
    <div id="dStickyMacros" class="sp-stk${_dSp()}" style="position:sticky;top:0;z-index:90;background:var(--bg);padding:10px 16px;box-shadow:0 8px 12px -6px rgba(0,0,0,.4);">
      <div class="card sp-mac sp-big" style="display:flex;justify-content:space-around;text-align:center;padding:14px 8px;margin-bottom:0;">
        <div><div style="font-size:20px;font-weight:700;" id="dTotKcal">${Math.round(t0.cals)}</div><div class="macro-label">KCAL</div></div>
        <div><div style="font-size:20px;font-weight:700;color:#378ADD;" id="dTotProt">${Math.round(t0.prot)}</div><div class="macro-label">PROT</div></div>
        <div><div style="font-size:20px;font-weight:700;color:var(--green);" id="dTotGlu">${Math.round(t0.glu)}</div><div class="macro-label">GLU</div></div>
        <div><div style="font-size:20px;font-weight:700;color:#D85A30;" id="dTotLip">${Math.round(t0.lip)}</div><div class="macro-label">LIP</div></div>
      </div>
    </div>
    <div class="page${_dSp()}">
      <button class="btn-secondary" onclick="_dSubPage='list';setPage('diete')" style="margin-bottom:12px;">← Retour</button>
      ${data.commentaire ? `<div class="card sp-com" style="background:rgba(79,110,247,.12);margin-bottom:12px;"><div style="font-size:13px;color:var(--accent);white-space:pre-wrap;">${_emo('💬 ','bulle')}${esc(data.commentaire)}</div></div>` : ''}
      ${repasHtml}
    </div>
    ${renderNavBar('diete')}
    <div id="dEditOverlay" class="${_dSpFen()}" style="display:none;position:fixed;bottom:0;left:0;right:0;z-index:1000;"></div>
  </div>`;
}

function rendreCorpsRepas(r, ri, vi) {
  let sCals = 0, sProt = 0, sGlu = 0, sLip = 0;
  (r.aliments || []).forEach(a => {
    sCals += a.cals != null ? a.cals : (a.kcal || 0);
    sProt += a.prot || 0; sGlu += a.glu || 0; sLip += a.lip || 0;
  });

  const editable = ri != null && vi != null;
  const aliments = (r.aliments || []).map((a, ai) => {
    const cals = a.cals != null ? a.cals : (a.kcal || 0);
    const prot = a.prot || 0, glu = a.glu || 0, lip = a.lip || 0;
    const qte  = a.qte != null ? a.qte : Math.round(a.quantite || 0);
    const canEdit = editable && a.kcalPG != null;
    const rapide = r.journalSlot != null; // carte du journal : un tap sur l'aliment ouvre la modification de quantité
    return `<div ${editable ? `id="dAlim_${ri}_${vi}_${ai}"` : ''}
      class="sp-al" style="padding:7px 0;border-bottom:1px solid var(--border);${canEdit || rapide ? 'cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:rgba(167,139,250,.25);' : ''}"
      ${canEdit ? `onclick="ouvrirEditAliment(${ri},${vi},${ai})"` : rapide ? `onclick="event.stopPropagation();ouvrirQuantiteRapide(${r.journalSlot},${ai})"` : ''}>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <div style="font-size:13px;flex:1;line-height:1.3;">${esc(a.nom)}${a.modifie ? `<span class="sp-mod" style="font-size:8px;font-weight:700;color:#f59e0b;background:#f59e0b18;border:1px solid #f59e0b44;border-radius:3px;padding:1px 4px;margin-left:5px;vertical-align:middle;">modifié</span>` : ''}</div>
        <div class="d-alim-qte" style="font-size:11px;font-weight:700;color:var(--muted);white-space:nowrap;">${qte}${a.unite==='unite'?' u.':a.unite==='portion'?' portion':(a.unite?' '+a.unite:'g')}</div>
      </div>
      <div style="display:flex;gap:8px;margin-top:3px;align-items:center;">
        <span class="d-alim-cals" style="font-size:11px;font-weight:600;">${Math.round(cals)} kcal</span>
        <span class="d-alim-prot" style="font-size:11px;font-weight:600;color:#378ADD;">${Number(prot.toFixed(1))}P</span>
        <span class="d-alim-glu"  style="font-size:11px;font-weight:600;color:var(--green);">${Number(glu.toFixed(1))}G</span>
        <span class="d-alim-lip"  style="font-size:11px;font-weight:600;color:#D85A30;">${Number(lip.toFixed(1))}L</span>
        ${canEdit ? `<span style="font-size:10px;color:#a78bfa;margin-left:auto;">${_emo('✎','crayon')}</span>` : ''}
      </div>
    </div>`;
  }).join('');

  const totId = editable ? `id="dRepasTot_${ri}_${vi}"` : '';
  return `${aliments}
    <div ${totId} class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;margin-top:10px;padding-top:10px;border-top:1px solid #378ADD;">
      <div><span class="d-rtot" style="font-size:14px;font-weight:600;">${Math.round(sCals)}</span><div class="macro-label">KCAL</div></div>
      <div><span class="d-rtot" style="font-size:14px;font-weight:600;color:#378ADD;">${Math.round(sProt)}</span><div class="macro-label">PROT</div></div>
      <div><span class="d-rtot" style="font-size:14px;font-weight:600;color:var(--green);">${Math.round(sGlu)}</span><div class="macro-label">GLU</div></div>
      <div><span class="d-rtot" style="font-size:14px;font-weight:600;color:#D85A30;">${Math.round(sLip)}</span><div class="macro-label">LIP</div></div>
    </div>`;
}

// ── Édition d'aliment (modification de quantité en temps réel) ──────────────

function _dGetAliments(repasIdx) {
  const vi = _dCurrentOpt[repasIdx] || 0;
  const r  = _dDetail.repas[repasIdx];
  return { aliments: vi === 0 ? r.aliments : ((r.equivalences || [])[vi - 1]?.aliments || []), vi };
}

function ouvrirEditAliment(ri, vi, ai) {
  const r = _dDetail.repas[ri];
  const aliments = vi === 0 ? r.aliments : ((r.equivalences || [])[vi - 1]?.aliments || []);
  const a = aliments[ai];
  if (!a || a.kcalPG == null) return;
  _dEditAliment = { ri, vi, ai, ref: a };
  const overlay = document.getElementById('dEditOverlay');
  if (!overlay) return;
  overlay.innerHTML = _dEditModalHtml(a);
  overlay.style.display = 'block';
}

function _dEditModalHtml(a) {
  const qte  = a.qte != null ? a.qte : 0;
  const cals = Math.round((a.kcalPG || 0) * qte);
  const prot = ((a.protPG || 0) * qte).toFixed(1);
  const glu  = ((a.gluPG  || 0) * qte).toFixed(1);
  const lip  = ((a.lipPG  || 0) * qte).toFixed(1);
  return `<div style="background:#1a1d29;border-top:2px solid #a78bfa;padding:20px 16px;padding-bottom:calc(16px + env(safe-area-inset-bottom,0px));">
    <div class="sp-h1" style="font-size:13px;font-weight:700;color:#a78bfa;text-transform:uppercase;letter-spacing:.05em;margin-bottom:12px;">${esc(a.nom)}</div>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
      <label style="font-size:13px;color:var(--muted);white-space:nowrap;">Quantité</label>
      <div class="sp-qte" style="flex:1;display:flex;align-items:baseline;justify-content:center;background:#2d3142;border:1px solid #444;border-radius:10px;padding:14px 12px;">
        <input id="dEditQte" type="number" inputmode="decimal" value="${qte}" step="5" min="0"
          style="width:80px;background:transparent;border:none;color:#fff;font-size:24px;font-weight:700;text-align:right;padding:0;"
          oninput="dLiveUpdateAliment(this.value)">
        <span style="font-size:18px;font-weight:600;color:var(--muted);margin-left:2px;">g</span>
      </div>
    </div>
    <div id="dEditMacros" class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;background:#2d3142;border-radius:10px;padding:12px;margin-bottom:16px;">
      <div><div style="font-size:18px;font-weight:700;">${cals}</div><div style="font-size:10px;color:var(--muted);">KCAL</div></div>
      <div><div style="font-size:18px;font-weight:700;color:#378ADD;">${prot}</div><div style="font-size:10px;color:var(--muted);">PROT</div></div>
      <div><div style="font-size:18px;font-weight:700;color:var(--green);">${glu}</div><div style="font-size:10px;color:var(--muted);">GLU</div></div>
      <div><div style="font-size:18px;font-weight:700;color:#D85A30;">${lip}</div><div style="font-size:10px;color:var(--muted);">LIP</div></div>
    </div>
    <div style="display:flex;gap:10px;">
      <button class="sp-act" onclick="dFermerEditModal()" style="flex:1;padding:13px;background:#2d3142;color:white;border:none;border-radius:8px;font-size:15px;cursor:pointer;">Annuler</button>
      <button class="sp-go" onclick="dConfirmEditAliment()" style="flex:2;padding:13px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);color:white;border:none;border-radius:8px;font-size:15px;font-weight:700;cursor:pointer;">✓ Valider</button>
    </div>
  </div>`;
}

function dLiveUpdateAliment(qteStr) {
  if (!_dEditAliment) return;
  const a    = _dEditAliment.ref;
  const newQte = Math.max(0, parseFloat(qteStr) || 0);
  const cals = Math.round((a.kcalPG || 0) * newQte);
  const prot = ((a.protPG || 0) * newQte).toFixed(1);
  const glu  = ((a.gluPG  || 0) * newQte).toFixed(1);
  const lip  = ((a.lipPG  || 0) * newQte).toFixed(1);

  const macrosEl = document.getElementById('dEditMacros');
  if (macrosEl) macrosEl.innerHTML = `
    <div><div style="font-size:18px;font-weight:700;">${cals}</div><div style="font-size:10px;color:var(--muted);">KCAL</div></div>
    <div><div style="font-size:18px;font-weight:700;color:#378ADD;">${prot}</div><div style="font-size:10px;color:var(--muted);">PROT</div></div>
    <div><div style="font-size:18px;font-weight:700;color:var(--green);">${glu}</div><div style="font-size:10px;color:var(--muted);">GLU</div></div>
    <div><div style="font-size:18px;font-weight:700;color:#D85A30;">${lip}</div><div style="font-size:10px;color:var(--muted);">LIP</div></div>`;

  a.qte  = newQte;
  a.cals = cals;
  a.prot = parseFloat(prot);
  a.glu  = parseFloat(glu);
  a.lip  = parseFloat(lip);

  const { ri, vi, ai } = _dEditAliment;
  const alimEl = document.getElementById(`dAlim_${ri}_${vi}_${ai}`);
  if (alimEl) {
    const q = alimEl.querySelector('.d-alim-qte');   if (q) q.textContent = newQte + 'g';
    const c = alimEl.querySelector('.d-alim-cals');  if (c) c.textContent = cals + ' kcal';
    const p = alimEl.querySelector('.d-alim-prot');  if (p) p.textContent = prot + 'P';
    const g = alimEl.querySelector('.d-alim-glu');   if (g) g.textContent = glu  + 'G';
    const l = alimEl.querySelector('.d-alim-lip');   if (l) l.textContent = lip  + 'L';
  }

  const r      = _dDetail.repas[ri];
  const alims  = vi === 0 ? r.aliments : ((r.equivalences || [])[vi - 1]?.aliments || []);
  const tot    = _sommeAliments(alims);
  const totEl  = document.getElementById(`dRepasTot_${ri}_${vi}`);
  if (totEl) {
    const spans = totEl.querySelectorAll('.d-rtot');
    const vals  = [Math.round(tot.cals), Math.round(tot.prot), Math.round(tot.glu), Math.round(tot.lip)];
    spans.forEach((s, i) => { s.textContent = vals[i]; });
  }

  if (_dOptionTotals[ri]) _dOptionTotals[ri][vi] = tot;
  _recalcDieteTotal();
}

function dConfirmEditAliment() {
  const qteEl = document.getElementById('dEditQte');
  if (qteEl) dLiveUpdateAliment(qteEl.value);
  dFermerEditModal();
}

function dFermerEditModal() {
  _dEditAliment = null;
  const overlay = document.getElementById('dEditOverlay');
  if (overlay) overlay.style.display = 'none';
}

// ── Onglet "Mes menus" ───────────────────────────────────────────────────────

// Affiché quand un fetch échoue (switchDieteTab laisse _dMenus/_dJournal à null dans ce cas,
// au lieu de [] silencieusement) — jamais confondre "erreur réseau" avec "vraiment vide", sinon
// on laisse croire qu'il n'y a rien alors que les données sont peut-être bien là côté serveur,
// ce qui pousse les gens à recréer une entrée en double.
function renderDieteErreurChargement(tab) {
  return `<div id="app">
    ${renderHeader('Ma Diète', '', false)}
    ${renderDieteTabs(tab)}
    <div class="page${_dSp()}">
      <div class="empty"><div class="empty-icon">${_tuile('⚠️', 'alerte', '#1fa65a', 60)}</div><div class="empty-text">Erreur de chargement. Vérifie ta connexion.</div></div>
      <button class="sp-go" onclick="_guardAction(() => switchDieteTab('${tab}'), this)" style="width:100%;padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">Réessayer</button>
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

function renderDieteMenus() {
  if (_dMenuVue === 'creation' && _dMenuDraft) return renderDieteMenuCreation();
  if (_dMenus === null) return renderDieteErreurChargement('menus');
  const menus = _menusSauves();
  const cards = menus.map(m => {
    const s = _sommeAliments(m.aliments);
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div class="sp-n" style="font-size:15px;font-weight:700;">${esc(m.nom)}</div>
        <div style="display:flex;gap:4px;flex-shrink:0;">
          <button class="sp-ico" onclick="ouvrirModificationMenu('${m.menuId}')" style="background:transparent;border:none;color:#8892a4;font-size:20px;cursor:pointer;line-height:1;padding:4px 8px;">${_emo('✎','crayon')}</button>
          <button class="sp-ico" onclick="_guardAction(() => supprimerMenuClient('${m.menuId}'), this)" style="background:transparent;border:none;color:#8892a4;font-size:24px;cursor:pointer;line-height:1;padding:4px 10px;">✕</button>
        </div>
      </div>
      <div style="font-size:12px;color:var(--muted);margin:4px 0 10px;">${m.aliments.length} aliment${m.aliments.length>1?'s':''}</div>
      <div class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;padding-top:10px;border-top:1px solid var(--border);">
        <div><span style="font-size:14px;font-weight:600;">${Math.round(s.cals)}</span><div class="macro-label">KCAL</div></div>
        <div><span style="font-size:14px;font-weight:600;color:#378ADD;">${Math.round(s.prot)}</span><div class="macro-label">PROT</div></div>
        <div><span style="font-size:14px;font-weight:600;color:var(--green);">${Math.round(s.glu)}</span><div class="macro-label">GLU</div></div>
        <div><span style="font-size:14px;font-weight:600;color:#D85A30;">${Math.round(s.lip)}</span><div class="macro-label">LIP</div></div>
      </div>
    </div>`;
  }).join('');

  return `<div id="app">
    ${renderHeader('Ma Diète', '', false)}
    ${renderDieteTabs('menus')}
    <div class="page${_dSp()}">
      ${menus.length ? cards : '<div class="empty"><div class="empty-icon">' + _tuile('🍽️', 'couverts', '#1fa65a', 60) + '</div><div class="empty-text">Aucun menu créé pour l\'instant.</div></div>'}
      <button class="sp-go" onclick="ouvrirCreationMenu()" style="width:100%;margin-top:${menus.length?'4px':'0'};padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">+ Créer un menu</button>
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

async function supprimerMenuClient(menuId) {
  const m = (_dMenus||[]).find(mm => mm.menuId === menuId);
  if (!confirm('Supprimer le menu « ' + (m ? m.nom : '') + ' » ?')) return;
  try {
    await _apiSupprimerMenu(menuId);
    _dMenus = await _apiListerMenus();
    setPage('diete');
  } catch(e) {}
}

function ouvrirCreationMenu() {
  _dMenuDraft = { nom: '', aliments: [], cible: { cals: null, prot: null, glu: null, lip: null }, menuIdEdition: null };
  _dMenuVue = 'creation';
  setPage('diete');
}

// Réutilise le même écran que la création, pré-rempli — modifierMenu() (Code.js) conserve le
// même MenuId, donc les slots du journal qui référencent déjà ce menu restent valides.
function ouvrirModificationMenu(menuId) {
  const m = (_dMenus||[]).find(mm => mm.menuId === menuId);
  if (!m) return;
  _dMenuDraft = {
    nom: m.nom,
    aliments: m.aliments.map(a => ({ nom:a.nom, quantite:a.quantite, kcal:a.kcal, prot:a.prot, glu:a.glu, sucres:a.sucres, fibres:a.fibres, lip:a.lip, ags:a.ags })),
    cible: { cals: null, prot: null, glu: null, lip: null },
    menuIdEdition: menuId
  };
  _dMenuVue = 'creation';
  setPage('diete');
}

function annulerCreationMenu() {
  _dMenuDraft = null;
  _dMenuVue = 'liste';
  setPage('diete');
}

function retirerAlimentDraft(i) {
  _dMenuDraft.aliments.splice(i, 1);
  setPage('diete');
}

// ── Cible affichée pendant la construction d'un menu/repas ───────────────────
// Uniquement en LECTURE SEULE — jamais un champ de saisie. _dMenuDraft.cible n'est
// renseignée que lorsqu'elle provient réellement du repas correspondant de la diète cible du
// jour (voir ouvrirComposeJournal/ouvrirModificationSlotJournal) ; sans diète cible pour ce
// jour (ou depuis "Mes menus", sans lien avec un jour du journal), _dMenuDraft.cible reste à
// null sur tous les champs et cette section ne s'affiche simplement pas — pas de saisie
// manuelle possible en remplacement.
function _cibleActive(cible) {
  return !!cible && (cible.cals != null || cible.prot != null || cible.glu != null || cible.lip != null);
}

function _renderCibleAffichage() {
  if (!_cibleActive(_dMenuDraft.cible)) return '';
  return `<div id="dCibleComparaison" style="margin-bottom:14px;">${_renderComparaisonCible()}</div>`;
}

function _renderComparaisonCible() {
  const c = _dMenuDraft.cible;
  if (!_cibleActive(c)) return '';
  const s = _sommeAliments(_dMenuDraft.aliments);
  const val = (actuel, cible) => cible != null ? `${Math.round(actuel)}/${Math.round(cible)}` : `${Math.round(actuel)}`;
  return `<div class="sp-cib" style="font-size:12px;color:var(--muted);padding:10px;background:#0f1117;border-radius:10px;text-align:center;">
    Cible du repas : ${val(s.cals,c.cals)} kcal · ${val(s.prot,c.prot)}P · ${val(s.glu,c.glu)}G · ${val(s.lip,c.lip)}L
  </div>`;
}

function renderDieteMenuCreation() {
  const d = _dMenuDraft;
  const enEdition = !!d.menuIdEdition;
  const s = _sommeAliments(d.aliments);
  const lignes = d.aliments.map((a, i) => `
    <div class="sp-al" onclick="ouvrirModifQuantiteDraft(${i})" style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);cursor:pointer;">
      <div style="min-width:0;">
        <div style="font-size:14px;">${esc(a.nom)}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:1px;">${a.quantite}g · ${Math.round(a.kcal)} kcal</div>
      </div>
      <button class="sp-ico" onclick="event.stopPropagation();retirerAlimentDraft(${i})" style="background:transparent;border:none;color:#8892a4;font-size:16px;padding:4px 8px;cursor:pointer;line-height:1;">✕</button>
    </div>`).join('');

  return `<div id="app">
    ${renderHeader(enEdition ? 'Modifier le menu' : 'Nouveau menu', '', false)}
    <div class="page${_dSp()}">
      <button class="btn-secondary" onclick="annulerCreationMenu()" style="margin-bottom:12px;">← Annuler</button>
      <div class="card">
        <div class="sp-lab" style="font-size:11px;color:#8892a4;margin-bottom:6px;">NOM DU MENU</div>
        <input class="sp-txt" id="dMenuNom" type="text" value="${esc(d.nom)}" placeholder="ex: Mon petit-déj maison" oninput="_dMenuDraft.nom=this.value"
          style="width:100%;padding:12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;margin-bottom:14px;">
        ${_renderCibleAffichage()}
        ${d.aliments.length ? lignes : '<div style="font-size:13px;color:var(--muted);text-align:center;padding:8px 0;">Aucun aliment ajouté. Tape sur un aliment ajouté pour changer sa quantité.</div>'}
        ${d.aliments.length ? `<div class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;margin-top:10px;padding-top:10px;border-top:1px solid #a78bfa;">
          <div><span style="font-size:14px;font-weight:600;">${Math.round(s.cals)}</span><div class="macro-label">KCAL</div></div>
          <div><span style="font-size:14px;font-weight:600;color:#378ADD;">${Math.round(s.prot)}</span><div class="macro-label">PROT</div></div>
          <div><span style="font-size:14px;font-weight:600;color:var(--green);">${Math.round(s.glu)}</span><div class="macro-label">GLU</div></div>
          <div><span style="font-size:14px;font-weight:600;color:#D85A30;">${Math.round(s.lip)}</span><div class="macro-label">LIP</div></div>
        </div>` : ''}
        <button class="sp-act" onclick="ouvrirAjoutAliment()" style="width:100%;margin-top:${d.aliments.length?'12px':'8px'};padding:12px;background:#2d3142;border:none;border-radius:10px;color:#a78bfa;font-size:14px;font-weight:700;cursor:pointer;">+ Ajouter un aliment</button>
      </div>
      <button class="sp-go" onclick="_guardAction(confirmerCreationMenu, this)" style="width:100%;margin-top:12px;padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">${enEdition ? 'Enregistrer les modifications' : 'Enregistrer le menu'}</button>
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

async function confirmerCreationMenu() {
  const nom = (document.getElementById('dMenuNom').value || '').trim();
  if (!nom) { showToast('Donne un nom au menu.', '#c0392b'); return; }
  if (!_dMenuDraft.aliments.length) { showToast('Ajoute au moins un aliment.', '#c0392b'); return; }
  try {
    if (_dMenuDraft.menuIdEdition) {
      await _apiModifierMenu(_dMenuDraft.menuIdEdition, nom, _dMenuDraft.aliments);
    } else {
      await _apiCreerMenu(nom, _dMenuDraft.aliments);
    }
    _dMenus = await _apiListerMenus();
    _dMenuDraft = null;
    _dMenuVue = 'liste';
    setPage('diete');
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

// ── Onglet "Mon journal" ─────────────────────────────────────────────────────

function _joursJournal() {
  const parDate = {};
  (_dJournal || []).filter(s => s.type !== 'cible').forEach(s => { (parDate[s.date] = parDate[s.date] || []).push(s); });
  const toKey = d => { const p = (d+'').split('/'); return p.length===3 ? p[2]+p[1].padStart(2,'0')+p[0].padStart(2,'0') : '0'; };
  return Object.keys(parDate).sort((a,b) => toKey(b).localeCompare(toKey(a))).map(date => ({ date, slots: parDate[date] }));
}

function renderDieteJournal() {
  if (_dJournalAjoutEtape === 'compose') return renderJournalCompose();
  if (_dJournalDateOuverte) return renderDieteJournalJour();
  if (_dJournal === null) return renderDieteErreurChargement('journal');
  const jours = _joursJournal();
  const rows = jours.map(j => `
    <div class="diete-item" onclick="ouvrirJourJournal('${j.date}')">
      <div class="diete-bar"></div>
      <span style="padding-left:8px;font-size:15px;font-weight:700;">${j.date}</span>
      <span style="margin-left:auto;margin-right:8px;font-size:12px;color:var(--muted);">${j.slots.length} repas</span>
      <div class="diete-arrow">›</div>
    </div>`).join('');

  return `<div id="app">
    ${renderHeader('Ma Diète', '', false)}
    ${renderDieteTabs('journal')}
    <div class="page${_dSp()}">
      <div class="card" style="display:flex;gap:8px;align-items:center;">
        <input class="sp-txt" id="dJournalDatePicker" type="date" value="${isoDate(new Date())}" style="flex:1;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;">
        <button class="sp-go" onclick="ouvrirJourJournalDepuisPicker()" style="padding:10px 16px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:10px;color:#fff;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap;">Ouvrir</button>
      </div>
      ${jours.length ? rows : '<div class="empty"><div class="empty-icon">' + _tuile('📓', 'calendrier', '#1fa65a', 60) + '</div><div class="empty-text">Aucun jour enregistré.</div></div>'}
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

function ouvrirJourJournalDepuisPicker() {
  const el = document.getElementById('dJournalDatePicker');
  if (!el || !el.value) return;
  const [y,m,d] = el.value.split('-');
  ouvrirJourJournal(`${d}/${m}/${y}`);
}

async function ouvrirJourJournal(dateStr) {
  const slotsCoach = (_dJournal || []).filter(s => s.date === dateStr && s.type === 'coach');
  const cibleRow = (_dJournal || []).find(s => s.date === dateStr && s.type === 'cible');
  const refKeys = slotsCoach.map(s => _parseDieteRef(s.ref));
  if (cibleRow) refKeys.push(_parseDieteRef(cibleRow.ref));
  const seen = {};
  const aCharger = refKeys.filter(r => {
    if (_dDieteDetailCache[r.cacheKey] || seen[r.cacheKey]) return false;
    seen[r.cacheKey] = true;
    return true;
  });
  if (aCharger.length) {
    setPage('diete-loading');
    try {
      await Promise.all(aCharger.map(r => _resoudreDieteDetail(r)));
    } catch(e) {
      showToast('Erreur de chargement de la diète — réessaie.', '#c0392b');
    }
  }
  _dJournalDateOuverte = dateStr;
  _dJournalAjoutEtape = null;
  _dJournalSlotEnEdition = null;
  _dJournalCibleEtape = null;
  setPage('diete');
}

function fermerJourJournal() {
  _dJournalDateOuverte = '';
  setPage('diete');
}

async function _resoudreDieteDetail(refKey) {
  if (_dDieteDetailCache[refKey.cacheKey]) return _dDieteDetailCache[refKey.cacheKey];
  const d = await sbResoudreDieteDetail(refKey.id);
  _dDieteDetailCache[refKey.cacheKey] = d;
  return d;
}

function _resoudreSlot(s) {
  if (s.type === 'menu') {
    const m = (_dMenus || []).find(mm => mm.menuId === s.ref);
    return m ? m.aliments : [];
  }
  const r = _parseDieteRef(s.ref);
  const detail = _dDieteDetailCache[r.cacheKey];
  const repas = detail && detail.repas && detail.repas[r.idx];
  if (!repas) return [];
  return r.vi ? ((repas.equivalences || [])[r.vi - 1]?.aliments || []) : repas.aliments;
}

// Convertit une liste d'aliments résolus (coach OU menu, deux formats différents — voir
// _resoudreSlot/_sommeAliments) au format attendu par _dMenuDraft.aliments (nom, quantite,
// kcal/prot/glu/lip totaux déjà multipliés par la quantité, sucres/fibres/ags jamais null —
// 0 par défaut comme partout ailleurs dans le draft, cf. confirmerAjoutAliment). Sert à la fois
// à "+ Ajouter des aliments à ce repas" (photo de l'existant, voir _snapshotAlimentsSlot) et à
// "+ Ajouter un repas de ma diète"/"+ Ajouter un de mes menus" depuis l'écran Composer (ajoute
// un repas/menu ENTIER par-dessus le draft en cours, sans jamais modifier l'original).
function _normaliserAliments(aliments) {
  return (aliments || []).map(a => {
    if (a.quantite != null) { // déjà au format "menu"
      return { nom: a.nom, quantite: a.quantite, kcal: a.kcal || 0, prot: a.prot || 0, glu: a.glu || 0,
        sucres: a.sucres || 0, fibres: a.fibres || 0, lip: a.lip || 0, ags: a.ags || 0 };
    }
    // format "coach" résolu (qte/cals) — pas de détail sucres/fibres/AGS pour cette base.
    return { nom: a.nom, quantite: Math.round(a.qte || 0), kcal: a.cals || 0, prot: a.prot || 0,
      glu: a.glu || 0, sucres: 0, fibres: 0, lip: a.lip || 0, ags: 0 };
  });
}

function _snapshotAlimentsSlot(slotReel) {
  return _normaliserAliments(_resoudreSlot(slotReel));
}

// Diète cible du jour actuellement ouvert, résolue (repas + macros) — ou null si aucune.
function _cibleJournalActuelle() {
  const row = (_dJournal || []).find(s => s.date === _dJournalDateOuverte && s.type === 'cible');
  if (!row) return null;
  const r = _parseDieteRef(row.ref);
  const detail = _dDieteDetailCache[r.cacheKey];
  return { refKey: r, nom: row.label, ligneCibleRow: row.ligne, repas: (detail && detail.repas) || [] };
}

function renderDieteJournalJour() {
  const date = _dJournalDateOuverte;
  const cible = _cibleJournalActuelle();
  const slotsReels = (_dJournal || []).filter(s => s.date === date && s.type !== 'cible');
  const dernierSlotRempli = slotsReels.reduce((m,s) => Math.max(m, s.slot), 0);
  const nbSlots = Math.max(cible ? cible.repas.length : 0, dernierSlotRempli, cible ? 0 : 7);
  const nbSlotsAffiches = Math.min(7, Math.max(nbSlots, 1));

  let total = { cals:0, prot:0, glu:0, lip:0 };
  let totalCible = { cals:0, prot:0, glu:0, lip:0 };
  let cards = '';
  for (let i = 1; i <= nbSlotsAffiches; i++) {
    const slotReel = slotsReels.find(s => s.slot === i);
    const repasCible = cible ? cible.repas[i-1] : null;
    if (repasCible) {
      const sc = _sommeAliments(repasCible.aliments);
      totalCible.cals += sc.cals; totalCible.prot += sc.prot; totalCible.glu += sc.glu; totalCible.lip += sc.lip;
    }
    if (slotReel) {
      const som = _sommeAliments(_resoudreSlot(slotReel));
      total.cals += som.cals; total.prot += som.prot; total.glu += som.glu; total.lip += som.lip;
    }
    cards += renderRepasSlotCard(i, slotReel, repasCible);
  }

  return `<div id="app">
    ${renderHeader(date, 'Mon journal', false)}
    <div id="dStickyMacros" class="sp-stk${_dSp()}" style="position:sticky;top:0;z-index:90;background:var(--bg);padding:10px 16px;box-shadow:0 8px 12px -6px rgba(0,0,0,.4);">
      <div class="card" style="text-align:center;padding:14px 8px;margin-bottom:0;">
        <div class="sp-mac sp-big" style="display:flex;justify-content:space-around;">
          <div><div style="font-size:20px;font-weight:700;">${Math.round(total.cals)}</div><div class="macro-label">KCAL</div></div>
          <div><div style="font-size:20px;font-weight:700;color:#378ADD;">${Math.round(total.prot)}</div><div class="macro-label">PROT</div></div>
          <div><div style="font-size:20px;font-weight:700;color:var(--green);">${Math.round(total.glu)}</div><div class="macro-label">GLU</div></div>
          <div><div style="font-size:20px;font-weight:700;color:#D85A30;">${Math.round(total.lip)}</div><div class="macro-label">LIP</div></div>
        </div>
        ${cible ? `<div class="sp-cib" style="font-size:11px;color:var(--muted);margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">Cible (${esc(cible.nom)}) : ${Math.round(totalCible.cals)} kcal · ${Math.round(totalCible.prot)}P · ${Math.round(totalCible.glu)}G · ${Math.round(totalCible.lip)}L</div>` : ''}
      </div>
    </div>
    <div class="page${_dSp()}">
      <button class="btn-secondary" onclick="fermerJourJournal()" style="margin-bottom:12px;">← Retour</button>
      ${renderDieteCibleSelecteur(cible)}
      ${cards}
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

function renderDieteCibleSelecteur(cible) {
  if (_dJournalCibleEtape === 'choix') {
    const rows = (_dDietes||[]).map(d => {
      const nomEsc = (d.nom||'').replace(/'/g,"\\'");
      const arg = d._supabase ? `{_supabase:true,id:${d.id},nom:'${nomEsc}'}` : `{ligne:${d.ligne},col:${d.col},nom:'${nomEsc}'}`;
      return `<div class="diete-item" onclick="_guardAction(() => choisirDieteCible(${arg}), this)">
        <div class="diete-bar"></div><span style="padding-left:8px;font-size:14px;font-weight:600;">${esc(d.nom)}</span><div class="diete-arrow">›</div>
      </div>`;
    }).join('');
    return `<div class="card">
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Quelle diète cible pour ce jour ?</div>
      ${rows || '<div style="font-size:13px;color:var(--muted);">Aucune diète trouvée.</div>'}
      <button class="sp-ann" onclick="_dJournalCibleEtape=null;setPage('diete')" style="width:100%;margin-top:10px;padding:10px;background:transparent;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Annuler</button>
    </div>`;
  }
  return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
    <div style="min-width:0;">
      <div class="sp-lab" style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:600;">Diète cible</div>
      <div class="sp-n" style="font-size:14px;font-weight:700;margin-top:2px;">${cible ? esc(cible.nom) : 'Aucune sélectionnée'}</div>
    </div>
    <div style="display:flex;gap:6px;flex-shrink:0;">
      <button class="sp-act" onclick="_dJournalCibleEtape='choix';setPage('diete')" style="padding:8px 14px;background:#2d3142;border:none;border-radius:8px;color:#a78bfa;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;">${cible ? 'Changer' : 'Choisir'}</button>
      ${cible ? `<button class="sp-ico" onclick="_guardAction(retirerDieteCible, this)" style="background:transparent;border:none;color:#8892a4;font-size:16px;cursor:pointer;line-height:1;">✕</button>` : ''}
    </div>
  </div>`;
}

async function choisirDieteCible(d) {
  setPage('diete-loading');
  try {
    const refKey = _refKeyForDiete(d);
    await _resoudreDieteDetail(refKey);
    const res = await sbDefinirDieteCibleJournal(_dJournalDateOuverte, refKey.id, d.nom);
    if (!res || !res.ok) throw new Error('sauvegarde_cible_echouee');
    _dJournal = await _apiListerJournal();
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
  _dJournalCibleEtape = null;
  setPage('diete');
}

async function retirerDieteCible() {
  const cible = _cibleJournalActuelle();
  if (!cible) return;
  try {
    await _apiSupprimerSlotJournal(cible.ligneCibleRow);
    _dJournal = await _apiListerJournal();
  } catch(e) {}
  setPage('diete');
}

function renderRepasSlotCard(slotNum, slotReel, repasCible) {
  const cibleLigne = repasCible ? (() => {
    const sc = _sommeAliments(repasCible.aliments);
    return `<div class="sp-cib" style="font-size:11px;color:var(--muted);margin-top:4px;">Cible : ${Math.round(sc.cals)} kcal · ${Math.round(sc.prot)}P · ${Math.round(sc.glu)}G · ${Math.round(sc.lip)}L</div>`;
  })() : '';

  if (_dJournalSlotEnEdition === slotNum && _dJournalAjoutEtape) {
    return `<div class="card">
      <div class="sp-lab" style="font-size:11px;color:var(--muted);font-weight:600;text-transform:uppercase;margin-bottom:2px;">Repas ${slotNum}</div>
      ${cibleLigne}
      <div style="margin-top:10px;">${renderJournalChoixSource()}</div>
    </div>`;
  }

  if (slotReel) {
    const aliments = _resoudreSlot(slotReel);
    const modifiable = slotReel.type === 'menu'; // un repas du coach n'est jamais éditable, seul le sien (le bouton "+ Ajouter des aliments" ci-dessous fonctionne quand même pour les deux, sans toucher à l'original)
    return `<div class="card"${modifiable ? ` onclick="ouvrirModificationSlotJournal(${slotNum})" style="cursor:pointer;"` : ''}>
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
        <div>
          <div class="sp-lab" style="font-size:11px;color:var(--muted);font-weight:600;text-transform:uppercase;">Repas ${slotNum}${modifiable ? ' · appuyer pour modifier' : ''}</div>
          <div class="sp-n" style="font-size:15px;font-weight:700;margin-top:2px;">${esc(slotReel.label)}</div>
          ${cibleLigne}
        </div>
        <button class="sp-ico" onclick="event.stopPropagation();_guardAction(() => supprimerSlotJournalClient(${slotReel.ligne}), this)" style="background:transparent;border:none;color:#8892a4;font-size:16px;cursor:pointer;line-height:1;">✕</button>
      </div>
      ${rendreCorpsRepas({ aliments, journalSlot: slotNum })}
      <button class="sp-act" onclick="event.stopPropagation();ouvrirAjoutExtraJournal(${slotNum})" style="width:100%;margin-top:10px;padding:10px;background:#161b2e;border:1px dashed #a78bfa66;border-radius:10px;color:#a78bfa;font-size:13px;font-weight:700;cursor:pointer;">+ Ajouter des aliments à ce repas</button>
    </div>`;
  }

  return `<div class="card">
    <div class="sp-lab" style="font-size:11px;color:var(--muted);font-weight:600;text-transform:uppercase;">Repas ${slotNum}</div>
    ${cibleLigne}
    <button class="sp-act" onclick="_dJournalSlotEnEdition=${slotNum};_dJournalAjoutEtape='choix';setPage('diete')" style="width:100%;margin-top:10px;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#a78bfa;font-size:14px;font-weight:700;cursor:pointer;">+ Choisir ce repas</button>
  </div>`;
}

function annulerChoixSlotJournal() {
  _dJournalAjoutEtape = null;
  _dJournalSlotEnEdition = null;
  _dJournalDieteChoisie = null;
  _dJournalAppendMode = false;
  setPage('diete');
}

function renderJournalChoixSource() {
  if (_dJournalAjoutEtape === 'choix') {
    return `
      <button class="sp-act" onclick="_dJournalAjoutEtape='coach-dietes';setPage('diete')" style="width:100%;padding:12px;background:#161b2e;border:none;border-radius:10px;color:#e8eaf0;font-size:14px;font-weight:600;cursor:pointer;margin-bottom:8px;">${_emo('📋 ')}Un repas de ma diète</button>
      <button class="sp-act" onclick="_dJournalAjoutEtape='menu';setPage('diete')" style="width:100%;padding:12px;background:#161b2e;border:none;border-radius:10px;color:#e8eaf0;font-size:14px;font-weight:600;cursor:pointer;margin-bottom:8px;">${_emo('🍽️ ')}Un de mes menus</button>
      <button class="sp-act" onclick="ouvrirComposeJournal()" style="width:100%;padding:12px;background:#161b2e;border:none;border-radius:10px;color:#e8eaf0;font-size:14px;font-weight:600;cursor:pointer;margin-bottom:8px;">${_emo('🥗 ')}Composer avec des aliments</button>
      <button class="sp-ann" onclick="annulerChoixSlotJournal()" style="width:100%;padding:10px;background:transparent;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Annuler</button>`;
  }
  if (_dJournalAjoutEtape === 'coach-dietes') {
    const rows = (_dDietes||[]).map(d => {
      const nomEsc = (d.nom||'').replace(/'/g,"\\'");
      const arg = d._supabase ? `{_supabase:true,id:${d.id},nom:'${nomEsc}'}` : `{ligne:${d.ligne},col:${d.col},nom:'${nomEsc}'}`;
      return `<div class="diete-item" onclick="_guardAction(() => choisirDieteJournal(${arg}), this)">
        <div class="diete-bar"></div><span style="padding-left:8px;font-size:14px;font-weight:600;">${esc(d.nom)}</span><div class="diete-arrow">›</div>
      </div>`;
    }).join('');
    return `
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Depuis quelle diète ?</div>
      ${_dJournalDerniereErreur ? `<div style="font-size:12px;color:#e05c5c;background:#e05c5c1a;border:1px solid #e05c5c55;border-radius:8px;padding:8px 10px;margin-bottom:10px;">${_emo('⚠ ')}${esc(_dJournalDerniereErreur)}</div>` : ''}
      ${rows || '<div style="font-size:13px;color:var(--muted);">Aucune diète trouvée.</div>'}
      <button class="sp-ann" onclick="_dJournalAjoutEtape=_dJournalAppendMode?'compose':'choix';setPage('diete')" style="width:100%;margin-top:10px;padding:10px;background:transparent;border:none;color:#8892a4;font-size:13px;cursor:pointer;">‹ Retour</button>`;
  }
  if (_dJournalAjoutEtape === 'coach-repas') {
    const dc = _dJournalDieteChoisie;
    const repasList = (dc && dc.repas) || [];
    const rows = repasList.map((r, idx) => {
      const equivRows = (r.equivalences || []).map((eq, eIdx) => `
        <div class="diete-item sp-equ" style="margin-left:18px;margin-top:-2px;border-color:#6d3fd655;" onclick="_guardAction(() => ajouterSlotCoach(${idx},${eIdx + 1}), this)">
          <div class="diete-bar" style="background:linear-gradient(180deg,#a78bfa,#6d3fd6);"></div>
          <span style="padding-left:8px;font-size:13px;font-weight:600;color:#c9b8fa;">≡ ${esc(eq.nom)}</span>
          <div class="diete-arrow" style="background:#a78bfa22;border-color:#a78bfa66;color:#a78bfa;">›</div>
        </div>`).join('');
      return `<div class="diete-item" onclick="_guardAction(() => ajouterSlotCoach(${idx},0), this)">
        <div class="diete-bar"></div><span style="padding-left:8px;font-size:14px;font-weight:600;">${esc(r.nom)}</span><div class="diete-arrow">›</div>
      </div>${equivRows}`;
    }).join('');
    return `
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">${esc(dc ? dc.nom : '')} — quel repas ?</div>
      ${rows || '<div style="font-size:13px;color:var(--muted);">Aucun repas trouvé.</div>'}
      <button class="sp-ann" onclick="_dJournalAjoutEtape='coach-dietes';setPage('diete')" style="width:100%;margin-top:10px;padding:10px;background:transparent;border:none;color:#8892a4;font-size:13px;cursor:pointer;">‹ Retour</button>`;
  }
  if (_dJournalAjoutEtape === 'menu') {
    const rows = _menusSauves().map(m => `
      <div class="diete-item" onclick="_guardAction(() => ajouterSlotMenu('${m.menuId}'), this)">
        <div class="diete-bar"></div><span style="padding-left:8px;font-size:14px;font-weight:600;">${esc(m.nom)}</span><div class="diete-arrow">›</div>
      </div>`).join('');
    return `
      <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Quel menu ?</div>
      ${rows || '<div style="font-size:13px;color:var(--muted);">Aucun menu créé. Va dans "Mes menus" pour en créer un.</div>'}
      <button class="sp-ann" onclick="_dJournalAjoutEtape=_dJournalAppendMode?'compose':'choix';setPage('diete')" style="width:100%;margin-top:10px;padding:10px;background:transparent;border:none;color:#8892a4;font-size:13px;cursor:pointer;">‹ Retour</button>`;
  }
  return '';
}

// Compose un repas à la volée pour un slot du journal (plusieurs aliments de la
// base coach+communauté, ajoutés un par un) sans passer par la création préalable
// d'un menu dans la bibliothèque. Réutilise creerMenu() en coulisses (même stockage
// que "Mes menus", auto-nommé si le client ne donne pas de nom) pour ne pas dupliquer
// la logique de résolution des slots — seul le nom par défaut change.
function ouvrirComposeJournal() {
  // Pré-remplit la cible depuis le repas correspondant de la diète cible du jour (si
  // définie) — évite d'avoir à la re-taper à la main alors qu'elle est déjà connue.
  let cible = { cals: null, prot: null, glu: null, lip: null };
  const cibleJour = _cibleJournalActuelle();
  if (cibleJour && _dJournalSlotEnEdition) {
    const repasCible = cibleJour.repas[_dJournalSlotEnEdition - 1];
    if (repasCible) {
      const sc = _sommeAliments(repasCible.aliments);
      cible = { cals: Math.round(sc.cals), prot: Math.round(sc.prot), glu: Math.round(sc.glu), lip: Math.round(sc.lip) };
    }
  }
  _dMenuDraft = { nom: '', aliments: [], cible, menuIdEdition: null };
  _dJournalAppendMode = false;
  _dJournalAjoutEtape = 'compose';
  setPage('diete');
}

// Rouvre un repas déjà rempli (type 'menu' uniquement — un repas du coach n'est jamais
// modifiable, seule sa suppression est possible) pour changer ses aliments/dosages. Réutilise
// l'écran "Composer" avec _dMenuDraft.menuIdEdition renseigné ; confirmerComposeJournal()
// bascule alors sur modifierMenu() au lieu de creerMenu().
function ouvrirModificationSlotJournal(slotNum) {
  const slotReel = (_dJournal||[]).find(s => s.date === _dJournalDateOuverte && s.slot === slotNum && s.type === 'menu');
  if (!slotReel) return;
  const m = (_dMenus||[]).find(mm => mm.menuId === slotReel.ref);
  if (!m) return;
  let cible = { cals: null, prot: null, glu: null, lip: null };
  const cibleJour = _cibleJournalActuelle();
  if (cibleJour) {
    const repasCible = cibleJour.repas[slotNum - 1];
    if (repasCible) {
      const sc = _sommeAliments(repasCible.aliments);
      cible = { cals: Math.round(sc.cals), prot: Math.round(sc.prot), glu: Math.round(sc.glu), lip: Math.round(sc.lip) };
    }
  }
  _dMenuDraft = {
    nom: m.nom,
    aliments: m.aliments.map(a => ({ nom:a.nom, quantite:a.quantite, kcal:a.kcal, prot:a.prot, glu:a.glu, sucres:a.sucres, fibres:a.fibres, lip:a.lip, ags:a.ags })),
    cible, menuIdEdition: m.menuId
  };
  _dJournalSlotEnEdition = slotNum;
  _dJournalAppendMode = false;
  _dJournalAjoutEtape = 'compose';
  setPage('diete');
}

// "+ Ajouter des aliments à ce repas" — dispo sur TOUT repas déjà rempli, qu'il vienne d'une
// diète du coach ou d'un menu enregistré ("j'ai pris ce repas mais j'ai mangé autre chose en
// plus", "j'ai pris ce menu fois deux"...). Préremplit le compose avec le contenu ACTUEL résolu
// du repas (_snapshotAlimentsSlot) puis laisse ajouter d'autres aliments par-dessus.
// Sauvegarder crée systématiquement un NOUVEAU menu privé (jamais de modification de la diète
// du coach ni du menu partagé d'origine — un "repas + extra" est propre à ce jour précis) et
// remplace le slot (_remplaceSlot, lu par confirmerComposeJournal) pour pointer dessus.
function ouvrirAjoutExtraJournal(slotNum) {
  const slotReel = (_dJournal||[]).find(s => s.date === _dJournalDateOuverte && s.slot === slotNum && s.type !== 'cible');
  if (!slotReel) return;
  const aliments = _snapshotAlimentsSlot(slotReel);
  let cible = { cals: null, prot: null, glu: null, lip: null };
  const cibleJour = _cibleJournalActuelle();
  if (cibleJour) {
    const repasCible = cibleJour.repas[slotNum - 1];
    if (repasCible) {
      const sc = _sommeAliments(repasCible.aliments);
      cible = { cals: Math.round(sc.cals), prot: Math.round(sc.prot), glu: Math.round(sc.glu), lip: Math.round(sc.lip) };
    }
  }
  _dMenuDraft = { nom: slotReel.label, aliments, cible, menuIdEdition: null, _remplaceSlot: slotReel.ligne };
  _dJournalSlotEnEdition = slotNum;
  _dJournalAppendMode = false;
  _dJournalAjoutEtape = 'compose';
  setPage('diete');
}

function annulerComposeJournal() {
  _dQuickEdit = false;
  const enEdition = !!(_dMenuDraft && (_dMenuDraft.menuIdEdition || _dMenuDraft._remplaceSlot));
  _dMenuDraft = null;
  _dJournalAppendMode = false;
  _dJournalAjoutEtape = enEdition ? null : 'choix';
  if (enEdition) _dJournalSlotEnEdition = null;
  setPage('diete');
}

function renderJournalCompose() {
  const d = _dMenuDraft;
  const enEdition = !!(d.menuIdEdition || d._remplaceSlot);
  const s = _sommeAliments(d.aliments);
  const lignes = d.aliments.map((a, i) => `
    <div class="sp-al" onclick="ouvrirModifQuantiteDraft(${i})" style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);cursor:pointer;">
      <div style="min-width:0;">
        <div style="font-size:14px;">${esc(a.nom)}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:1px;">${a.quantite}g · ${Math.round(a.kcal)} kcal</div>
      </div>
      <button class="sp-ico" onclick="event.stopPropagation();retirerAlimentDraft(${i})" style="background:transparent;border:none;color:#8892a4;font-size:16px;padding:4px 8px;cursor:pointer;line-height:1;">✕</button>
    </div>`).join('');

  return `<div id="app">
    ${renderHeader(enEdition ? 'Modifier le repas' : 'Composer un repas', _dJournalDateOuverte, false)}
    <div class="page${_dSp()}">
      <button class="btn-secondary" onclick="annulerComposeJournal()" style="margin-bottom:12px;">← Annuler</button>
      <div class="card">
        <div class="sp-lab" style="font-size:11px;color:#8892a4;margin-bottom:6px;">NOM DU REPAS (optionnel)</div>
        <input class="sp-txt" id="dComposeNom" type="text" value="${esc(d.nom)}" placeholder="ex: Repas libre" oninput="_dMenuDraft.nom=this.value"
          style="width:100%;padding:12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;margin-bottom:14px;">
        ${_renderCibleAffichage()}
        ${d.aliments.length ? lignes : '<div style="font-size:13px;color:var(--muted);text-align:center;padding:8px 0;">Aucun aliment ajouté. Tape sur un aliment ajouté pour changer sa quantité.</div>'}
        ${d.aliments.length ? `<div class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;margin-top:10px;padding-top:10px;border-top:1px solid #a78bfa;">
          <div><span style="font-size:14px;font-weight:600;">${Math.round(s.cals)}</span><div class="macro-label">KCAL</div></div>
          <div><span style="font-size:14px;font-weight:600;color:#378ADD;">${Math.round(s.prot)}</span><div class="macro-label">PROT</div></div>
          <div><span style="font-size:14px;font-weight:600;color:var(--green);">${Math.round(s.glu)}</span><div class="macro-label">GLU</div></div>
          <div><span style="font-size:14px;font-weight:600;color:#D85A30;">${Math.round(s.lip)}</span><div class="macro-label">LIP</div></div>
        </div>` : ''}
        <div class="sp-lab" style="margin-top:${d.aliments.length?'12px':'8px'};font-size:11px;color:#8892a4;margin-bottom:6px;">AJOUTER AU REPAS</div>
        <button class="sp-act" onclick="_dJournalAppendMode=true;_dJournalAjoutEtape='coach-dietes';setPage('diete')" style="width:100%;padding:11px;background:#2d3142;border:none;border-radius:10px;color:#a78bfa;font-size:13.5px;font-weight:700;cursor:pointer;margin-bottom:6px;">${_emo('📋 ')}Un repas de ma diète</button>
        <button class="sp-act" onclick="_dJournalAppendMode=true;_dJournalAjoutEtape='menu';setPage('diete')" style="width:100%;padding:11px;background:#2d3142;border:none;border-radius:10px;color:#a78bfa;font-size:13.5px;font-weight:700;cursor:pointer;margin-bottom:6px;">${_emo('🍽️ ')}Un de mes menus</button>
        <button class="sp-act" onclick="ouvrirAjoutAliment()" style="width:100%;padding:11px;background:#2d3142;border:none;border-radius:10px;color:#a78bfa;font-size:13.5px;font-weight:700;cursor:pointer;">${_emo('🥗 ')}Un aliment</button>
      </div>
      ${(!d.menuIdEdition || ((_dMenus||[]).find(mm => mm.menuId === d.menuIdEdition) || {}).temp) ? `<label style="display:flex;align-items:center;gap:10px;margin-top:12px;font-size:13.5px;color:#e8eaf0;cursor:pointer;">
        <input type="checkbox" id="dComposeSauver" ${d.sauver ? 'checked' : ''} onchange="_dMenuDraft.sauver=this.checked" style="width:20px;height:20px;accent-color:#a78bfa;">
        <span>${_emo('💾 ')}Enregistrer ce repas dans « Mes menus »</span>
      </label>` : ''}
      <button class="sp-go" onclick="_guardAction(confirmerComposeJournal, this)" style="width:100%;margin-top:12px;padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">${enEdition ? 'Enregistrer les modifications' : 'Ajouter au journal'}</button>
    </div>
    ${renderNavBar('diete')}
  </div>`;
}

async function confirmerComposeJournal() {
  if (!_dMenuDraft.aliments.length) { showToast('Ajoute au moins un aliment.', '#c0392b'); return; }
  const slot = _dJournalSlotEnEdition;
  const nom = (document.getElementById('dComposeNom').value || '').trim() || ('Repas ' + slot + ' du ' + _dJournalDateOuverte);
  const menuEdite = _dMenuDraft.menuIdEdition ? (_dMenus||[]).find(mm => mm.menuId === _dMenuDraft.menuIdEdition) : null;
  const resteTemp = menuEdite ? (menuEdite.temp && !_dMenuDraft.sauver) : !_dMenuDraft.sauver;
  const nomStocke = resteTemp ? _MENU_TEMP_MARK + nom : nom;
  try {
    if (_dMenuDraft.menuIdEdition) {
      const res = await _apiModifierMenu(_dMenuDraft.menuIdEdition, nomStocke, _dMenuDraft.aliments);
      if (!res || !res.ok) { showToast('Erreur lors de la modification.', '#c0392b'); return; }
      // Le Label affiché dans le journal est une copie figée au moment de l'ajout — si le nom
      // a changé, on rafraîchit la ligne du slot (slot explicite désormais, donc sûr de
      // supprimer/réinsérer sans perdre sa position).
      const slotActuel = (_dJournal||[]).find(s => s.date === _dJournalDateOuverte && s.slot === slot && s.type === 'menu');
      if (slotActuel && slotActuel.label !== nom) {
        await _apiSupprimerSlotJournal(slotActuel.ligne);
        await _apiAjouterSlotJournal(_dJournalDateOuverte, slot, 'menu', _dMenuDraft.menuIdEdition, nom);
      }
    } else {
      const res = await _apiCreerMenu(nomStocke, _dMenuDraft.aliments);
      if (!res || !res.ok) { showToast('Erreur lors de la création.', '#c0392b'); return; }
      // "+ Ajouter des aliments à ce repas" (ouvrirAjoutExtraJournal) : le slot est déjà rempli
      // (coach ou menu) — on le supprime d'abord pour laisser la place au nouveau menu privé
      // "photo + extra" qui le remplace, sans jamais toucher à l'original (diète coach ou menu
      // partagé).
      if (_dMenuDraft._remplaceSlot) await _apiSupprimerSlotJournal(_dMenuDraft._remplaceSlot);
      const res2 = await _apiAjouterSlotJournal(_dJournalDateOuverte, slot, 'menu', res.menuId, nom);
      if (!res2 || !res2.ok) { showToast(res2 && res2.erreur === 'slot_deja_rempli' ? 'Ce repas est déjà rempli.' : 'Erreur.', '#c0392b'); return; }
    }
    _dMenus = await _apiListerMenus();
    _dJournal = await _apiListerJournal();
    _dMenuDraft = null;
    _dJournalAjoutEtape = null;
    _dJournalSlotEnEdition = null;
    setPage('diete');
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function choisirDieteJournal(d) {
  setPage('diete-loading');
  _dJournalDerniereErreur = null;
  try {
    const refKey = _refKeyForDiete(d);
    const detail = await _resoudreDieteDetail(refKey);
    _dJournalDieteChoisie = { refKey, nom: d.nom, repas: detail.repas || [] };
    _dJournalAjoutEtape = 'coach-repas';
  } catch(e) {
    _dJournalDerniereErreur = e.message;
    showToast('Erreur : ' + e.message, '#c0392b');
  }
  setPage('diete');
}

async function ajouterSlotCoach(idx, vi) {
  vi = vi || 0;
  const dc = _dJournalDieteChoisie;
  const r = dc && dc.repas[idx];
  if (!r) return;
  const variant = vi ? (r.equivalences || [])[vi - 1] : null;
  if (vi && !variant) return;
  // Mode ajout (depuis l'écran Composer, "+ Ajouter un repas de ma diète") : on empile les
  // aliments de ce repas dans le draft en cours au lieu d'écrire directement le slot — la diète
  // du coach n'est jamais modifiée, seul le draft (futur menu privé) grandit.
  if (_dJournalAppendMode) {
    const aliments = _normaliserAliments((variant ? variant.aliments : r.aliments) || []);
    _dMenuDraft.aliments = _dMenuDraft.aliments.concat(aliments);
    _dJournalAppendMode = false;
    _dJournalAjoutEtape = 'compose';
    _dJournalDieteChoisie = null;
    setPage('diete');
    return;
  }
  const ref = 'sb|' + dc.refKey.id + '|' + idx + '|' + vi;
  const label = (variant ? variant.nom : r.nom) + ' · ' + dc.nom;
  const slot = _dJournalSlotEnEdition;
  try {
    const res = await _apiAjouterSlotJournal(_dJournalDateOuverte, slot, 'coach', ref, label);
    if (!res || !res.ok) { showToast(res && res.erreur === 'slot_deja_rempli' ? 'Ce repas est déjà rempli.' : 'Erreur.', '#c0392b'); return; }
    _dJournal = await _apiListerJournal();
    _dJournalAjoutEtape = null;
    _dJournalSlotEnEdition = null;
    _dJournalDieteChoisie = null;
    setPage('diete');
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function ajouterSlotMenu(menuId) {
  const m = (_dMenus||[]).find(mm => mm.menuId === menuId);
  if (!m) return;
  // Mode ajout (depuis l'écran Composer, "+ Ajouter un de mes menus") : empile les aliments de
  // ce menu dans le draft en cours ("ce menu fois deux", menu + extra...) sans jamais modifier
  // le menu partagé d'origine dans "Mes menus".
  if (_dJournalAppendMode) {
    _dMenuDraft.aliments = _dMenuDraft.aliments.concat(_normaliserAliments(m.aliments));
    _dJournalAppendMode = false;
    _dJournalAjoutEtape = 'compose';
    setPage('diete');
    return;
  }
  const slot = _dJournalSlotEnEdition;
  try {
    const res = await _apiAjouterSlotJournal(_dJournalDateOuverte, slot, 'menu', menuId, m.nom);
    if (!res || !res.ok) { showToast(res && res.erreur === 'slot_deja_rempli' ? 'Ce repas est déjà rempli.' : 'Erreur.', '#c0392b'); return; }
    _dJournal = await _apiListerJournal();
    _dJournalAjoutEtape = null;
    _dJournalSlotEnEdition = null;
    setPage('diete');
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function supprimerSlotJournalClient(ligne) {
  try {
    await _apiSupprimerSlotJournal(ligne);
    _dJournal = await _apiListerJournal();
    setPage('diete');
  } catch(e) {}
}

// ── Modale de recherche/ajout/création d'aliment (alimente _dMenuDraft) ──────

// Scan rapide « envoyer un aliment au coach » : directement la caméra, puis la fiche à vérifier ; ne touche à aucun repas/menu.
let _dEnvoiCoach = false;
async function ouvrirEnvoiAlimentCoach() {
  _dEnvoiCoach = true;
  _dAjoutSelection = null; _dModifIndex = null;
  if (!_dBaseAliments) { try { _dBaseAliments = await _apiChargerBaseAliments(); } catch(e) { _dBaseAliments = { coach: [], communaute: [] }; } }
  ouvrirScanCodeBarre();
}

async function ouvrirAjoutAliment() {
  _dEnvoiCoach = false;
  _dAjoutEtape = 'recherche';
  _dAjoutSelection = null;
  _dModifIndex = null;
  if (!_dBaseAliments || !_dAlimentsRecents) {
    _afficherModalAjout(true);
    try { _dBaseAliments = _dBaseAliments || await _apiChargerBaseAliments(); } catch(e) { _dBaseAliments = _dBaseAliments || { coach: [], communaute: [] }; }
    try { _dAlimentsRecents = await _apiChargerAlimentsRecents(); } catch(e) { _dAlimentsRecents = []; }
  }
  _afficherModalAjout(false);
}

function _tousLesAliments() {
  const b = _dBaseAliments || { coach: [], communaute: [], ciqual: [] };
  // un aliment communautaire déjà repris dans la base coach (même nom) n'apparaît qu'une fois
  const nomsCoach = new Set((b.coach || []).map(a => a.nom.toLowerCase()));
  return (b.coach || []).concat((b.communaute || []).filter(a => !nomsCoach.has(a.nom.toLowerCase()))).concat(b.ciqual || []);
}

function _rechercherAlimentsLocal(query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const matches = _tousLesAliments().filter(a => a.nom.toLowerCase().includes(q));
  matches.sort((a, b) => {
    const aStarts = a.nom.toLowerCase().startsWith(q), bStarts = b.nom.toLowerCase().startsWith(q);
    if (aStarts !== bStarts) return aStarts ? -1 : 1;
    return a.nom.localeCompare(b.nom, 'fr');
  });
  return matches.slice(0, 20);
}

function onRechercheAlimentInput(val) {
  const cont = document.getElementById('dAjoutResultats');
  if (cont) cont.innerHTML = renderResultatsAliments(val);
}

function _renderLigneAliment(a) {
  const badge = a.source === 'coach'
    ? '<span class="sp-bdg" style="font-size:9px;font-weight:700;color:#378ADD;background:#378ADD18;border:1px solid #378ADD44;border-radius:4px;padding:1px 5px;">' + _emo('🧑‍🍳 ') + 'base</span>'
    : a.source === 'ciqual'
    ? '<span class="sp-bdg" style="font-size:9px;font-weight:700;color:#1D9E75;background:#1D9E7518;border:1px solid #1D9E7544;border-radius:4px;padding:1px 5px;">' + _emo('🇫🇷 ') + 'CIQUAL</span>'
    : `<span class="sp-bdg" style="font-size:9px;font-weight:700;color:#a78bfa;background:#a78bfa18;border:1px solid #a78bfa44;border-radius:4px;padding:1px 5px;">${_emo('👥 ')}communauté${a.valide ? '' : ' · non validé'}</span>`;
  return `<div class="sp-al" onclick="selectionnerAliment('${a.nom.replace(/'/g,"\\'")}','${a.source}')" style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border);cursor:pointer;">
    <div style="min-width:0;">
      <div style="font-size:14px;">${esc(a.nom)}</div>
      <div style="margin-top:3px;">${badge}</div>
    </div>
    <div style="font-size:12px;color:var(--muted);white-space:nowrap;margin-left:10px;">${Math.round(a.kcal*100)} kcal/100g</div>
  </div>`;
}

// Liste vide (pas encore de recherche tapée) : propose les aliments récemment
// utilisés par CE client plutôt qu'un simple placeholder — évite de re-scanner/
// re-chercher les mêmes aliments à chaque repas (recette perso, pas partagée :
// contrairement au cache code-barres aliments_communaute, la récence d'usage
// n'a de sens qu'individuellement).
function _renderAlimentsRecents() {
  const recents = (_dAlimentsRecents || [])
    .map(r => _tousLesAliments().find(a => a.nom === r.aliment_nom && a.source === r.aliment_source))
    .filter(Boolean);
  if (!recents.length) return '<div style="font-size:12px;color:var(--muted);text-align:center;padding:12px 0;">Tape le nom d\'un aliment…</div>';
  return `<div class="sp-lab" style="font-size:10px;font-weight:600;color:#8892a4;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">Récemment utilisés</div>${recents.map(_renderLigneAliment).join('')}`;
}

function renderResultatsAliments(query) {
  const q = (query || '').trim();
  if (!q) return _renderAlimentsRecents();
  const results = _rechercherAlimentsLocal(q);
  const rowsHtml = results.map(_renderLigneAliment).join('');
  const creerBtn = `<button class="sp-act" onclick="_dCreationPrefill=null;_dCreationOffInfo=null;_dCreationCodeBarre=null;ouvrirCreationAliment('${q.replace(/'/g,"\\'")}')" style="width:100%;margin-top:10px;padding:10px;background:#2d3142;border:none;border-radius:8px;color:#a78bfa;font-size:13px;font-weight:600;cursor:pointer;">+ Créer "${esc(q)}" comme nouvel aliment</button>`;
  if (results.length === 0) {
    return `<div style="font-size:12px;color:var(--muted);text-align:center;padding:12px 0;">Aucun résultat.</div>${creerBtn}`;
  }
  return rowsHtml + creerBtn;
}

function selectionnerAliment(nom, source) {
  const found = _tousLesAliments().find(a => a.nom === nom && a.source === source);
  if (!found) return;
  _dAjoutSelection = found;
  _dModifIndex = null;
  _dAjoutEtape = 'quantite';
  _afficherModalAjout(false);
}

// Ouvre la modale de quantité pré-remplie sur un aliment déjà présent dans le brouillon (menu
// ou repas en cours de construction), pour changer son dosage sans le retirer/re-chercher.
// Les valeurs par gramme sont reconstituées en divisant les totaux stockés par la quantité —
// le brouillon ne garde que les totaux, pas le prix au gramme d'origine, mais la division
// reste exacte (pas d'arrondi accumulé, la quantité d'origine est toujours > 0).
// Tap sur un aliment d'un repas du journal : ouvre directement la quantité de cet aliment ; valider enregistre
// aussitôt (repas du coach → copie privée "photo + modif", la diète d'origine n'est jamais touchée).
function ouvrirQuantiteRapide(slotNum, index) {
  const slotReel = (_dJournal||[]).find(s => s.date === _dJournalDateOuverte && s.slot === slotNum && s.type !== 'cible');
  if (!slotReel) return;
  if (slotReel.type === 'menu') ouvrirModificationSlotJournal(slotNum); else ouvrirAjoutExtraJournal(slotNum);
  if (!_dMenuDraft) return;
  _dQuickEdit = true;
  ouvrirModifQuantiteDraft(index);
}

function ouvrirModifQuantiteDraft(index) {
  const item = _dMenuDraft.aliments[index];
  if (!item) return;
  const q = item.quantite;
  _dAjoutSelection = {
    nom: item.nom, kcal: item.kcal/q, prot: item.prot/q, glu: item.glu/q,
    sucres: item.sucres/q, fibres: item.fibres/q, lip: item.lip/q, ags: item.ags/q
  };
  const base = _tousLesAliments().find(x => x.nom === item.nom && x.portionG);
  if (base) { _dAjoutSelection.portionG = base.portionG; _dAjoutSelection.portionNom = base.portionNom; }
  _dModifIndex = index;
  _dAjoutEtape = 'quantite';
  _afficherModalAjout(false);
}

function renderModalAjoutQuantite() {
  const a = _dAjoutSelection;
  const enEdition = _dModifIndex != null;
  const qteInitiale = enEdition ? _dMenuDraft.aliments[_dModifIndex].quantite : '';
  _dQteMode = 'g'; setTimeout(_dQteMajUi, 0);
  const aDetail = a.sucres !== null; // base coach = pas de détail sucres/fibres/AGS
  return `
    <div class="sp-lab" style="font-size:11px;font-weight:600;color:#555e7a;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">${enEdition ? 'Modifier' : 'Ajouter'}</div>
    <div class="sp-h1" style="font-size:18px;font-weight:700;color:#f0f2ff;margin-bottom:16px;">${esc(a.nom)}</div>
    <div style="margin-bottom:16px;">
      ${a.portionG ? `<div style="display:flex;gap:6px;margin-bottom:8px;">
        <button id="dQteModeG" onclick="_dQteChoisirMode('g')" style="flex:1;padding:8px;border-radius:8px;border:1px solid #2d3142;font-size:13px;font-weight:600;cursor:pointer;"></button>
        <button id="dQteModeP" onclick="_dQteChoisirMode('p')" style="flex:1;padding:8px;border-radius:8px;border:1px solid #2d3142;font-size:13px;font-weight:600;cursor:pointer;"></button></div>` : ''}
      <div id="dQteLabel" class="sp-lab" style="font-size:11px;color:#8892a4;margin-bottom:6px;">QUANTITÉ (g)</div>
      <input id="dAjoutQte" type="text" inputmode="decimal" placeholder="ex: 100" value="${qteInitiale}" oninput="_majPreviewAjout()"
        style="width:100%;padding:12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;">
    </div>
    <div id="dQteEquiv" style="font-size:12px;color:#a8b0c8;text-align:right;margin:-10px 0 8px;min-height:14px;"></div>
    <div id="dAjoutPreview" class="sp-mac" style="display:flex;justify-content:space-around;text-align:center;padding:12px 0;background:#0f1117;border-radius:10px;">
      <div><span style="font-size:14px;font-weight:600;">0</span><div class="macro-label">KCAL</div></div>
      <div><span style="font-size:14px;font-weight:600;color:#378ADD;">0</span><div class="macro-label">PROT</div></div>
      <div><span style="font-size:14px;font-weight:600;color:var(--green);">0</span><div class="macro-label">GLU</div></div>
      <div><span style="font-size:14px;font-weight:600;color:#D85A30;">0</span><div class="macro-label">LIP</div></div>
    </div>
    <div id="dAjoutPreviewDetail" style="font-size:11px;color:var(--muted);text-align:center;margin:8px 0 20px;">${aDetail ? 'dont sucres <span id="dPrevSucres">0</span>g · fibres <span id="dPrevFibres">0</span>g · dont AGS <span id="dPrevAgs">0</span>g' : ''}</div>
    <button class="sp-go" onclick="_guardAction(confirmerAjoutAliment, this)" style="width:100%;padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">${enEdition ? 'Enregistrer' : 'Ajouter'}</button>
    ${enEdition ? `<button class="sp-ann" onclick="_guardAction(supprimerAlimentDraftDepuisModal, this)" style="width:100%;margin-top:8px;padding:12px;background:transparent;border:none;color:#e05252;font-size:14px;cursor:pointer;">Supprimer cet aliment</button>` : ''}
    <button class="sp-act" onclick="_dQuickEdit=false;_dAjoutEtape='recherche';_dModifIndex=null;_afficherModalAjout(false);" style="width:100%;margin-top:8px;padding:12px;background:#2d3142;border:none;border-radius:12px;color:#8892a4;font-size:14px;cursor:pointer;">‹ Retour</button>`;
}

// Mode de saisie de la quantité : 'g' (grammes) ou 'p' (portions, converties en grammes via a.portionG — le stockage reste en grammes).
let _dQteMode = 'g';
function _dQteGrammes() {
  const a = _dAjoutSelection;
  const v = parseFloat(((document.getElementById('dAjoutQte')||{}).value || '').replace(',', '.')) || 0;
  return (_dQteMode === 'p' && a && a.portionG) ? v * a.portionG : v;
}
function _dQteChoisirMode(m) {
  const a = _dAjoutSelection, inp = document.getElementById('dAjoutQte');
  if (!a || !a.portionG || !inp || m === _dQteMode) return;
  const g = _dQteGrammes();
  _dQteMode = m;
  inp.value = g ? String(m === 'p' ? Math.round(g / a.portionG * 10) / 10 : Math.round(g)) : '';
  _dQteMajUi();
  _majPreviewAjout();
}
function _dQteMajUi() {
  const a = _dAjoutSelection; if (!a) return;
  const nom = a.portionNom || 'portion';
  const bg = document.getElementById('dQteModeG'), bp = document.getElementById('dQteModeP'), lab = document.getElementById('dQteLabel'), inp = document.getElementById('dAjoutQte');
  if (bg && bp) {
    bg.textContent = 'Grammes'; bp.textContent = nom.charAt(0).toUpperCase() + nom.slice(1) + 's (≈ ' + a.portionG + ' g)';
    const on = 'background:#6d3fd6;color:#fff;', off = 'background:#0f1117;color:#8892a4;';
    bg.className = _dQteMode === 'g' ? 'on' : ''; bp.className = _dQteMode === 'p' ? 'on' : '';
    bg.style.cssText += ';' + (_dQteMode === 'g' ? on : off); bp.style.cssText += ';' + (_dQteMode === 'p' ? on : off);
  }
  if (lab) lab.textContent = _dQteMode === 'p' ? 'NOMBRE DE ' + nom.toUpperCase() + 'S' : 'QUANTITÉ (g)';
  if (inp) inp.placeholder = _dQteMode === 'p' ? 'ex: 2' : 'ex: 100';
}

function _majPreviewAjout() {
  const a = _dAjoutSelection;
  const prev = document.getElementById('dAjoutPreview');
  if (!prev || !a) return;
  const qte = _dQteGrammes();
  const pg = document.getElementById('dQteEquiv');
  if (pg) pg.textContent = (_dQteMode === 'p' && qte) ? '≈ ' + Math.round(qte) + ' g' : '';
  const vals = [Math.round(a.kcal*qte), Math.round(a.prot*qte), Math.round(a.glu*qte), Math.round(a.lip*qte)];
  prev.querySelectorAll('span').forEach((s, i) => { s.textContent = vals[i]; });
  if (a.sucres !== null) {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = Math.round(v*qte); };
    set('dPrevSucres', a.sucres); set('dPrevFibres', a.fibres); set('dPrevAgs', a.ags);
  }
}

function confirmerAjoutAliment() {
  const a = _dAjoutSelection;
  const qte = Math.round(_dQteGrammes() * 10) / 10;
  if (!a || qte <= 0 || !_dMenuDraft) return;
  const item = {
    nom: a.nom, quantite: qte, kcal: a.kcal*qte, prot: a.prot*qte, glu: a.glu*qte,
    sucres: (a.sucres||0)*qte, fibres: (a.fibres||0)*qte, lip: a.lip*qte, ags: (a.ags||0)*qte
  };
  if (_dModifIndex != null) { _dMenuDraft.aliments[_dModifIndex] = item; _dModifIndex = null; }
  else { _dMenuDraft.aliments.push(item); }
  // Fire-and-forget : alimente la liste "récemment utilisés" pour la prochaine
  // ouverture du picker. a.source est absent en édition de quantité (pas une
  // vraie nouvelle sélection) — sbEnregistrerAlimentRecent ignore ce cas.
  if (a.source) {
    _apiEnregistrerAlimentRecent(a.nom, a.source).catch(() => {});
    if (!_dAlimentsRecents) _dAlimentsRecents = [];
    _dAlimentsRecents = [{ aliment_nom: a.nom, aliment_source: a.source }, ..._dAlimentsRecents.filter(r => !(r.aliment_nom === a.nom && r.aliment_source === a.source))].slice(0, 8);
  }
  const modal = document.getElementById('modalAjoutAliment');
  if (modal) modal.remove();
  setPage('diete');
  if (_dQuickEdit) { _dQuickEdit = false; confirmerComposeJournal(); }
}

function supprimerAlimentDraftDepuisModal() {
  const rapide = _dQuickEdit; _dQuickEdit = false;
  if (_dModifIndex != null) { _dMenuDraft.aliments.splice(_dModifIndex, 1); _dModifIndex = null; }
  const modal = document.getElementById('modalAjoutAliment');
  if (modal) modal.remove();
  setPage('diete');
  if (rapide && _dMenuDraft.aliments.length) confirmerComposeJournal();
}

// ── Scan code-barres (Open Food Facts) ────────────────────────────────────────
// Lib de décodage caméra chargée en lazy (CDN, comme Firebase déjà chargé ailleurs) —
// iOS Safari n'a pas de BarcodeDetector natif. Si le code-barres correspond déjà à un
// aliment de la base (coach ou communauté, via son champ codeBarre), on saute directement
// à la sélection ; sinon on interroge Open Food Facts (CORS ouvert, pas de proxy GAS) pour
// préremplir le formulaire de création existant — pas d'import en masse, la base communauté
// grossit organiquement au fil des scans confirmés par les clients.
async function ouvrirScanCodeBarre() {
  _dAjoutEtape = 'scan';
  _dScanTraitementEnCours = false;
  _afficherModalAjout(false);
  try {
    await _chargerLibScan();
    _demarrerScan();
  } catch(e) {
    showToast('Scanner indisponible.', '#c0392b');
    _dAjoutEtape = 'recherche';
    _afficherModalAjout(false);
  }
}

function _chargerLibScan() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (_dScanLibPromise) return _dScanLibPromise;
  _dScanLibPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
    s.onload = () => resolve();
    s.onerror = () => { _dScanLibPromise = null; reject(new Error('lib_scan_indisponible')); };
    document.head.appendChild(s);
  });
  return _dScanLibPromise;
}

function renderModalAjoutScan() {
  return `
    <div class="sp-lab" style="font-size:11px;font-weight:600;color:#555e7a;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Scanner un code-barres</div>
    <div id="dScanViewport" style="width:100%;border-radius:12px;overflow:hidden;background:#000;min-height:260px;"></div>
    <div id="dScanElapsed" style="font-size:12px;color:var(--muted);text-align:center;margin:12px 0;display:flex;align-items:center;justify-content:center;gap:6px;"><span class="spin" style="width:12px;height:12px;border-width:2px;"></span> Recherche en cours…</div>
    <div style="display:flex;gap:8px;margin-bottom:12px;">
      <input id="dScanManuelInput" type="text" inputmode="numeric" placeholder="Ou saisis le code-barres…" onkeydown="if(event.key==='Enter')_rechercherCodeBarreManuel();" style="flex:1;padding:11px 12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;">
      <button class="sp-act" onclick="_rechercherCodeBarreManuel()" style="padding:0 16px;background:#2d3142;border:none;border-radius:10px;color:#e8eaf0;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;">Rechercher</button>
    </div>
    <button class="sp-act" onclick="_dAjoutEtape='recherche';_afficherModalAjout(false);" style="width:100%;padding:12px;background:#2d3142;border:none;border-radius:12px;color:#8892a4;font-size:14px;cursor:pointer;">Annuler</button>`;
}

async function _demarrerScan() {
  if (_dAjoutEtape !== 'scan') return; // l'utilisateur a déjà quitté l'écran pendant le chargement de la lib
  // Attend la libération complète de la caméra d'un éventuel scan précédent avant d'en ouvrir
  // un nouveau. _arreterScan() met _dScanInstance à null de façon SYNCHRONE mais stop() de la
  // lib est asynchrone (libération réelle de la caméra) — sans cette attente, un 2e scan pouvait
  // démarrer une nouvelle capture caméra avant que la précédente soit relâchée (flux vidéo
  // dédoublé façon "miroir"), et l'ancienne boucle de décodage, jamais vraiment arrêtée,
  // redéclenchait onScanSuccess seule au scan suivant avec le dernier code déjà lu (3e scan
  // "reconnaissant" un produit instantanément sans rien scanner).
  await _arreterScan();
  if (_dAjoutEtape !== 'scan') return; // ré-vérifier après l'attente (écran changé entre temps)
  const el = document.getElementById('dScanViewport');
  if (!el || !window.Html5Qrcode) return;
  _dScanInstance = new Html5Qrcode('dScanViewport');
  const formats = [Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.EAN_8, Html5QrcodeSupportedFormats.UPC_A, Html5QrcodeSupportedFormats.UPC_E];
  // fps relevé 10→15 (décodage plus fréquent = détection plus rapide) et
  // qrbox élargi (280x160, un code-barres est large et bas, une boîte plus
  // proche de son ratio réel laisse plus de marge d'alignement).
  // La contrainte "advanced: [{focusMode:'continuous'}]" a été retirée : elle
  // faisait échouer getUserMedia (caméra totalement inaccessible) sur les
  // appareils du coach — regression constatée juste après son ajout. La
  // demande d'autofocus continu n'était qu'un bonus, la fiabilité prime.
  _dScanInstance.start(
    { facingMode: 'environment' },
    { fps: 20, qrbox: (w, h) => ({ width: Math.floor(w * 0.92), height: Math.max(110, Math.min(170, Math.floor(h * 0.5))) }), formatsToSupport: formats,
      videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      experimentalFeatures: { useBarCodeDetectorIfSupported: true } },
    onScanSuccess
  )
    .then(() => { _demarrerCompteurScan(); })
    .catch(() => {
      showToast('Impossible d\'accéder à la caméra.', '#c0392b');
      _dAjoutEtape = 'recherche';
      _afficherModalAjout(false);
    });
}

// Feedback "Recherche en cours… Xs" — sans ça rien à l'écran n'indique que le scan tourne
// activement pendant les quelques secondes (parfois beaucoup plus, certains codes-barres se
// décodent mal en vidéo continue — éclairage, courbure de l'emballage, étiquette usée) où le
// décodeur cherche encore, ce qui donne l'impression trompeuse d'une app figée.
function _demarrerCompteurScan() {
  _dScanStartTs = Date.now();
  clearInterval(_dScanTimerInterval);
  _dScanTimerInterval = setInterval(() => {
    const el = document.getElementById('dScanElapsed');
    if (!el) return;
    const s = Math.floor((Date.now() - _dScanStartTs) / 1000);
    el.innerHTML = `<span class="spin" style="width:12px;height:12px;border-width:2px;"></span> Recherche en cours… ${s}s`;
  }, 1000);
}
function _arreterCompteurScan() {
  clearInterval(_dScanTimerInterval);
  _dScanTimerInterval = null;
}

async function onScanSuccess(codeBarre) {
  if (_dAjoutEtape !== 'scan' || _dScanTraitementEnCours) return; // ignore un 2e décodage pendant qu'on traite déjà le premier
  _dScanTraitementEnCours = true;
  // Feedback immédiat à l'instant de la détection — sinon le client reste à
  // viser la caméra en pensant que rien ne se passe (vécu), le temps que la
  // recherche locale/Open Food Facts se termine derrière.
  if (navigator.vibrate) navigator.vibrate(80);
  // La recherche Open Food Facts démarre tout de suite, en parallèle de l'animation de confirmation.
  if (!_tousLesAliments().find(a => a.codeBarre === codeBarre)) _offFetch(codeBarre).catch(() => {});
  const viewport = document.getElementById('dScanViewport');
  if (viewport) {
    viewport.style.position = 'relative';
    viewport.insertAdjacentHTML('beforeend', '<div style="position:absolute;inset:0;background:rgba(29,158,117,0.88);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#fff;"><div style="font-size:52px;line-height:1;">✓</div><div style="font-size:13px;font-weight:600;">Code lu — tu peux baisser le téléphone</div></div>');
    await new Promise(r => setTimeout(r, 250));
  }
  _arreterScan();
  await _traiterCodeBarre(codeBarre);
}

// Saisie manuelle du code-barres — toujours accessible pendant le scan (pas seulement après un
// échec) : les chiffres sont imprimés sous les barres et restent lisibles même quand la caméra
// n'arrive pas à décoder l'image (flou, courbure de l'emballage, étiquette usée, mauvais
// éclairage) — plus fiable et plus rapide qu'une nouvelle tentative de scan dans ce cas.
async function _rechercherCodeBarreManuel() {
  if (_dScanTraitementEnCours) return;
  const input = document.getElementById('dScanManuelInput');
  const code = ((input && input.value) || '').trim();
  if (!code) return;
  _dScanTraitementEnCours = true;
  _arreterScan();
  await _traiterCodeBarre(code);
}

// Logique de recherche partagée (scan auto + saisie manuelle) : match local d'abord (base coach
// ou communauté déjà indexée par code-barres), sinon Open Food Facts. Remet toujours
// _dScanTraitementEnCours à false en sortie (verrou anti double-traitement).
// Requête Open Food Facts : cache (mémoire + localStorage 30 jours — un produit déjà scanné est instantané), délai
// maximum de 8 s par essai et un 2e essai automatique (le service répond souvent 503 aux heures de pointe).
const _dOffMem = {};
function _offFetch(code) {
  if (_dOffMem[code]) return _dOffMem[code];
  try {
    const c = JSON.parse(localStorage.getItem('off_cache_' + code) || 'null');
    if (c && Date.now() - c.t < 30 * 864e5) return (_dOffMem[code] = Promise.resolve(c.d));
  } catch(e) {}
  const essai = async () => {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(code) + '.json?fields=product_name,nutriments,last_modified_t,brands,quantity,serving_quantity,serving_size', { signal: ctl.signal });
      if (!res.ok) throw new Error('off_' + res.status);
      return await res.json();
    } finally { clearTimeout(to); }
  };
  const p = (async () => {
    let d;
    try { d = await essai(); } catch(e) { await new Promise(r => setTimeout(r, 600)); d = await essai(); }
    if (d && d.status === 1) { try { localStorage.setItem('off_cache_' + code, JSON.stringify({ t: Date.now(), d })); } catch(e) {} }
    return d;
  })();
  _dOffMem[code] = p;
  p.catch(() => { delete _dOffMem[code]; });
  return p;
}

async function _traiterCodeBarre(codeBarre) {
  const local = _tousLesAliments().find(a => a.codeBarre === codeBarre);
  if (local && _dEnvoiCoach) {
    _dScanTraitementEnCours = false; _dEnvoiCoach = false; _arreterScan();
    const m = document.getElementById('modalAjoutAliment'); if (m) m.remove();
    showToast('Cet aliment est déjà dans la base ✓', '#1D9E75');
    return;
  }
  if (local) { _dScanTraitementEnCours = false; selectionnerAliment(local.nom, local.source); return; }
  _afficherModalAjout('produit');
  try {
    const data = await _offFetch(codeBarre);
    if (data && data.status === 1 && data.product) {
      const n = data.product.nutriments || {};
      // kcal : valeur kcal de la fiche, sinon dérivée des kJ (1 kcal = 4,184 kJ) — ne jamais retomber sur 0 si les kJ existent.
      const kj = n['energy-kj_100g'] != null ? n['energy-kj_100g'] : n['energy_100g'];
      const kcalFiche = n['energy-kcal_100g'] != null ? n['energy-kcal_100g'] : (kj != null ? kj / 4.184 : 0);
      _dCreationOffInfo = { maj: data.product.last_modified_t || null, marque: data.product.brands || '', qte: data.product.quantity || '' };
      _dCreationPrefill = {
        kcal100:   Math.round(kcalFiche * 10) / 10,
        prot100:   Math.round((n['proteins_100g'] || 0) * 10) / 10,
        glu100:    Math.round((n['carbohydrates_100g'] || 0) * 10) / 10,
        sucres100: Math.round((n['sugars_100g'] || 0) * 10) / 10,
        fibres100: Math.round((n['fiber_100g'] || 0) * 10) / 10,
        lip100:    Math.round((n['fat_100g'] || 0) * 10) / 10,
        ags100:    Math.round((n['saturated-fat_100g'] || 0) * 10) / 10
      };
      const sq = parseFloat(data.product.serving_quantity);
      if (sq > 0) { _dCreationPrefill.portionG = sq; _dCreationPrefill.portionNom = 'portion'; }
      _dCreationCodeBarre = codeBarre;
      ouvrirCreationAliment(data.product.product_name || '');
      setTimeout(_majCoherenceCrea, 0);
    } else {
      _dCreationPrefill = null;
      _dCreationCodeBarre = codeBarre;
      showToast('Aliment inconnu dans Open Food Facts — crée-le manuellement.', '#e0a030');
      ouvrirCreationAliment('');
    }
  } catch(e) {
    _dCreationPrefill = null;
    _dCreationCodeBarre = codeBarre;
    showToast('Erreur réseau, tu peux créer l\'aliment manuellement.', '#c0392b');
    ouvrirCreationAliment('');
  } finally {
    _dScanTraitementEnCours = false;
  }
}

function ouvrirCreationAliment(nomPrerempli) {
  _dCreationNomPrerempli = nomPrerempli || '';
  _dAjoutEtape = 'creation';
  _afficherModalAjout(false);
}

function renderModalAjoutCreation() {
  const pf = _dCreationPrefill || {};
  const v = n => (pf[n] != null ? pf[n] : '');
  return `
    <div class="sp-lab" style="font-size:11px;font-weight:600;color:#555e7a;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Nouvel aliment</div>
    <div style="font-size:13px;color:#8892a4;margin-bottom:16px;line-height:1.5;">L'aliment est <b>envoyé à ton coach</b> pour être intégré à la base. En attendant, il est utilisable par tous, marqué "non validé".${_dCreationCodeBarre ? ' Champs préremplis depuis Open Food Facts, à vérifier avant de valider.' : ''}</div>
    <div style="margin-bottom:12px;">
      <div class="sp-lab" style="font-size:11px;color:#8892a4;margin-bottom:6px;">NOM</div>
      <input id="dCreaNom" type="text" value="${esc(_dCreationNomPrerempli)}" placeholder="ex: Yaourt grec"
        style="width:100%;padding:12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;">
    </div>
    ${_dCreationCodeBarre && _dCreationOffInfo ? `<div style="font-size:11.5px;color:#a8b0c8;background:#161b2e;border-radius:8px;padding:8px 10px;margin-bottom:10px;line-height:1.45;">Fiche Open Food Facts${_dCreationOffInfo.marque ? ' · ' + esc(_dCreationOffInfo.marque) : ''}${_dCreationOffInfo.maj ? ' · modifiée le ' + new Date(_dCreationOffInfo.maj * 1000).toLocaleDateString('fr-FR') : ''}. Ces données sont saisies par des contributeurs et les recettes changent : <b>compare avec l'étiquette du produit</b> avant de valider.</div>` : ''}
    <div class="sp-lab" style="font-size:11px;color:#8892a4;margin-bottom:6px;">POUR 100g</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Kcal</div><input id="dCreaKcal" oninput="_majCoherenceCrea()" type="text" inputmode="decimal" placeholder="0" value="${v('kcal100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Protéines (g)</div><input id="dCreaProt" oninput="_majCoherenceCrea()" type="text" inputmode="decimal" placeholder="0" value="${v('prot100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Glucides (g)</div><input id="dCreaGlu" oninput="_majCoherenceCrea()" type="text" inputmode="decimal" placeholder="0" value="${v('glu100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">dont Sucres (g)</div><input id="dCreaSucres" type="text" inputmode="decimal" placeholder="0" value="${v('sucres100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Lipides (g)</div><input id="dCreaLip" oninput="_majCoherenceCrea()" type="text" inputmode="decimal" placeholder="0" value="${v('lip100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">dont AGS (g)</div><input id="dCreaAgs" type="text" inputmode="decimal" placeholder="0" value="${v('ags100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div style="grid-column:1 / -1;"><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Fibres (g)</div><input id="dCreaFibres" oninput="_majCoherenceCrea()" type="text" inputmode="decimal" placeholder="0" value="${v('fibres100')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
    </div>
    <div class="sp-lab" style="font-size:11px;color:#8892a4;margin:4px 0 6px;">PORTION (optionnel)</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px;">
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">Nom (ex: tranche)</div><input id="dCreaPortionNom" type="text" placeholder="tranche" value="${esc(pf.portionNom || '')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
      <div><div class="sp-lab" style="font-size:10px;color:#8892a4;margin-bottom:4px;">1 portion ≈ (g)</div><input id="dCreaPortionG" type="text" inputmode="decimal" placeholder="30" value="${v('portionG')}" style="width:100%;padding:10px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:8px;font-size:16px;box-sizing:border-box;"></div>
    </div>
    <div style="font-size:11px;color:#555e7a;margin-bottom:10px;">Pèse une portion : valeur approximative. Tu pourras ensuite saisir des portions au lieu des grammes.</div>
    <div id="dCreaCoherence" style="display:none;font-size:12px;color:#e8a33d;background:#e8a33d1a;border:1px solid #e8a33d55;border-radius:8px;padding:8px 10px;margin-bottom:10px;line-height:1.45;"></div>
    <div style="font-size:11px;color:#555e7a;margin-bottom:12px;">Sucres, AGS et fibres sont optionnels.</div>
    <div id="dCreaErr" style="display:none;font-size:12px;color:#e05252;margin-bottom:12px;"></div>
    <label style="display:flex;gap:10px;align-items:flex-start;background:#e8a33d1a;border:1px solid #e8a33d55;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:12.5px;color:#e8d3a8;line-height:1.45;cursor:pointer;">
      <input id="dCreaVerif" type="checkbox" onchange="document.getElementById('dCreaBtn').style.opacity=this.checked?1:.45" style="width:20px;height:20px;flex-shrink:0;margin-top:1px;">
      <span><b>Vérification des macros</b> — j'ai comparé calories, protéines, glucides et lipides avec l'étiquette du produit.</span></label>
    <button class="sp-go" id="dCreaBtn" onclick="_guardAction(confirmerCreationAliment, this)" style="width:100%;padding:14px;background:linear-gradient(135deg,#a78bfa,#6d3fd6);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;opacity:.45;">Envoyer au coach et ajouter</button>
    <button class="sp-act" onclick="_dCreationPrefill=null;_dCreationOffInfo=null;_dCreationCodeBarre=null;_dAjoutEtape='recherche';_afficherModalAjout(false);" style="width:100%;margin-top:8px;padding:12px;background:#2d3142;border:none;border-radius:12px;color:#8892a4;font-size:14px;cursor:pointer;">‹ Retour</button>`;
}

// Contrôle de cohérence kcal ↔ macros (Atwater : 4×prot + 4×glucides + 9×lipides + 2×fibres) — détecte une fiche mal
// saisie ou une valeur d'une autre recette avant qu'elle n'entre dans la base partagée.
function _majCoherenceCrea() {
  const box = document.getElementById('dCreaCoherence');
  if (!box) return;
  const v = id => parseFloat(((document.getElementById(id) || {}).value || '').replace(',', '.')) || 0;
  const kcal = v('dCreaKcal'), prot = v('dCreaProt'), glu = v('dCreaGlu'), lip = v('dCreaLip'), fib = v('dCreaFibres');
  const calc = Math.round(prot * 4 + Math.max(0, glu - fib) * 4 + fib * 2 + lip * 9);
  const ecart = Math.abs(kcal - calc);
  if (kcal > 0 && calc > 0 && ecart > Math.max(25, calc * 0.12)) {
    box.style.display = 'block';
    box.innerHTML = `${_emo('⚠ ')}Incohérence : tes macros donnent environ <b>${calc} kcal</b> pour 100 g, mais tu as <b>${Math.round(kcal)} kcal</b>. Vérifie les valeurs sur l'emballage.
      <button onclick="document.getElementById('dCreaKcal').value='${calc}';_majCoherenceCrea()" style="display:block;margin-top:6px;background:#e8a33d;color:#1a1408;border:none;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:700;cursor:pointer;">Utiliser ${calc} kcal</button>`;
  } else box.style.display = 'none';
}

async function confirmerCreationAliment() {
  const val = id => parseFloat((document.getElementById(id).value||'').replace(',','.')) || 0;
  const nom = (document.getElementById('dCreaNom').value || '').trim();
  const kcal100   = val('dCreaKcal');
  const prot100   = val('dCreaProt');
  const glu100    = val('dCreaGlu');
  const sucres100 = val('dCreaSucres');
  const lip100    = val('dCreaLip');
  const ags100    = val('dCreaAgs');
  const fibres100 = val('dCreaFibres');
  const errEl = document.getElementById('dCreaErr');
  if (!document.getElementById('dCreaVerif').checked) { errEl.textContent = 'Coche la vérification des macros avec l\'étiquette avant d\'envoyer.'; errEl.style.display = 'block'; return; }
  if (!nom) { errEl.textContent = 'Entre un nom.'; errEl.style.display = 'block'; return; }
  if (kcal100 <= 0) { errEl.textContent = 'Entre au moins les calories.'; errEl.style.display = 'block'; return; }
  errEl.style.display = 'none';
  const calcAtwater = Math.round(prot100 * 4 + Math.max(0, glu100 - fibres100) * 4 + fibres100 * 2 + lip100 * 9);
  if (calcAtwater > 0 && Math.abs(kcal100 - calcAtwater) > Math.max(40, calcAtwater * 0.25)) {
    if (!confirm(`Ces valeurs sont incohérentes : tes macros donnent environ ${calcAtwater} kcal pour 100 g, pas ${Math.round(kcal100)}.\n\nL'aliment sera ajouté à la base commune, utilisable par tous : vérifie bien l'étiquette.\n\nOK = enregistrer quand même · Annuler = corriger.`)) return;
  }
  try {
    // Stockage désormais "pour 100g" tel quel — plus de division, la saisie
    // (et Open Food Facts) est déjà nativement pour 100g.
    const res = await _apiAjouterAlimentCommunaute({
      nom, kcal: kcal100, prot: prot100, glu: glu100,
      sucres: sucres100, fibres: fibres100, lip: lip100, ags: ags100,
      codeBarre: _dCreationCodeBarre || '',
      portionG: val('dCreaPortionG'), portionNom: (document.getElementById('dCreaPortionNom').value || '').trim()
    });
    if (!res || !res.ok) { errEl.textContent = 'Erreur lors de la création.'; errEl.style.display = 'block'; return; }
    if (_dBaseAliments) _dBaseAliments.communaute.push(res.aliment);
    if (_dEnvoiCoach) {
      _dEnvoiCoach = false; _dCreationPrefill = null; _dCreationCodeBarre = null; _dCreationOffInfo = null;
      const m = document.getElementById('modalAjoutAliment'); if (m) m.remove();
      showToast('Aliment envoyé à ton coach ✓', '#1D9E75');
      return;
    }
    _dAjoutSelection = res.aliment;
    _dAjoutEtape = 'quantite';
    _dCreationPrefill = null;
    _dCreationCodeBarre = null;
    _afficherModalAjout(false);
  } catch(e) { errEl.textContent = 'Erreur : ' + e.message; errEl.style.display = 'block'; }
}

// Arrête proprement la caméra si un scan est en cours — sans ça le flux vidéo reste actif
// en arrière-plan quand on quitte l'écran scan (bouton retour, sélection, fermeture modale).
// Renvoie une promesse résolue une fois la caméra réellement relâchée : _dScanInstance est mis
// à null tout de suite (synchrone), mais stop() (la vraie libération de la caméra) est
// asynchrone — _dScanStopPromise garde une référence à cette attente en cours pour qu'un
// _demarrerScan() qui suit puisse s'y accrocher même s'il est appelé après ce nulling.
function _arreterScan() {
  _arreterCompteurScan();
  if (_dScanInstance) {
    const inst = _dScanInstance;
    _dScanInstance = null;
    try { _dScanStopPromise = inst.stop().then(() => { try { inst.clear(); } catch(e) {} }).catch(() => {}); } catch(e) { _dScanStopPromise = null; }
  }
  return _dScanStopPromise || Promise.resolve();
}

function _afficherModalAjout(loading) {
  _arreterScan();
  if (_dAjoutEtape === 'recherche') _dEnvoiCoach = false; // retour au picker normal : plus en mode « envoi au coach »
  const existant = document.getElementById('modalAjoutAliment');
  if (existant) existant.remove();
  const modal = document.createElement('div');
  modal.id = 'modalAjoutAliment';
  modal.className = _dSpFen();
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:1000;display:flex;align-items:flex-end;';
  let contenu;
  if (loading) {
    contenu = loading === 'produit'
      ? '<div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:40px 0;"><div class="spin"></div><div style="font-size:13px;color:#8892a4;">Recherche du produit… tu peux baisser le téléphone</div></div>'
      : '<div style="display:flex;justify-content:center;padding:40px 0;"><div class="spin"></div></div>';
  } else if (_dAjoutEtape === 'quantite') {
    contenu = renderModalAjoutQuantite();
  } else if (_dAjoutEtape === 'creation') {
    contenu = renderModalAjoutCreation();
  } else if (_dAjoutEtape === 'scan') {
    contenu = renderModalAjoutScan();
  } else {
    contenu = `
      <div class="sp-lab" style="font-size:11px;font-weight:600;color:#555e7a;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Ajouter un aliment</div>
      <input id="dAjoutRecherche" type="text" placeholder="Chercher un aliment…" oninput="onRechercheAlimentInput(this.value)"
        style="width:100%;padding:12px;background:#0f1117;color:#e8eaf0;border:1px solid #2d3142;border-radius:10px;font-size:16px;box-sizing:border-box;margin-bottom:4px;">
      <button class="sp-act" onclick="ouvrirScanCodeBarre()" style="width:100%;margin-bottom:12px;padding:10px;background:#2d3142;border:none;border-radius:8px;color:#e8eaf0;font-size:13px;font-weight:600;cursor:pointer;">${_emo('📷 ','photo')}Scanner un code-barres</button>
      <div id="dAjoutResultats" style="height:38vh;overflow-y:auto;">${renderResultatsAliments('')}</div>
      <button class="sp-act" onclick="document.getElementById('modalAjoutAliment').remove();" style="width:100%;margin-top:12px;padding:12px;background:#2d3142;border:none;border-radius:12px;color:#8892a4;font-size:14px;cursor:pointer;">Fermer</button>`;
  }
  modal.innerHTML = `<div class="sheet-body" style="background:#1a1f35;border-radius:20px 20px 0 0;padding:24px 20px calc(32px + env(safe-area-inset-bottom));width:100%;max-width:500px;margin:0 auto;box-sizing:border-box;max-height:85vh;overflow-y:auto;">
    <div class="sheet-handle" style="width:36px;height:4px;background:#2d3142;border-radius:2px;margin:0 auto 20px;"></div>
    ${contenu}
  </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', e => { if (e.target === modal) { _arreterScan(); modal.remove(); } });
  attacherSwipeFermeture(modal, () => { _arreterScan(); modal.remove(); });
  // Ne PAS auto-démarrer le scan ici pour l'étape 'scan' : ouvrirScanCodeBarre() (seul
  // endroit qui positionne _dAjoutEtape='scan') appelle déjà _demarrerScan() explicitement
  // une fois la lib chargée. Le faire aussi ici créait un double démarrage de caméra dès que
  // la lib était déjà en cache (2e scan de la session) : deux instances Html5Qrcode
  // démarraient en parallèle sur le même conteneur → flux vidéo dédoublé "miroir", et
  // l'instance jamais vraiment stoppée redéclenchait onScanSuccess seule au scan suivant.
  if (!loading && _dAjoutEtape === 'quantite') _majPreviewAjout(); // initialise l'aperçu (utile surtout en édition, quantité déjà pré-remplie)
}

// Cale le bandeau de totaux (sticky) juste sous le header (sticky lui aussi,
// hauteur variable selon appareil/notch) pour qu'ils ne se chevauchent pas.
function initDieteStickyMacros() {
  const bar = document.getElementById('dStickyMacros');
  const header = document.querySelector('.header');
  if (!bar || !header) return;
  bar.style.top = header.offsetHeight + 'px';
}

function initDieteSliders(count) {
  for (let i = 0; i < count; i++) {
    const slider = document.getElementById('dSlider_' + i);
    const dots   = document.getElementById('dDots_'   + i);
    if (!slider || !dots) continue;
    const total = slider.children.length;
    const repasIdx = i;
    slider.addEventListener('scroll', function() {
      const idx = Math.round(slider.scrollLeft / slider.offsetWidth);
      dots.textContent = (idx + 1) + ' / ' + total;
      if (_dCurrentOpt[repasIdx] !== idx) {
        _dCurrentOpt[repasIdx] = idx;
        _recalcDieteTotal();
      }
    }, { passive: true });
  }
}
