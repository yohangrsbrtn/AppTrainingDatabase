// Étape 1 : envoyer la session du client à Supabase au lieu de la seule clé publique.
// Point unique : on intercepte fetch() pour les requêtes base et stockage, sans toucher
// aux centaines d'appels existants. Les appels /functions/ gardent la clé publique.
//
// JWT_MODE — l'interrupteur :
//   'off'  : comportement d'avant ;
//   'test' : seulement les comptes de JWT_COMPTES_TEST ;
//   'on'   : tout le monde.
const JWT_MODE = 'test';
const JWT_COMPTES_TEST = ['perrineayot', 'yohanp'];

(function () {
  const fetchOrigine = window.fetch.bind(window);
  const BASES = [SUPABASE_URL + '/rest/v1/', SUPABASE_URL + '/storage/v1/'];
  const PUBLIC = 'Bearer ' + SUPABASE_ANON_KEY;
  const DELAI_MAX = 4000; // au-delà, on n'attend plus la session : la saisie passe avant tout
  let session = null, temoinFait = false;

  function actif() {
    if (JWT_MODE === 'on') return true;
    return JWT_MODE === 'test' && JWT_COMPTES_TEST.includes(localStorage.getItem('at_client'));
  }
  // index.html crée sbAuth, console.html _sbRealtime : même origine, donc même session enregistrée.
  function auth() {
    try { if (typeof sbAuth !== 'undefined') return sbAuth.auth; } catch (e) {}
    try { if (typeof _sbRealtime !== 'undefined') return _sbRealtime.auth; } catch (e) {}
    return null;
  }
  function limite(promesse) {
    let t;
    return Promise.race([promesse, new Promise(r => { t = setTimeout(() => r(null), DELAI_MAX); })])
      .catch(() => null).finally(() => clearTimeout(t));
  }
  // getSession() renouvelle lui-même un jeton expiré.
  async function jeton() {
    const a = auth();
    if (!a) return null;
    const r = await limite(a.getSession());
    session = (r && r.data && r.data.session) || null;
    return session ? session.access_token : null;
  }
  let renouvellement = null;
  function renouveler() {
    const a = auth();
    if (!a) return Promise.resolve(null);
    if (!renouvellement) {
      renouvellement = limite(a.refreshSession()).then(r => {
        session = (r && r.data && r.data.session) || null;
        return session ? session.access_token : null;
      }).finally(() => { renouvellement = null; });
    }
    return renouvellement;
  }
  function avec(init, valeur) {
    return Object.assign({}, init, { headers: Object.assign({}, init.headers, { Authorization: valeur }) });
  }
  // Une ligne par jour et par page : dira quand tout le monde est passé à la session.
  function temoin(tok) {
    if (temoinFait || !session || !session.user) return;
    temoinFait = true;
    const page = typeof sbAuth !== 'undefined' ? 'client' : 'console';
    const cle = 'at_jwt_temoin_' + page, val = session.user.id + '|' + new Date().toISOString().slice(0, 10);
    if (localStorage.getItem(cle) === val) return;
    fetchOrigine(SUPABASE_URL + '/rest/v1/suivi_connexion_jwt?on_conflict=user_id,page', {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=minimal,resolution=merge-duplicates' },
      body: JSON.stringify({ user_id: session.user.id, page, derniere_at: new Date().toISOString() })
    }).then(r => { if (r.ok) localStorage.setItem(cle, val); }).catch(() => {});
  }

  window.fetch = async function (url, init) {
    const concerne = typeof url === 'string' && init && init.headers && init.headers.Authorization === PUBLIC
      && BASES.some(b => url.startsWith(b));
    if (!concerne || !actif()) return fetchOrigine(url, init);

    let tok = await jeton();
    if (!tok) return fetchOrigine(url, init);
    let res = await fetchOrigine(url, avec(init, 'Bearer ' + tok));
    // Jeton refusé = rien n'a été écrit, on peut rejouer. Le stockage répond parfois 400 ou 403.
    if (await refuse(res, url)) {
      tok = await renouveler();
      if (tok) res = await fetchOrigine(url, avec(init, 'Bearer ' + tok));
      // Étape 1 seulement : la clé publique marche encore, on ne perd jamais une saisie.
      if (!tok || await refuse(res, url)) return fetchOrigine(url, init);
    }
    if (res.ok) temoin(tok);
    return res;
  };
  async function refuse(res, url) {
    if (res.status === 401) return true;
    if (!url.startsWith(BASES[1]) || (res.status !== 400 && res.status !== 403)) return false;
    const txt = await res.clone().text().catch(() => '');
    return /jwt|jws|unauthorized/i.test(txt);
  }
})();
