// ── Mon programme (client) — 100% Supabase ───────────────────────────
// UX identique à la PWA : sélecteur (semaine + séance) → vue séance avec sets.

const BLOC_LABELS = { metabolique: 'Métabolique', mecanique: 'Mécanique', force: 'Force' };

let _pcClientProgramme = null; // null | 'error' | objet programme
let _pcSemaine         = 1;
let _pcSeanceId        = null; // id de la séance sélectionnée
let _pcBlocId          = null; // bloc actuellement sélectionné
let _pcLogs            = {}; // `${exerciceId}|${semaine}|${serie}` → log
const _pcSaveQueues    = {}; // même clé → Promise (sérialise les saves par série)

// ── File d'attente hors-ligne pour les logs de séance ───────────────────────
// Bétonne la saisie contre les coupures réseau (bug vécu : Perrine Ayot, charges/reps saisis
// en séance jamais enregistrés — demande coach explicite). Avant : un échec réseau était avalé
// silencieusement (catch vide), sans retry ni trace — si le client fermait l'app avant que la
// connexion revienne, la valeur tapée était perdue pour de bon, sans qu'il en soit averti.
// Maintenant : chaque champ modifié est d'abord écrit dans localStorage (persiste même à la
// fermeture de l'onglet/app), puis le fetch retente avec backoff exponentiel ; une entrée ne
// quitte la file locale qu'après confirmation serveur. Au rechargement de l'app et à chaque
// retour de connexion (`online`), toute entrée encore en attente est rejouée automatiquement.
const _PC_OFFLINE_KEY = () => 'at_pc_pending_v1_' + (S.client || '');
function _pcOfflineRead(){
  try { return JSON.parse(localStorage.getItem(_PC_OFFLINE_KEY()) || '[]'); } catch(e) { return []; }
}
function _pcOfflineWrite(list){
  try { localStorage.setItem(_PC_OFFLINE_KEY(), JSON.stringify(list)); } catch(e) {}
}
function _pcOfflineUpsert(entry){
  const list = _pcOfflineRead();
  const k = entry.kind+'|'+entry.id+'|'+entry.semaine+'|'+entry.serie+'|'+entry.field;
  const idx = list.findIndex(e => (e.kind+'|'+e.id+'|'+e.semaine+'|'+e.serie+'|'+e.field) === k);
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  _pcOfflineWrite(list);
}
function _pcOfflineRemove(kind, id, semaine, serie, field){
  const list = _pcOfflineRead();
  const k = kind+'|'+id+'|'+semaine+'|'+serie+'|'+field;
  const filtered = list.filter(e => (e.kind+'|'+e.id+'|'+e.semaine+'|'+e.serie+'|'+e.field) !== k);
  if (filtered.length !== list.length) _pcOfflineWrite(filtered);
}
// Rejoue toute entrée encore en attente pour le client courant — appelé au chargement du
// programme (après que _pcLogs/_pcEquivLogs soient prêts) et à chaque retour de connexion.
function _pcFlushOfflineQueue(){
  _pcOfflineRead().forEach(entry => {
    if (entry.kind === 'log') {
      const key = entry.id + '|' + entry.semaine + '|' + entry.serie;
      const current = _pcLogs[key] || { client_programme_exercice_id: entry.id, semaine: entry.semaine, numero_serie: entry.serie, charge:null, reps:null, rir:null, commentaire:null };
      _pcLogs[key] = _pcAvecSalle(Object.assign({}, current, { [entry.field]: entry.value }), _pcSalleExo(entry.id, entry.semaine), _pcUniExo(entry.id, entry.semaine, false, true));
      _pcSaveQueues[key] = (_pcSaveQueues[key] || Promise.resolve()).then(() => _pcEnvoyerLogAvecRetry(entry.id, entry.semaine, entry.serie, entry.field, key));
    } else if (entry.kind === 'log_equiv') {
      const key = entry.id + '|' + entry.semaine + '|' + entry.serie;
      const current = _pcEquivLogs[key] || { equivalent_id: entry.id, semaine: entry.semaine, numero_serie: entry.serie, charge:null, reps:null, rir:null, commentaire:null };
      _pcEquivLogs[key] = _pcAvecSalle(Object.assign({}, current, { [entry.field]: entry.value }), _pcSalleExo(entry.id, entry.semaine, true), _pcUniExo(entry.id, entry.semaine, true, true));
      _pcEquivSaveQueues[key] = (_pcEquivSaveQueues[key] || Promise.resolve()).then(() => _pcEnvoyerLogEquivAvecRetry(entry.id, entry.semaine, entry.serie, entry.field, key));
    } else if (entry.kind === 'hist_salle') _pcHistSalle(entry.id, entry.semaine);
    else if (entry.kind === 'hist_uni') _pcHistUni(entry.id, entry.semaine, entry.field === 'e');
  });
}
if (typeof window !== 'undefined') window.addEventListener('online', _pcFlushOfflineQueue);
function _pcOfflinePendingCount(){ return _pcOfflineRead().length; }
// Surveille la file d'attente pour faire disparaître le bandeau "Sauvegarde en attente…" dès
// que tout est confirmé côté serveur, sans attendre une action du client (changement de champ,
// navigation…) qui déclencherait un re-render de toute façon.
let _pcOfflineWatchLastCount = 0;
setInterval(() => {
  const n = _pcOfflinePendingCount();
  if (n !== _pcOfflineWatchLastCount) {
    _pcOfflineWatchLastCount = n;
    if (typeof S !== 'undefined' && S.page === 'programme-client' && _pcSubPage === 'seance') setPage('programme-client');
  }
}, 4000);
let _pcSubPage         = 'selector'; // 'selector' | 'seance'
let _pcObjectifs       = null; // { steps_cible, seances_cible, cardio_consigne } assignés par le coach
let _pcNotesCoach      = []; // [{ nom, note }] pour la modale bulle coach

// ── Exercices équivalents (créés par le client quand une machine manque) ──
// Un seul équivalent par exercice prévu (UNIQUE côté DB). Mêmes séries/reps/
// repos/tempo cibles que l'exercice prévu (jamais dupliqués, juste réaffichés) —
// seuls le nom et les logs de charge sont propres à l'équivalent.
let _pcEquivalents     = {}; // `${client_programme_exercice_id}` → { id, nom, exercice_id }
let _pcEquivLogs       = {}; // `${equivalentId}|${semaine}|${serie}` → log
const _pcEquivSaveQueues = {};
let _pcExercicesLib    = null; // cache bibliothèque exercices (lazy)
let _pcMachinePhotos   = {};   // cle → { id, url } — photos de machines du client (table client_machine_photos)
let _pcGifMap          = null; // `${exercice_id}` → gif_url (cache, lazy)
let _pcEquivCibleId    = null; // exercice prévu ciblé par la modale de création en cours

// ── Auto-édition du programme (réservée client par client, voir auto_edition_programme) ──
// Classe sp-seul = bouton que seul Yohan a : couleurs inversées (index.html). À retirer quand un bouton est ouvert aux clients.
// Contrairement aux logs (sauvegarde immédiate par série), chaque action ici
// (remplacer/ajouter/supprimer/réordonner) écrit directement en base sans
// bouton "Enregistrer" séparé — même logique que la création d'équivalent
// ci-dessus, juste étendue au contenu de la séance elle-même.
let _pcEditMode        = false;
let _pcExoPickerMode   = null; // {type:'remplacer', exId} | {type:'ajouter', seanceId, ordreInsertion}
function _pcAutoEdition() { return !!(S.data.profil && S.data.profil.auto_edition_programme); }
function pcToggleEdition() { _pcEditMode = !_pcEditMode; setPage('programme-client'); }

// ── Chargement ─────────────────────────────────────────────────────────

async function _chargerObjectifsClient() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/client_profils?client_id=eq.${encodeURIComponent(S.client)}&select=steps_cible,seances_cible,cardio_consigne`,
      { headers: supaHeaders() }
    );
    const arr = res.ok ? await res.json() : [];
    _pcObjectifs = arr[0] || null;
  } catch(e) { _pcObjectifs = null; }
}

// deepLink { semaine, seanceId } (optionnel) : ouvre directement la séance ciblée au lieu du
// sélecteur — utilisé par la notification "Repos terminé" (voir pcDemarrerChrono) pour ramener
// le client exactement là où il a lancé son chrono, quels que soient semaine/séance déjà en
// mémoire ou déjà validés (le client peut re-remplir une séance déjà faite, on ne se base donc
// JAMAIS sur un statut "complet/incomplet" pour choisir où réouvrir — seulement sur ce qui était
// réellement affiché au moment du clic sur "Lancer").
async function loadProgrammeClient(deepLink) {
  _pcSubPage = 'selector';
  setPage('programme-client-loading');
  try {
    const [, res] = await Promise.all([
      _chargerObjectifsClient(),
      fetch(
        `${SUPABASE_URL}/rest/v1/client_programmes?client_id=eq.${encodeURIComponent(S.client)}&actif=eq.true&brouillon=eq.false&order=created_at.desc&limit=1`,
        { headers: supaHeaders() }
      )
    ]);
    if (!res.ok) throw new Error('supabase_' + res.status);
    const rows = await res.json();
    if (!rows.length) {
      // Aucun programme publié — un programme actif encore en brouillon (coach en train de le
      // préparer) donne un message d'attente distinct du "rien du tout" générique.
      let brouillonEnAttente = false;
      try {
        const resB = await fetch(
          `${SUPABASE_URL}/rest/v1/client_programmes?client_id=eq.${encodeURIComponent(S.client)}&actif=eq.true&brouillon=eq.true&select=id&limit=1`,
          { headers: supaHeaders() }
        );
        brouillonEnAttente = resB.ok && (await resB.json()).length > 0;
      } catch(e) {}
      _pcClientProgramme = brouillonEnAttente ? 'brouillon' : null;
      setPage('programme-client');
      return;
    }
    const cp = rows[0];
    const resArbo = await fetch(
      `${SUPABASE_URL}/rest/v1/client_programme_blocs?client_programme_id=eq.${cp.id}&order=ordre.asc` +
      `&select=*,client_programme_seances(*,client_programme_exercices(*))` +
      `&client_programme_seances.order=ordre.asc&client_programme_seances.client_programme_exercices.order=ordre.asc`,
      { headers: supaHeaders() }
    );
    if (!resArbo.ok) throw new Error('supabase_' + resArbo.status);
    const blocs = await resArbo.json();
    _pcClientProgramme = Object.assign({}, cp, { blocs });
    // Logs chargés AVANT la sélection par défaut de semaine/séance — la détection du "premier
    // créneau vide" (_pcTrouverPremierTrou) en a besoin pour savoir ce qui est déjà rempli.
    const exoIds = _pcAllSeances().flatMap(s => (s.client_programme_exercices || []).map(ex => ex.id));
    await Promise.all([_pcChargerExercicesLib(), chargerLogsProgramme(), _pcChargerEquivalents(exoIds), _pcChargerGifMap(), _pcChargerMachinePhotos(), _pcSonderValide(), _pcSonderSalle(), typeof _uniSonder === 'function' ? _uniSonder() : null,
      typeof _salAssure === 'function' ? _salAssure().catch(() => {}) : null]);
    // Rejoue toute saisie restée en attente d'une session précédente (app fermée avant confirmation
    // serveur, ou hors-ligne prolongé) — _pcLogs/_pcEquivLogs viennent d'être chargés, donc les
    // entrées avec un id existant repartent en PATCH plutôt qu'en POST doublon.
    _pcFlushOfflineQueue();
    // Retrouve le BLOC qui contient la séance ciblée — peut différer du bloc_actif_id du coach
    // si celui-ci a changé de bloc actif entre-temps ; sans ce garde-fou, le bloc "par défaut"
    // écraserait _pcBlocId juste après et la séance ciblée ne serait plus trouvable dedans.
    if (deepLink && deepLink.seanceId != null) {
      const blocCible = blocs.find(b => (b.client_programme_seances || []).some(s => s.id === deepLink.seanceId));
      if (blocCible) {
        _pcBlocId = blocCible.id;
        _pcSeanceId = deepLink.seanceId;
        _pcSemaine = deepLink.semaine || 1;
        _pcSubPage = 'seance';
      }
    }
    // Sélection du bloc : bloc_actif_id défini par le coach, sinon premier bloc
    const defaultBlocId = cp.bloc_actif_id || (blocs[0]?.id ?? null);
    if (!_pcBlocId || !blocs.find(b => b.id === _pcBlocId)) _pcBlocId = defaultBlocId;
    // Sélection par défaut "bétonnée" : propose directement la semaine/séance qui n'a encore
    // aucun log, dans l'ordre chronologique (Sem1-Séance1, Sem1-Séance2, … Sem2-Séance1…) —
    // le client n'a jamais à se demander "où j'en suis". Un trou plus tôt dans la séquence
    // prime toujours sur des séances remplies plus tard (séance sautée puis rattrapée plus
    // loin) : on cherche le PREMIER trou, jamais "après la dernière chose remplie". Ne
    // s'applique qu'à la toute première visite de la session (_pcSeanceId encore vide) — un
    // deep-link ou une sélection manuelle déjà faite ne sont jamais écrasés.
    if (!_pcSeanceId) {
      const trou = _pcTrouverPremierTrou(_pcBlocId);
      if (trou) { _pcSemaine = trou.semaine; _pcSeanceId = trou.seanceId; }
    }
    if (!_pcSemaine) _pcSemaine = 1;
    // Filet de sécurité : première séance du bloc sélectionné si rien d'autre n'a tranché
    const firstSeance = _pcSeancesForBloc(_pcBlocId)[0];
    if (!_pcSeanceId && firstSeance) _pcSeanceId = firstSeance.id;
    setPage('programme-client');
  } catch(e) {
    _pcClientProgramme = 'error';
    setPage('programme-client');
  }
}

// Cherche le premier (semaine, séance) sans aucun log, en parcourant strictement dans l'ordre
// chronologique du bloc (semaine puis ordre des séances). Une séance sautée reste le premier
// trou trouvé même si des séances plus tardives ont, elles, été remplies — on ne se base jamais
// sur "la dernière chose remplie + 1". Retourne null si tout est déjà rempli sur tout le bloc.
function _pcTrouverPremierTrou(blocId) {
  const seances = _pcSeancesForBloc(blocId);
  if (!seances.length) return null;
  const totalSem = _pcSemainesForBloc(blocId);
  const remplis = new Set(); // `${exerciceId}|${semaine}`
  Object.keys(_pcLogs).forEach(k => {
    const [exId, sem] = k.split('|');
    remplis.add(exId + '|' + sem);
  });
  for (let sem = 1; sem <= totalSem; sem++) {
    for (const s of seances) {
      const exos = s.client_programme_exercices || [];
      const rempli = exos.length > 0 && exos.some(ex => remplis.has(ex.id + '|' + sem));
      if (!rempli) return { semaine: sem, seanceId: s.id };
    }
  }
  return null;
}

function _pcAllSeances() {
  if (!_pcClientProgramme || _pcClientProgramme === 'error') return [];
  const out = [];
  (_pcClientProgramme.blocs || []).forEach(b =>
    (b.client_programme_seances || []).forEach(s => out.push(Object.assign({}, s, { _blocType: b.type })))
  );
  return out;
}

function _pcTotalSemaines() {
  if (!_pcClientProgramme || _pcClientProgramme === 'error') return 1;
  return (_pcClientProgramme.blocs || []).reduce((acc, b) => acc + (b.nombre_semaines || 1), 0) || 1;
}

function _pcSeancesForBloc(blocId) {
  const bloc = (_pcClientProgramme?.blocs || []).find(b => b.id === blocId);
  return (bloc?.client_programme_seances || []).map(s => Object.assign({}, s, { _blocType: bloc.type }));
}

function _pcSemainesForBloc(blocId) {
  const bloc = (_pcClientProgramme?.blocs || []).find(b => b.id === blocId);
  if (!bloc) return 1;
  if (bloc.nombre_semaines) return bloc.nombre_semaines;
  // Fallback : dériver depuis les logs existants
  const exoIds = new Set((bloc.client_programme_seances || [])
    .flatMap(s => (s.client_programme_exercices || []).map(ex => ex.id)));
  let maxSem = 1;
  Object.keys(_pcLogs).forEach(k => {
    const parts = k.split('|');
    if (exoIds.has(parseInt(parts[0]))) maxSem = Math.max(maxSem, parseInt(parts[1]));
  });
  return maxSem;
}

function _pcBlocLabel(bloc) {
  if (!bloc) return 'Bloc';
  return BLOC_LABELS[bloc.type] || ('Bloc ' + ((_pcClientProgramme?.blocs || []).indexOf(bloc) + 1));
}

const PC_BLOC_COLOR = { metabolique: '#1D9E75', mecanique: '#378ADD', force: '#D85A30' };

async function chargerLogsProgramme() {
  const ids = _pcAllSeances().flatMap(s => (s.client_programme_exercices || []).map(ex => ex.id));
  _pcLogs = {};
  if (!ids.length) return;
  // Pagination obligatoire : PostgREST plafonne à 1000 lignes par défaut — un programme avec
  // beaucoup d'historique (plusieurs blocs × semaines × séries) dépasse vite ce seuil, et les
  // logs les plus récents (id le plus haut) se retrouvaient tronqués et invisibles côté client
  // alors que bien présents en base (bug vécu : bloc "Mécanique" de Paul Sustra, semaine 1 vide).
  const rows = [];
  let offset = 0;
  const PAGE = 1000;
  while (true) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/client_programme_logs?client_programme_exercice_id=in.(${ids.join(',')})&order=id.asc`,
      { headers: Object.assign({}, supaHeaders(), { Range: `${offset}-${offset + PAGE - 1}` }) }
    );
    if (!res.ok) break;
    const page = await res.json();
    rows.push(...page);
    if (page.length < PAGE) break;
    offset += PAGE;
  }
  rows.forEach(l => { _pcLogs[l.client_programme_exercice_id + '|' + l.semaine + '|' + l.numero_serie] = l; });
}

async function _pcChargerEquivalents(exoIds) {
  _pcEquivalents = {};
  _pcEquivLogs = {};
  if (!exoIds.length) return;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/client_programme_exercices_equivalents?programme_exercice_id=in.(${exoIds.join(',')})`,
    { headers: supaHeaders() }
  );
  const rows = res.ok ? await res.json() : [];
  rows.forEach(r => { _pcEquivalents[r.programme_exercice_id] = r; });
  const eqIds = rows.map(r => r.id);
  if (!eqIds.length) return;
  const resLogs = await fetch(
    `${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?equivalent_id=in.(${eqIds.join(',')})`,
    { headers: supaHeaders() }
  );
  if (!resLogs.ok) return;
  (await resLogs.json()).forEach(l => { _pcEquivLogs[l.equivalent_id + '|' + l.semaine + '|' + l.numero_serie] = l; });
}

async function _pcChargerExercicesLib() {
  if (_pcExercicesLib) return _pcExercicesLib;
  try {
    // Comptes « plusieurs salles » : + type de charge (machine/libre), repli si la colonne n'existe pas encore
    let res = null;
    if (typeof _salAutorise === 'function' && _salAutorise()) res = await fetch(`${SUPABASE_URL}/rest/v1/exercices?select=id,nom,groupe_musculaire,type_charge&order=nom.asc`, { headers: supaHeaders() });
    if (!res || !res.ok) res = await fetch(`${SUPABASE_URL}/rest/v1/exercices?select=id,nom,groupe_musculaire&order=nom.asc`, { headers: supaHeaders() });
    _pcExercicesLib = res.ok ? await res.json() : [];
  } catch(e) { _pcExercicesLib = []; }
  if (typeof _salAutorise === 'function' && _salAutorise() && !_pcExercicesLib.length) { _pcExercicesLib = null; return []; } // réseau : on réessaiera
  return _pcExercicesLib;
}

// Muscle travaillé, en petit sous le nom. Par id d'abord : « Lateral row » existe en dorsaux ET en trapèzes.
// Sans id (programmes migrés), repli sur le nom, et rien si ce nom correspond à plusieurs muscles.
function _pcMuscleHtml(exId, nom) {
  const lib = _pcExercicesLib || [];
  let g = exId != null ? (lib.find(e => e.id === exId) || {}).groupe_musculaire : null;
  if (!g) {
    const n = normRecherche(nom || ''), gs = [...new Set(lib.filter(e => normRecherche(e.nom) === n).map(e => e.groupe_musculaire).filter(Boolean))];
    g = gs.length === 1 ? gs[0] : null;
  }
  return g ? `<div class="sp-mus" style="font-size:11px;font-weight:500;color:var(--muted);margin-top:2px;">${esc(g)}</div>` : '';
}

// ── Photos de machines (encart par exercice) ───────────────────────────
function _pcMachineCle(exerciceId, nom) { return exerciceId != null ? String(exerciceId) : 'n:' + String(nom || '').trim().toLowerCase(); }
async function _pcChargerMachinePhotos() {
  _pcMachinePhotos = {};
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_machine_photos?client_id=eq.${encodeURIComponent(S.client)}&select=id,cle,url`, { headers: supaHeaders() });
    if (res.ok) (await res.json()).forEach(r => { _pcMachinePhotos[r.cle] = { id: r.id, url: r.url }; });
  } catch(e) {}
}
// Encart sous le titre : photo cliquable (agrandit/réduit sur place) ou bouton d'ajout. uid = identifiant DOM unique.
function _pcMachineHtml(exerciceId, nom, uid, readonly) {
  const cle = _pcMachineCle(exerciceId, nom);
  const ph = _pcMachinePhotos[cle];
  const nomJs = esc(String(nom || '')).replace(/'/g, "\\'");
  const input = `<input type="file" accept="image/*" style="display:none;" onchange="pcMachineAjouter(event,'${cle.replace(/'/g, "\\'")}','${nomJs}')">`;
  if (ph) {
    return `<div style="margin-bottom:8px;">
      <div id="pcMach_${uid}" onclick="pcMachineToggle('${uid}')" style="height:84px;border-radius:10px;overflow:hidden;background:#0b0d14;cursor:zoom-in;transition:height .2s ease;">
        <img src="${esc(ph.url)}" style="width:100%;height:100%;object-fit:cover;display:block;" alt="Photo de la machine">
      </div>
      ${readonly ? '' : `<div class="sp-liens" style="display:flex;gap:14px;margin-top:4px;font-size:11px;color:#8892a4;">
        <label style="cursor:pointer;">${_emo('📷 ','photo')}Changer la photo${input}</label>
        <span style="cursor:pointer;" onclick="pcMachineSupprimer('${cle.replace(/'/g, "\\'")}')">${_emo('🗑 ','corbeille')}Retirer</span></div>`}
    </div>`;
  }
  if (readonly) return '';
  return `<label class="sp-plat" style="display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:8px;padding:7px;border:1px dashed #3a4157;border-radius:10px;color:#8892a4;font-size:12px;cursor:pointer;">${_emo('📷 ','photo')}Photo de la machine${input}</label>`;
}
function pcMachineToggle(uid) {
  const el = document.getElementById('pcMach_' + uid);
  if (!el) return;
  const ouvert = el.dataset.ouvert === '1';
  el.dataset.ouvert = ouvert ? '0' : '1';
  el.style.height = ouvert ? '84px' : '62vh';
  el.style.cursor = ouvert ? 'zoom-in' : 'zoom-out';
  const img = el.querySelector('img');
  if (img) img.style.objectFit = ouvert ? 'cover' : 'contain';
}
async function pcMachineAjouter(e, cle, nom) {
  const f = (e.target.files || [])[0];
  e.target.value = '';
  if (!f) return;
  const recadre = await recadrerPhotoModal(f);
  if (!recadre) return;
  const voile = document.createElement('div');
  voile.style.cssText = 'position:fixed;inset:0;background:rgba(5,6,10,.8);z-index:10001;display:flex;align-items:center;justify-content:center;color:#fff;font-size:15px;font-weight:600;';
  voile.textContent = 'Envoi de la photo…';
  document.body.appendChild(voile);
  let path = null;
  try {
    const fichier = await compresserImagePourUpload(recadre);
    const ext = (fichier.name.split('.').pop() || 'jpg').toLowerCase();
    path = `machines/${S.client}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/bilans-photos/${path}`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': fichier.type || 'application/octet-stream' }, body: fichier });
    if (!up.ok) throw new Error('Envoi impossible (' + up.status + ').');
    const url = `${SUPABASE_URL}/storage/v1/object/public/bilans-photos/${path}`;
    const ancien = _pcMachinePhotos[cle];
    const ins = await fetch(`${SUPABASE_URL}/rest/v1/client_machine_photos?on_conflict=client_id,cle`, {
      method: 'POST', headers: supaHeaders({ Prefer: 'return=representation,resolution=merge-duplicates' }),
      body: JSON.stringify({ client_id: S.client, cle, nom, url }) });
    if (!ins.ok) throw new Error('Enregistrement impossible (' + ins.status + ') ' + (await ins.text().catch(() => '')).slice(0, 160));
    const row = (await ins.json())[0];
    _pcMachinePhotos[cle] = { id: row.id, url };
    if (ancien) _pcSupprimerFichierPhoto(ancien.url);
    voile.remove();
    setPage('programme-client');
  } catch(err) {
    voile.remove();
    if (path) _pcSupprimerFichierPhoto(`${SUPABASE_URL}/storage/v1/object/public/bilans-photos/${path}`);
    alert('Photo non enregistrée : ' + (err.message || err));
  }
}
function _pcSupprimerFichierPhoto(url) {
  const marker = '/object/public/bilans-photos/';
  const i = url.indexOf(marker);
  if (i >= 0) fetch(`${SUPABASE_URL}/storage/v1/object/bilans-photos/${url.slice(i + marker.length)}`, { method: 'DELETE', headers: supaHeaders() }).catch(() => {});
}
async function pcMachineSupprimer(cle) {
  const ph = _pcMachinePhotos[cle];
  if (!ph || !confirm('Retirer cette photo ?')) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/client_machine_photos?id=eq.${ph.id}`, { method: 'DELETE', headers: supaHeaders() });
    _pcSupprimerFichierPhoto(ph.url);
    delete _pcMachinePhotos[cle];
    setPage('programme-client');
  } catch(err) { showToast('Erreur.', '#c0392b'); }
}

async function _pcChargerGifMap() {
  if (_pcGifMap) return _pcGifMap;
  _pcGifMap = {};
  try {
  } catch(e) {}
  return _pcGifMap;
}

async function pcOuvrirCreerEquivalent(exerciceId) {
  _pcEquivCibleId = exerciceId;
  await _pcChargerExercicesLib();
  const overlay = document.createElement('div');
  overlay.id = 'pcEquivOverlay'; overlay.className = _spFen();
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1000;display:flex;align-items:flex-end;';
  overlay.innerHTML = `
    <div class="sheet-body" style="background:#151a28;border-radius:20px 20px 0 0;width:100%;height:60vh;max-height:80vh;display:flex;flex-direction:column;margin:0 auto;max-width:520px;">
      <div class="sheet-handle" style="width:36px;height:4px;background:#2d3142;border-radius:2px;margin:10px auto 0;flex-shrink:0;"></div>
      <div style="padding:14px 20px 4px;font-size:16px;font-weight:700;color:#fff;">${_emo('🔁 ')}Exercice équivalent</div>
      <div style="padding:0 20px 10px;font-size:12px;color:#8892a4;">Même nombre de séries, reps, repos et tempo que l'exercice prévu — seul le nom change.</div>
      <div style="padding:0 20px 10px;">
        <input id="pcEquivSearch" type="text" placeholder="Chercher ou saisir un nom…" oninput="_pcFiltrerEquivLib()" style="width:100%;font-size:16px;padding:11px 12px;border-radius:10px;border:1px solid #2d3142;background:#0f1117;color:#fff;">
      </div>
      <div id="pcEquivList" style="flex:1;overflow-y:auto;padding:0 20px 12px;"></div>
      <div style="padding:12px 20px calc(12px + env(safe-area-inset-bottom));display:flex;gap:8px;">
        <button onclick="document.getElementById('pcEquivOverlay').remove()" style="flex:1;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#fff;font-size:14px;cursor:pointer;">Annuler</button>
        <button class="sp-go" onclick="pcCreerEquivalent(null,null)" style="flex:1;padding:12px;background:#378ADD;border:none;border-radius:10px;color:#fff;font-size:14px;font-weight:700;cursor:pointer;">Utiliser ce nom</button>
      </div>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  attacherSwipeFermeture(overlay);
  _pcFiltrerEquivLib();
  setTimeout(() => document.getElementById('pcEquivSearch')?.focus(), 100);
}

function _pcFiltrerEquivLib() {
  const q = (document.getElementById('pcEquivSearch')?.value || '').trim().toLowerCase();
  const list = document.getElementById('pcEquivList');
  if (!list) return;
  const items = !q ? [] : (_pcExercicesLib || []).filter(e => rechercheCorrespond(e.nom, q)).slice(0, 30);
  list.innerHTML = items.map(e => `
    <div class="sp-li" onclick="pcSelectionnerEquivLib(${e.id}, '${esc(e.nom).replace(/'/g, "\\'")}')" style="padding:11px 12px;border-bottom:1px solid #1e2235;cursor:pointer;font-size:14px;color:#e8eaf0;">
      ${esc(e.nom)}${e.groupe_musculaire ? `<span style="font-size:11px;color:#8892a4;margin-left:6px;">${esc(e.groupe_musculaire)}</span>` : ''}
    </div>`).join('') || (q ? `<div style="padding:12px 0;font-size:12px;color:#5a6172;">Aucun résultat dans la bibliothèque — clique "Utiliser ce nom" pour créer un nom libre.</div>` : '');
}

function pcSelectionnerEquivLib(exerciceLibId, nom) {
  pcCreerEquivalent(exerciceLibId, nom);
}

async function pcCreerEquivalent(exerciceLibId, nomLib) {
  const nomSaisi = (document.getElementById('pcEquivSearch')?.value || '').trim();
  const nom = nomLib || nomSaisi;
  if (!nom) return;
  const cibleId = _pcEquivCibleId;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices_equivalents`, {
      method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
      body: JSON.stringify({ programme_exercice_id: cibleId, nom, exercice_id: exerciceLibId || null })
    });
    if (!res.ok) throw new Error('supabase_' + res.status);
    const row = (await res.json())[0];
    _pcEquivalents[cibleId] = row;
    document.getElementById('pcEquivOverlay')?.remove();
    setPage('programme-client');
    await _pcPropagerEquivalentAutresBlocs(cibleId, nom, exerciceLibId || null);
    _pcNvOublier();
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

// Les blocs (Métabolique/Mécanique/Force…) dupliquent les mêmes séances/
// exercices pour chaque phase du programme — le même exercice "prévu" existe
// donc en plusieurs exemplaires (un client_programme_exercice distinct par
// bloc). Créer un équivalent dans un bloc doit se propager aux autres
// exemplaires du même exercice (même nom, ou même exercice_id si la
// bibliothèque coach est utilisée) pour que le client n'ait pas à recréer le
// même équivalent une fois arrivé dans le bloc suivant.
async function _pcPropagerEquivalentAutresBlocs(cibleId, nom, exerciceLibId) {
  const toutesExos = _pcAllSeances().flatMap(s => s.client_programme_exercices || []);
  const source = toutesExos.find(e => e.id === cibleId);
  if (!source) return;
  const nomNorm = (source.nom || '').trim().toLowerCase();
  const autres = toutesExos.filter(e =>
    e.id !== cibleId &&
    !_pcEquivalents[e.id] &&
    ((source.exercice_id && e.exercice_id === source.exercice_id) || (e.nom || '').trim().toLowerCase() === nomNorm)
  );
  if (!autres.length) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices_equivalents`, {
      method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
      body: JSON.stringify(autres.map(e => ({ programme_exercice_id: e.id, nom, exercice_id: exerciceLibId || null })))
    });
    if (res.ok) (await res.json()).forEach(row => { _pcEquivalents[row.programme_exercice_id] = row; });
  } catch(e) {}
}

// Bouton flèche (en plus du swipe natif, peu visible pour certains clients —
// signalé comme "on ne voit rien, on voit juste un 1 sur 2") pour naviguer
// entre l'exercice prévu et son équivalent.
function pcEquivSliderAller(exId, direction) {
  const slider = document.getElementById(`pcEquivSlider_${exId}`);
  if (!slider) return;
  const w = slider.clientWidth || 1;
  const cur = Math.round(slider.scrollLeft / w);
  const next = Math.max(0, Math.min(1, cur + direction));
  slider.scrollTo({ left: next * w, behavior: 'smooth' });
}

async function pcSupprimerEquivalent(programmeExerciceId, equivalentId) {
  if (!confirm('Supprimer cet exercice équivalent ? Les charges loguées dessus seront perdues.')) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices_equivalents?id=eq.${equivalentId}`, { method: 'DELETE', headers: supaHeaders({ Prefer: 'return=minimal' }) });
    delete _pcEquivalents[programmeExerciceId];
    _pcNvOublier();
    Object.keys(_pcEquivLogs).forEach(k => { if (k.startsWith(equivalentId + '|')) delete _pcEquivLogs[k]; });
    setPage('programme-client');
  } catch(e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

// ── Auto-édition — picker exercice (remplacer ou ajouter) ────────────────
async function pcOuvrirPickerExo(mode) {
  _pcExoPickerMode = mode;
  await _pcChargerExercicesLib();
  const overlay = document.createElement('div');
  overlay.id = 'pcExoPickerOverlay'; overlay.className = _spFen();
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1000;display:flex;align-items:flex-end;';
  const titre = mode.type === 'remplacer' ? _emo('🔁 ') + 'Remplacer l\'exercice' : (_spCl() ? '+ ' : '➕ ') + 'Ajouter un exercice';
  overlay.innerHTML = `
    <div class="sheet-body" style="background:#151a28;border-radius:20px 20px 0 0;width:100%;height:60vh;max-height:80vh;display:flex;flex-direction:column;margin:0 auto;max-width:520px;">
      <div class="sheet-handle" style="width:36px;height:4px;background:#2d3142;border-radius:2px;margin:10px auto 0;flex-shrink:0;"></div>
      <div style="padding:14px 20px 4px;font-size:16px;font-weight:700;color:#fff;">${titre}</div>
      <div style="padding:0 20px 10px;">
        <input id="pcExoPickerSearch" type="text" placeholder="Chercher un exercice…" oninput="_pcFiltrerExoPicker()" style="width:100%;font-size:16px;padding:11px 12px;border-radius:10px;border:1px solid #2d3142;background:#0f1117;color:#fff;">
      </div>
      <div id="pcExoPickerList" style="flex:1;overflow-y:auto;padding:0 20px 12px;"></div>
      <div style="padding:12px 20px calc(12px + env(safe-area-inset-bottom));">
        <button onclick="document.getElementById('pcExoPickerOverlay').remove()" style="width:100%;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#fff;font-size:14px;cursor:pointer;">Annuler</button>
      </div>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  attacherSwipeFermeture(overlay);
  _pcFiltrerExoPicker();
  setTimeout(() => document.getElementById('pcExoPickerSearch')?.focus(), 100);
}

function _pcFiltrerExoPicker() {
  const q = (document.getElementById('pcExoPickerSearch')?.value || '').trim().toLowerCase();
  const list = document.getElementById('pcExoPickerList');
  if (!list) return;
  const items = !q ? [] : (_pcExercicesLib || []).filter(e => rechercheCorrespond(e.nom, q)).slice(0, 30);
  list.innerHTML = items.map(e => `
    <div class="sp-li" onclick="pcChoisirExoPicker(${e.id}, '${esc(e.nom).replace(/'/g, "\\'")}')" style="padding:11px 12px;border-bottom:1px solid #1e2235;cursor:pointer;font-size:14px;color:#e8eaf0;">
      ${esc(e.nom)}${e.groupe_musculaire ? `<span style="font-size:11px;color:#8892a4;margin-left:6px;">${esc(e.groupe_musculaire)}</span>` : ''}
    </div>`).join('') || (q ? `<div class="sp-li sp-lib" onclick="pcChoisirExoPicker(null, null)" style="padding:12px;font-size:13px;color:#378ADD;cursor:pointer;">${_emo('➕ ') || '+ '}Utiliser « ${esc(q)} »</div>` : '');
}

async function pcChoisirExoPicker(exerciceLibId, nom) {
  const mode = _pcExoPickerMode;
  if (!mode) return;
  const nomFinal = nom || (document.getElementById('pcExoPickerSearch')?.value || '').trim();
  if (!nomFinal) return;
  document.getElementById('pcExoPickerOverlay')?.remove();
  if (mode.type === 'remplacer') await pcRemplacerExo(mode.exId, exerciceLibId || null, nomFinal);
  else await pcAjouterExoDansSeance(mode.seanceId, mode.ordreInsertion, exerciceLibId || null, nomFinal);
}

async function pcRemplacerExo(exId, exerciceLibId, nom) {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices?id=eq.${exId}`, {
      method: 'PATCH', headers: supaHeaders(), body: JSON.stringify({ nom, exercice_id: exerciceLibId })
    });
    if (!res.ok) throw new Error('supabase_' + res.status);
    const seance = _pcAllSeances().find(s => (s.client_programme_exercices || []).some(e => e.id === exId));
    const ex = seance && seance.client_programme_exercices.find(e => e.id === exId);
    if (ex) { ex.nom = nom; ex.exercice_id = exerciceLibId; }
    setPage('programme-client');
  } catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function pcAjouterExoDansSeance(seanceId, ordreInsertion, exerciceLibId, nom) {
  const seance = _pcAllSeances().find(s => s.id === seanceId);
  if (!seance) return;
  const exos = (seance.client_programme_exercices || []).slice().sort((a, b) => a.ordre - b.ordre);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices`, {
      method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
      body: JSON.stringify({ seance_id: seanceId, nom, exercice_id: exerciceLibId, ordre: ordreInsertion, series: 3, reps: '10-12', repos: "1'30", rir: '2-3' })
    });
    if (!res.ok) throw new Error('supabase_' + res.status);
    const nouvelle = (await res.json())[0];
    exos.splice(ordreInsertion, 0, nouvelle);
    await _pcRenumeroterExos(seance, exos);
  } catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function _pcRenumeroterExos(seance, exosOrdonnes) {
  const updates = [];
  exosOrdonnes.forEach((ex, i) => {
    if (ex.ordre !== i) {
      ex.ordre = i;
      updates.push(fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices?id=eq.${ex.id}`, { method: 'PATCH', headers: supaHeaders(), body: JSON.stringify({ ordre: i }) }));
    }
  });
  await Promise.all(updates);
  // seance provient de _pcAllSeances() (copie superficielle) — réassigner sa
  // propriété ne toucherait pas l'objet réel dans _pcClientProgramme.blocs.
  // On mute le tableau EN PLACE (même référence partagée par la copie et
  // l'original) pour que le nouvel ordre survive au prochain rendu.
  seance.client_programme_exercices.length = 0;
  seance.client_programme_exercices.push(...exosOrdonnes);
  setPage('programme-client');
}

async function pcSupprimerExo(exId) {
  if (!confirm('Supprimer cet exercice de la séance ? Les charges loguées dessus seront perdues.')) return;
  const seance = _pcAllSeances().find(s => (s.client_programme_exercices || []).some(e => e.id === exId));
  if (!seance) return;
  try {
    const equiv = _pcEquivalents[exId];
    if (equiv) {
      await fetch(`${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?equivalent_id=eq.${equiv.id}`, { method: 'DELETE', headers: supaHeaders({ Prefer: 'return=minimal' }) });
      await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices_equivalents?id=eq.${equiv.id}`, { method: 'DELETE', headers: supaHeaders({ Prefer: 'return=minimal' }) });
      delete _pcEquivalents[exId];
    }
    await fetch(`${SUPABASE_URL}/rest/v1/client_programme_logs?client_programme_exercice_id=eq.${exId}`, { method: 'DELETE', headers: supaHeaders({ Prefer: 'return=minimal' }) });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_exercices?id=eq.${exId}`, { method: 'DELETE', headers: supaHeaders({ Prefer: 'return=minimal' }) });
    if (!res.ok) throw new Error('supabase_' + res.status);
    const exos = (seance.client_programme_exercices || []).filter(e => e.id !== exId);
    await _pcRenumeroterExos(seance, exos);
  } catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); }
}

async function pcDeplacerExo(exId, direction) {
  const seance = _pcAllSeances().find(s => (s.client_programme_exercices || []).some(e => e.id === exId));
  if (!seance) return;
  const exos = (seance.client_programme_exercices || []).slice().sort((a, b) => a.ordre - b.ordre);
  const idx = exos.findIndex(e => e.id === exId);
  const cible = idx + direction;
  if (cible < 0 || cible >= exos.length) return;
  [exos[idx], exos[cible]] = [exos[cible], exos[idx]];
  await _pcRenumeroterExos(seance, exos);
}

// ── Auto-édition — réordonner les séances du bloc ─────────────────────────
async function pcDeplacerSeance(blocId, seanceId, direction) {
  const bloc = (_pcClientProgramme?.blocs || []).find(b => b.id === blocId);
  if (!bloc) return;
  const seances = (bloc.client_programme_seances || []).slice().sort((a, b) => a.ordre - b.ordre);
  const idx = seances.findIndex(s => s.id === seanceId);
  const cible = idx + direction;
  if (cible < 0 || cible >= seances.length) return;
  [seances[idx], seances[cible]] = [seances[cible], seances[idx]];
  const updates = [];
  seances.forEach((s, i) => {
    if (s.ordre !== i) {
      s.ordre = i;
      updates.push(fetch(`${SUPABASE_URL}/rest/v1/client_programme_seances?id=eq.${s.id}`, { method: 'PATCH', headers: supaHeaders(), body: JSON.stringify({ ordre: i }) }));
    }
  });
  await Promise.all(updates);
  bloc.client_programme_seances = seances;
  setPage('programme-client');
}

function pcOuvrirReorganiserSeances() {
  const overlay = document.createElement('div');
  overlay.id = 'pcReorderSeancesOverlay'; overlay.className = _spFen();
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1000;display:flex;align-items:flex-end;';
  overlay.innerHTML = `
    <div class="sheet-body" style="background:#151a28;border-radius:20px 20px 0 0;width:100%;height:60vh;max-height:80vh;display:flex;flex-direction:column;margin:0 auto;max-width:520px;">
      <div class="sheet-handle" style="width:36px;height:4px;background:#2d3142;border-radius:2px;margin:10px auto 0;flex-shrink:0;"></div>
      <div style="padding:14px 20px 4px;font-size:16px;font-weight:700;color:#fff;">${_emo('↕️ ')}Réorganiser mes séances</div>
      <div id="pcReorderSeancesList" style="flex:1;overflow-y:auto;padding:8px 20px 12px;"></div>
      <div style="padding:12px 20px calc(12px + env(safe-area-inset-bottom));">
        <button class="sp-go" onclick="document.getElementById('pcReorderSeancesOverlay').remove()" style="width:100%;padding:12px;background:#378ADD;border:none;border-radius:10px;color:#fff;font-size:14px;font-weight:700;cursor:pointer;">Terminé</button>
      </div>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  attacherSwipeFermeture(overlay);
  _pcRenderReorderSeancesList();
}

function _pcRenderReorderSeancesList() {
  const list = document.getElementById('pcReorderSeancesList');
  if (!list) return;
  const seances = _pcSeancesForBloc(_pcBlocId);
  list.innerHTML = seances.map((s, i) => `
    <div style="display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #1e2235;">
      <div class="sp-tab-e" style="flex:1;font-size:14px;color:#e8eaf0;">${esc(s.titre)}</div>
      <button onclick="pcDeplacerSeanceUI(${s.id},-1)" ${i === 0 ? 'disabled' : ''} style="width:34px;height:34px;border-radius:8px;background:#2d3142;border:none;color:#fff;font-size:15px;cursor:pointer;${i === 0 ? 'opacity:.35;' : ''}">▲</button>
      <button onclick="pcDeplacerSeanceUI(${s.id},1)" ${i === seances.length - 1 ? 'disabled' : ''} style="width:34px;height:34px;border-radius:8px;background:#2d3142;border:none;color:#fff;font-size:15px;cursor:pointer;${i === seances.length - 1 ? 'opacity:.35;' : ''}">▼</button>
    </div>`).join('');
}

async function pcDeplacerSeanceUI(seanceId, direction) {
  await pcDeplacerSeance(_pcBlocId, seanceId, direction);
  _pcRenderReorderSeancesList();
}

// ── Rendu ──────────────────────────────────────────────────────────────

function renderProgrammeClientPage() {
  if (S.page === 'programme-client-loading') {
    return `<div id="app">${renderHeader('Programme','',false)}<div class="page${_spCl()}">${renderSpinner()}</div>${renderNavBar('training')}</div>`;
  }
  if (_pcClientProgramme === 'error') {
    return `<div id="app">${renderHeader('Programme','',false)}<div class="page${_spCl()}">
      <div class="empty"><div class="empty-text">Erreur de chargement.</div>
      <button class="btn-secondary" style="margin-top:12px;" onclick="loadProgrammeClient()">Réessayer</button></div>
    </div>${renderNavBar('training')}</div>`;
  }
  if (_pcClientProgramme === 'brouillon') {
    return `<div id="app">${renderHeader('Programme','',false)}<div class="page${_spCl()}">
      <div class="empty"><div class="empty-text">${_emo('🛠️ ')}Ton coach prépare ton programme, reviens bientôt !</div></div>
    </div>${renderNavBar('training')}</div>`;
  }
  if (!_pcClientProgramme) {
    return `<div id="app">${renderHeader('Programme','',false)}<div class="page${_spCl()}">
      <div class="empty"><div class="empty-text">Aucun programme assigné pour l'instant.</div></div>
    </div>${renderNavBar('training')}</div>`;
  }
  if (_pcSubPage === 'seance') return renderPcSeancePage();
  if (_pcSubPage === 'suivi') return renderPcSuiviPage();
  return renderPcSelectorPage();
}

function _renderPcObjectifsBand() {
  const o = _pcObjectifs;
  if (!o) return '';
  const items = [];
  if (o.seances_cible) items.push({ v: o.seances_cible, l: 'séances/sem' });
  if (o.steps_cible) items.push({ v: (o.steps_cible >= 1000 ? Math.round(o.steps_cible/100)/10 + 'k' : o.steps_cible), l: 'pas/jour' });
  if (!items.length && !o.cardio_consigne) return '';
  return `<div class="card sp-obj" style="padding:12px 8px;margin-bottom:12px;">
    ${items.length ? `<div style="display:flex;justify-content:space-around;">
      ${items.map(it => `<div style="text-align:center;"><div class="sp-obj-v" style="font-size:16px;font-weight:700;color:var(--accent);">${it.v}</div><div class="sp-obj-l" style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:.5px;margin-top:2px;">${it.l}</div></div>`).join('')}
    </div>` : ''}
    ${o.cardio_consigne ? `<div class="sp-obj-c" style="text-align:center;font-size:12px;color:#8892a4;${items.length?'margin-top:8px;padding-top:8px;border-top:1px solid var(--border);':''}">${_emo('🏃 ')}${esc(o.cardio_consigne)}</div>` : ''}
  </div>`;
}

function renderPcSelectorPage() {
  const cp     = _pcClientProgramme;
  const blocs  = cp.blocs || [];
  const blocActifId = cp.bloc_actif_id || null;
  const blocSelectionne = blocs.find(b => b.id === _pcBlocId) || blocs[0];
  const seances    = _pcSeancesForBloc(_pcBlocId);
  const totalSem   = _pcSemainesForBloc(_pcBlocId);
  // Un bloc non actif reste consultable ET modifiable (saisie de logs) — seul le bloc actif
  // (⭐) sert de proposition par défaut à l'ouverture. Avant, un bloc non actif était figé en
  // lecture seule, ce qui forçait le coach à être hyper réactif pour activer le nouveau bloc
  // pile au bon moment (dernière séance du bloc en cours) sous peine de bloquer le client qui
  // a une séance d'avance de prête. Demande coach explicite : supprimer cette contrainte.
  const isReadonly = false;

  // Sélecteur de bloc — uniquement si multi-blocs
  let blocSelectorHtml = '';
  if (blocs.length > 1) {
    const pills = blocs.map(b => {
      const isSelected = b.id === _pcBlocId;
      const isActif    = b.id === blocActifId;
      const color      = PC_BLOC_COLOR[b.type] || '#666';
      const label      = _pcBlocLabel(b);
      return `<button onclick="pcChangerBloc(${b.id})" class="sp-pil${isSelected ? ' on' : ''}" style="--c:${color};
        padding:8px 16px;border-radius:20px;cursor:pointer;font-size:13px;font-weight:${isSelected?'700':'500'};
        border:2px solid ${isSelected ? color : 'var(--border)'};
        background:${isSelected ? color + '22' : 'transparent'};
        color:${isSelected ? color : 'var(--text-muted)'};">
        ${esc(label)}${isActif ? (_emo(' ⭐') || ' · en cours') : ''}
      </button>`;
    }).join('');
    const notice = isReadonly
      ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;">${_emo('👁 ')}Lecture seule — ce bloc n'est pas actif</div>`
      : '';
    blocSelectorHtml = `<div class="card">
      <div class="field-label">BLOC</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 0;">${pills}</div>
      ${notice}
    </div>`;
  }

  const optsSemaines = Array.from({ length: totalSem }, (_, i) => i + 1)
    .map(i => `<option value="${i}" ${i === _pcSemaine ? 'selected' : ''}>Semaine ${i}</option>`).join('');

  const optsSeances = seances.map(s =>
    `<option value="${s.id}" ${s.id === _pcSeanceId ? 'selected' : ''}>${esc(s.titre)}</option>`
  ).join('');

  const canGo = _pcSeanceId && seances.length > 0;

  return `<div id="app">
    ${renderHeader('Programme', '', false)}
    <div class="page${_spCl()}">
      ${_renderPcObjectifsBand()}
      ${_pcDemandeSalle()}
      <div class="card">
        <div class="field-label">PROGRAMME</div>
        <div class="sp-prog" style="font-size:15px;font-weight:600;color:var(--accent);padding:6px 0;">${esc(cp.nom)}</div>
      </div>
      ${blocSelectorHtml}
      <div class="card">
        <div class="field-label">SEMAINE</div>
        <select class="t-select" style="font-size:16px;" onchange="pcChangerSemaine(this.value)">${optsSemaines}</select>
      </div>
      <div class="card">
        <div class="field-label">SÉANCE</div>
        <select class="t-select" style="font-size:16px;" onchange="pcChangerSeance(this.value)">${optsSeances || '<option>—</option>'}</select>
      </div>
      ${_pcCarteSalles()}
      <button class="btn-primary" onclick="pcOuvrirSeance()" ${canGo ? '' : 'disabled'}>${isReadonly ? _emo('👁 ') + 'Voir la séance' : 'Commencer →'}</button>
      <button class="btn-secondary" onclick="pcOuvrirSuivi()" style="margin-top:8px;width:100%;">${_emo('📊 ')}Suivi des charges</button>
      ${(_pcAutoEdition() && !isReadonly && seances.length > 1) ? `<button class="btn-secondary sp-seul" onclick="pcOuvrirReorganiserSeances()" style="margin-top:8px;width:100%;">${_emo('↕️ ')}Réorganiser mes séances</button>` : ''}
      ${(typeof _slAccesAutorise === 'function' && _slAccesAutorise()) ? `<button class="btn-secondary" onclick="slOuvrir()" style="margin-top:8px;width:100%;">${_emo('📓 ')}Mes séances perso</button>` : ''}
      ${(typeof _slAccesAutorise === 'function' && _slAccesAutorise()) ? `<button class="btn-secondary" onclick="slOuvrirProgression('programme')" style="margin-top:8px;width:100%;">${_emo('📈 ')}Progression par exercice</button>` : ''}
    </div>
    ${renderNavBar('training')}
  </div>`;
}

function _pcMusclePanelHtml(seance) {
  const muscles = {};
  (seance.client_programme_exercices || []).forEach(ex => {
    const g = ex.groupe_musculaire || ex.muscle || ex.groupe || null;
    if (!g) return;
    muscles[g] = (muscles[g] || 0) + (parseInt(ex.series) || 3);
  });
  const entries = Object.entries(muscles).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  return `<div style="margin-bottom:6px;">
    <div class="sp-t" style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">Muscles</div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;">
      ${entries.map(([g, s]) => `<span class="sp-chip" style="font-size:11px;background:#1e2444;border:1px solid var(--border);border-radius:6px;padding:2px 8px;color:var(--text);"><strong style="color:var(--accent);">${s}S</strong> ${esc(g)}</span>`).join('')}
    </div>
  </div>`;
}

function _e1rm(charge, reps, rir) {
  const c = parseFloat(charge), r = parseInt(reps), ri = parseInt(rir) || 0;
  if (!c || !r) return null;
  const effectiveReps = r + ri;
  return c * (1 + effectiveReps / 30);
}

function _pcRenderChart(seance) {
  const totalSem = _pcSemainesForBloc(_pcBlocId);
  if (totalSem < 2) return '';
  const exos   = seance.client_programme_exercices || [];
  const colors = ['#378ADD', '#1D9E75', '#D85A30', '#a78bfa', '#f59e0b', '#ec4899', '#06b6d4', '#84cc16'];
  const W = 300, H = 90, PAD = 10;

  const series = exos.map((ex, ei) => {
    const data = [];
    for (let sem = 1; sem <= totalSem; sem++) {
      const vals = [];
      for (let s = 1; s <= (parseInt(ex.series) || 3); s++) {
        const log = _pcLogs[ex.id + '|' + sem + '|' + s];
        if (log?.charge && _pcCompte(log) && !nvDeleste(ex.nom)) {
          const v = _e1rm(log.charge, log.reps, log.rir);
          if (v) vals.push(v);
        }
      }
      data.push(vals.length ? Math.max(...vals) : null);
    }
    return { nom: ex.nom, data, color: colors[ei % colors.length] };
  });

  const allVals = series.flatMap(s => s.data.filter(v => v != null));
  if (!allVals.length) return `<div style="font-size:10px;color:var(--muted);text-align:center;padding:8px 0;font-style:italic;">Aucun log</div>`;

  const minV = Math.min(...allVals), maxV = Math.max(...allVals);
  const rangeV = maxV - minV || 1;
  const xOf = sem => PAD + (sem - 1) / (totalSem - 1) * (W - 2 * PAD);
  const yOf = v   => H - PAD - (v - minV) / rangeV * (H - 2 * PAD);

  let paths = '';
  series.forEach(s => {
    let d = '', last = null;
    s.data.forEach((v, i) => {
      if (v == null) { last = null; return; }
      const x = xOf(i + 1).toFixed(1), y = yOf(v).toFixed(1);
      d += last ? `L${x},${y}` : `M${x},${y}`;
      last = { x, y };
    });
    if (d) paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    s.data.forEach((v, i) => {
      if (v == null) return;
      paths += `<circle cx="${xOf(i+1).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2" fill="${s.color}"/>`;
    });
  });

  const legend = series.filter(s => s.data.some(v => v != null)).map(s =>
    `<span class="sp-leg" style="display:inline-flex;align-items:center;gap:3px;font-size:9px;color:var(--muted);">
      <span style="display:inline-block;width:12px;height:2px;background:${s.color};border-radius:1px;"></span>
      ${esc(s.nom.length > 16 ? s.nom.substring(0, 15) + '…' : s.nom)}
    </span>`).join('');

  return `<div>
    <div class="sp-t" style="font-size:9px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px;">Progression charge</div>
    <svg class="sp-graph" viewBox="0 0 ${W} ${H}" style="width:100%;display:block;overflow:visible;">
      <line x1="${PAD}" y1="${PAD}" x2="${PAD}" y2="${H-PAD}" stroke="#333" stroke-width="0.5"/>
      <line x1="${PAD}" y1="${H-PAD}" x2="${W-PAD}" y2="${H-PAD}" stroke="#333" stroke-width="0.5"/>
      ${paths}
    </svg>
    <div style="display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:4px;">${legend}</div>
  </div>`;
}

function _pcRightPanel(seance) {
  const musclesHtml = _pcMusclePanelHtml(seance);
  const chartHtml   = _pcAnimExos() ? '' : _pcRenderChart(seance); // retiré à la demande de Yohan : doublon avec « Sem N-1 »
  if (!musclesHtml && !chartHtml) return '';
  return `<div class="card" style="padding:12px;">
    ${chartHtml}
    ${musclesHtml && chartHtml ? '<div class="sp-trait" style="height:1px;background:var(--border);margin:8px 0;"></div>' : ''}
    ${musclesHtml}
  </div>`;
}

// « Dernière fois » du programme : date et salle réelle, sans les charges (déjà dans « Sem N-1 »).
// Machine ou poulie : dernière fois dans la salle de la séance (rien si jamais faite ici). Le reste est commun à toutes les salles.
function _pcDerniereFois(nom, exclure, libId, salle, uni) {
  const last = _hxDerniere(nom, _salOpts({ exclure, toutesMachines: true }, { nom, exId: libId, uni }, salle));
  // Jamais fait de cette façon (unilatéral ou non) : la charge de l'autre sert de repère
  if (!last) return _pcUniOk() && !_hxDerniere(nom, { exclure, toutesMachines: true, uni: !!uni }) ? _salRepere(nom, { exclure, toutesMachines: true, uni: !!uni }) : '';
  const lieu = _salActif() ? _salNom(_salDe(last.salle)) : '';
  return `<div class="sp-hx"><span style="color:#378ADD;font-weight:700;">Dernière fois</span> · ${last.date.split('-').reverse().slice(0, 2).join('/')}${lieu ? ' · ' + esc(lieu) : ''}${last.uni ? ' · unilatéral' : ''}</div>`;
}

// Rendu des lignes de séries, factorisé pour être utilisé identiquement côté
// exercice prévu ET côté exercice équivalent (mêmes cibles, juste une source
// de logs et un handler de sauvegarde différents).
const _pcCote = nom => typeof _coteLigne === 'function' ? _coteLigne(nom, _nvAutorise()) : ''; // « kg par côté » (seance-libre.js)
function _pcSetsHtml(nbSeries, semaine, getLog, getPrevLog, isReadonly, onchangeBuilder, validExId, indice) {
  let html = '';
  const bloc = f => _nvAutorise() && validExId ? `if(_pcRefuse('${f}',this,'${validExId}'))return;` : ''; // valeur impossible : refusée
  for (let s = 1; s <= nbSeries; s++) {
    const log = getLog(s) || {};
    const h = indice ? indice(s) : null; // dernière charge connue (toutes sources) → pré-inscrite en grisé
    const prevLog = getPrevLog(s);
    let refPrec = '';
    if (prevLog && _pcCompte(prevLog) && (prevLog.charge || prevLog.reps || prevLog.rir)) {
      const parts = [];
      if (prevLog.reps)   parts.push(prevLog.reps + ' reps');
      if (prevLog.charge) parts.push(prevLog.charge + ' kg'); else if (prevLog.charge === 0 && _pcDeleste(prevLog.client_programme_exercice_id || 'e' + prevLog.equivalent_id)) parts.push('sans aide');
      if (prevLog.rir)    parts.push('RIR ' + prevLog.rir);
      refPrec = `<div class="sp-prec" style="font-size:11px;color:#5a6172;margin-bottom:2px;padding-left:38px;">${prevLog._quand || 'Sem ' + (semaine - 1)} : ${parts.join(' · ')}</div>`;
    }
    const roAttr = isReadonly ? 'disabled style="opacity:.55;padding:6px 2px;"' : 'style="padding:6px 2px;"';
    const valOn = validExId && _pcSerieValidee(validExId, semaine, s);
    html += refPrec + `<div class="set-row${valOn ? ' valide' : ''}" id="pcrow-${validExId}-${semaine}-${s}">
      <span class="set-num">S${s}</span>
      <input class="set-input" type="text" inputmode="decimal" placeholder="${h ? _hxPh(h, 'reps', 'Rep') : 'Rep'}"    value="${log.reps   != null ? log.reps   : ''}" ${isReadonly ? 'disabled' : `onchange="${bloc('reps')}${onchangeBuilder(s,'reps')}"`}   ${roAttr}>
      <input class="set-input" type="text" inputmode="decimal" placeholder="${h ? _hxPh(h, 'charge', 'Kg') : 'Kg'}"     value="${log.charge != null ? log.charge : ''}" ${isReadonly ? 'disabled' : `onchange="${bloc('charge')}${onchangeBuilder(s,'charge')}"`} ${roAttr}>
      <input class="set-input" type="text" inputmode="decimal" placeholder="RIR"    value="${esc(log.rir || '')}"                   ${isReadonly ? 'disabled' : `onchange="${bloc('rir')}${onchangeBuilder(s,'rir')}"`}    ${roAttr}>
      ${validExId && _nvAutorise() ? `<button class="set-ok" onclick="pcValiderSerie('${validExId}',${s})" aria-label="Valider la série">✓</button>` : ''}
    </div>`;
  }
  return html;
}

function renderPcSeancePage() {
  const seance = _pcSeancesForBloc(_pcBlocId).find(s => s.id === _pcSeanceId)
    || _pcAllSeances().find(s => s.id === _pcSeanceId);
  if (!seance) { _pcSubPage = 'selector'; return renderPcSelectorPage(); }

  const cp          = _pcClientProgramme;
  // Voir le commentaire de renderPcSelectorPage — un bloc non actif reste modifiable.
  const isReadonly  = false;
  const totalSem    = _pcSemainesForBloc(_pcBlocId);
  const blocSeances = _pcSeancesForBloc(_pcBlocId);

  const optsSemaines = Array.from({ length: totalSem }, (_, i) => i + 1)
    .map(i => `<option value="${i}" ${i === _pcSemaine ? 'selected' : ''}>Semaine ${i}</option>`).join('');
  const optsSeances = blocSeances.map(s => `<option value="${s.id}" ${s.id === _pcSeanceId ? 'selected' : ''}>${esc(s.titre)}</option>`).join('');

  if (typeof _hxAssure === 'function') _hxAssure('programme-client');
  const salleSeance = _pcSalleSeance(seance.id, _pcSemaine);
  // « Dernière fois » toutes sources (séance libre, perso, autre programme) — masqué si c'est déjà la Sem N-1 affichée série par série
  const hxDerniereFois = ex => {
    if (typeof _hxDerniere !== 'function') return '';
    const cur = 'g' + ex.id + '|' + _pcSemaine, prev = 'g' + ex.id + '|' + (_pcSemaine - 1);
    if (_pcAnimExos()) return _pcDerniereFois(ex.nom, cur, ex.exercice_id, salleSeance, _pcUniExo(ex.id, _pcSemaine));
    // Comptes « plusieurs salles » : pas encore de choix de salle dans le programme → machines = salle principale
    const o = typeof _salOpts === 'function' && _salAutorise() ? _salOpts({ exclure: cur }, { nom: ex.nom, exId: ex.exercice_id }, _salPrincipale()) : { exclure: cur };
    const last = _hxDerniere(ex.nom, o);
    return last && last.key !== prev ? _hxHtml(ex.nom, o) : (!last ? _hxHtml(ex.nom, o) : '');
  };
  const exercicesAvecEquiv = [];
  const ssInfos = _supersetInfos(seance.client_programme_exercices || []);
  const exosHtml = (seance.client_programme_exercices || []).map((ex, idx) => {
    const ss = ssInfos[idx];
    const nbSeries = parseInt(ex.series) || 3;
    const equiv = _pcEquivalents[ex.id];
    const setsHtml = _pcSetsHtml(nbSeries, _pcSemaine,
      s => _pcLogs[ex.id + '|' + _pcSemaine + '|' + s],
      _pcPrecSalle(ex.nom, ex.exercice_id, 'g' + ex.id + '|' + _pcSemaine, salleSeance, nbSeries, s => _pcLogs[ex.id + '|' + (_pcSemaine - 1) + '|' + s], _pcUniExo(ex.id, _pcSemaine)),
      isReadonly,
      (s, field) => `pcSauverLog(${ex.id},${s},'${field}',this.value)`,
      ex.id,
      typeof _hxIndice === 'function' && !_pcAnimExos() ? _hxIndice(ex.nom, { exclure: 'g' + ex.id + '|' + _pcSemaine }) : null);
    const commentaireLog = _pcLogs[ex.id + '|' + _pcSemaine + '|1'] || {};
    const cibleLigne1 = [
      ex.series ? ex.series + ' séries' : '',
      ex.reps   ? '× ' + ex.reps        : ''
    ].filter(Boolean).join(' ');
    const cibleLigne2 = [
      ex.rir    ? 'RIR ' + ex.rir     : '',
      ex.repos  ? (_emo('⏱ ') || 'Repos ') + ex.repos    : '',
      ex.tempo  ? 'tempo ' + ex.tempo : ''
    ].filter(Boolean).join(' · ');

    _pcNotesCoach[idx] = { nom: ex.nom, note: ex.notes || '' };

    const panelPrevu = `${_pcMachineHtml(ex.exercice_id, ex.nom, 'e' + ex.id, isReadonly)}${_pcUniHtml(ex.id, false, hxDerniereFois(ex))}<div style="height:6px;"></div>${_pcCote(ex.nom)}${setsHtml}
      <textarea class="bilan-input" rows="3" placeholder="Note…"
        ${isReadonly ? 'disabled' : `onchange="pcSauverCommentaire(${ex.id},this.value)"`}
        style="margin-top:6px;font-size:16px;${isReadonly?'opacity:.55;':''}">${esc(commentaireLog.commentaire || '')}</textarea>
      ${!equiv && !isReadonly ? `<button class="sp-plat sp-bleu" onclick="pcOuvrirCreerEquivalent(${ex.id})" style="margin-top:8px;width:100%;background:transparent;border:1px dashed #378ADD66;border-radius:8px;padding:8px;color:#378ADD;font-size:12px;font-weight:600;cursor:pointer;">${_emo('🔁 ','echange')}Exercice indisponible ? Créer un équivalent</button>` : ''}`;

    let bodyHtml;
    if (equiv) {
      exercicesAvecEquiv.push(ex.id);
      const setsHtmlEquiv = _pcSetsHtml(nbSeries, _pcSemaine,
        s => _pcEquivLogs[equiv.id + '|' + _pcSemaine + '|' + s],
        _pcPrecSalle(equiv.nom, equiv.exercice_id, 'e' + equiv.id + '|' + _pcSemaine, salleSeance, nbSeries, s => _pcEquivLogs[equiv.id + '|' + (_pcSemaine - 1) + '|' + s], _pcUniExo(equiv.id, _pcSemaine, true)),
        isReadonly,
        (s, field) => `pcSauverLogEquivalent(${equiv.id},${s},'${field}',this.value)`,
        'e' + equiv.id,
        typeof _hxIndice === 'function' && !_pcAnimExos() ? _hxIndice(equiv.nom, { exclure: 'e' + equiv.id + '|' + _pcSemaine }) : null);
      const equivCommentLog = _pcEquivLogs[equiv.id + '|' + _pcSemaine + '|1'] || {};
      bodyHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <button class="sp-fl" id="pcEquivPrev_${ex.id}" onclick="pcEquivSliderAller(${ex.id},-1)" style="width:30px;height:30px;border-radius:50%;background:#378ADD22;border:1px solid #378ADD55;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;touch-action:manipulation;-webkit-tap-highlight-color:transparent;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#378ADD" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <div class="sp-dots" id="pcEquivDots_${ex.id}" style="flex:1;text-align:center;font-size:11.5px;font-weight:700;color:var(--muted);">Exercice prévu</div>
          <button class="sp-fl" id="pcEquivNext_${ex.id}" onclick="pcEquivSliderAller(${ex.id},1)" style="width:30px;height:30px;border-radius:50%;background:#a78bfa22;border:1px solid #a78bfa55;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;touch-action:manipulation;-webkit-tap-highlight-color:transparent;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
        <div id="pcEquivSlider_${ex.id}" style="display:flex;overflow-x:scroll;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none;gap:0;">
          <div style="min-width:100%;scroll-snap-align:start;box-sizing:border-box;">${panelPrevu}</div>
          <div style="min-width:100%;scroll-snap-align:start;box-sizing:border-box;">
            <div class="sp-eq" style="font-size:11px;color:#a78bfa;font-weight:600;margin-bottom:8px;">≡ ${esc(equiv.nom)}${_pcMuscleHtml(equiv.exercice_id, equiv.nom)}</div>
            ${_pcMachineHtml(equiv.exercice_id, equiv.nom, 'q' + equiv.id, isReadonly)}
            ${_pcUniHtml(equiv.id, true, '')}
            ${_pcCote(equiv.nom)}${setsHtmlEquiv}
            <textarea class="bilan-input" rows="3" placeholder="Note…"
              ${isReadonly ? 'disabled' : `onchange="pcSauverCommentaireEquivalent(${equiv.id},this.value)"`}
              style="margin-top:6px;font-size:16px;${isReadonly?'opacity:.55;':''}">${esc(equivCommentLog.commentaire || '')}</textarea>
            ${!isReadonly ? `<button class="sp-plat sp-rouge" onclick="pcSupprimerEquivalent(${ex.id},${equiv.id})" style="margin-top:8px;width:100%;background:transparent;border:1px solid #e05c5c55;border-radius:8px;padding:8px;color:#e05c5c;font-size:12px;font-weight:600;cursor:pointer;">${_emo('🗑 ','corbeille')}Supprimer cet exercice équivalent</button>` : ''}
          </div>
        </div>`;
    } else {
      bodyHtml = panelPrevu;
    }

    const editerActif = _pcEditMode && !isReadonly && _pcAutoEdition();
    const editToolbar = editerActif ? `
      <div style="display:flex;gap:6px;margin-top:8px;">
        <button class="sp-ed sp-seul" onclick="pcDeplacerExo(${ex.id},-1)" style="padding:7px 10px;background:#2d3142;border:none;border-radius:8px;color:#fff;font-size:13px;cursor:pointer;">▲</button>
        <button class="sp-ed sp-seul" onclick="pcDeplacerExo(${ex.id},1)" style="padding:7px 10px;background:#2d3142;border:none;border-radius:8px;color:#fff;font-size:13px;cursor:pointer;">▼</button>
        <button class="sp-ed sp-seul" onclick="pcOuvrirPickerExo({type:'remplacer',exId:${ex.id}})" style="flex:1;padding:7px;background:#378ADD22;border:1px solid #378ADD55;border-radius:8px;color:#378ADD;font-size:12px;font-weight:600;cursor:pointer;">${_emo('🔁 ','echange')}Remplacer</button>
        <button class="sp-ed sp-seul" onclick="pcSupprimerExo(${ex.id})" style="padding:7px 10px;background:#e05c5c22;border:1px solid #e05c5c55;border-radius:8px;color:#e05c5c;font-size:13px;cursor:pointer;">${_emo('🗑','corbeille')}</button>
      </div>` : '';

    const gifUrl = ex.exercice_id != null ? (_pcGifMap || {})[ex.exercice_id] : null;
    const gifThumb = gifUrl ? `<div onclick="ouvrirImagePleinEcran('${esc(gifUrl)}')" style="width:44px;height:44px;background:#eef1f8;border-radius:8px;flex-shrink:0;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;"><img src="${esc(gifUrl)}" style="width:38px;height:38px;object-fit:contain;" alt="" /></div>` : '';

    return `<div class="card sp-exo" style="padding:10px;${ss?`border-left:3px solid ${ss.couleur};`:''}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:7px;gap:6px;">
        ${gifThumb}
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:7px;">
            ${ss ? `<span class="sp-ss" style="font-size:10px;font-weight:700;color:#fff;background:${ss.couleur};border-radius:5px;padding:2px 6px;flex-shrink:0;" title="Superset — à enchaîner avec l'autre exercice ${ss.label[0]}">${ss.label}</span>` : ''}
            <div class="sp-nom" style="font-size:14px;font-weight:600;line-height:1.3;">${idx + 1}. ${esc(ex.nom)}</div>
            ${ex.notes ? `<button class="sp-note" onclick="pcAfficherNoteCoach(${idx})" style="background:#4f8ef722;border:1px solid #4f8ef755;border-radius:50%;width:24px;height:24px;padding:0;font-size:13px;cursor:pointer;line-height:24px;text-align:center;flex-shrink:0;${_pcAnimExos() ? 'color:#7db0ff;' : ''}">${_emo('💬','bulle')}</button>` : ''}
          </div>
          ${_pcMuscleHtml(ex.exercice_id, ex.nom)}
          ${cibleLigne1 ? `<div class="sp-cible" style="font-size:11px;color:var(--muted);margin-top:2px;">${cibleLigne1}</div>` : ''}
          ${cibleLigne2 ? `<div class="sp-cible sp-cible2" style="font-size:11px;color:#5a8aaa;margin-top:1px;">${cibleLigne2}</div>` : ''}
        </div>
        ${ex.repos ? `<button class="chrono-btn-trigger" data-repos="${esc(ex.repos).replace(/"/g,'&quot;')}" style="min-width:44px;min-height:44px;border-radius:10px;background:#2d3142;border:none;font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;touch-action:manipulation;-webkit-tap-highlight-color:transparent;">${_emo('⏱','chrono')}</button>` : ''}
      </div>
      ${bodyHtml}
      ${editToolbar}
    </div>`;
  });

  const editerActifGlobal = _pcEditMode && !isReadonly && _pcAutoEdition();
  const inserter = ordreInsertion => `<div style="display:flex;justify-content:center;margin:2px 0;">
    <button class="sp-ins sp-seul" onclick="pcOuvrirPickerExo({type:'ajouter',seanceId:${seance.id},ordreInsertion:${ordreInsertion}})" style="width:32px;height:32px;border-radius:50%;background:#378ADD22;border:1px dashed #378ADD66;color:#378ADD;font-size:17px;line-height:1;cursor:pointer;">+</button>
  </div>`;
  let exosHtmlFinal;
  if (editerActifGlobal) {
    const blocks = [inserter(0)];
    exosHtml.forEach((block, i) => { blocks.push(block); blocks.push(inserter(i + 1)); });
    exosHtmlFinal = blocks.join('');
  } else {
    exosHtmlFinal = exosHtml.join('') || `<div class="empty"><div class="empty-text">Aucun exercice dans cette séance.</div></div>`;
  }

  setTimeout(() => {
    exercicesAvecEquiv.forEach(exId => {
      const slider = document.getElementById(`pcEquivSlider_${exId}`);
      const dots = document.getElementById(`pcEquivDots_${exId}`);
      if (!slider) return;
      const equiv = _pcEquivalents[exId];
      const prevBtn = document.getElementById(`pcEquivPrev_${exId}`);
      const nextBtn = document.getElementById(`pcEquivNext_${exId}`);
      const majLabel = () => {
        const optIdx = Math.min(1, Math.round(slider.scrollLeft / (slider.clientWidth || 1)));
        if (dots) {
          dots.textContent = optIdx === 0 ? 'Exercice prévu' : `≡ ${equiv ? equiv.nom : 'Équivalent'}`;
          dots.style.color = optIdx === 0 ? '#378ADD' : '#a78bfa';
        }
        // Rien avant le premier panneau, rien après le dernier — la flèche
        // correspondante disparaît plutôt que de rester cliquable dans le vide.
        if (prevBtn) prevBtn.style.visibility = optIdx === 0 ? 'hidden' : 'visible';
        if (nextBtn) nextBtn.style.visibility = optIdx === 1 ? 'hidden' : 'visible';
      };
      slider.addEventListener('scroll', majLabel, { passive: true });
      majLabel();
    });
  }, 150);

  const rightPanel = _pcRightPanel(seance);
  return `<div id="app">
    ${renderHeader(esc(seance.titre), 'Semaine ' + _pcSemaine, false)}
    <div class="page${_pcAnimExos() ? ' sp' : ''}">
      ${_pcAnimExos() && !isReadonly ? _slChrHtml() : ''}
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <select class="t-select" style="flex:1;font-size:16px;" onchange="pcChangerSeanceNav(this.value)">${optsSeances}</select>
        <select class="t-select" style="flex:1;font-size:16px;" onchange="pcChangerSemaineNav(this.value)">${optsSemaines}</select>
      </div>
      ${_pcBandeauSalle(seance.id)}
      ${isReadonly ? `<div style="font-size:12px;color:var(--text-muted);background:var(--surface-2);border-radius:8px;padding:8px 12px;margin-bottom:12px;">${_emo('👁 ')}Lecture seule — ce bloc n'est pas actif. Aucune saisie possible.</div>` : ''}
      ${_pcOfflinePendingCount() > 0 ? `<div class="sp-alerte" style="font-size:12px;color:#f0a500;background:#f0a50018;border:1px solid #f0a50044;border-radius:8px;padding:8px 12px;margin-bottom:12px;">${_emo('⏳ ')}Sauvegarde en attente de connexion — tes saisies (${_pcOfflinePendingCount()}) sont gardées sur ton téléphone et s'enverront automatiquement dès que le réseau revient. Ne quitte pas la page.</div>` : ''}
      ${(_pcAutoEdition() && !isReadonly) ? `<button class="btn-secondary sp-seul" onclick="pcToggleEdition()" style="margin-bottom:12px;width:100%;">${_pcEditMode ? _emo('✅ ', 'coche') + 'Terminer la modification' : _emo('✏️ ', 'crayon') + 'Modifier cette séance'}</button>` : ''}
      ${rightPanel ? `<div style="margin-bottom:12px;">${rightPanel}</div>` : ''}
      ${exosHtmlFinal}
      ${!isReadonly ? `<button id="pcValiderSeanceBtn" class="btn-primary" onclick="pcValiderSeance()" style="margin-top:8px;width:100%;">${_pcLibelleFin()}</button>` : ''}
      <button class="btn-secondary" onclick="pcRetourSelector()" style="margin-top:8px;width:100%;">← Retour</button>
    </div>
    ${renderNavBar('training')}
  </div>`;
}

// ── Interactions ────────────────────────────────────────────────────────

function pcChangerSemaine(val) { _pcSemaine = parseInt(val) || 1; setPage('programme-client'); }
function pcChangerSeance(val)  { _pcSeanceId = parseInt(val) || val; setPage('programme-client'); }
function pcChangerBloc(blocId) {
  _pcBlocId  = blocId;
  _pcSemaine = 1;
  const firstSeance = _pcSeancesForBloc(blocId)[0];
  _pcSeanceId = firstSeance ? firstSeance.id : null;
  setPage('programme-client');
}

async function pcOuvrirSeance() {
  if (!_pcSeanceId) return;
  if (typeof _hxInvalider === 'function') _hxInvalider();
  _pcSubPage = 'seance';
  // « Commencer » lance la durée, sauf si des séries sont déjà validées (séance passée qu'on relit) : elle partira à la prochaine série validée
  if (_pcAnimExos() && !_pcBilanSeries().faites) _pcDureeLancer();
  setPage('programme-client');
}

function pcRetourSelector() {
  _pcSubPage = 'selector';
  setPage('programme-client');
}

function pcChangerSemaineNav(val) {
  _pcSemaine = parseInt(val) || 1;
  setPage('programme-client');
}

function pcChangerSeanceNav(val) {
  _pcSeanceId = parseInt(val) || val;
  setPage('programme-client');
}

const XP_SEANCE_VALIDEE = 10;

// Valide la séance du jour : coche training=true dans le vrai bilan de la
// semaine en cours (comme verifierEtCocherTraining côté PWA) et crédite
// l'XP séance — une seule fois par jour, dédoublonné via
// jours[idx].seance_validee (pas un flag localStorage).
async function pcValiderSeance() {
  if (_pcSuitValidation() && !(await _pcConfirmerFin())) return;
  const btn = document.getElementById('pcValiderSeanceBtn');
  rpArreter(); let finie = true;
  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const clientId = getClient();
    const recap = _pcAnimExos() ? await _pcRecapSeance() : null; // comptes de test : l'animation joue à chaque fin de séance, même déjà comptée
    const { id, jours } = await _supaBilanNonEnvoye(clientId);
    const idx = _jourIdxAujourdhui();
    const jourAuj = jours[idx] || {};
    if (jourAuj.seance_validee) {
      if (recap) nvAnimSeance(Object.assign(recap, { note: 'Une séance est déjà comptée aujourd\'hui : pas d\'XP en plus.' }));
      else showToast('Tu as déjà validé une séance aujourd\'hui. Reviens demain !', '#f0a500');
      if (btn) { btn.disabled = false; btn.textContent = _pcLibelleFin(); }
      return;
    }
    jours[idx] = { ...jourAuj, training: true, seance_validee: true };
    const ok = await _supaPatchJoursBilan(id, jours);
    if (!ok) {
      // Bilan de la semaine déjà envoyé au coach — verrouillé (voir _supaPatchJoursBilan). Les
      // séries loggées restent bien enregistrées (client_programme_logs, table séparée), seul
      // le décompte "séance validée"/l'XP de la journée ne peut plus être crédité pour cette semaine.
      if (recap) nvAnimSeance(Object.assign(recap, { note: 'Bilan de la semaine déjà envoyé : séance non comptée dans le suivi hebdo.' }));
      else showToast('Bilan de la semaine déjà envoyé — séance non comptée dans le suivi hebdo.', '#f0a500');
      return;
    }
    const xpGagne = await _supaIncrementerXpTotal(clientId, XP_SEANCE_VALIDEE);
    if (recap) nvAnimSeance(Object.assign(recap, { xp: xpGagne })); else _pcFlashSeanceValidee(xpGagne);
    if (typeof rafraichirProgressionEtDeblocages === 'function') rafraichirProgressionEtDeblocages();
  } catch(e) {
    finie = false; // réseau absent : la durée continue, on pourra réessayer
    showToast('Erreur : ' + e.message, '#c0392b');
  } finally {
    if (finie) _pcDureeFinir();
    if (btn) { btn.disabled = false; btn.textContent = _pcLibelleFin(); }
  }
}

function _pcFlashSeanceValidee(xpGagne) {
  const flash = document.createElement('div');
  flash.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#1D9E75;color:#fff;padding:20px 32px;border-radius:18px;font-size:20px;font-weight:700;z-index:9999;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,.4);pointer-events:none;';
  flash.innerHTML = _emo('🏆 ') + 'Séance validée !' + ((xpGagne && !(typeof modeSimplifieActif === 'function' && modeSimplifieActif())) ? `<div style="font-size:15px;margin-top:6px;">${_emo('🎉 ')}+${xpGagne} XP</div>` : '');
  document.body.appendChild(flash);
  setTimeout(() => { flash.style.transition = 'opacity .5s'; flash.style.opacity = '0'; setTimeout(() => flash.remove(), 500); }, 2200);
}

async function pcSauverLog(exerciceId, serie, field, value, sem) {
  const semaine = sem || _pcSemaine; // capturé ici, jamais relu depuis le global plus tard (le client
  // peut changer de semaine avant que le retry ne s'exécute — voir _pcEnvoyerLogAvecRetry)
  const key = exerciceId + '|' + semaine + '|' + serie;
  const current = _pcLogs[key] || {
    client_programme_exercice_id: exerciceId,
    semaine: semaine,
    numero_serie: serie,
    charge: null, reps: null, rir: null, commentaire: null
  };
  const parsed = field === 'charge' ? _pcKg(exerciceId, value)
    : field === 'reps'   ? (parseInt(value)   || null)
    : field === 'valide' ? !!value
    : field === 'salle_id' || field === 'unilateral' ? value
    : (value || null);
  // Mise à jour optimiste avant le fetch pour que les appels rapides successifs
  // lisent toujours l'état le plus récent (évite race condition reps/charge)
  const salle = _pcSalleExo(exerciceId, semaine);
  _pcLogs[key] = _pcAvecSalle(Object.assign({}, current, { [field]: parsed }), salle, _pcUniExo(exerciceId, semaine, false, true));
  const bascule = _pcBasculeAuto(current, field, parsed); // série tapée mais pas encore validée, ou validée puis vidée
  if (bascule) _pcLogs[key].valide = false;
  const hist = _pcPourHistorique(current, _pcLogs[key]);
  if (typeof _hcEnregistrer === 'function' && field !== 'commentaire' && field !== 'salle_id' && field !== 'unilateral' && hist) {
    const se = _pcAllSeances().find(x => (x.client_programme_exercices || []).some(e => e.id === exerciceId));
    const ex = se && se.client_programme_exercices.find(e => e.id === exerciceId);
    if (ex) _hcEnregistrer('prog', 'g' + exerciceId + '|' + semaine, ex.nom, (se.titre || '') + ' · S' + semaine, serie, hist, undefined, salle);
  }
  // Persisté en local AVANT toute tentative réseau — si la connexion coupe ou que l'app se
  // ferme avant confirmation serveur, la valeur n'est jamais perdue (rejouée au prochain
  // chargement / retour en ligne, voir _pcFlushOfflineQueue).
  _pcOfflineUpsert({ kind:'log', id: exerciceId, semaine, serie, field, value: parsed });

  // Sérialise les requêtes pour cette clé : chaque item lit l'état courant au moment
  // de son exécution, pas au moment de l'enqueue
  _pcSaveQueues[key] = (_pcSaveQueues[key] || Promise.resolve()).then(() => _pcEnvoyerLogAvecRetry(exerciceId, semaine, serie, field, key));
  if (bascule) return pcSauverLog(exerciceId, serie, 'valide', false, semaine);
  return _pcSaveQueues[key];
}

// Envoie le champ modifié, avec retries à backoff exponentiel (1s, 2s, 4s… jusqu'à 30s, 6
// tentatives) en cas d'échec réseau — au lieu d'abandonner silencieusement au premier échec.
// Au-delà des tentatives immédiates, l'entrée reste dans la file locale (_pcOfflineUpsert) et
// sera rejouée au prochain chargement de l'app ou au prochain événement `online`.
async function _pcEnvoyerLogAvecRetry(exerciceId, semaine, serie, field, key, attempt){
  attempt = attempt || 0;
  const log = _pcLogs[key];
  try {
    if (log.id) {
      // Enregistrement existant : PATCH sur un seul champ, aucun risque d'écraser les autres
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/client_programme_logs?id=eq.${log.id}`,
        // suggere: false = touchée par le client, ce n'est plus une charge écrite par « Calculer les charges »
        { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(['charge', 'reps', 'rir', 'valide'].includes(field) ? { [field]: log[field], suggere: false } : { [field]: log[field] }) }
      );
      if (!res.ok) throw new Error('save_failed_' + res.status);
    } else {
      // Nouveau : POST avec tous les champs non-null accumulés jusqu'ici
      const body = { client_programme_exercice_id: exerciceId, semaine, numero_serie: serie };
      if (log.charge != null || log.reps != null || log.rir != null) body.suggere = false;
      if (log.charge      != null) body.charge      = log.charge;
      if (log.reps        != null) body.reps        = log.reps;
      if (log.rir         != null) body.rir         = log.rir;
      if (log.commentaire != null) body.commentaire = log.commentaire;
      if (log.valide      != null) body.valide      = log.valide;
      if (log.salle_id    != null) body.salle_id    = log.salle_id;
      if (log.unilateral  != null) body.unilateral  = log.unilateral;
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/client_programme_logs?on_conflict=client_programme_exercice_id,semaine,numero_serie`,
        { method: 'POST', headers: supaHeaders({ Prefer: 'return=representation,resolution=merge-duplicates' }), body: JSON.stringify(body) }
      );
      if (!res.ok) throw new Error('save_failed_' + res.status);
      const rows = await res.json();
      // On récupère uniquement l'id pour les PATCH suivants ; on garde l'état optimiste
      if (rows[0]?.id) _pcLogs[key] = Object.assign({}, _pcLogs[key], { id: rows[0].id });
    }
    _pcOfflineRemove('log', exerciceId, semaine, serie, field);
  } catch(e) {
    if (attempt >= 6) return; // reste dans la file locale, rejoué au prochain chargement/online
    await new Promise(r => setTimeout(r, Math.min(30000, 1000 * Math.pow(2, attempt))));
    return _pcEnvoyerLogAvecRetry(exerciceId, semaine, serie, field, key, attempt + 1);
  }
}

async function pcSauverCommentaire(exerciceId, value) {
  await pcSauverLog(exerciceId, 1, 'commentaire', value);
}

// Copie exacte du pattern anti-race-condition de pcSauverLog, juste vers la
// table dédiée aux exercices équivalents (clé equivalentId au lieu de exerciceId).
async function pcSauverLogEquivalent(equivalentId, serie, field, value, sem) {
  const semaine = sem || _pcSemaine;
  const key = equivalentId + '|' + semaine + '|' + serie;
  const current = _pcEquivLogs[key] || {
    equivalent_id: equivalentId,
    semaine: semaine,
    numero_serie: serie,
    charge: null, reps: null, rir: null, commentaire: null
  };
  const parsed = field === 'charge' ? _pcKg('e' + equivalentId, value)
    : field === 'reps'   ? (parseInt(value)   || null)
    : field === 'valide' ? !!value
    : field === 'salle_id' || field === 'unilateral' ? value
    : (value || null);
  const salle = _pcSalleExo(equivalentId, semaine, true);
  _pcEquivLogs[key] = _pcAvecSalle(Object.assign({}, current, { [field]: parsed }), salle, _pcUniExo(equivalentId, semaine, true, true));
  const bascule = _pcBasculeAuto(current, field, parsed); // série tapée mais pas encore validée, ou validée puis vidée
  if (bascule) _pcEquivLogs[key].valide = false;
  const hist = _pcPourHistorique(current, _pcEquivLogs[key]);
  if (typeof _hcEnregistrer === 'function' && field !== 'commentaire' && field !== 'salle_id' && field !== 'unilateral' && hist) {
    const eq = Object.values(_pcEquivalents).find(e => e.id === equivalentId);
    const se = eq && _pcAllSeances().find(x => (x.client_programme_exercices || []).some(e => e.id === eq.programme_exercice_id));
    if (eq) _hcEnregistrer('equiv', 'e' + equivalentId + '|' + semaine, eq.nom, se ? (se.titre || '') + ' · S' + semaine : '', serie, hist, undefined, salle);
  }
  _pcOfflineUpsert({ kind:'log_equiv', id: equivalentId, semaine, serie, field, value: parsed });

  _pcEquivSaveQueues[key] = (_pcEquivSaveQueues[key] || Promise.resolve()).then(() => _pcEnvoyerLogEquivAvecRetry(equivalentId, semaine, serie, field, key));
  if (bascule) return pcSauverLogEquivalent(equivalentId, serie, 'valide', false, semaine);
  return _pcEquivSaveQueues[key];
}

// Copie exacte du pattern retry/offline de _pcEnvoyerLogAvecRetry, vers la table dédiée aux
// exercices équivalents.
async function _pcEnvoyerLogEquivAvecRetry(equivalentId, semaine, serie, field, key, attempt){
  attempt = attempt || 0;
  const log = _pcEquivLogs[key];
  try {
    if (log.id) {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?id=eq.${log.id}`,
        { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ [field]: log[field] }) }
      );
      if (!res.ok) throw new Error('save_failed_' + res.status);
    } else {
      const body = { equivalent_id: equivalentId, semaine, numero_serie: serie };
      if (log.charge      != null) body.charge      = log.charge;
      if (log.reps        != null) body.reps        = log.reps;
      if (log.rir         != null) body.rir         = log.rir;
      if (log.commentaire != null) body.commentaire = log.commentaire;
      if (log.valide      != null) body.valide      = log.valide;
      if (log.salle_id    != null) body.salle_id    = log.salle_id;
      if (log.unilateral  != null) body.unilateral  = log.unilateral;
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?on_conflict=equivalent_id,semaine,numero_serie`,
        { method: 'POST', headers: supaHeaders({ Prefer: 'return=representation,resolution=merge-duplicates' }), body: JSON.stringify(body) }
      );
      if (!res.ok) throw new Error('save_failed_' + res.status);
      const rows = await res.json();
      if (rows[0]?.id) _pcEquivLogs[key] = Object.assign({}, _pcEquivLogs[key], { id: rows[0].id });
    }
    _pcOfflineRemove('log_equiv', equivalentId, semaine, serie, field);
  } catch(e) {
    if (attempt >= 6) return;
    await new Promise(r => setTimeout(r, Math.min(30000, 1000 * Math.pow(2, attempt))));
    return _pcEnvoyerLogEquivAvecRetry(equivalentId, semaine, serie, field, key, attempt + 1);
  }
}

async function pcSauverCommentaireEquivalent(equivalentId, value) {
  await pcSauverLogEquivalent(equivalentId, 1, 'commentaire', value);
}

// ── Suivi des charges — page dédiée, grille type tableur ─────────────────
// Même logique que la vue "Grille" de la console (console.html,
// renderProgLogsGrille) : un exercice par ligne, une semaine par colonne
// (numérotation globale cross-blocs), groupé par séance avec bandeau coloré
// (même code couleur PC_BLOC_COLOR que le sélecteur de bloc), scroll
// horizontal sur les semaines. _pcLogs contient déjà TOUTES les semaines de
// tous les blocs du programme actif (chargé une fois, pas de refetch ici).
function pcOuvrirSuivi() { _pcSubPage = 'suivi'; setPage('programme-client'); }
function pcFermerSuivi() { _pcSubPage = 'selector'; setPage('programme-client'); }

function renderPcSuiviPage() {
  const cp = _pcClientProgramme;
  const blocs = cp.blocs || [];
  // Charge max (+ reps du set correspondant) par exercice × semaine globale,
  // même principe de cumul cross-blocs que côté console (offset = somme des
  // semaines des blocs précédents).
  const blocMaxSem = blocs.map(b => b.nombre_semaines || _pcSemainesForBloc(b.id));
  const blocOffset = blocs.map((_, bi) => { let off = 0; for (let i = 0; i < bi; i++) off += blocMaxSem[i]; return off; });
  const progByEx = {}, progByExReps = {}, progByExRir = {}, progByExSalle = {}, progByExUni = {};
  // Tractions et dips délestés : on garde le plus petit délestage de la semaine, et une baisse est un progrès
  const delestes = new Set(blocs.flatMap(b => (b.client_programme_seances||[]).flatMap(s => (s.client_programme_exercices||[]).filter(ex => nvDeleste(ex.nom)).map(ex => ex.id))));
  Object.entries(_pcLogs).forEach(([key, l]) => {
    const parts = key.split('|');
    const exId = parseInt(parts[0]), sem = parseInt(parts[1]);
    const charge = parseFloat(l.charge);
    const moins = delestes.has(exId);
    if (isNaN(charge) || (moins ? charge < 0 : charge <= 0) || !_pcCompte(l)) return;
    const bi = blocs.findIndex(b => (b.client_programme_seances||[]).some(s => (s.client_programme_exercices||[]).some(ex => ex.id === exId)));
    if (bi < 0) return;
    const globalSem = sem + (blocOffset[bi] || 0);
    if (!progByEx[exId]) progByEx[exId] = {};
    const cur = progByEx[exId][globalSem];
    if (cur == null || (moins ? charge < cur : charge > cur)) {
      progByEx[exId][globalSem] = charge;
      if (!progByExReps[exId]) progByExReps[exId] = {};
      progByExReps[exId][globalSem] = l.reps != null ? l.reps : null;
      if (!progByExRir[exId]) progByExRir[exId] = {};
      progByExRir[exId][globalSem] = l.rir != null ? l.rir : null;
      (progByExSalle[exId] = progByExSalle[exId] || {})[globalSem] = _pcAutorise('_salDe') ? _salDe(l.salle_id) : null;
      (progByExUni[exId] = progByExUni[exId] || {})[globalSem] = _pcUniOk() && !!l.unilateral;
    }
  });

  // Une table par bloc, semaines numérotées localement (S1 = 1re semaine de CE bloc) — même
  // logique que côté console (renderProgLogsGrille) : évite d'avoir à scroller jusqu'à "S7" pour
  // retrouver la 1re semaine du bloc 2 (demande coach, 2026-08-24).
  let bodyHtml = '';
  let aDesDonnees = false;
  blocs.forEach((b, bi) => {
    const color = PC_BLOC_COLOR[b.type] || '#666';
    const label = _pcBlocLabel(b);
    const offset = blocOffset[bi] || 0;
    // Toutes les séances et tous leurs exercices apparaissent, même sans aucune donnée de
    // charge (une séance jamais renseignée doit rester visible plutôt que de disparaître,
    // même logique que côté console — demande coach 2026-08-27).
    const groupes = (b.client_programme_seances||[])
      .map(s => ({ titre: s.titre, exos: s.client_programme_exercices||[] }));
    if (!groupes.length) return;
    aDesDonnees = true;
    const semainesLocales = new Set();
    groupes.forEach(g => g.exos.forEach(ex => Object.keys(progByEx[ex.id]||{}).forEach(gs => semainesLocales.add(Number(gs) - offset))));
    const maxSemLocale = semainesLocales.size ? Math.max(...semainesLocales) : (b.nombre_semaines || 1);
    const semaines = Array.from({ length: maxSemLocale }, (_, i) => i + 1);
    const groupesHtml = groupes.map(g => {
      const rows = g.exos.map(ex => {
        const pts = progByEx[ex.id] || {};
        // Machine avec plusieurs salles : la progression se mesure entre semaines de la même salle (la plus récente)
        const parSalle = _pcAutorise('_salActif') && _salActif() && _salMachine(ex.nom, ex.exercice_id) ? progByExSalle[ex.id] || {} : null;
        let semRenseignees = semaines.filter(sLoc => pts[sLoc+offset] != null);
        if (parSalle && semRenseignees.length) {
          const toutes = semRenseignees.length, der = parSalle[semRenseignees[toutes-1]+offset];
          semRenseignees = semRenseignees.filter(sLoc => parSalle[sLoc+offset] === der);
          if (semRenseignees.length < 2 && toutes > 1) semRenseignees = [];
        }
        // Unilatéral et bilatéral : pas la même force, on ne compare que les semaines du même type que la dernière
        const uniSem = progByExUni[ex.id] || {}, nbSem = semRenseignees.length;
        if (nbSem) semRenseignees = semRenseignees.filter(sLoc => !!uniSem[sLoc+offset] === !!uniSem[semRenseignees[nbSem-1]+offset]);
        if (semRenseignees.length < 2 && nbSem > 1) semRenseignees = [];
        const first = semRenseignees.length ? pts[semRenseignees[0]+offset] : null;
        const last = semRenseignees.length ? pts[semRenseignees[semRenseignees.length-1]+offset] : null;
        const delta = (first != null && last != null) ? last - first : null;
        const deltaStr = delta == null ? '—' : (delta >= 0 ? '+' : '') + delta.toFixed(1) + 'kg';
        const mieux = delestes.has(ex.id) ? -delta : delta;
        const deltaColor = mieux > 0 ? '#1D9E75' : mieux < 0 ? '#e05c5c' : '#8892a4';
        const cells = semaines.map(sLoc => {
          const c = pts[sLoc+offset];
          if (c == null) return `<td style="text-align:center;color:#5a6172;font-size:12px;padding:6px 10px;">—</td>`;
          const r = (progByExReps[ex.id] || {})[sLoc+offset];
          const rir = (progByExRir[ex.id] || {})[sLoc+offset];
          return `<td style="text-align:center;white-space:nowrap;padding:6px 10px;">
            <div class="sp-tab-n" style="font-size:12.5px;font-weight:700;">${c}kg</div>
            ${r != null ? `<div class="sp-tab-r" style="font-size:10px;color:#8892a4;">${esc(String(r))} reps${rir!=null?' · RIR '+esc(String(rir)):''}</div>` : ''}
            ${parSalle && parSalle[sLoc+offset] !== _salPrincipale() ? `<div class="sp-tab-r" style="font-size:10px;color:#8892a4;">${esc(_salNom(parSalle[sLoc+offset]))}</div>` : ''}
            ${uniSem[sLoc+offset] ? '<div class="sp-tab-r" style="font-size:10px;color:#8892a4;">unilatéral</div>' : ''}
          </td>`;
        }).join('');
        return `<tr>
          <td style="position:sticky;left:0;background:#161923;border-left:3px solid ${color}88;white-space:nowrap;padding:6px 12px 6px 9px;">
            <div class="sp-tab-e" style="font-size:12.5px;font-weight:600;">${esc(ex.nom)}</div>${_pcMuscleHtml(ex.exercice_id, ex.nom)}
          </td>
          ${cells}
          <td class="sp-tab-d${mieux > 0 ? ' up' : mieux < 0 ? ' down' : ''}" style="text-align:center;white-space:nowrap;font-weight:700;font-size:12.5px;color:${deltaColor};padding:6px 10px;">${deltaStr}</td>
        </tr>`;
      }).join('');
      return `<tr>
        <td class="sp-tab-s" colspan="${semaines.length + 2}" style="position:sticky;left:0;background:${color}22;border-left:3px solid ${color};padding:6px 12px;">
          <span style="font-size:12px;font-weight:600;color:#e8eaf0;">${esc(g.titre)}</span>
        </td>
      </tr>${rows}`;
    }).join('');
    const headCells = semaines.map(s => `<th style="text-align:center;font-size:11px;padding:6px 10px;color:#8892a4;">S${s}</th>`).join('');
    bodyHtml += `<div style="margin-bottom:14px;">
      <div class="sp-tab-b" style="display:flex;align-items:center;gap:6px;padding:6px 2px;">
        <div style="width:8px;height:8px;border-radius:50%;background:${color};flex-shrink:0;"></div>
        <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:${color};">${esc(label)}</span>
      </div>
      <div class="sp-tab" style="--c:${color};overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:10px;">
        <table style="border-collapse:separate;border-spacing:0;width:auto;">
          <thead><tr>
            <th style="position:sticky;left:0;background:#161923;text-align:left;font-size:11px;padding:6px 12px 6px 9px;color:#8892a4;">Exercice</th>
            ${headCells}
            <th style="text-align:center;font-size:11px;padding:6px 10px;color:#8892a4;">Δ</th>
          </tr></thead>
          <tbody>${groupesHtml}</tbody>
        </table>
      </div>
    </div>`;
  });
  if (!aDesDonnees) {
    bodyHtml = `<div class="empty"><div class="empty-text">Pas encore de charges enregistrées — reviens ici une fois quelques séances loggées.</div></div>`;
  }

  return `<div id="app">
    ${renderHeader('Suivi des charges', cp.nom || '', false)}
    <div class="page${_spCl()}">
      <button class="btn-secondary" onclick="pcFermerSuivi()" style="margin-bottom:12px;width:100%;">← Retour</button>
      ${bodyHtml}
    </div>
    ${renderNavBar('training')}
  </div>`;
}

function pcAfficherNoteCoach(idx) {
  const exo = _pcNotesCoach[idx];
  if (!exo || !exo.note) return;
  const modal = document.createElement('div'); modal.className = _spFen();
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:9999;padding:20px;';
  modal.innerHTML = `<div style="background:#1a1d29;border-radius:16px;padding:24px;max-width:360px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.5);">
    <div class="sp-note-t" style="font-size:13px;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">${_emo('💬 ')}Note du coach</div>
    <div style="font-size:15px;font-weight:600;margin-bottom:12px;">${esc(exo.nom)}</div>
    <div style="font-size:14px;color:#b4b8c4;line-height:1.6;white-space:pre-wrap;">${esc(exo.note)}</div>
    <button onclick="this.closest('div[style*=fixed]').remove()" style="margin-top:20px;width:100%;padding:12px;background:#2d3142;border:none;border-radius:10px;color:var(--text);font-size:14px;font-weight:600;cursor:pointer;">Fermer</button>
  </div>`;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);
}

// ── Chrono ─────────────────────────────────────────────────────────────
// Anti-drift : on mémorise l'heure de fin absolue (Date.now()) plutôt qu'un
// compteur décrémenté. Quand l'écran se déverrouille et que setInterval reprend,
// le prochain tick() recalcule le temps restant depuis l'horloge réelle → plus
// de décalage accumulé. visibilitychange force un tick immédiat au retour.
//
// L'overlay est attaché à document.body (pas au rendu de la page) pour survivre
// aux navigations et garantir son existence quelle que soit la page affichée.

function _pcGetOverlay() {
  let el = document.getElementById('pcChronoOverlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pcChronoOverlay';
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}

let _pcChronoInterval = null;
let _pcTemps = 90;           // secondes configurées (avant lancement)
let _pcEndTime = null;       // timestamp ms de fin (après lancement)
let _pcJobId = null;         // id timer_jobs pour annulation push
let _pcChronoDone = false;
let _pcAudioCtx = null;

// Délégation d'événement sur document : fonctionne pour tous les boutons
// chrono présents ou futurs (re-render de la page) sans avoir à re-bind.
// data-repos passe par un attribut HTML (pas un onclick inline) pour éviter
// tout risque de casse de syntaxe JS quand ex.repos contient une apostrophe
// (ex: "1'30" — bug vécu : le clic ne faisait rien, aucune erreur visible).
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.chrono-btn-trigger');
  if (btn) pcLancerChrono(btn.dataset.repos || '');
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && _pcChronoInterval && _pcEndTime && !_pcChronoDone) {
    _pcTickChrono();
  }
});

function pcLancerChrono(repos) {
  let totalSec = 0;
  const match = (repos + '').match(/(\d+)'?\s*(\d+)?/);
  if (match) { totalSec = (parseInt(match[1]) || 0) * 60 + (parseInt(match[2]) || 0); }
  if (!totalSec) totalSec = 90;
  _pcTemps = totalSec;
  _pcAfficherReglageChrono();
}

function _pcAfficherReglageChrono() {
  const overlay = _pcGetOverlay();
  if (!overlay) return;
  const m = Math.floor(_pcTemps / 60), s = _pcTemps % 60;
  overlay.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#1a1d29;color:white;padding:24px 20px;text-align:center;z-index:2000;border-top:2px solid #378ADD;display:block;';
  overlay.className = _pcAnimExos() ? 'sp-chr' : '';
  overlay.innerHTML = `
    <div class="sp-t" style="font-size:13px;color:#8892a4;margin-bottom:12px;text-transform:uppercase;letter-spacing:.05em;">Temps de repos</div>
    <div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:8px;">
      <button onclick="pcAjusterChrono(-30)" style="padding:8px 12px;border-radius:20px;background:#2d3142;color:#8892a4;border:none;font-size:13px;cursor:pointer;">−30s</button>
      <button onclick="pcAjusterChrono(-15)" style="width:44px;height:44px;border-radius:50%;background:#2d3142;color:white;border:none;font-size:20px;cursor:pointer;">−</button>
      <div class="sp-chr-t" style="font-size:42px;font-weight:700;min-width:120px;">${m}:${s.toString().padStart(2, '0')}</div>
      <button onclick="pcAjusterChrono(15)" style="width:44px;height:44px;border-radius:50%;background:#2d3142;color:white;border:none;font-size:20px;cursor:pointer;">+</button>
      <button onclick="pcAjusterChrono(30)" style="padding:8px 12px;border-radius:20px;background:#2d3142;color:#8892a4;border:none;font-size:13px;cursor:pointer;">+30s</button>
    </div>
    <div style="display:flex;gap:8px;justify-content:center;margin-bottom:16px;">
      ${[60,90,120,180].map(v => `<button class="${_pcTemps===v?'on':''}" onclick="pcSetChrono(${v})" style="padding:6px 10px;border-radius:12px;background:${_pcTemps===v?'#378ADD':'#2d3142'};color:white;border:none;font-size:12px;cursor:pointer;">${v<60?v+'s':Math.floor(v/60)+'min'+(v%60?String(v%60).padStart(2,'0'):'')}</button>`).join('')}
    </div>
    <div style="display:flex;gap:10px;">
      <button class="sp-go" onclick="pcDemarrerChrono()" style="flex:1;padding:14px;background:#378ADD;color:white;border:none;border-radius:8px;font-size:16px;font-weight:600;cursor:pointer;">${_emo('▶ ')}Lancer</button>
      <button onclick="pcStopChrono()" style="padding:14px 20px;background:#2d3142;color:white;border:none;border-radius:8px;font-size:16px;cursor:pointer;">✕</button>
    </div>`;
}

function pcAjusterChrono(delta) { _pcTemps = Math.max(5, _pcTemps + delta); _pcAfficherReglageChrono(); }
function pcSetChrono(sec) { _pcTemps = sec; _pcAfficherReglageChrono(); }

function _pcTickChrono() {
  const overlay = _pcGetOverlay();
  if (!overlay || _pcChronoDone) return;
  const restant = Math.max(0, Math.round((_pcEndTime - Date.now()) / 1000));
  const m = Math.floor(restant / 60), s = restant % 60;
  const urgent = restant <= 10 && restant > 0;
  overlay.className = _pcAnimExos() ? 'sp-chr-on' : '';
  overlay.style.background = urgent ? '#8B1A1A' : '#378ADD';
  overlay.innerHTML = `
    <div style="font-size:56px;font-weight:700;letter-spacing:-1px;">${m}:${s.toString().padStart(2,'0')}</div>
    <div style="font-size:14px;margin-top:10px;cursor:pointer;opacity:.7;" onclick="pcStopChrono()">Arrêter ✕</div>`;
  if (restant <= 0) {
    _pcChronoDone = true;
    clearInterval(_pcChronoInterval);
    _pcChronoInterval = null;
    overlay.style.background = '#1D9E75';
    overlay.innerHTML = `<div style="font-size:32px;font-weight:700;">${_emo('✅ ')}Repos terminé !</div>
      <div style="font-size:14px;margin-top:10px;cursor:pointer;opacity:.8;" onclick="pcStopChrono()">Fermer ✕</div>`;
    if (navigator.vibrate) navigator.vibrate([300,100,300,100,300]);
    _pcJouerBeepFin();
  }
}

// Joue le bip de fin IMMÉDIATEMENT (jamais pré-programmé longtemps à l'avance)
// — un AudioContext se fait suspendre par l'OS quand l'écran se verrouille ;
// des oscillateurs programmés minutes à l'avance via start(t) se retrouvent
// à sonner n'importe quand (souvent très en retard) une fois le contexte
// relancé au retour au premier plan. Ce tick n'est de toute façon exécuté que
// quand l'app est visible (foreground) ou vient de le redevenir
// (visibilitychange ci-dessous) — jamais pendant que l'écran est verrouillé,
// où seul le push serveur (voir pcDemarrerChrono) prend le relais.
function _pcJouerBeepFin() {
  try {
    if (!_pcAudioCtx) _pcAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_pcAudioCtx.state === 'suspended') _pcAudioCtx.resume();
    const debut = _pcAudioCtx.currentTime + 0.03;
    for (let i = 0; i < 5; i++) {
      const osc = _pcAudioCtx.createOscillator(), gain = _pcAudioCtx.createGain();
      osc.connect(gain); gain.connect(_pcAudioCtx.destination);
      osc.frequency.value = i < 3 ? 880 : 1047;
      osc.type = 'sine';
      const t = debut + i * 0.25;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.35, t + 0.04);
      gain.gain.linearRampToValueAtTime(0, t + 0.18);
      osc.start(t); osc.stop(t + 0.2);
    }
  } catch(e) {}
}

async function pcDemarrerChrono() {
  const rp = _rpLire(); if (rp && !rp.sonne) { _rpAnnulerPush(rp.job); rp.job = null; rp.n++; rp.sonne = true; _rpEcrire(rp); } // une seule notification de repos à la fois
  if (_pcChronoInterval) clearInterval(_pcChronoInterval);
  _pcEndTime = Date.now() + _pcTemps * 1000;
  _pcChronoDone = false;

  // Planifier le push serveur (filet de sécurité si app fermée/écran verrouillé) —
  // appel direct à l'edge function avec delay_ms : elle attend elle-même exactement
  // ce délai côté serveur (EdgeRuntime.waitUntil) avant d'envoyer, précision à la
  // seconde. pg_cron sur cette instance n'exécute qu'à la minute près (le 6e champ
  // "secondes" est silencieusement ignoré), trop imprécis pour un repos court — voir
  // supabase/functions/send-push/index.ts. La fonction insère elle-même la ligne
  // timer_jobs (utilisée ici seulement pour l'annulation, cf. pcStopChrono) et renvoie
  // son id.
  _pcJobId = null;
  if (typeof S !== 'undefined' && S.client) {
    fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({
        client_id: S.client,
        title: _emo('⏱ ') + 'Repos terminé !',
        body: 'C\'est reparti' + (_emo(' 💪') || ' !'),
        urgent: true,
        delay_ms: _pcTemps * 1000,
        // Deep-link : ramène le client exactement sur la séance/semaine affichée au moment du
        // clic "Lancer" — pas une reconstitution a posteriori (ex: "première séance
        // incomplète"), qui serait fausse si le client re-remplit une séance déjà validée.
        page: 'training',
        semaine: _pcSemaine,
        seance_id: _pcSeanceId,
      })
    }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.job_id != null) _pcJobId = j.job_id; }).catch(() => {});
  }

  // Le bip n'est plus pré-programmé ici (voir _pcJouerBeepFin) — seulement
  // "réveiller" l'AudioContext sous le geste utilisateur du clic "Lancer",
  // requis par les navigateurs pour autoriser l'audio plus tard.
  try {
    if (!_pcAudioCtx) _pcAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_pcAudioCtx.state === 'suspended') _pcAudioCtx.resume();
  } catch(e) {}

  _pcTickChrono();
  _pcChronoInterval = setInterval(_pcTickChrono, 500);
}

function pcStopChrono() {
  if (_pcChronoInterval) { clearInterval(_pcChronoInterval); _pcChronoInterval = null; }
  // Annuler le push serveur si le timer est stoppé manuellement
  if (_pcJobId) {
    fetch(`${SUPABASE_URL}/rest/v1/timer_jobs?id=eq.${_pcJobId}`, {
      method: 'PATCH',
      headers: supaHeaders({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ cancelled: true })
    }).catch(() => {});
    _pcJobId = null;
  }
  _pcEndTime = null;
  _pcChronoDone = false;
  const overlay = _pcGetOverlay();
  if (overlay) overlay.style.display = 'none';
}


// ── Chrono de repos en haut de la séance (comptes de test) : part de 0 à chaque série validée et MONTE, ce n'est pas un décompte.
// Au temps réglé, une notification part (send-push + delay_ms) et le chrono continue. Commun à « Mon programme » et aux séances perso.
// État dans localStorage : il reste juste après un rechargement ou l'app fermée.
const RP_MAX = 60 * 60000; // au-delà d'une heure, ce n'est plus du repos
let _rpT = null, _rpOuvert = false, _rpReplanif = null, _rpEtat = null;
const _rpCle = n => 'at_repos_' + n + '_' + getClient();
function _rpTemps() { const v = parseInt(localStorage.getItem(_rpCle('temps'))); return v >= 15 && v <= 600 ? v : 120; }
function _rpLire() {
  if (!_rpEtat || _rpEtat.client !== getClient()) { try { _rpEtat = JSON.parse(localStorage.getItem(_rpCle('etat'))); } catch (e) { _rpEtat = null; } }
  const e = _rpEtat; return e && e.t && Date.now() - e.t < RP_MAX ? e : null;
}
function _rpEcrire(e) { _rpEtat = e; try { if (e) localStorage.setItem(_rpCle('etat'), JSON.stringify(e)); else localStorage.removeItem(_rpCle('etat')); } catch (x) {} }
function _rpTexte(sec) { return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
function _rpAnnulerPush(job) {
  if (job == null) return;
  fetch(`${SUPABASE_URL}/rest/v1/timer_jobs?id=eq.${job}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ cancelled: true }), keepalive: true }).catch(() => {});
}
// Programme la notification au temps réglé, compté depuis le départ du chrono. Jamais en vue client : elle sonnerait chez le client.
function _rpPlanifier(e) {
  _rpAnnulerPush(e.job); e.job = null; e.cible = _rpTemps(); const n = e.n = (e.n || 0) + 1;
  const reste = e.t + e.cible * 1000 - Date.now(); e.sonne = reste <= 0; _rpEcrire(e);
  if (reste <= 0 || _viewAsClientOverride || !S.client) return;
  const libre = S.page === 'seance-libre';
  fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify({ client_id: S.client, title: _rpTexte(e.cible) + ' de repos', body: 'Le chrono continue de tourner.', urgent: true, delay_ms: reste, page: libre ? 'seance-libre' : 'training', semaine: libre ? null : _pcSemaine, seance_id: libre ? null : _pcSeanceId })
  }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j || j.job_id == null) return;
    // Série suivante validée ou chrono arrêté avant la réponse : cette notification ne doit plus partir
    if (_rpEtat !== e || e.n !== n) _rpAnnulerPush(j.job_id); else { e.job = j.job_id; _rpEcrire(e); }
  }).catch(() => {});
}
function rpDemarrer(ref) {
  if (!_pcAnimExos()) return;
  if (_pcChronoInterval || _pcChronoDone) pcStopChrono(); // un seul chrono à la fois
  const avant = _rpLire(); if (avant) _rpAnnulerPush(avant.job);
  _rpPlanifier({ client: getClient(), t: Date.now(), ref: ref, job: null });
  _rpMaj(true);
}
// ref : n'arrête que si le chrono vient de cette série (série décochée)
function rpArreter(ref) {
  const e = _rpLire(); if (!e || (ref != null && e.ref !== ref)) return;
  clearTimeout(_rpReplanif); if (!e.sonne) _rpAnnulerPush(e.job);
  _rpEcrire(null); _rpOuvert = false; _rpMaj();
}
function _rpTic() {
  const el = document.getElementById('rpTps'); if (!document.getElementById('rpBtn')) { clearInterval(_rpT); _rpT = null; return; }
  const e = _rpLire(); if (!e) { if (el) _rpMaj(); return; }
  const sec = Math.max(0, Math.floor((Date.now() - e.t) / 1000)); if (el) el.textContent = _rpTexte(sec);
  if (!e.sonne && sec >= e.cible) {
    e.sonne = true; _rpEcrire(e);
    if (sec - e.cible < 5 && navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 300]);
    _rpMaj();
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') _rpTic(); });
function _rpBoutonHtml(neuf) {
  if (!_pcAnimExos()) return '';
  if (!_rpT) _rpT = setInterval(_rpTic, 500);
  const e = _rpLire();
  return `<button id="rpBtn" class="sp-chrs-b repos${e ? '' : ' vide'}${e && e.sonne ? ' passe' : ''}${neuf ? ' neuf' : ''}" onclick="rpOuvrir()" aria-expanded="${_rpOuvert}" aria-label="Chrono de repos, toucher pour régler la notification">${_icoTrait('chrono')}${e ? `<span id="rpTps">${_rpTexte(Math.max(0, Math.floor((Date.now() - e.t) / 1000)))}</span>` : ''}</button>`;
}
function _rpPanneauHtml() {
  if (!_rpOuvert || !_pcAnimExos()) return '<div id="rpPan" hidden></div>';
  const v = _rpTemps(), e = _rpLire();
  const coupe = !('Notification' in window) || Notification.permission !== 'granted';
  return `<div id="rpPan" class="sp-rp"><div class="sp-rp-t">Me prévenir à</div>
    <div class="sp-rp-r"><button onclick="rpRegler(${v - 15})" aria-label="15 secondes de moins"${v <= 15 ? ' disabled' : ''}>−</button><b>${_rpTexte(v)}</b><button onclick="rpRegler(${v + 15})" aria-label="15 secondes de plus"${v >= 600 ? ' disabled' : ''}>+</button></div>
    <div class="sp-rp-p">${[60, 90, 120, 180].map(x => `<button class="${x === v ? 'on' : ''}" onclick="rpRegler(${x})">${_rpTexte(x)}</button>`).join('')}</div>
    <div class="sp-rp-a">Le chrono part de 0 à chaque série validée et continue après la notification.</div>
    ${coupe ? '<button class="sp-rp-n" onclick="rpNotifs()">Activer les notifications</button>' : ''}
    <div class="sp-rp-p">${e ? '<button onclick="rpArreter()">Arrêter</button>' : ''}<button onclick="rpOuvrir()">Fermer</button></div></div>`;
}
function _rpMaj(neuf) {
  const b = document.getElementById('rpBtn'), p = document.getElementById('rpPan');
  if (b) b.outerHTML = _rpBoutonHtml(neuf); if (p) p.outerHTML = _rpPanneauHtml();
}
function rpOuvrir() { _rpOuvert = !_rpOuvert; _rpMaj(); }
async function rpNotifs() { await activerNotifications(); _rpMaj(); }
function rpRegler(v) {
  localStorage.setItem(_rpCle('temps'), Math.min(600, Math.max(15, v))); _rpMaj();
  // Chrono déjà lancé : la notification suit le nouveau réglage, une fois les appuis terminés
  clearTimeout(_rpReplanif); _rpReplanif = setTimeout(() => { const e = _rpLire(); if (e && e.cible !== _rpTemps()) { _rpPlanifier(e); _rpMaj(); } }, 800);
}

// ── Durée de la séance du programme, en haut avec le chrono de repos (affichage : _slChr* de seance-libre.js) ──
// Une durée par séance et par semaine, gardée 5 h sur le téléphone : juste après un rechargement ou l'app fermée. fini = « Terminer » appuyé.
const _pcDureeCle = () => 'at_pc_duree_' + getClient(), _pcDureeId = () => _pcSeanceId + '|' + _pcSemaine;
function _pcDureeTout() {
  let t = null; try { t = JSON.parse(localStorage.getItem(_pcDureeCle())); } catch (e) {}
  t = t || {}; Object.keys(t).forEach(k => { if (!(Date.now() - t[k].debut < 5 * 3600000)) delete t[k]; }); return t;
}
function _pcDureeLire() { const d = _pcDureeTout()[_pcDureeId()]; return d && !d.fini ? d : null; }
function _pcDureeEcrire(d) { const t = _pcDureeTout(); t[_pcDureeId()] = d; try { localStorage.setItem(_pcDureeCle(), JSON.stringify(t)); } catch (e) {} }
function _pcDureeLancer() { if (!_pcDureeTout()[_pcDureeId()]) { _slChrOuvert = false; _pcDureeEcrire({ debut: Date.now() }); } }
// Série validée : retient l'heure (le début ne peut pas être corrigé après), et lance la durée si la séance a été ouverte sans « Commencer »
function _pcDureeSerie() {
  if (!_pcAnimExos()) return;
  _pcDureeLancer(); const d = _pcDureeLire(); if (!d) return;
  if (!d.fin) { d.fin = Date.now(); _pcDureeEcrire(d); }
  if (!document.getElementById('slChrono')) _slChrMaj();
}
function _pcDureeFinir() {
  const d = _pcDureeLire(); if (!d) return;
  d.fini = true; _pcDureeEcrire(d); _slChrOuvert = false; _slChrMaj();
}

// ── Salle de sport (comptes « plusieurs salles », helpers _sal* de seance-libre.js) ──
// Toute la séance suit sa salle : chaque série porte salle_id (sql/2026-12-27_salle_programme.sql), vide = salle principale.
let _pcSalleCol = false; // la colonne existe-t-elle ? (vérifié au chargement du programme)
let _pcAjoutSalle = false; // champ « ajouter une salle » ouvert
const _pcAutorise = f => typeof window[f] === 'function' && typeof _salAutorise === 'function' && _salAutorise();
async function _pcSonderSalle() {
  if (!_pcAutorise('_salDe') || _pcSalleCol) return;
  try {
    if (localStorage.getItem('at_pc_salle_col')) { _pcSalleCol = true; return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?select=salle_id&limit=1`, { headers: supaHeaders() });
    if (r.ok) { _pcSalleCol = true; localStorage.setItem('at_pc_salle_col', '1'); }
  } catch (e) {}
}
const _pcCleSalle = (seanceId, sem) => 'at_pc_salle_' + getClient() + '_' + seanceId + '_' + sem;
// Séries déjà notées de la séance cette semaine-là (exercices prévus et équivalents)
function _pcLogsSeance(seanceId, sem) {
  const se = _pcAllSeances().find(x => x.id === seanceId), out = [];
  ((se && se.client_programme_exercices) || []).forEach(ex => {
    const eq = _pcEquivalents[ex.id];
    Object.values(_pcLogs).forEach(l => { if (l.client_programme_exercice_id === ex.id && l.semaine === sem) out.push({ id: ex.id, log: l }); });
    if (eq) Object.values(_pcEquivLogs).forEach(l => { if (l.equivalent_id === eq.id && l.semaine === sem) out.push({ id: eq.id, equiv: true, log: l }); });
  });
  return out;
}
// Salle de la séance : celle des séries déjà notées, sinon celle choisie, sinon la principale.
function _pcSalleSeance(seanceId, sem) {
  if (!_pcAutorise('_salDe')) return null;
  const l = _pcLogsSeance(seanceId, sem).find(x => x.log.salle_id != null);
  if (l) return +l.log.salle_id;
  let c = null; try { c = localStorage.getItem(_pcCleSalle(seanceId, sem)); } catch (e) {}
  return c ? +c : _salPrincipale();
}
function _pcSalleExo(id, sem, equiv) {
  if (!_pcAutorise('_salDe')) return null;
  const eq = equiv && Object.values(_pcEquivalents).find(e => e.id === id), exId = equiv ? eq && eq.programme_exercice_id : id;
  const se = _pcAllSeances().find(x => (x.client_programme_exercices || []).some(e => e.id === exId));
  return se ? _pcSalleSeance(se.id, sem) : null;
}
// Nouvelle série : elle prend la salle de la séance et le choix « unilatéral ». Série déjà en base : on n'y touche pas.
function _pcAvecSalle(log, salle, uni) {
  if (!log.id && !('unilateral' in log) && _pcUniOk()) log.unilateral = uni ? true : null;
  return _pcSalleCol && !log.id && log.salle_id == null && salle != null ? Object.assign(log, { salle_id: salle }) : log;
}
// ── Unilatéral (helpers _uni* de seance-libre.js, sql/2026-12-28_unilateral.sql) : choix par exercice et par semaine ──
const _pcUniOk = () => typeof _uniActif === 'function' && _uniActif();
const _pcUniVu = {}; // ce que le bouton affiche : une nouvelle série suit toujours ce qui est à l'écran
const _pcCleUni = (id, sem, equiv) => 'at_pc_uni_' + getClient() + '_' + (equiv ? 'e' : 'g') + id + '_' + sem;
function _pcUniLogs(id, sem, equiv) { return Object.values(equiv ? _pcEquivLogs : _pcLogs).filter(l => (equiv ? l.equivalent_id : l.client_programme_exercice_id) === id && l.semaine === sem); }
function _pcUniNom(id, equiv) {
  if (equiv) return (Object.values(_pcEquivalents).find(e => e && e.id === id) || {}).nom || '';
  for (const s of _pcAllSeances()) { const e = (s.client_programme_exercices || []).find(x => x.id === id); if (e) return e.nom || ''; }
  return '';
}
// Séries déjà notées cette semaine, sinon le choix fait au bouton, sinon comme la dernière fois. vu : pour enregistrer, ce que le bouton affiche.
function _pcUniExo(id, sem, equiv, vu) {
  const nom = _pcUniOk() ? _pcUniNom(id, equiv) : ''; if (!nom || !_uniPossible(nom)) return false;
  const rempli = l => l.reps != null || l.charge != null, cle = _pcCleUni(id, sem, equiv);
  const ici = _pcUniLogs(id, sem, equiv).filter(rempli); if (ici.length) return ici.some(l => l.unilateral);
  let c = null; try { c = localStorage.getItem(cle); } catch (e) {}
  if (c != null) return c === '1';
  if (vu && cle in _pcUniVu) return _pcUniVu[cle];
  for (let s = sem - 1; s >= 1; s--) { const av = _pcUniLogs(id, s, equiv).filter(rempli); if (av.length) return av.some(l => l.unilateral); }
  const last = _hxDerniere(nom, { exclure: (equiv ? 'e' : 'g') + id + '|' + sem, toutesMachines: true });
  return !!(last && last.uni);
}
function _pcUniHtml(id, equiv, infos) {
  const nom = _pcUniOk() ? _pcUniNom(id, equiv) : ''; if (!nom || !_uniPossible(nom)) return infos;
  const on = _pcUniVu[_pcCleUni(id, _pcSemaine, equiv)] = _pcUniExo(id, _pcSemaine, equiv);
  return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;"><div style="flex:1;min-width:0;">${infos}</div>${_uniBtn(on, `pcUni(${id},${!!equiv})`)}</div>`;
}
function pcUni(id, equiv) {
  const sem = _pcSemaine, v = !_pcUniExo(id, sem, equiv), deja = _pcUniLogs(id, sem, equiv), nb = deja.filter(l => l.reps != null).length;
  try { localStorage.setItem(_pcCleUni(id, sem, equiv), v ? '1' : '0'); } catch (e) {}
  // Séries déjà notées cette semaine : elles suivent le choix (charges, reps et dates inchangées)
  deja.forEach(l => (equiv ? pcSauverLogEquivalent : pcSauverLog)(id, l.numero_serie, 'unilateral', v ? true : null, sem));
  if (deja.length) {
    _pcOfflineUpsert({ kind: 'hist_uni', id, semaine: sem, serie: 0, field: equiv ? 'e' : 'g', value: v });
    _pcHistUni(id, sem, equiv).then(() => { if (typeof _hxInvalider === 'function') _hxInvalider(); if (S.page === 'programme-client' && _pcSubPage === 'seance' && !document.querySelector('.set-input:focus')) _pcUniRendre(); });
    if (_pcNvData) { (_pcNvData.logsParExo[equiv ? 'q' + id : id] || []).forEach(l => { if (l.semaine === sem) l.unilateral = v ? true : null; }); }
    else _pcNvPromise = null;
    if (typeof _nvCache !== 'undefined') _nvCache = null;
    if (nb) showToast((nb > 1 ? 'Tes ' + nb + ' séries déjà notées passent' : 'Ta série déjà notée passe') + (v ? ' en unilatéral.' : ' en bilatéral.'), '#378ADD');
  }
  _pcUniRendre();
}
// Re-rendu sans faire revenir les exercices équivalents ouverts sur l'exercice prévu
function _pcUniRendre() {
  const pos = [...document.querySelectorAll('[id^="pcEquivSlider_"]')].filter(e => e.scrollLeft > 0).map(e => [e.id, e.scrollLeft]);
  setPage('programme-client');
  const remettre = () => pos.forEach(([id, x]) => { const e = document.getElementById(id); if (e) e.scrollLeft = x; });
  remettre(); if (pos.length) requestAnimationFrame(remettre);
}
// Même changement dans l'historique des charges, rejoué au retour du réseau comme les séries.
async function _pcHistUni(id, sem, equiv, essai) {
  try {
    if (typeof _hcQueues !== 'undefined') await Promise.all(Object.values(_hcQueues));
    const r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${encodeURIComponent(getClient())}&source_ref=eq.${encodeURIComponent((equiv ? 'e' : 'g') + id + '|' + sem)}`,
      { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ unilateral: _pcUniExo(id, sem, equiv) ? true : null }) });
    if (!r.ok) throw new Error('save_failed_' + r.status);
    _pcOfflineRemove('hist_uni', id, sem, 0, equiv ? 'e' : 'g');
  } catch (e) {
    essai = essai || 0; if (essai >= 6) return;
    await new Promise(r => setTimeout(r, Math.min(30000, 1000 * Math.pow(2, essai))));
    return _pcHistUni(id, sem, equiv, essai + 1);
  }
}
// Repère au-dessus des cases : semaine d'avant si elle a été faite dans cette salle, sinon la dernière fois ici, sinon rien.
// Salle : seulement pour les machines et poulies, à partir de 2 salles. Unilatéral : jamais comparé au bilatéral.
function _pcPrecSalle(nom, libId, cur, salle, nb, getPrev, uni) {
  const parSalle = salle != null && _pcAutorise('_salDe') && _salActif() && _salMachine(nom, libId), parUni = _pcUniOk();
  if (!parSalle && !parUni) return getPrev;
  let faite = false;
  for (let s = 1; s <= nb; s++) {
    const l = getPrev(s); if (!l || l.reps == null || !_pcCompte(l)) continue;
    faite = true; if ((!parSalle || _salDe(l.salle_id) === salle) && (!parUni || !!l.unilateral === !!uni)) return getPrev;
  }
  if (!parSalle && !uni && !faite) return getPrev;
  const last = typeof _hxDerniere === 'function' && _hxDerniere(nom, Object.assign({ exclure: cur, toutesMachines: true }, parSalle ? { salle } : {}, parUni ? { uni: !!uni } : {}));
  if (!last) return () => null;
  const quand = last.date.split('-').reverse().slice(0, 2).join('/');
  return s => last.sets[s - 1] ? Object.assign({}, last.sets[s - 1], { _quand: quand }) : null;
}
function _pcBandeauSalle(seanceId) {
  if (!_pcAutorise('_salDe') || _salInconnu()) return '';
  const l = _salListe(), b = (txt, act) => `<button class="btn-secondary" onclick="${act}" style="width:auto;padding:6px 12px;font-size:12px;flex-shrink:0;margin:0;">${txt}</button>`;
  return `<div class="card" style="padding:8px 10px;margin-bottom:12px;display:flex;align-items:center;gap:8px;font-size:13px;"><div style="flex:1;min-width:0;">${_emo('📍 ', 'lieu')}${l.length
    ? `<b>${esc(_salNom(_pcSalleSeance(seanceId, _pcSemaine)))}</b>` : 'Ta salle de sport n\'est pas renseignée'}</div>${!l.length ? b('Renseigner', 'pcRetourSelector()') : l.length > 1 && _pcSalleCol ? b('Changer', 'pcChangerSalle()') : ''}</div>`;
}
async function pcChangerSalle() {
  const seanceId = _pcSeanceId, sem = _pcSemaine;
  await _salAssure();
  const id = await _salDemander('Dans quelle salle ?');
  if (id == null || id === _pcSalleSeance(seanceId, sem)) return;
  try { localStorage.setItem(_pcCleSalle(seanceId, sem), id); } catch (e) {}
  // Séries déjà notées : toute la séance passe dans la nouvelle salle (charges, reps et dates inchangées)
  const deja = _pcLogsSeance(seanceId, sem);
  deja.forEach(x => (x.equiv ? pcSauverLogEquivalent : pcSauverLog)(x.id, x.log.numero_serie, 'salle_id', id, sem));
  if (deja.length) {
    _pcOfflineUpsert({ kind: 'hist_salle', id: seanceId, semaine: sem, serie: 0, field: 'salle_id', value: id });
    _pcHistSalle(seanceId, sem).then(() => { if (typeof _hxInvalider === 'function') _hxInvalider(); if (S.page === 'programme-client' && _pcSubPage === 'seance' && !document.querySelector('.set-input:focus')) setPage('programme-client'); });
    if (_pcNvData) deja.forEach(x => (_pcNvData.logsParExo[x.equiv ? 'q' + x.id : x.id] || []).forEach(l => { if (l.semaine === sem) l.salle_id = id; }));
    else _pcNvPromise = null;
    if (typeof _nvCache !== 'undefined') _nvCache = null;
  }
  setPage('programme-client');
}
// Même changement dans l'historique des charges (après les écritures en cours), rejoué au retour du réseau comme les séries.
async function _pcHistSalle(seanceId, sem, essai) {
  try {
    if (typeof _hcQueues !== 'undefined') await Promise.all(Object.values(_hcQueues));
    const refs = [...new Set(_pcLogsSeance(seanceId, sem).map(x => `"${x.equiv ? 'e' : 'g'}${x.id}|${sem}"`))], salle = _pcSalleSeance(seanceId, sem);
    if (refs.length && salle != null) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${encodeURIComponent(getClient())}&source_ref=in.(${encodeURIComponent(refs.join(','))})`,
        { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ salle_id: salle }) });
      if (!r.ok) throw new Error('save_failed_' + r.status);
    }
    _pcOfflineRemove('hist_salle', seanceId, sem, 0, 'salle_id');
  } catch (e) {
    essai = essai || 0; if (essai >= 6) return;
    await new Promise(r => setTimeout(r, Math.min(30000, 1000 * Math.pow(2, essai))));
    return _pcHistSalle(seanceId, sem, essai + 1);
  }
}
// Page de choix (semaine, séance) : on demande la salle tant qu'aucune n'est renseignée, puis on les liste.
const _pcChampSalle = libelle => `<div style="display:flex;gap:8px;margin-top:10px;">
    <input id="pcNomSalle" class="bilan-input" type="text" maxlength="60" autocomplete="off" placeholder="Nom de la salle" onkeydown="if(event.key==='Enter')pcAjouterSalle()" style="flex:1;min-width:0;font-size:16px;margin:0;">
    <button id="pcNomSalleBtn" class="btn-primary" onclick="pcAjouterSalle()" style="width:auto;padding:10px 16px;margin:0;">${libelle}</button></div>`;
function _pcDemandeSalle() {
  if (!_pcAutorise('_salDe') || _salInconnu() || _salListe().length) return '';
  return `<div class="card">
      <div class="sp-n" style="font-size:15px;font-weight:700;text-transform:none;">${_emo('📍 ', 'lieu')}Dans quelle salle est-ce que tu t'entraînes ?</div>
      ${_pcChampSalle('Valider')}
    </div>`;
}
function _pcCarteSalles() {
  if (!_pcAutorise('_salDe') || _salInconnu()) return '';
  const l = _salListe(); if (!l.length) return '';
  return `<div class="card">
      <div style="display:flex;align-items:center;gap:8px;"><div class="field-label" style="flex:1;">${l.length > 1 ? 'TES SALLES DE SPORT' : 'TA SALLE DE SPORT'}</div>
        <button class="sp-lien" onclick="slOuvrirSalles('programme-client')" style="background:none;border:none;color:#378ADD;font-size:13px;cursor:pointer;padding:0;">Modifier</button></div>
      ${l.map(x => `<div style="display:flex;align-items:center;gap:8px;margin-top:6px;"><div class="sp-n" style="flex:1;min-width:0;font-size:15px;font-weight:600;">${esc(x.nom)}</div>${x.principale && l.length > 1 ? '<span class="sp-pct up" style="font-size:11.5px;color:#1D9E75;">principale</span>' : ''}</div>`).join('')}
      ${_pcAjoutSalle ? _pcChampSalle('Ajouter') : `<div class="sp-d" style="font-size:12.5px;color:var(--muted);margin-top:8px;">${l.length > 1 ? 'Pense à choisir la bonne salle en haut de ta séance.' : 'Tu t\'entraînes aussi dans une deuxième salle ? Ajoute-la : tes charges sur machine seront gardées salle par salle.'}</div>
      <button class="btn-secondary" onclick="pcOuvrirAjoutSalle()" style="margin-top:8px;width:100%;">+ Ajouter une salle</button>`}
    </div>`;
}
function pcOuvrirAjoutSalle() { _pcAjoutSalle = true; setPage('programme-client'); const i = document.getElementById('pcNomSalle'); if (i) i.focus(); }
async function pcAjouterSalle() {
  const i = document.getElementById('pcNomSalle'), b = document.getElementById('pcNomSalleBtn');
  if (!i || (b && b.disabled)) return;
  if (!i.value.trim()) { showToast('Écris le nom de ta salle.', '#f0a500'); i.focus(); return; }
  if (b) b.disabled = true;
  const ok = await _salCreer(i.value);
  if (b) b.disabled = false;
  if (!ok) return;
  _pcAjoutSalle = false;
  if (S.page === 'programme-client') setPage('programme-client');
}

// ── Validation de série + niveaux par muscle en direct (test : comptes autorisés par _nvAutorise) ──
// Séries validées : enregistrées avec la série (colonne valide, sql/2026-12-25_series_validees_programme.sql) pour les comptes de
// NV_SERIES_VALIDEES_COMPTES. valide null = ancienne série → compte. false = remplie mais pas validée → ne compte nulle part.
// Tant que la colonne n'existe pas (ou autre compte) : simple repère vert gardé sur le téléphone, comme avant.
let _pcValideCol = false; // la colonne existe-t-elle ? (vérifié au chargement du programme)
const _pcSuitValidation = () => typeof NV_SERIES_VALIDEES_COMPTES !== 'undefined' && NV_SERIES_VALIDEES_COMPTES.includes(getClient());
const _pcValideActif = () => _pcValideCol && _pcSuitValidation();
const _pcCompte = log => !log || log.valide !== false;
const _pcLibelleFin = () => _emo('✅ ') + (_pcSuitValidation() ? 'Terminer la séance' : 'Valider la séance');
async function _pcSonderValide() {
  if (!_pcSuitValidation() || _pcValideCol) return;
  try {
    if (localStorage.getItem('at_pc_valide_col')) { _pcValideCol = true; return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/client_programme_logs_equivalents?select=valide&limit=1`, { headers: supaHeaders() });
    if (r.ok) { _pcValideCol = true; localStorage.setItem('at_pc_valide_col', '1'); }
  } catch (e) {}
}
// Faut-il passer la série en « pas validée » ? Oui à la première saisie d'une série vide, et si une série validée perd ses reps.
function _pcBasculeAuto(avant, field, valeur) {
  if (!_pcValideActif() || (field !== 'charge' && field !== 'reps' && field !== 'rir')) return false;
  if (avant.valide === true) return field === 'reps' && valeur == null;
  return avant.valide == null && avant.charge == null && avant.reps == null && avant.rir == null && valeur != null;
}
// Ligne à écrire dans l'historique des charges : la série si elle compte, une ligne vidée si elle vient de cesser de compter, sinon rien.
function _pcPourHistorique(avant, apres) {
  if (_pcCompte(apres)) return apres;
  return _pcCompte(avant) && avant.reps != null ? Object.assign({}, apres, { charge: null, reps: null, rir: null }) : null;
}
const _PC_VALID_KEY = () => 'at_pc_valid_' + (S.client || '');
function _pcValidSet() { try { return JSON.parse(localStorage.getItem(_PC_VALID_KEY()) || '{}'); } catch (e) { return {}; } }
function _pcSerieValidee(exId, sem, s) {
  const log = _pcLogDe(exId, sem, s);
  return log && log.valide != null && _pcSuitValidation() ? log.valide : !!_pcValidSet()[exId + '|' + sem + '|' + s];
}
// exId = id de l'exercice prévu, ou 'e' + id de l'exercice équivalent
function _pcLogDe(exId, sem, s) {
  exId = String(exId);
  return exId[0] === 'e' ? _pcEquivLogs[exId.slice(1) + '|' + sem + '|' + s] : _pcLogs[exId + '|' + sem + '|' + s];
}
let _pcNvData = null, _pcNvPromise = null;
function _pcNvCharger() {
  if (!_pcNvPromise && typeof nvChargerClient === 'function') _pcNvPromise = nvChargerClient(S.client).then(d => (_pcNvData = d)).catch(() => { _pcNvPromise = null; return null; });
  return _pcNvPromise;
}
function _pcNvOublier() { _pcNvData = null; _pcNvPromise = null; if (typeof _nvCache !== 'undefined') _nvCache = null; }
// Remplace (ou ajoute) la série dans les données en mémoire, ou la retire si log == null.
function _pcNvPoser(exId, sem, serie, log) {
  const l = (_pcNvData.logsParExo[exId] = (_pcNvData.logsParExo[exId] || []).filter(x => !(x.semaine === sem && x.numero_serie === serie)));
  if (log) l.push({ client_programme_exercice_id: exId, semaine: sem, numero_serie: serie, charge: log.charge, reps: log.reps, rir: log.rir, salle_id: log.salle_id, unilateral: log.unilateral });
}
function _pcToastNv(html, long) {
  let box = document.getElementById('pcNvToasts');
  if (!box) { box = document.createElement('div'); box.id = 'pcNvToasts'; box.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:99999;display:flex;flex-direction:column;gap:8px;pointer-events:none;'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = _pcAnimExos() ? 'sp-toast' : '';
  t.style.cssText = 'background:#161a24;border:1px solid #2a2f3f;border-radius:12px;padding:10px 14px;color:#fff;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.5);transition:opacity .4s;';
  t.innerHTML = html; box.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 450); }, long ? 4500 : 2500);
}
// Exercice de cette ligne (prévu ou équivalent)
function _pcNomExo(exId) {
  exId = String(exId);
  const ex = exId[0] === 'e' ? Object.values(_pcEquivalents).find(q => q && String(q.id) === exId.slice(1)) : _pcAllSeances().flatMap(s => s.client_programme_exercices || []).find(x => String(x.id) === exId);
  return ex ? ex.nom || '' : '';
}
const _pcDeleste = exId => nvDeleste(_pcNomExo(exId));                       // se note en délestage
const _pcLeste = exId => _nvAutorise() && nvLeste(_pcNomExo(exId));          // se note en lest ajouté, 0 si rien
// Valeur impossible (faute de frappe) : message, et la case reprend sa valeur d'avant. Vrai = ne pas enregistrer.
function _pcRefuse(champ, el, exId) {
  const nom = _pcNomExo(exId);
  if (nvPossible(champ, el.value, nom)) { el.dataset.avant = el.value; return false; }
  el.value = el.dataset.avant != null ? el.dataset.avant : el.defaultValue;
  _pcToastNv(nvRefus(champ, nom), true); return true;
}
// Kg tapés : 0 = vide, sauf pour un exercice délesté (0 = sans aide) ou lesté (0 = sans lest)
function _pcKg(exId, v) { const n = parseFloat((v + '').replace(',', '.')); return n || (n === 0 && (_pcDeleste(exId) || _pcLeste(exId)) ? 0 : null); }
async function pcValiderSerie(exId, s) {
  if (typeof nvHaptic === 'function') nvHaptic('tick'); // dans le geste du doigt : seul moment où iOS accepte le retour haptique à coup sûr
  exId = String(exId);
  const equiv = exId[0] === 'e', id = parseInt(equiv ? exId.slice(1) : exId);
  const sem = _pcSemaine, key = exId + '|' + sem + '|' + s, nvId = equiv ? 'q' + id : id; // nvId : la série dans les données des niveaux
  const set = _pcValidSet(), row = document.getElementById(`pcrow-${exId}-${sem}-${s}`);
  const sauver = (field, v) => equiv ? pcSauverLogEquivalent(id, s, field, v, sem) : pcSauverLog(id, s, field, v, sem);
  const local = on => { if (on) set[key] = 1; else delete set[key]; try { localStorage.setItem(_PC_VALID_KEY(), JSON.stringify(set)); } catch (e) {} if (row) row.classList.toggle('valide', on); };
  if (_pcSerieValidee(exId, sem, s)) {
    local(false); rpArreter(key);
    if (_pcValideActif()) { sauver('valide', false); if (_pcNvData) _pcNvPoser(nvId, sem, s, null); }
    return;
  }
  let log = _pcLogDe(exId, sem, s) || {};
  if (_pcSuitValidation()) {
    // Cases vides avec les valeurs de la dernière fois en grisé : valider = « j'ai refait pareil »
    const h = _pcIndiceSerie(exId, sem, s), inputs = row ? row.querySelectorAll('input') : [];
    ['reps', 'charge'].forEach((f, i) => {
      if (log[f] != null || !h || !(h[f] > 0) || (inputs[i] && inputs[i].value.trim() !== '')) return;
      sauver(f, h[f]); if (inputs[i]) inputs[i].value = h[f];
    });
    log = _pcLogDe(exId, sem, s) || {};
    if (!(parseFloat(log.reps) > 0)) { _pcToastNv('Renseigne au moins les reps avant de valider.'); return; }
    // Pas de kg : demandé une seconde fois, pour les exos au poids du corps
    if (!(parseFloat(log.charge) > 0) && !(inputs[1] && inputs[1].value.trim() === '0') && _pcSansKg !== key) {
      _pcSansKg = key; _pcToastNv(_pcDeleste(exId) ? 'Note le délestage de la machine, ou 0 sans aide. Tu ne sais pas ? Appuie encore sur ✓.' : _pcLeste(exId) ? 'Pas de lest ? Mets 0, ou appuie encore sur ✓.' : 'Pas de kg sur cette série. Au poids du corps ? Appuie encore sur ✓.', true); return;
    }
    _pcSansKg = null;
  } else if (!(parseFloat(log.charge) > 0 || (parseFloat(log.charge) === 0 && (_pcDeleste(exId) || _pcLeste(exId)))) || !(parseFloat(log.reps) > 0)) { _pcToastNv('Renseigne les reps et les kg avant de valider.'); return; }
  local(true); rpDemarrer(key); _pcDureeSerie();
  if (_pcValideActif()) sauver('valide', true);
  const info = _pcAnimExos() ? _pcInfoSerie(exId, sem) : null;
  if (info) nvAnimCoche(row && row.querySelector('.set-ok'), info.faites >= info.nb);
  if (!info && !(parseFloat(log.charge) > 0)) { _pcToastNv('✓ Série validée'); return; }
  const d = await _pcNvCharger(); if (!d) return;
  const calc = () => nvCalculer(d, null, d.poids, d.sexe);
  _pcNvPoser(nvId, sem, s, null); const avant = calc();
  _pcNvPoser(nvId, sem, s, log); const apres = calc();
  _pcNvAnnoncer(avant, apres, info && Object.assign(info, { sets: [log] }));
}
let _pcSansKg = null;
function _pcIndiceSerie(exId, sem, s) {
  if (typeof _hxIndice !== 'function' || _pcAnimExos()) return null; // cases vides : ne jamais recopier une valeur qu'on ne voit pas
  const equiv = exId[0] === 'e', id = parseInt(equiv ? exId.slice(1) : exId);
  const ex = equiv ? Object.values(_pcEquivalents).find(e => e.id === id) : _pcAllSeances().flatMap(x => x.client_programme_exercices || []).find(e => e.id === id);
  return ex ? _hxIndice(ex.nom, { exclure: (equiv ? '' : 'g') + exId + '|' + sem })(s) : null;
}

// ── Terminer la séance : prévenir si des séries ne sont pas validées ──
// Une série est faite si elle est validée sur l'exercice prévu OU sur son équivalent.
function _pcBilanSeries() {
  const seance = _pcAllSeances().find(x => x.id === _pcSeanceId), sem = _pcSemaine;
  const exos = [], restantes = []; let faites = 0, total = 0;
  ((seance && seance.client_programme_exercices) || []).forEach(ex => {
    const nb = parseInt(ex.series) || 3, eq = _pcEquivalents[ex.id]; let ok = 0;
    for (let s = 1; s <= nb; s++) {
      const ids = [String(ex.id)].concat(eq ? ['e' + eq.id] : []);
      if (ids.some(id => _pcSerieValidee(id, sem, s))) ok++;
      ids.forEach(id => { const l = _pcLogDe(id, sem, s); if (l && l.reps != null && !_pcSerieValidee(id, sem, s)) restantes.push({ id, s, log: l }); });
    }
    faites += ok; total += nb;
    if (ok < nb) exos.push({ nom: ex.nom, ok, nb });
  });
  return { exos, restantes, faites, total, sem };
}
async function _pcConfirmerFin() {
  if (document.getElementById('pcFinOverlay')) return false;
  const b = _pcBilanSeries();
  if (b.exos.length && !(await _pcFenetreFin(b))) return false;
  // Séries remplies d'avance ou jamais validées : elles cessent de compter. Si rien n'est validé dans la séance, on ne touche pas
  // aux anciennes séries (valide null) : elles datent d'avant la validation.
  if (_pcValideActif() && b.faites) b.restantes.filter(r => r.log.valide == null).forEach(r => {
    const equiv = r.id[0] === 'e', id = parseInt(equiv ? r.id.slice(1) : r.id);
    (equiv ? pcSauverLogEquivalent : pcSauverLog)(id, r.s, 'valide', false, b.sem);
    if (_pcNvData) _pcNvPoser(equiv ? 'q' + id : id, b.sem, r.s, null);
  });
  return true;
}
function _pcFenetreFin(b) {
  return new Promise(resolve => {
    const sansCompter = b.restantes && _pcValideActif() ? b.restantes.filter(r => r.log.valide === false || b.faites).length : 0;
    const overlay = document.createElement('div');
    overlay.id = 'pcFinOverlay'; overlay.className = _spFen();
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `
      <div style="background:#151a28;border-radius:18px;width:100%;max-width:420px;max-height:80vh;display:flex;flex-direction:column;padding:18px;box-sizing:border-box;">
        <div style="font-size:16px;font-weight:700;color:#fff;">${_emo('⚠️ ')}Toutes les séries n'ont pas été validées</div>
        <div style="font-size:13px;color:#8892a4;margin-top:6px;">${b.faites} série${b.faites > 1 ? 's' : ''} validée${b.faites > 1 ? 's' : ''} sur ${b.total}.${b.note ? ' ' + b.note : ''}${sansCompter ? ` ${sansCompter > 1 ? sansCompter + ' séries remplies mais pas validées ne compteront pas' : '1 série remplie mais pas validée ne comptera pas'} dans ta progression.` : ''}</div>
        <div style="overflow-y:auto;margin:12px 0;">${b.exos.map(e => `<div style="display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid #1e2235;font-size:14px;color:#e8eaf0;"><span>${esc(e.nom)}</span><span style="color:#f0a500;white-space:nowrap;">${e.ok}/${e.nb}</span></div>`).join('')}</div>
        <div style="font-size:14px;color:#e8eaf0;margin-bottom:12px;">Tu veux quand même terminer ta séance ?</div>
        <div style="display:flex;gap:8px;">
          <button data-fin="0" class="btn-secondary" style="flex:1;">Retour</button>
          <button data-fin="1" class="btn-primary" style="flex:1;">Terminer</button>
        </div>
      </div>`;
    overlay.addEventListener('click', e => {
      const bt = e.target.closest && e.target.closest('[data-fin]');
      if (!bt && e.target !== overlay) return;
      overlay.remove(); resolve(!!bt && bt.dataset.fin === '1');
    });
    document.body.appendChild(overlay);
  });
}

// ── Niveaux par exercice (comptes de test) ──
const _pcAnimExos = () => _pcSuitValidation() && typeof nvAnimSeance === 'function' && typeof nvExosSeance === 'function';
// ── Style « aplats » (mêmes comptes) : classe des pages, des fenêtres et du chrono. CSS dans index.html (.sp, .sp-fen, .sp-chr) ──
function _spCl() { return _pcAnimExos() ? ' sp' : ''; }
// Nouvelle interface : pas d'emoji. _emo rend l'emoji tel quel pour les autres comptes, une icône au trait (ou rien) pour les comptes autorisés.
const _ICO_TRAITS = {
  corbeille: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', crayon: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', bulle: 'M4 5h16v11H11l-5 4v-4H4z',
  chrono: 'M12 8v5l3 2M9 2h6M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', courbe: 'M3 17l6-6 4 4 8-8M15 7h6v6', etoile: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.7l6.2-.9z',
  medaille: 'M8 3l3 6M16 3l-3 6M12 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 13v4', coche: 'M5 12.5l4.5 4.5L19 7.5', lieu: 'M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21zM12 7.5a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
  trophee: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H4c0 4 1 5 3.5 5.5M17 5h3c0 4-1 5-3.5 5.5M12 14v4M8 20.5h8', couverts: 'M7 3v7a3 3 0 0 0 3 0V3M8.5 11v10M17 21V3c-3 2-3 6-3 9h3',
  haltere: 'M4 9v6M8 6v12M16 6v12M20 9v6M8 12h8', calendrier: 'M5 5h14v16H5zM9 3v4M15 3v4M9 14l2 2 4-4', photo: 'M4 7h4l2-3h4l2 3h4v13H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  gateau: 'M4 20h16M5 20v-7h14v7M5 16c2.3 1.6 4.7 1.6 7 0s4.7-1.6 7 0M12 13V9M12 5.5v.5', tasse: 'M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10.5h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3', pomme: 'M12 8c-2-2-7-1.500-7 4 0 4.500 3 8.500 5 8.500 1 0 1.300-.5 2-.5s1 .5 2 .5c2 0 5-4 5-8.500 0-5.500-5-6-7-4zM12 8c0-2.500 1-4 3-5',
  monte: 'M4 18l6-6 3 3 7-8M14 7h6v6', descend: 'M4 7l6 6 3-3 7 8M20 12v6h-6', stable: 'M4 12h15M14 7l5 5-5 5', cible: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', pause: 'M9 5v14M15 5v14',
  roue: 'M10.2 5.3L10.4 2.8L13.6 2.8L13.8 5.3L15.4 6.0L17.4 4.4L19.6 6.6L18.0 8.6L18.7 10.2L21.2 10.4L21.2 13.6L18.7 13.8L18.0 15.4L19.6 17.4L17.4 19.6L15.4 18.0L13.8 18.7L13.6 21.2L10.4 21.2L10.2 18.7L8.6 18.0L6.6 19.6L4.4 17.4L6.0 15.4L5.3 13.8L2.8 13.6L2.8 10.4L5.3 10.2L6.0 8.6L4.4 6.6L6.6 4.4L8.6 6.0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', pas: 'M3 8v9h18v-2.500c0-1.500-1-2.300-2.500-2.700L14 10.500 11 6 8 8.500zM3 14h18M12 9.500l1.500-1M14 11.500l1.500-1',
  echange: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4', carnet: 'M6 3h13v18H6zM6 8H4M6 12H4M6 16H4M10 8h5M10 12h5', cloche: 'M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4', regle: 'M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2', alerte: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
};
function _icoTrait(nom, css) { return `<svg class="sp-svg" aria-hidden="true" viewBox="0 0 24 24" fill="${nom === 'etoile' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:1.15em;height:1.15em;vertical-align:-.22em;flex-shrink:0;${css || ''}"><path d="${_ICO_TRAITS[nom]}"/></svg>`; }
function _emo(emoji, ico) { return !_pcAnimExos() ? emoji : ico ? _icoTrait(ico, / $/.test(emoji) ? 'margin-right:7px;' : '') : ''; }
// Pastille colorée avec icône blanche, comme sur l'accueil ; « ancien » reste tel quel pour les autres comptes
function _tuile(ancien, ico, couleur, taille) { return !_pcAnimExos() ? ancien : `<span style="display:inline-flex;align-items:center;justify-content:center;width:${taille}px;height:${taille}px;border-radius:${Math.round(taille * 0.3)}px;background:${couleur};color:#fff;font-size:${Math.round(taille * 0.5)}px;line-height:1;flex-shrink:0;">${_icoTrait(ico, 'vertical-align:0;')}</span>`; }
// Textes d'aide écrits par nous uniquement (jamais un texte saisi par quelqu'un)
function _sansEmo(html) { return !_pcAnimExos() ? html : html.replace(/ ?\(🔒\)/gu, '').replace(/(?:\p{Extended_Pictographic}\uFE0F?)+ ?/gu, ''); }
function _spFen() { return _pcAnimExos() ? 'sp-fen' : ''; }
// Exercice auquel appartient la série : nom, séries faites (prévu ou équivalent) et prévues
function _pcInfoSerie(exId, sem) {
  exId = String(exId);
  const equiv = exId[0] === 'e', id = parseInt(equiv ? exId.slice(1) : exId);
  const ex = _pcAllSeances().flatMap(x => x.client_programme_exercices || []).find(e => equiv ? _pcEquivalents[e.id] && _pcEquivalents[e.id].id === id : e.id === id);
  if (!ex) return null;
  const eq = _pcEquivalents[ex.id], nb = parseInt(ex.series) || 3; let faites = 0;
  for (let s = 1; s <= nb; s++) if (_pcSerieValidee(ex.id, sem, s) || (eq && _pcSerieValidee('e' + eq.id, sem, s))) faites++;
  return { nom: equiv ? eq.nom : ex.nom, exId: equiv ? eq.exercice_id : ex.exercice_id, faites, nb };
}
// Bilan de la séance ouverte : niveaux de chaque exercice sans, puis avec les séries de cette semaine. null si rien à montrer.
async function _pcRecapSeance() {
  const seance = _pcAllSeances().find(x => x.id === _pcSeanceId), sem = _pcSemaine; if (!seance) return null;
  const compte = l => l && l.valide !== false && parseFloat(l.reps) > 0, liste = [], logs = {};
  let series = 0, volume = 0;
  (seance.client_programme_exercices || []).forEach(ex => {
    const nb = parseInt(ex.series) || 3, eq = _pcEquivalents[ex.id], prevu = [], autre = [];
    for (let s = 1; s <= nb; s++) { const a = _pcLogs[ex.id + '|' + sem + '|' + s], b = eq && _pcEquivLogs[eq.id + '|' + sem + '|' + s]; if (compte(a)) prevu.push(a); if (compte(b)) autre.push(b); }
    logs[ex.id] = prevu; if (eq) logs['q' + eq.id] = autre;
    [[prevu, ex.nom, ex.exercice_id], [autre, eq && eq.nom, eq && eq.exercice_id]].forEach(([sets, nom, exId]) => {
      if (!sets.length) return;
      series += sets.length; volume += sets.reduce((n, l) => n + nvKgSouleves(nom, l.charge) * parseFloat(l.reps), 0);
      liste.push({ nom, exId, faites: sets.length, nb: prevu.length && autre.length ? 0 : nb, sets });
    });
  });
  if (!liste.length) return null;
  const base = { nom: seance.titre, series, volume, exos: liste.map(x => nvExosSeance(null, null, null, [Object.assign({}, x, { sansNiveau: true })])[0]), muscles: [] };
  try {
    const d = await Promise.race([_pcNvCharger(), new Promise(r => setTimeout(() => r(null), 6000))]); if (!d) return base; // réseau absent : bilan sans niveaux
    const calc = avec => {
      const lp = Object.assign({}, d.logsParExo);
      Object.keys(logs).forEach(id => { lp[id] = (d.logsParExo[id] || []).filter(l => l.semaine !== sem).concat(avec ? logs[id].map(l => Object.assign({}, l, { semaine: sem })) : []); });
      return nvCalculer(Object.assign({}, d, { logsParExo: lp }), null, d.poids, d.sexe);
    };
    const av = calc(false), ap = calc(true);
    return Object.assign(base, { exos: nvExosSeance(d, av, ap, liste), muscles: _pcMusclesProgres(av, ap) });
  } catch (e) { return base; }
}
const _pcMusclesProgres = (av, ap) => Object.keys(ap.zones).filter(z => ap.zones[z].niv > (av.zones[z] ? av.zones[z].niv : 0) + 0.01).map(z => ({ zone: z, de: av.zones[z] ? av.zones[z].niv : 1, vers: ap.zones[z].niv }));

// Nouveaux records (meilleur 1RM estimé battu sur un exercice déjà pratiqué) entre deux calculs de niveaux.
function _nvRecords(avant, apres) {
  const r = [];
  (apres.exos || []).forEach(e => {
    const a = (avant.exos || []).find(x => (x.cle || x.nom) === (e.cle || e.nom)); if (!a || !(a.best > 0) || !(e.best > a.best * 1.005)) return;
    const s = e.sets.reduce((m, x) => x.e1rm > m.e1rm ? x : m, e.sets[0]), sa = a.sets.reduce((m, x) => x.e1rm > m.e1rm ? x : m, a.sets[0]);
    const moins = nvDeleste(e.nom), kg = x => Math.round((x.kg != null ? x.kg : x.charge) * 10) / 10;
    r.push({ exo: e.nom, moins, charge: kg(s), reps: s.reps, detail: `Ancien : ${kg(sa)} kg${moins ? ' de délestage' : ''} × ${sa.reps}` });
  });
  return r;
}
// Annonce XP / montée de rang par muscle entre deux calculs de niveaux (partagé avec la séance libre).
// serie (comptes de test) : { nom, exId, faites, nb, sets } → carte si l'exercice passe un niveau, grande animation si un muscle passe un rang.
function _pcNvAnnoncer(avant, apres, serie) {
  if (serie && _pcNvData && _pcAnimExos()) {
    const carte = () => nvAnimSerie(Object.assign(nvExosSeance(_pcNvData, avant, apres, [serie])[0], { complet: serie.faites >= serie.nb }));
    // Rang d'un muscle gagné : la grande animation, une par muscle à la suite, puis la carte de l'exercice. Un muscle classé pour la première fois est montré en fin de séance.
    const rangs = Object.keys(apres.zones).filter(z => avant.zones[z] && nvPalier(apres.zones[z].niv) > nvPalier(avant.zones[z].niv));
    const montrer = () => { const z = rangs.shift(); if (z) nvAnimDebloque({ zone: z, niv: apres.zones[z].niv, avant: avant.zones[z].niv, fini: montrer }); else carte(); };
    montrer();
    return;
  }
  const lignes = [];
  Object.keys(apres.zones).forEach(z => {
    const n = apres.zones[z].niv, a = avant.zones[z] ? avant.zones[z].niv : 0;
    if (n <= a + 0.004) return;
    if (nvPalier(n) > nvPalier(a) && a > 0) { if (typeof nvAnimDebloque === 'function' && Math.floor(n) > Math.floor(a)) nvAnimDebloque({ zone: z, niv: n, avant: a }); else { _pcToastNv(`${_emo('🏆 ')}<b>${NV_ZONE_NOM[z]}</b> : <b style="color:${nvCouleur(n)}">${nvRangComplet(n)}</b> !`, true); if (typeof nvHaptic === 'function') nvHaptic('succes'); } }
    else lignes.push(`${NV_ZONE_NOM[z]} <b style="color:${nvCouleur(n)}">+${Math.max(1, Math.round((n - a) * 300))} XP</b> <span style="color:#8b93a7;">(${nvRangComplet(n)} ${Math.round(nvFracPalier(n) * 100)} %)</span>`);
  });
  const recs = _nvRecords(avant, apres);
  if (recs.length && typeof nvAnimRecord === 'function') nvAnimRecord({ exo: recs[0].exo, charge: recs[0].charge, reps: recs[0].reps, detail: recs[0].detail });
  if (lignes.length) _pcToastNv(_emo('💪 ') + lignes.slice(0, 3).join('<br>'));
  else if (!Object.keys(apres.zones).length) _pcToastNv('✓ Série validée');
}

// iPhone : clavier refermé, iOS peut laisser l'écran décalé et la barre du bas « remontée ». Un micro-défilement la recolle.
// Deux déclencheurs : sortie du champ, et écran visible qui reprend sa taille (champ effacé sans « focusout »).
let _pcRecolleT = null;
function _pcRecolleBarre() {
  clearTimeout(_pcRecolleT);
  _pcRecolleT = setTimeout(() => {
    const a = document.activeElement;
    if (!_pcAnimExos() || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return; // saisie en cours
    window.scrollBy(0, 1); window.scrollBy(0, -1);
  }, 300);
}
document.addEventListener('focusout', _pcRecolleBarre);
if (window.visualViewport) visualViewport.addEventListener('resize', _pcRecolleBarre);
