// Les bureaux d'analyse de la Bourse. Chacun regarde la même paire avec ses propres lunettes et rend un avis chiffré :
// un score de -1 (vendre) à +1 (acheter), sa confiance (0 à 1), et ses arguments en clair, chacun avec son poids. Aucun
// bureau ne parle à l'IA : ce sont des règles de marché connues (tendance, élan, retour à la moyenne, cassure, flux),
// calculées sur des bougies terminées. Leurs avis sont pesés par la Gérante, avec le poids que la Mémoire leur donne
// selon qu'ils ont vu juste ces derniers jours.
'use strict';
const I = require('./indicateurs');

const ok = I.ok;
const th = Math.tanh;
const borne = (x, a, b) => Math.max(a, Math.min(b, x));
const pct = (x, d) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d == null ? 1 : d).replace('.', ',') + ' %';
const nb = (x, d) => Number(x).toFixed(d == null ? 0 : d).replace('.', ',');
const arg = (s, poids, texte) => ({ s: s >= 0 ? 1 : -1, poids: Math.round(Math.min(1, Math.abs(poids)) * 100) / 100, texte });

// L'ATR en part du prix : l'unité de mesure de tous les écarts (un écart de 2 ATR est grand partout)
function atrPct(ind, i) { const a = ind.atr[i], c = ind.c[i]; return ok(a) && c > 0 ? a / c : NaN; }

/* ── le régime du marché : Bitcoin mène, la largeur du marché confirme ── */
function regimeMarche(btc, univers, iDe) {
  const i = iDe(btc);
  const k = btc.h4.fin[i];
  const args = [];
  if (k < 60 || !ok(btc.h4.ema50[k]) || !ok(btc.h4.ema100[k])) return { etat: 'neutre', score: 0, args: [arg(0, 0, 'Pas encore assez d\'historique pour lire le régime')], largeur: null };
  const c4 = btc.h4.c[k], e50 = btc.h4.ema50[k], e100 = btc.h4.ema100[k], a4 = btc.h4.atr[k] / c4;
  const s1 = th((c4 / e50 - 1) / (2 * a4));
  const s2 = th((e50 / e100 - 1) / (1.5 * a4));
  const p = btc.h4.pente50[k];
  const s3 = ok(p) ? th(p / a4) : 0;
  // la largeur : la part des paires au-dessus de leur moyenne de 4 h (50 bougies)
  let dessus = 0, total = 0;
  univers.forEach((u) => { const j = u.h4.fin[iDe(u)]; if (j >= 50 && ok(u.h4.ema50[j])) { total++; if (u.h4.c[j] > u.h4.ema50[j]) dessus++; } });
  const largeur = total ? dessus / total : 0.5;
  const s4 = (largeur - 0.5) * 2;
  // un choc : Bitcoin a perdu beaucoup en 24 h
  const r24 = btc.r24[i];
  const choc = ok(r24) && r24 < -0.06 ? -0.5 : 0;
  const score = borne(0.35 * s1 + 0.25 * s2 + 0.2 * s3 + 0.2 * s4 + choc, -1, 1);
  args.push(arg(s1, Math.abs(s1) * 0.35, 'Bitcoin ' + (c4 > e50 ? 'au-dessus de' : 'sous') + ' sa moyenne de 8 jours (' + pct(c4 / e50 - 1) + ')'));
  args.push(arg(s2, Math.abs(s2) * 0.25, 'Sa moyenne de 8 jours ' + (e50 > e100 ? 'au-dessus de' : 'sous') + ' celle de 17 jours'));
  if (ok(p)) args.push(arg(s3, Math.abs(s3) * 0.2, 'Tendance de fond de Bitcoin ' + (p >= 0 ? 'qui monte' : 'qui baisse') + ' (' + pct(p, 2) + ' en 24 h)'));
  args.push(arg(s4, Math.abs(s4) * 0.2, dessus + ' paire' + (dessus > 1 ? 's' : '') + ' sur ' + total + ' au-dessus de leur moyenne de 8 jours'));
  if (choc) args.push(arg(-1, 0.5, 'Choc : Bitcoin ' + pct(r24) + ' en 24 h'));
  const etat = score > 0.25 ? 'haussier' : score < -0.25 ? 'baissier' : 'neutre';
  return { etat, score: Math.round(score * 1000) / 1000, args, largeur: Math.round(largeur * 100) / 100 };
}

/* ── les six bureaux, pour une paire ── */
// Aurèle : le régime, vu par la paire (le marché d'abord, sa propre tendance de fond ensuite)
function regime(ind, i, ctx) {
  const m = ctx.regime || { score: 0, args: [] };
  const k = ind.h4.fin[i];
  let sp = 0;
  const args = (m.args || []).slice(0, 2).map((a) => Object.assign({}, a, { poids: Math.round(a.poids * 0.6 * 100) / 100 }));
  if (k >= 50 && ok(ind.h4.ema50[k]) && ok(ind.h4.ema20[k])) {
    const a4 = ind.h4.atr[k] / ind.h4.c[k];
    sp = th((ind.h4.ema20[k] / ind.h4.ema50[k] - 1) / (1.5 * a4));
    args.push(arg(sp, Math.abs(sp) * 0.4, 'Sa moyenne de 3 jours ' + (sp >= 0 ? 'au-dessus de' : 'sous') + ' celle de 8 jours'));
  }
  return { score: borne(0.6 * m.score + 0.4 * sp, -1, 1), conf: 0.7, args };
}
// Maël : la tendance (moyennes alignées, prix au-dessus de la moyenne longue, force de l'ADX)
function tendance(ind, i) {
  const a = atrPct(ind, i), c = ind.c[i];
  if (!ok(a) || !ok(ind.ema55[i]) || !ok(ind.adx[i])) return { score: 0, conf: 0, args: [] };
  const s1 = th((ind.ema21[i] / ind.ema55[i] - 1) / (1.2 * a));
  const s2 = ok(ind.ema200[i]) ? th((c / ind.ema200[i] - 1) / (4 * a)) : 0;
  const dir = ind.dip[i] > ind.dim[i] ? 1 : -1;
  const force = borne((ind.adx[i] - 15) / 20, 0, 1);
  const k = ind.h4.fin[i];
  const s4 = k >= 50 && ok(ind.h4.ema50[k]) ? th((ind.h4.ema20[k] / ind.h4.ema50[k] - 1) / (1.5 * ind.h4.atr[k] / ind.h4.c[k])) : 0;
  const score = borne(0.3 * s1 + 0.25 * s2 + 0.25 * dir * force + 0.2 * s4, -1, 1);
  const args = [
    arg(s1, Math.abs(s1) * 0.3, 'Moyenne de 21 h ' + (s1 >= 0 ? 'au-dessus de' : 'sous') + ' celle de 55 h'),
    ok(ind.ema200[i]) ? arg(s2, Math.abs(s2) * 0.25, 'Prix ' + pct(c / ind.ema200[i] - 1) + ' par rapport à sa moyenne de 200 h') : null,
    force > 0.05 ? arg(dir, force * 0.25, 'Tendance ' + (dir > 0 ? 'haussière' : 'baissière') + ' marquée (ADX ' + nb(ind.adx[i]) + ')') : arg(0, 0.02, 'Pas de tendance nette (ADX ' + nb(ind.adx[i]) + ')')
  ].filter(Boolean);
  return { score, conf: 0.35 + 0.65 * force, args };
}
// Livia : l'élan (RSI, MACD, rendement récent, et la force relative face aux autres paires)
function momentum(ind, i, ctx) {
  const a = atrPct(ind, i);
  if (!ok(a) || !ok(ind.rsi[i]) || !ok(ind.macd.histo[i])) return { score: 0, conf: 0, args: [] };
  const r = ind.rsi[i];
  let sr = th((r - 50) / 12);
  if (r > 75) sr -= (r - 75) / 10;          // trop tendu : l'élan s'essouffle
  const h = ind.macd.histo[i], h0 = ind.macd.histo[i - 1];
  const sm = th(h / (0.25 * ind.atr[i])) * (ok(h0) && Math.sign(h - h0) === Math.sign(h) ? 1 : 0.6);
  const r24 = ind.r24[i];
  const sroc = ok(r24) ? th(r24 / (a * 5)) : 0;
  const rang = ctx.rang && ctx.rang[ctx.paire] != null ? ctx.rang[ctx.paire] : 0.5;
  const sf = (rang - 0.5) * 2;
  const score = borne(0.25 * sr + 0.25 * sm + 0.2 * sroc + 0.3 * sf, -1, 1);
  const args = [
    arg(sr, Math.abs(sr) * 0.25, 'RSI ' + nb(r) + (r > 75 ? ' : surchauffe' : r < 30 ? ' : survendu' : r >= 55 ? ' : élan acheteur' : r <= 45 ? ' : élan vendeur' : ' : neutre')),
    arg(sm, Math.abs(sm) * 0.25, 'MACD ' + (h >= 0 ? 'positif' : 'négatif') + (ok(h0) ? (h > h0 ? ' et qui monte' : ' et qui baisse') : '')),
    ok(r24) ? arg(sroc, Math.abs(sroc) * 0.2, pct(r24) + ' sur 24 h') : null,
    arg(sf, Math.abs(sf) * 0.3, rang >= 0.999 ? 'La plus forte des paires sur 3 jours' : rang <= 0.001 ? 'La plus faible des paires sur 3 jours' : (rang >= 0.5 ? 'Plus forte' : 'Plus faible') + ' que ' + Math.round((rang >= 0.5 ? rang : 1 - rang) * 100) + ' % des autres paires sur 3 jours')
  ].filter(Boolean);
  return { score, conf: 0.65, args };
}
// Octave : le retour à la moyenne (dans un marché sans tendance, ce qui s'écarte trop revient)
function moyenne(ind, i) {
  if (!ok(ind.et20[i]) || !ok(ind.eff[i]) || !ok(ind.adx[i]) || ind.et20[i] <= 0) return { score: 0, conf: 0, args: [] };
  const z = (ind.c[i] - ind.sma20[i]) / ind.et20[i];
  const range = ind.eff[i] < 0.3 && ind.adx[i] < 22;
  let score = -th(z / 1.6) * (range ? 1 : 0.5);
  const r = ind.rsi[i];
  if (ok(r) && r < 30) score += 0.3; else if (ok(r) && r > 70) score -= 0.3;
  score = borne(score, -1, 1);
  const args = [arg(-z, Math.min(1, Math.abs(z) / 2.5) * (range ? 0.7 : 0.35), 'Prix à ' + nb(z, 1) + ' écart' + (Math.abs(z) >= 2 ? 's' : '') + '-type' + (Math.abs(z) >= 2 ? 's' : '') + ' de sa moyenne de 20 h' + (range ? ', marché sans tendance' : ', mais le marché a une tendance'))];
  if (ok(r) && (r < 30 || r > 70)) args.push(arg(r < 30 ? 1 : -1, 0.3, r < 30 ? 'Survendu (RSI ' + nb(r) + ') : un rebond est courant' : 'Suracheté (RSI ' + nb(r) + ') : un repli est courant'));
  return { score, conf: range ? 0.75 : 0.25, args };
}
// Zélie : la cassure (sortir du plus haut de 48 h avec du volume)
function cassure(ind, i) {
  const a = atrPct(ind, i);
  if (!ok(a) || !ok(ind.hautDc[i]) || !ok(ind.volMoy[i])) return { score: 0, conf: 0, args: [] };
  const c = ind.c[i], haut = ind.hautDc[i], bas = ind.basDc[i], vol = ind.vol[i] / Math.max(1e-9, ind.volMoy[i]);
  const args = [];
  let score = 0, conf = 0.3;
  if (c > haut) {
    const force = th((c / haut - 1) / a) * (vol > 1.5 ? 1 : 0.55);
    score = 0.45 + 0.5 * force; conf = vol > 1.5 ? 0.8 : 0.5;
    args.push(arg(1, conf, 'Sort par le haut de son couloir de 48 h' + (vol > 1.5 ? ', volume ×' + nb(vol, 1) : ', mais sans volume')));
  } else if (c < bas) {
    const force = th((bas / c - 1) / a) * (vol > 1.5 ? 1 : 0.55);
    score = -(0.45 + 0.5 * force); conf = vol > 1.5 ? 0.8 : 0.5;
    args.push(arg(-1, conf, 'Casse le bas de son couloir de 48 h' + (vol > 1.5 ? ', volume ×' + nb(vol, 1) : '')));
  } else {
    const p = (c - bas) / Math.max(1e-9, haut - bas);
    // une fausse sortie : la bougie d'avant était sortie, celle-ci est revenue dans le couloir
    const avant = ind.c[i - 1], hautAvant = ind.hautDc[i - 1];
    if (ok(hautAvant) && avant > hautAvant && c < haut) { score = -0.4; conf = 0.55; args.push(arg(-1, 0.55, 'Fausse sortie : revenue dans son couloir après l\'avoir cassé')); }
    else if (p > 0.85) { score = 0.2; conf = 0.35; args.push(arg(1, 0.2, 'Près du haut de son couloir de 48 h')); }
    else if (p < 0.15) { score = -0.2; conf = 0.35; args.push(arg(-1, 0.2, 'Près du bas de son couloir de 48 h')); }
  }
  return { score: borne(score, -1, 1), conf, args };
}
// Soren : le flux (qui achète vraiment : les acheteurs pressés, le volume qui suit le prix)
function flux(ind, i) {
  if (!ok(ind.acheteurs6[i]) || !ok(ind.acheteurs72[i])) return { score: 0, conf: 0, args: [] };
  const d = ind.acheteurs6[i] - ind.acheteurs72[i];
  const st = th(d * 18);
  const o = ind.obv, j = i - 24;
  let so = 0;
  if (j > 0 && ok(ind.volMoy[i]) && ind.volMoy[i] > 0) {
    const dObv = (o[i] - o[j]) / (ind.volMoy[i] / Math.max(1e-9, ind.c[i]) * 24);
    so = th(dObv * 1.5);
  }
  const score = borne(0.6 * st + 0.4 * so, -1, 1);
  const args = [arg(st, Math.abs(st) * 0.6, Math.round(ind.acheteurs6[i] * 100) + ' % du volume pris par des acheteurs pressés sur 6 h (' + (d >= 0 ? '+' : '') + nb(d * 100, 1) + ' points)')];
  if (Math.abs(so) > 0.1) args.push(arg(so, Math.abs(so) * 0.4, 'Le volume ' + (so > 0 ? 'accompagne la hausse' : 'accompagne la baisse') + ' sur 24 h'));
  return { score, conf: 0.5, args };
}

const BUREAUX = { regime, tendance, momentum, moyenne, cassure, flux };
const ORDRE = ['regime', 'tendance', 'momentum', 'moyenne', 'cassure', 'flux'];

module.exports = { BUREAUX, ORDRE, regimeMarche, atrPct, pct, nb };
