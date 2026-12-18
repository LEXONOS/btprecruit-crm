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
const facteur = (p, t) => (CHOC[p] && t >= CHOC[p].depuis ? CHOC[p].k : 1);
function heureDe(p, t) { const i = Math.floor((t - DEBUT) / H); return SERIES[p][Math.max(0, Math.min(N - 1, i))]; }
function prix(p, t) { const b = heureDe(p, t), f = ((t - DEBUT) % H) / H; return (b.o + (b.c - b.o) * f) * facteur(p, t); }
const fmt = (b, d) => [b.t, String(b.o), String(b.h), String(b.l), String(b.c), String(b.v), b.t + d - 1, String(b.qv), 0, String(b.tb)];

/* ── Binance simulé : données publiques, et le compte (signatures HMAC vérifiées) ── */
const CLES = {};          // clé API -> { publique (Ed25519) ou secret (HMAC), retrait }
const SOLDES = { EUR: { libre: 50, bloque: 0 } };
const ORDRES = new Map();
const APPELS = [];
let NUM = 5000;
const solde = (a) => (SOLDES[a] = SOLDES[a] || { libre: 0, bloque: 0 });
const rep = (statut, d) => ({ ok: statut < 400, status: statut, text: async () => JSON.stringify(d), json: async () => d });
const refus = (code, msg) => rep(400, { code, msg });
global.fetch = async function (url, o) {
  const u = new URL(String(url)), q = u.searchParams, m = (o && o.method) || 'GET';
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
    if (!SERIES[s]) return rep(400, { code: -1121, msg: 'Invalid symbol.' });
    if (iv === '1h') {
      const out = SERIES[s].filter((b) => b.t + H <= t && b.t >= depuis).map((b) => { const f = facteur(s, b.t); return Object.assign({}, b, { o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f }); });
      return rep(200, (depuis ? out.slice(0, lim) : out.slice(-lim)).map((b) => fmt(b, H)));
    }
    if (iv === '1m') {
      const out = [];
      for (let m0 = Math.max(Math.floor(depuis / 60000) * 60000, t - 16 * H); m0 + 60000 <= t && out.length < lim; m0 += 60000) { const a = prix(s, m0), z = prix(s, m0 + 59999); out.push(fmt({ t: m0, o: a, h: Math.max(a, z), l: Math.min(a, z), c: z, v: 1, qv: z, tb: 0.5 }, 60000)); }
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
  r = await api('POST', { op: 'creer', capital: 10, profil: 'equilibre' });
  egal(r.code, 200, 'la salle ouvre');
  const v = r.d.salle;
  egal([v.salle.mode, v.resume.mise], ['simulation', 10], 'en simulation, avec 10 €');
  vrai(v.resume.capital > 9.9 && v.resume.capital <= 10, 'au départ, seuls les frais et l\'écart du carnet entament le capital (' + v.resume.capital + ' €)');
  egal(Object.keys(v.equipe).length, 13, 'treize agents');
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

  /* 13. la ville : l'île de la Bourse, ses treize agents, les vrais chiffres */
  const ville = await VILLE.etat(db);
  egal([ville.company.id, ville.agents.length, ville.resume.ouverte], ['bourse', 13, true], 'la Bourse a son bâtiment et ses treize agents');
  vrai(ville.agents.every((x) => /^bsr_/.test(x.id) && x.company_id === 'bourse'), 'des agents à elle');
  const monde = await W.monde();
  vrai(monde.companies.some((x) => x.id === 'bourse') && monde.bourse && monde.bourse.ouverte, 'la ville de la tour reçoit la Bourse et ses chiffres');
  const fiche = await W.ficheAgent('bsr_garance');
  vrai(fiche && fiche.bourse && /stop|risque|Garance|positions|Aucune|surveiller/i.test(JSON.stringify(fiche.agent)), 'la fiche de Garance se lit');

  console.log('Bourse : ' + OK + ' vérifications passées');
})().catch((e) => { console.error(e); process.exit(1); });
