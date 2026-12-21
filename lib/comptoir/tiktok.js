// TikTok Shop : la boutique est-elle prête à y être vendue ? Les règles qui comptent pour une boutique du Comptoir, lues
// sur des sources datées, et vérifiées par le code sur la vraie boutique (le fournisseur, l'expédition, les retours, la
// marge une fois la commission prise). TikTok Shop n'ouvre pas son API à la tour : la fiche se crée dans le Seller
// Center (seller-fr.tiktok.com) avec les textes, les photos et les vidéos de la boutique.
// Relevé le 19 décembre 2026 (à revoir : TikTok change ses taux et ses règles) :
// - ouvert en France depuis le 31 mars 2025 ; inscription gratuite (laposte.fr) ;
// - commission : 9 % depuis le 8 janvier 2026, 7 % pour l'électronique dans l'Union, 4 % pendant 60 jours pour un
//   nouveau vendeur sous conditions (ecommerce-nation.fr, tradelle.io) ;
// - vendeur professionnel avec SIRET (speed-ecom.eu) ; l'adresse de l'entreprise et l'entrepôt d'expédition en France
//   (woo.paris) ;
// - chaque commande expédiée sous 3 jours ouvrés, avec son numéro de suivi (Lengow, TikTok Shop Global EU) : une
//   expédition depuis la Chine (8 à 15 jours de route) ne tient pas ce rythme.
'use strict';
const K = require('./index');
const F = require('./familles');

const RELEVE = '19 décembre 2026';
const COMMISSION = { standard: 0.09, electronique: 0.07, nouveau: 0.04 };
const EXPEDITION_JOURS = 3;
const UE = new Set(['FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'PL', 'CZ', 'PT', 'AT', 'IE', 'SE', 'DK', 'FI', 'HU', 'RO', 'BG', 'GR', 'SK', 'SI', 'HR', 'LT', 'LV', 'EE', 'LU']);
const SOURCES = [
  { titre: 'La Poste Pro : TikTok Shop, comment ça marche', url: 'https://www.laposte.fr/professionnel/mag/tiktok-shop-comment-ca-marche' },
  { titre: 'Ecommerce Nation : les commissions de janvier 2026', url: 'https://www.ecommerce-nation.fr/tiktok-shop-les-commissions-doublent-janvier-2026/' },
  { titre: 'Woo Paris : s\'inscrire sur TikTok Shop en France', url: 'https://www.woo.paris/blog/comment-sinscrire-sur-tiktok-shop-en-france-guide-rapide' },
  { titre: 'Lengow : TikTok Shop Global EU, l\'expédition', url: 'https://help.lengow.com/hc/en-us/articles/27440522978972-TikTok-Shop-Global-EU-Attributes-Shipping' }
];
const r2 = (x) => Math.round(Number(x) * 100) / 100;

// La boutique face aux règles de TikTok Shop : chaque point, son état (ok, attention, bloquant), et la marge
// D'où part le colis : l'entrepôt de la fiche reliée ; sinon l'offre que le comparatif de Sami a retenue, ou ce que la fiche
// du produit a lu (null : personne ne le sait)
function origine(b, ap) {
  if (ap.pid) return { pays: ap.depuis, relie: true };
  const d = (b.dossier || {}).fournisseurs || {}, offres = Array.isArray(d.offres) ? d.offres : [];
  const o = offres[Number.isInteger(d.choisi) ? d.choisi : 0] || offres[0] || {};
  const f = (b.produit || {}).fournisseur || {}, l = (b.produit || {}).livraison || {};
  const ent = String(o.entrepot || f.entrepot || l.depuis || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!ent || /inconnu/.test(ent)) return null;
  if (/chin|^cn$/.test(ent)) return { pays: 'CN', relie: false };
  if (/^fr$|france/.test(ent)) return { pays: 'FR', relie: false };
  if (/^ue$|europe|allemagne|^de$|espagne|^es$|italie|^it$|pologne|^pl$|tcheq|^cz$|pays-bas|^nl$|belgique|^be$/.test(ent)) return { pays: 'UE', relie: false };
  if (/etats-unis|usa|^us$/.test(ent)) return { pays: 'US', relie: false };
  return null;
}
function etat(b, vendeur) {
  if (!b || K.estMaison(b)) return null;
  const AP = require('./equipe/appro');
  const v = vendeur || {}, r = K.reglagesDe(b), ap = AP.reglageDe(b), fam = F.familleDe(b);
  const points = [];
  const point = (id, niveau, texte) => points.push({ id, niveau, texte });
  // le vendeur
  const siret = String(v.siret || '').replace(/\s+/g, '');
  if (/^\d{14}$/.test(siret)) point('siret', 'ok', 'Vendeur professionnel avec un SIRET.');
  else point('siret', 'bloquant', 'TikTok Shop ne prend que des vendeurs professionnels : il faut un SIRET dans tes mentions légales (Réglages).');
  const pays = String(v.pays || '').trim().toLowerCase();
  if (!pays || /^(france|fr)$/.test(pays)) point('adresse', 'ok', 'Entreprise en France.');
  else point('adresse', 'attention', 'L\'adresse de l\'entreprise doit être en France pour la boutique TikTok Shop France (ou passer par la vente dans toute l\'Europe depuis un autre pays de l\'Union).');
  // le stock et l'expédition (un produit pas encore relié à sa fiche : l'entrepôt de l'offre retenue par Sami ; Moufli,
  // expédié de Chine, passait « prête » faute de lien, 21 déc.)
  const o = origine(b, ap), depuis = o ? o.pays : null, dit = o && !o.relie ? ' (l\'offre retenue par Sami)' : '';
  if (!depuis) point('stock', 'attention', 'Le lieu d\'expédition n\'est pas connu : relie le produit à sa fiche chez le fournisseur (onglet Fournisseur).');
  else if (depuis === 'FR') point('stock', 'ok', 'Expédié depuis un entrepôt en France' + dit + '.');
  else if (depuis === 'UE' || UE.has(depuis)) point('stock', 'attention', 'Expédié depuis un entrepôt de l\'Union' + (depuis === 'UE' ? '' : ' (' + depuis + ')') + dit + ' : les conditions relevées demandent un entrepôt en France. À vérifier dans le Seller Center.');
  else point('stock', 'bloquant', 'Expédié depuis ' + (depuis === 'CN' ? 'la Chine' : depuis) + dit + ' : TikTok Shop veut chaque commande partie sous ' + EXPEDITION_JOURS + ' jours ouvrés avec son suivi, depuis la France. Il faut du stock dans un entrepôt français (celui de CJ ou un autre).');
  const prep = Number(r.preparation_jours) || 1;
  if (prep <= EXPEDITION_JOURS) point('preparation', 'ok', 'Préparation en ' + prep + ' jour' + (prep > 1 ? 's' : '') + ' ouvré' + (prep > 1 ? 's' : '') + ' (TikTok : ' + EXPEDITION_JOURS + ' au plus).');
  else point('preparation', 'bloquant', 'Préparation en ' + prep + ' jours ouvrés : TikTok Shop en demande ' + EXPEDITION_JOURS + ' au plus.');
  // la marge, la commission prise (TikTok encaisse le client : pas de frais Stripe sur ces ventes)
  const taux = fam && fam.electronique ? COMMISSION.electronique : COMMISSION.standard;
  const u = ((b.offre || {}).economie || {}).unite;
  let marge = null;
  if (u && u.prix > 0) {
    const commission = r2(u.prix * taux);
    const nette = r2(u.chiffre_net - (u.cout_rendu || {}).total - u.emballage - commission);
    marge = { prix: u.prix, taux, commission, marge: nette, comptoir: u.marge, nouveau: r2(u.chiffre_net - (u.cout_rendu || {}).total - u.emballage - r2(u.prix * COMMISSION.nouveau)) };
    if (nette > 0) point('marge', 'ok', 'Il reste ' + String(nette.toFixed(2)).replace('.', ',') + ' € par vente une fois la commission de ' + Math.round(taux * 100) + ' % prise (avant pub et créateurs affiliés).');
    else point('marge', 'bloquant', 'À ' + String(u.prix).replace('.', ',') + ' €, la commission de ' + Math.round(taux * 100) + ' % mange la marge : monte le prix ou baisse le coût.');
  } else point('marge', 'attention', 'Le prix et le coût ne sont pas encore calculés.');
  const bloquants = points.filter((x) => x.niveau === 'bloquant').length, a_voir = points.filter((x) => x.niveau === 'attention').length;
  return { releve: RELEVE, pret: !bloquants && !a_voir, bloquants, a_voir, points, marge, famille: fam ? fam.nom : null, commission: Object.assign({}, COMMISSION, { appliquee: taux }), expedition_jours: EXPEDITION_JOURS, seller_center: 'https://seller-fr.tiktok.com', sources: SOURCES };
}

module.exports = { RELEVE, COMMISSION, EXPEDITION_JOURS, SOURCES, etat };
