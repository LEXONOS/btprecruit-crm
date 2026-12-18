// Le moteur de la Bourse : une seule logique pour le banc d'essai (l'historique, heure par heure), la simulation (le vrai
// marché, de l'argent fictif) et le réel (le vrai marché, le vrai argent). Il ne parle ni à Binance ni à la base : il
// reçoit l'état et ce que le marché montre, et rend l'état suivant et les ordres à passer. Le passage (passage.js) les
// exécute, puis lui rend les exécutions.
//
// Le chemin d'une position, en quatre temps (comme les étapes de Superalgos) :
// 1. Déclencher : à chaque bougie d'une heure terminée, les bureaux donnent leur avis, la Gérante pèse (conviction),
//    Garance vérifie tout ce qui interdit d'entrer (régime, pauses, perte du jour, écart de prix, gain espéré net de frais).
// 2. Ouvrir : une part du capital du moment (intérêts composés : rien n'est jamais retiré), un stop à 2,2 ATR.
// 3. Gérer : à 1 R de gain, le stop remonte au prix d'entrée frais compris (sécurisée) ; à 1,8 R, il suit le plus haut
//    à 2,4 ATR (suiveuse). L'objectif, 4 R, prend un pic.
// 4. Fermer : stop, objectif, avis devenu vendeur, régime qui tourne, ou 48 heures sans avancer.
'use strict';
const C = require('./cerveau');
const M = require('./memoire');
const R = require('./risque');
const SP = require('./sprint');

// Les réglages du moteur (fixes ; le banc d'essai hors ligne s'en sert pour comparer des variantes)
const REGLAGES = {
  sortie: -0.15,                 // la conviction sous laquelle on vend une position tenue
  objectif_r: 4,                 // l'objectif : 4 fois le risque pris
  securise_r: 1.0, suiveuse_r: 1.8, suivi_atr: 2.4,
  temps_max_h: 48,               // une position qui n'avance pas en 48 h libère la place
  temps_gain_r: 0.3,
  ecart_max: 0.002               // pas d'achat si l'écart acheteur-vendeur dépasse 0,20 %
};
const JOURNAL_MAX = 250;
// les réglages de gestion d'une position : ceux de la voie de fond, ou ceux du sprint (lib/bourse/sprint.js)
function gestionDe(pos) { return pos && pos.voie === 'sprint' ? SP.GESTION : REGLAGES; }
const iso = (t) => new Date(t).toISOString();
const r2 = (x) => Math.round(x * 100) / 100;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const fr = (x, d) => (Number(x) || 0).toFixed(d == null ? 2 : d).replace('.', ',');
const pc = (x, d) => (x >= 0 ? '+' : '') + fr(x * 100, d == null ? (Math.abs(x) < 0.01 ? 2 : 1) : d) + ' %';
const nomPaire = (p) => String(p || '').replace(/EUR$|USDC$/, '');
// un prix lisible : 75 802,11 € ; 66,09 € ; 8,244 € ; 0,7042 €
function px(x) {
  const v = Number(x) || 0, d = v >= 100 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 6;
  return v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, ' ');
}
function qte(x) { return String(Number(Number(x).toPrecision(8))).replace('.', ','); }

function nouvelEtat(o) {
  o = o || {};
  const cap = Number(o.capital) > 0 ? Number(o.capital) : 10;
  return {
    v: 1, mode: o.mode === 'reel' ? 'reel' : 'simulation', actif: o.actif !== false, profil: R.PROFILS[o.profil] ? o.profil : 'equilibre',
    devise: 'EUR', paires: (o.paires || []).slice(), meneur: o.meneur || 'BTCEUR',
    capital_depart: cap, apports: [], caisse: cap, positions: [], capital_actuel: cap, pic: cap, jour: null,
    protections: R.nouvelles(), memoire: M.neuve(), analyse: null, decision: null, journal: [],
    stats: { positions: 0, gagnantes: 0, perdantes: 0, pnl: 0, frais: 0, meilleure: null, pire: null, heures: 0, r_total: 0 },
    derniere_decision: 0, demarre_le: o.t ? iso(o.t) : new Date().toISOString()
  };
}
function noter(etat, t, type, texte, extra) {
  etat.journal = [Object.assign({ t: iso(t), type, texte }, extra || {})].concat(etat.journal || []).slice(0, JOURNAL_MAX);
}
function apports(etat) { return (etat.apports || []).reduce((s, a) => s + Number(a.montant || 0), 0); }
function mise(etat) { return etat.capital_depart + apports(etat); }

// Le capital au prix du moment (les positions au prix vendeur), le plus haut, et le capital du début du jour
function valoriser(etat, prix, t) {
  let cap = etat.caisse;
  etat.positions.forEach((p) => { const b = prix[p.paire] && prix[p.paire].bid; const px = b > 0 ? b : p.dernier || p.entree; p.dernier = px; cap += p.quantite * px; });
  etat.capital_actuel = r6(cap);
  etat.pic = Math.max(etat.pic || cap, cap);
  const j = new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Guadeloupe' });
  if (!etat.jour || etat.jour.date !== j) etat.jour = { date: j, debut: etat.capital_actuel };
  return etat.capital_actuel;
}

/* ── gérer une position (étape 3) ── */
function coutAllerRetour(paire) { return 2 * R.FRAIS + 2 * R.glissement(paire) + 0.0005; }
// Les niveaux qui s'appliquent à la bougie SUIVANTE (jamais à celle qui les a fait bouger)
function niveaux(pos, atr) {
  const avant = pos.phase;
  const G = gestionDe(pos);
  if (pos.phase === 'initiale' && pos.plus_haut >= pos.entree + G.securise_r * pos.R) {
    pos.phase = 'securisee';
    pos.stop = Math.max(pos.stop, pos.entree * (1 + coutAllerRetour(pos.paire)));
  }
  if (pos.phase !== 'suiveuse' && pos.plus_haut >= pos.entree + G.suiveuse_r * pos.R) pos.phase = 'suiveuse';
  if (pos.phase === 'suiveuse' && atr > 0) pos.stop = Math.max(pos.stop, pos.plus_haut - G.suivi_atr * atr);
  return pos.phase !== avant ? pos.phase : null;
}
function raisonStop(pos) { return pos.phase === 'suiveuse' ? 'stop_suiveur' : pos.phase === 'securisee' ? 'stop_securise' : 'stop'; }
// Simulation et banc d'essai : une bougie passe sur la position. Le stop est regardé avant l'objectif (quand une bougie
// touche les deux, on suppose le pire). Un prix qui ouvre déjà sous le stop sort au prix d'ouverture.
function traverser(pos, b) {
  const g = R.glissement(pos.paire);
  if (b.l <= pos.stop) return { prix: Math.min(pos.stop, b.o) * (1 - g), raison: raisonStop(pos) };
  if (pos.cible && b.h >= pos.cible) return { prix: Math.max(pos.cible, b.o) * (1 - g), raison: 'cible' };
  return null;
}
// bougies : ce qui s'est passé depuis le dernier regard (des minutes en simulation, l'heure au banc d'essai)
// rend la sortie à faire (simulation) ou null ; met à jour le plus haut et les niveaux
function gerer(etat, pos, bougies, atr, t, simule) {
  for (const b of bougies) {
    if (b.t < (pos.vu_jusqu || 0)) continue;
    if (simule) { const s = traverser(pos, b); if (s) return s; }
    pos.plus_haut = Math.max(pos.plus_haut, b.h);
    pos.vu_jusqu = b.t + (b.duree || 60000);
    const ph = niveaux(pos, atr);
    if (ph) noter(etat, t, 'gestion', (pos.voie === 'sprint' ? 'Sprint ' : '') + nomPaire(pos.paire) + (ph === 'securisee' ? ' : stop remonté au prix d\'entrée, frais compris (' + px(pos.stop) + ' €). La position ne peut plus perdre.' : ' : le stop suit le plus haut à ' + fr(gestionDe(pos).suivi_atr, 1) + ' ATR (' + px(pos.stop) + ' €).'), { paire: pos.paire });
  }
  return null;
}

/* ── décider (étapes 1, 2 et 4) ── */
// analyse : ce que cerveau.analyser a rendu pour l'heure ; marche : { p: { ask, bid, atr (prix), regles } }
// o : { ajustSeuil (l'humeur du stratège IA, quelques centièmes), et ce que la pilote y met (lib/bourse/pilote.js) :
//       etiquettes({ voie, paire, t, regime }) -> les conditions du moment (chiffre américain proche, nouvelle) ;
//       filtre(voie, { paire, t, regime, tags }) -> la raison de ne pas entrer (voie en observation, leçon) ou null ;
//       facteur : la part de la mise (1, ou 0,5 à demi-mise et dans le creux) }
function decider(etat, analyse, marche, t, o) {
  o = o || {};
  const P = R.profilDe(etat.profil);
  const ordres = [];
  const regime = analyse.regime.etat;
  etat.analyse = Object.assign({ t: iso(t) }, analyse);
  const tenues = new Set(etat.positions.map((p) => p.paire));

  // 4. fermer : l'avis est devenu vendeur, le régime a tourné, ou la position n'avance pas (les positions de sprint ont
  // leurs propres sorties : stops serrés et temps, à chaque passage)
  etat.positions.filter((pos) => pos.voie !== 'sprint').forEach((pos) => {
    const a = analyse.paires[pos.paire];
    const px = (marche[pos.paire] || {}).bid || pos.dernier || pos.entree;
    const gainR = (px - pos.entree) / pos.R;
    let raison = null, texte = null;
    const G = REGLAGES;
    if (a && a.conviction < G.sortie) { raison = 'signal'; texte = 'avis des bureaux devenu vendeur, ' + fr(a.conviction); }
    else if (P.regimes.indexOf(regime) < 0 && gainR < 0.5) { raison = 'regime'; texte = 'régime ' + regime + ', la position n\'a pas d\'avance'; }
    else if (t - pos.t_ouverture >= G.temps_max_h * 3600000 && gainR < G.temps_gain_r) { raison = 'temps'; texte = G.temps_max_h + ' heures sans avancer'; }
    if (raison) ordres.push({ type: 'vente', paire: pos.paire, position: pos.id, quantite: pos.quantite, raison, texte });
  });

  // 1. déclencher, 2. ouvrir : une entrée au plus par heure, la meilleure
  const sorties = new Set(ordres.map((o) => o.paire));
  const restantes = etat.positions.filter((p) => !sorties.has(p.paire)).length;
  const places = R.positionsMax(etat.capital_actuel) - restantes;
  const seuil = Math.round((P.seuil + ((etat.memoire && etat.memoire.seuil_plus) || 0) + (regime === 'neutre' ? 0.05 : regime === 'baissier' ? 0.15 : 0) + (Number(o.ajustSeuil) || 0)) * 1000) / 1000;
  const classement = Object.keys(analyse.paires).filter((p) => !tenues.has(p) && marche[p]).map((p) => ({ p, a: analyse.paires[p] })).sort((x, y) => y.a.conviction - x.a.conviction);
  const meilleure = classement[0] || null;
  let choix = null, refus = null;
  const global = R.peutEntrer(etat, null, t, regime);
  if (places <= 0) refus = etat.positions.length ? 'toutes les places sont prises (' + etat.positions.length + ' position' + (etat.positions.length > 1 ? 's' : '') + ', palier de ' + fr(etat.capital_actuel) + ' €)' : 'aucune place';
  else if (global) refus = global;
  else if (!meilleure) refus = 'aucune paire à regarder';
  else if (meilleure.a.conviction < seuil) refus = 'la meilleure paire, ' + nomPaire(meilleure.p) + ', est à ' + fr(meilleure.a.conviction) + ', sous le seuil de ' + fr(seuil);
  else {
    for (const c of classement) {
      if (c.a.conviction < seuil) break;
      const bloque = R.peutEntrer(etat, c.p, t, regime);
      if (bloque && !/paire au repos/.test(bloque)) { refus = bloque; break; }
      if (bloque) { refus = refus || nomPaire(c.p) + ' : ' + bloque; continue; }
      const m = marche[c.p];
      const ecart = m.ask > 0 && m.bid > 0 ? (m.ask - m.bid) / m.ask : 0;
      if (ecart > REGLAGES.ecart_max) { refus = refus || nomPaire(c.p) + ' : écart acheteur-vendeur trop large (' + fr(ecart * 100) + ' %)'; continue; }
      const atrPct = m.atr / m.ask;
      if (!(atrPct > 0.0015) || atrPct > 0.05) { refus = refus || nomPaire(c.p) + ' : volatilité hors des bornes (' + fr(atrPct * 100) + ' % par heure)'; continue; }
      const prix = m.ask * (1 + R.glissement(c.p));
      const distance = R.STOP_ATR * m.atr / prix;
      const d = Math.max(R.STOP_MIN, Math.min(R.STOP_MAX, distance));
      const p = M.chance(etat.memoire, c.a.conviction), e = M.esperances(etat.memoire);
      const coutR = coutAllerRetour(c.p) / d;
      const ev = p * e.gain - (1 - p) * e.perte - coutR;
      if (ev < 0.05) { refus = refus || nomPaire(c.p) + ' : gain espéré trop faible après frais (' + fr(ev) + ' R)'; continue; }
      const tags = o.etiquettes ? o.etiquettes({ voie: 'fond', paire: c.p, t, regime }) : null;
      const non = o.filtre ? o.filtre('fond', { paire: c.p, t, regime, tags }) : null;
      if (non) { refus = refus || nomPaire(c.p) + ' : ' + non; continue; }
      const tl = R.taille({ profil: etat.profil, capital: etat.capital_actuel, caisse: etat.caisse, prix, distance: d, regles: m.regles || {}, reduction: (regime === 'baissier' ? 0.5 : 1) * (o.facteur > 0 ? o.facteur : 1) });
      if (tl.refus) { refus = refus || nomPaire(c.p) + ' : ' + tl.refus; continue; }
      choix = { c, prix, d, tl, ev, p, seuil, tags };
      break;
    }
  }
  if (choix) {
    const { c, tl, ev, p } = choix;
    ordres.push({ type: 'achat', paire: c.p, montant: tl.montant, quantite: tl.quantite, distance: tl.distance, conviction: c.a.conviction, votes: Object.fromEntries(Object.keys(c.a.bureaux).map((k) => [k, c.a.bureaux[k].score])), regime, ev: r2(ev), chance: r2(p), note: tl.note, tags: choix.tags || null,
      raison: 'conviction ' + fr(c.a.conviction) + ' (seuil ' + fr(seuil) + '), régime ' + regime + ', gain espéré ' + (ev >= 0 ? '+' : '') + fr(ev) + ' R après frais' });
  }
  // la phrase de la Gérante
  const majuscule = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
  const v = ordres.filter((o) => o.type === 'vente').map((o) => 'je vends ' + nomPaire(o.paire) + ' (' + o.texte + ')');
  const a = ordres.find((o) => o.type === 'achat');
  const phrase = (v.length ? v.join(', ') + '. ' : '') + (a ? 'J\'achète ' + nomPaire(a.paire) + ' : ' + a.raison + '. ' + fr(a.montant) + ' € engagés, stop à ' + pc(-a.distance) + '.' : (etat.positions.length && !v.length ? 'Je garde ' + etat.positions.map((x) => nomPaire(x.paire)).join(' et ') + '. ' : '') + 'J\'attends. ' + majuscule(refus || 'rien ne passe le seuil') + '.');
  etat.decision = { t: iso(t), regime, seuil, meilleure: meilleure ? { paire: meilleure.p, conviction: meilleure.a.conviction } : null, phrase: phrase.charAt(0).toUpperCase() + phrase.slice(1), refus: a ? null : refus, ordres: ordres.map((o) => ({ type: o.type, paire: o.paire, raison: o.raison })) };
  return ordres;
}

/* ── appliquer une exécution ── */
// exec : { prix (moyen), quantite (reçue, nette), cout (euros dépensés, frais compris), frais (euros), ordre (référence) }
function ouvrir(etat, o, exec, t, atr) {
  const pas = (o.regles && o.regles.pas_prix) || 0;
  const stop = R.arrondiBas(exec.prix * (1 - o.distance), pas);
  const voie = o.voie === 'sprint' ? 'sprint' : 'fond';
  const pos = {
    id: (voie === 'sprint' ? 's' : 'p') + t.toString(36) + o.paire.slice(0, 3).toLowerCase(), paire: o.paire, voie, ouverte_le: iso(t), t_ouverture: t,
    entree: r6(exec.prix), quantite: exec.quantite, cout: r6(exec.cout), frais_entree: r6(exec.frais || 0),
    stop, stop0: stop, R: r6(exec.prix - stop), cible: R.arrondiHaut(exec.prix + gestionDe({ voie }).objectif_r * (exec.prix - stop), pas), plus_haut: exec.prix, phase: 'initiale',
    conviction: o.conviction, votes: o.votes, regime: o.regime, ev: o.ev, atr: atr || null, dernier: exec.prix, ordre: exec.ordre || null, vu_jusqu: t, ia: o.ia || null, tags: o.tags || null
  };
  etat.caisse = r6(etat.caisse - exec.cout);
  etat.positions.push(pos);
  etat.stats.frais = r6(etat.stats.frais + (exec.frais || 0));
  noter(etat, t, 'achat', (voie === 'sprint' ? 'Sprint : achat de ' : 'Achat de ') + nomPaire(o.paire) + ' : ' + qte(exec.quantite) + ' à ' + px(exec.prix) + ' € (' + fr(exec.cout) + ' €, frais ' + fr(exec.frais || 0, 3) + ' €). Stop ' + px(stop) + ' €, objectif ' + px(pos.cible) + ' €. ' + o.raison.charAt(0).toUpperCase() + o.raison.slice(1) + '.' + (o.note ? ' ' + o.note.charAt(0).toUpperCase() + o.note.slice(1) + '.' : ''), { paire: o.paire });
  return pos;
}
// exec : { prix, quantite, produit (euros reçus, frais déduits), frais }
function fermer(etat, pos, exec, raison, t, texte) {
  const pnl = exec.produit - pos.cout;
  const risque = pos.R * pos.quantite;
  const r = risque > 0 ? pnl / risque : 0;
  const trade = {
    id: pos.id, paire: pos.paire, mode: etat.mode, ouverte_le: pos.ouverte_le, fermee_le: iso(t), entree: pos.entree, sortie: r6(exec.prix), quantite: pos.quantite,
    cout: pos.cout, produit: r6(exec.produit), pnl: r6(pnl), pnl_pct: r6(pnl / pos.cout), r: Math.round(r * 1000) / 1000, frais: r6((pos.frais_entree || 0) + (exec.frais || 0)),
    raison, phase: pos.phase, duree_h: Math.round((t - pos.t_ouverture) / 360000) / 10, conviction: pos.conviction, votes: pos.votes, regime: pos.regime, stop0: pos.stop0, plus_haut: pos.plus_haut,
    voie: pos.voie || 'fond', ia: pos.ia || null, tags: pos.tags || null
  };
  etat.caisse = r6(etat.caisse + exec.produit);
  etat.positions = etat.positions.filter((p) => p.id !== pos.id);
  const s = etat.stats;
  s.positions++; if (pnl > 0) s.gagnantes++; else s.perdantes++;
  s.pnl = r6(s.pnl + pnl); s.frais = r6(s.frais + (exec.frais || 0)); s.heures = Math.round((s.heures + trade.duree_h) * 10) / 10; s.r_total = Math.round((s.r_total + r) * 1000) / 1000;
  if (!s.meilleure || pnl > s.meilleure.pnl) s.meilleure = { paire: pos.paire, pnl: r6(pnl), le: trade.fermee_le };
  if (!s.pire || pnl < s.pire.pnl) s.pire = { paire: pos.paire, pnl: r6(pnl), le: trade.fermee_le };
  // la Mémoire apprend la conviction des bureaux contre le résultat : un sprint n'a pas de conviction horaire à juger.
  // Avec la pilote, Héloïse apprend des trades du témoin (toutes les entrées, sans filtre) : pas de ceux de la salle,
  // qui en sont presque les mêmes (les compter deux fois serait se croire plus sûr qu'on ne l'est)
  if (pos.voie !== 'sprint' && !etat.apprend_ailleurs) etat.memoire = M.apprendre(etat.memoire, pos.conviction || 0, r);
  const prot = R.apresSortie(etat, pos, r, raison, t);
  const MOTS = { stop: 'stop touché', stop_securise: 'stop au prix d\'entrée', stop_suiveur: 'stop suiveur', cible: 'objectif atteint', signal: 'avis devenu vendeur', regime: 'régime qui tourne', temps: 'trop longtemps sans avancer', disjoncteur: 'disjoncteur', manuel: 'à la main', ia: 'sortie demandée par le stratège' };
  noter(etat, t, pnl > 0 ? 'gain' : 'perte', (pos.voie === 'sprint' ? 'Sprint : vente de ' : 'Vente de ') + nomPaire(pos.paire) + ' à ' + px(exec.prix) + ' € (' + (texte || MOTS[raison] || raison) + ') : ' + (pnl >= 0 ? '+' : '') + fr(pnl, 3) + ' € (' + pc(trade.pnl_pct) + ', ' + (r >= 0 ? '+' : '') + fr(r) + ' R). Tout repart dans le capital.', { paire: pos.paire });
  if (prot === 'pause') noter(etat, t, 'protection', 'Garance met la salle en pause 12 heures : ' + etat.protections.raison + '.');
  return trade;
}

/* ── le sprint (la voie rapide de Zélie) ── */
// cands : SP.candidats(...) ; marche : { p: { ask, bid, regles } } ; o : { regime, convictions: { p: c }, alerte(p) -> titre|null, macro: événement|null,
//   et ceux de la pilote : etiquettes, filtre, facteur (comme decider) }
// rend { ordres, refus, choix }
function deciderSprint(etat, cands, marche, t, o) {
  o = o || {};
  const audacieux = etat.profil === 'audacieux';
  const regime = o.regime || (etat.analyse && etat.analyse.regime && etat.analyse.regime.etat) || 'neutre';
  const vus = (cands || []).filter((c) => c.ok);
  if (!vus.length) return { ordres: [], refus: null };
  if (etat.positions.some((p) => p.voie === 'sprint')) return { ordres: [], refus: 'un sprint est déjà en cours' };
  if (R.positionsMax(etat.capital_actuel) - etat.positions.length <= 0) return { ordres: [], refus: 'toutes les places sont prises' };
  const tenues = new Set(etat.positions.map((p) => p.paire));
  let refus = null;
  for (const c of vus) {
    const dire = (x) => { refus = refus || nomPaire(c.paire) + ' : ' + x; };
    if (tenues.has(c.paire)) continue;
    const bloque = R.peutEntrer(etat, c.paire, t, regime);
    if (bloque) { dire(bloque); continue; }
    const m = marche[c.paire];
    if (!m || !(m.ask > 0)) { dire('pas de prix'); continue; }
    const ecart = m.bid > 0 ? (m.ask - m.bid) / m.ask : 0;
    if (ecart > SP.REGLES.ecart_max) { dire('écart acheteur-vendeur trop large (' + fr(ecart * 100) + ' %)'); continue; }
    const conv = o.convictions ? o.convictions[c.paire] : null;
    if (!audacieux && conv != null && conv < SP.REGLES.conviction_min) { dire('l\'avis horaire des bureaux est vendeur (' + fr(conv) + ')'); continue; }
    const alerte = o.alerte ? o.alerte(c.paire) : null;
    if (alerte) { dire('mauvaise nouvelle récente (« ' + String(alerte.titre).slice(0, 80) + ' »)'); continue; }
    if (!audacieux && o.macro) { dire('chiffre américain à fort impact tout proche (' + o.macro.titre + ')'); continue; }
    const d = c.distance;
    const coutR = coutAllerRetour(c.paire) / d;
    if (coutR > SP.REGLES.cout_max_r) { dire('les frais feraient ' + Math.round(coutR * 100) + ' % du risque'); continue; }
    const tags = o.etiquettes ? o.etiquettes({ voie: 'sprint', paire: c.paire, t, regime }) : null;
    const non = o.filtre ? o.filtre('sprint', { paire: c.paire, t, regime, tags }) : null;
    if (non) { dire(non); continue; }
    const prix = m.ask * (1 + R.glissement(c.paire));
    const tl = R.taille({ profil: etat.profil, capital: etat.capital_actuel, caisse: etat.caisse, prix, distance: d, regles: m.regles || {}, stop_min: SP.REGLES.stop_min, stop_max: SP.REGLES.stop_max, reduction: o.facteur > 0 ? o.facteur : 1 });
    if (tl.refus) { dire(tl.refus); continue; }
    return { ordres: [{ type: 'achat', voie: 'sprint', paire: c.paire, montant: tl.montant, quantite: tl.quantite, distance: tl.distance, conviction: conv, votes: null, regime, ev: null, chance: null, note: tl.note, tags,
      raison: 'sprint : ' + c.raisons.join(', '), details: { volume_x: c.volx, acheteurs_presses: c.acheteurs, score: c.score, atr5_pct: Math.round(c.atr / c.prix * 10000) / 100 } }], refus: null, choix: c };
  }
  return { ordres: [], refus };
}
// Les sorties au temps du sprint : 2 heures sans le gain attendu
function sortiesSprint(etat, carnet, t) {
  const G = SP.GESTION;
  return etat.positions.filter((pos) => pos.voie === 'sprint').map((pos) => {
    const px = ((carnet || {})[pos.paire] || {}).bid || pos.dernier || pos.entree;
    const gainR = (px - pos.entree) / pos.R;
    if (t - pos.t_ouverture >= G.temps_max_h * 3600000 && gainR < G.temps_gain_r) return { type: 'vente', paire: pos.paire, position: pos.id, quantite: pos.quantite, raison: 'temps', texte: G.temps_max_h + ' heures sans le gain du sprint' };
    return null;
  }).filter(Boolean);
}

// La vue que la page reçoit : tout l'état, sans rien de secret (il n'y en a pas ici : les clés sont ailleurs)
function resume(etat) {
  const m = mise(etat);
  const s = etat.stats;
  return {
    capital: r2(etat.capital_actuel), mise: r2(m), gain: r2(etat.capital_actuel - m), gain_pct: m > 0 ? r6(etat.capital_actuel / m - 1) : 0, multiple: m > 0 ? Math.round(etat.capital_actuel / m * 1000) / 1000 : 1,
    caisse: r2(etat.caisse), expose: r2(etat.capital_actuel - etat.caisse), pic: r2(etat.pic), baisse: etat.pic > 0 ? r6(1 - etat.capital_actuel / etat.pic) : 0,
    reussite: s.positions ? Math.round(s.gagnantes / s.positions * 1000) / 1000 : null, esperance_r: s.positions ? Math.round(s.r_total / s.positions * 1000) / 1000 : null,
    places: R.positionsMax(etat.capital_actuel)
  };
}

module.exports = { nouvelEtat, valoriser, gerer, traverser, niveaux, decider, deciderSprint, sortiesSprint, gestionDe, ouvrir, fermer, noter, resume, mise, apports, coutAllerRetour, nomPaire, px, qte, REGLAGES, C, M, R, SP };
