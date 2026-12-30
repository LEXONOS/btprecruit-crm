// La chaîne d'une boutique : l'entreprise du Comptoir, une mission à la fois. D'abord la fabrication (produit,
// fournisseurs, études, offre, marque, logo, photos, SEO, textes, guides, audit, relecture, mise en ligne), puis, une
// fois la boutique en ligne, la croissance (Google Ads, Meta et TikTok, rapport de la directrice).
// La page du Comptoir fait avancer la chaîne quand elle la regarde ; le passage régulier (cron) le reste du temps, en
// enchaînant plusieurs missions tant qu'il a du temps. Une mission longue (logos, photos) se fait en plusieurs passages.
// Une mission ratée se réessaie seule quand c'est passager (Claude occupé, plus le temps), attend quand le budget du
// jour est atteint, et s'arrête avec un message clair quand il faut une action (clé, crédit, produit non vendable).
'use strict';
const crypto = require('crypto');
const K = require('./index');
const A = require('./agents');
const S = require('./sourcing');
const IM = require('./images');
const PUB = require('./publication');
const E = require('./economie');
const CJ = require('./cj');
const X = require('./equipe/commun');
const FO = require('./equipe/fournisseurs');
const ET = require('./equipe/etudes');
const MA = require('./equipe/marque');
const SEO = require('./equipe/seo');
const CR = require('./equipe/croissance');
const VI = require('./equipe/videos');
const M3 = require('./equipe/modele3d');
const PH = require('./equipe/photos');
const PL = require('./equipe/plateaux');
const DA = require('./directions');
const CL = require('../createurs/claude');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const eur = (x) => (Math.round(Number(x || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
const ROLE_RANG = { produit: 0, ambiance: 1, detail: 2, schema: 3, taille: 4, ecarte: 9 };
// Les photos que Nils regarde d'un coup (la fiche, puis la relecture des suivantes)
const VUES_FICHE = 8;
// Le jugement de Nils posé sur les photos montrées (par leur numéro dans la liste montrée)
function jugerPhotos(parSha, montrees, jugements) {
  (jugements || []).forEach((x) => {
    const v = montrees[Number(x && x.index)];
    if (!v || !parSha.has(v.sha)) return;
    // (une photo qui ne lui est pas parvenue n'est pas jugée : elle reste à regarder, gardée comme avant)
    if (x.vue === false || K.PHOTO_NON_RECUE.test(String(x.alt || ''))) return;
    const i = parSha.get(v.sha);
    i.garde = x.garder !== false && x.role !== 'ecarte';
    i.role = ROLE_RANG[x.role] != null ? x.role : 'produit';
    i.fond_blanc = !!x.fond_blanc; i.texte = !!x.texte_incruste; i.qualite = Math.max(1, Math.min(5, Number(x.qualite) || 3)); i.vu = true;
    if (x.alt) i.alt = court(String(x.alt), 140);
  });
}
// L'ordre de la galerie : les photos de Louis, puis les vraies photos regardées et propres, puis celles que personne n'a
// regardées, puis celles qui portent du texte, enfin les écartées
function rangerPhotos(images) {
  return images.map((i) => Object.assign(i, { ordre: (i.depot ? 0 : 10) + (ROLE_RANG[i.role] || 0) * 2 + (5 - (i.qualite || 3)) * 0.5 + (K.photoVue(i) ? 0 : 10) + (i.texte ? 20 : 0) + (i.garde === false ? 50 : 0) }))
    .sort((x, y) => x.ordre - y.ordre).map((i, k) => Object.assign(i, { ordre: k }));
}
// Les photos à montrer à Nils et leurs liens, alignés : une photo sans lien n'est pas montrée (son jugement serait tombé
// sur la suivante)
async function montrer(liste) {
  const liens = await IM.liens(liste.map((i) => i.chemin), 3600);
  const montrees = liste.filter((i) => liens[i.chemin]);
  return { montrees, liens: montrees.map((i) => liens[i.chemin]) };
}
// La relecture des photos jamais regardées d'une boutique (sur le clic de Louis, ou après une reprise) : seules les
// photos changent, et la vitrine se republie si la boutique est en ligne
async function relirePhotos(db, c, b) {
  const m = await montrer(K.photosNonVues(b).sort((x, y) => (x.ordre || 0) - (y.ordre || 0)).slice(0, VUES_FICHE));
  const reste = m.montrees;
  if (!reste.length) return { b, cout: 0, vues: 0, texte: 0 };
  const r = await A.photos(db, c, { produit: (b.produit || {}).nom_generique || b.nom, images: m.liens });
  const frais = (await relire(db, b.id)) || b;
  const parSha = new Map((frais.images || []).map((i) => [i.sha, Object.assign({}, i)]));
  jugerPhotos(parSha, reste, r.images);
  const images = rangerPhotos(Array.from(parSha.values()));
  const vues = reste.filter((i) => (parSha.get(i.sha) || {}).vu).length, texte = reste.filter((i) => (parSha.get(i.sha) || {}).texte).length;
  const apres = await maj(db, frais, { images, cout_usd: Math.round(((Number(frais.cout_usd) || 0) + r.cout) * 10000) / 10000 });
  if (['en_ligne', 'pause'].indexOf(apres.statut) >= 0) await PUB.ecrireEtat(db, { a_publier: true }).catch(() => null);
  return { b: apres, cout: r.cout, vues, texte };
}
class Bloque extends Error { constructor(m) { super(m); this.bloque = true; } }

function chaineVide(b) { const ch = {}; K.missionsDe(b || {}).forEach((id) => { ch[id] = { etat: 'attente' }; }); return ch; }
async function relire(db, id) { return db.one('hq_boutiques', { eq: { id } }); }
async function maj(db, b, patch) {
  const p = Object.assign({}, patch, { updated_at: iso() });
  await db.update('hq_boutiques', p, { eq: { id: b.id } });
  return Object.assign({}, b, p);
}
const avecDossier = (b, cle, val) => Object.assign({}, b.dossier || {}, { [cle]: val });
async function slugLibre(db, base, sauf) {
  const s0 = K.slugDe(base);
  for (let k = 0; k < 30; k++) {
    const s = k ? (s0.slice(0, 44) + '-' + (k + 1)) : s0;
    const x = await db.one('hq_boutiques', { eq: { slug: s }, select: 'id' });
    if (!x || x.id === sauf) return s;
  }
  return s0.slice(0, 38) + '-' + crypto.randomBytes(3).toString('hex');
}

// Une nouvelle boutique : un lien et/ou des notes (les photos arrivent juste après, déposées par la page)
async function creer(db, c, e) {
  const lien = String((e && e.lien) || '').trim();
  const notes = court(String((e && e.notes) || '').trim(), 1500);
  if (lien && !/^https?:\/\/[^\s]{4,}$/i.test(lien)) return { erreur: 'Ce lien ne ressemble pas à une adresse de page (https://...).' };
  // (une fiche du catalogue du fournisseur : c'est elle que Nils lira, et elle que Sami commandera)
  const cj = e && e.cj && /^[A-Za-z0-9-]{4,60}$/.test(String(e.cj.pid || '')) ? { pid: String(e.cj.pid), nom: court(String(e.cj.nom || ''), 160), gamme: String(e.cj.gamme || '').slice(0, 20) || null, prix_vise: Number(e.cj.prix_vise) > 0 ? Math.round(Number(e.cj.prix_vise) * 100) / 100 : null, depuis: /^[A-Za-z]{2}$/.test(String(e.cj.depuis || '')) ? String(e.cj.depuis).toUpperCase() : null } : null;
  if (!lien && notes.length < 8 && !(e && e.photos) && !cj) return { erreur: 'Donne au moins un lien de produit, des photos, ou une description.' };
  const maison = e && e.maison_id ? Number(e.maison_id) : null;
  const ins = (await db.insert('hq_boutiques', Object.assign({
    createur_id: c.id, slug: 'nouvelle-' + crypto.randomBytes(4).toString('hex'), nom: '', statut: 'fabrication', etape: 'produit', chaine: chaineVide(maison ? { maison_id: maison } : null),
    source: Object.assign({ lien: lien || null, notes, photos_attendues: !!(e && e.photos) }, cj ? { cj } : {}), images: [], reglages: Object.assign({}, K.REGLAGES), dossier: {}, guides: [], identite: {}
  }, maison ? { maison_id: maison, rang: Number.isFinite(Number(e.rang)) ? Math.round(Number(e.rang)) : null, nom: court(String((e.cj && e.cj.nom) || ''), 60) } : {})))[0];
  return { boutique: ins };
}

// Les photos déposées par la page (déjà dans le stockage, par lien d'envoi signé) : vérifiées et rangées
// Les photos du fournisseur qui n'ont pas pu être importées à la lecture de la fiche (le fournisseur lent, le délai
// dépassé) : on les reprend, deux à la fois et avec plus de patience, puis Nils les regarde avant qu'elles servent la
// page (Allumo, 22 déc. : la lampe en bois n'avait gardé qu'une photo sur huit, celle d'un lot marqué « 2PC »). Une
// fiche lue avant que la tour garde leurs adresses se relit chez le fournisseur ; les photos déjà là ne reviennent pas.
async function reprendrePhotos(db, c, b) {
  const src = Object.assign({}, b.source || {});
  let urls = Array.isArray(src.photos_ratees_urls) ? src.photos_ratees_urls.filter(Boolean) : null;
  if (!urls || !urls.length) {
    let page = null;
    if (src.cj && src.cj.pid && CJ.branche(c)) page = await require('./catalogue').pageCj(db, c, src.cj.pid).catch(() => null);
    else if (src.lien) page = await S.lire(src.lien).catch(() => null);
    urls = page ? (page.images || []).slice(0, 18) : [];
  }
  if (!urls.length) throw new Bloque('Le fournisseur ne donne plus ses photos : dépose les tiennes dans l\'onglet Photos.');
  const avant = (b.images || []).slice();
  const imp = await S.importerImages(b.id, urls, avant.map((i) => i.sha), { parallele: 2, delai: 25000 });
  const fin = avant.reduce((m, i) => Math.max(m, Number(i.ordre) || 0), 0);
  const nouvelles = imp.images.map((x, k) => Object.assign(x, { ordre: fin + 1 + k }));
  Object.assign(src, { photos_ratees: imp.rates.length, photos_ratees_urls: imp.rates.map((x) => x.url).filter(Boolean).slice(0, 18), photos_reprises_le: iso() });
  b = await maj(db, b, { images: avant.concat(nouvelles), source: src });
  // Nils regarde les nouvelles tout de suite (du texte incrusté, la marque d'un autre vendeur) ; sans sa clé, elles attendent
  let vues = 0, texte = 0, cout = 0;
  if (nouvelles.length) {
    const r = await relirePhotos(db, c, b).catch(() => null);
    if (r) { b = r.b; vues = r.vues; texte = r.texte; cout = r.cout; }
    else if (['en_ligne', 'pause'].indexOf(b.statut) >= 0) await PUB.ecrireEtat(db, { a_publier: true }).catch(() => null);
  }
  return { b, ajoutees: nouvelles.length, ratees: imp.rates.length, vues, texte, cout };
}
async function ajouterPhotos(db, b, chemins) {
  const deja = new Set((b.images || []).map((i) => i.sha));
  const ok = [], rates = [];
  for (const c of (Array.isArray(chemins) ? chemins : []).slice(0, 12)) {
    if (!new RegExp('^b/' + b.id + '/envoi-[a-z0-9]{8,32}\\.(jpg|png|webp)$').test(String(c))) { rates.push(c); continue; }
    try {
      const buf = await IM.lire(c);
      const type = IM.typeDe(buf);
      if (!type) { rates.push(c); continue; }
      const sha = IM.sha1(buf);
      if (deja.has(sha)) continue;
      deja.add(sha);
      ok.push(Object.assign({ sha, chemin: c, type, taille: buf.length, source: 'depot', depot: true, garde: true, role: 'produit', ordre: -1 + ok.length * 0.01 }, IM.dimensions(buf)));
    } catch (e) { rates.push(c); }
  }
  if (!ok.length) {
    if ((b.source || {}).photos_attendues) b = await maj(db, b, { source: Object.assign({}, b.source, { photos_attendues: false }) });
    return { b, ajoutees: 0, rates };
  }
  const images = ok.concat(b.images || []);
  const nb = await maj(db, b, { images, modifie_le: iso(), source: Object.assign({}, b.source || {}, { photos_attendues: false }) });
  return { b: nb, ajoutees: ok.length, rates };
}
const gardees = (b) => (b.images || []).filter((i) => i.garde !== false && i.role !== 'ecarte' && !i.texte);
async function liensPhotos(b, n, sansGenerees) {
  const vues = gardees(b).filter((i) => !sansGenerees || !i.genere).slice(0, n || 4);
  const liens = await IM.liens(vues.map((i) => i.chemin), 3600);
  return vues.map((i) => liens[i.chemin]).filter(Boolean);
}

/* ── l'économie d'une boutique (calculée par le code) ── */
function baseEconomie(b, vendeur) {
  const f = b.produit || {}, fo = f.fournisseur || {}, l = f.livraison || {};
  const horsUe = fo.entrepot ? ['ue', 'france'].indexOf(fo.entrepot) < 0 : ['ue', 'france'].indexOf(l.depuis) < 0;
  const achat = fo.prix != null ? fo.prix : (f.cout_estime_eur || null);
  if (!(achat > 0)) return null;
  return { achat, port: fo.port != null ? fo.port : (horsUe ? 3.5 : 4.9), hors_ue: horsUe, assujetti: (vendeur || {}).tva === 'assujetti' };
}
// La grille de prix d'Ava : des prix lisibles autour du coût rendu (de 1,15 fois à 4,5 fois), au plus douze. Elle
// s'arrêtait à 99,90 € : une pièce qui coûte 65 € rendue n'avait sous les yeux que des prix à perte ou à peine
// rentables (Allumo, déc. 2026). Un coût inconnu ou minuscule garde la grille d'avant.
const GRILLE = [14.9, 19.9, 24.9, 29.9, 34.9, 39.9, 49.9, 59.9, 79.9, 99.9];
const PRIX_GRILLE = [9.9, 12.9, 14.9, 17.9, 19.9].concat(Array.from({ length: 16 }, (_, k) => Math.round((24.9 + 5 * k) * 100) / 100), Array.from({ length: 40 }, (_, k) => 109 + 10 * k), Array.from({ length: 50 }, (_, k) => 549 + 50 * k));
function prixDeGrille(base) {
  const r = E.coutRendu(base || {}).total;
  if (!(r > 0)) return GRILLE;
  const bas = Math.max(r * 1.15, r + 4), haut = Math.max(r * 4.5, r + 60);
  const xs = PRIX_GRILLE.filter((p) => p >= bas && p <= haut);
  if (xs.length < 5) return GRILLE;
  if (xs.length <= 12) return xs;
  const pas = (xs.length - 1) / 11;
  return Array.from(new Set(Array.from({ length: 12 }, (_, k) => xs[Math.round(k * pas)])));
}
function grille(base) {
  return prixDeGrille(base).map((p) => { const u = E.uniteDeVente(Object.assign({}, base, { prix: p })); const sc = E.scenarios(u)[1]; return { prix: p, marge: u.marge, cpa_max: u.cpa_max, roas_seuil: u.roas_seuil, benefice_scenario_moyen: sc.benefice_vente }; });
}
function economieDe(b, vendeur) {
  const base = baseEconomie(b, vendeur);
  if (!base || !((b.offre || {}).prix > 0)) return null;
  return Object.assign(E.bilan(Object.assign({}, base, { prix: b.offre.prix })), { base, le: iso() });
}

/* ── les missions ── */
async function etapeProduit(db, c, b) {
  let src = Object.assign({}, b.source || {});
  let images = (b.images || []).slice();
  // Une fiche du catalogue : Nils la lit chez le fournisseur (ses photos, sa description, ses variantes), sans passer
  // par la page publique. Si le fournisseur ne répond pas, la lecture de la page reste le repli.
  if (src.cj && src.cj.pid && !src.lue_le && CJ.branche(c)) {
    const page = await require('./catalogue').pageCj(db, c, src.cj.pid).catch((e) => { if (e.code === 'disparu') throw new Bloque('Le fournisseur ne propose plus ce produit : choisis-en un autre dans le catalogue.'); return null; });
    if (page) {
      const imp = page.images.length ? await S.importerImages(b.id, page.images, images.map((i) => i.sha)) : { images: [], rates: [] };
      images = images.concat(imp.images.map((x, k) => Object.assign(x, { ordre: 10 + k })));
      src = Object.assign(src, { lue_le: iso(), lue: true, titre: page.titre, type: 'cj', avertissement: null, photos_ratees: imp.rates.length, photos_ratees_urls: imp.rates.map((x) => x.url).filter(Boolean).slice(0, 18),
        page: { lue: true, type: 'cj', titre: page.titre, description: page.description, prix: page.prix, devise: page.devise, marque: null, variantes: page.variantes, texte: court(page.texte, 9000) } });
      b = await maj(db, b, { source: src, images });
    }
  }
  if (src.lien && !src.lue_le) {
    const page = await S.lire(src.lien);
    const imp = page.images.length ? await S.importerImages(b.id, page.images, images.map((i) => i.sha)) : { images: [], rates: [] };
    images = images.concat(imp.images.map((x, k) => Object.assign(x, { ordre: 10 + k })));
    src = Object.assign(src, { lue_le: iso(), lue: page.lue, titre: page.titre, type: page.type, avertissement: page.avertissement, photos_ratees: imp.rates.length, photos_ratees_urls: imp.rates.map((x) => x.url).filter(Boolean).slice(0, 18),
      page: { lue: page.lue, type: page.type, titre: page.titre, description: page.description, prix: page.prix, devise: page.devise, marque: page.marque, variantes: page.variantes, texte: court(page.texte, 9000) } });
    b = await maj(db, b, { source: src, images });
  }
  if (!images.length && !(src.page && src.page.lue) && (src.notes || '').length < 20) throw new Bloque('Nils n\'a rien à lire : la page ne se laisse pas lire et il n\'y a ni photo ni description. Dépose des photos du produit (ou colle un autre lien), puis relance.');
  // Nils regarde jusqu'à huit photos avec la fiche ; celles d'après, il les relit juste après (Moufli : la fiche n'en
  // voyait que quatre, les trois autres passaient pour propres et deux portaient du texte anglais, 21 déc.)
  const mv = await montrer(images.slice().sort((x, y) => (x.ordre || 0) - (y.ordre || 0)).slice(0, VUES_FICHE));
  const vues = mv.montrees;
  const res = await A.fiche(db, c, { lien: src.lien, notes: src.notes, page: src.page, images: mv.liens, nbImages: vues.length });
  const f = res.fiche;
  const parSha = new Map(images.map((i) => [i.sha, Object.assign({}, i)]));
  jugerPhotos(parSha, vues, f.images);
  let cout = res.cout;
  const reste = Array.from(parSha.values()).filter((i) => !K.photoVue(i)).sort((x, y) => (x.ordre || 0) - (y.ordre || 0)).slice(0, VUES_FICHE);
  if (reste.length) {
    const m2 = await montrer(reste);
    const r2 = m2.montrees.length ? await A.photos(db, c, { produit: f.nom_generique, images: m2.liens }).catch(() => null) : null;
    if (r2) { jugerPhotos(parSha, m2.montrees, r2.images); cout += r2.cout; }
  }
  const triees = rangerPhotos(Array.from(parSha.values()));
  const produit = Object.assign({}, f);
  delete produit.images;
  // (une valeur que Nils voit comme un autre objet garde sa marque : la boutique ne la vend pas, sauf si Louis la coche)
  produit.variantes = (f.variantes || []).map((v) => ({ option: v.option, valeurs: v.valeurs.map((x) => Object.assign({ nom: x.nom, couleur: x.couleur, image: x.image_index != null && vues[x.image_index] ? vues[x.image_index].sha : null }, x.autre_modele ? { autre_modele: true } : {})) }));
  if (!produit.variantes.length && src.page && (src.page.variantes || []).length) produit.variantes = src.page.variantes.slice(0, 3).map((v) => ({ option: v.option, valeurs: v.valeurs.slice(0, 12).map((x) => ({ nom: x.nom, couleur: null, image: null })) }));
  b = await maj(db, b, { produit, images: triees, nom: b.nom || f.nom_generique });
  if (f.verdict && f.verdict.vendable === false) throw new Bloque('Nils juge ce produit non vendable : ' + (f.verdict.raison || 'contrefaçon ou produit interdit') + '. Choisis un autre produit.');
  return { b, cout, note: f.nom_generique + (f.cout_estime_eur ? ', coût vu ' + eur(f.cout_estime_eur) : '') };
}
async function etapeFournisseurs(db, c, b) {
  const r = await FO.comparer(db, c, b, await PUB.vendeurDe(db, c));
  b = await maj(db, b, { produit: FO.appliquer(b.produit, r.choisi), dossier: avecDossier(b, 'fournisseurs', r.dossier) });
  const o = r.choisi;
  return { b, cout: r.cout, note: o ? o.fournisseur + ' : ' + eur(o.cout_rendu.total) + ' rendu en France' + (o.verifie ? ' (prix CJ réel)' : '') + ', ' + r.dossier.offres.length + ' offres comparées' : 'Aucune offre fiable trouvée : le coût reste celui de la page' };
}
async function etapeMarche(db, c, b) {
  const r = await ET.marche(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'marche', r.dossier) });
  return { b, cout: r.cout, note: 'Niche : ' + (r.dossier.niche_recommandee || '?') + ', marché ' + r.dossier.verdict.note + '/10' };
}
async function etapeConcurrents(db, c, b) {
  const r = await ET.veille(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'concurrents', r.dossier) });
  return { b, cout: r.cout, note: r.dossier.liste.length + ' concurrents, ' + r.dossier.lues + ' pages lues' };
}
async function etapeAnalyse(db, c, b) {
  const r = await ET.analyse(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'analyse', r.dossier) });
  const pc = r.dossier.prix_conseille;
  return { b, cout: r.cout, note: (r.dossier.angle_differenciant || 'Analyse faite') + (pc.min ? ' (prix conseillé ' + pc.min + ' à ' + pc.max + ' €)' : '') };
}
async function etapeVoix(db, c, b) {
  const r = await ET.voixClient(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'voix_client', r.dossier) });
  return { b, cout: r.cout, note: r.dossier.personas.length + ' personas, ' + r.dossier.douleurs.length + ' douleurs, ' + r.dossier.vocabulaire.length + ' mots clients' };
}
async function etapeOffre(db, c, b) {
  const vendeur = await PUB.vendeurDe(db, c);
  const base = baseEconomie(b, vendeur);
  const res = await A.offre(db, c, b, { grille: base ? grille(base) : null, etudes: X.etudes(b) });
  const r = Object.assign({}, b.reglages || {});
  if (!r.retours_manuel) r.retours_jours = res.offre.retours_jours;
  const offre = res.offre;
  b = Object.assign({}, b, { offre });
  offre.economie = economieDe(b, vendeur);
  b = await maj(db, b, { offre, reglages: r, dossier: avecDossier(b, 'offre', { grille: base ? grille(base) : null, base, le: iso() }) });
  const u = offre.economie && offre.economie.unite;
  // une offre à perte s'arrête ici, avant les textes et les photos : l'offre reste écrite, Louis change le prix ou
  // archive la pièce (le garde-fou de la marge, 25 déc.)
  if (u && u.marge <= 0) throw new Bloque(A.textePerte(offre.economie));
  return { b, cout: res.cout, note: eur(offre.prix) + (u ? ', marge ' + eur(u.marge) + ', ROAS de rentabilité ' + (u.roas_seuil || '?') : '') + (offre.economie && offre.economie.verdict === 'difficile' ? ' ; la pub ne se paie pas à ce prix (trafic gratuit seulement)' : '') + (offre.lots.length > 1 ? ', ' + offre.lots.length + ' lots' : '') };
}
// Oscar : trois grandes idées, le jury, la meilleure aiguisée (elle passe ensuite dans les études de tous)
async function etapeConcept(db, c, b) {
  const r = await require('./equipe/concept').concevoir(db, c, b);
  if (!r.dossier) return { b, cout: r.cout, note: 'Oscar n\'a rendu aucune idée exploitable.' };
  b = await maj(db, b, { dossier: avecDossier(b, 'concept', r.dossier) });
  const k = r.dossier.concept, n = r.dossier.jury.notes[r.dossier.jury.choisi] || {};
  return { b, cout: r.cout, note: '« ' + k.nom + ' » : ' + k.idee + (n.score ? ' (' + n.score + '/100 au jury)' : '') };
}
async function etapePlateforme(db, c, b) {
  const r = await MA.plateforme(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'plateforme', r.dossier) });
  return { b, cout: r.cout, note: (r.dossier.niche.nom || 'Niche') + ' : ' + (r.dossier.promesse || '') };
}
async function etapeNaming(db, c, b) {
  const r = await MA.naming(db, c, b);
  const t = r.dossier.ton || {};
  const marque = Object.assign({}, b.marque || {}, { nom: r.retenu.nom, slogan: r.dossier.slogan, ton: t.description, propositions: r.dossier.candidats.slice(0, 5).map((x) => ({ nom: x.nom, raison: x.raison })) });
  const patch = { marque, nom: marque.nom, dossier: avecDossier(b, 'naming', r.dossier) };
  if (!b.publie_le) patch.slug = await slugLibre(db, marque.nom, b.id);
  b = await maj(db, b, patch);
  const d = (r.retenu.domaines || []).filter((x) => x.libre).map((x) => x.domaine);
  return { b, cout: r.cout, note: marque.nom + (d.length ? ' (' + d.join(', ') + ' libre' + (d.length > 1 ? 's' : '') + ')' : '') + ', « ' + (marque.slogan || '') + ' »' };
}
async function etapeCharte(db, c, b) {
  const r = await MA.charte(db, c, b, await liensPhotos(b, 4));
  b = await maj(db, b, { da: r.da, dossier: avecDossier(b, 'charte', r.dossier) });
  const ty = r.dossier.typos;
  return { b, cout: r.cout, note: 'Direction ' + r.da.nom + ', ' + DA.POLICES[ty.titres].split(' :')[0] + ' et ' + DA.POLICES[ty.texte].split(' :')[0] };
}
// Clémence, le studio de marque, en deux passages : les trois pistes d'identité, puis leurs planches dessinées et jugées
// par Salomé. Une boutique pas encore en vente prend tout de suite la direction de la piste retenue (ses couleurs, ses
// polices) ; son logo attend que Louis choisisse. Une boutique en vente ne change qu'au choix de Louis.
async function etapeLogo(db, c, b) {
  const d = X.obj((b.dossier || {}).logo);
  if (!X.tableau(d.pistes).length || d.etape === 'fait' || Number(d.version) !== 2) {
    const r = await MA.pistesMarque(db, c, b, await liensPhotos(b, 2));
    b = await maj(db, b, { dossier: avecDossier(b, 'logo', r.dossier) });
    return { b, cout: r.cout, encore: true, note: 'Trois pistes : ' + r.dossier.pistes.map((p) => p.nom).join(', ') + '. Planches en cours.' };
  }
  const r = await MA.dessinerPistes(db, c, b);
  const patch = { identite: r.identite, dossier: avecDossier(b, 'logo', r.dossier) };
  if (!b.publie_le && b.statut === 'fabrication') patch.da = MA.daDePiste(r.identite.pistes[r.identite.choisi], b);
  b = await maj(db, b, patch);
  const retenue = r.identite.logos[r.identite.choisi] || {};
  return { b, cout: r.cout, note: r.identite.logos.length + ' planches de marque' + (retenue.note ? ', Salomé retient « ' + retenue.nom + ' » (' + retenue.note + '/10)' : '') + '. Le logo va sur la boutique quand tu choisis une piste.' };
}
// Élise, studio 3D : le vrai produit reconstruit en 3D depuis ses photos, contrôlé contre elles, rendu en studio
// (modele3d.js). Elle attend fal puis l'usine (la mission repasse toutes les quatre minutes) ; sans 3D possible ou
// fidèle, la boutique garde ses vraies photos et la chaîne continue.
async function etapeRendus(db, c, b) {
  const r = await M3.avancer(db, c, b);
  return { b: r.b, cout: r.cout, note: r.note, enCours: !!r.enCours };
}
// Iris et les images, en deux temps. D'abord les plateaux : le vrai produit dans son décor, sans rien payer que le regard
// de Claude, pour toutes les boutiques (l'usine rend en 5 à 15 minutes, la chaîne repasse), puis les vraies photos
// d'ambiance. Ensuite, en option, le studio par IA. Rien de tout ça ne retient jamais la fabrication sur une panne.
async function etapePhotos(db, c, b) {
  const pl = X.obj(b.plateau);
  let cout = 0, note = '';
  if (PL.FINIS.indexOf(pl.etat) < 0 && pl.etat !== 'erreur') {
    try {
      const r = await PL.avancer(db, c, b);
      b = r.b || b; cout = Number(r.cout) || 0; note = r.note || '';
      if (r.enCours) return { b, cout, note, enCours: true };
      const am = await require('./ambiance').completer(db, c, b).catch(() => null);
      if (am) { b = am.b || b; cout += Number(am.cout) || 0; }
    } catch (e) {
      if (e instanceof CL.ErreurStudio) throw e;
      note = 'Plateaux arrêtés : ' + court(e.message || String(e), 160);
      b = await PL.changer(db, b.id, (p) => Object.assign(p, { etat: 'erreur', erreur: court(e.message || String(e), 300), le: iso() })).catch(() => b) || b;
    }
  }
  const s = await etapeStudio(db, c, b);
  return Object.assign(s, { cout: cout + (Number(s.cout) || 0), note: [note, s.note].filter(Boolean).join(' ') });
}
// Le studio photo par IA : en automatique seulement si le compte l'a allumé (sinon il attend le clic de Louis, au prix
// affiché). Optionnel : une panne ou un budget trop bas ne retient jamais la fabrication, la boutique garde ses photos.
async function etapeStudio(db, c, b) {
  const s = b.studio_photo || {};
  try {
    if (PH.ACTIFS.indexOf(s.etat) >= 0) {
      const r = await PH.avancer(db, c, b);
      const fini = !!r.pose || PH.ACTIFS.indexOf(((r.b || b).studio_photo || {}).etat) < 0;
      return { b: r.b || b, cout: r.cout, note: r.note, enCours: !fini };
    }
    if (s.etat === 'fait') return { b, cout: 0, note: 'Studio photo déjà fait.' };
    if (!(c.secrets || {}).fal) return { b, cout: 0, note: 'Les mises en scène par IA sont en option (elles demandent la clé fal).' };
    if (!PH.reglagesDe(c).auto && s.etat !== 'demande') return { b, cout: 0, note: 'Les mises en scène par IA sont en option : onglet Photos, environ ' + PH.devis().toFixed(2).replace('.', ',') + ' $.' };
    const r = await PH.lancer(db, c, b, 'chaine');
    return { b: r.b, cout: r.cout, enCours: true, note: 'Iris a lancé la prise de vue (' + (((r.b || {}).studio_photo || {}).plan || { plans: [] }).plans.length + ' images).' };
  } catch (e) {
    if (e instanceof CL.ErreurStudio && e.code !== 'budget') throw e;
    b = (await relire(db, b.id)) || b;
    await db.update('hq_boutiques', { studio_photo: Object.assign({}, b.studio_photo || {}, { etat: 'erreur', erreur: court(e.message || String(e), 300), le: iso() }) }, { eq: { id: b.id } });
    b = (await relire(db, b.id)) || b;
    return { b, cout: 0, note: 'Studio photo arrêté : ' + court(e.message || String(e), 200) + ' La boutique garde ses vraies photos.' };
  }
}
async function etapeMotsCles(db, c, b) {
  // (une maison : le mot-clé de l'accueil, celui de chaque collection, les sujets du journal)
  if (K.estMaison(b)) {
    const r = await SEO.strategieMaison(db, c, b);
    // (l'adresse d'une collection, une fois choisie, reste celle de la maison : une stratégie refaite ne la change plus)
    const a = X.obj((b.dossier || {}).assortiment), nouvelles = new Map(r.dossier.collections.filter((x) => x.slug).map((x) => [x.cle, x.slug]));
    const dossier = avecDossier(b, 'mots_cles', r.dossier);
    if (X.tableau(a.collections).some((x) => x && !x.slug && nouvelles.has(x.cle))) dossier.assortiment = Object.assign({}, a, { collections: a.collections.map((x) => (x && !x.slug && nouvelles.has(x.cle) ? Object.assign({}, x, { slug: nouvelles.get(x.cle) }) : x)) });
    b = await maj(db, b, { dossier });
    return { b, cout: r.cout, note: '« ' + r.dossier.principal.mot_cle + ' », ' + r.dossier.collections.length + ' collection(s) balisée(s), ' + r.dossier.guides.length + ' articles prévus pour le journal' };
  }
  const r = await SEO.strategie(db, c, b);
  b = await maj(db, b, { dossier: avecDossier(b, 'mots_cles', r.dossier) });
  return { b, cout: r.cout, note: '« ' + r.dossier.principal.mot_cle + ' », ' + r.dossier.secondaires.length + ' secondaires, ' + r.dossier.guides.length + ' guides prévus' };
}
async function etapeTextes(db, c, b) {
  const mc = X.obj((b.dossier || {}).mots_cles);
  const seo = mc.principal ? JSON.stringify({ principal: mc.principal.mot_cle, secondaires: X.tableau(mc.secondaires).map((x) => x.mot_cle), balises: mc.balises, questions: mc.questions }) : null;
  const res = await A.textes(db, c, b, { etudes: X.etudes(b), marque: X.marque(b), seo });
  const contenu = res.contenu;
  if (mc.balises && !contenu.seo.titre) contenu.seo.titre = court(mc.balises.title || '', 70);
  if (mc.balises && !contenu.seo.description) contenu.seo.description = court(mc.balises.description || '', 170);
  b = await maj(db, b, { contenu });
  return { b, cout: res.cout, note: contenu.titre_produit };
}
async function etapeJournal(db, c, b) {
  const r = await SEO.journalMaison(db, c, b);
  b = await maj(db, b, { guides: r.guides });
  return { b, cout: r.cout, note: r.guides.length ? r.guides.length + ' articles au journal : ' + r.guides.map((g) => g.mots + ' mots').join(', ') : 'Pas de sujet d\'article (stratégie SEO à refaire)' };
}
async function etapeGuides(db, c, b) {
  const r = await SEO.guides(db, c, b);
  b = await maj(db, b, { guides: r.guides });
  return { b, cout: r.cout, note: r.guides.length ? r.guides.length + ' guides : ' + r.guides.map((g) => g.mots + ' mots').join(', ') : 'Pas de sujet de guide (stratégie SEO à refaire)' };
}
async function contexteAudit(db, c, b) {
  const pub = await PUB.lireEtat(db);
  const ctx = PUB.contexteLive(b, pub.hote || PUB.nomProjet() + '.vercel.app', await PUB.vendeurDe(db, c), { mode: 'test' });
  return Object.assign(ctx, { ventes: true });
}
async function etapeAudit(db, c, b) {
  const pages = require('./vitrine').rendre(Object.assign({}, b, { reglages: Object.assign({}, b.reglages || {}, { ventes: true }) }), await contexteAudit(db, c, b));
  const a = SEO.auditer(Object.assign({}, b, { reglages: Object.assign({}, b.reglages || {}, { ventes: true }) }), pages);
  b = await maj(db, b, { dossier: avecDossier(b, 'audit', a) });
  const rates = a.checks.filter((x) => !x.ok).length;
  return { b, cout: 0, note: 'Score SEO ' + a.score + '/100' + (rates ? ', ' + rates + ' point(s) à améliorer' : '') };
}
async function etapeControle(db, c, b) {
  // une maison : ses pages communes et son accueil, vérifiés par le code (ses produits ont chacun leur relecture)
  if (K.estMaison(b)) {
    const verifs = A.verifierMaison(b, await PUB.vendeurDe(db, c), await require('./maisons').produits(db, b));
    b = await maj(db, b, { controle: { verifs, le: iso() } });
    const bloquants = verifs.filter((x) => x.niveau === 'bloquant');
    if (bloquants.length) throw new Bloque(bloquants.map((x) => x.texte).join(' '));
    return { b, cout: 0, note: verifs.length ? verifs.length + ' remarque(s), rien de bloquant' : 'Accueil et pages communes en ordre' };
  }
  const res = await A.relecture(db, c, b);
  const ap = A.appliquer(b.contenu, res.relecture.corrections);
  const vendeur = await PUB.vendeurDe(db, c);
  const nb = Object.assign({}, b, { contenu: ap.contenu });
  const verifs = A.verifier(nb, vendeur);
  const controle = { note: res.relecture.note, alertes: res.relecture.alertes, corrections: ap.faites.map((x) => ({ champ: x.champ, raison: x.raison })), non_appliquees: ap.ratees.length, verifs, bloquant: res.relecture.bloquant, raison_blocage: res.relecture.raison_blocage, le: iso() };
  b = await maj(db, b, { contenu: ap.contenu, controle });
  if (res.relecture.bloquant) throw new Bloque('Rose bloque la mise en vente : ' + (res.relecture.raison_blocage || 'voir la relecture') + '.');
  return { b, cout: res.cout, note: 'Note ' + res.relecture.note + '/10, ' + ap.faites.length + ' correction(s)' };
}
async function etapeMiseEnLigne(db, c, b) {
  if (K.estMaison(b) || K.dansMaison(b)) return require('./maisons').miseEnLigne(db, c, b, { maj, Bloque });
  const vendeur = await PUB.vendeurDe(db, c);
  const bloquants = A.verifier(b, vendeur).filter((x) => x.niveau === 'bloquant');
  if (bloquants.length) throw new Bloque(bloquants.map((x) => x.texte).join(' '));
  if (!require('../sites/vercel').branche()) throw new Bloque('L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN dans Vercel).');
  const avant = b.statut;
  b = await maj(db, b, { statut: 'en_ligne', modifie_le: iso() });
  try {
    const r = await PUB.demander(db, 'boutique ' + b.slug);
    return { b, cout: 0, enCours: true, note: r.resume };
  } catch (e) { await maj(db, b, { statut: avant }); throw e; }
}
async function bilanDe(db, c, b) {
  const e = E.actuelle(b.offre || {}) || economieDe(b, await PUB.vendeurDe(db, c));
  if (!e) throw new Bloque('Le coût du produit est inconnu : refais l\'étape Fournisseurs ou indique le coût dans les notes.');
  return e;
}
// Une maison : ses pièces (avec leur offre) et leur économie médiane
async function piecesEtUnite(db, m) {
  const ps = (await require('./maisons').produits(db, m)).filter((p) => p.statut !== 'archivee');
  const u = CR.uniteMaison(ps);
  if (!u) throw new Bloque('Les pièces de la maison n\'ont pas encore leur offre (le prix et la marge de chacune) : les campagnes se calculent dessus.');
  return { ps, u };
}
async function etapePubGoogle(db, c, b) {
  if (K.estMaison(b)) {
    const { ps, u } = await piecesEtUnite(db, b);
    const r = await CR.googleAdsMaison(db, c, b, ps, u);
    b = await maj(db, b, { dossier: avecDossier(b, 'pub_google', r.dossier) });
    const hors = (r.dossier.exclues || []).length;
    return { b, cout: r.cout, note: 'Marque, ' + r.dossier.groupes.length + ' collection(s) et Shopping : ' + r.dossier.budget_jour + ' € par jour en tout, coût par vente visé ' + eur(r.dossier.cpa_cible) + ' (campagnes en pause)' + (r.dossier.sans_pub ? ' ; aucune pièce ne paie la pub à son prix, campagnes déconseillées' : hors ? ' ; ' + hors + ' pièce(s) hors campagne (la pub ne les paie pas)' : '') };
  }
  const r = await CR.googleAds(db, c, b, await bilanDe(db, c, b));
  b = await maj(db, b, { dossier: avecDossier(b, 'pub_google', r.dossier) });
  return { b, cout: r.cout, note: r.dossier.groupes.length + ' groupes d\'annonces, ' + r.dossier.budget_jour + ' € par jour, coût par vente visé ' + eur(r.dossier.cpa_cible) + ' (campagne en pause)' };
}
async function etapePubSocial(db, c, b) {
  if (K.estMaison(b)) {
    const { ps, u } = await piecesEtUnite(db, b);
    const r = await CR.socialMaison(db, c, b, ps, u);
    b = await maj(db, b, { dossier: avecDossier(b, 'pub_social', r.dossier) });
    return { b, cout: r.cout, note: r.dossier.angles.length + ' angles pour la maison, test à ' + r.dossier.regles.budget_test_jour + ' € par jour, règles de mise en avant prêtes' };
  }
  const r = await CR.social(db, c, b, await bilanDe(db, c, b));
  b = await maj(db, b, { dossier: avecDossier(b, 'pub_social', r.dossier) });
  return { b, cout: r.cout, note: r.dossier.angles.length + ' angles prêts à tourner, test à ' + r.dossier.regles.budget_test_jour + ' € par jour' };
}
async function etapeVideos(db, c, b) {
  // (la maison : trois vidéos qui montrent plusieurs de ses pièces ; elle attend que les pièces aient fini leurs photos et leur 3D)
  const r = K.estMaison(b) ? await VI.planMaison(db, c, b) : await VI.plan(db, c, b);
  if (r.attendre) return { b, encore: true, attendre: r.attendre, cout: 0, note: r.note };
  const avant = b.videos || {};
  // les vidéos déjà montées restent visibles jusqu'à ce que les nouvelles les remplacent
  const anciennes = VI.montees(avant);
  const auto = !!(c.reglages || {}).comptoir_videos_auto && !!(c.secrets || {}).fal;
  b = await maj(db, b, { videos: { plan: r.plan, auto, anciennes } });
  const dv = VI.devis(r.plan);
  const n3 = r.plan.banque.filter((p) => p.source === 'plan3d').length;
  if (r.plan.maison) return { b, cout: r.cout, note: r.plan.pubs.length + ' vidéos de la maison (' + r.plan.pubs.map((p) => p.sujet_nom || p.sujet).join(', ') + ') sur ' + r.plan.banque.length + ' plans de ' + new Set(r.plan.banque.map((p) => p.piece)).size + ' pièces, voix et musique environ ' + dv.total.toFixed(2).replace('.', ',') + ' $' + (auto ? ', lancées seules (ton réglage)' : ' sur ton clic') };
  return { b, cout: r.cout, note: r.plan.pubs.length + ' pubs écrites sur ' + r.plan.banque.length + ' plans du vrai produit (' + n3 + ' en 3D, ' + (r.plan.banque.length - n3) + ' photos), voix et musique environ ' + dv.total.toFixed(2).replace('.', ',') + ' $' + (auto ? ' (préparation lancée)' : ' (attend ton feu vert, onglet Vidéos)') };
}
async function etapeRapport(db, c, b) {
  const jour = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const st = await db.select('hq_comptoir_stats', { eq: { boutique_id: b.id }, gte: { jour }, limit: 40 }).catch(() => []);
  const tot = {};
  st.forEach((x) => Object.entries(x.compteurs || {}).forEach(([k, v]) => { tot[k] = (tot[k] || 0) + (Number(v) || 0); }));
  const cmds = await db.select('hq_commandes', { eq: { boutique_id: b.id }, select: 'statut,montant,test', limit: 500 }).catch(() => []);
  const reelles = cmds.filter((x) => !x.test && ['remboursee', 'annulee'].indexOf(x.statut) < 0);
  const r = await CR.rapport(db, c, b, { stats: Object.keys(tot).length ? tot : null, commandes: { nombre: reelles.length, ca: Math.round(reelles.reduce((s, x) => s + Number(x.montant || 0), 0) * 100) / 100 } });
  b = await maj(db, b, { dossier: avecDossier(b, 'rapport', r.dossier) });
  return { b, cout: r.cout, note: r.dossier.decisions.length + ' décision(s), plan à 30 jours prêt' };
}
const FONCTIONS = {
  produit: etapeProduit, fournisseurs: etapeFournisseurs, marche: etapeMarche, concurrents: etapeConcurrents, analyse: etapeAnalyse, voix_client: etapeVoix, offre: etapeOffre, concept: etapeConcept,
  plateforme: etapePlateforme, naming: etapeNaming, charte: etapeCharte, logo: etapeLogo, rendus: etapeRendus, photos: etapePhotos, mots_cles: etapeMotsCles, textes: etapeTextes, guides: etapeGuides,
  journal: etapeJournal, audit: etapeAudit, controle: etapeControle, mise_en_ligne: etapeMiseEnLigne, pub_google: etapePubGoogle, pub_social: etapePubSocial, videos: etapeVideos, rapport: etapeRapport,
  assortiment: (db, c, b) => require('./equipe/maison').etapeAssortiment(db, c, b), vitrine: (db, c, b) => require('./equipe/maison').etapeAccueil(db, c, b)
};

// Une boutique d'avant l'entreprise (étapes « marque »...) reprend à la première mission qui n'est pas faite
function remettreEnRoute(b) {
  const fab = K.fabricationDe(b);
  if (b.statut !== 'fabrication' || fab.indexOf(b.etape) >= 0) return null;
  const ch = Object.assign({}, b.chaine || {});
  K.missionsDe(b).forEach((id) => { if (!ch[id]) ch[id] = { etat: 'attente' }; });
  return { etape: fab.find((id) => (ch[id] || {}).etat !== 'fait') || 'mise_en_ligne', chaine: ch };
}

// Les logos d'un gabarit plus ancien (leurs fichiers ne s'affichaient pas : l'étiquette de provenance de Recraft,
// recopiée telle quelle, les rendait illisibles) sont redessinés depuis leurs symboles déjà payés, sans rien demander à
// fal ni à Louis. Sous le verrou de la boutique, quatre essais au plus ; une boutique en vente est republiée.
async function reparerLogos(db, c, b) {
  if (!MA.aRecomposer(b)) return b;
  const R = require('../runtime'), jeton = crypto.randomBytes(6).toString('hex'), cle = 'comptoir:b:' + b.id;
  if (!(await R.verrouiller(db, cle, 120, jeton))) return b;
  try {
    b = (await relire(db, b.id)) || b;
    if (!MA.aRecomposer(b)) return b;
    try {
      const r = await MA.recomposer(db, c, b);
      b = await maj(db, b, { identite: r.identite });
      console.log('[comptoir] boutique ' + b.id + ' : logos redessinés au gabarit ' + MA.GABARIT + (r.erreurs.length ? ' (' + r.erreurs.join(' ; ') + ')' : ''));
      if (b.statut === 'en_ligne' || b.statut === 'pause') {
        b = await maj(db, b, { version: (Number(b.version) || 1) + 1, modifie_le: iso() });
        await PUB.demander(db, 'logo').catch(() => null);
      }
    } catch (e) {
      const id = Object.assign({}, b.identite || {});
      id.reparation = { essais: Number((id.reparation || {}).essais || 0) + 1, erreur: court(e.message || String(e), 200), le: iso() };
      b = await maj(db, b, { identite: id });
      console.warn('[comptoir] boutique ' + b.id + ' : logos non redessinés (' + id.reparation.erreur + ')');
    }
    return b;
  } finally {
    await R.deverrouiller(db, cle, jeton);
  }
}

// Fait passer la mission en cours (fabrication ou croissance). Rend la boutique relue.
async function avancer(db, c, b, opts) {
  opts = opts || {};
  if (!b) return { b, avance: false };
  const remis = remettreEnRoute(b);
  if (remis) b = await maj(db, b, remis);
  b = await reparerLogos(db, c, b);
  // la mise en ligne attend Vercel : on regarde où il en est
  if (((b.chaine || {}).mise_en_ligne || {}).etat === 'en_cours') { await PUB.suivre(db).catch(() => null); return { b: await relire(db, b.id), avance: false }; }
  const pret = (bb, mission) => {
    const y = Object.assign({ etat: 'attente' }, (bb.chaine || {})[mission] || {});
    if ((y.etat === 'erreur' || y.etat === 'bloque') && !opts.forcer) return null;
    if (y.attente_jusqu && Date.parse(y.attente_jusqu) > Date.now() && !opts.forcer) return null;
    // une mission qui attend fal ou l'usine (le studio 3D) se repasse au bout de 40 secondes, les autres de 4 minutes
    const attente = mission === 'rendus' && ['modele', 'usine', 'verifier'].indexOf((bb.modele3d || {}).etat) >= 0 ? 40000 : 4 * 60000;
    if (y.etat === 'en_cours' && y.depuis && Date.now() - Date.parse(y.depuis) < attente) return null;
    return y;
  };
  const id = K.prochaine(b);
  if (!id) return { b, avance: false };
  if (!FONCTIONS[id]) { if (b.statut === 'fabrication') b = await maj(db, b, { statut: 'prete' }); return { b, avance: false }; }
  // un produit d'une maison travaille avec la marque de sa maison : il attend qu'elle ait son nom, sa plateforme et sa charte
  // avant d'écrire, de chiffrer ou de photographier (la fiche, le fournisseur et la 3D n'attendent pas)
  const maison = K.dansMaison(b) ? await relire(db, b.maison_id) : null;
  if (maison && K.ATTEND_MARQUE.indexOf(id) >= 0 && !K.marquePrete(maison)) return { b, avance: false, attend: 'marque' };
  const croissance = K.croissanceDe(b).indexOf(id) >= 0;
  const ch = Object.assign({}, b.chaine || {});
  let x = pret(b, id);
  if (!x) return { b, avance: false };
  const jeton = crypto.randomBytes(6).toString('hex');
  const R = require('../runtime');
  if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return { b, avance: false };
  const debut = Date.now();
  // ce que Claude coûte pendant la mission, même si elle échoue (une réponse coupée ou vide est payée quand même)
  const depense = { total: 0 };
  try {
    // relue sous le verrou : une autre page ou le cron a pu avancer entre-temps
    b = (await relire(db, b.id)) || b;
    if (K.prochaine(b) !== id || !(x = pret(b, id))) return { b, avance: false };
    // (une maison : ses pièces archivées sortent de sa sélection avant que l'équipe écrive)
    if (K.estMaison(b)) b = await require('./maisons').retirerArchivees(db, b).catch(() => b);
    // une mission reprise seule (rendue vide, redemandée) : elle se refait sans déplacer la chaîne ni rien rembobiner
    const reprise = !!x.reprise;
    const ch0 = Object.assign({}, b.chaine || {});
    ch0[id] = Object.assign({}, x, { etat: 'en_cours', depuis: iso(), erreur: null, attente_jusqu: null });
    b = await maj(db, b, { chaine: ch0 });
    const r = await CL.avecDepense(depense, () => FONCTIONS[id](db, c, maison ? K.avecMaison(b, maison) : b));
    // (un produit d'une maison est relu tel qu'il est enregistré : la marque de la maison n'y est jamais recopiée)
    b = maison ? ((await relire(db, b.id)) || r.b) : r.b;
    // une mission qui finit sans son essentiel n'a rien rendu : elle n'est pas « faite », elle échoue comme une autre
    if (!r.enCours && !r.encore && !K.rendue(b, id)) { const e = new Error(K.PAR_ETAPE[id].nom + ' : le travail est revenu vide, il n\'est pas gardé.'); e.vide = true; e.cout = Number(r.cout) || 0; throw e; }
    const frais = r.enCours ? await relire(db, b.id) : null;
    const ch2 = Object.assign({}, (frais && frais.chaine) || b.chaine || ch0);
    const cout = Math.round(((Number(x.cout) || 0) + (Number(r.cout) || 0)) * 10000) / 10000;
    // (une mise en ligne déjà vue prête par le suivi pendant ce temps reste « fait »)
    if (!(r.enCours && ch2[id] && ch2[id].etat === 'fait')) {
      ch2[id] = { etat: r.encore ? 'attente' : r.enCours ? 'en_cours' : 'fait', le: iso(), depuis: iso(), cout, duree: Math.round((Number(x.duree) || 0) + (Date.now() - debut) / 1000), note: r.note || null, essais: 0, passages: (Number(x.passages) || 0) + 1 };
      // (une mission qui attend quelqu'un, Louis qui valide un assortiment par exemple, ne se repasse pas à chaque minute)
      if (r.encore && Number(r.attendre) > 0) ch2[id].attente_jusqu = new Date(Date.now() + Number(r.attendre)).toISOString();
      if (reprise && (r.encore || r.enCours)) ch2[id].reprise = true;
    }
    const patch = { chaine: ch2, cout_usd: Math.round(((Number(b.cout_usd) || 0) + (Number(r.cout) || 0)) * 10000) / 10000 };
    if (!croissance && !reprise && !r.enCours && !r.encore) {
      const fab = K.fabricationDe(b), suivante = fab[fab.indexOf(id) + 1];
      if (suivante) patch.etape = suivante; else patch.statut = 'en_ligne';
    }
    // une mission reprise qui change ce que la boutique montre (ses guides, ses textes) : la boutique en ligne est republiée
    const republier = reprise && !r.enCours && !r.encore && PUBLIEES.indexOf(id) >= 0 && (b.statut === 'en_ligne' || b.statut === 'pause');
    if (republier) { patch.version = (Number(b.version) || 1) + 1; patch.modifie_le = iso(); }
    b = await maj(db, b, patch);
    if (republier) await PUB.demander(db, 'reprise ' + id).catch(() => null);
    return { b, avance: true, encore: !!r.encore, mission: id };
  } catch (e) {
    const frais = (await relire(db, b.id)) || b;
    const ch2 = Object.assign({}, frais.chaine || ch);
    const essais = (x.essais || 0) + 1;
    let etat = 'erreur', attente = null, message = court(e.message || String(e), 400);
    const code = e && e.code;
    if (e.bloque) etat = 'bloque';
    else if (e instanceof CL.ErreurStudio) {
      if (code === 'temps') { etat = 'attente'; message = null; }
      else if (code === 'surcharge' && essais < 4) { etat = 'attente'; attente = new Date(Date.now() + 2 * 60000).toISOString(); }
      else if (code === 'budget') { etat = 'attente'; attente = new Date(Date.now() + 3 * 3600000).toISOString(); message = 'Budget IA du jour atteint : l\'équipe reprend plus tard (ou monte le budget dans les Réglages du Comptoir).'; }
      else if (code === 'claude' && essais < 3) { etat = 'attente'; attente = new Date(Date.now() + 60000).toISOString(); }
    } else if (code === 'fal_surcharge' && essais < 4) { etat = 'attente'; attente = new Date(Date.now() + 3 * 60000).toISOString(); }
    else if (/^fal_/.test(code || '')) etat = 'erreur';
    else if (essais < 3 && !/stockage|HQ_/.test(message)) { etat = 'attente'; attente = new Date(Date.now() + 60000).toISOString(); }
    // ce que la mission a coûté avant d'échouer : compté sur elle et sur la boutique (le budget du jour, lui, l'a déjà)
    const paye = Math.round((e && e.vide ? Number(e.cout) || 0 : Number(depense.total) || 0) * 10000) / 10000;
    ch2[id] = Object.assign({}, x, { etat, essais: code === 'temps' ? (x.essais || 0) : essais, erreur: message, attente_jusqu: attente, le: iso(), depuis: null }, paye ? { cout: Math.round(((Number(x.cout) || 0) + paye) * 10000) / 10000 } : {});
    if (etat !== 'attente' || message) console.warn('[comptoir] boutique ' + b.id + ', mission ' + id + ' : ' + court(e.message || String(e), 300));
    const patch = { chaine: ch2 };
    if (paye) patch.cout_usd = Math.round(((Number(frais.cout_usd) || 0) + paye) * 10000) / 10000;
    // le livrable vide ne reste pas dans le dossier
    if (e && e.vide && DOSSIER[id] && (frais.dossier || {})[DOSSIER[id]]) { patch.dossier = Object.assign({}, frais.dossier); delete patch.dossier[DOSSIER[id]]; }
    b = await maj(db, b, patch);
    return { b, avance: false, erreur: message, etat, mission: id };
  } finally {
    await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton);
  }
}

// Ce que chaque mission range dans le dossier (effacé quand on la refait)
const DOSSIER = { fournisseurs: 'fournisseurs', marche: 'marche', concurrents: 'concurrents', analyse: 'analyse', voix_client: 'voix_client', offre: 'offre', concept: 'concept', plateforme: 'plateforme', naming: 'naming', charte: 'charte', logo: 'logo', rendus: 'rendus', mots_cles: 'mots_cles', audit: 'audit', pub_google: 'pub_google', pub_social: 'pub_social', rapport: 'rapport' };
// Refaire une mission (et toutes celles d'après) : la chaîne reprend de là. Une mission de croissance se refait seule,
// la boutique reste en ligne ; une mission de fabrication d'une boutique en ligne la remet en fabrication (elle reste
// visible telle qu'elle était, la nouvelle version la remplace à la fin)
async function refaire(db, b, etape) {
  const MISSIONS = K.missionsDe(b);
  const i = MISSIONS.indexOf(etape);
  if (i < 0) return b;
  const ch = Object.assign({}, b.chaine || {});
  const dossier = Object.assign({}, b.dossier || {});
  const v = b.videos || {};
  if (MISSIONS.slice(i).indexOf('videos') >= 0 && ['tournage', 'montage'].indexOf((v.tournage || {}).etat) >= 0) throw new Error('Le tournage des vidéos est en cours : attends qu\'il finisse pour refaire cette mission.');
  const m3 = b.modele3d || {};
  if (MISSIONS.slice(i).indexOf('rendus') >= 0 && ['modele', 'usine'].indexOf(m3.etat) >= 0) throw new Error('Le studio 3D travaille sur ce produit : attends qu\'il finisse pour refaire cette mission.');
  MISSIONS.slice(i).forEach((id) => { ch[id] = { etat: 'attente' }; if (DOSSIER[id]) delete dossier[DOSSIER[id]]; });
  const patch = { chaine: ch, dossier };
  // le plan des vidéos repart de zéro ; celles déjà montées restent visibles jusqu'aux nouvelles
  if (MISSIONS.slice(i).indexOf('videos') >= 0 && (v.plan || v.tournage)) patch.videos = { anciennes: VI.montees(v) };
  // le studio 3D repart : ses rendus quittent la galerie ; un modèle qui n'a pas été écarté reste réutilisable si les
  // photos n'ont pas changé (les rendus suivent alors la nouvelle charte sans repayer fal)
  if (MISSIONS.slice(i).indexOf('rendus') >= 0 && m3.etat) {
    patch.modele3d = { etat: 'a_refaire', ancien: m3.etat !== 'rejete' && m3.fal && m3.fal.glb ? { fal: m3.fal, vues: X.tableau(m3.vues).map((x) => x.sha), le: m3.lance_le || m3.le } : null, le: new Date().toISOString() };
    patch.images = (b.images || []).filter((x) => !x.rendu3d);
    const vieux = M3.chemins(b).filter((ch) => ch.indexOf('/3d/') > 0);
    if (vieux.length) IM.supprimer(vieux).catch(() => null);
  }
  if (K.fabricationDe(b).indexOf(etape) >= 0) { patch.etape = etape; patch.statut = 'fabrication'; }
  if (etape === 'produit') patch.source = Object.assign({}, b.source || {}, { lue_le: null });
  return maj(db, b, patch);
}
// Les missions dont le résultat se voit sur la boutique : reprises seules, elles republient la boutique en ligne
const PUBLIEES = ['textes', 'guides'];
// Reprendre les missions « faites » dont le livrable est vide, et elles seules : rien d'autre n'est rembobiné, la boutique
// reste comme elle est (en ligne si elle l'était). Des guides qui n'ont pas pu s'écrire faute de stratégie SEO sont vides
// eux aussi : ils se reprennent après elle. Ce que ces missions ont déjà coûté reste compté.
function aReprendre(b) { return K.vides(b); }
async function reprendre(db, b) {
  const ids = aReprendre(b);
  if (!ids.length) return b;
  if (b.statut !== 'fabrication' && b.statut !== 'en_ligne') throw new Error('Remets la boutique en ligne pour reprendre ces missions.');
  const ch = Object.assign({}, b.chaine || {}), dossier = Object.assign({}, b.dossier || {});
  ids.forEach((id) => {
    const x = ch[id] || {};
    ch[id] = { etat: 'attente', reprise: true, cout: Number(x.cout) || 0, duree: Number(x.duree) || 0, passages: Number(x.passages) || 0 };
    if (DOSSIER[id]) delete dossier[DOSSIER[id]];
  });
  return maj(db, b, { chaine: ch, dossier });
}
// Refaire une seule mission sans rien rembobiner (la marque : trois nouvelles pistes et leurs planches). La boutique reste
// telle qu'elle est, en ligne si elle l'était, jusqu'à ce que Louis choisisse une des nouvelles pistes.
const SEULES = ['logo', 'concept'];
async function refaireSeule(db, b, id) {
  if (SEULES.indexOf(id) < 0) throw new Error('Cette mission ne se refait pas seule.');
  if (b.statut !== 'fabrication' && b.statut !== 'en_ligne') throw new Error('Remets la boutique en ligne pour refaire cette mission.');
  const ch = Object.assign({}, b.chaine || {}), x = ch[id] || {};
  if (x.etat === 'en_cours' || x.reprise) throw new Error('L\'équipe y travaille déjà.');
  // (une mission arrivée après la mise en ligne de la boutique, le concept d'Oscar par exemple : la chaîne n'y reviendra
  // pas d'elle-même, elle se fait seule sur le clic de Louis)
  const nouvelle = x.etat !== 'fait' && b.statut === 'en_ligne' && (ch.mise_en_ligne || {}).etat === 'fait' && K.fabricationDe(b).indexOf(id) >= 0;
  if (x.etat !== 'fait' && !nouvelle) throw new Error('Cette mission n\'est pas encore faite : la chaîne y viendra d\'elle-même.');
  ch[id] = { etat: 'attente', reprise: true, cout: Number(x.cout) || 0, duree: Number(x.duree) || 0, passages: Number(x.passages) || 0 };
  const dossier = Object.assign({}, b.dossier || {});
  if (DOSSIER[id]) delete dossier[DOSSIER[id]];
  return maj(db, b, { chaine: ch, dossier });
}
// Ce que coûte, à peu près, une mission chez Claude (sur la clé du compte) : ce qu'elle lit (son dossier, les pages que
// ses recherches ramènent), ce qu'elle écrit (sa réponse et la réflexion du modèle), ses recherches. Les tailles viennent
// des missions réellement passées ; c'est une estimation, dite comme telle, arrondie aux cinq centimes au-dessus.
const TAILLES = {
  marche: { lus: 150000, ecrits: 9000, recherches: 4 }, voix_client: { lus: 150000, ecrits: 9000, recherches: 4 }, mots_cles: { lus: 55000, ecrits: 9000, recherches: 3 },
  guides: { usage: 'ecrire', lus: 9000, ecrits: 15000 }, journal: { usage: 'ecrire', lus: 12000, ecrits: 18000 }, textes: { usage: 'ecrire', lus: 12000, ecrits: 10000 }, pub_google: { lus: 8000, ecrits: 10000 }, pub_social: { usage: 'ecrire', lus: 12000, ecrits: 12000 },
  // la marque : les trois pistes (avec deux photos du produit), puis le jugement des trois planches en image
  logo: { lus: 24000, ecrits: 16000 },
  // le concept : les trois territoires d'Oscar, puis le jury qui les relit et aiguise le meilleur
  concept: { lus: 30000, ecrits: 12000 }
};
// La relecture de n photos par Nils : chaque photo pèse environ 1 600 jetons à la lecture (une photo de 800 × 800 en
// vaut 850, une grande jusqu'à 1 600), plus la consigne et un court jugement par photo
function devisPhotos(c, n) {
  const m = CL.modele(c, 'idees'), k = Math.min(VUES_FICHE, Math.max(1, Number(n) || 1));
  return Math.ceil(((1200 + k * 1600) * m.in + (300 + k * 120) * m.out) / 1e6 * 100 - 1e-9) / 100;
}
function devisReprise(c, ids) {
  const { WEB_SEARCH_USD } = require('../config');
  const total = X.tableau(ids).reduce((s, id) => {
    const t = TAILLES[id] || { lus: 12000, ecrits: 9000 }, m = CL.modele(c, t.usage || 'idees');
    return s + (t.lus * m.in + t.ecrits * m.out) / 1e6 + (t.recherches || 0) * WEB_SEARCH_USD;
  }, 0);
  return Math.ceil(total * 20 - 1e-9) / 20;
}
// Relancer la mission arrêtée (erreur ou blocage) sans rien effacer
async function relancer(db, b) {
  const id = K.prochaine(b) || b.etape;
  const ch = Object.assign({}, b.chaine || {});
  ch[id] = Object.assign({}, ch[id] || {}, { etat: 'attente', erreur: null, attente_jusqu: null, essais: 0 });
  return maj(db, b, { chaine: ch, statut: b.statut === 'prete' ? 'fabrication' : b.statut });
}

// Le passage régulier : suivre la publication, renvoyer les accusés de rétractation en souffrance, faire avancer les
// boutiques (plusieurs missions de suite tant qu'il reste du temps), chercher les produits du radar, relever les paiements
async function tick(db, opts) {
  opts = opts || {};
  const fin = Date.now() + (opts.secondes || 230) * 1000;
  const out = { avancees: 0, commandes: 0, radar: 0, accuses: 0, publication: null };
  // le battement : chaque service du passage est noté (réussi ou non, sa durée) ; un service qui échoue plusieurs
  // passages de suite est dit à l'exploitant, et l'heure du passage sert à voir que la chaîne tourne
  const BT = require('./battement'), J = BT.ouvrir();
  try {
    out.publication = await J.etape('publication', () => PUB.suivre(db), (e) => ({ erreur: e.message }));
    // les domaines des maisons : la commande, le branchement, la vérification
    out.domaines = await J.etape('domaines', () => require('./domaines').tick(db, fin), null);
    // les confirmations de commande qui ne sont pas parties (la confirmation du contrat doit arriver au client), puis les
    // accusés de rétractation (la loi les veut « dans les meilleurs délais ») : en premier
    out.confirmations = await J.etape('confirmations', async () => { const CMDx = require('./commandes'), a = await CMDx.relancerConfirmations(db, fin), e = await CMDx.relancerExpeditions(db, fin); return Object.assign(a, { expeditions: e.parties, expeditions_echecs: e.echecs }); }, null);
    out.accuses = await J.etape('accuses', () => require('./commandes').relancerAccuses(db), 0);
    // le relevé Stripe, avant Sami : les frais réels de chaque paiement, son niveau de risque (une commande à risque ne
    // part pas toute seule chez le fournisseur), les litiges bancaires et leurs échéances
    out.releve = await J.etape('releve', () => require('./releve').tick(db, fin), null);
    // Sami, avant la fabrication (un client qui a payé passe avant une boutique en construction) : le devis de chaque
    // commande payée, le mode automatique s'il est allumé, le suivi des colis, le rappel du jour. Une minute et demie au plus.
    out.appro = await J.etape('appro', () => require('./equipe/appro').tick(db, fin, { tranche: 90000 }), null);
    // Sami, après la vente : les réclamations ouvertes chez CJ (le support a-t-il répondu, tranché ?) et les échantillons en route
    out.relations = await J.etape('relations', () => require('./equipe/relations').tick(db, fin), null);
    // les demandes d'avis, cinq jours après la livraison (si le compte les a allumées), en journée
    out.avis = await J.etape('avis', () => require('./avis').tick(db, fin), null);
    // les remboursements en attente chez Stripe, ou lancés sans réponse : relus (jamais rejoués), un échec est dit à Louis
    out.remboursements = await J.etape('remboursements', () => require('./remboursement').tick(db, fin), null);
    // Margaux : le point du matin (un email par jour et par compte, entre 7 h et 11 h à son heure)
    out.point = await J.etape('point', () => require('./pilotage').tick(db, fin), null);
    // les factures et les avoirs qui restent à émettre (une commande d'avant les factures, un remboursement fait depuis Stripe)
    out.factures = await J.etape('factures', () => require('./factures').tick(db, fin), null);
    // Rose, le client mystère : chaque boutique en vente est visitée une fois par jour, et après chaque mise en ligne
    out.visites = await J.etape('visites', () => require('./visite').tick(db, fin), null);
    const comptes = new Map();
    // la fabrication des boutiques (une boutique qui bloque garde son erreur sur sa propre étape : ce n'est pas une panne de la chaîne)
    await J.etape('fabrication', async () => {
      const bs = await db.select('hq_boutiques', { in: { statut: ['fabrication', 'en_ligne'] }, order: 'updated_at.asc', limit: 40 });
      for (const b0 of bs) {
        if (Date.now() > fin - 100000) break;
        let b = b0;
        if (!K.prochaine(b) && !remettreEnRoute(b) && !MA.aRecomposer(b)) continue;
        // ses photos sont en route depuis la page : on lui laisse trois minutes
        if ((b.source || {}).photos_attendues && Date.now() - Date.parse(b.created_at) < 180000) continue;
        if (!comptes.has(b.createur_id)) comptes.set(b.createur_id, await db.one('hq_createurs', { eq: { id: b.createur_id } }));
        const c = comptes.get(b.createur_id);
        if (!c || c.statut !== 'active') continue;
        for (let k = 0; k < 8; k++) {
          if (Date.now() > fin - 100000) break;
          const r = await CL.avecEcheance(fin - 5000, () => avancer(db, c, b)).catch((e) => ({ erreur: e.message }));
          if (!r || !r.avance) break;
          out.avancees++;
          b = r.b;
          if (!K.prochaine(b)) break;
        }
      }
    });
    out.radar = await J.etape('radar', () => require('./radar').tick(db, fin), 0);
    // les produits que CJ cherche pour Louis : des nouvelles toutes les vingt minutes
    out.recherches_cj = await J.etape('recherches_cj', () => require('./recherches-cj').tick(db, fin), 0);
    // les tournages de Kenza (fal) et leurs montages (l'usine) ; le studio 3D d'une boutique dont on refait le modèle
    out.videos = await J.etape('videos', () => VI.tick(db, fin), 0);
    out.modele3d = await J.etape('modele3d', () => M3.tick(db, fin), 0);
    // les plateaux (le vrai produit dans son décor) des boutiques en ligne qui ne les ont pas, et les photos du journal
    out.plateaux = await J.etape('plateaux', () => CL.avecEcheance(fin - 5000, () => PL.tick(db, fin)), 0);
    out.ambiances = await J.etape('ambiances', () => CL.avecEcheance(fin - 5000, () => require('./ambiance').tick(db, fin)), 0);
    out.photos = await J.etape('photos', () => PH.tick(db, fin), 0);
    // les films en contexte : ceux en route avancent, ceux des comptes qui l'ont allumé partent
    out.films = await J.etape('films', () => require('./equipe/films').tick(db, fin), 0);
    // les vraies vidéos déposées : le regard de Kenza sur celles que l'usine a dérushées, les usines qui ne reviennent pas
    out.rushes = await J.etape('rushes', () => require('./equipe/rushes').tick(db, fin), 0);
    // Yann : les publications arrivées à leur heure partent, celles parties sont suivies, leurs chiffres sont relevés
    out.reseaux = await J.etape('reseaux', async () => { const etatPub = await PUB.lireEtat(db).catch(() => ({})); return require('./equipe/reseaux').tick(db, fin, (b) => PUB.url(etatPub, b)); }, 0);
    // Alma : les réponses des clients à nos emails rentrent dans leur fil, les messages qui attendent sont triés et leur réponse préparée
    out.sav = await J.etape('sav', () => require('./equipe/sav').tick(db, fin), null);
    // les paiements que la page merci n'a pas vus, toutes les 15 minutes par compte
    await J.etape('paiements', async () => {
      const live = await db.select('hq_boutiques', { in: { statut: ['en_ligne'] }, select: 'createur_id', limit: 500 });
      const ids = Array.from(new Set(live.map((x) => x.createur_id)));
      let rates = 0, tentes = 0, dernier = null;
      for (const cid of ids) {
        if (Date.now() > fin - 20000) break;
        const k = 'comptoir:releve:' + cid;
        const r = await db.one('hq_config', { eq: { key: k } });
        if (r && r.value && Date.now() - Date.parse(r.value.le) < 14 * 60000) continue;
        await db.upsert('hq_config', { key: k, value: { le: iso() }, updated_at: iso() }, { onConflict: 'key' });
        const c = comptes.get(cid) || await db.one('hq_createurs', { eq: { id: cid } });
        if (!c) continue;
        tentes++;
        out.commandes += await require('./commandes').reconcilier(db, c).catch((e) => { rates++; dernier = e; console.warn('[comptoir] relevé Stripe (compte ' + cid + ') : ' + court(e.message, 200)); return 0; });
      }
      // aucun compte à relire à ce passage (un relevé par quart d'heure) : l'état du service ne change pas
      if (!tentes) return BT.RIEN;
      // tous les comptes relus ont échoué : c'est une panne du rattrapage, pas le souci d'un seul compte
      if (rates === tentes) throw dernier;
    });
  } finally {
    out.battement = await BT.fermer(db, J).catch((e) => { console.warn('[comptoir] battement : ' + court(e && e.message, 200)); return null; });
  }
  return out;
}

module.exports = { maj, Bloque, creer, reprendrePhotos, ajouterPhotos, avancer, refaire, refaireSeule, SEULES, relancer, aReprendre, reprendre, devisReprise, devisPhotos, relirePhotos, rangerPhotos, VUES_FICHE, reparerLogos, tick, slugLibre, chaineVide, economieDe, baseEconomie, grille, FONCTIONS, DOSSIER, Bloque };
