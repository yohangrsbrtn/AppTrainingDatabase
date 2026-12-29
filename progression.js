// ── Progression page ──────────────────────────────────────────────────

// Nombre de semaines écoulées depuis le début du coaching (client_profils
// .date_debut) — sert de dénominateur aux jauges séances/bilans, à la
// place du nombre de bilans qui existent en base (incomplet si des
// semaines n'ont pas de bilan créé, par ex. pendant la migration).
function _semainesDepuisDebut(dateDebutStr) {
  if (!dateDebutStr) return 0;
  const debut = new Date(dateDebutStr);
  if (isNaN(debut)) return 0;
  const jours = Math.floor((new Date() - debut) / 86400000);
  return Math.max(1, Math.ceil((jours + 1) / 7));
}

function getTierColors(tier) {
  switch(tier) {
    case 'bronze':     return {c1:'#d08040', c2:'#6a3010', bar:'linear-gradient(90deg,#6a3010,#d08040,#e8b060)'};
    case 'argent':     return {c1:'#c0c0c0', c2:'#585858', bar:'linear-gradient(90deg,#606060,#d0d0d0,#b0b0b0)'};
    case 'or':         return {c1:'#d4a820', c2:'#7a5000', bar:'linear-gradient(90deg,#7a5000,#d4a820,#f0d040)'};
    case 'platine':    return {c1:'#9090e8', c2:'#282870', bar:'linear-gradient(90deg,#282870,#9090e8,#b0b0ff)'};
    case 'diamant':    return {c1:'#00c8e8', c2:'#004860', bar:'linear-gradient(90deg,#004860,#00c8e8,#60e0ff)'};
    case 'legendaire': return {c1:'#c040e0', c2:'#500080', bar:'linear-gradient(90deg,#500080,#c040e0,#e060ff)'};
    default:           return {c1:'#a8b0c8', c2:'#404858', bar:'linear-gradient(90deg,#808898,#c0c8d8,#a8b0c8)'};
  }
}

async function chargerProgressionSupabase() {
  const clientId = getClient();
  const [profilRes, bilansRes, progRes, historique] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/client_profils?client_id=eq.${encodeURIComponent(clientId)}`, { headers: supaHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/bilans?client_id=eq.${encodeURIComponent(clientId)}&order=created_at.asc`, { headers: supaHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/client_progression?client_id=eq.${encodeURIComponent(clientId)}`, { headers: supaHeaders() }),
    chargerSeancesCibleHistorique(clientId).catch(()=>[])
  ]);
  const [profils, bilans, progRows] = await Promise.all([profilRes.json(), bilansRes.json(), progRes.ok ? progRes.json() : Promise.resolve([])]);
  const profil  = profils[0]  || {};
  const progRow = progRows[0] || {};

  // ── Économie XP : xp_total est un compteur stocké (client_progression),
  // incrémenté UNIQUEMENT côté serveur au moment de l'envoi d'un bilan
  // (voir _crediterXpBilanEnvoye dans bilan.js), avec dédoublonnage via
  // bilans.xp_credite — jamais recalculé/écrasé ici. C'est la seule source
  // de vérité pour l'XP et le niveau. Les stats ci-dessous (séances,
  // assiduité, historique) restent en revanche recalculées en live depuis
  // les bilans, ce sont de simples agrégats d'affichage, pas des compteurs.
  const xpTotal = progRow.xp_total || 0;

  const bilansValidies = bilans.filter(b => b.envoye_coach && b.date_validation).length;
  let seancesValidees = 0, pasTotalBilans = 0;
  const historiqueXP = [];

  // Les bilans migrés depuis GAS gardent leur vraie date_validation d'origine, souvent
  // bien antérieure à date_creation_compte (première connexion réelle sur cette app) —
  // leurs pas ne doivent pas gonfler "Pas cumulés" ici, un stat propre à cette app.
  // date_validation seule (jamais created_at, qui n'est que la date d'insertion
  // technique de la migration) ; un bilan sans date_validation (le bilan en cours,
  // jamais migré) est toujours compté.
  const dateCreationCompte = profil.date_creation_compte ? new Date(profil.date_creation_compte) : null;

  bilans.forEach(b => {
    const jours = b.jours || [];
    const dateBilan = b.date_validation ? new Date(b.date_validation) : null;
    const antérieurAuCompte = dateCreationCompte && dateBilan && !isNaN(dateBilan) && dateBilan < dateCreationCompte;
    if (!antérieurAuCompte) {
      pasTotalBilans += jours.reduce((s, j) => s + (j.steps || 0), 0);
    }
    if (b.envoye_coach && b.date_validation) {
      seancesValidees += jours.filter(j => j.training).length;
      if (b.xp_credite > 0) {
        historiqueXP.unshift({ type: 'bilan', semaine: b.semaine_label || '', xp: b.xp_credite, ts: b.date_validation || '' });
      }
    }
  });
  historiqueXP.splice(5);

  // Le Raccourci iOS (HealthKit) POST directement pas_total sur
  // client_progression — indépendant des bilans, jamais un compteur
  // incrémenté par un bouton buggé. Math.max reste donc légitime ici (la
  // plus grande source gagne), contrairement à xp_total.
  const pasTotal = Math.max(pasTotalBilans, progRow.pas_total || 0);

  const niveau = _niveauDepuisXp(xpTotal);
  const niveauMaxAtteint = false;
  const xpDebutNiveau = _xpPourNiveau(niveau);
  const xpFinNiveau = _xpPourNiveau(niveau + 1);
  const xpManquant = xpFinNiveau - xpTotal;
  const pct = Math.round((xpTotal - xpDebutNiveau) / (xpFinNiveau - xpDebutNiveau) * 100);

  // 4 = ancien comportement par défaut tant que le coach n'a pas encore
  // assigné d'objectif séances/semaine (client_profils.seances_cible).
  const nbSemaines = _semainesDepuisDebut(profil.date_debut_suivi || profil.date_debut) || bilans.length || 1;
  const seancesCible = profil.seances_cible || 4;
  const seancesAttendues = _seancesAttenduesHistorise(historique, profil.date_debut_suivi || profil.date_debut, nbSemaines, seancesCible);
  const bilansAttendus = nbSemaines;
  const pctSeances = seancesAttendues > 0 ? Math.min(100, Math.round(seancesValidees / seancesAttendues * 100)) : 0;
  const pctBilans = bilansAttendus > 0 ? Math.min(100, Math.round(bilansValidies / bilansAttendus * 100)) : 0;
  const assiduiteGlobale = Math.round((pctSeances + pctBilans) / 2);

  const titreActif = progRow.titre_actif || null;
  const seenTitres = progRow.seen_titres || 0;

  return {
    nom: [profil.prenom, profil.nom].filter(Boolean).join(' ') || clientId,
    niveau, pct, xpTotal, xpManquant, niveauMaxAtteint,
    seancesValidees, seancesAttendues, pctSeances,
    bilansValidies, bilansAttendus, pctBilans,
    assiduiteGlobale, pasTotal,
    historiqueXP, titreActif, seenTitres
  };
}

async function _upsertProgressionSupabase(fields) {
  const clientId = getClient();
  await fetch(`${SUPABASE_URL}/rest/v1/client_progression?on_conflict=client_id`, {
    method: 'POST',
    headers: supaHeaders({ Prefer: 'return=minimal,resolution=merge-duplicates' }),
    body: JSON.stringify({ client_id: clientId, ...fields, updated_at: new Date().toISOString() })
  }).catch(() => {});
}

function sauvegarderTitreActifSupabase(titreId) {
  return _upsertProgressionSupabase({ titre_actif: titreId || null });
}

function sauvegarderSeenTitresSupabase(count) {
  return _upsertProgressionSupabase({ seen_titres: count });
}

async function loadProgression() {
  showLoadingOverlay('Chargement…');
  try {
    S.data.prog = await chargerProgressionSupabase();
    hideLoadingOverlay();
    setPage('progression');
  } catch(e) { hideLoadingOverlay(); loadHomeSupabase(); }
}

// Jauge en demi-cercle (séances / bilans / assiduité) — identique au GAS
function renderGauge(pct, color, label, valide, total) {
  const r = 48, cx = 60, cy = 66;
  const totalLen = Math.PI * r;
  const dashOffset = totalLen * (1 - Math.min(pct,100)/100);
  const angle = (Math.min(pct,100)/100) * 180;
  const rad = (180 - angle) * Math.PI / 180;
  const nx = (cx + 42*Math.cos(rad)).toFixed(1);
  const ny = (cy - 42*Math.sin(rad)).toFixed(1);
  return `
  <div style="background:#161b2e;border-radius:12px;border:1px solid #1e2235;padding:14px 16px;margin-bottom:10px;display:flex;align-items:center;gap:16px;">
    <svg viewBox="0 0 120 76" width="110" height="70" style="flex-shrink:0;">
      <path d="M 12 66 A ${r} ${r} 0 0 1 108 66" fill="none" stroke="#2a3550" stroke-width="3" stroke-linecap="round"/>
      <path d="M 12 66 A ${r} ${r} 0 0 1 108 66" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"
        stroke-dasharray="${totalLen}" stroke-dashoffset="${dashOffset.toFixed(1)}"/>
      <g stroke="#5a6a90" stroke-width="1" stroke-linecap="round">
        <line x1="12" y1="66" x2="17" y2="66"/><line x1="26" y1="30" x2="30" y2="34"/>
        <line x1="60" y1="14" x2="60" y2="20"/><line x1="94" y1="30" x2="90" y2="34"/>
        <line x1="108" y1="66" x2="103" y2="66"/>
      </g>
      <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="${color}" stroke-width="1.2" stroke-linecap="round" opacity="0.8"/>
      <circle cx="${nx}" cy="${ny}" r="2.5" fill="${color}"/>
      <circle cx="${cx}" cy="${cy}" r="4" fill="#161b2e" stroke="${color}" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${cy}" r="1.5" fill="${color}"/>
      <text x="${cx}" y="${cy-12}" font-size="13" font-weight="bold" fill="#f0f2ff" text-anchor="middle">${pct}%</text>
    </svg>
    <div>
      <div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">${label}</div>
      <div style="font-size:22px;font-weight:700;color:${color};line-height:1;">${valide}${total !== '' ? ` <span style="font-size:14px;color:#8892a4;font-weight:400;">/ ${total}</span>` : ''}</div>
      <div style="font-size:11px;color:#8892a4;margin-top:4px;">depuis le début du coaching</div>
    </div>
  </div>`;
}

// Carte de personnage : chargée en différé (hors rendu synchrone de la page), mise en cache par client.
let _carteCache = null;
function _carteCardHtml(inner) {
  return inner ? `<div style="background:#161b2e;border-radius:12px;border:1px solid #1e2235;padding:12px 14px;margin-bottom:10px;">
    <div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Ma carte de compétence</div>${inner}</div>` : '';
}
async function _chargerCarteProgression() {
  const client = S.client;
  const carte = await chargerCarteClient(client);
  _carteCache = { client, html: _carteHtml(carte) };
  const el = document.getElementById('carteProgression');
  if (el && S.client === client) el.innerHTML = _carteCardHtml(_carteCache.html);
}

// ── Mon avatar : niveaux par muscle (module partagé niveaux.js) ─────────────
// Phase de test : visible uniquement pour le compte du coach (yohanp) et, en vue client, quand le coach consulte l'app.
// Pour l'ouvrir à tous les clients : vider NV_COMPTES_AUTORISES ne suffit pas, il faut changer _nvAutorise().
const NV_COMPTES_AUTORISES = ['yohanp', 'perrineayot'];
let _nvCache = null;
function _nvAutorise() {
  try { if (localStorage.getItem('at_coach') === '1') return true; } catch(e) {}
  return NV_COMPTES_AUTORISES.includes(S.client);
}
function nvCalibOuvrir(i) { const el = document.getElementById('nvCal' + i); if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none'; }
async function nvCalibEnregistrer(i) {
  const nom = Object.keys(NV_ETALONS)[i], pdc = NV_ETALONS[nom].pdc;
  const c = parseFloat(document.getElementById('nvCalC' + i).value), r = parseInt(document.getElementById('nvCalR' + i).value), ri = parseFloat(document.getElementById('nvCalI' + i).value);
  if (!(r > 0) || (!pdc && !(c > 0)) || (pdc && !(c >= 0))) { alert(pdc ? 'Indique le lest (0 si poids de corps) et les reps.' : 'Indique la charge et les reps.'); return; }
  const faux = ['charge', 'reps', 'rir'].find((f, k) => !nvPossible(f, [c, r, ri][k])); if (faux) { alert(nvRefus(faux)); return; }
  const d = new Date(), jour = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  try {
    const rep = await fetch(`${SUPABASE_URL}/rest/v1/client_calibrations`, { method: 'POST', headers: supaHeaders({ Prefer: 'return=minimal' }), body: JSON.stringify({ client_id: S.client, exercice_nom: nom, charge: pdc ? (c || 0) : c, reps: r, rir: isNaN(ri) ? null : ri, date: jour }) });
    if (!rep.ok) throw new Error(await rep.text());
  } catch (e) { alert('Enregistrement impossible (SQL de calibration exécuté ?)'); return; }
  // Animation de calibration : rangs gagnés par rapport à avant la saisie (le plus haut d'abord)
  let gains = [];
  try {
    const ap = await nvChargerClient(S.client), poids = ap.poids, sexe = ap.sexe || 'H';
    const apres = nvCalculer(ap, 0, poids, sexe), avant = nvCalculer(Object.assign({}, ap, { calibrations: (ap.calibrations || []).slice(0, -1) }), 0, poids, sexe);
    gains = Object.keys(apres.zones).filter(z => apres.zones[z].niv > (avant.zones[z] ? avant.zones[z].niv : 0) + 0.01).map(z => ({ zone: z, niv: apres.zones[z].niv, avant: avant.zones[z] ? avant.zones[z].niv : 0 })).sort((a, b) => b.niv - a.niv);
    _nvCache = { client: S.client, d: ap }; _pcNvData = null; _pcNvPromise = null;
  } catch (e) { _nvCache = null; _pcNvData = null; _pcNvPromise = null; }
  _chargerNiveauxProgression();
  if (gains.length && typeof nvAnimDebloque === 'function') nvAnimDebloque({ zone: gains[0].zone, niv: gains[0].niv, titre: 'Calibré' + (gains.length > 1 ? ' · ' + gains.length + ' muscles' : ''), gros: true });
}
async function _chargerNiveauxProgression() {
  const el = document.getElementById('nvProgression');
  if (!el || !_nvAutorise() || typeof nvChargerClient !== 'function') return;
  const client = S.client;
  const rendre = () => {
    const c = _nvCache;
    if (!c || c.client !== client || !document.getElementById('nvProgression')) return;
    const poids = c.d.poids, sexe = c.d.sexe || 'H';
    const res = nvCalculer(c.d, 0, poids, sexe), avant = null;
    const zl = Object.entries(res.zones).sort((a, b) => b[1].niv - a[1].niv);
    const carte = (titre, inner) => `<div style="background:#161b2e;border-radius:12px;border:1px solid #1e2235;padding:12px 14px;margin-bottom:10px;"><div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">${titre}</div>${inner}</div>`;
    const vide = !zl.length;
    const verrouilles = Object.keys(res.verrous || {}).filter(z => !res.zones[z]);
    const ligneMuscle = ([id, d]) => `<div style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;"><span style="width:112px;">${NV_ZONE_NOM[id] || id}</span><div style="flex:1;height:7px;background:#1e2235;border-radius:4px;overflow:hidden;"><div style="width:${Math.round(nvFracPalier(d.niv) * 100)}%;height:100%;background:${nvCouleur(d.niv)};"></div></div><b style="width:84px;text-align:right;color:${nvCouleur(d.niv)};">${nvRangComplet(d.niv)}</b></div>`;
    const ligneVerrou = z => `<div style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;color:#6b7390;"><span style="width:112px;">${NV_ZONE_NOM[z] || z}</span><span style="flex:1;font-size:11.5px;">🔒 calibre : ${nvEtalonsDeZone(z).slice(0, 2).map(_nvEsc).join(' ou ')}</span></div>`;
    const etalons = Object.keys(NV_ETALONS);
    const calib = etalons.map((nom, i) => {
      if (nvDeleste(nom)) return ''; // le rang vient des séries faites, pas d'une calibration
      const e = res.exos.find(x => x.nom === nom);
      const etat = e && e.etalon ? `<b style="color:${nvCouleur(e.niv)};">${nvRangComplet(e.niv)}</b> <span style="color:#6b7390;">· ${Math.round(NV_ETALONS[nom].calibOnly ? e.calE1rm : e.bestRang)} kg estimés${e.calibre ? ' · calibré' : ''}</span>` : '<span style="color:#e8a33d;">non calibré</span>';
      const pdc = NV_ETALONS[nom].pdc;
      return `<div style="padding:9px 0;border-top:1px solid #1e2235;"><div style="display:flex;align-items:center;gap:8px;font-size:12.5px;"><div style="flex:1;"><div>${_nvEsc(NV_ETALONS[nom].label || nom)}</div>${NV_ETALONS[nom].calibOnly ? '<div style="font-size:10.5px;color:#e8a33d;">⚠️ Uniquement à la barre libre, pas à la machine</div>' : ''}<div style="font-size:11.5px;margin-top:2px;">${etat}</div></div><button onclick="nvCalibOuvrir(${i})" style="background:#1e2a4a;color:#8ec5ff;border:1px solid #2c3a58;border-radius:8px;padding:6px 11px;font-size:12px;">Calibrer</button></div>
        <div id="nvCal${i}" style="display:none;margin-top:8px;"><div style="display:flex;gap:6px;"><input id="nvCalC${i}" type="number" inputmode="decimal" placeholder="${pdc ? 'Lest kg (0 = PdC)' : 'Charge kg'}" style="flex:1;min-width:0;font-size:16px;padding:8px;background:#0e1220;color:#fff;border:1px solid #2c3a58;border-radius:8px;"><input id="nvCalR${i}" type="number" inputmode="numeric" placeholder="Reps" style="width:70px;font-size:16px;padding:8px;background:#0e1220;color:#fff;border:1px solid #2c3a58;border-radius:8px;"><input id="nvCalI${i}" type="number" inputmode="numeric" placeholder="RIR" style="width:62px;font-size:16px;padding:8px;background:#0e1220;color:#fff;border:1px solid #2c3a58;border-radius:8px;"></div>
        <button onclick="nvCalibEnregistrer(${i})" style="margin-top:7px;width:100%;background:#4fc3f7;color:#0b1020;border:0;border-radius:8px;padding:9px;font-size:13px;font-weight:700;">Enregistrer</button></div></div>`;
    }).join('');
    document.getElementById('nvProgression').innerHTML =
      carte('Mon avatar', `<div id="nvAvatar3d" style="width:100%;min-height:0;display:flex;align-items:center;justify-content:center;color:#8892a4;font-size:12px;">Chargement…</div>
        
        <div style="margin-top:8px;text-align:center;">${nvLegendeHtml()}</div>
        ${poids ? '' : '<div style="margin-top:8px;font-size:11.5px;color:#e8a33d;text-align:center;">Renseigne ton poids dans Mensurations pour débloquer les rangs sur les exercices à la barre.</div>'}`) +
      carte('Mes régions du corps', nvRadarSvg(res, null, 0)) +
      ((zl.length || verrouilles.length) ? carte('Mes niveaux par muscle', zl.map(ligneMuscle).join('') + verrouilles.map(ligneVerrou).join('')) : '') +
      (S.client === 'yohanp' ? carte('Labo', `<button class="sp-seul" onclick="nvLabOuvrir()" style="width:100%;background:#1e2a4a;color:#8ec5ff;border:1px solid #2c3a58;border-radius:10px;padding:11px;font-size:14px;">${_emo('🧪 ')}Tester les animations</button>`) : '') +
      carte('Calibration', `<div style="font-size:11.5px;color:#8892a4;margin-bottom:4px;">Indique ta meilleure série récente sur ces exercices de base : c'est elle qui fixe le rang de tes muscles. Les machines et l'isolation le font ensuite monter. Recalibre quand tu veux.</div>${calib}`);
    nvAvatarMonter(document.getElementById('nvAvatar3d'), res, avant, { cliquable: false });
  };
  if (_nvCache && _nvCache.client === client) { rendre(); return; }
  el.innerHTML = '<div style="padding:18px;text-align:center;color:#8892a4;font-size:12px;">Calcul de ton avatar…</div>';
  try { _nvCache = { client, d: await nvChargerClient(client) }; rendre(); }
  catch(e) { el.innerHTML = ''; }
}

function renderProgressionPage() {
  setTimeout(_chargerNiveauxProgression, 0);
  setTimeout(_chargerCarteProgression, 0);
  const p = S.data.prog || {};
  const niveau = p.niveau || 1;
  const tier = niveauToTier(niveau);
  const tc = getTierColors(tier);
  const sz = tier === 'legendaire' ? 62 : tier === 'diamant' ? 56 : tier === 'platine' ? 50 : 44;
  const xpPct = p.pct || 0;
  const xpTotal = p.xpTotal || 0;
  const xpManquant = p.xpManquant != null ? p.xpManquant : 10;

  const titreId = p.titreActif || ((() => { try { return localStorage.getItem('titreActif_' + S.client) || null; } catch(e) { return null; } })());
  const titreDef = titreId && typeof TITRES_DEF !== 'undefined' ? TITRES_DEF.find(t => t.id === titreId) : null;
  const titreHtml = titreDef ? renderTitrePill(titreDef, false) : '';

  // ── Pas cumulés : progression vers le prochain palier (150k/300k/600k/1M)
  const ptRaw = Math.round(p.pasTotal || 0);
  const ptFmt = ptRaw.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const seuilsPas = [150000, 300000, 600000, 1000000];
  const nextSeuil = seuilsPas.find(s => s > ptRaw);
  const pctPas = nextSeuil ? Math.min(100, Math.round(ptRaw / nextSeuil * 100)) : 100;
  const nextSeuilFmt = nextSeuil ? nextSeuil.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : null;
  const pasHtml = `<div style="background:#161b2e;border-radius:12px;border:1px solid #1e2235;padding:10px 16px;margin-bottom:10px;display:flex;align-items:center;gap:14px;">
    <div style="font-size:24px;flex-shrink:0;line-height:1;">🦶</div>
    <div style="flex:1;min-width:0;">
      <div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:1px;margin-bottom:3px;">Pas cumulés</div>
      <div style="font-size:20px;font-weight:700;color:#40C8FF;line-height:1;">${ptFmt}</div>
      ${nextSeuil
        ? `<div style="display:flex;align-items:center;gap:6px;margin-top:6px;"><div style="flex:1;height:3px;background:#1e2235;border-radius:2px;overflow:hidden;"><div style="height:3px;border-radius:2px;width:${pctPas}%;background:#40C8FF;transition:width 0.6s ease;"></div></div><span style="font-size:9px;color:#555e7a;white-space:nowrap;">/ ${nextSeuilFmt}</span></div>`
        : `<div style="font-size:9px;color:#3ecf8e;margin-top:4px;">✅ Pèlerin atteint</div>`}
    </div>
  </div>`;

  // ── Collection : aperçu des trophées de niveau + badge "nouveau" + prochain trophée
  const pasTotal = p.pasTotal || 0, nbBilans = p.bilansValidies || 0;
  const tropheesHtml = (typeof BADGES_NIVEAU !== 'undefined' ? BADGES_NIVEAU : []).map((t, i) => {
    const unlocked = niveau >= t.seuil;
    const geo = t.tier === 'platine' || t.tier === 'diamant' || t.tier === 'legendaire';
    const bsz = t.tier === 'legendaire' ? 64 : t.tier === 'diamant' ? 58 : geo ? 52 : 44;
    const tip = unlocked ? `✅ ${t.nom} débloqué · ${t.desc}` : `🔒 Débloquer au niveau ${t.seuil} · ${t.desc}`;
    return `<div title="${esc(tip)}" style="flex:0 0 auto;min-width:${geo?60:50}px;text-align:center;opacity:${unlocked?'1':'0.25'};filter:${unlocked?'none':'grayscale(1) brightness(0.5)'};">
      ${getBadgeSVG(t.tier, bsz, 'tr'+i)}
      <div style="font-size:${geo?'10':'9'}px;color:${unlocked?(t.tier==='legendaire'?'#E8A0FF':t.tier==='diamant'?'#80F8FF':t.tier==='platine'?'#C8D8FF':'#c8d0e0'):'#555e7a'};margin-top:2px;font-weight:${unlocked?'700':'400'};">${t.nom}</div>
      <div style="font-size:8px;color:#8892a4;">niv.${t.seuil}</div>
    </div>`;
  }).join('');
  const prochainTrophee = (typeof BADGES_NIVEAU !== 'undefined' ? BADGES_NIVEAU : []).find(t => niveau < t.seuil);
  const titresDebloques = typeof TITRES_DEF !== 'undefined'
    ? TITRES_DEF.filter(b => (b.cat==='pas'?pasTotal:b.cat==='bilan'?nbBilans:b.cat==='seance'?(p.seancesValidees||0):niveau) >= b.seuil).length
    : 0;
  let seenTitres = p.seenTitres != null ? p.seenTitres : 0;
  try { const ls = parseInt(localStorage.getItem('seenTitres_' + S.client)); if (!isNaN(ls) && ls > seenTitres) seenTitres = ls; } catch(e) {}
  const titresNouveaux = Math.max(0, titresDebloques - seenTitres);

  const collectionHtml = `<div onclick="loadCollection()" style="background:#161b2e;border-radius:12px;border:1.5px solid #3a5090;padding:14px 16px;margin-bottom:10px;cursor:pointer;-webkit-tap-highlight-color:transparent;position:relative;overflow:hidden;">
    <div style="position:absolute;top:0;left:0;bottom:0;width:3px;background:linear-gradient(180deg,#4f8ef7,#3570d4);"></div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;padding-left:6px;">
      <div style="display:flex;align-items:center;gap:6px;">
        <span style="font-size:13px;font-weight:700;color:#e8eaf0;">Collection</span>
        ${titresNouveaux > 0 ? `<span style="font-size:10px;font-weight:700;color:#f0a500;background:#f0a50020;border:1px solid #f0a50055;border-radius:10px;padding:2px 8px;">🆕 ${titresNouveaux} nouveau${titresNouveaux>1?'x':''}</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        ${prochainTrophee ? `<span style="font-size:11px;color:#4f8ef7;">${prochainTrophee.nom} à niv. ${prochainTrophee.seuil}</span>` : '<span style="font-size:11px;color:#f59e0b;">👑 Légende atteinte !</span>'}
        <div style="width:26px;height:26px;background:#4f8ef722;border:1px solid #4f8ef766;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;"><span style="font-size:16px;color:#4f8ef7;font-weight:600;line-height:1;">›</span></div>
      </div>
    </div>
    <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;padding-left:6px;">${tropheesHtml}</div>
  </div>`;

  // ── 5 dernières récompenses XP
  const historiqueHtml = (p.historiqueXP && p.historiqueXP.length > 0) ? (() => {
    const lignes = p.historiqueXP.map(h => {
      const isBilan = h.type === 'bilan';
      const icone = isBilan ? '📋' : '✅';
      const label = isBilan
        ? 'Bilan' + (h.semaine ? ' · Sem. ' + h.semaine : '')
        : (h.nomSeance || 'Séance') + (h.semaine ? ' · Sem. ' + h.semaine : '') + (h.programme ? ' · ' + h.programme : '');
      const dateStr = ((h.ts||'').match(/^(\d{2}\/\d{2}\/\d{4})/) || ['',''])[1];
      return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #1e2235;">
        <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;">
          <span style="font-size:16px;">${icone}</span>
          <span style="font-size:12px;color:#c8d0e0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(label)}</span>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;flex-shrink:0;margin-left:8px;">
          <span style="font-size:13px;font-weight:700;color:#4f8ef7;">+${h.xp} XP</span>
          <span style="font-size:10px;color:#555e7a;">${dateStr}</span>
        </div>
      </div>`;
    }).join('');
    return `<div style="background:#161b2e;border-radius:12px;border:1px solid #1e2235;padding:14px 16px;margin-top:10px;">
      <div style="font-size:12px;color:#8892a4;margin-bottom:8px;">5 dernières récompenses XP</div>
      ${lignes}
    </div>`;
  })() : '';

  return `<div id="app" style="background:#0f1117;min-height:100dvh;padding:16px 16px calc(80px + env(safe-area-inset-bottom));max-width:500px;margin:0 auto;padding-top:calc(16px + env(safe-area-inset-top));">

    <!-- Hero niveau — identique à l'en-tête de l'accueil (même taille, même agencement) -->
    <div style="
      background:linear-gradient(145deg,#131825 0%,${tc.c2}99 30%,${tc.c2}ee 50%,${tc.c2}99 70%,#131825 100%);
      border-radius:12px;border-top:4px solid ${tc.c1};
      border-left:1px solid ${tc.c1}33;border-right:1px solid ${tc.c1}33;border-bottom:1px solid ${tc.c1}22;
      padding:14px 16px;margin-bottom:16px;
      box-shadow:inset 0 1px 0 ${tc.c1}88,0 0 28px ${tc.c1}44,0 2px 14px rgba(0,0,0,0.45);">
      <div style="display:flex;align-items:center;gap:14px;">
        <div style="display:flex;align-items:center;gap:14px;flex:1;min-width:0;">
          <div style="flex-shrink:0;">${getBadgeSVG(tier, sz, 'prog')}</div>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span style="font-size:18px;font-weight:700;color:#f0f2ff;">${(p.nom || S.client).split(' ')[0]}</span>
              ${titreHtml}
            </div>
            <div style="font-size:12px;color:#8892a4;margin-top:2px;">${xpTotal ? xpTotal.toLocaleString('fr') + ' XP' : '—'}</div>
            <div style="margin-top:8px;display:flex;justify-content:space-between;">
              <span style="font-size:10px;color:#8892a4;">Niv. ${niveau}</span>
              <span style="font-size:10px;color:${tc.c1};font-weight:600;">${p.niveauMaxAtteint ? '👑 Niveau max atteint' : xpManquant.toLocaleString('fr') + ' XP → Niv. ' + (niveau+1)}</span>
            </div>
            <div style="height:4px;background:#1e2235;border-radius:2px;overflow:hidden;margin-top:6px;">
              <div style="height:4px;border-radius:2px;width:${xpPct}%;background:${tc.bar};transition:width .6s ease;"></div>
            </div>
          </div>
        </div>
        <button onclick="ouvrirSettings()" style="width:36px;height:36px;background:transparent;border:1px solid #2a2f45;border-radius:9px;padding:0;margin:0;display:flex;align-items:center;justify-content:center;flex-shrink:0;align-self:flex-start;cursor:pointer;">${ICONE_PARAMETRES}</button>
      </div>
    </div>

    ${renderGauge(p.pctSeances || 0, '#3ecf8e', 'Séances', p.seancesValidees || 0, p.seancesAttendues || 0)}
    ${renderGauge(p.pctBilans || 0, '#a78bfa', 'Bilans', p.bilansValidies || 0, p.bilansAttendus || 0)}
    ${renderGauge(p.assiduiteGlobale || 0, '#f59e0b', 'Assiduité globale', (p.assiduiteGlobale || 0) + '%', '')}
    ${pasHtml}
    <div id="carteProgression">${_carteCache && _carteCache.client === S.client ? _carteCardHtml(_carteCache.html) : ''}</div>
    <div id="nvProgression"></div>
    ${collectionHtml}
    ${historiqueHtml}

  </div>${renderNavBar('progression')}`;
}
