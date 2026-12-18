// Binance, pour la Bourse. Deux portes :
// - les données publiques (bougies, carnet, règles de la bourse) : data-api.binance.vision, l'adresse que Binance
//   réserve aux données de marché, puis api.binance.com si elle ne répond pas. Aucune clé.
// - le compte de Louis (le mode réel seulement) : solde, ordres, permissions de la clé. Requêtes signées, et la tour
//   refuse une clé qui peut retirer de l'argent : elle n'a besoin que de lire et de trader au comptant. Deux sortes de
//   clés : Ed25519 « auto-générée » (la tour fabrique la paire, Binance ne reçoit que la clé publique, la clé privée
//   reste chiffrée dans la tour ; c'est la seule que Binance laisse trader sans liste d'adresses IP, et la tour tourne
//   chez Vercel, dont les adresses changent), ou HMAC « générée par le système » (avec son secret, limitée à des IP).
// Les fonctions de la tour tournent à Paris (cdg1) : Binance y répond.
'use strict';
const crypto = require('crypto');

const BASES = ['https://data-api.binance.vision', 'https://api.binance.com'];
const BASE_COMPTE = 'https://api.binance.com';
const H = 3600000;
let decalage = 0;   // l'écart entre notre horloge et celle de Binance (les requêtes signées l'exigent à la seconde près)

class ErreurBinance extends Error {
  constructor(message, code, statut) { super(message); this.code = code; this.statut = statut; }
}
// Les erreurs de Binance, dites en clair
const MOTS = {
  '-1013': 'ordre refusé par les règles de la paire (montant ou quantité trop petits)',
  '-1021': 'horloge décalée avec Binance',
  '-1100': 'paramètre refusé par Binance',
  '-2010': 'ordre refusé par Binance (solde insuffisant ou paire fermée à ce compte)',
  '-2011': 'ordre introuvable chez Binance (déjà exécuté ou annulé)',
  '-2013': 'ordre introuvable chez Binance',
  '-2014': 'clé API mal formée',
  '-2015': 'clé API refusée (mauvaise clé, adresse IP non autorisée, ou permission manquante)',
  '-1003': 'trop de requêtes vers Binance : on ralentit',
  '-1022': 'signature refusée : le secret de la clé ne correspond pas'
};
function dire(code, msg) { return MOTS[String(code)] || ('Binance : ' + String(msg || 'erreur inconnue').slice(0, 160)); }

async function lire(url, opts) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout((opts && opts.delai) || 10000) }, opts || {}));
  const txt = await r.text();
  let d = null;
  try { d = txt ? JSON.parse(txt) : null; } catch (e) { d = null; }
  if (!r.ok) {
    const code = d && d.code;
    throw new ErreurBinance(d && d.code != null ? dire(code, d.msg) : 'Binance a répondu ' + r.status, code, r.status);
  }
  return d;
}
// une donnée publique : la première adresse qui répond
async function publique(chemin, params) {
  const q = new URLSearchParams(params || {}).toString();
  let derniere = null;
  for (const b of BASES) {
    try { return await lire(b + chemin + (q ? '?' + q : '')); } catch (e) { derniere = e; if (e.statut && e.statut < 500 && e.statut !== 451 && e.statut !== 403 && e.statut !== 429) throw e; }
  }
  throw derniere || new ErreurBinance('Binance ne répond pas');
}

/* ── les données publiques ── */
// les bougies : { t, o, h, l, c, v, qv, tb } (t : ouverture en ms) ; seulement les bougies terminées si fermees
async function bougies(symbole, intervalle, o) {
  o = o || {};
  const p = { symbol: symbole, interval: intervalle, limit: String(Math.min(1000, o.limite || 500)) };
  if (o.depuis) p.startTime = String(o.depuis);
  if (o.jusqu) p.endTime = String(o.jusqu);
  const d = await publique('/api/v3/klines', p);
  const duree = { '1m': 60000, '5m': 300000, '15m': 900000, '1h': H, '4h': 4 * H, '1d': 24 * H }[intervalle] || H;
  const maintenant = Date.now() + decalage;
  return (d || []).map((x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5], qv: +x[7], tb: +x[9], duree }))
    .filter((x) => !o.fermees || x.t + duree <= maintenant);
}
// beaucoup de bougies (le banc d'essai) : n bougies d'une heure, ou de 5 minutes pour le sprint, par paquets de 1000,
// du plus ancien au plus récent
async function historique(symbole, n, intervalle) {
  const iv = intervalle || '1h';
  const d = { '1m': 60000, '5m': 300000, '15m': 900000, '1h': H, '4h': 4 * H }[iv] || H;
  const fin = Math.floor((Date.now() + decalage) / d) * d;
  let depuis = fin - n * d;
  const out = [];
  while (depuis < fin) {
    const lot = await bougies(symbole, iv, { depuis, limite: 1000, fermees: true });
    if (!lot.length) break;
    lot.forEach((b) => { if (!out.length || b.t > out[out.length - 1].t) out.push(b); });
    depuis = lot[lot.length - 1].t + d;
    if (lot.length < 1000) break;
  }
  return out;
}
// les règles de chaque paire : pas de quantité, minimum, pas de prix, montant minimum, types d'ordres
async function regles(symboles) {
  const d = await publique('/api/v3/exchangeInfo', { symbols: JSON.stringify(symboles) });
  const out = {};
  ((d && d.symbols) || []).forEach((s) => {
    const f = Object.fromEntries((s.filters || []).map((x) => [x.filterType, x]));
    const lot = f.MARKET_LOT_SIZE && Number(f.MARKET_LOT_SIZE.stepSize) > 0 ? f.MARKET_LOT_SIZE : f.LOT_SIZE || {};
    const n = f.NOTIONAL || f.MIN_NOTIONAL || {};
    out[s.symbol] = {
      statut: s.status, base: s.baseAsset, cotation: s.quoteAsset, types: s.orderTypes || [],
      pas_qte: Number((f.LOT_SIZE || {}).stepSize) || Number(lot.stepSize) || 0, qte_min: Number((f.LOT_SIZE || {}).minQty) || 0,
      pas_prix: Number((f.PRICE_FILTER || {}).tickSize) || 0, notional_min: Number(n.minNotional) || 5, maj: Date.now()
    };
  });
  return out;
}
// le meilleur prix acheteur et vendeur de chaque paire
async function carnet(symboles) {
  const d = await publique('/api/v3/ticker/bookTicker', { symbols: JSON.stringify(symboles) });
  const out = {};
  (Array.isArray(d) ? d : [d]).forEach((x) => { if (x && x.symbol) out[x.symbol] = { bid: +x.bidPrice, ask: +x.askPrice }; });
  return out;
}
// la variation sur 24 h et le volume (la bande des cours)
async function jour(symboles) {
  const d = await publique('/api/v3/ticker/24hr', { symbols: JSON.stringify(symboles), type: 'MINI' });
  const out = {};
  (Array.isArray(d) ? d : [d]).forEach((x) => { if (x && x.symbol) out[x.symbol] = { prix: +x.lastPrice, ouverture: +x.openPrice, haut: +x.highPrice, bas: +x.lowPrice, volume: +x.quoteVolume }; });
  return out;
}
async function synchroniser() {
  const d = await publique('/api/v3/time');
  if (d && d.serverTime) decalage = d.serverTime - Date.now();
  return decalage;
}

/* ── le compte (mode réel) ── */
// la signature d'une requête : Ed25519 avec la clé privée de la tour (en base64), ou HMAC-SHA256 avec le secret (hex)
function signer(cle, charge) {
  if (cle.prive) return crypto.sign(null, Buffer.from(charge), crypto.createPrivateKey(cle.prive)).toString('base64');
  return crypto.createHmac('sha256', cle.secret).update(charge).digest('hex');
}
// une paire Ed25519 neuve : la clé publique (à coller sur Binance) et la clé privée (qui ne quitte jamais la tour)
function paireEd25519() {
  const k = crypto.generateKeyPairSync('ed25519');
  return { publique: k.publicKey.export({ type: 'spki', format: 'pem' }), prive: k.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}
// cle : { cle, prive } (Ed25519) ou { cle, secret } (HMAC)
async function signee(cle, methode, chemin, params) {
  if (!cle || !cle.cle || !(cle.prive || cle.secret)) throw new ErreurBinance('clé Binance absente');
  const essai = async () => {
    const charge = new URLSearchParams(Object.assign({}, params || {}, { timestamp: String(Date.now() + decalage), recvWindow: '10000' })).toString();
    return lire(BASE_COMPTE + chemin + '?' + charge + '&signature=' + encodeURIComponent(signer(cle, charge)), { method: methode, headers: { 'X-MBX-APIKEY': cle.cle }, delai: 15000 });
  };
  try { return await essai(); } catch (e) {
    if (String(e.code) === '-1021') { await synchroniser(); return essai(); }
    throw e;
  }
}
async function compte(cle) {
  const d = await signee(cle, 'GET', '/api/v3/account', { omitZeroBalances: 'true' });
  const soldes = {};
  ((d && d.balances) || []).forEach((b) => { soldes[b.asset] = { libre: +b.free, bloque: +b.locked }; });
  return { trading: !!(d && d.canTrade), permissions: (d && d.permissions) || [], soldes };
}
// ce que la clé a le droit de faire : la tour exige « lire » et « trader au comptant », et refuse « retirer »
async function permissions(cle) {
  const d = await signee(cle, 'GET', '/sapi/v1/account/apiRestrictions', {});
  return {
    lecture: !!d.enableReading, comptant: !!d.enableSpotAndMarginTrading, retrait: !!d.enableWithdrawals, transfert: !!d.enableInternalTransfer,
    marge: !!d.enableMargin, futures: !!d.enableFutures, ip: !!d.ipRestrict, expire: d.tradingAuthorityExpirationTime || null
  };
}
function verdict(p) {
  if (p.retrait) return 'Cette clé peut retirer de l\'argent : la tour la refuse. Crée une clé sans « Enable Withdrawals ».';
  if (!p.comptant) return 'Cette clé ne peut pas trader : coche « Enable Spot & Margin Trading » sur la clé.';
  if (!p.lecture) return 'Cette clé ne peut pas lire le compte : coche « Enable Reading ».';
  return null;
}
// un ordre exécuté : le prix moyen, la quantité nette reçue, les frais en euros
function lireExecution(o, regle, prixBnb) {
  const qte = +o.executedQty || 0, quote = +o.cummulativeQuoteQty || 0;
  const prix = qte > 0 ? quote / qte : 0;
  let fraisBase = 0, fraisQuote = 0, fraisEur = 0;
  (o.fills || []).forEach((f) => {
    const c = +f.commission || 0;
    if (f.commissionAsset === regle.base) { fraisBase += c; fraisEur += c * (+f.price || prix); }
    else if (f.commissionAsset === regle.cotation) { fraisQuote += c; fraisEur += c; }
    else if (f.commissionAsset === 'BNB') fraisEur += c * (prixBnb || 0);
  });
  return { id: o.orderId, client: o.clientOrderId, statut: o.status, prix, quantite_brute: qte, quote, frais_base: fraisBase, frais_quote: fraisQuote, frais: fraisEur, le: o.transactTime || o.updateTime || Date.now() };
}
async function acheter(cle, symbole, montant, client) {
  return signee(cle, 'POST', '/api/v3/order', { symbol: symbole, side: 'BUY', type: 'MARKET', quoteOrderQty: String(montant), newClientOrderId: client, newOrderRespType: 'FULL' });
}
async function vendre(cle, symbole, quantite, client) {
  return signee(cle, 'POST', '/api/v3/order', { symbol: symbole, side: 'SELL', type: 'MARKET', quantity: String(quantite), newClientOrderId: client, newOrderRespType: 'FULL' });
}
// le stop posé chez Binance : il vend même si la tour ne passe plus
async function poserStop(cle, symbole, quantite, prixStop, regle, client) {
  const p = { symbol: symbole, side: 'SELL', quantity: String(quantite), stopPrice: String(prixStop), newClientOrderId: client };
  if ((regle.types || []).indexOf('STOP_LOSS') >= 0) Object.assign(p, { type: 'STOP_LOSS' });
  else Object.assign(p, { type: 'STOP_LOSS_LIMIT', timeInForce: 'GTC', price: String(Number((prixStop * 0.99).toFixed(decimalesDe(regle.pas_prix)))) });
  return signee(cle, 'POST', '/api/v3/order', p);
}
async function annuler(cle, symbole, id) { return signee(cle, 'DELETE', '/api/v3/order', { symbol: symbole, orderId: String(id) }); }
async function ordre(cle, symbole, id) { return signee(cle, 'GET', '/api/v3/order', { symbol: symbole, orderId: String(id) }); }
async function executions(cle, symbole, id) { return signee(cle, 'GET', '/api/v3/myTrades', { symbol: symbole, orderId: String(id) }); }
function decimalesDe(pas) { const s = String(pas); if (/e-/.test(s)) return Number(s.split('e-')[1]); const d = s.split('.')[1]; return d ? d.replace(/0+$/, '').length : 0; }

module.exports = { ErreurBinance, bougies, historique, regles, carnet, jour, synchroniser, compte, permissions, verdict, lireExecution, acheter, vendre, poserStop, annuler, ordre, executions, dire, signer, paireEd25519, BASES };
