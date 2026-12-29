// ═══ Niveaux par muscle — module partagé (app client + console) ═══════════════════════════════════
// Principe (inspiré de Liftoff) : un niveau par groupe musculaire, affiché sur un avatar 3D dont les zones se colorent, plus un radar
// des 6 grandes régions du corps (maintenant vs il y a X jours).
//  • Exercices ÉTALONS (barre libre, comparables d'une salle à l'autre) : 1RM estimé (Epley, RIR pris en compte) ramené au poids de
//    corps → rang absolu (Bois…Olympien) via des barèmes en multiples du poids de corps (coefficient réduit pour les femmes).
//  • Un muscle sans étalon à lui prend celui d'un muscle qui travaille avec (NV_RELAIS). Les abdos ont le leur : le crunch au sol.
//  • Machines et isolations : pas de barème, deux machines ne se valent pas. Seule leur progression depuis le dernier test de l'étalon
//    compte, à moitié : +10 % sur la machine à pecs = +5 % sur le couché. Deux paliers au plus au-dessus du test : ensuite il faut refaire l'étalon.
//  • Aucun étalon : muscle « à calibrer » (ou, hors étalons, progression seule, plafonnée à « Or »).
//  • Fautes de frappe : valeurs impossibles ignorées (NV_MAX), record énorme d'un étalon compté pour le rang seulement une fois refait.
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
  'Développé militaire haltères': { zones: ['epaules'],                                     h: [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85], bas: false, f: 0.7 }, // charge d'UN haltère ; f = coefficient femme propre à cet exercice
  'Tractions':               { zones: ['lats', 'biceps'],                                    h: [1.05, 1.20, 1.35, 1.50, 1.70, 1.90, 2.10, 2.30], bas: false, pdc: true }, // charge = lest, ratio = (poids+lest)/poids
  'Dips pdc':                { zones: ['triceps'], h: [1.15, 1.35, 1.55, 1.80, 2.05, 2.30, 2.55, 2.80], bas: false, pdc: true }, // charge = lest, ratio = (poids+lest)/poids
  // Machines à délestage : la charge saisie est l'aide de la machine, ratio = (poids - délestage)/poids. Mêmes barres que sans aide.
  'Tractions délestées':     { zones: ['lats', 'biceps'],                                    h: [1.05, 1.20, 1.35, 1.50, 1.70, 1.90, 2.10, 2.30], bas: false, pdc: true, moins: true },
  'Dips délestés':           { zones: ['triceps'], h: [1.15, 1.35, 1.55, 1.80, 2.05, 2.30, 2.55, 2.80], bas: false, pdc: true, moins: true },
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
const NV_RELAIS = { epaules: 'pecs', triceps: 'pecs', traps: 'lats' }; // muscle sans étalon à lui → rang de départ donné par celui-ci
const NV_GAIN_PART = 0.5;    // on progresse plus vite sur une machine ou une isolation que sur l'étalon : son progrès compte à moitié
const NV_GAIN_MAX = 0.67;    // en rangs (2 paliers) : une isolation peut doubler en un an sans que la force double, au-delà seul un nouveau test fait monter
// Au-delà, c'est une faute de frappe : refusé à la saisie (_pcRefuse, slChamp), ignoré dans le calcul. Gainage, chaise… : les reps sont des secondes.
const NV_MAX = { charge: 600, reps: 100, rir: 10, secondes: 600 };
const NV_REPS_RANG = 15;     // étalon à la barre ou aux haltères : au-delà de 15 reps, l'estimation du max n'est plus fiable. Limite pour le rang seulement
const NV_ISOLE = 1.15;       // étalon : record plus de 15 % au-dessus de toutes les autres séances = à confirmer par une 2e séance
const _nvMaxDe = (champ, nom) => champ === 'reps' && /gainage|planche|chaise|isom[ée]tr/i.test(nom || '') ? NV_MAX.secondes : NV_MAX[champ];
// Valeur saisie possible ? Vide = oui. Accepte la virgule.
function nvPossible(champ, v, nom) {
  if (v == null || String(v).trim() === '') return true;
  const n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) || (n >= 0 && n <= _nvMaxDe(champ, nom)); // du texte n'est pas une valeur impossible, juste rien
}
const nvRefus = (champ, nom) => ({ charge: 'Charge', reps: 'Nombre de reps', rir: 'RIR' }[champ] || 'Valeur') + ` impossible : entre 0 et ${_nvMaxDe(champ, nom)}${champ === 'charge' ? ' kg' : ''}. Vérifie ta saisie.`;
const nvLeste = nom => !!(NV_ETALONS[nom] && NV_ETALONS[nom].pdc && !NV_ETALONS[nom].moins); // charge saisie = lest ajouté, 0 si rien
const nvDeleste = nom => !!(NV_ETALONS[nom] && NV_ETALONS[nom].moins); // charge saisie = aide de la machine : moins il y en a, plus c'est fort
const nvKgSouleves = (nom, c) => nvDeleste(nom) ? 0 : parseFloat(c) || 0; // pour les volumes : une aide n'est pas une charge soulevée
const nvEtalonsDeZone = z => [NV_RELAIS[z], z].flatMap(y => Object.keys(NV_ETALONS).filter(n => NV_ETALONS[n].zones.includes(y) && !nvDeleste(n)).slice(0, y === z ? 9 : 1)); // relais d'abord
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
  const libresSel = (x, m) => `client_seances_libres_series?select=exercice_id,exercice_nom,charge,reps,rir${m || ''},client_seances_libres!inner(client_id,date${x})&client_seances_libres.client_id=eq.${encodeURIComponent(clientId)}&reps=not.is.null&limit=5000`;
  const [exercices, profil, mens, libres, progs, calibrations, sallesCli] = await Promise.all([
    getOu('exercices?select=id,nom,groupe_musculaire,type_charge&limit=1000', 'exercices?select=id,nom,groupe_musculaire&limit=1000'),
    get(`client_profils?client_id=eq.${encodeURIComponent(clientId)}&select=sexe`),
    get(`mensurations?client_id=eq.${encodeURIComponent(clientId)}&poids=not.is.null&order=date.desc&limit=1&select=date,poids`),
    salles ? getOu(libresSel(',salle_id', ',machine_id,unilateral'), null).then(l => l || getOu(libresSel(',salle_id', ',machine_id'), libresSel(''))) : getOu(libresSel(',salle_id'), libresSel('')),
    get(`client_programmes?client_id=eq.${encodeURIComponent(clientId)}&order=created_at.asc&select=id,created_at,client_programme_blocs!client_programme_blocs_client_programme_id_fkey(id,ordre,client_programme_seances(client_programme_exercices(id,exercice_id,nom)))`),
    get(`client_calibrations?client_id=eq.${encodeURIComponent(clientId)}&order=date.asc,id.asc&select=*`),
    salles ? get(`client_salles?client_id=eq.${encodeURIComponent(clientId)}&order=ordre.asc,id.asc&select=id,principale`) : [],
  ]);
  const idsParExo = [], seanceDe = {};
  progs.forEach(p => (p.client_programme_blocs || []).forEach(b => (b.client_programme_seances || []).forEach(s => (s.client_programme_exercices || []).forEach(e => { idsParExo.push(e.id); seanceDe[e.id] = s; }))));
  const logsParExo = {};
  // Séries des exercices prévus et des exercices alternatifs (cle : colonne qui les rattache, rang : où les ranger)
  const lireSeries = async (table, cle, ids, rang) => {
    for (let i = 0; i < ids.length; i += 150) {
      const lot = ids.slice(i, i + 150).join(',');
      for (let off = 0; ; off += 1000) {
        const req = plus => `${table}?${cle}=in.(${lot})&reps=not.is.null&select=${cle},semaine,numero_serie,charge,reps,rir,updated_at${table === 'client_programme_logs' ? ',suggere' : ''}${plus}&order=id.asc&limit=1000&offset=${off}`;
        const rows = salles ? await getOu(req(',valide,salle_id,unilateral'), null) || await getOu(req(',valide,salle_id'), null) || await getOu(req(',valide'), req(''))
          : NV_SERIES_VALIDEES_COMPTES.includes(clientId) ? await getOu(req(',valide'), req('')) : await get(req(''));
        // valide === false : série remplie mais pas validée par le client ; suggere : charge calculée par le coach, pas faite → ne comptent pas
        rows.forEach(l => { if (l.valide === false || l.suggere) return; const k = rang(l[cle]); (logsParExo[k] = logsParExo[k] || []).push(l); });
        if (rows.length < 1000) break;
      }
    }
  };
  await lireSeries('client_programme_logs', 'client_programme_exercice_id', idsParExo, id => id);
  // Exercices alternatifs : ajoutés à leur séance comme des exercices à part ('q' + id), ils comptent sous leur propre nom
  const alternatifs = [];
  for (let i = 0; i < idsParExo.length; i += 150) {
    (await get(`client_programme_exercices_equivalents?programme_exercice_id=in.(${idsParExo.slice(i, i + 150).join(',')})&select=id,programme_exercice_id,exercice_id,nom`)).forEach(q => {
      alternatifs.push(q.id);
      seanceDe[q.programme_exercice_id].client_programme_exercices.push({ id: 'q' + q.id, exercice_id: q.exercice_id, nom: q.nom });
    });
  }
  await lireSeries('client_programme_logs_equivalents', 'equivalent_id', alternatifs, id => 'q' + id);
  const princ = (sallesCli || []).find(x => x.principale) || (sallesCli || [])[0];
  return { exercices, progs, logsParExo, libres, calibrations, poids: mens[0] ? mens[0].poids : null, sexe: (profil[0] && profil[0].sexe) || null,
    sallePrincipale: princ ? princ.id : null, nbSalles: (sallesCli || []).length };
}

// Calcule les niveaux. cutoff (ms) : ne garde que les séries loggées jusque-là → compare « maintenant » et « il y a X jours ».
function nvCalculer(donnees, cutoff, poids, sexe) {
  poids = parseFloat(poids) || 0;
  const parEx = {}, faits = {};
  // Niveau par exercice : toutes les séries faites comptent, avec ou sans charge, salles et machines confondues (voir nvNiveauxExos)
  const compter = (nom, seance, cle, ordre, t, e1rm) => {
    const f = faits[nom.toLowerCase()] = faits[nom.toLowerCase()] || {}, x = f[seance] = f[seance] || { n: 0, best: {}, ordre, t: t || Date.now() };
    x.n++; x.t = Math.min(x.t, t || Date.now()); if (e1rm > 0) x.best[cle] = Math.max(x.best[cle] || 0, e1rm);
  };
  // Tractions : la charge saisie est le lest, le poids du corps compte toujours (0 kg de lest = tractions au poids de corps)
  // Exercice délesté : le délestage est retiré du poids du corps ; pas noté = on ne connaît pas la force, la série compte seulement pour les points
  // Poids de corps noté à la place du lest (à 15 % près) : compté comme 0 de lest, sauf si la personne monte vraiment aussi haut
  // (elle a alors aussi des séries avec un lest entre 40 et 80 % de son poids).
  const nomDe = (id, n) => { const l = (id && donnees.exercices.find(x => x.id === id)) || donnees.exercices.find(x => x.nom.toLowerCase() === (n || '').toLowerCase()); return l ? l.nom : n || ''; };
  const grosLest = {}, noterLest = (nom, c) => { const k = nvLeste(nom) && poids ? parseFloat(c) / poids : 0; if (k > 0.4 && k < 0.8) grosLest[nom] = true; };
  (donnees.progs || []).forEach(p => (p.client_programme_blocs || []).forEach(b => (b.client_programme_seances || []).forEach(se => (se.client_programme_exercices || []).forEach(ex => (donnees.logsParExo[ex.id] || []).forEach(l => noterLest(nomDe(ex.exercice_id, ex.nom), l.charge))))));
  [].concat(donnees.libres || [], donnees.libresLive || []).forEach(l => noterLest(nomDe(l.exercice_id, l.exercice_nom), l.charge));
  (donnees.calibrations || []).forEach(c => noterLest(c.exercice_nom, c.charge));
  const lest = (nom, c) => { c = parseFloat(c) || 0; return poids && !grosLest[nom] && Math.abs(c / poids - 1) <= 0.15 ? 0 : c; };
  const rirOk = r => { r = parseFloat(r); return r > 0 && r <= NV_MAX.rir ? r : 0; }; // RIR impossible = pas noté
  const chargeTotale = (nom, c) => nvDeleste(nom) ? (poids && parseFloat(c) >= 0 ? Math.max(0, poids - parseFloat(c)) : 0) : (NV_ETALONS[nom] && NV_ETALONS[nom].pdc) ? (poids ? poids * (NV_ETALONS[nom].part || 1) + lest(nom, c) : 0) : parseFloat(c);
  // Machine ou poulie faite dans une autre salle que la principale : progression comptée à part (autre machine, autre charge),
  // pour qu'un changement de salle ne compte ni comme un progrès ni comme une baisse. Séries sans salle = salle principale.
  // Autre machine pour le même exercice : à part aussi.
  // Unilatéral : à part aussi, on n'a pas la même force qu'à deux bras ou deux jambes.
  const cleExo = (lib, salle, machine, uni) => lib.nom + (lib.type_charge === 'machine' && donnees.nbSalles >= 2 && salle != null && +salle !== +donnees.sallePrincipale ? '@' + salle : '')
    + (lib.type_charge === 'machine' && machine != null ? '#' + machine : '') + (uni ? '~u' : '');
  (donnees.progs || []).forEach((prog, pi) => (prog.client_programme_blocs || []).forEach((b, bi) => (b.client_programme_seances || []).forEach(se => (se.client_programme_exercices || []).forEach(ex => {
    const lib = donnees.exercices.find(l => l.id === ex.exercice_id) || donnees.exercices.find(l => l.nom.toLowerCase() === (ex.nom || '').toLowerCase());
    (donnees.logsParExo[ex.id] || []).forEach(l => {
      if (cutoff && l.updated_at && new Date(l.updated_at).getTime() > cutoff) return;
      const nom = lib ? lib.nom : ex.nom || '', charge = l.charge == null && !nvLeste(nom) ? 0 : chargeTotale(nom, l.charge), reps = parseFloat(l.reps);
      if (!(reps > 0) || !nvPossible('reps', reps, nom) || !nvPossible('charge', l.charge, nom)) return;
      const eff = Math.min(30, reps + rirOk(l.rir)), cle = lib ? cleExo(lib, l.salle_id, null, l.unilateral) : nom, ordre = pi * 1e6 + (b.ordre || bi) * 1e4 + (l.semaine || 0);
      compter(nom, 'p' + ex.id + '|' + l.semaine, cle, ordre, l.updated_at ? new Date(l.updated_at).getTime() : null, charge * (1 + eff / 30));
      if (!lib || !(charge > 0)) return;
      (parEx[cle] = parEx[cle] || { nom: lib.nom, groupe: lib.groupe_musculaire, sets: [] }).sets.push({ seance: 'p' + ex.id + '|' + l.semaine, ordre, t: l.updated_at ? new Date(l.updated_at).getTime() : null, e1rm: charge * (1 + eff / 30), charge, reps, ...(nvDeleste(lib.nom) ? { kg: parseFloat(l.charge) } : nvLeste(lib.nom) ? { kg: lest(lib.nom, l.charge) } : {}) });
    });
  }))));
  // Séances libres (enregistrées + série en cours validée à la salle) : mêmes calculs, rangées après les programmes
  [].concat(donnees.libres || [], donnees.libresLive || []).forEach(l => {
    const lib = (l.exercice_id && donnees.exercices.find(x => x.id === l.exercice_id)) || donnees.exercices.find(x => x.nom.toLowerCase() === (l.exercice_nom || '').toLowerCase());
    const date = l.date || (l.client_seances_libres && l.client_seances_libres.date);
    const nom = lib ? lib.nom : l.exercice_nom || '', charge = l.charge == null && !nvLeste(nom) ? 0 : chargeTotale(nom, l.charge), reps = parseFloat(l.reps);
    if (!(reps > 0) || !nvPossible('reps', reps, nom) || !nvPossible('charge', l.charge, nom)) return;
    if (cutoff && date && new Date(date).getTime() > cutoff) return;
    const eff = Math.min(30, reps + rirOk(l.rir));
    const salle = l.salle_id != null ? l.salle_id : (l.client_seances_libres && l.client_seances_libres.salle_id);
    const cle = lib ? cleExo(lib, salle, l.machine_id, l.unilateral) : nom, t = date ? new Date(date).getTime() : null, ordre = 1e8 + Math.floor((t || Date.now()) / 6048e5);
    compter(nom, 'l' + date, cle, ordre, t, charge * (1 + eff / 30));
    if (!lib || !(charge > 0)) return;
    (parEx[cle] = parEx[cle] || { nom: lib.nom, groupe: lib.groupe_musculaire, sets: [] }).sets.push({ seance: 'l' + date, ordre, t, e1rm: charge * (1 + eff / 30), charge, reps, ...(nvDeleste(lib.nom) ? { kg: parseFloat(l.charge) } : nvLeste(lib.nom) ? { kg: lest(lib.nom, l.charge) } : {}) });
  });
  // Calibrations manuelles (kg × reps saisis par le client) : la plus récente par exercice fait foi — les séries antérieures sont ignorées
  // pour cet exercice, ce qui permet aussi de recaler un rang à la baisse (blessure, reprise).
  const calParEx = {};
  (donnees.calibrations || []).forEach(c => {
    const t = c.date ? new Date(c.date).getTime() : Date.now();
    if (cutoff && t > cutoff) return;
    const charge = chargeTotale(c.exercice_nom, c.charge), reps = parseFloat(c.reps);
    if (!(charge > 0) || !(reps > 0) || !nvPossible('reps', reps) || !nvPossible('charge', c.charge)) return;
    const eff = Math.min(30, reps + rirOk(c.rir));
    calParEx[c.exercice_nom] = { t, e1rm: charge * (1 + eff / 30), charge, reps, page: c.series != null, ...(nvLeste(c.exercice_nom) ? { kg: lest(c.exercice_nom, c.charge) } : {}) };
  });
  Object.keys(calParEx).forEach(nom => {
    const lib = donnees.exercices.find(x => x.nom.toLowerCase() === nom.toLowerCase());
    const e = parEx[nom] || (parEx[nom] = { nom, groupe: lib ? lib.groupe_musculaire : '', sets: [] });
    e.sets = e.sets.filter(x => x.t == null || x.t >= calParEx[nom].t);
    // Page Calibrage (sans RIR) : refaire la même charge et les mêmes reps ensuite, même avec un RIR noté, n'est pas un progrès
    const cal = calParEx[nom];
    if (cal.page) e.sets = e.sets.map(x => x.charge <= cal.charge && x.reps <= cal.reps && x.e1rm > cal.e1rm ? { ...x, e1rm: cal.e1rm } : x);
    e.sets.push({ seance: 'cal', ordre: 2e8, t: calParEx[nom].t, e1rm: calParEx[nom].e1rm, charge: calParEx[nom].charge, reps: calParEx[nom].reps, ...(calParEx[nom].kg != null ? { kg: calParEx[nom].kg } : {}) });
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
    e.setsRang = et && !et.pdc ? e.sets.map(x => ({ ...x, e1rm: Math.min(x.e1rm, x.charge * (1 + NV_REPS_RANG / 30)) })) : e.sets;
    // Étalon : record isolé, plus de 15 % au-dessus de toutes les autres séances = pas compté pour le rang tant qu'il n'est pas refait.
    // Une calibration est un test voulu : jamais écartée.
    if (et && !et.moins) for (;;) {
      const m = e.setsRang.reduce((a, b) => b.e1rm > a.e1rm ? b : a), autres = e.setsRang.filter(x => x.seance !== m.seance);
      if (m.seance === 'cal' || !autres.length || m.e1rm <= Math.max(...autres.map(x => x.e1rm)) * NV_ISOLE) break;
      e.setsRang = e.setsRang.filter(x => x !== m);
    }
    e.bestRang = Math.max(...e.setsRang.map(s => s.e1rm)); // e.best garde le vrai maximum : c'est lui qui annonce les records
    if (et && poids && (!et.calibOnly || e.calibre)) { // calibOnly : seule la saisie manuelle fait foi (les logs peuvent venir d'une machine)
      const coef = sexe === 'F' ? et.f || (et.bas ? 0.8 : 0.6) : 1;
      const seuils = et.pdc ? (et.part && et.part < 1 ? et.h : et.h.map(x => 1 + (x - 1) * (sexe === 'F' ? 0.6 : 1))) : et.h.map(x => x * coef); // poids de corps : le plancher est 1× (tractions), pas de coef femme sur le crunch
      const bestRef = et.calibOnly ? e.calE1rm : e.bestRang; e.seuils = seuils; e.ratio = bestRef / poids; e.niv = nvNiveauDepuisRatio(e.ratio, seuils); e.etalon = true;
    } else if (e.nbSets >= 3) { e.niv = Math.max(1, Math.min(4, 1 + Math.max(0, e.prog) / 15)); e.etalon = false; } // plafonné à « Or »
    return e;
  });
  const zones = {};
  const prio = (cur, niv, e, abs) => { if ((abs && !cur.etalon) || (abs === cur.etalon && niv > cur.niv)) { cur.niv = niv; cur.src = e; cur.etalon = abs; } };
  // 1) Points de départ d'un muscle : chaque record de ses étalons (une calibration remplace ce qui la précède). niv(g) = rang avec g de progrès en plus.
  const depart = {};
  exos.forEach(e => {
    if (e.niv == null || !e.etalon) return;
    let max = 0;
    const cal = e.calibre ? e.setsRang.filter(x => x.ordre === 2e8) : [];
    cal.concat(e.setsRang.filter(x => x.ordre !== 2e8)).forEach(x => {
      if (x.e1rm <= max) return;
      max = x.e1rm;
      const a = { src: e, ordre: x.ordre, cal: x.ordre === 2e8 ? x.t : null, niv: g => nvNiveauDepuisRatio(x.e1rm / poids * (1 + g), e.seuils) };
      NV_ETALONS[e.nom].zones.forEach(z => (depart[z] = depart[z] || []).push(a));
    });
  });
  Object.keys(NV_RELAIS).forEach(z => { if (!depart[z] && depart[NV_RELAIS[z]]) depart[z] = depart[NV_RELAIS[z]]; });
  Object.keys(depart).forEach(z => depart[z].forEach(a => prio(zones[z] || (zones[z] = { niv: 0, src: null, etalon: false }), a.niv(0), a.src, true)));
  // 2) Progrès d'une machine ou d'une isolation depuis ce point de départ (le jour du test compte comme « avant »). Séries trois fois
  // au-dessus ou en dessous de l'habitude de l'exercice ignorées : faute de frappe ou échauffement.
  const gain = (sets, a) => {
    const apres = x => a.cal != null ? x.t != null && x.t >= a.cal + 864e5 : x.ordre > a.ordre;
    const vus = sets.filter(x => !apres(x)), neufs = sets.filter(apres);
    if (!neufs.length) return 0;
    const ref = vus.length ? vus : neufs.filter(x => x.ordre <= neufs[0].ordre + 3); // jamais fait avant : départ = ses 4 premières semaines
    return Math.max(...neufs.map(x => x.e1rm)) / Math.max(...ref.map(x => x.e1rm)) - 1;
  };
  const verrous = {};
  exos.forEach(e => {
    if (e.niv == null || e.etalon) return;
    const med = e.sets.map(x => x.e1rm).sort((a, b) => a - b)[Math.floor(e.sets.length / 2)], sets = e.sets.filter(x => x.e1rm <= med * 3 && x.e1rm >= med / 3);
    (NV_ZONES_GROUPE[e.groupe] || []).forEach(z => {
      if (depart[z]) depart[z].forEach(a => { const g = gain(sets, a); if (g > 0) prio(zones[z], Math.min(a.niv(g * NV_GAIN_PART), a.niv(0) + NV_GAIN_MAX), e, true); });
      else if (!NV_ZONES_VERROU.includes(z)) prio(zones[z] || (zones[z] = { niv: 0, src: null, etalon: false }), e.niv, e, false);
    });
  });
  NV_ZONES_VERROU.forEach(z => { if (!zones[z]) verrous[z] = true; });
  return { exos, zones, verrous, poids, sexe, niveaux: nvNiveauxExos(faits) };
}
// Niveau d'UN exercice (1, 2, 3… sans plafond) : récompense la régularité, aucun lien avec le rang des muscles, qui mesure la force.
// Tout le monde part du niveau 1. 1 point par série faite (5 au plus par séance : faire plus de séries que prévu ne rapporte rien),
// + 3 points quand la séance bat le record. Passer du niveau n au suivant coûte 2 + n points, 12 au plus : premier niveau dès la première
// séance de 3 séries, environ niveau 20 après un an à une séance par semaine.
const NV_PTS_SEANCE_MAX = 5, NV_PTS_RECORD = 3;
function nvNiveauPoints(pts) {
  let n = 1, c;
  while (pts >= (c = Math.min(12, 2 + n))) { pts -= c; n++; }
  return n + pts / c;
}
// faits : { exercice: { séance: { n, best: { machine ou salle: 1RM estimé }, ordre, t } } } → { exercice: niveau décimal }
function nvNiveauxExos(faits) {
  const jour = x => Math.floor(x.t / 864e5), res = {};
  Object.keys(faits).forEach(nom => {
    const best = {}, saut = {}; let pts = 0;
    Object.values(faits[nom]).sort((a, b) => jour(a) - jour(b) || a.ordre - b.ordre).forEach(x => {
      let record = false;
      Object.keys(x.best).forEach(cle => {
        const e = x.best[cle], b = best[cle];
        if (b && e > b * 1.6 && !saut[cle]) { saut[cle] = true; return; } // bond énorme sur une seule séance : sûrement une faute de frappe
        saut[cle] = false; if (b && e > b * 1.005) record = true;
        best[cle] = Math.max(b || 0, e);
      });
      pts += Math.min(NV_PTS_SEANCE_MAX, x.n) + (record ? NV_PTS_RECORD : 0);
    });
    res[nom] = nvNiveauPoints(pts);
  });
  return res;
}
// Exercices d'une séance entre deux calculs. liste : [{ nom, exId, faites, nb, sets: [{charge,reps,rir}] }], dans l'ordre de la séance.
// Rend { nom, faites, nb, charge, reps } + { de, vers, record, pct, meilleure } quand l'exercice a un niveau.
function nvExosSeance(donnees, avant, apres, liste) {
  const e1 = (s, moins) => moins ? (parseFloat(s.charge) >= 0 ? -parseFloat(s.charge) : -1e6) : (parseFloat(s.charge) || 0) * (1 + Math.min(30, (parseFloat(s.reps) || 0) + (parseFloat(s.rir) || 0)) / 30);
  return liste.map(x => {
    const moins = nvDeleste(x.nom), top = (x.sets || []).filter(s => parseFloat(s.reps) > 0).sort((a, b) => e1(b, moins) - e1(a, moins) || b.reps - a.reps)[0];
    const r = { nom: x.nom, faites: x.faites, nb: x.nb, charge: top ? parseFloat(top.charge) || 0 : 0, reps: top ? +top.reps : 0 };
    if (moins) { r.moins = true; if (!top || !(parseFloat(top.charge) >= 0)) r.charge = null; } // null = délestage pas noté, 0 = sans aide
    if (x.sansNiveau) return r;
    const lib = donnees.exercices.find(l => l.id === x.exId) || donnees.exercices.find(l => l.nom.toLowerCase() === (x.nom || '').toLowerCase());
    const nom = lib ? lib.nom : x.nom || '', vers = apres.niveaux[nom.toLowerCase()]; if (vers == null) return r;
    const de = Math.min(vers, avant.niveaux[nom.toLowerCase()] || 1), avantDe = e => avant.exos.find(a => a.cle === e.cle);
    Object.assign(r, { de, vers });
    const e = apres.exos.find(a => { if (a.nom !== nom) return false; const p = avantDe(a); return !p || a.sets.length > p.sets.length; });
    if (!e) return r; // pas de charge : un niveau, mais pas de record
    const a = avantDe(e), m = e.sets.reduce((k, s) => s.e1rm > k.e1rm ? s : k, e.sets[0]);
    return Object.assign(r, { record: !!a && e.best > a.best * 1.005, pct: a ? (e.best / a.best - 1) * 100 : 0, meilleure: { charge: Math.round((m.kg != null ? m.kg : m.charge) * 10) / 10, reps: m.reps } });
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
