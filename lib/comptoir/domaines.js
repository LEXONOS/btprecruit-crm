// Le nom de domaine d'une maison : sa propre adresse (calme.com plutôt que comptoir-boutiques.vercel.app/b/...), plus
// simple à dire, à mettre dans une pub, sur un colis, et que Google range mieux.
//
// 1. Proposer (gratuit) : le nom de la marque (ou celui que Louis tape) et ses variantes, en .com, .design, .studio et
//    .house (ce que le registre de Vercel vend ; il ne vend pas le .fr), libres ou non, avec le prix de chacun
//    (première année ET renouvellement, en dollars, ce que Vercel prend sur la carte du compte).
// 2. Acheter : seulement sur le clic de Louis, au prix qu'il a vu (le registre refuse si le prix a changé). L'intention
//    est écrite AVANT l'achat : un passage coupé ne fait jamais acheter deux fois. Le titulaire : l'identité du vendeur.
// 2 bis. Brancher un domaine déjà à lui (un .fr pris chez OVH, par exemple) : rien n'est acheté ; la tour le pose sur le
//    projet de la maison et lit chez Vercel les enregistrements DNS à créer chez son registrar (A et CNAME, et le TXT de
//    preuve si le domaine est déjà connu ailleurs), qu'elle montre jusqu'à ce qu'ils répondent.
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
// (ce que le registre de Vercel vend et qui va à une maison de design ; le .fr se prend ailleurs, puis se branche)
const EXTENSIONS = ['com', 'design', 'studio', 'house'];
const VENDUES = EXTENSIONS.concat(['shop', 'store', 'gallery', 'furniture', 'art', 'co']);
const PROPOSITIONS_MAX = 8;
const ETATS = { propose: 'À choisir', achat: 'Achat envoyé', commande: 'Commande en cours', achete: 'Acheté, en branchement', branche: 'Branché, en vérification', actif: 'En ligne sur son domaine', erreur: 'Arrêté' };

const etat = (m) => obj(obj(m && m.dossier).domaine);
const propre = (d) => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const tld = (d) => String(d || '').split('.').pop();
const valide = (d) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.[a-z]{2,24}$/.test(d) && VENDUES.indexOf(tld(d)) >= 0;
// (un domaine à soi, pris ailleurs : n'importe quelle extension, jamais une adresse de Vercel ou de la tour)
const valideExterne = (d) => /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) && !/\.vercel\.(app|com)$|\.vercel-dns\.com$/.test(d);
const NON_VENDU = (d) => 'Le .' + tld(d) + ' ne se vend pas ici (le registre de Vercel ne le propose pas) : prends-le chez ton registrar (OVH par exemple), puis « Brancher un domaine que j\'ai déjà ».';
const racine = (nom) => sansAccents(String(nom || '')).toLowerCase().replace(/&/g, ' et ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
// Le projet Vercel de la maison (un par domaine) : son nom suit l'adresse de la maison
const nomProjet = (m) => ('maison-' + String(m.slug || m.id).replace(/[^a-z0-9-]/g, '')).slice(0, 90);

async function ecrire(db, m, patch) {
  const frais = (await db.one('hq_boutiques', { eq: { id: m.id } })) || m;
  const dossier = Object.assign({}, frais.dossier || {}, { domaine: Object.assign({}, etat(frais), patch, { maj_le: iso() }) });
  await db.update('hq_boutiques', { dossier, updated_at: iso() }, { eq: { id: m.id } });
  return Object.assign({}, frais, { dossier });
}

// Les noms à essayer : la marque (ou le nom tapé) dans chaque extension, puis ses variantes et les autres noms d'Arthur
// en .com (le plus simple à dire)
function candidats(m, voulu) {
  const mq = m.marque || {}, v = propre(voulu);
  if (v && v.indexOf('.') > 0) return [v];
  const n = racine(v || mq.nom || m.nom);
  const arthur = v ? [] : (obj(obj(m.dossier).naming).candidats || []).map((x) => racine(x && x.nom)).filter(Boolean);
  // (sans redite : « ourse-studio » ne donne ni ourse-studio.studio, ni ourse-studio-studio.com)
  const mots = n.split('-'), a = (mot) => mots.indexOf(mot) < 0;
  const variantes = n ? [a('paris') && n + '-paris', a('maison') && 'maison-' + n, a('studio') && n + '-studio', a('design') && n + '-design'].filter(Boolean) : [];
  const out = [];
  if (n && n.length >= 2) EXTENSIONS.filter(a).forEach((e) => out.push(n + '.' + e));
  variantes.concat(arthur.slice(0, 3)).filter((x, k, t) => x && x.length >= 3 && x !== n && t.indexOf(x) === k).forEach((b) => out.push(b + '.com'));
  return out.filter((d, k, t) => valide(d) && t.indexOf(d) === k).slice(0, PROPOSITIONS_MAX * 2);
}

// 1. Les propositions, libres et avec leur prix (aucun achat)
async function proposer(db, c, m, voulu) {
  if (!K.estMaison(m)) return { erreur: 'Le domaine se prend pour une maison.' };
  if (!V.branche()) return { erreur: 'L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN) : le registre des domaines passe par lui.' };
  const e = etat(m);
  if (e.etat && e.etat !== 'propose' && e.etat !== 'erreur') return { erreur: 'Un domaine est déjà en route pour cette maison : ' + e.nom + '.' };
  const v = propre(voulu), frVoulu = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.fr$/.test(v);
  if (v && v.indexOf('.') > 0 && !valide(v) && !frVoulu) return { erreur: valideExterne(v) ? NON_VENDU(v) : 'Ce n\'est pas un nom de domaine : ' + court(v, 80) + '.' };
  if (voulu && !racine(v)) return { erreur: 'Tape un nom (des lettres, des chiffres), par exemple le nom de la marque.' };
  const out = [];
  for (const d of frVoulu ? [] : candidats(m, v)) {
    if (out.filter((x) => x.libre).length >= PROPOSITIONS_MAX) break;
    let libre = null, note = null, prix = null;
    try { libre = await V.disponible(d); } catch (err) { note = court(err.message, 120); }
    if (libre) {
      try { const p = await V.prix(d); prix = { premiere: Number(p.prix), renouvellement: Number(p.renouvellement), annees: p.annees || 1 }; } catch (err) { note = court(err.message, 120); }
    }
    out.push({ domaine: d, libre, prix, note });
  }
  // (le .fr de la marque, vu à l'Afnic : il se prend chez un registrar, puis se branche ici)
  const fr = frVoulu ? v : racine(v || (m.marque || {}).nom || m.nom) + '.fr';
  if (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.fr$/.test(fr)) out.push({ domaine: fr, libre: await require('./outils').libreFr(fr), prix: null, ailleurs: true, note: 'à prendre chez ton registrar (OVH par exemple), puis à brancher ici' });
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
  if (!valide(domaine)) return { erreur: valideExterne(domaine) ? NON_VENDU(domaine) : 'Choisis un domaine proposé (.com, .design, .studio, .house).' };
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
        return { erreur: 'Le registre a refusé ' + domaine + ' : ' + court(err.message, 200) };
      }
      await ecrire(db, m, { sans_reponse: iso() });
      return { maison: m, domaine, attente: true };
    }
  } finally {
    await R.deverrouiller(db, cle, jeton);
  }
}

// 2 bis. Un domaine déjà à lui (pris ailleurs) : rien n'est acheté, la tour le branche et montre les réglages DNS
async function brancher(db, c, m, e) {
  e = e || {};
  if (!K.estMaison(m)) return { erreur: 'Le domaine se pose sur une maison.' };
  if (!V.branche()) return { erreur: 'L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN).' };
  const x = etat(m), domaine = propre(e.domaine);
  if (x.etat && ['achat', 'commande', 'achete', 'branche', 'actif'].indexOf(x.etat) >= 0) return { erreur: 'Un domaine est déjà en route pour cette maison : ' + x.nom + '.' };
  if (!valideExterne(domaine)) return { erreur: 'Ce n\'est pas un nom de domaine : ' + court(domaine || '(vide)', 80) + ' (tape-le sans https ni www, par exemple calme.fr).' };
  m = await ecrire(db, m, { etat: 'achete', nom: domaine, externe: true, prix_usd: null, renouvellement_usd: null, achete_le: iso(), erreur: null, alerte: null, dns: null });
  // (le branchement tout de suite : le projet, le domaine posé, les enregistrements à créer chez le registrar)
  await suivre(db, m).catch((err) => ecrire(db, m, { erreur: court(err.message, 200), erreur_le: iso() }));
  return { maison: await db.one('hq_boutiques', { eq: { id: m.id } }), domaine };
}
// Les réglages DNS à faire chez le registrar, lus chez Vercel (et la preuve TXT si le domaine est connu ailleurs)
async function dnsDe(projetId, nom, pose) {
  const verification = pose && pose.verified === false && Array.isArray(pose.verification) ? pose.verification.map((y) => ({ type: y.type, nom: y.domain, valeur: y.value })).slice(0, 2) : [];
  const cfg = await V.configDomaine(nom, projetId).catch(() => null);
  const rang1 = (t) => (Array.isArray(t) ? t.find((y) => Number(y && y.rank) === 1) || t[0] : null) || {};
  const ip = [].concat(rang1(cfg && cfg.recommendedIPv4).value || [])[0];
  const cname = rang1(cfg && cfg.recommendedCNAME).value;
  // (sans réponse de Vercel : les valeurs de sa documentation)
  return { a: ip || '76.76.21.21', cname: String(cname || 'cname.vercel-dns.com').replace(/\.$/, ''), verification, bon: !!(cfg && cfg.misconfigured === false), lu_le: iso() };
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
    const pose = await V.ajouterDomaine(pj.id, x.nom);
    await V.ajouterDomaine(pj.id, 'www.' + x.nom, x.nom).catch(() => null);
    m = await ecrire(db, m, Object.assign({ etat: 'branche', projet: pj, branche_le: iso() }, x.externe ? { dns: await dnsDe(pj.id, x.nom, pose) } : {}));
    await PUB.demander(db, 'domaine ' + x.nom).catch(() => null);
    return { branche: true };
  }
  if (etat(m).etat === 'branche') {
    // (un domaine pris ailleurs : les réglages DNS relus au plus toutes les dix minutes, la preuve TXT redemandée)
    if (x.externe && x.projet && (!x.dns || !x.dns.bon) && (!x.dns || Date.now() - Date.parse(x.dns.lu_le || 0) > 10 * 60000)) {
      const preuve = x.dns && x.dns.verification && x.dns.verification.length ? x.dns.verification : null;
      if (preuve) await V.verifierDomaine(x.projet.id, x.nom).catch(() => null);
      const pose = preuve ? await V.domaineDuProjet(x.projet.id, x.nom).catch(() => null) : null;
      m = await ecrire(db, m, { dns: await dnsDe(x.projet.id, x.nom, pose) });
    }
    // la vitrine est-elle déployée sur le projet de la maison, et le domaine répond-il avec elle ?
    const e = await PUB.lireEtat(db);
    const d = obj(obj(e.domaines)[x.nom]);
    if (!d.pret_le) {
      // (rien de déployé encore : la maison n'est peut-être pas en ligne ; la publication s'en charge quand elle l'est)
      if (!d.en_cours && m.statut === 'en_ligne' && !e.en_cours && (!d.demande_le || Date.now() - Date.parse(d.demande_le) > 30 * 60000)) await PUB.demander(db, 'domaine ' + x.nom).catch(() => null);
      return null;
    }
    if (x.externe && !(etat(m).dns || {}).bon) return null;
    const nom = (m.marque || {}).nom || m.nom;
    if (await repond(x.nom, String(nom).slice(0, 20))) {
      await ecrire(db, m, { etat: 'actif', actif_le: iso() });
      // les anciennes adresses renvoient au domaine, le paiement et les e-mails le prennent
      await PUB.demander(db, 'domaine actif ' + x.nom).catch(() => null);
      return { actif: true };
    }
    // (un nouveau domaine peut mettre quelques heures à répondre partout ; au-delà de deux jours, on le dit)
    if (Date.now() - Date.parse(x.branche_le || iso()) > 48 * 3600000 && !x.alerte) await ecrire(db, m, { alerte: 'Le domaine ne répond pas encore deux jours après son branchement : ' + (x.externe ? 'vérifie chez ton registrar les enregistrements DNS montrés ici, ou ' : '') + 'regarde le projet ' + nomProjet(m) + ' dans Vercel (onglet Domains).' });
  }
  return null;
}
// Le passage régulier : toutes les maisons qui ont un domaine en route
async function tick(db, fin) {
  if (!V.branche()) return { suivis: 0 };
  // (une maison archivée n'est plus suivie ; une commande en cours l'est quand même : elle peut avoir été payée)
  const ms = (await db.select('hq_boutiques', { eq: { genre: 'maison' }, limit: 200 }).catch(() => [])).filter((m) => { const s = etat(m).etat; return s && ['achat', 'commande', 'achete', 'branche'].indexOf(s) >= 0 && (m.statut !== 'archivee' || s === 'achat' || s === 'commande'); });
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
  const dns = x.externe && x.dns ? { a: x.dns.a, cname: x.dns.cname, verification: x.dns.verification || [], bon: !!x.dns.bon } : null;
  return { etat: x.etat || null, etat_nom: x.etat ? (x.externe && x.etat === 'achete' ? 'À toi, en branchement' : ETATS[x.etat] || x.etat) : null, nom: x.nom || null, externe: !!x.externe, dns, prix_usd: x.prix_usd || null, renouvellement_usd: x.renouvellement_usd || null, propositions: x.propositions || [], erreur: x.erreur || null, alerte: x.alerte || null, actif_le: x.actif_le || null, url: x.etat === 'actif' && x.nom ? 'https://' + x.nom + '/' : null };
}

module.exports = { ETATS, EXTENSIONS, VENDUES, etat, propre, valide, valideExterne, candidats, proposer, titulaire, acheter, brancher, dnsDe, suivre, tick, publique, nomProjet, repond };
