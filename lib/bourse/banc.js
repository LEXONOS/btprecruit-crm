// Le banc d'essai de la Bourse : le même moteur, rejoué heure par heure sur l'historique de Binance. Rien n'est vu en
// avance : la décision est prise à la clôture d'une bougie et exécutée à l'ouverture de la suivante, avec les frais
// (0,10 % par ordre) et un glissement ; un stop touché pendant une bougie sort au stop (ou à l'ouverture si le prix a
// sauté par-dessus) ; quand une bougie touche le stop et l'objectif, on compte le stop. La Mémoire apprend en route,
// comme en vrai. Les premiers jours servent de rodage (elle apprend, la machine n'achète pas encore).
'use strict';
const I = require('./indicateurs');
const C = require('./cerveau');
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
const SP = require('./sprint');

const H = 3600000;
const r4 = (x) => Math.round(x * 10000) / 10000;

// series : { BTCEUR: [bougies d'une heure, triées], ... } ; regles : { BTCEUR: { pas_qte, qte_min, pas_prix, notional_min } }
function lancer(series, o) {
  o = o || {};
  const paires = Object.keys(series).filter((p) => series[p] && series[p].length > 300);
  const meneur = series[o.meneur || 'BTCEUR'] ? (o.meneur || 'BTCEUR') : paires[0];
  const inds = {}, pos = {};
  paires.forEach((p) => { inds[p] = I.preparer(series[p]); pos[p] = new Map(series[p].map((b, i) => [b.t, i])); });
  const temps = series[meneur].map((b) => b.t);
  const ECHAUFFEMENT = 260;                                  // assez d'historique pour la moyenne de 200 h et le 4 h
  const rodage = Math.max(0, o.rodage_h == null ? 24 * 10 : o.rodage_h);
  const debut = Math.min(temps.length - 2, ECHAUFFEMENT + rodage);
  const etat = MO.nouvelEtat({ capital: o.capital || 10, profil: o.profil || 'equilibre', paires, meneur, t: temps[debut] + H });
  etat.memoire = M.neuve();
  const trades = [], courbe = [];
  let expose = 0, heures = 0;
  const regles = o.regles || {};
  // l'ATR qui règle les stops : celui des bougies de 4 h (des stops plus larges, moins de bruit) ou d'une heure
  const atrDe = (p, i) => { const ind = inds[p]; if (o.atr === '1h') return ind.atr[i]; const k = ind.h4.fin[i]; return k >= 14 && ind.h4.atr[k] > 0 ? ind.h4.atr[k] : ind.atr[i] * 2; };
  const reglesDe = (p) => regles[p] || { pas_qte: 0.00001, qte_min: 0, pas_prix: 0.00001, notional_min: 5 };
  for (let h = ECHAUFFEMENT; h < temps.length - 1; h++) {
    const t = temps[h], fin = t + H;
    const trading = h >= debut;
    // 3. gérer : la bougie h passe sur chaque position ouverte
    etat.positions.slice().forEach((p) => {
      const i = pos[p.paire].get(t);
      if (i == null) return;
      const b = series[p.paire][i];
      const s = MO.gerer(etat, p, [Object.assign({}, b, { duree: H })], atrDe(p.paire, i), fin, true);
      if (s) {
        const produit = p.quantite * s.prix * (1 - R.FRAIS);
        trades.push(MO.fermer(etat, p, { prix: s.prix, quantite: p.quantite, produit, frais: p.quantite * s.prix * R.FRAIS }, s.raison, fin));
      }
    });
    // le capital à la clôture
    const prix = {};
    paires.forEach((p) => { const i = pos[p].get(t); if (i != null) prix[p] = { bid: series[p][i].c }; });
    MO.valoriser(etat, prix, fin);
    if (trading) {
      heures++; if (etat.positions.length) expose++;
      const dj = R.disjoncteurs(etat, fin);
      if (dj === 'arret') {
        MO.noter(etat, fin, 'protection', 'Disjoncteur : ' + etat.protections.arret.raison + '. Tout est vendu, la machine s\'arrête.');
        etat.positions.slice().forEach((p) => { const px = prix[p.paire].bid * (1 - R.glissement(p.paire)); trades.push(MO.fermer(etat, p, { prix: px, quantite: p.quantite, produit: p.quantite * px * (1 - R.FRAIS), frais: p.quantite * px * R.FRAIS }, 'disjoncteur', fin)); });
        etat.actif = false;
      } else if (dj === 'pause') MO.noter(etat, fin, 'protection', 'Pause de 24 heures : ' + etat.protections.raison + '.');
    }
    // 1. l'analyse de l'heure, et la Mémoire qui note (puis juge les avis de 4 heures)
    const univers = {};
    paires.forEach((p) => { if (pos[p].get(t) != null) univers[p] = inds[p]; });
    if (!univers[meneur]) continue;
    const iDe = (ind) => { const p = paires.find((x) => inds[x] === ind); return pos[p].get(t); };
    const analyse = C.analyser(univers, iDe, etat.memoire.poids, meneur);
    const closes = {}, atrs = {};
    Object.keys(univers).forEach((p) => { const i = pos[p].get(t); closes[p] = inds[p].c[i]; atrs[p] = inds[p].atr[i] / inds[p].c[i]; });
    M.noter(etat.memoire, fin, analyse, closes, atrs);
    if (!trading) { etat.analyse = Object.assign({ t: new Date(fin).toISOString() }, analyse); courbe.push([fin, etat.capital_actuel]); continue; }
    // 2. décider, puis exécuter à l'ouverture de la bougie suivante
    const marche = {};
    Object.keys(univers).forEach((p) => { const i = pos[p].get(t); const c = inds[p].c[i], e = R.glissement(p); marche[p] = { ask: c * (1 + e / 2), bid: c * (1 - e / 2), atr: atrDe(p, i), regles: reglesDe(p) }; });
    const ordres = MO.decider(etat, analyse, marche, fin);
    ordres.forEach((od) => {
      const i = pos[od.paire].get(t);
      const suiv = i != null ? series[od.paire][i + 1] : null;
      if (!suiv) return;
      if (od.type === 'vente') {
        const p = etat.positions.find((x) => x.id === od.position);
        if (!p) return;
        const px = suiv.o * (1 - R.glissement(od.paire));
        trades.push(MO.fermer(etat, p, { prix: px, quantite: p.quantite, produit: p.quantite * px * (1 - R.FRAIS), frais: p.quantite * px * R.FRAIS }, od.raison, suiv.t, od.texte));
      } else {
        const px = suiv.o * (1 + R.glissement(od.paire));
        const rg = reglesDe(od.paire);
        let q = R.arrondiBas(od.montant / px, rg.pas_qte);
        let cout = q * px * (1 + R.FRAIS);
        if (cout > etat.caisse) { q = R.arrondiBas(etat.caisse / (px * (1 + R.FRAIS)), rg.pas_qte); cout = q * px * (1 + R.FRAIS); }
        if (q <= 0 || q * px < (rg.notional_min || 0)) return;
        MO.ouvrir(etat, Object.assign({}, od, { regles: rg }), { prix: px, quantite: q, cout, frais: q * px * R.FRAIS }, suiv.t, atrDe(od.paire, i));
      }
    });
    courbe.push([fin, etat.capital_actuel]);
  }
  // ce qui est encore ouvert à la fin est compté à la dernière clôture (pas vendu)
  return { etat, trades, courbe, mesures: mesurer(etat, trades, courbe, series, meneur, debut, expose, heures, o.capital || 10) };
}

function mesurer(etat, trades, courbe, series, meneur, debut, expose, heures, capital, duree) {
  const D = duree || H;
  const vals = courbe.filter((x) => x[0] >= series[meneur][debut].t).map((x) => x[1]);
  let pic = -Infinity, pire = 0;
  vals.forEach((v) => { pic = Math.max(pic, v); pire = Math.max(pire, 1 - v / pic); });
  const gains = trades.filter((x) => x.pnl > 0), pertes = trades.filter((x) => x.pnl <= 0);
  const g = gains.reduce((s, x) => s + x.pnl, 0), p = -pertes.reduce((s, x) => s + x.pnl, 0);
  const bh = (pair) => { const s = series[pair]; if (!s) return null; const a = s[debut] ? s[debut].c : null, b = s[s.length - 1].c; return a ? r4(b / a - 1) : null; };
  const paires = Object.keys(series);
  const tous = paires.map(bh).filter((x) => x != null);
  const raisons = {};
  trades.forEach((x) => { raisons[x.raison] = (raisons[x.raison] || 0) + 1; });
  return {
    du: new Date(series[meneur][debut].t).toISOString(), au: new Date(series[meneur][series[meneur].length - 1].t + D).toISOString(), jours: Math.round(heures / 24),
    capital_depart: capital, capital_fin: Math.round(etat.capital_actuel * 100) / 100, rendement: r4(etat.capital_actuel / capital - 1), baisse_max: r4(pire),
    positions: trades.length, reussite: trades.length ? r4(gains.length / trades.length) : null, facteur_profit: p > 0 ? Math.round(g / p * 100) / 100 : null,
    esperance_r: trades.length ? Math.round(trades.reduce((s, x) => s + x.r, 0) / trades.length * 1000) / 1000 : null,
    gain_moyen: gains.length ? Math.round(g / gains.length * 1000) / 1000 : null, perte_moyenne: pertes.length ? Math.round(p / pertes.length * 1000) / 1000 : null,
    frais: Math.round(trades.reduce((s, x) => s + x.frais, 0) * 1000) / 1000, duree_moy_h: trades.length ? Math.round(trades.reduce((s, x) => s + x.duree_h, 0) / trades.length * 10) / 10 : null,
    exposition: heures ? r4(expose / heures) : 0, raisons, bitcoin: bh(meneur), panier: tous.length ? r4(tous.reduce((s, x) => s + x, 0) / tous.length) : null,
    poids: Object.assign({}, etat.memoire.poids), fiabilite: M.fiabilite(etat.memoire), seuil_plus: etat.memoire.seuil_plus || 0, arret: etat.protections.arret || null
  };
}

// La courbe allégée pour la page (au plus n points), avec Bitcoin sur la même échelle (100 = le départ)
function alleger(res, series, meneur, n, duree) {
  const c = res.courbe;
  const pas = Math.max(1, Math.ceil(c.length / (n || 360)));
  const s = series[meneur] || [];
  const parT = new Map(s.map((b) => [b.t + (duree || H), b.c]));
  const base = c.length ? c[0][1] : 1, b0 = c.length ? parT.get(c[0][0]) : null;
  const out = [];
  for (let k = 0; k < c.length; k += pas) { const x = c[k]; const btc = parT.get(x[0]); out.push([x[0], Math.round(x[1] / base * 10000) / 100, b0 && btc ? Math.round(btc / b0 * 10000) / 100 : null]); }
  if (c.length && out[out.length - 1][0] !== c[c.length - 1][0]) { const x = c[c.length - 1]; const btc = parT.get(x[0]); out.push([x[0], Math.round(x[1] / base * 10000) / 100, b0 && btc ? Math.round(btc / b0 * 10000) / 100 : null]); }
  return out;
}

// Le banc du sprint : la voie rapide seule, rejouée bougie de 5 minutes par bougie de 5 minutes (sans l'avis horaire des
// bureaux ni la veille, que l'historique n'a pas). Le régime est lu sur Bitcoin : sa moyenne de 24 heures et sa pente.
// Décision à la clôture de la bougie, achat à l'ouverture de la suivante, frais et glissement comptés.
function lancerSprint(series, o) {
  o = o || {};
  const M5 = SP.M5;
  const paires = Object.keys(series).filter((p) => series[p] && series[p].length > 400);
  const meneur = series[o.meneur || 'BTCEUR'] && series[o.meneur || 'BTCEUR'].length > 400 ? (o.meneur || 'BTCEUR') : paires[0];
  if (!meneur) throw new Error('pas assez de bougies de 5 minutes');
  const idx = {}, atrs = {};
  paires.forEach((p) => { idx[p] = new Map(series[p].map((b, i) => [b.t, i])); atrs[p] = SP.atrSerie(series[p], 14); });
  const temps = series[meneur].map((b) => b.t);
  const W = 300;
  const etat = MO.nouvelEtat({ capital: o.capital || 10, profil: o.profil || 'audacieux', paires, meneur, t: temps[W] + M5 });
  etat.sprint = true;
  const regles = o.regles || {};
  const reglesDe = (p) => regles[p] || { pas_qte: 0.00001, qte_min: 0, pas_prix: 0.00001, notional_min: 5 };
  const sm = series[meneur], k = 2 / 289, ema = [];
  sm.forEach((b, i) => { ema[i] = i ? ema[i - 1] + k * (b.c - ema[i - 1]) : b.c; });
  const regimeA = (i) => { if (i == null || i < 300) return 'neutre'; const c = sm[i].c, e = ema[i], pente = ema[i] / ema[i - 48] - 1; return c > e && pente > 0 ? 'haussier' : c < e * 0.99 && pente < 0 ? 'baissier' : 'neutre'; };
  const trades = [], courbe = [];
  let expose = 0, pas = 0;
  const vendre = (pos, px, raison, t, texte) => trades.push(MO.fermer(etat, pos, { prix: px, quantite: pos.quantite, produit: pos.quantite * px * (1 - R.FRAIS), frais: pos.quantite * px * R.FRAIS }, raison, t, texte));
  for (let h = W; h < temps.length - 1; h++) {
    const t = temps[h], fin = t + M5;
    etat.positions.slice().forEach((pos) => {
      const i = idx[pos.paire].get(t);
      if (i == null) return;
      const s = MO.gerer(etat, pos, [Object.assign({}, series[pos.paire][i], { duree: M5 })], pos.atr, fin, true);
      if (s) vendre(pos, s.prix, s.raison, fin);
    });
    const prix = {};
    paires.forEach((p) => { const i = idx[p].get(t); if (i != null) { const c = series[p][i].c, g = R.glissement(p); prix[p] = { bid: c * (1 - g / 2), ask: c * (1 + g / 2) }; } });
    MO.sortiesSprint(etat, prix, fin).forEach((od) => { const pos = etat.positions.find((x) => x.id === od.position); if (pos) vendre(pos, (prix[pos.paire] || {}).bid || pos.dernier, 'temps', fin, od.texte); });
    MO.valoriser(etat, prix, fin);
    pas++; if (etat.positions.length) expose++;
    const dj = R.disjoncteurs(etat, fin);
    if (dj === 'arret') { etat.positions.slice().forEach((pos) => vendre(pos, (prix[pos.paire] || {}).bid || pos.dernier, 'disjoncteur', fin)); etat.actif = false; }
    if (etat.actif) {
      const cands = paires.map((p) => { const i = idx[p].get(t); if (i == null || i < W) return null; return Object.assign({ paire: p, prix: series[p][i].c }, SP.detecter(series[p], i, { atr: atrs[p][i - 1] })); }).filter(Boolean).sort((x, y) => (y.ok - x.ok) || (y.score - x.score));
      const marche = {};
      Object.keys(prix).forEach((p) => { marche[p] = Object.assign({ regles: reglesDe(p) }, prix[p]); });
      const ds = MO.deciderSprint(etat, cands, marche, fin, { regime: regimeA(idx[meneur].get(t)) });
      ds.ordres.forEach((od) => {
        const i = idx[od.paire].get(t);
        const suiv = i != null ? series[od.paire][i + 1] : null;
        if (!suiv) return;
        const px = suiv.o * (1 + R.glissement(od.paire));
        const rg = reglesDe(od.paire);
        let q = R.arrondiBas(od.montant / px, rg.pas_qte);
        let cout = q * px * (1 + R.FRAIS);
        if (cout > etat.caisse) { q = R.arrondiBas(etat.caisse / (px * (1 + R.FRAIS)), rg.pas_qte); cout = q * px * (1 + R.FRAIS); }
        if (q <= 0 || q * px < (rg.notional_min || 0)) return;
        MO.ouvrir(etat, Object.assign({}, od, { regles: rg }), { prix: px, quantite: q, cout, frais: q * px * R.FRAIS }, suiv.t, ds.choix.atr);
      });
    }
    courbe.push([fin, etat.capital_actuel]);
  }
  return { etat, trades, courbe, mesures: mesurer(etat, trades, courbe, series, meneur, W, expose, pas * 5 / 60, o.capital || 10, M5) };
}

module.exports = { lancer, lancerSprint, mesurer, alleger };
