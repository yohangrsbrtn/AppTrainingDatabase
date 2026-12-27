// ── Page « Calibrage » : le client note séries / kilos / reps sur les exercices qu'il n'a encore jamais enregistrés. Encart sur l'accueil.
// Enregistre dans client_calibrations (niveaux.js s'en sert comme point de départ du niveau).
const CAL_COMPTES = ['yohanp', 'perrineayot'];
// Exercices à ne PAS proposer : ajouter le nom exact ici suffit à le retirer de la page et du compteur de l'accueil.
const CAL_EXCLUS = [
  'Gainage planche', 'Chaise', // tenus au temps : ni kilos ni reps
];
const CAL_GROUPES_EXCLUS = ['Cardio'];
// Poids du corps : la case « kg » est le lest, 0 accepté
const CAL_PDC = ['Tractions', 'Dips pdc', 'Crunch au sol', 'Relevé de jambes à la chaise romaine', 'Relevé de jambes allongé', 'Relevé de jambes assis',
  'Relevés de jambes suspendu', 'Relevé de buste banc lombaire (fessiers)', 'Extension lombaires banc à lombaire', 'Reverse snow angel', 'Mollet sur rebord unilatéral'];
const CAL_ORDRE = ['Pectoraux', 'Dos (dorsaux)', 'Dos (trapèzes)', 'Dos (global)', 'Lombaires', 'Epaules (anterieur)', 'Epaules (latéral)', 'Epaules (posterieur)',
  'Biceps', 'Triceps', 'Quadriceps', 'Ischios', 'Fessiers', 'Abducteurs', 'Adducteurs', 'Mollets', 'Abdos'];
const CAL_FAMILLES = { 'Dos (dorsaux)': 'Dos', 'Dos (trapèzes)': 'Dos', 'Dos (global)': 'Dos', 'Epaules (anterieur)': 'Épaules', 'Epaules (latéral)': 'Épaules', 'Epaules (posterieur)': 'Épaules' };

let _calD = null, _calListe = [], _calSaisie = {}, _calMuscle = '', _calRech = '', _calNb = { connus: 0, total: 0 };

const _calAutorise = () => CAL_COMPTES.includes(getClient()) && _pcAnimExos();
const _calCle = () => 'at_calib_reste_' + getClient();

// Exercices proposés : { nom, groupe, base (exercice de base), etat: 'reste' | 'calibre' }. Ceux qui ont déjà des séries enregistrées sont connus :
// les calibrer effacerait leur historique du calcul, on ne les propose donc pas.
function _calConstruire(d) {
  const faits = new Set(), calib = {}, vus = new Set(), parId = {};
  d.exercices.forEach(e => { parId[e.id] = e.nom; });
  const fait = (id, nom) => faits.add(_slNorm(parId[id] || nom));
  (d.progs || []).forEach(p => (p.client_programme_blocs || []).forEach(b => (b.client_programme_seances || []).forEach(s => (s.client_programme_exercices || []).forEach(e => {
    if ((d.logsParExo[e.id] || []).some(l => parseFloat(l.reps) > 0)) fait(e.exercice_id, e.nom);
  }))));
  (d.libres || []).forEach(l => { if (parseFloat(l.reps) > 0) fait(l.exercice_id, l.exercice_nom); });
  (d.calibrations || []).forEach(c => { calib[_slNorm(c.exercice_nom)] = c; });
  const exclus = CAL_EXCLUS.map(_slNorm);
  _calNb = { connus: 0, total: 0 };
  const rang = g => { const i = CAL_ORDRE.indexOf(g); return i < 0 ? 99 : i; };
  _calListe = d.exercices.filter(e => {
    const n = _slNorm(e.nom);
    if (!n || vus.has(n) || exclus.includes(n) || CAL_GROUPES_EXCLUS.includes(e.groupe_musculaire)) return false;
    vus.add(n); _calNb.total++;
    if (calib[n] || faits.has(n)) _calNb.connus++;
    return calib[n] || !faits.has(n);
  }).map(e => ({ nom: e.nom, groupe: e.groupe_musculaire || 'Autres', base: !!NV_ETALONS[e.nom], cal: calib[_slNorm(e.nom)] || null, etat: calib[_slNorm(e.nom)] ? 'calibre' : 'reste' }))
    .sort((a, b) => rang(a.groupe) - rang(b.groupe) || a.nom.localeCompare(b.nom, 'fr'));
  try { localStorage.setItem(_calCle(), _calReste()); } catch (e) {}
}
const _calReste = () => _calListe.filter(x => !x.cal).length;

async function _calCharger(maxMin) {
  const client = getClient();
  if (_calD && _calD.client === client && Date.now() - _calD.t < (maxMin || 0) * 6e4) return;
  const d = await nvChargerClient(client);
  if (getClient() !== client) return;
  if (!d.exercices || !d.exercices.length) throw new Error('bibliothèque vide');
  _calD = { client, d, t: Date.now() };
  _calConstruire(d);
}

// ── Encart de l'accueil ──
function _calCarteHtml(n) {
  if (!(n > 0)) return '';
  return `<div onclick="goTo('calibrage')" class="sp-br" style="cursor:pointer;margin-top:10px;-webkit-tap-highlight-color:transparent;">
      <div class="sp-br-t">Calibrage</div>
      <div class="sp-br-b" style="margin-top:10px;">Il te reste ${n} exercice${n > 1 ? 's' : ''} à calibrer</div>
      <div class="sp-br-x">Note tes charges pour régler tes niveaux de départ</div>
    </div>`;
}
// Rendu tout de suite avec le dernier nombre connu, puis remis à jour en arrière-plan
function calAccueilHtml() {
  if (!_calAutorise()) return '';
  let n = 0; try { n = parseInt(localStorage.getItem(_calCle())) || 0; } catch (e) {}
  setTimeout(() => _calCharger(5).then(() => { const el = document.getElementById('calHome'); if (el) el.innerHTML = _calCarteHtml(_calReste()); }).catch(() => {}), 0);
  return `<div id="calHome">${_calCarteHtml(n)}</div>`;
}

// ── Page ──
async function loadCalibrage() {
  if (!_calAutorise()) return loadHomeSupabase();
  _calD = null; _calSaisie = {}; _calMuscle = ''; _calRech = '';
  setPage('calibrage');
  try { await _calCharger(); } catch (e) { _calD = { client: getClient(), erreur: true, t: 0 }; }
  if (S.page === 'calibrage') setPage('calibrage');
}
function renderCalibragePage() {
  const page = inner => `<div id="app">${renderHeader('Calibrage', '', false)}<div class="page${_spCl()}">${inner}</div>${renderNavBar('home')}</div>`;
  if (!_calD) return page(renderSpinner());
  if (_calD.erreur) return page('<div class="card"><div class="sp-d">Chargement impossible. Vérifie ta connexion.</div><button class="sp-act" onclick="loadCalibrage()" style="width:100%;margin-top:12px;">Réessayer</button></div>');
  const familles = [...new Set(_calListe.map(x => CAL_FAMILLES[x.groupe] || x.groupe))];
  const pil = (v, t) => `<button class="sp-pil${_calMuscle === v ? ' on' : ''}" data-m="${esc(v)}" onclick="_calFiltrer(this.dataset.m)" style="flex-shrink:0;white-space:nowrap;">${esc(t)}</button>`;
  return page(`
    <div class="card" id="calTete">${_calTeteHtml()}</div>
    ${_calD.d.poids ? '' : '<div class="card"><div class="sp-d">Ajoute aussi ton poids dans Mensurations : sans lui, les exercices de base ne donnent pas de rang.</div></div>'}
    <input type="text" class="sp-rech" placeholder="Chercher un exercice…" oninput="_calRech=this.value;_calMajListe()" style="width:100%;box-sizing:border-box;font-size:16px;margin-bottom:10px;">
    <div id="calPils" style="display:flex;gap:8px;overflow-x:auto;margin:0 -16px 6px;padding:0 16px 6px;-webkit-overflow-scrolling:touch;--c:#0b8a94;">${pil('', 'Tous')}${familles.map(f => pil(f, f)).join('')}</div>
    <div id="calListe" style="padding-bottom:80px;">${_calListeHtml()}</div>`);
}
function _calTeteHtml() {
  const n = _calReste(), pct = _calNb.total ? Math.round((_calNb.total - n) / _calNb.total * 100) : 0;
  return `<div class="sp-n" style="text-transform:none;">${n ? `Il te reste ${n} exercice${n > 1 ? 's' : ''} à calibrer` : 'Tout est calibré'}</div>
    <div style="height:10px;border-radius:5px;background:var(--l);overflow:hidden;margin:12px 0;"><div style="width:${pct}%;height:100%;border-radius:5px;background:#0b8a94;"></div></div>
    <div class="sp-d">Note ta meilleure charge récente et le maximum de reps que tu fais avec. Laisse de côté ce que tu ne fais jamais. Les exercices déjà enregistrés dans tes séances n'apparaissent pas ici.</div>`;
}
function _calFiltrer(m) {
  _calMuscle = m;
  document.querySelectorAll('#calPils .sp-pil').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  _calMajListe();
}
function _calMajListe() { const el = document.getElementById('calListe'); if (el) el.innerHTML = _calListeHtml(); }
function _calListeHtml() {
  const q = _slNorm(_calRech);
  const L = _calListe.map((x, i) => [x, i]).filter(([x]) => (!q || _slNorm(x.nom).includes(q)) && (!_calMuscle || (CAL_FAMILLES[x.groupe] || x.groupe) === _calMuscle));
  if (!L.length) return '<div class="card"><div class="sp-d">Aucun exercice à calibrer ici.</div></div>';
  const bloc = (titre, l) => l.length ? `<div class="sp-h2" style="margin:22px 0 10px;">${esc(titre)}</div>${l.map(([x, i]) => _calLigneHtml(x, i)).join('')}` : '';
  const reste = L.filter(([x]) => x.etat === 'reste'), base = reste.filter(([x]) => x.base), autres = reste.filter(([x]) => !x.base);
  return bloc('À faire en premier', base) + [...new Set(autres.map(([x]) => x.groupe))].map(g => bloc(g, autres.filter(([x]) => x.groupe === g))).join('')
    + bloc('Déjà calibrés', L.filter(([x]) => x.etat === 'calibre'));
}
function _calAide(x) {
  if (CAL_PDC.includes(x.nom)) return 'Poids du corps : note seulement le lest, 0 si tu n\'en mets pas';
  if (/halt[eè]re/i.test(x.nom)) return 'Le poids d\'un seul haltère';
  if (typeof COTE_EXOS !== 'undefined' && COTE_COMPTES.includes(getClient()) && COTE_EXOS.some(n => _slNorm(n) === _slNorm(x.nom))) return 'Les kilos d\'un seul côté';
  return '';
}
function _calNiveau(x) {
  if (!x.cal) return '';
  const res = nvCalculer(_calD.d, 0, _calD.d.poids, _calD.d.sexe || 'H'), e = res.exos.find(y => y.cle === x.nom), n = e && nvNiveauExo(e, res);
  return n != null ? `<span style="color:${nvCouleur(n)};font-weight:800;font-size:14px;white-space:nowrap;">${nvRangComplet(n)}</span>` : '';
}
function _calLigneHtml(x, i) {
  const v = _calSaisie[i] || (x.cal ? { s: x.cal.series, c: x.cal.charge, r: x.cal.reps } : {}), aide = _calAide(x), pdc = CAL_PDC.includes(x.nom);
  const champ = (k, mode, nom) => `<input class="set-input" type="text" inputmode="${mode}" autocomplete="off" aria-label="${nom}" value="${v[k] == null ? '' : esc(String(v[k]).replace('.', ','))}" oninput="_calTaper(${i},'${k}',this.value)">`;
  return `<div class="card" id="cal${i}" style="margin-bottom:10px;">
      <div style="display:flex;align-items:center;gap:10px;"><div class="sp-n" style="flex:1;min-width:0;text-transform:none;">${esc(x.nom)}</div>${_calNiveau(x)}</div>
      ${aide ? `<div class="sp-d" style="margin-top:3px;">${esc(aide)}</div>` : ''}
      <div class="set-cote" style="gap:8px;padding:0 5px;margin:10px 0 2px;"><b>Séries</b><b>${pdc ? 'Lest kg' : 'Kg'}</b><b>Reps</b><span style="width:44px;flex-shrink:0;"></span></div>
      <div class="set-row${x.cal && !_calSaisie[i] ? ' valide' : ''}" style="margin-bottom:0;">${champ('s', 'numeric', 'Séries')}${champ('c', 'decimal', pdc ? 'Lest en kilos' : 'Kilos')}${champ('r', 'numeric', 'Reps')}<button class="set-ok" aria-label="Enregistrer" onclick="calEnregistrer(${i})">✓</button></div>
    </div>`;
}
function _calTaper(i, k, val) {
  const x = _calListe[i];
  if (!_calSaisie[i]) _calSaisie[i] = x.cal ? { s: x.cal.series, c: x.cal.charge, r: x.cal.reps } : {};
  _calSaisie[i][k] = val;
  const row = document.querySelector('#cal' + i + ' .set-row'); if (row) row.classList.remove('valide'); // modifié : à revalider
}
let _calEnCours = {};
async function calEnregistrer(i) {
  const x = _calListe[i], v = _calSaisie[i];
  if (!v || _calEnCours[i]) return; // rien de changé, ou envoi déjà parti
  if (typeof nvHaptic === 'function') nvHaptic('tick');
  const nb = t => { const s = String(t == null ? '' : t).trim().replace(',', '.'); return s === '' ? NaN : Number(s); };
  const pdc = CAL_PDC.includes(x.nom), s = nb(v.s), r = nb(v.r); let c = nb(v.c);
  if (pdc && String(v.c == null ? '' : v.c).trim() === '') c = 0;
  if (!(Number.isInteger(s) && s >= 1 && s <= 20)) return _pcToastNv('Indique le nombre de séries (1 à 20).');
  if (!(pdc ? c >= 0 : c > 0) || c > 1000) return _pcToastNv(pdc ? 'Indique le lest, 0 si tu n\'en mets pas.' : 'Indique les kilos.');
  if (!(Number.isInteger(r) && r >= 1 && r <= 100)) return _pcToastNv('Indique le nombre de reps (1 à 100).');
  const client = getClient(), D = _calD, n = new Date();
  const jour = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
  const ligne = { client_id: client, exercice_nom: x.nom, series: s, charge: c, reps: r, rir: null, date: jour };
  _calEnCours[i] = true;
  try {
    const rep = await fetch(`${SUPABASE_URL}/rest/v1/client_calibrations`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(ligne) });
    if (!rep.ok) throw new Error(rep.status);
  } catch (e) { _pcToastNv('Pas enregistré. Vérifie ta connexion et réessaie.', true); return; }
  finally { delete _calEnCours[i]; }
  // Les niveaux gardés en mémoire ailleurs (séances, progression) seront relus
  if (typeof _nvCache !== 'undefined') _nvCache = null;
  _pcNvData = null; _pcNvPromise = null;
  if (_calD !== D) return;
  const d = D.d, calc = () => nvCalculer(d, 0, d.poids, d.sexe || 'H').zones, avant = calc();
  if (!x.cal) _calNb.connus++;
  d.calibrations = (d.calibrations || []).concat([ligne]); x.cal = ligne;
  if (nb(v.s) === s && nb(v.r) === r && (nb(v.c) === c || (pdc && !c))) delete _calSaisie[i]; // retouché pendant l'envoi : reste à revalider
  try { localStorage.setItem(_calCle(), _calReste()); } catch (e) {}
  if (S.page !== 'calibrage') return;
  const el = document.getElementById('cal' + i); if (el) el.outerHTML = _calLigneHtml(x, i); // la carte reste à sa place, en vert
  const tete = document.getElementById('calTete'); if (tete) tete.innerHTML = _calTeteHtml();
  // Exercice de base : il change le rang des muscles → même animation que dans Progression
  const apres = calc(), gains = Object.keys(apres).filter(z => apres[z].niv > (avant[z] ? avant[z].niv : 0) + 0.01).map(z => ({ zone: z, niv: apres[z].niv })).sort((a, b) => b.niv - a.niv);
  if (x.base && gains.length && typeof nvAnimDebloque === 'function') { if (document.activeElement) document.activeElement.blur(); nvAnimDebloque({ zone: gains[0].zone, niv: gains[0].niv, titre: 'Calibré' + (gains.length > 1 ? ' · ' + gains.length + ' muscles' : ''), gros: true }); }
}
