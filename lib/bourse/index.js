// La Bourse (/bourse) : la salle des marchés de la tour. Une machine qui achète et revend des cryptomonnaies au comptant
// sur Binance (paires en euros), et qui réinvestit tout ce qu'elle gagne : chaque position est une part du capital du
// moment. Son équipe, ses réglages, et ce que la page reçoit (jamais une clé).
'use strict';
const C = require('../createurs');
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
const B = require('./bureaux');
const SP = require('./sprint');
const CH = require('./chasse');
const ST = require('./stratege');
const PI = require('./pilote');

// Les paires en euros (Binance les ouvre aux comptes européens) : les plus échangées, de quoi choisir la plus forte
const PAIRES = ['BTCEUR', 'ETHEUR', 'SOLEUR', 'XRPEUR', 'BNBEUR', 'ADAEUR', 'LINKEUR', 'DOGEEUR'];
// Les paires volatiles (à cocher, ou ajoutées d'office en profil Audacieux pour les deux plus échangées) : des jetons qui
// font ±20 % dans la journée. Leur carnet en euros est mince (quelques centaines de milliers d'euros par jour au mieux,
// mesuré le 18 déc. 2026) : la tour refuse un achat dès que l'écart acheteur-vendeur s'élargit.
const PAIRES_VOLATILES = ['TRUMPEUR', 'WIFEUR', 'PEPEEUR', 'AVAXEUR', 'SUIEUR', 'DOTEUR'];
const VOLATILES_AUDACE = ['TRUMPEUR', 'WIFEUR'];
const PAIRES_TOUTES = PAIRES.concat(PAIRES_VOLATILES);
const MENEUR = 'BTCEUR';
const basesSuivies = () => PAIRES_TOUTES.map((p) => p.replace(/EUR$/, ''));

// Les rythmes de passage : le cron tourne chaque minute, chaque salle passe à son rythme. Ce que coûte le rythme en
// calcul sur Vercel (fonctions à la demande : temps de calcul et mémoire réservée), estimé en dollars par mois, avant le
// crédit mensuel du plan Pro : la rafale garde la fonction ouverte 45 secondes par minute.
const RYTHMES = {
  heure: { nom: 'Toutes les 5 minutes', court: '5 min', ecart: 270000, infra_usd: 0.6, texte: 'Les décisions de fond à chaque heure terminée, la gestion des positions et le sprint toutes les 5 minutes.' },
  minute: { nom: 'Chaque minute', court: '1 min', ecart: 45000, infra_usd: 1.7, texte: 'Positions, veille et sprint chaque minute. Les décisions de fond restent horaires.' },
  rafale: { nom: 'Toutes les 20 secondes', court: '20 s', ecart: 15000, infra_usd: 14, texte: 'Trois passages par minute : le sprint peut entrer pendant la bougie de 5 minutes. Les frais n\'en sont pas moins réels.' }
};

// L'équipe : chaque agent est un morceau du moteur, et ce que la ville et la page montrent de lui est vrai
const EQUIPE = {
  celeste: { prenom: 'Céleste', metier: 'Gérante de la salle', pole: 'direction', couleur: '#0B1220', fait: 'Pèse l\'avis des six bureaux avec leur poids du moment, compare le gain espéré aux frais, et décide : acheter, garder, vendre ou attendre. Stratège IA branché : elle prend la voix de Claude, avec toute la bibliothèque, fait le point de l\'heure et juge chaque achat proposé.' },
  ulysse: { prenom: 'Ulysse', metier: 'Relevé des cours et veille', pole: 'donnees', couleur: '#64748B', fait: 'Relève les bougies, le carnet et les règles de Binance, et la veille : titres des rédactions pros, annonces de Binance, dérivés (financement, positions ouvertes, long/short), peur et avidité, calendrier américain.' },
  aurele: { prenom: 'Aurèle', metier: 'Bureau du régime', pole: 'analyse', bureau: 'regime', couleur: '#1F4DFF', fait: 'Lit le régime du marché : Bitcoin et ses moyennes de 8 et 17 jours, la part des paires en hausse, les chocs.' },
  mael: { prenom: 'Maël', metier: 'Bureau de la tendance', pole: 'analyse', bureau: 'tendance', couleur: '#0EA5E9', fait: 'Suit les tendances : moyennes alignées, prix face à sa moyenne de 200 heures, force de l\'ADX.' },
  livia: { prenom: 'Livia', metier: 'Bureau de l\'élan', pole: 'analyse', bureau: 'momentum', couleur: '#7C3AED', fait: 'Mesure l\'élan : RSI, MACD, rendement de 24 heures, et la force de chaque paire face aux autres.' },
  octave: { prenom: 'Octave', metier: 'Bureau du retour à la moyenne', pole: 'analyse', bureau: 'moyenne', couleur: '#D97706', fait: 'Guette les excès dans un marché sans tendance : ce qui s\'écarte trop de sa moyenne y revient souvent.' },
  zelie: { prenom: 'Zélie', metier: 'Bureau des cassures et sprint', pole: 'analyse', bureau: 'cassure', couleur: '#DB2777', fait: 'Repère les sorties du couloir de 48 heures, avec du volume, et les fausses sorties. Mène le sprint : les poussées de 5 minutes, volume triplé, acheteurs pressés, gardées deux heures au plus.' },
  diane: { prenom: 'Diane', metier: 'Bureau des emballements', pole: 'analyse', couleur: '#A16207', fait: 'Guette les cascades : plus de 3 % de chute en moins d\'une heure, un volume qui explose, des vendeurs pressés, puis un rebond sans nouveau plus bas. Elle observe sans acheter : elle note chaque cascade, d\'où venait la panique (rumeur isolée, nouvelle recoupée, annonce officielle) et ce qu\'aurait rapporté la chasse.' },
  soren: { prenom: 'Soren', metier: 'Bureau du flux', pole: 'analyse', bureau: 'flux', couleur: '#0D9488', fait: 'Regarde qui achète vraiment : la part des acheteurs pressés, le volume qui accompagne le prix.' },
  achille: { prenom: 'Achille', metier: 'Le Taureau', pole: 'debat', couleur: '#0E9F6E', fait: 'Rassemble les meilleurs arguments pour acheter, pesés par la fiabilité de chaque bureau. Avec le stratège IA, plaide pour chaque achat proposé.' },
  noor: { prenom: 'Noor', metier: 'L\'Ourse', pole: 'debat', couleur: '#E5484D', fait: 'Rassemble les meilleurs arguments contre, avec le même poids. Avec le stratège IA, plaide contre, actualités et dérivés à l\'appui.' },
  garance: { prenom: 'Garance', metier: 'Risque et disjoncteurs', pole: 'risque', couleur: '#B45309', fait: 'Fixe la taille de chaque position (une part du capital du moment), les stops, les paliers, et coupe tout si la perte dépasse le seuil.' },
  eliott: { prenom: 'Eliott', metier: 'Exécution', pole: 'execution', couleur: '#334155', fait: 'Passe les ordres au marché, pose le stop chez Binance, le remonte quand la position gagne, et relève chaque exécution.' },
  heloise: { prenom: 'Héloïse', metier: 'Mémoire', pole: 'memoire', couleur: '#6D28D9', fait: 'Juge chaque heure les avis passés de chaque bureau contre ce que le prix a fait, donne plus de poids à ceux qui voient juste, et relève le seuil quand les positions perdent. Avec la pilote, elle apprend des trades du témoin, et part avec trois mois d\'avis jugés.' },
  apolline: { prenom: 'Apolline', metier: 'Pilote automatique', pole: 'direction', couleur: '#0F766E', fait: 'Règle tout à la place de Louis : les paires, le rythme, les voies qui jouent (en jeu, à demi-mise ou en observation), le stratège IA (seulement quand il peut se payer) et la mise (divisée par deux dans le creux). Son témoin, une copie de la salle sans filtre ni IA, joue tout sur papier : elle en tire des leçons (une condition où une voie perd nettement, sur 25 trades au moins) et les lève quand le témoin montre qu\'elles ne tiennent plus. Après un disjoncteur, elle relance la simulation seule.' }
};
const ORDRE = ['celeste', 'ulysse', 'aurele', 'mael', 'livia', 'octave', 'zelie', 'diane', 'soren', 'achille', 'noor', 'garance', 'eliott', 'heloise', 'apolline'];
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
const r4 = (x) => Math.round((Number(x) || 0) * 10000) / 10000;

// Ce que coûte le cerveau et ce qu'il rapporte : la facture de l'IA (mesurée au centime), sa projection sur le mois, le
// calcul sur Vercel selon le rythme, et l'écart de capital avec l'ombre (la même salle sans IA)
function rentabilite(e, t) {
  const x = e.ia;
  const now = t || Date.now();
  const eurusd = (x && x.eurusd) || 1.1;
  const rythme = RYTHMES[e.rythme] ? e.rythme : 'heure';
  const infra = r2(RYTHMES[rythme].infra_usd / eurusd);
  if (!x) return { infra_mois_eur: infra, ia: false };
  const coutMois = ST.coutMoisEur(x);
  const jour = Number(new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Guadeloupe' }).slice(8, 10)) || 1;
  const debut = x.depuis ? Date.parse(x.depuis) : now;
  const joursCeMois = Math.max(1, Math.min(jour, (now - debut) / 86400000 + 1));
  const projection = x.actif ? r2(coutMois / joursCeMois * 30) : coutMois;
  const coutTotal = r2((x.cout_total_usd || 0) / eurusd);
  const capital = e.capital_actuel || 0;
  const o = e.ombre && e.ombre.etat;
  const ecart = o ? r2(capital - o.capital_actuel) : null;
  const jours = o && e.ombre.depuis ? Math.max(0, (now - Date.parse(e.ombre.depuis)) / 86400000) : null;
  const apportMois = ecart != null && jours >= 3 && capital > 0 ? (ecart / capital) / jours * 30 : null;
  return {
    ia: true, infra_mois_eur: infra, cout_mois_eur: coutMois, projection_mois_eur: projection, cout_total_eur: coutTotal,
    ecart_eur: ecart, net_eur: ecart != null ? r2(ecart - coutTotal) : null, jours: jours != null ? r2(jours) : null,
    pct_necessaire_mois: capital > 0 ? r4((projection + infra) / capital) : null,
    apport_mois_pct: apportMois != null ? r4(apportMois) : null,
    capital_pivot_eur: apportMois > 0 ? Math.round((projection + infra) / apportMois) : null
  };
}
function vueOmbre(e) {
  const o = e.ombre && e.ombre.etat;
  if (!o) return null;
  const m = MO.mise(o);
  return { depuis: e.ombre.depuis, capital: r2(o.capital_actuel), mise: r2(m), gain: r2(o.capital_actuel - m), gain_pct: m > 0 ? Math.round((o.capital_actuel / m - 1) * 1e6) / 1e6 : 0, positions: o.positions.map((p) => ({ paire: p.paire, nom: MO.nomPaire(p.paire), voie: p.voie || 'fond', latent_pct: p.cout > 0 ? Math.round(((p.dernier || p.entree) * p.quantite / p.cout - 1) * 10000) / 10000 : 0 })), stats: o.stats, decision: o.decision ? { t: o.decision.t, phrase: o.decision.phrase } : null, journal: (o.journal || []).slice(0, 10) };
}
// Ce que la page reçoit de la salle : tout l'état utile, sans rien de secret
function vue(ligne, extra) {
  const e = (ligne && ligne.etat) || {};
  extra = extra || {};
  const positions = (e.positions || []).map((p) => {
    const px = p.dernier || p.entree;
    const valeur = p.quantite * px;
    return { id: p.id, paire: p.paire, nom: MO.nomPaire(p.paire), voie: p.voie || 'fond', ia: p.ia || null, ouverte_le: p.ouverte_le, entree: p.entree, quantite: p.quantite, cout: r2(p.cout), prix: px, valeur: r2(valeur), latent: Math.round((valeur - p.cout) * 1000) / 1000, latent_pct: p.cout > 0 ? Math.round((valeur / p.cout - 1) * 10000) / 10000 : 0, r: p.R > 0 ? Math.round((px - p.entree) / p.R * 100) / 100 : 0, stop: p.stop, stop0: p.stop0, cible: p.cible, phase: p.phase, plus_haut: p.plus_haut, conviction: p.conviction, votes: p.votes, stop_chez_binance: !!(p.ordre_stop && p.ordre_stop.id) };
  });
  const mem = e.memoire || M.neuve();
  return {
    salle: { id: ligne.id, mode: e.mode || ligne.mode, actif: !!e.actif, profil: e.profil, profils: R.PROFILS, paires: e.paires || [], capital_depart: e.capital_depart, apports: e.apports || [], demarre_le: e.demarre_le, devise: e.devise || 'EUR', rythme: RYTHMES[e.rythme] ? e.rythme : 'heure', sprint: !!e.sprint },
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
    frais: R.FRAIS, maintenant: new Date().toISOString(),
    rythmes: RYTHMES, paires_volatiles: PAIRES_VOLATILES,
    sprint: { actif: !!e.sprint, etat: e.sprint_etat || null, regles: SP.REGLES, gestion: SP.GESTION },
    chasse: CH.vue(e),
    pilote: PI.vue(e),
    ia: ST.vue(e), ombre: vueOmbre(e), couts: rentabilite(e), veille: extra.veille || null
  };
}

module.exports = { PAIRES, PAIRES_VOLATILES, VOLATILES_AUDACE, PAIRES_TOUTES, MENEUR, RYTHMES, basesSuivies, EQUIPE, ORDRE, DU_BUREAU, NOMS_BUREAUX, ouvert, cleVue, vue, rentabilite };
