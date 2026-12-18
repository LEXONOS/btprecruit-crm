// Le SVG d'un symbole de logo, pris tel que le générateur le rend (Recraft, chez fal) et rendu sûr et propre.
// - Il est lu par un vrai analyseur XML (saxes), puis reconstruit balise par balise : seules les formes et leurs
//   attributs de dessin passent. Rien de ce qui s'exécute, charge une adresse ou porte un préfixe ne passe. L'étiquette
//   de provenance que Recraft glisse dans ses fichiers (<metadata><c2pa:manifest>) tombe donc ici : recopiée dans un
//   logo assemblé, son préfixe sans déclaration rendait tout le fichier illisible pour le navigateur.
// - Le fond plein est retiré, les formes de la couleur du fond deviennent de vrais trous (le logo vit sur toutes les
//   couleurs), les éclats de vectorisation tombent, la boîte se resserre sur le dessin.
// - Il se rend en couleurs, ou d'une seule couleur (versions inversées, icône).
// - Chaque fichier assemblé est relu par l'analyseur strict (préfixes compris) avant d'être rangé : valider().
'use strict';
const { SaxesParser } = require('saxes');

const FORMES = { path: 1, rect: 1, circle: 1, ellipse: 1, line: 1, polyline: 1, polygon: 1 };
const GROUPES = { g: 1, a: 1 };
const RESERVE = { defs: 1, clipPath: 1, mask: 1, linearGradient: 1, radialGradient: 1, stop: 1 };
const NOMBRES = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'offset', 'opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity', 'stroke-width', 'stroke-miterlimit', 'stroke-dashoffset'];
const MOTS = { 'fill-rule': /^(nonzero|evenodd)$/, 'clip-rule': /^(nonzero|evenodd)$/, 'stroke-linecap': /^(butt|round|square)$/, 'stroke-linejoin': /^(miter|round|bevel)$/, gradientUnits: /^(userSpaceOnUse|objectBoundingBox)$/, maskUnits: /^(userSpaceOnUse|objectBoundingBox)$/, maskContentUnits: /^(userSpaceOnUse|objectBoundingBox)$/, clipPathUnits: /^(userSpaceOnUse|objectBoundingBox)$/, spreadMethod: /^(pad|reflect|repeat)$/, 'vector-effect': /^(none|non-scaling-stroke)$/, 'paint-order': /^[a-z ]{1,40}$/ };
const COULEURS = ['fill', 'stroke', 'stop-color'];
const RENVOIS = ['clip-path', 'mask'];
const NOMS = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0], orange: [255, 165, 0], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], navy: [0, 0, 128], maroon: [128, 0, 0], purple: [128, 0, 128], teal: [0, 128, 128], olive: [128, 128, 0], lime: [0, 255, 0], aqua: [0, 255, 255], fuchsia: [255, 0, 255], brown: [165, 42, 42], pink: [255, 192, 203], gold: [255, 215, 0], beige: [245, 245, 220], ivory: [255, 255, 240] };
const NOMBRE = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';
const court = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nb = (x) => String(Math.round(x * 100) / 100);

/* ── lire : le texte devient un arbre { nom, attrs, enfants } ── */
// strict : les préfixes doivent être déclarés (ce que le navigateur exige d'une image SVG)
function lire(texte, strict) {
  const s = String(texte == null ? '' : texte).replace(/^\uFEFF/, '');
  if (!s.trim()) throw new Error('SVG vide');
  if (s.length > 3000000) throw new Error('SVG trop lourd');
  const p = new SaxesParser({ xmlns: !!strict, position: false });
  const racine = { nom: '#', attrs: {}, enfants: [] };
  const pile = [racine];
  let erreur = null, balises = 0;
  p.on('error', (e) => { if (!erreur) erreur = e; });
  p.on('opentag', (n) => {
    if (++balises > 20000 || pile.length > 60) { if (!erreur) erreur = new Error('trop de balises'); return; }
    const attrs = {};
    Object.keys(n.attributes).forEach((k) => { const v = n.attributes[k]; attrs[k] = typeof v === 'string' ? v : String(v.value); });
    const el = { nom: n.name, attrs, enfants: [] };
    pile[pile.length - 1].enfants.push(el);
    pile.push(el);
  });
  p.on('closetag', () => { if (pile.length > 1) pile.pop(); });
  try { p.write(s).close(); } catch (e) { if (!erreur) erreur = e; }
  if (erreur) throw new Error('SVG illisible : ' + court(erreur.message, 160));
  return racine;
}
// Un fichier prêt à être rangé : du XML bien formé, préfixes compris, avec une racine svg dans le bon espace de noms
function valider(xml) {
  const a = lire(xml, true);
  const r = a.enfants[0];
  if (a.enfants.length !== 1 || !r || r.nom !== 'svg') throw new Error('SVG illisible : pas de racine svg');
  if (r.attrs.xmlns !== 'http://www.w3.org/2000/svg') throw new Error('SVG illisible : espace de noms absent');
  return true;
}

/* ── les couleurs ── */
function couleur(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (!s) return null;
  if (s === 'none' || s === 'transparent') return { rien: true };
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return { rvb: m[1].split('').map((c) => parseInt(c + c, 16)) };
  m = s.match(/^#([0-9a-f]{6})$/);
  if (m) return { rvb: [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) };
  m = s.match(/^rgba?\(\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/);
  if (m) { const f = (x, pc) => Math.max(0, Math.min(255, Math.round(pc ? Number(x) * 2.55 : Number(x)))); return { rvb: [f(m[1], m[2]), f(m[3], m[4]), f(m[5], m[6])] }; }
  if (NOMS[s]) return { rvb: NOMS[s] };
  if (/^url\(\s*#[\w.-]{1,80}\s*\)$/.test(s)) return { renvoi: true };
  if (s === 'currentcolor') return { rvb: [0, 0, 0] };
  return { autre: true };
}
const hexa = (rvb) => '#' + rvb.map((x) => ('0' + x.toString(16)).slice(-2)).join('');
const ecart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/* ── les transformations et les boîtes ── */
const IDENT = [1, 0, 0, 1, 0, 0];
// a ∘ b : b d'abord, a ensuite
const fois = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function matrice(t) {
  let m = IDENT;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let x;
  while ((x = re.exec(String(t || '')))) {
    const n = (x[2].match(new RegExp(NOMBRE, 'g')) || []).map(Number);
    let k = IDENT;
    if (x[1] === 'matrix' && n.length === 6) k = n;
    else if (x[1] === 'translate') k = [1, 0, 0, 1, n[0] || 0, n[1] || 0];
    else if (x[1] === 'scale') { const sx = n.length ? n[0] : 1; k = [sx, 0, 0, n.length > 1 ? n[1] : sx, 0, 0]; }
    else if (x[1] === 'rotate') {
      const a = (n[0] || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      k = [c, s, -s, c, 0, 0];
      if (n.length >= 3) k = fois(fois([1, 0, 0, 1, n[1], n[2]], k), [1, 0, 0, 1, -n[1], -n[2]]);
    } else if (x[1] === 'skewX') k = [1, 0, Math.tan((n[0] || 0) * Math.PI / 180), 1, 0, 0];
    else if (x[1] === 'skewY') k = [1, Math.tan((n[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
    m = fois(m, k);
  }
  return m.every(Number.isFinite) ? m : IDENT;
}
const unir = (bs) => bs.reduce((u, b) => (u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b.slice()), null);
const aire = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

// La boîte exacte d'un tracé (toutes les commandes SVG, absolues et relatives), une fois transformé. null si illisible.
function boiteTrace(d, m) {
  m = m || IDENT;
  const s = String(d || ''), n = s.length;
  const reNombre = new RegExp('^' + NOMBRE);
  let i = 0, ko = false, vu = 0;
  const B = [Infinity, Infinity, -Infinity, -Infinity];
  const sauter = () => { while (i < n && (s[i] === ' ' || s[i] === ',' || s[i] === '\n' || s[i] === '\t' || s[i] === '\r')) i++; };
  const nombre = () => { sauter(); const r = reNombre.exec(s.slice(i, i + 48)); if (!r) { ko = true; return 0; } i += r[0].length; return Number(r[0]); };
  const drapeau = () => { sauter(); const c = s[i]; if (c === '0' || c === '1') { i++; return c === '1'; } ko = true; return false; };
  const voirT = (p) => { if (p[0] < B[0]) B[0] = p[0]; if (p[1] < B[1]) B[1] = p[1]; if (p[0] > B[2]) B[2] = p[0]; if (p[1] > B[3]) B[3] = p[1]; vu++; };
  const voir = (x, y) => voirT(pt(m, x, y));
  const cubique = (x0, y0, x1, y1, x2, y2, x3, y3) => {
    const P = [pt(m, x0, y0), pt(m, x1, y1), pt(m, x2, y2), pt(m, x3, y3)];
    voirT(P[0]); voirT(P[3]);
    for (let k = 0; k < 2; k++) {
      const p0 = P[0][k], p1 = P[1][k], p2 = P[2][k], p3 = P[3][k];
      const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
      const ts = [];
      if (Math.abs(a) < 1e-9) { if (Math.abs(b) > 1e-9) ts.push(-c / b); } else { const D = b * b - 4 * a * c; if (D >= 0) { const r = Math.sqrt(D); ts.push((-b + r) / (2 * a), (-b - r) / (2 * a)); } }
      ts.forEach((t) => {
        if (!(t > 0 && t < 1)) return;
        const u = 1 - t, v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
        if (v < B[k]) B[k] = v;
        if (v > B[k + 2]) B[k + 2] = v;
      });
    }
  };
  const quadratique = (x0, y0, x1, y1, x2, y2) => cubique(x0, y0, x0 + 2 / 3 * (x1 - x0), y0 + 2 / 3 * (y1 - y0), x2 + 2 / 3 * (x1 - x2), y2 + 2 / 3 * (y1 - y2), x2, y2);
  const arc = (x0, y0, rx, ry, phi, grand, sens, x, y) => {
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry || (x0 === x && y0 === y)) { voir(x0, y0); voir(x, y); return; }
    const ph = phi * Math.PI / 180, cp = Math.cos(ph), sp = Math.sin(ph);
    const dx = (x0 - x) / 2, dy = (y0 - y) / 2, x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    const l = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (l > 1) { const r = Math.sqrt(l); rx *= r; ry *= r; }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const co = (grand === sens ? -1 : 1) * Math.sqrt(Math.max(0, den ? num / den : 0));
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const ccx = cp * cxp - sp * cyp + (x0 + x) / 2, ccy = sp * cxp + cp * cyp + (y0 + y) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sens && dt > 0) dt -= 2 * Math.PI; else if (sens && dt < 0) dt += 2 * Math.PI;
    const pas = Math.max(8, Math.ceil(Math.abs(dt) / (Math.PI / 48)));
    for (let k = 0; k <= pas; k++) { const t = t1 + dt * k / pas, ex = rx * Math.cos(t), ey = ry * Math.sin(t); voir(cp * ex - sp * ey + ccx, sp * ex + cp * ey + ccy); }
  };
  let cx = 0, cy = 0, sx = 0, sy = 0, px = 0, py = 0, pc = null;
  for (let garde = 0; garde < 400000 && !ko; garde++) {
    sauter();
    if (i >= n) break;
    let c = s[i];
    if (!/[MmLlHhVvCcSsQqTtAaZz]/.test(c)) { ko = true; break; }
    i++;
    if (c === 'Z' || c === 'z') { cx = sx; cy = sy; pc = null; continue; }
    for (let tour = 0; tour < 400000 && !ko; tour++) {
      sauter();
      if (i >= n || /[a-zA-Z]/.test(s[i])) { if (!tour) ko = true; break; }
      const rel = c === c.toLowerCase(), C = c.toUpperCase(), ox = rel ? cx : 0, oy = rel ? cy : 0;
      if (C === 'M') { cx = sx = nombre() + ox; cy = sy = nombre() + oy; pc = null; c = rel ? 'l' : 'L'; }
      else if (C === 'L') { const x = nombre() + ox, y = nombre() + oy; voir(cx, cy); voir(x, y); cx = x; cy = y; pc = null; }
      else if (C === 'H') { const x = nombre() + ox; voir(cx, cy); voir(x, cy); cx = x; pc = null; }
      else if (C === 'V') { const y = nombre() + oy; voir(cx, cy); voir(cx, y); cy = y; pc = null; }
      else if (C === 'C') { const x1 = nombre() + ox, y1 = nombre() + oy, x2 = nombre() + ox, y2 = nombre() + oy, x = nombre() + ox, y = nombre() + oy; if (!ko) cubique(cx, cy, x1, y1, x2, y2, x, y); px = x2; py = y2; pc = 'c'; cx = x; cy = y; }
      else if (C === 'S') { const x1 = pc === 'c' ? 2 * cx - px : cx, y1 = pc === 'c' ? 2 * cy - py : cy, x2 = nombre() + ox, y2 = nombre() + oy, x = nombre() + ox, y = nombre() + oy; if (!ko) cubique(cx, cy, x1, y1, x2, y2, x, y); px = x2; py = y2; pc = 'c'; cx = x; cy = y; }
      else if (C === 'Q') { const x1 = nombre() + ox, y1 = nombre() + oy, x = nombre() + ox, y = nombre() + oy; if (!ko) quadratique(cx, cy, x1, y1, x, y); px = x1; py = y1; pc = 'q'; cx = x; cy = y; }
      else if (C === 'T') { const x1 = pc === 'q' ? 2 * cx - px : cx, y1 = pc === 'q' ? 2 * cy - py : cy, x = nombre() + ox, y = nombre() + oy; if (!ko) quadratique(cx, cy, x1, y1, x, y); px = x1; py = y1; pc = 'q'; cx = x; cy = y; }
      else if (C === 'A') { const rx = nombre(), ry = nombre(), phi = nombre(), grand = drapeau(), sens = drapeau(), x = nombre() + ox, y = nombre() + oy; if (!ko) arc(cx, cy, rx, ry, phi, grand, sens, x, y); cx = x; cy = y; pc = null; }
    }
  }
  return !ko && vu && B.every(Number.isFinite) ? B : null;
}
const num = (v, def) => { const x = parseFloat(v); return Number.isFinite(x) ? x : def; };
// La boîte d'un nœud (forme ou groupe), transformations des parents comprises. null s'il ne dessine rien.
function boiteDe(x, m) {
  const a = x.attrs, mm = a.transform ? fois(m, matrice(a.transform)) : m;
  let b = null;
  if (GROUPES[x.nom]) return unir(x.enfants.map((e) => boiteDe(e, mm)).filter(Boolean));
  if (x.nom === 'path') b = boiteTrace(a.d, mm);
  else {
    let pts = [];
    if (x.nom === 'rect') { const X = num(a.x, 0), Y = num(a.y, 0), W = num(a.width, 0), H = num(a.height, 0); if (W > 0 && H > 0) pts = [[X, Y], [X + W, Y], [X + W, Y + H], [X, Y + H]]; }
    else if (x.nom === 'circle' || x.nom === 'ellipse') {
      const rx = x.nom === 'circle' ? num(a.r, 0) : num(a.rx, 0), ry = x.nom === 'circle' ? num(a.r, 0) : num(a.ry, 0), X = num(a.cx, 0), Y = num(a.cy, 0);
      if (rx > 0 && ry > 0) for (let k = 0; k < 96; k++) pts.push([X + rx * Math.cos(k * Math.PI / 48), Y + ry * Math.sin(k * Math.PI / 48)]);
    } else if (x.nom === 'line') pts = [[num(a.x1, 0), num(a.y1, 0)], [num(a.x2, 0), num(a.y2, 0)]];
    else { const v = (String(a.points || '').match(new RegExp(NOMBRE, 'g')) || []).map(Number); for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]); }
    if (pts.length) b = unir(pts.map((p) => { const q = pt(mm, p[0], p[1]); return [q[0], q[1], q[0], q[1]]; }));
  }
  if (!b) return null;
  const trait = couleur(a.stroke);
  if (trait && !trait.rien) { const e = num(a['stroke-width'], 1) / 2 * Math.sqrt(Math.abs(mm[0] * mm[3] - mm[1] * mm[2])); b = [b[0] - e, b[1] - e, b[2] + e, b[3] + e]; }
  return b;
}

/* ── assainir : ne garder que le dessin ── */
function valeur(k, v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || /[<>\\]|javascript:|data:|expression\(|@import|&\{/i.test(s)) return null;
  if (k === 'd') return s.length <= 600000 && /^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]+$/.test(s) ? s : null;
  if (k === 'points') return s.length <= 200000 && /^[\d\s.,eE+-]+$/.test(s) ? s : null;
  if (s.length > 400) return null;
  if (k === 'id') return /^[A-Za-z_][\w.-]{0,79}$/.test(s) ? s : null;
  if (k === 'transform' || k === 'gradientTransform') return /^[a-zA-Z\d\s.,()eE+-]+$/.test(s) ? s : null;
  if (COULEURS.indexOf(k) >= 0) { const c = couleur(s); return c && !c.autre ? (c.renvoi ? s.replace(/\s+/g, '') : s) : null; }
  if (RENVOIS.indexOf(k) >= 0) return /^url\(\s*#[\w.-]{1,80}\s*\)$/.test(s) ? s.replace(/\s+/g, '') : null;
  if (k === 'stroke-dasharray') return /^(none|[\d\s.,%]+)$/.test(s) ? s : null;
  if (MOTS[k]) return MOTS[k].test(s) ? s : null;
  if (NOMBRES.indexOf(k) >= 0) return new RegExp('^' + NOMBRE + '(%|px)?$').test(s) ? s : null;
  return null;
}
function attributs(el) {
  const out = {};
  const poser = (k, v) => { const w = valeur(k, v); if (w != null) out[k] = w; };
  Object.keys(el.attrs).forEach((k) => { if (k !== 'style') poser(k, el.attrs[k]); });
  // le style en ligne : ses déclarations de dessin deviennent des attributs (elles priment, comme en CSS)
  String(el.attrs.style || '').split(';').forEach((dec) => { const i = dec.indexOf(':'); if (i > 0) poser(dec.slice(0, i).trim(), dec.slice(i + 1)); });
  return out;
}
function propre(el, profondeur) {
  if (profondeur > 40) return null;
  if (FORMES[el.nom]) return { nom: el.nom, attrs: attributs(el), enfants: [] };
  if (GROUPES[el.nom] || RESERVE[el.nom]) {
    const enfants = el.enfants.map((e) => propre(e, profondeur + 1)).filter(Boolean);
    if (!enfants.length && el.nom !== 'stop') return null;
    return { nom: GROUPES[el.nom] ? 'g' : el.nom, attrs: el.nom === 'a' ? {} : attributs(el), enfants };
  }
  return null;
}

/* ── le symbole : lu, assaini, détouré, resserré ── */
// o.fond : la couleur du fond demandé au générateur (blanc)
function symbole(brut, o) {
  o = o || {};
  const doc = lire(brut, false);
  const racine = doc.enfants.find((e) => e.nom === 'svg');
  if (!racine) throw new Error('SVG illisible : pas de racine svg');
  const v4 = (String(racine.attrs.viewBox || '').match(new RegExp(NOMBRE, 'g')) || []).map(Number);
  let toile = v4.length === 4 && v4[2] > 0 && v4[3] > 0 ? [v4[0], v4[1], v4[0] + v4[2], v4[1] + v4[3]] : null;
  if (!toile) { const w = num(racine.attrs.width, 0), h = num(racine.attrs.height, 0); if (w > 0 && h > 0) toile = [0, 0, w, h]; }
  const noeuds = racine.enfants.map((e) => propre(e, 0)).filter(Boolean);
  const defs = noeuds.filter((x) => RESERVE[x.nom]);
  let corps = noeuds.filter((x) => !RESERVE[x.nom]);
  // ce que la racine fait hériter (un remplissage commun, par exemple) se pose sur ses enfants directs
  const herite = attributs({ attrs: { fill: racine.attrs.fill, stroke: racine.attrs.stroke, 'stroke-width': racine.attrs['stroke-width'], 'fill-rule': racine.attrs['fill-rule'] } });
  corps.forEach((x) => { Object.keys(herite).forEach((k) => { if (x.attrs[k] == null) x.attrs[k] = herite[k]; }); x.boite = boiteDe(x, IDENT); });
  corps = corps.filter((x) => x.boite && aire(x.boite) > 0);
  if (!corps.length) throw new Error('le symbole est vide');
  if (!toile) toile = unir(corps.map((x) => x.boite));
  const plein = (x) => {
    if (!FORMES[x.nom]) return null;
    const f = x.attrs.fill == null ? { rvb: [0, 0, 0] } : couleur(x.attrs.fill), t = couleur(x.attrs.stroke);
    if (!f || !f.rvb || (t && !t.rien)) return null;
    if (num(x.attrs.opacity, 1) < 0.98 || num(x.attrs['fill-opacity'], 1) < 0.98 || x.attrs.mask || x.attrs['clip-path']) return null;
    return f.rvb;
  };
  // le fond : la première forme pleine qui couvre la toile, de la couleur demandée
  let fond = (couleur(o.fond || '#ffffff') || {}).rvb || [255, 255, 255];
  const c0 = plein(corps[0]), lw = toile[2] - toile[0], lh = toile[3] - toile[1];
  if (corps.length > 1 && c0 && ecart(c0, fond) <= 28 && corps[0].boite[2] - corps[0].boite[0] >= lw * 0.97 && corps[0].boite[3] - corps[0].boite[1] >= lh * 0.97) { fond = c0; corps.shift(); }
  // les trous : les formes pleines de la couleur du fond
  corps.forEach((x) => { const c = plein(x); x.trou = !!c && ecart(c, fond) <= 14; });
  let visibles = corps.filter((x) => !x.trou);
  if (!visibles.length) throw new Error('le symbole est vide');
  // les éclats de vectorisation : des formes sans surface à l'échelle du dessin
  const seuil = aire(unir(visibles.map((x) => x.boite))) * 0.001;
  const grandes = visibles.filter((x) => aire(x.boite) >= seuil);
  if (grandes.length && grandes.length < visibles.length) { corps = corps.filter((x) => x.trou || grandes.indexOf(x) >= 0); visibles = grandes; }
  const bo = unir(visibles.map((x) => x.boite));
  // un trou hors du dessin, ou avant toute forme, ne troue rien
  const touche = (b) => b[0] < bo[2] && b[2] > bo[0] && b[1] < bo[3] && b[3] > bo[1];
  let dessous = false;
  corps = corps.filter((x) => { if (!x.trou) { dessous = true; return true; } return dessous && touche(x.boite); });
  const vus = new Set();
  const cueillir = (x) => { if (FORMES[x.nom]) { const c = couleur(x.attrs.fill == null ? '#000' : x.attrs.fill); if (c && c.rvb) vus.add(hexa(c.rvb)); } x.enfants.forEach(cueillir); };
  visibles.forEach(cueillir);
  if (bo[2] - bo[0] < lw * 0.02 || bo[3] - bo[1] < lh * 0.02) throw new Error('le symbole est vide');
  return { toile: [toile[0], toile[1], lw, lh], boite: [bo[0], bo[1], bo[2] - bo[0], bo[3] - bo[1]], defs, corps, couleurs: Array.from(vus), formes: visibles.length, trous: corps.filter((x) => x.trou).length, fond: hexa(fond) };
}

/* ── rendre : le dessin en balises, en couleurs ou d'une seule ── */
function balise(x, mono) {
  const a = Object.assign({}, x.attrs);
  if (mono) {
    const f = a.fill == null ? null : couleur(a.fill), t = a.stroke == null ? null : couleur(a.stroke);
    if (FORMES[x.nom]) { if (!f || !f.rien) a.fill = mono; } else if (f && !f.rien) a.fill = mono;
    if (t && !t.rien) a.stroke = mono;
  }
  const at = Object.keys(a).map((k) => ' ' + k + '="' + esc(a[k]) + '"').join('');
  return x.enfants.length ? '<' + x.nom + at + '>' + x.enfants.map((e) => balise(e, mono)).join('') + '</' + x.nom + '>' : '<' + x.nom + at + '/>';
}
// o.couleur : tout le dessin dans cette couleur ; o.prefixe : celui des masques (un par fichier suffit)
function rendre(sym, o) {
  o = o || {};
  const prefixe = /^[a-z][a-z0-9]{0,8}$/.test(o.prefixe || '') ? o.prefixe : 'trou';
  const masques = [];
  let calques = [], enCours = null;
  // la zone des masques : la toile et le dessin, avec de la marge
  const z = unir([[sym.toile[0], sym.toile[1], sym.toile[0] + sym.toile[2], sym.toile[1] + sym.toile[3]], [sym.boite[0], sym.boite[1], sym.boite[0] + sym.boite[2], sym.boite[1] + sym.boite[3]]]);
  const zone = ' x="' + nb(z[0] - 8) + '" y="' + nb(z[1] - 8) + '" width="' + nb(z[2] - z[0] + 16) + '" height="' + nb(z[3] - z[1] + 16) + '"';
  sym.corps.forEach((x) => {
    if (!x.trou) { enCours = null; calques.push(balise(x, o.couleur)); return; }
    if (!calques.length) return;
    // des trous qui se suivent partagent un masque ; chaque masque troue tout ce qui est peint avant lui
    if (!enCours) { enCours = { id: prefixe + (masques.length + 1), formes: [] }; masques.push(enCours); calques = ['<g mask="url(#' + enCours.id + ')">' + calques.join('') + '</g>']; }
    enCours.formes.push(balise({ nom: x.nom, attrs: Object.assign({}, x.attrs, { fill: '#000' }), enfants: [] }));
  });
  const reserve = sym.defs.map((x) => balise(x)).join('') +
    (masques.length ? '<defs>' + masques.map((k) => '<mask id="' + k.id + '" maskUnits="userSpaceOnUse"' + zone + '><rect' + zone + ' fill="#fff"/>' + k.formes.join('') + '</mask>').join('') + '</defs>' : '');
  return reserve + calques.join('');
}
// Le symbole posé dans un rectangle d'un autre SVG (il s'y inscrit entier, centré)
function poser(sym, x, y, w, h, o) {
  return '<svg x="' + nb(x) + '" y="' + nb(y) + '" width="' + nb(w) + '" height="' + nb(h) + '" viewBox="' + sym.boite.map(nb).join(' ') + '" preserveAspectRatio="xMidYMid meet" overflow="visible">' + rendre(sym, o) + '</svg>';
}
// Le symbole seul, en fichier : sa boîte resserrée, une marge autour
function autonome(sym, o) {
  o = o || {};
  const m = Math.max(sym.boite[2], sym.boite[3]) * (o.marge == null ? 0.06 : o.marge);
  const vb = [sym.boite[0] - m, sym.boite[1] - m, sym.boite[2] + 2 * m, sym.boite[3] + 2 * m].map(nb).join(' ');
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb + '"' + (o.titre ? ' role="img" aria-label="' + esc(o.titre) + '"><title>' + esc(o.titre) + '</title>' : '>') + rendre(sym, o) + '</svg>';
}

module.exports = { lire, valider, couleur, hexa, matrice, boiteTrace, boiteDe, symbole, rendre, poser, autonome };
