// CJ Dropshipping (API 2.0, developers.cjdropshipping.com) : le catalogue d'un grand fournisseur de dropshipping, avec
// ses vrais prix (en dollars) et ses vrais frais de port vers la France, entrepôt par entrepôt. Sami s'en sert quand le
// compte a branché sa clé CJ (gratuite : CJ, Authorization, API). La clé est chiffrée en base ; le jeton d'accès qu'elle
// donne est gardé dix jours (chiffré aussi). Rien n'est commandé ici : seulement des recherches et des devis de port.
'use strict';
const SEC = require('../createurs/secret');
const { court, parallele } = require('../util');

const BASE = 'https://developers.cjdropshipping.com/api2.0/v1';
let FORCE = null;
function forcer(f) { FORCE = f; }
class ErreurCj extends Error { constructor(m, code) { super(m); this.code = code || 'cj'; } }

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
  if (r.status === 401 || d.code === 1600001 || /token/i.test(String(d.message || '')) && d.result === false) throw new ErreurCj('CJ refuse le jeton : ' + court(d.message || 'HTTP ' + r.status, 160), 'jeton');
  if (r.status === 429 || d.code === 1600200) throw new ErreurCj('CJ limite les demandes : réessaie dans une minute', 'limite');
  if (!r.ok || d.result === false || (d.code && d.code !== 200)) throw new ErreurCj('CJ : ' + court(d.message || ('HTTP ' + r.status), 200), 'refus');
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
async function details(db, c, pid) {
  return avecJeton(db, c, async (j) => {
    const d = await requete('GET', '/product/query?pid=' + encodeURIComponent(pid), { jeton: j });
    const vs = (d && d.variants) || [];
    return { pid, nom: court(String((d && (d.productNameEn || d.nameEn)) || ''), 160), poids: Number(d && d.productWeight) || null, variantes: vs.slice(0, 20).map((v) => ({ vid: String(v.vid || ''), nom: court(String(v.variantNameEn || v.variantKey || ''), 80), prix_usd: nb(v.variantSellPrice), poids: Number(v.variantWeight) || null, pays: Array.from(new Set((v.inventories || []).filter((x) => Number(x.totalInventory || x.cjInventory || x.inventory || 1) > 0).map((x) => String(x.countryCode || '').toUpperCase()).filter(Boolean))) })).filter((v) => v.vid) };
  });
}
async function port(db, c, vid, depuis, vers) {
  return avecJeton(db, c, async (j) => {
    const d = await requete('POST', '/logistic/freightCalculate', { jeton: j, corps: { startCountryCode: depuis || 'CN', endCountryCode: vers || 'FR', products: [{ quantity: 1, vid }] } });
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
        out.push({ fournisseur: 'CJ Dropshipping', plateforme: 'cj', nom: p.nom, url: 'https://cjdropshipping.com/product/' + (String(p.nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'produit') + '-p-' + p.pid + '.html', image: p.image, pid: p.pid, vid: v.vid,
          prix_unitaire: Math.round((v.prix_usd || p.prix_usd) * change * 100) / 100, port_fr: Math.round(o.prix_usd * change * 100) / 100, devise: 'EUR', delai_min: dmin, delai_max: dmax,
          entrepot: d === 'CN' ? 'chine' : d === 'FR' ? 'france' : 'ue', transporteur: o.nom, ventes: p.listes, source: 'api', verifie: true });
      }
    } catch (e) { if (e.code === 'cle' || e.code === 'jeton') throw e; }
  });
  return out;
}

module.exports = { essayer, branche, cleDe, jeton, chercher, details, port, offres, pertinent, forcer, ErreurCj, BASE, delaiJours };
