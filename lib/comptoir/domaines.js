// Le nom de domaine d'une maison : sa propre adresse (calme.fr plutôt que comptoir-boutiques.vercel.app/b/...), plus
// simple à dire, à mettre dans une pub, sur un colis, et que Google range mieux.
//
// 1. Proposer (gratuit) : le nom de la marque et ses variantes, en .fr et en .com, libres ou non au registre de Vercel,
//    avec le prix de chacun (première année et renouvellement, en dollars, ce que Vercel prend sur la carte du compte).
// 2. Acheter : seulement sur le clic de Louis, au prix qu'il a vu (le registre refuse si le prix a changé). L'intention
//    est écrite AVANT l'achat : un passage coupé ne fait jamais acheter deux fois. Le .fr demande l'immatriculation
//    (le SIRET) du titulaire ; l'adresse, le téléphone et l'e-mail viennent de l'identité du vendeur.
// 3. Suivre (le passage régulier) : la commande aboutit → la maison a son projet Vercel à elle, le domaine y est posé
//    (et www, qui y renvoie) → la publication y met la maison à la racine (ses pièces en /<adresse>/) → le site répond
//    sur son domaine → il est « actif » : les anciennes adresses en /b/ y renvoient (301), les liens, les e-mails, le
//    paiement et le plan du site prennent le domaine.
'use strict';
const V = require('../sites/vercel');
const K = require('./index');
const { court, sansAccents } = require('../util');

const iso = () => new Date().toISOString();
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const EXTENSIONS = ['fr', 'com'];
const PROPOSITIONS_MAX = 8;
const ETATS = { propose: 'À choisir', achat: 'Achat envoyé', commande: 'Commande en cours', achete: 'Acheté, en branchement', branche: 'Branché, en vérification', actif: 'En ligne sur son domaine', erreur: 'Arrêté' };

const etat = (m) => obj(obj(m && m.dossier).domaine);
const propre = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const valide = (d) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.(fr|com)$/.test(d);
const racine = (nom) => sansAccents(String(nom || '')).toLowerCase().replace(/&/g, ' et ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
// Le projet Vercel de la maison (un par domaine) : son nom suit l'adresse de la maison
const nomProjet = (m) => ('maison-' + String(m.slug || m.id).replace(/[^a-z0-9-]/g, '')).slice(0, 90);

async function ecrire(db, m, patch) {
  const frais = (await db.one('hq_boutiques', { eq: { id: m.id } })) || m;
  const dossier = Object.assign({}, frais.dossier || {}, { domaine: Object.assign({}, etat(frais), patch, { maj_le: iso() }) });
  await db.update('hq_boutiques', { dossier, updated_at: iso() }, { eq: { id: m.id } });
  return Object.assign({}, frais, { dossier });
}

// Les noms à essayer : la marque, les autres noms d'Arthur déjà vérifiés, puis des variantes usuelles
function candidats(m) {
  const mq = m.marque || {}, n = racine(mq.nom || m.nom);
  const arthur = (obj(obj(m.dossier).naming).candidats || []).map((x) => racine(x && x.nom)).filter(Boolean);
  const bases = [n].concat(n ? [n + '-paris', 'maison-' + n, n + '-studio', n + '-design'] : [], arthur.slice(0, 3)).filter((x, k, t) => x && x.length >= 3 && t.indexOf(x) === k);
  const out = [];
  bases.forEach((b) => EXTENSIONS.forEach((e) => out.push(b + '.' + e)));
  return out.filter(valide).slice(0, PROPOSITIONS_MAX * 2);
}

// 1. Les propositions, libres et avec leur prix (aucun achat)
async function proposer(db, c, m) {
  if (!K.estMaison(m)) return { erreur: 'Le domaine se prend pour une maison.' };
  if (!V.branche()) return { erreur: 'L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN) : le registre des domaines passe par lui.' };
  const e = etat(m);
  if (e.etat && e.etat !== 'propose' && e.etat !== 'erreur') return { erreur: 'Un domaine est déjà en route pour cette maison : ' + e.nom + '.' };
  const out = [];
  for (const d of candidats(m)) {
    if (out.filter((x) => x.libre).length >= PROPOSITIONS_MAX) break;
    let libre = null, note = null, prix = null;
    try { libre = await V.disponible(d); } catch (err) { note = court(err.message, 120); }
    if (libre) {
      try { const p = await V.prix(d); prix = { premiere: Number(p.prix), renouvellement: Number(p.renouvellement), annees: p.annees || 1 }; } catch (err) { note = court(err.message, 120); }
    }
    out.push({ domaine: d, libre, prix, note });
  }
  const r = await ecrire(db, m, { etat: 'propose', propositions: out, propose_le: iso(), erreur: null });
  return { maison: r, propositions: out };
}

// Le titulaire du domaine : l'identité du vendeur (celle de ses mentions légales)
function titulaire(v, domaine) {
  v = v || {};
  const MQ = require('../martinique');
  const tel = v.telephone ? (MQ.e164(v.telephone) || v.telephone) : '';
  const cp = String(v.cp || '').trim();
  // (le pays : celui de l'adresse ; un code postal d'outre-mer a son propre code, que le registre du .fr accepte)
  const outremer = { 971: 'GP', 972: 'MQ', 973: 'GF', 974: 'RE', 976: 'YT' }[cp.slice(0, 3)];
  const pays = /^[A-Z]{2}$/.test(String(v.pays || '')) ? v.pays : outremer || 'FR';
  const manque = [!v.prenom && 'le prénom', !v.nom && 'le nom', !v.adresse && 'l\'adresse', !cp && 'le code postal', !v.ville && 'la ville', !tel && 'le téléphone', !v.email && 'l\'e-mail'].filter(Boolean);
  if (/\.fr$/.test(domaine) && !String(v.siret || '').replace(/\s/g, '')) manque.push('le SIRET (le .fr demande l\'immatriculation du titulaire)');
  const contact = { firstName: v.prenom, lastName: v.nom, email: v.email, phone: tel, address1: v.adresse, city: v.ville, state: v.region || v.ville, zip: cp, country: pays, companyName: v.entreprise || undefined };
  // (le .fr : le titulaire est une entreprise, son SIRET en preuve)
  if (/\.fr$/.test(domaine)) contact.additional = { business: 'yes', 'X-FR-LOCAL': String(v.siret || '').replace(/\s/g, '') };
  return { contact, manque };
}

// 2. L'achat, sur le clic de Louis, au prix qu'il a vu (en dollars)
async function acheter(db, c, m, e) {
  e = e || {};
  if (!K.estMaison(m)) return { erreur: 'Le domaine se prend pour une maison.' };
  if (!V.branche()) return { erreur: 'L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN).' };
  const x = etat(m), domaine = propre(e.domaine);
  if (x.etat && ['achat', 'commande', 'achete', 'branche', 'actif'].indexOf(x.etat) >= 0) return { erreur: 'Un domaine est déjà en route pour cette maison : ' + x.nom + '.' };
  if (!valide(domaine)) return { erreur: 'Choisis un domaine en .fr ou en .com.' };
  const vu = Number(e.prix_vu);
  if (!(vu > 0)) return { erreur: 'Le prix vu manque : recharge les propositions.' };
  const v = await require('./publication').vendeurDe(db, c);
  const t = titulaire(v, domaine);
  if (t.manque.length) return { erreur: 'Pour acheter ' + domaine + ', il manque dans ton identité de vendeur (Réglages, Vente) : ' + t.manque.join(', ') + '.' };
  // le registre, maintenant : encore libre, et au même prix
  const libre = await V.disponible(domaine).catch(() => null);
  if (libre !== true) return { erreur: domaine + ' n\'est plus libre : choisis-en un autre.' };
  const p = await V.prix(domaine);
  if (Math.abs(Number(p.prix) - vu) > 0.009) return { erreur: 'Le prix de ' + domaine + ' a changé : ' + Number(p.prix).toFixed(2) + ' $ au lieu de ' + vu.toFixed(2) + ' $. Recharge les propositions.' };
  // l'intention est écrite avant l'achat (un passage coupé ne rachète jamais)
  const R = require('../runtime'), jeton = require('crypto').randomBytes(6).toString('hex'), cle = 'comptoir:domaine:' + m.id;
  if (!(await R.verrouiller(db, cle, 120, jeton))) return { erreur: 'Un achat est déjà en cours pour cette maison.' };
  try {
    const avant = etat((await db.one('hq_boutiques', { eq: { id: m.id } })) || m);
    if (avant.etat && ['achat', 'commande', 'achete', 'branche', 'actif'].indexOf(avant.etat) >= 0) return { erreur: 'Un domaine est déjà en route pour cette maison : ' + avant.nom + '.' };
    m = await ecrire(db, m, { etat: 'achat', nom: domaine, prix_usd: Number(p.prix), renouvellement_usd: Number(p.renouvellement) || null, achat_le: iso(), erreur: null });
    try {
      const r = await V.acheter(domaine, Number(p.prix), t.contact);
      m = await ecrire(db, m, { etat: 'commande', commande: { id: r.orderId || null, le: iso() } });
      return { maison: m, domaine, prix_usd: Number(p.prix) };
    } catch (err) {
      // un refus du registre (prix, titulaire, extension) : rien n'est acheté ; sans réponse, on saura au prochain passage
      if (err.statut >= 400 && err.statut < 500) {
        m = await ecrire(db, m, { etat: 'propose', nom: null, erreur: 'Le registre a refusé ' + domaine + ' : ' + court(err.message, 200) });
        return { erreur: 'Le registre a refusé ' + domaine + ' : ' + court(err.message, 200) + (/\.fr$/.test(domaine) ? ' (essaie le .com)' : '') };
      }
      await ecrire(db, m, { sans_reponse: iso() });
      return { maison: m, domaine, attente: true };
    }
  } finally {
    await R.deverrouiller(db, cle, jeton);
  }
}

// La commande a-t-elle abouti ? (sans numéro de commande : le domaine est-il dans le compte, ou encore libre ?)
async function etatCommande(x) {
  if (x.commande && x.commande.id) {
    const o = await V.commande(x.commande.id).catch(() => null);
    if (!o || o.status === 'draft' || o.status === 'purchasing') return 'attente';
    return o.status === 'failed' ? 'rate' : 'achete';
  }
  const compte = await V.domaineAuCompte(x.nom).catch(() => 'doute');
  if (compte === 'doute') return 'attente';
  if (compte) return 'achete';
  const libre = await V.disponible(x.nom).catch(() => null);
  if (libre === null) return 'attente';
  if (libre) return Date.now() - Date.parse(x.achat_le || 0) > 2 * 3600000 ? 'rate' : 'attente';
  return 'attente';
}
// Le site répond-il sur son domaine (certificat compris) ?
async function repond(domaine, attendu) {
  try {
    const r = await (module.exports._fetch || fetch)('https://' + domaine + '/', { redirect: 'follow', signal: AbortSignal.timeout(12000) });
    if (!r.ok) return false;
    const t = await r.text();
    return !attendu || t.indexOf(attendu) >= 0;
  } catch (e) { return false; }
}

// 3. Le suivi d'une maison (appelé par le passage régulier)
async function suivre(db, m) {
  const x = etat(m);
  if (!x.etat || x.etat === 'propose' || x.etat === 'erreur' || x.etat === 'actif' || !V.branche()) return null;
  const PUB = require('./publication');
  if (x.etat === 'achat' || x.etat === 'commande') {
    const s = await etatCommande(x);
    if (s === 'attente') return null;
    if (s === 'rate') { await ecrire(db, m, { etat: 'propose', nom: null, erreur: 'La commande de ' + x.nom + ' n\'a pas abouti (rien n\'a été débité d\'après le registre) : choisis à nouveau.' }); return { rate: true }; }
    m = await ecrire(db, m, { etat: 'achete', achete_le: iso() });
  }
  if (etat(m).etat === 'achete') {
    // le projet de la maison, public, et le domaine posé dessus (www renvoie au domaine)
    const pj = await PUB.assurerProjetNomme(nomProjet(m));
    await V.ajouterDomaine(pj.id, x.nom);
    await V.ajouterDomaine(pj.id, 'www.' + x.nom, x.nom).catch(() => null);
    m = await ecrire(db, m, { etat: 'branche', projet: pj, branche_le: iso() });
    await PUB.demander(db, 'domaine ' + x.nom).catch(() => null);
    return { branche: true };
  }
  if (etat(m).etat === 'branche') {
    // la vitrine est-elle déployée sur le projet de la maison, et le domaine répond-il avec elle ?
    const e = await PUB.lireEtat(db);
    const d = obj(obj(e.domaines)[x.nom]);
    if (!d.pret_le) {
      // (rien de déployé encore : la maison n'est peut-être pas en ligne ; la publication s'en charge quand elle l'est)
      if (!d.en_cours && m.statut === 'en_ligne' && !e.en_cours && (!d.demande_le || Date.now() - Date.parse(d.demande_le) > 30 * 60000)) await PUB.demander(db, 'domaine ' + x.nom).catch(() => null);
      return null;
    }
    const nom = (m.marque || {}).nom || m.nom;
    if (await repond(x.nom, String(nom).slice(0, 20))) {
      await ecrire(db, m, { etat: 'actif', actif_le: iso() });
      // les anciennes adresses renvoient au domaine, le paiement et les e-mails le prennent
      await PUB.demander(db, 'domaine actif ' + x.nom).catch(() => null);
      return { actif: true };
    }
    // (un nouveau domaine peut mettre quelques heures à répondre partout ; au-delà de deux jours, on le dit)
    if (Date.now() - Date.parse(x.branche_le || iso()) > 48 * 3600000 && !x.alerte) await ecrire(db, m, { alerte: 'Le domaine ne répond pas encore deux jours après son branchement : regarde le projet ' + nomProjet(m) + ' dans Vercel (onglet Domains).' });
  }
  return null;
}
// Le passage régulier : toutes les maisons qui ont un domaine en route
async function tick(db, fin) {
  if (!V.branche()) return { suivis: 0 };
  const ms = (await db.select('hq_boutiques', { eq: { genre: 'maison' }, limit: 200 }).catch(() => [])).filter((m) => { const s = etat(m).etat; return s && ['achat', 'commande', 'achete', 'branche'].indexOf(s) >= 0; });
  let n = 0;
  for (const m of ms) {
    if (fin && Date.now() > fin) break;
    try { await suivre(db, m); n++; } catch (e) { await ecrire(db, m, { erreur: court(e.message, 200), erreur_le: iso() }).catch(() => null); }
  }
  return { suivis: n };
}
// Ce que le Comptoir montre
function publique(m) {
  const x = etat(m);
  return { etat: x.etat || null, etat_nom: x.etat ? ETATS[x.etat] || x.etat : null, nom: x.nom || null, prix_usd: x.prix_usd || null, renouvellement_usd: x.renouvellement_usd || null, propositions: x.propositions || [], erreur: x.erreur || null, alerte: x.alerte || null, actif_le: x.actif_le || null, url: x.etat === 'actif' && x.nom ? 'https://' + x.nom + '/' : null };
}

module.exports = { ETATS, EXTENSIONS, etat, propre, valide, candidats, proposer, titulaire, acheter, suivre, tick, publique, nomProjet, repond };
