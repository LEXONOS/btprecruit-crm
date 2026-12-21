// CJ Dropshipping (API 2.0, developers.cjdropshipping.com) : le catalogue d'un grand fournisseur de dropshipping, avec
// ses vrais prix (en dollars) et ses vrais frais de port vers la France, entrepôt par entrepôt. Sami s'en sert quand le
// compte a branché sa clé CJ (gratuite : dans le compte CJ, l'app « API », puis « Add API »). La clé est chiffrée en base ; le jeton d'accès qu'elle
// donne est gardé dix jours (chiffré aussi).
//
// Depuis le 18 décembre 2026, ce fichier sait aussi passer une commande (documentation « 05. Shopping » relue ce
// jour-là) : créer la commande sans la payer (createOrderV2, payType 3 ; notre numéro sert de clé d'idempotence),
// la mettre au panier, confirmer, générer le paiement (le montant exact et son identifiant), payer avec le solde du
// compte CJ, la suivre. Ces fonctions ne décident rien : c'est l'approvisionnement (equipe/appro.js) qui ne paie que
// sur le clic de Louis, ou sur le mode automatique qu'il a lui-même allumé. Les commandes « bac à sable »
// (isSandbox 1) ne coûtent rien et ne partent jamais : elles servent à répéter toute la chaîne.
'use strict';
const SEC = require('../createurs/secret');
const { court, coupe, parallele } = require('../util');

const BASE = 'https://developers.cjdropshipping.com/api2.0/v1';
let FORCE = null;
function forcer(f) { FORCE = f; }
class ErreurCj extends Error { constructor(m, code, cj) { super(m); this.code = code || 'cj'; this.cj = cj == null ? null : cj; } }
// Les codes de CJ qui veulent dire « réessaie dans un instant » (une autre demande du compte est en cours, CJ occupé)
const OCCUPE = new Set([1006, 500, -98, 1600000]);

async function requete(methode, chemin, o) {
  o = o || {};
  const h = { Accept: 'application/json' };
  if (o.jeton) h['CJ-Access-Token'] = o.jeton;
  if (o.corps) h['Content-Type'] = 'application/json';
  let r;
  try { r = await (FORCE || fetch)(BASE + chemin, { method: methode, headers: h, body: o.corps ? JSON.stringify(o.corps) : undefined, signal: AbortSignal.timeout(o.delai || 15000) }); }
  catch (e) { throw new ErreurCj('CJ ne répond pas', 'injoignable'); }
  let d = {};
  try { d = await r.json(); } catch (e) { d = {}; }
  if (r.status === 401 || d.code === 1600001 || /token/i.test(String(d.message || '')) && d.result === false) throw new ErreurCj('CJ refuse le jeton : ' + court(d.message || 'HTTP ' + r.status, 160), 'jeton', d.code);
  if (r.status === 429 || d.code === 1600200) throw new ErreurCj('CJ limite les demandes : réessaie dans une minute', 'limite', d.code);
  if (OCCUPE.has(Number(d.code))) throw new ErreurCj('CJ est occupé : réessaie dans un instant', 'occupe', d.code);
  if (d.code === 1604000) throw new ErreurCj('Solde CJ insuffisant', 'solde', d.code);
  if (d.code === 1604001) throw new ErreurCj('CJ limite le paiement par solde sur ce compte : paie cette commande depuis Mon CJ', 'paiement_restreint', d.code);
  // (les opérations du panier répondent « success », les autres « result »)
  if (!r.ok || d.result === false || d.success === false || (d.code && d.code !== 200)) throw new ErreurCj('CJ : ' + court(d.message || ('HTTP ' + r.status), 240), 'refus', d.code);
  return d.data;
}

function cleDe(c) { const b = (c && c.secrets || {}).cj; return b ? SEC.dechiffrer(b, 'cj:' + c.id) : null; }
function branche(c) { return !!(c && (c.secrets || {}).cj); }
async function essayer(cle) {
  const k = String(cle || '').trim();
  if (!/^[A-Za-z0-9@._-]{20,200}$/.test(k)) return { erreur: 'Ce n\'est pas une clé API CJ : copie-la depuis la page API de ton compte CJ (colonne « API Key & MCP Token »).' };
  try { const d = await requete('POST', '/authentication/getAccessToken', { corps: { apiKey: k } }); return d && d.accessToken ? { cle: k, jeton: d.accessToken } : { erreur: 'CJ n\'a pas donné de jeton pour cette clé.' }; }
  catch (e) { return { erreur: e.message }; }
}
// Le jeton d'accès du compte (gardé dix jours dans la config de la tour, chiffré)
async function jeton(db, c, neuf) {
  const k = 'comptoir:cj:' + c.id;
  if (!neuf) {
    const r = await db.one('hq_config', { eq: { key: k } }).catch(() => null);
    const v = r && r.value;
    if (v && v.jeton && Date.now() - Date.parse(v.le) < 10 * 86400000) { const j = SEC.dechiffrer(v.jeton, 'cjjeton:' + c.id); if (j) return j; }
  }
  const cle = cleDe(c);
  if (!cle) throw new ErreurCj('Clé CJ absente ou à recoller (Réglages du Comptoir).', 'cle');
  const d = await requete('POST', '/authentication/getAccessToken', { corps: { apiKey: cle } });
  if (!d || !d.accessToken) throw new ErreurCj('CJ n\'a pas donné de jeton.', 'cle');
  await db.upsert('hq_config', { key: k, value: { jeton: SEC.chiffrer(d.accessToken, 'cjjeton:' + c.id), le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  return d.accessToken;
}
async function avecJeton(db, c, f) {
  try { return await f(await jeton(db, c)); }
  catch (e) { if (e.code !== 'jeton') throw e; return f(await jeton(db, c, true)); }
}

const nb = (x) => { const n = Number(String(x == null ? '' : x).split(/[-~ ]/)[0]); return Number.isFinite(n) && n > 0 ? n : null; };
// Les produits du catalogue pour un mot-clé (en anglais, comme le catalogue)
async function chercher(db, c, motCle, n) {
  return avecJeton(db, c, async (j) => {
    const q = new URLSearchParams({ keyWord: court(String(motCle || ''), 80), page: '1', size: String(Math.min(20, n || 8)) });
    const d = await requete('GET', '/product/listV2?' + q.toString(), { jeton: j });
    const liste = [].concat(...((d && d.content) || []).map((x) => x.productList || []));
    return liste.slice(0, n || 8).map((p) => ({ pid: String(p.id || p.pid || ''), nom: court(String(p.nameEn || p.productNameEn || ''), 160), sku: p.sku || p.spu || null, image: /^https:\/\//.test(p.bigImage || '') ? p.bigImage : null, prix_usd: nb(p.nowPrice || p.discountPrice || p.sellPrice), listes: Number(p.listedNum) || 0, stock_verifie: Number(p.totalVerifiedInventory || p.warehouseInventoryNum) || 0 })).filter((p) => p.pid && p.prix_usd);
  });
}
function stockDe(inv) {
  if (!Array.isArray(inv) || !inv.length) return null;
  const ns = inv.map((x) => Number(x.totalInventory != null ? x.totalInventory : (x.cjInventory != null || x.factoryInventory != null ? (Number(x.cjInventory) || 0) + (Number(x.factoryInventory) || 0) : NaN)));
  return ns.every((n) => Number.isFinite(n)) ? ns.reduce((a, n) => a + Math.max(0, n), 0) : null;
}
async function details(db, c, pid) {
  return avecJeton(db, c, async (j) => {
    const d = await requete('GET', '/product/query?pid=' + encodeURIComponent(pid), { jeton: j });
    const vs = (d && d.variants) || [];
    return { pid, nom: court(String((d && (d.productNameEn || d.nameEn)) || ''), 160), poids: grammes(d && d.productWeight), variantes: vs.slice(0, 60).map((v) => ({ vid: String(v.vid || ''), nom: court(String(v.variantNameEn || v.variantKey || ''), 80), prix_usd: nb(v.variantSellPrice), poids: grammes(v.variantWeight), pays: Array.from(new Set((v.inventories || []).filter((x) => Number(x.totalInventory || x.cjInventory || x.inventory || 1) > 0).map((x) => String(x.countryCode || '').toUpperCase()).filter(Boolean))),
      // le stock total, quand CJ le donne (null : inconnu, jamais pris pour une rupture)
      stock: stockDe(v.inventories) })).filter((v) => v.vid) };
  });
}
// (un identifiant de variante, ou les lignes d'une commande : [{ vid, quantity }])
async function port(db, c, vid, depuis, vers) {
  const produits = Array.isArray(vid) ? vid.map((l) => ({ quantity: Math.max(1, Math.round(Number(l.quantity) || 1)), vid: String(l.vid) })) : [{ quantity: 1, vid }];
  return avecJeton(db, c, async (j) => {
    const d = await requete('POST', '/logistic/freightCalculate', { jeton: j, corps: { startCountryCode: depuis || 'CN', endCountryCode: vers || 'FR', products: produits } });
    return (Array.isArray(d) ? d : []).map((x) => ({ nom: court(String(x.logisticName || ''), 60), prix_usd: Number(x.logisticPrice), delai: court(String(x.logisticAging || ''), 20) })).filter((x) => Number.isFinite(x.prix_usd)).sort((a, b) => a.prix_usd - b.prix_usd);
  });
}
const UE = new Set(['FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'PL', 'CZ', 'PT', 'AT', 'IE', 'SE', 'DK', 'FI', 'HU', 'RO', 'BG', 'GR', 'SK', 'SI', 'HR', 'LT', 'LV', 'EE', 'LU']);
const delaiJours = (s) => { const m = String(s || '').match(/(\d+)\s*[-~]\s*(\d+)/); if (m) return [Number(m[1]), Number(m[2])]; const n = String(s || '').match(/(\d+)/); return n ? [Number(n[1]), Number(n[1]) + 3] : [null, null]; };
// Les offres CJ pour un produit : les meilleurs résultats, leur première variante, le port le moins cher vers la France
// depuis la Chine et depuis un entrepôt européen quand il y a du stock
// La recherche CJ par mots-clés peut remonter un autre produit : on ne garde que ceux dont le nom reprend les mots
// du produit cherché (tous jusqu'à trois mots, les trois quarts au-delà), pour ne jamais comparer avec un autre produit.
const VIDES = new Set(['the', 'and', 'for', 'with', 'new', 'hot', 'sale', 'pcs', 'set', 'mini', 'portable', 'style', 'women', 'men', 'kids']);
const racine = (m) => m.replace(/ies$/, 'y').replace(/(?<!s)s$/, '');
function mots(t) { return Array.from(new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((m) => m.length >= 3 && !VIDES.has(m)).map(racine))); }
function pertinent(nom, motCle) {
  const cle = mots(motCle);
  if (!cle.length) return true;
  const n = new Set(mots(nom));
  const communs = cle.filter((m) => n.has(m)).length;
  return cle.length <= 3 ? communs === cle.length : communs / cle.length >= 0.75;
}
// L'adresse publique d'une fiche du catalogue
function urlFiche(nom, pid) { return 'https://cjdropshipping.com/product/' + (String(nom || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'produit') + '-p-' + encodeURIComponent(String(pid)) + '.html'; }
async function offres(db, c, motCle, change) {
  const prods = (await chercher(db, c, motCle, 12)).filter((p) => pertinent(p.nom, motCle));
  const out = [];
  await parallele(prods.slice(0, 3), 1, async (p) => {
    try {
      const det = await details(db, c, p.pid);
      const v = det.variantes[0];
      if (!v) return;
      const depuis = ['CN'].concat(v.pays.filter((x) => UE.has(x)).slice(0, 1));
      for (const d of depuis) {
        const opts = await port(db, c, v.vid, d, 'FR').catch(() => []);
        const o = opts[0];
        if (!o) continue;
        const [dmin, dmax] = delaiJours(o.delai);
        out.push({ fournisseur: 'CJ Dropshipping', plateforme: 'cj', nom: p.nom, url: urlFiche(p.nom, p.pid), image: p.image, pid: p.pid, vid: v.vid,
          prix_unitaire: Math.round((v.prix_usd || p.prix_usd) * change * 100) / 100, port_fr: Math.round(o.prix_usd * change * 100) / 100, devise: 'EUR', delai_min: dmin, delai_max: dmax,
          entrepot: d === 'CN' ? 'chine' : d === 'FR' ? 'france' : 'ue', transporteur: o.nom, ventes: p.listes, source: 'api', verifie: true });
      }
    } catch (e) { if (e.code === 'cle' || e.code === 'jeton') throw e; }
  });
  return out;
}

const usd = (x) => { const n = Number(x); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const texte = (x, n) => court(String(x == null ? '' : x).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim(), n);

/* ── le catalogue (03. Product) : parcourir, lire une fiche, connaître le stock ── */
// (documentation « Product List V2 », « Category List », « Product Details » et « Query inventory by product ID »,
// relue le 18 décembre 2026)
const HTTPS_IMAGE = /^https:\/\/[^\s"'<>]{8,400}$/;
// « 8.13-8.62 » ou « 9.95 » : le prix le plus bas et le plus haut, en dollars
function fourchette(x) {
  const ns = String(x == null ? '' : x).split(/[-~]| to /).map((t) => Number(String(t).replace(/[^0-9.]/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
  return ns.length ? [Math.min.apply(null, ns), Math.max.apply(null, ns)] : [null, null];
}
// une valeur que CJ rend tantôt en tableau, tantôt en texte JSON (« ["a","b"] »), tantôt seule
function enListe(x) {
  if (Array.isArray(x)) return x;
  if (typeof x === 'string' && x.trim().charAt(0) === '[') { try { const a = JSON.parse(x); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  return x == null || x === '' ? [] : [x];
}
// le texte lisible d'une description CJ (du HTML, souvent avec des images de tailles)
function texteDe(html, n) {
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', times: '×' };
  return coupe(String(html == null ? '' : html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/li|\/div|\/h[1-6]|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d))).replace(/&([a-z]+);/gi, (m, e) => (ent[e.toLowerCase()] != null ? ent[e.toLowerCase()] : ' '))
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(), n || 4000);
}
// Les rayons de CJ (trois niveaux) : les mêmes pour tout le monde, gardés sept jours dans la config de la tour
async function categories(db, c) {
  const k = 'comptoir:cj:categories';
  const r = await db.one('hq_config', { eq: { key: k } }).catch(() => null);
  if (r && r.value && Array.isArray(r.value.arbre) && r.value.arbre.length && Date.now() - Date.parse(r.value.le) < 7 * 86400000) return r.value.arbre;
  const d = await avecJeton(db, c, (j) => requete('GET', '/product/getCategory', { jeton: j, delai: 20000 }));
  const arbre = (Array.isArray(d) ? d : []).map((a) => ({
    nom: texte(a && a.categoryFirstName, 80),
    sous: [].concat((a && a.categoryFirstList) || []).map((b) => ({
      nom: texte(b && b.categorySecondName, 80),
      feuilles: [].concat((b && b.categorySecondList) || []).map((x) => ({ id: String((x && x.categoryId) || ''), nom: texte(x && x.categoryName, 80) })).filter((x) => /^[A-Za-z0-9-]{4,60}$/.test(x.id) && x.nom)
    })).filter((b) => b.nom && b.feuilles.length)
  })).filter((a) => a.nom && a.sous.length);
  if (arbre.length) await db.upsert('hq_config', { key: k, value: { arbre, le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' }).catch(() => null);
  return arbre;
}
// Un produit de la liste, tel que le catalogue le montre (les prix restent en dollars : la conversion se fait plus haut)
// un poids de CJ (« 300 », « 300.00-500.00 », 3651) : le plus lourd, en grammes
function grammes(x) {
  const t = String(x == null ? '' : x).match(/\d+(?:\.\d+)?/g);
  if (!t) return null;
  const v = Math.max.apply(null, t.map(Number));
  return v > 0 && v < 100000 ? Math.round(v) : null;
}
function vueProduit(p) {
  p = p || {};
  const [bas, haut] = fourchette(p.nowPrice || p.discountPrice || p.sellPrice);
  const [plein] = fourchette(p.sellPrice);
  const [dmin, dmax] = delaiJours(p.deliveryCycle);
  const n = (x) => { const v = Number(x); return Number.isFinite(v) && v >= 0 ? Math.round(v) : null; };
  return {
    pid: String(p.id || p.productId || p.pid || ''), nom: court(String(p.nameEn || p.productNameEn || ''), 160), sku: p.sku || p.spu || p.productSku || null,
    image: HTTPS_IMAGE.test(String(p.bigImage || '')) ? String(p.bigImage) : null, prix_usd: bas, prix_usd_max: haut, prix_plein_usd: plein && bas && plein > bas ? plein : null,
    listes: n(p.listedNum != null ? p.listedNum : p.listedShopNum), stock: n(p.warehouseInventoryNum), stock_verifie: n(p.totalVerifiedInventory),
    port_offert: Number(p.addMarkStatus) === 1, video: Number(p.isVideo) === 1, ce: p.hasCECertification == null ? null : Number(p.hasCECertification) === 1,
    preparation_min: dmin, preparation_max: dmax,
    rayon: { un: texte(p.oneCategoryName, 60) || null, deux: texte(p.twoCategoryName, 60) || null, trois: texte(p.threeCategoryName, 60) || null, id: p.categoryId ? String(p.categoryId) : null },
    fournisseur: texte(p.supplierName, 60) || null, cree_le: Number(p.createAt) > 0 ? new Date(Number(p.createAt)).toISOString() : null
  };
}
// L'ordre demandé à CJ : [orderBy, sort] (0 pertinence, 1 nombre de boutiques qui le vendent, 2 prix, 3 date, 4 stock)
const TRIS = { pertinence: [0, 'desc'], ventes: [1, 'desc'], prix_bas: [2, 'asc'], prix_haut: [2, 'desc'], recent: [3, 'desc'], stock: [4, 'desc'] };
// Une page du catalogue. f : mots (anglais), categorie (rayon de troisième niveau), pays (stock dans ce pays),
// prix_min, prix_max (dollars), drapeau (0 tendance, 1 nouveauté, 2 avec vidéo), ce, tri, page, taille
async function lister(db, c, f) {
  f = f || {};
  const page = Math.max(1, Math.min(250, Math.round(Number(f.page) || 1))), taille = Math.max(1, Math.min(60, Math.round(Number(f.taille) || 24)));
  const q = new URLSearchParams({ page: String(page), size: String(taille), features: 'enable_category' });
  if (f.mots) q.set('keyWord', court(String(f.mots).replace(/\s+/g, ' ').trim(), 120));
  if (f.categorie && /^[A-Za-z0-9-]{4,60}$/.test(String(f.categorie))) q.set('categoryId', String(f.categorie));
  if (f.pays && /^[A-Za-z]{2}$/.test(String(f.pays))) q.set('countryCode', String(f.pays).toUpperCase());
  if (Number(f.prix_min) > 0) q.set('startSellPrice', String(Math.round(Number(f.prix_min) * 100) / 100));
  if (Number(f.prix_max) > 0) q.set('endSellPrice', String(Math.round(Number(f.prix_max) * 100) / 100));
  if ([0, 1, 2].indexOf(Number(f.drapeau)) >= 0 && f.drapeau !== '' && f.drapeau != null) q.set('productFlag', String(Number(f.drapeau)));
  if (f.ce) q.set('hasCertification', '1');
  const t = TRIS[f.tri] || TRIS.pertinence;
  q.set('orderBy', String(t[0])); q.set('sort', t[1]);
  return avecJeton(db, c, async (j) => {
    const d = (await requete('GET', '/product/listV2?' + q.toString(), { jeton: j, delai: 20000 })) || {};
    // (la liste est rangée par groupes « productList » ; une ancienne forme rend les produits directement)
    const brut = [].concat(...[].concat(d.content || []).map((x) => (x && Array.isArray(x.productList) ? x.productList : (x && (x.id || x.productId) ? [x] : []))));
    const vus = new Set();
    const produits = brut.map(vueProduit).filter((p) => p.pid && p.image && p.prix_usd && !vus.has(p.pid) && vus.add(p.pid));
    const total = Math.max(produits.length, Math.round(Number(d.totalRecords) || 0));
    return { page, taille, total, pages: Math.max(1, Math.min(250, Math.round(Number(d.totalPages) || Math.ceil(total / taille) || 1))), produits };
  });
}
// La fiche complète d'un produit : ses photos, sa description, ses variantes
async function fiche(db, c, pid) {
  pid = String(pid || '').trim();
  if (!/^[A-Za-z0-9-]{4,60}$/.test(pid)) throw new ErreurCj('Ce n\'est pas une fiche CJ.', 'refus');
  return avecJeton(db, c, async (j) => {
    // (un refus de CJ sur une fiche précise : elle a été retirée du catalogue)
    let d = await requete('GET', '/product/query?pid=' + encodeURIComponent(pid), { jeton: j, delai: 20000 }).catch((e) => { if (e.code === 'refus') throw new ErreurCj('CJ ne propose plus ce produit.', 'disparu', e.cj); throw e; });
    if (d && Array.isArray(d.list)) d = d.list[0];
    if (!d || !(d.productNameEn || d.nameEn)) throw new ErreurCj('CJ ne propose plus ce produit.', 'disparu');
    const images = Array.from(new Set([d.bigImage].concat(enListe(d.productImageSet), enListe(d.productImage)).map((u) => String(u || '')).filter((u) => HTTPS_IMAGE.test(u)))).slice(0, 14);
    const variantes = [].concat(d.variants || []).slice(0, 80).map((v) => {
      const [prix] = fourchette(v.variantSellPrice), [conseil] = fourchette(v.variantSugSellPrice);
      const mm = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
      return { vid: String(v.vid || ''), nom: court(String(v.variantKey || v.variantNameEn || ''), 80), sku: v.variantSku || null, image: HTTPS_IMAGE.test(String(v.variantImage || '')) ? String(v.variantImage) : null,
        prix_usd: prix, conseil_usd: conseil, poids: grammes(v.variantWeight), dimensions: mm(v.variantLength) && mm(v.variantWidth) && mm(v.variantHeight) ? [mm(v.variantLength), mm(v.variantWidth), mm(v.variantHeight)] : null,
        pays: Array.from(new Set((v.inventories || []).filter((x) => Number(x.totalInventory || x.cjInventory || x.inventory || 1) > 0).map((x) => String(x.countryCode || '').toUpperCase()).filter(Boolean))), stock: stockDe(v.inventories) };
    }).filter((v) => v.vid);
    const [bas, haut] = fourchette(d.sellPrice), [cBas, cHaut] = fourchette(d.suggestSellPrice);
    const prixVar = variantes.map((v) => v.prix_usd).filter((n) => n > 0);
    return {
      pid, nom: court(String(d.productNameEn || d.nameEn || ''), 160), sku: d.productSku || d.sku || null, images, description: texteDe(d.description, 4000),
      rayon: texte(String(d.categoryName || '').replace(/\s*[>/]\s*/g, ' › '), 160) || null, rayon_id: d.categoryId ? String(d.categoryId) : null,
      poids: grammes(d.productWeight), matieres: enListe(d.materialNameEnSet || d.materialNameEn).map((x) => texte(x, 40)).filter(Boolean).slice(0, 6),
      emballage: enListe(d.packingNameEnSet || d.packingNameEn).map((x) => texte(x, 40)).filter(Boolean).slice(0, 4), nature: enListe(d.productProEnSet || d.productProEn).map((x) => texte(x, 40)).filter(Boolean).slice(0, 4),
      options: texte(String(d.productKeyEn || ''), 80) || null, prix_usd: prixVar.length ? Math.min.apply(null, prixVar) : bas, prix_usd_max: prixVar.length ? Math.max.apply(null, prixVar) : haut, conseil_usd: cBas, conseil_usd_max: cHaut,
      listes: Number(d.listedNum) >= 0 ? Math.round(Number(d.listedNum)) : null, fournisseur: texte(d.supplierName, 60) || null, port_offert: Number(d.addMarkStatus) === 1, douane: texte(d.entryNameEn, 80) || null, code_douane: texte(d.entryCode, 20) || null,
      videos: enListe(d.productVideo).map(String).filter(Boolean).length, variantes, url: urlFiche(d.productNameEn || d.nameEn, pid)
    };
  });
}
// Le stock d'un produit, entrepôt par entrepôt (et par variante)
async function stockParPays(db, c, pid) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('GET', '/product/stock/getInventoryByPid?pid=' + encodeURIComponent(String(pid)), { jeton: j, delai: 15000 })) || {};
    const pays = [].concat(d.inventories || []).map((x) => ({ code: String((x && x.countryCode) || '').toUpperCase(), nom: texte(x && (x.areaEn || x.countryNameEn), 40), total: Math.max(0, Math.round(Number(x && x.totalInventoryNum) || 0)), cj: Math.max(0, Math.round(Number(x && x.cjInventoryNum) || 0)) })).filter((x) => /^[A-Z]{2}$/.test(x.code)).sort((a, b) => b.total - a.total);
    const variantes = {};
    [].concat(d.variantInventories || []).forEach((v) => { if (v && v.vid) variantes[String(v.vid)] = [].concat(v.inventory || []).map((x) => ({ code: String((x && x.countryCode) || '').toUpperCase(), total: Math.max(0, Math.round(Number(x && x.totalInventory) || 0)) })).filter((x) => /^[A-Z]{2}$/.test(x.code)); });
    return { pays, variantes };
  });
}
// Les offres CJ pour CE produit précis (celui que Louis a choisi dans le catalogue) : sa première variante, le port le
// moins cher vers la France depuis la Chine et depuis un entrepôt européen qui l'a en stock
async function offresDe(db, c, pid, change) {
  const det = await details(db, c, pid);
  const v = det.variantes[0];
  if (!v) return [];
  let pays = v.pays || [];
  if (!pays.length) {
    try { const s = await stockParPays(db, c, pid); pays = ((s.variantes[v.vid] || []).filter((x) => x.total > 0).map((x) => x.code)); if (!pays.length) pays = s.pays.filter((x) => x.total > 0).map((x) => x.code); }
    catch (e) { if (e.code === 'cle' || e.code === 'jeton') throw e; }
  }
  const depuis = ['CN'].concat(pays.filter((x) => UE.has(x)).sort((a, b) => (a === 'FR' ? -1 : b === 'FR' ? 1 : 0)).slice(0, 1));
  const out = [];
  for (const d of depuis) {
    const o = (await port(db, c, v.vid, d, 'FR').catch((e) => { if (e.code === 'cle' || e.code === 'jeton') throw e; return []; }))[0];
    if (!o) continue;
    const [dmin, dmax] = delaiJours(o.delai);
    out.push({ fournisseur: 'CJ Dropshipping', plateforme: 'cj', nom: det.nom, url: urlFiche(det.nom, pid), image: null, pid: String(pid), vid: v.vid,
      prix_unitaire: Math.round((v.prix_usd || 0) * change * 100) / 100, port_fr: Math.round(o.prix_usd * change * 100) / 100, devise: 'EUR', delai_min: dmin, delai_max: dmax,
      entrepot: d === 'CN' ? 'chine' : d === 'FR' ? 'france' : 'ue', depuis: d, transporteur: o.nom, ventes: null, source: 'api', verifie: true, exacte: true });
  }
  return out;
}

/* ── les commandes (05. Shopping) ── */
// Le nom du pays en anglais, comme CJ le demande à côté de son code
function paysEn(code) { try { return new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }).of(String(code || '').toUpperCase()) || ''; } catch (e) { return ''; } }
function vueCommande(d) {
  d = d || {};
  const https = (u) => (/^https:\/\/[^\s<>"]{4,300}$/.test(String(u || '')) ? String(u) : '');
  return { orderId: d.orderId ? String(d.orderId) : null, code: d.cjOrderId || d.cjOrderCode ? String(d.cjOrderId || d.cjOrderCode) : null, numero: d.orderNum || d.orderNumber || null, statut: String(d.orderStatus || '').toUpperCase() || null, sous_statut: d.subStatus || null,
    suivi: texte(d.trackNumber, 64) || null, transporteur: texte(d.trackingProvider || d.logisticName, 50) || null, suivi_url: https(d.trackingUrl), logistique: texte(d.logisticName, 50) || null,
    montant_usd: usd(d.orderAmount), produits_usd: usd(d.productAmount), port_usd: usd(d.postageAmount), bac_a_sable: Number(d.isSandbox) === 1, paye_le: d.paymentDate || null };
}
// Créer la commande, sans la payer (payType 3). Renvoyer le même numéro rend la commande déjà créée.
async function creerCommande(db, c, o) {
  const corps = {
    orderNumber: texte(o.numero, 100), shippingCountryCode: String(o.pays || '').toUpperCase(), shippingCountry: paysEn(o.pays), shippingProvince: texte(o.region, 50) || undefined, shippingCity: texte(o.ville, 50),
    shippingZip: texte(o.cp, 20) || undefined, shippingCustomerName: texte(o.nom, 50), shippingAddress: texte(o.ligne1, 500), shippingAddress2: texte(o.ligne2, 500) || undefined,
    shippingPhone: String(o.telephone || '').replace(/[^0-9+]/g, '').slice(0, 20) || undefined, logisticName: texte(o.logistique, 50), fromCountryCode: String(o.depuis || 'CN').toUpperCase(),
    payType: 3, isSandbox: o.bac_a_sable ? 1 : 0, products: (o.lignes || []).map((l) => ({ vid: String(l.vid), quantity: Math.max(1, Math.round(Number(l.quantite) || 1)) }))
  };
  if (o.ioss && o.ioss.type) { corps.iossType = o.ioss.type; if (o.ioss.type === 2 && o.ioss.numero) corps.iossNumber = texte(o.ioss.numero, 12); }
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/shopping/order/createOrderV2', { jeton: j, corps, delai: 30000 })) || {};
    const raisons = [].concat(d.interceptOrderReasons || []).map((x) => texte(typeof x === 'string' ? x : (x && (x.message || x.simpleTip || x.completeTip || x.reason || JSON.stringify(x))), 200)).filter(Boolean);
    return { orderId: d.orderId ? String(d.orderId) : null, envoi: d.shipmentOrderId ? String(d.shipmentOrderId) : null, statut: String(d.orderStatus || '').toUpperCase() || null,
      produits_usd: usd(d.productAmount), port_usd: usd(d.postageAmount), ioss_usd: usd((Number(d.iossAmount) || 0) + (Number(d.iossTaxHandlingFee) || 0)), montant_usd: usd(d.actualPayment != null ? d.actualPayment : d.orderAmount),
      logistique_manque: d.logisticsMiss === true, intercepte: raisons };
  });
}
async function detailCommande(db, c, id) {
  return avecJeton(db, c, async (j) => vueCommande(await requete('GET', '/shopping/order/getOrderDetail?orderId=' + encodeURIComponent(String(id)), { jeton: j, delai: 20000 })));
}
// Mettre au panier, confirmer, générer le paiement : trois demandes, une à la fois par compte (CJ le demande)
const refus = (liste) => [].concat(liste || []).map((x) => [].concat((x && x.interceptReason) || []).map((y) => texte(y && (y.simpleTip || y.completeTip), 200)).filter(Boolean).join(' ; ')).filter(Boolean);
async function auPanier(db, c, codes) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/shopping/order/addCart', { jeton: j, corps: { cjOrderIdList: codes }, delai: 30000 })) || {};
    return { ajoutes: [].concat(d.addSuccessOrders || []).map(String), refus: refus(d.interceptOrders) };
  });
}
async function confirmerPanier(db, c, codes) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/shopping/order/addCartConfirm', { jeton: j, corps: { cjOrderIdList: codes }, delai: 65000 })) || {};
    return { ok: Number(d.result) === 0 && !!d.shipmentsId, envoi: d.shipmentsId ? String(d.shipmentsId) : null, resultat: Number(d.result), refus: refus(d.interceptOrders) };
  });
}
async function genererPaiement(db, c, envoi) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/shopping/order/saveGenerateParentOrder', { jeton: j, corps: { shipmentOrderId: envoi }, delai: 65000 })) || {};
    return { ok: Number(d.result) === 0 && !!d.payId, paiement: d.payId ? String(d.payId) : null, montant_usd: usd(d.orderMoney), expire: d.payExpireTime || null, resultat: Number(d.result), refus: refus(d.interceptOrders) };
  });
}
// LE paiement : débite le solde du compte CJ. Jamais appelé sans le clic de Louis ou son mode automatique.
async function payer(db, c, envoi, paiement) {
  return avecJeton(db, c, async (j) => { await requete('POST', '/shopping/pay/payBalanceV2', { jeton: j, corps: { shipmentOrderId: envoi, payId: paiement }, delai: 45000 }); return true; });
}
async function solde(db, c) {
  return avecJeton(db, c, async (j) => { const d = (await requete('GET', '/shopping/pay/getBalance', { jeton: j })) || {}; return { usd: usd(d.amount), bloque_usd: usd(d.freezeAmount) || 0 }; });
}
// (seulement tant qu'elle n'est ni confirmée ni payée)
async function supprimerCommande(db, c, orderId) {
  return avecJeton(db, c, async (j) => { await requete('DELETE', '/shopping/order/deleteOrder?orderId=' + encodeURIComponent(String(orderId)), { jeton: j }); return true; });
}
// Le bac à sable : payer, faire avancer et donner un numéro de suivi à une commande d'essai (rien de réel ne se passe)
async function bacPayer(db, c, orderId) { return avecJeton(db, c, async (j) => { await requete('POST', '/shopping/sandbox/simulatePay', { jeton: j, corps: { orderId: String(orderId) } }); return true; }); }
async function bacStatut(db, c, orderId, statut) { return avecJeton(db, c, async (j) => { await requete('POST', '/shopping/sandbox/updateStatus', { jeton: j, corps: { orderId: String(orderId), targetStatus: statut } }); return true; }); }
async function bacSuivi(db, c, orderId, numero) { return avecJeton(db, c, async (j) => { await requete('POST', '/shopping/sandbox/updateTrackNumber', { jeton: j, corps: { orderId: String(orderId), trackNumber: texte(numero, 64) } }); return true; }); }

/* ── les réclamations (« disputes » chez CJ) : un produit abîmé, manquant, faux, jamais arrivé ──
   Elles ne s'ouvrent par l'API que sur les commandes créées par l'API (les nôtres). CJ propose ses raisons et ce qu'il
   accepte (remboursement, renvoi), avec les montants plafonds ; son support répond dans le fil de la réclamation. */
const STATUTS_RECLAMATION = { 100: 'En attente de traitement', 200: 'En cours d\'examen', 300: 'Examen financier', 400: 'En suspens', 500: 'Attend ta confirmation', 510: 'Remboursement du fournisseur en examen', 520: 'En attente de paiement', 530: 'Paiement en cours', 540: 'En arbitrage', 600: 'Terminée', 700: 'Annulée', 800: 'Arbitrage annulé' };
const ISSUES = { 1: 'remboursement', 2: 'renvoi', 3: 'refus' };
const ligneReclamation = (x) => ({ ligne: x.lineItemId != null ? String(x.lineItemId) : null, pid: x.cjProductId ? String(x.cjProductId) : null, vid: x.cjVariantId ? String(x.cjVariantId) : null, possible: x.canChoose !== false,
  prix_usd: usd(x.price), quantite: Math.max(0, Math.round(Number(x.quantity) || 0)), nom: texte(x.cjProductName, 160), image: /^https:\/\//.test(String(x.cjImage || '')) ? String(x.cjImage) : null, sku: texte(x.sku, 60) || null });
async function reclamationProduits(db, c, orderId) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('GET', '/disputes/disputeProducts?orderId=' + encodeURIComponent(String(orderId)), { jeton: j })) || {};
    return { orderId: d.orderId ? String(d.orderId) : String(orderId), numero: d.orderNumber || null, produits: [].concat(d.productInfoList || []).map(ligneReclamation) };
  });
}
async function reclamationConditions(db, c, orderId, lignes) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/disputes/disputeConfirmInfo', { jeton: j, corps: { orderId: String(orderId), productInfoList: lignes.map((l) => ({ lineItemId: l.ligne || undefined, quantity: l.quantite, price: l.prix_usd })) } })) || {};
    return {
      issues: [].concat(d.expectResultOptionList || []).map(Number).filter((x) => x === 1 || x === 2),
      max: { produits: usd(d.maxProductPrice), port: usd(d.maxPostage), ioss: usd(d.maxIossTaxAmount), ioss_frais: usd(d.maxIossHandTaxAmount), total: usd(d.maxAmount) },
      raisons: [].concat(d.disputeReasonList || []).map((x) => ({ id: Number(x && x.disputeReasonId), nom: texte(x && x.reasonName, 120) })).filter((x) => Number.isInteger(x.id) && x.nom),
      produits: [].concat(d.productInfoList || []).map(ligneReclamation)
    };
  });
}
async function reclamationCreer(db, c, o) {
  return avecJeton(db, c, async (j) => {
    await requete('POST', '/disputes/create', { jeton: j, delai: 30000, corps: { businessDisputeId: texte(o.reference, 100), orderId: String(o.orderId), disputeReasonId: Number(o.raison), expectType: Number(o.issue), refundType: o.vers === 'plateforme' ? 2 : 1,
      messageText: texte(o.message, 500), imageUrl: (o.images || []).slice(0, 10), videoUrl: (o.videos || []).slice(0, 3), productInfoList: (o.lignes || []).map((l) => ({ lineItemId: l.ligne || undefined, quantity: l.quantite, price: l.prix_usd })) } });
    return true;
  });
}
async function reclamationAnnuler(db, c, orderId, id) {
  return avecJeton(db, c, async (j) => { await requete('POST', '/disputes/cancel', { jeton: j, corps: { orderId: String(orderId), disputeId: String(id) } }); return true; });
}
const vueReclamation = (x) => ({ id: x.disputeId != null ? String(x.disputeId) : (x.id != null ? String(x.id) : null), statut: Number(x.status) || null, statut_nom: STATUTS_RECLAMATION[Number(x.status)] || String(x.status || ''),
  raison: texte(x.disputeReason, 160) || null, rembourse_usd: usd(x.refundMoney != null ? x.refundMoney : x.money), renvoi_usd: usd(x.replacementAmount), renvoi_commande: texte(x.resendOrderCode, 60) || null,
  issue: ISSUES[Number(x.finallyDeal)] || null, cree_le: Number(x.createDate) ? new Date(Number(x.createDate)).toISOString() : null, maj_le: Number(x.updateDate) ? new Date(Number(x.updateDate)).toISOString() : null });
async function reclamations(db, c, orderId) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('GET', '/disputes/getDisputeList?' + new URLSearchParams({ orderId: String(orderId), pageNum: '1', pageSize: '10' }).toString(), { jeton: j })) || {};
    return [].concat(d.list || []).map(vueReclamation);
  });
}
async function reclamationMessages(db, c, id) {
  return avecJeton(db, c, async (j) => {
    const d = (await requete('POST', '/disputes/getDisputeMessages', { jeton: j, corps: { disputeId: String(id), pageNum: 1, pageSize: 50 } })) || {};
    return [].concat(d.list || []).map((x) => ({ id: x.messageId != null ? String(x.messageId) : null, de: Number(x.userType) === 2 ? 'cj' : 'moi', le: Number(x.createDate) ? new Date(Number(x.createDate)).toISOString() : null,
      texte: texte(x.message, 2000), images: [].concat(x.imageUrl || []).filter((u) => /^https:\/\//.test(String(u))).slice(0, 10), videos: [].concat(x.videoUrl || []).filter((u) => /^https:\/\//.test(String(u))).slice(0, 3) }));
  });
}
// Répondre dans le fil (une réponse ne se rejoue pas à l'aveugle : relire le fil avant de réessayer)
async function reclamationRepondre(db, c, id, message, images) {
  return avecJeton(db, c, async (j) => { await requete('POST', '/disputes/reply', { jeton: j, delai: 30000, corps: { disputeId: String(id), messageText: texte(message, 500), imageUrl: (images || []).slice(0, 10) } }); return true; });
}
// Une pièce jointe : CJ la copie depuis une adresse publique (un lien signé de notre stockage) et rend son adresse à lui
async function reclamationFichier(db, c, url) {
  return avecJeton(db, c, async (j) => { const d = (await requete('POST', '/disputes/uploadFile', { jeton: j, delai: 130000, corps: { fileUrl: String(url).slice(0, 2000) } })) || {}; return { url: /^https:\/\//.test(String(d.url || '')) ? String(d.url) : null, type: d.fileType || null }; });
}

/* ── la recherche d'un produit absent du catalogue (« sourcing », documentation « 03. Product », section 5, relue le
   21 décembre 2026) : CJ cherche le produit chez ses usines (1688, Taobao) et l'ajoute à son catalogue, en général
   sous 24 heures. Le nom et une image sont obligatoires, chaque texte fait 200 caractères au plus ; le lien d'une page
   (AliExpress, 1688, Taobao) aide beaucoup. Gratuit, mais limité par jour selon le niveau du compte CJ (5 à 50). ── */
const OK_SOURCING = '3', ECHEC_SOURCING = '5';
async function sourcer(db, c, o) {
  o = o || {};
  const t = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, 200);
  const corps = { productName: t(o.nom), productImage: t(o.image), acceptSimilar: o.similaire === false ? 0 : 1 };
  if (o.lien) corps.productUrl = t(o.lien);
  if (o.remarque) corps.remark = t(o.remarque);
  if (Number(o.prix_usd) > 0) corps.price = Math.round(Number(o.prix_usd) * 100) / 100;
  if (o.reference) corps.thirdProductId = t(o.reference);
  if (!corps.productName || !/^https:\/\//.test(corps.productImage)) throw new ErreurCj('Il faut le nom du produit et une image (une adresse https).', 'refus');
  return avecJeton(db, c, async (j) => {
    const d = await requete('POST', '/product/sourcing/create', { jeton: j, corps });
    const id = d && (d.cjSourcingId || d.sourceId);
    if (!id) throw new ErreurCj('CJ n\'a pas donné de numéro de recherche.', 'refus');
    return { id: String(id), resultat: d.result != null ? court(String(d.result), 200) : null };
  });
}
// Où en sont ces recherches (100 au plus par appel ; une recherche inconnue de CJ n'est pas rendue)
async function sourcings(db, c, ids) {
  const liste = Array.from(new Set((ids || []).map(String).filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)))).slice(0, 100);
  if (!liste.length) return [];
  return avecJeton(db, c, async (j) => {
    const q = new URLSearchParams();
    liste.forEach((x) => q.append('sourceIds', x));
    let d;
    try { d = await requete('GET', '/product/sourcing/queryList?' + q.toString(), { jeton: j }); }
    catch (e) { if (e.code === 'refus') return []; throw e; }
    return (Array.isArray(d) ? d : []).map((x) => ({
      id: String(x.sourceId || ''), numero: x.sourceNumber ? String(x.sourceNumber) : null, statut: String(x.sourceStatus == null ? '' : x.sourceStatus),
      statut_texte: x.sourceStatusStr ? court(String(x.sourceStatusStr), 80) : null, pid: x.cjProductId ? String(x.cjProductId) : null, sku: x.cjVariantSku ? String(x.cjVariantSku) : null,
      raison: x.failReasonStr ? court(String(x.failReasonStr), 200) : null,
      etat: String(x.sourceStatus) === OK_SOURCING ? 'trouve' : String(x.sourceStatus) === ECHEC_SOURCING ? 'echec' : 'en_cours'
    })).filter((x) => x.id);
  });
}

module.exports = { sourcer, sourcings, OK_SOURCING, ECHEC_SOURCING, STATUTS_RECLAMATION, ISSUES, reclamationProduits, reclamationConditions, reclamationCreer, reclamationAnnuler, reclamations, reclamationMessages, reclamationRepondre, reclamationFichier, essayer, branche, cleDe, jeton, chercher, details, port, offres, pertinent, forcer, ErreurCj, BASE, delaiJours, UE,
  categories, lister, fiche, stockParPays, offresDe, vueProduit, fourchette, texteDe, TRIS, grammes,
  creerCommande, detailCommande, auPanier, confirmerPanier, genererPaiement, payer, solde, supprimerCommande, bacPayer, bacStatut, bacSuivi, paysEn, vueCommande, urlFiche, stockDe };
