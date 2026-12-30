// L'API du Comptoir (/comptoir), la machine à boutiques de la tour.
// Deux portes :
// - le Comptoir lui-même (même origine, session du studio __Host-studio) : les boutiques du compte, leur chaîne, leur
//   aperçu, les modifications, la mise en ligne, les ventes, les commandes et les messages des clients ;
// - les boutiques en ligne (un autre domaine, sans cookie, CORS ouvert) : commander, confirmer, suivi, contact. Rien n'y
//   est cru sur parole : les prix sont refaits ici, chaque appel est compté par adresse.
// Le passage régulier (cron Vercel, CRON_SECRET) fait avancer les boutiques, suit les déploiements et relève Stripe.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const A = require('../lib/acces');
const C = require('../lib/createurs');
const AC = require('../lib/createurs/acces');
const SEC = require('../lib/createurs/secret');
const CL = require('../lib/createurs/claude');
const K = require('../lib/comptoir');
const DA = require('../lib/comptoir/directions');
const VT = require('../lib/comptoir/vitrine');
const L = require('../lib/comptoir/vitrine/legal');
const CLIENT = require('../lib/comptoir/vitrine/client');
const IM = require('../lib/comptoir/images');
const P = require('../lib/comptoir/paiement');
const PUB = require('../lib/comptoir/publication');
const CH = require('../lib/comptoir/chaine');
const MA = require('../lib/comptoir/equipe/marque');
const MS = require('../lib/comptoir/maisons');
const TR = require('../lib/comptoir/trio');
const PH = require('../lib/comptoir/equipe/photos');
const PL = require('../lib/comptoir/equipe/plateaux');
const CMD = require('../lib/comptoir/commandes');
const AG = require('../lib/comptoir/agents');
const LV = require('../lib/comptoir/livrables');
const RD = require('../lib/comptoir/radar');
const CJ = require('../lib/comptoir/cj');
const CAT = require('../lib/comptoir/catalogue');
const PRET = require('../lib/comptoir/pret');
const BT = require('../lib/comptoir/battement');
const E = require('../lib/comptoir/economie');
const POULS = require('../lib/comptoir/pouls');
const CRO = require('../lib/comptoir/equipe/croissance');
const VI = require('../lib/comptoir/equipe/videos');
const M3 = require('../lib/comptoir/equipe/modele3d');
const RU = require('../lib/comptoir/equipe/rushes');
const FI = require('../lib/comptoir/equipe/films');
const RC = require('../lib/comptoir/recherches-cj');
const RX = require('../lib/comptoir/equipe/reseaux');
const WOOP = require('../lib/comptoir/woopsocial');
const SAV = require('../lib/comptoir/equipe/sav');
const AP = require('../lib/comptoir/equipe/appro');
const REL = require('../lib/comptoir/equipe/relations');
const TF = require('../lib/comptoir/transfert');
const TT = require('../lib/comptoir/tiktok');
const PI = require('../lib/comptoir/pilotage');
const RB = require('../lib/comptoir/remboursement');
const AV = require('../lib/comptoir/avis');
const RS = require('../lib/comptoir/retour-stock');
const VS = require('../lib/comptoir/visite');
const RL = require('../lib/comptoir/releve');
const RG = require('../lib/comptoir/registres');
const FA = require('../lib/comptoir/factures');
const MAIL = require('../lib/mail');
const UPP = require('../lib/createurs/publication');
const G = require('../lib/studio/github');
const { open } = require('../lib/db');
const { court, nettoie } = require('../lib/util');

const iso = () => new Date().toISOString();
const json = (res, code, obj) => A.repondre(res, code, obj);
// Une commande telle que la page de Louis la reçoit : son état chez le fournisseur, la date promise au client (si elle
// est encore en route), le client prévenu d'un retard, et ce que Stripe a rendu
// hote : l'adresse des boutiques en ligne (pour les liens des CGV dans les preuves d'un litige)
function vuePro(x, b, cle, hote, pieces) {
  const base = b && b.slug && hote ? 'https://' + hote + '/b/' + b.slug + '/' : null;
  return Object.assign({}, x, { pieces: (pieces || []).map((p) => FA.vuePiece(p, '/api/comptoir')), appro: AP.publique(x), reclamation: REL.publique(x), reclamation_non: REL.possible(x), promis: b ? PI.promesse(x, b) : null, retard_prevenu: CMD.retardPrevenu(x), remboursement: RB.publique(x, cle), paiement: RL.publique(x, b, base, cle ? cle.mode : null) });
}
async function vueProDe(db, c, x) {
  const b = await db.one('hq_boutiques', { eq: { id: x.boutique_id }, select: 'id,nom,slug,offre,reglages' }).catch(() => null);
  return Object.assign(vuePro(x, b, P.cleDe(c), RL.litigeDe(x) ? (await PUB.lireEtat(db).catch(() => ({}))).hote : null, await FA.deCommande(db, x)), { boutique: b ? b.nom : '' });
}
const okId = (x) => /^\d{1,12}$/.test(String(x || ''));
const PUBLIQUES = { commander: { max: 30 }, confirmer: { max: 40 }, suivi: { max: 12 }, contact: { max: 6 }, retractation: { max: 8 }, vu: { max: 400 }, avis_lire: { max: 30 }, avis_deposer: { max: 8 }, retour_stock: { max: 6 } };
const POLICES = path.join(__dirname, '../lib/sites/polices');

function corps(req) {
  let b = req.body;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
function repondrePublic(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(obj === null ? '' : JSON.stringify(obj));
}

/* ── upload-post : les profils du compte et leurs comptes reliés, gardés à côté de la clé ── */
async function majProfils(db, c, profil) {
  const r = await RX.profils(c);
  const up = Object.assign({}, (c.secrets || {}).uploadpost);
  const avant = up.comptoir || {};
  const pages = Object.assign({}, avant.pages || {});
  // les Pages Facebook du profil demandé (quand il a un compte Facebook relié)
  const p = r.profils.find((x) => x.username === profil);
  if (p && p.comptes.facebook) pages[p.username] = await RX.pagesFacebook(c, p.username).catch(() => pages[p.username] || []);
  Object.keys(pages).forEach((k) => { if (!r.profils.some((x) => x.username === k)) delete pages[k]; });
  up.comptoir = { plan: r.plan, limite: r.limite, profils: r.profils, pages, maj_le: iso() };
  await db.update('hq_createurs', { secrets: Object.assign({}, c.secrets || {}, { uploadpost: up }), updated_at: iso() }, { eq: { id: c.id } });
  return db.one('hq_createurs', { eq: { id: c.id } });
}
/* ── WoopSocial : les projets du compte et leurs comptes reliés, gardés à côté de la clé ── */
async function majWoop(db, c) {
  const lu = await RX.lireWoop(c);
  const wo = Object.assign({}, (c.secrets || {}).woopsocial, { comptoir: lu });
  await db.update('hq_createurs', { secrets: Object.assign({}, c.secrets || {}, { woopsocial: wo }), updated_at: iso() }, { eq: { id: c.id } });
  return db.one('hq_createurs', { eq: { id: c.id } });
}
// la page d'upload-post où relier ses comptes (48 heures), avec le retour au Comptoir
async function lienConnexionReseaux(c, profil, retour) {
  if (!/^[A-Za-z0-9_.-]{3,40}$/.test(profil)) throw new Error('profil inconnu');
  const d = await UPP.appel(UPP.cle(c), 'POST', '/uploadposts/users/generate-jwt', {
    username: profil, redirect_url: retour, platforms: RX.ORDRE, language: 'fr',
    connect_title: 'Relie les comptes de ta boutique', connect_description: 'Le Comptoir publiera les pubs de la boutique sur les comptes que tu relies ici.', redirect_button_text: 'Revenir au Comptoir'
  });
  if (!d.access_url || !/^https:\/\//.test(d.access_url)) throw new Error('upload-post n\'a pas rendu de lien');
  return d.access_url;
}

/* ── un fil du service client, tel que la page le montre ── */
async function vueFil(db, c, b, racine) {
  const messages = await SAV.messagesDuFil(db, racine);
  const f = await SAV.faits(db, b, racine, messages);
  const s = racine.sav || {};
  return {
    fil: SAV.resumeFil(racine, messages.slice(1), b.nom), messages: messages.map(SAV.vueMessage),
    sav: { categorie: s.categorie || null, categorie_nom: s.categorie_nom || null, resume: s.resume || null, urgence: s.urgence || null, besoin_louis: s.besoin_louis !== false, raison_louis: s.raison_louis || null, a_faire: s.a_faire || [], controle: s.controle || [],
      brouillon: s.brouillon ? { sujet: s.brouillon.sujet, texte: s.brouillon.texte, consigne: s.brouillon.consigne || null } : null, erreur: s.erreur || null, note_boite: s.note_boite || null, envois: s.envois || [] },
    faits: { commandes: f.commandes, autre_email: f.commandes_d_un_autre_email, introuvables: f.commandes_introuvables, politique: f.politique, liens: f.liens },
    boite: MAIL.branchee(), signature: SAV.signature(b, c, false)
  };
}

/* ── les boutiques du compte ── */
async function maBoutique(db, c, id) { return okId(id) ? db.one('hq_boutiques', { eq: { id: Number(id), createur_id: c.id } }) : null; }
async function vue(db, c, b) {
  const pub = await PUB.lireEtat(db);
  // (un produit d'une maison se montre avec la marque de sa maison)
  if (K.dansMaison(b)) { const m0 = await db.one('hq_boutiques', { eq: { id: b.maison_id, createur_id: c.id } }).catch(() => null); if (m0) b = K.avecMaison(b, m0); }
  const liens = await IM.liens((b.images || []).map((i) => i.chemin).concat(LV.chemins(b), VI.chemins(b), VI.cheminsPlan(b), M3.chemins(b), RU.chemins(b), PH.chemins(b), PL.chemins(b), FI.chemins(b)), 6 * 3600).catch(() => ({}));
  const vendeur = await PUB.vendeurDe(db, c);
  const nb = await db.count('hq_commandes', { eq: { boutique_id: b.id } }).catch(() => 0);
  const nm = await db.count('hq_comptoir_messages', { eq: { boutique_id: b.id, statut: 'nouveau' }, is: { fil: null } }).catch(() => 0);
  const nr = await db.count('hq_comptoir_retractations', { eq: { boutique_id: b.id, statut: 'recue' } }).catch(() => 0);
  const na = await db.count('hq_comptoir_avis', { eq: { boutique_id: b.id, statut: 'a_verifier' } }).catch(() => 0);
  const urlBoutique = b.statut === 'en_ligne' || b.statut === 'pause' ? PUB.url(pub, b) : null;
  const reseaux = RX.publique(b, c, urlBoutique);
  reseaux.visites = reseaux.posts.length ? await RX.visites(db, b) : {};
  // les missions faites dont le livrable est vide, et ce que les reprendre coûte à peu près
  const vides = CH.aReprendre(b);
  const psMaison = K.estMaison(b) ? await MS.produits(db, b) : null;
  const out = K.publique(b, {
    liens, url: urlBoutique, en_ligne: !!b.publie_le && b.statut === 'en_ligne', reseaux, appro: Object.assign(AP.vueBoutique(b, c), { retour: await RS.vueBoutique(db, b), relations: K.estMaison(b) ? null : await REL.vueBoutique(db, c, b, vendeur) }),
    publication: { en_cours: !!pub.en_cours && (pub.en_cours.boutiques || []).indexOf(b.id) >= 0, erreur: pub.erreur || null, hote: pub.hote || null },
    reprise: vides.length ? { missions: vides, devis: CH.devisReprise(c, vides) } : null, concept_devis: CH.devisReprise(c, ['concept']),
    // les photos gardées que Nils n'a jamais regardées (elles peuvent porter du texte), et ce que les relire coûte
    photos_non_vues: (function () { const n = K.photosNonVues(b).length; return n ? { n, devis: CH.devisPhotos(c, n) } : null; })(),
    // les photos du fournisseur ratées à la lecture de la fiche, et ce que les faire regarder par Nils coûtera
    photos_reprise: (function () { const s = b.source || {}, n = Number(s.photos_ratees) || 0; return n && ((s.cj || {}).pid || s.lien) ? { n, devis: CH.devisPhotos(c, n) } : null; })(),
    import: (b.source || {}).import ? TF.diffDe(b) : null,
    tiktok_shop: TT.etat(b, vendeur),
    refaire_marque: { devis: CH.devisReprise(c, ['logo']), possible: (b.statut === 'fabrication' || b.statut === 'en_ligne') && ((b.chaine || {}).logo || {}).etat === 'fait' && !((b.chaine || {}).logo || {}).reprise },
    verifs: psMaison ? AG.verifierMaison(b, vendeur, psMaison.filter((p) => ['prete', 'en_ligne'].indexOf(p.statut) >= 0)) : AG.verifier(b, vendeur), vendeur_manque: L.manques(vendeur), visite: VS.publique(b), commandes: nb, messages_nouveaux: nm, retractations: nr, avis_a_lire: na, videos: VI.publique(b), modele3d: M3.publique(b), films: FI.publique(b), rushes: RU.publique(b), studio_photo: PH.publique(b, c), plateau: PL.publique(b)
  });
  if (psMaison) {
    const ps = psMaison;
    const liensP = await IM.liens(ps.map((p) => K.resume(p).image).filter(Boolean), 6 * 3600).catch(() => ({}));
    out.maison = {
      produits: ps.map((p) => K.resume(p, { image_url: liensP[K.resume(p).image] || null, url: p.statut === 'en_ligne' ? PUB.url(pub, p) : null, collection: ((p.source || {}).maison || {}).collection || null, role: ((p.source || {}).maison || {}).role || null, prochaine: K.prochaine(p), studio: (p.studio_photo || {}).etat || null, studio_possible: !PH.demandable(p, c) })),
      photos_devis: Math.min(PH.reglagesDe(c).plafond, PH.devis()),
      assortiment: (b.dossier || {}).assortiment || null, gamme: (b.source || {}).gamme || 'classique', secteur: (b.source || {}).secteur || '', notes: (b.source || {}).notes || '', marque_prete: K.marquePrete(b),
      // (les collections qui ont encore une pièce, sous leur nom public, pour les renommer dans les consignes)
      collections: (((b.dossier || {}).assortiment || {}).collections || []).filter((x) => x && x.cle && ps.some((p) => p.statut !== 'archivee' && ((p.source || {}).maison || {}).collection === x.cle))
        .map((x) => ({ cle: x.cle, nom: ((((b.contenu || {}).collections || []).find((y) => y && y.cle === x.cle) || {}).nom) || x.nom, pieces: ps.filter((p) => p.statut !== 'archivee' && ((p.source || {}).maison || {}).collection === x.cle).length })),
      // (la collection de chaque pièce, pour la changer dans les consignes)
      pieces_collections: ps.filter((p) => p.statut !== 'archivee').map((p) => ({ id: p.id, nom: ((p.contenu || {}).titre_produit) || p.nom, collection: ((p.source || {}).maison || {}).collection || null })),
      pieces: MS.piecesVoulues((b.source || {}).pieces), style: (b.source || {}).direction || 'auto',
      // (ce que la fabrication d'un produit coûte en Claude : la fiche, l'offre, le SEO, les textes, l'audit, la relecture)
      devis_produit: CH.devisReprise(c, K.PRODUIT_FAB),
      domaine: require('../lib/comptoir/domaines').publique(b),
      // (les pages de la maison, pour l'aperçu : l'index, l'atelier, chaque collection, le journal)
      pages: [{ p: 'pieces', n: 'Index des pièces' }, { p: 'atelier', n: 'L\'atelier' }].concat(
        ((b.contenu || {}).collections || []).filter((x) => x && x.cle && ps.some((p) => p.statut !== 'archivee' && ((p.source || {}).maison || {}).collection === x.cle)).map((x) => ({ p: 'collections/' + x.cle, n: 'Collection : ' + (x.nom || x.cle) })),
        (b.guides || []).filter((g) => g && g.slug).length ? [{ p: 'journal', n: 'Journal' }].concat(b.guides.filter((g) => g && g.slug).map((g) => ({ p: 'journal/' + g.slug, n: 'Article : ' + g.titre }))) : [])
    };
  } else if (K.dansMaison(b)) {
    const m = await db.one('hq_boutiques', { eq: { id: b.maison_id, createur_id: c.id } }).catch(() => null);
    out.dans_maison = m ? { id: m.id, nom: (m.marque || {}).nom || m.nom, statut: m.statut, statut_nom: K.STATUTS[m.statut] || m.statut, marque_prete: K.marquePrete(m), url: m.statut === 'en_ligne' ? PUB.url(pub, m) : null } : null;
  }
  // la ligne d'Alma dans la chaîne : les conversations de cette boutique qui attendent
  const alma = out.chaine.find((x) => x.id === 'sav');
  if (alma) { alma.etat = nm ? 'en_cours' : 'fait'; alma.note = nm ? nm + ' conversation' + (nm > 1 ? 's' : '') + ' à traiter' : null; }
  // la ligne de Sami : les commandes payées de cette boutique qui ne sont pas encore parties chez le fournisseur
  const sami = out.chaine.find((x) => x.id === 'approvisionnement');
  if (sami) {
    const ouvertes = await db.select('hq_commandes', { eq: { boutique_id: b.id }, in: { statut: ['payee', 'preparation'] }, select: 'id,statut,appro', limit: 300 }).catch(() => []);
    const attente = ouvertes.filter((x) => ['paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf((x.appro || {}).etat) < 0).length;
    sami.etat = attente ? 'en_cours' : out.appro.pret || nb ? 'fait' : 'attente';
    sami.note = attente ? attente + ' commande' + (attente > 1 ? 's' : '') + ' à passer au fournisseur' : !out.appro.lie && out.appro.cle ? 'Produit à relier à sa fiche chez le fournisseur' : null;
    out.appro.attente = attente;
  }
  return out;
}
async function contexteApercu(db, c, b, autres) {
  const pub = await PUB.lireEtat(db);
  const imgs = (b.images || []).concat(...(autres || []).map((p) => p.images || [])).filter((i) => i && i.chemin);
  const w3 = ((b.modele3d || {}).etat === 'pret' && (b.modele3d || {}).web) || {};
  // (les films de la fiche et leurs affiches : des liens signés, comme les photos)
  // (et ceux des autres produits de la maison, que l'accueil et les compositions montrent sur leurs scènes)
  const films = VT.filmsDe(b).concat(...(autres || []).map((p) => VT.filmsDe(p)));
  const liens = await IM.liens(imgs.map((i) => i.chemin).concat(LV.chemins(b), [w3.glb && w3.glb.chemin, w3.usdz && w3.usdz.chemin].filter(Boolean), films.map((f) => f.video.chemin), films.map((f) => f.poster.chemin), PL.chemins(b), ...(autres || []).map((p) => PL.chemins(p))), 6 * 3600).catch(() => ({}));
  const k = P.cleDe(c);
  return {
    mode: 'apercu', base: '/b/' + b.slug + '/', origine: 'https://' + (pub.hote || PUB.nomProjet() + '.vercel.app'), api: '/api/comptoir',
    urlImage: (img) => liens[img.chemin] || '', urlImageAbsolue: (img) => liens[img.chemin] || '', urlMarque: (ch) => liens[ch] || '',
    urlPolice: (f) => '/api/comptoir?op=police&f=' + encodeURIComponent(f), urlJs: '/api/comptoir?op=vitrine_js&v=' + CLIENT.VERSION,
    urlModele3d: (f) => (f && f.chemin ? liens[f.chemin] || '' : ''), urlMv: '/api/comptoir?op=mv&v=' + PUB.MV.version, urlMo: '/api/comptoir?op=meshopt',
    urlVideo: (v) => (v && v.chemin ? liens[v.chemin] || '' : ''),
    urlImageDe: (p, img) => liens[img.chemin] || '', urlImageAbsolueDe: (p, img) => liens[img.chemin] || '', urlVideoDe: (p, v) => (v && v.chemin ? liens[v.chemin] || '' : ''),
    vendeur: await PUB.vendeurDe(db, c), test: !!(k && k.mode === 'test'), ventes: K.reglagesDe(b).ventes && !!k, date: new Date()
  };
}
// les directions artistiques, avec de quoi les montrer (palette par défaut, polices)
function directions() {
  return DA.catalogue().map((d) => { const da = DA.composer({ direction: d.id }); const p = da.palette; return Object.assign({}, d, { palette: { fond: p.fond, surface: p.surface, encre: p.encre, accent: p.accent }, polices: DA.polices(da) }); });
}
function etatStripe(c) { const k = P.cleDe(c); return k ? { branche: true, mode: k.mode, fin: k.cle.slice(-4), source: k.source } : { branche: false }; }

async function lecture(req, res, db, q) {
  // ce que n'importe qui peut charger (l'aperçu les demande : polices et programme de la vitrine)
  if (q.op === 'police') {
    const f = path.basename(String(q.f || ''));
    if (!/^[a-z0-9][a-z0-9-]{1,60}\.woff2$/.test(f) || !fs.existsSync(path.join(POLICES, f))) return json(res, 404, { erreur: 'police inconnue' });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'font/woff2'); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); res.setHeader('Access-Control-Allow-Origin', '*');
    return res.end(fs.readFileSync(path.join(POLICES, f)));
  }
  // model-viewer (le produit en 3D) pour l'aperçu et le Comptoir : le même fichier que celui des boutiques
  if (q.op === 'meshopt') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.end(PUB.MV.meshopt);
  }
  if (q.op === 'mv') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', q.v === PUB.MV.version ? 'public, max-age=31536000, immutable' : 'no-cache');
    return res.end(require('fs').readFileSync(PUB.MV.fichier));
  }
  if (q.op === 'vitrine_js') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', q.v === CLIENT.VERSION ? 'public, max-age=31536000, immutable' : 'no-cache');
    return res.end(CLIENT.JS);
  }
  // Une facture ou un avoir, par son lien personnel (celui de la page de suivi du client, ou de la commande dans le
  // Comptoir) : le PDF, tel qu'il a été émis
  if (q.op === 'facture') {
    const lim = await A.reserver(db, 'comptoir:facture:' + A.empreinteAdresse(A.cleAdresse(A.adresse(req))), { max: 40, blocage: 600, croissant: false });
    if (lim.bloque) return json(res, 429, { erreur: 'Trop de demandes : réessayez dans quelques minutes.' });
    const p = await FA.parLien(db, q.f);
    if (!p) return json(res, 404, { erreur: 'Ce lien de facture n\'est pas reconnu.' });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    // (en téléchargement : la tour envoie une politique de sécurité stricte sur toutes ses réponses, et un PDF affiché
    // dans l'onglet ne s'ouvre pas partout sous cette politique ; un fichier téléchargé s'ouvre toujours)
    res.setHeader('Content-Disposition', 'attachment; filename="' + (p.type === 'avoir' ? 'avoir-' : 'facture-') + p.numero + '.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.end(FA.pdf(p));
  }
  if (q.op === 'etat') {
    const s = await AC.session(req, db).catch(() => ({ ok: false }));
    const c = s.ok ? s.createur : null;
    return json(res, 200, { connecte: !!c, ouvert: !!(c && K.ouvert(c)), moi: c ? { id: c.id, prenom: c.prenom, identifiant: c.identifiant, louis: C.estLouis(c) } : null });
  }
  const s = await AC.exiger(req, res, db);
  if (!s) return;
  const c = s.createur;
  if (!K.ouvert(c)) return json(res, 403, { erreur: 'Le Comptoir n\'est pas ouvert sur ce compte : demande à Louis.' });
  if (q.op === 'accueil') {
    const liste = await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, order: ['updated_at.desc'], limit: 100 });
    const pub = await PUB.lireEtat(db);
    const chemins = liste.map((b) => K.resume(b).image).filter(Boolean);
    const liens = await IM.liens(chemins, 6 * 3600).catch(() => ({}));
    const cmd = await db.select('hq_commandes', { eq: { createur_id: c.id }, order: ['created_at.desc'], limit: 200, select: 'id,boutique_id,statut,montant,test,created_at' });
    const nm = await db.count('hq_comptoir_messages', { eq: { createur_id: c.id, statut: 'nouveau' }, is: { fil: null } }).catch(() => 0);
    const nr = await db.count('hq_comptoir_retractations', { eq: { createur_id: c.id, statut: 'recue' } }).catch(() => 0);
    const vendeur = await PUB.vendeurDe(db, c);
    const reelles = cmd.filter((x) => !x.test && ['remboursee', 'annulee'].indexOf(x.statut) < 0);
    const trente = Date.now() - 30 * 86400000;
    return json(res, 200, {
      moi: { id: c.id, prenom: c.prenom, louis: C.estLouis(c), budget_jour: C.reglagesDe(c).budget_jour, budget_max: C.BUDGET_MAX, depense_jour: (((c.couts || {}).jours || {})[C.jourDe(c)]) || 0, qualite: C.reglagesDe(c).qualite, claude: !!((c.secrets || {}).claude), claude_etat: PRET.etatClaude(c).etat, claude_fin: ((c.secrets || {}).claude || {}).fin || null, catalogue_fr: CAT.traductionAllumee(c), selection: CAT.selectionDe(c).length, fal: !!((c.secrets || {}).fal), cj: CJ.branche(c), cj_fin: ((c.secrets || {}).cj || {}).fin || null, pouls: POULS.branche(c), pouls_fin: ((c.secrets || {}).scrapecreators || {}).fin || null, uploadpost: RX.branche(c, 'uploadpost'), uploadpost_fin: ((c.secrets || {}).uploadpost || {}).fin || null, woopsocial: RX.branche(c, 'woopsocial'), woopsocial_fin: ((c.secrets || {}).woopsocial || {}).fin || null, videos_auto: !!(c.reglages || {}).comptoir_videos_auto, usine: G.branche() },
      poles: K.POLES,
      boutiques: liste.map((b) => K.resume(b, { image_url: liens[K.resume(b).image] || null, url: b.statut === 'en_ligne' ? PUB.url(pub, b) : null, commandes: cmd.filter((x) => x.boutique_id === b.id).length })),
      chiffres: { ventes_30j: K.arrondi(reelles.filter((x) => Date.parse(x.created_at) > trente).reduce((s2, x) => s2 + Number(x.montant || 0), 0)), commandes_30j: reelles.filter((x) => Date.parse(x.created_at) > trente).length, a_preparer: cmd.filter((x) => x.statut === 'payee' || x.statut === 'preparation').length, messages: nm, retractations: nr },
      stripe: etatStripe(c), vendeur, vendeur_manque: L.manques(vendeur), hote: pub.hote || null,
      pret: await PRET.points(db, c, { vendeur, boutiques: liste }).catch(() => null),
      chaine: await BT.etat(db).then((x) => (x && x.connu ? { connu: true, arretee: !!x.arretee, en_panne: x.en_panne || 0, age_min: x.age_min, services: x.services.length } : { connu: false })).catch(() => ({ connu: false })),
      equipe: K.EQUIPE, etapes: K.ETAPES, pays: K.PAYS, statuts: K.STATUTS, statuts_commande: K.STATUTS_COMMANDE, directions: directions()
    });
  }
  // Le tableau de bord : où en est Louis (le démarrage), le circuit d'une vente avec ses compteurs, les chiffres des
  // trente derniers jours face aux trente précédents, ce qui l'attend, ses sites, et ce que l'équipe vient de faire
  if (q.op === 'tableau') {
    const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
    const fuseau = C.reglagesDe(c).fuseau;
    const liste = await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, order: ['updated_at.desc'], limit: 100 });
    const [b30, b90, battement, pret, pub] = await Promise.all([PI.bilan(db, c, { jours: 30, vendeur, fuseau }), PI.bilan(db, c, { jours: 90, vendeur, fuseau }), BT.etat(db).catch(() => null), PRET.points(db, c, { vendeur, boutiques: liste }).catch(() => null), PUB.lireEtat(db).catch(() => ({}))]);
    const alertes = await PI.alertes(db, c, { vendeur, fuseau, bilan: b30, battement }).catch(() => []);
    const cmd = await db.select('hq_commandes', { eq: { createur_id: c.id }, order: ['created_at.desc'], limit: 300, select: 'id,numero,boutique_id,statut,montant,test,created_at' }).catch(() => []);
    const nm = await db.count('hq_comptoir_messages', { eq: { createur_id: c.id, statut: 'nouveau' }, is: { fil: null } }).catch(() => 0);
    const nr = await db.count('hq_comptoir_retractations', { eq: { createur_id: c.id, statut: 'recue' } }).catch(() => 0);
    const idees = await db.count('hq_comptoir_idees', { eq: { createur_id: c.id, statut: 'fait' } }).catch(() => 0);
    const liens = await IM.liens(liste.map((b) => K.resume(b).image).filter(Boolean), 6 * 3600).catch(() => ({}));
    // les trente jours d'avant, pour dire si ça monte ou si ça baisse
    const avant = b90.serie.slice(Math.max(0, b90.serie.length - 60), Math.max(0, b90.serie.length - 30)).reduce((t, j) => ({ ca: t.ca + j.ca, commandes: t.commandes + j.commandes, marge: t.marge + j.marge }), { ca: 0, commandes: 0, marge: 0 });
    const reelles = cmd.filter((x) => !x.test);
    const parB = new Map(b30.boutiques.map((x) => [x.id, x]));
    const nomDe = (b) => (b.marque || {}).nom || b.nom || 'Nouveau site';
    const ec = PRET.etatClaude(c);
    const fait = (id) => !!(pret && (pret.points.find((x) => x.id === id) || {}).fait);
    // ce que l'équipe vient de faire : les missions des sites, les commandes
    const activite = [];
    for (const b of liste) {
      const ch = b.chaine || {};
      K.ETAPES.forEach((e) => { const x = ch[e.id]; if (x && x.le && ['fait', 'en_cours', 'erreur', 'bloque'].indexOf(x.etat) >= 0) activite.push({ le: x.le, type: x.etat === 'fait' ? 'mission' : x.etat === 'en_cours' ? 'en_cours' : 'arret', agent: e.agent, titre: e.nom, detail: court(x.note || x.erreur || '', 150), site: nomDe(b), lien: '#/b/' + b.id }); });
    }
    reelles.slice(0, 12).forEach((x) => { const b = liste.find((y) => y.id === x.boutique_id); activite.push({ le: x.created_at, type: 'commande', agent: null, titre: 'Commande ' + (x.numero || x.id), detail: K.arrondi(Number(x.montant) || 0).toFixed(2).replace('.', ',') + ' €', site: b ? nomDe(b) : '', lien: '#/commandes' }); });
    activite.sort((x, y) => Date.parse(y.le) - Date.parse(x.le));
    return json(res, 200, {
      moi: { prenom: c.prenom },
      demarrage: {
        etapes: [
          { id: 'ia', fait: ec.ok, etat: ec.etat, detail: ec.detail },
          { id: 'fournisseur', fait: CJ.branche(c) },
          { id: 'produit', fait: liste.length > 0 },
          { id: 'vendre', fait: fait('vendeur') && fait('stripe'), manque: (pret ? pret.points : []).filter((x) => x.groupe === 'vendre' && !x.fait && ['vendeur', 'stripe', 'emails', 'hebergement'].indexOf(x.id) >= 0).map((x) => x.titre) },
          { id: 'ouvrir', fait: !!(pret && pret.en_vente > 0) }
        ]
      },
      circuit: {
        produits: { gardes: CAT.selectionDe(c).length, idees }, sites: { total: liste.length, fabrication: liste.filter((b) => b.statut === 'fabrication').length, en_ligne: liste.filter((b) => b.statut === 'en_ligne').length, en_vente: pret ? pret.en_vente : 0 },
        paiements: { commandes: b30.total.commandes, ca: b30.total.ca, essai: !!(pret && pret.essai) }, fournisseur: { a_passer: reelles.filter((x) => x.statut === 'payee' || x.statut === 'preparation').length, branche: CJ.branche(c) },
        livraison: { en_route: reelles.filter((x) => x.statut === 'expediee').length, livrees: reelles.filter((x) => x.statut === 'livree').length }, service: { messages: nm, retractations: nr }
      },
      chiffres: { jours: 30, total: b30.total, avant: { ca: K.arrondi(avant.ca), commandes: avant.commandes, marge: K.arrondi(avant.marge) }, serie: b30.serie },
      alertes: alertes.slice(0, 6), alertes_total: alertes.length, battement,
      sites: liste.slice(0, 12).map((b) => { const t = parB.get(b.id) || {}; return K.resume(b, { image_url: liens[K.resume(b).image] || null, url: b.statut === 'en_ligne' ? PUB.url(pub, b) : null, ca: t.ca || 0, commandes: t.commandes || 0, vues: t.vues || 0, gamme: (((b.source || {}).cj) || {}).gamme || null }); }),
      activite: activite.slice(0, 14), pret: pret ? { pret: pret.pret, reste: pret.reste, reste_noms: pret.reste_noms } : null
    });
  }
  // Le catalogue : une page de produits du fournisseur, chiffrés (ou la sélection gardée par Louis)
  if (q.op === 'catalogue') {
    const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
    const assujetti = (vendeur || {}).tva === 'assujetti';
    const base = { univers: CAT.UNIVERS.map((u) => ({ cle: u.cle, nom: u.nom })), gammes: CAT.GAMMES, pays: CAT.PAYS, tris: CAT.TRIS, traduction: CAT.traductionAllumee(c), claude: PRET.etatClaude(c).etat, selection: CAT.selectionDe(c).length };
    if (q.vue === 'selection') return json(res, 200, Object.assign(base, { branche: CJ.branche(c), filtres: { vue: 'selection' }, produits: await CAT.selection(db, c, { assujetti }), total: CAT.selectionDe(c).length, page: 1, pages: 1, rayons: [] }));
    if (!CJ.branche(c)) return json(res, 200, Object.assign(base, { branche: false, produits: [], total: 0, page: 1, pages: 1, rayons: [], filtres: CAT.filtres(q) }));
    // les produits que CJ cherche pour Louis (des nouvelles au plus toutes les vingt minutes)
    await RC.rafraichir(db, c).catch(() => 0);
    base.recherches = await RC.liste(db, c).catch(() => []);
    base.recherches_jour = RC.PAR_JOUR;
    try {
      // la recherche de Louis, en anglais pour le fournisseur (seulement s'il a allumé la traduction ; sinon telle quelle)
      let qEn = null;
      if (q.q && base.traduction) qEn = (await CAT.enAnglais(db, c, q.q).catch(() => ({ en: null }))).en;
      const r = await CAT.chercher(db, c, q, { assujetti, selection: CAT.selectionDe(c), noms: await CAT.nomsConnus(db), q_en: qEn });
      return json(res, 200, Object.assign(base, r, { q_en: qEn }));
    } catch (e) {
      if (!(e instanceof CJ.ErreurCj)) throw e;
      return json(res, e.code === 'limite' || e.code === 'occupe' ? 429 : 502, { erreur: e.code === 'cle' || e.code === 'jeton' ? 'Le fournisseur refuse ta clé : recolle-la dans Réglages.' : e.message, code: e.code });
    }
  }
  if (q.op === 'catalogue_fiche') {
    if (!CJ.branche(c)) return json(res, 400, { erreur: 'Branche d\'abord ton fournisseur (Réglages).' });
    const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
    try {
      return json(res, 200, { fiche: await CAT.detail(db, c, q.pid, { assujetti: (vendeur || {}).tva === 'assujetti', selection: CAT.selectionDe(c), noms: await CAT.nomsConnus(db), ce: q.ce === '1' ? true : q.ce === '0' ? false : null }), gammes: CAT.GAMMES });
    } catch (e) {
      if (!(e instanceof CJ.ErreurCj)) throw e;
      return json(res, e.code === 'disparu' ? 404 : e.code === 'limite' || e.code === 'occupe' ? 429 : 502, { erreur: e.message, code: e.code });
    }
  }
  if (q.op === 'boutique') {
    let b = await maBoutique(db, c, q.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    // des logos d'un ancien gabarit (fichiers illisibles) : redessinés à l'ouverture, sans repasser par fal
    b = await CH.reparerLogos(db, c, b).catch(() => b);
    return json(res, 200, { boutique: await vue(db, c, b) });
  }
  if (q.op === 'apercu') {
    const b = await maBoutique(db, c, q.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    // une maison : son accueil avec tous ses produits (même ceux encore en fabrication, pour voir l'ensemble)
    if (K.estMaison(b)) {
      if (!((b.contenu || {}).hero || {}).titre || !b.da || !b.da.direction) return json(res, 200, { html: null, attente: 'L\'aperçu arrive quand Basile a écrit l\'accueil de la maison.' });
      const ps = (await MS.produits(db, b)).filter((p) => p.statut !== 'archivee' && (p.contenu || {}).titre_produit);
      const ctx = await contexteApercu(db, c, b, ps);
      ctx.produits = ps.map((p) => K.avecMaison(p, b));
      ctx.avis = await AV.publics(db, b).catch(() => null);
      return json(res, 200, { html: VT.rendrePage(b, ctx, String(q.page || 'accueil')) });
    }
    // un produit d'une maison : avec sa marque, son panier commun et les autres produits de la maison
    if (K.dansMaison(b)) {
      const m = await maBoutique(db, c, b.maison_id);
      if (m) {
        const bm = K.avecMaison(b, m);
        if (!bm.contenu || !bm.contenu.titre_produit || !bm.da || !bm.da.direction) return json(res, 200, { html: null, attente: 'L\'aperçu arrive quand la maison a sa charte et que Basile a écrit les textes du produit.' });
        const ps = (await MS.produits(db, m)).filter((p) => p.id !== b.id && p.statut !== 'archivee' && (p.contenu || {}).titre_produit);
        const ctx = await contexteApercu(db, c, bm, ps);
        ctx.maison = Object.assign({ id: m.id, slug: m.slug, base: '/b/' + m.slug + '/', nom: (m.marque || {}).nom || m.nom, offre: m.offre || {}, produits: ps.map((p) => K.avecMaison(p, m)) }, VT.contextePourPieces(m));
        ctx.alerte_retour = RS.proposee(b);
        return json(res, 200, { html: VT.rendrePage(bm, ctx, String(q.page || 'accueil')) });
      }
    }
    if (!b.contenu || !b.contenu.titre_produit || !b.da || !b.da.direction) return json(res, 200, { html: null, attente: 'L\'aperçu arrive quand Basile a écrit les textes.' });
    const ctx = await contexteApercu(db, c, b);
    ctx.avis = await AV.publics(db, b).catch(() => null);
    ctx.alerte_retour = RS.proposee(b);
    return json(res, 200, { html: VT.rendrePage(b, ctx, String(q.page || 'accueil')) });
  }
  if (q.op === 'exporter') {
    const b = await maBoutique(db, c, q.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    try { return json(res, 200, await TF.exporter(db, c, b)); } catch (x) { return json(res, 409, { erreur: court(x && x.message, 300) }); }
  }
  if (q.op === 'dossier') {
    let b = await maBoutique(db, c, q.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    b = await CH.reparerLogos(db, c, b).catch(() => b);
    const liens = await IM.liens(LV.chemins(b), 6 * 3600).catch(() => ({}));
    return json(res, 200, { html: LV.rendre(b, { liens, urlPolice: (f) => '/api/comptoir?op=police&f=' + encodeURIComponent(f) }) });
  }
  if (q.op === 'export_google') {
    const b = await maBoutique(db, c, q.id);
    const plan = b && (b.dossier || {}).pub_google;
    if (!plan || !(plan.groupes || []).length) return json(res, 404, { erreur: 'Max n\'a pas encore préparé les campagnes.' });
    const url = PUB.url(await PUB.lireEtat(db), b) || ('https://' + PUB.nomProjet() + '.vercel.app/b/' + b.slug + '/');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="google-ads-' + b.slug + '.csv"');
    res.setHeader('Cache-Control', 'no-store');
    // (une maison : la campagne Marque vers l'accueil, chaque collection vers sa page)
    if (K.estMaison(b)) return res.end(CRO.csvEditorMaison(plan, b, (page) => url + (page ? page + '/' : '') + '?utm_source=google&utm_medium=cpc&utm_campaign=' + encodeURIComponent(b.slug + (page ? '-' + page.replace(/^collections\//, '') : '-marque'))));
    return res.end(CRO.csvEditor(plan, b, url + '?utm_source=google&utm_medium=cpc&utm_campaign=' + encodeURIComponent(b.slug)));
  }
  // les trois maisons proposées (une par gamme), la dernière fois que Louis les a demandées
  if (q.op === 'trio') return json(res, 200, { trio: await TR.lire(db, c), cj: CJ.branche(c), claude: PRET.etatClaude(c).etat });
  if (q.op === 'radar') {
    const liste = await db.select('hq_comptoir_idees', { eq: { createur_id: c.id }, order: ['created_at.desc'], limit: 20 });
    return json(res, 200, { idees: liste.map(RD.publique), cj: CJ.branche(c), pouls: POULS.branche(c) });
  }
  if (q.op === 'stats') {
    const b = await maBoutique(db, c, q.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    const depuis = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const jours = await db.select('hq_comptoir_stats', { eq: { boutique_id: b.id }, gte: { jour: depuis }, order: 'jour.asc', limit: 40 }).catch(() => []);
    return json(res, 200, { jours: jours.map((x) => ({ jour: x.jour, compteurs: x.compteurs || {} })) });
  }
  // les avis d'une boutique : ce qui est demandé, déposé, publié, à lire
  if (q.op === 'avis') {
    const b = okId(q.id) ? await db.one('hq_boutiques', { eq: { id: Number(q.id), createur_id: c.id } }) : null;
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    return json(res, 200, { avis: await AV.vueBoutique(db, c, b), boite: MAIL.branchee() });
  }
  if (q.op === 'commandes') {
    const filtre = { createur_id: c.id };
    if (okId(q.id)) filtre.boutique_id = Number(q.id);
    const liste = await db.select('hq_commandes', { eq: filtre, order: ['created_at.desc'], limit: 300 });
    const bs = await db.select('hq_boutiques', { eq: { createur_id: c.id }, select: 'id,nom,slug,appro,produit,offre,reglages' });
    const noms = Object.fromEntries(bs.map((x) => [x.id, x.nom]));
    const parBoutique = new Map(bs.map((x) => [x.id, x]));
    const cleStripe = P.cleDe(c);
    const hoteBoutiques = liste.some((x) => RL.litigeDe(x)) ? (await PUB.lireEtat(db).catch(() => ({}))).hote : null;
    // les factures et les avoirs des commandes de la liste
    const piecesDe = new Map();
    if (liste.length) for (const p of await db.select(FA.TABLE, { in: { commande_id: liste.map((x) => x.id) }, order: ['id.asc'], limit: 5000 }).catch(() => [])) { if (!piecesDe.has(p.commande_id)) piecesDe.set(p.commande_id, []); piecesDe.get(p.commande_id).push(p); }
    // ce que la page doit savoir du fournisseur de chaque boutique (relié à CJ et prêt, ou à commander à la main)
    const fournisseurs = Object.fromEntries(bs.map((x) => { const f = (x.produit || {}).fournisseur; return [x.id, { lie: !!AP.reglageDe(x).pid, pret: AP.pretPour(x), auto: AP.reglageDe(x).auto, manuel: f ? { nom: f.nom || null, url: f.url || null } : null }]; }));
    // les rétractations : celles à traiter d'abord, puis les 60 dernières traitées
    const ouvertes = await db.select('hq_comptoir_retractations', { eq: Object.assign({ statut: 'recue' }, filtre), order: ['recue_le.asc'], limit: 200 });
    const faites = await db.select('hq_comptoir_retractations', { eq: Object.assign({ statut: 'traitee' }, filtre), order: ['recue_le.desc'], limit: 60 });
    const rets = ouvertes.concat(faites).map((x) => vueRetractationPro(x, noms));
    const parCommande = new Map(rets.filter((x) => x.commande_id).map((x) => [x.commande_id, x]));
    return json(res, 200, {
      commandes: liste.map((x) => Object.assign(vuePro(x, parBoutique.get(x.boutique_id), cleStripe, hoteBoutiques, piecesDe.get(x.id)), { boutique: noms[x.boutique_id] || '', retractation: parCommande.has(x.id) ? { id: parCommande.get(x.id).id, statut: parCommande.get(x.id).statut, recue_le: parCommande.get(x.id).recue_le } : null })),
      retractations: rets, fournisseurs, cj: CJ.branche(c)
    });
  }
  // Le pilotage : le bilan réel de la période (marge par commande, par boutique, par jour) et ce qui demande Louis
  if (q.op === 'pilotage') {
    const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
    const fuseau = C.reglagesDe(c).fuseau;
    const bilan = await PI.bilan(db, c, { jours: Number(q.jours) || 30, vendeur, fuseau });
    const battement = await require('../lib/comptoir/battement').etat(db).catch(() => null);
    const alertes = await PI.alertes(db, c, { vendeur, fuseau, bilan, battement });
    return json(res, 200, { bilan, alertes, battement, aujourdhui: PI.jourDe(Date.now(), fuseau), point_matin: (c.reglages || {}).comptoir_point_matin !== false, retard_auto: (c.reglages || {}).comptoir_retard_auto === true, boite: MAIL.branchee() });
  }
  // Les registres du micro-entrepreneur : le résumé de l'année mois par mois, et les deux fichiers (livre des
  // recettes, registre des achats) pour une année ou un mois
  if (q.op === 'registres' || q.op === 'registre') {
    const fuseau = C.reglagesDe(c).fuseau, annee = q.annee || new Date().getFullYear();
    try {
      if (q.op === 'registres') {
        const rg = await RG.resume(db, c, { annee, fuseau });
        // les factures et les avoirs émis sur l'année, et par mois (la liasse à télécharger)
        const ps = await db.select(FA.TABLE, { eq: { createur_id: c.id, annee: Number(rg.annee) }, select: 'type,emise_le,contenu', limit: 20000 }).catch(() => []);
        const parMois = {};
        for (const p of ps) { const m = FA.moisDe(p); parMois[m] = (parMois[m] || 0) + 1; }
        rg.pieces = { factures: ps.filter((x) => x.type === 'facture').length, avoirs: ps.filter((x) => x.type === 'avoir').length, parties: Math.max(1, Math.ceil(ps.length / FA.PAR_LIASSE)), par_mois: parMois, par_fichier: FA.PAR_LIASSE, manque: FA.manques(await PUB.vendeurDe(db, c).catch(() => null)) };
        return json(res, 200, { registres: rg, annees: Array.from({ length: 3 }, (x, k) => new Date().getFullYear() - k) });
      }
      const achats = q.quoi === 'achats', vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
      const r = achats ? await RG.achats(db, c, { annee, mois: q.mois, fuseau }) : await RG.recettes(db, c, { annee, mois: q.mois, fuseau });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="' + (achats ? 'registre-des-achats-' : 'livre-des-recettes-') + r.periode.prefixe + '.csv"');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(achats ? RG.csvAchats(vendeur, r) : RG.csvRecettes(vendeur, r));
    } catch (x) { return json(res, 400, { erreur: court(x && x.message, 200) }); }
  }
  // La liasse des factures et des avoirs d'un mois ou d'une année, en un PDF (pour le comptable)
  if (q.op === 'factures_pdf') {
    try {
      const l = await FA.liasse(db, c, { annee: Number(q.annee || new Date().getFullYear()), mois: q.mois ? Number(q.mois) : null, partie: q.partie });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="' + l.nom + '"');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end(l.pdf);
    } catch (x) { return json(res, 400, { erreur: court(x && x.message, 200) }); }
  }
  // Les messages des clients, rangés en fils (un client, une boutique, une conversation) : ceux qui attendent d'abord
  if (q.op === 'messages') {
    const filtre = { createur_id: c.id };
    if (okId(q.id)) filtre.boutique_id = Number(q.id);
    const liste = await db.select('hq_comptoir_messages', { eq: filtre, order: ['id.desc'], limit: 600 });
    const bs = await db.select('hq_boutiques', { eq: { createur_id: c.id }, select: 'id,nom' });
    const noms = Object.fromEntries(bs.map((x) => [x.id, x.nom]));
    const suites = {};
    liste.filter((m) => m.fil).forEach((m) => { (suites[m.fil] = suites[m.fil] || []).unshift(m); });
    const fils = liste.filter((m) => !m.fil).map((r) => SAV.resumeFil(r, suites[r.id], noms[r.boutique_id]));
    const rang = (f) => (f.statut === 'clos' ? 3 : f.attend ? (f.urgence === 'haute' ? 0 : 1) : 2);
    fils.sort((x, y) => rang(x) - rang(y) || Date.parse(y.dernier_le) - Date.parse(x.dernier_le));
    return json(res, 200, { fils: fils.slice(0, 200), categories: SAV.CATEGORIES, boite: MAIL.branchee(), auto: !!(c.reglages || {}).comptoir_sav_auto, prevenir: (c.reglages || {}).comptoir_sav_prevenir !== false, attente: fils.filter((f) => f.attend).length });
  }
  // Un fil entier : ses messages, les faits qu'Alma a sous les yeux, son tri et son brouillon
  if (q.op === 'fil') {
    const racine = okId(q.id) ? await db.one('hq_comptoir_messages', { eq: { id: Number(q.id), createur_id: c.id } }) : null;
    if (!racine || racine.fil) return json(res, 404, { erreur: 'conversation introuvable' });
    const b = await db.one('hq_boutiques', { eq: { id: racine.boutique_id, createur_id: c.id } });
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    return json(res, 200, await vueFil(db, c, b, racine));
  }
  return json(res, 400, { erreur: 'opération inconnue' });
}

/* ── les modifications faites à la main ── */
const texte = (x, n) => court(nettoie(String(x == null ? '' : x)).trim(), n);
const CHAMPS_CONTENU = new Set(['titre_produit', 'nom_court', 'surtitre', 'accroche', 'puces', 'description', 'hero', 'benefices', 'details', 'comparaison', 'etapes', 'manifeste', 'faq', 'garantie', 'cta_final', 'seo']);
const propre = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function fusionContenu(avant, e) {
  // un champ à la fois, au chemin donné (« accroche », « faq.2.r », « benefices.items.0.titre ») : seulement un champ
  // qui existe déjà dans les textes de l'équipe (jamais __proto__ ni un nouveau champ) ; la forme reste celle des agents,
  // nettoyée par les mêmes règles
  const c = JSON.parse(JSON.stringify(avant || {}));
  (Array.isArray(e) ? e : []).slice(0, 60).forEach((x) => {
    if (!x || typeof x.champ !== 'string' || !/^[a-z_]+(\.[a-z0-9_]+){0,3}$/.test(x.champ) || /(^|\.)(__proto__|constructor|prototype)(\.|$)/.test(x.champ)) return;
    const bouts = x.champ.split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k));
    if (!CHAMPS_CONTENU.has(bouts[0])) return;
    let o = c;
    for (let i = 0; i < bouts.length - 1; i++) {
      if (!propre(o, bouts[i]) || o[bouts[i]] == null || typeof o[bouts[i]] !== 'object') return;
      o = o[bouts[i]];
    }
    const last = bouts[bouts.length - 1];
    if (Array.isArray(o) ? !(typeof last === 'number' && last < o.length) : !propre(o, last)) return;
    if (Array.isArray(x.valeur)) o[last] = x.valeur.map((v) => String(v == null ? '' : v)).slice(0, 8);
    else o[last] = String(x.valeur == null ? '' : x.valeur).slice(0, 1200);
  });
  return AG.nettoyerContenu(c);
}
function fusionOffre(avant, e) {
  const o = JSON.parse(JSON.stringify(avant || {}));
  if (e.prix != null) { const p = Math.round(Number(e.prix) * 100) / 100; if (p >= 1 && p <= 5000) o.prix = p; }
  if (Array.isArray(e.lots)) {
    const lots = e.lots.slice(0, 3).map((x) => ({ quantite: Math.max(1, Math.min(5, Math.round(Number(x.quantite) || 1))), remise_pct: Math.max(0, Math.min(35, Number(x.remise_pct) || 0)) }));
    o.lots = lots.filter((x, i, t) => t.findIndex((y) => y.quantite === x.quantite) === i);
  }
  if (e.livraison && typeof e.livraison === 'object') {
    const l = Object.assign({}, o.livraison || {}), n = e.livraison;
    if (n.gratuite != null) l.gratuite = !!n.gratuite;
    if (n.prix != null) l.prix = Math.max(0, Math.min(100, Math.round(Number(n.prix) * 100) / 100 || 0));
    if (n.seuil_gratuite != null) l.seuil_gratuite = Math.max(0, Number(n.seuil_gratuite) || 0) || null;
    if (n.delai_min != null) l.delai_min = Math.max(1, Math.min(30, Math.round(Number(n.delai_min) || 1)));
    if (n.delai_max != null) l.delai_max = Math.max(1, Math.min(45, Math.round(Number(n.delai_max) || 1)));
    if (l.delai_max <= l.delai_min) l.delai_max = Math.min(45, l.delai_min + 2);
    if (l.gratuite) { l.prix = 0; l.seuil_gratuite = null; }
    o.livraison = l;
  }
  return o;
}
function fusionReglages(avant, e) {
  const r = Object.assign({}, K.REGLAGES, avant || {});
  if (Array.isArray(e.pays)) { const p = e.pays.filter((x, i, t) => K.PAYS[x] && t.indexOf(x) === i); if (p.length) r.pays = p; }
  if (e.retours_jours != null) { r.retours_jours = Math.max(14, Math.min(100, Math.round(Number(e.retours_jours) || 30))); r.retours_manuel = true; }
  if (e.preparation_jours != null) r.preparation_jours = Math.max(0, Math.min(10, Math.round(Number(e.preparation_jours) || 0)));
  if (e.email != null) r.email = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(String(e.email).trim()) ? String(e.email).trim() : '';
  if (e.mediateur && typeof e.mediateur === 'object') {
    const u = String(e.mediateur.url || '').trim();
    r.mediateur = { nom: texte(e.mediateur.nom, 120), url: /^https:\/\/[^\s<>"]{4,200}$/.test(u) ? u : '' };
  }
  // la sécurité du produit : ce que le fournisseur a donné (rien n'est complété ni deviné)
  if (e.securite && typeof e.securite === 'object') {
    const qui = (x) => ({ nom: texte((x || {}).nom, 120), adresse: texte((x || {}).adresse, 240), email: String((x || {}).email || '').trim().slice(0, 254) });
    r.securite = K.securiteDe({ securite: { fabricant: qui(e.securite.fabricant), hors_ue: e.securite.hors_ue !== false, responsable: qui(e.securite.responsable), reference: texte(e.securite.reference, 80), avertissements: nettoie(String(e.securite.avertissements || '')).slice(0, 1500) } });
  }
  return r;
}
function fusionImages(avant, e) {
  const par = new Map((avant || []).map((i) => [i.sha, Object.assign({}, i)]));
  (Array.isArray(e) ? e : []).slice(0, 40).forEach((x, k) => {
    const i = x && par.get(String(x.sha || ''));
    if (!i) return;
    if (x.garde != null) i.garde = !!x.garde;
    if (['produit', 'ambiance', 'detail', 'schema', 'taille', 'ecarte'].indexOf(x.role) >= 0) i.role = x.role;
    if (x.alt != null) i.alt = texte(x.alt, 140);
    i.ordre = x.ordre != null ? Number(x.ordre) : k;
  });
  return Array.from(par.values()).sort((a, b) => (Number(a.ordre) || 0) - (Number(b.ordre) || 0));
}
function nettoyerVendeur(e) {
  const v = {};
  ['prenom', 'nom', 'entreprise', 'forme', 'adresse', 'cp', 'ville', 'pays', 'telephone'].forEach((k) => { v[k] = texte(e[k], k === 'adresse' ? 160 : 80); });
  v.siret = String(e.siret || '').replace(/\s+/g, '').slice(0, 14);
  if (v.siret && !/^\d{14}$/.test(v.siret)) return { erreur: 'Le SIRET compte 14 chiffres.' };
  v.email = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(String(e.email || '').trim()) ? String(e.email).trim() : '';
  v.tva = e.tva === 'assujetti' ? 'assujetti' : 'franchise';
  if (!v.pays) v.pays = 'France';
  v.le = iso();
  return { vendeur: v };
}
async function enLigneTouchee(db, b, raison) {
  if (b.statut !== 'en_ligne' && b.statut !== 'pause') return null;
  await db.update('hq_boutiques', { version: (Number(b.version) || 1) + 1, modifie_le: iso(), updated_at: iso() }, { eq: { id: b.id } });
  return PUB.demander(db, raison).catch((e) => ({ publie: false, resume: 'Mise à jour en attente : ' + court(e.message, 160) }));
}

async function action(req, res, db, e) {
  const op = String(e.op || '');
  if (op === 'connexion') return AC.connexion(req, res, db, e);
  if (op === 'deconnexion') return AC.deconnexion(req, res, db, false);
  const s = await AC.exiger(req, res, db);
  if (!s) return;
  let c = s.createur;
  if (!K.ouvert(c)) return json(res, 403, { erreur: 'Le Comptoir n\'est pas ouvert sur ce compte : demande à Louis.' });

  // Le catalogue : créer le site d'un produit, garder une fiche, allumer les noms en français, traduire une page
  if (op === 'catalogue_lancer') {
    const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
    let r;
    try { r = await CAT.lancer(db, c, e, { assujetti: (vendeur || {}).tva === 'assujetti' }); }
    catch (x) { if (!(x instanceof CJ.ErreurCj)) throw x; return json(res, 502, { erreur: x.message }); }
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, gamme: r.gamme, prix_vise: r.prix_vise, boutique: await vue(db, c, r.boutique) });
  }
  // un produit absent du catalogue : CJ le cherche (gratuit, dix par jour au plus)
  if (op === 'recherche_cj') {
    let r;
    try { r = await RC.creer(db, c, e); }
    catch (x) { if (!(x instanceof CJ.ErreurCj)) throw x; return json(res, x.code === 'limite' || x.code === 'occupe' ? 429 : 502, { erreur: x.code === 'cle' || x.code === 'jeton' ? 'Le fournisseur refuse ta clé : recolle-la dans Réglages.' : x.message }); }
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, recherche: r.sourcing, recherches: await RC.liste(db, c) });
  }
  if (op === 'catalogue_garder') {
    const r = await CAT.garder(db, c, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, selection: r.selection.length });
  }
  if (op === 'catalogue_fr') {
    const reglages = Object.assign({}, c.reglages || {}, { comptoir_catalogue_fr: e.oui === true });
    await db.update('hq_createurs', { reglages, journal: C.ligneJournal(c, e.oui === true ? 'Catalogue : noms en français allumés (Comptoir)' : 'Catalogue : noms en français éteints (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, traduction: e.oui === true });
  }
  // Les trois maisons : Margaux choisit trois secteurs (une par gamme), Nils y trouve les vraies fiches, la tour les chiffre
  if (op === 'trio_proposer') {
    try {
      const r = await TR.proposer(db, c, e);
      if (r.erreur) return json(res, 400, { erreur: r.erreur });
      return json(res, 200, { ok: true, trio: r.trio, cout: r.cout });
    } catch (x) {
      if (!(x instanceof CL.ErreurStudio) && !(x instanceof CJ.ErreurCj)) throw x;
      return json(res, x.code === 'budget' ? 402 : 409, { erreur: x.code === 'cle' || x.code === 'jeton' ? (x instanceof CJ.ErreurCj ? 'Le fournisseur refuse ta clé : recolle-la dans Réglages.' : x.message) : x.message, code: x.code });
    }
  }
  if (op === 'trio_lancer') {
    const r = await TR.lancer(db, c, String(e.gamme || ''));
    if (r.erreur) return json(res, 409, { erreur: r.erreur });
    return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
  }
  if (op === 'catalogue_noms') {
    try {
      const r = await CAT.traduire(db, c, e.produits);
      if (r.erreur) return json(res, 400, { erreur: r.erreur });
      return json(res, 200, { ok: true, noms: r.noms, cout: r.cout });
    } catch (x) {
      if (!(x instanceof CL.ErreurStudio)) throw x;
      return json(res, 409, { erreur: x.message, code: x.code });
    }
  }
  // La clé Claude du compte, recollée depuis le Comptoir (la même que celle du studio : essayée, puis chiffrée)
  if (op === 'cle_claude') {
    const r = await CL.essayerCle(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { claude: Object.assign(SEC.chiffrer(r.cle, 'claude:' + c.id), { etat: r.credit === false ? 'credit' : 'ok', message: r.avertissement || null, espace: r.espace || null, porteur: !!r.porteur }) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé Claude branchée (Comptoir)', 'se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    // les recherches du radar arrêtées par l'ancienne clé repartent toutes seules
    const arretees = (await db.select('hq_comptoir_idees', { eq: { createur_id: c.id, statut: 'erreur' }, select: 'id,erreur', limit: 20 }).catch(() => [])).filter((x) => /^Claude refuse/.test(String(x.erreur || ''))).map((x) => x.id);
    if (arretees.length) await db.update('hq_comptoir_idees', { statut: 'attente', erreur: null, essais: 0, updated_at: iso() }, { in: { id: arretees } }).catch(() => null);
    return json(res, 200, { ok: true, claude_etat: PRET.etatClaude(c).etat, claude_fin: r.cle.slice(-4), avertissement: r.avertissement || null });
  }
  // Les maisons : une boutique de secteur (Nils compose l'assortiment dans le catalogue du fournisseur, Louis valide)
  if (op === 'maison_creer') {
    const r = await MS.creer(db, c, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
  }
  if (op === 'maison_regler') {
    const m = await maBoutique(db, c, e.id);
    if (!m) return json(res, 404, { erreur: 'boutique introuvable' });
    const r = await MS.regler(db, m, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
  }
  if (op === 'maison_consignes') {
    const m = await maBoutique(db, c, e.id);
    if (!m) return json(res, 404, { erreur: 'boutique introuvable' });
    const r = await MS.consignes(db, m, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    // (une collection renommée se voit sur le site en ligne : la maison est republiée)
    if (r.renommees || r.deplacees) await enLigneTouchee(db, r.boutique, 'collections de la maison').catch(() => null);
    return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
  }
  if (op === 'maison_valider') {
    let m = await maBoutique(db, c, e.id);
    if (!m || !K.estMaison(m)) return json(res, 404, { erreur: 'maison introuvable' });
    const r = await MS.valider(db, c, m, { pids: Array.isArray(e.pids) ? e.pids : [] });
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    // la mission de l'assortiment se termine tout de suite (rien à payer) : la maison enchaîne sur ses études
    m = r.maison;
    const ch = Object.assign({}, m.chaine || {});
    ch.assortiment = Object.assign({}, ch.assortiment || {}, { attente_jusqu: null });
    m = await CH.maj(db, m, { chaine: ch });
    const a = await CH.avancer(db, c, m).catch(() => ({ b: m }));
    return json(res, 200, { ok: true, boutiques: r.boutiques, boutique: await vue(db, c, (a && a.b) || m) });
  }
  // Le bureau des formats : le compte de référence du secteur et ses vidéos qui marchent, lus en public, puis nos formats
  // (quelques centimes sur la clé Claude du compte)
  if (op === 'formats_etudier') {
    const b = await maBoutique(db, c, e.id);
    if (!b) return json(res, 404, { erreur: 'boutique introuvable' });
    const FO = require('../lib/comptoir/equipe/formats');
    try {
      const r = await FO.etudier(db, c, b, e);
      if (r.erreur) return json(res, 400, { erreur: r.erreur });
      const frais = (await maBoutique(db, c, b.id)) || b;
      const nb = await CH.maj(db, frais, { dossier: Object.assign({}, frais.dossier || {}, { formats: r.etude }) });
      return json(res, 200, { ok: true, cout: r.cout, boutique: await vue(db, c, nb) });
    } catch (err) { return json(res, err.code === 'budget' ? 402 : 502, { erreur: err.message }); }
  }
  // Le domaine d'une maison : les propositions (libres, avec leur prix ; rien n'est acheté), puis l'achat sur le clic de
  // Louis, au prix qu'il a vu (Vercel le prend sur la carte du compte)
  if (op === 'domaine_proposer' || op === 'domaine_acheter' || op === 'domaine_brancher') {
    const m = await maBoutique(db, c, e.id);
    if (!m) return json(res, 404, { erreur: 'boutique introuvable' });
    const DOM = require('../lib/comptoir/domaines');
    // (proposer : le nom tapé, s'il y en a un ; brancher : un domaine déjà à lui, rien n'est acheté)
    const r = op === 'domaine_proposer' ? await DOM.proposer(db, c, m, typeof e.nom === 'string' ? e.nom.slice(0, 80) : '') : op === 'domaine_brancher' ? await DOM.brancher(db, c, m, e) : await DOM.acheter(db, c, m, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, domaine: r.domaine || null, attente: !!r.attente, boutique: await vue(db, c, (await maBoutique(db, c, m.id)) || m) });
  }
  if (op === 'creer') {
    const r = await CH.creer(db, c, e);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
  }
  if (op === 'cle_stripe') {
    const r = await P.essayer(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { stripe: Object.assign(SEC.chiffrer(r.cle, 'stripe:' + c.id), { mode: r.mode, le: iso() }) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé Stripe branchée (Comptoir)', r.mode + ', se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    return json(res, 200, { ok: true, stripe: etatStripe(c) });
  }
  if (op === 'cle_stripe_supprimer') {
    const secrets = Object.assign({}, c.secrets || {}); delete secrets.stripe;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé Stripe retirée (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    return json(res, 200, { ok: true, stripe: etatStripe(c) });
  }
  if (op === 'vendeur') {
    const r = nettoyerVendeur(e.vendeur || {});
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    await PUB.enregistrerVendeur(db, c, r.vendeur);
    const enLigne = await db.select('hq_boutiques', { eq: { createur_id: c.id, statut: 'en_ligne' }, select: 'id', limit: 1 });
    if (enLigne.length) await PUB.demander(db, 'identité du vendeur').catch(() => null);
    return json(res, 200, { ok: true, vendeur: r.vendeur, vendeur_manque: L.manques(r.vendeur) });
  }

  if (op === 'cle_cj') {
    const r = await CJ.essayer(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { cj: Object.assign(SEC.chiffrer(r.cle, 'cj:' + c.id), { le: iso() }) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé CJ Dropshipping branchée (Comptoir)', 'se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    await db.upsert('hq_config', { key: 'comptoir:cj:' + c.id, value: { jeton: SEC.chiffrer(r.jeton, 'cjjeton:' + c.id), le: iso() }, updated_at: iso() }, { onConflict: 'key' });
    return json(res, 200, { ok: true, cj: true, cj_fin: r.cle.slice(-4) });
  }
  if (op === 'cle_cj_supprimer') {
    const secrets = Object.assign({}, c.secrets || {}); delete secrets.cj;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'Clé CJ retirée (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
    await db.remove('hq_config', { eq: { key: 'comptoir:cj:' + c.id } }).catch(() => null);
    return json(res, 200, { ok: true, cj: false });
  }
  // ScrapeCreators : le pouls des 30 derniers jours au radar d'Inès (TikTok, pubs Meta, TikTok Shop)
  if (op === 'cle_pouls') {
    const r = await POULS.essayer(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { scrapecreators: SEC.chiffrer(r.cle, 'scrapecreators:' + c.id) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'ScrapeCreators branché (Comptoir)', 'se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, pouls: true, pouls_fin: r.cle.slice(-4), credits: r.credits });
  }
  if (op === 'cle_pouls_supprimer') {
    const secrets = Object.assign({}, c.secrets || {}); delete secrets.scrapecreators;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'ScrapeCreators retiré (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, pouls: false });
  }
  // upload-post : la clé du compte (la même que celle du studio), ses profils et leurs comptes reliés
  if (op === 'cle_uploadpost') {
    const r = await UPP.essayerCle(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { uploadpost: Object.assign(SEC.chiffrer(r.cle, 'uploadpost:' + c.id), { plan: r.plan, limite: r.limite, profils: r.profils }) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'upload-post branché (Comptoir)', 'se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    c = await db.one('hq_createurs', { eq: { id: c.id } });
    c = await majProfils(db, c).catch(() => c);
    return json(res, 200, { ok: true, uploadpost: true, uploadpost_fin: r.cle.slice(-4), profils: (((c.secrets || {}).uploadpost || {}).comptoir || {}).profils || [] });
  }
  // WoopSocial : la clé du compte, ses projets et leurs comptes reliés. Rien n'est publié ici.
  if (op === 'cle_woopsocial') {
    const r = await WOOP.essayerCle(e.cle);
    if (r.erreur) return json(res, 400, { erreur: r.erreur });
    const secrets = Object.assign({}, c.secrets || {}, { woopsocial: Object.assign(SEC.chiffrer(r.cle, 'woopsocial:' + c.id), { comptoir: { projets: r.projets, maj_le: iso() } }) });
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'WoopSocial branché (Comptoir)', 'se termine par ' + r.cle.slice(-4)), updated_at: iso() }, { eq: { id: c.id } });
    const relies = r.projets.reduce((n, p) => n + RX.ORDRE.reduce((m, rs) => m + p.comptes[rs].filter((a) => a.relie).length, 0), 0);
    return json(res, 200, { ok: true, woopsocial: true, woopsocial_fin: r.cle.slice(-4), projets: r.projets.length, comptes: relies });
  }
  if (op === 'cle_woopsocial_supprimer' || op === 'cle_uploadpost_supprimer') {
    // un service ne se débranche pas tant qu'une publication doit partir, ou est en route, par lui
    const sv = op === 'cle_woopsocial_supprimer' ? 'woopsocial' : 'uploadpost';
    const attente = await db.select('hq_boutiques', { eq: { createur_id: c.id }, select: 'id,reseaux', limit: 200 }).catch(() => []);
    if (attente.some((x) => ((x.reseaux || {}).posts || []).some((p) => (p.etat === 'envoi' && (p.service || 'uploadpost') === sv) || (p.etat === 'programmee' && RX.serviceDe(c, x) === sv)))) return json(res, 409, { erreur: 'Des publications sont programmées : annule-les d\'abord (onglet Réseaux de la boutique).' });
    if (sv === 'woopsocial') {
      const secrets = Object.assign({}, c.secrets || {}); delete secrets.woopsocial;
      await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'WoopSocial retiré (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
      return json(res, 200, { ok: true, woopsocial: false });
    }
    const secrets = Object.assign({}, c.secrets || {}); delete secrets.uploadpost;
    await db.update('hq_createurs', { secrets, journal: C.ligneJournal(c, 'upload-post retiré (Comptoir)'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, uploadpost: false });
  }
  if (op === 'reseaux_profils' || op === 'reseaux_creer_profil' || op === 'reseaux_connecter') {
    const sv = e.service === 'woopsocial' ? 'woopsocial' : 'uploadpost';
    if (!RX.branche(c, sv)) return json(res, 409, { erreur: 'Branche d\'abord ' + RX.SERVICES[sv] + ' (Réglages du Comptoir).' });
    try {
      if (sv === 'woopsocial') {
        if (op === 'reseaux_connecter') {
          // la page où Louis relie lui-même un compte ; WoopSocial le ramène ensuite au Comptoir, sans aucun jeton
          const hote = String(req.headers['x-forwarded-host'] || req.headers.host || '').replace(/[^a-z0-9.:-]/gi, '');
          return json(res, 200, { ok: true, url: await WOOP.lienConnexion(WOOP.cle(c), String(e.projet || ''), String(e.reseau || ''), 'https://' + hote + '/comptoir') });
        }
        let cree = null;
        if (op === 'reseaux_creer_profil') {
          const nom = String(e.nom || '').replace(/\s+/g, ' ').trim();
          if (nom.length < 2 || nom.length > 60) return json(res, 400, { erreur: 'Nom du profil : 2 à 60 caractères.' });
          cree = await WOOP.creerProjet(WOOP.cle(c), nom);
        }
        c = await majWoop(db, c);
        return json(res, 200, { ok: true, projets: (((c.secrets || {}).woopsocial || {}).comptoir || {}).projets || [], cree: cree ? cree.id : null });
      }
      if (op === 'reseaux_connecter') {
        // la page d'upload-post où Louis relie lui-même ses comptes (la tour ne voit jamais ses mots de passe)
        const hote = String(req.headers['x-forwarded-host'] || req.headers.host || '').replace(/[^a-z0-9.:-]/gi, '');
        return json(res, 200, { ok: true, url: await lienConnexionReseaux(c, String(e.profil || ''), 'https://' + hote + '/comptoir') });
      }
      if (op === 'reseaux_creer_profil') {
        const nom = String(e.nom || '').trim();
        if (!/^[A-Za-z0-9_.-]{3,40}$/.test(nom)) return json(res, 400, { erreur: 'Nom de profil : 3 à 40 lettres, chiffres, points ou tirets, sans espace.' });
        await UPP.appel(UPP.cle(c), 'POST', '/uploadposts/users', { username: nom });
      }
      c = await majProfils(db, c, String(e.profil || e.nom || ''));
      const up = ((c.secrets || {}).uploadpost || {}).comptoir || {};
      return json(res, 200, { ok: true, profils: up.profils || [], pages: up.pages || {}, forfait: { plan: up.plan || null, limite: up.limite != null ? up.limite : null } });
    } catch (x) { return json(res, 409, { erreur: RX.lisible(x) }); }
  }
  if (op === 'budget') {
    const n = Number(e.budget_jour);
    if (!(n >= 0.05 && n <= C.BUDGET_MAX)) return json(res, 400, { erreur: 'Le budget du jour va de 0,05 à ' + C.BUDGET_MAX + ' $.' });
    const reglages = C.nettoyerReglages({ budget_jour: n }, c.reglages);
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { budget_jour: reglages.budget_jour }), journal: C.ligneJournal(c, 'Budget IA du jour réglé depuis le Comptoir', reglages.budget_jour + ' $'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, budget_jour: reglages.budget_jour });
  }
  if (op === 'videos_auto') {
    const actif = e.actif === true;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_videos_auto: actif }), journal: C.ligneJournal(c, actif ? 'Vidéos du Comptoir : tournage sans attendre (dans le budget du jour)' : 'Vidéos du Comptoir : tournage sur accord'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, videos_auto: actif });
  }
  if (op === 'radar') {
    const r = await RD.creer(db, c, e);
    if (r.erreur) return json(res, 409, { erreur: r.erreur });
    return json(res, 200, { ok: true, idee: RD.publique(r.idee) });
  }
  if (op === 'radar_avancer' || op === 'radar_relancer' || op === 'radar_lancer' || op === 'radar_supprimer') {
    const idee = okId(e.idee) ? await db.one('hq_comptoir_idees', { eq: { id: Number(e.idee), createur_id: c.id } }) : null;
    if (!idee) return json(res, 404, { erreur: 'recherche introuvable' });
    if (op === 'radar_supprimer') { await db.remove('hq_comptoir_idees', { eq: { id: idee.id } }); return json(res, 200, { ok: true }); }
    if (op === 'radar_lancer') {
      const r = await RD.lancer(db, c, idee, e.index);
      if (r.erreur) return json(res, 400, { erreur: r.erreur });
      return json(res, 200, { ok: true, boutique: await vue(db, c, r.boutique) });
    }
    const r = await RD.avancer(db, c, idee, { forcer: op === 'radar_relancer' });
    return json(res, 200, { ok: true, avance: !!r.avance, erreur: r.erreur || null, idee: RD.publique(r.idee) });
  }

  // une commande, un message : retrouvés par leur numéro, sur ce compte seulement
  if (op === 'commande') {
    const cmd = okId(e.commande) ? await db.one('hq_commandes', { eq: { id: Number(e.commande), createur_id: c.id } }) : null;
    if (!cmd) return json(res, 404, { erreur: 'commande introuvable' });
    const patch = { updated_at: iso() };
    const journal = [];
    if (e.statut && K.STATUTS_COMMANDE[e.statut] && e.statut !== cmd.statut) { patch.statut = e.statut; journal.push(K.STATUTS_COMMANDE[e.statut]); }
    if (e.suivi && typeof e.suivi === 'object') {
      const u = String(e.suivi.url || '').trim();
      patch.suivi = { numero: texte(e.suivi.numero, 60), transporteur: texte(e.suivi.transporteur, 40), url: /^https:\/\/[^\s<>"]{4,300}$/.test(u) ? u : '' };
      if (patch.suivi.numero) journal.push('Suivi : ' + patch.suivi.numero);
    }
    if (e.note != null) patch.note = texte(e.note, 600);
    patch.journal = journal.map((q) => ({ le: iso(), quoi: q })).concat(cmd.journal || []).slice(0, 30);
    await db.update('hq_commandes', patch, { eq: { id: cmd.id } });
    // remboursée : sa rétractation ouverte est traitée du même coup
    if (patch.statut === 'remboursee') {
      const ret = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id, statut: 'recue' } }).catch(() => null);
      if (ret) await db.update('hq_comptoir_retractations', { statut: 'traitee', updated_at: iso(), journal: [{ le: iso(), quoi: 'Traitée : commande remboursée' }].concat(ret.journal || []).slice(0, 30) }, { eq: { id: ret.id } });
    }
    let email = null;
    if (patch.statut === 'expediee' && e.prevenir !== false) {
      const bc = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } });
      email = bc ? await CMD.expedierParEmail(db, bc, Object.assign({}, cmd, patch)).catch((x) => 'non parti : ' + court(x.message, 120)) : null;
    }
    const apres = await db.one('hq_commandes', { eq: { id: cmd.id } });
    return json(res, 200, { ok: true, email, commande: await vueProDe(db, c, apres) });
  }
  // Les avis : publier un avis retenu, refuser ou retirer un avis (avec un motif de la liste, dit au client), répondre
  // en public, allumer ou éteindre la demande d'avis après la livraison
  if (op === 'avis_moderer' || op === 'avis_repondre') {
    if (!okId(e.avis)) return json(res, 404, { erreur: 'avis introuvable' });
    try {
      const a = op === 'avis_moderer' ? await AV.moderer(db, c, Number(e.avis), { action: String(e.action || ''), motif: String(e.motif || '') }) : await AV.repondre(db, c, Number(e.avis), e.texte);
      const b = await db.one('hq_boutiques', { eq: { id: a.boutique_id, createur_id: c.id } });
      return json(res, 200, { ok: true, email: a.email || null, avis: await AV.vueBoutique(db, c, b) });
    } catch (x) { if (!(x instanceof AV.Refus)) throw x; return json(res, x.code === 404 ? 404 : 400, { erreur: court(x.message, 300) }); }
  }
  if (op === 'avis_demande') {
    const actif = e.actif === true;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_avis_demande: actif }), journal: C.ligneJournal(c, actif ? 'Avis : demandés par email après la livraison' : 'Avis : plus de demande par email'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, demande: actif });
  }
  // Le remboursement par Stripe. « lire » relit chez Stripe ce qui a été payé et rendu (rien ne bouge) ; « faire » rend
  // au client le montant que Louis a sous les yeux et qu'il vient de confirmer. La tour ne rembourse jamais seule.
  if (op === 'remboursement_lire' || op === 'remboursement_faire') {
    if (!okId(e.commande)) return json(res, 404, { erreur: 'commande introuvable' });
    try {
      const r = op === 'remboursement_lire' ? await RB.verifier(db, c, Number(e.commande))
        : await RB.rembourser(db, c, Number(e.commande), { centimes: e.centimes, reste_vu: e.reste_vu, prevenir: e.prevenir !== false, motif: e.motif });
      // un remboursement parti reçoit son avoir (et ce que la relecture a découvert chez Stripe aussi)
      await FA.numeroter(db, c, { max: 10 }).catch(() => null);
      return json(res, 200, { ok: true, commande: await vueProDe(db, c, r.commande), email: r.email || null, total: !!r.total, attente: r.attente || null, doute: !!r.doute });
    } catch (x) {
      if (!(x instanceof RB.Refus)) throw x;
      const apres = x.commande || await db.one('hq_commandes', { eq: { id: Number(e.commande), createur_id: c.id } }).catch(() => null);
      return json(res, x.code === 'introuvable' ? 404 : 409, { erreur: court(x.message, 400), code: x.code, commande: apres ? await vueProDe(db, c, apres) : null });
    }
  }
  // Le relevé Stripe d'une commande, relu à la demande : ses frais réels, son niveau de risque, son litige s'il y en a un
  if (op === 'releve_lire') {
    if (!okId(e.commande)) return json(res, 404, { erreur: 'commande introuvable' });
    try { return json(res, 200, { ok: true, commande: await vueProDe(db, c, await RL.relire(db, c, Number(e.commande))) }); }
    catch (x) { return json(res, x && x.code === 'introuvable' ? 404 : 409, { erreur: x && x.statut === 403 ? 'Cette clé Stripe limitée ne peut pas lire les paiements (Payment Intents : lecture).' : x && x.statut === 401 ? 'Stripe refuse la clé : colle une clé valide dans Réglages.' : court(x && x.message, 300) }); }
  }
  // Sami, l'approvisionnement : le devis, la commande chez le fournisseur, son paiement (le clic de Louis, le montant
  // qu'il a sous les yeux), l'annulation, la saisie à la main, le bac à sable
  if (/^appro_(preparer|commander|payer|annuler|manuel|simuler|suivre)$/.test(op)) {
    let cmd = okId(e.commande) ? await db.one('hq_commandes', { eq: { id: Number(e.commande), createur_id: c.id } }) : null;
    if (!cmd) return json(res, 404, { erreur: 'commande introuvable' });
    // (une commande de maison : la maison et ses produits, que Sami commande ensemble)
    const bq = await AP.pourCommande(db, await db.one('hq_boutiques', { eq: { id: cmd.boutique_id, createur_id: c.id } }));
    if (!bq) return json(res, 404, { erreur: 'boutique introuvable' });
    let extra = {};
    try {
      if (op === 'appro_preparer') cmd = await AP.preparer(db, c, bq, cmd);
      else if (op === 'appro_commander') cmd = await AP.commander(db, c, bq, cmd, 'louis');
      else if (op === 'appro_payer') cmd = await AP.payer(db, c, bq, cmd, { montant_usd: Number(e.montant_usd), par: 'louis' });
      else if (op === 'appro_annuler') cmd = await AP.annuler(db, c, cmd);
      else if (op === 'appro_manuel') cmd = await AP.manuel(db, cmd, e);
      else if (op === 'appro_simuler') { await AP.simuler(db, c, cmd, String(e.quoi || '')); const s = await AP.suivre(db, c, bq, cmd); cmd = s.cmd; if (s.aPrevenir && cmd) extra.email = await CMD.expedierParEmail(db, bq, cmd).catch((x) => 'non parti : ' + court(x.message, 120)); }
      else if ((cmd.appro || {}).etat === 'paiement') cmd = await AP.leverDoute(db, c, cmd);
      else { const s = await AP.suivre(db, c, bq, cmd); cmd = s.cmd; if (s.aPrevenir && cmd) extra.email = await CMD.expedierParEmail(db, bq, cmd).catch((x) => 'non parti : ' + court(x.message, 120)); }
    } catch (x) {
      const apres = await db.one('hq_commandes', { eq: { id: cmd.id } }).catch(() => null);
      return json(res, x && x.code === 'budget' ? 402 : 409, { erreur: court(x && x.message, 400), code: (x && x.code) || null, commande: apres ? await vueProDe(db, c, apres) : null });
    }
    cmd = cmd || await db.one('hq_commandes', { eq: { id: Number(e.commande) } });
    return json(res, 200, Object.assign({ ok: true, commande: await vueProDe(db, c, cmd) }, extra));
  }
  // L'import d'une boutique exportée : la création (nouvelle adresse, pas en ligne, ventes fermées), les liens d'envoi des
  // fichiers, puis leur vérification par tranches
  if (op === 'importer') {
    try { const r = await TF.importer(db, c, e.manifeste); return json(res, 200, Object.assign({ ok: true }, r)); }
    catch (x) { return json(res, x && x.refus ? 400 : 409, { erreur: court(x && x.message, 300) }); }
  }
  if (op === 'importer_fin') {
    if (!okId(e.id)) return json(res, 400, { erreur: 'boutique inconnue' });
    try {
      const r = await TF.terminer(db, c, Number(e.id));
      if (r.reste) return json(res, 200, { ok: true, reste: r.reste });
      return json(res, 200, { ok: true, reste: 0, diff: r.diff, boutique: await vue(db, c, await maBoutique(db, c, Number(e.id))) });
    } catch (x) { return json(res, 409, { erreur: court(x && x.message, 300) }); }
  }
  // Sami, après la vente : la réclamation chez CJ d'une commande (préparer, ouvrir sur le clic de Louis, suivre le fil,
  // répondre, annuler, marquer lu)
  if (/^reclamation_(preparer|ouvrir|suivre|repondre|annuler|lu)$/.test(op)) {
    let cmd = okId(e.commande) ? await db.one('hq_commandes', { eq: { id: Number(e.commande), createur_id: c.id } }) : null;
    if (!cmd) return json(res, 404, { erreur: 'commande introuvable' });
    if (op !== 'reclamation_lu' && !CJ.branche(c)) return json(res, 409, { erreur: 'Branche d\'abord ta clé CJ (Réglages du Comptoir).' });
    let extra = {};
    try {
      if (op === 'reclamation_preparer') return json(res, 200, { ok: true, options: await REL.preparer(db, c, cmd) });
      if (op === 'reclamation_ouvrir') { const r = await REL.ouvrir(db, c, cmd, e); cmd = r.cmd; if (r.note) extra.note = r.note; }
      else if (op === 'reclamation_suivre') cmd = (await REL.suivre(db, c, cmd)).cmd;
      else if (op === 'reclamation_repondre') cmd = await REL.repondre(db, c, cmd, e.message);
      else if (op === 'reclamation_annuler') cmd = await REL.annuler(db, c, cmd);
      else cmd = await REL.marquerLu(db, cmd);
    } catch (x) {
      const apres = await db.one('hq_commandes', { eq: { id: cmd.id } }).catch(() => null);
      return json(res, 409, { erreur: court(x && x.message, 400), code: (x && x.code) || null, commande: apres ? await vueProDe(db, c, apres) : null });
    }
    return json(res, 200, Object.assign({ ok: true, commande: await vueProDe(db, c, cmd) }, extra));
  }
  if (op === 'appro_solde') {
    if (!CJ.branche(c)) return json(res, 409, { erreur: 'Branche d\'abord ta clé CJ (Réglages du Comptoir).' });
    try { return json(res, 200, { ok: true, solde: await CJ.solde(db, c) }); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
  }
  // (« retractation » tout court est la porte publique des boutiques)
  if (op === 'gerer_retractation') return json(res, ...(await agirRetractation(db, c, e)));
  if (op === 'message') {
    const m = okId(e.message) ? await db.one('hq_comptoir_messages', { eq: { id: Number(e.message), createur_id: c.id } }) : null;
    if (!m) return json(res, 404, { erreur: 'message introuvable' });
    if (['nouveau', 'lu', 'repondu', 'clos'].indexOf(e.statut) < 0) return json(res, 400, { erreur: 'statut inconnu' });
    await db.update('hq_comptoir_messages', { statut: e.statut, updated_at: iso() }, { eq: { id: m.id } });
    return json(res, 200, { ok: true });
  }
  // Alma : faire (re)préparer la réponse d'un fil, avec une consigne éventuelle ; envoyer la réponse relue par Louis
  if (op === 'sav_preparer' || op === 'sav_envoyer') {
    let racine = okId(e.fil) ? await db.one('hq_comptoir_messages', { eq: { id: Number(e.fil), createur_id: c.id } }) : null;
    if (!racine || racine.fil) return json(res, 404, { erreur: 'conversation introuvable' });
    const bq = await db.one('hq_boutiques', { eq: { id: racine.boutique_id, createur_id: c.id } });
    if (!bq) return json(res, 404, { erreur: 'boutique introuvable' });
    try {
      if (op === 'sav_preparer') racine = (await SAV.analyser(db, c, bq, racine, { consigne: e.consigne ? String(e.consigne) : null })).racine;
      else racine = (await SAV.envoyer(db, c, bq, racine, { sujet: e.sujet, texte: e.texte, par: 'louis' })).racine;
      return json(res, 200, Object.assign({ ok: true }, await vueFil(db, c, bq, racine)));
    } catch (x) {
      return json(res, x && x.code === 'budget' ? 402 : 409, { erreur: x && (x.boite || x.cle) ? x.message : court(x.message, 300), boite: !!(x && x.boite) });
    }
  }
  // Prévenir par email les clients dont la commande a dépassé la date promise : sur le clic de Louis, pour les
  // commandes qu'il a sous les yeux ; ou le réglage qui le fait seul chaque jour
  if (op === 'retard_prevenir') {
    const ids = (Array.isArray(e.commandes) ? e.commandes : []).filter(okId).map(Number).slice(0, 60);
    if (!ids.length) return json(res, 400, { erreur: 'Aucune commande choisie.' });
    // l'aperçu : le texte exact qui partirait pour la première, sans rien envoyer
    if (e.apercu === true) { const a = await PI.apercuRetard(db, c, ids[0]); return a ? json(res, 200, { apercu: a }) : json(res, 409, { erreur: 'Cette commande n\'est pas en retard sur la date promise.' }); }
    try { return json(res, 200, { ok: true, prevenus: await PI.prevenirRetards(db, c, ids) }); }
    catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
  }
  if (op === 'retard_auto') {
    const actif = e.actif === true;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_retard_auto: actif }), journal: C.ligneJournal(c, actif ? 'Retards : les clients sont prévenus seuls' : 'Retards : Louis prévient lui-même'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, retard_auto: actif });
  }
  if (op === 'pilotage_point') {
    const actif = e.actif !== false;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_point_matin: actif }), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, point_matin: actif });
  }
  if (op === 'sav_prevenir') {
    const actif = e.actif !== false;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_sav_prevenir: actif }), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, prevenir: actif });
  }
  if (op === 'sav_auto') {
    const actif = e.actif === true;
    await db.update('hq_createurs', { reglages: Object.assign({}, c.reglages || {}, { comptoir_sav_auto: actif }), journal: C.ligneJournal(c, actif ? 'Service client : Alma répond seule aux questions simples' : 'Service client : Alma prépare, Louis envoie'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, auto: actif });
  }

  let b = await maBoutique(db, c, e.id);
  if (!b) return json(res, 404, { erreur: 'boutique introuvable' });

  if (op === 'lien_envoi') {
    const n = Math.max(1, Math.min(12, Math.round(Number(e.n) || 1)));
    const out = [];
    for (let k = 0; k < n; k++) {
      const chemin = 'b/' + b.id + '/envoi-' + crypto.randomBytes(8).toString('hex') + '.jpg';
      out.push({ chemin, url: await IM.lienEnvoi(chemin) });
    }
    return json(res, 200, { ok: true, envois: out });
  }
  if (op === 'photos') {
    const r = await CH.ajouterPhotos(db, b, e.chemins);
    if (r.ajoutees && b.statut === 'en_ligne') await enLigneTouchee(db, r.b, 'photos');
    return json(res, 200, { ok: true, ajoutees: r.ajoutees, ratees: r.rates.length, boutique: await vue(db, c, r.b) });
  }
  if (op === 'avancer') {
    if (K.prochaine(b) || b.statut === 'fabrication' || ((b.chaine || {}).mise_en_ligne || {}).etat === 'en_cours') {
      const r = await CH.avancer(db, c, b);
      b = r.b || b;
      // (le studio photo lancé à la main pendant la fabrication avance aussi, quand la chaîne n'a rien eu à faire)
      if (!r.avance && PH.ACTIFS.indexOf((b.studio_photo || {}).etat) >= 0) await PH.horsChaine(db, c, (await maBoutique(db, c, b.id)) || b).catch(() => null);
      return json(res, 200, { ok: true, avance: !!r.avance, encore: !!r.encore, erreur: r.erreur || null, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) });
    }
    // le studio photo d'une boutique déjà en ligne avance aussi quand Louis regarde (sinon au passage régulier)
    if (PH.ACTIFS.indexOf((b.studio_photo || {}).etat) >= 0) await PH.horsChaine(db, c, b).catch(() => null);
    if (['demande', 'plan', 'verifier'].indexOf((b.plateau || {}).etat) >= 0) await PL.horsChaine(db, c, b).catch(() => null);
    await PUB.suivre(db).catch(() => null);
    return json(res, 200, { ok: true, avance: false, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  // Les pubs vidéo de Kenza : tourner (le devis est réservé sur le budget du jour), suivre, relancer
  if (op === 'videos_tourner' || op === 'videos_avancer' || op === 'videos_relancer' || op === 'videos_montage') {
    try {
      if (op === 'videos_tourner') b = await VI.lancer(db, c, b);
      else if (op === 'videos_relancer') b = await VI.relancer(db, c, b);
      else if (op === 'videos_montage') b = await VI.relancerMontage(db, c, b);
      let avance = false;
      if (op !== 'videos_montage') { const r = await VI.avancer(db, c, b); b = r.b; avance = r.avance; }
      return json(res, 200, { ok: true, avance, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) });
    } catch (x) {
      if (x && x.code && /^fal/.test(x.code)) return json(res, 409, { erreur: x.message });
      return json(res, 409, { erreur: court(x.message, 300) });
    }
  }
  // La publicité dépensée pour cette boutique, un jour donné (saisie par Louis) : elle entre dans le résultat
  if (op === 'pilotage_pub') {
    try { const apres = await PI.noterPub(db, b, String(e.jour || ''), e.montant); return json(res, 200, { ok: true, pub: PI.pubDe(apres) }); }
    catch (x) { return json(res, 400, { erreur: court(x.message, 200) }); }
  }
  // Rose : visiter la boutique tout de suite (le contrôle du client mystère, sans attendre le passage du jour)
  if (op === 'visite_lancer') {
    if (b.statut !== 'en_ligne' || !b.publie_le) return json(res, 409, { erreur: 'La visite se fait sur une boutique en ligne.' });
    const k = 'comptoir:visite:' + c.id, lim = await A.reserver(db, k, { max: 12, blocage: 600, croissant: false });
    if (lim.bloque) return json(res, 429, { erreur: 'Beaucoup de visites d\'affilée : réessaie dans quelques minutes.' });
    try {
      const r = await VS.visiter(db, c, b, { par: 'louis' });
      return json(res, 200, { ok: true, repare: r.repare, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) });
    } catch (x) { return json(res, 502, { erreur: 'La visite n\'a pas pu se faire : ' + court(x && x.message, 200) }); }
  }
  // Sami : les échantillons (le prix, la commande chez CJ sur le clic de Louis, son paiement au montant vu, le suivi)
  if (/^echantillon_(devis|commander|reprendre|payer|annuler|suivre)$/.test(op)) {
    if (K.estMaison(b)) return json(res, 409, { erreur: 'Un échantillon se commande depuis un des produits de la maison.' });
    if (!CJ.branche(c)) return json(res, 409, { erreur: 'Branche d\'abord ta clé CJ (Réglages du Comptoir).' });
    try {
      if (op === 'echantillon_devis') return json(res, 200, { ok: true, devis: await REL.devisEchantillon(db, c, b, e) });
      if (op === 'echantillon_commander') await REL.commanderEchantillon(db, c, b, e);
      else {
        const x = okId(e.echantillon) ? await db.one('hq_comptoir_echantillons', { eq: { id: Number(e.echantillon), createur_id: c.id, boutique_id: b.id } }) : null;
        if (!x) return json(res, 404, { erreur: 'échantillon introuvable' });
        if (op === 'echantillon_reprendre') await REL.poursuivre(db, c, x);
        else if (op === 'echantillon_payer') await REL.payerEchantillon(db, c, x, Number(e.montant_usd));
        else if (op === 'echantillon_annuler') await REL.annulerEchantillon(db, c, x);
        else await REL.suivreEchantillon(db, c, x);
      }
    } catch (x) {
      return json(res, 409, { erreur: court(x && x.message, 400), code: (x && x.code) || null, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b).catch(() => null) });
    }
    return json(res, 200, { ok: true, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) });
  }
  // Sami : relier le produit à sa fiche chez le fournisseur, régler la correspondance et le mode automatique
  if (/^appro_(chercher|lier|regler|delier)$/.test(op)) {
    try {
      let extra = {};
      if (op === 'appro_chercher') {
        if (!CJ.branche(c)) return json(res, 409, { erreur: 'Branche d\'abord ta clé CJ (Réglages du Comptoir).' });
        const mots = texte(e.mots, 80) || ((b.dossier || {}).fournisseurs || {}).mots_cles_en || '';
        if (mots.length < 3) return json(res, 400, { erreur: 'Donne deux ou trois mots en anglais (comme dans le catalogue du fournisseur).' });
        return json(res, 200, { ok: true, mots, fiches: (await CJ.chercher(db, c, mots, 12)).map((p) => ({ pid: p.pid, nom: p.nom, url: CJ.urlFiche(p.nom, p.pid), prix_usd: p.prix_usd, listes: p.listes })) });
      }
      if (op === 'appro_lier') { const r = await AP.lier(db, c, b, e.pid); b = r.b; extra = { cout: r.cout }; }
      else if (op === 'appro_regler') b = await AP.regler(db, c, b, e.reglage || {});
      else b = await AP.delier(db, b);
      return json(res, 200, Object.assign({ ok: true, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) }, extra));
    } catch (x) {
      return json(res, x && x.code === 'budget' ? 402 : 409, { erreur: court(x && x.message, 400), code: (x && x.code) || null });
    }
  }
  // Yann, les réseaux : régler la boutique, écrire ou corriger les textes, programmer, annuler, suivre
  if (/^reseaux_(regler|retour|ecrire|corriger|programmer|annuler|avancer)$/.test(op)) {
    try {
      let extra = {};
      if (op === 'reseaux_regler') {
        b = await RX.regler(db, b, e.reglage, c);
        // le profil choisi : ses Pages Facebook sont relues (une seule fois par changement)
        const r = RX.reglageDe(b);
        if (r.profil && RX.branche(c, 'uploadpost') && (e.reglage || {}).profil !== undefined) c = await majProfils(db, c, r.profil).catch(() => c);
      } else if (op === 'reseaux_retour') {
        // Louis revient de la page où il a relié un compte chez WoopSocial : ses comptes sont relus, et le réseau
        // qu'il vient de relier pour cette boutique est coché (il peut le décocher)
        if (!RX.branche(c, 'woopsocial')) return json(res, 409, { erreur: 'Branche d\'abord WoopSocial (Réglages du Comptoir).' });
        c = await majWoop(db, c);
        const r = RX.reglageDe(b), rs = String(e.reseau || '');
        const relie = RX.ORDRE.indexOf(rs) >= 0 && !!RX.compteDe(c, b, rs);
        if (relie && r.plateformes.indexOf(rs) < 0) b = await RX.regler(db, b, { plateformes: r.plateformes.concat(rs) }, c);
        extra = { relie };
      } else if (op === 'reseaux_ecrire') { const r = await RX.ecrire(db, c, b, { refaire: e.refaire === true, cle: e.cle ? String(e.cle) : null }); b = r.b; extra = { ecrites: r.ecrites, cout: r.cout }; }
      else if (op === 'reseaux_corriger') b = await RX.corriger(db, b, String(e.cle || ''), String(e.reseau || ''), e.texte);
      else if (op === 'reseaux_programmer') { const r = await RX.programmer(db, c, b, e); if (r.code !== 200) return json(res, r.code, { erreur: r.erreur }); b = r.b; extra = { programmees: r.crees.length }; }
      else if (op === 'reseaux_annuler') b = await RX.annuler(db, b, String(e.post || ''));
      else { const r = await RX.avancer(db, c, b, { url: PUB.url(await PUB.lireEtat(db), b) }); b = r.b; extra = { avance: r.avance }; }
      return json(res, 200, Object.assign({ ok: true, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) }, extra));
    } catch (x) {
      return json(res, x && x.code === 'budget' ? 402 : 409, { erreur: x && x.cle ? x.message : court(x.message, 300) });
    }
  }
  // Les vraies vidéos du produit : les déposer (liens d'envoi, puis l'entrée dans la boutique et le dérushage à
  // l'usine), suivre, relancer, supprimer
  if (op === 'rushes_envoi') {
    try {
      const r = await RU.liensDepot(db, b, e.fichiers, e.droits);
      return r.code === 200 ? json(res, 200, { ok: true, envois: r.envois }) : json(res, r.code, { erreur: r.erreur });
    } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
  }
  if (op === 'rushes_ajouter' || op === 'rushes_avancer' || op === 'rushes_relancer' || op === 'rushes_supprimer') {
    try {
      let extra = {};
      if (op === 'rushes_ajouter') { const r = await RU.ajouter(db, b, e.clips); b = r.b; extra = { ajoutees: r.ajoutees, refus: r.refus }; }
      else if (op === 'rushes_relancer') b = await RU.relancer(db, b);
      else if (op === 'rushes_supprimer') { if (!/^[a-f0-9]{8}$/.test(String(e.clip || ''))) return json(res, 400, { erreur: 'vidéo inconnue' }); b = await RU.supprimer(db, b, e.clip); }
      else { const r = await RU.avancer(db, c, b); b = r.b; extra = { avance: !!r.avance, note: r.erreur || null }; }
      return json(res, 200, Object.assign({ ok: true, boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) }, extra));
    } catch (x) {
      return json(res, 409, { erreur: court(x.message, 300) });
    }
  }
  // Le studio 3D d'Élise : refaire le modèle (le vrai produit, depuis ses photos), suivre sa construction
  if (op === 'modele3d_refaire' || op === 'modele3d_avancer' || op === 'modele3d_retoucher') {
    try {
      if (op === 'modele3d_refaire') b = await M3.refaire(db, b);
      // (repeindre un modèle écarté d'après la vraie photo : sur le clic de Louis, au prix affiché)
      if (op === 'modele3d_retoucher') b = await M3.retoucher(db, b);
      const r = await M3.horsChaine(db, c, b);
      return json(res, 200, { ok: true, avance: !!(r && r.avance), boutique: await vue(db, c, await maBoutique(db, c, b.id) || b) });
    } catch (x) {
      return json(res, 409, { erreur: court(x.message, 300) });
    }
  }
  if (op === 'logo_choisir') {
    const lg = ((b.identite || {}).logos || []);
    const i = Number(e.index);
    if (!(Number.isInteger(i) && i >= 0 && i < lg.length)) return json(res, 400, { erreur: 'logo inconnu' });
    // choisi par Louis lui-même : c'est sa validation, le logo peut aller sur la vitrine (un logo que l'équipe a seulement
    // proposé, lui, n'y va pas : c'est le nom de la marque qui s'affiche)
    const identite = Object.assign({}, b.identite || {}, { choisi: i, logos: lg.map((l, k) => Object.assign({}, l, { valide: k === i })) });
    const patch = { identite, updated_at: iso() };
    // une piste du studio de marque emporte toute son identité : son logo, son icône, et la direction de la boutique
    // (couleurs, polices) qui va avec, telle que la planche la montrait
    const piste = Number(identite.version) === 2 ? (identite.pistes || [])[i] : null;
    if (piste) patch.da = MA.daDePiste(MA.pisteNette(piste), b);
    await db.update('hq_boutiques', patch, { eq: { id: b.id } });
    b = Object.assign({}, b, patch);
    const r = await enLigneTouchee(db, b, 'logo');
    return json(res, 200, { ok: true, publication: r ? r.resume : null, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  // Iris, le studio photo : lancé au prix affiché sur le bouton (le plan, puis les images envoyées chez fal), sous le
  // verrou de la boutique ; la suite avance au passage régulier et quand Louis regarde
  // une maison : le studio photo de tous ses produits prêts, d'un clic (au prix affiché sur le bouton, un produit par passage)
  if (op === 'maison_photos') {
    if (!K.estMaison(b)) return json(res, 400, { erreur: 'Ce n\'est pas une maison.' });
    const ps = await MS.produits(db, b);
    const pris = [], non = [];
    for (const p of ps) { const r = await PH.demander(db, c, p, 'louis'); (r.ok ? pris : non).push({ id: p.id, nom: (p.contenu || {}).titre_produit || p.nom, pourquoi: r.pourquoi || null }); }
    if (!pris.length) return json(res, 409, { erreur: 'Aucun produit à photographier pour le moment : ' + (non.map((x) => x.nom + ' (' + x.pourquoi + ')').join(', ') || 'la maison n\'a pas encore de produits') + '.' });
    return json(res, 200, { ok: true, demandes: pris.length, non, boutique: await vue(db, c, b) });
  }
  if (op === 'photos_studio') {
    const R = require('../lib/runtime');
    const jeton = require('crypto').randomBytes(6).toString('hex');
    if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return json(res, 409, { erreur: 'L\'équipe travaille sur cette boutique en ce moment : réessaie dans une minute.' });
    try {
      b = (await maBoutique(db, c, b.id)) || b;
      const r = await PH.lancer(db, c, b, 'louis');
      b = (await maBoutique(db, c, b.id)) || r.b || b;
    } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    finally { await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  // les plateaux : le vrai produit détouré, reposé dans un décor de studio (sans rien payer que le regard de Claude)
  if (op === 'plateau_refaire') {
    if (K.estMaison(b)) return json(res, 409, { erreur: 'Une maison prend les images de ses pièces : ouvre une pièce pour refaire les siennes.' });
    try { b = await PL.demander(db, b, 'louis'); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    await PL.horsChaine(db, c, b).catch(() => null);
    return json(res, 200, { ok: true, boutique: await vue(db, c, (await maBoutique(db, c, b.id)) || b) });
  }
  if (op === 'photos_reglages') {
    const r = Object.assign({}, c.reglages || {});
    if (e.auto != null) r.comptoir_photos_auto = e.auto === true;
    if (e.plafond != null) { const n = Number(e.plafond); if (!Number.isFinite(n) || n < 1 || n > 20) return json(res, 400, { erreur: 'Le plafond va de 1 à 20 $ par boutique.' }); r.comptoir_photos_max = Math.round(n * 100) / 100; }
    // les films en contexte et les décors de saison automatiques, et leur plafond du mois (ensemble)
    if (e.films != null) r.comptoir_films_auto = e.films === true;
    if (e.saisons != null) r.comptoir_saisons_auto = e.saisons === true;
    if (e.saisons_max != null) { const n = Number(e.saisons_max); if (!Number.isFinite(n) || n < 5 || n > 200) return json(res, 400, { erreur: 'Le plafond du mois va de 5 à 200 $.' }); r.comptoir_saisons_max = Math.round(n * 100) / 100; }
    const g = PH.reglagesDe({ reglages: r });
    await db.update('hq_createurs', { reglages: r, journal: C.ligneJournal(c, 'Studio photo : ' + (g.auto ? 'automatique' : 'sur ton clic') + ', ' + g.plafond + ' $ au plus par boutique ; films ' + (g.films ? 'automatiques' : 'sur ton clic') + ', décors de saison ' + (g.saisons ? 'automatiques' : 'sur ton clic') + ', ' + g.saisons_max + ' $ par mois au plus'), updated_at: iso() }, { eq: { id: c.id } });
    return json(res, 200, { ok: true, reglages: g });
  }
  // les films en contexte : animer les scènes (au prix affiché), garder un film que Louis a regardé, en écarter un ; et un
  // décor de saison lancé à la main (au prix affiché), sous le verrou de la boutique
  if (op === 'films_demander' || op === 'film_garder' || op === 'film_ecarter' || op === 'decor_lancer' || op === 'films_avancer') {
    const R = require('../lib/runtime');
    const jeton = require('crypto').randomBytes(6).toString('hex');
    if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return json(res, 409, { erreur: 'L\'équipe travaille sur cette boutique en ce moment : réessaie dans une minute.' });
    try {
      b = (await maBoutique(db, c, b.id)) || b;
      const sha = typeof e.sha === 'string' && /^[a-f0-9]{8,64}$/.test(e.sha) ? e.sha : null;
      if (op === 'films_avancer') {
        // (Louis regarde la boutique : ses films avancent d'un pas, sans attendre le passage régulier)
        const r = await CL.avecDepense({ total: 0 }, () => FI.avancer(db, c, b)).catch(() => null);
        if (r && r.pret && (b.statut === 'en_ligne' || b.statut === 'pause')) await PUB.demander(db, 'films ' + b.slug).catch(() => null);
      } else if (op === 'films_demander') {
        await FI.demander(db, c, b, 'louis', sha ? [sha] : null);
        // (ils partent tout de suite chez fal)
        await CL.avecDepense({ total: 0 }, async () => FI.avancer(db, c, (await maBoutique(db, c, b.id)) || b)).catch(() => null);
      } else if (op === 'film_garder') {
        if (!sha) return json(res, 400, { erreur: 'image inconnue' });
        await FI.garder(db, b, sha);
        if (b.statut === 'en_ligne' || b.statut === 'pause') await PUB.demander(db, 'film gardé ' + b.slug).catch(() => null);
      } else if (op === 'film_ecarter') {
        if (!sha) return json(res, 400, { erreur: 'image inconnue' });
        await FI.ecarter(db, b, sha);
        if (b.statut === 'en_ligne' || b.statut === 'pause') await PUB.demander(db, 'film écarté ' + b.slug).catch(() => null);
      } else {
        const SA = require('../lib/comptoir/saisons');
        const cle = typeof e.saison === 'string' && SA.PAR_CLE[e.saison] ? e.saison : null;
        if (!cle) return json(res, 400, { erreur: 'saison inconnue' });
        if (PH.ACTIFS.indexOf((b.studio_photo || {}).etat) >= 0) return json(res, 409, { erreur: 'Le studio photo travaille déjà sur cette boutique.' });
        const r = await PH.lancer(db, c, b, 'louis', { saison: cle });
        if (r && r.refus) return json(res, 200, { ok: true, note: r.note, boutique: await vue(db, c, (await maBoutique(db, c, b.id)) || b) });
      }
      b = (await maBoutique(db, c, b.id)) || b;
    } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    finally { await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  // refaire la marque seule : trois nouvelles pistes et leurs planches, au prix affiché sur le bouton (la boutique reste
  // telle qu'elle est jusqu'à ce que Louis choisisse une des nouvelles pistes)
  // le concept d'Oscar, cherché (ou cherché à nouveau) seul : la boutique reste telle qu'elle est ; ses textes, photos et
  // pubs s'en serviront quand Louis les refera
  if (op === 'concept_refaire') {
    try { b = await CH.refaireSeule(db, b, 'concept'); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  if (op === 'marque_refaire') {
    try { b = await CH.refaireSeule(db, b, 'logo'); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  // les missions « faites » dont le livrable est vide : reprises seules, sans rien rembobiner (le devis est dans la vue)
  if (op === 'reprendre') {
    try { b = await CH.reprendre(db, b); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  // Nils regarde les photos gardées que personne n'a regardées : celles qui portent du texte quittent la page
  // les photos du fournisseur qui n'ont pas pu être importées : reprises, puis regardées par Nils
  if (op === 'photos_reprendre') {
    try { const r = await CH.reprendrePhotos(db, c, b); return json(res, 200, { ok: true, ajoutees: r.ajoutees, ratees: r.ratees, vues: r.vues, texte: r.texte, boutique: await vue(db, c, r.b) }); }
    catch (x) { return json(res, x && x.bloque ? 409 : 502, { erreur: court(x && x.message, 300) }); }
  }
  if (op === 'photos_relire') {
    if (!K.photosNonVues(b).length) return json(res, 200, { ok: true, vues: 0, boutique: await vue(db, c, b) });
    try { const r = await CH.relirePhotos(db, c, b); return json(res, 200, { ok: true, vues: r.vues, texte: r.texte, boutique: await vue(db, c, r.b) }); }
    catch (x) { return json(res, x instanceof CL.ErreurStudio ? 409 : 502, { erreur: court(x.message, 300) }); }
  }
  if (op === 'relancer') {
    b = await CH.relancer(db, b);
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  if (op === 'refaire') {
    // (les missions de cette boutique : une maison a les siennes, le journal de Jeanne par exemple ; « étape inconnue »
    // tombait sur le bouton Refaire du journal d'Allumo)
    if (K.missionsDe(b).indexOf(e.etape) < 0) return json(res, 400, { erreur: 'étape inconnue' });
    // une boutique déjà en ligne reste visible telle quelle pendant que l'équipe refait : la nouvelle version remplace
    // l'ancienne à la fin de la chaîne
    try { b = await CH.refaire(db, b, e.etape); } catch (x) { return json(res, 409, { erreur: court(x.message, 300) }); }
    return json(res, 200, { ok: true, boutique: await vue(db, c, b) });
  }
  if (op === 'modifier') {
    const patch = {};
    if (e.contenu) patch.contenu = fusionContenu(b.contenu, e.contenu);
    if (e.offre) patch.offre = fusionOffre(b.offre, e.offre);
    // (les variantes que la boutique ne vend pas : chaque option en garde au moins une)
    if (e.offre && Array.isArray(e.offre.hors_vente)) {
      const hv = K.horsVenteValide(b, e.offre.hors_vente);
      if (hv.erreur) return json(res, 400, { erreur: hv.erreur });
      patch.offre.hors_vente = hv.hors_vente;
    }
    if (e.reglages) patch.reglages = fusionReglages(b.reglages, e.reglages);
    if (e.images) patch.images = fusionImages(b.images, e.images);
    if (e.da && typeof e.da === 'object') {
      if (e.da.direction && DA.IDS.indexOf(e.da.direction) < 0) return json(res, 400, { erreur: 'direction inconnue' });
      patch.da = DA.composer({ direction: e.da.direction || (b.da || {}).direction, accent: e.da.accent != null ? e.da.accent : (b.da || {}).accent_choisi, hero: e.da.hero || (b.da || {}).hero, raison: (b.da || {}).raison, polices: e.da.polices && typeof e.da.polices === 'object' ? e.da.polices : (b.da || {}).polices });
    }
    if (e.marque && typeof e.marque === 'object') {
      const m = Object.assign({}, b.marque || {});
      if (e.marque.nom != null && texte(e.marque.nom, 30).length >= 2) m.nom = texte(e.marque.nom, 30);
      if (e.marque.slogan != null) m.slogan = texte(e.marque.slogan, 70);
      patch.marque = m; patch.nom = m.nom;
    }
    if (!Object.keys(patch).length) return json(res, 400, { erreur: 'rien à modifier' });
    if (patch.offre) patch.offre.economie = CH.economieDe(Object.assign({}, b, { offre: patch.offre }), await PUB.vendeurDe(db, c));
    patch.updated_at = iso();
    await db.update('hq_boutiques', patch, { eq: { id: b.id } });
    b = Object.assign({}, b, patch);
    const r = await enLigneTouchee(db, b, 'modification');
    return json(res, 200, { ok: true, publication: r ? r.resume : null, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  if (op === 'publier') {
    if (b.statut === 'fabrication') return json(res, 409, { erreur: 'L\'équipe n\'a pas fini : la boutique se publie toute seule à la fin de la chaîne.' });
    if ((((b.source || {}).import) || {}).etat === 'fichiers') return json(res, 409, { erreur: 'L\'import n\'est pas fini : ses fichiers sont en cours de vérification.' });
    if (K.estMaison(b) || K.dansMaison(b)) {
      try {
        const r = await MS.miseEnLigne(db, c, b, { maj: CH.maj, Bloque: CH.Bloque });
        return json(res, 200, { ok: true, publication: r.note || null, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
      } catch (x) { return json(res, 409, { erreur: court(x && x.message, 400) }); }
    }
    const vendeur = await PUB.vendeurDe(db, c);
    const bloquants = AG.verifier(b, vendeur).filter((x) => x.niveau === 'bloquant');
    if (bloquants.length) return json(res, 409, { erreur: bloquants.map((x) => x.texte).join(' ') });
    await db.update('hq_boutiques', { statut: 'en_ligne', updated_at: iso() }, { eq: { id: b.id } });
    const r = await PUB.demander(db, 'boutique ' + b.slug);
    return json(res, 200, { ok: true, publication: r.resume, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  if (op === 'pause') {
    if (['en_ligne', 'pause'].indexOf(b.statut) < 0) return json(res, 409, { erreur: 'Seule une boutique en ligne se met en pause.' });
    await db.update('hq_boutiques', { statut: e.pause ? 'pause' : 'en_ligne', updated_at: iso() }, { eq: { id: b.id } });
    const r = await PUB.demander(db, e.pause ? 'pause ' + b.slug : 'reprise ' + b.slug);
    return json(res, 200, { ok: true, publication: r.resume, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  if (op === 'ventes') {
    const r0 = K.reglagesDe(b);
    if (e.ouvrir) {
      if (b.statut !== 'en_ligne') return json(res, 409, { erreur: 'Mets d\'abord la boutique en ligne.' });
      if (!P.cleDe(c)) return json(res, 409, { erreur: 'Branche d\'abord ta clé Stripe (Réglages du Comptoir).' });
      const manque = L.manques(await PUB.vendeurDe(db, c));
      if (manque.length) return json(res, 409, { erreur: 'Il manque ' + manque.join(', ') + ' pour les mentions légales (Réglages, Vendeur).' });
      // sans boîte mail, le client ne reçoit pas la confirmation de sa commande (elle doit lui arriver sur un support durable)
      if (!require('../lib/mail').branchee()) return json(res, 409, { erreur: 'La boîte mail de la tour n\'est pas branchée : sans elle, ton client ne reçoit pas la confirmation de sa commande. Voir « Prêt à vendre ? » dans les Réglages.' });
    }
    const reglages = Object.assign({}, b.reglages || {}, { ventes: !!e.ouvrir });
    await db.update('hq_boutiques', { reglages, updated_at: iso() }, { eq: { id: b.id } });
    b = Object.assign({}, b, { reglages });
    const r = await enLigneTouchee(db, b, e.ouvrir ? 'ventes ouvertes' : 'ventes fermées');
    return json(res, 200, { ok: true, publication: r ? r.resume : null, alerte: e.ouvrir ? ([!r0.mediateur.nom ? 'Pense au médiateur de la consommation (obligatoire pour vendre aux particuliers) : Réglages de la boutique.' : null, K.securiteManque(b).length ? 'La fiche ne donne pas encore toutes les informations de sécurité du produit (obligatoires dans l\'Union européenne) : il manque ' + K.securiteManque(b).join(', ') + '. Onglet Vente.' : null].filter(Boolean).join(' ') || null) : null, boutique: await vue(db, c, await maBoutique(db, c, b.id)) });
  }
  if (op === 'archiver') {
    const etait = b.statut;
    await db.update('hq_boutiques', { statut: 'archivee', updated_at: iso() }, { eq: { id: b.id } });
    // (une pièce d'une maison sort aussi de sa sélection : l'accueil, le SEO et le journal ne la citent plus)
    if (b.maison_id != null) { const m = await db.one('hq_boutiques', { eq: { id: b.maison_id, createur_id: c.id } }).catch(() => null); if (m) await MS.retirerArchivees(db, m).catch(() => null); }
    if (etait === 'en_ligne' || etait === 'pause') await PUB.demander(db, 'archive ' + b.slug).catch(() => null);
    return json(res, 200, { ok: true });
  }
  return json(res, 400, { erreur: 'opération inconnue' });
}
/* ── les rétractations, côté vendeur ── */
function vueRetractationPro(x, noms) {
  const limite = new Date(Date.parse(x.recue_le) + 14 * 86400000).toISOString();
  return {
    id: x.id, boutique_id: x.boutique_id, boutique: (noms || {})[x.boutique_id] || '', commande_id: x.commande_id || null, numero: x.numero, nom: x.nom, email: x.email,
    message: x.message || '', correspondance: x.correspondance, statut: x.statut, recue_le: x.recue_le, rembourser_avant: limite,
    accuse: x.accuse_envoye_le ? { envoye_le: x.accuse_envoye_le } : { erreur: x.accuse_erreur || 'en cours', essais: x.accuse_essais || 0 }, journal: x.journal || []
  };
}
// Traitée ou rouverte, l'accusé renvoyé, ou une déclaration « à vérifier » rattachée à la bonne commande
async function agirRetractation(db, c, e) {
  const r = okId(e.retractation) ? await db.one('hq_comptoir_retractations', { eq: { id: Number(e.retractation), createur_id: c.id } }) : null;
  if (!r) return [404, { erreur: 'rétractation introuvable' }];
  const le = iso(), journal = [];
  const patch = { updated_at: le };
  if (e.statut) {
    if (['recue', 'traitee'].indexOf(e.statut) < 0) return [400, { erreur: 'statut inconnu' }];
    if (e.statut !== r.statut) { patch.statut = e.statut; journal.push(e.statut === 'traitee' ? 'Marquée traitée' : 'Rouverte'); }
  }
  if (e.rattacher != null) {
    const num = String(e.rattacher || '').trim().toUpperCase();
    const cmd = /^[A-Z]{3}-\d{4,6}$/.test(num) ? await db.one('hq_commandes', { eq: { numero: num, boutique_id: r.boutique_id, createur_id: c.id } }) : null;
    if (!cmd) return [404, { erreur: 'Aucune commande ' + (num || '?') + ' dans cette boutique.' }];
    const deja = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id } });
    if (deja && deja.id !== r.id) return [409, { erreur: 'Cette commande a déjà sa rétractation.' }];
    Object.assign(patch, { commande_id: cmd.id, numero: cmd.numero, correspondance: 'commande' });
    journal.push('Rattachée à la commande ' + cmd.numero);
    await db.update('hq_commandes', { journal: [{ le, quoi: 'Rétractation reçue en ligne (rattachée à la main)' }].concat(cmd.journal || []).slice(0, 30), updated_at: le }, { eq: { id: cmd.id } });
  }
  if (journal.length) patch.journal = journal.map((q) => ({ le, quoi: q })).concat(r.journal || []).slice(0, 30);
  await db.update('hq_comptoir_retractations', patch, { eq: { id: r.id } });
  let accuse = null;
  if (e.renvoyer) {
    const b = await db.one('hq_boutiques', { eq: { id: r.boutique_id } });
    const fraiche = await db.one('hq_comptoir_retractations', { eq: { id: r.id } });
    accuse = b ? (await CMD.envoyerAccuse(db, b, fraiche, { renvoi: true }).catch((x) => ({ ok: false, erreur: x.message }))).ok ? 'envoyé' : 'non parti : ' + court((await db.one('hq_comptoir_retractations', { eq: { id: r.id } }) || {}).accuse_erreur || '', 120) : 'boutique introuvable';
  }
  const bs = await db.select('hq_boutiques', { eq: { createur_id: c.id }, select: 'id,nom' });
  return [200, { ok: true, accuse, retractation: vueRetractationPro(await db.one('hq_comptoir_retractations', { eq: { id: r.id } }), Object.fromEntries(bs.map((x) => [x.id, x.nom]))) }];
}

/* ── la porte des boutiques en ligne ── */
async function publique(req, res, db, e) {
  const op = String(e.op || '');
  const lim = PUBLIQUES[op];
  const k = 'comptoir:' + op + ':' + A.empreinteAdresse(A.cleAdresse(A.adresse(req)));
  const r = await A.reserver(db, k, { max: lim.max, blocage: 900, croissant: false });
  if (r.bloque) return repondrePublic(res, 429, { erreur: 'Trop de demandes : réessayez dans quelques minutes.' });
  if (op === 'vu') { if (!r.bloque) await compterVue(db, e).catch(() => null); return repondrePublic(res, 204, null); }
  const out = op === 'commander' ? await CMD.commander(db, e) : op === 'confirmer' ? await CMD.confirmer(db, e) : op === 'suivi' ? await CMD.suivi(db, e)
    : op === 'retractation' ? await CMD.retractation(db, e) : op === 'avis_lire' ? await AV.lire(db, e) : op === 'avis_deposer' ? await AV.deposer(db, e) : op === 'retour_stock' ? await RS.inscrire(db, e) : await CMD.contact(db, e);
  return repondrePublic(res, out.code, out.corps);
}
// L'audience d'une boutique, sans cookie ni identifiant : des compteurs par jour (vues par page, sources, paniers,
// paiements commencés). Rien sur la personne n'est gardé.
function sourceDe(x) {
  const s = String(x || '').toLowerCase().trim();
  if (!s) return 'direct';
  if (/^(google_ads|meta_ads|tiktok_ads|interne)$/.test(s)) return s;
  const r = [[/google\./, 'google'], [/bing\.|duckduckgo|qwant|ecosia|yahoo/, 'moteurs'], [/facebook|fb\.com|^meta/, 'facebook'], [/instagram/, 'instagram'], [/tiktok/, 'tiktok'], [/youtube|youtu\.be/, 'youtube'], [/pinterest/, 'pinterest'], [/chatgpt|openai/, 'chatgpt'], [/perplexity/, 'perplexity'], [/claude\.ai|gemini|copilot/, 'assistants']];
  const hit = r.find((x2) => x2[0].test(s));
  return hit ? hit[1] : (/^[a-z0-9_-]{1,30}$/.test(s) ? s : 'autre');
}
async function compterVue(db, e) {
  const slug = String(e.boutique || '');
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return;
  const b = await db.one('hq_boutiques', { eq: { slug }, select: 'id,statut' });
  if (!b || b.statut !== 'en_ligne') return;
  const ev = ['vue', 'panier', 'paiement'].indexOf(e.ev) >= 0 ? e.ev : 'vue';
  const page = /^[a-z0-9/-]{1,90}$/.test(String(e.page || '')) ? String(e.page) : 'accueil';
  const cles = ev === 'vue' ? ['vues', 'page:' + page, 'src:' + sourceDe(e.src)] : [ev === 'panier' ? 'paniers' : 'paiements'];
  await db.rpc('hq_comptoir_compter', { p_boutique: b.id, p_jour: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }), p_cles: cles });
}

async function traiter(req, res) {
  try {
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      res.setHeader('Access-Control-Max-Age', '86400');
      return repondrePublic(res, 204, null);
    }
    const db = open();
    if (req.method === 'POST') {
      const e = corps(req);
      if (PUBLIQUES[e.op]) {
        if (!db) return repondrePublic(res, 503, { erreur: 'Service indisponible, réessayez dans un instant.' });
        return publique(req, res, db, e);
      }
      if (!db) return json(res, 503, { erreur: 'la base de la tour n\'est pas branchée' });
      if (!A.memeOrigine(req)) return json(res, 403, { erreur: 'à faire depuis la page du Comptoir' });
      return action(req, res, db, e);
    }
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url || '/', 'http://x').searchParams);
      if (q.tick || (!q.op && req.headers && req.headers.authorization)) {
        if (!A.cronAutorise(req)) return json(res, 401, { erreur: 'refusé' });
        if (!db) return json(res, 503, { erreur: 'base absente' });
        return json(res, 200, await CH.tick(db, { secondes: 230 }));
      }
      if (!db && q.op !== 'police' && q.op !== 'vitrine_js') return json(res, 503, { erreur: 'la base de la tour n\'est pas branchée' });
      return lecture(req, res, db, q);
    }
    return json(res, 405, { erreur: 'méthode non autorisée' });
  } catch (err) {
    console.error('[comptoir]', err && err.stack ? court(err.stack, 900) : err);
    if (req.method === 'POST' && PUBLIQUES[(corps(req) || {}).op]) return repondrePublic(res, 500, { erreur: 'Un souci de notre côté : réessayez dans un instant.' });
    return json(res, 500, { erreur: court(String((err && err.message) || err), 300) });
  }
}
module.exports = function (req, res) { return CL.avecEcheance(Date.now() + 280000, () => traiter(req, res)); };
module.exports.traiter = traiter;
module.exports.sourceDe = sourceDe;
