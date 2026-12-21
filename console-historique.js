// ── Historique du navigateur pour console.html (Retour / Avancer / Recharger) ─────────
// La console est une seule page : toute la navigation vit dans des variables (state.nav,
// ficheTab, progTab…). Avant ce fichier, rien n'était écrit dans l'historique : « Retour »
// quittait donc la console vers la page d'avant (la vue mobile, index.html).
//
// Principe : on ne modifie pas les dizaines d'endroits qui changent de vue. Un
// MutationObserver regarde l'écran ; dès qu'il change, _histSync() décrit la vue affichée
// (_histVue) et, si elle diffère de l'étape courante, crée une étape. Une fenêtre ou un
// panneau ouvert compte aussi pour une étape : Retour le ferme d'abord.
//
// NOUVELLE PAGE / NOUVEL ONGLET : l'ajouter dans _histVue (description) ET _histOuvrir
// (réouverture). Une page simple (setNav('x') sans paramètre) marche sans rien ajouter.
// NOUVEL ÉDITEUR : l'ajouter aussi dans _histObjetEdite, sinon un Retour perd la saisie.

let _histId = '';          // identifiant de cette suite d'étapes
let _histI = 0;            // position courante
let _histPile = [];        // étapes : { v: vue, c: nb de fenêtres ouvertes, y: défilement }
let _histPret = false;
let _histAttente = null;   // un history.go() lancé par nous est en cours
let _histRestaure = 0;     // une vue est en train d'être rouverte
let _histJeton = 0;
let _histGeste = false;    // l'utilisateur a cliqué/tapé depuis la dernière étape
let _histGesteMenu = false, _histGesteRetour = false;
let _histVivant = null;    // { cle, base } : éditeur quitté par le menu, saisie encore en mémoire
let _histCouches = [];     // fenêtres/panneaux ouverts, dans l'ordre d'ouverture
let _histBase = null;      // { obj, json } : contenu de l'éditeur avant la 1re modification
let _histBaseArch = null;
const _histTouches = new Set(); // champs modifiés à la main

const _HIST_EDITEURS = new Set(['editeur-client-prog', 'editeur-diete', 'editeur-diete-compare', 'editeur-protocole']);
const _HIST_DETAILS = new Set([..._HIST_EDITEURS, 'bilan-detail', 'prog-logs', 'migration-preview']);

// x = infos utiles à la réouverture mais qui ne définissent pas la vue (ne créent pas d'étape).
const _histCle = v => { if (!v) return ''; const { x, ...r } = v; return JSON.stringify(r); };
const _histEstEditeur = v => _HIST_EDITEURS.has(v.nav) || !!v.tpl || (!!v.arch && !_archEd);
const _histEstDetail = v => _HIST_DETAILS.has(v.nav) || !!v.tpl || !!v.arch || (v.nav === 'bilans' && !!v.client);

// ── Décrire la vue affichée ───────────────────────────────────────────────────────────
function _histVue(){
  // L'éditeur de template s'affiche sans changer state.nav : on le reconnaît à l'écran.
  if (document.getElementById('fTplNom') && tplEnEdition) return { nav:'programmes', tab:'templates', tpl: tplEnEdition.id || 'nouveau' };
  const v = { nav: state.nav };
  switch (state.nav) {
    case 'clients': v.tab = state.clientTab; break;
    case 'bilans': v.tab = bilansTab; if (bilansHistoClientId) v.client = bilansHistoClientId; break;
    case 'bilan-detail': v.id = bilanDetailState._supabaseBilanId || null; v.client = bilanDetailState.client; v.x = { source: _bilanNavSource }; break;
    case 'fiche-client': v.client = state.selected; v.tab = ficheTab; if (ficheTab === 'protocole') v.sous = _ficheProtocoleSubTab; break;
    case 'prog-logs': v.id = state.progLogsId; v.client = state.selected; v.tab = _progLogsView; break;
    case 'programmes': v.tab = progTab; if (progTab === 'architecture' && _archEd) v.arch = _archEd.cp.id; break;
    case 'dietes': v.tab = dietesPageTab; break;
    case 'protocole': v.tab = _protoTab; break;
    case 'notifications': v.tab = _notifPageTab; break;
    case 'mensurations': v.client = mensurationsClientId; break;
    case 'migration-preview': v.client = migPreviewClientId; v.tab = migPreviewTab; break;
    case 'editeur-client-prog': v.id = clientProgEnEdition && clientProgEnEdition.id; v.client = clientProgEnEdition && clientProgEnEdition.client_id; break;
    case 'editeur-diete':
      v.id = (dieteTplEnEdition && dieteTplEnEdition.id) || 'nouveau';
      v.client = _ficheEditClientId || _ficheCreateClientId || null;
      v.x = { cd: _ficheEditClientDieteId, nom: dieteTplEnEdition && (dieteTplEnEdition._nomInitial || dieteTplEnEdition.nom) };
      break;
    case 'editeur-diete-compare': v.client = _dieteCompareClientId; break;
    case 'editeur-protocole':
      v.client = protocoleEnEdition && protocoleEnEdition.client_id;
      v.x = { id: protocoleEnEdition && protocoleEnEdition.id, nom: protocoleEnEdition && protocoleEnEdition.clientNom, retour: _protocoleNavBack };
      break;
  }
  return v;
}

// ── Rouvrir une vue ───────────────────────────────────────────────────────────────────
function _histAfficher(nav){ state.nav = nav; renderSidebar(); renderMain(); }
// Renvoie false si la vue ne peut pas être rouverte (ex : nouvelle diète jamais enregistrée).
async function _histOuvrir(v){
  const parti = (nav, sel) => state.nav !== nav || state.selected !== sel; // vue changée pendant un chargement
  // Éditeur quitté par le menu : la saisie est encore en mémoire, on la réaffiche telle quelle.
  if (_histVivant && _histVivant.cle === _histCle(v)) {
    _histBase = _histVivant.base; // sans ça, un 2e Retour ne saurait plus qu'il y a une saisie
    _histVivant = null;
    if (v.client) state.selected = v.client;
    if (v.tpl) { progTab = 'templates'; state.nav = 'programmes'; renderSidebar(); renderEditeurTemplate(); }
    else _histAfficher(v.nav);
    return true;
  }
  _histVivant = null;
  // Après un rechargement, « Retour à la fiche » doit retomber sur le bon onglet, pas sur Profil.
  const onglet = { 'prog-logs':'programmes', 'editeur-client-prog':'programmes', 'editeur-diete':'diete', 'editeur-protocole':'protocole' }[v.nav];
  if (onglet && v.client) ficheTab = onglet;
  switch (v.nav) {
    case 'clients': state.clientTab = v.tab || 'actif'; break;
    case 'bilans':
      if ((v.client || null) !== bilansHistoClientId || !bilansHistoData.loaded) {
        bilansTab = v.tab || 'recents'; bilansHistoClientId = null;
        if (v.client) { state.nav = 'bilans'; renderSidebar(); openBilanHistoClient(v.client); return true; }
      }
      bilansTab = v.tab || 'recents';
      break;
    case 'bilan-detail': {
      if (!v.id) return false;
      if (bilanDetailState._supabaseBilanId !== v.id) {
        const toujoursAttendu = _ouvertureEnAttente();
        let b = [...(_bilanNavList || []), ...(_ficheBilans || []), ...(data.bilansAll || [])].find(x => x.id === v.id);
        // Toujours la ligne complète : le cache peut être partiel ou périmé.
        try {
          const r = await fetch(`${SUPABASE_URL}/rest/v1/bilans?id=eq.${encodeURIComponent(v.id)}&limit=1`, { headers: supaHeaders() });
          if (r.ok) b = (await r.json())[0] || b;
        } catch(e) {}
        if (!toujoursAttendu()) return true; // le coach a ouvert autre chose entre-temps : ne pas l'en sortir
        if (!b) return false;
        const idx = (_bilanNavList || []).findIndex(x => x.id === v.id);
        _bilanNavIdx = idx; if (idx < 0) _bilanNavList = null;
        _bilanNavSource = (v.x && v.x.source) || 'fiche';
        openBilanDetailSupabase(b);
        if (idx < 0) _chargerBilanNavPourClient(b.client_id, b.id);
        return true;
      }
      _bilanNavSource = (v.x && v.x.source) || _bilanNavSource;
      break;
    }
    case 'fiche-client':
      if (!data.clients.some(c => c.id === v.client)) return false;
      if (ficheData._client !== v.client || !ficheData.loaded) {
        openPanel(v.client, v.tab).then(() => { if (state.nav === 'fiche-client' && ficheTab === 'roadmap') rmAutoGrowAll(); });
        if (v.sous) _ficheProtocoleSubTab = v.sous;
        return true;
      }
      state.selected = v.client; ficheTab = v.tab || 'profil';
      if (v.sous) _ficheProtocoleSubTab = v.sous;
      _histAfficher('fiche-client');
      if (ficheTab === 'roadmap') rmAutoGrowAll();
      return true;
    case 'prog-logs':
      if (!v.id) return false;
      state.selected = v.client;
      if (state.progLogsId !== v.id || !progLogsData.loaded) ouvrirLogsProgramme(v.id);
      _progLogsView = v.tab || 'semaine';
      break;
    case 'programmes':
      if (v.tpl) {
        if (v.tpl === 'nouveau') return false;
        if (templatesData === null) templatesData = await chargerTemplates();
        if (!templatesData.some(t => t.id === v.tpl)) return false;
        progTab = 'templates'; state.nav = 'programmes'; renderSidebar();
        await ouvrirEditeurTemplate(v.tpl);
        return true;
      }
      if (v.arch && !(_archEd && _archEd.cp.id === v.arch)) {
        await ouvrirEditionArchitecture(v.arch);
        return !!(_archEd && _archEd.cp.id === v.arch);
      }
      progTab = v.tab || 'exercices';
      break;
    case 'dietes': dietesPageTab = v.tab || 'templates'; break;
    case 'protocole': _protoTab = v.tab || 'clients'; break;
    case 'notifications': _notifPageTab = v.tab || 'client'; break;
    case 'mensurations': if (v.client) mensurationsClientId = v.client; break;
    case 'migration-preview':
      // Jamais rechargée toute seule : l'ouvrir peut créer un profil (_autoCreerProfilMinimal).
      if (migPreviewClientId !== v.client || !migPreviewData.loaded) return false;
      migPreviewTab = v.tab || 'infos';
      break;
    case 'editeur-client-prog':
      if (!v.id) return false;
      state.selected = v.client;
      { const nav = state.nav; await ouvrirEditeurProgrammeClient(v.id); return state.nav === 'editeur-client-prog' || parti(nav, v.client); }
    case 'editeur-diete':
      if (v.id === 'nouveau') return false;
      if (v.client) { state.selected = v.client; const nav = state.nav; await editerDieteClient((v.x && v.x.nom) || '', v.client, v.x && v.x.cd); if (parti(nav, v.client)) return true; }
      else {
        if (dieteTemplatesData === null) dieteTemplatesData = await chargerDieteTemplates();
        if (!dieteTemplatesData.some(t => t.id === v.id)) return false;
        _ficheEditClientId = _ficheEditClientDieteId = _ficheCreateClientId = null;
        await ouvrirEditeurDiete(v.id);
      }
      return state.nav === 'editeur-diete';
    case 'editeur-diete-compare': return false;
    case 'editeur-protocole':
      if (!v.client || !(v.x && v.x.id)) return false;
      state.selected = v.client;
      await ouvrirEditeurProtocole(v.client, v.x.nom, v.x.retour, v.x.id);
      return true;
  }
  _histAfficher(v.nav);
  return true;
}
// Vue de repli quand une étape n'est plus réouvrable.
function _histRepli(v){
  if (v.nav === 'migration-preview') return { nav:'migration' };
  if (v.nav === 'programmes') return { nav:'programmes', tab:'templates' };
  if (v.nav === 'editeur-protocole' && !(v.x && v.x.retour === 'fiche-client')) return { nav:'protocole', tab:_protoTab };
  if (v.client && v.nav !== 'fiche-client' && data.clients.some(c => c.id === v.client)) {
    const tab = { 'editeur-diete':'diete', 'editeur-diete-compare':'diete', 'editeur-protocole':'protocole', 'bilan-detail':'bilans' }[v.nav] || 'programmes';
    return { nav:'fiche-client', client:v.client, tab };
  }
  return { nav: { 'editeur-diete':'dietes', 'bilan-detail':'bilans', 'fiche-client':'clients' }[v.nav] || 'dashboard' };
}
async function _histRestaurer(v, y){
  const jeton = ++_histJeton;
  _histRestaure = jeton;
  let ok = false;
  try { ok = await _histOuvrir(v); } catch(e) { console.error('historique', e); }
  if (jeton !== _histJeton) return;
  if (!ok) { try { await _histOuvrir(_histRepli(v)); } catch(e) { _histAfficher('dashboard'); } }
  if (jeton !== _histJeton) return;
  _histRestaure = 0;
  _histDefiler(y);
  _histSync();
}
// Remet le défilement une fois le contenu chargé ; abandonne dès que l'utilisateur agit.
function _histDefiler(y){
  if (!y) return;
  const el = document.getElementById('main'), jeton = _histJeton;
  let essais = 0;
  _histGeste = false;
  (function essai(){
    if (jeton !== _histJeton || _histGeste || _histCouches.length) return;
    if (el.scrollHeight - el.clientHeight >= y) { el.scrollTop = y; return; }
    if (++essais < 15) setTimeout(essai, 100);
  })();
}

// ── Fenêtres et panneaux ouverts ──────────────────────────────────────────────────────
function _histCouchesOuvertes(){
  const els = [...document.querySelectorAll('body > .modal-overlay, #photoLightboxOverlay')];
  if (_chatCoachFabOpen) els.push(document.getElementById('chatCoachFabPanel'));
  if (_todoPanelOuvert) els.push(document.getElementById('todoPanel'));
  // Repérées par id : la visionneuse photo recrée son élément à chaque image.
  const cle = el => el.id || el;
  const actuelles = els.map(cle);
  _histCouches = _histCouches.filter(k => actuelles.includes(k));
  actuelles.forEach(k => { if (!_histCouches.includes(k)) _histCouches.push(k); });
  return _histCouches;
}
const _histCoucheEl = k => typeof k === 'string' ? document.getElementById(k) : k;
function _histFermerCouche(){
  const k = _histCouches.pop(), el = _histCoucheEl(k);
  if (k === 'todoPanel') toggleTodoPanel();
  else if (k === 'chatCoachFabPanel') toggleChatCoachFab();
  else if (k === 'photoLightboxOverlay') fermerPhotoLightbox();
  else if (el) el.remove();
}

// ── Saisie en cours ───────────────────────────────────────────────────────────────────
function _histObjetEdite(){
  if (document.getElementById('modal-editeur-recette')) return recetteEnEdition;
  if (document.getElementById('fTplNom')) return tplEnEdition;
  switch (state.nav) {
    case 'editeur-client-prog': return clientProgEnEdition;
    case 'editeur-diete': return dieteTplEnEdition;
    case 'editeur-diete-compare': return _dieteCompare;
    case 'editeur-protocole': return protocoleEnEdition;
    case 'fiche-client':
      if (ficheTab === 'protocole' && _analyseEnEdition) return _analyseEnEdition;
      if (ficheTab === 'progression' && _carteEdition) return _carteEdition;
  }
  return null;
}
function _histPhoto(){ // contenu de référence, pris juste avant la première action dans l'éditeur
  const obj = _histObjetEdite();
  if (!obj) _histBase = null;
  else if (!_histBase || _histBase.obj !== obj) _histBase = { obj, json: JSON.stringify(obj) };
  if (!_archEd) _histBaseArch = null;
  else if (!_histBaseArch || _histBaseArch.obj !== _archEd) _histBaseArch = { obj: _archEd, json: JSON.stringify(_archEd) };
}
const _HIST_RECHERCHE = /recherch|search|filtr/i;
const _HIST_CONSERVES = '#chatCoachFabInput, #todoNewInput'; // gardent leur texte une fois le panneau fermé
function _histChampModifie(el){
  if (!el.isConnected || el.value === el._histInitial) return false;
  if (el.type === 'search' || _HIST_RECHERCHE.test(el.id + ' ' + (el.placeholder || ''))) return false;
  if (el.closest('.modal-overlay, #todoPanel, #chatCoachFabPanel')) return true;
  if (!el.closest('#main') || !el.id) return false;
  if (el.id === 'dDesc' || el.id === 'fModePaiement') return true;
  // Un champ avec gestionnaire s'enregistre tout seul ou garde sa valeur en mémoire.
  return !['oninput', 'onchange', 'onblur'].some(a => el.hasAttribute(a));
}
// zones : fenêtres sur le point de se fermer ; sans argument = toute la page.
function _histSaisieEnCours(zones){
  for (const el of _histTouches) if (!el.isConnected) _histTouches.delete(el);
  const dans = el => !zones || zones.some(z => z && z.contains(el));
  if ([..._histTouches].some(el => dans(el) && !(zones && el.matches(_HIST_CONSERVES)) && _histChampModifie(el))) return true;
  if (zones && !zones.some(z => z && z.id === 'modal-editeur-recette')) return false;
  const obj = _histObjetEdite();
  return !!(obj && _histBase && _histBase.obj === obj && JSON.stringify(obj) !== _histBase.json);
}
// À appeler après un enregistrement réussi quand l'éditeur reste à l'écran.
function _histEnregistre(){
  _histTouches.forEach(el => { el._histInitial = el.value; });
  _histBase = null; _histPhoto();
}
const _histConfirmer = () => confirm('Tu as une saisie non enregistrée.\n\nOK : quitter sans enregistrer.\nAnnuler : rester ici et la garder.');

// ── Écrire dans l'historique ──────────────────────────────────────────────────────────
function _histMemoriser(){
  try { sessionStorage.setItem('at_console_hist_' + _histId, JSON.stringify(_histPile)); } catch(e) {}
}
function _histEcrire(mode, v, c){
  if (mode === 'pousser') { _histI++; _histPile.length = _histI; }
  _histPile[_histI] = { v, c, y: mode === 'pousser' ? 0 : ((_histPile[_histI] || {}).y || 0) };
  const etat = { hist: _histId, i: _histI, v, c };
  if (mode === 'pousser') history.pushState(etat, ''); else history.replaceState(etat, '');
  _histMemoriser();
}
function _histAller(n){
  clearTimeout(_histAttente);
  _histAttente = setTimeout(() => { _histAttente = null; _histSync(); }, 1000);
  history.go(n);
}
function _histSync(){
  if (!_histPret || _histAttente || _histRestaure) return;
  const v = _histVue(), n = _histCouchesOuvertes().length, cur = _histPile[_histI];
  if (_histCle(v) !== _histCle(cur.v)) {
    if (cur.c > 1) { _histAller(1 - cur.c); return; }
    const avant = _histPile[_histI - 1];
    const pareil = avant && !avant.c && _histCle(avant.v) === _histCle(v);
    if (cur.c === 1) _histEcrire('remplacer', v, 0); // la fenêtre a mené à cette vue : elle lui laisse sa place
    // Bouton « Retour » de la page, ou fin d'édition : on revient sur l'étape d'avant au lieu d'en ajouter une.
    else if (pareil && (!_histGeste || _histGesteRetour || _histEstDetail(cur.v))) { _histGeste = false; _histAller(-1); return; }
    else if (!_histGeste || (_histEstEditeur(cur.v) && !_histGesteMenu)) _histEcrire('remplacer', v, 0);
    else {
      if (_histEstEditeur(cur.v)) _histVivant = { cle: _histCle(cur.v), base: _histBase };
      _histEcrire('pousser', v, 0);
    }
    _histGeste = false;
  } else if (JSON.stringify(v.x) !== JSON.stringify(cur.v.x)) _histEcrire('remplacer', v, cur.c);
  const c = _histPile[_histI].c;
  if (n < c) { _histAller(n - c); return; }
  for (let k = c + 1; k <= n; k++) { _histEcrire('pousser', v, k); _histGeste = false; }
}

window.addEventListener('popstate', e => {
  if (!_histPret) return;
  const s = e.state;
  if (!s || s.hist !== _histId) return;
  if (_histAttente) { clearTimeout(_histAttente); _histAttente = null; _histI = s.i; _histSync(); return; }
  // Déclenche l'enregistrement automatique du champ en cours (onchange) avant de changer de vue.
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  _histGeste = false;
  const cible = _histPile[s.i] || (_histPile[s.i] = { v: s.v, c: s.c || 0, y: 0 });
  const memeVue = !_histRestaure && _histCle(cible.v) === _histCle(_histVue());
  const ouvertes = _histCouchesOuvertes();
  const aFermer = memeVue ? ouvertes.slice(cible.c) : ouvertes.slice();
  if (_histSaisieEnCours(memeVue ? aFermer.map(_histCoucheEl) : null) && !_histConfirmer()) { _histAller(_histI - s.i); return; }
  _histI = s.i;
  aFermer.forEach(_histFermerCouche);
  if (memeVue) { _histSync(); return; }
  _histTouches.clear(); _histBase = null; _analyseEnEdition = null; _carteEdition = null;
  _histRestaurer(cible.v, cible.y);
});

// ── Démarrage ─────────────────────────────────────────────────────────────────────────
// Appelée par _restoreNavState : après un rechargement (ou un retour depuis une autre page),
// rouvre la vue de l'étape courante. Renvoie true si elle s'en charge.
function _histDemarrer(){
  const s = history.state;
  if (!s || !s.hist || !s.v) return false;
  _histId = s.hist; _histI = s.i;
  try { _histPile = JSON.parse(sessionStorage.getItem('at_console_hist_' + _histId) || '[]') || []; } catch(e) { _histPile = []; }
  _histPile[_histI] = Object.assign({ y: 0 }, _histPile[_histI], { v: s.v, c: s.c || 0 });
  document.getElementById('main').innerHTML = '<div style="display:flex;justify-content:center;padding:80px;"><div class="spin"></div></div>';
  renderSidebar();
  _histRestaurer(s.v, _histPile[_histI].y);
  return true;
}
// Appelée à la fin du démarrage de la console, une fois la première vue choisie.
function _histInit(){
  if (_histPret) return;
  if (!_histId) { _histId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); _histI = 0; _histPile = []; _histEcrire('remplacer', _histVue(), 0); }
  _histPret = true;
  const obs = new MutationObserver(_histSync);
  obs.observe(document.body, { childList: true, subtree: true });
  ['todoPanel', 'chatCoachFabPanel'].forEach(id => { const el = document.getElementById(id); if (el) obs.observe(el, { attributes: true, attributeFilter: ['style'] }); });
  document.getElementById('main').addEventListener('scroll', e => { if (!_histRestaure && !_histAttente && _histPile[_histI]) _histPile[_histI].y = e.target.scrollTop; }, { passive: true });
  _histSync();
}
// Un rafraîchissement de fond ne doit pas redessiner la page sous une saisie ou un éditeur de template.
const _histPeutRedessiner = () => !document.getElementById('fTplNom') && !_histSaisieEnCours();

['pointerdown', 'keydown', 'click', 'change'].forEach(type => document.addEventListener(type, e => {
  if (!_histPret) return;
  _histGeste = true;
  const cible = e.target && e.target.closest ? e.target : null;
  _histGesteMenu = !!(cible && cible.closest('#sidebar, .topbar'));
  _histGesteRetour = !!(cible && cible.closest('.fiche-back'));
  _histPhoto();
}, true));
// Notification cliquée : la page Chat s'ouvre sans geste dans la console, mais c'est une vraie étape.
window.addEventListener('message', e => { if (e.data && e.data.type === 'openPage') _histGeste = true; });
['input', 'change'].forEach(type => document.addEventListener(type, e => {
  const el = e.target;
  if (!el || !el.matches || !el.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select')) return;
  if (!('_histInitial' in el)) {
    const parDefaut = el.tagName === 'SELECT' ? ([...el.options].find(o => o.defaultSelected) || el.options[0] || {}).value : el.defaultValue;
    el._histInitial = parDefaut == null ? '' : parDefaut;
  }
  _histTouches.add(el);
  // Nom et commentaire d'une diète ne sont lus qu'à l'enregistrement : on les recopie tout de
  // suite, sinon ils seraient perdus en revenant sur l'éditeur.
  if ((el.id === 'dNom' || el.id === 'dDesc') && dieteTplEnEdition) {
    if (!dieteTplEnEdition._nomInitial) dieteTplEnEdition._nomInitial = dieteTplEnEdition.nom;
    dieteTplEnEdition[el.id === 'dNom' ? 'nom' : 'description'] = el.value;
  }
}, true));
window.addEventListener('pagehide', () => { if (_histPret) _histMemoriser(); });
window.addEventListener('beforeunload', e => {
  if (!_histPret) return;
  const arch = _archEd && _histBaseArch && _histBaseArch.obj === _archEd && JSON.stringify(_archEd) !== _histBaseArch.json;
  if (arch || _histSaisieEnCours()) { e.preventDefault(); e.returnValue = ''; }
});
