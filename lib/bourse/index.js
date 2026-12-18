// La Bourse (/bourse) : la salle des marchés de la tour. Une machine qui achète et revend des cryptomonnaies au comptant
// sur Binance (paires en euros), et qui réinvestit tout ce qu'elle gagne : chaque position est une part du capital du
// moment. Son équipe, ses réglages, et ce que la page reçoit (jamais une clé).
'use strict';
const C = require('../createurs');
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
const B = require('./bureaux');

// Les paires en euros (Binance les ouvre aux comptes européens) : les plus échangées, de quoi choisir la plus forte
const PAIRES = ['BTCEUR', 'ETHEUR', 'SOLEUR', 'XRPEUR', 'BNBEUR', 'ADAEUR', 'LINKEUR', 'DOGEEUR'];
const MENEUR = 'BTCEUR';

// L'équipe : chaque agent est un morceau du moteur, et ce que la ville et la page montrent de lui est vrai
const EQUIPE = {
  celeste: { prenom: 'Céleste', metier: 'Gérante de la salle', pole: 'direction', couleur: '#0B1220', fait: 'Pèse l\'avis des six bureaux avec leur poids du moment, compare le gain espéré aux frais, et décide : acheter, garder, vendre ou attendre.' },
  ulysse: { prenom: 'Ulysse', metier: 'Relevé des cours', pole: 'donnees', couleur: '#64748B', fait: 'Relève les bougies, le carnet et les règles de Binance à chaque passage, et mesure le temps de réponse.' },
  aurele: { prenom: 'Aurèle', metier: 'Bureau du régime', pole: 'analyse', bureau: 'regime', couleur: '#1F4DFF', fait: 'Lit le régime du marché : Bitcoin et ses moyennes de 8 et 17 jours, la part des paires en hausse, les chocs.' },
  mael: { prenom: 'Maël', metier: 'Bureau de la tendance', pole: 'analyse', bureau: 'tendance', couleur: '#0EA5E9', fait: 'Suit les tendances : moyennes alignées, prix face à sa moyenne de 200 heures, force de l\'ADX.' },
  livia: { prenom: 'Livia', metier: 'Bureau de l\'élan', pole: 'analyse', bureau: 'momentum', couleur: '#7C3AED', fait: 'Mesure l\'élan : RSI, MACD, rendement de 24 heures, et la force de chaque paire face aux autres.' },
  octave: { prenom: 'Octave', metier: 'Bureau du retour à la moyenne', pole: 'analyse', bureau: 'moyenne', couleur: '#D97706', fait: 'Guette les excès dans un marché sans tendance : ce qui s\'écarte trop de sa moyenne y revient souvent.' },
  zelie: { prenom: 'Zélie', metier: 'Bureau des cassures', pole: 'analyse', bureau: 'cassure', couleur: '#DB2777', fait: 'Repère les sorties du couloir de 48 heures, avec du volume, et les fausses sorties.' },
  soren: { prenom: 'Soren', metier: 'Bureau du flux', pole: 'analyse', bureau: 'flux', couleur: '#0D9488', fait: 'Regarde qui achète vraiment : la part des acheteurs pressés, le volume qui accompagne le prix.' },
  achille: { prenom: 'Achille', metier: 'Le Taureau', pole: 'debat', couleur: '#0E9F6E', fait: 'Rassemble les meilleurs arguments pour acheter, pesés par la fiabilité de chaque bureau.' },
  noor: { prenom: 'Noor', metier: 'L\'Ourse', pole: 'debat', couleur: '#E5484D', fait: 'Rassemble les meilleurs arguments contre, avec le même poids.' },
  garance: { prenom: 'Garance', metier: 'Risque et disjoncteurs', pole: 'risque', couleur: '#B45309', fait: 'Fixe la taille de chaque position (une part du capital du moment), les stops, les paliers, et coupe tout si la perte dépasse le seuil.' },
  eliott: { prenom: 'Eliott', metier: 'Exécution', pole: 'execution', couleur: '#334155', fait: 'Passe les ordres au marché, pose le stop chez Binance, le remonte quand la position gagne, et relève chaque exécution.' },
  heloise: { prenom: 'Héloïse', metier: 'Mémoire', pole: 'memoire', couleur: '#6D28D9', fait: 'Juge chaque heure les avis passés de chaque bureau contre ce que le prix a fait, donne plus de poids à ceux qui voient juste, et relève le seuil quand les positions perdent.' }
};
const ORDRE = ['celeste', 'ulysse', 'aurele', 'mael', 'livia', 'octave', 'zelie', 'soren', 'achille', 'noor', 'garance', 'eliott', 'heloise'];
const DU_BUREAU = Object.fromEntries(Object.keys(EQUIPE).filter((k) => EQUIPE[k].bureau).map((k) => [EQUIPE[k].bureau, k]));
const NOMS_BUREAUX = { regime: 'Régime', tendance: 'Tendance', momentum: 'Élan', moyenne: 'Retour à la moyenne', cassure: 'Cassure', flux: 'Flux' };

// Ouverte au compte de Louis, ou à un compte où Louis l'a ouverte (reglages.bourse)
function ouvert(c) { return !!c && c.statut === 'active' && (C.estLouis(c) || (c.reglages || {}).bourse === true); }

// La clé Binance du compte, telle que la page peut la voir : branchée ou non, ses 4 derniers caractères, ses droits
function cleVue(c) {
  const s = (c && c.secrets) || {}, b = s.binance, att = s.binance_attente;
  // la paire fabriquée par la tour, en attente d'être déclarée sur Binance : seule sa clé publique se montre
  const attente = att && att.publique ? { publique: att.publique, le: att.le || null } : null;
  if (!b) return { branchee: false, attente };
  return { branchee: true, type: b.prive ? 'ed25519' : 'hmac', fin: b.fin || null, le: b.le || null, permissions: b.permissions || null, lisible: !!(b.cle && b.cle.k), attente };
}

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
// Ce que la page reçoit de la salle : tout l'état utile, sans rien de secret
function vue(ligne, extra) {
  const e = (ligne && ligne.etat) || {};
  extra = extra || {};
  const positions = (e.positions || []).map((p) => {
    const px = p.dernier || p.entree;
    const valeur = p.quantite * px;
    return { id: p.id, paire: p.paire, nom: MO.nomPaire(p.paire), ouverte_le: p.ouverte_le, entree: p.entree, quantite: p.quantite, cout: r2(p.cout), prix: px, valeur: r2(valeur), latent: Math.round((valeur - p.cout) * 1000) / 1000, latent_pct: p.cout > 0 ? Math.round((valeur / p.cout - 1) * 10000) / 10000 : 0, r: p.R > 0 ? Math.round((px - p.entree) / p.R * 100) / 100 : 0, stop: p.stop, stop0: p.stop0, cible: p.cible, phase: p.phase, plus_haut: p.plus_haut, conviction: p.conviction, votes: p.votes, stop_chez_binance: !!(p.ordre_stop && p.ordre_stop.id) };
  });
  const mem = e.memoire || M.neuve();
  return {
    salle: { id: ligne.id, mode: e.mode || ligne.mode, actif: !!e.actif, profil: e.profil, profils: R.PROFILS, paires: e.paires || [], capital_depart: e.capital_depart, apports: e.apports || [], demarre_le: e.demarre_le, devise: e.devise || 'EUR' },
    resume: e.capital_actuel != null ? MO.resume(e) : null,
    positions,
    analyse: e.analyse || null, decision: e.decision || null,
    memoire: { poids: mem.poids, fiabilite: M.fiabilite(mem), seuil_plus: mem.seuil_plus || 0, recents: mem.recents || [], calibration: mem.calibration || [], jugees: mem.jugees || 0 },
    protections: e.protections ? { pause_jusqu: e.protections.pause_jusqu || null, raison: e.protections.raison || null, arret: e.protections.arret || null, repos: e.protections.repos || {} } : null,
    stats: e.stats || null, journal: (e.journal || []).slice(0, 120), jour: e.jour || null, pic: e.pic || null,
    regles: e.regles || null, derniere_decision: e.derniere_decision || 0,
    battement: ligne.battement || {}, banc: ligne.banc || {},
    reel: Object.assign({ verifie: !!(e.reel && e.reel.verifie), verifie_le: e.reel && e.reel.verifie_le, solde_eur: e.reel && e.reel.solde_eur }, extra.cle || {}),
    equipe: EQUIPE, ordre_equipe: ORDRE, bureaux: NOMS_BUREAUX, ordre_bureaux: B.ORDRE, paliers: R.PALIERS.map((p) => ({ jusqu_a: Number.isFinite(p.jusqu_a) ? p.jusqu_a : null, positions: p.positions })),
    frais: R.FRAIS, maintenant: new Date().toISOString()
  };
}

module.exports = { PAIRES, MENEUR, EQUIPE, ORDRE, DU_BUREAU, NOMS_BUREAUX, ouvert, cleVue, vue };
