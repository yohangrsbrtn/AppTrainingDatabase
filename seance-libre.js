// ── Mes séances perso : un seul endroit pour créer une séance au fil de l'eau à la salle, la terminer, la retrouver et la refaire ──
// Accueil ('historique') = bouton Créer/Reprendre + séances nommées à refaire + historique complet.
// « ☆ Enregistrer la séance » = la garder dans « Mes séances enregistrées » (dernière version de chaque nom).
// Pas de colonne dédiée : une séance est enregistrée si son nom n'est pas le nom automatique « Séance du JJ/MM/AAAA » (_slSansNom).
// Non enregistrée, elle reste dans l'historique, d'où on peut l'enregistrer après coup.
// L'ancien journal perso (client_seances_perso / client_logs_perso) est relu en lecture seule dans l'historique.
// Brouillon gardé en local (rien de perdu sans réseau) ; enregistré en base seulement à « Terminer ».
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
function slCreer() {
  _slEditId = null;
  if (!_slEnCours()) _slSave({ nom: '', date: _slIso(), debut: Date.now(), exos: [] });
  _slSub = 'seance'; setPage('seance-libre'); window.scrollTo(0, 0);
}
function slRetour() { _slEditId = null; slOuvrirHisto(); }

function renderSeanceLibrePage() {
  if (_slSub === 'progression') return _slRenderProgression();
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
  showToast(garder ? (sid ? '★ Séance enregistrée' : '★ Elle sera enregistrée quand tu termines') : (sid ? 'Séance gardée seulement dans l\'historique' : 'Elle ira seulement dans l\'historique'), garder ? '#1D9E75' : undefined);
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
  try { await _slPatchNom(id, nom); showToast('★ Séance enregistrée', '#1D9E75'); }
  catch (e) { showToast('Erreur : ' + e.message, '#c0392b'); return; }
  if (S.page === 'seance-libre' && _slSub === 'historique') setPage('seance-libre');
}
function _slRenderSeance() {
  const d = _slDraft() || { nom: '', exos: [] };
  const garde = _slGarde(d);
  _hxAssure('seance-libre');
  let nbOk = 0, tonnage = 0;
  const exos = d.exos.map((ex, i) => {
    const sets = ex.series.map((s, j) => {
      if (s.ok) { nbOk++; tonnage += (parseFloat(s.charge) || 0) * (parseFloat(s.reps) || 0); }
      return `<div class="set-row${s.ok ? ' valide' : ''}">
        <span class="set-num">S${j + 1}</span>
        <input class="set-input${!s.ok && s.pre && s.pre.reps ? ' pre' : ''}" type="text" inputmode="decimal" placeholder="Rep" value="${esc(s.reps == null ? '' : String(s.reps))}" onchange="slChamp(${i},${j},'reps',this.value,this)">
        <input class="set-input${!s.ok && s.pre && s.pre.charge ? ' pre' : ''}" type="text" inputmode="decimal" placeholder="Kg" value="${esc(s.charge == null ? '' : String(s.charge))}" onchange="slChamp(${i},${j},'charge',this.value,this)">
        <input class="set-input" type="text" inputmode="decimal" placeholder="RIR" value="${esc(s.rir == null ? '' : String(s.rir))}" onchange="slChamp(${i},${j},'rir',this.value,this)">
        <button class="set-ok" onclick="slValiderSerie(${i},${j})" aria-label="Valider la série">✓</button>
      </div>`;
    }).join('');
    return `<div class="card sl-exo" style="padding:10px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;gap:8px;"><div style="flex:1;font-size:14px;font-weight:600;">${i + 1}. ${esc(ex.nom)}</div>
        ${[[-1, '▲', 'Monter', i === 0], [1, '▼', 'Descendre', i === d.exos.length - 1]].map(([sens, ic, lib, off]) => `<button onclick="slDeplacerExo(${i},${sens})" aria-label="${lib} l'exercice" ${off ? 'disabled' : ''} style="background:#0f1117;border:1px solid var(--border);border-radius:8px;width:36px;height:32px;color:var(--text);font-size:12px;cursor:pointer;opacity:${off ? '.25' : '1'};">${ic}</button>`).join('')}
        <button onclick="slSupprimerExo(${i})" style="background:none;border:none;color:#8892a4;font-size:16px;cursor:pointer;">🗑</button></div>
      ${_hxHtml(ex.nom, { avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null })}
      <div style="margin-top:6px;">${sets}</div>
      <textarea rows="1" placeholder="Commentaire…" onchange="slComExo(${i},this.value)" style="width:100%;margin-top:4px;font-size:16px;padding:8px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);box-sizing:border-box;">${esc(ex.com || '')}</textarea>
      <div style="display:flex;gap:8px;margin-top:4px;">
        <button class="btn-secondary" style="flex:1;" onclick="slAjouterSerie(${i})">+ Série</button>
        ${ex.series.length > 1 ? `<button class="btn-secondary" style="flex:0 0 44px;" onclick="slRetirerSerie(${i})">−</button>` : ''}
      </div></div>`;
  }).join('');
  return `<div id="app"><div class="page">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="slRetour()" style="width:auto;padding:8px 12px;">←</button>
      <div style="flex:1;font-size:17px;font-weight:700;">${_slEditId ? 'Modifier · ' + esc((d.date || '').split('-').reverse().join('/')) : 'Ma séance'}</div>
      <button class="btn-secondary" onclick="slGarder()" aria-pressed="${garde}" style="width:auto;padding:8px 12px;font-size:13px;flex-shrink:0;${garde ? 'color:#1D9E75;' : ''}">${garde ? '★ Enregistrée' : '☆ Enregistrer la séance'}</button>
    </div>
    <div class="card" style="padding:10px;margin-bottom:8px;">
      ${garde ? `<input type="text" placeholder="Nom de la séance (ex : Push, Bras…)" value="${esc(_slNomFinal(d))}" onchange="slNom(this.value)" style="width:100%;margin-bottom:6px;box-sizing:border-box;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);">` : ''}
      <div style="font-size:12px;color:var(--muted);">${nbOk} série${nbOk > 1 ? 's' : ''} validée${nbOk > 1 ? 's' : ''} · ${Math.round(tonnage)} kg soulevés</div>
      <div style="font-size:12px;color:var(--muted);margin-top:4px;">${garde ? 'Tu la retrouveras dans « Mes séances enregistrées » pour la refaire.' : 'Sans l\'enregistrer, elle reste dans l\'historique. Tu pourras l\'enregistrer plus tard.'}</div>
    </div>
    ${exos}
    <textarea rows="2" placeholder="Commentaire sur la séance (ressenti, énergie…)" onchange="slComSeance(this.value)" style="width:100%;margin-bottom:8px;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);box-sizing:border-box;">${esc(d.com || '')}</textarea>
    <button class="btn-secondary" style="width:100%;margin-bottom:8px;" onclick="slAjouterExo()">➕ Ajouter un exercice</button>
    ${_slEditId
      ? `<button class="btn-primary" id="slFinBtn" onclick="slEnregistrerModif()">💾 Enregistrer les modifications</button>
    <button onclick="slAbandonner()" style="width:100%;margin-top:8px;background:none;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Annuler les modifications</button>`
      : `<button class="btn-primary" id="slFinBtn" style="width:100%;" onclick="slTerminer()" ${nbOk ? '' : 'disabled'}>✅ Terminer la séance</button>
    <button onclick="slAbandonner()" style="width:100%;margin-top:8px;background:none;border:none;color:#8892a4;font-size:13px;cursor:pointer;">Abandonner cette séance</button>`}
  </div>${renderNavBar('training')}</div>`;
}

function slComExo(i, v) { const d = _slDraft(); if (d) { d.exos[i].com = v.trim(); _slSave(d); } }
function slComSeance(v) { const d = _slDraft(); if (d) { d.com = v.trim(); _slSave(d); } }
function slNom(v) { const d = _slDraft(); if (d) { d.nom = v.trim(); _slSave(d); } }
function slChamp(i, j, f, v, el) {
  const d = _slDraft(); if (!d) return;
  const n = parseFloat(String(v).replace(',', '.'));
  const s = d.exos[i].series[j];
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
  if (!s.ok && (!(s.charge > 0) || !(s.reps > 0))) { showToast('Renseigne les reps et les kg avant de valider.', '#f0a500'); return; }
  s.ok = !s.ok; _slSave(d); setPage('seance-libre');
  if (s.ok && !_slEditId) _slNiveaux(d, i, j);
}
// XP par muscle : compare les niveaux avec / sans cette série (séries déjà validées de la séance incluses)
async function _slNiveaux(d, i, j) {
  if (typeof _pcNvCharger !== 'function') return;
  const nv = await _pcNvCharger(); if (!nv) return;
  const sets = (sans) => { const r = []; d.exos.forEach((ex, a) => ex.series.forEach((x, b) => { if (x.ok && !(sans && a === i && b === j)) r.push({ exercice_id: ex.exId, exercice_nom: ex.nom, charge: x.charge, reps: x.reps, rir: x.rir, date: d.date }); })); return r; };
  nv.libresLive = sets(true); const avant = nvCalculer(nv, null, nv.poids, nv.sexe);
  nv.libresLive = sets(false); const apres = nvCalculer(nv, null, nv.poids, nv.sexe);
  nv.libresLive = []; _pcNvAnnoncer(avant, apres);
}
async function slAjouterExo() {
  if (typeof _pcChargerExercicesLib === 'function') await _pcChargerExercicesLib();
  const ov = document.createElement('div');
  ov.id = 'slPicker';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:1000;display:flex;align-items:flex-end;';
  ov.innerHTML = `<div style="background:#151a28;border-radius:20px 20px 0 0;width:100%;height:60vh;max-height:80vh;display:flex;flex-direction:column;margin:0 auto;max-width:520px;">
    <div style="padding:16px 20px 8px;font-size:16px;font-weight:700;color:#fff;">➕ Ajouter un exercice</div>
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
  const items = (q ? (_pcExercicesLib || []).filter(e => rechercheCorrespond(e.nom, q)) : (_pcExercicesLib || [])).slice(0, 40);
  list.innerHTML = items.map(e => `<div onclick="slChoisirExo(${e.id})" style="padding:11px 12px;border-bottom:1px solid #1e2235;cursor:pointer;font-size:14px;color:#e8eaf0;">${esc(e.nom)}${e.groupe_musculaire ? `<span style="font-size:11px;color:#8892a4;margin-left:6px;">${esc(e.groupe_musculaire)}</span>` : ''}</div>`).join('')
    + (q && !(_pcExercicesLib || []).some(e => normRecherche(e.nom) === normRecherche(q)) ? `<div onclick="slChoisirExo(null)" style="padding:12px;font-size:13px;color:#378ADD;cursor:pointer;">➕ Utiliser « ${esc(q)} »</div>` : '');
}
function slChoisirExo(id) {
  const lib = id ? (_pcExercicesLib || []).find(e => e.id === id) : null;
  const nom = lib ? lib.nom : (document.getElementById('slSearch')?.value || '').trim();
  if (!nom) return;
  document.getElementById('slPicker')?.remove();
  const d = _slDraft();
  // Pré-rempli avec la dernière fois (toutes sources) : on sait tout de suite où se situer — rien n'est validé tant qu'on ne coche pas ✓
  const last = _hxDerniere(nom, { avant: d.date, exclure: _slEditId ? 'l' + _slEditId : null });
  const series = last ? last.sets.map(x => ({ charge: x.charge, reps: x.reps, rir: null, ok: false, pre: { reps: true, charge: true } })) : [{ charge: null, reps: null, rir: null, ok: false }];
  d.exos.push({ nom, exId: lib ? lib.id : null, series });
  _slSave(d); setPage('seance-libre');
}
function slAbandonner() {
  if (_slEditId) { if (!confirm('Annuler les modifications ?')) return; _slSave(null); _slEditId = null; slOuvrirHisto(); return; }
  if (!confirm('Abandonner cette séance ? Rien ne sera enregistré.')) return;
  _slSave(null); slRetour();
}

// ── Modifier une séance passée : on la recharge dans l'éditeur (séries déjà validées), on ajoute/retire des exos ou séries ──
function slModifier(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  const parExo = {};
  (src.client_seances_libres_series || []).slice().sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => {
    const e = (parExo[x.ordre_exo] = parExo[x.ordre_exo] || { nom: x.exercice_nom, exId: x.exercice_id, com: '', series: [] });
    if (x.commentaire && !e.com) e.com = x.commentaire;
    e.series.push({ charge: x.charge, reps: x.reps, rir: x.rir, ok: true });
  });
  _slEditId = id;
  _slSave({ editId: id, nom: src.nom, date: src.date, debut: Date.now(), com: src.commentaire || '', exos: Object.values(parExo) });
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
    const nom = _slNomFinal(d);
    const r1 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres?id=eq.${sid}`, { method: 'PATCH', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ nom, commentaire: d.com || null }) });
    if (!r1.ok) throw new Error('séance non mise à jour');
    // Nouvelles séries d'abord, puis suppression des anciennes : jamais de séance vide si le réseau coupe au milieu
    const r0 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series?seance_id=eq.${sid}&select=id`, { headers: supaHeaders() });
    const anciens = r0.ok ? (await r0.json()).map(x => x.id) : [];
    const r2 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(rows) });
    if (!r2.ok) throw new Error('séries non enregistrées — ' + (await r2.text()).slice(0, 160));
    if (anciens.length) await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series?id=in.(${anciens.join(',')})`, { method: 'DELETE', headers: supaHeaders() });
    await _hcRemplacerLibre(sid, rows, d.date, nom);
    _slSave(null); _slEditId = null;
    if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
    _hxInvalider();
    showToast('✅ Séance modifiée', '#1D9E75');
    await slOuvrirHisto();
  } catch (e) {
    showToast('Erreur : ' + e.message, '#c0392b');
    if (btn) { btn.disabled = false; btn.textContent = '💾 Enregistrer les modifications'; }
  }
}

async function slTerminer() {
  const d = _slDraft(); if (!d) return;
  const btn = document.getElementById('slFinBtn'); if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const clientId = getClient();
    const nom = _slNomFinal(d);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=representation' }),
      body: JSON.stringify(Object.assign({ client_id: clientId, nom, date: d.date, duree_min: Math.max(1, Math.round((Date.now() - d.debut) / 60000)) }, d.com ? { commentaire: d.com } : {})) });
    if (!res.ok) throw new Error('enregistrement impossible (SQL exécuté ?)');
    const sid = (await res.json())[0].id;
    // Récap : niveaux avant / après cette séance (calculé ici, le DB ne contient pas encore la séance dans le cache)
    let recap = null;
    try {
      const nv = await _pcNvCharger();
      if (nv) {
        const live = []; d.exos.forEach(ex => ex.series.forEach(x => { if (x.ok) live.push({ exercice_id: ex.exId, exercice_nom: ex.nom, charge: x.charge, reps: x.reps, rir: x.rir, date: d.date }); }));
        nv.libresLive = []; const av = nvCalculer(nv, null, nv.poids, nv.sexe);
        nv.libresLive = live; const ap = nvCalculer(nv, null, nv.poids, nv.sexe); nv.libresLive = [];
        const muscles = Object.keys(ap.zones).filter(z => ap.zones[z].niv > (av.zones[z] ? av.zones[z].niv : 0) + 0.01).map(z => ({ zone: z, de: av.zones[z] ? av.zones[z].niv : 1, vers: ap.zones[z].niv }));
        const records = _nvRecords(av, ap);
        if (muscles.length || records.length) recap = { muscles, records };
      }
    } catch (e) {}
    const rows = [];
    d.exos.forEach((ex, i) => ex.series.forEach((s, j) => { if (s.ok) rows.push(Object.assign({ seance_id: sid, exercice_id: ex.exId, exercice_nom: ex.nom, ordre_exo: i, numero_serie: j + 1, charge: s.charge, reps: s.reps, rir: s.rir, valide: true, commentaire: (ex.com && !rows.some(r => r.ordre_exo === i)) ? ex.com : null })); }));
    const r2 = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres_series`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify(rows) });
    if (r2.ok) _hcRemplacerLibre(sid, rows, d.date, nom);
    if (!r2.ok) { const txt = await r2.text(); try { await fetch(`${SUPABASE_URL}/rest/v1/client_seances_libres?id=eq.${sid}`, { method: 'DELETE', headers: supaHeaders() }); } catch (e) {} throw new Error('séries non enregistrées — ' + txt.slice(0, 160)); }
    // Séance du jour comptée (une fois par jour) — mêmes règles que pcValiderSeance
    let xp = 0, msg = '';
    try {
      const { id, jours } = await _supaBilanNonEnvoye(clientId);
      const idx = _jourIdxAujourdhui(), j = jours[idx] || {};
      if (j.seance_validee) msg = 'Séance enregistrée (la séance du jour était déjà comptée).';
      else {
        jours[idx] = { ...j, training: true, seance_validee: true };
        if (await _supaPatchJoursBilan(id, jours)) xp = await _supaIncrementerXpTotal(clientId, XP_SEANCE_VALIDEE);
        else msg = 'Séance enregistrée, mais bilan déjà envoyé : non comptée dans le suivi hebdo.';
      }
    } catch (e) { msg = 'Séance enregistrée, comptage du jour impossible.'; }
    _slSave(null);
    if (typeof rafraichirProgressionEtDeblocages === 'function') rafraichirProgressionEtDeblocages();
    _slHisto = null; _hxInvalider(); if (typeof _pcNvData !== 'undefined') _pcNvPromise = null;
    await slOuvrirHisto(); // le flash est ajouté APRÈS le changement de page (setPage remplace tout le body)
    if (msg) showToast(msg, '#f0a500'); else if (typeof _pcFlashSeanceValidee === 'function') _pcFlashSeanceValidee(xp);
    if (recap && typeof nvAnimRecap === 'function') setTimeout(() => nvAnimRecap(recap), msg ? 300 : 2600);
  } catch (e) {
    showToast('Erreur : ' + e.message, '#c0392b');
    if (btn) { btn.disabled = false; btn.textContent = '✅ Terminer la séance'; }
  }
}

async function slOuvrirHisto() {
  _slSub = 'historique'; _slOuverte = null; _slErreur = false; setPage('seance-libre');
  const cid = encodeURIComponent(getClient());
  const get = async q => { const r = await fetch(`${SUPABASE_URL}/rest/v1/${q}`, { headers: supaHeaders() }); if (!r.ok) throw new Error('lecture impossible'); return r.json(); };
  try {
    const [libres, anciennes] = await Promise.all([
      get(`client_seances_libres?client_id=eq.${cid}&order=date.desc,id.desc&limit=300&select=*,client_seances_libres_series(*)`),
      get(`client_seances_perso?client_id=eq.${cid}&select=id,nom,client_exercices_perso(nom,ordre,client_logs_perso(date,numero_serie,charge,reps,rir,commentaire))`).catch(() => [])
    ]);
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
    const k = _slNorm(s.nom); if (parNom[k]) parNom[k].fois++; else parNom[k] = { s, fois: 1 };
  });
  return Object.values(parNom);
}
function slToggleHisto(id) { _slOuverte = _slOuverte === id ? null : id; setPage('seance-libre'); }
function slVoirTout() { _slToutVoir = true; setPage('seance-libre'); }
// Nouvelle séance du jour pré-remplie avec les exercices, séries, reps et kg d'une séance passée (rien n'est validé)
function slRefaire(id) {
  const src = (_slHisto || []).find(x => String(x.id) === String(id)); if (!src) return;
  _slEditId = null;
  if (_slEnCours() && !confirm('Tu as une séance en cours. La remplacer par celle-ci ?')) return;
  const parExo = {};
  (src.client_seances_libres_series || []).slice().sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => {
    const e = (parExo[x.ordre_exo] = parExo[x.ordre_exo] || { nom: x.exercice_nom, exId: x.exercice_id, series: [] });
    e.series.push({ charge: x.charge, reps: x.reps, rir: null, ok: false, pre: { reps: true, charge: true } }); // grisé tant que non validé, RIR à noter le jour même
  });
  _slSave({ nom: _slSansNom(src.nom) ? '' : src.nom, date: _slIso(), debut: Date.now(), exos: Object.values(parExo) });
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
  const cours = _slEnCours(), histo = _slHisto || [];
  const titre = x => `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:18px 0 8px;">${x}</div>`;
  const refaire = _slARefaire().map(({ s, fois }) => {
    const nb = new Set((s.client_seances_libres_series || []).map(x => x.ordre_exo)).size;
    return `<div class="card" style="padding:10px;margin-bottom:8px;display:flex;align-items:center;gap:10px;">
      <div style="flex:1;min-width:0;"><div style="font-size:14px;font-weight:600;">${esc(s.nom)}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px;">${nb} exercice${nb > 1 ? 's' : ''} · faite ${fois} fois · dernière ${s.date.split('-').reverse().join('/')}</div></div>
      <button class="btn-secondary" onclick="slRefaire('${s.id}')" style="width:auto;padding:8px 12px;flex-shrink:0;">🔁 Refaire</button></div>`;
  }).join('');
  const liste = (_slToutVoir ? histo : histo.slice(0, 15)).map(s => {
    const ser = s.client_seances_libres_series || [];
    const ton = ser.reduce((a, x) => a + (x.charge || 0) * (x.reps || 0), 0);
    const nbExo = new Set(ser.map(x => x.ordre_exo)).size;
    let detail = '';
    if (_slOuverte === String(s.id)) {
      const parExo = {};
      ser.sort((a, b) => a.ordre_exo - b.ordre_exo || a.numero_serie - b.numero_serie).forEach(x => (parExo[x.ordre_exo] = parExo[x.ordre_exo] || { nom: x.exercice_nom, l: [] }).l.push(x));
      detail = Object.values(parExo).map(e => `<div style="margin-top:8px;"><div style="font-size:13px;font-weight:600;">${esc(e.nom)}</div><div style="font-size:12px;color:var(--muted);">${e.l.map(x => `${x.reps || '?'}×${x.charge || '?'} kg`).join(' · ')}</div>${(e.l.find(x => x.commentaire) || {}).commentaire ? `<div style="font-size:12px;font-style:italic;margin-top:2px;">${esc(e.l.find(x => x.commentaire).commentaire)}</div>` : ''}</div>`).join('')
        + (s.commentaire ? `<div style="margin-top:10px;font-size:12px;font-style:italic;">${esc(s.commentaire)}</div>` : '')
        + (s.ancienne || !_slSansNom(s.nom) ? '' : `<button class="btn-secondary" onclick="event.stopPropagation();slGarderHisto(${s.id})" style="margin-top:10px;width:100%;">☆ Enregistrer la séance</button>`)
        + (s.ancienne ? '' : `<button class="btn-secondary" onclick="event.stopPropagation();slModifier(${s.id})" style="margin-top:10px;width:100%;">✏️ Modifier / ajouter des exercices</button>`)
        + `<button class="btn-primary" onclick="event.stopPropagation();slRefaire('${s.id}')" style="margin-top:8px;">🔁 Refaire cette séance</button>`
        + (s.ancienne ? '' : `<button onclick="event.stopPropagation();slSupprimerHisto(${s.id})" style="margin-top:10px;background:none;border:none;color:#c0392b;font-size:12px;cursor:pointer;">Supprimer</button>`);
    }
    return `<div class="card" style="padding:10px;margin-bottom:8px;cursor:pointer;" onclick="slToggleHisto('${s.id}')">
      <div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:600;">${_slSansNom(s.nom) ? '' : '★ '}${esc(s.nom)}</div><div style="font-size:12px;color:var(--muted);">${s.date.split('-').reverse().join('/')}</div></div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px;">${nbExo} exercice${nbExo > 1 ? 's' : ''} · ${ser.length} série${ser.length > 1 ? 's' : ''} · ${Math.round(ton)} kg${s.duree_min ? ' · ' + s.duree_min + ' min' : ''}</div>${detail}</div>`;
  }).join('');
  return `<div id="app"><div class="page">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-top:calc(env(safe-area-inset-top) + 14px);">
      <button class="btn-secondary" onclick="setPage('programme-client')" style="width:auto;padding:8px 12px;">←</button>
      <div style="flex:1;font-size:17px;font-weight:700;">Mes séances perso</div>
      <button class="btn-secondary" onclick="slOuvrirProgression()" aria-label="Progression par exercice" style="width:auto;padding:8px 12px;">📈</button></div>
    <button class="btn-primary" onclick="slCreer()" style="width:100%;">${cours ? '▶️ Reprendre ma séance en cours' + (_slGarde(cours) ? ' · ' + esc(_slNomFinal(cours)) : '') : '➕ Créer une séance'}</button>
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
function _hcLigne(source, ref, nom, seanceNom, serie, log, date) {
  return { client_id: getClient(), date: date || _slIso(), exercice_nom: nom, seance_nom: seanceNom || null, numero_serie: serie,
    charge: log.charge == null || log.charge === '' ? null : +log.charge, reps: log.reps == null || log.reps === '' ? null : +log.reps,
    rir: log.rir == null || log.rir === '' ? null : String(log.rir), source, source_ref: ref, updated_at: new Date().toISOString() };
}
function _hcPost(rows) {
  return fetch(`${SUPABASE_URL}/rest/v1/historique_charges?on_conflict=client_id,source_ref,numero_serie`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal,resolution=merge-duplicates' }), body: JSON.stringify(rows) }).catch(() => {});
}
function _hcEnregistrer(source, ref, nom, seanceNom, serie, log, date) {
  if (!nom) return;
  const ligne = _hcLigne(source, ref, nom, seanceNom, serie, log, date);
  const k = ref + '|' + serie;
  _hcQueues[k] = (_hcQueues[k] || Promise.resolve()).then(() => _hcPost([ligne]));
}
// Remplace toutes les séries d'une séance libre dans l'historique (après Terminer ou Modifier)
async function _hcRemplacerLibre(sid, rows, date, seanceNom) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${encodeURIComponent(getClient())}&source_ref=like.${encodeURIComponent('l' + sid + '|*')}`, { method: 'DELETE', headers: supaHeaders() });
    if (rows.length) await _hcPost(rows.map(r => _hcLigne('libre', 'l' + sid + '|' + r.ordre_exo, r.exercice_nom, seanceNom, r.numero_serie, r, date)));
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
      for (let off = 0; off < 100000; off += 1000) {
        const r = await fetch(`${SUPABASE_URL}/rest/v1/historique_charges?client_id=eq.${cid}&reps=gt.0&select=date,exercice_nom,seance_nom,numero_serie,charge,reps,rir,source,source_ref&order=date.desc,id.desc&limit=1000&offset=${off}`, { headers: supaHeaders() });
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
      const ss = (e.sessions[key] = e.sessions[key] || { key, date, src, seance: seanceNom, sets: [] });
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
const _hxSrc = { libre: '📓 Perso', perso: '📓 Perso', prog: '📋 Programme' };
function _hxHtml(nom, opts) {
  const ss = _hxDerniere(nom, opts); if (!ss) return '';
  return `<div style="font-size:11.5px;color:#8892a4;background:#378ADD12;border:1px solid #378ADD33;border-radius:8px;padding:5px 8px;margin-top:6px;">
    <span style="color:#378ADD;font-weight:700;">↩ Dernière fois</span> · ${ss.date.split('-').reverse().slice(0, 2).join('/')} · ${_hxSrc[ss.src] || ''}<br>
    <span style="color:var(--text);font-weight:600;">${ss.sets.map(x => `${_slFmt(x.reps)}×${_slFmt(x.charge)}${x.charge != null ? 'kg' : ''}`).join(' · ')}</span></div>`;
}

let _slProg = null, _slProgExo = null, _slProgRetour = null;
async function slOuvrirProgression(retour) {
  _slProgRetour = retour || (_slSub === 'historique' ? 'historique' : 'programme');
  _slSub = 'progression'; _slProgExo = null; _slProg = null; _hxInvalider(); setPage('seance-libre');
  const map = await _hxCharger();
  _slProg = Object.values(map).sort((a, b) => a.last < b.last ? 1 : -1);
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
      <div style="flex:1;font-size:17px;font-weight:700;">${titre}</div></div>`;
  if (_slProg === null) return `<div id="app"><div class="page">${head('Progression par exercice')}<div class="spinner" style="margin:30px auto;"></div></div>${renderNavBar('training')}</div>`;
  const ex = _slProgExo != null ? _slProg[_slProgExo] : null;
  if (!ex) {
    const liste = _slProg.map((e, i) => {
      const ss = e.sessions, l = ss[ss.length - 1], f = ss[0];
      const delta = ss.length > 1 && f.e1rm > 0 ? Math.round((l.e1rm - f.e1rm) / f.e1rm * 100) : null;
      return `<div class="card" data-n="${esc(_slNorm(e.nom))}" style="padding:10px 12px;margin-bottom:6px;cursor:pointer;" onclick="slProgOuvrirExo(${i})">
        <div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:14px;font-weight:600;">${esc(e.nom)}</div>
        ${delta != null ? `<div style="font-size:12px;font-weight:700;color:${delta > 0 ? '#1D9E75' : delta < 0 ? '#e05555' : 'var(--muted)'};">${delta > 0 ? '+' : ''}${delta}%</div>` : ''}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px;">${ss.length} séance${ss.length > 1 ? 's' : ''} · dernière ${l.date.split('-').reverse().join('/')} · ${l.top ? _slFmt(l.top.charge) + ' kg × ' + _slFmt(l.top.reps) : ''}</div></div>`;
    }).join('');
    return `<div id="app"><div class="page">${head('Progression par exercice')}
      <input type="text" placeholder="Chercher un exercice…" oninput="_slProgFiltrer(this.value)" style="width:100%;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--border);background:#0f1117;color:var(--text);margin-bottom:10px;box-sizing:border-box;">
      <div style="font-size:11px;color:var(--muted);margin-bottom:8px;">Toutes tes séances confondues (perso et programme). % = évolution du 1RM estimé entre la première et la dernière séance.</div>
      <div id="slProgListe">${liste || '<div style="text-align:center;color:var(--muted);padding:30px;">Aucune série enregistrée pour l\'instant.</div>'}</div>
    </div>${renderNavBar('training')}</div>`;
  }
  const ss = ex.sessions;
  const best = ss.reduce((b, x) => x.e1rm > b.e1rm ? x : b, ss[0]);
  const maxC = ss.reduce((b, x) => (x.top && (x.top.charge || 0) > (b.top ? b.top.charge || 0 : 0)) ? x : b, ss[0]);
  // Graphe 1RM estimé
  let chart = '';
  const pts = ss.filter(x => x.e1rm > 0);
  if (pts.length > 1) {
    const W = 320, H = 140, P = 24;
    const vs = pts.map(x => x.e1rm), mn = Math.min(...vs), mx = Math.max(...vs), rg = (mx - mn) || 1;
    const xy = pts.map((x, i) => [P + i * (W - 2 * P) / (pts.length - 1), H - P - (x.e1rm - mn) / rg * (H - 2 * P)]);
    chart = `<div class="card" style="padding:10px;margin-bottom:8px;"><div style="font-size:12px;color:var(--muted);margin-bottom:4px;">1RM estimé (kg)</div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;">
        <polyline points="${xy.map(p => p.join(',')).join(' ')}" fill="none" stroke="#378ADD" stroke-width="2"/>
        ${xy.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#378ADD"/>`).join('')}
        <text x="${P}" y="12" font-size="10" fill="#8892a4">${_slFmt(mx)}</text><text x="${P}" y="${H - 6}" font-size="10" fill="#8892a4">${_slFmt(mn)}</text>
        <text x="${W - P}" y="${H - 6}" font-size="10" fill="#8892a4" text-anchor="end">${pts[pts.length - 1].date.split('-').reverse().slice(0, 2).join('/')}</text>
        <text x="${P + 30}" y="${H - 6}" font-size="10" fill="#8892a4">${pts[0].date.split('-').reverse().slice(0, 2).join('/')}</text>
      </svg></div>`;
  }
  const lignes = ss.slice().reverse().map(x => `<div class="card" style="padding:9px 12px;margin-bottom:6px;">
      <div style="display:flex;justify-content:space-between;gap:8px;"><div style="font-size:13px;font-weight:600;">${x.date.split('-').reverse().join('/')}</div>
      <div style="font-size:11px;color:var(--muted);">${_hxSrc[x.src] || ''} · ${esc(x.seance || '')}</div></div>
      <div style="font-size:12px;margin-top:3px;">${x.sets.map(s => `${_slFmt(s.reps)}×${_slFmt(s.charge)}`).join(' · ')}</div>
      <div style="font-size:11px;color:var(--muted);margin-top:2px;">1RM est. ${_slFmt(x.e1rm)} kg · ${Math.round(x.ton)} kg soulevés</div></div>`).join('');
  return `<div id="app"><div class="page">${head(esc(ex.nom))}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
      <div class="card" style="padding:10px;margin:0;"><div style="font-size:11px;color:var(--muted);">Record 1RM estimé</div><div style="font-size:17px;font-weight:700;">${_slFmt(best.e1rm)} kg</div><div style="font-size:11px;color:var(--muted);">${best.date.split('-').reverse().join('/')}</div></div>
      <div class="card" style="padding:10px;margin:0;"><div style="font-size:11px;color:var(--muted);">Charge max</div><div style="font-size:17px;font-weight:700;">${maxC.top ? _slFmt(maxC.top.charge) + ' kg × ' + _slFmt(maxC.top.reps) : '—'}</div><div style="font-size:11px;color:var(--muted);">${maxC.date.split('-').reverse().join('/')}</div></div>
    </div>
    ${chart}${lignes}
  </div>${renderNavBar('training')}</div>`;
}
