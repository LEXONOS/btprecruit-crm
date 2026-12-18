// La Bourse sans réseau : les indicateurs, la taille d'une position au centime près (minimum de Binance, frais,
// réserve), les intérêts composés (ce qui est gagné grossit la position suivante), les niveaux du stop, le banc
// d'essai ; puis une salle entière à travers l'API, avec un Binance simulé qui vérifie les signatures : ouverture en
// simulation, passages heure par heure, une clé qui peut retirer refusée, une bonne clé chiffrée, le passage au réel,
// un vrai achat avec son stop posé chez Binance, le stop exécuté par Binance, « tout vendre », la ville. Et les portes :
// une autre origine, un autre compte, le cron sans secret.
// Lance : node test/bourse.js
'use strict';
process.env.HQ_LOCAL = '1';
process.env.CRON_SECRET = 'cron-secret-de-test-assez-long-pour-servir-de-cle-0123456789';
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_STUDIO_CLE;

const assert = require('assert');
const crypto = require('crypto');
const H = 3600000;
// l'horloge du test : la salle vit heure par heure sans attendre
let HORLOGE = Date.UTC(2026, 9, 1, 0, 7);
Date.now = () => HORLOGE;

const DB = require('../lib/db');
const db = DB.memory();
DB.forcer(db);
const A = require('../lib/acces');
A.rythme(0);
const I = require('../lib/bourse/indicateurs');
const R = require('../lib/bourse/risque');
const MO = require('../lib/bourse/moteur');
const BANC = require('../lib/bourse/banc');
const BN = require('../lib/bourse/binance');
const P = require('../lib/bourse/passage');
const K = require('../lib/bourse');
const VILLE = require('../lib/bourse/ville');
const W = require('../lib/world');
const bourse = require('../api/bourse');

let OK = 0;
function vrai(c, m) { assert.ok(c, m); OK++; }
function egal(a, b, m) { assert.deepStrictEqual(a, b, m); OK++; }
const proche = (a, b, eps, m) => vrai(Math.abs(a - b) <= eps, m + ' (' + a + ' au lieu de ' + b + ')');

/* ── le marché simulé : huit paires qui montent régulièrement, avec du bruit ── */
const REGLES = { BTCEUR: ['BTC', 0.00001, 0.01, 5, 60000], ETHEUR: ['ETH', 0.0001, 0.01, 5, 2500], SOLEUR: ['SOL', 0.001, 0.01, 5, 120], XRPEUR: ['XRP', 0.1, 0.0001, 5, 0.5],
  BNBEUR: ['BNB', 0.001, 0.1, 5, 500], ADAEUR: ['ADA', 0.1, 0.0001, 5, 0.4], LINKEUR: ['LINK', 0.01, 0.001, 5, 12], DOGEEUR: ['DOGE', 1, 0.00001, 1, 0.12] };
const DEBUT = Math.floor(HORLOGE / H) * H - 1200 * H, N = 1200 + 600;
const SERIES = {};
Object.keys(REGLES).forEach((p, k) => {
  let s = 1000 + k * 77;
  const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  let c = REGLES[p][4];
  SERIES[p] = [];
  for (let i = 0; i < N; i++) {
    const o = c;
    c = o * Math.exp(0.0011 + (r() - 0.5) * 0.008 + 0.0025 * Math.sin(i / 9 + k));
    const h = Math.max(o, c) * (1 + r() * 0.003), l = Math.min(o, c) * (1 - r() * 0.003), v = 100 + r() * 50;
    SERIES[p].push({ t: DEBUT + i * H, o, h, l, c, v, qv: v * c, tb: v * (0.56 + r() * 0.08) });
  }
});
const CHOC = {};   // une chute forcée : { paire: { depuis, k } }
const POUSSEE = {}; // une poussée de volume sur les minutes : { paire: { depuis, jusqu } } (acheteurs pressés à 90 %)
const facteur = (p, t) => (CHOC[p] && t >= CHOC[p].depuis ? CHOC[p].k : 1);
function heureDe(p, t) { const i = Math.floor((t - DEBUT) / H); return SERIES[p][Math.max(0, Math.min(N - 1, i))]; }
function prix(p, t) { const b = heureDe(p, t), f = ((t - DEBUT) % H) / H; return (b.o + (b.c - b.o) * f) * facteur(p, t); }
const fmt = (b, d) => [b.t, String(b.o), String(b.h), String(b.l), String(b.c), String(b.v), b.t + d - 1, String(b.qv), 0, String(b.tb)];
// une cascade sur les bougies de 5 minutes en dollars (la chasse de Diane) : { SOLUSDT: { debut, prix } }
const CASCADE = {};
// o, c, h, l (en fraction du prix de départ), volume, volume des acheteurs pressés : six bougies de chute, le plus bas,
// la bougie de rebond, puis la reprise qui touche l'objectif (la moitié de la chute)
const FORME = [[1, 0.985, 1.0015, 0.984, 10, 2], [0.985, 0.97, 0.9865, 0.969, 10, 2], [0.97, 0.955, 0.9715, 0.954, 10, 2], [0.955, 0.94, 0.9565, 0.939, 10, 2],
  [0.94, 0.925, 0.9415, 0.924, 10, 2], [0.925, 0.91, 0.9265, 0.909, 10, 2], [0.91, 0.905, 0.911, 0.895, 15, 4], [0.905, 0.912, 0.913, 0.9, 6, 4],
  [0.912, 0.93, 0.931, 0.911, 5, 3.5], [0.93, 0.95, 0.952, 0.929, 5, 3.5]];
function bougie5(sE, s, t0) {
  const cs = CASCADE[s];
  if (cs && t0 >= cs.debut) {
    const j = Math.round((t0 - cs.debut) / 300000), f = FORME[Math.min(j, FORME.length - 1)], P = cs.prix;
    if (j < FORME.length) return { t: t0, o: P * f[0], c: P * f[1], h: P * f[2], l: P * f[3], v: f[4], qv: f[4] * P, tb: f[5] };
    return { t: t0, o: P * 0.95, c: P * 0.95, h: P * 0.9505, l: P * 0.9495, v: 1, qv: P, tb: 0.5 };
  }
  const a = prix(sE, t0), z = prix(sE, Math.min(t0 + 299999, HORLOGE));
  return { t: t0, o: a, h: Math.max(a, z) * 1.0004, l: Math.min(a, z) * 0.9996, c: z, v: 1, qv: z, tb: 0.5 };
}

/* ── Binance simulé : données publiques, et le compte (signatures HMAC vérifiées) ── */
const CLES = {};          // clé API -> { publique (Ed25519) ou secret (HMAC), retrait }
const SOLDES = { EUR: { libre: 50, bloque: 0 } };
const ORDRES = new Map();
const APPELS = [];
let NUM = 5000;
const solde = (a) => (SOLDES[a] = SOLDES[a] || { libre: 0, bloque: 0 });
const rep = (statut, d) => ({ ok: statut < 400, status: statut, text: async () => JSON.stringify(d), json: async () => d });
const refus = (code, msg) => rep(400, { code, msg });
/* ── la veille simulée : flux RSS, annonces, peur et avidité, calendrier, dérivés ; et Claude simulé ── */
const IA = { appels: [], verdict: { decision: 'passer', taille: 1, confiance: 64, pour: 'Élan fort sur 3 jours (E2).', contre: 'Piratage récent dans l\'écosystème (A2).', raison: 'Je passe : trop de risques d\'actualité.', principes: ['A2', 'E2', 'ZZ9'] }, point: null, panne: false };
const rssDe = (titres) => '<?xml version="1.0"?><rss><channel>' + titres.map((x) => '<item><title><![CDATA[' + x[0] + ']]></title><link>https://news.test/' + encodeURIComponent(x[0]) + '/' + Math.floor(HORLOGE / H) + '?utm_source=rss</link><pubDate>' + new Date(HORLOGE - x[1] * 60000).toUTCString() + '</pubDate></item>').join('') + '</channel></rss>';
const FLUX_FIGES = new Set();
function veilleSimulee(u) {
  const h = u.hostname;
  if (FLUX_FIGES.has(h)) return { ok: true, status: 200, text: async () => rssDe([['Un vieux titre sur Bitcoin', 60 * 24 * 10], ['Un autre, encore plus vieux', 60 * 24 * 40]]) };
  if (/coindesk|theblock|dlnews|substack|cointelegraph|decrypt|thedefiant/.test(h)) return { ok: true, status: 200, text: async () => rssDe([['Hackers drain $40M from Solana DeFi protocol', 30], ['Bitcoin ETF inflows hit record high as BTC climbs', 50], ['Ether reclaims No. 2 spot as Bitcoin slips', 600]]) };
  if (h === 'www.binance.com') return rep(200, { code: '000000', data: { catalogs: [{ catalogId: Number(u.searchParams.get('catalogId')), articles: Number(u.searchParams.get('catalogId')) === 48 ? [{ id: 1, code: 'abc123', title: 'Binance Will List Foo (FOO) with Seed Tag Applied', releaseDate: HORLOGE - 3600000 }] : [{ id: 2, code: 'def456', title: 'Binance Will Delist ADA, ZIL on 2026-10-15', releaseDate: HORLOGE - 7200000 }] }] } });
  if (h === 'api.alternative.me') return rep(200, { data: [{ value: '12', value_classification: 'Extreme Fear', timestamp: String(Math.floor(HORLOGE / 1000)) }, { value: '15', value_classification: 'Extreme Fear', timestamp: '1' }] });
  if (h === 'nfs.faireconomy.media') return rep(200, [{ title: 'CPI m/m', country: 'USD', date: new Date(HORLOGE + 3 * 3600000).toISOString(), impact: 'High', forecast: '0.3%', previous: '0.2%' }, { title: 'German Ifo', country: 'EUR', date: new Date(HORLOGE).toISOString(), impact: 'High' }]);
  if (h === 'fapi.binance.com') {
    const s = u.searchParams.get('symbol');
    if (u.pathname === '/fapi/v1/premiumIndex') return rep(200, ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map((x, k) => ({ symbol: x, markPrice: '50000', lastFundingRate: String(0.0001 * (k + 1)), nextFundingTime: HORLOGE + H })));
    if (u.pathname === '/futures/data/openInterestHist') return rep(200, [{ symbol: s, sumOpenInterestValue: '1000000' }, { symbol: s, sumOpenInterestValue: '1100000' }]);
    if (u.pathname === '/futures/data/globalLongShortAccountRatio') return rep(200, [{ symbol: s, longShortRatio: '2.4', longAccount: '0.706' }]);
    if (u.pathname === '/futures/data/takerlongshortRatio') return rep(200, [{ buySellRatio: '1.10' }, { buySellRatio: '0.90' }]);
    return rep(404, { code: -1 });
  }
  return null;
}
function claudeSimule(o) {
  const b = JSON.parse(o.body);
  IA.appels.push(b);
  if (IA.panne) return rep(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
  const outil = b.tool_choice && b.tool_choice.name;
  const entree = outil === 'point' ? (IA.point || { lecture: 'Marché haussier, peur extrême à 12 : je reste attentive au piratage sur Solana.', humeur: 'neutre', a_surveiller: ['Inflation américaine dans 3 h'], positions: [], principes: ['A1'] }) : IA.verdict;
  const premier = IA.appels.length === 1;
  return rep(200, { id: 'msg_test', model: b.model, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_1', name: outil, input: entree }], usage: { input_tokens: 2600, output_tokens: 320, cache_creation_input_tokens: premier ? 6500 : 0, cache_read_input_tokens: premier ? 0 : 6500 } });
}

global.fetch = async function (url, o) {
  const u = new URL(String(url)), q = u.searchParams, m = (o && o.method) || 'GET';
  if (u.hostname === 'api.anthropic.com') return claudeSimule(o);
  const vs = veilleSimulee(u);
  if (vs) return vs;
  if (!/binance/.test(u.hostname)) throw new Error('réseau interdit pendant le test : ' + u.hostname);
  const t = HORLOGE;
  const syms = q.get('symbols') ? JSON.parse(q.get('symbols')) : [q.get('symbol')];
  // public
  if (u.pathname === '/api/v3/exchangeInfo') return rep(200, { symbols: syms.filter((s) => REGLES[s]).map((s) => ({ symbol: s, status: 'TRADING', baseAsset: REGLES[s][0], quoteAsset: 'EUR', orderTypes: ['LIMIT', 'MARKET', 'STOP_LOSS', 'STOP_LOSS_LIMIT'],
    filters: [{ filterType: 'LOT_SIZE', minQty: String(REGLES[s][1]), stepSize: String(REGLES[s][1]) }, { filterType: 'PRICE_FILTER', tickSize: String(REGLES[s][2]) }, { filterType: 'NOTIONAL', minNotional: String(REGLES[s][3]), applyMinToMarket: true }] })) });
  if (u.pathname === '/api/v3/ticker/bookTicker') return rep(200, syms.filter((s) => SERIES[s]).map((s) => { const c = prix(s, t); return { symbol: s, bidPrice: String(c * 0.9998), askPrice: String(c * 1.0002) }; }));
  if (u.pathname === '/api/v3/time') return rep(200, { serverTime: t });
  if (u.pathname === '/api/v3/klines') {
    const s = q.get('symbol'), iv = q.get('interval'), lim = Number(q.get('limit') || 500), depuis = Number(q.get('startTime') || 0);
    if (iv === '5m' && /USDT$/.test(s)) {
      const sE = s.replace(/USDT$/, 'EUR');
      if (!SERIES[sE]) return rep(400, { code: -1121, msg: 'Invalid symbol.' });
      const fin = Math.floor(t / 300000) * 300000;
      const d0 = depuis ? Math.floor(depuis / 300000) * 300000 : fin - (lim - 1) * 300000;
      const out = [];
      for (let t0 = d0; t0 <= t && out.length < lim; t0 += 300000) out.push(fmt(bougie5(sE, s, t0), 300000));
      return rep(200, out);
    }
    if (!SERIES[s]) return rep(400, { code: -1121, msg: 'Invalid symbol.' });
    if (iv === '5m') {
      const fin = Math.floor(t / 300000) * 300000;
      const d0 = depuis ? Math.floor(depuis / 300000) * 300000 : fin - (lim - 1) * 300000;
      const out = [];
      for (let t0 = Math.max(d0, DEBUT); t0 + 300000 <= t && out.length < lim; t0 += 300000) out.push(fmt(bougie5(s, s, t0), 300000));
      return rep(200, out);
    }
    if (iv === '1h') {
      const out = SERIES[s].filter((b) => b.t + H <= t && b.t >= depuis).map((b) => { const f = facteur(s, b.t); return Object.assign({}, b, { o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f }); });
      return rep(200, (depuis ? out.slice(0, lim) : out.slice(-lim)).map((b) => fmt(b, H)));
    }
    if (iv === '1m') {
      const out = [];
      // sans startTime, Binance rend les dernières minutes (la minute en cours comprise)
      const d0 = depuis ? Math.max(Math.floor(depuis / 60000) * 60000, t - 16 * H) : Math.floor(t / 60000) * 60000 - (lim - 1) * 60000;
      for (let m0 = d0; m0 <= t && out.length < lim; m0 += 60000) {
        if (depuis && m0 + 60000 > t) break;
        const a = prix(s, m0), z = prix(s, Math.min(m0 + 59999, t));
        const pp = POUSSEE[s] && m0 >= POUSSEE[s].depuis && m0 < POUSSEE[s].jusqu;
        out.push(fmt({ t: m0, o: a, h: Math.max(a, z), l: Math.min(a, z), c: z, v: pp ? 12 : 1, qv: z, tb: pp ? 11 : 0.5 }, 60000));
      }
      return rep(200, out);
    }
  }
  // signé : la clé, l'horodatage, et la signature recalculée avec le secret
  const k = (o && o.headers && o.headers['X-MBX-APIKEY']) || '';
  const cle = CLES[k];
  if (!cle) return rep(401, { code: -2015, msg: 'Invalid API-key, IP, or permissions for action.' });
  const charge = u.search.slice(1).replace(/&signature=[^&]*$/, ''), sig = q.get('signature') || '';
  const juste = cle.publique ? crypto.verify(null, Buffer.from(charge), cle.publique, Buffer.from(sig, 'base64')) : sig === crypto.createHmac('sha256', cle.secret).update(charge).digest('hex');
  if (!juste) return rep(400, { code: -1022, msg: 'Signature for this request is not valid.' });
  if (!(Math.abs(Number(q.get('timestamp')) - t) < 10000)) return rep(400, { code: -1021, msg: 'Timestamp outside recvWindow.' });
  APPELS.push(m + ' ' + u.pathname + (q.get('type') ? ' ' + q.get('type') : '') + (q.get('side') ? ' ' + q.get('side') : ''));
  if (u.pathname === '/sapi/v1/account/apiRestrictions') return rep(200, { enableReading: true, enableSpotAndMarginTrading: true, enableWithdrawals: !!cle.retrait, enableInternalTransfer: false, enableMargin: false, enableFutures: false, ipRestrict: false });
  if (u.pathname === '/api/v3/account') return rep(200, { canTrade: true, permissions: ['SPOT'], balances: Object.keys(SOLDES).map((a) => ({ asset: a, free: String(SOLDES[a].libre), locked: String(SOLDES[a].bloque) })) });
  if (u.pathname === '/api/v3/myTrades') { const od = ORDRES.get(Number(q.get('orderId'))); return rep(200, od && od.fills ? od.fills : []); }
  if (u.pathname === '/api/v3/order') {
    const s = q.get('symbol'), base = (REGLES[s] || [])[0];
    if (m === 'GET' || m === 'DELETE') {
      const od = ORDRES.get(Number(q.get('orderId')));
      if (!od) return refus(-2013, 'Order does not exist.');
      // un stop en attente se déclenche quand le prix vendeur passe dessous
      if (od.status === 'NEW' && od.type === 'STOP_LOSS' && prix(s, t) * 0.9998 <= od.stopPrice) {
        const px = od.stopPrice * 0.999, quote = od.qty * px, frais = quote * 0.001;
        solde(base).bloque -= od.qty; solde('EUR').libre += quote - frais;
        Object.assign(od, { status: 'FILLED', executedQty: String(od.qty), cummulativeQuoteQty: String(quote), fills: [{ price: String(px), qty: String(od.qty), quoteQty: String(quote), commission: String(frais), commissionAsset: 'EUR' }] });
      }
      if (m === 'GET') return rep(200, { orderId: od.orderId, status: od.status, type: od.type, executedQty: od.executedQty || '0' });
      if (od.status !== 'NEW') return refus(-2011, 'Unknown order sent.');
      od.status = 'CANCELED'; solde(base).bloque -= od.qty; solde(base).libre += od.qty;
      return rep(200, { orderId: od.orderId, status: 'CANCELED' });
    }
    const type = q.get('type'), side = q.get('side'), id = ++NUM;
    if (type === 'MARKET' && side === 'BUY') {
      const montant = Number(q.get('quoteOrderQty')), px = prix(s, t) * 1.0002;
      if (montant > solde('EUR').libre + 1e-9) return refus(-2010, 'Account has insufficient balance for requested action.');
      const qte = R.arrondiBas(montant / px, REGLES[s][1]), quote = qte * px, frais = qte * 0.001;
      solde('EUR').libre -= quote; solde(base).libre += qte - frais;
      const od = { orderId: id, clientOrderId: q.get('newClientOrderId'), symbol: s, type, side, status: 'FILLED', executedQty: String(qte), cummulativeQuoteQty: String(quote), transactTime: t, fills: [{ price: String(px), qty: String(qte), commission: String(frais), commissionAsset: base }] };
      ORDRES.set(id, od); return rep(200, od);
    }
    if (type === 'MARKET' && side === 'SELL') {
      const qte = Number(q.get('quantity')), px = prix(s, t) * 0.9998;
      if (qte > solde(base).libre + 1e-12) return refus(-2010, 'Account has insufficient balance for requested action.');
      const quote = qte * px, frais = quote * 0.001;
      solde(base).libre -= qte; solde('EUR').libre += quote - frais;
      const od = { orderId: id, clientOrderId: q.get('newClientOrderId'), symbol: s, type, side, status: 'FILLED', executedQty: String(qte), cummulativeQuoteQty: String(quote), transactTime: t, fills: [{ price: String(px), qty: String(qte), commission: String(frais), commissionAsset: 'EUR' }] };
      ORDRES.set(id, od); return rep(200, od);
    }
    if (type === 'STOP_LOSS' && side === 'SELL') {
      const qte = Number(q.get('quantity'));
      if (qte > solde(base).libre + 1e-12) return refus(-2010, 'Account has insufficient balance for requested action.');
      solde(base).libre -= qte; solde(base).bloque += qte;
      const od = { orderId: id, symbol: s, type, side, status: 'NEW', qty: qte, stopPrice: Number(q.get('stopPrice')) };
      ORDRES.set(id, od); return rep(200, { orderId: id, status: 'NEW' });
    }
  }
  return rep(404, { code: -1, msg: 'non simulé : ' + m + ' ' + u.pathname });
};

/* ── la porte de l'API, comme Vercel l'appelle ── */
let COOKIE = null;
async function api(methode, corps, opts) {
  opts = opts || {};
  const headers = { host: 'tour.test', 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605.1', 'x-real-ip': '81.1.2.3' };
  if (methode === 'POST') { headers.origin = opts.origine || 'https://tour.test'; headers['content-type'] = 'application/json'; }
  const ck = opts.cookie !== undefined ? opts.cookie : COOKIE;
  if (ck) headers.cookie = '__Host-studio=' + ck;
  if (opts.auth) headers.authorization = opts.auth;
  const req = { method: methode, headers, query: methode === 'GET' ? corps : undefined, body: methode === 'POST' ? corps : undefined, url: '/api/bourse' };
  let code = 0, txt = '', cookies = [];
  const entetes = {};
  const res = { setHeader(k, v) { entetes[k.toLowerCase()] = v; if (k === 'Set-Cookie') cookies = [].concat(v); }, getHeader(k) { return k === 'Set-Cookie' ? cookies : entetes[k.toLowerCase()]; }, end(t) { txt = t; }, set statusCode(c) { code = c; }, get statusCode() { return code; } };
  await bourse(req, res);
  const c = cookies.map((x) => /^__Host-studio=([^;]*)/.exec(x)).filter(Boolean).pop();
  if (c && opts.garder !== false) COOKIE = c[1] || null;
  return { code, d: /json/.test(entetes['content-type'] || '') ? JSON.parse(txt || '{}') : {}, txt };
}
async function compte(identifiant, prenom, mdp, reglages) {
  const c = (await db.insert('hq_createurs', { identifiant, prenom, statut: 'active', mdp: await A.hacher(mdp), gen: 0, reglages: reglages || {}, secrets: {}, couts: {}, journal: [] }))[0];
  return db.one('hq_createurs', { eq: { id: c.id } });
}
const salleDe = async (c) => db.one('hq_bourse', { eq: { createur_id: c.id } });
// une heure qui passe : le cron fait un passage toutes les 5 minutes, on n'en garde qu'un par quart d'heure
async function avancer(c, heures) {
  for (let i = 0; i < heures * 4; i++) { HORLOGE += 15 * 60000; await P.salle(db, await salleDe(c), {}); }
}

(async function () {
  /* 1. les indicateurs */
  const montee = Array.from({ length: 60 }, (x, i) => 100 + i);
  vrai(I.rsi(montee, 14).slice(-1)[0] > 99, 'RSI d\'une série qui ne fait que monter : 100');
  proche(I.ema([2, 2, 2, 2, 2, 2], 3).slice(-1)[0], 2, 1e-9, 'la moyenne d\'une série plate est la série');
  const ind = I.preparer(SERIES.BTCEUR.slice(0, 600));
  vrai(ind.atr[599] > 0 && ind.h4.fin[599] >= 0, 'l\'ATR et les bougies de 4 h se calculent');
  vrai(ind.h4.fin.every((k, i) => k < 0 || (k + 1) * 4 <= i + 1), 'une bougie de 4 h n\'est utilisée qu\'une fois terminée (pas de regard vers le futur)');

  /* 2. la taille d'une position, au centime : 10 € de capital, BTC à 60 000 €, stop à 2,2 % */
  const rg = { pas_qte: 0.00001, qte_min: 0.00001, pas_prix: 0.01, notional_min: 5 };
  const t1 = R.taille({ profil: 'equilibre', capital: 10, caisse: 10, prix: 60000, distance: 0.022, regles: rg });
  vrai(t1.montant >= 5 && t1.montant <= 9.8, 'la position tient entre le minimum de Binance et le plafond (' + t1.montant + ' €)');
  proche(t1.quantite, R.arrondiBas(t1.quantite, 0.00001), 1e-12, 'la quantité suit le pas de la paire');
  vrai(t1.risque_eur <= 10 * 0.02 * 1.01, 'au plus 2 % du capital risqués au stop (' + t1.risque_eur + ' €)');
  const t2 = R.taille({ profil: 'prudent', capital: 6, caisse: 6, prix: 60000, distance: 0.06, regles: rg });
  vrai(!!t2.refus, 'un minimum de bourse qui ferait trop risquer est refusé : ' + t2.refus);
  egal([R.positionsMax(10), R.positionsMax(50), R.positionsMax(500)], [1, 2, 3], 'les paliers : une position sous 30 €, deux sous 120 €, trois au-delà');

  /* 3. les intérêts composés : une position gagnante, puis la suivante est plus grosse (ETH : un pas de 0,25 €) */
  const rgE = { pas_qte: 0.0001, qte_min: 0.0001, pas_prix: 0.01, notional_min: 5 };
  const e = MO.nouvelEtat({ capital: 10, profil: 'equilibre', paires: ['BTCEUR', 'ETHEUR'], t: HORLOGE });
  const tE = R.taille({ profil: 'equilibre', capital: 10, caisse: 10, prix: 2500, distance: 0.022, regles: rgE });
  const p1 = MO.ouvrir(e, Object.assign({ paire: 'ETHEUR', regles: rgE, raison: 'test', conviction: 0.5 }, tE), { prix: 2500, quantite: tE.quantite, cout: tE.quantite * 2500, frais: tE.quantite * 2500 * 0.001 }, HORLOGE, 20);
  vrai(p1.stop < 2500 && p1.cible > 2500 && p1.R > 0, 'stop sous l\'entrée, objectif au-dessus');
  proche(e.caisse, 10 - tE.quantite * 2500, 1e-9, 'la caisse paie la position');
  const vente = p1.quantite * 2625;
  const tr = MO.fermer(e, p1, { prix: 2625, quantite: p1.quantite, produit: vente * 0.999, frais: vente * 0.001 }, 'cible', HORLOGE + 10 * H);
  vrai(tr.pnl > 0 && e.caisse > 10, 'la position gagne et tout repart dans la caisse (' + e.caisse.toFixed(4) + ' €)');
  MO.valoriser(e, {}, HORLOGE + 10 * H);
  const t3 = R.taille({ profil: 'equilibre', capital: e.capital_actuel, caisse: e.caisse, prix: 2500, distance: 0.022, regles: rgE });
  vrai(t3.montant > tE.montant, 'la position suivante est plus grosse : le gain est réinvesti (' + tE.montant + ' € puis ' + t3.montant + ' €)');
  egal([e.stats.positions, e.stats.gagnantes], [1, 1], 'les statistiques comptent la position');

  /* 4. les niveaux : sécurisé à +1 R (stop au prix d'entrée, frais compris), suiveur à +1,8 R ; le stop avant l'objectif */
  const p = { paire: 'ETHEUR', entree: 100, stop: 97.8, R: 2.2, cible: 108.8, plus_haut: 100, phase: 'initiale' };
  p.plus_haut = 102.3; MO.niveaux(p, 1);
  egal(p.phase, 'securisee', 'à +1 R la position est sécurisée');
  vrai(p.stop > 100, 'le stop passe au-dessus de l\'entrée, frais compris');
  p.plus_haut = 104.2; MO.niveaux(p, 1);
  egal(p.phase, 'suiveuse', 'à +1,8 R le stop suit le plus haut');
  proche(p.stop, 104.2 - MO.REGLAGES.suivi_atr * 1, 1e-9, 'le suiveur est à 2,4 ATR du plus haut');
  const s = MO.traverser({ paire: 'ETHEUR', stop: 97.8, cible: 108.8, phase: 'initiale' }, { o: 100, h: 109, l: 97, c: 105 });
  egal(s.raison, 'stop', 'une bougie qui touche le stop et l\'objectif : on suppose le pire');
  vrai(MO.traverser({ paire: 'ETHEUR', stop: 97.8, cible: 108.8, phase: 'initiale' }, { o: 96, h: 96.5, l: 95, c: 96 }).prix < 96, 'un trou sous le stop sort au prix d\'ouverture, pas au stop');

  /* 5. le banc d'essai : décision à la clôture, ordre à l'ouverture suivante, frais et glissement comptés */
  const series = {}; ['BTCEUR', 'ETHEUR', 'SOLEUR', 'LINKEUR'].forEach((x) => { series[x] = SERIES[x].slice(0, 1200); });
  const regles = Object.fromEntries(Object.keys(REGLES).map((x) => [x, { pas_qte: REGLES[x][1], qte_min: REGLES[x][1], pas_prix: REGLES[x][2], notional_min: REGLES[x][3] }]));
  const b = BANC.lancer(series, { capital: 10, profil: 'equilibre', rodage_h: 240, regles, meneur: 'BTCEUR', atr: '4h' });
  vrai(b.mesures && b.mesures.positions > 0, 'le banc d\'essai trade sur un marché qui monte (' + b.mesures.positions + ' positions)');
  vrai(b.mesures.frais > 0, 'les frais sont payés (' + b.mesures.frais.toFixed(4) + ' €)');
  vrai(b.trades.every((x) => x.cout >= 4.99), 'chaque position respecte le minimum de Binance');
  vrai(b.trades.every((x) => Date.parse(x.ouverte_le) % H === 0), 'les achats partent à l\'ouverture d\'une heure (la décision a été prise à la clôture de la précédente)');
  vrai(typeof b.mesures.bitcoin === 'number', 'le banc se compare à Bitcoin');

  /* 6. les portes */
  const louis = await compte('louis', 'Louis', 'mot de passe de louis 2026');
  const autre = await compte('nina', 'Nina', 'mot de passe de nina 2026');
  let r = await api('GET', { op: 'etat' }, { cookie: null });
  egal([r.code, r.d.connecte], [200, false], 'sans session : pas connecté');
  r = await api('POST', { op: 'connexion', identifiant: 'nina', mdp: 'mot de passe de nina 2026' });
  egal(r.code, 200, 'Nina se connecte');
  r = await api('GET', { op: 'salle' });
  egal(r.code, 403, 'la Bourse n\'est pas ouverte sur le compte de Nina');
  await api('POST', { op: 'deconnexion' });
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'mot de passe de louis 2026' });
  egal(r.code, 200, 'Louis se connecte');
  r = await api('GET', { op: 'etat' });
  egal([r.d.connecte, r.d.ouvert, r.d.moi.louis], [true, true, true], 'la Bourse est ouverte pour Louis');
  r = await api('GET', { op: 'salle' });
  egal([r.code, r.d.salle], [200, null], 'pas encore de salle');
  r = await api('POST', { op: 'creer', capital: 10 }, { origine: 'https://ailleurs.test' });
  egal(r.code, 403, 'une autre origine ne peut rien faire');
  r = await api('POST', { op: 'creer', capital: 3 });
  egal(r.code, 400, 'moins de 6 € : refusé (le minimum de Binance, avec la réserve)');

  /* 7. la salle en simulation */
  // ce scénario règle la salle à la main (la pilote automatique a sa partie, plus bas)
  r = await api('POST', { op: 'creer', capital: 10, profil: 'equilibre', pilote: false });
  egal(r.code, 200, 'la salle ouvre');
  const v = r.d.salle;
  egal([v.salle.mode, v.resume.mise], ['simulation', 10], 'en simulation, avec 10 €');
  vrai(v.resume.capital > 9.9 && v.resume.capital <= 10, 'au départ, seuls les frais et l\'écart du carnet entament le capital (' + v.resume.capital + ' €)');
  egal(Object.keys(v.equipe).length, 15, 'quinze agents');
  egal(v.ordre_bureaux.length, 6, 'six bureaux d\'analyse');
  vrai(!!(v.analyse && v.decision), 'la première décision est prise tout de suite');
  vrai(v.analyse.regime.etat === 'haussier', 'le marché simulé monte : le régime est haussier');
  vrai(APPELS.length === 0, 'la simulation ne touche jamais au compte Binance');
  await avancer(louis, 12);
  let l = await salleDe(louis);
  vrai(l.battement.ok === true && l.battement.echecs === 0, 'les passages se font sans erreur');
  vrai(l.etat.stats.positions + l.etat.positions.length > 0, 'la salle a tradé en simulation');
  const courbe = await db.select('hq_bourse_courbe', { eq: { createur_id: louis.id } });
  vrai(courbe.length >= 40, 'un point de courbe par quart d\'heure (' + courbe.length + ')');
  r = await api('GET', { op: 'courbe', jours: 7 });
  vrai(r.d.points.length >= 40 && r.d.points.every((x) => x[1] > 0), 'la courbe se lit');
  r = await api('GET', { tick: '1' });
  egal(r.code, 401, 'le cron sans secret est refusé');
  r = await api('GET', {}, { auth: 'Bearer ' + process.env.CRON_SECRET });
  egal([r.code, r.d.passages.length], [200, 1], 'le cron fait passer la salle');
  r = await api('POST', { op: 'pause' });
  egal(r.d.salle.salle.actif, false, 'pause');
  r = await api('POST', { op: 'reprendre' });
  egal(r.d.salle.salle.actif, true, 'reprise');
  r = await api('POST', { op: 'apport', montant: 5 });
  egal([r.d.salle.resume.mise], [15], 'un apport compte dans la mise, pas comme un gain');

  /* 8. la clé Binance : la tour fabrique la paire Ed25519, Binance n'en reçoit que la clé publique ; une clé qui peut
        retirer est refusée (Ed25519 comme HMAC) ; la clé privée et la clé API restent chiffrées */
  const cleR = 'R'.repeat(20) + crypto.randomBytes(16).toString('hex'), secR = crypto.randomBytes(32).toString('hex');
  CLES[cleR] = { secret: secR, retrait: true };
  r = await api('POST', { op: 'cle_binance', cle: cleR, secret: secR });
  vrai(r.code === 400 && /retirer/.test(r.d.erreur), 'une clé HMAC qui peut retirer de l\'argent est refusée');
  r = await api('POST', { op: 'cle_binance', cle: 'K'.repeat(64) });
  vrai(r.code === 400 && /Génère/.test(r.d.erreur), 'sans paire générée, une clé seule ne suffit pas');
  r = await api('POST', { op: 'cle_generer' });
  egal(r.code, 200, 'la tour fabrique sa paire');
  const publique = r.d.publique;
  vrai(/BEGIN PUBLIC KEY/.test(publique) && r.d.salle.reel.attente.publique === publique, 'la page reçoit la clé publique à coller sur Binance');
  vrai(!/PRIVATE/.test(JSON.stringify(r.d)), 'jamais la clé privée');
  // Louis déclare la clé publique sur Binance, d'abord avec les retraits cochés (refusée), puis sans
  const cleE = 'E'.repeat(20) + crypto.randomBytes(16).toString('hex');
  CLES[cleE] = { publique: crypto.createPublicKey(publique), retrait: true };
  r = await api('POST', { op: 'cle_binance', cle: cleE });
  vrai(r.code === 400 && /retirer/.test(r.d.erreur), 'la même clé avec les retraits permis est refusée');
  CLES[cleE].retrait = false;
  r = await api('POST', { op: 'cle_binance', cle: cleE });
  egal(r.code, 200, 'la clé Ed25519 est branchée (les requêtes signées par la tour passent)');
  const brut = JSON.stringify(await db.one('hq_createurs', { eq: { id: louis.id } }));
  vrai(brut.indexOf(cleE) < 0 && !/PRIVATE KEY/.test(brut), 'ni la clé API ni la clé privée ne sont en clair dans la base');
  vrai(JSON.stringify(r.d).indexOf(cleE) < 0 && !/PRIVATE/.test(JSON.stringify(r.d)), 'la page ne reçoit jamais la clé');
  egal([r.d.salle.reel.fin, r.d.salle.reel.type, r.d.salle.reel.attente], [cleE.slice(-4), 'ed25519', null], 'la page voit seulement la fin de la clé, et la paire n\'est plus en attente');

  /* 9. le passage au réel */
  r = await api('POST', { op: 'mode', mode: 'reel', capital: 10 });
  vrai(r.code === 400 && /compris/.test(r.d.erreur), 'il faut cocher « compris »');
  r = await api('POST', { op: 'mode', mode: 'reel', capital: 80, compris: true });
  vrai(r.code === 400 && /libres/.test(r.d.erreur), 'pas plus que les euros libres du compte');
  const memAvant = (await salleDe(louis)).etat.memoire;
  r = await api('POST', { op: 'mode', mode: 'reel', capital: 10, compris: true });
  egal([r.code, r.d.salle.salle.mode, r.d.salle.resume.capital], [200, 'reel', 10], 'la salle passe en réel avec 10 €');
  const memApres = (await salleDe(louis)).etat.memoire;
  vrai(memAvant.instantanes.length > 0 && JSON.stringify(memApres.ic) === JSON.stringify(memAvant.ic) && memApres.instantanes.length === memAvant.instantanes.length, 'la Mémoire garde ce qu\'elle a appris en simulation');

  /* 10. un vrai achat : ordre au marché, puis le stop posé chez Binance */
  APPELS.length = 0;
  let pos = null;
  for (let h = 0; h < 48 && !pos; h++) { await avancer(louis, 1); pos = (await salleDe(louis)).etat.positions[0]; }
  vrai(!!pos, 'la salle achète en réel');
  vrai(APPELS.indexOf('POST /api/v3/order MARKET BUY') >= 0, 'un ordre d\'achat au marché part chez Binance');
  vrai(APPELS.indexOf('POST /api/v3/order STOP_LOSS SELL') >= 0, 'le stop est posé chez Binance');
  vrai(pos.ordre_stop && pos.ordre_stop.id > 0, 'la position connaît son stop chez Binance');
  vrai(pos.cout <= 10 && pos.cout >= 5, 'l\'achat respecte la mise et le minimum (' + pos.cout + ' €)');
  vrai(Math.abs(SOLDES[REGLES[pos.paire][0]].bloque - pos.ordre_stop.qte) < 1e-9, 'la quantité du stop est bloquée sur le compte');

  /* 11. le prix chute : Binance exécute le stop, la tour ferme la position avec les vraies exécutions */
  CHOC[pos.paire] = { depuis: HORLOGE + 60000, k: 0.9 };
  for (let i = 0; i < 4; i++) { HORLOGE += 5 * 60000; await P.salle(db, await salleDe(louis), {}); }
  l = await salleDe(louis);
  vrai(!l.etat.positions.some((x) => x.id === pos.id), 'la position est fermée');
  const fermee = (await db.select('hq_bourse_positions', { eq: { createur_id: louis.id } })).find((x) => x.id.indexOf(pos.id) === 0);
  vrai(!!fermee && fermee.mode === 'reel' && fermee.raison === 'stop', 'la vente vient du stop exécuté chez Binance');
  vrai(fermee.pnl < 0 && fermee.frais > 0, 'la perte et les frais réels sont comptés');
  vrai(/exécuté chez Binance/.test(l.etat.journal.find((x) => x.type === 'perte').texte), 'le journal le dit');
  delete CHOC[pos.paire];

  /* 12. « tout vendre » : le stop est annulé, la position vendue au marché, la machine en pause */
  let pos2 = null;
  for (let h = 0; h < 72 && !pos2; h++) { await avancer(louis, 1); pos2 = (await salleDe(louis)).etat.positions[0]; }
  vrai(!!pos2, 'la salle rachète');
  APPELS.length = 0;
  r = await api('POST', { op: 'tout_vendre' });
  egal([r.code, r.d.vendues, r.d.salle.positions.length, r.d.salle.salle.actif], [200, 1, 0, false], 'tout est vendu, la machine en pause');
  vrai(APPELS.indexOf('DELETE /api/v3/order') >= 0 && APPELS.indexOf('POST /api/v3/order MARKET SELL') >= 0, 'le stop est annulé avant la vente au marché');
  egal(SOLDES[REGLES[pos2.paire][0]].bloque < 1e-9, true, 'plus rien de bloqué sur le compte');
  r = await api('POST', { op: 'cle_binance_supprimer' });
  egal(r.code, 400, 'en réel, la clé ne se retire pas');
  r = await api('POST', { op: 'mode', mode: 'simulation' });
  egal([r.code, r.d.salle.salle.mode], [200, 'simulation'], 'retour en simulation');

  /* 13. la ville : l'île de la Bourse, ses quinze agents, les vrais chiffres */
  const ville = await VILLE.etat(db);
  egal([ville.company.id, ville.agents.length, ville.resume.ouverte], ['bourse', 15, true], 'la Bourse a son bâtiment et ses quinze agents');
  vrai(ville.agents.every((x) => /^bsr_/.test(x.id) && x.company_id === 'bourse'), 'des agents à elle');
  const monde = await W.monde();
  vrai(monde.companies.some((x) => x.id === 'bourse') && monde.bourse && monde.bourse.ouverte, 'la ville de la tour reçoit la Bourse et ses chiffres');
  const fiche = await W.ficheAgent('bsr_garance');
  vrai(fiche && fiche.bourse && /stop|risque|Garance|positions|Aucune|surveiller/i.test(JSON.stringify(fiche.agent)), 'la fiche de Garance se lit');

  /* 13 bis. la courbe se lit en pages sans demander une colonne « id » qu'elle n'a pas (bug vu en production le 18/12) */
  {
    const vrai_fetch = global.fetch, urls = [];
    global.fetch = async (u) => { urls.push(String(u)); return { ok: true, status: 200, text: async () => '[]', headers: new Map() }; };
    try {
      const pg = require('../lib/db').pgrest('https://exemple.supabase.co', 'sb_secret_test');
      await pg.select('hq_bourse_courbe', { eq: { createur_id: 1 }, order: 'le.asc', select: 'le,capital,caisse,mode,ombre', limit: 40000 });
      await pg.select('hq_bourse_veille', { in: { genre: ['actu'] } });
    } finally { global.fetch = vrai_fetch; }
    vrai(urls.length === 2 && urls.every((u) => !/order=[^&]*\bid\.asc/.test(u)) && /order=le\.asc/.test(urls[0]) && /order=cle\.asc/.test(urls[1]), 'la courbe et la veille se lisent en pages, ordonnées par leurs propres colonnes');
  }
  /* 14. la bibliothèque, la veille, le stratège IA et son ombre, le sprint, l'audace, les rythmes */
  const SAV = require('../lib/bourse/savoir');
  const V = require('../lib/bourse/veille');
  const ST = require('../lib/bourse/stratege');
  const SP = require('../lib/bourse/sprint');
  r = await api('GET', { op: 'bibliotheque' });
  vrai(r.code === 200 && r.d.principes.length >= 50 && r.d.principes.every((x) => x.titre && x.regle && x.sources.length), 'la bibliothèque : ' + r.d.principes.length + ' principes, chacun avec sa règle et ses sources');
  vrai(SAV.texte().length > 12000 && /K2 · Sur 20 secondes/.test(SAV.texte()), 'le stratège reçoit toute la bibliothèque, codes compris');
  // la veille : le cron la relève (chaque source à son rythme), puis plus rien tant que rien n'est dû
  r = await api('GET', {}, { auth: 'Bearer ' + process.env.CRON_SECRET });
  vrai(r.code === 200 && r.d.veille && r.d.veille.ok, 'le cron relève la veille');
  const ctx = await V.contexte(db);
  vrai(ctx.items.some((x) => x.source === 'CoinDesk' && x.paires.indexOf('SOLEUR') >= 0 && x.ton === -1 && x.donnees.grave), 'un piratage sur Solana : rattaché à SOL, grave');
  vrai(ctx.items.some((x) => x.genre === 'annonce' && /Delist/.test(x.titre) && x.paires.indexOf('ADAEUR') >= 0 && x.ton === -1), 'un retrait de la cote de Binance : rattaché à ADA');
  vrai(ctx.items.every((x) => !/utm_source/.test(x.lien || '')), 'les adresses sont nettoyées des traceurs');
  egal([ctx.peur.valeur, ctx.peur.libelle], [12, 'Peur extrême'], 'l\'indice de peur et d\'avidité');
  vrai(ctx.derives.BTCEUR && ctx.derives.BTCEUR.funding === 0.0001 && ctx.derives.BTCEUR.oi_var24 === 0.1 && ctx.derives.BTCEUR.ls === 2.4, 'les dérivés : financement, positions ouvertes sur 24 h, long/short');
  vrai(ctx.macro.length === 1 && ctx.macro[0].titre === 'Inflation (CPI)', 'le calendrier ne garde que les chiffres américains à fort impact, traduits');
  const n0 = (await db.select('hq_bourse_veille', {})).length;
  r = await api('GET', {}, { auth: 'Bearer ' + process.env.CRON_SECRET });
  vrai(r.d.veille && r.d.veille.rien && (await db.select('hq_bourse_veille', {})).length === n0, 'rien n\'est relevé deux fois dans la même minute');
  const tPirate = Date.parse(ctx.items.find((x) => x.paires.indexOf('SOLEUR') >= 0).publie_le);
  vrai(!!V.alerte(ctx, 'SOLEUR', tPirate + H) && !V.alerte(ctx, 'BTCEUR', tPirate + H) && !V.alerte(ctx, 'SOLEUR', tPirate + 7 * H), 'l\'alerte grave touche Solana pendant 6 heures, pas Bitcoin');
  r = await api('GET', { op: 'salle' });
  vrai(r.d.salle.veille && r.d.salle.veille.items.length >= 4 && r.d.salle.veille.peur.valeur === 12, 'la page reçoit la veille');
  // les flux Atom se lisent aussi, les vieux articles sont écartés, un flux figé est signalé et une source retirée disparaît de la page
  const atom = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html"><![CDATA[Solana ETF filing advances]]></title><id>tag:atom.test,2026:1</id><link rel="enclosure" href="https://img.test/a.png"/><link href="https://atom.test/solana-etf?utm_source=x"/><published>' + new Date(HORLOGE - 20 * 60000).toISOString() + '</published></entry><entry><title>Old news</title><link href="https://atom.test/vieux"/><updated>' + new Date(HORLOGE - 9 * 24 * H).toISOString() + '</updated></entry></feed>';
  const la = V.lireRss(atom, { id: 'atom', nom: 'Atom', poids: 1 }, HORLOGE);
  vrai(la.length === 1 && la[0].lien === 'https://atom.test/solana-etf' && la[0].paires.indexOf('SOLEUR') >= 0 && la.ecartes === 1, 'un flux Atom se lit (le lien de l\'article, pas l\'image), les articles de plus de 7 jours sont écartés');
  const melange = '<rss><channel><item><title>Nvidia unveils a new AI chip</title><link>https://thedefiant.io/frontier/ai/nvidia-chip</link><pubDate>' + new Date(HORLOGE - 5 * 60000).toUTCString() + '</pubDate></item><item><title>Lido DAO asked to cover 2,038 ETH</title><link>https://thedefiant.io/news/defi/lido-eth</link><pubDate>' + new Date(HORLOGE - 9 * 60000).toUTCString() + '</pubDate></item></channel></rss>';
  const lm = V.lireRss(melange, V.RSS.find((x) => x.id === 'defiant'), HORLOGE);
  vrai(lm.length === 1 && /Lido/.test(lm[0].titre) && lm[0].paires.indexOf('ETHEUR') >= 0, 'The Defiant : la rubrique IA et technologie est laissée de côté, la DeFi est gardée');
  const etatV = (await db.select('hq_bourse_veille', {})).find((x) => x.cle === 'etat');
  etatV.donnees.sources.Blockworks = { ok: true, n: 0, le: new Date(HORLOGE).toISOString() };
  await db.upsert('hq_bourse_veille', [etatV], { onConflict: 'cle' });
  FLUX_FIGES.add('thedefiant.io');
  await V.rafraichir(db, { forcer: true });
  FLUX_FIGES.clear();
  const cf = await V.contexte(db);
  vrai(cf.sources['The Defiant'] && cf.sources['The Defiant'].ok === false && /figé/.test(cf.sources['The Defiant'].erreur) && cf.sources['Wu Blockchain'].ok && cf.sources['DL News'].ok, 'un flux figé est signalé, les autres sources continuent');
  vrai(!cf.sources.Blockworks, 'une source retirée ne traîne plus dans la santé de la veille');

  // le stratège IA : branché par défaut à l'ouverture, avec une ombre ; sans clé Anthropic, il ne coûte rien
  l = await salleDe(louis);
  vrai(l.etat.ia && l.etat.ia.actif && l.etat.ombre && l.etat.ombre.etat, 'l\'IA est branchée et l\'ombre (la salle sans IA) tourne');
  egal(ST.empechement(l.etat, HORLOGE), 'clé Anthropic absente des variables Vercel', 'sans clé, l\'IA ne part pas');
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test-' + 'x'.repeat(40);
  // une heure passe : le point de l'heure, puis un achat proposé que Céleste (IA) refuse ; l'ombre, elle, achète
  for (let h = 0; h < 24 && !IA.appels.some((b) => b.tool_choice.name === 'verdict'); h++) await avancer(louis, 1);
  l = await salleDe(louis);
  const verdicts = IA.appels.filter((b) => b.tool_choice.name === 'verdict');
  vrai(IA.appels.some((b) => b.tool_choice.name === 'point') && verdicts.length >= 1, 'le stratège fait le point de l\'heure et juge l\'achat proposé');
  const b0 = IA.appels[0];
  vrai(b0.system[0].cache_control && /La bibliothèque de la salle/.test(b0.system[0].text) && b0.tools.length === 2, 'la bibliothèque part en cache, avec les deux outils (le même début de demande à chaque appel)');
  vrai(/Hackers drain/.test(b0.messages[0].content) && /peur_avidite/.test(b0.messages[0].content), 'le stratège lit les titres et la peur');
  vrai(l.etat.journal.some((x) => x.type === 'ia' && /refuse/.test(x.texte)), 'le journal dit le refus de l\'IA');
  vrai(l.etat.ia.verdicts[0].decision === 'passer' && l.etat.ia.verdicts[0].principes.join() === 'A2,E2', 'le verdict est rangé, les codes inconnus écartés');
  vrai(l.etat.ia.cout_mois_usd > 0 && l.etat.ia.appels_mois >= 2, 'chaque appel est compté (' + (l.etat.ia.cout_mois_usd * 1000).toFixed(3) + ' millièmes de dollar)');
  proche(l.etat.ia.cout_total_usd, IA.appels.reduce((s, b, k) => s + (k === 0 ? 2600 * 0.10 + 320 * 0.5 + 6500 * 0.125 : 2600 * 0.10 + 320 * 0.5 + 6500 * 0.01) / 1e6, 0), 1e-6 * IA.appels.length, 'au prix de Haiku 5.5, cache compris');
  vrai(l.etat.ombre.etat.positions.length + l.etat.ombre.etat.stats.positions > 0, 'l\'ombre, sans IA, a acheté ce que l\'IA a refusé');
  r = await api('GET', { op: 'salle' });
  const sv = r.d.salle;
  vrai(sv.ia.actif && sv.ia.cout_mois_eur >= 0 && sv.ombre && sv.couts.ia && sv.couts.infra_mois_eur > 0 && sv.couts.pct_necessaire_mois > 0, 'la page voit la facture, l\'ombre et ce que l\'IA doit rapporter pour se payer');
  vrai(sv.ia.reperes.haiku.vingt_secondes > sv.ia.reperes.haiku.minute && sv.ia.reperes.sonnet.vingt_secondes > 500, 'les repères de coût : appeler l\'IA toutes les 20 s coûterait ' + sv.ia.reperes.haiku.vingt_secondes + ' € par mois avec Haiku, ' + sv.ia.reperes.sonnet.vingt_secondes + ' € avec Sonnet');
  r = await api('GET', { op: 'courbe', jours: 2 });
  vrai(r.d.points.some((x) => x[4] != null), 'la courbe porte aussi le capital de l\'ombre');
  // l'IA valide à demi-taille ; puis le point demande la sortie de la position
  IA.verdict = Object.assign({}, IA.verdict, { decision: 'acheter', taille: 0.5, raison: 'J\'achète, prudemment.' });
  let posIa = null;
  for (let h = 0; h < 48 && !posIa; h++) { await avancer(louis, 1); posIa = (await salleDe(louis)).etat.positions.find((x) => x.ia); }
  vrai(!!posIa && posIa.ia.decision === 'acheter' && posIa.ia.taille === 0.5, 'l\'achat validé par l\'IA porte son verdict');
  IA.point = { lecture: 'Retrait de la cote annoncé : je sors.', humeur: 'defensive', a_surveiller: [], positions: [{ paire: MO.nomPaire(posIa.paire), action: 'sortir', raison: 'mauvaise nouvelle' }], principes: ['A2'] };
  await avancer(louis, 1);
  l = await salleDe(louis);
  vrai(!l.etat.positions.some((x) => x.id === posIa.id), 'le point de l\'IA fait sortir la position');
  vrai((await db.select('hq_bourse_positions', { eq: { createur_id: louis.id } })).some((x) => x.raison === 'ia' && x.details.ia), 'la sortie est rangée avec sa raison');
  vrai(ST.ajustement(l.etat, HORLOGE) > 0, 'l\'humeur défensive relève le seuil d\'achat');
  IA.point = null;
  // le budget : atteint, plus aucun appel ; une panne de Claude n'arrête pas la salle
  r = await api('POST', { op: 'reglages', ia_budget: 0.5 });
  egal(r.code, 200, 'le budget se règle');
  l = await salleDe(louis); l.etat.ia.cout_mois_usd = 5; await db.update('hq_bourse', { etat: l.etat }, { eq: { id: l.id } });
  let avant = IA.appels.length;
  await avancer(louis, 3);
  egal(IA.appels.length, avant, 'budget atteint : l\'IA n\'est plus appelée, la salle continue en calcul seul');
  r = await api('POST', { op: 'reglages', ia_budget: 50 });
  IA.panne = true;
  avant = IA.appels.length;
  await avancer(louis, 2);
  l = await salleDe(louis);
  vrai(IA.appels.length > avant && l.etat.ia.erreur && l.battement.ok !== false, 'Claude en panne : l\'erreur est notée, la salle décide sans lui');
  IA.panne = false;
  r = await api('POST', { op: 'reglages', ia: false });
  avant = IA.appels.length;
  await avancer(louis, 2);
  egal(IA.appels.length, avant, 'IA débranchée : plus aucun appel');
  vrai(/stratège IA débranché/.test((await salleDe(louis)).etat.journal.find((x) => x.type === 'info').texte), 'le journal le dit');

  // l'audace : tout le capital sur une idée, le sprint branché, les paires volatiles ajoutées
  r = await api('POST', { op: 'reglages', profil: 'audacieux' });
  egal(r.code, 200, 'profil Audacieux');
  l = await salleDe(louis);
  vrai(l.etat.sprint === true && l.etat.paires.indexOf('TRUMPEUR') >= 0 && l.etat.paires.indexOf('WIFEUR') >= 0, 'le sprint se branche et les deux paires volatiles les plus échangées s\'ajoutent');
  const tA = R.taille({ profil: 'audacieux', capital: 10, caisse: 10, prix: 2500, distance: 0.03, regles: rgE });
  vrai(tA.montant >= 9.5, 'en Audacieux, une position prend presque tout le capital (' + tA.montant + ' €)');
  // le sprint : une poussée de volume sur Solana (le piratage d'il y a quelques heures est passé : il faut une alerte récente)
  r = await api('POST', { op: 'reglages', rythme: 'minute' });
  egal(r.d.salle.salle.rythme, 'minute', 'rythme : chaque minute');
  await api('POST', { op: 'tout_vendre' }); await api('POST', { op: 'reprendre' });
  r = await api('POST', { op: 'apport', montant: 30 });
  egal(r.d.salle.resume.places, 2, 'avec plus de 30 €, deux places : la voie de fond et le sprint ne se gênent pas');
  // pas de poussée : rien ; une poussée calme : refusée pour les frais (sur 0,8 % de stop, l'aller-retour pèse trop)
  HORLOGE = Math.floor(HORLOGE / 300000) * 300000 + 300000 * 30 + 2000;
  for (const p of ['BTCEUR', 'ETHEUR', 'SOLEUR', 'XRPEUR', 'BNBEUR', 'ADAEUR', 'LINKEUR', 'DOGEEUR']) delete CHOC[p];
  POUSSEE.ETHEUR = { depuis: HORLOGE - 300000 - 2000, jusqu: HORLOGE - 2000 };
  CHOC.ETHEUR = { depuis: HORLOGE - 300000 - 2000 + 60000, k: 1.02 };
  await P.salle(db, await salleDe(louis), {});
  l = await salleDe(louis);
  vrai(l.etat.sprint_etat && l.etat.sprint_etat.meilleurs[0].paire === 'ETHEUR' && l.etat.sprint_etat.meilleurs[0].ok, 'Zélie voit la poussée sur ETH (volume ×' + l.etat.sprint_etat.meilleurs[0].volx + ')');
  vrai(/frais/.test(l.etat.sprint_etat.refus || '') && !l.etat.positions.some((x) => x.voie === 'sprint'), 'refusée : les frais feraient trop du risque (' + l.etat.sprint_etat.refus + ')');
  // la même poussée, frais permis : un sprint s'ouvre, puis sort au bout de deux heures sans gain
  const plafond = SP.REGLES.cout_max_r; SP.REGLES.cout_max_r = 1;
  l.battement.le = new Date(HORLOGE - 3600000).toISOString(); await db.update('hq_bourse', { battement: l.battement }, { eq: { id: l.id } });
  await P.salle(db, await salleDe(louis), {});
  l = await salleDe(louis);
  const sp = l.etat.positions.find((x) => x.voie === 'sprint');
  vrai(!!sp && sp.paire === 'ETHEUR' && sp.atr > 0 && (sp.entree - sp.stop) / sp.entree >= 0.0079, 'un sprint s\'ouvre sur ETH, stop à ' + ((sp.entree - sp.stop) / sp.entree * 100).toFixed(2) + ' %');
  vrai(l.etat.ombre.etat.positions.some((x) => x.voie === 'sprint') || l.etat.ombre.etat.stats.positions > 0, 'l\'ombre prend le même sprint');
  SP.REGLES.cout_max_r = plafond;
  delete POUSSEE.ETHEUR;
  for (let k = 0; k < 9; k++) { HORLOGE += 15 * 60000; await P.salle(db, await salleDe(louis), {}); }
  l = await salleDe(louis);
  vrai(!l.etat.positions.some((x) => x.id === sp.id), 'le sprint est sorti (stop, objectif ou temps) dans les deux heures');
  const spf = (await db.select('hq_bourse_positions', { eq: { createur_id: louis.id } })).find((x) => x.id.indexOf(sp.id) === 0);
  vrai(!!spf && spf.details.voie === 'sprint', 'la position fermée garde sa voie (' + (spf && spf.raison) + ')');
  // la rafale : le cron repasse la salle à +20 et +40 secondes
  r = await api('POST', { op: 'reglages', rythme: 'rafale' });
  HORLOGE += 120000;
  const tk = await P.tick(db, { secondes: 100, pause: async (ms) => { HORLOGE += Math.max(0, ms); } });
  vrai(tk.passages.filter((x) => x.ok).length === 3 && tk.passages.some((x) => x.rafale === 2 && x.ok), 'en rafale, trois passages dans la minute');
  r = await api('POST', { op: 'reglages', rythme: 'heure' });
  HORLOGE += 60000;
  const tk2 = await P.tick(db, { secondes: 100, pause: async (ms) => { HORLOGE += Math.max(0, ms); } });
  vrai(tk2.passages.length === 1 && tk2.passages[0].recent, 'au rythme de 5 minutes, le cron de la minute suivante laisse la salle tranquille');

  // le banc du sprint sur des bougies de 5 minutes
  const s5 = {};
  ['BTCEUR', 'ETHEUR'].forEach((pp) => { s5[pp] = []; for (let i = 0; i < 1400; i++) { const c0 = SERIES[pp][300 + Math.floor(i / 12)].c * (1 + 0.002 * Math.sin(i / 7)); s5[pp].push({ t: DEBUT + 300 * H + i * 300000, o: c0 * 0.999, h: c0 * 1.003, l: c0 * 0.997, c: c0, v: i % 97 === 50 ? 40 : 1, tb: i % 97 === 50 ? 36 : 0.5 }); } });
  const bs = BANC.lancerSprint(s5, { capital: 10, profil: 'audacieux' });
  vrai(bs.mesures && bs.mesures.jours >= 3 && typeof bs.mesures.rendement === 'number', 'le banc du sprint rejoue ' + bs.mesures.jours + ' jours de bougies de 5 minutes (' + bs.mesures.positions + ' sprints)');

  /* 15. la chasse de Diane : elle observe les cascades sans acheter, et recoupe les titres */
  const CH = require('../lib/bourse/chasse');
  {
    // une cascade dessinée à la main : la règle la voit ; sans volume, elle ne la voit pas
    const b = [];
    for (let i = 0; i < 320; i++) { const c0 = 100 * (1 + 0.0008 * Math.sin(i / 5)); b.push({ t: i * 300000, o: c0, h: c0 * 1.001, l: c0 * 0.999, c: c0 * (1 + 0.0002 * Math.cos(i)), v: 1, tb: 0.5 }); }
    const P0 = b[b.length - 1].c;
    FORME.slice(0, 8).forEach((f) => b.push({ t: b.length * 300000, o: P0 * f[0], c: P0 * f[1], h: P0 * f[2], l: P0 * f[3], v: f[4], tb: f[5] }));
    const d = CH.detecter(b, b.length - 1, { cout: 0.0035 });
    vrai(d.ok && d.stop < d.bas && d.bas < d.cible && d.cible < d.haut && d.distance > 0.008 && d.gain > d.distance, 'Diane voit la cascade : ' + d.raisons.join(', '));
    const calme = b.map((x, i) => (i >= 320 ? Object.assign({}, x, { v: 1, tb: 0.5 }) : x));
    const d2 = CH.detecter(calme, calme.length - 1, { cout: 0.0035 });
    vrai(!d2.ok && d2.manque.some((m) => /volume/.test(m)), 'sans volume ni vendeurs pressés, une chute n\'est pas une cascade (' + d2.manque[0] + ')');
    const d3 = CH.detecter(b, b.length - 2, { cout: 0.0035 });
    vrai(!d3.ok, 'pas de chasse avant la bougie de rebond (' + (d3.manque || [])[0] + ')');
    vrai(CH.MESURE.chasses === 207 && CH.MESURE.moyenne < 0 && CH.MESURE.hasard < 0 && CH.SEUIL_ACHAT.n === 50, 'la mesure d\'un an est gardée avec le code : ' + CH.MESURE.chasses + ' chasses, ' + (CH.MESURE.moyenne * 100).toFixed(2) + ' % par chasse');
  }
  {
    // recouper les titres : une rumeur (une seule rédaction), une nouvelle recoupée, une annonce officielle
    const t = HORLOGE, it = (src, ton, paires, min, genre) => ({ cle: src + min, genre: genre || 'actu', source: src, titre: src + ' ' + min, paires, ton, publie_le: new Date(t - min * 60000).toISOString() });
    const items = [it('CoinDesk', -1, ['SOLEUR'], 30), it('Decrypt', -1, ['SOLEUR'], 50), it('The Block', -1, ['XRPEUR'], 20), it('Binance · retraits de la cote', -1, ['ADAEUR'], 60, 'annonce'), it('DL News', 1, ['XRPEUR'], 10)];
    egal(items.map((x) => V.recoupement(items, x)), ['recoupe', 'recoupe', 'seul', 'officiel', 'seul'], 'chaque titre porte son recoupement (A6)');
    egal([V.nouvellesDe({ items }, 'XRPEUR', t).niveau, V.nouvellesDe({ items }, 'SOLEUR', t).niveau, V.nouvellesDe({ items }, 'ADAEUR', t).niveau, V.nouvellesDe({ items }, 'BTCEUR', t).niveau], ['seul', 'recoupe', 'officiel', 'aucune'], 'Diane sait d\'où vient une panique : rumeur, nouvelle recoupée, annonce officielle, ou rien');
    const ctxIA = ST.contexte(await salleDe(louis).then((x) => x.etat), null, { items }, t, []);
    vrai(ctxIA.veille.titres.every((x) => ['seul', 'recoupe', 'officiel', null].indexOf(x.recoupement) >= 0) && ctxIA.veille.titres.some((x) => x.recoupement === 'seul') && /Un titre seul est une rumeur/.test(ST.ROLE), 'le stratège reçoit le recoupement de chaque titre et la règle : une rumeur ne grossit jamais une mise');
  }
  {
    // en direct : une cascade sur SOL, notée au passage, suivie sans acheter, puis finie à l'objectif
    l = await salleDe(louis);
    const avantPos = l.etat.positions.length, avantTrades = l.etat.stats.positions;
    const base = Math.floor(HORLOGE / 300000) * 300000;
    CASCADE.SOLUSDT = { debut: base - 40 * 60000, prix: prix('SOLEUR', base - 40 * 60000) };
    l.etat.chasse = null;
    await db.update('hq_bourse', { etat: l.etat }, { eq: { createur_id: louis.id } });
    await P.salle(db, await salleDe(louis), {});
    l = await salleDe(louis);
    const ch = l.etat.chasse;
    const o1 = ch && ch.obs.find((x) => x.paire === 'SOLEUR');
    vrai(!!ch && !!ch.le && ch.scan.length >= 2 && !!o1 && o1.etat === 'en_cours' && o1.chute > 0.09 && ['seul', 'recoupe', 'officiel', 'aucune'].indexOf(o1.nouvelle) >= 0, 'Diane note la cascade sur SOL (' + (o1 ? (o1.chute * 100).toFixed(1) + ' %, nouvelle : ' + o1.nouvelle : 'rien') + ') et la suit');
    vrai(l.etat.positions.length === avantPos && l.etat.stats.positions === avantTrades && !l.etat.positions.some((x) => x.voie === 'chasse'), 'elle n\'achète pas : aucune position ouverte par la chasse');
    HORLOGE += 12 * 60000;
    await P.salle(db, await salleDe(louis), {});
    l = await salleDe(louis);
    const o2 = l.etat.chasse.obs.find((x) => x.id === o1.id);
    vrai(o2 && o2.etat === 'finie' && o2.raison === 'objectif' && o2.ret > 0.03 && l.etat.chasse.cumul.n === 1 && l.etat.chasse.cumul.somme === o2.ret, 'la chasse notée finit à l\'objectif : ' + (o2 ? (o2.ret * 100).toFixed(2) + ' % après frais' : '?') + ', comptée une seule fois');
    HORLOGE += 6 * 60000;
    await P.salle(db, await salleDe(louis), {});
    l = await salleDe(louis);
    vrai(l.etat.chasse.cumul.n === 1 && l.etat.chasse.obs.filter((x) => x.paire === 'SOLEUR' && x.etat !== 'finie').length === 0, 'la même cascade n\'est jamais notée deux fois');
    delete CASCADE.SOLUSDT;
    r = await api('GET', { op: 'salle' });
    const vc = r.d.salle.chasse;
    vrai(vc && vc.observe === true && vc.achete === false && vc.cumul.n === 1 && vc.mesure.chasses === 207 && vc.obs.length >= 1 && vc.scan.length >= 2, 'la page reçoit la chasse : la mesure d\'un an, les relevés, les chasses notées');
    vrai(r.d.salle.veille.items.every((x) => x.recoupement === null || ['seul', 'recoupe', 'officiel'].indexOf(x.recoupement) >= 0), 'les titres de la veille arrivent recoupés sur la page');
    const VI = require('../lib/bourse/ville');
    const w = await VI.etat(db);
    const ag = (w.agents || []).find((x) => x.id === 'bsr_diane');
    vrai(!!ag && ag.status === 'working' && /Chasse notée sur SOL/.test(ag.current_task || '') && w.agents.length === 15, 'Diane a son pupitre dans la ville : « ' + (ag && ag.current_task) + ' »');
  }

  /* 16. la pilote automatique : Apolline règle tout, juge les voies sur son témoin, apprend ses leçons et les lève */
  const PI = require('../lib/bourse/pilote');
  {
    // ce qu'elle règle tout de suite : huit paires, le rythme suit le sprint (en observation : toutes les 5 minutes), le témoin
    const e = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: ['BTCEUR', 'XRPEUR', 'ADAEUR'], t: HORLOGE });
    e.rythme = 'minute';
    PI.regler(e, HORLOGE, { paires: K.PAIRES, audace: K.VOLATILES_AUDACE });
    vrai(e.pilote.actif && e.paires.length === 8 && e.rythme === 'heure' && e.sprint === false && e.apprend_ailleurs === true, 'Apolline suit les huit paires, garde le sprint en observation et le rythme de 5 minutes (' + e.paires.length + ' paires)');
    vrai(e.pilote.temoin && e.pilote.temoin.etat.capital_actuel === 1000 && e.pilote.decisions.some((d) => /prend les commandes/.test(d.texte)) && e.journal.some((x) => x.type === 'pilote'), 'son témoin démarre avec 1 000 € fictifs, ses décisions vont au journal');
    egal([PI.facteur(e, 'fond'), PI.facteur(e, 'sprint')], [0.5, 1], 'sans mesure, le fond joue à demi-mise');
    const f = PI.filtre(e);
    vrai(/observation/.test(f('sprint', { paire: 'SOLEUR', t: HORLOGE, regime: 'haussier', tags: {} })) && f('fond', { paire: 'SOLEUR', t: HORLOGE, regime: 'haussier', tags: {} }) === null, 'le sprint en observation est filtré, le fond passe');

    // le hasard n'apprend rien : 240 trades de bruit par voie, aucune leçon (la barre est à t = −3)
    let graine = 7;
    const alea = () => (graine = graine * 16807 % 2147483647) / 2147483647;
    const gauss = () => Math.sqrt(-2 * Math.log(alea() + 1e-12)) * Math.cos(2 * Math.PI * alea());
    const PAIRES8 = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'LINK', 'DOGE'];
    const t0 = Math.floor(HORLOGE / 1000) - 80 * 86400;
    const trade = (k, v, paire, moy, et, src, tg) => { const t = (t0 + k * 1800) * 1000; return { ouverte_le: new Date(t).toISOString(), voie: v, paire: paire + 'EUR', regime: ['haussier', 'neutre', 'baissier'][k % 3], tags: tg || { m: k % 7 === 0 ? 1 : 0, n: 'aucune' }, pnl_pct: moy + et * gauss(), conviction: 0.4, r: 0 }; };
    const bruit = [];
    for (let k = 0; k < 240; k++) { bruit.push(trade(k, 'fond', PAIRES8[k % 8], 0, 0.01, 't')); bruit.push(trade(k, 'sprint', PAIRES8[(k * 3) % 8], 0, 0.01, 't')); }
    const e2 = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
    PI.regler(e2, HORLOGE, { paires: K.PAIRES });
    PI.apprendre(e2, bruit, 't');
    for (let k = 0; k < 6; k++) PI.revue(e2, HORLOGE + k * H, { cle: false });
    egal(e2.pilote.lecons.length, 0, 'sur du pur hasard, Apolline n\'apprend aucune leçon');
    // et sur des trades comme les vrais (deux tiers perdent 1 %, un tiers gagne 2 %) : le test de Student s'y tromperait
    let fausses = 0;
    for (let u = 0; u < 40; u++) {
      const eu = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
      PI.regler(eu, HORLOGE, { paires: K.PAIRES });
      const bu = [];
      for (let k = 0; k < 300; k++) { const tr = trade(k, 'sprint', PAIRES8[Math.floor(alea() * 8)], 0, 0, 't', { m: alea() < 0.15 ? 1 : 0, n: alea() < 0.2 ? 'seul' : 'aucune' }); tr.pnl_pct = alea() < 2 / 3 ? -0.01 : 0.02; tr.regime = ['haussier', 'neutre', 'baissier'][Math.floor(alea() * 3)]; bu.push(tr); }
      PI.apprendre(eu, bu, 't'); PI.revue(eu, HORLOGE, { cle: false });
      if (eu.pilote.lecons.length) fausses++;
    }
    vrai(fausses <= 2, 'sur 40 salles de hasard aux trades asymétriques, ' + fausses + ' fausse(s) leçon(s) : la permutation tient la barre de 2 %');

    // une vraie erreur : les sprints sur DOGE perdent nettement ; la leçon naît, la salle n'y entre plus, le fond si
    const e3 = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
    PI.regler(e3, HORLOGE, { paires: K.PAIRES });
    const err = [];
    for (let k = 0; k < 200; k++) err.push(trade(k, 'sprint', k % 5 === 0 ? 'DOGE' : PAIRES8[k % 4], k % 5 === 0 ? -0.009 : 0.002, 0.006, 'h'));
    PI.apprendre(e3, err, 'h');
    PI.revue(e3, HORLOGE, { cle: false });
    const lec = e3.pilote.lecons.find((l) => l.etat === 'active');
    vrai(!!lec && lec.voie === 'sprint' && lec.cle === 'p' && lec.val === 'DOGE' && lec.preuve.n >= 25 && lec.preuve.hasard <= 0.02 && lec.preuve.conditions >= 8, 'la leçon naît : ' + (lec && PI.texteLecon(lec)) + ' (' + (lec && lec.preuve.n) + ' trades ; le hasard ferait aussi mal ' + (lec && (lec.preuve.hasard * 100).toFixed(1)) + ' fois sur 100, ' + (lec && lec.preuve.conditions) + ' conditions comptées)');
    const f3 = PI.filtre(e3);
    vrai(/leçon d'Apolline/.test(f3('sprint', { paire: 'DOGEEUR', t: HORLOGE, regime: 'neutre', tags: {} }) || '') && f3('fond', { paire: 'DOGEEUR', t: HORLOGE, regime: 'neutre', tags: {} }) === null, 'la salle ne sprinte plus sur DOGE, la voie de fond y reste libre');
    vrai(e3.pilote.voies.sprint.etat === 'demi' && e3.pilote.voies.sprint.mesure.moy > 0, 'sans DOGE, le sprint gagne : il sort de l\'observation à demi-mise (' + (e3.pilote.voies.sprint.mesure.moy * 100).toFixed(2) + ' % par trade)');
    // le témoin y retourne et ne perd plus : la leçon tombe
    const apres = [];
    for (let k = 0; k < 18; k++) { const t = HORLOGE + (k + 1) * 3 * H; apres.push({ ouverte_le: new Date(t).toISOString(), voie: 'sprint', paire: 'DOGEEUR', regime: 'neutre', tags: { m: 0, n: 'aucune' }, pnl_pct: 0.004 + 0.002 * Math.sin(k), conviction: 0, r: 0 }); }
    PI.apprendre(e3, apres, 't');
    PI.revue(e3, HORLOGE + 60 * H, { cle: false });
    const lev = e3.pilote.lecons.find((l) => l.id === lec.id);
    vrai(lev.etat === 'levee' && /témoin/.test(lev.raison_levee) && PI.filtre(e3)('sprint', { paire: 'DOGEEUR', t: HORLOGE, regime: 'neutre', tags: {} }) === null, 'le témoin dément la leçon : elle tombe et la salle y retourne (' + lev.raison_levee + ')');

    // une voie qui perd passe en observation ; quand ses 15 derniers trades gagnent, elle revient à demi-mise, puis pleine mise
    const e4 = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
    PI.regler(e4, HORLOGE, { paires: K.PAIRES });
    const perd = []; for (let k = 0; k < 30; k++) perd.push(trade(k, 'fond', PAIRES8[k % 8], -0.006, 0.008, 't'));
    PI.apprendre(e4, perd, 't'); PI.revue(e4, HORLOGE, { cle: false });
    egal(e4.pilote.voies.fond.etat, 'observation', 'le fond perd : en observation, seul le témoin le joue');
    vrai(/observation/.test(PI.filtre(e4)('fond', { paire: 'BTCEUR', t: HORLOGE, regime: 'haussier', tags: {} })), 'la salle n\'achète plus en fond');
    const gagne = []; for (let k = 0; k < 15; k++) gagne.push(trade(200 + k, 'fond', PAIRES8[k % 8], 0.03, 0.006, 't'));
    PI.apprendre(e4, gagne, 't'); PI.revue(e4, HORLOGE + H, { cle: false });
    egal(e4.pilote.voies.fond.etat, 'demi', 'ses 15 derniers trades gagnent : retour à demi-mise');
    const fort = []; for (let k = 0; k < 40; k++) fort.push(trade(300 + k, 'fond', PAIRES8[k % 8], 0.012, 0.006, 't'));
    PI.apprendre(e4, fort, 't'); PI.revue(e4, HORLOGE + 2 * H, { cle: false });
    egal([e4.pilote.voies.fond.etat, PI.facteur(e4, 'fond')], ['jeu', 1], 'un gain solide : pleine mise');

    // la mise dans le creux, rendue quand la baisse est reprise
    e4.pic = 100; e4.capital_actuel = 86;
    PI.revue(e4, HORLOGE + 3 * H, { cle: false });
    egal(PI.facteur(e4, 'fond'), 0.5, 'à −14 % du plus haut (seuil de pause : 25 %), la mise est divisée par deux');
    e4.capital_actuel = 95;
    PI.revue(e4, HORLOGE + 4 * H, { cle: false });
    egal(PI.facteur(e4, 'fond'), 1, 'la baisse reprise sous 6,25 % : la mise revient entière');

    // le stratège IA : trop cher à 10 €, à l'essai à 100 € (avec l'ombre), gardé s'il rapporte plus qu'il ne coûte
    const e5 = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
    PI.regler(e5, HORLOGE, { paires: K.PAIRES });
    e5.pilote.voies.fond.etat = 'demi';
    PI.revue(e5, HORLOGE, { cle: true });
    vrai(e5.pilote.ia.etat === 'trop_cher' && !(e5.ia && e5.ia.actif) && /dès \d+ € de capital/.test(e5.pilote.ia.texte), 'à 10 €, l\'IA coûterait trop : ' + e5.pilote.ia.texte);
    e5.capital_actuel = e5.caisse = e5.pic = 100;
    PI.revue(e5, HORLOGE + H, { cle: true });
    vrai(e5.pilote.ia.etat === 'essai' && e5.ia.actif && e5.ia.budget_eur === 1 && e5.ombre && e5.ombre.etat.capital_actuel === 100, 'à 100 €, un essai de 14 jours contre l\'ombre, budget 1 € par mois');
    e5.ia.verdicts = Array.from({ length: 9 }, (x, k) => ({ t: new Date(HORLOGE + (k + 2) * H).toISOString(), decision: 'passer' }));
    e5.ia.cout_total_usd = 0.4; e5.capital_actuel = 103; e5.ombre.etat.capital_actuel = 100;
    PI.revue(e5, HORLOGE + 15 * 24 * H, { cle: true });
    vrai(e5.pilote.ia.etat === 'gardee' && e5.ia.actif && e5.ia.budget_eur === 3 && e5.pilote.ia.bilan.apport_eur === 3, 'l\'IA a rapporté 3 € pour 0,36 € de facture : gardée, budget 3 € par mois');
    const e6 = JSON.parse(JSON.stringify(e5));
    e6.pilote.ia = { etat: 'essai', essai: { debut: new Date(HORLOGE).toISOString(), cout0_usd: 0 } };
    e6.capital_actuel = 100; e6.ombre.etat.capital_actuel = 100.5; e6.ia.cout_total_usd = 0.6;
    PI.revue(e6, HORLOGE + 15 * 24 * H, { cle: true });
    vrai(e6.pilote.ia.etat === 'coupee' && !e6.ia.actif && !e6.ombre && Date.parse(e6.pilote.ia.retente) > HORLOGE + 40 * 24 * H, 'l\'IA n\'a rien rapporté : coupée, nouvel essai dans 30 jours');

    // le disjoncteur : en simulation, la salle repart seule au bout de 24 heures, à demi-mise ; en réel, non
    const e7 = MO.nouvelEtat({ capital: 10, profil: 'offensif', paires: K.PAIRES.slice(), t: HORLOGE });
    PI.regler(e7, HORLOGE, { paires: K.PAIRES });
    e7.actif = false; e7.capital_actuel = 5; e7.protections.arret = { le: new Date(HORLOGE - 25 * H).toISOString(), raison: 'perte de 50 % depuis le plus haut (seuil 45 %)' };
    const e8 = JSON.parse(JSON.stringify(e7)); e8.mode = 'reel';
    PI.regler(e7, HORLOGE, { paires: K.PAIRES }); PI.regler(e8, HORLOGE, { paires: K.PAIRES });
    vrai(e7.actif && !e7.protections.arret && e7.pic === 5 && PI.facteur(e7, 'fond') === 0.25 && e7.pilote.decisions.some((d) => /Relance/.test(d.texte)), 'en simulation, la salle repart 24 heures après le disjoncteur, à demi-mise');
    vrai(!e8.actif && !!e8.protections.arret, 'en réel, seul Louis relance');

    // en réel, une voie dont les 12 derniers trades de la salle perdent plus de 0,5 % s'arrête
    e8.pilote.voies.fond.etat = 'jeu';
    PI.vivre(e8, Array.from({ length: 12 }, () => ({ voie: 'fond', pnl_pct: -0.008 })));
    PI.revue(e8, HORLOGE, { cle: false });
    vrai(e8.pilote.voies.fond.etat === 'observation' && /en réel/.test(e8.pilote.voies.fond.raison), 'en réel, une voie qui fait moins bien que le témoin passe sur papier');
  }
  {
    // une salle neuve, par l'API : la pilote par défaut
    const marc = await compte('marc', 'Marc', 'mot de passe de marc 2026', { bourse: true });
    await api('POST', { op: 'deconnexion' });
    r = await api('POST', { op: 'connexion', identifiant: 'marc', mdp: 'mot de passe de marc 2026' });
    egal(r.code, 200, 'Marc se connecte');
    delete process.env.ANTHROPIC_API_KEY;
    r = await api('POST', { op: 'creer', capital: 10, profil: 'offensif', paires: ['BTCEUR', 'XRPEUR', 'ADAEUR'] });
    egal(r.code, 200, 'la salle de Marc ouvre');
    const sv = r.d.salle;
    vrai(sv.pilote && sv.pilote.actif && sv.salle.paires.length === 8 && sv.salle.rythme === 'heure' && !(sv.ia && sv.ia.actif), 'Apolline aux commandes dès l\'ouverture : huit paires, rythme de 5 minutes, pas d\'IA tant qu\'elle ne peut pas se payer');
    vrai(sv.pilote.voies.fond.etat === 'demi' && sv.pilote.voies.sprint.etat === 'observation' && sv.pilote.decisions.length >= 2, 'le fond à demi-mise, le sprint en observation, ses décisions sur la page');
    // le premier passage du cron rejoue l'histoire : 90 jours de fond, 30 de sprint ; Héloïse part avec ce qu'elle y a appris
    let lm = await salleDe(marc);
    HORLOGE += 6 * 60000;
    let pas = await P.salle(db, lm, { histoire: true });
    lm = await salleDe(marc);
    const h = lm.etat.pilote.histoire;
    vrai(pas.ok && h && !h.erreur && h.fond.n > 0 && lm.etat.pilote.mesures.some((x) => x[9] === 'h') && lm.battement.histoire && lm.battement.histoire.fond === h.fond.n, 'l\'histoire est rejouée : ' + (h && h.fond.n) + ' trades de fond, ' + (h && h.sprint.n) + ' sprints');
    vrai(lm.etat.memoire.jugees > 100 && h.heloise === lm.etat.memoire.jugees, 'Héloïse part avec ' + lm.etat.memoire.jugees + ' heures d\'avis jugés');
    vrai(!!lm.etat.pilote.revue_le && lm.battement.pilote && ['jeu', 'demi', 'observation'].indexOf(lm.battement.pilote.fond) >= 0, 'la revue suit l\'histoire : le fond est ' + lm.battement.pilote.fond);
    pas = await P.salle(db, await salleDe(marc), { histoire: true });
    lm = await salleDe(marc);
    egal(lm.etat.pilote.histoire.le, h.le, 'l\'histoire ne se rejoue pas deux fois');
    // les heures passent : le témoin joue, ses trades fermés deviennent des mesures, avec leurs conditions
    const avant = lm.etat.pilote.mesures.filter((x) => x[9] === 't').length;
    for (let k = 0; k < 320 && (await salleDe(marc)).etat.pilote.mesures.filter((x) => x[9] === 't').length === avant; k++) { HORLOGE += 15 * 60000; await P.salle(db, await salleDe(marc), {}); }
    lm = await salleDe(marc);
    const tm = lm.etat.pilote.mesures.filter((x) => x[9] === 't');
    vrai(tm.length > avant && lm.battement.temoin && lm.etat.pilote.temoin.etat.stats.positions > 0, 'le témoin a fermé ' + tm.length + ' trade(s) sur papier, rangés par Apolline');
    vrai(tm.every((x) => [0, 1].indexOf(x[6]) >= 0 && ['a', 's', 'r', 'o'].indexOf(x[7]) >= 0), 'chaque trade du témoin porte ses conditions : chiffre américain proche, mauvaise nouvelle');
    // la voie de fond en observation : la salle n'achète plus, la décision le dit, le témoin continue
    lm.etat.pilote.voies.fond = { etat: 'observation', depuis: new Date(HORLOGE).toISOString(), raison: 'test', mesure: null };
    lm.etat.pilote.revue_le = new Date(HORLOGE + 10 * H).toISOString();
    await db.update('hq_bourse', { etat: lm.etat }, { eq: { id: lm.id } });
    const achatsAvant = lm.etat.journal.filter((x) => x.type === 'achat' && !/Sprint/.test(x.texte)).length;
    let vuObs = false;
    for (let k = 0; k < 24 && !vuObs; k++) { HORLOGE += H; await P.salle(db, await salleDe(marc), {}); lm = await salleDe(marc); vuObs = /en observation/.test((lm.etat.decision || {}).refus || ''); }
    vrai(vuObs && lm.etat.journal.filter((x) => x.type === 'achat' && !/Sprint/.test(x.texte)).length === achatsAvant, 'le fond en observation : la salle n\'achète plus (« ' + (lm.etat.decision || {}).refus + ' »)');
    // la page et la ville
    r = await api('GET', { op: 'salle' });
    const pv = r.d.salle.pilote;
    vrai(pv && pv.voies.fond.etat === 'observation' && pv.histoire && pv.temoin && pv.temoin.capital > 0 && pv.reel && pv.reel.criteres.length === 3 && pv.ia.capital_min > 10, 'la page reçoit la pilote : les voies, l\'histoire, le témoin, les critères du réel, le seuil de l\'IA');
    const VI = require('../lib/bourse/ville');
    // Marc n'est pas Louis : la ville montre la salle de Louis, où la pilote est coupée
    const w = await VI.etat(db);
    const ap = w.agents.find((x) => x.id === 'bsr_apolline');
    vrai(!!ap && w.agents.length === 15 && ap.title === 'Pilote automatique' && /coupée|Rejoue|Fond/.test(ap.current_task || ''), 'Apolline a son pupitre dans la ville : « ' + (ap && ap.current_task) + ' »');
    // couper la pilote : les réglages à la main reviennent ; la rallumer
    r = await api('POST', { op: 'reglages', pilote: false, sprint: true, rythme: 'minute' });
    lm = await salleDe(marc);
    vrai(r.code === 200 && lm.etat.pilote.actif === false && lm.etat.sprint === true && lm.etat.rythme === 'minute' && !lm.etat.apprend_ailleurs, 'la pilote coupée, Marc règle le sprint et le rythme à la main');
    r = await api('POST', { op: 'reglages', pilote: true, sprint: false, rythme: 'rafale', ia: true });
    lm = await salleDe(marc);
    vrai(r.code === 200 && lm.etat.pilote.actif && lm.etat.rythme === 'minute' && !(lm.etat.ia && lm.etat.ia.actif), 'la pilote rallumée, les réglages à la main sont ignorés (elle les reprend au passage suivant)');
    HORLOGE += 6 * 60000;
    await P.salle(db, lm, {});
    lm = await salleDe(marc);
    vrai(lm.etat.rythme === (lm.etat.pilote.voies.sprint.etat === 'observation' ? 'heure' : 'minute') && !!lm.etat.pilote.temoin, 'au passage suivant, Apolline remet son rythme et son témoin');
  }

  console.log('Bourse : ' + OK + ' vérifications passées');
})().catch((e) => { console.error(e); process.exit(1); });
