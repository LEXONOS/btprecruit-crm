// Le catalogue du Comptoir : les vrais produits du fournisseur (CJ Dropshipping), avec leurs vraies photos, et pour
// chacun ce qu'il coûte rendu en France, le prix auquel le vendre et ce qu'il reste. Louis ne cherche plus un produit
// ailleurs pour le coller ici : il parcourt, il compare, il clique « Créer le site », et l'équipe part de la fiche du
// fournisseur (photos, description, variantes), qui sert ensuite à passer les commandes.
//
// Rien n'est inventé : les photos, les prix d'achat et les stocks viennent de CJ (clé du compte) ; les chiffres de
// vente sont calculés par economie.js et disent quand un montant est estimé (le port, tant qu'il n'est pas demandé à
// CJ pour ce produit précis). Le parcours du catalogue n'appelle aucune IA. Seule la traduction des noms en français,
// si Louis l'allume, passe par Claude (sur sa clé, dans son budget du jour).
'use strict';
const E = require('./economie');
const CJ = require('./cj');
const { court } = require('../util');

// Les univers : par où l'on entre. Le mot-clé est celui du catalogue du fournisseur (en anglais) ; `rayons` reconnaît
// les rayons de premier niveau de CJ qui s'y rattachent, `sous` ceux de deuxième niveau quand l'univers est plus étroit.
// (Pas de vêtements ni de chaussures : les tailles font les retours.)
const UNIVERS = [
  { cle: 'maison', nom: 'Maison et déco', mots: 'home', rayons: /home|garden|furniture/i, sous: /decor|storage|textile|light|furniture|household|bath|bedding|festive/i },
  { cle: 'cuisine', nom: 'Cuisine', mots: 'kitchen', rayons: /home|garden|furniture/i, sous: /kitchen|dining|bar|cook/i },
  { cle: 'animaux', nom: 'Animaux', mots: 'pet', rayons: /pet/i },
  { cle: 'sport', nom: 'Sport et plein air', mots: 'fitness', rayons: /sport|outdoor/i },
  { cle: 'beaute', nom: 'Beauté et soin', mots: 'beauty', rayons: /beauty|health|hair/i },
  { cle: 'enfant', nom: 'Bébé et enfant', mots: 'baby', rayons: /toy|kid|bab/i },
  { cle: 'auto', nom: 'Auto et moto', mots: 'car', rayons: /automobile|motorcycle/i },
  { cle: 'tech', nom: 'High-tech', mots: 'gadget', rayons: /electronic|phone|computer/i },
  { cle: 'bijoux', nom: 'Montres et bijoux', mots: 'watch', rayons: /jewel|watch/i },
  { cle: 'voyage', nom: 'Sacs et voyage', mots: 'travel', rayons: /bag|luggage/i },
  { cle: 'jardin', nom: 'Jardin et extérieur', mots: 'garden', rayons: /home|garden|furniture/i, sous: /garden|outdoor|patio|lawn|plant/i },
  { cle: 'bureau', nom: 'Bureau', mots: 'office', rayons: /computer|office/i, sous: /office|school|desk|stationery/i }
];
// Les gammes : le prix d'achat chez le fournisseur (en dollars, comme son catalogue) décide de la façon de vendre
const GAMMES = {
  petit: { nom: 'Petit prix', min: 0.5, max: 8, vente: '10 à 25 €', aide: 'Moins de 8 $ à l\'achat. Se vend par lots, sur du contenu gratuit : la pub payante coûte plus que la marge.' },
  classique: { nom: 'Classique', min: 8, max: 35, vente: '30 à 90 €', aide: '8 à 35 $ à l\'achat. La zone où une pub payante peut être rentable.' },
  premium: { nom: 'Premium', min: 35, max: 150, vente: '90 à 350 €', aide: '35 à 150 $ à l\'achat. Moins de ventes, plus de marge sur chacune : la marque et la confiance font la vente.' },
  prestige: { nom: 'Très haut de gamme', min: 150, max: null, vente: '350 € et plus', aide: 'Plus de 150 $ à l\'achat. Colis lourds, retours coûteux, garantie à tenir : à réserver à un produit que tu as eu en main.' }
};
// La consigne donnée à l'équipe selon la gamme (elle règle la marque, le ton, l'offre)
const POSITION = {
  petit: 'petit prix assumé. Une marque simple, claire et directe ; des lots et des quantités ; aucune promesse de luxe, on dit ce que c\'est et pourquoi c\'est pratique.',
  classique: 'milieu de gamme soigné. Une marque propre et rassurante, un prix juste, des preuves concrètes.',
  premium: 'haut de gamme. Une marque sobre : les matières, les détails, la garantie et le service font la vente. Pas de compte à rebours, pas de promotion criarde, peu de couleurs.',
  prestige: 'très haut de gamme, achat réfléchi. Sobriété, précision des caractéristiques, garantie et retour expliqués en clair, contact facile avant l\'achat. Aucun procédé de pression.'
};
const VUES = { tendances: 0, nouveautes: 1, videos: 2 };
const PAYS = { '': 'Tous les entrepôts', FR: 'France', DE: 'Allemagne', ES: 'Espagne', IT: 'Italie', PL: 'Pologne', CZ: 'Tchéquie', NL: 'Pays-Bas', BE: 'Belgique', GB: 'Royaume-Uni', US: 'États-Unis', CN: 'Chine' };
const TRIS = { pertinence: 'Pertinence', ventes: 'Les plus vendus', prix_bas: 'Prix croissant', prix_haut: 'Prix décroissant', recent: 'Nouveautés', stock: 'Stock' };
const SELECTION_MAX = 60;

function gammeDe(prixUsd) { const n = Number(prixUsd) || 0; return n >= 150 ? 'prestige' : n >= 35 ? 'premium' : n >= 8 ? 'classique' : 'petit'; }

// Le prix de vente conseillé pour un coût rendu : le multiple visé baisse quand le produit coûte plus cher (un objet à
// 3 € se vend cinq fois son coût, un objet à 200 € moins de deux fois), puis un prix qui se lit bien
function prixConseille(rendu) {
  const r = Number(rendu) || 0;
  if (!(r > 0)) return null;
  const m = r < 4 ? 5 : r < 8 ? 4 : r < 15 ? 3.3 : r < 30 ? 2.8 : r < 60 ? 2.4 : r < 120 ? 2.1 : r < 250 ? 1.9 : 1.7;
  const brut = Math.max(r * m, r + 9);
  if (brut < 20) return Math.round((Math.ceil(brut) - 0.1) * 100) / 100;
  if (brut < 100) return Math.round((Math.ceil(brut / 5) * 5 - 0.1) * 100) / 100;
  if (brut < 500) return Math.ceil(brut / 10) * 10 - 1;
  return Math.ceil(brut / 50) * 50 - 1;
}
// le poids d'une fiche (en grammes) : celui du produit, sinon la variante la plus lourde ; 0 s'il n'est pas connu
function poidsDe(p) {
  const v = (p && p.variantes || []).map((x) => CJ.grammes(x && x.poids) || 0);
  return CJ.grammes(p && p.poids) || (v.length ? Math.max.apply(null, v) : 0) || 0;
}
// Ce qu'un produit du catalogue rapporte. ctx : usd (taux), assujetti, depuis (code du pays d'expédition, s'il est
// connu), port (en euros, s'il a été demandé à CJ ; sinon il est estimé et le résultat le dit), prix (si Louis en vise un)
function chiffrer(p, ctx) {
  ctx = ctx || {};
  const horsUe = !(ctx.depuis && CJ.UE.has(String(ctx.depuis).toUpperCase()));
  const achat = E.r2((Number(p.prix_usd) || 0) * (ctx.usd || E.SECOURS.USD));
  const estime = ctx.port == null;
  // sans devis : un petit colis coûte 3,50 € depuis la Chine et 4,90 € depuis l'Europe ; un produit cher est souvent
  // lourd, on compte alors une part de son prix. Quand la fiche donne le poids, il passe avant : la grille de référence
  // de CJ compte autour de 10 $ le kilo en avion depuis la Chine, 13 $ pour ce qui voyage en « sensible » (batterie,
  // aimant, liquide, poudre, résistance qui chauffe) ; d'un entrepôt européen, quelques euros le kilo au-delà du premier.
  // (un chauffe-tasse de 650 g : 8 à 10 € de port, pas 3,50 €)
  const kg = poidsDe(p) / 1000;
  const sensible = /batter|lithium|rechargeable|magnet|liquid|powder|aerosol|perfume|heat|warmer|electric/i.test(String(p.nom || ''));
  const auPoids = kg > 0 ? (horsUe ? 2.3 + kg * (sensible ? 12 : 9) : 4.9 + Math.max(0, kg - 1) * 2.5) : 0;
  const port = !estime ? Math.max(0, Number(ctx.port) || 0) : p.port_offert ? 0 : E.r2(Math.max(horsUe ? 3.5 : 4.9, achat * (horsUe ? 0.12 : 0.08), auPoids));
  const base = { achat, port, hors_ue: horsUe, assujetti: !!ctx.assujetti };
  const rendu = E.coutRendu(base);
  const prix = Number(ctx.prix) > 0 ? Number(ctx.prix) : prixConseille(rendu.total);
  const b = E.bilan(Object.assign({ prix }, base), {});
  return {
    achat, port, port_estime: estime, port_au_poids: estime && !p.port_offert && kg > 0 ? Math.round(kg * 1000) : null, hors_ue: horsUe, rendu: rendu.total, detail: rendu, prix, marge: b.unite.marge, taux_marge: b.unite.taux_marge, multiple: b.unite.multiple,
    paiement: b.unite.paiement, cpa_max: b.unite.cpa_max, roas_seuil: b.unite.roas_seuil, pub: b.verdict, cpa_moyen: b.scenarios[1].cpa, gamme: gammeDe(p.prix_usd)
  };
}

// Les rayons du fournisseur qui se rattachent à un univers (pour affiner)
function rayonsDe(arbre, u) {
  if (!u || !Array.isArray(arbre)) return [];
  const out = [];
  arbre.filter((a) => u.rayons.test(a.nom)).forEach((a) => a.sous.filter((b) => !u.sous || u.sous.test(b.nom) || b.feuilles.some((f) => u.sous.test(f.nom))).forEach((b) => {
    const feuilles = b.feuilles.filter((f) => !u.sous || u.sous.test(b.nom) || u.sous.test(f.nom));
    if (feuilles.length) out.push({ nom: b.nom, feuilles: feuilles.slice(0, 40) });
  }));
  return out.slice(0, 30);
}
function filtres(e) {
  e = e || {};
  const page = Math.max(1, Math.min(200, Math.round(Number(e.page) || 1)));
  return {
    q: court(String(e.q || '').replace(/[<>"]/g, ' ').trim(), 80), univers: UNIVERS.some((u) => u.cle === e.univers) ? e.univers : '', gamme: GAMMES[e.gamme] ? e.gamme : '',
    rayon: /^[A-Za-z0-9-]{4,60}$/.test(String(e.rayon || '')) ? String(e.rayon) : '', pays: PAYS[String(e.pays || '').toUpperCase()] && e.pays ? String(e.pays).toUpperCase() : '',
    vue: VUES[e.vue] != null ? e.vue : '', tri: TRIS[e.tri] ? e.tri : '', ce: e.ce === true || e.ce === '1' || e.ce === 1, page
  };
}
// Une page du catalogue, chiffrée. opts : assujetti, selection (les fiches gardées), noms (les noms déjà traduits)
async function chercher(db, c, e, opts) {
  opts = opts || {};
  const f = filtres(e);
  if (!CJ.branche(c)) return { branche: false, filtres: f, produits: [], total: 0, page: 1, pages: 1, rayons: [] };
  const u = UNIVERS.find((x) => x.cle === f.univers) || null, g = GAMMES[f.gamme] || null;
  const libre = !f.q && !u && !f.rayon;
  const demande = {
    // la recherche de Louis d'abord ; sinon le rayon ; sinon le mot de l'univers ; sinon les tendances du moment
    mots: opts.q_en || f.q || (f.rayon ? '' : u ? u.mots : ''), categorie: f.rayon || null, pays: f.pays || null, prix_min: g ? g.min : null, prix_max: g ? g.max : null,
    drapeau: f.vue ? VUES[f.vue] : (libre ? 0 : null), ce: f.ce, tri: f.tri || (f.q ? 'pertinence' : 'ventes'), page: f.page, taille: 24
  };
  const [r, t, arbre] = await Promise.all([CJ.lister(db, c, demande), E.taux(db), u ? CJ.categories(db, c).catch(() => []) : Promise.resolve([])]);
  const gardes = new Set((opts.selection || []).map((x) => x.pid)), noms = opts.noms || {};
  return {
    branche: true, filtres: f, total: r.total, page: r.page, pages: r.pages, taux: { usd: t.USD, source: t.source || null, jour: t.jour || null }, assujetti: !!opts.assujetti,
    produits: r.produits.map((p) => Object.assign({}, p, { nom_fr: noms[p.pid] || null, garde: gardes.has(p.pid), interdit: interdit(p.nom), eco: chiffrer(p, { usd: t.USD, assujetti: opts.assujetti, depuis: f.pays || null }) })),
    rayons: rayonsDe(arbre, u)
  };
}
// La fiche d'un produit : photos, description, variantes, stock par entrepôt, le vrai port vers la France et les
// chiffres qui en sortent
async function detail(db, c, pid, opts) {
  opts = opts || {};
  const f = await CJ.fiche(db, c, pid);
  const t = await E.taux(db);
  const stock = await CJ.stockParPays(db, c, pid).catch((e) => { if (e.code === 'cle' || e.code === 'jeton') throw e; return { pays: [], variantes: {} }; });
  const v = f.variantes[0] || null;
  const enStock = stock.pays.filter((x) => x.total > 0).map((x) => x.code);
  const europe = enStock.filter((x) => CJ.UE.has(x)).sort((a, b) => (a === 'FR' ? -1 : b === 'FR' ? 1 : 0))[0] || null;
  const livraisons = [];
  if (v) {
    for (const d of ['CN'].concat(europe ? [europe] : [])) {
      if (d === 'CN' && enStock.length && enStock.indexOf('CN') < 0) continue;
      const o = (await CJ.port(db, c, v.vid, d, 'FR').catch((e) => { if (e.code === 'cle' || e.code === 'jeton') throw e; return []; }))[0];
      if (!o) continue;
      const [dmin, dmax] = CJ.delaiJours(o.delai);
      const port = E.r2(o.prix_usd * t.USD);
      livraisons.push({ depuis: d, pays: PAYS[d] || d, transporteur: o.nom, port, delai_min: dmin, delai_max: dmax, eco: chiffrer(f, { usd: t.USD, assujetti: opts.assujetti, depuis: d, port, prix: opts.prix }) });
    }
  }
  // la meilleure façon de le vendre : la moins chère rendue en France, à délai raisonnable
  livraisons.sort((a, b) => a.eco.rendu + Math.max(0, (a.delai_max || 15) - 12) * 0.2 - (b.eco.rendu + Math.max(0, (b.delai_max || 15) - 12) * 0.2));
  const eco = livraisons[0] ? livraisons[0].eco : chiffrer(f, { usd: t.USD, assujetti: opts.assujetti, prix: opts.prix });
  return Object.assign({}, f, {
    nom_fr: (opts.noms || {})[f.pid] || null, garde: (opts.selection || []).some((x) => x.pid === f.pid), stock: stock.pays.filter((x) => x.total > 0).map((x) => ({ code: x.code, pays: PAYS[x.code] || x.nom || x.code, total: x.total, europe: CJ.UE.has(x.code) })),
    livraisons, eco, gamme: gammeDe(f.prix_usd), taux: { usd: t.USD, source: t.source || null }, assujetti: !!opts.assujetti,
    // ce qu'il faudra obtenir du fournisseur avant de vendre dans l'Union (règlement 2023/988) : affiché, jamais supposé
    conformite: { ce: opts.ce == null ? null : !!opts.ce, a_demander: ['le nom et l\'adresse du fabricant', 'la personne responsable dans l\'Union européenne', 'les avertissements et la notice en français'] }
  });
}

// Ce que Nils lit quand la boutique part d'une fiche du catalogue : la même forme qu'une page lue sur le web
async function pageCj(db, c, pid) {
  const f = await CJ.fiche(db, c, pid);
  const noms = String(f.options || '').split('-').map((x) => x.trim()).filter(Boolean);
  const variantes = [];
  if (f.variantes.length > 1) {
    const colonnes = f.variantes.map((v) => String(v.nom || '').split('-').map((x) => x.trim()));
    const n = noms.length && colonnes.every((x) => x.length === noms.length) ? noms.length : 1;
    for (let k = 0; k < n; k++) {
      const vus = new Set();
      const valeurs = (n === 1 ? f.variantes.map((v) => v.nom) : colonnes.map((x) => x[k])).filter((x) => x && !vus.has(x) && vus.add(x)).slice(0, 12).map((x) => ({ nom: court(x, 40) }));
      if (valeurs.length > 1) variantes.push({ option: court(noms[k] || 'Modèle', 30), valeurs });
    }
  }
  const faits = [
    f.rayon ? 'Rayon : ' + f.rayon : '', f.matieres.length ? 'Matières : ' + f.matieres.join(', ') : '', f.poids ? 'Poids : ' + f.poids + ' g' : '', f.emballage.length ? 'Emballage : ' + f.emballage.join(', ') : '',
    f.nature.length ? 'Nature (transport) : ' + f.nature.join(', ') : '', f.variantes[0] && f.variantes[0].dimensions ? 'Dimensions : ' + f.variantes[0].dimensions.join(' × ') + ' mm' : ''
  ].filter(Boolean).join('\n');
  // les photos du produit d'abord, puis celles des variantes (une couleur, un modèle)
  const images = Array.from(new Set(f.images.concat(f.variantes.map((v) => v.image).filter(Boolean)))).slice(0, 14);
  return {
    lue: true, url: f.url, type: 'cj', titre: f.nom, description: court(f.description, 600), texte: court([f.nom, faits, f.description].filter(Boolean).join('\n\n'), 9000),
    prix: f.prix_usd, devise: 'USD', marque: null, images, variantes, avertissement: null, fiche: { pid: f.pid, sku: f.sku, variantes: f.variantes.length, listes: f.listes }
  };
}

// Créer la boutique d'un produit du catalogue : la fiche du fournisseur est la source, la gamme donne le ton
async function lancer(db, c, e, opts) {
  e = e || {}; opts = opts || {};
  const pid = String(e.pid || '').trim();
  if (!/^[A-Za-z0-9-]{4,60}$/.test(pid)) return { erreur: 'Ce produit n\'est pas une fiche du catalogue.' };
  if (!CJ.branche(c)) return { erreur: 'Branche d\'abord ton fournisseur (Réglages, CJ Dropshipping).' };
  let f;
  try { f = await CJ.fiche(db, c, pid); } catch (x) { return { erreur: x.code === 'disparu' ? 'Le fournisseur ne propose plus ce produit : choisis-en un autre.' : x.message }; }
  const g = GAMMES[e.gamme] ? e.gamme : gammeDe(f.prix_usd);
  const t = await E.taux(db);
  const eco = chiffrer(f, { usd: t.USD, assujetti: opts.assujetti, depuis: e.depuis || null });
  const vise = Number(e.prix) >= 4 && Number(e.prix) <= 5000 ? Math.round(Number(e.prix) * 100) / 100 : eco.prix;
  const consignes = court(String(e.notes || '').trim(), 900);
  const notes = [
    'Produit choisi par Louis dans le catalogue du fournisseur (CJ Dropshipping, fiche ' + pid + ') : c\'est CE produit, avec ses vraies photos.',
    'Positionnement voulu : ' + POSITION[g], 'Prix de vente visé : ' + String(vise).replace('.', ',') + ' € (coût rendu estimé ' + String(eco.rendu).replace('.', ',') + ' €).',
    consignes ? 'Consignes de Louis : ' + consignes : ''
  ].filter(Boolean).join('\n');
  const r = await require('./chaine').creer(db, c, { lien: f.url, notes, cj: { pid, nom: f.nom, gamme: g, prix_vise: vise, depuis: /^[A-Za-z]{2}$/.test(String(e.depuis || '')) ? String(e.depuis).toUpperCase() : null } });
  if (r.erreur) return r;
  return { boutique: r.boutique, gamme: g, prix_vise: vise };
}

/* ── la sélection de Louis : les fiches qu'il garde pour décider plus tard (dans les réglages de son compte) ── */
function selectionDe(c) { return (Array.isArray((c.reglages || {}).comptoir_selection) ? c.reglages.comptoir_selection : []).filter((x) => x && x.pid).slice(0, SELECTION_MAX); }
function fichePourSelection(p) {
  p = p || {};
  const https = (u) => (/^https:\/\/[^\s"'<>]{8,400}$/.test(String(u || '')) ? String(u) : null);
  const n = (x) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null; };
  const pid = String(p.pid || '').trim();
  if (!/^[A-Za-z0-9-]{4,60}$/.test(pid) || !https(p.image)) return null;
  return { pid, nom: court(String(p.nom || '').replace(/[<>]/g, ' '), 160), nom_fr: p.nom_fr ? court(String(p.nom_fr).replace(/[<>]/g, ' '), 160) : null, image: https(p.image), prix_usd: n(p.prix_usd), listes: Number(p.listes) >= 0 ? Math.round(Number(p.listes)) : null, le: new Date().toISOString() };
}
async function garder(db, c, e) {
  const actuelle = selectionDe(c);
  const pid = String((e && e.pid) || '').trim();
  let suite;
  if (e && e.retirer) suite = actuelle.filter((x) => x.pid !== pid);
  else {
    const f = fichePourSelection(e && e.produit ? Object.assign({}, e.produit, { pid }) : { pid });
    if (!f) return { erreur: 'Ce produit ne peut pas être gardé.' };
    if (actuelle.length >= SELECTION_MAX && !actuelle.some((x) => x.pid === pid)) return { erreur: 'Ta sélection est pleine (' + SELECTION_MAX + ' produits) : retire-en avant d\'en garder d\'autres.' };
    suite = [f].concat(actuelle.filter((x) => x.pid !== pid));
  }
  const reglages = Object.assign({}, c.reglages || {}, { comptoir_selection: suite });
  await db.update('hq_createurs', { reglages, updated_at: new Date().toISOString() }, { eq: { id: c.id } });
  return { selection: suite };
}
// La sélection, chiffrée au taux du jour (les prix sont ceux du moment où la fiche a été gardée)
async function selection(db, c, opts) {
  const t = await E.taux(db);
  return selectionDe(c).map((p) => Object.assign({}, p, { garde: true, eco: p.prix_usd ? chiffrer(p, { usd: t.USD, assujetti: (opts || {}).assujetti }) : null }));
}

/* ── les noms en français (si Louis l'a allumé) : Claude, sur sa clé ; gardés pour toute la tour ── */
const CLE_NOMS = 'comptoir:catalogue:noms', NOMS_MAX = 2500;
const OUTIL_NOMS = { name: 'noms_fr', description: 'Rend le nom français de chaque produit.', input_schema: { type: 'object', required: ['noms'], properties: { noms: { type: 'array', items: { type: 'object', required: ['n', 'fr'], properties: { n: { type: 'integer' }, fr: { type: 'string', description: 'Le nom en français, court (8 mots au plus), comme sur une étiquette de magasin.' } } } } } } };
async function nomsConnus(db) { const r = await db.one('hq_config', { eq: { key: CLE_NOMS } }).catch(() => null); return (r && r.value && r.value.noms && typeof r.value.noms === 'object') ? r.value.noms : {}; }
function traductionAllumee(c) { return (c.reglages || {}).comptoir_catalogue_fr === true; }
async function traduire(db, c, liste) {
  if (!traductionAllumee(c)) return { erreur: 'La traduction n\'est pas allumée.' };
  const connus = await nomsConnus(db);
  const vus = new Set();
  const aFaire = (Array.isArray(liste) ? liste : []).map((x) => ({ pid: String((x && x.pid) || ''), nom: court(String((x && x.nom) || '').replace(/[<>\u0000-\u001f]/g, ' '), 160) }))
    .filter((x) => /^[A-Za-z0-9-]{4,60}$/.test(x.pid) && x.nom.length > 2 && !connus[x.pid] && !vus.has(x.pid) && vus.add(x.pid)).slice(0, 30);
  const noms = {};
  let cout = 0;
  if (aFaire.length) {
    const X = require('./equipe/commun');
    const r = await X.appel(db, c, { usage: 'discuter', maxTokens: 1800, outil: OUTIL_NOMS,
      system: 'Tu traduis des noms de produits d\'un catalogue de grossiste, de l\'anglais vers le français. Un nom court et naturel, comme sur une étiquette de magasin : le type d\'objet d\'abord, puis ce qui le distingue. Tu enlèves le remplissage (« new », « hot sale », « 2026 », les répétitions). Tu n\'ajoutes rien qui ne soit pas dans le nom : ni qualité, ni matière, ni promesse. Sans majuscule à chaque mot, sans point final.',
      prompt: aFaire.map((x, k) => (k + 1) + '. ' + x.nom).join('\n') });
    cout = r.cout;
    X.tableau(r.s.noms).forEach((x) => { const a = aFaire[Number(x && x.n) - 1]; const fr = court(String((x && x.fr) || '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\.$/, ''), 110); if (a && fr.length > 2) noms[a.pid] = fr.charAt(0).toUpperCase() + fr.slice(1); });
    if (Object.keys(noms).length) {
      const tout = Object.assign({}, connus, noms), cles = Object.keys(tout);
      // on garde les plus récents (les clés ajoutées en dernier sont à la fin)
      const garde = cles.length > NOMS_MAX ? Object.fromEntries(cles.slice(cles.length - NOMS_MAX).map((k) => [k, tout[k]])) : tout;
      await db.upsert('hq_config', { key: CLE_NOMS, value: { noms: garde, le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' }).catch(() => null);
    }
  }
  (Array.isArray(liste) ? liste : []).forEach((x) => { const pid = String((x && x.pid) || ''); if (connus[pid]) noms[pid] = connus[pid]; });
  return { noms, cout, traduits: aFaire.length };
}
// La recherche de Louis, en anglais pour le catalogue du fournisseur (seulement si la traduction est allumée)
const CLE_MOTS = 'comptoir:catalogue:mots', MOTS_MAX = 600;
const OUTIL_MOTS = { name: 'mots_en', description: 'Rend les mots-clés anglais de la recherche.', input_schema: { type: 'object', required: ['en'], properties: { en: { type: 'string', description: 'Deux à quatre mots anglais, ceux qu\'un grossiste met dans le nom du produit.' } } } };
async function enAnglais(db, c, q) {
  const cle = String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!cle || !traductionAllumee(c)) return { en: null, cout: 0 };
  const r = await db.one('hq_config', { eq: { key: CLE_MOTS } }).catch(() => null);
  const mots = (r && r.value && r.value.mots && typeof r.value.mots === 'object') ? r.value.mots : {};
  if (mots[cle]) return { en: mots[cle], cout: 0 };
  const X = require('./equipe/commun');
  const res = await X.appel(db, c, { usage: 'discuter', maxTokens: 200, outil: OUTIL_MOTS, system: 'Tu traduis une recherche de produit du français vers l\'anglais, pour le moteur de recherche d\'un catalogue de grossiste. Rends seulement les mots-clés anglais (deux à quatre mots), sans phrase. Si la recherche est déjà en anglais, rends-la telle quelle.', prompt: court(String(q), 80) });
  const en = court(String((res.s || {}).en || '').replace(/[^A-Za-z0-9 '&-]+/g, ' ').replace(/\s+/g, ' ').trim(), 60);
  if (en.length > 1) {
    const cles = Object.keys(mots);
    const garde = cles.length >= MOTS_MAX ? Object.fromEntries(cles.slice(cles.length - MOTS_MAX + 1).map((k) => [k, mots[k]])) : mots;
    garde[cle] = en;
    await db.upsert('hq_config', { key: CLE_MOTS, value: { mots: garde, le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' }).catch(() => null);
  }
  return { en: en.length > 1 ? en : null, cout: res.cout };
}

// Ce qu'une boutique de la tour ne vend pas, reconnu dans le nom anglais d'une fiche : les produits dangereux ou
// réglementés à expédier, ceux qui demandent une autorisation, et les vêtements (les tailles font les retours). Le
// jugement de Nils vient ensuite ; ce filtre ne laisse passer aucune évidence.
const INTERDITS = [
  ['un combustible', /\b(fuel|lighter fluid|butane|propane|gasoline|petrol|kerosene|paraffin oil|lamp oil)\b/i],
  ['une batterie vendue seule', /\b(power ?banks?|lithium batter(y|ies)|18650|spare batter(y|ies)|battery packs?)\b/i],
  ['une lame ou une arme', /\b(knife|knives|dagger|sword|machete|gun|pistol|rifle|airsoft|crossbow|slingshot|pepper spray|stun gun|taser|brass knuckles?)\b/i],
  ['un produit du tabac ou du vapotage', /\b(e-?cig(arette)?s?|vape|vaping|nicotine|hookah|shisha|cbd|thc)\b/i],
  ['un produit de santé', /\b(supplements?|capsules|pills|tablets? (for|of)|medicine|medical device|syringe|contact lens(es)?|hearing aid|thermometer)\b/i],
  ['un cosmétique', /\b(cream|serum|lotion|perfume|lipstick|mascara|eyeliner|nail polish|shampoo|toothpaste|whitening)\b/i],
  ['un vêtement ou des chaussures (les tailles font les retours)', /\b(dress(es)?|t-?shirts?|shirts?|hoodies?|jackets?|coats?|jeans|trousers|leggings|shoes|sneakers|boots|sandals|bras?|underwear|swimsuits?|bikinis?)\b/i],
  // (le mobilier et les luminaires de designer : une « réplique » ou un modèle célèbre dans le nom, c'est une contrefaçon
  // (droit d'auteur et dessins et modèles) ; une maison de design se fait avec des pièces sans nom d'emprunt)
  ['la copie d\'un modèle de designer (une contrefaçon)', /\b(replicas?|reproductions?|inspired by|eames|noguchi|panton|saarinen|jacobsen|jeanneret|chandigarh|breuer|corbusier|lc ?[2-4] |bertoia|platner|aarnio|castiglioni|poulsen|starck|mouille|tom dixon|wassily|togo|wishbone|cesca|flowerpot|artichoke (lamp|pendant)|arco (lamp|floor)|tolomeo|atollo|akari|panthella|vp globe|ghost chair|tulip (chair|table)|womb chair|barcelona (chair|daybed)|diamond chair|ball chair|bubble chair|beat (light|pendant)|semi pendant|ph ?5|vitra|knoll|cassina|kartell|gubi|fritz hansen|carl hansen|moooi|tolix|muuto|ferm living|ligne roset|b&b italia)\b/i]
];
// Les objets du quotidien qui portent un de ces mots sans en être (21 décembre : le filtre fermait une sorbetière pour un
// « cosmétique », un pistolet à colle pour une « arme », un range-chaussures pour un « vêtement ») : leurs expressions
// sont retirées du nom avant le filtre. Ce qui reste est jugé comme avant : un set de couteaux avec son aiguiseur reste
// un set de couteaux.
const OBJETS_DU_QUOTIDIEN = [
  /\b(ice|whipped|sour) cream\b/gi, /\bcream (whippers?|dispensers?|chargers? holders?)\b/gi,
  /\b(glue|hot glue|massage|heat|spray|staple|stapler|water|bubble|foam|caulking|caulk|grease|paint|soldering|rivet|cleaning|wash|car wash|nail|label|price|squirt|toy) guns?\b/gi,
  /\b(knife|knives) (sharpeners?|blocks?|holders?|racks?|stands?|organi[sz]ers?|storage|magnets?|magnetic strips?)\b/gi, /\bsharpeners? for knives\b/gi,
  /\bshoes? (racks?|organi[sz]ers?|cabinets?|storage|shel(f|ves)|cleaners?|cleaning( kit)?|brush(es)?|stretchers?|trees?|horns?|bags?|covers?|dryers?|deodori[sz]ers?|box(es)?|stands?|holders?|polish)\b/gi,
  /\bboots? (trays?|dryers?|jacks?|racks?|shapers?|stands?|holders?|bags?)\b/gi, /\bcoats? (hangers?|racks?|hooks?|stands?|trees?)\b/gi,
  /\b(t-?shirts?|shirts?) (folding boards?|folders?|press(es)?|printers?|printing)\b/gi, /\bdress (forms?|mannequins?)\b/gi,
  /\b(bras?|underwear|socks?) (washing bags?|wash bags?|storage|organi[sz]ers?|drawers?|box(es)?|hangers?)\b/gi,
  /\b(pills?|medicines?|medications?) (organi[sz]ers?|box(es)?|cases?|dispensers?|cabinets?|holders?|containers?|reminders?)\b/gi,
  /\b(kitchen|meat|food|cooking|candy|bbq|grill|oven|fridge|refrigerator|aquarium|pool|room|indoor|outdoor|wine|milk|bath|baby bath|water|soil|garden|greenhouse) thermometers?\b/gi, /\bthermometers? hygrometers?\b/gi,
  /\b(coffee )?capsules? (holders?|organi[sz]ers?|drawers?|racks?|dispensers?|storage|stands?)\b/gi,
  /\b(lotion|shampoo|soap|cream|perfume|toothpaste) (dispensers?|bottles?|pumps?|atomi[sz]ers?|organi[sz]ers?|holders?|racks?|squeezers?)\b/gi,
  /\b(lipsticks?|nail polish|perfumes?) (holders?|organi[sz]ers?|racks?|cases?|display)\b/gi,
  /\bbatter(y|ies) (cases?|chargers?|storage|organi[sz]ers?|testers?|box(es)?|holders?)\b/gi
];
function interdit(nom) {
  let t = String(nom || '');
  OBJETS_DU_QUOTIDIEN.forEach((re) => { t = t.replace(re, ' '); });
  const x = INTERDITS.find(([, re]) => re.test(t));
  return x ? x[0] : null;
}

module.exports = { interdit, UNIVERS, GAMMES, POSITION, PAYS, TRIS, VUES, SELECTION_MAX, gammeDe, prixConseille, poidsDe, chiffrer, rayonsDe, filtres, chercher, detail, pageCj, lancer, selectionDe, garder, selection, nomsConnus, traductionAllumee, traduire, enAnglais, fichePourSelection };
