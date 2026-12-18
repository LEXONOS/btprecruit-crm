// Les avis des clients. Seul un client qui a acheté peut en déposer un : le lien qu'il reçoit par email, quelques jours
// après la livraison, porte un jeton lié à sa commande (un avis par commande : « achat vérifié »). Aucun avis n'est
// écrit par la tour, aucune contrepartie n'est offerte, et un avis négatif n'est jamais écarté parce qu'il est négatif.
//
// Le cadre (articles L. 111-7-2 et D. 111-16 à D. 111-19 du Code de la consommation, relus le 18 décembre 2026 sur la
// fiche de l'INC) : près des avis, la date de publication, celle des mises à jour, celle de l'expérience de
// consommation, l'existence d'un contrôle et le critère de classement ; dans une rubrique à part, les
// caractéristiques du contrôle, la possibilité de contacter l'auteur, de modifier un avis, l'absence de contrepartie,
// la durée de publication et de conservation, les motifs de refus (dits aussi à l'auteur quand son avis est refusé).
'use strict';
const crypto = require('crypto');
const K = require('./index');
const SEC = require('../createurs/secret');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const DELAI_JOURS = 5;            // la demande d'avis part 5 jours après la livraison
const FENETRE_JOURS = 45;         // et plus du tout 45 jours après
const DUREE_ANS = 3;              // un avis reste publié 3 ans au plus
const TEXTE_MAX = 1500, REPONSE_MAX = 800;
// Les seuls motifs pour lesquels un avis peut être refusé ou retiré (la note n'en fait pas partie)
const MOTIFS = {
  illicite: 'des propos injurieux, diffamatoires ou contraires à la loi',
  personnel: 'des données personnelles (le nom d\'une autre personne, des coordonnées)',
  hors_sujet: 'un contenu qui ne concerne ni le produit ni l\'expérience d\'achat',
  publicite: 'de la publicité, un lien ou un contenu promotionnel',
  illisible: 'un contenu incompréhensible',
  erreur: 'un avis déposé par erreur sur la mauvaise commande'
};

class Refus extends Error { constructor(m, code) { super(m); this.code = code || 400; } }
const erreur = (code, message) => ({ code, corps: { erreur: message } });
const propre = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);

/* ── le lien personnel : numéro de commande + jeton ── */
function jeton(cmd) {
  const k = SEC.cle('avis');
  if (!k) return null;
  return crypto.createHmac('sha256', k).update('avis:' + cmd.id + ':' + cmd.numero).digest('base64url').slice(0, 24);
}
function lienDe(base, cmd) { const j = jeton(cmd); return base && j ? base + 'avis/?a=' + encodeURIComponent(cmd.numero + '.' + j) : null; }
// La commande que désigne une référence « LUM-1042.jeton » dans cette boutique, ou null
async function commandeDe(db, b, ref) {
  const m = /^([A-Z]{3}-\d{4,6})\.([A-Za-z0-9_-]{24})$/.exec(String(ref || '').trim());
  if (!m) return null;
  const cmd = await db.one('hq_commandes', { eq: { numero: m[1], boutique_id: b.id } });
  const j = cmd && jeton(cmd);
  if (!j) return null;
  const a = Buffer.from(j), z = Buffer.from(m[2]);
  return a.length === z.length && crypto.timingSafeEqual(a, z) ? cmd : null;
}

/* ── ce qui se sait d'une commande ── */
// La date de l'expérience de consommation : la livraison (lue dans le journal de la commande), sinon la commande
function experienceDe(cmd) {
  const j = (Array.isArray(cmd.journal) ? cmd.journal : []).find((x) => x && /^Livrée/.test(String(x.quoi || '')));
  return { le: (j && j.le) || cmd.created_at, livree: !!j || cmd.statut === 'livree' };
}
function produitDe(b, cmd) { return ((cmd.lignes || [])[0] || {}).produit || ((b.produit || {}).nom) || (b.marque || {}).nom || b.nom; }
// Le nom affiché par défaut : le prénom et l'initiale du nom (« Léa D. »)
function nomAffiche(nom) {
  const p = String(nom || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'Client';
  const prenom = p[0].charAt(0).toUpperCase() + p[0].slice(1).toLowerCase();
  return p.length > 1 ? prenom + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : prenom;
}
// Le contrôle automatique, le même pour tous les avis quelle que soit leur note : un lien, des coordonnées, une
// grossièreté. Il ne refuse rien : il retient l'avis pour que le vendeur le lise avant publication.
const GROS = /\b(connard|connasse|encul[eé]s?|salope?s?|put(e|ain)s?|pd|nique|ntm|fdp|batard|bâtard|merdeux|trou du cul|va te faire)\b/i;
function controle(texte, auteur) {
  const t = String(texte || '') + ' ' + String(auteur || '');
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(t) || /(?:\+|00)\d[\d .-]{8,}\d|\b0[1-9](?:[ .-]?\d{2}){4}\b/.test(t)) return 'des coordonnées (email ou téléphone)';
  if (/https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}|\b[a-z0-9-]{3,}\.(com|fr|net|org|io|shop|store|co|eu|be|ch|xyz)\b/i.test(t)) return 'un lien ou une adresse de site';
  if (GROS.test(t)) return 'un mot grossier';
  return null;
}

/* ── la demande d'avis, par email ── */
function texteDemande(b, cmd, lien) {
  const nom = (b.marque || {}).nom || b.nom, prenom = (cmd.client || {}).nom ? ' ' + String(cmd.client.nom).trim().split(/\s+/)[0] : '';
  return {
    sujet: 'Votre avis sur votre commande ' + cmd.numero,
    texte: 'Bonjour' + prenom + ',\n\nVotre commande ' + cmd.numero + ' est arrivée il y a quelques jours. Que pensez-vous de ' + produitDe(b, cmd) + ' ?\n\n' +
      'Votre avis aide les prochains clients à choisir, qu\'il soit bon ou moins bon. Il prend une minute.\n\nDonner mon avis : ' + lien + '\n\n' +
      'Ce lien est personnel : il prouve que vous avez acheté ce produit. Aucune contrepartie n\'est offerte en échange d\'un avis. Vous ne souhaitez pas en donner ? Ignorez simplement cet email : nous ne vous relancerons pas.\n\n' + nom
  };
}
async function demander(db, b, cmd, base) {
  const M = require('../mail');
  const email = (cmd.client || {}).email, lien = lienDe(base, cmd);
  if (!M.branchee() || !EMAIL.test(email || '') || !lien || cmd.test === true || cmd.statut !== 'livree') return false;
  // la ligne est posée avant l'envoi (une seule demande par commande, même si deux passages se croisent)
  let ligne;
  try { ligne = (await db.insert('hq_comptoir_avis', { boutique_id: b.id, createur_id: b.createur_id, commande_id: cmd.id, statut: 'demande', experience_le: experienceDe(cmd).le, demande_le: iso(), journal: [{ le: iso(), quoi: 'Avis demandé par email' }] }))[0]; }
  catch (e) { return false; }
  if (!ligne) return false;
  const t = texteDemande(b, cmd, lien);
  try {
    await M.envoyer({ to: email, subject: t.sujet, text: t.texte, html: require('./courriel').html(b, { sujet: t.sujet, titre: 'Qu\'en avez-vous pensé ?', texte: t.texte, bouton: { texte: 'Donner mon avis', url: lien }, adresse: base }), nom: (b.marque || {}).nom || b.nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
  } catch (e) {
    await db.remove('hq_comptoir_avis', { eq: { id: ligne.id, statut: 'demande' } }).catch(() => {});
    throw e;
  }
  return true;
}

/* ── le client : lire sa page, déposer ou modifier son avis ── */
async function boutiqueDe(db, slug) {
  if (!/^[a-z0-9-]{3,48}$/.test(String(slug || ''))) return null;
  const b = await db.one('hq_boutiques', { eq: { slug } });
  return b && ['en_ligne', 'pause', 'prete'].indexOf(b.statut) >= 0 ? b : null;
}
const dateFr = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
async function lire(db, corps) {
  const b = await boutiqueDe(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  const cmd = await commandeDe(db, b, corps.ref);
  if (!cmd) return erreur(404, 'Ce lien d\'avis n\'est pas reconnu. Utilisez le lien reçu par email.');
  if (cmd.test === true) return erreur(409, 'Cette commande est une commande d\'essai : elle ne donne pas lieu à un avis.');
  const a = await db.one('hq_comptoir_avis', { eq: { commande_id: cmd.id } });
  const x = experienceDe(cmd);
  return { code: 200, corps: { avis: { produit: produitDe(b, cmd), numero: cmd.numero, experience: (x.livree ? 'Commande livrée le ' : 'Commande passée le ') + dateFr(x.le), auteur: (a && a.auteur) || nomAffiche((cmd.client || {}).nom), note: (a && a.note) || null, texte: (a && a.texte) || '', statut: a && a.note ? a.statut : null, motif: a && a.statut === 'refuse' && a.motif ? MOTIFS[a.motif] || null : null } } };
}
async function deposer(db, corps) {
  const b = await boutiqueDe(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  if (corps.site) return { code: 200, corps: { ok: true } };          // le piège à robots
  const cmd = await commandeDe(db, b, corps.ref);
  if (!cmd) return erreur(404, 'Ce lien d\'avis n\'est pas reconnu. Utilisez le lien reçu par email.');
  if (cmd.test === true) return erreur(409, 'Cette commande est une commande d\'essai : elle ne donne pas lieu à un avis.');
  if (['remboursee', 'annulee'].indexOf(cmd.statut) >= 0 && !experienceDe(cmd).livree) return erreur(409, 'Cette commande a été annulée avant sa livraison : elle ne donne pas lieu à un avis.');
  const note = Number(corps.note);
  if (!Number.isInteger(note) || note < 1 || note > 5) return erreur(400, 'Choisissez une note, de 1 à 5 étoiles.');
  if (corps.accepte !== true) return erreur(400, 'Cochez la case pour accepter la publication de votre avis.');
  const texte = propre(corps.texte, TEXTE_MAX), auteur = propre(corps.auteur, 40).replace(/\n/g, ' ') || nomAffiche((cmd.client || {}).nom);
  const deja = await db.one('hq_comptoir_avis', { eq: { commande_id: cmd.id } });
  const premier = !deja || !deja.note;
  // un avis refusé puis corrigé est toujours relu par le vendeur avant de paraître
  const signal = controle(texte, auteur) || (deja && deja.statut === 'refuse' ? 'une correction après un refus' : null);
  const statut = signal ? 'a_verifier' : 'publie', t = iso(), x = experienceDe(cmd);
  const patch = { statut, note, texte, auteur, signal, motif: null, experience_le: x.le, experience: x.livree ? 'livraison' : 'commande', modifie_le: premier ? null : t, publie_le: statut === 'publie' ? ((deja && deja.publie_le) || t) : null, updated_at: t,
    journal: [{ le: t, quoi: (premier ? 'Avis déposé' : 'Avis modifié par son auteur') + ' : ' + note + ' sur 5' + (signal ? ' · retenu pour lecture (' + signal + ')' : ' · publié') }].concat((deja && deja.journal) || []).slice(0, 30) };
  let ligne;
  if (deja) { await db.update('hq_comptoir_avis', patch, { eq: { id: deja.id } }); ligne = Object.assign({}, deja, patch); }
  else ligne = (await db.insert('hq_comptoir_avis', Object.assign({ boutique_id: b.id, createur_id: b.createur_id, commande_id: cmd.id, depose_le: t }, patch)))[0];
  if (deja && !deja.depose_le) await db.update('hq_comptoir_avis', { depose_le: t }, { eq: { id: deja.id } });
  await republier(db);
  await prevenirVendeur(db, b, cmd, ligne, premier).catch(() => null);
  return { code: 200, corps: { ok: true, avis: { statut, note, publie: statut === 'publie' } } };
}
// La boutique se republie au prochain passage (les avis sont dans ses pages)
async function republier(db) { await require('./publication').ecrireEtat(db, { a_publier: true }).catch(() => null); }

async function prevenirVendeur(db, b, cmd, a, premier) {
  const M = require('../mail');
  if (!M.branchee()) return false;
  const to = await require('./commandes').adresseVendeur(db, b);
  if (!to) return false;
  const nom = (b.marque || {}).nom || b.nom, base = require('./publication').tourApi().replace(/\/api\/comptoir$/, '');
  await M.envoyer({ to, subject: court((a.statut === 'a_verifier' ? 'Un avis à lire avant publication : ' : premier ? 'Nouvel avis : ' : 'Avis modifié : ') + a.note + ' sur 5 (' + nom + ')', 150),
    text: a.auteur + ' a ' + (premier ? 'donné' : 'modifié') + ' son avis sur la commande ' + cmd.numero + ' : ' + a.note + ' sur 5.\n\n' + (a.texte || '(sans commentaire)') + '\n\n' +
      (a.statut === 'a_verifier' ? 'Il n\'est pas publié : le contrôle automatique a relevé ' + a.signal + '. Lis-le, puis publie-le ou refuse-le (avec un motif, que le client recevra).' : 'Il est publié sur la boutique. Tu peux lui répondre en public. Tu ne peux le retirer que pour un des motifs prévus (jamais parce qu\'il est négatif).') +
      '\n\nOuvrir : ' + base + '/comptoir#/b/' + b.id, nom: 'Le Comptoir', transactionnel: true });
  return true;
}

/* ── le vendeur : publier, refuser (avec un motif, dit au client), répondre en public ── */
async function moderer(db, c, id, o) {
  const a = await db.one('hq_comptoir_avis', { eq: { id, createur_id: c.id } });
  if (!a || !a.note) throw new Refus('avis introuvable', 404);
  const t = iso();
  if (o.action === 'publier') {
    if (a.statut === 'publie') return a;
    const patch = { statut: 'publie', motif: null, publie_le: a.publie_le || t, updated_at: t, journal: [{ le: t, quoi: 'Publié par le vendeur' }].concat(a.journal || []).slice(0, 30) };
    await db.update('hq_comptoir_avis', patch, { eq: { id } });
    await republier(db);
    return Object.assign({}, a, patch);
  }
  if (o.action === 'refuser') {
    if (!MOTIFS[o.motif]) throw new Refus('Choisis le motif du refus : il est dit au client.', 400);
    if (a.statut === 'refuse' && a.motif === o.motif) return a;
    const etait = a.statut;
    const patch = { statut: 'refuse', motif: o.motif, updated_at: t, journal: [{ le: t, quoi: (etait === 'publie' ? 'Retiré' : 'Refusé') + ' par le vendeur : ' + MOTIFS[o.motif] }].concat(a.journal || []).slice(0, 30) };
    await db.update('hq_comptoir_avis', patch, { eq: { id } });
    if (etait === 'publie') await republier(db);
    const email = await direAuteur(db, Object.assign({}, a, patch)).catch((e) => 'non parti : ' + court(e.message, 120));
    return Object.assign({}, a, patch, { email });
  }
  if (o.action === 'supprimer') {
    const etait = a.statut;
    const patch = { statut: 'refuse', motif: 'demande', texte: '', reponse: null, reponse_le: null, updated_at: t, journal: [{ le: t, quoi: 'Supprimé à la demande de son auteur' }].concat(a.journal || []).slice(0, 30) };
    await db.update('hq_comptoir_avis', patch, { eq: { id } });
    if (etait === 'publie') await republier(db);
    return Object.assign({}, a, patch);
  }
  throw new Refus('action inconnue', 400);
}
// L'auteur d'un avis refusé en connaît le motif, et peut le corriger avec son lien
async function direAuteur(db, a) {
  const M = require('../mail');
  const cmd = await db.one('hq_commandes', { eq: { id: a.commande_id } });
  const b = await db.one('hq_boutiques', { eq: { id: a.boutique_id } });
  const email = cmd && (cmd.client || {}).email;
  if (!M.branchee() || !b || !EMAIL.test(email || '')) return 'pas d\'email';
  const PUB = require('./publication');
  const base = PUB.url(await PUB.lireEtat(db).catch(() => ({})), b), lien = lienDe(base, cmd), nom = (b.marque || {}).nom || b.nom;
  const sujet = 'Votre avis sur la commande ' + cmd.numero + ' n\'est pas publié';
  const texte = 'Bonjour' + ((cmd.client || {}).nom ? ' ' + String(cmd.client.nom).trim().split(/\s+/)[0] : '') + ',\n\nMerci d\'avoir pris le temps de donner votre avis. Nous ne pouvons pas le publier tel quel : il contient ' + MOTIFS[a.motif] + '.\n\n' +
    'Ce n\'est pas lié à votre note : un avis négatif est publié comme les autres.' + (lien ? ' Vous pouvez le modifier avec votre lien personnel, il sera relu.\n\nModifier mon avis : ' + lien : '') + '\n\nUne question ? Répondez simplement à cet email.\n\n' + nom;
  await M.envoyer({ to: email, subject: sujet, text: texte, html: require('./courriel').html(b, { sujet, texte, bouton: lien ? { texte: 'Modifier mon avis', url: lien } : null, adresse: base }), nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
  return 'envoyé';
}
async function repondre(db, c, id, texte) {
  const a = await db.one('hq_comptoir_avis', { eq: { id, createur_id: c.id } });
  if (!a || !a.note) throw new Refus('avis introuvable', 404);
  const r = propre(texte, REPONSE_MAX), t = iso();
  const patch = { reponse: r || null, reponse_le: r ? t : null, updated_at: t, journal: [{ le: t, quoi: r ? 'Réponse publique du vendeur' : 'Réponse du vendeur retirée' }].concat(a.journal || []).slice(0, 30) };
  await db.update('hq_comptoir_avis', patch, { eq: { id } });
  if (a.statut === 'publie') await republier(db);
  return Object.assign({}, a, patch);
}

/* ── ce que la vitrine montre : les avis publiés, du plus récent au plus ancien, trois ans au plus ── */
async function publics(db, b) {
  const depuis = new Date(Date.now() - DUREE_ANS * 365.25 * 86400000).toISOString();
  const rs = await db.select('hq_comptoir_avis', { eq: { boutique_id: b.id, statut: 'publie' }, gte: { publie_le: depuis }, order: ['publie_le.desc'], limit: 300 }).catch(() => []);
  const liste = rs.filter((x) => x.note >= 1 && x.note <= 5).map((x) => ({ note: x.note, texte: x.texte || '', auteur: x.auteur || 'Client', publie_le: x.publie_le, modifie_le: x.modifie_le || null, experience_le: x.experience_le || null, experience: x.experience === 'commande' ? 'commande' : 'livraison', reponse: x.reponse || null, reponse_le: x.reponse_le || null }));
  const n = liste.length;
  return { n, moyenne: n ? Math.round((liste.reduce((s, x) => s + x.note, 0) / n) * 10) / 10 : null, repartition: [5, 4, 3, 2, 1].map((k) => liste.filter((x) => x.note === k).length), liste };
}
// Ce que la page de Louis reçoit pour une boutique
async function vueBoutique(db, c, b) {
  const rs = await db.select('hq_comptoir_avis', { eq: { boutique_id: b.id, createur_id: c.id }, order: ['updated_at.desc'], limit: 300 }).catch(() => []);
  const ids = Array.from(new Set(rs.map((x) => x.commande_id)));
  const cmds = new Map((ids.length ? await db.select('hq_commandes', { in: { id: ids }, select: 'id,numero', limit: 400 }).catch(() => []) : []).map((x) => [x.id, x]));
  const deposes = rs.filter((x) => x.note);
  const pub = deposes.filter((x) => x.statut === 'publie');
  return {
    demande: (c.reglages || {}).comptoir_avis_demande === true, delai_jours: DELAI_JOURS, motifs: MOTIFS,
    demandes: rs.length, deposes: deposes.length, publies: pub.length, a_verifier: deposes.filter((x) => x.statut === 'a_verifier').length,
    moyenne: pub.length ? Math.round((pub.reduce((s, x) => s + x.note, 0) / pub.length) * 10) / 10 : null,
    liste: deposes.map((x) => ({ id: x.id, commande: (cmds.get(x.commande_id) || {}).numero || null, commande_id: x.commande_id, statut: x.statut, note: x.note, texte: x.texte || '', auteur: x.auteur, signal: x.signal || null, motif: x.motif === 'demande' ? 'supprimé à la demande de son auteur' : x.motif ? MOTIFS[x.motif] || x.motif : null, depose_le: x.depose_le, modifie_le: x.modifie_le, publie_le: x.publie_le, experience_le: x.experience_le, reponse: x.reponse || '', reponse_le: x.reponse_le }))
  };
}

/* ── le passage régulier : les demandes d'avis, si le compte les a allumées ── */
async function tick(db, fin, opts) {
  const C = require('../createurs');
  const PUB = require('./publication');
  opts = opts || {};
  const out = { demandes: 0 };
  if (!require('../mail').branchee() || !SEC.cle('avis')) return out;
  const comptes = await db.select('hq_createurs', { eq: { statut: 'active' }, limit: 100 }).catch(() => []);
  let etat = null;
  for (const c of comptes) {
    if (Date.now() > fin - 25000) break;
    if (!K.ouvert(c) || (c.reglages || {}).comptoir_avis_demande !== true) continue;
    const heure = opts.heure != null ? opts.heure : C.heureDe(c);
    if (heure < 9 || heure >= 19) continue;
    // un regard par heure et par compte
    const cle = 'comptoir:avis:' + c.id, vu = await db.one('hq_config', { eq: { key: cle } }).catch(() => null);
    if (vu && vu.value && Date.now() - Date.parse(vu.value.le) < 3600000) continue;
    await db.upsert('hq_config', { key: cle, value: { le: iso() }, updated_at: iso() }, { onConflict: 'key' }).catch(() => {});
    const cmds = await db.select('hq_commandes', { eq: { createur_id: c.id, statut: 'livree' }, gte: { updated_at: new Date(Date.now() - (FENETRE_JOURS + 15) * 86400000).toISOString() }, order: ['updated_at.asc'], limit: 400 }).catch(() => []);
    const bs = new Map();
    let n = 0;
    for (const cmd of cmds) {
      if (n >= 20 || Date.now() > fin - 25000) break;
      if (cmd.test === true) continue;
      const age = (Date.now() - Date.parse(experienceDe(cmd).le)) / 86400000;
      if (!(age >= DELAI_JOURS && age <= FENETRE_JOURS)) continue;
      if (await db.one('hq_comptoir_avis', { eq: { commande_id: cmd.id } }).catch(() => true)) continue;
      if (!bs.has(cmd.boutique_id)) bs.set(cmd.boutique_id, await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } }).catch(() => null));
      const b = bs.get(cmd.boutique_id);
      if (!b || b.statut !== 'en_ligne') continue;
      etat = etat || await PUB.lireEtat(db).catch(() => ({}));
      try { if (await demander(db, b, cmd, PUB.url(etat, b))) { n++; out.demandes++; } }
      catch (e) { console.warn('[comptoir] demande d\'avis non partie (' + cmd.numero + ') : ' + court(e.message, 160)); break; }
    }
  }
  return out;
}

module.exports = { MOTIFS, DELAI_JOURS, FENETRE_JOURS, DUREE_ANS, TEXTE_MAX, REPONSE_MAX, Refus, jeton, lienDe, commandeDe, experienceDe, nomAffiche, controle, texteDemande, demander, lire, deposer, moderer, repondre, publics, vueBoutique, tick, dateFr };
