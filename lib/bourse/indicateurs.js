// Les indicateurs de la Bourse, calculés une fois sur toute une série (une valeur par bougie). La valeur d'une bougie
// ne lit jamais une bougie suivante : ce qu'un bureau voit à l'heure t, il aurait pu le voir à l'heure t. Les débuts de
// série (pas encore assez d'historique) valent NaN et les bureaux les ignorent. Bougie : { t, o, h, l, c, v, qv, tb }
// (t : ouverture en ms ; v : volume en monnaie de base ; qv : en euros ; tb : volume acheté au prix vendeur).
'use strict';

const N = NaN;
const ok = (x) => typeof x === 'number' && isFinite(x);

function ema(x, n) {
  const out = new Array(x.length).fill(N), k = 2 / (n + 1);
  let somme = 0, compte = 0, prec = N;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (!ok(v)) { out[i] = prec; continue; }
    if (!ok(prec)) { somme += v; compte++; if (compte === n) { prec = somme / n; out[i] = prec; } continue; }
    prec = v * k + prec * (1 - k); out[i] = prec;
  }
  return out;
}
function sma(x, n) {
  const out = new Array(x.length).fill(N);
  let s = 0;
  for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
// lissage de Wilder (RSI, ATR, ADX)
function wilder(x, n) {
  const out = new Array(x.length).fill(N);
  let s = 0, prec = N, compte = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (!ok(v)) continue;
    if (!ok(prec)) { s += v; compte++; if (compte === n) { prec = s / n; out[i] = prec; } continue; }
    prec = (prec * (n - 1) + v) / n; out[i] = prec;
  }
  return out;
}
function ecartType(x, n) {
  const out = new Array(x.length).fill(N);
  for (let i = n - 1; i < x.length; i++) {
    let m = 0; for (let j = i - n + 1; j <= i; j++) m += x[j]; m /= n;
    let v = 0; for (let j = i - n + 1; j <= i; j++) v += (x[j] - m) * (x[j] - m);
    out[i] = Math.sqrt(v / n);
  }
  return out;
}
function rsi(c, n) {
  const g = new Array(c.length).fill(N), p = new Array(c.length).fill(N);
  for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g[i] = Math.max(0, d); p[i] = Math.max(0, -d); }
  const mg = wilder(g, n), mp = wilder(p, n);
  return mg.map((x, i) => (ok(x) && ok(mp[i]) ? (mp[i] === 0 ? 100 : 100 - 100 / (1 + x / mp[i])) : N));
}
function vraiEcart(b) {
  return b.map((x, i) => (i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c))));
}
function atr(b, n) { return wilder(vraiEcart(b), n); }
function macd(c, a, b, s) {
  const f = ema(c, a), l = ema(c, b);
  const ligne = f.map((x, i) => (ok(x) && ok(l[i]) ? x - l[i] : N));
  const signal = ema(ligne, s);
  return { ligne, signal, histo: ligne.map((x, i) => (ok(x) && ok(signal[i]) ? x - signal[i] : N)) };
}
// ADX de Wilder, avec DI+ et DI-
function adx(b, n) {
  const pdm = new Array(b.length).fill(N), mdm = new Array(b.length).fill(N);
  for (let i = 1; i < b.length; i++) {
    const haut = b[i].h - b[i - 1].h, bas = b[i - 1].l - b[i].l;
    pdm[i] = haut > bas && haut > 0 ? haut : 0; mdm[i] = bas > haut && bas > 0 ? bas : 0;
  }
  const tr = wilder(vraiEcart(b).map((x, i) => (i === 0 ? N : x)), n), sp = wilder(pdm, n), sm = wilder(mdm, n);
  const dip = tr.map((x, i) => (ok(x) && x > 0 && ok(sp[i]) ? 100 * sp[i] / x : N));
  const dim = tr.map((x, i) => (ok(x) && x > 0 && ok(sm[i]) ? 100 * sm[i] / x : N));
  const dx = dip.map((x, i) => (ok(x) && ok(dim[i]) && x + dim[i] > 0 ? 100 * Math.abs(x - dim[i]) / (x + dim[i]) : N));
  return { adx: wilder(dx, n), dip, dim };
}
// le plus haut et le plus bas des n bougies AVANT celle-ci (une cassure se mesure contre le passé)
function donchian(b, n) {
  const haut = new Array(b.length).fill(N), bas = new Array(b.length).fill(N);
  for (let i = n; i < b.length; i++) {
    let h = -Infinity, l = Infinity;
    for (let j = i - n; j < i; j++) { if (b[j].h > h) h = b[j].h; if (b[j].l < l) l = b[j].l; }
    haut[i] = h; bas[i] = l;
  }
  return { haut, bas };
}
// l'efficacité de Kaufman : le chemin parcouru en ligne droite sur le chemin réel (1 : une ligne droite, 0 : du bruit)
function efficacite(c, n) {
  const out = new Array(c.length).fill(N);
  for (let i = n; i < c.length; i++) {
    let chemin = 0; for (let j = i - n + 1; j <= i; j++) chemin += Math.abs(c[j] - c[j - 1]);
    out[i] = chemin > 0 ? Math.abs(c[i] - c[i - n]) / chemin : 0;
  }
  return out;
}
function rendement(c, n) { return c.map((x, i) => (i >= n && c[i - n] > 0 ? x / c[i - n] - 1 : N)); }
function pente(x, n) { return x.map((v, i) => (i >= n && ok(v) && ok(x[i - n]) && x[i - n] !== 0 ? v / x[i - n] - 1 : N)); }
// la part du volume achetée au prix vendeur (les acheteurs pressés) sur n bougies
function partAcheteurs(b, n) {
  const out = new Array(b.length).fill(N);
  let v = 0, a = 0;
  for (let i = 0; i < b.length; i++) {
    v += b[i].v || 0; a += b[i].tb || 0;
    if (i >= n) { v -= b[i - n].v || 0; a -= b[i - n].tb || 0; }
    if (i >= n - 1) out[i] = v > 0 ? a / v : N;
  }
  return out;
}
// on-balance volume
function obv(b) {
  const out = new Array(b.length).fill(0);
  for (let i = 1; i < b.length; i++) out[i] = out[i - 1] + (b[i].c > b[i - 1].c ? b[i].v : b[i].c < b[i - 1].c ? -b[i].v : 0);
  return out;
}

// Des bougies d'une heure aux bougies de quatre heures (calées sur minuit UTC). Pour chaque heure, l'indice de la
// dernière bougie de 4 h TERMINÉE à cette heure-là : jamais une bougie de 4 h encore en cours.
function quatreHeures(b) {
  const out = [], fin = new Array(b.length).fill(-1);
  const P = 4 * 3600000;
  let cur = null;
  for (let i = 0; i < b.length; i++) {
    const x = b[i], debut = Math.floor(x.t / P) * P;
    if (!cur || cur.t !== debut) cur = { t: debut, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, qv: x.qv, tb: x.tb, n: 1 };
    else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.v += x.v; cur.qv += x.qv; cur.tb += x.tb; cur.n++; }
    // la bougie de 4 h est complète quand sa dernière heure (la 4e) est passée ; une bougie trouée est écartée
    if (x.t + 3600000 === debut + P) { if (cur.n === 4) out.push(cur); cur = null; }
    fin[i] = out.length - 1;
  }
  return { bougies: out, fin };
}

// Tout ce que les bureaux lisent, pour une paire
function preparer(b) {
  const c = b.map((x) => x.c);
  const v = b.map((x) => x.qv);
  const q = quatreHeures(b), b4 = q.bougies, c4 = b4.map((x) => x.c);
  const m = macd(c, 12, 26, 9);
  const dx = adx(b, 14);
  const bb = ecartType(c, 20);
  const dc = donchian(b, 48);
  return {
    n: b.length, b, c, t: b.map((x) => x.t),
    ema9: ema(c, 9), ema21: ema(c, 21), ema55: ema(c, 55), ema200: ema(c, 200), sma20: sma(c, 20), et20: bb,
    rsi: rsi(c, 14), atr: atr(b, 14), macd: m, adx: dx.adx, dip: dx.dip, dim: dx.dim,
    hautDc: dc.haut, basDc: dc.bas, eff: efficacite(c, 24),
    r6: rendement(c, 6), r24: rendement(c, 24), r72: rendement(c, 72), pente21: pente(ema(c, 21), 6),
    volMoy: sma(v, 48), vol: v, acheteurs6: partAcheteurs(b, 6), acheteurs72: partAcheteurs(b, 72), obv: obv(b),
    // l'heure → la dernière bougie de 4 h terminée
    h4: { fin: q.fin, c: c4, ema20: ema(c4, 20), ema50: ema(c4, 50), ema100: ema(c4, 100), adx: adx(b4, 14).adx, atr: atr(b4, 14), pente50: pente(ema(c4, 50), 6) }
  };
}

module.exports = { ok, ema, sma, wilder, ecartType, rsi, atr, macd, adx, donchian, efficacite, rendement, pente, partAcheteurs, obv, quatreHeures, preparer };
