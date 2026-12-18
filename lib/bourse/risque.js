// Le risque de la Bourse (Garance). Elle a le dernier mot avant chaque achat et ne s'en remet jamais à la conviction :
// - les profils (prudent, équilibré, offensif, audacieux) : le risque pris par position, les régimes où l'on a le droit
//   d'entrer,
//   les deux disjoncteurs (pause, puis arrêt complet) ;
// - la taille de chaque position : une part du capital du moment (ce qui a été gagné est donc réinvesti tout seul,
//   ce qui a été perdu réduit la mise), bornée par les règles de la bourse (montant minimum, pas de quantité) et par
//   une réserve pour que la position reste vendable même au stop (comme freqtrade) ;
// - les paliers : une seule position tant que le capital est petit, deux puis trois quand il grandit ;
// - les protections : pause après une série de stops, paire au repos après deux pertes, perte du jour plafonnée.
'use strict';

const PROFILS = {
  prudent: { nom: 'Prudent', risque: 0.01, seuil: 0.36, regimes: ['haussier'], dd_pause: 0.12, dd_arret: 0.25, perte_jour: 0.04 },
  equilibre: { nom: 'Équilibré', risque: 0.02, seuil: 0.3, regimes: ['haussier', 'neutre'], dd_pause: 0.2, dd_arret: 0.35, perte_jour: 0.06 },
  offensif: { nom: 'Offensif', risque: 0.03, seuil: 0.26, regimes: ['haussier', 'neutre', 'baissier'], dd_pause: 0.25, dd_arret: 0.45, perte_jour: 0.09 },
  // Audacieux : tout le capital sur une seule idée tant qu'il est petit (6 % risqués par position, la taille plafonnée
  // par le capital), un seuil plus bas, tous les régimes, le sprint branché d'office, et des disjoncteurs larges.
  // Avec 40 % de trades gagnants, une série de 10 pertes coûte environ 46 % (principe R7) : c'est le prix de l'audace.
  audacieux: { nom: 'Audacieux', risque: 0.06, seuil: 0.2, regimes: ['haussier', 'neutre', 'baissier'], dd_pause: 0.3, dd_arret: 0.6, perte_jour: 0.15, sprint: true }
};
const FRAIS = 0.001;                 // 0,10 % par ordre (tarif de base de Binance, sans réduction)
const STOP_ATR = 2.2;                // le stop de départ : 2,2 ATR sous l'entrée
const STOP_MIN = 0.012, STOP_MAX = 0.06;
const PALIERS = [{ jusqu_a: 30, positions: 1 }, { jusqu_a: 120, positions: 2 }, { jusqu_a: Infinity, positions: 3 }];

function profilDe(nom) { return PROFILS[nom] || PROFILS.equilibre; }
function positionsMax(capital) { return (PALIERS.find((p) => capital < p.jusqu_a) || PALIERS[PALIERS.length - 1]).positions; }
// le glissement estimé (moitié de l'écart acheteur-vendeur et un peu de marché) : plus petit sur les grosses paires
function glissement(paire) { return /^(BTC|ETH)/.test(paire) ? 0.0002 : 0.0005; }

/* ── les règles de la bourse, pour arrondir comme elle ── */
function decimales(pas) { const s = String(pas); if (/e-/.test(s)) return Number(s.split('e-')[1]); const d = s.split('.')[1]; return d ? d.replace(/0+$/, '').length : 0; }
function arrondiBas(x, pas) { if (!(pas > 0)) return x; const d = decimales(pas); return Number((Math.floor(x / pas + 1e-9) * pas).toFixed(d)); }
function arrondiHaut(x, pas) { if (!(pas > 0)) return x; const d = decimales(pas); return Number((Math.ceil(x / pas - 1e-9) * pas).toFixed(d)); }

// Le montant d'une nouvelle position, ou la raison du refus
// capital : tout ce que la machine possède au prix du moment ; caisse : les euros libres ; prix : le prix d'achat estimé
function taille(o) {
  const P = profilDe(o.profil);
  const d = Math.max(o.stop_min || STOP_MIN, Math.min(o.stop_max || STOP_MAX, o.distance));
  const parRisque = o.capital * P.risque * (o.reduction || 1) / d;
  const places = positionsMax(o.capital);
  const plafond = o.capital * 0.98 / places;
  const libre = o.caisse * 0.995;
  // le minimum de la bourse, avec la réserve pour revendre au stop (le montant tombe de d) et les frais
  const minimum = (o.regles.notional_min || 5) * 1.05 / (1 - d) + (o.regles.qte_min || 0) * o.prix * 0.02;
  let montant = Math.min(parRisque, plafond, libre);
  let note = null;
  if (montant < minimum) {
    // trop petit pour respecter le risque visé : on monte au minimum seulement si le risque reste raisonnable
    if (minimum <= libre && minimum * d <= o.capital * P.risque * 2.5) { montant = minimum; note = 'taille relevée au minimum de la bourse (' + fr(minimum) + ' €)'; }
    else return { refus: minimum > libre ? 'pas assez d\'euros libres pour le minimum de la bourse (' + fr(minimum) + ' €)' : 'le minimum de la bourse ferait risquer plus de ' + String(Math.round(P.risque * 2.5 * 1000) / 10).replace('.', ',') + ' % du capital' };
  }
  const quantite = arrondiBas(montant / o.prix, o.regles.pas_qte);
  if (quantite < (o.regles.qte_min || 0) || quantite * o.prix < (o.regles.notional_min || 5)) return { refus: 'la quantité arrondie passe sous le minimum de la bourse' };
  return { montant: Math.round(quantite * o.prix * 100) / 100, quantite, distance: d, risque_eur: Math.round(quantite * o.prix * d * 100) / 100, note };
}

/* ── les protections ── */
// etat.protections : { pause_jusqu: ms|null, raison, arret: {le, raison}|null, repos: { paire: ms }, stops: [ms...] }
function nouvelles() { return { pause_jusqu: null, raison: null, arret: null, repos: {}, stops: [], pertes: {} }; }
// avant d'acheter : tout ce qui interdit une entrée maintenant
function peutEntrer(etat, paire, t, regime) {
  const P = profilDe(etat.profil);
  const pr = etat.protections || nouvelles();
  if (!etat.actif) return 'la machine est en pause';
  if (pr.arret) return 'disjoncteur coupé : ' + pr.arret.raison;
  if (pr.pause_jusqu && t < pr.pause_jusqu) return 'pause jusqu\'à ' + heure(pr.pause_jusqu) + ' : ' + (pr.raison || 'protection');
  if (P.regimes.indexOf(regime) < 0) return 'régime ' + regime + ' : le profil ' + P.nom.toLowerCase() + ' reste en euros';
  if (paire && pr.repos && pr.repos[paire] && t < pr.repos[paire]) return 'paire au repos jusqu\'à ' + heure(pr.repos[paire]);
  const j = etat.jour || {};
  if (j.debut > 0 && etat.capital_actuel < j.debut * (1 - P.perte_jour)) return 'perte du jour au plafond (' + Math.round(P.perte_jour * 100) + ' %) : reprise demain';
  return null;
}
// après chaque position fermée
function apresSortie(etat, pos, r, raison, t) {
  const pr = etat.protections || (etat.protections = nouvelles());
  pr.repos = pr.repos || {}; pr.pertes = pr.pertes || {}; pr.stops = pr.stops || [];
  // la paire se repose : 3 h après une sortie, 6 h après une perte, 24 h après deux pertes de suite sur elle
  const perte = r <= 0;
  pr.pertes[pos.paire] = perte ? (pr.pertes[pos.paire] || 0) + 1 : 0;
  const h = pr.pertes[pos.paire] >= 2 ? 24 : perte ? 6 : 3;
  pr.repos[pos.paire] = Math.max(pr.repos[pos.paire] || 0, t + h * 3600000);
  // trois stops en 12 h : toute la salle fait une pause de 12 h
  if (/^stop/.test(raison) && r <= 0) {
    pr.stops = pr.stops.filter((x) => t - x < 12 * 3600000).concat([t]);
    if (pr.stops.length >= 3) { pr.pause_jusqu = t + 12 * 3600000; pr.raison = 'trois stops en 12 heures'; pr.stops = []; return 'pause'; }
  }
  return null;
}
// à chaque passage : les disjoncteurs sur la perte depuis le plus haut
function disjoncteurs(etat, t) {
  const P = profilDe(etat.profil);
  const pr = etat.protections || (etat.protections = nouvelles());
  const cap = etat.capital_actuel, pic = etat.pic || cap;
  if (!(pic > 0) || pr.arret) return null;
  const baisse = 1 - cap / pic;
  if (baisse >= P.dd_arret) { pr.arret = { le: new Date(t).toISOString(), raison: 'perte de ' + Math.round(baisse * 100) + ' % depuis le plus haut (seuil ' + Math.round(P.dd_arret * 100) + ' %)' }; return 'arret'; }
  if (baisse >= P.dd_pause && !(pr.pause_jusqu && t < pr.pause_jusqu)) { pr.pause_jusqu = t + 24 * 3600000; pr.raison = 'perte de ' + Math.round(baisse * 100) + ' % depuis le plus haut'; return 'pause'; }
  return null;
}

function heure(ms) { return new Date(ms).toLocaleString('fr-FR', { timeZone: 'America/Guadeloupe', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function fr(x) { return (Math.round(x * 100) / 100).toFixed(2).replace('.', ','); }

module.exports = { PROFILS, FRAIS, STOP_ATR, STOP_MIN, STOP_MAX, PALIERS, profilDe, positionsMax, glissement, decimales, arrondiBas, arrondiHaut, taille, nouvelles, peutEntrer, apresSortie, disjoncteurs, heure };
