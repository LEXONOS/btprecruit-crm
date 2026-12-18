// La Mémoire de la Bourse (Héloïse). Deux choses, mesurées et jamais devinées :
// 1. Qui voit juste. Chaque heure, l'avis de chaque bureau sur chaque paire est noté avec le prix. Quatre heures plus
//    tard, on regarde ce que le prix a vraiment fait : un bureau dont les avis vont dans le sens du marché (corrélation
//    positive, mesurée sur des centaines d'avis, avec un oubli lent) pèse plus lourd ; un bureau qui se trompe pèse moins,
//    jusqu'à un plancher (on ne le retourne jamais : ce serait apprendre le bruit). Peu de mesures : on reste prudent,
//    les poids restent près de 1.
// 2. Ce que valent nos entrées. Chaque position fermée est rangée selon la conviction qu'elle avait à l'entrée : la part
//    de gagnantes par niveau de conviction, le gain moyen et la perte moyenne (en R, le risque pris). La Gérante s'en
//    sert pour estimer ce qu'une entrée rapporte, frais compris, et la Mémoire relève le seuil d'entrée quand les dernières
//    positions perdent, puis le redescend doucement quand elles gagnent.
'use strict';
const B = require('./bureaux');

// Chaque bureau est jugé à son horizon : le régime et la tendance parlent des jours qui viennent, la cassure et l'élan
// des heures qui viennent, le retour à la moyenne et le flux de l'instant
const REGLAGES = {
  horizons: { regime: 24, tendance: 24, momentum: 12, cassure: 12, moyenne: 4, flux: 4 },
  oubli: 0.995,               // par heure jugée : la mémoire porte sur une dizaine de jours
  prudence: 300,              // en dessous de ~300 avis jugés, les poids restent près de 1
  gain: 8,                    // une corrélation de 0,1 (forte pour un marché) donne un poids proche de 1,8
  actif: true
};
const HORIZON_MAX = 24;
const BINS = [0.25, 0.35, 0.45, 0.55];

function neuve() {
  const ic = {};
  B.ORDRE.forEach((k) => { ic[k] = { n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 }; });
  return { ic, poids: Object.fromEntries(B.ORDRE.map((k) => [k, 1])), instantanes: [], calibration: BINS.map((b) => ({ de: b, n: 0, gagnes: 0 })), recents: [], seuil_plus: 0, jugees: 0 };
}

function correlation(m) {
  if (!m || m.n < 2) return 0;
  const mx = m.sx / m.n, my = m.sy / m.n;
  const vx = m.sxx / m.n - mx * mx, vy = m.syy / m.n - my * my;
  if (vx <= 1e-12 || vy <= 1e-12) return 0;
  return Math.max(-1, Math.min(1, (m.sxy / m.n - mx * my) / Math.sqrt(vx * vy)));
}
// le poids d'un bureau : 1 au départ, plus lourd s'il voit juste, plus léger s'il se trompe (entre 0,2 et 2,5)
function poidsDe(m) {
  if (!REGLAGES.actif) return 1;
  const c = correlation(m), n = m ? m.n : 0;
  const prudent = c * n / (n + REGLAGES.prudence);
  return Math.round(Math.max(0.2, Math.min(2.5, 1 + REGLAGES.gain * prudent)) * 1000) / 1000;
}

// Noter l'heure : le prix et l'avis de chaque bureau (instantané), puis juger chaque avis arrivé à son horizon
// t : l'heure de la décision (ms) ; analyse : { paires: { p: { bureaux } } } ; prix : { p: clôture } ; atr : { p: ATR en part du prix }
function noter(mem, t, analyse, prix, atr) {
  const m = mem || neuve();
  const scores = {};
  Object.keys(analyse.paires).forEach((p) => { scores[p] = {}; B.ORDRE.forEach((k) => { scores[p][k] = analyse.paires[p].bureaux[k].score; }); });
  m.instantanes = (m.instantanes || []).filter((x) => x.t !== t);
  m.instantanes.push({ t, prix: Object.assign({}, prix), atr: Object.assign({}, atr), scores, juges: {} });
  B.ORDRE.forEach((k) => {
    const hz = REGLAGES.horizons[k] || 4;
    const s = m.ic[k] || (m.ic[k] = { n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 });
    m.instantanes.forEach((x) => {
      x.juges = x.juges || {};
      if (x.juges[k] || t - x.t < hz * 3600000) return;
      x.juges[k] = 1;
      ['n', 'sx', 'sy', 'sxx', 'syy', 'sxy'].forEach((f) => { s[f] *= REGLAGES.oubli; });
      Object.keys(x.scores).forEach((p) => {
        const avant = x.prix[p], apres = prix[p], a = x.atr[p];
        const sc = x.scores[p][k];
        if (!(avant > 0) || !(apres > 0) || !(a > 0) || !Number.isFinite(sc)) return;
        // le mouvement en « ATR de l'horizon » : un même nombre veut dire la même chose sur BTC et sur SOL
        const z = Math.max(-4, Math.min(4, (apres / avant - 1) / (a * Math.sqrt(hz))));
        s.n += 1; s.sx += sc; s.sy += z; s.sxx += sc * sc; s.syy += z * z; s.sxy += sc * z;
      });
      if (k === 'regime') m.jugees = (m.jugees || 0) + 1;
    });
  });
  m.instantanes = m.instantanes.filter((x) => t - x.t < HORIZON_MAX * 3600000);
  B.ORDRE.forEach((k) => { m.poids[k] = poidsDe(m.ic[k]); });
  return m;
}
function fiabilite(mem) {
  const out = {};
  B.ORDRE.forEach((k) => { const s = (mem.ic || {})[k]; out[k] = { correlation: Math.round(correlation(s) * 1000) / 1000, avis: Math.round((s && s.n) || 0), poids: (mem.poids || {})[k] || 1 }; });
  return out;
}

/* ── ce que valent nos entrées ── */
function binDe(c) { let k = 0; BINS.forEach((b, i) => { if (c >= b) k = i; }); return k; }
// la chance de gagner, pour une conviction : l'a priori (raisonnable, pas optimiste) mélangé à ce qu'on a vraiment vu
function chance(mem, c) {
  const a = 0.42 + 0.2 * Math.max(0, Math.min(1, c));
  const b = ((mem && mem.calibration) || [])[binDe(c)] || { n: 0, gagnes: 0 };
  const POIDS_A_PRIORI = 12;
  return (b.gagnes + a * POIDS_A_PRIORI) / (b.n + POIDS_A_PRIORI);
}
// le gain moyen et la perte moyenne en R, observés (mélangés à l'a priori : un gagnant fait 1,6 R, un perdant 1 R)
function esperances(mem) {
  const r = (mem && mem.recents) || [];
  const g = r.filter((x) => x > 0), p = r.filter((x) => x <= 0);
  const k = 8;
  return {
    gain: (g.reduce((s, x) => s + x, 0) + 1.6 * k) / (g.length + k),
    perte: (p.reduce((s, x) => s - x, 0) + 1.0 * k) / (p.length + k)
  };
}
// une position fermée : sa conviction d'entrée, son résultat en R
function apprendre(mem, conviction, r) {
  const m = mem || neuve();
  const b = m.calibration[binDe(conviction)];
  if (b) { b.n += 1; if (r > 0) b.gagnes += 1; }
  m.recents = (m.recents || []).concat([Math.round(r * 1000) / 1000]).slice(-30);
  // le seuil : relevé quand les 12 dernières perdent en moyenne, redescendu doucement quand elles gagnent
  const der = m.recents.slice(-12);
  if (der.length >= 6) {
    const moy = der.reduce((s, x) => s + x, 0) / der.length;
    if (moy < -0.2) m.seuil_plus = Math.min(0.15, (m.seuil_plus || 0) + 0.03);
    else if (moy > 0.2) m.seuil_plus = Math.max(0, (m.seuil_plus || 0) - 0.02);
  }
  return m;
}

module.exports = { neuve, noter, fiabilite, correlation, poidsDe, chance, esperances, apprendre, REGLAGES, HORIZON_MAX, BINS };
