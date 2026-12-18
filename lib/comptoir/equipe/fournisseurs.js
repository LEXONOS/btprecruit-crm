// Sami, les fournisseurs : il compare les offres pour le même produit (AliExpress, CJ, Alibaba, 1688, Temu, entrepôts
// européens), les ramène toutes en euros rendus en France (produit, port, droit de douane, TVA d'import) et garde la
// moins chère qui reste fiable. Avec la clé CJ du compte, les prix et le port CJ sont les vrais (API) ; le reste vient de
// ses recherches et des pages qu'il a pu lire, daté et marqué « à vérifier » au moment de commander.
'use strict';
const X = require('./commun');
const E = require('../economie');
const O = require('../outils');
const CJ = require('../cj');

const PLATEFORMES = ['aliexpress', 'cj', 'alibaba', '1688', 'temu', 'amazon', 'europe', 'autre'];
const ENTREPOTS = ['chine', 'ue', 'france', 'usa', 'autre'];
const OUTIL = {
  name: 'fournisseurs', description: 'Rend le comparatif des fournisseurs du produit.',
  input_schema: {
    type: 'object', required: ['offres', 'mots_cles_en', 'recommandation'],
    properties: {
      offres: { type: 'array', description: 'Les offres trouvées pour CE produit (ou son équivalent exact), 3 à 8.', items: { type: 'object', required: ['fournisseur', 'plateforme', 'url', 'prix_unitaire', 'devise'], properties: {
        fournisseur: { type: 'string', description: 'nom de la boutique ou de l\'usine' }, plateforme: { type: 'string', enum: PLATEFORMES }, url: { type: 'string', description: 'adresse https de l\'offre' },
        prix_unitaire: { type: 'number', description: 'prix d\'une unité, dans la devise de la page' }, devise: { type: 'string', enum: ['EUR', 'USD', 'CNY'] },
        port_fr: { type: 'number', description: 'port vers la France pour une unité, dans la même devise ; -1 si inconnu' },
        delai_min: { type: 'integer' }, delai_max: { type: 'integer' }, entrepot: { type: 'string', enum: ENTREPOTS }, moq: { type: 'integer', description: 'quantité minimum de commande' },
        note: { type: 'number', description: 'note du vendeur ou du produit sur 5, -1 si inconnue' }, ventes: { type: 'integer', description: 'ventes ou commandes affichées, -1 si inconnu' }, remarques: { type: 'string' } } } },
      mots_cles_en: { type: 'string', description: 'Les mots-clés anglais qui trouvent ce produit dans un catalogue de fournisseur (3 à 6 mots).' },
      recommandation: { type: 'string', description: 'Quelle offre prendre et pourquoi, en deux phrases.' },
      negociation: { type: 'array', items: { type: 'string' }, description: 'Ce qu\'il faut demander au fournisseur (prix par quantité, emballage neutre, délais, photos réelles).' },
      echantillon: { type: 'string', description: 'Le conseil pour commander un échantillon avant de vendre.' },
      qualite: { type: 'array', items: { type: 'string' }, description: 'Ce qu\'il faut vérifier sur le produit reçu (marquage CE, batterie, matières, finitions).' },
      sources: { type: 'array', items: { type: 'object', properties: { titre: { type: 'string' }, url: { type: 'string' } } } }
    }
  }
};

// Le classement : le coût rendu, puis la lenteur, le manque de preuves et les petits vendeurs coûtent des points
function rang(o) {
  return o.cout_rendu.total + Math.max(0, (o.delai_max || 15) - 12) * 0.2 + (o.note != null && o.note < 4.5 ? 1.5 : 0) + (o.verifie ? -0.4 : 0.6) + (o.moq > 1 ? 1 : 0);
}

async function comparer(db, c, b, vendeur) {
  const f = b.produit || {};
  const system = `Tu es Sami, l'acheteur de la marque. Ton métier : trouver le même produit chez plusieurs fournisseurs et payer le moins cher possible sans prendre de risque (délais, qualité, vendeur fiable).
Tu cherches sur AliExpress, CJ Dropshipping, Alibaba, 1688, Temu, et chez des grossistes avec entrepôt en Europe (BigBuy, VidaXL, entrepôts CJ en Europe). Tu ne gardes que des offres pour le MÊME produit (même forme, mêmes caractéristiques), jamais un produit voisin.
Pour chaque offre : le prix d'une unité et le port vers la France tels que la page les montre (dans sa devise), le délai, l'entrepôt d'expédition, la note et les ventes quand elles sont affichées. Un prix que tu n'as pas vu n'existe pas.
${X.METHODE}`;
  const prompt = ['Produit : ' + X.produit(b), (b.source || {}).lien ? 'Lien donné par Louis : ' + b.source.lien : '', f.prix_source ? 'Prix sur cette page : ' + f.prix_source.montant + ' ' + f.prix_source.devise : '', (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL, recherches: 4, maxTokens: 4000 });
  const s = r.s;
  const t = await E.taux(db);
  const assujetti = (vendeur || {}).tva === 'assujetti';
  let offres = X.tableau(s.offres).map((o) => {
    const url = X.lienSur(o.url);
    const dev = X.choix(String(o.devise || 'EUR').toUpperCase(), ['EUR', 'USD', 'CNY'], 'EUR');
    const prix = E.enEur(o.prix_unitaire, dev, t);
    if (!url || !(prix > 0)) return null;
    const port = Number(o.port_fr) >= 0 ? E.enEur(o.port_fr, dev, t) : null;
    return { fournisseur: X.propre(o.fournisseur, 80) || X.propre(o.plateforme, 20), plateforme: X.choix(o.plateforme, PLATEFORMES, 'autre'), url, prix_unitaire: prix, port_fr: port, port_estime: port == null, devise_origine: dev,
      delai_min: Number(o.delai_min) > 0 ? X.entier(o.delai_min, 1, 60, null) : null, delai_max: Number(o.delai_max) > 0 ? X.entier(o.delai_max, 1, 90, null) : null, entrepot: X.choix(o.entrepot, ENTREPOTS, 'chine'),
      moq: X.entier(o.moq, 1, 10000, 1), note: Number(o.note) >= 0 && Number(o.note) <= 5 ? Number(o.note) : null, ventes: Number(o.ventes) >= 0 ? Math.round(Number(o.ventes)) : null, remarques: X.propre(o.remarques, 200), source: 'recherche', verifie: false };
  }).filter(Boolean).slice(0, 8);
  // les vraies offres CJ (API), quand le compte a branché sa clé
  let cj = { branche: CJ.branche(c), offres: 0, erreur: null };
  // la fiche que Louis a choisie dans le catalogue : c'est CE produit qu'il vend (ses photos sont celles de la boutique),
  // elle passe donc devant les équivalents trouvés ailleurs, qui restent au comparatif pour voir l'écart de prix
  const choisie = String((((b.source || {}).cj) || {}).pid || '');
  if (cj.branche && choisie) {
    try { const exactes = await CJ.offresDe(db, c, choisie, t.USD); cj.offres += exactes.length; cj.fiche = choisie; offres = exactes.concat(offres.filter((o) => !(o.plateforme === 'cj' && o.pid === choisie))); }
    catch (e) { cj.erreur = X.propre(e.message, 200); }
  }
  if (cj.branche && s.mots_cles_en && !offres.some((o) => o.exacte)) {
    try { const vraies = await CJ.offres(db, c, X.propre(s.mots_cles_en, 80), t.USD); cj.offres = vraies.length; offres = vraies.concat(offres.filter((o) => o.plateforme !== 'cj')); }
    catch (e) { cj.erreur = X.propre(e.message, 200); }
  }
  // les pages lisibles confirment leur prix (une page qui montre un prix en euros très différent est signalée)
  const aLire = offres.filter((o) => !o.verifie).slice(0, 5);
  const lues = aLire.length ? await O.lirePages(aLire.map((o) => o.url), 5).catch(() => []) : [];
  lues.forEach((p) => {
    const o = aLire.find((x) => x.url === p.url);
    if (!o || !p.lue || !(p.prix > 0) || (p.devise && p.devise !== 'EUR')) return;
    o.prix_lu = p.prix;
    if (Math.abs(p.prix - o.prix_unitaire) / o.prix_unitaire > 0.35) o.alerte = 'La page affiche ' + p.prix + ' € : prix à revérifier.';
  });
  offres.forEach((o) => {
    const horsUe = ['ue', 'france'].indexOf(o.entrepot) < 0;
    const port = o.port_fr != null ? o.port_fr : (horsUe ? 3.5 : 4.9);
    o.cout_rendu = E.coutRendu({ achat: o.prix_unitaire, port, hors_ue: horsUe, assujetti });
    o.rang = Math.round(rang(o) * 100) / 100;
  });
  offres.sort((a, b2) => (a.exacte ? 0 : 1) - (b2.exacte ? 0 : 1) || a.rang - b2.rang);
  const best = offres[0] || null;
  return {
    dossier: { offres, choisi: best ? 0 : null, recommandation: X.propre(s.recommandation, 500), negociation: X.liste(s.negociation, 6), echantillon: X.propre(s.echantillon, 300), qualite: X.liste(s.qualite, 6),
      mots_cles_en: X.propre(s.mots_cles_en, 80), sources: X.sources(s.sources), cj, taux: { usd: t.USD, cny: t.CNY, source: t.source || null, jour: t.jour || null }, assujetti, le: new Date().toISOString() },
    choisi: best, cout: r.cout
  };
}
// La fiche du produit, mise à jour avec l'offre retenue (coût, délais, lieu d'expédition)
function appliquer(produit, o) {
  const p = Object.assign({}, produit || {});
  if (!o) return p;
  p.fournisseur = { nom: o.fournisseur, plateforme: o.plateforme, url: o.url, prix: o.prix_unitaire, port: o.cout_rendu.port, port_estime: !!o.port_estime, delai_min: o.delai_min, delai_max: o.delai_max, entrepot: o.entrepot, cout_rendu: o.cout_rendu.total, verifie: !!o.verifie };
  p.cout_estime_eur = o.prix_unitaire;
  const l = Object.assign({}, p.livraison || {});
  l.depuis = o.entrepot === 'chine' ? 'chine' : o.entrepot === 'france' ? 'france' : o.entrepot === 'ue' ? 'ue' : (l.depuis || 'inconnu');
  if (o.delai_min) l.delai_min = o.delai_min;
  if (o.delai_max) l.delai_max = Math.max(o.delai_max, (o.delai_min || 0) + 1);
  p.livraison = l;
  return p;
}

module.exports = { comparer, appliquer, OUTIL, PLATEFORMES, rang };
