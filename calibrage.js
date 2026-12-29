// ── Page « Calibrage » : quelques gros exercices de base, une série chacun. Ils donnent le rang des muscles
// (niveaux.js : NV_ETALONS). Encart sur l'accueil tant qu'il en reste. Enregistre dans client_calibrations.
const CAL_COMPTES = ['yohanp', 'perrineayot'];
// Exercices proposés, dans l'ordre. Le nom doit exister dans NV_ETALONS. pdc : on ne demande que le nombre de reps.
// lest : au poids du corps ou avec un disque, kilos facultatifs (vide = 0).
const CAL_EXOS = [
  { nom: 'Développé couché barre', aide: 'Donne le rang des pecs, épaules et triceps' },
  { nom: 'Squat', aide: 'Donne le rang des quadriceps et fessiers' },
  { nom: 'Soulevé de terre', aide: 'Donne le rang des ischios et fessiers' },
  { nom: 'Tractions', aide: 'Au poids du corps, sans lest. Donne le rang du dos, des trapèzes et des biceps. Mets 0 si tu n\'en fais pas encore.', pdc: true },
  { nom: 'Crunch au sol', aide: 'Avec un disque sur la poitrine si tu peux, sinon laisse les kilos vides. Donne le rang des abdos', lest: true },
];

let _calD = null, _calListe = [], _calSaisie = {};

const _calAutorise = () => CAL_COMPTES.includes(getClient()) && _pcAnimExos();
const _calCle = () => 'at_calib_base_' + getClient();

// Chaque exercice : { nom, aide, pdc, cal (dernière calibration), connu (a déjà un rang grâce aux séances) }
function _calConstruire(d) {
  const res = nvCalculer(d, 0, d.poids, d.sexe || 'H');
  _calListe = CAL_EXOS.map(x => {
    const cal = (d.calibrations || []).filter(c => c.exercice_nom === x.nom).pop() || null;
    return { ...x, cal, connu: !cal && res.exos.some(e => e.nom === x.nom && e.sets.length) };
  });
  try { localStorage.setItem(_calCle(), _calReste()); } catch (e) {}
}
const _calReste = () => _calListe.filter(x => !x.cal && !x.connu).length;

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
      <div class="sp-br-x">Ils donnent le rang de tes muscles</div>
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
  _calD = null; _calSaisie = {};
  setPage('calibrage');
  try { await _calCharger(); } catch (e) { _calD = { client: getClient(), erreur: true, t: 0 }; }
  if (S.page === 'calibrage') setPage('calibrage');
}
function renderCalibragePage() {
  const page = inner => `<div id="app">${renderHeader('Calibrage', '', false)}<div class="page${_spCl()}">${inner}</div>${renderNavBar('home')}</div>`;
  if (!_calD) return page(renderSpinner());
  if (_calD.erreur) return page('<div class="card"><div class="sp-d">Chargement impossible. Vérifie ta connexion.</div><button class="sp-act" onclick="loadCalibrage()" style="width:100%;margin-top:12px;">Réessayer</button></div>');
  return page(`
    <div class="card" id="calTete">${_calTeteHtml()}</div>
    ${_calD.d.poids ? '' : '<div class="card"><div class="sp-d">Ajoute aussi ton poids dans Mensurations : sans lui, pas de rang.</div></div>'}
    <div style="margin-top:14px;padding-bottom:80px;">${_calListe.map(_calLigneHtml).join('')}</div>`);
}
function _calTeteHtml() {
  const n = _calReste(), pct = Math.round((_calListe.length - n) / _calListe.length * 100);
  return `<div class="sp-n" style="text-transform:none;">${n ? `Il te reste ${n} exercice${n > 1 ? 's' : ''} à calibrer` : 'Tout est calibré'}</div>
    <div style="height:10px;border-radius:5px;background:var(--l);overflow:hidden;margin:12px 0;"><div style="width:${pct}%;height:100%;border-radius:5px;background:#0b8a94;"></div></div>
    <div class="sp-d">Mets ta meilleure série récente, avec le maximum de reps que tu fais à cette charge. Pas besoin de charger lourd, 15 reps suffisent. Ça donne le rang de départ de tes muscles. Ensuite, tous tes exercices comptent : quand tes charges montent, machines comprises, le rang du muscle monte aussi.</div>`;
}
function _calNiveau(x) {
  if (!x.cal && !x.connu) return '';
  const res = nvCalculer(_calD.d, 0, _calD.d.poids, _calD.d.sexe || 'H'), e = res.exos.find(y => y.cle === x.nom), n = e && e.niv;
  return n != null ? `<span style="color:${nvCouleur(n)};font-weight:800;font-size:14px;white-space:nowrap;">${nvRangComplet(n)}</span>` : '';
}
const _calValeurs = x => x.cal ? { c: x.cal.charge, r: x.cal.reps } : {};
// Ancienne calibration de tractions lestées : on montre le lest, sinon les reps seules seraient trompeuses
const _calLest = x => x.pdc && x.cal && parseFloat(x.cal.charge) > 0 ? `Calibré avec ${String(x.cal.charge).replace('.', ',')} kg de lest. ` : '';
function _calLigneHtml(x, i) {
  const v = _calSaisie[i] || _calValeurs(x);
  const champ = (k, mode, nom) => `<input class="set-input" type="text" inputmode="${mode}" autocomplete="off" aria-label="${nom}" value="${v[k] == null ? '' : esc(String(v[k]).replace('.', ','))}" oninput="_calTaper(${i},'${k}',this.value)">`;
  return `<div class="card" id="cal${i}" style="margin-bottom:10px;">
      <div style="display:flex;align-items:center;gap:10px;"><div class="sp-n" style="flex:1;min-width:0;text-transform:none;">${esc(x.nom)}</div>${_calNiveau(x)}</div>
      <div class="sp-d" style="margin-top:3px;">${esc(_calLest(x) + (x.connu ? 'Rang calculé avec tes séances. ' : '') + x.aide)}</div>
      <div class="set-cote" style="gap:8px;padding:0 5px;margin:10px 0 2px;">${x.pdc ? '' : x.lest ? '<b>Kg (facultatif)</b>' : '<b>Kg</b>'}<b>Reps</b><span style="width:44px;flex-shrink:0;"></span></div>
      <div class="set-row${x.cal && !_calSaisie[i] ? ' valide' : ''}" style="margin-bottom:0;">${x.pdc ? '' : champ('c', 'decimal', 'Kilos')}${champ('r', 'numeric', 'Reps')}<button class="set-ok" aria-label="Enregistrer" onclick="calEnregistrer(${i})">✓</button></div>
    </div>`;
}
function _calTaper(i, k, val) {
  const x = _calListe[i];
  if (!_calSaisie[i]) _calSaisie[i] = { ..._calValeurs(x) };
  _calSaisie[i][k] = val;
  const row = document.querySelector('#cal' + i + ' .set-row'); if (row) row.classList.remove('valide'); // modifié : à revalider
}
let _calEnCours = {};
async function calEnregistrer(i) {
  const x = _calListe[i], v = _calSaisie[i];
  if (!v || _calEnCours[i]) return; // rien de changé, ou envoi déjà parti
  if (typeof nvHaptic === 'function') nvHaptic('tick');
  const nb = t => { const s = String(t == null ? '' : t).trim().replace(',', '.'); return s === '' ? NaN : Number(s); };
  const c = x.pdc || (x.lest && String(v.c == null ? '' : v.c).trim() === '') ? 0 : nb(v.c), r = nb(v.r);
  if (!x.pdc && !(c > 0 || (x.lest && c === 0))) return _pcToastNv(x.lest ? 'Indique les kilos du disque, ou laisse vide.' : 'Indique les kilos.');
  if (!nvPossible('charge', c)) return _pcToastNv(nvRefus('charge'), true);
  if (!(Number.isInteger(r) && r >= (x.pdc ? 0 : 1) && r <= 100)) return _pcToastNv(x.pdc ? 'Indique le nombre de tractions.' : 'Indique le nombre de reps (1 à 100).');
  const client = getClient(), D = _calD, n = new Date();
  const jour = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
  const ligne = { client_id: client, exercice_nom: x.nom, series: 1, charge: c, reps: r, rir: null, date: jour };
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
  d.calibrations = (d.calibrations || []).concat([ligne]); x.cal = ligne; x.connu = false;
  if (nb(v.r) === r && (x.pdc || x.lest || nb(v.c) === c)) delete _calSaisie[i]; // retouché pendant l'envoi : reste à revalider
  try { localStorage.setItem(_calCle(), _calReste()); } catch (e) {}
  if (S.page !== 'calibrage') return;
  const el = document.getElementById('cal' + i); if (el) el.outerHTML = _calLigneHtml(x, i); // la carte reste à sa place, en vert
  const tete = document.getElementById('calTete'); if (tete) tete.innerHTML = _calTeteHtml();
  // Même animation que dans Progression
  const apres = calc(), gains = Object.keys(apres).filter(z => apres[z].niv > (avant[z] ? avant[z].niv : 0) + 0.01).map(z => ({ zone: z, niv: apres[z].niv })).sort((a, b) => b.niv - a.niv);
  if (gains.length && typeof nvAnimDebloque === 'function') { if (document.activeElement) document.activeElement.blur(); nvAnimDebloque({ zone: gains[0].zone, niv: gains[0].niv, titre: 'Calibré' + (gains.length > 1 ? ' · ' + gains.length + ' muscles' : ''), gros: true }); }
}
