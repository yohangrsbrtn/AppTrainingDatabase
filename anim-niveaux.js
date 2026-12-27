// ═══ Animations de déblocage (rangs, paliers, records, récap) + retour haptique + labo de test ═══════
// Dépend de niveaux.js (NV_RANGS, nvCouleur, nvRangComplet, nvPalier, nvFracPalier, NV_ZONE_NOM). Tout est à l'écran à la demande :
// aucun état stocké. Le labo (nvLabOuvrir) permet de rejouer chaque animation depuis la page Progression (compte yohanp).
let _nvaCss = false;
function _nvaStyle() {
  if (_nvaCss) return; _nvaCss = true;
  const st = document.createElement('style');
  st.textContent = `
  .nva-ov{position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 42%,rgba(20,26,48,.96),rgba(5,7,14,.98));animation:nvaFade .35s ease both;overflow:hidden;padding:24px;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  .nva-ov.out{animation:nvaFadeOut .3s ease both}
  .nva-rays{position:absolute;left:50%;top:42%;width:150vmax;height:150vmax;margin:-75vmax 0 0 -75vmax;background:repeating-conic-gradient(from 0deg,var(--c) 0 6deg,transparent 6deg 24deg);opacity:.16;animation:nvaSpin 14s linear infinite;-webkit-mask-image:radial-gradient(circle,#000 0,transparent 55%);mask-image:radial-gradient(circle,#000 0,transparent 55%)}
  .nva-shock{position:absolute;left:50%;top:42%;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:3px solid var(--c);animation:nvaShock .9s ease-out .15s both}
  .nva-shock.b{animation-delay:.35s}
  .nva-badge{position:relative;width:min(58vw,230px);filter:drop-shadow(0 0 28px var(--c));animation:nvaPop .85s cubic-bezier(.2,1.4,.4,1) .12s both}
  .nva-badge .shine,.nva-ecu .shine{position:absolute;inset:0;overflow:hidden;-webkit-mask-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 140'><path d='M60 6 L108 24 V68 C108 100 86 124 60 134 C34 124 12 100 12 68 V24 Z'/></svg>");mask-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 140'><path d='M60 6 L108 24 V68 C108 100 86 124 60 134 C34 124 12 100 12 68 V24 Z'/></svg>");-webkit-mask-size:100% 100%;mask-size:100% 100%}
  .nva-badge .shine::after,.nva-ecu .shine::after{content:'';position:absolute;top:-20%;bottom:-20%;width:35%;left:-50%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-18deg);animation:nvaShine 1.2s ease .9s both}
  .nva-ecu{position:relative} .nva-num .shine{-webkit-mask-image:none!important;mask-image:none!important;border-radius:50%} .nva-ecu .shine::after{animation-delay:var(--sd,.3s)}
  .nva-titre{margin-top:18px;font-size:12px;letter-spacing:4px;text-transform:uppercase;color:#aeb6cc;animation:nvaUp .5s ease .7s both}
  .nva-rang{font-size:34px;font-weight:800;color:var(--c);margin-top:4px;text-shadow:0 0 22px var(--c);animation:nvaUp .5s ease .85s both}
  .nva-muscle{font-size:16px;color:#e6eaf5;margin-top:2px;animation:nvaUp .5s ease 1s both}
  .nva-barre{width:min(70vw,300px);height:9px;background:#1e2235;border-radius:5px;overflow:hidden;margin-top:18px;animation:nvaUp .5s ease 1.1s both}
  .nva-barre>i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--c),#fff8);border-radius:5px;transition:width 1.1s cubic-bezier(.2,.8,.2,1) 1.3s}
  .nva-btn{margin-top:26px;background:transparent;color:#cfd6ea;border:1px solid #3a4560;border-radius:24px;padding:10px 28px;font-size:14px;animation:nvaUp .5s ease 1.6s both}
  .nva-part{position:absolute;left:50%;top:42%;width:8px;height:8px;margin:-4px;border-radius:2px;background:var(--pc);animation:nvaPart var(--pt) cubic-bezier(.1,.7,.3,1) var(--pd) both}
  .nva-toast{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 14px);transform:translateX(-50%);z-index:10001;min-width:220px;max-width:90vw;background:linear-gradient(135deg,#1b2340,#121830);border:1px solid var(--c);border-radius:14px;padding:11px 16px;color:#e6eaf5;font-size:13.5px;box-shadow:0 8px 30px rgba(0,0,0,.5),0 0 18px color-mix(in srgb,var(--c) 40%,transparent);animation:nvaToast 3.4s ease both}
  .nva-recap{width:min(92vw,380px);background:#121830;border:1px solid #232c4a;border-radius:16px;padding:16px;animation:nvaPop .6s cubic-bezier(.2,1.2,.4,1) both}
  .nva-recap .ligne{display:flex;align-items:center;gap:8px;margin-top:11px;font-size:13px;opacity:0;animation:nvaUp .45s ease both}
  .nva-flash{animation:nvaFlash .5s ease}
  @keyframes nvaFade{from{opacity:0}to{opacity:1}} @keyframes nvaFadeOut{to{opacity:0}}
  @keyframes nvaSpin{to{transform:rotate(360deg)}}
  @keyframes nvaPop{0%{transform:scale(.15) rotate(-14deg);opacity:0}60%{transform:scale(1.14) rotate(3deg);opacity:1}100%{transform:scale(1) rotate(0)}}
  @keyframes nvaShock{from{transform:scale(.3);opacity:.9}to{transform:scale(7);opacity:0}}
  @keyframes nvaShine{from{left:-50%}to{left:130%}}
  @keyframes nvaUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
  @keyframes nvaPart{0%{transform:translate(0,0) rotate(0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(var(--rot)) scale(.3);opacity:0}}
  @keyframes nvaToast{0%{opacity:0;transform:translate(-50%,-24px) scale(.92)}10%{opacity:1;transform:translate(-50%,0) scale(1)}85%{opacity:1}100%{opacity:0;transform:translate(-50%,-10px)}}
  @keyframes nvaFlash{0%{filter:brightness(1)}40%{filter:brightness(2.2) drop-shadow(0 0 10px var(--c))}100%{filter:brightness(1)}}
  /* Fin de séance et carte de série : aplats, sans lueur ni dégradé, clair ou sombre selon le thème */
  .nva-fin,.nva-serie{--f:#12141c;--k:#1f2330;--l:#323849;--t:#f5f6fb;--m:#a3abbe;--v:#2fb457;--vb:#1f8a40;color:var(--t);font-family:ui-rounded,"SF Pro Rounded",-apple-system,system-ui,sans-serif;box-sizing:border-box}
  html[data-theme="light"] .nva-fin,html[data-theme="light"] .nva-serie{--f:#fafaff;--k:#eff0fa;--l:#d6d8ea;--t:#0c0f1c;--m:#646a82;--v:#2fb457;--vb:#1f8a40}
  .nva-fin{position:fixed;inset:0;z-index:100001;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--f);overflow:hidden;padding:calc(env(safe-area-inset-top) + 58px) 18px calc(env(safe-area-inset-bottom) + 20px);animation:nvaFade .25s ease both;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;touch-action:manipulation}
  .nva-fin.out{animation:nvaFadeOut .28s ease both}
  .nva-fin .segs{position:absolute;left:18px;right:18px;top:calc(env(safe-area-inset-top) + 14px);display:flex;gap:5px;z-index:2}
  .nva-fin .segs>i{flex:1;height:6px;border-radius:3px;background:var(--l);transition:background .3s}
  .nva-fin .passer{position:absolute;right:8px;top:calc(env(safe-area-inset-top) + 24px);background:none;border:0;color:var(--m);font:600 15px inherit;font-family:inherit;padding:12px;z-index:2}
  .nva-fin .scene{width:100%;display:flex;justify-content:center;min-height:0;position:relative;z-index:1}
  .nva-fin.recap{justify-content:flex-start;padding-top:calc(env(safe-area-inset-top) + 24px)} .nva-fin.recap .scene{flex:1} .nva-fin.recap .segs{display:none}
  .nva-carte{width:100%;display:flex;flex-direction:column;align-items:center;text-align:center;animation:nvaGlisse .34s cubic-bezier(.2,1.1,.4,1) both}
  .nva-carte .ex{font-size:26px;font-weight:800;line-height:1.18;max-width:340px}
  .nva-carte .det{font-size:15px;font-weight:500;color:var(--m);margin-top:7px}
  .nva-carte .ecu{width:min(48vw,190px);margin:26px 0 16px;animation:nvaPop .5s cubic-bezier(.2,1.4,.4,1) .06s both}
  .nva-carte .ecu.pop{animation:nvaPalier .6s cubic-bezier(.2,1.4,.4,1) both}
  .nva-carte .rg{font-size:30px;font-weight:800}
  .nva-carte .msg{min-height:22px;margin-top:3px;font-size:16px;font-weight:700;color:var(--m)}
  .nva-piste{height:20px;background:var(--l);border-radius:10px;overflow:hidden}
  .nva-piste>i{display:block;position:relative;height:100%;width:0;min-width:22px;border-radius:10px;background:var(--c)}
  .nva-piste>i::after{content:'';position:absolute;left:8px;right:8px;top:22%;height:22%;border-radius:4px;background:rgba(255,255,255,.38)}
  .nva-carte .nva-piste{width:min(80vw,330px);margin-top:16px}
  .nva-carte .sous{width:min(80vw,330px);display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;color:var(--m);margin-top:8px}
  .nva-puce{margin-top:18px;padding:9px 16px;border-radius:12px;background:#ffc93c;color:#3a2a00;font-size:15px;font-weight:800;animation:nvaPop .45s cubic-bezier(.2,1.4,.4,1) .5s both}
  .nva-chiffres{display:flex;gap:10px;margin-top:28px} .nva-chiffres div{background:var(--k);border-radius:16px;padding:14px 16px;min-width:74px} .nva-chiffres b{display:block;font-size:26px;font-weight:800} .nva-chiffres span{font-size:13px;color:var(--m)}
  .nva-bilan{width:100%;max-width:440px;display:flex;flex-direction:column;animation:nvaGlisse .34s ease both}
  .nva-bilan h2{font-size:28px;font-weight:800;margin:0;text-align:center} .nva-bilan .res{font-size:15px;font-weight:600;color:var(--m);margin-top:5px;text-align:center;text-wrap:balance} .nva-bilan .note{font-size:13.5px;color:var(--m);margin-top:6px;text-align:center}
  .nva-bilan .liste{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;margin:18px 0 14px;min-height:0}
  .nva-bilan .grp{font-size:15px;font-weight:700;color:var(--m);margin:18px 2px 8px}
  .nva-bilan .lg{display:flex;align-items:stretch;min-height:86px;margin-bottom:10px;background:var(--k);border-radius:18px;overflow:hidden;animation:nvaUp .32s ease both}
  .nva-bilan .lg .tx{flex:1;min-width:0;padding:12px 4px 12px 14px;display:flex;flex-direction:column;justify-content:center} .nva-bilan .lg .nm{font-size:16px;font-weight:700;line-height:1.2} .nva-bilan .lg .nva-piste{height:13px;margin:8px 0 6px} .nva-bilan .lg .pl{font-size:13px;font-weight:600;color:var(--m)}
  .nva-bilan .lg .mini{width:58px;flex-shrink:0;align-self:center;margin:0 12px 0 8px}
  .nva-bilan .ok{background:var(--v);color:#fff;border:0;border-bottom:5px solid var(--vb);border-radius:18px;padding:16px;font-size:18px;font-weight:800;font-family:inherit;flex-shrink:0} .nva-bilan .ok:active{border-bottom-width:1px;margin-top:4px}
  .nva-serie{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 10px);max-width:440px;margin:0 auto;z-index:99998;display:flex;align-items:center;gap:13px;padding:12px 14px;background:var(--k);border-radius:18px;box-shadow:0 6px 20px rgba(0,0,0,.28);animation:nvaEntre .4s cubic-bezier(.2,1.3,.4,1) both}
  .nva-serie.out{animation:nvaSort .3s ease both}
  .nva-serie .mini{width:50px;flex-shrink:0} .nva-serie .mini.pop{animation:nvaPalier .6s ease both}
  .nva-serie .corps{flex:1;min-width:0} .nva-serie .l1{display:flex;justify-content:space-between;gap:8px;font-size:15px;font-weight:700} .nva-serie .l1 span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .nva-serie .l1 .rg{flex-shrink:0}
  .nva-serie .nva-piste{height:12px;margin:7px 0 6px} .nva-serie .l2{font-size:13px;font-weight:600;color:var(--m)}
  .nva-eclat{position:fixed;width:0;height:0;z-index:99997;pointer-events:none}
  .nva-eclat>b{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;border:4px solid #2fb457;box-sizing:border-box;animation:nvaAnneau .5s ease-out both}
  .nva-eclat>i,.nva-conf{position:absolute;left:-4px;top:-4px;width:8px;height:8px;border-radius:2px;background:var(--pc);animation:nvaPart .75s cubic-bezier(.1,.7,.3,1) both}
  .nva-conf{left:50%;top:44%;width:11px;height:11px;border-radius:3px;pointer-events:none;animation-duration:1.15s}
  .nva-tape{animation:nvaTape .4s cubic-bezier(.2,1.6,.4,1)}
  @keyframes nvaGlisse{from{opacity:0;transform:translateX(60px)}to{opacity:1;transform:none}}
  @keyframes nvaPalier{0%{transform:scale(.4) rotate(-14deg)}55%{transform:scale(1.22) rotate(4deg)}100%{transform:none}}
  @keyframes nvaEntre{from{opacity:0;transform:translateY(-70px)}to{opacity:1;transform:none}}
  @keyframes nvaSort{to{opacity:0;transform:translateY(-40px)}}
  @keyframes nvaAnneau{from{transform:scale(.6);opacity:1}to{transform:scale(2.2);opacity:0}}
  @keyframes nvaTape{0%{transform:scale(.7)}55%{transform:scale(1.28)}100%{transform:scale(1)}}
  @media (prefers-reduced-motion:reduce){.nva-fin,.nva-fin *,.nva-fin .shine::after,.nva-serie,.nva-serie .shine::after,.nva-tape{animation-duration:.01s!important;animation-delay:0s!important}}`;
  document.head.appendChild(st);
}

// Retour haptique : navigator.vibrate (Android) sinon l'interrupteur natif d'iOS 17.4+ (input switch) — très léger.
let _nvaDernierHap = 0;
function nvHaptic(kind) {
  try { if (navigator.vibrate) { navigator.vibrate(kind === 'succes' ? [16, 50, 26] : kind === 'fort' ? [30, 40, 30, 40, 50] : 8); return; } } catch (e) {}
  // iOS : seul un « clic » dans le geste du doigt déclenche le retour haptique ; on espace les appels (≥110 ms) sinon iOS les avale.
  const maintenant = Date.now(); if (maintenant - _nvaDernierHap < 110) return; _nvaDernierHap = maintenant;
  try {
    let l = document.getElementById('nvaHap');
    if (!l) { l = document.createElement('label'); l.id = 'nvaHap'; l.setAttribute('aria-hidden', 'true'); l.style.display = 'none'; l.innerHTML = '<input type="checkbox" switch>'; document.head.appendChild(l); }
    l.click();
    if (kind === 'succes' || kind === 'fort') setTimeout(() => { _nvaDernierHap = 0; l.click(); _nvaDernierHap = Date.now(); }, 120);
    if (kind === 'fort') setTimeout(() => { _nvaDernierHap = 0; l.click(); _nvaDernierHap = Date.now(); }, 250);
  } catch (e) {}
}

// Badge écusson : couleur selon le rang, chiffre romain = palier, étoiles = paliers acquis dans le rang
function nvBadgeSvg(niv, id) {
  const col = nvCouleur(niv), s = nvSous(niv), r = nvRang(niv), g = 'nvg' + (id || '') + Math.floor(niv * 3);
  const etoiles = [0, 1, 2].map(i => `<path d="M${40 + i * 20} 34 l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="${i < s ? '#fff' : 'rgba(255,255,255,.22)'}"/>`).join('');
  return `<svg viewBox="0 0 120 140" style="width:100%;display:block;"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}"/><stop offset="1" stop-color="${col}" stop-opacity=".55"/></linearGradient><linearGradient id="${g}h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="M60 6 L108 24 V68 C108 100 86 124 60 134 C34 124 12 100 12 68 V24 Z" fill="#141a2e"/>
    <path d="M60 6 L108 24 V68 C108 100 86 124 60 134 C34 124 12 100 12 68 V24 Z" fill="url(#${g})" stroke="#fff" stroke-opacity=".85" stroke-width="2.5"/>
    <path d="M60 14 L100 29 V68 C100 94 82 114 60 123 C38 114 20 94 20 68 V29 Z" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="2"/>
    <path d="M60 6 L108 24 V68 C108 100 86 124 60 134 C34 124 12 100 12 68 V24 Z" fill="url(#${g}h)"/>
    ${etoiles}
    <text x="60" y="88" text-anchor="middle" font-size="${s === 3 ? 34 : 40}" font-weight="800" fill="#fff" style="paint-order:stroke;stroke:rgba(0,0,0,.35);stroke-width:3px;font-family:-apple-system,system-ui,sans-serif;">${NV_ROMAIN[s - 1]}</text>
    <text x="60" y="108" text-anchor="middle" font-size="10.5" font-weight="700" letter-spacing="1.2" fill="#fff" fill-opacity=".92" style="font-family:-apple-system,system-ui,sans-serif;">${r.toUpperCase()}</text></svg>`;
}

function _nvaParticules(ov, col, n) {
  const cols = [col, '#ffffff', '#ffd76a', col];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * Math.min(window.innerWidth, 420) * 0.55, p = document.createElement('i');
    p.className = 'nva-part';
    p.style.cssText = `--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d + 40}px;--rot:${Math.random() * 540 - 270}deg;--pc:${cols[i % cols.length]};--pt:${1.1 + Math.random() * 0.9}s;--pd:${0.2 + Math.random() * 0.25}s;${Math.random() > .5 ? 'border-radius:50%;' : ''}`;
    ov.appendChild(p);
  }
}

// Déblocage plein écran. opts : { zone, niv, avant (niv précédent), titre, fini }. Rang entier gagné = animation plus grosse.
function nvAnimDebloque(opts) {
  _nvaStyle();
  const niv = opts.niv, rang = opts.avant != null && Math.floor(niv) > Math.floor(opts.avant) || opts.gros, col = nvCouleur(niv);
  const ov = document.createElement('div'); ov.className = 'nva-ov'; ov.style.setProperty('--c', col);
  ov.innerHTML = `<div class="nva-rays"></div><div class="nva-shock"></div>${rang ? '<div class="nva-shock b"></div>' : ''}
    <div class="nva-badge">${nvBadgeSvg(niv, 'ov')}<div class="shine"></div></div>
    <div class="nva-titre">${opts.titre || (rang ? 'Nouveau rang' : 'Palier débloqué')}</div>
    <div class="nva-rang">${nvRangComplet(niv)}</div>
    <div class="nva-muscle">${NV_ZONE_NOM[opts.zone] || opts.zone || ''}</div>
    <div class="nva-barre"><i></i></div>
    <button class="nva-btn">Continuer</button>`;
  _nvaParticules(ov, col, rang ? 46 : 26);
  document.body.appendChild(ov);
  const fin = () => { if (ov.classList.contains('out')) return; ov.classList.add('out'); setTimeout(() => { ov.remove(); if (opts.fini) opts.fini(); }, 300); };
  ov.querySelector('.nva-btn').onclick = fin; ov.addEventListener('click', e => { if (e.target === ov) fin(); });
  setTimeout(() => nvHaptic(rang ? 'fort' : 'succes'), 180);
  setTimeout(() => { const b = ov.querySelector('.nva-barre>i'); if (b) b.style.width = Math.round(nvFracPalier(niv) * 100) + '%'; nvHaptic('tick'); }, 60);
  return ov;
}

// Barre de progression animée dans `host` : va de `de` à `vers` (niveaux décimaux), franchit les paliers (flash + haptique).
function nvAnimBarre(host, de, vers, opts) {
  _nvaStyle(); opts = opts || {};
  const col0 = nvCouleur(vers);
  host.innerHTML = `<div style="--c:${col0};"><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;"><b class="nvb-l" style="color:${nvCouleur(de)};">${nvRangComplet(de)}</b><span class="nvb-p" style="color:#8892a4;">${Math.round(nvFracPalier(de) * 100)} %</span></div><div style="height:12px;background:#1e2235;border-radius:6px;overflow:hidden;"><div class="nvb-f" style="height:100%;width:${Math.round(nvFracPalier(de) * 100)}%;background:${nvCouleur(de)};border-radius:6px;"></div></div></div>`;
  const f = host.querySelector('.nvb-f'), l = host.querySelector('.nvb-l'), p = host.querySelector('.nvb-p'), wrap = host.firstElementChild;
  const p0 = de * 3, p1 = vers * 3, dur = 900 + Math.min(2, Math.abs(p1 - p0)) * 700, t0 = performance.now();
  let dernierP = Math.floor(p0), dernierTick = -1;
  const etape = t => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3), v = (p0 + (p1 - p0) * e) / 3, pal = Math.floor(v * 3 + 1e-9);
    if (pal > dernierP) { dernierP = pal; nvHaptic(Math.floor(v) > Math.floor((pal - 1) / 3) ? 'fort' : 'succes'); wrap.style.setProperty('--c', nvCouleur(v)); wrap.classList.remove('nva-flash'); void wrap.offsetWidth; wrap.classList.add('nva-flash'); }
    const fr = Math.round(nvFracPalier(v) * 100); l.textContent = nvRangComplet(v); l.style.color = nvCouleur(v); p.textContent = fr + ' %'; f.style.width = fr + '%'; f.style.background = nvCouleur(v);
    if (fr % 12 === 0 && fr !== dernierTick && k < 1) { dernierTick = fr; nvHaptic('tick'); }
    if (k < 1) requestAnimationFrame(etape); else if (opts.fini) opts.fini();
  };
  requestAnimationFrame(etape);
}

// Petite bannière « nouveau record » (une seule à la fois)
function nvAnimRecord(opts) {
  _nvaStyle(); document.querySelectorAll('.nva-toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'nva-toast'; t.style.setProperty('--c', opts.couleur || '#ffd76a');
  t.innerHTML = `<div style="display:flex;align-items:center;gap:10px;">${_tuile('<span style="font-size:24px;">🏅</span>', 'medaille', '#f0a500', 36)}<div><div style="font-size:10.5px;letter-spacing:2px;text-transform:uppercase;color:#ffd76a;">Nouveau record</div><div><b>${_nvEsc(opts.exo)}</b> · ${opts.charge} kg × ${opts.reps}</div>${opts.detail ? `<div style="font-size:11.5px;color:#8892a4;margin-top:1px;">${opts.detail}</div>` : ''}</div></div>`;
  document.body.appendChild(t); nvHaptic('succes'); setTimeout(() => t.remove(), 3500);
}

// Récap de fin de séance : liste de { zone, de, vers } + records
function nvAnimRecap(opts) {
  _nvaStyle();
  const ov = document.createElement('div'); ov.className = 'nva-ov'; ov.style.setProperty('--c', '#ffd76a');
  const lignes = (opts.muscles || []).map((m, i) => `<div class="ligne" style="animation-delay:${0.5 + i * 0.35}s;"><span style="flex:1;">${NV_ZONE_NOM[m.zone] || m.zone}</span><div class="nvr-b" data-i="${i}" style="width:48%;"></div></div>`).join('');
  const recs = (opts.records || []).map((r, i) => `<div class="ligne" style="animation-delay:${0.5 + ((opts.muscles || []).length + i) * 0.35}s;"><span>${_tuile('🏅', 'medaille', '#f0a500', 26)}</span><span style="flex:1;">${_nvEsc(r.exo)}</span><b>${r.charge} kg${r.moins ? ' de délestage' : ''} × ${r.reps}</b></div>`).join('');
  ov.innerHTML = `<div class="nva-rays"></div><div class="nva-recap"><div style="text-align:center;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#ffd76a;">Séance terminée</div><div style="text-align:center;font-size:20px;font-weight:800;margin-top:4px;">${(opts.muscles || []).length} muscle${(opts.muscles || []).length > 1 ? 's' : ''} en progrès</div>${lignes}${recs ? '<div style="height:1px;background:#232c4a;margin-top:14px;"></div>' + recs : ''}<button class="nva-btn" style="display:block;margin:20px auto 0;animation-delay:${0.8 + ((opts.muscles || []).length + (opts.records || []).length) * 0.35}s;">Fermer</button></div>`;
  document.body.appendChild(ov);
  const fin = () => { ov.classList.add('out'); setTimeout(() => ov.remove(), 300); };
  ov.querySelector('.nva-btn').onclick = fin;
  (opts.muscles || []).forEach((m, i) => setTimeout(() => { const h = ov.querySelector(`.nvr-b[data-i="${i}"]`); if (h) nvAnimBarre(h, m.de, m.vers); }, 600 + i * 350));
  nvHaptic('succes');
}

// ═══ Niveaux par exercice : fin de séance et validation d'une série ═══════════════════════════════════
const _nvaCalme = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
// Le même écusson que les muscles, avec son reflet qui passe une fois (delai en secondes)
let _nvaEcuNo = 0;
const nvEcu = (niv, delai) => `<div class="nva-ecu"${delai ? ` style="--sd:${delai}s"` : ''}>${nvBadgeSvg(niv, 'e' + (++_nvaEcuNo) + '_')}<div class="shine"></div></div>`;
const _nvaKg = n => String(Math.round(n * 10) / 10).replace('.', ',');
const _nvaPerf = x => !(x.reps > 0) ? '' : x.charge > 0 ? `${_nvaKg(x.charge)} kg${x.moins ? ' de délestage' : ''} × ${x.reps}` : `${x.reps} reps${x.moins && x.charge === 0 ? ' sans aide' : ''}`;
const _nvaPct = niv => Math.round(nvFracPalier(niv) * 100);
// Deux échelles, deux animations : le rang d'un muscle (écusson, mesure la force) et le niveau d'un exercice (pastille bleue numérotée, monte en faisant des séries)
const _NVA_MUSCLE = { pal: nvPalier, pct: _nvaPct, niv: p => p / 3 + 0.001, ecu: nvEcu, nom: nvRangComplet, col: nvCouleur };
const _nvaPastille = (niv, delai) => { const n = Math.floor(niv); return `<div class="nva-ecu nva-num"${delai ? ` style="--sd:${delai}s"` : ''}><svg viewBox="0 0 120 120" style="width:100%;display:block;"><circle cx="60" cy="64" r="54" fill="#1c5fb8"/><circle cx="60" cy="58" r="54" fill="#2f86f0"/><circle cx="60" cy="58" r="44" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="3"/><text x="60" y="${n > 99 ? 72 : 77}" text-anchor="middle" font-size="${n > 99 ? 40 : 54}" font-weight="800" fill="#fff" style="font-family:-apple-system,system-ui,sans-serif;">${n}</text></svg><div class="shine"></div></div>`; };
const _NVA_EXO = { pal: Math.floor, pct: n => Math.round((n - Math.floor(n)) * 100), niv: p => p + 0.001, ecu: _nvaPastille, nom: n => 'Niveau ' + Math.floor(n), col: () => '#2f86f0' };
// Remplit `piste` de `de` à `vers` (échelle E) en franchissant les paliers un par un ; surPalier(niv) à chaque passage. attendre(fn, ms) = minuterie annulable.
function _nvaRemplir(E, piste, de, vers, surPalier, attendre) {
  const f = piste.firstElementChild, aller = (pct, ms) => { f.style.transition = ms ? `width ${ms}ms cubic-bezier(.3,.7,.3,1)` : 'none'; f.style.width = pct + '%'; if (!ms) void f.offsetWidth; };
  let p = Math.max(E.pal(de), E.pal(vers) - 3); const but = E.pal(vers); // beaucoup de paliers d'un coup : on montre les 3 derniers
  aller(p === E.pal(de) ? E.pct(de) : 0, 0);
  const suite = () => {
    if (p >= but) { aller(E.pct(vers), 500); return; }
    aller(100, 380);
    attendre(() => { p++; aller(0, 0); surPalier(p === but ? vers : E.niv(p)); attendre(suite, 260); }, 400);
  };
  attendre(suite, 60);
}

// Une animation seulement si un niveau (exercice) ou un rang (muscle) est passé
const _nvaPasse = x => x.vers != null && Math.floor(x.vers) > Math.floor(x.de);

// Fin de séance. o : { nom, series, volume, xp, note, exos: nvExosSeance(), muscles: [{zone,de,vers}], fini }
// Intro → un écran par exercice qui passe un niveau, puis par muscle qui passe un rang (toucher = suivant, « Passer » = bilan) → bilan. Ajouté hors du body : setPage() peut le remplacer.
function nvAnimSeance(o) {
  _nvaStyle(); document.querySelectorAll('.nva-fin,.nva-serie,.nva-eclat').forEach(x => x.remove());
  const exos = o.exos || [], cartes = exos.filter(_nvaPasse).concat((o.muscles || []).filter(m => nvPalier(m.vers) > nvPalier(m.de)).map(m => Object.assign({ muscle: true, neuf: m.de === 1 }, m))), ov = document.createElement('div'); ov.className = 'nva-fin'; ov.style.setProperty('--c', '#2fb457');
  ov.innerHTML = `<div class="segs">${cartes.map(() => '<i></i>').join('')}</div><button class="passer">Passer</button><div class="scene"></div>`;
  document.documentElement.appendChild(ov);
  const scene = ov.querySelector('.scene'), segs = ov.querySelectorAll('.segs>i');
  let min = [], etape = -1, clos = false;
  const attendre = (f, ms) => { min.push(setTimeout(() => { if (!clos) f(); }, ms)); };
  const net = () => { min.forEach(clearTimeout); min = []; ov.querySelectorAll('.nva-conf').forEach(x => x.remove()); };
  const fete = (col, gros) => {
    if (_nvaCalme()) return;
    const n = gros ? 46 : 22, cols = [col, '#ffc93c', '#ffffff', '#4f9dff'];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + Math.random() * .4, d = (gros ? 150 : 105) + Math.random() * 90, c = document.createElement('i'); c.className = 'nva-conf'; c.style.cssText = `--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--rot:${Math.random() * 540 - 270}deg;--pc:${cols[i % 4]};`; ov.insertBefore(c, scene); }
  };
  const xp = o.xp > 0 && !(typeof modeSimplifieActif === 'function' && modeSimplifieActif()) ? o.xp : 0;

  function intro() {
    ov.style.setProperty('--c', '#2fb457');
    scene.innerHTML = `<div class="nva-carte"><div style="font-size:64px;animation:nvaPop .6s cubic-bezier(.2,1.4,.4,1) both;">${_tuile('🏆', 'trophee', '#f0a500', 84)}</div><div class="ex" style="font-size:28px;margin-top:10px;">Séance terminée</div>${o.nom ? `<div class="det">${_nvEsc(o.nom)}</div>` : ''}
      <div class="nva-chiffres"><div><b>${exos.length}</b><span>exercice${exos.length > 1 ? 's' : ''}</span></div><div><b data-n="${o.series || 0}">0</b><span>série${o.series > 1 ? 's' : ''}</span></div>${o.volume > 0 ? `<div><b data-n="${Math.round(o.volume)}">0</b><span>kg soulevés</span></div>` : ''}</div></div>`;
    fete('#2fb457', false); nvHaptic('succes');
    scene.querySelectorAll('[data-n]').forEach(b => { const n = +b.dataset.n; for (let k = 1; k <= 18; k++) attendre(() => { b.textContent = Math.round(n * (1 - Math.pow(1 - k / 18, 3))).toLocaleString('fr-FR'); }, 250 + k * 40); });
    attendre(suivant, 1900);
  }
  function carte(x) {
    const E = x.muscle ? _NVA_MUSCLE : _NVA_EXO, dep = x.neuf ? x.vers : x.de, sauts = Math.min(3, E.pal(x.vers) - E.pal(dep)), rang = x.muscle && Math.floor(x.vers) > Math.floor(x.de);
    const det = x.muscle ? 'Rang du muscle' : [x.nb ? `${x.faites}/${x.nb} séries` : `${x.faites} série${x.faites > 1 ? 's' : ''}`, _nvaPerf(x)].filter(Boolean).join(' · ');
    ov.style.setProperty('--c', E.col(dep));
    scene.innerHTML = `<div class="nva-carte"><div class="ex">${_nvEsc(x.muscle ? NV_ZONE_NOM[x.zone] || x.zone : x.nom)}</div><div class="det">${det}</div><div class="ecu">${E.ecu(dep)}</div><div class="rg">${E.nom(dep)}</div><div class="msg"></div>
      <div class="nva-piste"><i></i></div><div class="sous"><span>${x.muscle && nvPalier(x.vers) >= 26 ? 'Rang maximum' : 'Vers ' + (x.muscle ? E.nom(E.niv(E.pal(x.vers) + 1)) : 'niveau ' + (E.pal(x.vers) + 1))}</span><b class="pc">${E.pct(dep)} %</b></div>
      ${x.record ? `<div class="nva-puce">${_emo('🏅 ','medaille')}Record battu${x.pct >= 1 ? ' : +' + Math.round(x.pct) + ' %' : ''}</div>` : ''}</div>`;
    const msg = scene.querySelector('.msg'), ecu = scene.querySelector('.ecu'), rg = scene.querySelector('.rg'), piste = scene.querySelector('.nva-piste'), pc = scene.querySelector('.pc');
    if (x.neuf) { msg.textContent = 'Rang débloqué !'; attendre(() => { fete(E.col(x.vers), true); nvHaptic('fort'); }, 150); }
    else nvHaptic('tick');
    attendre(() => {
      _nvaRemplir(E, piste, dep, x.vers, niv => {
        const fin = E.pal(niv) === E.pal(x.vers), c = E.col(niv);
        ov.style.setProperty('--c', c); ecu.innerHTML = E.ecu(niv); ecu.classList.remove('pop'); void ecu.offsetWidth; ecu.classList.add('pop'); rg.textContent = E.nom(niv);
        if (fin) { msg.textContent = !x.muscle ? 'Niveau supérieur !' : rang ? 'Nouveau rang !' : 'Rang supérieur !'; fete(c, x.muscle); }
        nvHaptic(fin && x.muscle ? 'fort' : 'succes');
      }, attendre);
      attendre(() => { pc.textContent = E.pct(x.vers) + ' %'; }, sauts ? 900 : 350);
    }, 420);
    attendre(suivant, (x.muscle ? 2800 : 1900) + sauts * 660);
  }
  function bilan() {
    net(); etape = cartes.length; segs.forEach(s => { s.style.background = 'var(--v)'; }); ov.style.setProperty('--c', '#2fb457');
    const p = ov.querySelector('.passer'); if (p) p.remove();
    const muscles = o.muscles || [], passe = m => nvPalier(m.vers) > nvPalier(m.de);
    const montes = exos.filter(_nvaPasse).length, rangs = muscles.filter(passe).length, recs = exos.filter(x => x.record).length;
    const res = [montes && `${montes} niveau${montes > 1 ? 'x' : ''} passé${montes > 1 ? 's' : ''}`, rangs && `${rangs} rang${rangs > 1 ? 's' : ''} passé${rangs > 1 ? 's' : ''}`, recs && `${recs} record${recs > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
    const ligne = (E, nom, vers, plus, i) => `<div class="lg" style="--c:${vers == null ? 'var(--v)' : E.col(vers)};animation-delay:${Math.min(i, 10) * 0.06}s;"><div class="tx"><div class="nm">${nom}</div>${vers == null ? '' : `<div class="nva-piste"><i style="width:${E.pct(vers)}%"></i></div>`}<div class="pl">${plus}</div></div><div class="mini" style="text-align:center;font-size:30px;">${vers == null ? _tuile('✅', 'coche', '#1fa65a', 38) : E.ecu(vers, 0.4 + Math.min(i, 10) * 0.12)}</div></div>`;
    const plus = x => x.vers == null ? _nvaPerf(x) : _NVA_EXO.nom(x.vers) + (_nvaPasse(x) ? ', avant ' + Math.floor(x.de) : '') + (x.record ? ', record battu' : '');
    const mus = muscles.map((m, i) => ligne(_NVA_MUSCLE, NV_ZONE_NOM[m.zone] || m.zone, m.vers, nvRangComplet(m.vers) + (m.de === 1 ? ' débloqué' : passe(m) ? ', avant ' + nvRangComplet(m.de) : ', en progrès'), exos.length + i)).join('');
    ov.classList.add('recap');
    scene.innerHTML = `<div class="nva-bilan"><div><h2>Ta progression</h2>${res || xp ? `<div class="res">${[xp && `+${xp} XP`, res].filter(Boolean).join(' · ')}</div>` : ''}${o.note ? `<div class="note">${_nvEsc(o.note)}</div>` : ''}</div>
      <div class="liste">${exos.map((x, i) => ligne(_NVA_EXO, _nvEsc(x.nom), x.vers, plus(x), i)).join('')}${mus ? `<div class="grp">Muscles</div>${mus}` : ''}</div><button class="ok">Continuer</button></div>`;
    scene.querySelector('.ok').onclick = fermer;
    nvHaptic('succes');
  }
  function suivant() {
    if (clos || etape >= cartes.length) return;
    net(); etape++;
    segs.forEach((s, i) => { s.style.background = i <= etape ? 'var(--v)' : 'var(--l)'; });
    if (etape >= cartes.length) bilan(); else carte(cartes[etape]);
  }
  function fermer() { if (clos) return; clos = true; min.forEach(clearTimeout); ov.classList.add('out'); setTimeout(() => ov.remove(), 280); if (o.fini) o.fini(); }
  ov.addEventListener('click', e => { if (e.target.closest('.passer')) { bilan(); return; } if (e.target.closest('.ok') || etape >= cartes.length) return; suivant(); });
  if (_nvaCalme()) bilan(); else intro();
  return ov;
}

// Carte en haut de l'écran après ✓, seulement quand l'exercice passe un niveau. x : une ligne de nvExosSeance() + { complet }
let _nvaSerieT = [];
function nvAnimSerie(x) {
  if (!_nvaPasse(x)) return;
  _nvaStyle(); _nvaSerieT.forEach(clearTimeout); _nvaSerieT = []; document.querySelectorAll('.nva-serie').forEach(e => e.remove());
  const E = _NVA_EXO, attendre = (f, ms) => { _nvaSerieT.push(setTimeout(f, ms)); }, t = document.createElement('div'); t.className = 'nva-serie'; t.style.setProperty('--c', E.col());
  const etat = [x.complet ? 'Exercice terminé' : `Série ${x.faites}/${x.nb}`, x.record && 'record : ' + _nvaPerf(x)].filter(Boolean).join(' · ');
  t.innerHTML = `<div class="mini">${E.ecu(x.de)}</div><div class="corps"><div class="l1"><span>${_nvEsc(x.nom)}</span><span class="rg">${E.nom(x.de)}</span></div>
    <div class="nva-piste"><i></i></div><div class="l2">${etat}</div></div>`;
  document.documentElement.appendChild(t); t.onclick = () => t.remove();
  attendre(() => _nvaRemplir(E, t.querySelector('.nva-piste'), x.de, x.vers, n => {
    const m = t.querySelector('.mini'); m.innerHTML = E.ecu(n); m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop'); t.querySelector('.rg').textContent = E.nom(n); nvHaptic('succes');
  }, attendre), 300);
  attendre(() => { t.classList.add('out'); attendre(() => t.remove(), 300); }, 4200);
}
// Éclat autour du bouton ✓ (plus gros quand l'exercice est complet)
function nvAnimCoche(bouton, complet) {
  if (!bouton || _nvaCalme()) return;
  _nvaStyle();
  const r = bouton.getBoundingClientRect(), h = document.createElement('div'), n = complet ? 22 : 9, cols = ['#34c759', '#ffffff', '#ffd76a'];
  h.className = 'nva-eclat'; h.style.left = r.left + r.width / 2 + 'px'; h.style.top = r.top + r.height / 2 + 'px'; h.innerHTML = '<b></b>';
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + Math.random() * .4, d = (complet ? 60 : 30) + Math.random() * (complet ? 60 : 18), p = document.createElement('i'); p.style.cssText = `--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;--rot:0deg;--pc:${cols[i % 3]};`; h.appendChild(p); }
  document.documentElement.appendChild(h); setTimeout(() => h.remove(), 900);
  bouton.classList.remove('nva-tape'); void bouton.offsetWidth; bouton.classList.add('nva-tape');
}

// ── Labo : rejouer les animations que l'app joue vraiment (page Progression, compte yohanp) ──
// À tenir à jour : une animation ajoutée, changée ou retirée dans l'app l'est ici aussi.
// Absentes exprès : nvAnimRecord, nvAnimBarre et nvAnimRecap (ancien affichage, comptes hors _pcAnimExos).
let _nvLab = { zone: 'quadris', rang: 3, sous: 2 };
const _NV_LAB = [
  ['Pendant la séance', [
    ['coche', 'Série validée', 'Petit éclat autour du ✓', '✓'],
    ['coche2', 'Dernière série de l\'exercice', 'Éclat plus gros : l\'exercice est terminé', '✓'],
    ['serie', 'Niveau d\'exercice passé', 'Carte en haut de l\'écran, seulement quand un niveau passe'],
    ['serierec', 'Niveau passé avec un record', 'La même carte, avec le record'],
    ['seriedel', 'Exercice délesté', 'Record avec moins d\'aide de la machine'],
    ['palier', 'Palier de muscle débloqué', 'Plein écran, muscle et rang choisis en haut'],
    ['rang', 'Nouveau rang de muscle', 'Plein écran, plus de particules']]],
  ['Fin de séance', [
    ['seance', 'Niveaux et rang passés', 'Un écran par exercice monté, puis le muscle, puis le récap'],
    ['neuf', 'Premier rang d\'un muscle', 'Le muscle est débloqué pour la première fois'],
    ['rien', 'Aucun niveau passé', 'Le récap directement, sans fausse montée'],
    ['deja', 'Deuxième séance du jour', 'Le récap précise qu\'il n\'y a pas d\'XP en plus']]],
  ['Calibrage', [['calib', 'Muscle calibré', 'Le rang apparaît après la calibration']]],
  ['Vibrations', [['h1', 'Légère', 'À chaque ✓'], ['h2', 'Succès', 'Niveau ou palier passé'], ['h3', 'Forte', 'Nouveau rang']]],
];
function _nvLabSeance(cas, z, n) {
  const ex = (nom, charge, reps, de, vers, plus) => Object.assign({ nom, faites: 3, nb: 3, charge, reps, de, vers }, plus);
  const calme = [ex('Développé couché machine', 80, 8, 6.2, 6.5), ex('Leg extension', 70, 12, 11.3, 11.6), ex('Tractions délestées', 21, 8, 4.1, 4.6, { moins: true })];
  const o = { nom: 'Exemple', series: 9, volume: 5400, xp: 10, exos: calme, muscles: [{ zone: z, de: n, vers: n + 0.05 }] };
  if (cas === 'seance') { o.series = 12; o.exos = [ex('Tirage assis à la poulie', 60, 10, 1, 2), ex('Développé couché machine', 80, 8, 6.4, 7.1, { record: true, pct: 6 }), ex('Tractions délestées', 14, 8, 4.8, 5.2, { moins: true, record: true }), ex('Leg extension', 70, 12, 11.3, 11.6)]; o.muscles = [{ zone: z, de: Math.max(1.01, n - 0.2), vers: n + 0.2 }]; }
  if (cas === 'neuf') o.muscles = [{ zone: z, de: 1, vers: Math.max(n, 1.4) }];
  if (cas === 'deja') { o.xp = 0; o.note = 'Une séance est déjà comptée aujourd\'hui : pas d\'XP en plus.'; }
  return o;
}
function nvLabOuvrir() {
  _nvaStyle();
  let ov = document.getElementById('nvLab'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'nvLab'; ov.className = 'sp'; ov.style.cssText = 'position:fixed;inset:0;z-index:9990;overflow-y:auto;padding:calc(env(safe-area-inset-top) + 14px) 16px 40px;box-sizing:border-box;';
  const nivSel = () => _nvLab.rang + (_nvLab.sous - 1) / 3 + 0.01; // dans le palier choisi
  const sel = (id, nom, opts, cur) => `<select id="${id}" aria-label="${nom}" style="font-size:16px;font-weight:700;padding:12px;background:var(--l);color:var(--t);border:0;border-radius:14px;flex:1;min-width:0;">${opts.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const btn = ([act, t, sub, ok]) => `<button data-a="${act}" style="display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:var(--l);color:var(--t);border:0;border-radius:14px;padding:12px 14px;margin:0 0 8px;cursor:pointer;"><span style="flex:1;min-width:0;"><b style="display:block;font-size:15px;font-weight:800;">${t}</b><span style="display:block;font-size:13px;font-weight:600;color:var(--m);margin-top:2px;">${sub}</span></span>${ok ? `<span class="ok" style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;flex-shrink:0;border-radius:12px;background:var(--v);color:#fff;font-size:19px;font-weight:800;">${ok}</span>` : ''}</button>`;
  const titre = t => `<div style="font-size:16px;font-weight:800;margin-bottom:10px;">${t}</div>`;
  ov.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;"><div style="font-size:22px;font-weight:800;">Labo des animations</div><button id="nvLabX" aria-label="Fermer" style="width:44px;height:44px;background:var(--k);border:0;border-radius:14px;color:var(--t);font-size:20px;">✕</button></div>
    <div style="font-size:14px;font-weight:600;color:var(--m);margin:4px 0 14px;">Les animations de l'app, telles qu'elle les joue. Rien n'est enregistré.</div>
    <div class="card">${titre('Muscle et rang d\'exemple')}
      <div style="display:flex;gap:8px;margin-bottom:8px;">${sel('nvLabZ', 'Muscle', Object.entries(NV_ZONE_NOM), _nvLab.zone)}</div>
      <div style="display:flex;gap:8px;">${sel('nvLabR', 'Rang', NV_RANGS.map((r, i) => [i + 1, r]), _nvLab.rang)}${sel('nvLabS', 'Palier', [[1, 'I'], [2, 'II'], [3, 'III']], _nvLab.sous)}</div></div>
    ${_NV_LAB.map(([t, l]) => `<div class="card">${titre(t)}${l.map(btn).join('')}</div>`).join('')}
    <div class="card">${titre('Badges des exercices')}<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">${[1, 7, 24, 100].map(n => _nvaPastille(n)).join('')}</div></div>
    <div class="card">${titre('Badges des muscles')}<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">${NV_RANGS.map((r, i) => [1, 2, 3].map(s => `<div data-b="${i + 1},${s}" style="cursor:pointer;">${nvBadgeSvg(i + 1 + (s - 1) / 3 + 0.01, 'g' + i + s)}</div>`).join('')).join('')}</div></div>`;
  document.body.appendChild(ov);
  const lire = () => { _nvLab.zone = ov.querySelector('#nvLabZ').value; _nvLab.rang = +ov.querySelector('#nvLabR').value; _nvLab.sous = +ov.querySelector('#nvLabS').value; };
  ov.querySelector('#nvLabX').onclick = () => ov.remove();
  ov.addEventListener('click', e => {
    const b = e.target.closest('[data-b]'); if (b) { const [r, s] = b.dataset.b.split(',').map(Number); lire(); nvAnimDebloque({ zone: _nvLab.zone, niv: r + (s - 1) / 3 + 0.01, avant: s > 1 ? r : r - 1 }); return; }
    const a = e.target.closest('[data-a]'); if (!a) return; lire(); if (!/^h\d$/.test(a.dataset.a)) nvHaptic('tick');
    const n = nivSel(), z = _nvLab.zone, serie = plus => nvAnimSerie(Object.assign({ nom: 'Développé couché machine', faites: 2, nb: 3, charge: 80, reps: 8, de: 6.8, vers: 7.1 }, plus));
    switch (a.dataset.a) {
      case 'coche': nvAnimCoche(a.querySelector('.ok'), false); break;
      case 'coche2': nvAnimCoche(a.querySelector('.ok'), true); break;
      case 'serie': serie(); break;
      case 'serierec': serie({ record: true }); break;
      case 'seriedel': serie({ nom: 'Tractions délestées', charge: 14, faites: 3, complet: true, moins: true, record: true }); break;
      case 'palier': nvAnimDebloque({ zone: z, niv: n, avant: Math.max(Math.floor(n), n - 0.34) }); break; // jamais l'animation de rang
      case 'rang': nvAnimDebloque({ zone: z, niv: Math.floor(n) + 0.01, avant: Math.floor(n) - 0.2 }); break;
      case 'calib': nvAnimDebloque({ zone: z, niv: n, titre: 'Calibré', gros: true }); break;
      case 'h1': nvHaptic('tick'); break; case 'h2': nvHaptic('succes'); break; case 'h3': nvHaptic('fort'); break;
      default: nvAnimSeance(_nvLabSeance(a.dataset.a, z, n));
    }
  });
}
