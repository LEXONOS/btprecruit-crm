// Le cerveau de la Bourse : les six bureaux donnent leur avis sur chaque paire, la Mémoire dit combien chacun pèse, et
// la Gérante en tire une conviction (de -1 à +1). Achille (le Taureau) et Noor (l'Ourse) rassemblent les meilleurs
// arguments pour et contre : c'est le débat que la page montre. Tout est calculé, rien n'est demandé à une IA.
'use strict';
const B = require('./bureaux');

// L'avis des bureaux sur une paire, à l'indice i (la dernière bougie terminée), et la conviction pesée
function avis(ind, i, ctx, poids) {
  const bureaux = {};
  let haut = 0, bas = 0;
  const pour = [], contre = [];
  B.ORDRE.forEach((k) => {
    const r = B.BUREAUX[k](ind, i, ctx);
    const w = Math.max(0, (poids && poids[k] != null ? poids[k] : 1));
    bureaux[k] = { score: arrondi(r.score), conf: arrondi(r.conf), poids: arrondi(w) };
    haut += w * r.conf * r.score; bas += w * r.conf;
    (r.args || []).forEach((a) => {
      const force = a.poids * w * r.conf;
      if (force < 0.02 || !a.texte) return;
      (a.s > 0 ? pour : contre).push({ bureau: k, texte: a.texte, force: arrondi(force) });
    });
  });
  const conviction = bas > 0 ? haut / bas : 0;
  pour.sort((a, b) => b.force - a.force); contre.sort((a, b) => b.force - a.force);
  return { conviction: arrondi(conviction), bureaux, debat: { pour: pour.slice(0, 4), contre: contre.slice(0, 4) } };
}

// La force relative : le rang de chaque paire sur son rendement de 3 jours (0 : la plus faible, 1 : la plus forte)
function rangs(univers, iDe) {
  const l = Object.keys(univers).map((p) => ({ p, r: univers[p].r72[iDe(univers[p])] })).filter((x) => Number.isFinite(x.r));
  l.sort((a, b) => a.r - b.r);
  const out = {};
  l.forEach((x, k) => { out[x.p] = l.length > 1 ? k / (l.length - 1) : 0.5; });
  return out;
}

// Toute l'analyse d'une heure : le régime du marché, puis l'avis sur chaque paire
// univers : { BTCEUR: ind, ... } ; iDe(ind) : l'indice de la bougie à lire ; meneur : la paire qui mène (Bitcoin)
function analyser(univers, iDe, poids, meneur) {
  const paires = Object.keys(univers);
  const lead = univers[meneur] || univers[paires[0]];
  const regime = B.regimeMarche(lead, paires.map((p) => univers[p]), iDe);
  const rang = rangs(univers, iDe);
  const out = {};
  paires.forEach((p) => { out[p] = avis(univers[p], iDe(univers[p]), { regime, rang, paire: p }, poids); });
  return { regime, paires: out };
}

function arrondi(x) { return Math.round((Number(x) || 0) * 1000) / 1000; }

module.exports = { avis, analyser, rangs };
