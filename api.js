// Quand le coach navigue en "vue client" (enterVueClient/exitVueClient dans
// index.html), ce champ porte l'identité du client visé.
let _viewAsClientOverride = null;

// _viewAsClientOverride prioritaire : sinon toute page qui lit getClient() (bilan,
// programme, progression, protocole, training perso, collection...) retombe sur
// localStorage.at_client, qui reste l'identité du COACH en vue client (enterVueClient
// ne le réécrit jamais) — bug vécu : en vue client sur Éric de Lorenzo, "Mon bilan"
// affichait le bilan du COACH (jour_bilan différent) au lieu de celui d'Éric.
function getClient() { return _viewAsClientOverride || localStorage.getItem('at_client') || ''; }

// ── Courbe de niveau progressive (2026-08-05) ───────────────────────────
// Remplace l'ancien palier plat (XP_PAR_NIVEAU=50, aligné sur le système GAS
// mais jugé trop rapide par le coach une fois vu à l'usage réel — niveau 60
// en ~3,5 mois pour un client assidu). Nouvelle règle : passer du niveau N
// au niveau N+1 coûte `NIVEAU_COUT_PALIER × N` XP (coût croissant, comme un
// jeu classique) — calibrée avec le coach pour qu'un client "assez assidu"
// (avec vacances et oublis, ~180 XP/semaine sur ~42 semaines actives/an)
// atteigne le niveau 60 en environ 1 an (~8000 XP cumulés).
// XP cumulée pour ATTEINDRE le niveau N (niveau 1 = 0 XP) : coût(n)=k×n pour
// n=1..N-1, somme = k×N×(N-1)/2.
const NIVEAU_COUT_PALIER = 4.5;
function _xpPourNiveau(niveau) {
  const n = Math.max(1, niveau);
  return Math.round(NIVEAU_COUT_PALIER * n * (n - 1) / 2);
}
// Inverse de _xpPourNiveau : plus grand N tel que _xpPourNiveau(N) <= xpTotal.
// Résolution directe de k×N×(N-1)/2 <= xp -> N <= (1+sqrt(1+8×xp/k))/2.
function _niveauDepuisXp(xpTotal) {
  const xp = Math.max(0, xpTotal || 0);
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * xp) / NIVEAU_COUT_PALIER)) / 2));
}

const SUPABASE_URL      = 'https://sfacjbwiczwkcjpwneyg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNmYWNqYndpY3p3a2NqcHduZXlnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ2MjgzNTAsImV4cCI6MjEwMDIwNDM1MH0.mrjPbOuQROMihzxZWrUNbncQIos0jK2VexpQDoRZXzY';
function supaHeaders(extra) {
  return Object.assign({ apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, extra || {});
}

// ── Historique de l'objectif "séances/semaine" (client_seances_cible_historique) ──────
// client_profils.seances_cible est un simple entier "en vigueur aujourd'hui" (pratique pour
// tout ce qui lit la valeur courante : bonus XP au moment de l'envoi d'un bilan, affichage
// fiche client...). Mais la jauge de progression "séances faites / séances attendues" cumule
// sur TOUTES les semaines depuis le début du coaching — si on ne se basait que sur la valeur
// courante, changer l'objectif de 5 à 4 séances aujourd'hui recalculerait rétroactivement
// toutes les semaines passées comme si le client avait toujours été à 4 (bug signalé par le
// coach, 2026-08-27 : "je veux que ça reste comptabilisé à 5 séances jusqu'à la date où j'ai
// changé, puis 4 séances après"). Cette table garde une ligne par changement, datée par
// date_effet, pour reconstituer semaine par semaine la valeur qui était réellement en vigueur.
async function chargerSeancesCibleHistorique(clientId){
  const res = await fetch(`${SUPABASE_URL}/rest/v1/client_seances_cible_historique?client_id=eq.${encodeURIComponent(clientId)}&order=date_effet.asc`, { headers: supaHeaders() });
  return res.ok ? res.json() : [];
}
// Enregistre un changement d'objectif — upsert sur (client_id, date_effet) : si l'objectif est
// modifié plusieurs fois le même jour, la dernière valeur du jour l'emporte plutôt que
// d'empiler des lignes ambiguës pour une même date.
async function enregistrerSeancesCibleHistorique(clientId, valeur, dateEffet){
  if (valeur == null) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/client_seances_cible_historique?on_conflict=client_id,date_effet`, {
      method: 'POST',
      headers: supaHeaders({ Prefer: 'return=minimal,resolution=merge-duplicates' }),
      body: JSON.stringify({ client_id: clientId, valeur, date_effet: dateEffet || new Date().toISOString().slice(0,10) })
    });
  } catch(e) {}
}
// Reconstitue le total de séances attendues sur `nbSemaines` semaines de 7 jours depuis
// `dateDebutStr`, en utilisant à chaque semaine la valeur d'objectif réellement en vigueur à
// cette date (dernière ligne de l'historique dont date_effet <= début de la semaine), avec
// repli sur `defaultCible` pour toute semaine antérieure à la première ligne connue.
function _seancesAttenduesHistorise(historique, dateDebutStr, nbSemaines, defaultCible){
  if (!dateDebutStr || !nbSemaines) return (nbSemaines||0) * (defaultCible||0);
  const debut = new Date(dateDebutStr);
  if (isNaN(debut)) return nbSemaines * (defaultCible||0);
  const hist = (historique||[]).filter(h=>h.date_effet).slice().sort((a,b)=>a.date_effet.localeCompare(b.date_effet));
  let total = 0;
  for (let i=0;i<nbSemaines;i++){
    const weekStartStr = new Date(debut.getTime() + i*7*86400000).toISOString().slice(0,10);
    let valeur = defaultCible || 0;
    for (const h of hist) { if (h.date_effet <= weekStartStr) valeur = h.valeur; else break; }
    total += valeur;
  }
  return total;
}

// ── Synchro identité client -> ComptaApp (projet Supabase séparé) ──────
// Répercute création/statut vers compta_clients (fiche facturation), jamais l'inverse.
// Ne bloque jamais le flux coach : une erreur réseau ici est avalée (best-effort).
const COMPTAAPP_SYNC_URL = 'https://hvcerfxcfzoktzslqaqu.supabase.co/functions/v1/sync-client-from-training';
const COMPTAAPP_SYNC_SECRET = 'H15Mzf-78UIOvdDywQYzxNOvy1mPstbJhac_r1-tbIE';
function syncClientVersCompta(clientId, prenom, nom, statut, facturation) {
  fetch(COMPTAAPP_SYNC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sync-secret': COMPTAAPP_SYNC_SECRET },
    body: JSON.stringify({ client_id: clientId, prenom, nom, statut, ...(facturation || {}) }),
  }).catch(() => {});
}

// ── Semaine de bilan — source unique partagée client (bilan.js) + coach
// (console.html). Une semaine de bilan se termine la VEILLE du jour assigné au
// client (client_profils.jour_bilan), pas le jour même (2026-08-03, demande coach) :
// un client qui remplit son bilan le matin de son jour_bilan n'a pas encore vécu
// cette journée (pas/diète/etc. pas encore remplis) — ex: jour_bilan='Dimanche'
// donne des semaines dimanche→samedi (pas dimanche→dimanche). Généralisé à TOUS
// les jour_bilan, pas seulement Dimanche : jour_bilan='Mercredi' donne mercredi→mardi.
// Sans jour_bilan renseigné, on retombe sur Dimanche (donc semaine dimanche→samedi).
const _JOURS_IDX_FR = { Lundi:0, Mardi:1, Mercredi:2, Jeudi:3, Vendredi:4, Samedi:5, Dimanche:6 };

// Normalise la casse avant recherche dans _JOURS_IDX_FR (clés capitalisées) — certains
// client_profils.jour_bilan ont été saisis/migrés en minuscules ("lundi" au lieu de "Lundi").
// Sans cette normalisation, `in _JOURS_IDX_FR` échoue silencieusement et la semaine retombe
// sur le défaut Dimanche au lieu du jour réellement configuré (bug vécu : jour_bilan="lundi"
// pour une cliente, dont toutes les semaines de bilan étaient calculées comme si elle n'avait
// aucun jour_bilan réglé — labels "Du <dv> au <dv+6>" au lieu de "Du <dv-6> au <dv>").
function _normJourBilan(s) {
  if (!s) return null;
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function _bilanWeekBounds(jourBilanNom, refDate) {
  refDate = refDate || new Date();
  jourBilanNom = _normJourBilan(jourBilanNom);
  const rawIdx   = (jourBilanNom && jourBilanNom in _JOURS_IDX_FR) ? _JOURS_IDX_FR[jourBilanNom] : 6;
  const cibleIdx = (rawIdx - 1 + 7) % 7; // la veille du jour_bilan = dernier jour de la semaine
  const curIdx   = (refDate.getDay() + 6) % 7; // Lundi=0...Dimanche=6
  const delta    = (cibleIdx - curIdx + 7) % 7; // jours jusqu'à la prochaine occurrence (0 = aujourd'hui)
  const fin = new Date(refDate);
  fin.setDate(refDate.getDate() + delta);
  fin.setHours(23, 59, 59, 999);
  const debut = new Date(fin);
  debut.setDate(fin.getDate() - 6);
  debut.setHours(0, 0, 0, 0);
  return { debut, fin };
}

// ── Heatmap régularité (diète / training) — grille façon GitHub contributions ──────────
// Partagée console + app client (api.js est chargé des deux côtés). Construit une map
// { 'YYYY-MM-DD': {diete:bool, training:bool} } à partir des bilans d'un client, en
// recalculant la vraie date de chaque jour via _bilanWeekBounds (même logique que le détail
// bilan). Traité du plus ancien au plus récent : un chevauchement (rollover) fait gagner le
// bilan le plus récent. Les dates futures (jours pas encore vécus du bilan en cours, déjà
// présents dans jours[] avec des valeurs par défaut à false) sont explicitement exclues —
// sinon la semaine en cours apparaîtrait à tort comme "ratée" avant même d'être terminée.
// Seuls les bilans ENVOYÉS (envoye_coach=true) sont pris en compte : un bilan jamais envoyé
// reste à ses valeurs par défaut (tout à false/null) même si le client n'y a jamais touché —
// le compter donnerait une semaine entière "ratée" à tort, alors qu'en réalité on n'a aucune
// donnée (bug vécu : Hugo Saubusse, semaine du 22-28 Août jamais envoyée et jamais remplie,
// affichée comme "ratée" sur toute la semaine au lieu de grise "pas de donnée").
function _heatmapConstruire(bilansArr, jourBilanNom) {
  const map = {};
  const todayIso = new Date().toISOString().slice(0, 10);
  const tri = [...(bilansArr || [])].filter(b => b.envoye_coach).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  tri.forEach(b => {
    if (!b.jours || !b.jours.length || !b.created_at) return;
    const { debut } = _bilanWeekBounds(jourBilanNom, new Date(b.created_at));
    for (let i = 0; i < 7; i++) {
      const dt = new Date(debut); dt.setDate(debut.getDate() + i);
      const iso = dt.toISOString().slice(0, 10);
      if (iso > todayIso) continue;
      const j = b.jours[i] || {};
      map[iso] = { diete: !!j.diete, training: !!j.training };
    }
  });
  return map;
}

const _HEATMAP_MOIS_COURT = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];

const _HEATMAP_JOURS_COURT = ['Lun','','Mer','','Ven','','']; // labels épars (Lun/Mer/Ven), comme GitHub — tous les afficher serait illisible en 11px

// Grille SVG horizontalement scrollable, ~53 semaines (Lundi→Dimanche), colorée par `field`
// ('diete' ou 'training') — case pleine = fait, case teintée faible = raté (jour tracké dans
// un bilan mais non validé), case grise = pas de donnée (avant le début du coaching, ou jour
// futur). `scrollId` est renvoyé pour pouvoir scroller la grille jusqu'à "aujourd'hui" après
// insertion dans le DOM (voir _heatmapScrollFin).
// Lisibilité (retour coach 2026-09-23, comprise mais pas au premier coup d'œil) : labels de
// jours (Lun/Mer/Ven) fixes à gauche pour que le sens de lecture vertical soit évident sans
// avoir à deviner, repères verticaux + mois en gras à chaque changement de mois, et une légende
// "il y a 1 an → aujourd'hui" pour le sens horizontal.
function _heatmapHtml(map, field, color, titre, scrollId) {
  const CELL = 11, GAP = 3, TOPPAD = 16;
  const today = new Date(); today.setHours(0,0,0,0);
  const start = new Date(today); start.setDate(start.getDate() - 370);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // aligné sur un Lundi
  const weeks = [];
  let cur = new Date(start);
  while (cur <= today) {
    const week = [];
    for (let d = 0; d < 7; d++) { week.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
    weeks.push(week);
  }
  const w = weeks.length * (CELL + GAP);
  const h = TOPPAD + 7 * (CELL + GAP);
  const rowY = di => TOPPAD + di * (CELL + GAP);

  // Colonne de labels jours — SVG séparé, pas scrollé, pour rester visible pendant le scroll
  // horizontal des semaines.
  let daysSvg = `<svg viewBox="0 0 20 ${h}" width="20" height="${h}" style="display:block;flex-shrink:0;">`;
  _HEATMAP_JOURS_COURT.forEach((label, di) => {
    if (!label) return;
    daysSvg += `<text x="0" y="${rowY(di)+CELL-2}" font-size="9" fill="#8892a4">${label}</text>`;
  });
  daysSvg += `</svg>`;

  let svg = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block;">`;
  let lastMonth = -1;
  weeks.forEach((week, wi) => {
    const first = week[0];
    const x = wi * (CELL + GAP);
    if (first.getDate() <= 7 && first.getMonth() !== lastMonth) {
      lastMonth = first.getMonth();
      // Repère vertical au changement de mois — rend la limite visible d'un coup d'œil, pas
      // seulement via le texte.
      svg += `<line x1="${x-2}" y1="${TOPPAD-1}" x2="${x-2}" y2="${h}" stroke="#2a3244" stroke-width="1"/>`;
      svg += `<text x="${x}" y="10" font-size="9.5" font-weight="700" fill="#c8d0e0">${_HEATMAP_MOIS_COURT[first.getMonth()]}</text>`;
    }
    week.forEach((day, di) => {
      if (day > today) return;
      const iso = day.toISOString().slice(0, 10);
      const entry = map[iso];
      const fill = !entry ? '#1e2235' : (entry[field] ? color : color + '30');
      svg += `<rect x="${x}" y="${rowY(di)}" width="${CELL}" height="${CELL}" rx="2" fill="${fill}"><title>${iso}${entry ? (entry[field] ? ' ✓' : ' ✗') : ''}</title></rect>`;
    });
  });
  svg += `</svg>`;
  return `<div style="margin-bottom:16px;">
    <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
      <div style="font-size:12px;font-weight:700;color:#e8eaf0;">${titre}</div>
      <div style="font-size:9.5px;color:#8892a4;">Il y a 1 an → Aujourd'hui</div>
    </div>
    <div style="display:flex;">
      ${daysSvg}
      <div id="${scrollId}" style="overflow-x:auto;padding-bottom:4px;">${svg}</div>
    </div>
    <div style="display:flex;align-items:center;gap:6px;margin-top:4px;font-size:9.5px;color:#8892a4;">
      <span>Moins</span>
      <span style="width:9px;height:9px;border-radius:2px;background:#1e2235;display:inline-block;"></span>
      <span style="width:9px;height:9px;border-radius:2px;background:${color}30;display:inline-block;"></span>
      <span style="width:9px;height:9px;border-radius:2px;background:${color};display:inline-block;"></span>
      <span>Plus</span>
    </div>
  </div>`;
}

// À appeler juste après insertion du HTML dans le DOM — scrolle chaque grille jusqu'à
// "aujourd'hui" (colonne la plus à droite) pour que le coach/client voie d'emblée sa
// régularité récente sans avoir à chercher.
function _heatmapScrollFin(scrollId) {
  const el = document.getElementById(scrollId);
  if (el) el.scrollLeft = el.scrollWidth;
}

// Deadline réelle d'un bilan = le jour_bilan lui-même à midi (`fin` de
// _bilanWeekBounds est la VEILLE du jour_bilan à 23:59:59, donc +1 jour ici).
// Source unique partagée par _bilanEstPonctuel (bonus XP) ET
// _supaGetOrCreateBilanCourant (bilan.js, décide si on bascule sur la semaine
// suivante) — les deux doivent utiliser EXACTEMENT la même limite, sinon le
// bilan de la semaine prochaine peut apparaître AVANT que le délai d'envoi de
// la semaine en cours soit passé (bug vécu : jour_bilan=Mercredi, un nouveau
// bilan "semaine prochaine" était créé dès mercredi 00h00 au lieu d'attendre
// mercredi midi, alors que le client avait jusqu'à midi pour envoyer).
function _bilanDeadline(jourBilanNom, refDate) {
  const { fin } = _bilanWeekBounds(jourBilanNom, refDate);
  const limite = new Date(fin);
  limite.setDate(limite.getDate() + 1);
  limite.setHours(12, 0, 0, 0);
  return limite;
}

// Ponctuel = envoyé au plus tard le jour de bilan assigné (client_profils.jour_bilan),
// avant midi — envoyer plus tôt dans la semaine est toujours ponctuel, envoyer ce
// jour-là après midi ou un jour plus tard ne l'est pas. Sans jour assigné, toujours
// ponctuel (pas de pénalité pour un réglage non fait). Les bilans migrés depuis GAS
// n'ont pas d'heure exacte (envoye_at) — on retombe sur la date à midi pile, ni
// pénalisé ni avantagé.
function _bilanEstPonctuel(bilanCreatedAt, envoyeAtStr, jourBilanNom) {
  if (!jourBilanNom || !(jourBilanNom in _JOURS_IDX_FR) || !bilanCreatedAt || !envoyeAtStr) return true;
  const limite = _bilanDeadline(jourBilanNom, new Date(bilanCreatedAt));
  return new Date(envoyeAtStr) <= limite;
}

// Bloque l'envoi d'un bilan dont la semaine vient tout juste de commencer (moins de 5 jours
// écoulés depuis son début) — sans jour_bilan assigné, jamais bloqué (pas de semaine ancrée
// pour raisonner). Sert à empêcher le cas vécu chez Hugo Bonnet (2026-08-24) : son bilan de la
// semaine précédente ayant été envoyé dès son propre 1er jour, l'app ouvrait aussitôt un
// nouveau bilan (semaine suivante) dès qu'il rouvrait l'app le dimanche matin suivant — bilan
// dans lequel il retapait ensuite de mémoire toute une semaine déjà vécue, envoyé le jour même
// où sa "nouvelle" semaine commençait. En bloquant l'envoi avant que la semaine soit
// suffisamment avancée, ce nouveau bilan reste ouvert/éditable plusieurs jours de plus au lieu
// d'être immédiatement remplacé au prochain rollover — cassant la cascade.
function _bilanEnvoiTropTot(bilanCreatedAt, jourBilanNom) {
  if (!jourBilanNom || !(jourBilanNom in _JOURS_IDX_FR) || !bilanCreatedAt) return false;
  const { debut } = _bilanWeekBounds(jourBilanNom, new Date(bilanCreatedAt));
  const joursEcoules = Math.floor((new Date() - debut) / 86400000);
  return joursEcoules < 5;
}

// Un bilan ENVOYÉ (envoye_coach=true) mais envoyé après sa propre deadline (jour_bilan à midi) —
// distinct de "en retard" au sens habituel du mot dans la console (qui désigne un bilan pas
// encore envoyé du tout, cf. _supaCalculerRetard). Même source de vérité que le bonus XP
// (_bilanEstPonctuel) pour ne jamais désynchroniser les deux notions de ponctualité.
function _bilanEnvoiEnRetard(b, jourBilanNom) {
  if (!b || !b.envoye_coach) return false;
  const envoyeAt = b.envoye_at || (b.date_validation ? b.date_validation + 'T12:00:00' : null);
  return !_bilanEstPonctuel(b.created_at, envoyeAt, jourBilanNom);
}

// Détail du calcul XP d'un bilan → lignes {label, valeur} — partagé entre l'écran de
// validation client (bilan.js) et le détail bilan côté console (console.html), pour ne jamais
// désynchroniser les libellés des deux affichages.
function _lignesDetailXp(xpDetail) {
  if (!xpDetail) return [];
  const lignes = [['Bilan envoyé', xpDetail.base]];
  if (xpDetail.bonusPonctualite) lignes.push(['⏱ Ponctualité', xpDetail.bonusPonctualite]);
  if (xpDetail.bonusStreak) lignes.push([`🔥 Série de ${xpDetail.streakCount} bilans à l'heure`, xpDetail.bonusStreak]);
  if (xpDetail.bonusDiete) lignes.push(['🥗 Diète respectée', xpDetail.bonusDiete]);
  if (xpDetail.bonusSeances100) lignes.push(['💪 Objectif séances atteint', xpDetail.bonusSeances100]);
  if (xpDetail.xpPasExcedent) lignes.push(["🦶 Pas au-delà de l'objectif", xpDetail.xpPasExcedent]);
  return lignes;
}

// Bonus XP "série de bilans consécutifs envoyés ET ponctuels" — partagé entre le crédit XP
// (bilan.js, _crediterXpBilanEnvoye) et l'affichage de la série actuelle côté console (fiche
// client) : les deux doivent utiliser EXACTEMENT le même calcul, sinon le badge 🔥 affiché au
// coach pourrait ne pas correspondre au bonus réellement crédité au prochain bilan.
const STREAK_BONUS = { 3: 30, 6: 50, 10: 100 };

// Compte les bilans envoyés consécutifs (les plus récents d'abord) tant qu'ils sont ponctuels
// ET que les semaines se suivent sans trou — une semaine sautée (vacances, etc.) casse la
// série même si les bilans avant/après sont eux-mêmes ponctuels.
async function _calculerStreakBilans(clientId, jourBilanNom) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/bilans?client_id=eq.${encodeURIComponent(clientId)}&envoye_coach=eq.true&order=date_validation.desc&limit=15&select=created_at,date_validation,envoye_at`,
    { headers: supaHeaders() }
  );
  const arr = res.ok ? await res.json() : [];
  let streak = 0;
  let semaineAttendue = null;
  for (const b of arr) {
    if (!b.date_validation) break;
    const envoyeAt = b.envoye_at || (b.date_validation + 'T12:00:00');
    if (!_bilanEstPonctuel(b.created_at, envoyeAt, jourBilanNom)) break;
    const { fin } = _bilanWeekBounds(jourBilanNom, new Date(b.created_at));
    if (semaineAttendue && fin.getTime() !== semaineAttendue.getTime()) break; // semaine manquée
    streak++;
    semaineAttendue = new Date(fin);
    semaineAttendue.setDate(semaineAttendue.getDate() - 7);
  }
  return streak;
}

// ── Protocole chimie — moteur de calcul partagé coach (console.html) +
// client (protocole.js), même logique que le générateur Google Sheets
// (genererProtocole/genererPlanning) : totaux du cycle par molécule +
// planning semaine par semaine avec le dosage par prise.
function _protocoleCalculerMolecule(m, dureeSemaines) {
  const categorie      = m.categorie;
  const parJourSemaine = m.par_jour_semaine;
  const dosageProduit   = Number(m.dosage_produit) || 0;
  const dosagePrise     = Number(m.dosage_prise) || 0;
  const intervalle      = Number(m.intervalle) || 1;

  let semDebut, semFin, nbSemaines;
  if (categorie === 'GH') {
    semDebut = 1; semFin = dureeSemaines; nbSemaines = dureeSemaines;
  } else {
    semDebut   = parseInt(m.semaine_debut) || 1;
    semFin     = parseInt(m.semaine_fin) || semDebut;
    nbSemaines = semFin - semDebut + 1;
  }

  let totalMg = 0, doseParPrise = 0, nbInjParSem = 0, dosageHebdoMg = 0;
  let totalConverti = '', quantiteRequise = '';

  if (categorie === 'Injectable') {
    nbInjParSem = Math.round((7 / intervalle) * 10) / 10;
    const dosageParSem = parJourSemaine === 'Jour' ? dosagePrise * 7 : dosagePrise;
    totalMg = dosageParSem * nbSemaines;
    doseParPrise = dosageParSem / nbInjParSem;
    dosageHebdoMg = dosageParSem;
    if (dosageProduit > 0) {
      const totalMl = totalMg / dosageProduit;
      totalConverti = (Math.round(totalMl * 10) / 10) + ' ml';
      quantiteRequise = Math.ceil(totalMl / 10) + ' viale(s) 10ml';
    }
  } else if (categorie === 'Oral') {
    const dosageParJour = parJourSemaine === 'Semaine' ? dosagePrise / 7 : dosagePrise;
    totalMg = dosageParJour * 7 * nbSemaines;
    doseParPrise = dosageParJour;
    dosageHebdoMg = dosageParJour * 7;
    if (dosageProduit > 0) {
      const nbCp = Math.ceil(totalMg / dosageProduit);
      totalConverti = nbCp + ' cp';
      quantiteRequise = nbCp + ' comprimés';
    }
  } else if (categorie === 'GH') {
    const dosageParJour = parJourSemaine === 'Semaine' ? dosagePrise / 7 : dosagePrise;
    totalMg = dosageParJour * 7 * nbSemaines;
    doseParPrise = dosageParJour;
    dosageHebdoMg = dosageParJour * 7;
    totalConverti = Math.round(totalMg) + ' UI';
    if (dosageProduit > 0) quantiteRequise = Math.ceil(totalMg / dosageProduit) + ' flacon(s) de ' + dosageProduit + ' UI';
  }

  return Object.assign({}, m, {
    categorie, dosageProduit, dosagePrise, intervalle,
    semDebut, semFin, nbSemaines, nbInjParSem, doseParPrise,
    totalMg, totalConverti, quantiteRequise, dosageHebdoMg,
  });
}

// Texte affiché pour une molécule à la semaine `s` (1-based) — '—' si la
// molécule n'est pas active cette semaine-là (jamais le cas pour GH).
function _protocoleCalculerSemaine(mol, s) {
  if (mol.categorie !== 'GH' && (s < mol.semDebut || s > mol.semFin)) return '—';

  if (mol.categorie === 'Injectable') {
    const mlParInj = mol.dosageProduit > 0 ? Math.round((mol.doseParPrise / mol.dosageProduit) * 100) / 100 : 0;
    const intervalle = mol.intervalle;
    if (intervalle === 1)   return `${mlParInj}ml · quotidien`;
    if (intervalle === 3.5) return `${mlParInj}ml × 2x/sem`;
    if (intervalle === 7)   return `${mlParInj}ml × 1x/sem`;
    return `${mlParInj}ml/inj · E${intervalle}D`;
  }
  if (mol.categorie === 'Oral') {
    const nbCp = mol.dosageProduit > 0 ? Math.round(mol.doseParPrise / mol.dosageProduit * 10) / 10 : '';
    return nbCp ? `${nbCp}cp/j` : `${mol.doseParPrise}mg/j`;
  }
  if (mol.categorie === 'GH') return `${mol.doseParPrise}UI/j`;
  return '';
}

// ── Plusieurs protocoles par client (en cours / à venir / terminés) ──
// Un client peut avoir un cycle en cours ET des cycles préparés à l'avance : on ne se base donc plus
// sur « le dernier créé » mais sur les dates. Courant = celui en cours aujourd'hui ; sinon le prochain
// à venir ; sinon le dernier terminé. Utilisé par la console, protocole.js et l'accueil client.
function _protocoleIsoLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _protocoleFinIso(p) {
  if (!p || !p.date_debut || !p.duree_semaines) return null;
  const [y, m, j] = String(p.date_debut).split('-').map(Number);
  const d = new Date(y, m - 1, j); d.setDate(d.getDate() + parseInt(p.duree_semaines) * 7 - 1);
  return _protocoleIsoLocal(d);
}
function _protocoleJourSuivantIso(iso) {
  const [y, m, j] = iso.split('-').map(Number);
  const d = new Date(y, m - 1, j); d.setDate(d.getDate() + 1); return _protocoleIsoLocal(d);
}
function _protocoleStatut(p) { // 'en_cours' | 'a_venir' | 'termine'
  const t = _protocoleIsoLocal(new Date()), fin = _protocoleFinIso(p);
  if (p.date_debut && p.date_debut > t) return 'a_venir';
  if (fin && fin < t) return 'termine';
  return 'en_cours';
}
function _protocoleChoisirCourant(rows) {
  if (!rows || !rows.length) return null;
  const parStatut = s => rows.filter(r => _protocoleStatut(r) === s);
  const enCours = parStatut('en_cours').sort((a, b) => (b.date_debut || '').localeCompare(a.date_debut || ''));
  if (enCours.length) return enCours[0];
  const aVenir = parStatut('a_venir').sort((a, b) => (a.date_debut || '').localeCompare(b.date_debut || ''));
  if (aVenir.length) return aVenir[0];
  return parStatut('termine').sort((a, b) => (b.date_debut || '').localeCompare(a.date_debut || ''))[0] || rows[0];
}

// Calcule le cycle complet (totaux par molécule + planning semaine par
// semaine avec statut passée/en cours/à venir) à partir d'un protocole
// `{ date_debut, duree_semaines }` et de ses molécules brutes (lignes
// client_protocole_molecules). Utilisé tel quel par console.html (coach,
// création/édition + preview) et protocole.js (client, lecture seule).
function _protocoleCalculer(protocole, molecules) {
  const dureeSemaines = parseInt(protocole.duree_semaines) || 12;
  const molsCalc = (molecules || []).map(m => _protocoleCalculerMolecule(m, dureeSemaines));

  const dateDebut = new Date(protocole.date_debut);
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const semaines = [];
  for (let s = 1; s <= dureeSemaines; s++) {
    const dateS = new Date(dateDebut); dateS.setDate(dateDebut.getDate() + (s - 1) * 7);
    const dateFin = new Date(dateS); dateFin.setDate(dateS.getDate() + 6);
    dateS.setHours(0, 0, 0, 0); dateFin.setHours(0, 0, 0, 0);

    let statut = 'future';
    if (today > dateFin) statut = 'passee';
    else if (today >= dateS && today <= dateFin) statut = 'encours';

    semaines.push({
      numero: s, date: dateS, statut,
      doses: molsCalc.map(m => ({ nom: m.nom, texte: _protocoleCalculerSemaine(m, s) })),
    });
  }

  return { molecules: molsCalc, semaines };
}

// ── Analyses de sang (marqueurs) — catégorisation partagée coach (console) +
// client (protocole.js). Portage fidèle de l'ancien classement GAS (par mots-
// clés, pas par nom exact — le libellé est saisi manuellement et peut varier).
const CATEGORIES_ANALYSES = [
  { nom: 'Hémogramme (NFS)', motsCles: ['hemat', 'hemoglob', 'leucocyte', 'polynucle', 'neutrophile', 'eosinophile', 'basophile', 'lymphocyte', 'monocyte', 'plaquette', 'vgm', 'tcmh', 'ccmh', 'idr'] },
  { nom: 'Bilan hépatique', motsCles: ['transaminase', 'asat', 'alat', 'sgot', 'sgpt', 'gamma gt', 'ggt', 'phosphatase alcaline', 'bilirubine', 'fib4'] },
  { nom: 'Bilan rénal', motsCles: ['creatinine', 'dfg', 'albuminurie', 'albumine urinaire', 'uree'] },
  { nom: 'Ionogramme sanguin', motsCles: ['sodium', 'potassium', 'chlore', 'calcium'] },
  { nom: 'Bilan glucido-lipidique', motsCles: ['glycemie', 'cholesterol', 'triglyceride', 'hba1c'] },
  { nom: 'Bilan thyroïdien', motsCles: ['tsh', 'thyro'] },
  { nom: 'Bilan hormonal', motsCles: ['testosterone', 'prolactine', 'psa', 'oestradiol', 'estradiol', ' lh', ' fsh', 'shbg', 'cortisol'] },
  { nom: 'Inflammation', motsCles: ['crp', 'vitesse de sedimentation'] },
  { nom: 'Bilan martial', motsCles: ['ferritine', 'fer serique', 'transferrine', 'coefficient de saturation'] },
  { nom: 'Vitamines', motsCles: ['vitamine'] },
];

function _normaliserTexteAnalyse(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function categoriserMarqueur(nom) {
  const n = _normaliserTexteAnalyse(nom);
  for (const cat of CATEGORIES_ANALYSES) {
    if (cat.motsCles.some(mc => n.includes(_normaliserTexteAnalyse(mc)))) return cat.nom;
  }
  return 'Autres';
}

// bas/haut si des bornes de référence existent pour ce marqueur, sinon toujours 'normal'.
function statutAnalyse(valeur, refMin, refMax) {
  if (refMin !== null && refMin !== undefined && valeur < refMin) return { code: 'bas', label: 'Bas', couleur: '#378ADD' };
  if (refMax !== null && refMax !== undefined && valeur > refMax) return { code: 'haut', label: 'Haut', couleur: '#D85A30' };
  return { code: 'normal', label: 'Normal', couleur: '#1D9E75' };
}

// ── Swipe-to-close pour les volets "bottom sheet" ───────────────────────
// Glisser vers le bas depuis le haut du volet le ferme — comportement standard
// sur mobile que l'utilisateur essaiera de toute façon en premier. Utilisé par
// tous les volets de index.html/diete.js/programme-client.js portant la classe
// "sheet-handle"/"sheet-body".
// onClose optionnel : certains volets doivent nettoyer autre chose qu'un
// simple .remove() à la fermeture (ex: arrêter la caméra du scan code-barres
// dans diete.js — sinon le flux vidéo reste actif en arrière-plan).
//
// Piège corrigé (2026-08-03, signalé par le coach) : la zone de prise n'était
// QUE le trait visuel lui-même (36×4px, quasi impossible à viser précisément
// au doigt) — tout glissé qui le manquait de peu tombait sur un élément sans
// touch-action, et le geste tombait à travers jusqu'à l'arrière-plan (la page
// derrière le volet scrollait/bougeait). Fix en 2 parties : (1) une zone de
// prise invisible bien plus large, superposée en haut du volet (hors la
// colonne de droite où se trouve parfois un bouton ✕, pour ne pas le bloquer),
// sert de vraie zone de glisser-fermer ; (2) verrou de scroll d'arrière-plan
// centralisé (voir plus bas) tant qu'un volet est ouvert, filet de sécurité
// même si un geste démarre ailleurs que sur cette zone.
function attacherSwipeFermeture(overlayEl, onClose) {
  if (!overlayEl) return;
  const handle = overlayEl.querySelector('.sheet-handle');
  const sheet  = overlayEl.querySelector('.sheet-body');
  if (!handle || !sheet) return;
  const SEUIL = 80;
  let startY = null, dy = 0, dragging = false;

  const zone = document.createElement('div');
  zone.style.cssText = 'position:absolute;top:0;left:12px;right:56px;height:34px;touch-action:none;z-index:1;';
  if (getComputedStyle(sheet).position === 'static') sheet.style.position = 'relative';
  sheet.insertBefore(zone, sheet.firstChild);

  zone.addEventListener('touchstart', e => {
    startY = e.touches[0].clientY; dy = 0; dragging = true;
    sheet.style.transition = 'none';
  }, { passive: true });
  zone.addEventListener('touchmove', e => {
    if (!dragging) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    if (dy > 4) e.preventDefault(); // bloque le scroll/rebond d'arrière-plan pendant le glisser
    sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const finDrag = () => {
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = 'transform 0.22s ease';
    if (dy > SEUIL) {
      sheet.style.transform = 'translateY(100%)';
      setTimeout(() => onClose ? onClose() : overlayEl.remove(), 180);
    } else {
      sheet.style.transform = 'translateY(0)';
    }
  };
  zone.addEventListener('touchend', finDrag);
  zone.addEventListener('touchcancel', finDrag);
}

// ── Lightbox photo plein écran (client mobile) — partagé bilan.js/mensurations.js ──
// `window.open(url,'_blank')` sur une PWA installée sur l'écran d'accueil ne se comporte
// pas comme un "nouvel onglet" normal (souvent bloqué ou perçu comme un échec silencieux
// par le client) — ceci ouvre un vrai overlay plein écran dans l'app, tap n'importe où
// pour fermer.
function ouvrirImagePleinEcran(url) {
  if (!url) return;
  const overlay = document.createElement('div');
  overlay.id = 'imgLightboxOverlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(5,6,10,.96);z-index:9999;display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML = `
    <button onclick="fermerImagePleinEcran()" style="position:absolute;top:calc(16px + env(safe-area-inset-top));right:20px;width:38px;height:38px;border-radius:50%;background:rgba(255,255,255,.12);border:none;color:#fff;font-size:18px;cursor:pointer;z-index:1;">✕</button>
    <img src="${esc(url)}" style="max-width:94vw;max-height:90vh;object-fit:contain;border-radius:4px;">`;
  overlay.addEventListener('click', e => { if (e.target === overlay) fermerImagePleinEcran(); });
  document.body.appendChild(overlay);
}
function fermerImagePleinEcran() {
  document.getElementById('imgLightboxOverlay')?.remove();
}

// ── GIFs dans le chat (Giphy) — partagé chat.js (mobile) + console.html ────────────
// Clé gratuite obtenue sur https://developers.giphy.com ("Create an App", instantané,
// sans CB). Exposée côté client comme SUPABASE_ANON_KEY juste au-dessus — pas un secret
// sensible pour ce type de clé (rate-limitée par Giphy, prévue pour un usage front-end).
const GIPHY_API_KEY = 'a50U1v0QkxxwknXkjP4AeyxSF12jKFft';

// ── Supersets (exercices liés à faire l'un après l'autre) — partagé console.html (édition)
// et programme-client.js (affichage client). `superset_groupe` est un entier partagé entre
// plusieurs exercices d'une même séance ; le label affiché (A1/A2, B1/B2...) n'est jamais
// stocké, toujours recalculé ici à partir de l'ordre d'apparition des groupes dans la séance.
const SUPERSET_COLOR_PALETTE = ['#f59e0b','#8b5cf6','#06b6d4','#ec4899','#14b8a6','#ef4444'];
function _supersetInfos(exercices) {
  const LETTERS = 'ABCDEFGHIJ';
  const groupLettre = {};
  const groupCouleur = {};
  const compte = {};
  let nextLetterIdx = 0;
  const out = {}; // index dans `exercices` -> { label, couleur, groupe }
  (exercices || []).forEach((ex, i) => {
    const g = ex.superset_groupe;
    if (g == null) return;
    if (!(g in groupLettre)) {
      groupLettre[g] = LETTERS[nextLetterIdx % LETTERS.length] || '?';
      groupCouleur[g] = SUPERSET_COLOR_PALETTE[nextLetterIdx % SUPERSET_COLOR_PALETTE.length];
      nextLetterIdx++;
    }
    compte[g] = (compte[g] || 0) + 1;
    out[i] = { label: groupLettre[g] + compte[g], couleur: groupCouleur[g], groupe: g };
  });
  return out;
}

// Un message GIF est stocké tel quel dans chat_messages.texte (juste l'URL de l'image) —
// pas de nouvelle colonne : on distingue au rendu via ce détecteur, réutilisé pour l'envoi
// ET l'affichage. Évite une migration SQL pour une fonctionnalité par ailleurs simple.
function _estUrlGif(texte) {
  if (!texte) return false;
  const t = String(texte).trim();
  if (!t || /\s/.test(t)) return false;
  return /^https?:\/\/\S+\.(gif|webp)(\?\S*)?$/i.test(t) || /\.giphy\.com\/media\//i.test(t);
}

function _chatRenduContenu(texte) {
  return _estUrlGif(texte)
    ? `<img src="${esc(texte)}" loading="lazy" style="max-width:220px;max-height:220px;border-radius:10px;display:block;">`
    : esc(texte);
}

async function _giphyRechercher(query) {
  const url = query
    ? `https://api.giphy.com/v1/gifs/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(query)}&limit=24&rating=pg-13&lang=fr`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${GIPHY_API_KEY}&limit=24&rating=pg-13`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('giphy_' + res.status);
  const data = await res.json();
  return (data.data || []).map(g => ({ id: g.id, apercu: g.images.fixed_height_small.url, plein: g.images.fixed_height.url }));
}

// Verrou de scroll d'arrière-plan tant qu'au moins un volet (.sheet-body) est
// ouvert — centralisé via MutationObserver plutôt que dupliqué dans chaque
// fonction d'ouverture/fermeture (une dizaine de points d'entrée différents
// entre index.html/diete.js/programme-client.js, pas tous nettoyés au même
// endroit). Technique classique iOS Safari : body en position:fixed pendant le
// verrou, restauration exacte du scroll au déverrouillage.
(function () {
  let scrollYAvantLock = 0, verrouille = false;
  function appliquerVerrouScroll() {
    const doitVerrouiller = !!document.querySelector('.sheet-body');
    if (doitVerrouiller && !verrouille) {
      scrollYAvantLock = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = '-' + scrollYAvantLock + 'px';
      document.body.style.width = '100%';
      verrouille = true;
    } else if (!doitVerrouiller && verrouille) {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      window.scrollTo(0, scrollYAvantLock);
      verrouille = false;
    }
  }
  if (typeof document !== 'undefined' && document.body) {
    new MutationObserver(appliquerVerrouScroll).observe(document.body, { childList: true });
  }
})();


// Compresse une photo avant upload (côté navigateur) : côté le plus long ramené à 1800px max,
// JPEG qualité 0.85 — assez fin pour des avant/après, ~5-10x plus léger qu'une photo de téléphone.
// Garde l'orientation EXIF (le canvas applique la rotation), et retombe sur le fichier d'origine
// si le format n'est pas lisible (HEIC sur navigateur non compatible…) ou si le résultat est plus gros.
async function compresserImagePourUpload(file, maxCote = 1800, qualite = 0.85) {
  try {
    if (!file || !/^image\//.test(file.type || '') || /gif|svg/.test(file.type)) return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const ratio = Math.min(1, maxCote / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * ratio), h = Math.round(bmp.height * ratio);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', qualite));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (e) { return file; }
}

// ── Carte de personnage (radar de développement musculaire) — partagée coach + client ──
const CARTE_AXES = ['Pecs', 'Dos', 'Épaules', 'Bras', 'Quadris', 'Ischios', 'Fessiers', 'Mollets'];
// Axes spéciaux stockés dans la même table (jamais tracés sur le radar) : score de définition + fourchette de gras estimé.
const CARTE_DEF = 'Définition', CARTE_GRAS_MIN = 'Gras min', CARTE_GRAS_MAX = 'Gras max';

// Renvoie { 'YYYY-MM-01': { axe: score } } trié par mois ; {} si la table n'existe pas encore.
async function chargerCarteClient(clientId) {
  try {
    const base = `${SUPABASE_URL}/rest/v1/client_carte_personnage?client_id=eq.${encodeURIComponent(clientId)}&order=mois.asc&select=mois,axe,score`;
    let res = await fetch(base + '&brouillon=eq.false', { headers: supaHeaders() });
    if (!res.ok) res = await fetch(base, { headers: supaHeaders() }); // colonne "brouillon" pas encore créée (SQL non exécuté)
    if (!res.ok) return {};
    const out = {};
    (await res.json()).forEach(r => { (out[r.mois] = out[r.mois] || {})[r.axe] = r.score; });
    return out;
  } catch (e) { return {}; }
}

// SVG du radar. axes = libellés affichés (ordre = sens horaire depuis le haut), now/prev = { axe: score }.
function _carteRadarSvg(axes, now, prev) {
  const n = axes.length;
  if (n < 3) return '';
  const cx = 170, cy = 140, R = 98;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * v / 100, cy + Math.sin(a) * R * v / 100]; };
  const poly = f => axes.map((a, i) => pt(i, f(a)).map(x => x.toFixed(1)).join(',')).join(' ');
  let s = '';
  [25, 50, 75, 100].forEach(l => { s += `<polygon points="${poly(() => l)}" fill="none" stroke="#2d3142" stroke-width="1"/>`; });
  axes.forEach((a, i) => {
    const [x, y] = pt(i, 100);
    s += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#2d3142" stroke-width="1"/>`;
    const [lx, ly] = pt(i, 122);
    const anchor = lx < cx - 5 ? 'end' : lx > cx + 5 ? 'start' : 'middle';
    s += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" font-size="12" fill="#e8eaf0">${a}</text>`;
    s += `<text x="${lx.toFixed(1)}" y="${(ly + 18).toFixed(1)}" text-anchor="${anchor}" font-size="11" fill="#1D9E75">${now[a] ?? ''}</text>`;
  });
  if (prev) s += `<polygon points="${poly(a => prev[a] ?? 0)}" fill="none" stroke="#8892a4" stroke-width="1.5" stroke-dasharray="4 3"/>`;
  s += `<polygon points="${poly(a => now[a] ?? 0)}" fill="#1D9E7533" stroke="#1D9E75" stroke-width="2"/>`;
  axes.forEach((a, i) => { const [x, y] = pt(i, now[a] ?? 0); s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#1D9E75"/>`; });
  return `<svg viewBox="0 0 340 290" width="100%" role="img" aria-label="Carte de compétence">${s}</svg>`;
}

// Bloc complet (radar + légende + plus gros progrès) pour le mois le plus récent vs le précédent.
function _carteHtml(carte) {
  const mois = Object.keys(carte || {}).sort();
  if (!mois.length) return '';
  const m = mois[mois.length - 1], now = carte[m];
  const prev = mois.length > 1 ? carte[mois[mois.length - 2]] : null;
  const axes = CARTE_AXES.filter(a => now[a] != null);
  let best = null;
  if (prev) axes.forEach(a => { if (prev[a] != null) { const d = now[a] - prev[a]; if (!best || d > best.d) best = { a, d }; } });
  const label = new Date(m + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return `<div style="font-size:11px;color:#8892a4;margin-bottom:2px;">Mise à jour : ${label}</div>
    ${_carteRadarSvg(axes, now, prev)}
    <div style="display:flex;gap:14px;justify-content:center;font-size:11px;color:#8892a4;">
      <span><span style="display:inline-block;width:10px;height:10px;background:#1D9E75;border-radius:2px;margin-right:5px;"></span>Ce mois-ci</span>
      ${prev ? `<span><span style="display:inline-block;width:10px;border-top:2px dashed #8892a4;margin-right:5px;vertical-align:middle;"></span>Mois précédent</span>` : ''}
    </div>
    ${now[CARTE_DEF] != null ? `<div style="background:#1e2230;border-radius:10px;padding:10px 12px;margin-top:10px;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;"><span style="font-size:11px;color:#8892a4;">Définition</span>
        <span><span style="font-size:20px;font-weight:600;">${now[CARTE_DEF]}</span>${prev && prev[CARTE_DEF] != null ? ` <span style="font-size:11px;color:${now[CARTE_DEF]>=prev[CARTE_DEF]?'#1D9E75':'#e05c5c'};">${now[CARTE_DEF]>=prev[CARTE_DEF]?'+':''}${now[CARTE_DEF]-prev[CARTE_DEF]}</span>` : ''}</span></div>
      <div style="height:5px;background:#2d3142;border-radius:3px;margin:6px 0 4px;"><div style="width:${now[CARTE_DEF]}%;height:5px;background:#1D9E75;border-radius:3px;"></div></div>
      ${now[CARTE_GRAS_MIN] != null && now[CARTE_GRAS_MAX] != null ? `<div style="font-size:11px;color:#8892a4;">Taux de fat ${now[CARTE_GRAS_MIN]}–${now[CARTE_GRAS_MAX]} %</div>` : ''}
    </div>` : ''}
    ${best && best.d > 0 ? `<div style="background:#1e2230;border-radius:10px;padding:8px 12px;margin-top:10px;font-size:12px;display:flex;justify-content:space-between;"><span>Plus gros progrès</span><span style="color:#1D9E75;font-weight:600;">${best.a} +${best.d}</span></div>` : ''}`;
}

// Recadrage d'une photo avant import : cadre fixe (ratio 4:3 par défaut), l'utilisateur déplace et zoome la photo
// dessous (glisser, pincer, curseur). Résout un File JPEG recadré, ou null si annulé. Les repères pointillés au
// milieu montrent la bande qui sera visible dans le bandeau replié (voir _pcMachineHtml).
function recadrerPhotoModal(file, ratio = 4 / 3) {
  return new Promise(async resolve => {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { resolve(file); return; }
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const src = document.createElement('canvas');
    src.width = Math.round(bmp.width * k); src.height = Math.round(bmp.height * k);
    src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height);
    const FW = Math.min(window.innerWidth - 32, 480), FH = Math.round(FW / ratio);
    const cover = Math.max(FW / src.width, FH / src.height);
    let zoom = 1, ox = 0, oy = 0; // ox/oy = décalage du centre de l'image par rapport au centre du cadre
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(5,6,10,.97);z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;touch-action:none;';
    ov.innerHTML = `<div style="color:#e8eaf0;font-size:14px;font-weight:600;">Recadre ta photo</div>
      <div id="rcFrame" style="position:relative;width:${FW}px;height:${FH}px;overflow:hidden;border-radius:10px;background:#000;cursor:grab;touch-action:none;">
        <div id="rcGuide" style="position:absolute;left:0;right:0;top:33%;bottom:33%;border-top:1px dashed rgba(255,255,255,.7);border-bottom:1px dashed rgba(255,255,255,.7);pointer-events:none;z-index:2;"></div>
      </div>
      <div style="color:#8892a4;font-size:11.5px;text-align:center;max-width:${FW}px;">Glisse pour déplacer, pince ou utilise le curseur pour zoomer. Les pointillés montrent la partie visible dans le bandeau ; le reste s'affiche quand on l'agrandit.</div>
      <input id="rcZoom" type="range" min="1" max="4" step="0.01" value="1" style="width:${Math.min(FW, 300)}px;">
      <div style="display:flex;gap:10px;"><button id="rcAnnuler" style="padding:11px 22px;background:#2d3142;border:none;border-radius:10px;color:#e8eaf0;font-size:15px;cursor:pointer;">Annuler</button>
      <button id="rcOk" style="padding:11px 26px;background:linear-gradient(135deg,#378ADD,#2260a8);border:none;border-radius:10px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">Valider</button></div>`;
    document.body.appendChild(ov);
    const frame = ov.querySelector('#rcFrame');
    src.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;user-select:none;-webkit-user-drag:none;';
    frame.insertBefore(src, frame.firstChild);
    const clamp = () => {
      const w = src.width * cover * zoom, h = src.height * cover * zoom;
      ox = Math.max(-(w - FW) / 2, Math.min((w - FW) / 2, ox));
      oy = Math.max(-(h - FH) / 2, Math.min((h - FH) / 2, oy));
    };
    const draw = () => {
      clamp();
      const s = cover * zoom;
      src.style.transform = `translate(${FW / 2 + ox - src.width * s / 2}px,${FH / 2 + oy - src.height * s / 2}px) scale(${s})`;
    };
    draw();
    const ptrs = new Map(); let pinch0 = null;
    frame.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); frame.setPointerCapture(e.pointerId); frame.style.cursor = 'grabbing';
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; } });
    frame.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      const p = ptrs.get(e.pointerId); const nx = e.clientX, ny = e.clientY;
      if (ptrs.size === 2 && pinch0) {
        ptrs.set(e.pointerId, { x: nx, y: ny });
        const [a, b] = [...ptrs.values()]; zoom = Math.max(1, Math.min(4, pinch0.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d));
        ov.querySelector('#rcZoom').value = zoom;
      } else { ox += nx - p.x; oy += ny - p.y; ptrs.set(e.pointerId, { x: nx, y: ny }); }
      draw();
    });
    const fin = e => { ptrs.delete(e.pointerId); pinch0 = null; frame.style.cursor = 'grab'; };
    frame.addEventListener('pointerup', fin); frame.addEventListener('pointercancel', fin);
    ov.querySelector('#rcZoom').addEventListener('input', e => { zoom = parseFloat(e.target.value); draw(); });
    frame.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(1, Math.min(4, zoom * (e.deltaY < 0 ? 1.1 : 0.9))); ov.querySelector('#rcZoom').value = zoom; draw(); }, { passive: false });
    ov.querySelector('#rcAnnuler').onclick = () => { ov.remove(); resolve(null); };
    ov.querySelector('#rcOk').onclick = () => {
      const s = cover * zoom;
      const sw = FW / s, sh = FH / s;
      const sx = src.width / 2 - ox / s - sw / 2, sy = src.height / 2 - oy / s - sh / 2;
      const out = document.createElement('canvas'); out.width = 1000; out.height = Math.round(1000 / ratio);
      out.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, out.width, out.height);
      out.toBlob(b => { ov.remove(); resolve(b ? new File([b], 'machine.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.8);
    };
  });
}

// ── Recherche tolérante (exercices) ──
// Ignore majuscules, accents, tirets, apostrophes, ponctuation et espaces en trop,
// des deux côtés. Mots dans n'importe quel ordre : chaque mot tapé doit apparaître
// dans le nom (« machine incline » → « Développé incliné machine »).
// Ne sert qu'à filtrer : les noms affichés et enregistrés restent ceux de la base.
function normRecherche(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim();
}
function rechercheCorrespond(nom, q) {
  const mots = normRecherche(q).split(' ').filter(Boolean);
  if (!mots.length) return true;
  const n = normRecherche(nom);
  return mots.every(m => n.includes(m));
}
