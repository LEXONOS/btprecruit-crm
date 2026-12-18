// L'API de la Bourse (/bourse), la salle des marchés de la tour.
// Même compte et même session que le studio et le Comptoir (cookie __Host-studio), ouverte au compte de Louis (ou à
// un compte où reglages.bourse vaut true). Tout se décide ici, côté tour : la page ne voit jamais une clé, et un ordre
// réel ne part que du serveur. Le passage régulier (cron Vercel, CRON_SECRET) fait tourner chaque salle toutes les
// 5 minutes ; la page en demande un de plus quand elle regarde (au plus un par minute).
'use strict';
const A = require('../lib/acces');
const C = require('../lib/createurs');
const AC = require('../lib/createurs/acces');
const SEC = require('../lib/createurs/secret');
const K = require('../lib/bourse');
const MO = require('../lib/bourse/moteur');
const M = require('../lib/bourse/memoire');
const R = require('../lib/bourse/risque');
const BN = require('../lib/bourse/binance');
const P = require('../lib/bourse/passage');
const BANC = require('../lib/bourse/banc');
const V = require('../lib/bourse/veille');
const ST = require('../lib/bourse/stratege');
const SAV = require('../lib/bourse/savoir');
const SP = require('../lib/bourse/sprint');
const PI = require('../lib/bourse/pilote');
const { open } = require('../lib/db');
const { court } = require('../lib/util');

const iso = () => new Date().toISOString();
const json = (res, code, obj) => A.repondre(res, code, obj);
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
const H = 3600000;

function corps(req) {
  let b = req.body;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
async function maSalle(db, c) { return db.one('hq_bourse', { eq: { createur_id: c.id } }); }
// la veille telle que la page la montre : l'état (dérivés, peur, calendrier, santé des sources) et les derniers titres
function veillePage(v) {
  if (!v) return null;
  const t = Date.now();
  return {
    le: v.le, peur: v.peur, derives: v.derives, derives_le: v.derives_le, sources: v.sources,
    macro: (v.macro || []).filter((m) => Date.parse(m.le) >= t - 2 * H).slice(0, 8),
    items: (v.items || []).slice(0, 40).map((x) => ({ source: x.source, genre: x.genre, titre: x.titre, lien: x.lien, paires: x.paires || [], ton: x.ton, poids: x.poids, le: x.publie_le, grave: !!(x.donnees && x.donnees.grave), mots: (x.donnees && x.donnees.mots) || [], recoupement: V.recoupement(v.items, x) }))
  };
}
async function vueDe(db, c, ligne) { const v = await V.contexte(db).catch(() => null); return K.vue(ligne, { cle: K.cleVue(c), veille: veillePage(v) }); }
// Les réglages du rythme, du sprint et du stratège IA, partagés par l'ouverture et les réglages
function reglerCerveau(etat, e, t) {
  if (e.pilote != null) PI.basculer(etat, e.pilote === true || e.pilote === 'oui' || e.pilote === 'on', t);
  // la pilote aux commandes : le rythme, le sprint et le stratège IA sont à elle (le profil reste à Louis)
  if (etat.pilote && etat.pilote.actif) return null;
  const avant = { rythme: etat.rythme || 'heure', sprint: !!etat.sprint, ia: etat.ia ? { actif: etat.ia.actif, modele: etat.ia.modele, budget: etat.ia.budget_eur } : null };
  if (e.rythme && K.RYTHMES[e.rythme]) etat.rythme = e.rythme;
  if (e.sprint != null) etat.sprint = e.sprint === true || e.sprint === 'oui' || e.sprint === 'on';
  if (e.ia != null || e.ia_modele || e.ia_budget != null) {
    const x = ST.ia(etat);
    if (e.ia != null) {
      const on = e.ia === true || e.ia === 'oui' || e.ia === 'on';
      if (on && !x.actif) { x.actif = true; x.depuis = new Date(t).toISOString(); }
      if (!on) x.actif = false;
    }
    if (e.ia_modele && ST.MODELES[e.ia_modele]) x.modele = e.ia_modele;
    if (e.ia_budget != null) {
      const b = Math.round(Number(String(e.ia_budget).replace(',', '.')) * 100) / 100;
      if (!(b >= 0.5 && b <= 200)) return 'Le budget du stratège va de 0,50 € à 200 € par mois.';
      x.budget_eur = b;
    }
    // l'ombre (la même salle sans IA) naît quand l'IA s'allume, pour mesurer ce qu'elle apporte
    if (x.actif && !(etat.ombre && etat.ombre.etat)) etat.ombre = P.nouvelleOmbre(etat, t);
  }
  const notes = [];
  if (avant.rythme !== (etat.rythme || 'heure')) notes.push('rythme : ' + K.RYTHMES[etat.rythme].nom.toLowerCase());
  if (avant.sprint !== !!etat.sprint) notes.push('sprint ' + (etat.sprint ? 'branché' : 'débranché'));
  const x = etat.ia;
  if (x && (!avant.ia || avant.ia.actif !== x.actif)) notes.push('stratège IA ' + (x.actif ? 'branché (' + ST.MODELES[x.modele].nom + ', budget ' + String(x.budget_eur).replace('.', ',') + ' € par mois)' : 'débranché'));
  else if (x && avant.ia && (avant.ia.modele !== x.modele || avant.ia.budget !== x.budget_eur)) notes.push('stratège IA : ' + ST.MODELES[x.modele].nom + ', budget ' + String(x.budget_eur).replace('.', ',') + ' € par mois');
  if (notes.length) MO.noter(etat, t, 'info', 'Réglages : ' + notes.join(', ') + '.');
  return null;
}
// Un nouvel état (remise à zéro, passage en réel ou en simulation) garde le cerveau : rythme, sprint, IA (sa facture
// reste), et repart avec une ombre neuve au même capital. Apolline garde ce qu'elle a appris (ses mesures, ses leçons,
// son témoin) ; la mise repart entière
function garderCerveau(etat, avant, t) {
  etat.rythme = avant.rythme; etat.sprint = avant.sprint;
  if (avant.ia) { etat.ia = avant.ia; if (etat.ia.actif) { etat.ia.depuis = new Date(t).toISOString(); etat.ombre = P.nouvelleOmbre(etat, t); } }
  if (avant.pilote) { etat.pilote = avant.pilote; etat.pilote.mise = { facteur: 1, depuis: new Date(t).toISOString(), raison: null, relance: null }; }
  return etat;
}

// Une modification de la salle : sous le verrou du passage (le cron et la page ne s'écrasent jamais)
async function modifier(db, c, fn) {
  const jeton = Math.random().toString(36).slice(2);
  let pris = false;
  for (let k = 0; k < 12 && !pris; k++) {
    try { pris = (await db.rpc('hq_lock', { p_name: 'bourse:' + c.id, p_seconds: 60, p_owner: jeton })) !== false; } catch (e) { pris = true; }
    if (!pris) await attendre(800);
  }
  if (!pris) return { code: 409, corps: { erreur: 'Un passage est en cours : réessaie dans quelques secondes.' } };
  try {
    const ligne = await maSalle(db, c);
    const r = await fn(ligne);
    if (r && r.erreur) return { code: r.code || 400, corps: { erreur: r.erreur } };
    if (r && r.etat) await db.update('hq_bourse', Object.assign({ etat: r.etat, mode: r.etat.mode, actif: !!r.etat.actif, updated_at: iso() }, r.banc ? { banc: r.banc } : {}), { eq: { id: ligne.id } });
    return { code: 200, corps: Object.assign({ ok: true, salle: await vueDe(db, c, await maSalle(db, c)) }, (r && r.extra) || {}) };
  } finally { try { await db.rpc('hq_unlock', { p_name: 'bourse:' + c.id, p_owner: jeton }); } catch (e) { /* expire seul */ } }
}

// Tout vendre maintenant (le bouton rouge), en simulation comme en réel
async function toutVendre(db, c, etat) {
  const t = Date.now();
  const trades = [];
  const reel = etat.mode === 'reel';
  const cle = reel ? P.cleDe(c) : null;
  if (reel && !cle) return { erreur: 'La clé Binance est illisible : vends à la main sur Binance.' };
  let carnet = {};
  if (etat.positions.length) carnet = await BN.carnet(etat.positions.map((p) => p.paire)).catch(() => ({}));
  const erreurs = [];
  for (const pos of etat.positions.slice()) {
    try {
      const bid = (carnet[pos.paire] || {}).bid || pos.dernier || pos.entree;
      trades.push(reel ? await P.venteReel(cle, etat, pos, 'manuel', t, 'tout vendu par Louis') : P.venteSimulee(etat, pos, bid, 'manuel', t, 'tout vendu par Louis'));
    } catch (e) { erreurs.push(MO.nomPaire(pos.paire) + ' : ' + court(e.message, 140)); }
  }
  etat.actif = false;
  MO.valoriser(etat, carnet, t);
  MO.noter(etat, t, 'protection', 'Tout vendu à la main, la machine est en pause' + (erreurs.length ? ' (à vérifier : ' + erreurs.join(' ; ') + ')' : '') + '.');
  return { trades, erreurs };
}
async function noterTrades(db, c, trades) {
  for (const x of (trades || []).filter(Boolean)) {
    await db.insert('hq_bourse_positions', { id: x.id + ':' + c.id, createur_id: c.id, mode: x.mode, paire: x.paire, ouverte_le: x.ouverte_le, fermee_le: x.fermee_le, entree: x.entree, sortie: x.sortie, quantite: x.quantite, cout: x.cout, produit: x.produit, pnl: x.pnl, r: x.r, frais: x.frais, raison: x.raison, details: { conviction: x.conviction, votes: x.votes, regime: x.regime, phase: x.phase, duree_h: x.duree_h } }, { ignoreDuplicates: true }).catch(() => null);
  }
}

// Le banc d'essai sur l'historique de Binance (30 à 120 jours), avec le profil choisi
async function banc(etat, jours, profil) {
  const heures = Math.round(jours * 24) + 260 + 240;
  const series = {};
  const paires = etat.paires.filter((p) => etat.regles && etat.regles[p] && etat.regles[p].statut === 'TRADING');
  await Promise.all(paires.map(async (p) => { series[p] = await BN.historique(p, heures); }));
  const meneur = series[etat.meneur] && series[etat.meneur].length > 300 ? etat.meneur : Object.keys(series)[0];
  const r = BANC.lancer(series, { capital: 10, profil: profil || etat.profil, rodage_h: 240, regles: etat.regles, meneur, atr: '4h' });
  return { le: iso(), jours, profil: profil || etat.profil, paires, mesures: r.mesures, courbe: BANC.alleger(r, series, meneur, 360), positions: r.trades.slice(-60).map((x) => ({ paire: x.paire, ouverte_le: x.ouverte_le, fermee_le: x.fermee_le, pnl: x.pnl, r: x.r, raison: x.raison })) };
}

// Le banc du sprint : 7 à 30 jours de bougies de 5 minutes (les paires liquides, la voie rapide seule)
async function bancSprint(etat, jours, profil) {
  const n = Math.round(jours * 288) + 320;
  const paires = etat.paires.filter((p) => etat.regles && etat.regles[p] && etat.regles[p].statut === 'TRADING').slice(0, 10);
  const series = {};
  await Promise.all(paires.map(async (p) => { series[p] = await BN.historique(p, n, '5m'); }));
  const meneur = series[etat.meneur] && series[etat.meneur].length > 400 ? etat.meneur : Object.keys(series)[0];
  const r = BANC.lancerSprint(series, { capital: 10, profil: profil || etat.profil, regles: etat.regles, meneur });
  return { le: iso(), jours, profil: profil || etat.profil, voie: 'sprint', paires, mesures: r.mesures, courbe: BANC.alleger(r, series, meneur, 360, SP.M5), positions: r.trades.slice(-60).map((x) => ({ paire: x.paire, ouverte_le: x.ouverte_le, fermee_le: x.fermee_le, pnl: x.pnl, r: x.r, raison: x.raison })) };
}

/* ── lecture ── */
async function lecture(req, res, db, q) {
  if (q.op === 'etat') {
    const s = await AC.session(req, db).catch(() => ({ ok: false }));
    const c = s.ok ? s.createur : null;
    return json(res, 200, { connecte: !!c, ouvert: !!(c && K.ouvert(c)), moi: c ? { id: c.id, prenom: c.prenom, louis: C.estLouis(c) } : null });
  }
  const s = await AC.exiger(req, res, db);
  if (!s) return;
  const c = s.createur;
  if (!K.ouvert(c)) return json(res, 403, { erreur: 'La Bourse n\'est pas ouverte sur ce compte : demande à Louis.' });
  if (q.op === 'salle') {
    const l = await maSalle(db, c);
    return json(res, 200, { salle: l && l.etat && l.etat.v ? await vueDe(db, c, l) : null, profils: R.PROFILS, paires: K.PAIRES_TOUTES, paires_base: K.PAIRES, paires_volatiles: K.PAIRES_VOLATILES, rythmes: K.RYTHMES, modeles: Object.fromEntries(Object.keys(ST.MODELES).map((m) => [m, ST.MODELES[m].nom])), reperes_ia: ST.reperes(1.1), equipe: K.EQUIPE, ordre_equipe: K.ORDRE, cle: K.cleVue(c) });
  }
  if (q.op === 'bibliotheque') {
    return json(res, 200, SAV.vue());
  }
  if (q.op === 'courbe') {
    const jours = Math.max(1, Math.min(365, Number(q.jours) || 30));
    const rows = await db.select('hq_bourse_courbe', { eq: { createur_id: c.id }, gte: { le: new Date(Date.now() - jours * 24 * H).toISOString() }, order: 'le.asc', select: 'le,capital,caisse,mode,ombre', limit: 40000 });
    const pas = Math.max(1, Math.ceil(rows.length / 600));
    const pts = rows.filter((x, i) => i % pas === 0 || i === rows.length - 1).map((x) => [Date.parse(x.le), Number(x.capital), Number(x.caisse), x.mode, x.ombre != null ? Number(x.ombre) : null]);
    return json(res, 200, { points: pts });
  }
  if (q.op === 'historique') {
    const rows = await db.select('hq_bourse_positions', { eq: { createur_id: c.id }, order: 'fermee_le.desc', limit: Math.min(200, Number(q.n) || 60) });
    return json(res, 200, { positions: rows });
  }
  return json(res, 400, { erreur: 'opération inconnue' });
}

/* ── actions ── */
async function action(req, res, db, e) {
  const op = String(e.op || '');
  if (op === 'connexion') return AC.connexion(req, res, db, e);
  if (op === 'deconnexion') return AC.deconnexion(req, res, db, false);
  const s = await AC.exiger(req, res, db);
  if (!s) return;
  let c = s.createur;
  if (!K.ouvert(c)) return json(res, 403, { erreur: 'La Bourse n\'est pas ouverte sur ce compte : demande à Louis.' });
  const fin = (r) => json(res, r.code, r.corps);

  if (op === 'creer') {
    const deja = await maSalle(db, c);
    if (deja && deja.etat && deja.etat.v) return json(res, 400, { erreur: 'La salle existe déjà.' });
    const capital = Math.round(Number(e.capital) * 100) / 100;
    if (!(capital >= 6 && capital <= 100000)) return json(res, 400, { erreur: 'Le capital de départ va de 6 € (le minimum de Binance, avec sa réserve) à 100 000 €.' });
    const paires = Array.isArray(e.paires) && e.paires.length ? e.paires.filter((p) => K.PAIRES_TOUTES.indexOf(p) >= 0) : K.PAIRES.slice();
    if (paires.indexOf(K.MENEUR) < 0) paires.unshift(K.MENEUR);
    if (e.profil === 'audacieux') K.VOLATILES_AUDACE.forEach((p) => { if (paires.indexOf(p) < 0) paires.push(p); });
    const t0 = Date.now();
    const etat = MO.nouvelEtat({ capital, profil: e.profil, paires, meneur: K.MENEUR, mode: 'simulation', t: t0 });
    // Apolline, la pilote automatique, par défaut : elle décide du rythme, du sprint et du stratège IA
    const pilote = e.pilote !== false && e.pilote !== 'non';
    etat.pilote = PI.nouveau(t0, { actif: pilote });
    etat.rythme = !pilote && K.RYTHMES[e.rythme] ? e.rythme : (!pilote && e.profil === 'audacieux' ? 'minute' : 'heure');
    etat.sprint = pilote ? false : e.sprint != null ? !!e.sprint : !!R.profilDe(etat.profil).sprint;
    etat.ia = ST.nouvelle({ actif: !pilote && e.ia !== false && e.ia !== 'non', modele: e.ia_modele, budget_eur: Number(String(e.ia_budget || '').replace(',', '.')) || 3, t: t0 });
    if (etat.ia.actif) etat.ombre = P.nouvelleOmbre(etat, t0);
    if (pilote) { PI.dire(etat, t0, 'Apolline prend les commandes : elle règle les paires, le rythme, les voies, le stratège IA et la taille des mises. Le profil ' + R.profilDe(etat.profil).nom.toLowerCase() + ' reste le plafond du risque.'); PI.regler(etat, t0, { paires: K.PAIRES, audace: K.VOLATILES_AUDACE }); }
    MO.noter(etat, Date.now(), 'info', 'La salle ouvre en simulation avec ' + MO.px(capital) + ' € fictifs, profil ' + R.profilDe(etat.profil).nom.toLowerCase() + '. Les vrais cours de Binance, les vrais frais (0,10 % par ordre) : seul l\'argent est fictif. Tout ce qui est gagné est réinvesti.');
    if (deja) await db.update('hq_bourse', { etat, mode: 'simulation', actif: true, updated_at: iso() }, { eq: { id: deja.id } });
    else await db.insert('hq_bourse', { createur_id: c.id, mode: 'simulation', actif: true, etat, banc: {}, battement: {} });
    const l = await maSalle(db, c);
    // le premier passage décide tout de suite (sans attendre la prochaine heure)
    const r = await P.salle(db, l, { createur: c, decision: true }).catch((x) => ({ erreur: x.message }));
    return json(res, 200, { ok: true, salle: await vueDe(db, c, (r && r.ligne) || await maSalle(db, c)) });
  }
  const ligne = await maSalle(db, c);
  if (!ligne || !ligne.etat || !ligne.etat.v) return json(res, 404, { erreur: 'La salle n\'est pas encore ouverte.' });

  if (op === 'passage') {
    const r = await P.salle(db, ligne, { createur: c, siPlusVieuxQue: 50000 }).catch((x) => ({ erreur: x.message }));
    if (r && r.erreur) return json(res, 500, { erreur: court(r.erreur, 200) });
    return json(res, 200, { ok: true, passe: !!(r && r.ok), salle: await vueDe(db, c, (r && r.ligne) || await maSalle(db, c)) });
  }
  if (op === 'reglages') {
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      const t = Date.now();
      const avant = etat.profil;
      if (e.profil && R.PROFILS[e.profil]) etat.profil = e.profil;
      if (Array.isArray(e.paires) && !(etat.pilote && etat.pilote.actif && e.pilote !== false)) {
        const p = e.paires.filter((x) => K.PAIRES_TOUTES.indexOf(x) >= 0);
        if (p.indexOf(K.MENEUR) < 0) p.unshift(K.MENEUR);
        if (p.length < 2) return { erreur: 'Garde au moins deux paires.' };
        etat.paires = p;
      }
      // passer en Audacieux branche le sprint et ajoute les deux paires volatiles les plus échangées (sauf avis contraire ;
      // avec la pilote, c'est elle qui décide du sprint et ajoute les paires au passage suivant)
      const piloteLa = !!(etat.pilote && etat.pilote.actif) && e.pilote !== false;
      if (avant !== 'audacieux' && etat.profil === 'audacieux' && !piloteLa) {
        if (e.sprint == null) e.sprint = true;
        if (!Array.isArray(e.paires)) K.VOLATILES_AUDACE.forEach((p) => { if (etat.paires.indexOf(p) < 0) etat.paires.push(p); });
      }
      const souci = reglerCerveau(etat, e, t);
      if (souci) return { erreur: souci };
      if (avant !== etat.profil) MO.noter(etat, t, 'info', 'Profil ' + R.profilDe(etat.profil).nom.toLowerCase() + ' (avant : ' + R.profilDe(avant).nom.toLowerCase() + ') : risque de ' + String(R.profilDe(etat.profil).risque * 100).replace('.', ',') + ' % par position.');
      return { etat };
    }));
  }
  if (op === 'pause' || op === 'reprendre') {
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      if (op === 'reprendre' && etat.protections && etat.protections.arret) return { erreur: 'Le disjoncteur est coupé : réarme-le d\'abord.' };
      etat.actif = op === 'reprendre';
      MO.noter(etat, Date.now(), 'info', etat.actif ? 'Louis relance la machine.' : 'Louis met la machine en pause. Les positions ouvertes restent gérées (stops, objectifs).');
      return { etat };
    }));
  }
  if (op === 'rearmer') {
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      etat.protections = Object.assign({}, etat.protections, { arret: null, pause_jusqu: null, raison: null, stops: [] });
      etat.pic = etat.capital_actuel;
      etat.actif = true;
      MO.noter(etat, Date.now(), 'info', 'Louis réarme le disjoncteur : le plus haut repart du capital du moment (' + MO.px(etat.capital_actuel) + ' €).');
      return { etat };
    }));
  }
  if (op === 'tout_vendre') {
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      const r = await toutVendre(db, c, etat);
      if (r.erreur) return { erreur: r.erreur };
      await noterTrades(db, c, r.trades);
      return { etat, extra: { vendues: r.trades.length, erreurs: r.erreurs } };
    }));
  }
  if (op === 'apport') {
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      const m = Math.round(Number(e.montant) * 100) / 100;
      if (!(m > 0 && m <= 100000)) return { erreur: 'Montant invalide.' };
      if (etat.mode === 'reel') {
        const cle = P.cleDe(c);
        if (!cle) return { erreur: 'Clé Binance illisible.' };
        const cpt = await BN.compte(cle);
        const libre = ((cpt.soldes.EUR || {}).libre) || 0;
        if (etat.caisse + m > libre + 0.01) return { erreur: 'Ton compte Binance n\'a que ' + libre.toFixed(2).replace('.', ',') + ' € libres : dépose d\'abord des euros sur Binance.' };
      }
      etat.apports = (etat.apports || []).concat([{ le: iso(), montant: m }]);
      etat.caisse = Math.round((etat.caisse + m) * 1e6) / 1e6;
      etat.capital_actuel = Math.round((etat.capital_actuel + m) * 1e6) / 1e6;
      etat.pic = Math.max(etat.pic || 0, etat.capital_actuel);
      if (etat.jour) etat.jour.debut += m;
      const o = etat.ombre && etat.ombre.etat;
      if (o) { o.apports = (o.apports || []).concat([{ le: iso(), montant: m }]); o.caisse += m; o.capital_actuel += m; o.pic = Math.max(o.pic || 0, o.capital_actuel); if (o.jour) o.jour.debut += m; }
      MO.noter(etat, Date.now(), 'info', 'Apport de ' + MO.px(m) + ' € : il travaille avec le reste, et ce qu\'il gagne est réinvesti aussi.');
      return { etat };
    }));
  }
  if (op === 'reinitialiser') {
    return fin(await modifier(db, c, async (l) => {
      const avant = l.etat;
      if (avant.mode === 'reel') return { erreur: 'En réel, rien ne se remet à zéro : passe d\'abord en simulation.' };
      const capital = Math.round(Number(e.capital || avant.capital_depart) * 100) / 100;
      if (!(capital >= 6 && capital <= 100000)) return { erreur: 'Le capital de départ va de 6 € à 100 000 €.' };
      const etat = MO.nouvelEtat({ capital, profil: e.profil || avant.profil, paires: avant.paires, meneur: avant.meneur, mode: 'simulation', t: Date.now() });
      etat.memoire = avant.memoire || M.neuve();          // ce qu'Héloïse a appris reste
      etat.regles = avant.regles; etat.regles_le = avant.regles_le; etat.atr4 = avant.atr4;
      garderCerveau(etat, avant, Date.now());
      MO.noter(etat, Date.now(), 'info', 'Simulation remise à zéro avec ' + MO.px(capital) + ' €. La Mémoire garde ce qu\'elle a appris.');
      return { etat };
    }));
  }
  if (op === 'banc') {
    const sprint = e.voie === 'sprint';
    const jours = sprint ? Math.max(7, Math.min(30, Number(e.jours) || 30)) : Math.max(30, Math.min(120, Number(e.jours) || 90));
    const profil = R.PROFILS[e.profil] ? e.profil : ligne.etat.profil;
    try {
      if (!ligne.etat.regles) ligne.etat.regles = await BN.regles(ligne.etat.paires);
      const avant = ligne.banc || {};
      const b = sprint ? Object.assign({}, avant, { sprint: await bancSprint(ligne.etat, jours, profil) }) : Object.assign(await banc(ligne.etat, jours, profil), avant.sprint ? { sprint: avant.sprint } : {});
      await db.update('hq_bourse', { banc: b }, { eq: { id: ligne.id } });
      return json(res, 200, { ok: true, salle: await vueDe(db, c, await maSalle(db, c)) });
    } catch (x) { return json(res, 502, { erreur: 'Le banc d\'essai n\'a pas pu lire l\'historique de Binance : ' + court(x.message, 160) }); }
  }
  // La paire de clés Ed25519 de la tour : la clé publique va sur Binance (« auto-générée »), la privée reste ici, chiffrée
  if (op === 'cle_generer') {
    const kp = BN.paireEd25519();
    const attente = { prive: SEC.chiffrer(kp.prive, 'binance-prive:' + c.id), publique: kp.publique, le: iso() };
    await db.update('hq_createurs', { secrets: Object.assign({}, c.secrets || {}, { binance_attente: attente }), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    return json(res, 200, { ok: true, publique: kp.publique, salle: await vueDe(db, c, ligne) });
  }
  if (op === 'cle_binance') {
    // la clé API donnée par Binance ; avec un secret, c'est une clé HMAC « générée par le système » (limitée à des IP)
    const cle = SEC.cleCollee(e.cle), secret = e.secret ? SEC.cleCollee(e.secret) : '';
    if (!/^[A-Za-z0-9]{40,100}$/.test(cle)) return json(res, 400, { erreur: 'Colle la clé API que Binance t\'a donnée (une suite de lettres et de chiffres).' });
    if (secret && !/^[A-Za-z0-9]{40,100}$/.test(secret)) return json(res, 400, { erreur: 'La clé secrète ne ressemble pas à celle de Binance.' });
    const att = (c.secrets || {}).binance_attente;
    const prive = !secret && att ? SEC.dechiffrer(att.prive, 'binance-prive:' + c.id) : null;
    if (!secret && !prive) return json(res, 400, { erreur: 'Génère d\'abord la clé de la tour (« Générer la clé »), déclare sa clé publique sur Binance, puis colle ici la clé API que Binance te donne.' });
    const k = secret ? { cle, secret } : { cle, prive };
    let perms;
    try { perms = await BN.permissions(k); } catch (x) { return json(res, 400, { erreur: 'Binance refuse cette clé : ' + x.message + (secret ? '' : '. Vérifie que tu as collé sur Binance la clé publique affichée ici, et la clé API de cette même clé.') }); }
    const v = BN.verdict(perms);
    if (v) return json(res, 400, { erreur: v });
    let cpt = null;
    try { cpt = await BN.compte(k); } catch (x) { return json(res, 400, { erreur: 'La clé ne lit pas le compte : ' + x.message }); }
    const b = { cle: SEC.chiffrer(cle, 'binance:' + c.id), fin: cle.slice(-4), le: iso(), permissions: perms };
    if (secret) b.secret = SEC.chiffrer(secret, 'binance-secret:' + c.id); else b.prive = att.prive;
    const secrets = Object.assign({}, c.secrets || {}, { binance: b });
    if (!secret) delete secrets.binance_attente;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé Binance branchée (Bourse)', 'se termine par ' + cle.slice(-4) + ', retraits interdits'), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    return fin(await modifier(db, c, async (l) => {
      const etat = l.etat;
      etat.reel = Object.assign({}, etat.reel, { verifie: true, verifie_le: iso(), solde_eur: Math.round((((cpt.soldes.EUR || {}).libre) || 0) * 100) / 100 });
      MO.noter(etat, Date.now(), 'info', 'Clé Binance branchée (se termine par ' + cle.slice(-4) + ') : lecture et trading au comptant, retraits interdits. ' + MO.px(etat.reel.solde_eur) + ' € libres sur le compte.');
      return { etat };
    }));
  }
  if (op === 'cle_binance_supprimer') {
    if (ligne.etat.mode === 'reel') return json(res, 400, { erreur: 'Repasse d\'abord en simulation : la salle se sert de la clé.' });
    const secrets = Object.assign({}, c.secrets || {}); delete secrets.binance; delete secrets.binance_attente;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé Binance retirée (Bourse)'), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    return fin(await modifier(db, c, async (l) => { const etat = l.etat; etat.reel = { verifie: false }; return { etat }; }));
  }
  if (op === 'mode') {
    const vers = e.mode === 'reel' ? 'reel' : 'simulation';
    return fin(await modifier(db, c, async (l) => {
      const avant = l.etat;
      if (avant.mode === vers) return { erreur: 'La salle est déjà en ' + (vers === 'reel' ? 'réel' : 'simulation') + '.' };
      const t = Date.now();
      if (vers === 'reel') {
        if (!e.compris) return { erreur: 'Coche d\'abord que tu as compris : en réel, l\'argent peut se perdre.' };
        const cle = P.cleDe(c);
        if (!cle) return { erreur: 'Branche d\'abord ta clé Binance (Réglages).' };
        const perms = await BN.permissions(cle);
        const v = BN.verdict(perms);
        if (v) return { erreur: v };
        const cpt = await BN.compte(cle);
        const libre = ((cpt.soldes.EUR || {}).libre) || 0;
        const capital = Math.round(Number(e.capital) * 100) / 100;
        if (!(capital >= 6)) return { erreur: 'Confie au moins 6 € à la machine (le minimum de Binance par ordre, avec sa réserve).' };
        if (capital > libre + 0.001) return { erreur: 'Ton compte Binance n\'a que ' + libre.toFixed(2).replace('.', ',') + ' € libres.' };
        const etat = MO.nouvelEtat({ capital, profil: avant.profil, paires: avant.paires, meneur: avant.meneur, mode: 'reel', t });
        etat.memoire = avant.memoire || M.neuve();
        etat.regles = avant.regles; etat.regles_le = avant.regles_le; etat.atr4 = avant.atr4;
        etat.reel = { verifie: true, verifie_le: iso(), solde_eur: Math.round(libre * 100) / 100 };
        garderCerveau(etat, avant, t);
        etat.simulation_avant = { capital: avant.capital_actuel, mise: MO.mise(avant), positions: avant.stats.positions, du: avant.demarre_le };
        MO.noter(etat, t, 'info', 'La salle passe en réel avec ' + MO.px(capital) + ' € confiés, sur le compte Binance (clé se terminant par ' + ((c.secrets || {}).binance || {}).fin + '). La Mémoire garde ce qu\'elle a appris en simulation. Le stop de chaque position est posé chez Binance.');
        return { etat };
      }
      if (avant.positions.length) return { erreur: 'Des positions réelles sont ouvertes : vends tout d\'abord (bouton rouge), puis repasse en simulation.' };
      const etat = MO.nouvelEtat({ capital: Math.max(6, Math.round(avant.capital_actuel * 100) / 100), profil: avant.profil, paires: avant.paires, meneur: avant.meneur, mode: 'simulation', t });
      etat.memoire = avant.memoire; etat.regles = avant.regles; etat.regles_le = avant.regles_le; etat.atr4 = avant.atr4;
      garderCerveau(etat, avant, t);
      MO.noter(etat, t, 'info', 'Retour en simulation. Plus aucun ordre ne part sur Binance.');
      return { etat };
    }));
  }
  return json(res, 400, { erreur: 'opération inconnue' });
}

async function traiter(req, res) {
  try {
    const db = open();
    if (req.method === 'POST') {
      if (!db) return json(res, 503, { erreur: 'la base de la tour n\'est pas branchée' });
      if (!A.memeOrigine(req)) return json(res, 403, { erreur: 'à faire depuis la page de la Bourse' });
      return await action(req, res, db, corps(req));
    }
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url || '/', 'http://x').searchParams);
      if (q.tick || (!q.op && req.headers && req.headers.authorization)) {
        if (!A.cronAutorise(req)) return json(res, 401, { erreur: 'refusé' });
        if (!db) return json(res, 503, { erreur: 'base absente' });
        return json(res, 200, await P.tick(db, { secondes: 100 }));
      }
      if (!db) return json(res, 503, { erreur: 'la base de la tour n\'est pas branchée' });
      return await lecture(req, res, db, q);
    }
    return json(res, 405, { erreur: 'méthode non autorisée' });
  } catch (err) {
    console.error('[bourse]', err && err.stack ? court(err.stack, 900) : err);
    return json(res, 500, { erreur: court(String((err && err.message) || err).replace(/[A-Za-z0-9]{24,}/g, '…'), 300) });
  }
}
module.exports = traiter;
module.exports.traiter = traiter;
