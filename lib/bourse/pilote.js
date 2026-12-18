// Apolline, la pilote automatique de la Bourse. Louis n'a plus rien à régler : elle choisit les paires, le rythme, les
// voies qui jouent (le fond, le sprint), le stratège IA et la taille des mises, sous le plafond du profil qu'il a choisi.
// Et elle apprend de ses erreurs sans apprendre le bruit :
// 1. Le témoin : une copie de la salle, en simulation, qui joue toutes les voies sans filtre ni IA. C'est le groupe
//    témoin (principe V6) : ses trades disent ce que vaut chaque voie, et dans quelles conditions elle perd.
// 2. Les voies : en jeu (pleine mise), à demi-mise, ou en observation (seul le témoin la joue, sur papier), selon la
//    moyenne nette de frais de leurs 60 derniers trades et sa solidité (le t de Student). Une voie en observation
//    revient quand ses 15 derniers trades gagnent (P5).
// 3. Les leçons : une condition (un régime, une séance, le week-end, un chiffre américain proche, une mauvaise nouvelle,
//    une paire) où une voie perd nettement, sur 25 trades au moins, devient une règle : la salle n'y entre plus. La preuve
//    se fait par permutation (V7) : on mélange mille fois les rendements entre les trades, et la leçon ne naît que si le
//    hasard ne fait aussi mal, dans la pire de toutes les conditions essayées, que moins de 2 fois sur 100. Le test de
//    Student s'y tromperait : avec des stops et des objectifs, les trades perdent souvent un peu et gagnent rarement
//    beaucoup, et sur du pur hasard il inventait une leçon une fois sur six. Le témoin, lui, continue d'entrer dans la
//    condition ; quand ses trades montrent que ce n'est plus vrai, la leçon tombe et la salle y retourne.
// 4. La mise : divisée par deux dans le creux (au-delà de la moitié du seuil de pause de Garance), rendue quand la baisse
//    est reprise aux trois quarts (R8).
// 5. Le stratège IA : branché seulement quand le capital rend sa facture tenable (au plus 2 % du capital par mois), pour
//    un essai de 14 jours contre l'ombre ; gardé s'il rapporte plus qu'il ne coûte, sinon coupé et réessayé un mois après.
// 6. Après le disjoncteur, en simulation : la salle repart seule au bout de 24 heures, à demi-mise. En réel, seul Louis
//    relance : c'est son argent.
// Au démarrage, elle rejoue l'histoire (90 jours de bougies d'une heure pour le fond, 30 jours de 5 minutes pour le
// sprint) : de quoi juger les voies dès le premier jour, et Héloïse part avec trois mois d'avis jugés.
// Elle ne passe jamais la salle en réel, ne touche ni au profil ni aux apports, et ne desserre aucun disjoncteur.
'use strict';
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
const V = require('./veille');
const ST = require('./stratege');
const BN = require('./binance');
const BANC = require('./banc');

const VERSION = 1;          // à monter quand le moteur change : l'histoire est alors rejouée
const H = 3600000, J = 24 * H;
const PL = {
  fenetre_n: 60, fenetre_j: 90,              // une voie se juge sur ses 60 derniers trades (90 jours au plus)
  jeu_n: 30, jeu_t: 1.0,                     // pleine mise : au moins 30 trades et un t d'au moins 1
  demi_t: 0.3,                               // en dessous, retour à demi-mise
  observe_n: 15, observe_t: -1.0,            // observation : 15 trades et un t sous −1
  retour_n: 15,                              // retour : les 15 derniers trades gagnent, et la moyenne aussi
  lecon_n: 25, lecon_p: 0.02, lecon_b: 1000, lecon_ecart: 0.001, lecon_part: 0.5, lecon_couverture: 0.6, lecon_max: 4,
  lecon_leve_t: -1.0, lecon_leve_n: 10, lecon_controle_n: 15, lecon_fenetre_n: 400, lecon_fenetre_j: 180,
  mesures_voie: 420,                         // la mémoire d'Apolline : 420 trades par voie au plus
  creux: 0.5, mise_creux: 0.5,               // dans le creux : moitié de la mise
  ia_part_max: 0.02, ia_essai_j: 14, ia_essai_verdicts: 8, ia_essai_max_j: 30, ia_pause_j: 30, ia_budget_essai: 1, ia_budget: 3,
  relance_h: 24,
  revue_ms: 55 * 60000,
  temoin_capital: 1000,
  histoire_j: 90, histoire_sprint_j: 60, histoire_reessai_h: 6
};
const iso = (t) => new Date(t).toISOString();
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const r6 = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;
const fr = (x, d) => (Number(x) || 0).toFixed(d == null ? 2 : d).replace('.', ',');
const pc = (x, d) => (x > 0 ? '+' : x < 0 ? '−' : '') + fr(Math.abs(x) * 100, d == null ? 2 : d) + ' %';
const base = (p) => String(p || '').replace(/EUR$|USDC$|USDT$/, '');
const NOM_VOIE = { fond: 'la voie de fond', sprint: 'le sprint' };
const CODE_VOIE = { fond: 'f', sprint: 's' };

/* ── les conditions d'une entrée ── */
// les séances (en heure UTC) ; la page les dit en heure de Guadeloupe (UTC−4)
const SEANCES = [
  { de: 0, a: 7, nom: 'la séance asiatique', heures: '20 h à 3 h' },
  { de: 7, a: 13, nom: 'la séance européenne', heures: '3 h à 9 h' },
  { de: 13, a: 20, nom: 'la séance américaine', heures: '9 h à 16 h' },
  { de: 20, a: 24, nom: 'le creux du soir', heures: '16 h à 20 h' }
];
function seance(t) { const h = new Date(t).getUTCHours(); return Math.max(0, SEANCES.findIndex((s) => h >= s.de && h < s.a)); }
function weekend(t) { const d = new Date(t).getUTCDay(); return d === 0 || d === 6 ? 1 : 0; }
const REG = { haussier: 'h', neutre: 'n', baissier: 'b' };
const NIV = { aucune: 'a', seul: 's', recoupe: 'r', officiel: 'o' };
// Un trade mesuré : [t (s), voie, paire, régime, séance, week-end, chiffre américain (1, 0, −1 inconnu),
// mauvaise nouvelle (a, s, r, o, - inconnu), rendement net (×10 000), source (h : l'histoire rejouée, t : le témoin)]
const F = { t: 0, v: 1, p: 2, g: 3, s: 4, w: 5, m: 6, n: 7, r: 8, src: 9 };
const CLES = ['g', 's', 'w', 'm', 'n', 'p'];
function ligne(tr, src) {
  const t = Date.parse(tr.ouverte_le) || 0;
  const tg = tr.tags || {};
  return [Math.round(t / 1000), tr.voie === 'sprint' ? 's' : 'f', base(tr.paire), REG[tr.regime] || '-', seance(t), weekend(t),
    tg.m == null ? -1 : tg.m ? 1 : 0, NIV[tg.n] || '-', Math.round((Number(tr.pnl_pct) || 0) * 1e4), src];
}
// les conditions d'un candidat, au format d'une ligne
function conditions(voie, c) {
  const tg = c.tags || {};
  const t = c.t || Date.now();
  return [Math.round(t / 1000), CODE_VOIE[voie], base(c.paire), REG[c.regime] || '-', seance(t), weekend(t), tg.m == null ? -1 : tg.m ? 1 : 0, NIV[tg.n] || '-', 0, 'c'];
}
// Ce que la salle note à chaque entrée : un chiffre américain à moins d'une heure, la pire mauvaise nouvelle des 6 heures
function etiquettes(veille) {
  return ({ paire, t }) => ({
    m: veille ? (V.macroProche(veille, t, 60) ? 1 : 0) : null,
    n: veille ? ((V.nouvellesDe(veille, paire, t, 6) || {}).niveau || null) : null
  });
}
function texteCondition(cle, val) {
  if (cle === 'g') return 'en régime ' + ({ h: 'haussier', n: 'neutre', b: 'baissier' }[val] || val);
  if (cle === 's') { const s = SEANCES[val] || SEANCES[0]; return 'pendant ' + s.nom + ' (' + s.heures + ', heure de Guadeloupe)'; }
  if (cle === 'w') return val ? 'le week-end' : 'en semaine';
  if (cle === 'm') return val ? 'à moins d\'une heure d\'un chiffre américain' : 'loin des chiffres américains';
  if (cle === 'n') return ({ a: 'sans mauvaise nouvelle', s: 'après une rumeur négative (un titre d\'une seule rédaction)', r: 'après une mauvaise nouvelle recoupée', o: 'après une annonce négative de Binance' }[val] || '');
  if (cle === 'p') return 'sur ' + val;
  return '';
}
function texteLecon(l) { return (l.voie === 'sprint' ? 'plus de sprint ' : 'plus d\'achat de fond ') + texteCondition(l.cle, l.val); }

/* ── la mesure ── */
function stats(xs) {
  const n = xs.length;
  if (!n) return { n: 0, moy: 0, et: 0, t: 0, gagnantes: 0 };
  const moy = xs.reduce((a, b) => a + b, 0) / n;
  const et = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - moy) * (b - moy), 0) / (n - 1)) : 0;
  return { n, moy, et, t: n > 1 && et > 0 ? moy / (et / Math.sqrt(n)) : 0, gagnantes: xs.filter((x) => x > 0).length };
}
const ret = (x) => x[F.r] / 1e4;
// les derniers trades d'une voie (dans l'ordre du temps), sans ceux qu'une condition écarte
function fenetre(p, v, t, n, jours, exclure) {
  const lim = t / 1000 - jours * 86400;
  const out = [];
  for (let k = p.mesures.length - 1; k >= 0 && out.length < n; k--) {
    const x = p.mesures[k];
    if (x[F.v] !== v || x[F.t] < lim) continue;
    if (exclure && exclure(x)) continue;
    out.push(x);
  }
  return out.reverse();
}
const mesure = (s) => ({ n: s.n, moy: r6(s.moy), t: r2(s.t), reussite: s.n ? r2(s.gagnantes / s.n) : null });

/* ── l'état d'Apolline dans la salle ── */
function nouveau(t, o) {
  o = o || {};
  return {
    v: VERSION, actif: o.actif !== false, depuis: iso(t), revue_le: null,
    voies: {
      fond: { etat: 'demi', depuis: iso(t), raison: 'pas encore de mesure : demi-mise le temps de juger', mesure: null },
      sprint: { etat: 'observation', depuis: iso(t), raison: 'pas encore de mesure : le témoin le joue d\'abord sur papier', mesure: null }
    },
    mesures: [], lecons: [], vivant: { fond: [], sprint: [] },
    ia: { etat: null, depuis: null }, mise: { facteur: 1, depuis: iso(t), raison: null, relance: null },
    histoire: null, temoin: null, decisions: [], reel: null
  };
}
function assurer(etat, t) {
  if (!etat.pilote) {
    etat.pilote = nouveau(t);
    dire(etat, t, 'Apolline prend les commandes : elle règle les paires, le rythme, les voies, le stratège IA et la taille des mises. Ton profil (' + R.profilDe(etat.profil).nom.toLowerCase() + ') reste le plafond du risque.');
  }
  const p = etat.pilote;
  p.mesures = p.mesures || []; p.lecons = p.lecons || []; p.decisions = p.decisions || [];
  p.vivant = p.vivant || { fond: [], sprint: [] }; p.ia = p.ia || { etat: null }; p.mise = p.mise || { facteur: 1 };
  return p;
}
// une décision d'Apolline : dans son carnet (le panneau) et dans le journal de la salle
function dire(etat, t, texte, extra) {
  const p = etat.pilote;
  p.decisions = [Object.assign({ t: iso(t), texte }, extra || {})].concat(p.decisions || []).slice(0, 40);
  MO.noter(etat, t, 'pilote', 'Apolline : ' + texte);
}

// Une copie de la salle, toujours en simulation : l'ombre (la salle sans l'IA) ou le témoin (toutes les voies, sans rien)
function nouvelleCopie(etat, t, o) {
  o = o || {};
  const c = MO.nouvelEtat({ capital: o.capital || etat.capital_actuel || etat.capital_depart, profil: etat.profil, paires: etat.paires, meneur: etat.meneur, mode: 'simulation', t });
  c.journal = [];
  delete c.memoire;
  return { depuis: iso(t), capital_depart: c.capital_depart, etat: c };
}

/* ── au début de chaque passage : ce qui se règle tout de suite ── */
// o : { paires (les paires liquides), audace (les volatiles du profil Audacieux), rythmes }
function regler(etat, t, o) {
  o = o || {};
  const p = assurer(etat, t);
  if (!p.actif) { etat.apprend_ailleurs = false; return p; }
  etat.apprend_ailleurs = true;
  // les paires : les huit plus échangées en euros (et les deux volatiles en Audacieux) ; celles que Louis a ajoutées restent
  const voulues = (o.paires || []).concat(etat.profil === 'audacieux' ? (o.audace || []) : []);
  const ajout = voulues.filter((x) => (etat.paires || []).indexOf(x) < 0);
  if (ajout.length) {
    const avant = (etat.paires || []).length;
    etat.paires = (etat.paires || []).concat(ajout);
    dire(etat, t, 'Elle suit ' + etat.paires.length + ' paires au lieu de ' + avant + ' (' + ajout.map(base).join(', ') + ' ajoutées) : plus de choix pour les bureaux, et Héloïse juge ' + fr(etat.paires.length / Math.max(1, avant), 1) + ' fois plus d\'avis par heure.');
  }
  // le sprint joue s'il n'est pas en observation ; le rythme le suit (chaque minute quand il joue, sinon toutes les 5)
  const sprintJoue = p.voies.sprint.etat !== 'observation';
  etat.sprint = sprintJoue;
  const rythme = sprintJoue ? 'minute' : 'heure';
  if (etat.rythme !== rythme) {
    const avant = etat.rythme || 'heure';
    etat.rythme = rythme;
    if (avant !== rythme) dire(etat, t, rythme === 'minute' ? 'Rythme : chaque minute, le temps que le sprint joue (il se décide à la minute).' : 'Rythme : toutes les 5 minutes. Le sprint ne joue pas : le calcul coûte trois fois moins.');
  }
  // après le disjoncteur, en simulation : la salle repart seule au bout de 24 heures, à demi-mise
  const pr = etat.protections;
  if (pr && pr.arret && etat.mode !== 'reel' && t - (Date.parse(pr.arret.le) || t) >= PL.relance_h * H) {
    const raison = pr.arret.raison;
    Object.assign(pr, { arret: null, pause_jusqu: null, raison: null, stops: [] });
    etat.pic = etat.capital_actuel;
    etat.actif = true;
    p.mise = { facteur: PL.mise_creux, depuis: iso(t), raison: 'relance', relance: etat.capital_actuel };
    dire(etat, t, 'Relance de la simulation 24 heures après le disjoncteur (' + raison + '), à demi-mise : la mise revient entière quand le capital a repris 5 %.');
  }
  // le témoin
  if (!p.temoin || !p.temoin.etat) {
    p.temoin = nouvelleCopie(etat, t, { capital: PL.temoin_capital });
    dire(etat, t, 'Le témoin démarre : une copie de la salle avec ' + String(PL.temoin_capital).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + ' € fictifs, qui joue toutes les voies sans filtre ni IA. C\'est sur lui qu\'elle mesure ce qui marche.');
  }
  return p;
}

/* ── ce que la salle applique ── */
// le filtre : la raison de ne pas entrer (voie en observation, leçon), ou null
function filtre(etat) {
  const p = etat.pilote;
  if (!p || !p.actif) return null;
  return (voie, c) => {
    const vo = p.voies[voie];
    if (vo && vo.etat === 'observation') return (voie === 'sprint' ? 'le sprint' : 'la voie de fond') + ' est en observation : Apolline ne le joue que sur papier';
    const x = conditions(voie, c);
    const l = p.lecons.find((y) => y.etat === 'active' && y.voie === voie && x[F[y.cle]] === y.val);
    return l ? 'leçon d\'Apolline : ' + texteLecon(l) : null;
  };
}
// la part de la mise : la voie (1 ou 0,5) et le creux (1 ou 0,5)
function facteur(etat, voie) {
  const p = etat.pilote;
  if (!p || !p.actif) return 1;
  const v = p.voies[voie] && p.voies[voie].etat === 'demi' ? 0.5 : 1;
  return v * (p.mise && p.mise.facteur > 0 ? p.mise.facteur : 1);
}

/* ── apprendre ── */
// les trades fermés du témoin (ou de l'histoire) : Apolline les range, Héloïse apprend de ceux de fond
function apprendre(etat, trades, src) {
  const p = etat.pilote;
  if (!p) return 0;
  const neufs = (trades || []).filter((x) => x && x.ouverte_le);
  neufs.forEach((x) => { p.mesures.push(ligne(x, src || 't')); });
  if (src !== 'h') neufs.filter((x) => x.voie !== 'sprint').forEach((x) => { etat.memoire = M.apprendre(etat.memoire, x.conviction || 0, x.r || 0); });
  ranger(p);
  return neufs.length;
}
function ranger(p) {
  p.mesures.sort((a, b) => a[F.t] - b[F.t]);
  ['f', 's'].forEach((v) => {
    const de = p.mesures.filter((x) => x[F.v] === v);
    if (de.length > PL.mesures_voie) { const trop = new Set(de.slice(0, de.length - PL.mesures_voie)); p.mesures = p.mesures.filter((x) => !trop.has(x)); }
  });
}
// les trades de la salle elle-même : en réel, une voie qui fait nettement moins bien que le témoin s'arrête
function vivre(etat, trades) {
  const p = etat.pilote;
  if (!p) return;
  (trades || []).filter(Boolean).forEach((x) => {
    const v = x.voie === 'sprint' ? 'sprint' : 'fond';
    p.vivant[v] = (p.vivant[v] || []).concat([Math.round((Number(x.pnl_pct) || 0) * 1e4)]).slice(-20);
  });
}

/* ── la revue de l'heure ── */
function revue(etat, t, o) {
  o = o || {};
  const p = assurer(etat, t);
  if (!p.actif) return p;
  p.revue_le = iso(t);
  chercherLecons(etat, p, t);
  ['fond', 'sprint'].forEach((v) => jugerVoie(etat, p, v, t));
  jugerMise(etat, p, t);
  jugerIA(etat, p, t, o);
  p.reel = pretReel(etat, t);
  return p;
}

function jugerVoie(etat, p, voie, t) {
  const v = CODE_VOIE[voie];
  const actives = p.lecons.filter((l) => l.etat === 'active' && l.voie === voie);
  const ecartee = (x) => actives.some((l) => x[F[l.cle]] === l.val);
  const w = fenetre(p, v, t, PL.fenetre_n, PL.fenetre_j, ecartee);
  const st = stats(w.map(ret));
  const rec = stats(w.slice(-PL.retour_n).map(ret));
  const vo = p.voies[voie];
  vo.mesure = Object.assign(mesure(st), { recents: rec.n ? r6(rec.moy) : null, temoin: w.filter((x) => x[F.src] === 't').length });
  const dit = 'moyenne ' + pc(st.moy) + ' par trade, frais compris, sur ' + st.n + ' trades (t = ' + fr(st.t) + ')';
  let etatNeuf = vo.etat, raison = null;
  // en réel : une voie dont les 12 derniers trades de la salle perdent plus de 0,5 % en moyenne s'arrête
  const vivant = (p.vivant[voie] || []).slice(-12);
  const vivantMoy = vivant.length >= 12 ? vivant.reduce((a, b) => a + b, 0) / vivant.length / 1e4 : null;
  if (etat.mode === 'reel' && vivantMoy != null && vivantMoy < -0.005 && vo.etat !== 'observation') {
    etatNeuf = 'observation'; raison = 'en réel, ses 12 derniers trades perdent ' + pc(vivantMoy) + ' en moyenne : moins bien que le témoin, elle passe sur papier';
  } else if (vo.etat === 'observation') {
    if (st.n >= PL.observe_n && rec.n >= PL.retour_n && rec.moy > 0 && st.moy > 0) { etatNeuf = 'demi'; raison = 'ses ' + PL.retour_n + ' derniers trades gagnent (' + pc(rec.moy) + ' en moyenne) : retour en jeu à demi-mise, ' + dit; }
  } else if (st.n >= PL.observe_n && st.t <= PL.observe_t) {
    etatNeuf = 'observation'; raison = 'elle perd : ' + dit + '. Le témoin continue de la jouer sur papier';
  } else if (vo.etat === 'demi' && st.n >= PL.jeu_n && st.t >= PL.jeu_t) {
    etatNeuf = 'jeu'; raison = 'elle gagne de façon solide : ' + dit;
  } else if (vo.etat === 'jeu' && st.t < PL.demi_t) {
    etatNeuf = 'demi'; raison = 'le gain n\'est plus assez sûr : ' + dit;
  }
  if (etatNeuf !== vo.etat) {
    const MOTS = { jeu: 'en jeu, pleine mise', demi: 'en jeu à demi-mise', observation: 'en observation' };
    vo.etat = etatNeuf; vo.depuis = iso(t); vo.raison = raison;
    dire(etat, t, (voie === 'sprint' ? 'Le sprint' : 'La voie de fond') + ' passe ' + MOTS[etatNeuf] + ' : ' + raison + '.', { voie });
  }
}

function chercherLecons(etat, p, t) {
  ['fond', 'sprint'].forEach((voie) => {
    const v = CODE_VOIE[voie];
    const w = fenetre(p, v, t, PL.lecon_fenetre_n, PL.lecon_fenetre_j);
    const tous = stats(w.map(ret));
    // d'abord, les leçons que le témoin dément
    p.lecons.filter((l) => l.etat === 'active' && l.voie === voie).forEach((l) => {
      const dans = w.filter((x) => x[F[l.cle]] === l.val), hors = w.filter((x) => x[F[l.cle]] !== l.val);
      const sd = stats(dans.map(ret)), sh = stats(hors.map(ret));
      const depuis = (Date.parse(l.nee_le) || t) / 1000;
      const ctrl = stats(dans.filter((x) => x[F.t] >= depuis && x[F.src] === 't').map(ret));
      l.suivi = mesure(sd); l.ailleurs = r6(sh.moy); l.controle = mesure(ctrl);
      let raison = null;
      if (ctrl.n >= PL.lecon_controle_n && ctrl.moy >= sh.moy) raison = 'le témoin y a joué ' + ctrl.n + ' fois depuis : ' + pc(ctrl.moy) + ' en moyenne, pas moins bien qu\'ailleurs';
      else if (sd.n >= PL.lecon_leve_n && (sd.t > PL.lecon_leve_t || sd.moy >= sh.moy)) raison = 'sur les derniers trades, la perte n\'est plus nette (' + pc(sd.moy) + ' sur ' + sd.n + ', t = ' + fr(sd.t) + ')';
      else if (sd.n < PL.lecon_leve_n && t - (Date.parse(l.nee_le) || t) > PL.lecon_fenetre_j * J) raison = 'plus assez de trades pour la tenir';
      if (raison) {
        l.etat = 'levee'; l.levee_le = iso(t); l.raison_levee = raison;
        dire(etat, t, 'Leçon levée (' + texteLecon(l) + ') : ' + raison + '. La salle y retourne.', { voie });
      }
    });
    // puis, au plus une nouvelle leçon par revue : la plus nette, si le hasard ne l'explique pas
    const actives = p.lecons.filter((l) => l.etat === 'active' && l.voie === voie);
    if (actives.length >= PL.lecon_max || w.length < PL.lecon_n * 2) return;
    const couverte = (x) => actives.some((l) => x[F[l.cle]] === l.val);
    const rets = w.map(ret), N = rets.length, moy = tous.moy, et = tous.et;
    if (!(et > 0)) return;
    // toutes les conditions essayées (assez de trades, pas plus de la moitié), avec la liste de leurs trades. Une leçon
    // levée ne renaît que sur des trades venus après : ceux d'avant, le témoin les a démentis
    const cands = [];
    CLES.forEach((cle) => {
      Array.from(new Set(w.map((x) => x[F[cle]]))).filter((x) => x !== '-' && x !== -1).forEach((val) => {
        if (actives.some((l) => l.cle === cle && l.val === val)) return;
        const levee = p.lecons.find((l) => l.etat !== 'active' && l.voie === voie && l.cle === cle && l.val === val);
        const apres = levee ? (Date.parse(levee.levee_le) || 0) / 1000 : 0;
        const idx = [];
        w.forEach((x, i) => { if (x[F[cle]] === val && x[F.t] >= apres) idx.push(i); });
        if (idx.length < PL.lecon_n || idx.length > N * PL.lecon_part) return;
        cands.push({ cle, val, idx, k: Math.sqrt(1 / idx.length - 1 / N) });
      });
    });
    if (!cands.length) return;
    const z = (c, r) => { let somme = 0; for (const i of c.idx) somme += r[i]; return (somme / c.idx.length - moy) / (et * c.k); };
    let meilleure = null;
    cands.forEach((c) => {
      const dans = c.idx.map((i) => rets[i]);
      const sd = stats(dans), sh = stats(rets.filter((x, i) => c.idx.indexOf(i) < 0));
      c.z = z(c, rets);
      // une vraie perte, plus forte qu'ailleurs, et jamais plus de 60 % des trades écartés : une voie qui perd partout se
      // met en observation, pas en règles
      if (!(sd.moy < 0 && sd.moy < sh.moy - PL.lecon_ecart)) return;
      if (w.filter((x, i) => couverte(x) || c.idx.indexOf(i) >= 0).length > N * PL.lecon_couverture) return;
      if (!meilleure || c.z < meilleure.c.z) meilleure = { c, sd, sh };
    });
    if (!meilleure) return;
    // la permutation : les rendements mélangés entre les trades, la pire condition du hasard à chaque fois (Westfall et
    // Young) ; la graine vient des trades eux-mêmes, la même fenêtre donne toujours le même verdict
    let graine = w.reduce((a, x) => (a * 31 + x[F.t]) % 2147483647, 7) || 7;
    const alea = () => (graine = graine * 48271 % 2147483647) / 2147483647;
    const melange = rets.slice();
    let pire = 0;
    for (let b = 0; b < PL.lecon_b; b++) {
      for (let i = N - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); const x = melange[i]; melange[i] = melange[j]; melange[j] = x; }
      let min = Infinity;
      for (const c of cands) { const v = z(c, melange); if (v < min) min = v; }
      if (min <= meilleure.c.z) pire++;
    }
    const hasard = (pire + 1) / (PL.lecon_b + 1);
    meilleure.hasard = hasard;
    if (hasard > PL.lecon_p) { p.essais = { le: iso(t), voie, condition: texteCondition(meilleure.c.cle, meilleure.c.val), hasard: r6(hasard), n: meilleure.sd.n, moy: r6(meilleure.sd.moy) }; meilleure = null; }
    if (meilleure) {
      const m = meilleure, c = m.c;
      const l = { id: 'L' + Math.round(t / 1000).toString(36) + v + c.cle, voie, cle: c.cle, val: c.val, nee_le: iso(t), etat: 'active',
        preuve: Object.assign(mesure(m.sd), { hasard: r6(m.hasard), conditions: cands.length, ailleurs: r6(m.sh.moy), tous: r6(tous.moy), histoire: w.filter((x) => x[F[c.cle]] === c.val && x[F.src] === 'h').length }) };
      l.suivi = l.preuve; l.controle = { n: 0, moy: 0, t: 0, reussite: null };
      p.lecons.unshift(l);
      p.lecons = p.lecons.filter((x, i) => x.etat === 'active' || i < 12);
      dire(etat, t, 'Leçon apprise : ' + texteLecon(l) + '. Sur ' + m.sd.n + ' trades, ' + pc(m.sd.moy) + ' en moyenne, contre ' + pc(m.sh.moy) + ' le reste du temps ; le hasard ne ferait aussi mal que ' + fr(m.hasard * 100, 1) + ' fois sur 100, toutes les ' + cands.length + ' conditions essayées comptées. Le témoin continue d\'y entrer pour vérifier.', { voie });
    }
  });
}

function jugerMise(etat, p, t) {
  const P = R.profilDe(etat.profil);
  const m = p.mise;
  const baisse = etat.pic > 0 && etat.capital_actuel > 0 ? 1 - etat.capital_actuel / etat.pic : 0;
  if (m.facteur < 1) {
    const rendue = m.relance ? etat.capital_actuel >= m.relance * 1.05 : baisse < P.dd_pause / 4;
    if (rendue) {
      Object.assign(m, { facteur: 1, depuis: iso(t), raison: null, relance: null });
      dire(etat, t, 'Mise rendue entière : ' + (baisse > 0.001 ? 'la baisse n\'est plus que de ' + pc(-baisse, 1) + ' depuis le plus haut.' : 'la salle a repris.'));
    }
  } else if (baisse >= P.dd_pause * PL.creux) {
    Object.assign(m, { facteur: PL.mise_creux, depuis: iso(t), raison: 'creux', relance: null });
    dire(etat, t, 'Mise divisée par deux : la salle est à ' + pc(-baisse, 1) + ' de son plus haut, plus de la moitié du seuil de pause de Garance (' + Math.round(P.dd_pause * 100) + ' %). Elle revient entière quand la baisse repasse sous ' + Math.round(P.dd_pause * 25) + ' %.');
  }
}

// La facture de l'IA tenable ? Haiku, appelé à la demande (le point de chaque heure et les achats proposés)
function seuilIA(etat) {
  const eurusd = (etat.ia && etat.ia.eurusd) || 1.1;
  const cout = ST.reperes(eurusd).haiku.demande;
  return { cout_mois_eur: cout, capital_min: Math.ceil(cout / PL.ia_part_max) };
}
function jugerIA(etat, p, t, o) {
  const x = etat.ia || null;
  const ia = p.ia;
  const s = seuilIA(etat);
  const cap = etat.capital_actuel || 0;
  const cle = o.cle != null ? !!o.cle : !!process.env.ANTHROPIC_API_KEY;
  const eurDe = (usd) => usd / ((x && x.eurusd) || 1.1);
  const changer = (etatIA, texte) => { const avant = ia.etat; ia.etat = etatIA; ia.depuis = iso(t); ia.texte = texte; if (avant !== etatIA) dire(etat, t, texte); };
  const eteindre = () => { if (x && x.actif) x.actif = false; etat.ombre = null; };
  const joue = ['fond', 'sprint'].some((v) => p.voies[v].etat !== 'observation');
  if (ia.etat === 'essai' && x && x.actif) {
    const jours = (t - Date.parse(ia.essai.debut)) / J;
    const verdicts = (x.verdicts || []).filter((v) => Date.parse(v.t) >= Date.parse(ia.essai.debut)).length;
    if ((jours >= PL.ia_essai_j && verdicts >= PL.ia_essai_verdicts) || jours >= PL.ia_essai_max_j) {
      const ombre = etat.ombre && etat.ombre.etat;
      const apport = ombre ? cap - ombre.capital_actuel : 0;
      const cout = r2(eurDe((x.cout_total_usd || 0) - (ia.essai.cout0_usd || 0)));
      ia.bilan = { jours: Math.round(jours), verdicts, apport_eur: r2(apport), cout_eur: cout };
      if (verdicts >= 3 && apport - cout > 0) {
        x.budget_eur = PL.ia_budget;
        ia.garde = { debut: iso(t), cout0_usd: x.cout_total_usd || 0, ecart0: r2(apport) };
        changer('gardee', 'Stratège IA gardé après ' + Math.round(jours) + ' jours d\'essai : il a rapporté ' + fr(apport) + ' € de plus que l\'ombre pour ' + fr(cout) + ' € de facture. Budget : ' + PL.ia_budget + ' € par mois.');
      } else {
        eteindre();
        ia.retente = iso(t + PL.ia_pause_j * J);
        changer('coupee', 'Stratège IA coupé après ' + Math.round(jours) + ' jours d\'essai : ' + (verdicts < 3 ? 'trop peu d\'achats à juger (' + verdicts + ')' : 'il a rapporté ' + fr(apport) + ' € face à l\'ombre pour ' + fr(cout) + ' € de facture') + '. Nouvel essai dans ' + PL.ia_pause_j + ' jours.');
      }
    }
    return;
  }
  if (ia.etat === 'gardee' && x && x.actif) {
    // chaque mois, il doit encore rapporter plus qu'il ne coûte
    if (ia.garde && t - Date.parse(ia.garde.debut) >= 30 * J) {
      const ombre = etat.ombre && etat.ombre.etat;
      const apport = (ombre ? cap - ombre.capital_actuel : 0) - (ia.garde.ecart0 || 0);
      const cout = r2(eurDe((x.cout_total_usd || 0) - (ia.garde.cout0_usd || 0)));
      if (apport - cout > 0) ia.garde = { debut: iso(t), cout0_usd: x.cout_total_usd || 0, ecart0: r2(ombre ? cap - ombre.capital_actuel : 0) };
      else { eteindre(); ia.retente = iso(t + PL.ia_pause_j * J); changer('coupee', 'Stratège IA coupé : ce mois-ci, il a rapporté ' + fr(apport) + ' € face à l\'ombre pour ' + fr(cout) + ' € de facture. Nouvel essai dans ' + PL.ia_pause_j + ' jours.'); }
    }
    return;
  }
  if (!cle) { eteindre(); changer('sans_cle', 'Stratège IA laissé de côté : la clé Anthropic n\'est pas dans les variables de Vercel.'); return; }
  if (ia.etat === 'coupee' && ia.retente && t < Date.parse(ia.retente)) { eteindre(); return; }
  if (cap < s.capital_min) {
    eteindre();
    changer('trop_cher', 'Stratège IA laissé de côté : il coûterait environ ' + fr(s.cout_mois_eur) + ' € par mois, soit ' + fr(s.cout_mois_eur / Math.max(cap, 0.01) * 100, 0) + ' % du capital. Elle le branchera seule pour un essai dès ' + s.capital_min + ' € de capital.');
    return;
  }
  if (!joue) { eteindre(); changer('attente', 'Stratège IA en attente : aucune voie ne joue, il n\'aurait rien à juger.'); return; }
  // l'essai : 14 jours au moins, 8 achats jugés, contre l'ombre (la même salle sans IA)
  const garder = x ? { cout_total_usd: x.cout_total_usd || 0, appels_total: x.appels_total || 0, mois: x.mois, cout_mois_usd: x.cout_mois_usd || 0, appels_mois: x.appels_mois || 0, eurusd: x.eurusd, eurusd_le: x.eurusd_le, refus: x.refus || 0 } : {};
  etat.ia = Object.assign(ST.nouvelle({ actif: true, modele: 'haiku', budget_eur: PL.ia_budget_essai, t }), garder);
  etat.ombre = nouvelleCopie(etat, t);
  ia.essai = { debut: iso(t), cout0_usd: etat.ia.cout_total_usd || 0 };
  changer('essai', 'Stratège IA branché pour un essai de ' + PL.ia_essai_j + ' jours (budget ' + PL.ia_budget_essai + ' € par mois) : il reste s\'il fait gagner plus que l\'ombre, la même salle sans lui, de quoi payer sa facture.');
}

// Le réel : les critères de la tour avant d'y penser (des faits, pas un conseil)
function pretReel(etat, t) {
  if (etat.mode === 'reel') return null;
  const jours = Math.max(0, (t - (Date.parse(etat.demarre_le) || t)) / J);
  const s = etat.stats || {};
  const gain = (etat.capital_actuel || 0) - MO.mise(etat);
  const criteres = [
    { ok: jours >= 30, texte: Math.floor(jours) + ' jour' + (Math.floor(jours) > 1 ? 's' : '') + ' de simulation sur 30' },
    { ok: (s.positions || 0) >= 40, texte: (s.positions || 0) + ' trade' + ((s.positions || 0) > 1 ? 's' : '') + ' fermé' + ((s.positions || 0) > 1 ? 's' : '') + ' sur 40' },
    { ok: gain > 0, texte: 'gain net de ' + (gain >= 0 ? '+' : '−') + fr(Math.abs(gain)) + ' €, frais compris' }
  ];
  return { atteints: criteres.every((c) => c.ok), criteres };
}

/* ── l'histoire rejouée : 90 jours de fond, 30 jours de sprint ── */
function histoireDue(p, t) {
  if (!p || !p.actif) return false;
  const h = p.histoire;
  if (!h) return true;
  if (h.erreur) return t - (Date.parse(h.essai_le) || 0) >= PL.histoire_reessai_h * H;
  return h.v !== VERSION;
}
async function rejouer(etat, t, o) {
  o = o || {};
  const p = assurer(etat, t);
  const paires = (o.paires || etat.paires || []).filter((x) => !etat.regles || !etat.regles[x] || etat.regles[x].statut === 'TRADING');
  const d0 = Date.now();
  try {
    const heures = PL.histoire_j * 24 + 260 + 240;
    // une paire qui ne répond pas n'empêche pas les autres
    const s1 = {};
    await Promise.all(paires.map(async (x) => { try { s1[x] = await BN.historique(x, heures, '1h'); } catch (e) { /* sans elle */ } }));
    const meneur = s1[etat.meneur] && s1[etat.meneur].length > 300 ? etat.meneur : Object.keys(s1).find((x) => s1[x].length > 300);
    if (!meneur) throw new Error('pas assez de bougies d\'une heure');
    const fond = BANC.lancer(s1, { capital: PL.temoin_capital, profil: etat.profil, rodage_h: 240, regles: etat.regles || {}, meneur, atr: '4h' });
    const s5 = {};
    await Promise.all(paires.slice(0, 10).map(async (x) => { try { s5[x] = await BN.historique(x, PL.histoire_sprint_j * 288 + 320, '5m'); } catch (e) { /* sans elle */ } }));
    let sprint = { trades: [], mesures: null };
    try { sprint = BANC.lancerSprint(s5, { capital: PL.temoin_capital, profil: etat.profil, regles: etat.regles || {}, meneur }); } catch (e) { /* pas assez de bougies de 5 minutes : le témoin mesurera en direct */ }
    p.mesures = p.mesures.filter((x) => x[F.src] !== 'h');
    apprendre(etat, fond.trades.concat(sprint.trades), 'h');
    // Héloïse part avec trois mois d'avis jugés, si elle n'a presque rien vu encore
    const mh = fond.etat.memoire;
    let heloise = false;
    if (mh && (!etat.memoire || (etat.memoire.jugees || 0) < 48)) {
      etat.memoire = Object.assign(M.neuve(), { ic: mh.ic, poids: mh.poids, calibration: mh.calibration, recents: mh.recents, seuil_plus: mh.seuil_plus || 0, jugees: mh.jugees || 0, instantanes: (etat.memoire && etat.memoire.instantanes) || [] });
      heloise = true;
    }
    const sf = stats(fond.trades.map((x) => x.pnl_pct || 0)), ss = stats(sprint.trades.map((x) => x.pnl_pct || 0));
    p.histoire = { le: iso(t), v: VERSION, jours_fond: PL.histoire_j, jours_sprint: PL.histoire_sprint_j, fond: mesure(sf), sprint: mesure(ss), heloise: heloise ? (mh.jugees || 0) : 0, duree_ms: Date.now() - d0 };
    const bilan = (st, nom, j) => (st.n ? st.n + ' ' + nom + (st.n > 1 ? 's' : '') + ' sur ' + j + ' jours (' + pc(st.moy) + ' en moyenne, frais compris)' : 'aucun ' + nom + ' sur ' + j + ' jours');
    dire(etat, t, 'Histoire rejouée : ' + bilan(sf, 'trade de fond', PL.histoire_j).replace('trade de fonds', 'trades de fond') + ', ' + bilan(ss, 'sprint', PL.histoire_sprint_j) + '.' + (heloise ? ' Héloïse part avec ' + (mh.jugees || 0) + ' heures d\'avis jugés.' : ''));
    revue(etat, t, o);
    return p.histoire;
  } catch (e) {
    p.histoire = { erreur: String(e && e.message ? e.message : e).slice(0, 200), essai_le: iso(t) };
    return p.histoire;
  }
}

/* ── allumer, éteindre ── */
function basculer(etat, on, t) {
  const p = assurer(etat, t);
  if (!!p.actif === !!on) return p;
  p.actif = !!on;
  if (on) { p.revue_le = null; dire(etat, t, 'Apolline reprend les commandes.'); } else {
    etat.apprend_ailleurs = false;
    p.temoin = null;
    MO.noter(etat, t, 'pilote', 'Louis coupe la pilote : il règle la salle à la main. Elle garde ce qu\'elle a appris.');
  }
  return p;
}

/* ── ce que la page reçoit ── */
function vue(etat) {
  const p = etat && etat.pilote;
  if (!p) return null;
  const tem = p.temoin && p.temoin.etat;
  const ch = (etat.chasse && etat.chasse.cumul) || null;
  const s = seuilIA(etat);
  const ensemble = (v) => { const de = p.mesures.filter((x) => x[F.v] === v); return { n: de.length, histoire: de.filter((x) => x[F.src] === 'h').length, temoin: de.filter((x) => x[F.src] === 't').length }; };
  return {
    actif: !!p.actif, depuis: p.depuis, revue_le: p.revue_le,
    voies: Object.fromEntries(['fond', 'sprint'].map((v) => [v, Object.assign({}, p.voies[v], { facteur: facteur(etat, v) })])),
    chasse: { n: ch ? ch.n : 0, moyenne: ch && ch.n ? r6(ch.somme / ch.n) : null, seuil: 50 },
    ia: Object.assign({ etat: p.ia.etat, texte: p.ia.texte || null, retente: p.ia.retente || null, bilan: p.ia.bilan || null, essai: p.ia.essai || null }, s),
    mise: { facteur: p.mise.facteur, raison: p.mise.raison, depuis: p.mise.depuis },
    lecons: p.lecons.filter((l) => l.etat === 'active').concat(p.lecons.filter((l) => l.etat !== 'active').slice(0, 4)).map((l) => ({ id: l.id, voie: l.voie, etat: l.etat, texte: texteLecon(l), condition: texteCondition(l.cle, l.val), nee_le: l.nee_le, levee_le: l.levee_le || null, raison_levee: l.raison_levee || null, preuve: l.preuve, suivi: l.suivi || null, controle: l.controle || null })),
    decisions: p.decisions.slice(0, 14),
    histoire: p.histoire || null,
    mesures: { fond: ensemble('f'), sprint: ensemble('s') },
    temoin: tem ? { depuis: p.temoin.depuis, capital: r2(tem.capital_actuel), positions: (tem.positions || []).length, fermes: (tem.stats || {}).positions || 0 } : null,
    reel: p.reel || pretReel(etat, Date.now()),
    essais: p.essais || null,
    regles: { fenetre_n: PL.fenetre_n, jeu_n: PL.jeu_n, observe_n: PL.observe_n, retour_n: PL.retour_n, lecon_n: PL.lecon_n, lecon_p: PL.lecon_p, ia_part_max: PL.ia_part_max, ia_essai_j: PL.ia_essai_j, temoin_capital: PL.temoin_capital }
  };
}

module.exports = { VERSION, PL, SEANCES, F, nouveau, assurer, regler, filtre, facteur, etiquettes, apprendre, vivre, revue, rejouer, histoireDue, basculer, vue, nouvelleCopie, stats, ligne, conditions, texteLecon, texteCondition, seuilIA, pretReel, dire };
