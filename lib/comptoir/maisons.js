// Les maisons du Comptoir : une boutique de secteur (les poêles au bioéthanol, les accessoires de montres...) et ses
// produits. La maison porte la marque, la charte, les études du secteur, l'accueil, les pages communes, le panier et les
// commandes ; chacun de ses produits est une boutique ordinaire (maison_id, rang), fabriquée par la chaîne avec la marque
// de sa maison, qui s'ouvre avec elle.
//
// Le parcours : Louis donne un secteur et une gamme → Nils compose l'assortiment dans le catalogue du fournisseur (les
// chiffres de chaque produit, classés par potentiel) → Louis valide (tous, ou ceux qu'il coche) → chaque produit part en
// fabrication pendant que la maison fait ses études, sa marque et son accueil → la maison s'ouvre avec ses produits prêts.
'use strict';
const crypto = require('crypto');
const K = require('./index');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const tableau = (x) => (Array.isArray(x) ? x : []);
// Une maison a au plus vingt pièces (une maison de design en montre quinze à vingt : assez pour un vrai choix, et pour
// composer des intérieurs ; au-delà, c'est un catalogue, pas une maison qu'on retient). Louis dit combien il en veut.
const PRODUITS_MAX = 20;
const PIECES = { min: 6, defaut: 12, max: PRODUITS_MAX };
const GAMMES = ['petit', 'classique', 'premium', 'prestige'];
// Les directions qu'il peut imposer à la création (sinon Salomé choisit)
const STYLES = { auto: null, architecture: 'architecture' };
const piecesVoulues = (x) => { const n = Math.round(Number(x)); return Number.isFinite(n) && n > 0 ? Math.max(PIECES.min, Math.min(PIECES.max, n)) : PIECES.defaut; };

// Les produits d'une maison, dans l'ordre de leur potentiel
async function produits(db, m, statuts) {
  if (!m || !m.id) return [];
  const opts = { eq: { maison_id: m.id }, order: ['rang.asc', 'id.asc'], limit: 50 };
  if (statuts) opts.in = { statut: statuts };
  const xs = await db.select('hq_boutiques', opts).catch(() => []);
  return xs.filter((x) => x && !K.estMaison(x));
}

// Créer une maison : le secteur (ses mots), la gamme, des consignes, éventuellement des fiches du catalogue déjà choisies
async function creer(db, c, e) {
  e = e || {};
  const secteur = court(String(e.secteur || '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), 80);
  if (secteur.length < 3) return { erreur: 'Donne le secteur de la maison (par exemple : poêles au bioéthanol).' };
  const gamme = GAMMES.indexOf(e.gamme) >= 0 ? e.gamme : 'classique';
  const notes = court(String(e.notes || '').trim(), 900);
  const pieces = piecesVoulues(e.pieces);
  const direction = STYLES[e.style] || null;
  const pids = Array.from(new Set(tableau(e.pids).map((x) => String(x || '').trim()).filter((x) => /^[A-Za-z0-9-]{4,60}$/.test(x)))).slice(0, PRODUITS_MAX);
  const CH = require('./chaine');
  const ins = (await db.insert('hq_boutiques', {
    createur_id: c.id, genre: 'maison', slug: 'maison-' + crypto.randomBytes(4).toString('hex'), nom: secteur, statut: 'fabrication', etape: 'assortiment',
    chaine: CH.chaineVide({ genre: 'maison' }), source: Object.assign({ secteur, gamme, notes, pids, pieces, cree_le: iso() }, direction ? { direction } : {}), images: [], reglages: Object.assign({}, K.REGLAGES), dossier: {}, guides: [], identite: {}
  }))[0];
  return { boutique: ins };
}

// Changer le secteur, la gamme ou les consignes d'une maison tant que son assortiment n'est pas validé (Nils arrêté faute
// de produits : « élargis le secteur ou change de gamme » n'avait pas de champ où le faire, 21 déc. ; un assortiment
// proposé trop maigre ne se recomposait pas, 22 déc.). Nils repart avec : l'assortiment proposé est remplacé.
async function regler(db, m, e) {
  e = e || {};
  if (!K.estMaison(m)) return { erreur: 'Ce n\'est pas une maison.' };
  const a = obj(obj(m.dossier).assortiment);
  if (a.valide_le) return { erreur: 'L\'assortiment est déjà validé : crée une autre maison pour un autre secteur.' };
  const secteur = court(String(e.secteur || '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), 80);
  if (secteur.length < 3) return { erreur: 'Donne le secteur de la maison (par exemple : poêles au bioéthanol).' };
  const gamme = GAMMES.indexOf(e.gamme) >= 0 ? e.gamme : ((m.source || {}).gamme || 'classique');
  const notes = e.notes == null ? ((m.source || {}).notes || '') : court(String(e.notes || '').trim(), 900);
  const CH = require('./chaine');
  const ch = Object.assign({}, m.chaine || {});
  ch.assortiment = Object.assign({}, ch.assortiment || {}, { etat: 'attente', erreur: null, attente_jusqu: null, essais: 0 });
  const dossier = Object.assign({}, m.dossier || {});
  if (tableau(a.produits).length) { delete dossier.assortiment; dossier.assortiment_precedent = { produits: tableau(a.produits).length, candidats: a.candidats || null, le: a.le || null }; }
  const b = await CH.maj(db, m, { nom: secteur, source: Object.assign({}, m.source || {}, { secteur, gamme, notes }), chaine: ch, dossier, statut: 'fabrication', etape: 'assortiment' });
  return { boutique: b };
}

// Les consignes et le secteur d'une maison déjà validée : ce que l'équipe lit avant d'écrire (l'assortiment réel a pu
// s'écarter de l'idée de départ : aucune lampe rechargeable retenue, des appliques retirées, maison Allumo, 22 déc.).
// L'assortiment ne change pas ; les missions refaites ensuite (« Refaire ») écrivent avec.
async function consignes(db, m, e) {
  e = e || {};
  if (!K.estMaison(m)) return { erreur: 'Ce n\'est pas une maison.' };
  const so = obj(m.source);
  const secteur = e.secteur == null ? so.secteur : court(String(e.secteur || '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), 80);
  if (!secteur || secteur.length < 3) return { erreur: 'Donne le secteur de la maison (par exemple : poêles au bioéthanol).' };
  const notes = e.notes == null ? (so.notes || '') : court(String(e.notes || '').trim(), 900);
  const patch = { source: Object.assign({}, so, { secteur, notes, consignes_le: iso() }) };
  // le nom d'une collection : celui de Louis remplace le nom de travail de Nils et celui de l'accueil de Basile (une
  // collection nommée « Lampes à poser sans fil » égarait toute l'équipe sur des lampes qui se branchent ; Allumo)
  const noms = new Map((Array.isArray(e.collections) ? e.collections : Object.keys(obj(e.collections)).map((cle) => ({ cle, nom: e.collections[cle] })))
    .map((x) => [String(obj(x).cle || ''), court(String(obj(x).nom || '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), 40)]).filter((x) => x[0] && x[1].length >= 2));
  const a = obj(obj(m.dossier).assortiment), c0 = obj(m.contenu), publiques = tableau(c0.collections);
  let renommees = 0;
  if (noms.size) {
    const change = (x) => !!x && noms.has(x.cle) && noms.get(x.cle) !== x.nom;
    const cles = new Set();
    tableau(a.collections).concat(publiques).forEach((x) => { if (change(x)) cles.add(x.cle); });
    if (cles.size) {
      const renomme = (x) => (change(x) ? Object.assign({}, x, { nom: noms.get(x.cle) }) : x);
      if (tableau(a.collections).length) patch.dossier = Object.assign({}, m.dossier || {}, { assortiment: Object.assign({}, a, { collections: a.collections.map(renomme) }) });
      if (publiques.length) patch.contenu = Object.assign({}, c0, { collections: publiques.map(renomme) });
      renommees = cles.size;
    }
  }
  // la collection de chaque pièce : une pièce rangée dans la mauvaise famille change de collection (le lampadaire à col
  // flexible d'Allumo était dans les lampes à poser) ; sa fiche et la sélection de la maison suivent
  let deplacees = 0;
  const cles = new Set(tableau(a.collections).map((x) => x && x.cle).filter(Boolean));
  const voulues = (Array.isArray(e.pieces) ? e.pieces : []).slice(0, 60).map((x) => ({ id: Number(obj(x).id), cle: String(obj(x).collection || '') })).filter((x) => x.id > 0 && cles.has(x.cle));
  if (voulues.length) {
    const ps = await produits(db, m);
    const base = obj(obj(patch.dossier || m.dossier).assortiment);
    const sel = tableau(base.produits).map((x) => Object.assign({}, x));
    for (const v of voulues) {
      const p = ps.find((y) => Number(y.id) === v.id && y.statut !== 'archivee');
      if (!p || obj(obj(p.source).maison).collection === v.cle) continue;
      const source = Object.assign({}, p.source || {}, { maison: Object.assign({}, obj(obj(p.source).maison), { collection: v.cle }) });
      await db.update('hq_boutiques', { source, updated_at: iso() }, { eq: { id: p.id } });
      const pid = String(obj(obj(p.source).cj).pid || '');
      sel.forEach((x) => { if (pid && String(x.pid) === pid) x.collection = v.cle; });
      deplacees++;
    }
    if (deplacees) patch.dossier = Object.assign({}, patch.dossier || m.dossier || {}, { assortiment: Object.assign({}, base, { produits: sel }) });
  }
  const CH = require('./chaine');
  const b = await CH.maj(db, m, patch);
  return { boutique: b, renommees, deplacees };
}

// Une pièce archivée sort de la sélection de sa maison (ses « retenus ») : les rédacteurs de la maison (l'accueil, le SEO,
// le journal, les pubs) ne la citent plus. Appelée quand une pièce est archivée, et avant chaque mission de la maison
// (une archive faite pendant qu'une mission écrivait le dossier se rattrape ainsi)
async function retirerArchivees(db, m) {
  if (!m || !K.estMaison(m)) return m;
  const a = obj(obj(m.dossier).assortiment), retenus = tableau(a.retenus).map(String);
  if (!retenus.length) return m;
  const archives = new Set((await produits(db, m, ['archivee'])).map((p) => String(obj(obj(p.source).cj).pid || '')).filter(Boolean));
  const garder = retenus.filter((pid) => !archives.has(pid));
  if (garder.length === retenus.length || !garder.length) return m;
  const retires = tableau(a.retires).concat(retenus.filter((pid) => archives.has(pid)).map((pid) => ({ pid, le: iso() })));
  const dossier = Object.assign({}, m.dossier || {}, { assortiment: Object.assign({}, a, { retenus: garder, retires }) });
  await db.update('hq_boutiques', { dossier }, { eq: { id: m.id } });
  return Object.assign({}, m, { dossier });
}

// Valider l'assortiment : chaque produit retenu devient une boutique de la maison, à son rang, et part en fabrication
async function valider(db, c, m, e) {
  e = e || {};
  if (!K.estMaison(m)) return { erreur: 'Ce n\'est pas une maison.' };
  const a = obj(obj(m.dossier).assortiment);
  const proposes = tableau(a.produits);
  if (!proposes.length) return { erreur: 'L\'assortiment n\'est pas encore prêt.' };
  if (a.valide_le) return { erreur: 'L\'assortiment est déjà validé.' };
  const voulus = tableau(e.pids).length ? new Set(tableau(e.pids).map(String)) : null;
  const retenus = proposes.filter((p) => !voulus || voulus.has(String(p.pid))).slice(0, PRODUITS_MAX);
  if (!retenus.length) return { erreur: 'Coche au moins un produit.' };
  const CH = require('./chaine');
  const cree = [];
  const gamme = (m.source || {}).gamme || 'classique';
  for (let k = 0; k < retenus.length; k++) {
    const p = retenus[k];
    const notes = [
      'Produit de la maison « ' + ((m.source || {}).secteur || m.nom) + ' » (boutique de secteur) : c\'est CE produit du catalogue du fournisseur (CJ Dropshipping, fiche ' + p.pid + '), avec ses vraies photos.',
      'Son rôle dans la maison : ' + (p.role_texte || p.role || 'produit') + (p.collection_nom ? ', collection « ' + p.collection_nom + ' »' : '') + '.',
      p.pourquoi ? 'Pourquoi il est là : ' + p.pourquoi : '',
      p.chiffres && p.chiffres.prix ? 'Prix de vente visé : ' + String(p.chiffres.prix).replace('.', ',') + ' € (coût rendu estimé ' + String(p.chiffres.rendu).replace('.', ',') + ' €).' : ''
    ].filter(Boolean).join('\n');
    const r = await CH.creer(db, c, { lien: p.url || null, notes, maison_id: m.id, rang: k + 1, cj: { pid: p.pid, nom: p.nom_fr || p.nom, gamme, prix_vise: p.chiffres && p.chiffres.prix } });
    if (!r.boutique) continue;
    // (sa place dans la maison : sa collection et son rôle, que l'accueil range ; son adresse, d'après son nom en français)
    const slug = await CH.slugLibre(db, p.nom_fr || p.nom || 'produit', r.boutique.id);
    await db.update('hq_boutiques', { slug, source: Object.assign({}, r.boutique.source || {}, { maison: { collection: p.collection || null, role: p.role || null } }) }, { eq: { id: r.boutique.id } });
    cree.push({ id: r.boutique.id, pid: p.pid, rang: k + 1 });
  }
  // les photos du fournisseur de chaque produit retenu : la maison s'en sert pour sa marque (les planches) et son accueil,
  // le temps que ses produits aient les leurs
  const S = require('./sourcing');
  const imp = await S.importerImages(m.id, retenus.map((p) => p.image).filter(Boolean).slice(0, 6), (m.images || []).map((i) => i.sha)).catch(() => ({ images: [] }));
  const images = (m.images || []).concat(tableau(imp.images).map((i, k) => Object.assign({}, i, { garde: true, role: 'produit', ordre: k, source: 'fournisseur' })));
  const dossier = Object.assign({}, m.dossier || {}, { assortiment: Object.assign({}, a, { valide_le: iso(), retenus: cree.map((x) => x.pid), boutiques: cree }) });
  await db.update('hq_boutiques', { dossier, images, updated_at: iso() }, { eq: { id: m.id } });
  return { boutiques: cree, maison: await db.one('hq_boutiques', { eq: { id: m.id } }) };
}

// La mise en ligne. Un produit attend sa maison (il est « prêt » : ses missions sont faites) ; la maison s'ouvre avec
// ses produits prêts ; un produit prêt après elle s'ouvre seul dans la maison déjà en ligne.
async function miseEnLigne(db, c, b, o) {
  const PUB = require('./publication');
  const A = require('./agents');
  const vendeur = await PUB.vendeurDe(db, c);
  if (!require('../sites/vercel').branche()) throw new o.Bloque('L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN dans Vercel).');
  if (K.dansMaison(b)) {
    const m = await db.one('hq_boutiques', { eq: { id: b.maison_id } });
    const bloquants = A.verifier(K.avecMaison(b, m), vendeur).filter((x) => x.niveau === 'bloquant');
    if (bloquants.length) throw new o.Bloque(bloquants.map((x) => x.texte).join(' '));
    if (!m || m.statut !== 'en_ligne') {
      if (b.statut !== 'prete') b = await o.maj(db, b, { statut: 'prete' });
      return { b, cout: 0, encore: true, note: 'Prêt : il ouvre avec la maison' };
    }
    const avant = b.statut;
    b = await o.maj(db, b, { statut: 'en_ligne', modifie_le: iso() });
    await rafraichirOffre(db, m);
    try { const r = await PUB.demander(db, 'produit ' + b.slug + ' (maison ' + m.slug + ')'); return { b, cout: 0, enCours: true, note: r.resume }; } catch (e) { await o.maj(db, b, { statut: avant }); throw e; }
  }
  // la maison : ses pages communes vérifiées, au moins un produit prêt
  const tous = await produits(db, b);
  const prets = tous.filter((p) => p.statut === 'prete');
  const bloquants = A.verifierMaison(b, vendeur, tous).filter((x) => x.niveau === 'bloquant');
  if (bloquants.length) throw new o.Bloque(bloquants.map((x) => x.texte).join(' '));
  if (!prets.length && !tous.some((p) => p.statut === 'en_ligne')) return { b, cout: 0, encore: true, attendre: 5 * 60000, note: tous.length ? 'Attend ses produits : ' + tous.filter((p) => p.statut === 'fabrication').length + ' en fabrication' : 'Attend la validation de l\'assortiment' };
  const avant = b.statut;
  b = await o.maj(db, b, { statut: 'en_ligne', modifie_le: iso() });
  b = await rafraichirOffre(db, b);
  // ses produits prêts s'ouvrent avec elle : leur mise en ligne suit la même publication
  for (const p of prets) {
    const ch = Object.assign({}, p.chaine || {});
    ch.mise_en_ligne = Object.assign({}, ch.mise_en_ligne || {}, { etat: 'en_cours', depuis: iso(), le: iso(), note: 'Ouvre avec la maison' });
    await db.update('hq_boutiques', { statut: 'en_ligne', chaine: ch, modifie_le: iso(), updated_at: iso() }, { eq: { id: p.id } });
  }
  try {
    const r = await PUB.demander(db, 'maison ' + b.slug + ' et ' + prets.length + ' produit(s)');
    return { b, cout: 0, enCours: true, note: prets.length + ' produit(s) ouvrent avec elle. ' + r.resume };
  } catch (e) {
    await o.maj(db, b, { statut: avant });
    for (const p of prets) await db.update('hq_boutiques', { statut: 'prete', updated_at: iso() }, { eq: { id: p.id } });
    throw e;
  }
}

// La livraison de la maison, tenue à jour d'après ses produits en vente (les emails, le suivi et les retards lisent
// l'offre de la boutique de la commande : pour une maison, celle-ci)
async function rafraichirOffre(db, m) {
  if (!K.estMaison(m)) return m;
  const ps = await produits(db, m, ['en_ligne', 'prete']);
  const liv = K.livraisonMaison(ps);
  if (!ps.length || JSON.stringify(liv) === JSON.stringify(obj(obj(m.offre).livraison))) return m;
  await db.update('hq_boutiques', { offre: Object.assign({}, obj(m.offre), { livraison: liv }), updated_at: iso() }, { eq: { id: m.id } }).catch(() => null);
  return Object.assign({}, m, { offre: Object.assign({}, obj(m.offre), { livraison: liv }) });
}

// Ce que l'accueil de la maison et ses produits montrent d'un produit : son nom, son prix, sa vraie photo, sa page
function carte(p, base) {
  const c = obj(p.contenu), o = obj(p.offre);
  const toutes = tableau(p.images).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.texte), sures = toutes.filter((i) => K.photoPropre(i));
  const imgs = sures.length ? sures : toutes;
  const vraie = imgs.filter((i) => !i.genere).sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0))[0] || null;
  const scene = imgs.filter((i) => i.studio && i.studio.place === 'ouverture')[0] || null;
  return {
    id: p.id, slug: p.slug, base: base || '/b/' + p.slug + '/', nom: court(String(c.titre_produit || obj(p.produit).nom_generique || p.nom || ''), 90), accroche: court(String(c.accroche || obj(c.hero).sous_titre || ''), 160),
    prix: K.arrondi(o.prix || 0), image: vraie, scene, rang: p.rang, collection: obj(obj(p.source).maison).collection || null
  };
}

module.exports = { PIECES, STYLES, piecesVoulues, regler, consignes, retirerArchivees, PRODUITS_MAX, GAMMES, produits, creer, valider, miseEnLigne, carte, rafraichirOffre };
