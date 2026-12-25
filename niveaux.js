// ═══ Niveaux par muscle — module partagé (app client + console) ═══════════════════════════════════
// Principe (inspiré de Liftoff) : un niveau par groupe musculaire, affiché sur un avatar 3D dont les zones se colorent, plus un radar
// des 6 grandes régions du corps (maintenant vs il y a X jours).
//  • Exercices ÉTALONS (barre libre, comparables d'une salle à l'autre) : 1RM estimé (Epley, RIR pris en compte) ramené au poids de
//    corps → rang absolu (Bois…Olympien) via des barèmes en multiples du poids de corps (coefficient réduit pour les femmes).
//  • Machines/isolations calibrées : si la zone possède un étalon, la machine part du rang de l'étalon puis progresse (+15 % = +1 rang).
//  • Sinon, pour les autres exercices (machines, isolations) : AUCUN barème absolu — deux machines « leg extension » ne se valent pas. On
//    mesure seulement la progression du client contre lui-même (meilleur 1RM estimé vs ses débuts), plafonnée au rang « Or ».
// Rien n'est stocké : tout est recalculé à partir des logs (client_programme_logs), du poids de corps (mensurations) et du sexe.
const NV_RANGS = ['Bois', 'Bronze', 'Argent', 'Or', 'Platine', 'Diamant', 'Champion', 'Titan', 'Olympien'];
const NV_COULEURS = ['#8b6b4a', '#c27a3c', '#aab3c5', '#f0c443', '#3fd0c4', '#5aa7ff', '#a98bff', '#f0508a', '#ffb020'];
// seuils (× poids de corps) pour passer Bronze, Argent, Or, Platine, Diamant, Champion, Titan, Olympien — barème homme
const NV_ETALONS = {
  'Développé couché barre':  { zones: ['pecs'],                                             h: [0.50, 0.75, 1.00, 1.25, 1.50, 1.75, 2.00, 2.25], bas: false },
  'Développé incliné barre': { zones: ['pecs'],                                             h: [0.40, 0.65, 0.85, 1.05, 1.30, 1.50, 1.75, 2.00], bas: false },
  'Squat':                   { zones: ['quadris', 'fessiers'],                              h: [0.75, 1.00, 1.25, 1.50, 1.75, 2.00, 2.50, 2.75], bas: true },
  'RDL':                     { zones: ['ischios', 'fessiers'],                              h: [0.75, 1.00, 1.25, 1.50, 1.75, 2.00, 2.40, 2.75], bas: true },
  'Hip thrust barre libre':  { zones: ['fessiers'],                                         h: [0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25], bas: true },
  'Développé militaire haltères': { zones: ['epaules'],                                     h: [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85], bas: false }, // charge d'UN haltère
  'Tractions':               { zones: ['lats', 'biceps'],                                    h: [1.05, 1.20, 1.35, 1.50, 1.70, 1.90, 2.10, 2.30], bas: false, pdc: true }, // charge = lest, ratio = (poids+lest)/poids
  'Dips pdc':                { zones: ['triceps'], h: [1.15, 1.35, 1.55, 1.80, 2.05, 2.30, 2.55, 2.80], bas: false, pdc: true }, // charge = lest, ratio = (poids+lest)/poids
  'Crunch au sol':           { zones: ['abdos'], label: 'Crunch au sol (disque sur la poitrine)', h: [0.35, 0.45, 0.55, 0.70, 0.85, 1.00, 1.20, 1.40], bas: false, pdc: true, part: 0.3 }, // charge = lest ; le buste pèse ~30 % du poids de corps
  'Rowing barre':            { zones: ['traps'], label: 'Rowing barre (pronation)',          h: [0.40, 0.60, 0.80, 1.00, 1.20, 1.40, 1.65, 1.90], bas: false },
};
const NV_ZONES_GROUPE = {
  'Pectoraux': ['pecs'], 'Dos (dorsaux)': ['lats'], 'Dos (trapèzes)': ['traps'], 'Dos (global)': ['lats', 'traps'],
  'Epaules (anterieur)': ['epaules'], 'Epaules (latéral)': ['epaules'], 'Epaules (posterieur)': [],
  'Biceps': ['biceps'], 'Triceps': ['triceps'], 'Abdos': ['abdos'], 'Lombaires': [],
  'Quadriceps': ['quadris'], 'Ischios': ['ischios'], 'Fessiers': ['fessiers'], 'Mollets': [],
};
const NV_ZONE_NOM = { pecs: 'Pectoraux', lats: 'Dorsaux', traps: 'Trapèzes', lombaires: 'Lombaires', epaules: 'Épaules', delt_ar: 'Deltoïdes postérieurs', biceps: 'Biceps', triceps: 'Triceps', abdos: 'Abdos', quadris: 'Quadriceps', ischios: 'Ischios', fessiers: 'Fessiers', mollets: 'Mollets' };
// Régions du radar : moyenne du niveau de leurs zones, une zone sans donnée comptant pour 0.
const NV_REGIONS = [
  { nom: 'Dos', zones: ['lats', 'traps'] }, { nom: 'Pectoraux', zones: ['pecs'] }, { nom: 'Bras', zones: ['biceps', 'triceps'] }, { nom: 'Épaules', zones: ['epaules'] }, { nom: 'Jambes', zones: ['quadris', 'ischios', 'fessiers'] },
];
const _nvEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function nvNiveauDepuisRatio(ratio, seuils) {
  if (ratio < seuils[0]) return 1 + Math.max(0, ratio) / seuils[0];
  for (let i = 0; i < seuils.length - 1; i++) if (ratio < seuils[i + 1]) return (i + 2) + (ratio - seuils[i]) / (seuils[i + 1] - seuils[i]);
  return 9;
}
// Rang = 9 grands rangs, chacun coupé en 3 paliers (Argent I, II, III) → un déblocage toutes les quelques semaines de progression.
const NV_ROMAIN = ['I', 'II', 'III'];
const nvSous = niv => niv >= 9 ? 3 : Math.min(3, Math.floor((niv - Math.floor(niv)) * 3) + 1);
const nvPalier = niv => niv == null ? 0 : Math.floor(Math.min(niv, 8.999) * 3);        // ordinal unique : change à chaque déblocage
const nvFracPalier = niv => niv >= 9 ? 1 : ((niv * 3) % 1);                           // 0..1 dans le palier courant
const NV_SALLES_COMPTES = ['yohanp', 'perrineayot']; // plusieurs salles : test sur ces comptes seulement (pas de passe-droit coach)
const NV_SERIES_VALIDEES_COMPTES = ['yohanp', 'perrineayot']; // programme : seules les séries validées comptent (test, pas de passe-droit coach)
const NV_ZONES_VERROU = [...new Set(Object.values(NV_ETALONS).flatMap(e => e.zones))]; // zones qui exigent un étalon calibré
const nvEtalonsDeZone = z => Object.keys(NV_ETALONS).filter(n => NV_ETALONS[n].zones.includes(z));
const nvRang = niv => NV_RANGS[Math.max(0, Math.min(8, Math.floor(niv) - 1))];
const nvRangComplet = niv => nvRang(niv) + ' ' + NV_ROMAIN[nvSous(niv) - 1];
const nvCouleur = niv => niv == null ? '#2a2f3f' : NV_COULEURS[Math.max(0, Math.min(8, Math.floor(niv) - 1))];

// Charge tout ce qu'il faut pour un client : bibliothèque d'exercices, programmes + logs (paginés), dernier poids, sexe.
async function nvChargerClient(clientId) {
  const get = async url => { const r = await fetch(`${SUPABASE_URL}/rest/v1/${url}`, { headers: supaHeaders() }); return r.ok ? r.json() : []; };
  // Plusieurs salles (comptes de test seulement) : on lit en plus la salle de chaque séance et le type de charge des exos.
  // Repli sur la lecture habituelle si sql/2026-12-23_salles.sql n'est pas encore exécuté.
  const salles = NV_SALLES_COMPTES.includes(clientId);
  const getOu = async (avec, sans) => { if (salles || NV_SERIES_VALIDEES_COMPTES.includes(clientId)) { const r = await fetch(`${SUPABASE_URL}/rest/v1/${avec}`, { headers: supaHeaders() }); if (r.ok) return r.json(); } return get(sans); };
  const libresSel = (x, m) => `client_seances_libres_series?select=exercice_id,exercice_nom,charge,reps,rir${m || ''},client_seances_libres!inner(client_id,date${x})&client_seances_libres.client_id=eq.${encodeURIComponent(clientId)}&charge=not.is.null&limit=5000`;
  const [exercices, profil, mens, libres, progs, calibrations, sallesCli] = await Promise.all([
    getOu('exercices?select=id,nom,groupe_musculaire,type_charge&limit=1000', 'exercices?select=id,nom,groupe_musculaire&limit=1000'),
    get(`client_profils?client_id=eq.${encodeURIComponent(clientId)}&select=sexe`),
    get(`mensurations?client_id=eq.${encodeURIComponent(clientId)}&poids=not.is.null&order=date.desc&limit=1&select=date,poids`),
    salles ? getOu(libresSel(',salle_id', ',machine_id'), libresSel('')) : getOu(libresSel(',salle_id'), libresSel('')),
    get(`client_programmes?client_id=eq.${encodeURIComponent(clientId)}&order=created_at.asc&select=id,created_at,client_programme_blocs!client_programme_blocs_client_programme_id_fkey(id,ordre,client_programme_seances(client_programme_exercices(id,exercice_id,nom)))`),
    get(`client_calibrations?client_id=eq.${encodeURIComponent(clientId)}&order=date.asc,id.asc&select=exercice_nom,charge,reps,rir,date`),
    salles ? get(`client_salles?client_id=eq.${encodeURIComponent(clientId)}&order=ordre.asc,id.asc&select=id,principale`) : [],
  ]);
  const idsParExo = [];
  progs.forEach(p => (p.client_programme_blocs || []).forEach(b => (b.client_programme_seances || []).forEach(s => (s.client_programme_exercices || []).forEach(e => idsParExo.push(e.id)))));
  const logsParExo = {};
  for (let i = 0; i < idsParExo.length; i += 150) {
    const ids = idsParExo.slice(i, i + 150).join(',');
    for (let off = 0; ; off += 1000) {
      const req = plus => `client_programme_logs?client_programme_exercice_id=in.(${ids})&charge=not.is.null&select=client_programme_exercice_id,semaine,numero_serie,charge,reps,rir,updated_at${plus}&order=id.asc&limit=1000&offset=${off}`;
      const rows = NV_SERIES_VALIDEES_COMPTES.includes(clientId) ? await getOu(req(',valide'), req('')) : await get(req(''));
      // valide === false : série remplie mais pas validée par le client → ne compte pas
      rows.forEach(l => { if (l.valide === false) return; (logsParExo[l.client_programme_exercice_id] = logsParExo[l.client_programme_exercice_id] || []).push(l); });
      if (rows.length < 1000) break;
    }
  }
  const princ = (sallesCli || []).find(x => x.principale) || (sallesCli || [])[0];
  return { exercices, progs, logsParExo, libres, calibrations, poids: mens[0] ? mens[0].poids : null, sexe: (profil[0] && profil[0].sexe) || null,
    sallePrincipale: princ ? princ.id : null, nbSalles: (sallesCli || []).length };
}

// Calcule les niveaux. cutoff (ms) : ne garde que les séries loggées jusque-là → compare « maintenant » et « il y a X jours ».
function nvCalculer(donnees, cutoff, poids, sexe) {
  poids = parseFloat(poids) || 0;
  const parEx = {};
  // Tractions : la charge saisie est le lest, le poids du corps compte toujours (0 kg de lest = tractions au poids de corps)
  const chargeTotale = (nom, c) => (NV_ETALONS[nom] && NV_ETALONS[nom].pdc) ? (poids ? poids * (NV_ETALONS[nom].part || 1) + (parseFloat(c) || 0) : 0) : parseFloat(c);
  (donnees.progs || []).forEach((prog, pi) => (prog.client_programme_blocs || []).forEach((b, bi) => (b.client_programme_seances || []).forEach(se => (se.client_programme_exercices || []).forEach(ex => {
    const lib = donnees.exercices.find(l => l.id === ex.exercice_id) || donnees.exercices.find(l => l.nom.toLowerCase() === (ex.nom || '').toLowerCase());
    if (!lib) return;
    (donnees.logsParExo[ex.id] || []).forEach(l => {
      if (cutoff && l.updated_at && new Date(l.updated_at).getTime() > cutoff) return;
      const charge = chargeTotale(lib.nom, l.charge), reps = parseFloat(l.reps);
      if (!(charge > 0) || !(reps > 0)) return;
      const eff = Math.min(30, reps + (parseFloat(l.rir) || 0));
      (parEx[lib.nom] = parEx[lib.nom] || { nom: lib.nom, groupe: lib.groupe_musculaire, sets: [] }).sets.push({ ordre: pi * 1e6 + (b.ordre || bi) * 1e4 + (l.semaine || 0), t: l.updated_at ? new Date(l.updated_at).getTime() : null, e1rm: charge * (1 + eff / 30), charge, reps });
    });
  }))));
  // Séances libres (enregistrées + série en cours validée à la salle) : mêmes calculs, rangées après les programmes
  [].concat(donnees.libres || [], donnees.libresLive || []).forEach(l => {
    const lib = (l.exercice_id && donnees.exercices.find(x => x.id === l.exercice_id)) || donnees.exercices.find(x => x.nom.toLowerCase() === (l.exercice_nom || '').toLowerCase());
    if (!lib) return;
    const date = l.date || (l.client_seances_libres && l.client_seances_libres.date);
    const charge = chargeTotale(lib.nom, l.charge), reps = parseFloat(l.reps);
    if (!(charge > 0) || !(reps > 0)) return;
    if (cutoff && date && new Date(date).getTime() > cutoff) return;
    const eff = Math.min(30, reps + (parseFloat(l.rir) || 0));
    // Machine ou poulie faite dans une autre salle que la principale : progression comptée à part (autre machine, autre charge),
    // pour qu'un changement de salle ne compte ni comme un progrès ni comme une baisse. Séries sans salle = salle principale.
    const salle = l.salle_id != null ? l.salle_id : (l.client_seances_libres && l.client_seances_libres.salle_id);
    const cle = lib.nom + (lib.type_charge === 'machine' && donnees.nbSalles >= 2 && salle != null && +salle !== +donnees.sallePrincipale ? '@' + salle : '')
      + (lib.type_charge === 'machine' && l.machine_id != null ? '#' + l.machine_id : ''); // autre machine pour le même exercice : à part aussi
    (parEx[cle] = parEx[cle] || { nom: lib.nom, groupe: lib.groupe_musculaire, sets: [] }).sets.push({ ordre: 1e8 + Math.floor((date ? new Date(date).getTime() : Date.now()) / 6048e5), t: date ? new Date(date).getTime() : null, e1rm: charge * (1 + eff / 30), charge, reps });
  });
  // Calibrations manuelles (kg × reps saisis par le client) : la plus récente par exercice fait foi — les séries antérieures sont ignorées
  // pour cet exercice, ce qui permet aussi de recaler un rang à la baisse (blessure, reprise).
  const calParEx = {};
  (donnees.calibrations || []).forEach(c => {
    const t = c.date ? new Date(c.date).getTime() : Date.now();
    if (cutoff && t > cutoff) return;
    const charge = chargeTotale(c.exercice_nom, c.charge), reps = parseFloat(c.reps);
    if (!(charge > 0) || !(reps > 0)) return;
    const eff = Math.min(30, reps + (parseFloat(c.rir) || 0));
    calParEx[c.exercice_nom] = { t, e1rm: charge * (1 + eff / 30), charge, reps };
  });
  Object.keys(calParEx).forEach(nom => {
    const lib = donnees.exercices.find(x => x.nom.toLowerCase() === nom.toLowerCase());
    const e = parEx[nom] || (parEx[nom] = { nom, groupe: lib ? lib.groupe_musculaire : '', sets: [] });
    e.sets = e.sets.filter(x => x.t == null || x.t >= calParEx[nom].t);
    e.sets.push({ ordre: 2e8, t: calParEx[nom].t, e1rm: calParEx[nom].e1rm, charge: calParEx[nom].charge, reps: calParEx[nom].reps });
    e.calibre = true; e.calE1rm = calParEx[nom].e1rm;
  });
  const exos = Object.keys(parEx).map(cle => {
    const e = parEx[cle]; e.cle = cle;
    e.sets.sort((a, b) => a.ordre - b.ordre);
    e.best = Math.max(...e.sets.map(s => s.e1rm));
    const debut = e.sets.filter(x => x.ordre <= e.sets[0].ordre + 3).slice(0, 30); // départ = les 4 premières semaines
    e.base = Math.max(...debut.map(s => s.e1rm));
    e.prog = e.base > 0 ? (e.best / e.base - 1) * 100 : 0;
    e.nbSets = e.sets.length;
    const et = e.cle === e.nom ? NV_ETALONS[e.nom] : null;
    if (et && poids && (!et.calibOnly || e.calibre)) { // calibOnly : seule la saisie manuelle fait foi (les logs peuvent venir d'une machine)
      const coef = sexe === 'F' ? (et.bas ? 0.8 : 0.6) : 1;
      const seuils = et.pdc ? (et.part && et.part < 1 ? et.h : et.h.map(x => 1 + (x - 1) * (sexe === 'F' ? 0.6 : 1))) : et.h.map(x => x * coef); // poids de corps : le plancher est 1× (tractions), pas de coef femme sur le crunch
      const bestRef = et.calibOnly ? e.calE1rm : e.best; e.seuils = seuils; e.ratio = bestRef / poids; e.niv = nvNiveauDepuisRatio(e.ratio, seuils); e.etalon = true;
    } else if (e.nbSets >= 3) { e.niv = Math.max(1, Math.min(4, 1 + Math.max(0, e.prog) / 15)); e.etalon = false; } // plafonné à « Or »
    return e;
  });
  const zones = {};
  const prio = (cur, niv, e, abs) => { if ((abs && !cur.etalon) || (abs === cur.etalon && niv > cur.niv)) { cur.niv = niv; cur.src = e; cur.etalon = abs; } };
  // 1) étalons (absolus) ; 2) machines/isolations CALIBRÉES : si la zone a un étalon, la 1re performance de la machine vaut le rang de
  // l'étalon, puis chaque +15 % de charge = +1 rang, au plus +1 rang au-dessus de l'étalon (seul un étalon fait monter plus haut). Sans étalon dans la zone → ancienne règle (progression seule, plafond « Or »).
  exos.forEach(e => { if (e.niv != null && e.etalon) NV_ETALONS[e.nom].zones.forEach(z => prio(zones[z] || (zones[z] = { niv: 0, src: null, etalon: false }), e.niv, e, true)); });
  const verrous = {};
  const ancres = {}; Object.keys(zones).forEach(z => { ancres[z] = zones[z].niv; });
  exos.forEach(e => {
    if (e.niv == null || e.etalon) return;
    (NV_ZONES_GROUPE[e.groupe] || []).forEach(z => {
      const cur = zones[z] || (zones[z] = { niv: 0, src: null, etalon: false });
      if (ancres[z] != null) { if (e.nbSets >= 3) prio(cur, Math.min(9, ancres[z] + Math.min(1, Math.max(0, e.prog) / 15)), e, true); }
      else if (NV_ZONES_VERROU.includes(z)) { delete zones[z]; verrous[z] = true; } // zone verrouillée : aucun étalon calibré
      else prio(cur, e.niv, e, false);
    });
  });
  NV_ZONES_VERROU.forEach(z => { if (!zones[z]) verrous[z] = true; });
  return { exos, zones, verrous, poids, sexe };
}
// Niveau d'UN exercice (affiché en séance et en fin de séance ; n'entre pas dans le calcul des muscles) :
//  • exercice étalon : son rang absolu ;
//  • sinon : il DÉMARRE au rang du muscle, donné par les étalons de la zone, puis monte avec la progression contre soi-même. Le rang de départ est
//    figé (rang de l'étalon quand l'exercice a commencé, ou à la première mesure de l'étalon si elle est venue après) : progresser au
//    développé couché ne fait donc pas monter le pec deck. Aucun étalon pour ce muscle : la première semaine vaut Bronze I ;
//  • machine du tableau NV_DEPART_MACHINE : si la charge de la première semaine donne un meilleur rang que le muscle, on part de celui-là ;
//  • même machine dans une autre salle : elle démarre au niveau déjà atteint sur cet exercice, quelle que soit la charge affichée.
//  Paliers de plus en plus durs. Depuis Bronze I : +15 % de 1RM estimé = Argent, +35 % Or, +60 % Platine, +90 % Diamant, +130 % Champion,
//  +180 % Titan, +250 % Olympien. En partant de plus haut, l'écart entre deux rangs reste le même (Platine → Diamant = 1,90 / 1,60 = +19 %).
const NV_SEUILS_EXO = [1, 1.15, 1.35, 1.6, 1.9, 2.3, 2.8, 3.5];
// Charge (kg) pour 10 reps à l'échec, homme de 80 kg : [Argent, Or, Platine, Diamant]. Ramenée au poids du client, × 0,6 (haut) / 0,8 (bas) pour
// les femmes. Ordre de grandeur (les machines varient) : ne sert qu'au DÉPART, plafonné à Diamant I. Pas de barème pour les autres exercices.
const NV_DEPART_MACHINE = {
  'Leg presse': { kg: [130, 180, 230, 290], bas: true }, 'Presse horizontale': { kg: [90, 120, 150, 190], bas: true },
  'Hack squat': { kg: [60, 90, 120, 150], bas: true }, 'Squat smith machine': { kg: [60, 80, 95, 110], bas: true },
  'Squat pendulaire': { kg: [40, 60, 80, 100], bas: true }, 'Leg extension': { kg: [45, 60, 80, 100], bas: true },
  'Leg curl assis': { kg: [40, 55, 70, 85], bas: true }, 'Leg curl allongé': { kg: [35, 45, 60, 75], bas: true },
  'Hip thrust machine': { kg: [80, 110, 140, 175], bas: true },
  'Développé couché machine': { kg: [45, 60, 80, 95] }, 'Développé incliné machine': { kg: [40, 50, 65, 80] },
  'Développé militaire machine': { kg: [30, 40, 55, 70] }, 'Pec deck': { kg: [40, 55, 70, 85] },
  'Tirage poitrine': { kg: [45, 60, 75, 90] }, 'Rowing machine': { kg: [45, 60, 80, 95] },
};
function _nvDepartMachine(nom, e1rm, res) {
  const m = NV_DEPART_MACHINE[nom]; if (!m || !res || !(res.poids > 0)) return null;
  const k = m.kg, coef = res.sexe === 'F' ? (m.bas ? 0.8 : 0.6) : 1, kg = e1rm * 30 / 40 * 80 / res.poids / coef; // équivalent 10 reps, homme de 80 kg
  return Math.max(2, Math.min(6, nvNiveauDepuisRatio(kg, [2 * k[0] - k[1], ...k]))); // Bronze I : un écart Argent → Or sous l'Argent
}
// inverse de nvNiveauDepuisRatio sur NV_SEUILS_EXO (en dessous de Bronze I → Bronze I)
function _nvRatioExo(niv) {
  const S = NV_SEUILS_EXO; if (niv <= 2) return S[0]; if (niv >= 9) return S[7];
  const i = Math.floor(niv) - 2; return S[i] + (niv - Math.floor(niv)) * (S[i + 1] - S[i]);
}
// Série s faite au plus tard au moment m ? Deux séries de programme (ou deux séances perso) se comparent par semaine, le reste par date.
const _nvGenre = o => o >= 2e8 ? 2 : o >= 1e8 ? 1 : 0;
const _nvAuPlusTard = (s, m) => _nvGenre(s.ordre) === _nvGenre(m.ordre) ? s.ordre <= m.ordre : (s.t || Date.now()) <= m.t;
const _nvMax = sets => sets.reduce((k, s) => Math.max(k, s.e1rm), 0);
// Départs possibles d'un exercice non étalon : [{ niv, ref }] = « quand son 1RM estimé valait ref, il valait le rang niv ».
function nvDepartsExo(e, res) {
  // Départ = première semaine d'entraînement. Les séances perso sont rangées après les programmes : si elles ont commencé avant, ce sont elles.
  let ordre = e.sets[0].ordre;
  const libre = e.sets.find(s => s.ordre >= 1e8);
  if (libre && ordre < 1e8 && libre.t && libre.t < Math.min(...e.sets.filter(s => s.ordre < 1e8).map(s => s.t || Date.now()))) ordre = libre.ordre;
  const moment = sets => ({ ordre: sets[0].ordre, t: Math.max(...sets.map(s => s.t || Date.now())) });
  const semaine1 = e.sets.filter(s => s.ordre === ordre), debut = moment(semaine1);
  // Même machine déjà faite dans une autre salle (ligne commencée avant celle-ci) : on repart du niveau atteint là-bas à ce moment-là.
  const premier = x => Math.min(...x.sets.map(s => s.t || Date.now()));
  const avant = ((res && res.exos) || []).filter(x => x.nom === e.nom && x.cle !== e.cle && (premier(x) - premier(e) || (x.cle < e.cle ? -1 : 1)) < 0)
    .map(x => { const sets = x.sets.filter(s => _nvAuPlusTard(s, debut)); return sets.length ? nvNiveauExo(Object.assign({}, x, { sets, best: _nvMax(sets) }), res, nvDepartsExo(x, res)) : null; })
    .filter(n => n != null);
  if (avant.length) return [{ niv: Math.max(...avant), ref: _nvMax(semaine1) }];
  const departs = [{ niv: 2, ref: _nvMax(semaine1) }], zones = NV_ZONES_GROUPE[e.groupe] || [];
  ((res && res.exos) || []).filter(x => x.etalon && x.seuils && NV_ETALONS[x.nom].zones.some(z => zones.includes(z))).forEach(x => {
    let sets = x.sets.filter(s => _nvAuPlusTard(s, debut)), ref = departs[0].ref;
    if (!sets.length) { // étalon mesuré après le début de l'exercice : on part du niveau de l'exercice à ce moment-là
      const premier = x.sets.reduce((k, s) => (s.t || Date.now()) < (k.t || Date.now()) ? s : k, x.sets[0]);
      sets = x.sets.filter(s => s.ordre === premier.ordre); const m = moment(sets);
      ref = Math.max(ref, _nvMax(e.sets.filter(s => _nvAuPlusTard(s, m))));
    }
    departs.push({ niv: nvNiveauDepuisRatio(_nvMax(sets) / res.poids, x.seuils), ref });
  });
  const machine = _nvDepartMachine(e.nom, departs[0].ref, res);
  if (machine) departs.push({ niv: machine, ref: departs[0].ref });
  return departs;
}
function nvNiveauExo(e, res, departs) {
  if (!e || !e.sets || !e.sets.length) return null;
  if (e.etalon && e.niv != null) return e.niv;
  const n = (departs || nvDepartsExo(e, res)).filter(d => d.ref > 0).map(d => nvNiveauDepuisRatio(_nvRatioExo(d.niv) * Math.max(1, e.best / d.ref), NV_SEUILS_EXO));
  return n.length ? Math.max(...n) : null;
}
// Exercices d'une séance entre deux calculs. liste : [{ nom, exId, faites, nb, sets: [{charge,reps,rir}] }], dans l'ordre de la séance.
// Rend { nom, faites, nb, charge, reps } + { de, vers, nouveau, record, pct, meilleure } quand l'exercice a un niveau.
function nvExosSeance(donnees, avant, apres, liste) {
  const e1 = s => (parseFloat(s.charge) || 0) * (1 + Math.min(30, (parseFloat(s.reps) || 0) + (parseFloat(s.rir) || 0)) / 30);
  return liste.map(x => {
    const top = (x.sets || []).filter(s => parseFloat(s.reps) > 0).sort((a, b) => e1(b) - e1(a) || b.reps - a.reps)[0];
    const r = { nom: x.nom, faites: x.faites, nb: x.nb, charge: top ? parseFloat(top.charge) || 0 : 0, reps: top ? +top.reps : 0 };
    if (x.sansNiveau) return r;
    const lib = donnees.exercices.find(l => l.id === x.exId) || donnees.exercices.find(l => l.nom.toLowerCase() === (x.nom || '').toLowerCase());
    const avantDe = e => avant.exos.find(a => a.cle === e.cle);
    const e = lib && apres.exos.find(a => { if (a.nom !== lib.nom) return false; const p = avantDe(a); return !p || a.sets.length > p.sets.length; });
    if (!e) return r;
    const departs = e.etalon ? null : nvDepartsExo(e, apres), vers = nvNiveauExo(e, apres, departs); if (vers == null) return r;
    const a = avantDe(e), de = a ? nvNiveauExo(a, avant, departs) : null, m = e.sets.reduce((k, s) => s.e1rm > k.e1rm ? s : k, e.sets[0]);
    return Object.assign(r, { nouveau: de == null, de: de == null ? vers : de, vers: de == null ? vers : Math.max(de, vers), record: !!a && e.best > a.best * 1.005,
      pct: a ? (e.best / a.best - 1) * 100 : 0, meilleure: { charge: Math.round(m.charge * 10) / 10, reps: m.reps } });
  });
}
const nvZoneProgresse = (res, avant, id) => { if (!avant) return false; const a = avant && avant.zones[id], n = res.zones[id]; return !!(n && (!a || n.niv > a.niv + 0.05)); };
function nvValeurRegion(res, reg) {
  const n = reg.zones.map(z => { const d = res.zones[z]; return d ? Math.max(0, Math.min(1, (d.niv - 1) / 8)) : 0; }); // 1 = niveau « Olympien »
  return n.reduce((a, b) => a + b, 0) / n.length;
}
function nvRadarSvg(res, avant, jours, libelleAvant) {
  const cx = 150, cy = 140, R = 92;
  const pt = (i, v) => { const a = (-90 + i * 360 / NV_REGIONS.length) * Math.PI / 180; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  const poly = vals => vals.map((v, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ');
  const now = NV_REGIONS.map(r => nvValeurRegion(res, r)), prec = avant ? NV_REGIONS.map(r => nvValeurRegion(avant, r)) : null;
  let s = '';
  // un anneau par rang atteint (Bronze → Olympien), coloré comme le rang ; le dernier = bord
  for (let n = 2; n <= 9; n++) s += `<polygon points="${poly(Array(NV_REGIONS.length).fill((n - 1) / 8))}" fill="none" stroke="${NV_COULEURS[n - 1]}" stroke-opacity="${n === 9 ? .85 : .38}" stroke-width="${n === 9 ? 1.6 : 1}"/>`;
  NV_REGIONS.forEach((r, i) => {
    const [x, y] = pt(i, 1); s += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#2c3a58"/>`;
    const [lx, ly] = pt(i, 1.2); const anc = lx < cx - 8 ? 'end' : lx > cx + 8 ? 'start' : 'middle';
    s += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anc}" font-size="12" fill="#c9d1e6">${r.nom}</text>`;
  });
  if (prec) s += `<polygon points="${poly(prec)}" fill="#8892a433" stroke="#8892a4" stroke-width="1.5" stroke-dasharray="4 3"/>`;
  s += `<polygon points="${poly(now)}" fill="#4fc3f733" stroke="#4fc3f7" stroke-width="2"/>`;
  now.forEach((v, i) => { const [x, y] = pt(i, v); s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#4fc3f7"/>`; });
  return `<svg viewBox="-24 0 348 285" width="100%" role="img" aria-label="Radar des régions du corps">${s}</svg>
    <div style="display:flex;gap:14px;justify-content:center;flex-wrap:wrap;font-size:11.5px;color:#8892a4;margin-top:-6px;">
      <span><span style="display:inline-block;width:10px;height:10px;background:#4fc3f7;border-radius:2px;margin-right:5px;"></span>Maintenant</span>
      ${prec ? `<span><span style="display:inline-block;width:12px;border-top:2px dashed #8892a4;margin-right:5px;vertical-align:middle;"></span>${libelleAvant || 'Il y a ' + jours + ' jours'}</span>` : ''}
      <span>anneaux = rangs · bord = Olympien</span></div>`;
}
function nvLegendeHtml() {
  return NV_RANGS.map((r, i) => `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;margin:2px 8px 2px 0;"><span style="width:10px;height:10px;border-radius:3px;background:${NV_COULEURS[i]};"></span>${r}</span>`).join('')
    + `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;"><span style="width:10px;height:10px;border-radius:3px;background:#2a2f3f;"></span>pas de données</span>`;
}

// Avatar anatomique 2D, de face et de dos : chaque muscle est coloré selon le niveau de sa zone ; les zones qui ont PROGRESSÉ sur la
// période pulsent. Toucher une zone = son nom et son niveau. opts : { jours, infoId }.
// Silhouette maison (générée point par point) : s = contour du corps, f = muscles de face, d = de dos. Moitié droite seulement
// (x = écart au centre), l'autre moitié est son miroir.
const NV_CORPS = {"s":"M0 46C1.6 22.3 9.3 48 11 50C12.7 52 10 57.6 12 60C14 62.4 20.1 65.4 25 67C29.9 68.6 40.9 69.3 46 71C51.1 72.7 57.7 75.7 61 79C64.3 82.3 67.6 89.3 69 94C70.4 98.7 69.9 106.9 71 112C72.1 117.1 75.1 124.9 77 130C78.9 135.1 82.4 142.3 84 148C85.6 153.7 87 164 88 170C89 176 89.4 185.7 91 190C92.6 194.3 97.4 197 99 200C100.6 203 102.3 209.1 102 211C101.7 212.9 97.7 210.9 97 213C96.3 215.1 97.9 223.6 97 226C96.1 228.4 92.7 230 91 230C89.3 230 86.4 228.6 85 226C83.6 223.4 82.1 216.3 81 212C79.9 207.7 78.9 200.9 77 196C75.1 191.1 70.4 183.1 68 178C65.6 172.9 62.1 164.9 60 160C57.9 155.1 54.7 148.3 53 144C51.3 139.7 49.1 130 48 130C46.9 130 45.7 139.4 45 144C44.3 148.6 42.7 156.9 43 162C43.3 167.1 45.6 174.3 47 180C48.4 185.7 51.9 195.7 53 202C54.1 208.3 55.1 217.4 55 224C54.9 230.6 53.3 241.7 52 248C50.7 254.3 47.3 262.9 46 268C44.7 273.1 42.9 278.9 43 284C43.1 289.1 46.7 298 47 304C47.3 310 46.4 319.4 45 326C43.6 332.6 38.7 344.3 37 350C35.3 355.7 33.1 362 33 366C32.9 370 34.1 375 36 378C37.9 381 44.7 384.7 46 387C47.3 389.3 49.3 393 45 394C40.7 395 20.4 396 16 394C11.6 392 14.1 384.6 14 380C13.9 375.4 15.6 367.4 15 362C14.4 356.6 11.4 348.6 10 342C8.6 335.4 5.3 322.6 5 316C4.7 309.4 7.7 301.4 8 296C8.3 290.6 7.7 284.6 7 278C6.3 271.4 3.8 257.4 3 250C2.2 242.6 1.9 230.9 1.5 226C1.1 221.1 0.2 241.7 0 216C-0.2 190.3 -1.6 69.7 0 46Z","f":[["traps",["M10 61C13.2 60.6 15.6 64.8 20 67C24.4 69.2 33.2 70.6 32 72C30.8 73.4 20 73 14 74C8 75 4 78 2 77C0 76 2.4 72.2 4 69C5.6 65.8 6.8 61.4 10 61Z"]],["epaules",["M47 75C50 74.4 54.2 76.2 58 80C61.8 83.8 64.2 88 66 94C67.8 100 68.2 107 67 110C65.8 113 63 111.4 60 109C57 106.6 55.4 103.2 52 98C48.6 92.8 44 87.6 43 83C42 78.4 44 75.6 47 75Z"]],["pecs",["M1.5 81C4.4 74.2 9.1 77.2 16 77C22.9 76.8 29.6 76.2 36 80C42.4 83.8 45.8 89.8 48 96C50.2 102.2 50.6 106.2 47 111C43.4 115.8 37.2 118.4 30 120C22.8 121.6 16.7 120.8 11 119C5.3 117.2 3.4 118.6 1.5 111C-0.4 103.4 -1.4 87.8 1.5 81Z"]],["biceps",["M53 110C54.2 106 59.4 109.8 63 113C66.6 116.2 68.6 120.6 71 126C73.4 131.4 75.8 136 75 140C74.2 144 70.6 147.4 67 146C63.4 144.6 59.8 140.2 57 133C54.2 125.8 51.8 114 53 110Z"]],["",["M66 149C66.8 143.2 70.8 142 74 143C77.2 144 79.6 147.8 82 154C84.4 160.2 85.4 167.2 86 174C86.6 180.8 86.6 185 85 188C83.4 191 81 192.2 78 189C75 185.8 72.4 180 70 172C67.6 164 65.2 154.8 66 149Z"]],["abdos",["M1.5 124C3.8 121.4 10.3 122 13 123C15.7 124 15 126.4 15 129C15 131.6 15.7 134.6 13 136C10.3 137.4 3.8 138.4 1.5 136C-0.8 133.6 -0.8 126.6 1.5 124Z","M1.5 139C3.8 136.4 10.3 137.8 13 139C15.7 140.2 15 142.4 15 145C15 147.6 15.7 150.6 13 152C10.3 153.4 3.8 154.6 1.5 152C-0.8 149.4 -0.8 141.6 1.5 139Z","M1.5 155C3.8 152.4 10.3 153.8 13 155C15.7 156.2 15 158.4 15 161C15 163.6 15.7 166.6 13 168C10.3 169.4 3.8 170.6 1.5 168C-0.8 165.4 -0.8 157.6 1.5 155Z","M1.5 171C3.8 163.4 9.9 169 13 171C16.1 173 17.4 175.6 17 181C16.6 186.4 14.1 192.4 11 198C7.9 203.6 3.4 214.4 1.5 209C-0.4 203.6 -0.8 178.6 1.5 171Z","M18 124C20.8 119 26.6 124.6 32 123C37.4 121.4 42.8 113.8 45 116C47.2 118.2 44.2 126.8 43 134C41.8 141.2 39.6 144.4 39 152C38.4 159.6 42 165.2 40 172C38 178.8 33.2 181.2 29 186C24.8 190.8 20.8 198.8 19 196C17.2 193.2 20.2 181.6 20 172C19.8 162.4 18.4 157.6 18 148C17.6 138.4 15.2 129 18 124Z"]],["",["M3 216C5 208.4 11 204 14 202C17 200 18.2 200.8 18 206C17.8 211.2 14.8 219.6 13 228C11.2 236.4 10.8 245.6 9 248C7.2 250.4 5.2 246.4 4 240C2.8 233.6 1 223.6 3 216Z"]],["quadris",["M41 183C43.2 182.2 46.8 191.8 49 200C51.2 208.2 52 214.4 52 224C52 233.6 51 239.2 49 248C47 256.8 44.2 266.4 42 268C39.8 269.6 38 264 38 256C38 248 42 238.4 42 228C42 217.6 38.2 213 38 204C37.8 195 38.8 183.8 41 183Z","M31 187C34 188.2 36.4 197 38 206C39.6 215 39.8 221.6 39 232C38.2 242.4 36.2 251.6 34 258C31.8 264.4 30.8 266.4 28 264C25.2 261.6 21.6 254.8 20 246C18.4 237.2 19.4 229.2 20 220C20.6 210.8 20.8 206.6 23 200C25.2 193.4 28 185.8 31 187Z","M15 230C17.4 230.4 17.6 244.4 20 252C22.4 259.6 25.8 262.4 27 268C28.2 273.6 28 277 26 280C24 283 20.2 284.6 17 283C13.8 281.4 11.8 278.6 10 272C8.2 265.4 7 258.4 8 250C9 241.6 12.6 229.6 15 230Z"]],["mollets",["M34 290C36.8 288.8 41.2 295.6 43 302C44.8 308.4 44.4 313.2 43 322C41.6 330.8 38.8 344 36 346C33.2 348 30.4 339.6 29 332C27.6 324.4 28 316.4 29 308C30 299.6 31.2 291.2 34 290Z","M14 290C17 288 20.8 295.6 23 302C25.2 308.4 25.6 312.8 25 322C24.4 331.2 22.6 345.6 20 348C17.4 350.4 14.4 341.2 12 334C9.6 326.8 7.6 320.8 8 312C8.4 303.2 11 292 14 290Z"]]],"d":[["traps",["M1.5 56C3 40.8 5.3 57.6 9 60C12.7 62.4 14 65.2 20 68C26 70.8 37 70.4 39 74C41 77.6 34.4 80 30 86C25.6 92 22.7 94 17 104C11.3 114 4.6 145.6 1.5 136C-1.6 126.4 0 71.2 1.5 56Z"]],["delt_ar",["M43 76C47.2 74.6 51.4 75.8 56 79C60.6 82.2 63.6 86 66 92C68.4 98 69.4 106 68 109C66.6 112 63.2 109.4 59 107C54.8 104.6 51.8 101.2 47 97C42.2 92.8 35.8 90.2 35 86C34.2 81.8 38.8 77.4 43 76Z"]],["lats",["M29 91C34.2 89.8 40.2 96 44 101C47.8 106 48.2 108.6 48 116C47.8 123.4 45.6 129.6 43 138C40.4 146.4 39.8 150.8 35 158C30.2 165.2 24.8 175.2 19 174C13.2 172.8 8.2 160.8 6 152C3.8 143.2 5.6 139 8 130C10.4 121 13.8 114.8 18 107C22.2 99.2 23.8 92.2 29 91Z"]],["triceps",["M62 111C63 109 65.4 111.2 68 115C70.6 118.8 73.2 124.2 75 130C76.8 135.8 78.2 142.2 77 144C75.8 145.8 71.8 142.8 69 139C66.2 135.2 64.4 130.6 63 125C61.6 119.4 61 113 62 111Z","M53 108C54.4 107.8 56.6 114.2 59 120C61.4 125.8 63.6 131.4 65 137C66.4 142.6 67.6 148 66 148C64.4 148 59.8 142.4 57 137C54.2 131.6 52.8 126.8 52 121C51.2 115.2 51.6 108.2 53 108Z"]],["",["M66 149C66.8 143.2 70.8 142 74 143C77.2 144 79.6 147.8 82 154C84.4 160.2 85.4 167.2 86 174C86.6 180.8 86.6 185 85 188C83.4 191 81 192.2 78 189C75 185.8 72.4 180 70 172C67.6 164 65.2 154.8 66 149Z"]],["",["M1.5 146C2.8 139.6 5.1 155.6 8 162C10.9 168.4 15.2 172.8 16 178C16.8 183.2 14.9 184.8 12 188C9.1 191.2 3.6 202.4 1.5 194C-0.6 185.6 0.2 152.4 1.5 146Z","M38 158C41.8 157.8 42.4 171.4 41 176C39.6 180.6 34.8 180.8 31 181C27.2 181.2 20.6 181.6 22 177C23.4 172.4 34.2 158.2 38 158Z"]],["fessiers",["M1.5 202C4 195.4 7.5 192 14 188C20.5 184 26.8 180.2 34 182C41.2 183.8 46.8 190 50 197C53.2 204 53.4 210.6 50 217C46.6 223.4 40.6 226.6 33 229C25.4 231.4 18.3 230.6 12 229C5.7 227.4 3.6 226.4 1.5 221C-0.6 215.6 -1 208.6 1.5 202Z"]],["ischios",["M38 232C41 224 47.2 221.2 50 224C52.8 226.8 52.8 237.2 52 246C51.2 254.8 48.6 260.4 46 268C43.4 275.6 41.2 284.8 39 284C36.8 283.2 35.2 274.4 35 264C34.8 253.6 35 240 38 232Z","M19 233C22.4 229.2 31.2 228.4 34 233C36.8 237.6 33.4 245.8 33 256C32.6 266.2 33.8 279.6 32 284C30.2 288.4 27 284.4 24 278C21 271.6 18 261 17 252C16 243 15.6 236.8 19 233Z","M4 232C5.6 225.8 12.8 228.6 15 233C17.2 237.4 14 245.4 15 254C16 262.6 20.4 269.8 20 276C19.6 282.2 15.6 287.4 13 285C10.4 282.6 8.8 274.6 7 264C5.2 253.4 2.4 238.2 4 232Z"]],["mollets",["M27 291C29.6 285 35.4 285.4 39 288C42.6 290.6 44.2 296.8 45 304C45.8 311.2 45.2 317.6 43 324C40.8 330.4 37.4 337.2 34 336C30.6 334.8 27.4 327 26 318C24.6 309 24.4 297 27 291Z","M10 290C13.6 286.6 21.4 285.8 24 291C26.6 296.2 23.4 307 23 316C22.6 325 24.2 333.2 22 336C19.8 338.8 15.2 335.6 12 330C8.8 324.4 6.4 316 6 308C5.6 300 6.4 293.4 10 290Z"]]]};
let _nvCorpsNo = 0;
// Éclaircit (k > 0) ou assombrit (k < 0) une couleur #rrggbb.
function _nvTeinte(c, k) { return '#' + [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0'); }).join(''); }

function nvAvatarMonter(cont, res, avant, opts) {
  opts = opts || {};
  if (!cont) return;
  // Variables CSS : theme.js ne touche pas à ce dessin, et il suit un changement de thème sans être refait.
  const no = ++_nvCorpsNo;
  const fig = (cle, titre) => {
    const grads = {};
    const moitie = NV_CORPS[cle].map(([z, traces]) => {
      const d = z && res.zones[z], prog = z && nvZoneProgresse(res, avant, z);
      let fill = 'var(--nvm)';
      if (d) { const c = nvCouleur(d.niv), id = 'nvc' + no + cle + c.slice(1); grads[id] = c; fill = `url(#${id})`; }
      return traces.map(p => `<path d="${p}" style="fill:${fill};${z && opts.cliquable !== false ? 'cursor:pointer;' : ''}" ${z && opts.cliquable !== false ? `data-z="${z}"` : ''} ${prog ? 'class="nv-pulse"' : ''}/>`).join('');
    }).join('');
    const defs = Object.entries(grads).map(([id, c]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${_nvTeinte(c, .32)}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${_nvTeinte(c, -.16)}"/></linearGradient>`).join('');
    const cote = `<path d="${NV_CORPS.s}" style="fill:var(--nvs);stroke:none"/>`;
    const tete = cle === 'f'
      ? '<path d="M-17 27C-19 6 -10 3 0 3S19 6 17 27C15 19 9 17 0 17S-15 19 -17 27Z" style="fill:var(--nvm);stroke:none"/>'
      : '<path d="M-17 30C-20 6 -10 3 0 3S20 6 17 30C15 44 8 49 0 49S-15 44 -17 30Z" style="fill:var(--nvm);stroke:none"/>';
    return `<div style="flex:1;text-align:center;min-width:0;"><svg class="nv-corps" viewBox="-102 0 204 398" style="width:100%;max-height:440px;display:block;"><defs>${defs}</defs>
      <g>${cote}</g><g transform="scale(-1 1)">${cote}</g>
      <g style="fill:var(--nvs);stroke:none"><circle cx="-18" cy="31" r="4.5"/><circle cx="18" cy="31" r="4.5"/><path d="M-17 26C-17 9 -10 4 0 4S17 9 17 26C17 43 8 53 0 53S-17 43 -17 26Z"/></g>${tete}
      <g>${moitie}</g><g transform="scale(-1 1)">${moitie}</g></svg><div style="font-size:11px;color:#8892a4;margin-top:4px;">${titre}</div></div>`;
  };
  cont.style.height = 'auto'; cont.style.minHeight = '0';
  cont.innerHTML = `<style>.nv-corps{--nvs:#2b3042;--nvm:#434a61;stroke:var(--nvs);stroke-width:1.3;stroke-linejoin:round}html[data-theme="light"] .nv-corps{--nvs:#e4e6f4;--nvm:#c8cbe0}@keyframes nvp{0%,100%{opacity:1}50%{opacity:.55}}.nv-pulse{animation:nvp 1.6s ease-in-out infinite}</style><div style="display:flex;gap:6px;width:100%;">${fig('f', 'Face')}${fig('d', 'Dos')}</div>`;
  if (opts.cliquable !== false) cont.addEventListener('click', e => {
    const info = document.getElementById(opts.infoId || 'nvZoneInfo'); if (!info) return;
    const z = e.target.getAttribute && e.target.getAttribute('data-z');
    if (!z) { info.textContent = 'Touche une zone du corps pour voir son niveau.'; return; }
    const dz = res.zones[z];
    const fleche = nvZoneProgresse(res, avant, z) ? ` <span style="color:#1D9E75;">▲ progression sur ${opts.jours || 30} jours</span>` : '';
    info.innerHTML = dz ? `<b>${NV_ZONE_NOM[z] || z}</b> — ${dz.etalon ? nvRang(dz.niv) + ' · ' + _nvEsc(dz.src.nom) : nvRang(dz.niv) + ' · ' + _nvEsc(dz.src.nom)}${fleche}` : `<b>${NV_ZONE_NOM[z] || z}</b> — pas encore de données`;
  });
}
