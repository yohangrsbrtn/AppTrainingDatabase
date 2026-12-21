// ── Mode clair / mode sombre ──────────────────────────────────────────────
// Le mode sombre est l'app telle qu'elle est écrite : rien n'est modifié.
// En mode clair, les classes CSS changent via html[data-theme="light"] (index.html)
// et ce fichier convertit les couleurs écrites en dur dans les `style="…"` et les
// SVG, au moment où elles arrivent dans la page (avant l'affichage). Les nouveaux
// écrans sont donc pris en charge sans rien faire de spécial.
// Un visuel qui doit rester sombre (médailles, carte de niveau) : data-theme-fixe.
// La console coach n'utilise pas ce fichier.
const _THEME_KEY = 'at_theme';
function themeClairActif() { try { return localStorage.getItem(_THEME_KEY) === 'light'; } catch(e) { return false; } }

const _thOrig = new WeakMap();  // élément → { propriété: [couleur d'origine, couleur claire] }
const _thFond = new WeakMap();  // élément → 'clair' | 'fixe' | 'sombre' (absent = transparent, voir le parent)
// 'sombre' : visuel foncé gardé tel quel, contenu compris (carte de niveau, rangs) → attribut data-th-sombre
const _thCache = new Map();
const _TH_RE = /rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/gi;
const _TH_BORDS = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'];
const _TH_CLASSES_FIXES = '.btn-primary,.btn-blue,.btn-green,.badge,.stg-avatar';
const _TH_IGNORE = '[data-theme-fixe],[class^="nva-"],[class^="nvr-"],[class^="nvb-"]';

function _thLire(t) {
  if (t[0] === '#') {
    let h = t.slice(1); if (h.length < 5) h = [...h].map(c => c + c).join('');
    const n = i => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const m = t.match(/[\d.]+%?/g).map(x => x.endsWith('%') ? parseFloat(x) / 100 : +x);
  return [m[0], m[1], m[2], m[3] == null ? 1 : m[3]];
}
const _thEcrire = c => c[3] < 1 ? `rgba(${c.slice(0, 3).map(Math.round).join(', ')}, ${+c[3].toFixed(3)})` : `rgb(${c.slice(0, 3).map(Math.round).join(', ')})`;
const _thHex = (h, a) => { const c = _thLire(h); c[3] = a; return c; };
const _thMoy = c => (c[0] + c[1] + c[2]) / 3;
const _thChroma = c => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
const _thNoir = c => c[0] + c[1] + c[2] === 0;
const _thBlanc = c => c[0] + c[1] + c[2] === 765;
const _thLum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
// Fond « neutre » de l'interface sombre (pas un bouton ou un badge de couleur)
const _thSombre = c => _thMoy(c) < 70 && _thChroma(c) <= 62;
const _thBleute = c => c[2] >= c[0] && c[2] >= c[1] && _thChroma(c) <= 45;

function _thConvFond(c) {
  if (_thNoir(c)) return c;                                   // voile derrière les fenêtres, caméra
  if (_thBlanc(c) && c[3] <= .2) return [20, 28, 55, c[3]];
  if (!_thSombre(c)) return c;
  const m = _thMoy(c);
  if (_thBleute(c)) return _thHex(m < 22 ? '#f2f4f8' : m < 36 ? '#ffffff' : m < 43 ? '#eceff5' : m < 50 ? '#e5e9f1' : '#dce1eb', c[3]);
  const mx = Math.max(c[0], c[1], c[2]) || 1;                 // fond teinté (alerte, succès…) → pastel
  return [...c.slice(0, 3).map(v => 226 + 27 * v / mx), c[3]];
}
function _thConvBord(c) {
  if (_thBlanc(c) && c[3] < .4) return [20, 28, 55, c[3]];
  if (_thNoir(c) || !(_thSombre(c) || (_thBleute(c) && _thMoy(c) < 90))) return c;
  return _thHex(_thBleute(c) ? (_thMoy(c) < 34 ? '#e6e9f0' : '#d5dae5') : '#d8d2c4', c[3]);
}
function _thConvTexte(c) {
  if (_thChroma(c) <= 45) {
    const m = _thMoy(c);
    if (m > 222) return _thHex('#171a24', Math.max(c[3], .75));
    if (m > 175) return _thHex('#343b4c', Math.max(c[3], .8));
    if (m > 118) return _thHex('#556074', c[3]);
    if (m > 70)  return _thHex('#657085', c[3]);
    return c;
  }
  let r = c.slice(), i = 0;                                   // couleur vive → foncée jusqu'à être lisible
  while (_thLum(r) > .145 && i++ < 40) r = [r[0] * .95, r[1] * .95, r[2] * .95, r[3]];
  if (i) r[3] = Math.max(r[3], .85);
  return r;
}
const _thConvOmbre = c => _thMoy(c) < 40 ? [30, 40, 70, c[3] * .3] : c;
function _thConv(val, role) {
  const k = role + val; let r = _thCache.get(k);
  if (r === undefined) {
    const f = { fond: _thConvFond, bord: _thConvBord, texte: _thConvTexte, ombre: _thConvOmbre }[role];
    r = val.replace(_TH_RE, t => { const c = _thLire(t), n = f(c); return n === c ? t : _thEcrire(n); });
    _thCache.set(k, r);
  }
  return r;
}

function _thPoser(el, prop, role) {
  const s = el.style, v = s.getPropertyValue(prop);
  if (!v || !/[#(]|white/.test(v)) return;
  let o = _thOrig.get(el);
  if (o && o[prop] && o[prop][1] === v) return;
  const n = _thConv(v === 'white' ? '#ffffff' : v, role);
  if (n === v) { if (o) delete o[prop]; return; }
  s.setProperty(prop, n, s.getPropertyPriority(prop));
  if (!o) _thOrig.set(el, o = {});
  o[prop] = [v, s.getPropertyValue(prop)];
}
// Le fond sur lequel l'élément est réellement posé
function _thSurface(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const f = _thFond.get(e); if (f) return f;
    if (e.matches(_TH_CLASSES_FIXES)) return 'fixe';
  }
  return 'clair';
}
function _thElement(el) {
  if (el.closest(_TH_IGNORE)) return;
  if (el.parentElement && _thSurface(el.parentElement) === 'sombre') return;
  const s = el.style, svg = el.namespaceURI === 'http://www.w3.org/2000/svg';
  if (s && s.length) {
    const img = s.getPropertyValue('background-image'), o = _thOrig.get(el);
    const fc = s.getPropertyValue('background-color');
    if (img.includes('gradient') && s.getPropertyValue('-webkit-background-clip') === 'text') _thPoser(el, 'background-image', 'texte');
    else if (img.includes('gradient')) {
      const cs = (img.match(_TH_RE) || []).map(_thLire).filter(c => c[3] > .3);
      const deja = o && o['background-image'] && o['background-image'][1] === img;
      if (deja || (cs.length && cs.every(c => _thSombre(c) && !_thNoir(c)))) { _thPoser(el, 'background-image', 'fond'); _thFond.set(el, 'clair'); }
      else if (cs.length) {
        const l = cs.reduce((t, c) => t + _thLum(c), 0) / cs.length, sombre = l < .2 && cs.some(c => _thSombre(c)) && el.localName !== 'button';
        _thFond.set(el, l > .75 ? 'clair' : sombre ? 'sombre' : 'fixe');
        el.toggleAttribute('data-th-sombre', sombre);
      }
      else _thFond.delete(el);
    } else if (/url\(/.test(img)) _thFond.set(el, 'fixe');
    else if (fc && /[#(]/.test(fc)) {
      if (_thSurface(el.parentElement) === 'clair' || _thLire(fc)[3] > .5) _thPoser(el, 'background-color', 'fond');
      const c = _thLire(s.getPropertyValue('background-color'));
      if (c[3] <= .5) _thFond.delete(el); else _thFond.set(el, _thLum(c) > .7 ? 'clair' : 'fixe');
    } else _thFond.delete(el);
    if (_thSurface(el) === 'clair') _thPoser(el, 'color', 'texte');
    if (_thSurface(el.parentElement) === 'clair') { for (const b of _TH_BORDS) _thPoser(el, b, 'bord'); _thPoser(el, 'box-shadow', 'ombre'); }
  }
  if (svg && el.localName !== 'svg' || svg && el.hasAttribute('stroke')) {
    const racine = el.ownerSVGElement || el;
    if (racine.querySelector('radialGradient') || _thSurface(racine.parentElement) !== 'clair') return;
    for (const a of ['fill', 'stroke']) {
      const v = el.getAttribute(a); if (!v || !/^(#|rgb)/.test(v)) continue;
      let o = _thOrig.get(el); if (o && o['@' + a] && o['@' + a][1] === v) continue;
      const c = _thLire(v), texte = el.localName === 'text' || el.localName === 'tspan';
      const n = _thConv(v, texte ? 'texte' : _thSombre(c) ? (a === 'fill' ? 'fond' : 'bord') : _thChroma(c) <= 45 ? 'texte' : 'bord');
      if (n === v) continue;
      el.setAttribute(a, n);
      if (!o) _thOrig.set(el, o = {});
      o['@' + a] = [v, n];
    }
  }
}
const _TH_SEL = '[style],svg [fill],svg [stroke],svg[stroke]';
function _thArbre(n) {
  if (n.nodeType !== 1) return;
  if (n.matches(_TH_SEL)) _thElement(n);
  n.querySelectorAll(_TH_SEL).forEach(_thElement);            // ordre du document : parents d'abord
}
const _thObs = new MutationObserver(ms => {
  for (const m of ms) {
    if (m.type === 'childList') m.addedNodes.forEach(n => { if (n.isConnected) _thArbre(n); });
    else if (m.target.isConnected) _thArbre(m.target);
  }
  _thObs.takeRecords();                                       // nos propres changements
});
function appliquerTheme() {
  const clair = themeClairActif(), h = document.documentElement;
  _thObs.disconnect();
  h.dataset.theme = clair ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = clair ? '#1a1d29' : '#0d0f1a';
  if (clair) {
    if (document.body) _thArbre(document.body);
    _thObs.observe(h, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'fill', 'stroke'] });
  } else document.querySelectorAll('[data-th-sombre]').forEach(el => el.removeAttribute('data-th-sombre'));
  if (!clair) document.querySelectorAll(_TH_SEL).forEach(el => {   // on remet les couleurs d'origine
    const o = _thOrig.get(el); if (!o) return;
    for (const p in o) {
      const [avant, apres] = o[p];
      if (p[0] === '@') { if (el.getAttribute(p.slice(1)) === apres) el.setAttribute(p.slice(1), avant); }
      else if (el.style.getPropertyValue(p) === apres) el.style.setProperty(p, avant, el.style.getPropertyPriority(p));
    }
    _thOrig.delete(el); _thFond.delete(el);
  });
}
function choisirTheme(t) {
  try { localStorage.setItem(_THEME_KEY, t); } catch(e) {}
  appliquerTheme();
  if (document.getElementById('settingsPanel')) ouvrirSettings();
}
appliquerTheme();
