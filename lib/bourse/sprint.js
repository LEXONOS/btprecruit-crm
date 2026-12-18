// Le sprint de Zélie : la voie rapide de la Bourse. À chaque passage (toutes les 5 minutes, chaque minute, ou toutes les
// 20 secondes en rafale), elle reconstruit des bougies de 5 minutes à partir des minutes de Binance et guette une
// poussée : le prix sort de son plus haut de 2 heures, le volume explose (au moins 3 fois la normale), le corps de la
// bougie est franc et des acheteurs pressés la portent (principes C3, E5, E6, F2).
//
// Elle ne garde jamais longtemps : stop à 1,5 ATR de 5 minutes (entre 0,8 % et 3 %), sécurisé au prix d'entrée frais
// compris dès +1 R, stop suiveur à 1,5 ATR dès +1,5 R, objectif à 3 R, et sortie au bout de 2 heures si le gain n'est
// pas venu. Elle refuse un trade dont les frais dépassent 35 % du risque (principe K2 : sur quelques minutes, les frais
// mangent tout) et ne prend pas de poussée à 20 minutes d'un chiffre américain (A4), contre une mauvaise nouvelle grave
// (A2) ou contre un avis horaire franchement vendeur (C6), sauf en profil Audacieux.
'use strict';

const M5 = 300000;
const REGLES = {
  haut_n: 24,            // le plus haut des 24 dernières bougies de 5 minutes (2 heures)
  med_n: 48,             // le volume normal : la médiane des 48 dernières (4 heures)
  vol_x: 3,              // la poussée : au moins 3 fois le volume normal
  corps_atr: 0.5,        // un corps d'au moins une demi-ATR
  acheteurs: 0.55,       // au moins 55 % du volume pris par des acheteurs pressés
  haut_bougie: 0.65,     // la clôture dans le tiers haut de la bougie
  stop_atr: 1.5, stop_min: 0.008, stop_max: 0.03,
  cout_max_r: 0.35,      // les frais d'un aller-retour : au plus 35 % du risque pris
  ecart_max: 0.0015,     // pas d'achat si l'écart acheteur-vendeur dépasse 0,15 %
  conviction_min: -0.15  // l'avis horaire des bureaux ne doit pas être franchement vendeur
};
// la gestion d'une position de sprint (le moteur s'en sert pour les niveaux et la sortie au temps)
const GESTION = { objectif_r: 3, securise_r: 1.0, suiveuse_r: 1.5, suivi_atr: 1.5, temps_max_h: 2, temps_gain_r: 0.3 };

// Les minutes de Binance regroupées en bougies de 5 minutes alignées ; la dernière peut être en cours (partielle)
function cinq(minutes, t) {
  const out = [];
  let cur = null;
  (minutes || []).forEach((m) => {
    const d = Math.floor(m.t / M5) * M5;
    if (!cur || cur.t !== d) { cur = { t: d, o: m.o, h: m.h, l: m.l, c: m.c, v: m.v, tb: m.tb || 0, n: 1, duree: M5 }; out.push(cur); }
    else { cur.h = Math.max(cur.h, m.h); cur.l = Math.min(cur.l, m.l); cur.c = m.c; cur.v += m.v; cur.tb += (m.tb || 0); cur.n++; }
  });
  out.forEach((b) => { b.complete = t == null ? b.n >= 5 : b.t + M5 <= t; });
  return out;
}

function mediane(xs) { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return NaN; const k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
// l'ATR (moyenne de Wilder) sur les bougies jusqu'à l'indice i inclus
function atr(b, i, n) {
  n = n || 14;
  if (i < n) return NaN;
  let a = 0;
  for (let k = 1; k <= n; k++) { const x = b[k], p = b[k - 1]; a += Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); }
  a /= n;
  for (let k = n + 1; k <= i; k++) { const x = b[k], p = b[k - 1]; a = (a * (n - 1) + Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c))) / n; }
  return a;
}

// toute la série des ATR en une passe (le banc d'essai : des milliers de bougies)
function atrSerie(b, n) {
  n = n || 14;
  const out = new Array(b.length).fill(NaN);
  let a = 0;
  for (let k = 1; k < b.length; k++) {
    const x = b[k], p = b[k - 1];
    const tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c));
    if (k <= n) { a += tr; if (k === n) { a /= n; out[k] = a; } } else { a = (a * (n - 1) + tr) / n; out[k] = a; }
  }
  return out;
}

// La poussée sur la bougie i (terminée, ou en cours si partielle : il faut alors déjà le volume entier d'une poussée)
// o : { partielle, atr (l'ATR de la bougie i-1 déjà calculée) } ; rend { ok, score, atr, distance, raisons, manque }
function detecter(b, i, o) {
  o = o || {};
  const G = REGLES;
  const x = b[i];
  if (!x || i < Math.max(G.haut_n, G.med_n) + 1) return { ok: false, manque: ['pas assez de bougies de 5 minutes'] };
  const a = o.atr > 0 ? o.atr : atr(b, i - 1, 14);
  if (!(a > 0)) return { ok: false, manque: ['ATR indisponible'] };
  let haut = -Infinity;
  for (let k = i - G.haut_n; k < i; k++) haut = Math.max(haut, b[k].h);
  const med = mediane(b.slice(i - G.med_n, i).map((y) => y.v));
  const volx = med > 0 ? x.v / med : 0;
  const corps = (x.c - x.o) / a;
  const acheteurs = x.v > 0 ? x.tb / x.v : 0;
  const place = x.h > x.l ? (x.c - x.l) / (x.h - x.l) : 0;
  const manque = [], raisons = [];
  if (!(x.c > haut)) manque.push('pas sortie de son plus haut de 2 h'); else raisons.push('sort de son plus haut de 2 h (' + pc(x.c / haut - 1) + ')');
  if (!(volx >= G.vol_x)) manque.push('volume ×' + nb(volx, 1) + ' (il faut ×' + G.vol_x + ')'); else raisons.push('volume ×' + nb(volx, 1) + ' la normale');
  if (!(corps >= G.corps_atr)) manque.push('corps de ' + nb(corps, 2) + ' ATR'); else raisons.push('bougie de ' + nb(corps, 1) + ' ATR');
  if (!(acheteurs >= G.acheteurs)) manque.push(Math.round(acheteurs * 100) + ' % d\'acheteurs pressés'); else raisons.push(Math.round(acheteurs * 100) + ' % d\'acheteurs pressés');
  if (!(place >= G.haut_bougie)) manque.push('clôture loin du haut de la bougie');
  const distance = Math.max(G.stop_min, Math.min(G.stop_max, G.stop_atr * a / x.c));
  const score = Math.tanh((volx - G.vol_x) / 4) * 0.4 + Math.tanh(corps - G.corps_atr) * 0.3 + (acheteurs - 0.5) * 2 * 0.3;
  return { ok: !manque.length, score: Math.round(score * 1000) / 1000, atr: a, distance, volx: Math.round(volx * 10) / 10, acheteurs: Math.round(acheteurs * 1000) / 1000, raisons, manque, partielle: !!o.partielle };
}

// Les candidats d'un passage : pour chaque paire, la dernière bougie terminée (et la bougie en cours en rafale)
// series : { paire: [minutes] } ; o : { rafale, t }
function candidats(series, o) {
  o = o || {};
  const t = o.t || Date.now();
  const out = [];
  Object.keys(series).forEach((p) => {
    const b = cinq(series[p], t);
    if (b.length < 60) return;
    let i = b.length - 1;
    let partielle = false;
    if (!b[i].complete) {
      // en rafale, la bougie en cours compte si elle a déjà une minute et le volume d'une poussée entière
      if (o.rafale && t - b[i].t >= 60000) partielle = true; else i--;
    }
    const d = detecter(b, i, { partielle });
    if (!d.ok && partielle) { const d2 = detecter(b, i - 1); if (d2.ok) { out.push(Object.assign({ paire: p, bougie: b[i - 1].t, prix: b[i - 1].c }, d2)); return; } }
    out.push(Object.assign({ paire: p, bougie: b[i].t, prix: b[i].c }, d));
  });
  return out.sort((x, y) => (y.ok - x.ok) || (y.score - x.score));
}

function pc(x) { return (x >= 0 ? '+' : '') + (x * 100).toFixed(2).replace('.', ',') + ' %'; }
function nb(x, d) { return Number(x).toFixed(d == null ? 0 : d).replace('.', ','); }

module.exports = { REGLES, GESTION, M5, cinq, atr, atrSerie, detecter, candidats, mediane };
