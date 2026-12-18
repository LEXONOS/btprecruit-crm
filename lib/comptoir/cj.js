// CJ Dropshipping (API 2.0, developers.cjdropshipping.com) : le catalogue d'un grand fournisseur de dropshipping, avec
// ses vrais prix (en dollars) et ses vrais frais de port vers la France, entrepôt par entrepôt. Sami s'en sert quand le
// compte a branché sa clé CJ (gratuite : CJ, Authorization, API). La clé est chiffrée en base ; le jeton d'accès qu'elle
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
const { court, parallele } = require('../util');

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
  if (!/^[A-Za-z0-9@._-]{20,200}$/.test(k)) return { erreur: 'Ce n\'est pas une clé API CJ (Mon CJ, Authorization, API, colonne API Key).' };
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
    return { pid, nom: court(String((d && (d.productNameEn || d.nameEn)) || ''), 160), poids: Number(d && d.productWeight) || null, variantes: vs.slice(0, 60).map((v) => ({ vid: String(v.vid || ''), nom: court(String(v.variantNameEn || v.variantKey || ''), 80), prix_usd: nb(v.variantSellPrice), poids: Number(v.variantWeight) || null, pays: Array.from(new Set((v.inventories || []).filter((x) => Number(x.totalInventory || x.cjInventory || x.inventory || 1) > 0).map((x) => String(x.countryCode || '').toUpperCase()).filter(Boolean))),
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

/* ── les commandes (05. Shopping) ── */
const usd = (x) => { const n = Number(x); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const texte = (x, n) => court(String(x == null ? '' : x).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim(), n);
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

module.exports = { essayer, branche, cleDe, jeton, chercher, details, port, offres, pertinent, forcer, ErreurCj, BASE, delaiJours, UE,
  creerCommande, detailCommande, auPanier, confirmerPanier, genererPaiement, payer, solde, supprimerCommande, bacPayer, bacStatut, bacSuivi, paysEn, vueCommande, urlFiche, stockDe };
