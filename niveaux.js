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
  'Soulevé de terre':        { zones: ['ischios', 'fessiers'],                              h: [1.00, 1.25, 1.50, 1.75, 2.10, 2.40, 2.90, 3.25], bas: true },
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
// Groupe sans étalon mesuré : ses exercices démarrent au rang de ces exercices de base (page Calibrage). Le premier qui a une mesure compte.
const NV_RELAIS = {
  'Epaules (anterieur)': ['Développé couché barre'], 'Epaules (latéral)': ['Développé couché barre'], 'Triceps': ['Développé couché barre'],
  'Epaules (posterieur)': ['Tractions'], 'Dos (trapèzes)': ['Tractions'], 'Lombaires': ['Soulevé de terre', 'RDL'],
  'Mollets': ['Squat'], 'Adducteurs': ['Squat'], 'Abducteurs': ['Squat'],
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
  const getOu = async (avec, sans) => { if (salles || NV_SERIES_VALIDEES_COMPTES.includes(clientId)) { const r = await fetch(`${SUPABASE_URL}/rest/v1/${avec}`, { headers: supaHeaders() }); if (r.ok) return r.json(); } return sans ? get(sans) : null; };
  const libresSel = (x, m) => `client_seances_libres_series?select=exercice_id,exercice_nom,charge,reps,rir${m || ''},client_seances_libres!inner(client_id,date${x})&client_seances_libres.client_id=eq.${encodeURIComponent(clientId)}&charge=not.is.null&limit=5000`;
  const [exercices, profil, mens, libres, progs, calibrations, sallesCli] = await Promise.all([
    getOu('exercices?select=id,nom,groupe_musculaire,type_charge&limit=1000', 'exercices?select=id,nom,groupe_musculaire&limit=1000'),
    get(`client_profils?client_id=eq.${encodeURIComponent(clientId)}&select=sexe`),
    get(`mensurations?client_id=eq.${encodeURIComponent(clientId)}&poids=not.is.null&order=date.desc&limit=1&select=date,poids`),
    salles ? getOu(libresSel(',salle_id', ',machine_id'), libresSel('')) : getOu(libresSel(',salle_id'), libresSel('')),
    get(`client_programmes?client_id=eq.${encodeURIComponent(clientId)}&order=created_at.asc&select=id,created_at,client_programme_blocs!client_programme_blocs_client_programme_id_fkey(id,ordre,client_programme_seances(client_programme_exercices(id,exercice_id,nom)))`),
    get(`client_calibrations?client_id=eq.${encodeURIComponent(clientId)}&order=date.asc,id.asc&select=*`),
    salles ? get(`client_salles?client_id=eq.${encodeURIComponent(clientId)}&order=ordre.asc,id.asc&select=id,principale`) : [],
  ]);
  const idsParExo = [];
  progs.forEach(p => (p.client_programme_blocs || []).forEach(b => (b.client_programme_seances || []).forEach(s => (s.client_programme_exercices || []).forEach(e => idsParExo.push(e.id)))));
  const logsParExo = {};
  for (let i = 0; i < idsParExo.length; i += 150) {
    const ids = idsParExo.slice(i, i + 150).join(',');
    for (let off = 0; ; off += 1000) {
      const req = plus => `client_programme_logs?client_programme_exercice_id=in.(${ids})&charge=not.is.null&select=client_programme_exercice_id,semaine,numero_serie,charge,reps,rir,updated_at${plus}&order=id.asc&limit=1000&offset=${off}`;
      const rows = salles ? await getOu(req(',valide,salle_id'), null) || await getOu(req(',valide'), req(''))
        : NV_SERIES_VALIDEES_COMPTES.includes(clientId) ? await getOu(req(',valide'), req('')) : await get(req(''));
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
  // Machine ou poulie faite dans une autre salle que la principale : progression comptée à part (autre machine, autre charge),
  // pour qu'un changement de salle ne compte ni comme un progrès ni comme une baisse. Séries sans salle = salle principale.
  // Autre machine pour le même exercice : à part aussi.
  const cleExo = (lib, salle, machine) => lib.nom + (lib.type_charge === 'machine' && donnees.nbSalles >= 2 && salle != null && +salle !== +donnees.sallePrincipale ? '@' + salle : '')
    + (lib.type_charge === 'machine' && machine != null ? '#' + machine : '');
  (donnees.progs || []).forEach((prog, pi) => (prog.client_programme_blocs || []).forEach((b, bi) => (b.client_programme_seances || []).forEach(se => (se.client_programme_exercices || []).forEach(ex => {
    const lib = donnees.exercices.find(l => l.id === ex.exercice_id) || donnees.exercices.find(l => l.nom.toLowerCase() === (ex.nom || '').toLowerCase());
    if (!lib) return;
    (donnees.logsParExo[ex.id] || []).forEach(l => {
      if (cutoff && l.updated_at && new Date(l.updated_at).getTime() > cutoff) return;
      const charge = chargeTotale(lib.nom, l.charge), reps = parseFloat(l.reps);
      if (!(charge > 0) || !(reps > 0)) return;
      const eff = Math.min(30, reps + (parseFloat(l.rir) || 0));
      const cle = cleExo(lib, l.salle_id, null);
      (parEx[cle] = parEx[cle] || { nom: lib.nom, groupe: lib.groupe_musculaire, sets: [] }).sets.push({ ordre: pi * 1e6 + (b.ordre || bi) * 1e4 + (l.semaine || 0), t: l.updated_at ? new Date(l.updated_at).getTime() : null, e1rm: charge * (1 + eff / 30), charge, reps });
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
    const salle = l.salle_id != null ? l.salle_id : (l.client_seances_libres && l.client_seances_libres.salle_id);
    const cle = cleExo(lib, salle, l.machine_id);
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
    calParEx[c.exercice_nom] = { t, e1rm: charge * (1 + eff / 30), charge, reps, page: c.series != null };
  });
  Object.keys(calParEx).forEach(nom => {
    const lib = donnees.exercices.find(x => x.nom.toLowerCase() === nom.toLowerCase());
    const e = parEx[nom] || (parEx[nom] = { nom, groupe: lib ? lib.groupe_musculaire : '', sets: [] });
    e.sets = e.sets.filter(x => x.t == null || x.t >= calParEx[nom].t);
    // Page Calibrage (sans RIR) : refaire la même charge et les mêmes reps ensuite, même avec un RIR noté, n'est pas un progrès
    const cal = calParEx[nom];
    if (cal.page) e.sets = e.sets.map(x => x.charge <= cal.charge && x.reps <= cal.reps && x.e1rm > cal.e1rm ? { ...x, e1rm: cal.e1rm } : x);
    e.sets.push({ ordre: 2e8, t: calParEx[nom].t, e1rm: calParEx[nom].e1rm, charge: calParEx[nom].charge, reps: calParEx[nom].reps });
    e.calibre = true; e.calE1rm = calParEx[nom].e1rm;
  });
  const exos = Object.keys(parEx).map(cle => {
    const e = parEx[cle]; e.cle = cle;
    e.sets.sort((a, b) => a.ordre - b.ordre);
    e.best = Math.max(...e.sets.map(s => s.e1rm));
    const debut = e.sets.filter(x => x.ordre <= e.sets[0].ordre + 3).slice(0, 30); // départ = les 4 premières semaines
    e.base = e.calibre ? e.calE1rm : Math.max(...debut.map(s => s.e1rm));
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
  if (e.calibre) ordre = 2e8; // calibré : le départ est la calibration, pas la première séance qui a suivi
  else if (libre && ordre < 1e8 && libre.t && libre.t < Math.min(...e.sets.filter(s => s.ordre < 1e8).map(s => s.t || Date.now()))) ordre = libre.ordre;
  const moment = sets => ({ ordre: sets[0].ordre, t: Math.max(...sets.map(s => s.t || Date.now())) });
  const semaine1 = e.sets.filter(s => s.ordre === ordre), debut = moment(semaine1);
  // Même machine déjà faite dans une autre salle (ligne commencée avant celle-ci) : on repart du niveau atteint là-bas à ce moment-là.
  const premier = x => Math.min(...x.sets.map(s => s.t || Date.now()));
  const avant = ((res && res.exos) || []).filter(x => x.nom === e.nom && x.cle !== e.cle && (premier(x) - premier(e) || (x.cle < e.cle ? -1 : 1)) < 0)
    .map(x => { const sets = x.sets.filter(s => _nvAuPlusTard(s, debut)); return sets.length ? nvNiveauExo(Object.assign({}, x, { sets, best: _nvMax(sets) }), res, nvDepartsExo(x, res)) : null; })
    .filter(n => n != null);
  if (avant.length) return [{ niv: Math.max(...avant), ref: _nvMax(semaine1) }];
  const departs = [{ niv: 2, ref: _nvMax(semaine1) }], zones = NV_ZONES_GROUPE[e.groupe] || [];
  const etalons = ((res && res.exos) || []).filter(x => x.etalon && x.seuils);
  let refs = etalons.filter(x => NV_ETALONS[x.nom].zones.some(z => zones.includes(z)));
  if (!refs.length) refs = (NV_RELAIS[e.groupe] || []).map(n => etalons.find(x => x.nom === n)).filter(Boolean).slice(0, 1);
  refs.forEach(x => {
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
    // Déjà un niveau sur cet exercice dans une autre salle ou sur une autre machine : pas un « premier niveau débloqué »
    const connu = de == null && avant.exos.some(y => y.nom === lib.nom && nvNiveauExo(y, avant) != null);
    return Object.assign(r, { nouveau: de == null && !connu, de: de == null ? vers : de, vers: de == null ? vers : Math.max(de, vers), record: !!a && e.best > a.best * 1.005,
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

// Dessin du corps : 100 Ko, chargé seulement quand on affiche l'avatar. Incrémenter ?v= si corps-anatomie.js change.
let _nvCorpsPromesse = null, _nvCorpsNo = 0;
function _nvCorpsCharger() {
  if (window.NV_CORPS) return Promise.resolve();
  return _nvCorpsPromesse = _nvCorpsPromesse || new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'corps-anatomie.js?v=1';
    s.onload = ok;
    s.onerror = () => { _nvCorpsPromesse = null; ko(new Error('corps_indisponible')); };
    document.head.appendChild(s);
  });
}
// Éclaircit (k > 0) ou assombrit (k < 0) une couleur #rrggbb.
function _nvTeinte(c, k) { return '#' + [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16); return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0'); }).join(''); }

// Avatar anatomique 2D, de face et de dos (corps d'homme ou de femme selon res.sexe) : chaque muscle est coloré selon le niveau de sa
// zone ; les zones qui ont PROGRESSÉ sur la période pulsent. Toucher une zone = son nom et son niveau. opts : { jours, infoId }.
async function nvAvatarMonter(cont, res, avant, opts) {
  opts = opts || {};
  if (!cont) return;
  try { await _nvCorpsCharger(); } catch(e) { cont.textContent = 'Dessin indisponible, vérifie ta connexion.'; return; }
  // Variables CSS : theme.js ne touche pas à ce dessin, et il suit un changement de thème sans être refait.
  const corps = NV_CORPS[res.sexe === 'F' ? 'F' : 'H'], no = ++_nvCorpsNo;
  const fig = (cle, titre) => {
    const grads = {};
    const muscles = corps[cle].m.map(([z, traces]) => {
      const zone = z && z !== 'cheveux' ? z : '', d = zone && res.zones[zone], prog = zone && nvZoneProgresse(res, avant, zone);
      let fill = z === 'cheveux' ? 'var(--nvh)' : 'var(--nvm)';
      if (d) { const c = nvCouleur(d.niv), id = 'nvc' + no + cle + c.slice(1); grads[id] = c; fill = `url(#${id})`; }
      const clic = zone && opts.cliquable !== false;
      return traces.map(p => `<path d="${p}" style="fill:${fill};${clic ? 'cursor:pointer;' : ''}" ${clic ? `data-z="${zone}"` : ''} ${prog ? 'class="nv-pulse"' : ''}/>`).join('');
    }).join('');
    const fond = corps[cle].m.map(([, traces]) => traces.map(p => `<path d="${p}"/>`).join('')).join(''); // silhouette : les mêmes tracés, épaissis
    const defs = Object.entries(grads).map(([id, c]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${_nvTeinte(c, .28)}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${_nvTeinte(c, -.16)}"/></linearGradient>`).join('');
    return `<div style="flex:1;text-align:center;min-width:0;"><svg class="nv-corps" viewBox="${corps[cle].v}" style="width:100%;max-height:440px;display:block;"><defs>${defs}</defs><g class="nv-fond">${fond}</g>${muscles}</svg><div style="font-size:11px;color:#8892a4;margin-top:4px;">${titre}</div></div>`;
  };
  cont.style.height = 'auto'; cont.style.minHeight = '0';
  cont.innerHTML = `<style>.nv-corps{--nvs:#2b3042;--nvm:#4a5169;--nvh:#363c50}.nv-fond{fill:var(--nvs);stroke:var(--nvs);stroke-width:16;stroke-linejoin:round}html[data-theme="light"] .nv-corps{--nvs:#e4e6f4;--nvm:#c3c6dc;--nvh:#8f94b3}@keyframes nvp{0%,100%{opacity:1}50%{opacity:.55}}.nv-pulse{animation:nvp 1.6s ease-in-out infinite}</style><div style="display:flex;gap:6px;width:100%;">${fig('f', 'Face')}${fig('d', 'Dos')}</div>`;
  if (opts.cliquable !== false) cont.addEventListener('click', e => {
    const info = document.getElementById(opts.infoId || 'nvZoneInfo'); if (!info) return;
    const z = e.target.getAttribute && e.target.getAttribute('data-z');
    if (!z) { info.textContent = 'Touche une zone du corps pour voir son niveau.'; return; }
    const dz = res.zones[z];
    const fleche = nvZoneProgresse(res, avant, z) ? ` <span style="color:#1D9E75;">▲ progression sur ${opts.jours || 30} jours</span>` : '';
    info.innerHTML = dz ? `<b>${NV_ZONE_NOM[z] || z}</b> — ${dz.etalon ? nvRang(dz.niv) + ' · ' + _nvEsc(dz.src.nom) : nvRang(dz.niv) + ' · ' + _nvEsc(dz.src.nom)}${fleche}` : `<b>${NV_ZONE_NOM[z] || z}</b> — pas encore de données`;
  });
}
