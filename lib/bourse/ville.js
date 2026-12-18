// La Bourse dans la ville de la tour : son île, sa tour blanche et sa couronne de cours, ses quinze agents à leur
// pupitre. Ce que la ville montre est vrai, lu dans la salle de Louis : Ulysse « travaille » quand le dernier passage
// a moins de six minutes, les bureaux, le débat, la Mémoire et la Gérante juste après chaque analyse (une fois par
// heure), Garance tant qu'une position est ouverte (elle tient les stops), Eliott quand un ordre vient de partir ou
// qu'un stop est posé chez Binance. Une salle en pause met tout le monde en pause ; un disjoncteur coupé met Garance en
// alerte. Rien ici ne fait trader : c'est une vitrine, lue à chaque tour de la tour.
'use strict';
const K = require('./index');
const MO = require('./moteur');

const ID = 'bourse';
const COMPANY = { id: ID, name: 'La Bourse', tagline: 'La salle des marchés : quinze agents font travailler le capital, et tout ce qui est gagné est réinvesti', kind: 'entreprise', status: 'active', color: '#0E9F6E', floor_order: 5, bourse: true,
  mission: 'Acheter et revendre des cryptomonnaies au comptant sur Binance, en euros : six bureaux donnent leur avis chaque heure, le Taureau et l\'Ourse en débattent, la Gérante décide en comptant les frais, Garance dimensionne et pose les stops, Eliott exécute, la Mémoire apprend qui voit juste. Chaque position est une part du capital du moment : les gains repartent tout seuls. Ouvre la Bourse pour tout voir et tout régler.' };
const agentId = (k) => 'bsr_' + k;
const FRAIS = 6 * 60000, ANALYSE = 8 * 60000;
const fr = (x, d) => (Number(x) || 0).toLocaleString('fr-FR', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }).replace(/\u202f|\u00a0/g, ' ');
const pc = (x) => (x > 0 ? '+' : x < 0 ? '-' : '') + fr(Math.abs(x) * 100, Math.abs(x) < 0.01 ? 2 : 1) + ' %';

// la salle de Louis (la ville est la sienne)
async function salleDeLouis(db) {
  const c = await db.one('hq_createurs', { eq: { identifiant: 'louis' }, select: 'id' }).catch(() => null);
  if (!c) return null;
  return db.one('hq_bourse', { eq: { createur_id: c.id } }).catch(() => null);
}

// La ville relit le monde toutes les 6 secondes : l'état de la salle (une centaine de kilo-octets avec son journal et sa
// mémoire) n'est relu qu'une fois par quart de minute, il ne change qu'au passage suivant
const CACHE = new WeakMap(), DUREE = 15000;
async function etat(db) {
  const c = CACHE.get(db);
  if (c && Date.now() - c.t >= 0 && Date.now() - c.t < DUREE) return JSON.parse(c.v);
  const v = await calculer(db);
  CACHE.set(db, { t: Date.now(), v: JSON.stringify(v) });
  return v;
}
async function calculer(db) {
  const ligne = await salleDeLouis(db);
  const e = (ligne && ligne.etat) || null;
  const t = Date.now();
  const recent = (iso, ms) => !!iso && t - Date.parse(iso) < ms;
  const bat = (ligne && ligne.battement) || {};
  const a = e && e.analyse, dec = e && e.decision, pr = (e && e.protections) || {};
  const pause = e && !e.actif, arret = !!pr.arret;
  const analyseFraiche = a && recent(a.t, ANALYSE);
  const meilleure = dec && dec.meilleure ? dec.meilleure.paire : K.MENEUR;
  const avisDe = (bureau, paire) => { const p = a && a.paires && a.paires[paire]; return p && p.bureaux ? p.bureaux[bureau] : null; };
  const dernierOrdre = e && (e.journal || []).find((x) => ['achat', 'gain', 'perte'].indexOf(x.type) >= 0);
  const positions = (e && e.positions) || [];
  const statutDe = (k) => {
    if (!e) return { s: 'idle', tache: k === 'celeste' ? 'La salle n\'est pas encore ouverte : ouvre-la depuis la Bourse, en simulation.' : null };
    if (arret && k === 'garance') return { s: 'error', tache: 'Disjoncteur coupé : ' + (pr.arret.raison || 'perte maximale atteinte') + '. Tout a été vendu.' };
    if (pause || arret) return { s: 'paused', tache: arret ? 'La salle est arrêtée par le disjoncteur.' : 'La salle est en pause.' };
    if (k === 'ulysse') {
      if (bat.ok === false) return { s: 'error', tache: 'Binance ne répond pas : ' + ((bat.erreurs || [])[0] || 'passage raté') };
      const veille = bat.veille_le && recent(bat.veille_le, 15 * 60000) ? ', et la veille (titres, dérivés, peur, calendrier)' : '';
      return recent(bat.le, FRAIS) ? { s: 'working', tache: 'Relève les cours de ' + ((e.paires || []).length) + ' paires et le carnet de Binance' + veille } : { s: 'waiting', tache: 'Attend le prochain passage' };
    }
    if (k === 'zelie' && e.sprint && e.sprint_etat && recent(e.sprint_etat.t, FRAIS)) {
      const sp = e.sprint_etat;
      return { s: 'working', tache: sp.achat ? 'Sprint lancé sur ' + MO.nomPaire(sp.achat.paire) : 'Guette les poussées de 5 minutes sur ' + sp.vus + ' paires' + (sp.refus ? ' (' + sp.refus + ')' : '') };
    }
    if (k === 'diane') {
      const ch = e.chasse || {};
      if (!ch.le || !recent(ch.le, 12 * 60000)) return { s: 'idle', tache: 'Attend le prochain relevé de 5 minutes' };
      const enCours = (ch.obs || []).filter((x) => x.etat === 'en_cours');
      const derniere = (ch.obs || [])[0];
      const pire = (ch.scan || []).slice().sort((x, y) => y.chute_1h - x.chute_1h)[0];
      if (enCours.length) return { s: 'working', tache: 'Suit ' + enCours.length + ' cascade' + (enCours.length > 1 ? 's' : '') + ' notée' + (enCours.length > 1 ? 's' : '') + ', sans acheter (' + MO.nomPaire(enCours[0].paire) + ', ' + pc(-enCours[0].chute) + ')' };
      if (derniere && derniere.etat === 'finie' && recent(derniere.fin_le, 2 * 3600000)) return { s: 'working', tache: 'Chasse notée sur ' + MO.nomPaire(derniere.paire) + ' : ' + pc(derniere.ret) + ' après frais (' + derniere.raison + ')' };
      return { s: 'working', tache: 'Guette les cascades sur ' + (ch.scan || []).length + ' paires' + (pire && pire.chute_1h >= 0.01 ? ' (' + MO.nomPaire(pire.paire) + ' : ' + pc(-pire.chute_1h) + ' en 1 h)' : ' : le marché est calme') };
    }
    if (k === 'celeste' && e.ia && e.ia.actif && e.ia.dernier && recent(e.ia.dernier, ANALYSE)) {
      const v = (e.ia.verdicts || [])[0], pt = e.ia.point;
      const neuf = v && (!pt || Date.parse(v.t) >= Date.parse(pt.t)) ? 'Stratège IA : ' + (v.decision === 'passer' ? 'refuse ' : 'valide ') + MO.nomPaire(v.paire) + '. ' + v.raison : pt ? 'Stratège IA, le point : ' + pt.lecture : null;
      return { s: 'working', tache: neuf };
    }
    const bureau = (K.EQUIPE[k] || {}).bureau;
    if (bureau) {
      const av = avisDe(bureau, bureau === 'regime' ? K.MENEUR : meilleure);
      const txt = av ? 'Avis sur ' + MO.nomPaire(bureau === 'regime' ? K.MENEUR : meilleure) + ' : ' + (av.score >= 0 ? '+' : '') + fr(av.score) + ' (confiance ' + fr(av.conf * 100, 0) + ' %)' : null;
      return { s: analyseFraiche ? 'working' : 'idle', tache: txt };
    }
    if (k === 'achille' || k === 'noor') {
      const p = a && a.paires && a.paires[meilleure];
      const arg = p && p.debat ? (k === 'achille' ? p.debat.pour : p.debat.contre)[0] : null;
      return { s: analyseFraiche ? 'working' : 'idle', tache: arg ? (k === 'achille' ? 'Pour ' : 'Contre ') + MO.nomPaire(meilleure) + ' : ' + arg.texte : null };
    }
    if (k === 'celeste') return { s: dec && recent(dec.t, ANALYSE) ? 'working' : 'idle', tache: dec ? dec.phrase : null };
    if (k === 'garance') {
      if (pr.pause_jusqu && pr.pause_jusqu > t) return { s: 'waiting', tache: 'Entrées en pause jusqu\'à ' + new Date(pr.pause_jusqu).toLocaleString('fr-FR', { timeZone: 'America/Guadeloupe', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + (pr.raison ? ' : ' + pr.raison : '') };
      return positions.length ? { s: 'working', tache: 'Tient ' + (positions.length > 1 ? 'les stops de ' + positions.length + ' positions' : 'le stop de ' + MO.nomPaire(positions[0].paire) + ' à ' + MO.px(positions[0].stop) + ' €') } : { s: 'idle', tache: 'Aucune position : rien à surveiller' };
    }
    if (k === 'eliott') {
      const chezBinance = positions.filter((p) => p.ordre_stop && p.ordre_stop.id).length;
      if (dernierOrdre && recent(dernierOrdre.t, 10 * 60000)) return { s: 'working', tache: dernierOrdre.texte };
      if (chezBinance) return { s: 'working', tache: chezBinance + ' stop' + (chezBinance > 1 ? 's posés' : ' posé') + ' chez Binance' };
      return { s: 'idle', tache: dernierOrdre ? 'Dernier ordre : ' + dernierOrdre.texte : 'Aucun ordre passé pour l\'instant' };
    }
    if (k === 'apolline') {
      const pl = e.pilote;
      if (!pl || !pl.actif) return { s: 'idle', tache: 'Pilote coupée : Louis règle la salle à la main.' };
      const d = (pl.decisions || [])[0];
      if (!pl.histoire) return { s: 'working', tache: 'Rejoue 90 jours d\'histoire pour juger les voies dès le premier jour' };
      if (d && recent(d.t, 2 * 3600000)) return { s: 'working', tache: d.texte };
      const MOTS = { jeu: 'en jeu', demi: 'à demi-mise', observation: 'en observation' };
      const lec = (pl.lecons || []).filter((x) => x.etat === 'active').length;
      return { s: recent(bat.le, FRAIS) ? 'working' : 'idle', tache: 'Fond ' + MOTS[pl.voies.fond.etat] + ', sprint ' + MOTS[pl.voies.sprint.etat] + ', ' + (lec ? lec + ' leçon' + (lec > 1 ? 's' : '') + ' apprise' + (lec > 1 ? 's' : '') : 'aucune leçon encore') + (pl.mise && pl.mise.facteur < 1 ? ', mise réduite de moitié' : '') };
    }
    if (k === 'heloise') {
      const m = e.memoire || {};
      return { s: analyseFraiche ? 'working' : 'idle', tache: (m.jugees || 0) + ' heures jugées' + (m.seuil_plus > 0 ? ', seuil relevé de ' + fr(m.seuil_plus) : '') };
    }
    return { s: 'idle', tache: null };
  };
  // le dernier moment où chacun a vraiment travaillé
  const dernierDe = (k) => !e ? null : k === 'ulysse' || k === 'garance' || k === 'apolline' ? bat.le || null : k === 'celeste' ? (dec && dec.t) || null : k === 'eliott' ? (dernierOrdre && dernierOrdre.t) || null : (a && a.t) || null;
  const agents = K.ORDRE.map((k, seat) => {
    const p = K.EQUIPE[k], st = statutDe(k);
    return { id: agentId(k), company_id: ID, parent_id: k === 'celeste' ? 'pdg' : agentId('celeste'), name: p.prenom, title: p.metier, tier: k === 'celeste' ? 'dg' : 'agent', kind: 'bourse', model: null,
      status: st.s, current_task: st.tache, waiting_for: null, seat, bourse: true, couleur_metier: p.couleur, mission: p.fait, stats: {}, cadence_min: 0, last_run_at: dernierDe(k) };
  });
  let resume = { ouverte: false };
  if (e && e.capital_actuel != null) {
    const r = MO.resume(e);
    resume = { ouverte: true, mode: e.mode || ligne.mode, actif: !!e.actif, arret, profil: e.profil, capital: r.capital, mise: r.mise, gain: r.gain, gain_pct: r.gain_pct, pic: r.pic, baisse: r.baisse, reussite: r.reussite,
      positions: positions.map((x) => ({ paire: MO.nomPaire(x.paire), cout: Math.round(x.cout * 100) / 100, latent_pct: x.dernier && x.entree ? Math.round((x.dernier / x.entree - 1) * 10000) / 10000 : 0 })),
      fermees: (e.stats || {}).positions || 0, regime: a && a.regime ? a.regime.etat : null, phrase: dec ? dec.phrase : null, paires: e.paires || [], depuis: e.demarre_le, battement: bat.le || null,
      cours: Object.keys(bat.carnet || {}).slice(0, 8).map((p) => ({ paire: MO.nomPaire(p), prix: Math.round((bat.carnet[p].bid + bat.carnet[p].ask) / 2 * 1e6) / 1e6 })),
      au_travail: agents.filter((x) => x.status === 'working').length, ligne: resumeCourt(r, e) };
  }
  return { company: Object.assign({}, COMPANY), agents, resume };
}
// une ligne pour l'étiquette de la ville
function resumeCourt(r, e) {
  const n = (e.positions || []).length;
  return (n ? n + ' position' + (n > 1 ? 's' : '') + ' ouverte' + (n > 1 ? 's' : '') : 'En euros, aucune position') + ', ' + ((e.stats || {}).positions || 0) + ' fermée' + (((e.stats || {}).positions || 0) > 1 ? 's' : '') + (e.mode === 'reel' ? ', en réel' : ', en simulation');
}
async function ficheAgent(db, id) {
  const k = String(id || '').replace(/^bsr_/, '');
  if (!K.EQUIPE[k]) return null;
  const e = await etat(db);
  const a = e.agents.find((x) => x.id === id);
  return { bourse: true, agent: Object.assign({}, a, { playbook: 'Son travail est une pièce du moteur de la Bourse (lib/bourse) : il ne voit que les données de Binance et les chiffres calculés, et chacune de ses décisions est écrite dans le journal de la salle.', charter: a.mission }), savoir: [], runs: [], messages: [], taches: [], evaluations: [] };
}
async function ficheEntreprise(db) {
  const e = await etat(db);
  return { bourse: e.resume, company: e.company, stats: null, livrables: [] };
}

module.exports = { etat, ficheAgent, ficheEntreprise, ID, COMPANY, pc };
