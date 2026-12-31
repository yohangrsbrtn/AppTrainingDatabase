// ── Mes séances perso : un seul endroit pour créer une séance au fil de l'eau à la salle, la terminer, la retrouver et la refaire ──
// Accueil ('historique') = bouton Créer/Reprendre + séances nommées à refaire + historique complet.
// « ☆ Enregistrer la séance » = la garder dans « Mes séances enregistrées » (dernière version de chaque nom).
// Pas de colonne dédiée : une séance est enregistrée si son nom n'est pas le nom automatique « Séance du JJ/MM/AAAA » (_slSansNom).
// Non enregistrée, elle reste dans l'historique, d'où on peut l'enregistrer après coup.
// L'ancien journal perso (client_seances_perso / client_logs_perso) est relu en lecture seule dans l'historique.
// Brouillon gardé en local (rien de perdu sans réseau) ; enregistré en base seulement à « Terminer ».
// Séance oubliée sans « Terminer » : ses séries validées ne se perdent jamais toutes seules. L'accueil propose de la reprendre ou
// de la terminer plus tard (à SA date) ; refaire une autre séance la range d'abord dans l'historique (_slFinaliser).
// Terminer = séance du jour comptée (même mécanique que pcValiderSeance) + entrée dans l'historique.
// Tables : sql/2026-11-04_seances_libres.sql
let _slSub = 'historique'; // 'historique' (accueil du module) | 'seance' | 'progression'
let _slHisto = null, _slOuverte = null, _slErreur = false, _slToutVoir = false;
let _slEditId = null; // id d'une séance passée en cours de modification (brouillon séparé, ne touche pas à la séance du jour)
const _slKey = () => (_slEditId ? 'at_sl_edit_' : 'at_sl_draft_') + (S.client || '');
function _slIso() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _slDraft() { try { return JSON.parse(localStorage.getItem(_slKey()) || 'null'); } catch (e) { return null; } }
function _slSave(d) { try { if (d) localStorage.setItem(_slKey(), JSON.stringify(d)); else localStorage.removeItem(_slKey()); } catch (e) {} }
function _slAccesAutorise() { return typeof _nvAutorise === 'function' && _nvAutorise(); }

function slOuvrir() { _slEditId = null; _slHisto = null; _slToutVoir = false; _hxInvalider(); return slOuvrirHisto(); }
// Brouillon du jour réellement commencé (un brouillon vide ne compte pas)
function _slEnCours() { const d = _slEditId ? null : _slDraft(); return d && ((d.exos || []).length || d.nom || d.com) ? d : null; }
const _slNbOk = d => ((d && d.exos) || []).reduce((n, ex) => n + (ex.series || []).filter(x => x.ok).length, 0);
const _slPl = n => n + ' série' + (n > 1 ? 's' : '') + ' validée' + (n > 1 ? 's' : '');
const _slJJMM = date => String(date || '').split('-').reverse().slice(0, 2).join('/');
async function slCreer() {
  _slEditId = null;
  if (!_slEnCours()) {
    const salle = await _salPourNouvelle(); if (salle === undefined) return; // fenêtre de salle fermée
    _slEditId = null;
    _slSave(Object.assign({ nom: '', date: _slIso(), debut: Date.now(), exos: [] }, salle != null ? { salle } : {}));
  }
  _slSub = 'seance'; setPage('seance-libre'); window.scrollTo(0, 0);
}
function slRetour() { _slEditId = null; slOuvrirHisto(); }

function renderSeanceLibrePage() {
  if (_slSub === 'progression') return _slRenderProgression();
  if (_slSub === 'salles') return _slRenderSalles();
  return _slSub === 'historique' ? _slRenderHisto() : _slRenderSeance();
}
const _slNomDate = date => 'Séance du ' + String(date || _slIso()).split('-').reverse().join('/');
// Brouillon à garder ? (un brouillon d'avant ce bouton, avec un nom, compte comme enregistré)
function _slGarde(d) { return d.garder == null ? !_slSansNom(d.nom) : !!d.garder; }
// Nom proposé d'après les muscles les plus travaillés, jamais identique à une séance déjà enregistrée (même nom = nouvelle version)
function _slNomAuto(exos, saufId) {
  const lib = (typeof _pcExercicesLib !== 'undefined' && _pcExercicesLib) || [], pts = {};
  (exos || []).forEach(ex => {
    const l = lib.find(e => ex.exId != null && e.id === ex.exId) || lib.find(e => _slNorm(e.nom) === _slNorm(ex.nom));
    const g = l && l.groupe_musculaire; if (g) pts[g] = (pts[g] || 0) + (ex.series ? ex.series.length : 1);
  });
  const top = Object.keys(pts).sort((a, b) => pts[b] - pts[a]).slice(0, 2);
  const base = top.length ? 'Séance ' + top.join(' + ') : 'Ma séance';
  const pris = new Set((_slHisto || []).filter(x => String(x.id) !== String(saufId)).map(x => _slNorm(x.nom)));
  let nom = base, n = 2; while (pris.has(_slNorm(nom))) nom = base + ' ' + n++;
  return nom;
}
// Nom écrit en base : celui choisi (ou proposé) si la séance est enregistrée, sinon « Séance du … »
function _slNomFinal(d) {
  if (!_slGarde(d)) return _slNomDate(d.date);
  return _slSansNom(d.nom) ? _slNomAuto(d.exos, _slEditId) : d.nom;
}
async function _slPatchNom(sid, nom) {
  if (!_slSansNom(nom)) await _slDemasquer(nom);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres?id=eq.${sid}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ nom }) });
  if (!r.ok) throw new Error('séance non mise à jour');
  // Même nom dans l'historique des charges (affichage seulement, sans bloquer)
  fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${encodeURIComponent(getClient())}&source_ref=like.${encodeURIComponent('l' + sid + '|*')}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ seance_nom: nom }) }).catch(() => {});
  const s = (_slHisto || []).find(x => String(x.id) === String(sid)); if (s) s.nom = nom;
  _hxInvalider();
}
// Bouton en haut de la séance. Séance du jour : pris en compte à « Terminer ». Séance passée : tout de suite.
async function slGarder() {
  let d = _slDraft(); if (!d) return;
  const garder = !_slGarde(d), sid = _slEditId;
  if (garder && typeof _pcChargerExercicesLib === 'function') { try { await _pcChargerExercicesLib(); } catch (e) {} }
  if (sid !== _slEditId || !(d = _slDraft())) return;
  d.garder = garder;
  if (sid) {
    try { await _slPatchNom(sid, _slNomFinal(d)); }
    catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); return; }
    if (sid !== _slEditId || !(d = _slDraft())) return;
    d.garder = garder;
  }
  _slSave(d);
  if (S.page === 'seance-libre' && _slSub === 'seance') setPage('seance-libre');
  showToast(garder ? (sid ? _emo('★ ') + 'Séance enregistrée' : _emo('★ ') + 'Elle sera enregistrée quand tu termines') : (sid ? 'Séance gardée seulement dans l\'historique' : 'Elle ira seulement dans l\'historique'), garder ? '#1D9E75' : undefined);
}
// Depuis l'historique : enregistrer après coup une séance qu'on avait oublié d'enregistrer
async function slGarderHisto(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  if (typeof _pcChargerExercicesLib === 'function') { try { await _pcChargerExercicesLib(); } catch (e) {} }
  const exos = {};
  (src.client_seances_libres_series || []).forEach(x => (exos[x.ordre_exo] = exos[x.ordre_exo] || { nom: x.exercice_nom, exId: x.exercice_id, series: [] }).series.push(x));
  const auto = _slNomAuto(Object.values(exos), id);
  const rep = prompt('Nom de la séance', auto); if (rep === null) return;
  const nom = _slSansNom(rep.trim()) ? auto : rep.trim();
  try { await _slPatchNom(id, nom); showToast(_emo('★ ') + 'Séance enregistrée', '#1D9E75'); }
  catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); return; }
  if (S.page === 'seance-libre' && _slSub === 'historique') setPage('seance-libre');
}
// ── Chrono de séance (comptes autorisés) : temps écoulé depuis d.debut, noté à l'ouverture de la séance dans le brouillon.
// Rien n'est compté en mémoire : il reste juste après un rechargement ou l'app fermée. Toucher = corriger l'heure de début.
// Commun aux séances perso (brouillon) et à « Mon programme » (_pcDuree* de programme-client.js).
let _slChrT = null, _slChrOuvert = false;
const _slChrProg = () => S.page === 'programme-client';
const _slChrLire = () => _slChrProg() ? _pcDureeLire() : _slEditId ? null : _slDraft();
function _slChrTexte(d) {
  const s = Math.max(0, Math.floor((Date.now() - d.debut) / 1000)), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0');
  return !(d.debut > 0) || s > 5 * 3600 ? '--:--' : (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60);
}
function _slChrTic() {
  const el = document.getElementById('slChrono'), d = el ? _slChrLire() : null;
  if (!d) { clearInterval(_slChrT); _slChrT = null; return; }
  el.textContent = _slChrTexte(d);
}
// Chrono de repos à côté : fonctions _rp* de programme-client.js
// iPhone, clavier ouvert : l'écran visible glisse à l'intérieur de la page et le « sticky » reste accroché plus haut, hors de vue.
// On ajoute ce décalage à sa position. Seulement pendant la saisie : iOS peut garder un vieux décalage une fois le clavier fermé.
function _slChrClavier() {
  const v = window.visualViewport, a = document.activeElement; if (!v) return;
  const y = document.querySelector('.sp-chrs') && a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && Math.abs(v.scale - 1) < 0.01 ? Math.max(0, Math.round(v.offsetTop)) + 'px' : '0px';
  const st = document.documentElement.style; if (st.getPropertyValue('--clav') !== y) st.setProperty('--clav', y);
}
if (window.visualViewport) {
  ['scroll', 'resize'].forEach(e => visualViewport.addEventListener(e, _slChrClavier));
  window.addEventListener('scroll', _slChrClavier, { passive: true });
  ['focusin', 'focusout'].forEach(e => document.addEventListener(e, () => setTimeout(_slChrClavier, 0)));
}
function _slChrHtml() {
  if (!(typeof _pcAnimExos === 'function' && _pcAnimExos())) return '';
  const d = _slChrLire(); if (!d && !_slChrProg()) return '';
  if (d && !_slChrT) _slChrT = setInterval(_slChrTic, 1000);
  const x = new Date(d && d.debut || Date.now()), hm = String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0');
  return `<div class="sp-chrs"><div class="sp-chrs-l">${d ? `<button class="sp-chrs-b" onclick="slChrOuvrir()" aria-expanded="${_slChrOuvert}" aria-label="Durée de la séance, toucher pour corriger l'heure de début"><small>Séance</small><span id="slChrono">${_slChrTexte(d)}</span></button>` : ''}${_rpBoutonHtml()}</div>${_rpPanneauHtml()}
    ${d && _slChrOuvert ? `<label class="sp-chrs-r">Commencée à <input type="time" value="${hm}" onchange="slChrDebut(this.value)"></label>` : ''}</div>`;
}
// Redessine seulement la barre : le reste de la séance (saisie en cours, défilement) ne bouge pas
function _slChrMaj() { const z = document.querySelector('.sp-chrs'); if (z) z.outerHTML = _slChrHtml(); }
function slChrOuvrir() { _slChrOuvert = !_slChrOuvert; _slChrMaj(); }
function slChrDebut(v) {
  const m = /^(\d{2}):(\d{2})/.exec(v || ''), d = _slChrLire(); if (!m || !d) return;
  const x = new Date(); x.setHours(+m[1], +m[2], 0, 0);
  if (x > Date.now()) x.setDate(x.getDate() - 1); // séance à cheval sur minuit
  if (Date.now() - x > 5 * 3600000) { showToast('Cette heure est trop loin (5 h maximum).', '#f0a500'); return; }
  if (d.fin && +x > d.fin) { showToast('Tu as déjà validé une série avant cette heure.', '#f0a500'); return; }
  d.debut = +x; _slChrProg() ? _pcDureeEcrire(d) : _slSave(d); _slChrOuvert = false; _slChrMaj();
}
function _slRenderSeance() {
  const d = _slDraft() || { nom: '', exos: [] };
  const garde = _slGarde(d);
  _hxAssure('seance-libre');
  if (!_salPret()) _salAssure().then(() => { if (_salPret() && S.page === 'seance-libre' && _slSub === 'seance' && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) setPage('seance-libre'); });
  let nbOk = 0, tonnage = 0;
  const exos = d.exos.map((ex, i) => {
    const sets = ex.series.map((s, j) => {
      if (s.ok) { nbOk++; tonnage += nvKgSouleves(ex.nom, s.charge) * (parseFloat(s.reps) || 0); }
      return `<div class="set-row${s.ok ? ' valide' : ''}">
        <span class="set-num">S${j + 1}</span>
        <input class="set-input${!s.ok && s.pre && s.pre.reps ? ' pre' : ''}" type="text" inputmode="decimal" placeholder="Rep" value="${esc(s.reps == null ? '' : String(s.reps))}" onchange="slChamp(${i},${j},'reps',this.value,this)">
        <input class="set-input${!s.ok && s.pre && s.pre.charge ? ' pre' : ''}" type="text" inputmode="decimal" placeholder="Kg" value="${esc(s.charge == null ? '' : String(s.charge))}" onchange="slChamp(${i},${j},'charge',this.value,this)">
        <input class="set-input" type="text" inputmode="decimal" placeholder="RIR" value="${esc(s.rir == null ? '' : String(s.rir))}" onchange="slChamp(${i},${j},'rir',this.value,this)">
        <button class="set-ok" onclick="slValiderSerie(${i},${j})" aria-label="Valider la série">✓</button>
      </div>`;
    }).join('');
    return `<div class="card sl-exo" style="padding:10px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;gap:8px;"><div class="sp-nom" style="flex:1;font-size:14px;font-weight:600;">${i + 1}. ${esc(ex.nom)}${typeof _pcMuscleHtml === 'function' ? _pcMuscleHtml(ex.exId, ex.nom) : ''}</div>
        ${[[-1, '▲', 'Monter', i === 0], [1, '▼', 'Descendre', i === d.exos.length - 1]].map(([sens, ic, lib, off]) => `<button class="sp-ed" onclick="slDeplacerExo(${i},${sens})" aria-label="${lib} l'exercice" ${off ? 'disabled' : ''} style="background:#0f1117;border:1px solid var(--border);border-radius:8px;width:36px;height:32px;color:var(--text);font-size:12px;cursor:pointer;opacity:${off ? '.25' : '1'};">${ic}</button>`).join('')}
        <button class="sp-ed" onclick="slSupprimerExo(${i})" style="background:none;border:none;color:#8892a4;font-size:16px;cursor:pointer;">${_emo('🗑','corbeille')}</button></div>
      ${_slEqNom(ex)}${_uniLiens(ex, i, d)}${_hxHtml(ex.nom, _salOpts({ avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null }, ex, d.salle))}
      ${_slTmpHtml(ex, i)}<div style="margin-top:6px;">${_coteLigne(ex.nom, true)}${sets}</div>
      <textarea class="sp-txt" rows="1" placeholder="Commentaire…" onchange="slComExo(${i},this.value)" style="width:100%;margin-top:4px;font-size:16px;padding:8px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);box-sizing:border-box;">${esc(ex.com || '')}</textarea>
      ${_slEqBoutons(ex, i)}
      <div style="display:flex;gap:8px;margin-top:4px;">
        <button class="btn-secondary" style="flex:1;" onclick="slAjouterSerie(${i})">+ Série</button>
        ${ex.series.length > 1 ? `<button class="btn-secondary" style="flex:0 0 44px;" onclick="slRetirerSerie(${i})">−</button>` : ''}
      </div></div>`;
  }).join('');
  return `<div id="app"><div class="page${typeof _pcAnimExos === 'function' && _pcAnimExos() ? ' sp' : ''}">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="slRetour()" style="width:auto;padding:8px 12px;">←</button>
      <div class="sp-h1" style="flex:1;font-size:17px;font-weight:700;">${_slEditId ? 'Modifier · ' + esc((d.date || '').split('-').reverse().join('/')) : 'Ma séance' + (d.date && d.date !== _slIso() ? ' du ' + _slJJMM(d.date) : '')}</div>
      <button class="btn-secondary" onclick="slGarder()" aria-pressed="${garde}" style="width:auto;padding:8px 12px;font-size:13px;flex-shrink:0;${garde ? 'color:#1D9E75;' : ''}">${garde ? _emo('★ ', 'coche') + 'Enregistrée' : _emo('☆ ') + 'Enregistrer la séance'}</button>
    </div>
    ${_slChrHtml()}${_salBandeau(d)}
    <div class="card" style="padding:10px;margin-bottom:8px;">
      ${garde ? `<input class="sp-txt" type="text" placeholder="Nom de la séance (ex : Push, Bras…)" value="${esc(_slNomFinal(d))}" onchange="slNom(this.value)" style="width:100%;margin-bottom:6px;box-sizing:border-box;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);">` : ''}
      <div class="sp-total" style="font-size:12px;color:var(--muted);">${nbOk} série${nbOk > 1 ? 's' : ''} validée${nbOk > 1 ? 's' : ''} · ${Math.round(tonnage)} kg soulevés</div>
      <div style="font-size:12px;color:var(--muted);margin-top:4px;">${garde ? 'Tu la retrouveras dans « Mes séances enregistrées » pour la refaire.' : 'Sans l\'enregistrer, elle reste dans l\'historique. Tu pourras l\'enregistrer plus tard.'}</div>
    </div>
    ${exos}
    <textarea class="sp-txt" rows="2" placeholder="Commentaire sur la séance (ressenti, énergie…)" onchange="slComSeance(this.value)" style="width:100%;margin-bottom:8px;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);box-sizing:border-box;">${esc(d.com || '')}</textarea>
    <button class="btn-secondary" style="width:100%;margin-bottom:8px;" onclick="slAjouterExo()">+ Ajouter un exercice</button>
    ${_slEditId
      ? `<button class="btn-primary" id="slFinBtn" onclick="slEnregistrerModif()">${_emo('💾 ')}Enregistrer les modifications</button>
    <button onclick="slAbandonner()" style="width:100%;margin-top:8px;background:none;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Annuler les modifications</button>`
      : `<button class="btn-primary" id="slFinBtn" style="width:100%;" onclick="slTerminer()" ${nbOk ? '' : 'disabled'}>${_emo('✅ ')}Terminer la séance</button>
    <button onclick="slAbandonner()" style="width:100%;margin-top:8px;background:none;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Abandonner cette séance</button>`}
  </div>${renderNavBar('training')}</div>`;
}

// ── Tempo de l'exercice, « 3-0-1-0 » comme dans la console : descente, pause étiré, montée, pause contracté (comptes de test) ──
const _slTmpNoms = ['Descente', 'Étiré', 'Montée', 'Contracté'];
const _slTmpAide = ['Descente, en secondes', 'Pause en position étirée, en secondes', 'Montée, en secondes', 'Pause en position contractée, en secondes'];
function _slTmpHtml(ex, i) {
  if (!_salAutorise()) return '';
  if (!ex.tempo && !ex.tpo) return `<button class="sp-tpo-b" onclick="slTempoOuvrir(${i})">+ Tempo</button>`;
  const v = (ex.tempo || '').split('-');
  return `<div class="sp-tpo" data-tpo="${i}"><span class="sp-tpo-t">Tempo</span>${_slTmpNoms.map((n, k) => `<label><input type="text" inputmode="numeric" maxlength="1" placeholder="0" autocomplete="off" aria-label="${_slTmpAide[k]}" value="${esc(v[k] || '')}" onfocus="this.select();this.closest('.sp-tpo').classList.toggle('x',${k === 2})" onblur="slTempoFin(this)" oninput="slTempo(${i},${k},this)"><small>${n}</small></label>`).join('')}<button class="sp-tpo-x" onmousedown="event.preventDefault()" onclick="slTempoX(${i},this)">X · explosif</button></div>`;
}
function slTempoOuvrir(i) {
  const d = _slDraft(); if (!d || !d.exos[i]) return;
  d.exos[i].tpo = true; _slSave(d); setPage('seance-libre');
  document.querySelector(`[data-tpo="${i}"] input`)?.focus();
}
// Enregistré à chaque chiffre, puis case suivante. Que des zéros ou des cases vides = pas de tempo.
function slTempo(i, k, el) {
  el.value = el.value.toUpperCase().replace(k === 2 ? /[^\dX]/g : /\D/g, '').slice(-1); // X = explosif, montée seulement
  const d = _slDraft(); if (!d || !d.exos[i]) return;
  const cases = [...el.closest('.sp-tpo').querySelectorAll('input')], v = cases.map(c => c.value || '0');
  d.exos[i].tempo = v.some(x => x !== '0') ? v.join('-') : ''; d.exos[i].tpo = true; _slSave(d);
  if (el.value) { if (cases[k + 1]) cases[k + 1].focus(); else el.blur(); }
}
// Bouton « X · explosif », visible quand on est sur Montée (le clavier à chiffres n'a pas de lettres)
function slTempoX(i, b) { const el = b.closest('.sp-tpo').querySelectorAll('input')[2]; el.value = 'X'; slTempo(i, 2, el); }
// On quitte les cases : le bouton X s'efface, après un délai pour ne pas rater un appui dessus
function slTempoFin(el) { const z = el.closest('.sp-tpo'); setTimeout(() => { if (!z.contains(document.activeElement)) z.classList.remove('x'); }, 300); }
// Dernier tempo noté pour cet exercice
function _slTmpDernier(nom) {
  if (!_salAutorise()) return '';
  const n = _slNorm(nom);
  for (const s of _slHisto || []) { const x = (s.client_seances_libres_series || []).find(y => y.tempo && _slNorm(y.exercice_nom) === n); if (x) return x.tempo; }
  return '';
}
// Séries à enregistrer : + tempo sur la 1re série de l'exercice, seulement si la séance en a un (mêmes colonnes sur toutes les lignes)
function _slTmpRows(rows, d) {
  if (!d.exos.some(ex => ex.tempo)) return;
  const vus = new Set(); rows.forEach(r => { r.tempo = vus.has(r.ordre_exo) ? null : d.exos[r.ordre_exo].tempo || null; vus.add(r.ordre_exo); });
}

function slComExo(i, v) { const d = _slDraft(); if (d) { d.exos[i].com = v.trim(); _slSave(d); } }
function slComSeance(v) { const d = _slDraft(); if (d) { d.com = v.trim(); _slSave(d); } }
function slNom(v) { const d = _slDraft(); if (d) { d.nom = v.trim(); _slSave(d); } }
function slChamp(i, j, f, v, el) {
  const d = _slDraft(); if (!d) return;
  const n = parseFloat(String(v).replace(',', '.'));
  const s = d.exos[i].series[j];
  if (!nvPossible(f, v, d.exos[i].nom)) { if (el) el.value = s[f] == null ? '' : s[f]; showToast(nvRefus(f, d.exos[i].nom), '#f0a500'); return; }
  s[f] = isNaN(n) ? null : n; _slSave(d);
  // Valeur tapée : elle passe en blanc (sans re-render, pour garder le focus)
  if (s.pre && s.pre[f]) { delete s.pre[f]; _slSave(d); if (el) el.classList.remove('pre'); }
}
function slAjouterSerie(i) {
  const d = _slDraft(), ex = d.exos[i], l = ex.series[ex.series.length - 1] || {};
  ex.series.push({ charge: l.charge == null ? null : l.charge, reps: l.reps == null ? null : l.reps, rir: null, ok: false, pre: { reps: true, charge: true } }); _slSave(d); setPage('seance-libre');
}
function slRetirerSerie(i) { const d = _slDraft(); d.exos[i].series.pop(); _slSave(d); setPage('seance-libre'); }
function slDeplacerExo(i, sens) {
  const d = _slDraft(), j = i + sens; if (!d || j < 0 || j >= d.exos.length) return;
  const haut = k => document.querySelectorAll('.sl-exo')[k]?.getBoundingClientRect().top;
  const avant = haut(i);
  [d.exos[i], d.exos[j]] = [d.exos[j], d.exos[i]]; _slSave(d); setPage('seance-libre');
  // L'écran suit l'exercice déplacé (sinon il sort par le haut et semble avoir disparu)
  const apres = haut(j); if (avant != null && apres != null) window.scrollBy(0, apres - avant);
}
function slSupprimerExo(i) { if (!confirm('Retirer cet exercice ?')) return; const d = _slDraft(); d.exos.splice(i, 1); _slSave(d); setPage('seance-libre'); }
function slValiderSerie(i, j) {
  const d = _slDraft(), s = d.exos[i].series[j];
  if (!s.ok && (!(parseFloat(s.charge) >= 0) || !(s.reps > 0))) { showToast(nvLeste(d.exos[i].nom) ? 'Renseigne les reps et le lest (0 si tu n\'en as pas).' : 'Renseigne les reps et les kg avant de valider (0 au poids du corps).', '#f0a500'); return; }
  if (s.ok && !_slEditId) rpArreter('l' + s.t);
  s.ok = !s.ok; if (s.ok) d.fin = s.t = Date.now(); // heure de la dernière série validée = vraie fin si « Terminer » est oublié
  _slSave(d); if (s.ok && !_slEditId) rpDemarrer('l' + s.t);
  setPage('seance-libre');
  if (s.ok && !_slEditId) {
    if (typeof _pcAnimExos === 'function' && _pcAnimExos()) nvAnimCoche(document.querySelector(`[onclick="slValiderSerie(${i},${j})"]`), d.exos[i].series.every(x => x.ok));
    _slNiveaux(d, i, j);
  }
}
// XP par muscle : compare les niveaux avec / sans cette série (séries déjà validées de la séance incluses)
async function _slNiveaux(d, i, j) {
  if (typeof _pcNvCharger !== 'function') return;
  const nv = await _pcNvCharger(); if (!nv) return;
  const sets = (sans) => { const r = []; d.exos.forEach((ex, a) => ex.series.forEach((x, b) => { if (x.ok && !(sans && a === i && b === j)) r.push({ exercice_id: ex.exId, exercice_nom: ex.nom, charge: x.charge, reps: x.reps, rir: x.rir, date: d.date, salle_id: d.salle == null ? null : d.salle, machine_id: ex.machine == null ? null : ex.machine, unilateral: !!ex.uni }); })); return r; };
  nv.libresLive = sets(true); const avant = nvCalculer(nv, null, nv.poids, nv.sexe);
  nv.libresLive = sets(false); const apres = nvCalculer(nv, null, nv.poids, nv.sexe);
  nv.libresLive = []; const ex = d.exos[i]; _pcNvAnnoncer(avant, apres, { nom: ex.nom, exId: ex.exId, faites: ex.series.filter(x => x.ok).length, nb: ex.series.length, sets: [ex.series[j]] });
}
async function slAjouterExo(eqCible) {
  _slEqCible = eqCible == null ? null : eqCible;
  if (typeof _pcChargerExercicesLib === 'function') await _pcChargerExercicesLib();
  if (_salAutorise()) await _hxCharger(); // pour proposer la dernière machine utilisée
  const ov = document.createElement('div');
  ov.id = 'slPicker'; ov.className = typeof _spFen === 'function' ? _spFen() : '';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9000;display:flex;align-items:flex-end;';
  ov.innerHTML = `<div style="background:#151a28;border-radius:20px 20px 0 0;width:100%;height:60vh;max-height:80vh;display:flex;flex-direction:column;margin:0 auto;max-width:520px;">
    <div style="padding:16px 20px 8px;font-size:16px;font-weight:700;color:#fff;">${_slEqCible == null ? '+ Ajouter un exercice' : _emo('🔁 ') + 'Exercice équivalent'}</div>
    ${_slEqCible == null ? '' : '<div style="padding:0 20px 10px;font-size:12px;color:#8892a4;">Même nombre de séries, seul l\'exercice change. Ceux du même muscle sont en premier.</div>'}
    <div style="padding:0 20px 10px;"><input id="slSearch" type="text" placeholder="Chercher un exercice…" oninput="_slFiltrer()" style="width:100%;font-size:16px;padding:11px 12px;border-radius:10px;border:1px solid #2d3142;background:#0f1117;color:#fff;"></div>
    <div id="slList" style="flex:1;overflow-y:auto;padding:0 20px 12px;"></div>
    <div style="padding:12px 20px calc(12px + env(safe-area-inset-bottom));"><button onclick="document.getElementById('slPicker').remove()" style="width:100%;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#fff;font-size:14px;cursor:pointer;">Annuler</button></div></div>`;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov); _slFiltrer();
  setTimeout(() => document.getElementById('slSearch')?.focus(), 100);
}
function _slFiltrer() {
  const q = (document.getElementById('slSearch')?.value || '').trim().toLowerCase(), list = document.getElementById('slList');
  if (!list) return;
  let items = q ? (_pcExercicesLib || []).filter(e => rechercheCorrespond(e.nom, q)) : (_pcExercicesLib || []);
  const cible = _slEqCible == null ? null : ((_slDraft() || {}).exos || [])[_slEqCible];
  if (cible) { // le prévu (et celui en cours) ne se proposent pas, le même muscle passe devant
    const base = cible.prevu || cible, pris = [_slNorm(base.nom), _slNorm(cible.nom)];
    const g = ((_pcExercicesLib || []).find(e => e.id === base.exId || _slNorm(e.nom) === pris[0]) || {}).groupe_musculaire;
    items = items.filter(e => !pris.includes(_slNorm(e.nom))).sort((a, b) => (b.groupe_musculaire === g) - (a.groupe_musculaire === g));
  }
  items = items.slice(0, 40);
  list.innerHTML = items.map(e => `<div class="sp-li" onclick="slChoisirExo(${e.id})" style="padding:11px 12px;border-bottom:1px solid #1e2235;cursor:pointer;font-size:14px;color:#e8eaf0;">${esc(e.nom)}${e.groupe_musculaire ? `<span style="font-size:11px;color:#8892a4;margin-left:6px;">${esc(e.groupe_musculaire)}</span>` : ''}</div>`).join('')
    + (q && !(_pcExercicesLib || []).some(e => normRecherche(e.nom) === normRecherche(q)) ? `<div class="sp-li sp-lib" onclick="slChoisirExo(null)" style="padding:12px;font-size:13px;color:#378ADD;cursor:pointer;">+ Utiliser « ${esc(q)} »</div>` : '');
}
function slChoisirExo(id) {
  const lib = id ? (_pcExercicesLib || []).find(e => e.id === id) : null;
  const nom = lib ? lib.nom : (document.getElementById('slSearch')?.value || '').trim();
  if (!nom) return;
  document.getElementById('slPicker')?.remove();
  if (_slEqCible != null) return _slEqPoser(_slEqCible, nom, lib ? lib.id : null);
  const d = _slDraft();
  d.exos.push(_slNouvelExo(d, nom, lib ? lib.id : null));
  _slSave(d); setPage('seance-libre');
}
// Pré-rempli avec la dernière fois (toutes sources) : on sait tout de suite où se situer — rien n'est validé tant qu'on ne coche pas ✓
function _slNouvelExo(d, nom, exId) {
  const ex = { nom, exId }, tempo = _slTmpDernier(nom); if (tempo) ex.tempo = tempo;
  _macPoser(ex, _macDerniere(d, ex)); // plusieurs machines pour cet exercice : la dernière utilisée dans cette salle
  const dern = _hxDerniere(nom, Object.assign(_salOpts({ avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null }, ex, d.salle), { uni: null }));
  _uniPoser(ex, dern && dern.uni); // comme la dernière fois : en unilatéral ou non
  const last = _hxDerniere(nom, _salOpts({ avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null }, ex, d.salle));
  ex.series = last ? last.sets.map(x => ({ charge: x.charge, reps: x.reps, rir: null, ok: false, pre: { reps: true, charge: true } })) : [{ charge: null, reps: null, rir: null, ok: false }];
  return ex;
}

// ── Exercice équivalent, comme dans « Mon programme » (yohanp et perrineayot). Séries comptées sous le nom de l'exercice fait ;
// l'exercice prévu reste dans le plan de la séance avec son équivalent (`eq`), et revient à la prochaine « Refaire ».
let _slEqCible = null;
const _slEqActif = () => !_slEditId && typeof _pcAnimExos === 'function' && _pcAnimExos();
function _slEqBloque(ex) {
  if (!ex.series.some(x => x.ok)) return false;
  showToast('Tu as déjà validé des séries sur « ' + ex.nom + ' ». Dévalide-les, ou ajoute l\'autre avec « + Ajouter un exercice ».', '#f0a500'); return true;
}
function slEqChoisir(i) { const ex = (_slDraft() || { exos: [] }).exos[i]; if (ex && !_slEqBloque(ex)) slAjouterExo(i); }
function slEqFaire(i) { const ex = (_slDraft() || { exos: [] }).exos[i]; if (ex && ex.eq) _slEqPoser(i, ex.eq.nom, ex.eq.exId); }
function _slEqPoser(i, nom, exId) {
  const d = _slDraft(), ex = d && d.exos[i]; if (!ex || _slEqBloque(ex)) return;
  const base = ex.prevu || ex, neuf = _slNouvelExo(d, nom, exId);
  const dern = neuf.series;
  neuf.series = base.series.map((b, j) => { // nombre de séries du prévu ; reps et kg de l'équivalent, sinon les reps prévues
    const h = dern[j] || dern[dern.length - 1], reps = h.reps != null ? h.reps : b.reps;
    return { charge: h.charge, reps, rir: null, ok: false, pre: { reps: true, charge: true } };
  });
  if (base.tempo) neuf.tempo = base.tempo;
  neuf.prevu = Object.assign({}, base); delete neuf.prevu.eq;
  _salPreremplir(d, neuf, false);
  d.exos[i] = neuf; _slSave(d); setPage('seance-libre');
}
function slEqRevenir(i) {
  const d = _slDraft(), ex = d && d.exos[i]; if (!ex || !ex.prevu || _slEqBloque(ex)) return;
  d.exos[i] = Object.assign({}, ex.prevu, { eq: { nom: ex.nom, exId: ex.exId } });
  _slSave(d); setPage('seance-libre');
}
function _slEqNom(ex) {
  return _slEqActif() && ex.prevu ? `<div class="sp-eq" style="font-size:11px;color:#a78bfa;font-weight:600;margin-top:4px;">≡ Équivalent de ${esc(ex.prevu.nom)}</div>` : '';
}
function _slEqBoutons(ex, i) {
  if (!_slEqActif()) return '';
  const b = (classe, coul, action, texte) => `<button class="sp-plat ${classe}" onclick="${action}" style="margin-top:8px;width:100%;background:transparent;border:1px dashed ${coul}66;border-radius:8px;padding:8px;color:${coul};font-size:12px;font-weight:600;cursor:pointer;">${texte}</button>`;
  const autre = b('sp-bleu', '#378ADD', `slEqChoisir(${i})`, 'Autre équivalent');
  if (ex.prevu) return b('sp-bleu', '#378ADD', `slEqRevenir(${i})`, '↩ Revenir à ' + esc(ex.prevu.nom)) + autre;
  if (ex.eq) return b('sp-bleu', '#378ADD', `slEqFaire(${i})`, _emo('🔁 ', 'echange') + 'Faire l\'équivalent : ' + esc(ex.eq.nom)) + autre;
  return b('sp-bleu', '#378ADD', `slEqChoisir(${i})`, _emo('🔁 ', 'echange') + 'Exercice indisponible ? Créer un équivalent');
}

function slAbandonner() {
  if (_slEditId) { if (!confirm('Annuler les modifications ?')) return; _slSave(null); _slEditId = null; slOuvrirHisto(); return; }
  const nb = _slNbOk(_slDraft());
  if (!confirm(nb ? 'Abandonner et effacer cette séance ? Tu perds ' + (nb > 1 ? 'tes ' : 'ta ') + _slPl(nb) + '. Pour ' + (nb > 1 ? 'les' : 'la') + ' garder, choisis « Terminer la séance ».' : 'Abandonner cette séance ? Rien ne sera enregistré.')) return;
  rpArreter(); _slSave(null); slRetour();
}

// ── Modifier une séance passée : on la recharge dans l'éditeur (séries déjà validées), on ajoute/retire des exos ou séries ──
function slModifier(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  const parExo = {};
  (src.client_seances_libres_series || []).slice().sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => {
    const e = (parExo[x.ordre_exo] = parExo[x.ordre_exo] || Object.assign({ nom: x.exercice_nom, exId: x.exercice_id, com: '', series: [] }, _slAPlan(src) ? { pi: x.ordre_exo } : {}));
    _macPoser(e, x.machine_id); _uniPoser(e, x.unilateral);
    if (x.commentaire && !e.com) e.com = x.commentaire;
    if (x.tempo && !e.tempo) e.tempo = x.tempo;
    e.series.push({ charge: x.charge, reps: x.reps, rir: x.rir, ok: true });
  });
  _slEditId = id;
  _slSave(Object.assign({ editId: id, nom: src.nom, date: src.date, debut: Date.now(), com: src.commentaire || '', exos: Object.values(parExo) }, _salAutorise() ? { salle: _salDe(src.salle_id) } : {}));
  _slSub = 'seance'; setPage('seance-libre');
}
async function slEnregistrerModif() {
  const d = _slDraft(); if (!d || !_slEditId) return;
  const sid = _slEditId;
  const btn = document.getElementById('slFinBtn'); if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const rows = [];
    d.exos.forEach((ex, i) => {
      let n = 0;
      ex.series.forEach(s => {
        if (!(s.ok || s.reps > 0)) return; // série vide ignorée
        n++;
        rows.push({ seance_id: sid, exercice_id: ex.exId || null, exercice_nom: ex.nom, ordre_exo: i, numero_serie: n, charge: s.charge == null ? null : s.charge, reps: s.reps == null ? null : s.reps, rir: s.rir == null ? null : s.rir, valide: true, commentaire: (n === 1 && ex.com) ? ex.com : null });
      });
    });
    if (!rows.length) throw new Error('aucune série renseignée');
    _macRows(rows, d); _uniRows(rows, d); _slTmpRows(rows, d);
    const src = (_slHisto || []).find(x => String(x.id) === String(sid)), mod = src && _slAPlan(src) ? _slPlanModifie(src, d.exos) : null;
    if (mod) rows.forEach(x => { x.ordre_exo = mod.ordre[x.ordre_exo]; });
    const nom = _slNomFinal(d);
    const r1 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres?id=eq.${sid}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(Object.assign({ nom, commentaire: d.com || null }, mod ? { plan: mod.plan } : {}, _salAutorise() && d.salle != null ? { salle_id: d.salle } : {})) });
    if (!r1.ok) throw new Error('séance non mise à jour');
    // Nouvelles séries d'abord, puis suppression des anciennes : jamais de séance vide si le réseau coupe au milieu
    const r0 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series?seance_id=eq.${sid}&select=id`, { headers: supaHeaders() });
    const anciens = r0.ok ? (await r0.json()).map(x => x.id) : [];
    const r2 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(rows) });
    if (!r2.ok) throw new Error('séries non enregistrées — ' + (await r2.text()).slice(0, 160));
    if (anciens.length) await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series?id=in.(${anciens.join(',')})`, { method: 'DELETE', headers: supaHeaders() });
    await _hcRemplacerLibre(sid, rows, d.date, nom, d.salle);
    _slSave(null); _slEditId = null;
    if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
    _hxInvalider();
    showToast(_emo('✅ ') + 'Séance modifiée', '#1D9E75');
    await slOuvrirHisto();
  } catch (e) {
    showToast('Erreur : ' + e.message, '#c0392b');
    if (btn) { btn.disabled = false; btn.textContent = _emo('💾 ') + 'Enregistrer les modifications'; }
  }
}

// Durée : jusqu'à maintenant, ou jusqu'à la dernière série validée si « Terminer » arrive bien après. Incohérente (> 5 h) = non notée.
function _slDuree(d) {
  const fin = d.fin && Date.now() - d.fin > 30 * 60000 ? d.fin : Date.now();
  const min = Math.max(1, Math.round((fin - d.debut) / 60000));
  return min <= 300 ? min : null;
}
// Séance comptée une fois par jour, sur le jour où elle a été faite — mêmes règles que pcValiderSeance
async function _slCompterJour(clientId, date) {
  try {
    let id, jours, idx;
    if (date === _slIso()) { ({ id, jours } = await _supaBilanNonEnvoye(clientId)); idx = _jourIdxAujourdhui(); }
    else {
      const { row, jourBilanNom } = await _supaGetOrCreateBilanCourant(clientId), jour = new Date(date + 'T12:00:00');
      if (_bilanWeekBounds(jourBilanNom, jour).debut.getTime() !== _bilanWeekBounds(jourBilanNom, new Date(row.created_at)).debut.getTime())
        return { xp: 0, msg: 'Séance du ' + _slJJMM(date) + ' enregistrée. Sa semaine est passée : non comptée dans le suivi hebdo.' };
      id = row.id; jours = row.jours || []; idx = (jour.getDay() + 6) % 7;
    }
    const j = jours[idx] || {};
    if (j.seance_validee) return { xp: 0, msg: 'Séance enregistrée (la séance du jour était déjà comptée).' };
    jours[idx] = { ...j, training: true, seance_validee: true };
    if (await _supaPatchJoursBilan(id, jours)) return { xp: await _supaIncrementerXpTotal(clientId, XP_SEANCE_VALIDEE), msg: '' };
    return { xp: 0, msg: 'Séance enregistrée, mais bilan déjà envoyé : non comptée dans le suivi hebdo.' };
  } catch (e) { return { xp: 0, msg: 'Séance enregistrée, comptage du jour impossible.' }; }
}
// Séance prévue (tous les exercices, validés ou non) : « Refaire » repart d'elle, pas des seules séries validées.
// Même ordre que ordre_exo : la place d'un exercice dans le plan = son ordre_exo en base.
const _slPlanExo = ex => Object.assign({ nom: ex.nom, exId: ex.exId == null ? null : ex.exId, series: ex.series.map(s => ({ charge: s.charge == null ? null : s.charge, reps: s.reps == null ? null : s.reps })) }, ex.machine != null ? { machine: ex.machine } : {}, ex.uni ? { uni: true } : {}, ex.tempo ? { tempo: ex.tempo } : {}, ex.eq ? { eq: ex.eq } : {});
const _slPlan = exos => exos.map(ex => ex.prevu ? Object.assign(_slPlanExo(ex.prevu), { eq: { nom: ex.nom, exId: ex.exId == null ? null : ex.exId } }) : _slPlanExo(ex));
const _slAPlan = src => _salAutorise() && Array.isArray(src.plan) && src.plan.length > 0;
// Séance passée modifiée : les exercices prévus mais jamais faits restent dans le plan, à leur place. Renvoie { plan, ordre } (ordre[i] = place de d.exos[i]).
function _slPlanModifie(src, exos) {
  const faits = {}; (src.client_seances_libres_series || []).forEach(x => { faits[x.ordre_exo] = (faits[x.ordre_exo] || 0) + 1; });
  const items = exos.map((ex, i) => {
    let e = _slPlan([ex])[0]; const av = ex.pi != null && src.plan[ex.pi];
    if (av && av.eq && av.eq.nom === e.nom) e = Object.assign({}, av); // fait avec l'équivalent : le plan garde l'exercice prévu
    else if (av && av.eq && av.nom === e.nom) e.eq = av.eq;
    if (av && e.nom === ex.nom && ex.series.length === faits[ex.pi]) e.series = e.series.concat(av.series.slice(e.series.length)); // séries prévues non faites
    return { i, pi: ex.pi, e };
  });
  src.plan.forEach((e, k) => { if (faits[k]) return; const o = items.findIndex(x => x.pi != null && x.pi > k); items.splice(o < 0 ? items.length : o, 0, { pi: k, e }); });
  const ordre = {}; items.forEach((x, n) => { if (x.i != null) ordre[x.i] = n; });
  return { plan: items.map(x => x.e), ordre };
}
// Range le brouillon dans l'historique (séries validées seulement). En cas d'échec : erreur, et le brouillon reste intact.
async function _slFinaliser(d) {
  const clientId = getClient(), url = `${SUPABASE_URL}/rest/v1/client_seances_libres`;
  if (_slGarde(d) && _slSansNom(d.nom) && typeof _pcChargerExercicesLib === 'function') { try { await _pcChargerExercicesLib(); } catch (e) {} }
  const nom = _slNomFinal(d);
  const res = await fetch(url, { method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify(Object.assign({ client_id: clientId, nom, date: d.date, duree_min: _slDuree(d) }, _salAutorise() ? { plan: _slPlan(d.exos) } : {}, d.com ? { commentaire: d.com } : {}, _salAutorise() && d.salle != null ? { salle_id: d.salle } : {})) });
  if (!res.ok) throw new Error('enregistrement impossible, réessaie');
  const sid = (await res.json())[0].id;
  const rows = [];
  d.exos.forEach((ex, i) => ex.series.forEach((s, j) => { if (s.ok) rows.push(Object.assign({ seance_id: sid, exercice_id: ex.exId, exercice_nom: ex.nom, ordre_exo: i, numero_serie: j + 1, charge: s.charge, reps: s.reps, rir: s.rir, valide: true, commentaire: (ex.com && !rows.some(r => r.ordre_exo === i)) ? ex.com : null })); }));
  _macRows(rows, d); _uniRows(rows, d); _slTmpRows(rows, d);
  try {
    const r2 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(rows) });
    if (!r2.ok) throw new Error('séries non enregistrées — ' + (await r2.text()).slice(0, 160));
  } catch (e) {
    try { await fetch(`${url}?id=eq.${sid}`, { method: 'DELETE', headers: supaHeaders() }); } catch (e2) {} // pas de séance vide dans l'historique
    throw e;
  }
  localStorage.removeItem('at_sl_draft_' + (S.client || '')); // tout est en base : le brouillon ne doit plus pouvoir être renvoyé
  await _hcRemplacerLibre(sid, rows, d.date, nom, d.salle);
  const compte = await _slCompterJour(clientId, d.date);
  if (typeof rafraichirProgressionEtDeblocages === 'function') rafraichirProgressionEtDeblocages();
  _hxInvalider(); if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
  return compte;
}
// Même avertissement que dans les programmes du coach s'il reste des séries non validées
async function _slConfirmerFin(d) {
  if (typeof _pcSuitValidation !== 'function' || !_pcSuitValidation()) return true;
  if (document.getElementById('pcFinOverlay')) return false;
  const exos = d.exos.map(ex => ({ nom: ex.nom, ok: ex.series.filter(s => s.ok).length, nb: ex.series.length }));
  const manque = exos.filter(e => e.ok < e.nb), total = exos.reduce((n, e) => n + e.nb, 0);
  return !manque.length || _pcFenetreFin({ exos: manque, faites: _slNbOk(d), total, note: 'Les séries non validées ne seront pas enregistrées.' });
}
let _slEnvoi = false; // un seul enregistrement à la fois (double appui)
async function slTerminer() {
  const d = _slEnCours(); if (!d || _slEnvoi || !_slNbOk(d)) return;
  if (!(await _slConfirmerFin(d)) || _slEnvoi) return;
  _slEnvoi = true; rpArreter();
  const btn = document.getElementById('slFinBtn'), txt = btn && btn.textContent; if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    // Récap : niveaux avant / après cette séance (calculé avant l'écriture en base)
    let recap = null, anim = null;
    try {
      const nv = await _pcNvCharger();
      if (nv) {
        const live = []; d.exos.forEach(ex => ex.series.forEach(x => { if (x.ok) live.push({ exercice_id: ex.exId, exercice_nom: ex.nom, charge: x.charge, reps: x.reps, rir: x.rir, date: d.date, salle_id: d.salle == null ? null : d.salle, machine_id: ex.machine == null ? null : ex.machine, unilateral: !!ex.uni }); }));
        nv.libresLive = []; const av = nvCalculer(nv, null, nv.poids, nv.sexe);
        nv.libresLive = live; const ap = nvCalculer(nv, null, nv.poids, nv.sexe); nv.libresLive = [];
        const muscles = Object.keys(ap.zones).filter(z => ap.zones[z].niv > (av.zones[z] ? av.zones[z].niv : 0) + 0.01).map(z => ({ zone: z, de: av.zones[z] ? av.zones[z].niv : 1, vers: ap.zones[z].niv }));
        const records = _nvRecords(av, ap);
        if (muscles.length || records.length) recap = { muscles, records };
        if (typeof _pcAnimExos === 'function' && _pcAnimExos()) {
          const liste = d.exos.map(ex => { const sets = ex.series.filter(x => x.ok); return { nom: ex.nom, exId: ex.exId, faites: sets.length, nb: ex.series.length, sets }; }).filter(x => x.faites);
          anim = { nom: _slSansNom(d.nom) ? '' : d.nom, series: live.length, volume: live.reduce((n, x) => n + nvKgSouleves(x.exercice_nom, x.charge) * (parseFloat(x.reps) || 0), 0), exos: nvExosSeance(nv, av, ap, liste), muscles };
        }
      }
    } catch (e) {}
    const { xp, msg } = await _slFinaliser(d);
    _slHisto = null;
    await slOuvrirHisto(); // le flash est ajouté APRÈS le changement de page (setPage remplace tout le body)
    if (anim) { nvAnimSeance(Object.assign(anim, { xp, note: msg })); return; }
    if (msg) showToast(msg, '#f0a500'); else if (typeof _pcFlashSeanceValidee === 'function') _pcFlashSeanceValidee(xp);
    if (recap && typeof nvAnimRecap === 'function') setTimeout(() => nvAnimRecap(recap), msg ? 300 : 2600);
  } catch (e) {
    showToast('Erreur : ' + e.message + '. Tes séries sont gardées.', '#c0392b');
    if (btn) { btn.disabled = false; btn.textContent = txt; }
  } finally { _slEnvoi = false; }
}

async function slOuvrirHisto() {
  _slSub = 'historique'; _slOuverte = null; _slErreur = false; setPage('seance-libre');
  if (_salAutorise()) await _salCharger();
  const cid = encodeURIComponent(getClient());
  const get = async q => { const r = await fetch(`${SUPABASE_URL}/rest/v1/${q}`, { headers: supaHeaders() }); if (!r.ok) throw new Error('lecture impossible'); return r.json(); };
  try {
    const [libres, anciennes, masq] = await Promise.all([
      get(`client_seances_libres?client_id=eq.${cid}&order=date.desc,id.desc&limit=300&select=*,client_seances_libres_series(*)`),
      get(`client_seances_perso?client_id=eq.${cid}&select=id,nom,client_exercices_perso(nom,ordre,client_logs_perso(date,numero_serie,charge,reps,rir,commentaire))`).catch(() => []),
      _salAutorise() ? _slLireMasquees().catch(() => null) : null
    ]);
    if (masq) _slMasquees = masq;
    _slHisto = libres.concat(_slAnciennes(anciennes)).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  } catch (e) { _slHisto = _slHisto || []; _slErreur = true; }
  if (S.page === 'seance-libre' && _slSub === 'historique') setPage('seance-libre');
}
// Ancien journal perso → même forme que les séances d'aujourd'hui (une entrée par jour noté)
function _slAnciennes(seances) {
  const res = {};
  (seances || []).forEach(s => (s.client_exercices_perso || []).forEach((e, i) => (e.client_logs_perso || []).forEach(l => {
    if (!(l.reps > 0)) return;
    const id = 'p' + s.id + '_' + l.date;
    const x = (res[id] = res[id] || { id, nom: s.nom, date: l.date, ancienne: true, client_seances_libres_series: [] });
    x.client_seances_libres_series.push({ exercice_id: null, exercice_nom: e.nom, ordre_exo: e.ordre == null ? i : e.ordre, numero_serie: l.numero_serie, charge: l.charge, reps: l.reps, rir: l.rir, commentaire: l.commentaire });
  })));
  return Object.values(res);
}
const _slSansNom = nom => !nom || /^Séance du \d{2}\/\d{2}\/\d{4}$/.test(nom);
// Séances à refaire : la dernière version de chaque nom
function _slARefaire() {
  const parNom = {};
  (_slHisto || []).forEach(s => {
    if (_slSansNom(s.nom)) return;
    const k = _slNorm(s.nom); if (_slMasquee(k, s)) return; // d'avant une suppression : autre séance, même nom
    if (parNom[k]) parNom[k].fois++; else parNom[k] = { s, fois: 1 };
  });
  return Object.values(parNom);
}
// ── Glisser une séance enregistrée → carré « Supprimer » (comptes de test). Retire la carte, jamais l'historique ni les charges. ──
// client_profils.seances_masquees = { nom normalisé : moment du retrait } : seules les séances d'avant sont retirées,
// une nouvelle séance du même nom a sa propre carte, comptée à partir de zéro.
let _slMasquees = {};
async function _slLireMasquees() {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/client_profils?client_id=eq.${encodeURIComponent(getClient())}&select=seances_masquees`, { headers: supaHeaders() });
  if (!r.ok) throw new Error('lecture impossible');
  return ((await r.json())[0] || {}).seances_masquees || {};
}
function _slMasquee(nom, derniere) {
  const le = _salAutorise() && Object.prototype.hasOwnProperty.call(_slMasquees, nom) ? _slMasquees[nom] : null;
  return !!le && new Date(derniere.created_at || derniere.date) <= new Date(le);
}
// Séance retirée puis réenregistrée depuis l'historique : la carte revient
async function _slDemasquer(nom) {
  const k = _slNorm(nom);
  if (!_salAutorise() || !Object.prototype.hasOwnProperty.call(_slMasquees, k)) return;
  const m = Object.assign({}, await _slLireMasquees()); delete m[k];
  const r = await fetch(`${SUPABASE_URL}/rest/v1/client_profils?client_id=eq.${encodeURIComponent(getClient())}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ seances_masquees: m }) });
  if (!r.ok) throw new Error('séance non réenregistrée');
  _slMasquees = m;
}
async function slRemettreEnregistree(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  try { await _slDemasquer(src.nom); showToast(_emo('★ ') + 'Séance enregistrée', '#1D9E75'); }
  catch (e) { showToast('Enregistrement impossible, vérifie ta connexion.', '#c0392b'); return; }
  if (S.page === 'seance-libre' && _slSub === 'historique') setPage('seance-libre');
}
async function slRetirerEnregistree(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  if (!confirm('Supprimer « ' + src.nom + ' » de tes séances enregistrées ? Tes séances passées et tes charges restent dans l\'historique.')) { _slGlisserFermer(); return; }
  try {
    // Jamais avant l'enregistrement de la dernière séance, même si l'horloge du téléphone retarde
    const le = new Date(Math.max(Date.now(), +new Date(src.created_at || src.date))).toISOString();
    const m = Object.assign({}, await _slLireMasquees(), { [_slNorm(src.nom)]: le });
    const r = await fetch(`${SUPABASE_URL}/rest/v1/client_profils?client_id=eq.${encodeURIComponent(getClient())}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ seances_masquees: m }) });
    if (!r.ok) throw new Error();
    _slMasquees = m;
  } catch (e) { showToast('Suppression impossible, vérifie ta connexion.', '#c0392b'); return; }
  if (S.page === 'seance-libre' && _slSub === 'historique') setPage('seance-libre');
}
let _slGl = null, _slGlFin = 0;
const _slGlisserPos = (w, x, anim) => {
  const c = w.querySelector('.card'); c.style.transition = anim ? 'transform .2s ease' : 'none'; c.style.transform = x ? `translateX(${x}px)` : '';
  w.dataset.x = x; w.classList.toggle('sl-gauche', x < 0); w.classList.toggle('sl-droite', x > 0);
};
function _slGlisserFermer(sauf) { document.querySelectorAll('.sl-gl').forEach(w => { if (w !== sauf && +w.dataset.x) _slGlisserPos(w, 0, true); }); }
document.addEventListener('pointerdown', e => {
  const w = e.target.closest && e.target.closest('.sl-gl');
  _slGl = null;
  if (e.target.closest && e.target.closest('.sl-sup')) return;
  _slGlisserFermer(w);
  if (w && e.isPrimary && !e.button) _slGl = { w, id: e.pointerId, x: e.clientX, y: e.clientY, dep: +w.dataset.x || 0, h: w.offsetHeight, actif: false };
});
document.addEventListener('pointermove', e => {
  const g = _slGl; if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.actif) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { _slGl = null; return; } // défilement de la page
    if (Math.abs(dx) < 8) return;
    g.actif = true; g.w.style.setProperty('--slh', g.h + 'px');
    try { g.w.setPointerCapture(g.id); } catch (x) {}
  }
  const max = g.h + 8; // carré + espace
  _slGlisserPos(g.w, Math.max(-max, Math.min(max, g.dep + dx)), false);
});
const _slGlisserFin = e => {
  const g = _slGl; if (!g || e.pointerId !== g.id) return;
  _slGl = null;
  const x = +g.w.dataset.x || 0, max = g.h + 8;
  if (!g.actif) { if (g.dep) { _slGlisserPos(g.w, 0, true); _slGlFin = Date.now(); } return; } // carte ouverte touchée : on la referme
  _slGlFin = Date.now();
  const ouvre = g.dep ? Math.sign(x) === Math.sign(g.dep) && Math.abs(x) > max * .65 : Math.abs(x) > max * .35;
  _slGlisserPos(g.w, ouvre ? Math.sign(x) * max : 0, true);
};
document.addEventListener('pointerup', _slGlisserFin);
document.addEventListener('pointercancel', _slGlisserFin);
// Le doigt qui finit un glissement sur « Refaire » ne doit pas lancer la séance
document.addEventListener('click', e => { if (Date.now() - _slGlFin < 350 && e.target.closest && e.target.closest('.sl-gl') && !e.target.closest('.sl-sup')) { e.stopPropagation(); e.preventDefault(); } }, true);
function slToggleHisto(id) { _slOuverte = _slOuverte === id ? null : id; setPage('seance-libre'); }
function slVoirTout() { _slToutVoir = true; setPage('seance-libre'); }
// Nouvelle séance du jour pré-remplie avec les exercices, séries, reps et kg d'une séance passée (rien n'est validé)
async function slRefaire(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  _slEditId = null;
  if (_slEnvoi) return;
  const cours = _slEnCours(), nb = _slNbOk(cours);
  if (cours && !confirm(nb ? 'Tu as une séance en cours avec ' + _slPl(nb) + '. Elle sera rangée dans ton historique, puis celle-ci commence.' : 'Tu as une séance en cours, sans série validée. La remplacer par celle-ci ?')) return;
  const salle = await _salPourNouvelle(); if (salle === undefined) return;
  _slEditId = null;
  if (nb) {
    _slEnvoi = true;
    try { const { msg } = await _slFinaliser(cours); showToast(msg || _emo('✅ ') + 'Séance précédente rangée dans l\'historique', msg ? '#f0a500' : '#1D9E75'); }
    catch (e) { showToast('Séance en cours non enregistrée (' + e.message + '). Elle est gardée, réessaie.', '#c0392b'); return; }
    finally { _slEnvoi = false; }
  }
  const autreSalle = _salDe(src.salle_id) !== _salDe(salle);
  if (salle != null && _salActif()) await _hxCharger();
  _slEditId = null;
  const parExo = {};
  if (_slAPlan(src)) src.plan.forEach((p, i) => { const e = parExo[i] = { nom: p.nom, exId: p.exId, series: p.series.map(x => ({ charge: x.charge, reps: x.reps, rir: null, ok: false, pre: { reps: true, charge: true } })) }; if (p.tempo) e.tempo = p.tempo; if (p.eq) e.eq = p.eq; _macPoser(e, p.machine); _uniPoser(e, p.uni); });
  else (src.client_seances_libres_series || []).slice().sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => {
    const e = (parExo[x.ordre_exo] = parExo[x.ordre_exo] || { nom: x.exercice_nom, exId: x.exercice_id, series: [] });
    _macPoser(e, x.machine_id); _uniPoser(e, x.unilateral); if (x.tempo && !e.tempo) e.tempo = x.tempo;
    e.series.push({ charge: x.charge, reps: x.reps, rir: null, ok: false, pre: { reps: true, charge: true } }); // grisé tant que non validé, RIR à noter le jour même
  });
  const d = Object.assign({ nom: _slSansNom(src.nom) ? '' : src.nom, date: _slIso(), debut: Date.now(), exos: Object.values(parExo) }, salle != null ? { salle } : {});
  if (autreSalle) d.exos.forEach(ex => _macPoser(ex, _macDerniere(d, ex))); // autre salle : la dernière machine utilisée là-bas
  d.exos.forEach(ex => _salPreremplir(d, ex, true)); // machines : charges de cette salle (ou case vide), libres : celles de la séance refaite
  _slSave(d);
  _slSub = 'seance'; setPage('seance-libre'); window.scrollTo(0, 0);
}
async function slSupprimerHisto(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id));
  const seule = src && !_slSansNom(src.nom) && _slHisto.filter(x => _slNorm(x.nom) === _slNorm(src.nom)).length === 1;
  if (!confirm(seule ? 'Supprimer cette séance ? C\'est la seule « ' + src.nom + ' » : tu ne pourras plus la refaire.' : 'Supprimer cette séance de l\'historique ?')) return;
  await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres?id=eq.${id}`, { method: 'DELETE', headers: supaHeaders() });
  slOuvrirHisto();
}
function _slRenderHisto() {
  _slChrOuvert = false;
  const cours = _slEnCours(), nbCours = _slNbOk(cours), histo = _slHisto || [];
  const titre = x => `<div class="sp-h2" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:18px 0 8px;">${x}</div>`;
  const refaire = _slARefaire().map(({ s, fois }) => {
    const nb = _slAPlan(s) ? s.plan.length : new Set((s.client_seances_libres_series || []).map(x => x.ordre_exo)).size;
    const carte = `<div class="card" style="padding:10px;margin-bottom:8px;display:flex;align-items:center;gap:10px;">
      <div style="flex:1;min-width:0;"><div class="sp-n" style="font-size:14px;font-weight:600;">${esc(s.nom)}</div>
      <div class="sp-d" style="font-size:12px;color:var(--muted);margin-top:2px;">${nb} exercice${nb > 1 ? 's' : ''} · faite ${fois} fois · dernière ${s.date.split('-').reverse().join('/')}</div></div>
      <button class="btn-secondary" onclick="slRefaire('${s.id}')" style="width:auto;padding:8px 12px;flex-shrink:0;">${_emo('🔁 ')}Refaire</button></div>`;
    const sup = c => `<button class="sl-sup ${c}" onclick="slRetirerEnregistree('${s.id}')"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>Supprimer</button>`;
    return _salAutorise() ? `<div class="sl-gl">${sup('sl-sg')}${sup('sl-sd')}${carte}</div>` : carte;
  }).join('');
  const nomsPris = new Set(_slARefaire().map(g => _slNorm(g.s.nom)));
  const liste = (_slToutVoir ? histo : histo.slice(0, 15)).map(s => {
    const ser = s.client_seances_libres_series || [];
    const ton = ser.reduce((a, x) => a + nvKgSouleves(x.exercice_nom, x.charge) * (x.reps || 0), 0);
    const nbExo = new Set(ser.map(x => x.ordre_exo)).size;
    let detail = '';
    if (_slOuverte === String(s.id)) {
      const parExo = {};
      ser.sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => (parExo[x.ordre_exo] = parExo[x.ordre_exo] || { nom: x.exercice_nom, mac: x.machine_id, uni: x.unilateral, l: [] }).l.push(x));
      detail = Object.values(parExo).map(e => `<div style="margin-top:8px;"><div class="sp-e" style="font-size:13px;font-weight:600;">${esc(e.nom)}${_macTag(e.mac)}${_uniTag(e.uni)}</div><div class="sp-d" style="font-size:12px;color:var(--muted);">${e.l.map(x => `${x.reps || '?'}×${x.charge || '?'} kg`).join(' · ')}${(e.l.find(x => x.tempo) || {}).tempo ? `<br>Tempo ${esc(e.l.find(x => x.tempo).tempo)}` : ''}</div>${(e.l.find(x => x.commentaire) || {}).commentaire ? `<div style="font-size:12px;font-style:italic;margin-top:2px;">${esc(e.l.find(x => x.commentaire).commentaire)}</div>` : ''}</div>`).join('')
        + (s.commentaire ? `<div style="margin-top:10px;font-size:12px;font-style:italic;">${esc(s.commentaire)}</div>` : '')
        + (_slSansNom(s.nom) || !_slMasquee(_slNorm(s.nom), s) || (s.ancienne && nomsPris.has(_slNorm(s.nom))) ? '' : `<button class="btn-secondary" onclick="event.stopPropagation();${nomsPris.has(_slNorm(s.nom)) ? 'slGarderHisto' : 'slRemettreEnregistree'}('${s.id}')" style="margin-top:10px;width:100%;">${_emo('☆ ')}Enregistrer la séance</button>`)
        + (s.ancienne || !_slSansNom(s.nom) ? '' : `<button class="btn-secondary" onclick="event.stopPropagation();slGarderHisto(${s.id})" style="margin-top:10px;width:100%;">${_emo('☆ ')}Enregistrer la séance</button>`)
        + (s.ancienne ? '' : `<button class="btn-secondary" onclick="event.stopPropagation();slModifier(${s.id})" style="margin-top:10px;width:100%;">${_emo('✏️ ','crayon')}Modifier / ajouter des exercices</button>`)
        + `<button class="btn-primary" onclick="event.stopPropagation();slRefaire('${s.id}')" style="margin-top:8px;">${_emo('🔁 ')}Refaire cette séance</button>`
        + (s.ancienne ? '' : `<button onclick="event.stopPropagation();slSupprimerHisto(${s.id})" style="margin-top:10px;background:none;border:none;color:#c0392b;font-size:12px;cursor:pointer;">Supprimer</button>`);
    }
    return `<div class="card" style="padding:10px;margin-bottom:8px;cursor:pointer;" onclick="slToggleHisto('${s.id}')">
      <div style="display:flex;justify-content:space-between;gap:8px;"><div class="sp-n" style="font-size:14px;font-weight:600;">${_slSansNom(s.nom) || _slMasquee(_slNorm(s.nom), s) ? '' : _emo('★ ', 'etoile')}${esc(s.nom)}</div><div class="sp-d" style="font-size:12px;color:var(--muted);">${s.date.split('-').reverse().join('/')}</div></div>
      ${_salActif() && !s.ancienne ? `<div class="sp-d" style="font-size:11.5px;color:var(--muted);margin-top:2px;">${_emo('📍 ','lieu')}${esc(_salNom(_salDe(s.salle_id)))}</div>` : ''}
      <div class="sp-d" style="font-size:12px;color:var(--muted);margin-top:2px;">${nbExo} exercice${nbExo > 1 ? 's' : ''} · ${ser.length} série${ser.length > 1 ? 's' : ''} · ${Math.round(ton)} kg${s.duree_min ? ' · ' + s.duree_min + ' min' : ''}</div>${detail}</div>`;
  }).join('');
  return `<div id="app"><div class="page${typeof _spCl === 'function' ? _spCl() : ''}">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="setPage('programme-client')" style="width:auto;padding:8px 12px;">←</button>
      <div class="sp-h1" style="flex:1;font-size:17px;font-weight:700;">Mes séances perso</div>
      <button class="btn-secondary" onclick="slOuvrirProgression()" aria-label="Progression par exercice" style="width:auto;padding:8px 12px;">${_emo('📈','courbe')}</button></div>
    ${_salAutorise() ? `<button class="sp-lien" onclick="slOuvrirSalles()" style="width:100%;margin-bottom:8px;background:none;border:none;color:#378ADD;font-size:13px;cursor:pointer;text-align:right;">${_emo('🏋️ ')}Mes salles${_salActif() ? ' (' + _salListe().length + ')' : ''}</button>` : ''}
    <button class="btn-primary" onclick="slCreer()" style="width:100%;">${cours ? _emo('▶️ ') + 'Reprendre ma séance en cours' + (_slGarde(cours) ? ' · ' + esc(_slNomFinal(cours)) : '') : '+ Créer une séance'}</button>
    ${cours ? `<div class="sp-d" style="font-size:12px;color:var(--muted);text-align:center;margin-top:6px;">${cours.date === _slIso() ? 'Commencée aujourd\'hui' : 'Commencée le ' + _slJJMM(cours.date)} · ${nbCours ? _slPl(nbCours) + ', rien n\'est perdu' : 'aucune série validée'}</div>` : ''}
    ${nbCours ? `<button class="btn-secondary" id="slFinBtn" onclick="slTerminer()" style="width:100%;margin-top:8px;">${_emo('✅ ')}La terminer et garder ${nbCours > 1 ? 'mes ' + nbCours + ' séries' : 'ma série'}</button>` : ''}
    ${_slErreur ? `<div class="card" style="padding:12px;margin-top:12px;font-size:13px;">Impossible de charger tes séances. Vérifie ta connexion.<button class="btn-secondary" onclick="slOuvrirHisto()" style="margin-top:8px;width:100%;">Réessayer</button></div>` : ''}
    ${_slHisto === null ? '<div class="spinner" style="margin:30px auto;"></div>' : `
      ${refaire ? titre('Mes séances enregistrées') + refaire : ''}
      ${liste ? titre('Historique') + liste : (_slErreur ? '' : '<div style="text-align:center;color:var(--muted);padding:30px;">Aucune séance pour l\'instant.<br>Crée la première et remplis-la au fur et à mesure à la salle.</div>')}
      ${!_slToutVoir && histo.length > 15 ? `<button class="btn-secondary" onclick="slVoirTout()" style="width:100%;">Voir tout l'historique (${histo.length})</button>` : ''}`}
  </div>${renderNavBar('training')}</div>`;
}

// ── Progression par exercice : toutes les séries des séances libres + séances perso, regroupées par exercice ──
const _slNorm = n => (n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const _sl1RM = (c, r) => (c > 0 && r > 0) ? c * (1 + Math.min(r, 15) / 30) : 0;
// ── Historique unifié des charges : séances libres + séances perso + programme coach, regroupé par exercice (nom normalisé) ──
// Sert à afficher « Dernière fois » sous chaque exercice partout, et à la page Progression.
let _hx = null, _hxPromise = null, _hxClient = null;
// Écriture dans historique_charges (upsert par série, file d'attente par clé pour garder l'ordre des frappes)
const _hcQueues = {};
function _hcLigne(source, ref, nom, seanceNom, serie, log, date, salle) {
  return Object.assign(salle != null && _salAutorise() ? { salle_id: +salle } : {}, 'machine_id' in log ? { machine_id: log.machine_id } : {}, 'unilateral' in log && _uniActif() ? { unilateral: log.unilateral } : {}, { client_id: getClient(), date: date || _slIso(), exercice_nom: nom, seance_nom: seanceNom || null, numero_serie: serie,
    charge: log.charge == null || log.charge === '' ? null : +log.charge, reps: log.reps == null || log.reps === '' ? null : +log.reps,
    rir: log.rir == null || log.rir === '' ? null : String(log.rir), source, source_ref: ref, updated_at: new Date().toISOString() });
}
function _hcPost(rows) {
  return fetch(`${SUPABASE_URL}/rest/v1/historique_charges?on_conflict=client_id,source_ref,numero_serie`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal,resolution=merge-duplicates' }), body: JSON.stringify(rows) }).catch(() => {});
}
function _hcEnregistrer(source, ref, nom, seanceNom, serie, log, date, salle) {
  if (!nom) return;
  const ligne = _hcLigne(source, ref, nom, seanceNom, serie, log, date, salle);
  const k = ref + '|' + serie;
  _hcQueues[k] = (_hcQueues[k] || Promise.resolve()).then(() => _hcPost([ligne]));
}
// Remplace toutes les séries d'une séance libre dans l'historique (après Terminer ou Modifier)
async function _hcRemplacerLibre(sid, rows, date, seanceNom, salle) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${encodeURIComponent(getClient())}&source_ref=like.${encodeURIComponent('l' + sid + '|*')}`, { method: 'DELETE', headers: supaHeaders() });
    if (rows.length) await _hcPost(rows.map(r => _hcLigne('libre', 'l' + sid + '|' + r.ordre_exo, r.exercice_nom, seanceNom, r.numero_serie, r, date, salle)));
  } catch (e) {}
}
function _hxInvalider() { _hx = null; _hxPromise = null; }
function _hxCharger() {
  const client = getClient();
  if (_hxClient !== client) { _hx = null; _hxPromise = null; _hxClient = client; }
  if (_hxPromise) return _hxPromise;
  const cid = encodeURIComponent(client);
  const get = async q => { try { const r = await fetch(`${SUPABASE_URL}/rest/v1/${q}`, { headers: supaHeaders() }); return r.ok ? await r.json() : []; } catch (e) { return []; } };
  // Source principale : la table historique_charges (toutes les séries datées, conservées même si la séance est supprimée).
  // Repli sur les tables d'origine tant que sql/2026-12-04_historique_charges.sql n'est pas exécuté.
  _hxPromise = (async () => {
    try {
      // Paginé : Supabase plafonne à 1000 lignes par requête (certains clients en ont plusieurs milliers)
      const tout = [];
      // Comptes « plusieurs salles » : + salle de chaque série (repli sans, si la colonne n'existe pas encore)
      if (_salAutorise()) await _uniSonder();
      let sel = 'date,exercice_nom,seance_nom,numero_serie,charge,reps,rir,source,source_ref' + (_salAutorise() ? ',salle_id,machine_id' : '') + (_uniActif() ? ',unilateral' : '');
      if (_salAutorise()) await _salAssure();
      for (let off = 0; off < 100000; off += 1000) {
        let r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${cid}&reps=gt.0&select=${sel}&order=date.desc,id.desc&limit=1000&offset=${off}`, { headers: supaHeaders() });
        for (const col of [',unilateral', ',machine_id', ',salle_id']) if (!r.ok && off === 0 && sel.endsWith(col)) {
          sel = sel.slice(0, -col.length);
          r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${cid}&reps=gt.0&select=${sel}&order=date.desc,id.desc&limit=1000&offset=${off}`, { headers: supaHeaders() });
        }
        if (!r.ok) { if (off === 0) return null; break; }
        const page = await r.json();
        tout.push(...page);
        if (page.length < 1000) break;
      }
      return { hc: tout };
    } catch (e) {}
    return null;
  })().then(res => res || Promise.all([
    get(`client_seances_libres_series?select=exercice_nom,charge,reps,rir,numero_serie,client_seances_libres!inner(id,client_id,date,nom)&client_seances_libres.client_id=eq.${cid}&limit=10000`),
    get(`client_logs_perso?select=exercice_perso_id,charge,reps,rir,numero_serie,date,client_exercices_perso!inner(nom,client_seances_perso!inner(id,client_id,nom))&client_exercices_perso.client_seances_perso.client_id=eq.${cid}&limit=10000`),
    get(`client_programme_logs?select=charge,reps,rir,numero_serie,semaine,updated_at,client_programme_exercice_id,client_programme_exercices!inner(nom,client_programme_seances!inner(titre,client_programme_blocs!inner(client_programmes!client_programme_blocs_client_programme_id_fkey!inner(client_id))))&client_programme_exercices.client_programme_seances.client_programme_blocs.client_programmes.client_id=eq.${cid}&limit=10000`),
  ])).then(data => {
    const exos = {};
    const [libres, perso, prog] = data.hc ? [[], [], []] : data;
    const add = (nom, date, src, seanceNom, key, x) => {
      if (!(x.reps > 0) || !date) return;
      const k = _slNorm(nom); if (!k) return;
      const e = (exos[k] = exos[k] || { nom, sessions: {} });
      const mac = x.machine_id == null ? null : +x.machine_id, uni = !!x.unilateral, km = (mac == null ? key : key + '#' + mac) + (uni ? '~u' : ''); // même séance sur deux machines, ou à deux bras puis en unilatéral = deux entrées
      const ss = (e.sessions[km] = e.sessions[km] || { key, date, src, seance: seanceNom, salle: x.salle_id == null ? null : +x.salle_id, machine: mac, uni, sets: [] });
      if (date > ss.date) ss.date = date;
      ss.sets.push({ n: x.numero_serie, charge: x.charge == null ? null : +x.charge, reps: +x.reps, rir: x.rir });
    };
    if (data.hc) data.hc.forEach(x => add(x.exercice_nom, x.date, x.source === 'equiv' ? 'prog' : x.source, x.seance_nom || '', x.source === 'libre' ? x.source_ref.split('|')[0] : x.source_ref, x));
    libres.forEach(x => { const s = x.client_seances_libres; if (s) add(x.exercice_nom, s.date, 'libre', s.nom, 'l' + s.id, x); });
    perso.forEach(x => { const e = x.client_exercices_perso, s = e && e.client_seances_perso; if (s) add(e.nom, x.date, 'perso', s.nom, 'p' + x.exercice_perso_id + '|' + x.date, x); });
    prog.forEach(x => { const e = x.client_programme_exercices, s = e && e.client_programme_seances; if (s) add(e.nom, (x.updated_at || '').slice(0, 10), 'prog', (s.titre || '') + ' · S' + x.semaine, 'g' + x.client_programme_exercice_id + '|' + x.semaine, x); });
    const map = {};
    Object.keys(exos).forEach(k => {
      const sessions = Object.values(exos[k].sessions).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      sessions.forEach(ss => {
        ss.sets.sort((a, b) => a.n - b.n);
        if (nvDeleste(exos[k].nom)) { // délestage : la meilleure série est celle avec le moins d'aide, pas de 1RM ni de kg soulevés
          const aide = x => x.charge == null ? Infinity : x.charge;
          ss.e1rm = 0; ss.ton = 0; ss.moins = true; ss.top = ss.sets.slice().sort((a, b) => aide(a) === aide(b) ? b.reps - a.reps : aide(a) - aide(b))[0];
          return;
        }
        ss.e1rm = Math.max(0, ...ss.sets.map(x => _sl1RM(x.charge, x.reps)));
        ss.top = ss.sets.slice().sort((a, b) => (b.charge || 0) - (a.charge || 0) || b.reps - a.reps)[0];
        ss.ton = ss.sets.reduce((a, x) => a + (x.charge || 0) * x.reps, 0);
      });
      map[k] = { nom: exos[k].nom, sessions, last: sessions.length ? sessions[sessions.length - 1].date : '' };
    });
    _hx = map; return map;
  });
  return _hxPromise;
}
// Charge l'historique une fois puis re-rend la page courante (une seule fois, pour ne pas casser une saisie)
function _hxAssure(page) {
  if (_hx || _hxPromise) return;
  _hxCharger().then(() => { if (S.page === page && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) setPage(page); });
}
// Dernière séance où l'exercice a été fait (toutes sources), hors séance en cours
function _hxDerniere(nom, opts) {
  if (!_hx) return null;
  const e = _hx[_slNorm(nom)]; if (!e) return null;
  opts = opts || {};
  for (let i = e.sessions.length - 1; i >= 0; i--) {
    const ss = e.sessions[i];
    if (opts.exclure && (Array.isArray(opts.exclure) ? opts.exclure.includes(ss.key) : ss.key === opts.exclure)) continue;
    if (opts.avant && ss.date > opts.avant) continue;
    if (opts.salle != null && _salDe(ss.salle) !== +opts.salle) continue;
    if (opts.saufSalle != null && _salDe(ss.salle) === +opts.saufSalle) continue;
    if (!opts.toutesMachines && (ss.machine == null ? null : ss.machine) !== (opts.machine == null ? null : +opts.machine)) continue; // sans précision = machine habituelle
    if (opts.uni != null && !!ss.uni !== !!opts.uni) continue; // unilatéral et bilatéral : jamais mélangés
    return ss;
  }
  return null;
}
// Valeurs de la dernière fois pour la série n (sert de pré-inscription grisée dans les cases vides)
function _hxIndice(nom, opts) {
  const ss = _hxDerniere(nom, opts); if (!ss || !ss.sets.length) return () => null;
  return n => ss.sets[n - 1] || ss.sets[ss.sets.length - 1];
}
function _hxPh(h, champ, defaut) { return h && h[champ] != null ? _slFmt(h[champ]) : defaut; }
const _hxSrc = s => s === 'prog' ? _emo('📋 ') + 'Programme' : s === 'libre' || s === 'perso' ? _emo('📓 ') + 'Perso' : '';
function _hxHtml(nom, opts) {
  const ss = _hxDerniere(nom, opts); if (!ss) return _salRepere(nom, opts);
  return `<div class="sp-hx" style="font-size:11.5px;color:#8892a4;background:#378ADD12;border:1px solid #378ADD33;border-radius:8px;padding:5px 8px;margin-top:6px;">
    <span style="color:#378ADD;font-weight:700;">${_emo('↩ ')}Dernière fois</span> · ${ss.date.split('-').reverse().slice(0, 2).join('/')} · ${_hxSrc(ss.src)}${opts && opts.salle != null ? ' · ' + _emo('📍 ') + esc(_salNom(opts.salle)) : ''}${ss.uni ? ' · unilatéral' : ''}<br>
    <span style="color:var(--text);font-weight:600;">${ss.sets.map(x => `${_slFmt(x.reps)}×${_slFmt(x.charge)}${x.charge != null ? 'kg' : ''}`).join(' · ')}${ss.moins ? ' de délestage' : ''}</span></div>`;
}

let _slProg = null, _slProgExo = null, _slProgRetour = null;
async function slOuvrirProgression(retour) {
  _slProgRetour = retour || (_slSub === 'historique' ? 'historique' : 'programme');
  _slSub = 'progression'; _slProgExo = null; _slProg = null; _hxInvalider(); setPage('seance-libre');
  const map = await _hxCharger();
  _slProg = _salProgParSalle(Object.values(map)).sort((a, b) => a.last < b.last ? 1 : -1);
  if (_slSub === 'progression') setPage('seance-libre');
}
function slProgRetour() {
  if (_slProgExo != null) { _slProgExo = null; setPage('seance-libre'); return; }
  if (_slProgRetour === 'historique') { slOuvrirHisto(); return; }
  _slSub = 'historique'; setPage('programme-client');
}
function slProgOuvrirExo(i) { _slProgExo = i; setPage('seance-libre'); window.scrollTo(0, 0); }
function _slProgFiltrer(q) {
  q = _slNorm(q);
  document.querySelectorAll('#slProgListe [data-n]').forEach(el => { el.style.display = rechercheCorrespond(el.dataset.n, q) ? '' : 'none'; });
}
const _slFmt = v => v == null ? '?' : String(Math.round(v * 10) / 10).replace('.', ',');
function _slRenderProgression() {
  const head = titre => `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="slProgRetour()" style="width:auto;padding:8px 12px;">←</button>
      <div class="sp-h1" style="flex:1;font-size:17px;font-weight:700;">${titre}</div></div>`;
  if (_slProg === null) return `<div id="app"><div class="page${typeof _spCl === 'function' ? _spCl() : ''}">${head('Progression par exercice')}<div class="spinner" style="margin:30px auto;"></div></div>${renderNavBar('training')}</div>`;
  const ex = _slProgExo != null ? _slProg[_slProgExo] : null;
  if (!ex) {
    const liste = _slProg.map((e, i) => {
      const ss = e.sessions, l = ss[ss.length - 1], f = ss[0];
      const delta = ss.length > 1 && f.e1rm > 0 ? Math.round((l.e1rm - f.e1rm) / f.e1rm * 100) : null;
      return `<div class="card" data-n="${esc(_slNorm(e.nom))}" style="padding:10px 12px;margin-bottom:6px;cursor:pointer;" onclick="slProgOuvrirExo(${i})">
        <div style="display:flex;justify-content:space-between;gap:8px;"><div class="sp-n" style="font-size:14px;font-weight:600;">${esc(e.nom)}${_salTag(e)}</div>
        ${delta != null ? `<div class="sp-pct${delta > 0 ? ' up' : delta < 0 ? ' down' : ''}" style="font-size:12px;font-weight:700;color:${delta > 0 ? '#1D9E75' : delta < 0 ? '#e05555' : 'var(--muted)'};">${delta > 0 ? '+' : ''}${delta}%</div>` : ''}</div>
        <div class="sp-d" style="font-size:12px;color:var(--muted);margin-top:2px;">${ss.length} séance${ss.length > 1 ? 's' : ''} · dernière ${l.date.split('-').reverse().join('/')} · ${l.top ? _slFmt(l.top.charge) + (l.moins ? ' kg de délestage × ' : ' kg × ') + _slFmt(l.top.reps) : ''}</div></div>`;
    }).join('');
    return `<div id="app"><div class="page${typeof _spCl === 'function' ? _spCl() : ''}">${head('Progression par exercice')}
      <input type="text" class="sp-rech" placeholder="Chercher un exercice…" oninput="_slProgFiltrer(this.value)" style="width:100%;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);margin-bottom:10px;box-sizing:border-box;">
      <div class="sp-d" style="font-size:11px;color:var(--muted);margin-bottom:8px;">Toutes tes séances confondues (perso et programme). % = évolution du 1RM estimé entre la première et la dernière séance.</div>
      <div id="slProgListe">${liste || '<div style="text-align:center;color:var(--muted);padding:30px;">Aucune série enregistrée pour l\'instant.</div>'}</div>
    </div>${renderNavBar('training')}</div>`;
  }
  const ss = ex.sessions;
  const best = ss.reduce((b, x) => x.e1rm > b.e1rm ? x : b, ss[0]);
  const maxC = ss.reduce((b, x) => (x.top && (x.top.charge || 0) > (b.top ? b.top.charge || 0 : 0)) ? x : b, ss[0]);
  const aideDe = x => !x.top || x.top.charge == null ? Infinity : x.top.charge, minD = ss.reduce((b, x) => aideDe(x) < aideDe(b) || (aideDe(x) === aideDe(b) && x.top.reps > b.top.reps) ? x : b, ss[0]); // exercice délesté : le moins d'aide
  // Graphe 1RM estimé
  let chart = '';
  const pts = ss.filter(x => x.e1rm > 0);
  if (pts.length > 1) {
    const W = 320, H = 140, P = 24;
    const vs = pts.map(x => x.e1rm), mn = Math.min(...vs), mx = Math.max(...vs), rg = (mx - mn) || 1;
    const xy = pts.map((x, i) => [P + i * (W - 2 * P) / (pts.length - 1), H - P - (x.e1rm - mn) / rg * (H - 2 * P)]);
    chart = `<div class="card" style="padding:10px;margin-bottom:8px;"><div class="sp-d" style="font-size:12px;color:var(--muted);margin-bottom:4px;">1RM estimé (kg)</div>
      <svg class="sp-svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;">
        <polyline points="${xy.map(p => p.join(',')).join(' ')}" fill="none" stroke="#378ADD" stroke-width="2"/>
        ${xy.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#378ADD"/>`).join('')}
        <text x="${P}" y="12" font-size="10" fill="#8892a4">${_slFmt(mx)}</text><text x="${P}" y="${H - 6}" font-size="10" fill="#8892a4">${_slFmt(mn)}</text>
        <text x="${W - P}" y="${H - 6}" font-size="10" fill="#8892a4" text-anchor="end">${pts[pts.length - 1].date.split('-').reverse().slice(0, 2).join('/')}</text>
        <text x="${P + 30}" y="${H - 6}" font-size="10" fill="#8892a4">${pts[0].date.split('-').reverse().slice(0, 2).join('/')}</text>
      </svg></div>`;
  }
  const lignes = ss.slice().reverse().map(x => `<div class="card" style="padding:9px 12px;margin-bottom:6px;">
      <div style="display:flex;justify-content:space-between;gap:8px;"><div class="sp-n" style="font-size:13px;font-weight:600;">${x.date.split('-').reverse().join('/')}</div>
      <div class="sp-d" style="font-size:11px;color:var(--muted);">${_hxSrc(x.src)} · ${esc(x.seance || '')}</div></div>
      <div class="sp-e" style="font-size:12px;margin-top:3px;">${x.sets.map(s => `${_slFmt(s.reps)}×${_slFmt(s.charge)}`).join(' · ')}</div>
      ${x.moins ? '' : `<div class="sp-d" style="font-size:11px;color:var(--muted);margin-top:2px;">1RM est. ${_slFmt(x.e1rm)} kg · ${Math.round(x.ton)} kg soulevés</div>`}</div>`).join('');
  return `<div id="app"><div class="page${typeof _spCl === 'function' ? _spCl() : ''}">${head(esc(ex.nom) + _salTag(ex))}
    ${ss[0].moins ? `<div class="card" style="padding:10px;margin-bottom:8px;"><div class="sp-d" style="font-size:11px;color:var(--muted);">Meilleure série</div><div class="sp-rec" style="font-size:17px;font-weight:700;">${minD.top.charge == null ? '—' : _slFmt(minD.top.charge) + ' kg de délestage × ' + _slFmt(minD.top.reps)}</div><div class="sp-d" style="font-size:11px;color:var(--muted);">${minD.date.split('-').reverse().join('/')} · moins il y a de délestage, plus la série est dure</div></div>` : ''}
    <div style="display:${ss[0].moins ? 'none' : 'grid'};grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
      <div class="card" style="padding:10px;margin:0;"><div class="sp-d" style="font-size:11px;color:var(--muted);">Record 1RM estimé</div><div class="sp-rec" style="font-size:17px;font-weight:700;">${_slFmt(best.e1rm)} kg</div><div class="sp-d" style="font-size:11px;color:var(--muted);">${best.date.split('-').reverse().join('/')}</div></div>
      <div class="card" style="padding:10px;margin:0;"><div class="sp-d" style="font-size:11px;color:var(--muted);">Charge max</div><div class="sp-rec" style="font-size:17px;font-weight:700;">${maxC.top ? _slFmt(maxC.top.charge) + ' kg × ' + _slFmt(maxC.top.reps) : '—'}</div><div class="sp-d" style="font-size:11px;color:var(--muted);">${maxC.date.split('-').reverse().join('/')}</div></div>
    </div>
    ${chart}${lignes}
  </div>${renderNavBar('training')}</div>`;
}

// ── Plusieurs salles (test : comptes de NV_SALLES_COMPTES seulement, sans passe-droit coach) ──
// Le client crée et renomme ses salles. Choix de la salle seulement à partir de 2 salles.
// Machines/poulies (exercices.type_charge='machine') : « Dernière fois » et pré-remplissage par salle.
// Charges libres et exos non classés : communs à toutes les salles. Série sans salle (salle_id NULL) = salle principale.
// Tables : sql/2026-12-23_salles.sql
let _salCache = null; // { client, liste: [{id,nom,principale,ordre}] }
function _salAutorise() { return typeof NV_SALLES_COMPTES !== 'undefined' && NV_SALLES_COMPTES.includes(getClient()); }
function _salListe() { return (_salAutorise() && _salCache && _salCache.client === getClient()) ? _salCache.liste : []; }
function _salActif() { return _salListe().length >= 2; }
function _salPrincipale() { const l = _salListe(); const p = l.find(x => x.principale) || l[0]; return p ? p.id : null; }
function _salNom(id) { const s = _salListe().find(x => +x.id === +id); return s ? s.nom : ''; }
// Salle d'une séance lue en base (NULL = salle principale)
function _salDe(id) { return id == null ? _salPrincipale() : +id; }
// Un échec réseau n'est jamais mis en cache : on garde la dernière liste connue (mémoire, puis localStorage du client).
// _salInconnu() = aucune liste connue du tout (ni lue, ni gardée) → on prévient au lieu de compter en silence en salle principale.
const _salLsKey = c => 'at_salles_' + c;
async function _salCharger(force) {
  if (!_salAutorise()) return [];
  await _macCharger(force);
  const client = getClient();
  if (!force && _salCache && _salCache.client === client && !_salCache.perime) return _salCache.liste;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/client_salles?client_id=eq.${encodeURIComponent(client)}&order=ordre.asc,id.asc&select=id,nom,principale,ordre`, { headers: supaHeaders() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const liste = await r.json();
    _salCache = { client, liste };
    try { localStorage.setItem(_salLsKey(client), JSON.stringify(liste)); } catch (e) {}
  } catch (e) {
    if (!_salCache || _salCache.client !== client) {
      let m = null; try { m = JSON.parse(localStorage.getItem(_salLsKey(client)) || 'null'); } catch (x) {}
      _salCache = Array.isArray(m) ? { client, liste: m, perime: true } : null;
    } else _salCache.perime = true; // liste gardée, relue à la prochaine occasion
  }
  return _salListe();
}
function _salInconnu() { return _salAutorise() && !(_salCache && _salCache.client === getClient()); }
// Salles + bibliothèque (classement machine/libre) — à la reprise d'un brouillon, l'app a pu être rechargée en pleine séance
let _salAssurePromise = null;
function _salPret() { return !_salAutorise() || (_salCache && _salCache.client === getClient() && !_salCache.perime && typeof _pcExercicesLib !== 'undefined' && _pcExercicesLib && _pcExercicesLib.length); }
function _salAssure() {
  if (!_salAutorise()) return Promise.resolve();
  if (!_salAssurePromise) _salAssurePromise = (async () => {
    await _salCharger();
    if (typeof _pcChargerExercicesLib === 'function') { try { await _pcChargerExercicesLib(); } catch (e) {} }
  })().finally(() => { _salAssurePromise = null; });
  return _salAssurePromise;
}
// Machine ou poulie ? (classement de la bibliothèque coach ; inconnu = commun à toutes les salles)
function _salMachine(nom, exId) {
  const lib = (typeof _pcExercicesLib !== 'undefined' && _pcExercicesLib) || [];
  const l = (exId != null && lib.find(e => e.id === exId)) || lib.find(e => _slNorm(e.nom) === _slNorm(nom));
  return !!(l && l.type_charge === 'machine');
}
// Machines à disques avec un bras indépendant de chaque côté : on note UN seul côté. Simple repère au-dessus de la case, aucun calcul.
// Perrine : à ajouter ici une fois ses anciennes charges (notées en total) divisées par 2, sinon le repère contredit sa « Dernière fois ».
const COTE_COMPTES = ['yohanp'];
const COTE_EXOS = ['Développé couché machine', 'Développé incliné machine', 'Développé décliné machine', 'Développé machine assis',
  'Développé militaire machine', 'Lateral row', 'Lateral low row'];
function _coteLigne(nom, avecOk) {
  const moins = nvDeleste(nom), leste = nvLeste(nom) && _slAccesAutorise();
  if (!moins && !leste && (!COTE_COMPTES.includes(getClient()) || !COTE_EXOS.some(n => _slNorm(n) === _slNorm(nom)))) return '';
  return `<div class="set-cote"><span class="set-num"></span><i></i><b>${moins ? 'kg délestés' : leste ? 'lest, 0 si rien' : 'kg par côté'}</b><i></i>${avecOk ? '<span class="set-cote-ok"></span>' : ''}</div>`;
}
// Filtre « Dernière fois » : par salle seulement pour une machine, et seulement à partir de 2 salles
function _salOpts(opts, ex, salle) {
  if (salle == null && _salActif()) salle = _salPrincipale(); // pas de salle choisie = comptée en salle principale
  if (ex.machine != null && _salAutorise()) opts = Object.assign({}, opts, { machine: +ex.machine });
  if (_uniActif()) opts = Object.assign({}, opts, { uni: !!ex.uni });
  return (salle != null && _salActif() && _salMachine(ex.nom, ex.exId)) ? Object.assign({}, opts, { salle: +salle }) : opts;
}
// Fenêtre « Dans quelle salle ? » (principale en premier). Résout l'id choisi, ou null si annulé.
function _salDemander(titre) {
  return new Promise(resolve => {
    const l = _salListe().slice().sort((a, b) => (b.principale ? 1 : 0) - (a.principale ? 1 : 0) || a.ordre - b.ordre || a.id - b.id);
    const ov = document.createElement('div');
    ov.id = 'salPicker'; ov.className = typeof _spFen === 'function' ? _spFen() : '';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9000;display:flex;align-items:flex-end;';
    ov.innerHTML = `<div style="background:#151a28;border-radius:20px 20px 0 0;width:100%;max-width:520px;margin:0 auto;padding:16px 20px calc(12px + env(safe-area-inset-bottom));">
      <div style="font-size:16px;font-weight:700;color:#fff;margin-bottom:12px;">${_emo('📍 ')}${esc(titre || 'Dans quelle salle ?')}</div>
      ${l.map(s => `<button data-sal="${s.id}" class="btn-secondary" style="width:100%;margin-bottom:8px;text-align:left;padding:12px;">${esc(s.nom)}${s.principale ? ' <span style="font-size:11px;color:#8892a4;">· principale</span>' : ''}</button>`).join('')}
      <button data-sal="" style="width:100%;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#fff;font-size:14px;cursor:pointer;">Annuler</button></div>`;
    ov.addEventListener('click', e => {
      const b = e.target.closest('[data-sal]');
      if (!b && e.target !== ov) return;
      ov.remove(); resolve(b && b.dataset.sal ? +b.dataset.sal : null);
    });
    document.body.appendChild(ov);
  });
}
// Salle pour une nouvelle séance : la fenêtre à partir de 2 salles, sinon la seule salle (ou rien). undefined = annulé.
async function _salPourNouvelle() {
  if (!_salAutorise()) return null;
  await _salCharger();
  if (_salInconnu()) {
    if (!confirm('Impossible de lire tes salles (réseau ?).\nCommencer quand même ? Tu pourras choisir la salle depuis la séance.')) return undefined;
    return null;
  }
  if (!_salActif()) return _salPrincipale();
  if (typeof _pcChargerExercicesLib === 'function') { try { await _pcChargerExercicesLib(); } catch (e) {} }
  const id = await _salDemander();
  return id == null ? undefined : id;
}
// Charges machine d'une séance : celles de la dernière fois dans cette salle, sinon case vide (repère de l'autre salle affiché)
// changeMachine : on vient de changer de machine ou de passer en unilatéral, même avec une seule salle
function _salPreremplir(d, ex, toutes, changeMachine) {
  if (!changeMachine && (!_salMachine(ex.nom, ex.exId) || !_salActif() || d.salle == null)) return;
  const last = _hxDerniere(ex.nom, _salOpts({ avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null }, ex, d.salle));
  ex.series.forEach((s, j) => {
    if (s.ok || !(toutes || (s.pre && s.pre.charge) || s.charge == null || s.charge === '')) return; // case vide : rien de tapé à garder
    const h = last && (last.sets[j] || last.sets[last.sets.length - 1]);
    s.charge = h && h.charge != null ? h.charge : null;
    s.pre = Object.assign({}, s.pre || {}); if (s.charge == null) delete s.pre.charge; else s.pre.charge = true;
  });
}
// Changer de salle en cours de séance : séries validées ou tapées gardées, seules les charges machine pré-remplies suivent la salle
async function slChangerSalle() {
  await _salAssure();
  if (_salInconnu()) { showToast('Impossible de lire tes salles (réseau ?). Réessaie dans un instant.', '#f0a500'); return; }
  const id = await _salDemander('Changer de salle'); if (id == null) return;
  const d = _slDraft(); if (!d) return;
  const autreSalle = _salDe(d.salle) !== +id;
  d.salle = id;
  await _hxCharger();
  if (autreSalle) d.exos.forEach(ex => _macPoser(ex, _macDerniere(d, ex)));
  d.exos.forEach(ex => _salPreremplir(d, ex, false));
  _slSave(d); setPage('seance-libre');
}
// Progression : à partir de 2 salles, une machine = une courbe par salle (séries sans salle = principale). Libres : communes.
function _salProgParSalle(liste) {
  if (!_salAutorise()) return liste;
  const actif = _salActif(), out = [];
  liste.forEach(e => {
    const mac = _salMachine(e.nom) && (actif || e.sessions.some(ss => ss.machine != null)), parSalle = mac && actif;
    if (!mac && !e.sessions.some(ss => ss.uni)) { out.push(e); return; }
    const par = {};
    e.sessions.forEach(ss => { const k = (parSalle ? _salDe(ss.salle) : '') + '|' + (!mac || ss.machine == null ? '' : ss.machine) + (ss.uni ? '~u' : ''); (par[k] = par[k] || []).push(ss); });
    Object.values(par).forEach(ss => out.push({ nom: e.nom, salle: parSalle ? _salDe(ss[0].salle) : null, machine: mac ? ss[0].machine : null, uni: ss[0].uni, sessions: ss, last: ss[ss.length - 1].date }));
  });
  return out;
}
function _salTag(e) { return !e ? '' : (e.salle != null ? ` <span style="font-size:11.5px;font-weight:500;color:var(--muted);">· ${_emo('📍 ')}${esc(_salNom(e.salle))}</span>` : '') + _macTag(e.machine) + _uniTag(e.uni); }
function _salBandeau(d) {
  if (_salAutorise() && d.salle == null && (_salActif() || _salInconnu())) return `<div class="card" style="padding:8px 10px;margin-bottom:8px;display:flex;align-items:center;gap:8px;font-size:13px;border-color:#f0a50066;">
    <div style="flex:1;">${_emo('📍 ','lieu')}<b style="color:#f0a500;">Salle non choisie</b> <span style="color:var(--muted);font-size:11.5px;">${_salInconnu() ? '· salles illisibles pour l\'instant (réseau)' : '· sinon comptée en salle principale'}</span></div>
    ${_salActif() ? `<button class="btn-secondary" onclick="slChangerSalle()" style="width:auto;padding:6px 10px;font-size:12px;">Choisir</button>` : ''}</div>`;
  if (!_salActif() || d.salle == null) return '';
  return `<div class="card" style="padding:8px 10px;margin-bottom:8px;display:flex;align-items:center;gap:8px;font-size:13px;">
    <div style="flex:1;">${_emo('📍 ','lieu')}<b>${esc(_salNom(d.salle) || 'Salle')}</b> <span style="color:var(--muted);font-size:11.5px;">· charges machines de cette salle</span></div>
    <button class="btn-secondary" onclick="slChangerSalle()" style="width:auto;padding:6px 10px;font-size:12px;">Changer</button></div>`;
}
// Repère quand la machine n'a jamais été faite dans cette salle : « À <autre salle> : 60 kg »
function _salRepere(nom, opts) {
  if (!opts || (opts.salle == null && opts.machine == null && opts.uni == null)) return '';
  const iciAutre = opts.machine != null ? _hxDerniere(nom, Object.assign({}, opts, { toutesMachines: true })) : null; // même salle, autre machine
  const autre = iciAutre || (opts.salle != null ? _hxDerniere(nom, Object.assign({}, opts, { salle: null, saufSalle: opts.salle, toutesMachines: true })) : null);
  // Jamais fait de cette façon : la charge de l'autre (unilatéral / à deux bras ou deux jambes) sert de repère, d'abord dans la même salle
  const inverse = autre || opts.uni == null ? null : _hxDerniere(nom, Object.assign({}, opts, { uni: !opts.uni, toutesMachines: true })) || _hxDerniere(nom, Object.assign({}, opts, { uni: !opts.uni, salle: null, toutesMachines: true }));
  if (!autre && !inverse) return '';
  const kg = s => _slFmt(s.moins ? (s.top.charge || 0) : Math.max(...s.sets.map(x => x.charge || 0))) + ' kg' + (s.moins ? ' de délestage' : '');
  const u = opts.uni ? ' en unilatéral' : '';
  return `<div class="sp-hx" style="font-size:11.5px;color:#8892a4;background:#8892a412;border:1px solid #8892a433;border-radius:8px;padding:5px 8px;margin-top:6px;">
    ${inverse ? (opts.uni ? 'Première fois en unilatéral · En bilatéral' : 'Première fois en bilatéral · En unilatéral') : iciAutre ? `Première fois${u} sur cette machine · ` + esc(_macNom(autre.machine)) : `Première fois ici${u} · À ` + esc(_salNom(_salDe(autre.salle)) || 'l\'autre salle')} : ${kg(autre || inverse)}</div>`;
}

// ── Plusieurs machines pour le même exercice (mêmes comptes que les salles, « Mes séances perso » seulement) ──
// machine_id NULL = machine habituelle : rien à choisir tant qu'on n'ajoute pas d'autre machine. Une machine appartient à une salle.
// Table client_machines : sql/2026-12-25_machines.sql
let _macCache = null; // { client, liste: [{id,exercice_nom,salle_id,nom}], perime }
async function _macCharger(force) {
  const client = getClient(), cleLs = 'at_machines_' + client;
  if (!force && _macCache && _macCache.client === client && !_macCache.perime) return;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/client_machines?client_id=eq.${encodeURIComponent(client)}&order=id.asc&select=id,exercice_nom,salle_id,nom`, { headers: supaHeaders() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    _macCache = { client, liste: await r.json() };
    try { localStorage.setItem(cleLs, JSON.stringify(_macCache.liste)); } catch (e) {}
  } catch (e) {
    let m = _macCache && _macCache.client === client ? _macCache.liste : null;
    if (!m) { try { m = JSON.parse(localStorage.getItem(cleLs) || 'null'); } catch (x) {} }
    _macCache = { client, liste: Array.isArray(m) ? m : [], perime: true }; // relue à la prochaine occasion
  }
}
function _macToutes() { return _salAutorise() && _macCache && _macCache.client === getClient() ? _macCache.liste : []; }
// Autres machines de cet exercice dans cette salle (sans la machine habituelle)
function _macListe(nom, salle) { return _macToutes().filter(m => _slNorm(m.exercice_nom) === _slNorm(nom) && _salDe(m.salle_id) === _salDe(salle)); }
function _macNom(id) { if (id == null) return 'Machine habituelle'; const m = _macToutes().find(x => +x.id === +id); return m ? m.nom : 'Autre machine'; }
function _macTag(id) { return id == null || !_salAutorise() ? '' : ` <span style="font-size:11.5px;font-weight:500;color:var(--muted);">· ${esc(_macNom(id))}</span>`; }
function _macPoser(ex, id) { if (id == null || !_salAutorise()) delete ex.machine; else ex.machine = +id; }
// ── Unilatéral (mêmes comptes que les salles) : un bras ou une jambe à la fois, charges et records à part ──
// unilateral NULL = à deux bras ou deux jambes. Colonnes : sql/2026-12-28_unilateral.sql. Sans elles : pas de bouton, rien d'écrit.
let _uniCol = false;
async function _uniSonder() {
  if (_uniCol || !_salAutorise()) return;
  try {
    if (localStorage.getItem('at_uni_col')) { _uniCol = true; return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?select=unilateral&limit=1`, { headers: supaHeaders() });
    if (r.ok) { _uniCol = true; localStorage.setItem('at_uni_col', '1'); }
  } catch (e) {}
}
function _uniActif() { return _uniCol && _salAutorise(); }
function _uniPossible(nom) { return _uniActif() && !/unilat/.test(_slNorm(nom)); } // déjà dit dans le nom : pas de bouton
function _uniPoser(ex, v) { if (v && _uniActif()) ex.uni = true; else delete ex.uni; }
function _uniTag(v) { return v ? ' <span style="font-size:11.5px;font-weight:500;color:var(--muted);">· unilatéral</span>' : ''; }
function _uniRows(rows, d) { if (_uniActif() && d.exos.some(ex => ex.uni)) rows.forEach(r => { r.unilateral = d.exos[r.ordre_exo].uni ? true : null; }); }
function _uniBtn(on, act) { return `<button class="sp-uni${on ? ' on' : ''}" onclick="${act}" aria-pressed="${on ? 'true' : 'false'}">Unilatéral</button>`; }
// Ligne sous le nom de l'exercice : autre machine + unilatéral
function _uniLiens(ex, i, d) {
  const mac = _macLien(ex, i, d); if (!_uniPossible(ex.nom)) return mac;
  return `<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 12px;">${mac || '<span></span>'}${_uniBtn(ex.uni, `slUni(${i})`)}</div>`;
}
async function slUni(i) {
  await _hxCharger();
  const d = _slDraft(), ex = d && d.exos[i]; if (!ex) return;
  _uniPoser(ex, !ex.uni);
  _salPreremplir(d, ex, false, true); // séries validées ou tapées gardées, elles suivent le choix
  _slSave(d); setPage('seance-libre');
}

// Dernière machine utilisée pour cet exercice dans la salle de la séance (null = habituelle)
function _macDerniere(d, ex) {
  if (!_salAutorise() || !_salMachine(ex.nom, ex.exId)) return null;
  const last = _hxDerniere(ex.nom, Object.assign(_salOpts({ avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null }, { nom: ex.nom, exId: ex.exId }, d.salle), { toutesMachines: true, uni: null }));
  return last ? last.machine : null;
}
// Séries à enregistrer : + machine, seulement si la séance en utilise une autre que l'habituelle (mêmes colonnes sur toutes les lignes)
function _macRows(rows, d) { if (d.exos.some(ex => ex.machine != null)) rows.forEach(r => { const m = d.exos[r.ordre_exo].machine; r.machine_id = m == null ? null : m; }); }
// Petit lien gris sous le nom de l'exercice
function _macLien(ex, i, d) {
  if (!_salAutorise() || !_salMachine(ex.nom, ex.exId)) return '';
  const plusieurs = ex.machine != null || _macListe(ex.nom, d.salle).length;
  return `<button class="sl-mac" onclick="slChangerMachine(${i})" style="display:block;background:none;border:none;padding:4px 0;color:var(--muted);font-size:11.5px;cursor:pointer;text-align:left;">⇄ ${plusieurs ? esc(_macNom(ex.machine)) : 'Autre machine'}</button>`;
}
// Résout l'id choisi, null (habituelle), 'plus' (nouvelle) ou undefined (annulé)
function _macDemander(ex, d) {
  return new Promise(resolve => {
    const nb = ex.series.filter(x => x.ok).length, cur = ex.machine == null ? '' : String(ex.machine);
    const choix = [{ id: '', nom: 'Machine habituelle' }].concat(_macListe(ex.nom, d.salle));
    const ov = document.createElement('div');
    ov.id = 'macPicker'; ov.className = typeof _spFen === 'function' ? _spFen() : '';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9000;display:flex;align-items:flex-end;';
    ov.innerHTML = `<div style="background:#151a28;border-radius:20px 20px 0 0;width:100%;max-width:520px;max-height:80vh;overflow-y:auto;margin:0 auto;padding:16px 20px calc(12px + env(safe-area-inset-bottom));box-sizing:border-box;">
      <div style="font-size:16px;font-weight:700;color:#fff;margin-bottom:4px;">Quelle machine ?</div>
      <div style="font-size:12px;color:#8892a4;margin-bottom:12px;">${esc(ex.nom)} · chaque machine garde ses propres charges.${nb ? `<br>${nb > 1 ? 'Tes ' + nb + ' séries validées suivront' : 'Ta série validée suivra'} la machine choisie. Tu fais les deux aujourd'hui ? Ajoute plutôt l'exercice une deuxième fois.` : ''}</div>
      ${choix.map(m => `<button data-mac="${m.id}" class="btn-secondary" style="width:100%;margin-bottom:8px;text-align:left;padding:12px;">${esc(m.nom)}${String(m.id) === cur ? ' <span style="color:#1D9E75;">✓</span>' : ''}</button>`).join('')}
      <button data-mac="plus" class="btn-secondary" style="width:100%;margin-bottom:8px;text-align:left;padding:12px;">+ Autre machine</button>
      <button data-mac="non" style="width:100%;padding:12px;background:#2d3142;border:none;border-radius:10px;color:#fff;font-size:14px;cursor:pointer;">Annuler</button></div>`;
    ov.addEventListener('click', e => {
      const b = e.target.closest('[data-mac]');
      if (!b && e.target !== ov) return;
      const v = b ? b.dataset.mac : 'non';
      ov.remove(); resolve(v === 'non' ? undefined : v === 'plus' ? 'plus' : v === '' ? null : +v);
    });
    document.body.appendChild(ov);
  });
}
async function slChangerMachine(i) {
  await _salAssure();
  let d = _slDraft(), ex = d && d.exos[i]; if (!ex) return;
  let id = await _macDemander(ex, d); if (id === undefined) return;
  if (id === 'plus') {
    const defaut = 'Machine ' + (_macListe(ex.nom, d.salle).length + 2);
    const rep = prompt('Nom de la machine (facultatif, ex : Hammer, la rouge au fond)', defaut); if (rep === null) return;
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/client_machines`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }), body: JSON.stringify({ client_id: getClient(), exercice_nom: ex.nom, salle_id: d.salle == null ? null : d.salle, nom: rep.trim() || defaut }) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      id = (await r.json())[0].id;
    } catch (e) { showToast('Machine non ajoutée (réseau ?). Rien n\'a changé, réessaie.', '#c0392b'); return; }
    await _macCharger(true);
  }
  await _hxCharger();
  const nom = ex.nom; d = _slDraft(); ex = d && d.exos[i]; if (!ex || ex.nom !== nom) return;
  if ((ex.machine == null ? null : +ex.machine) === id) return;
  _macPoser(ex, id);
  _salPreremplir(d, ex, false, true); // séries validées ou tapées gardées
  _slSave(d); setPage('seance-libre');
}

// ── Page « Mes salles » : créer, renommer, choisir la principale ──
let _slSallesRetour = null; // page d'où on vient (null = séances perso)
function slSallesRetour() { if (_slSallesRetour) { const p = _slSallesRetour; _slSallesRetour = null; _slSub = null; return setPage(p); } slOuvrirHisto(); }
function slOuvrirSalles(retour) { _slSallesRetour = retour || null; _slSub = 'salles'; setPage('seance-libre'); _salCharger(true).then(() => { if (S.page === 'seance-libre' && _slSub === 'salles') setPage('seance-libre'); }); }
async function _salEcrire(url, method, body) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${url}`, { method, headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(body) });
  if (!r.ok) throw new Error('enregistrement impossible');
}
// Crée une salle (la première devient la principale). Sert aussi à la page du programme. Renvoie true si c'est enregistré.
async function _salCreer(nom) {
  nom = (nom || '').trim().slice(0, 60); if (!nom) return false;
  const l = await _salCharger(true);
  // Liste illisible (réseau) : on n'écrit rien, sinon on créerait une 2e salle « principale »
  if (_salInconnu()) { showToast('Réseau indisponible, réessaie dans un instant.', '#c0392b'); return false; }
  if (l.some(s => s.nom.trim().toLowerCase() === nom.toLowerCase())) { showToast('Cette salle est déjà dans ta liste.', '#c0392b'); return false; }
  try { await _salEcrire('client_salles', 'POST', { client_id: getClient(), nom, principale: !l.length, ordre: l.length }); }
  catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); return false; }
  if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
  await _salCharger(true);
  if (_salListe().length === 2) showToast('À chaque séance, tu choisiras la salle.', '#1D9E75');
  return true;
}
async function slAjouterSalle() {
  if (await _salCreer(prompt('Nom de la salle (ex : Fitness Park)')) && _slSub === 'salles') setPage('seance-libre');
}
async function slRenommerSalle(id) {
  const nom = (prompt('Nouveau nom', _salNom(id)) || '').trim(); if (!nom) return;
  try { await _salEcrire(`client_salles?id=eq.${id}&client_id=eq.${encodeURIComponent(getClient())}`, 'PATCH', { nom }); }
  catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); return; }
  await _salCharger(true); if (_slSub === 'salles') setPage('seance-libre');
}
async function slSallePrincipale(id) {
  if (!confirm('En faire ta salle principale ? Tes anciennes séances, notées avant les salles, compteront comme faites dans cette salle.')) return;
  const cid = encodeURIComponent(getClient());
  try {
    await _salEcrire(`client_salles?id=eq.${id}&client_id=eq.${cid}`, 'PATCH', { principale: true });
    await _salEcrire(`client_salles?id=neq.${id}&client_id=eq.${cid}`, 'PATCH', { principale: false });
  } catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); }
  _hxInvalider(); if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
  await _salCharger(true); if (_slSub === 'salles') setPage('seance-libre');
}
function _slRenderSalles() {
  const l = _salListe();
  const lignes = l.map(s => `<div class="card" style="padding:10px;margin-bottom:8px;display:flex;align-items:center;gap:8px;">
      <div style="flex:1;min-width:0;"><div class="sp-n" style="font-size:14px;font-weight:600;">${esc(s.nom)}</div>
      ${s.principale ? '<div class="sp-pct up" style="font-size:11.5px;color:#1D9E75;margin-top:2px;">' + _emo('★ ') + 'Salle principale</div>' : ''}</div>
      ${s.principale || l.length < 2 ? '' : `<button class="btn-secondary" onclick="slSallePrincipale(${s.id})" style="width:auto;padding:6px 10px;font-size:12px;">${_emo('★ ')}Principale</button>`}
      <button class="btn-secondary" onclick="slRenommerSalle(${s.id})" aria-label="Renommer" style="width:auto;padding:6px 10px;font-size:12px;">${_emo('✏️','crayon')}</button></div>`).join('');
  return `<div id="app"><div class="page${typeof _spCl === 'function' ? _spCl() : ''}">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="slSallesRetour()" style="width:auto;padding:8px 12px;">←</button>
      <div class="sp-h1" style="flex:1;font-size:17px;font-weight:700;">Mes salles</div></div>
    <div class="sp-d" style="font-size:12.5px;color:var(--muted);margin-bottom:12px;">Tu t'entraînes dans plusieurs salles ? Ajoute-les : à chaque séance tu choisis la salle, et les charges des machines et poulies sont gardées salle par salle. Barre, haltères et poids du corps restent communs.</div>
    ${_salCache === null ? '<div class="spinner" style="margin:30px auto;"></div>' : lignes}
    <button class="btn-primary" onclick="slAjouterSalle()" style="width:100%;">+ Ajouter une salle</button>
    ${l.length >= 2 ? '<div class="sp-d" style="font-size:12px;color:var(--muted);margin-top:10px;">Tes séances notées avant les salles comptent comme faites dans ta salle principale.</div>' : ''}
  </div>${renderNavBar('training')}</div>`;
}
