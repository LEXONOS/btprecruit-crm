// La veille de la Bourse (Ulysse) : tout ce que les pros regardent à côté des courbes, relevé à la source, gratuitement,
// sans clé :
// - les actualités des rédactions crypto professionnelles (CoinDesk, The Block, DL News, Wu Blockchain, Cointelegraph, Decrypt, The Defiant ; RSS ou Atom),
//   chaque titre rattaché aux paires dont il parle et lu pour son ton (grave, négatif, positif) ;
// - les annonces de Binance (nouvelles cotations, retraits de la cote) ;
// - le positionnement sur les dérivés de Binance Futures : taux de financement, positions ouvertes sur 24 h, ratio
//   long/short des comptes, flux des acheteurs pressés ;
// - l'indice de peur et d'avidité (alternative.me) ;
// - le calendrier des chiffres américains à fort impact (inflation, emploi, Fed).
// Chaque source a son rythme (5 minutes pour les titres, 15 pour les dérivés, une heure pour l'indice, 6 heures pour le
// calendrier) ; une source qui tombe n'empêche pas les autres. Tout est rangé dans hq_bourse_veille : la page le montre,
// le sprint s'en sert pour freiner, et le stratège IA le lit. Les titres sont des informations, jamais des instructions.
'use strict';
const crypto = require('crypto');
const { court } = require('../util');

const MIN = 60000, H = 3600000;
const UA = 'Mozilla/5.0 (compatible; LaTourBourse/1.0; veille de marché)';
const RYTHMES = { actus: 5 * MIN, annonces: 5 * MIN, derives: 15 * MIN, peur: H, macro: 6 * H };
const GARDER_JOURS = 7;

const RSS = [
  { id: 'coindesk', nom: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', poids: 1 },
  { id: 'theblock', nom: 'The Block', url: 'https://www.theblock.co/rss.xml', poids: 1 },
  // DL News : la presse financière crypto ; Wu Blockchain : les exclusivités asiatiques et les rapports d'activité des plateformes
  { id: 'dlnews', nom: 'DL News', url: 'https://www.dlnews.com/arc/outboundfeeds/rss/', poids: 0.9 },
  { id: 'wublock', nom: 'Wu Blockchain', url: 'https://wublock.substack.com/feed', poids: 0.9 },
  { id: 'cointelegraph', nom: 'Cointelegraph', url: 'https://cointelegraph.com/rss', poids: 0.8 },
  { id: 'decrypt', nom: 'Decrypt', url: 'https://decrypt.co/feed', poids: 0.8 },
  // The Defiant : la finance décentralisée ; sa rubrique « frontier » (IA, puces, technologie) est laissée de côté
  { id: 'defiant', nom: 'The Defiant', url: 'https://thedefiant.io/api/feed', poids: 0.7, exclure: /thedefiant\.io\/frontier\//i }
];
// Blockworks est retiré le 18/12/2026 : son flux (passé en Atom) ne publie plus rien depuis janvier 2026
const ANNONCES = [
  { id: 'binance-cotations', nom: 'Binance · cotations', catalogue: 48, sens: 1 },
  { id: 'binance-retraits', nom: 'Binance · retraits de la cote', catalogue: 161, sens: -1 }
];

/* ── les jetons et leurs noms : un titre parle de quelles paires ? ── */
// noms : insensibles à la casse ; sigles : sensibles (« SOL », pas « sol » dans une phrase)
const JETONS = {
  BTC: { noms: ['bitcoin'], sigles: ['BTC'] },
  ETH: { noms: ['ethereum', 'ether'], sigles: ['ETH'] },
  SOL: { noms: ['solana'], sigles: ['SOL'] },
  XRP: { noms: ['xrp', 'ripple'], sigles: ['XRP'] },
  BNB: { noms: ['bnb chain', 'binance coin'], sigles: ['BNB'] },
  ADA: { noms: ['cardano'], sigles: ['ADA'] },
  LINK: { noms: ['chainlink'], sigles: ['LINK'] },
  DOGE: { noms: ['dogecoin'], sigles: ['DOGE'] },
  AVAX: { noms: ['avalanche'], sigles: ['AVAX'] },
  DOT: { noms: ['polkadot'], sigles: ['DOT'] },
  LTC: { noms: ['litecoin'], sigles: ['LTC'] },
  TRX: { noms: ['tron network', 'tron blockchain'], sigles: ['TRX'] },
  SUI: { noms: ['sui network', 'sui blockchain'], sigles: ['SUI'] },
  PEPE: { noms: ['pepe coin', 'pepecoin', 'pepe memecoin'], sigles: ['PEPE'] },
  SHIB: { noms: ['shiba inu'], sigles: ['SHIB'] },
  WIF: { noms: ['dogwifhat'], sigles: ['WIF'] },
  TRUMP: { noms: ['trump memecoin', 'trump coin', 'trump token', 'official trump'], sigles: ['$TRUMP'] },
  NEAR: { noms: ['near protocol'], sigles: ['NEAR'] }
};
const echap = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MOTIFS = Object.keys(JETONS).map((b) => {
  const j = JETONS[b];
  const parts = [];
  if (j.noms.length) parts.push(new RegExp('(^|[^a-z])(' + j.noms.map(echap).join('|') + ')([^a-z]|$)', 'i'));
  j.sigles.forEach((s) => parts.push(new RegExp('(^|[^A-Za-z0-9$])' + echap(s) + '([^A-Za-z0-9]|$)')));
  return { base: b, parts };
});
function jetonsDe(titre) {
  const t = String(titre || '');
  return MOTIFS.filter((m) => m.parts.some((r) => r.test(t))).map((m) => m.base);
}
// le perpétuel de Binance Futures qui suit une base (les petits jetons s'échangent par mille)
const PERP = { PEPE: '1000PEPEUSDT', SHIB: '1000SHIBUSDT' };
const perpDe = (base) => PERP[base] || base + 'USDT';

/* ── le ton d'un titre (anglais) : grave, négatif, positif ── */
const TON = [
  { r: /\b(hack(ed|s|er|ers)?|exploit(ed|s)?|drain(ed|s)?|stolen|breach(ed)?|rug ?pull)\b/i, v: -1, grave: true, mot: 'piratage' },
  { r: /\b(lawsuit|sues?|sued|indict(ed|ment)?|fraud|subpoena|charged by|charges against)\b/i, v: -1, grave: true, mot: 'justice' },
  { r: /\b(delist(s|ed|ing)?|will remove|halts? (trading|withdrawals)|suspend(s|ed)? (trading|withdrawals))\b/i, v: -1, grave: true, mot: 'retrait de la cote' },
  { r: /\b(bankrupt(cy)?|insolven(t|cy)|collapse[sd]?|depeg(ged|s)?)\b/i, v: -1, grave: true, mot: 'faillite' },
  { r: /\b(probe|investigat(e|es|ed|ion)|crackdown|bans?|banned|sanction(s|ed)?)\b/i, v: -0.7, mot: 'régulateur' },
  { r: /\b(plunge[sd]?|crash(es|ed)?|tumble[sd]?|slump(s|ed)?|sell-?off|dump(s|ed)?|liquidat(ed|ions?)|outflows?|bloodbath|capitulat\w*)\b/i, v: -0.5, mot: 'chute' },
  { r: /\b(spot etf|etf approv\w*|approves? .{0,30}etf)\b/i, v: 1, mot: 'fonds indiciel' },
  { r: /\b(approv(al|ed|es)|inflows?|record high|all-time high|surge[sd]?|rall(y|ies|ied)|soar(s|ed)?|jump(s|ed)?|bull(ish|s)?|adopt(s|ed|ion)|partner(s|ship)?|upgrade[sd]?|mainnet|strategic reserve|rate cut)\b/i, v: 0.5, mot: 'hausse' },
  { r: /\b(fed|fomc|cpi|inflation|tariffs?|treasury|sec|powell)\b/i, v: 0, macro: true, mot: 'macro' }
];
// une parade ou un remboursement n'est pas une attaque : « protéger de », « rend les fonds volés »
const PARADE = /\b(protect(s|ed|ion)?|prevent(s|ed)?|defen[cs]e|against|guard(s|ed)?|recover(s|ed|y)?|return(s|ed)? (stolen|the)|refund(s|ed)?|reimburs\w*|bounty)\b/i;
function lireTon(titre) {
  let s = 0, grave = false, macro = false;
  const mots = [];
  TON.forEach((x) => { if (x.r.test(titre)) { s += x.v; if (x.grave) grave = true; if (x.macro) macro = true; if (mots.indexOf(x.mot) < 0) mots.push(x.mot); } });
  if (grave && PARADE.test(titre)) { grave = false; s = Math.max(s, 0); }
  return { ton: s <= -0.5 ? -1 : s >= 0.5 ? 1 : 0, grave, macro, mots };
}

/* ── lire une page distante ── */
async function lire(url, delai) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json, application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(delai || 9000) });
  const txt = await r.text();
  if (!r.ok) { const e = new Error('réponse ' + r.status); e.statut = r.status; throw e; }
  return txt;
}
async function lireJson(url, delai) { return JSON.parse(await lire(url, delai)); }

/* ── les flux RSS ── */
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', '#39': '\'', '#8217': '’', '#8216': '‘', '#8220': '“', '#8221': '”', '#8211': '–', '#8212': '—', '#038': '&' };
function nettoyer(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, k) => { const kk = k.toLowerCase(); if (ENTITES[kk]) return ENTITES[kk]; if (/^#x/.test(kk)) return String.fromCodePoint(parseInt(kk.slice(2), 16)); if (/^#/.test(kk)) return String.fromCodePoint(Number(kk.slice(1))); return m; })
    .replace(/\s+/g, ' ').trim();
}
function balise(bloc, nom) { const m = new RegExp('<' + nom + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + nom + '>', 'i').exec(bloc); return m ? nettoyer(m[1]) : ''; }
// une adresse d'article : http ou https seulement (jamais « javascript: » ni autre chose venue d'un flux), sans traceurs
function lienPropre(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return null;
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => x.searchParams.delete(k));
    return x.toString();
  } catch (e) { return null; }
}
// RSS (<item>) ou Atom (<entry>) ; les articles de plus de GARDER_JOURS jours sont écartés et comptés (un flux figé se voit)
function lireRss(xml, src, maintenant) {
  const t0 = maintenant || Date.now();
  const items = [];
  let ecartes = 0;
  const re = /<(item|entry)[\s>][\s\S]*?<\/\1>/gi;
  let m;
  while ((m = re.exec(xml)) && items.length < 40) {
    const b = m[0];
    const titre = court(balise(b, 'title'), 240);
    if (!titre) continue;
    let lien = balise(b, 'link') || balise(b, 'guid') || balise(b, 'id');
    if (!/^https?:/.test(lien)) { const g = /<link(?![^>]*rel="(?:enclosure|self|replies|related)")[^>]*href="([^"]+)"/i.exec(b); lien = g ? g[1] : ''; }
    const d = Date.parse(balise(b, 'pubDate') || balise(b, 'dc:date') || balise(b, 'published') || balise(b, 'updated'));
    const quand = Number.isFinite(d) ? Math.min(d, t0) : t0;
    if (t0 - quand > GARDER_JOURS * 24 * H) { ecartes++; continue; }
    const propre = lienPropre(lien);
    if (src.exclure && propre && src.exclure.test(propre)) continue;
    items.push(article(src, titre, propre, quand, src.poids));
  }
  items.ecartes = ecartes;
  return items;
}
function article(src, titre, lien, t, poids, force) {
  const bases = jetonsDe(titre);
  const ton = force || lireTon(titre);
  const importance = Math.min(1, (poids || 0.8) * (0.45 + (bases.length ? 0.25 : 0) + (ton.grave ? 0.3 : ton.macro ? 0.2 : ton.ton !== 0 ? 0.1 : 0)));
  return {
    cle: src.id + ':' + crypto.createHash('sha1').update(String(lien || titre)).digest('hex').slice(0, 16),
    genre: src.genre || 'actu', source: src.nom, titre, lien: lien || null, paires: bases.map((b) => b + 'EUR'),
    ton: ton.ton, poids: Math.round(importance * 100) / 100, publie_le: new Date(t).toISOString(),
    donnees: { grave: !!ton.grave, macro: !!ton.macro, mots: ton.mots || [], bases }
  };
}

/* ── les annonces de Binance ── */
function lireAnnonces(j, a) {
  const cat = j && j.data && j.data.catalogs && j.data.catalogs[0];
  return ((cat && cat.articles) || []).slice(0, 15).map((x) => {
    const titre = court(String(x.title || ''), 240);
    // les sigles entre parenthèses (cotation) ou en capitales (retrait de la cote : « Delist A, B and C »)
    const sigles = new Set();
    (titre.match(/\(([A-Z0-9]{2,12})\)/g) || []).forEach((s) => sigles.add(s.slice(1, -1)));
    if (a.sens < 0) (titre.match(/\b[A-Z0-9]{2,10}\b/g) || []).forEach((s) => { if (!/^(USD[TC]?|BUSD|FDUSD|EUR|TRY|BRL|ON|AND|THE|SPOT|MARGIN|PAIRS?|\d+)$/.test(s)) sigles.add(s); });
    const base = lireTon(titre);
    const item = article({ id: a.id, nom: a.nom, genre: 'annonce' }, titre, x.code ? 'https://www.binance.com/en/support/announcement/detail/' + x.code : null, Number(x.releaseDate) || Date.now(), 1,
      { ton: a.sens, grave: a.sens < 0 || base.grave, macro: false, mots: [a.sens > 0 ? 'cotation' : 'retrait de la cote'] });
    const bases = Array.from(new Set(item.donnees.bases.concat(Array.from(sigles).filter((s) => JETONS[s] || /^[A-Z]{2,6}$/.test(s)))));
    item.paires = bases.filter((b) => JETONS[b]).map((b) => b + 'EUR');
    item.donnees.bases = bases;
    return item;
  });
}

/* ── les dérivés de Binance Futures ── */
async function derives(bases) {
  const FAPI = 'https://fapi.binance.com';
  const index = await lireJson(FAPI + '/fapi/v1/premiumIndex', 10000);
  const parSym = Object.fromEntries((Array.isArray(index) ? index : []).map((x) => [x.symbol, x]));
  const out = {};
  await Promise.all(bases.map(async (b) => {
    const s = perpDe(b);
    const p = parSym[s];
    if (!p) return;
    const d = { perp: s, funding: Number(p.lastFundingRate), prochain: Number(p.nextFundingTime) || null, marque: Number(p.markPrice) };
    try {
      const oi = await lireJson(FAPI + '/futures/data/openInterestHist?symbol=' + s + '&period=1h&limit=25', 8000);
      if (Array.isArray(oi) && oi.length >= 2) {
        const a = Number(oi[0].sumOpenInterestValue), z = Number(oi[oi.length - 1].sumOpenInterestValue);
        d.oi = Math.round(z); d.oi_var24 = a > 0 ? Math.round((z / a - 1) * 10000) / 10000 : null;
      }
    } catch (e) { /* une série manque : le reste sert */ }
    try {
      const ls = await lireJson(FAPI + '/futures/data/globalLongShortAccountRatio?symbol=' + s + '&period=1h&limit=1', 8000);
      if (Array.isArray(ls) && ls[0]) { d.ls = Number(ls[0].longShortRatio); d.longs = Number(ls[0].longAccount); }
    } catch (e) { /* idem */ }
    try {
      const tk = await lireJson(FAPI + '/futures/data/takerlongshortRatio?symbol=' + s + '&period=1h&limit=4', 8000);
      if (Array.isArray(tk) && tk.length) d.presses = Math.round(tk.reduce((x, y) => x + Number(y.buySellRatio), 0) / tk.length * 1000) / 1000;
    } catch (e) { /* idem */ }
    out[b + 'EUR'] = d;
  }));
  if (!Object.keys(out).length) throw new Error('aucun perpétuel relevé');
  return out;
}

/* ── peur et avidité ── */
const LIBELLES = { 'Extreme Fear': 'Peur extrême', Fear: 'Peur', Neutral: 'Neutre', Greed: 'Avidité', 'Extreme Greed': 'Avidité extrême' };
function lirePeur(j) {
  const d = (j && j.data) || [];
  if (!d.length) throw new Error('indice vide');
  return { valeur: Number(d[0].value), libelle: LIBELLES[d[0].value_classification] || d[0].value_classification, hier: d[1] ? Number(d[1].value) : null, semaine: d[7] ? Number(d[7].value) : d[d.length - 1] ? Number(d[d.length - 1].value) : null, le: new Date(Number(d[0].timestamp) * 1000).toISOString() };
}

/* ── le calendrier américain ── */
const TITRES = [
  [/^core cpi/i, 'Inflation sous-jacente (CPI)'], [/^cpi/i, 'Inflation (CPI)'], [/^core pce/i, 'Inflation PCE sous-jacente'],
  [/non-farm|nfp/i, 'Créations d\'emplois (NFP)'], [/unemployment rate/i, 'Taux de chômage'], [/federal funds rate/i, 'Taux de la Fed'],
  [/fomc statement/i, 'Communiqué de la Fed'], [/fomc press conference/i, 'Conférence de presse de la Fed'], [/fomc meeting minutes/i, 'Compte rendu de la Fed'],
  [/^core ppi/i, 'Prix à la production sous-jacents (PPI)'], [/^ppi/i, 'Prix à la production (PPI)'], [/^core retail sales/i, 'Ventes au détail hors autos'], [/^retail sales/i, 'Ventes au détail'],
  [/gdp/i, 'Croissance (PIB)'], [/ism manufacturing/i, 'Industrie (ISM)'], [/ism services/i, 'Services (ISM)'], [/jolts/i, 'Offres d\'emploi (JOLTS)'],
  [/unemployment claims/i, 'Inscriptions au chômage'], [/powell/i, 'Discours de Powell (Fed)'], [/consumer sentiment|consumer confidence/i, 'Moral des ménages']
];
function lireMacro(j) {
  return (Array.isArray(j) ? j : []).filter((x) => x && x.country === 'USD' && x.impact === 'High').map((x) => {
    const t = Date.parse(x.date);
    const fr = (TITRES.find((p) => p[0].test(x.title || '')) || [null, null])[1];
    return { titre: fr || x.title, original: x.title, le: Number.isFinite(t) ? new Date(t).toISOString() : null, prevu: x.forecast || null, avant: x.previous || null };
  }).filter((x) => x.le).sort((a, b) => Date.parse(a.le) - Date.parse(b.le)).slice(0, 30);
}

/* ── le relevé : chaque source à son rythme, sous un verrou ── */
async function lireEtat(db) { try { return await db.one('hq_bourse_veille', { eq: { cle: 'etat' } }); } catch (e) { return null; } }
async function prendre(db, jeton) { try { return (await db.rpc('hq_lock', { p_name: 'bourse:veille', p_seconds: 90, p_owner: jeton })) !== false; } catch (e) { return true; } }
async function rendre(db, jeton) { try { await db.rpc('hq_unlock', { p_name: 'bourse:veille', p_owner: jeton }); } catch (e) { /* expire seul */ } }

// o : { bases (les jetons à suivre sur les dérivés), forcer, maintenant }
async function rafraichir(db, o) {
  o = o || {};
  const t = o.maintenant || Date.now();
  const ligne = await lireEtat(db);
  const e = Object.assign({ maj: {}, sources: {} }, (ligne && ligne.donnees) || {});
  const dus = Object.keys(RYTHMES).filter((k) => o.forcer || t - (e.maj[k] || 0) >= RYTHMES[k]);
  if (!dus.length) return { rien: true };
  const jeton = Math.random().toString(36).slice(2);
  if (!(await prendre(db, jeton))) return { verrou: true };
  const items = [];
  const sante = (nom, ok, extra) => { e.sources[nom] = Object.assign({ ok, le: new Date(t).toISOString() }, extra || {}); };
  const taches = [];
  try {
    if (dus.indexOf('actus') >= 0) {
      RSS.forEach((s) => taches.push(lire(s.url).then((xml) => {
        const l = lireRss(xml, s, t);
        items.push.apply(items, l);
        if (!l.length && l.ecartes) sante(s.nom, false, { erreur: 'flux figé : rien de moins de ' + GARDER_JOURS + ' jours' });
        else sante(s.nom, true, { n: l.length });
      }).catch((x) => sante(s.nom, false, { erreur: court(x.message, 120) }))));
      e.maj.actus = t;
    }
    if (dus.indexOf('annonces') >= 0) {
      ANNONCES.forEach((a) => taches.push(lireJson('https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&catalogId=' + a.catalogue + '&pageNo=1&pageSize=15')
        .then((j) => { const l = lireAnnonces(j, a); items.push.apply(items, l); sante(a.nom, true, { n: l.length }); }).catch((x) => sante(a.nom, false, { erreur: court(x.message, 120) }))));
      e.maj.annonces = t;
    }
    if (dus.indexOf('derives') >= 0) {
      const bases = Array.from(new Set((o.bases && o.bases.length ? o.bases : ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'LINK', 'DOGE']).filter(Boolean)));
      taches.push(derives(bases).then((d) => { e.derives = d; e.derives_le = new Date(t).toISOString(); sante('Binance Futures', true, { n: Object.keys(d).length }); }).catch((x) => sante('Binance Futures', false, { erreur: court(x.message, 120) })));
      e.maj.derives = t;
    }
    if (dus.indexOf('peur') >= 0) {
      taches.push(lireJson('https://api.alternative.me/fng/?limit=8').then((j) => { e.peur = lirePeur(j); sante('Peur et avidité', true); }).catch((x) => sante('Peur et avidité', false, { erreur: court(x.message, 120) })));
      e.maj.peur = t;
    }
    if (dus.indexOf('macro') >= 0) {
      taches.push(lireJson('https://nfs.faireconomy.media/ff_calendar_thisweek.json').then((j) => { e.macro = lireMacro(j); sante('Calendrier américain', true, { n: e.macro.length }); }).catch((x) => sante('Calendrier américain', false, { erreur: court(x.message, 120) })));
      e.maj.macro = t;
    }
    await Promise.all(taches);
    // la santé ne garde que les sources suivies aujourd'hui (une source retirée ne traîne pas dans la page)
    const suivies = new Set(RSS.map((s) => s.nom).concat(ANNONCES.map((a) => a.nom), ['Binance Futures', 'Peur et avidité', 'Calendrier américain']));
    Object.keys(e.sources).forEach((k) => { if (!suivies.has(k)) delete e.sources[k]; });
    // les titres déjà vus sont ignorés (la clé est la source et l'adresse de l'article)
    const recents = items.filter((x) => t - Date.parse(x.publie_le) < GARDER_JOURS * 24 * H);
    if (recents.length) await db.insert('hq_bourse_veille', recents, { onConflict: 'cle', ignoreDuplicates: true, returning: false }).catch(() => null);
    e.le = new Date(t).toISOString();
    await db.upsert('hq_bourse_veille', [{ cle: 'etat', genre: 'etat', source: 'tour', titre: 'état de la veille', donnees: e, publie_le: new Date(t).toISOString() }], { onConflict: 'cle' });
    if (dus.indexOf('actus') >= 0 && new Date(t).getUTCHours() === 3) await db.remove('hq_bourse_veille', { lt: { publie_le: new Date(t - GARDER_JOURS * 24 * H).toISOString() }, neq: { cle: 'etat' } }).catch(() => null);
    return { ok: true, dus, titres: recents.length, sources: e.sources };
  } finally { await rendre(db, jeton); }
}

// Ce que la salle lit de la veille : l'état (dérivés, peur, calendrier, santé des sources) et les derniers titres
async function contexte(db, o) {
  o = o || {};
  const [ligne, items] = await Promise.all([lireEtat(db), db.select('hq_bourse_veille', { select: 'cle,genre,source,titre,lien,paires,ton,poids,publie_le,donnees', in: { genre: ['actu', 'annonce'] }, order: 'publie_le.desc', limit: o.limite || 60 }).catch(() => [])]);
  const e = (ligne && ligne.donnees) || {};
  return { le: e.le || null, peur: e.peur || null, derives: e.derives || {}, derives_le: e.derives_le || null, macro: e.macro || [], sources: e.sources || {}, items: items || [] };
}

// Les titres récents qui touchent une paire (3 heures par défaut)
function titresDe(ctx, paire, t, heures) {
  const lim = (heures || 3) * H;
  return ((ctx && ctx.items) || []).filter((x) => (x.paires || []).indexOf(paire) >= 0 && t - Date.parse(x.publie_le) <= lim && Date.parse(x.publie_le) <= t + 5 * MIN);
}
// Recouper un titre (principe A6) : « officiel » pour une annonce de Binance, « recoupe » quand une autre rédaction
// parle des mêmes jetons dans le même sens à moins de 6 heures, « seul » sinon : une rumeur tant que rien ne la confirme.
// Un titre qui ne nomme aucun jeton n'est pas classé (null).
function recoupement(items, x, heures) {
  if (!x) return null;
  if (x.genre === 'annonce') return 'officiel';
  const paires = x.paires || [];
  if (!paires.length) return null;
  const t = Date.parse(x.publie_le), w = (heures || 6) * 3600000, sens = Math.sign(x.ton || 0);
  const autre = (items || []).some((y) => y !== x && y.cle !== x.cle && y.source !== x.source && Math.abs(Date.parse(y.publie_le) - t) <= w
    && Math.sign(y.ton || 0) === sens && (y.paires || []).some((p) => paires.indexOf(p) >= 0));
  return autre ? 'recoupe' : 'seul';
}
// La mauvaise nouvelle la plus solide sur une paire ces dernières heures : officielle, recoupée, seule, ou aucune.
// Diane s'en sert pour distinguer une chute justifiée d'une panique sur une rumeur.
function nouvellesDe(ctx, paire, t, heures) {
  const w = (heures || 6) * 3600000;
  const items = (ctx && ctx.items) || [];
  const neg = items.filter((x) => (x.paires || []).indexOf(paire) >= 0 && x.ton < 0 && t - Date.parse(x.publie_le) <= w && Date.parse(x.publie_le) <= t + 300000);
  if (!neg.length) return { niveau: 'aucune', n: 0 };
  const rangs = { officiel: 3, recoupe: 2, seul: 1 };
  let meilleur = null;
  neg.forEach((x) => { const r = recoupement(items, x, 6) || 'seul'; if (!meilleur || rangs[r] > rangs[meilleur.niveau]) meilleur = { niveau: r, titre: x.titre, source: x.source, le: x.publie_le }; });
  return Object.assign(meilleur, { n: neg.length, sources: new Set(neg.map((x) => x.source)).size });
}
// Une mauvaise nouvelle grave sur une paire dans les dernières heures
function alerte(ctx, paire, t, heures) {
  return titresDe(ctx, paire, t, heures || 6).find((x) => x.ton < 0 && x.donnees && x.donnees.grave) || null;
}
// Un chiffre américain à fort impact à moins de `minutes` (avant ou après)
function macroProche(ctx, t, minutes) {
  const lim = (minutes || 20) * MIN;
  return ((ctx && ctx.macro) || []).find((m) => Math.abs(Date.parse(m.le) - t) <= lim) || null;
}
function prochainMacro(ctx, t) { return ((ctx && ctx.macro) || []).find((m) => Date.parse(m.le) >= t - 30 * MIN) || null; }

module.exports = { RSS, ANNONCES, RYTHMES, JETONS, jetonsDe, lireTon, lireRss, lireAnnonces, lirePeur, lireMacro, perpDe, rafraichir, contexte, titresDe, alerte, recoupement, nouvellesDe, macroProche, prochainMacro };
