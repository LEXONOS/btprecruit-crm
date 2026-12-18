'use strict';
// Le battement de la chaîne. Le Comptoir tourne seul, un passage toutes les cinq minutes. Si un service casse à chaque
// passage, ou si le passage ne vient plus du tout, personne ne le voit : l'erreur reste dans les journaux du serveur.
// Ici :
//  1. chaque passage note l'état de chacun de ses services (réussi ou non, sa durée, son erreur) ;
//  2. un service en échec plusieurs passages de suite est dit à l'exploitant de la tour (une fois par jour tant que ça
//     dure), et sa reprise aussi ;
//  3. un passage qui ne vient plus est vu par l'autre horloge de la tour (celle du studio), qui prévient à sa place ;
//  4. le Pilotage montre l'heure du dernier passage et l'état de chaque service.
// Rien d'automatique n'est tenté ici : le battement observe et prévient. Aucune IA.
const CLE = 'comptoir:battement';
const SEUIL_ECHECS = 3;            // passages de suite en échec avant de prévenir (un quart d'heure)
const SILENCE_MIN = 25;            // minutes sans passage avant de dire que la chaîne est arrêtée (cinq passages manqués)
const LENT_MS = 200000;            // un passage plus long que ça frôle la limite du serveur (300 secondes)
const NOMS = {
  publication: 'la mise en ligne des boutiques', confirmations: 'les emails de commande à reprendre', accuses: 'les accusés de rétractation', releve: 'le relevé Stripe', appro: 'Sami (les commandes au fournisseur)',
  avis: 'les demandes d\'avis', remboursements: 'le suivi des remboursements', point: 'le point du matin', factures: 'les factures', visites: 'Rose (le client mystère)',
  fabrication: 'la fabrication des boutiques', radar: 'le radar', videos: 'les vidéos', modele3d: 'le studio 3D', rushes: 'les vraies vidéos déposées',
  reseaux: 'Yann (les réseaux)', sav: 'Alma (le service client)', paiements: 'le rattrapage des paiements'
};
const RIEN = Symbol('rien tenté');
const iso = () => new Date().toISOString();
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const nomDe = (id) => NOMS[id] || id;
// Une erreur ne doit jamais emporter un secret dans un email ou sur une page : les longues suites de lettres et de
// chiffres (clés, jetons) et les adresses complètes sont masquées
function propre(message) {
  return court(message, 300).replace(/\b(?:sk|pk|rk|whsec|re|fal|key)_[A-Za-z0-9_-]{8,}/g, '•••').replace(/\b[A-Za-z0-9_-]{32,}\b/g, '•••').replace(/https?:\/\/[^\s"')]+/g, (u) => { try { return new URL(u).origin + '/…'; } catch (e) { return '•••'; } }).slice(0, 220);
}

/* ── le carnet d'un passage ── */
// const J = ouvrir(); const r = await J.etape('releve', () => RL.tick(db, fin), null); ... await fermer(db, J);
function ouvrir() {
  const J = { debut: Date.now(), etapes: {} };
  // Une étape : son résultat, ou « defaut » si elle casse (une valeur, ou une fonction de l'erreur). Seule une exception
  // compte comme un échec : un service qui rend « rien à faire » ou qui a traité lui-même un refus a réussi son passage.
  J.etape = async (id, fn, defaut) => {
    const t0 = Date.now();
    try {
      const r = await fn();
      // « rien tenté » (un service qui ne travaille qu'à certains passages) : ni réussi ni raté, son état d'avant reste
      if (r === RIEN) { J.etapes[id] = { saute: true }; return typeof defaut === 'function' ? undefined : defaut; }
      J.etapes[id] = { ok: true, ms: Date.now() - t0 };
      return r;
    } catch (e) {
      J.etapes[id] = { ok: false, ms: Date.now() - t0, erreur: propre(e && e.message) || 'erreur sans message' };
      console.warn('[comptoir] ' + nomDe(id) + ' : ' + court(e && e.message, 200));
      return typeof defaut === 'function' ? defaut(e) : defaut;
    }
  };
  // Une étape que le passage n'a pas eu le temps de faire : ni réussie ni ratée, son état d'avant reste
  J.sauter = (id) => { if (!J.etapes[id]) J.etapes[id] = { saute: true }; };
  return J;
}

async function lire(db) { const r = await db.one('hq_config', { eq: { key: CLE } }).catch(() => null); return (r && r.value) || null; }
async function ecrire(db, v) { await db.upsert('hq_config', { key: CLE, value: v, updated_at: iso() }, { onConflict: 'key' }); }

/* ── à qui le dire : l'exploitant de la tour ── */
// (l'adresse de l'identité de la tour ; à défaut, celle du vendeur du plus ancien compte actif)
async function exploitant(db) {
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const id = await db.one('hq_config', { eq: { key: 'identite' } }).catch(() => null);
  if (id && id.value && EMAIL.test(String(id.value.email || ''))) return String(id.value.email);
  const c = (await db.select('hq_createurs', { eq: { statut: 'active' }, order: ['id.asc'], limit: 1 }).catch(() => []))[0];
  if (!c) return null;
  const v = require('./vitrine/legal').vendeur(await require('./publication').vendeurDe(db, c).catch(() => ({})) || {});
  return EMAIL.test(v.email || '') ? v.email : null;
}
async function prevenir(db, sujet, texte) {
  const M = require('../mail');
  if (!M.branchee()) return false;
  const to = await exploitant(db);
  if (!to) return false;
  const base = require('./publication').tourApi().replace(/\/api\/comptoir$/, '');
  await M.envoyer({ to, subject: court(sujet, 150), text: texte + '\n\nL\'état de la chaîne : ' + base + '/comptoir#/pilotage', nom: 'Le Comptoir', transactionnel: true });
  return true;
}
const dureeFr = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 90 ? m + ' minute' + (m > 1 ? 's' : '') : m < 48 * 60 ? Math.round(m / 60) + ' heures' : Math.round(m / 1440) + ' jours'; };

/* ── la fin d'un passage : l'état est noté, un échec qui dure est dit, une reprise aussi ── */
async function fermer(db, J) {
  const avant = (await lire(db)) || {}, anciens = avant.services || {}, services = {}, now = Date.now(), jour = iso().slice(0, 10);
  const aDire = [], repris = [];
  for (const id of Array.from(new Set(Object.keys(anciens).concat(Object.keys(J.etapes))))) {
    const e = J.etapes[id], a = anciens[id] || {};
    if (!e || e.saute) { if (anciens[id]) services[id] = a; continue; }      // pas passée cette fois : son état d'avant reste
    if (e.ok) {
      if (a.dit) repris.push({ id, depuis: a.depuis });
      services[id] = { ok: true, ms: e.ms, le: iso() };
      continue;
    }
    const s = { ok: false, ms: e.ms, le: iso(), erreur: e.erreur, suite: (a.ok === false ? a.suite || 1 : 0) + 1, depuis: a.ok === false && a.depuis ? a.depuis : iso(), dit: a.ok === false ? a.dit || null : null };
    if (s.suite >= SEUIL_ECHECS && s.dit !== jour) { s.dit = jour; aDire.push(Object.assign({ id }, s)); }
    services[id] = s;
  }
  const etat = { le: iso(), duree_ms: now - J.debut, services, silence_dit: null, passages: (avant.passages || 0) + 1 };
  // on écrit d'abord, on prévient ensuite : un email qui ne part pas ne doit pas faire perdre l'état
  await ecrire(db, etat);
  const out = { duree_ms: etat.duree_ms, en_echec: Object.keys(services).filter((k) => services[k].ok === false).length, dits: 0 };
  try {
    if (avant.silence_dit && avant.le) {
      await prevenir(db, 'Le Comptoir est reparti', 'Bonjour,\n\nLa chaîne du Comptoir tourne de nouveau. Elle était arrêtée depuis ' + dureeFr(now - Date.parse(avant.le)) + ' (dernier passage avant l\'arrêt : ' + new Date(avant.le).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + ', heure de Paris).\n\nCe qui attendait est repris au fil des passages. Regarde quand même les commandes et les messages arrivés entre-temps.');
      out.dits++;
    }
    if (aDire.length) {
      const lignes = aDire.map((x) => '- ' + nomDe(x.id) + ' : en échec depuis ' + dureeFr(now - Date.parse(x.depuis)) + ' (' + x.suite + ' passages de suite). L\'erreur : ' + x.erreur);
      await prevenir(db, aDire.length > 1 ? 'Le Comptoir : ' + aDire.length + ' services en panne' : 'Le Comptoir : un service en panne (' + nomDe(aDire[0].id) + ')',
        'Bonjour,\n\n' + (aDire.length > 1 ? 'Des services de la chaîne échouent' : 'Un service de la chaîne échoue') + ' à chaque passage :\n\n' + lignes.join('\n') + '\n\nLe reste de la chaîne continue. Tant que ça dure, ce que ' + (aDire.length > 1 ? 'ces services font' : 'ce service fait') + ' n\'est plus fait : à regarder aujourd\'hui. Un rappel par jour tant que la panne dure, et un mot quand ça repart.');
      out.dits++;
    }
    if (repris.length) {
      await prevenir(db, repris.length > 1 ? 'Le Comptoir : ' + repris.length + ' services sont repartis' : 'Le Comptoir : un service est reparti (' + nomDe(repris[0].id) + ')',
        'Bonjour,\n\n' + repris.map((x) => '- Reparti : ' + nomDe(x.id) + (x.depuis ? ' (en panne pendant ' + dureeFr(now - Date.parse(x.depuis)) + ')' : '') + '.').join('\n') + '\n\nRien à faire.');
      out.dits++;
    }
  } catch (e) { console.warn('[comptoir] battement, email non parti : ' + court(e && e.message, 200)); }
  return out;
}

/* ── l'autre horloge : la chaîne ne passe plus ── */
// Appelé par le passage du studio (toutes les cinq minutes aussi, mais c'est une autre fonction du serveur) : si le
// Comptoir n'a pas battu depuis SILENCE_MIN minutes, l'exploitant est prévenu, une fois par jour tant que ça dure.
async function surveiller(db) {
  const e = await lire(db);
  if (!e || !e.le) return { vu: false };                       // jamais passé : rien à surveiller encore
  const age = Date.now() - Date.parse(e.le), jour = iso().slice(0, 10);
  if (age < SILENCE_MIN * 60000) return { vu: true, arretee: false };
  if (e.silence_dit === jour) return { vu: true, arretee: true, dit: false };
  await ecrire(db, Object.assign({}, e, { silence_dit: jour }));
  const dit = await prevenir(db, 'Le Comptoir ne tourne plus', 'Bonjour,\n\nLa chaîne du Comptoir n\'est pas passée depuis ' + dureeFr(age) + ' (elle passe toutes les cinq minutes).\n\nTant qu\'elle est arrêtée : les commandes payées ne partent pas chez le fournisseur, les colis ne sont pas suivis, les emails automatiques (expédition, demandes d\'avis, retours en stock, réponses préparées) ne partent pas, les boutiques ne se republient pas. Les boutiques restent en ligne, les paiements passent toujours et la confirmation de commande part quand même.\n\nÀ regarder : les journaux de la fonction « api/comptoir » chez Vercel (une erreur au démarrage, une tâche planifiée coupée). Un rappel par jour tant que ça dure, et un mot quand ça repart.').catch(() => false);
  return { vu: true, arretee: true, dit };
}

/* ── ce que la page montre ── */
async function etat(db) {
  const e = await lire(db);
  if (!e || !e.le) return { connu: false };
  const age = Date.now() - Date.parse(e.le);
  const services = Object.keys(e.services || {}).map((id) => { const s = e.services[id]; return { id, nom: nomDe(id), ok: s.ok !== false, ms: s.ms || 0, le: s.le || null, erreur: s.ok === false ? s.erreur || null : null, suite: s.ok === false ? s.suite || 1 : 0, depuis: s.ok === false ? s.depuis || null : null }; })
    .sort((x, y) => (x.ok === y.ok ? x.nom.localeCompare(y.nom, 'fr') : x.ok ? 1 : -1));
  return { connu: true, le: e.le, age_min: Math.floor(age / 60000), arretee: age >= SILENCE_MIN * 60000, duree_ms: e.duree_ms || 0, lente: (e.duree_ms || 0) > LENT_MS, passages: e.passages || 0, services, en_panne: services.filter((s) => !s.ok && s.suite >= SEUIL_ECHECS).length, en_echec: services.filter((s) => !s.ok).length };
}

module.exports = { CLE, SEUIL_ECHECS, SILENCE_MIN, NOMS, RIEN, propre, ouvrir, fermer, surveiller, etat, exploitant, dureeFr };
