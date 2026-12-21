// Les produits absents du catalogue (21 décembre, Louis : « l'appli où l'on se fournit ferme quand même beaucoup les
// produits, il faut réussir à étendre ça »). Un produit vu ailleurs (une page AliExpress, Amazon, TikTok, une idée du
// bureau des tendances) que le catalogue de CJ n'a pas : CJ le cherche chez ses usines et l'ajoute à son catalogue, en
// général sous 24 heures. Gratuit ; CJ en accepte de 5 à 50 par jour selon le niveau du compte : la tour en envoie dix
// par jour au plus. Le passage régulier demande des nouvelles ; un produit trouvé s'ouvre dans le catalogue comme les
// autres (sa vraie fiche, ses vrais prix), d'où Louis crée le site.
//
// L'image est obligatoire chez CJ (une adresse https de 200 caractères au plus) : celle que Louis colle, sinon une photo
// de la page du produit, lue par Nils comme pour une boutique (sourcing.js : AliExpress, Amazon, Shopify, JSON-LD...).
'use strict';
const CJ = require('./cj');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const PAR_JOUR = 10;
const SUIVI_MIN = 20;

const https = (u) => { try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' && !/^\d+\.\d+\.\d+\.\d+$/.test(x.hostname) && x.hostname.indexOf('.') > 0 ? x : null; } catch (e) { return null; } };
// La page du produit : sa première photo (adresse courte) et son titre
async function lirePage(lien) {
  if (!https(lien)) return { image: null, titre: null };
  const p = await require('./sourcing').lire(lien).catch(() => null);
  if (!p || !p.lue) return { image: null, titre: null };
  const image = (p.images || []).map((x) => https(x)).filter(Boolean).map((x) => x.toString()).find((x) => x.length <= 200) || null;
  return { image, titre: p.titre || null };
}

function demandePropre(e) {
  e = e || {};
  const n = Number(e.prix_usd);
  return {
    nom: court(String(e.nom || '').replace(/\s+/g, ' ').trim(), 200), lien: https(e.lien) ? https(e.lien).toString() : '', image: https(e.image) ? https(e.image).toString() : '',
    prix_usd: Number.isFinite(n) && n > 0 && n < 10000 ? Math.round(n * 100) / 100 : null, remarque: court(String(e.remarque || '').replace(/\s+/g, ' ').trim(), 200),
    similaire: e.similaire !== false, origine: e.origine && typeof e.origine === 'object' ? { idee: Number(e.origine.idee) || null, produit: Number.isInteger(Number(e.origine.produit)) ? Number(e.origine.produit) : null, bureau: e.origine.bureau ? court(String(e.origine.bureau), 40) : null } : null
  };
}
// Demander à CJ de chercher un produit
async function creer(db, c, e) {
  if (!CJ.branche(c)) return { erreur: 'Branche d\'abord ton fournisseur (Réglages) : la recherche passe par ton compte CJ.' };
  const d = demandePropre(e);
  if (d.nom.length < 3) return { erreur: 'Donne le nom du produit (en anglais si tu peux : CJ cherche chez des usines chinoises).' };
  if (!d.lien && !d.image) return { erreur: 'Colle le lien de la page du produit (AliExpress, Amazon, TikTok...) ou l\'adresse d\'une de ses images.' };
  const jour = iso().slice(0, 10);
  const recents = await db.select('hq_comptoir_sourcing', { eq: { createur_id: c.id }, order: 'id.desc', limit: 60, select: 'id,nom,lien,statut,created_at' }).catch(() => []);
  if (recents.filter((x) => String(x.created_at || '').slice(0, 10) === jour).length >= PAR_JOUR) return { erreur: 'Déjà ' + PAR_JOUR + ' recherches envoyées à CJ aujourd\'hui : la suite demain (CJ limite les recherches par jour).' };
  const meme = recents.find((x) => x.statut === 'en_cours' && ((d.lien && x.lien === d.lien) || String(x.nom || '').toLowerCase() === d.nom.toLowerCase()));
  if (meme) return { erreur: 'CJ cherche déjà ce produit (demande du ' + String(meme.created_at || '').slice(0, 10) + ').' };
  let image = d.image;
  if (!image && d.lien) image = (await lirePage(d.lien)).image;
  if (!image) return { erreur: 'Je n\'arrive pas à lire l\'image de cette page : colle aussi l\'adresse d\'une image du produit (clic droit sur la photo, « Copier l\'adresse de l\'image »).' };
  if (image.length > 200) return { erreur: 'L\'adresse de l\'image est trop longue pour CJ (200 caractères au plus) : prends-en une autre.' };
  const r = await CJ.sourcer(db, c, { nom: d.nom, image, lien: d.lien, remarque: d.remarque, prix_usd: d.prix_usd, similaire: d.similaire });
  const ligne = (await db.insert('hq_comptoir_sourcing', { createur_id: c.id, cj_id: r.id, statut: 'en_cours', nom: d.nom, image, lien: d.lien || null, remarque: d.remarque || null, prix_usd: d.prix_usd, similaire: d.similaire, origine: d.origine || {}, resultat: { reponse: r.resultat }, verifie_le: iso() }))[0];
  return { sourcing: publique(ligne) };
}

// Des nouvelles de CJ pour les recherches d'un compte
async function suivre(db, c, lignes) {
  if (!lignes.length) return 0;
  const vues = await CJ.sourcings(db, c, lignes.map((x) => x.cj_id));
  const parId = new Map(vues.map((v) => [v.id, v]));
  let n = 0;
  for (const x of lignes) {
    const v = parId.get(String(x.cj_id));
    const patch = { verifie_le: iso(), updated_at: iso() };
    if (v && v.etat === 'trouve' && v.pid) Object.assign(patch, { statut: 'trouve', pid: v.pid, resultat: Object.assign({}, x.resultat || {}, { numero: v.numero, sku: v.sku, statut: v.statut, texte: v.statut_texte, le: iso() }) });
    else if (v && v.etat === 'echec') Object.assign(patch, { statut: 'echec', resultat: Object.assign({}, x.resultat || {}, { numero: v.numero, raison: v.raison || 'CJ n\'a pas trouvé ce produit.', statut: v.statut, le: iso() }) });
    else if (v) patch.resultat = Object.assign({}, x.resultat || {}, { numero: v.numero, statut: v.statut, texte: v.statut_texte });
    if (patch.statut) n++;
    await db.update('hq_comptoir_sourcing', patch, { eq: { id: x.id } });
  }
  return n;
}
// Le passage régulier : les recherches en cours, toutes les vingt minutes au plus, par compte
async function tick(db, fin) {
  const lignes = await db.select('hq_comptoir_sourcing', { eq: { statut: 'en_cours' }, order: 'id.asc', limit: 300 }).catch(() => []);
  const dues = lignes.filter((x) => !x.verifie_le || Date.now() - Date.parse(x.verifie_le) > SUIVI_MIN * 60000);
  const parCompte = new Map();
  dues.forEach((x) => { if (!parCompte.has(x.createur_id)) parCompte.set(x.createur_id, []); parCompte.get(x.createur_id).push(x); });
  let n = 0;
  for (const [id, xs] of parCompte) {
    if (Date.now() > fin - 30000) break;
    const c = await db.one('hq_createurs', { eq: { id } }).catch(() => null);
    if (!c || c.statut !== 'active' || !CJ.branche(c)) continue;
    n += await suivre(db, c, xs.slice(0, 100)).catch(() => 0);
  }
  return n;
}
// Tout de suite (Louis ouvre le catalogue) : celles d'un compte qui n'ont pas eu de nouvelles depuis vingt minutes
async function rafraichir(db, c) {
  if (!CJ.branche(c)) return 0;
  const xs = (await db.select('hq_comptoir_sourcing', { eq: { createur_id: c.id, statut: 'en_cours' }, limit: 100 }).catch(() => []))
    .filter((x) => !x.verifie_le || Date.now() - Date.parse(x.verifie_le) > SUIVI_MIN * 60000);
  return xs.length ? suivre(db, c, xs).catch(() => 0) : 0;
}
function publique(x) {
  const r = x.resultat || {};
  return { id: x.id, nom: x.nom, image: x.image, lien: x.lien || null, prix_usd: x.prix_usd != null ? Number(x.prix_usd) : null, remarque: x.remarque || null, similaire: x.similaire !== false, statut: x.statut, pid: x.pid || null, numero: r.numero || null, raison: r.raison || null, origine: x.origine || {}, le: x.created_at, verifie_le: x.verifie_le || null };
}
async function liste(db, c) {
  return (await db.select('hq_comptoir_sourcing', { eq: { createur_id: c.id }, order: 'id.desc', limit: 30 }).catch(() => [])).map(publique);
}

module.exports = { PAR_JOUR, lirePage, demandePropre, creer, suivre, tick, rafraichir, publique, liste };
