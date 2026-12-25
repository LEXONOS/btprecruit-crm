// Les chiffres du Comptoir : calculés par le code, jamais par l'IA. Les agents apportent des faits (prix vus chez les
// fournisseurs et les concurrents, coûts de clic observés) ; ce module en tire le coût rendu, la marge, le coût
// d'acquisition maximum, le ROAS de rentabilité et des scénarios de publicité. Chaque résultat garde ses hypothèses,
// pour que Louis voie d'où vient chaque chiffre et puisse les changer.
'use strict';

const STRIPE = { pct: 0.015, fixe: 0.25 };   // cartes standard de l'Espace économique européen
const DROIT_UE = 3;                          // € par colis d'un seul produit venu de hors UE (≤ 150 €), du 1er juillet 2026 au 1er juillet 2028
const TVA = 0.2;
const DEFAUT = { cpc: 0.45, emballage: 0.4, budget_jour: 20 };
// La part des visiteurs qui achète baisse quand le prix monte : une boutique neuve, sans avis, sur des clics payés.
// Les repères (déc. 2026) : 1,3 % en moyenne sur les boutiques Shopify, 2,8 % pour les 20 % meilleures (Littledata) ;
// 0,94 % pour le luxe et les bijoux, 1,41 % pour la maison et l'ameublement (Dynamic Yield) ; le clic Shopping médian
// en Europe autour de 0,36 à 0,38 € (smec), d'où 0,45 € par prudence. La tour supposait 2 % quel que soit le prix :
// une lampe à 100 € y paraissait rentable alors qu'elle perdait de l'argent à 1 % (Allumo, 25 déc.).
// Le scénario moyen suit cette courbe (interpolée sur le logarithme du prix), le prudent en vaut 60 %, le bon 150 %.
const COURBE = [[20, 0.02], [50, 0.014], [100, 0.01], [250, 0.0075], [600, 0.005]];
function conversionDe(prix) {
  const p = Math.max(1, Number(prix) || 0);
  if (p <= COURBE[0][0]) return COURBE[0][1];
  for (let k = 1; k < COURBE.length; k++) {
    const [p0, c0] = COURBE[k - 1], [p1, c1] = COURBE[k];
    if (p <= p1) return c0 + (c1 - c0) * (Math.log(p / p0) / Math.log(p1 / p0));
  }
  return COURBE[COURBE.length - 1][1];
}
const r4 = (x) => Math.round(x * 10000) / 10000;
function conversionsDe(prix) { const m = conversionDe(prix); return { conversion_prudente: r4(m * 0.6), conversion: r4(m), conversion_bonne: r4(m * 1.5) }; }

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const pos = (x, d) => { const n = Number(x); return Number.isFinite(n) && n >= 0 ? n : d; };

// Une offre de fournisseur rendue en France : produit + port + droit de douane + TVA d'import non récupérable
function coutRendu(o) {
  o = o || {};
  const achat = pos(o.achat, 0), port = pos(o.port, 0), horsUe = o.hors_ue !== false;
  const droit = horsUe ? DROIT_UE : 0;
  // en franchise de TVA, la TVA payée à l'import n'est pas récupérable : c'est un coût
  const tvaImport = horsUe && !o.assujetti ? (achat + port + droit) * TVA : 0;
  return { achat: r2(achat), port: r2(port), droit: r2(droit), tva_import: r2(tvaImport), total: r2(achat + port + droit + tvaImport) };
}

// L'économie d'une vente : prix TTC, coûts, marge avant pub, CPA maximum, ROAS de rentabilité
function uniteDeVente(o) {
  o = o || {};
  const prix = pos(o.prix, 0);
  const cr = coutRendu(o);
  const tvaVente = o.assujetti ? prix - prix / (1 + TVA) : 0;
  const net = prix - tvaVente;
  const paiement = prix > 0 ? prix * STRIPE.pct + STRIPE.fixe : 0;
  const emballage = pos(o.emballage, DEFAUT.emballage);
  const marge = net - cr.total - paiement - emballage;
  return {
    prix: r2(prix), tva_vente: r2(tvaVente), chiffre_net: r2(net), cout_rendu: cr, paiement: r2(paiement), emballage: r2(emballage),
    marge: r2(marge), taux_marge: net > 0 ? Math.round((marge / net) * 1000) / 10 : 0, multiple: cr.total > 0 ? Math.round((prix / cr.total) * 10) / 10 : null,
    cpa_max: r2(Math.max(0, marge)), roas_seuil: marge > 0 ? Math.round((prix / marge) * 100) / 100 : null
  };
}

// Trois scénarios de publicité (coût par clic, taux de conversion) pour un budget du jour
function hypotheses(prix, h) { return Object.assign({}, DEFAUT, conversionsDe(prix), h || {}); }
function scenarios(u, h) {
  h = hypotheses((u || {}).prix, h);
  const cpc = pos(h.cpc, DEFAUT.cpc), budget = pos(h.budget_jour, DEFAUT.budget_jour);
  return [['prudent', h.conversion_prudente], ['moyen', h.conversion], ['bon', h.conversion_bonne]].map(([nom, cv]) => {
    const conv = Math.max(0.001, pos(cv, conversionDe((u || {}).prix)));
    const cpa = cpc / conv;
    const ventes = budget / cpa;
    const parVente = (u.marge || 0) - cpa;
    return { nom, cpc: r2(cpc), conversion: Math.round(conv * 1000) / 10, cpa: r2(cpa), ventes_jour: Math.round(ventes * 10) / 10, benefice_vente: r2(parVente), benefice_jour: r2(parVente * ventes), roas: cpa > 0 ? Math.round(((u.prix || 0) / cpa) * 100) / 100 : null };
  });
}

// Les prix qui se lisent bien : à ,90 sous 100 €, à 9 de 100 à 500 €, à 49 ou 99 au-delà
const PRIX_LISIBLES = (() => {
  const xs = [];
  for (let p = 9.9; p < 100; p += 1) xs.push(Math.round(p * 100) / 100);
  for (let p = 109; p < 500; p += 10) xs.push(p);
  for (let p = 549; p <= 2999; p += 50) xs.push(p);
  return xs;
})();
// Le prix qui rend la vente rentable au CPA visé (avec la même structure de coûts), arrondi à ,90 au-dessus
function prixPourCpa(o, cpaVise) {
  for (const p of PRIX_LISIBLES) {
    const u = uniteDeVente(Object.assign({}, o, { prix: p }));
    if (u.marge >= cpaVise) return p;
  }
  return null;
}
// Le premier prix lisible qui ne perd rien avant la pub
function prixSansPerte(o) {
  for (const p of PRIX_LISIBLES) if (uniteDeVente(Object.assign({}, o, { prix: p })).marge > 0) return p;
  return null;
}
// Le premier prix lisible rentable au scénario moyen : le coût d'une vente par la pub y suit la conversion de ce prix
function prixRentable(o, h) {
  for (const p of PRIX_LISIBLES) {
    const u = uniteDeVente(Object.assign({}, o, { prix: p }));
    const hh = hypotheses(p, h);
    if (u.marge > 0 && u.marge >= pos(hh.cpc, DEFAUT.cpc) / Math.max(0.001, pos(hh.conversion, conversionDe(p)))) return p;
  }
  return null;
}

// Tout ce qu'on sait dire d'un produit à un prix donné
// seuil_conversion : la part des visiteurs (en %) qui doit acheter pour que la pub se paie ; conversion_attendue : ce
// qu'une boutique neuve fait d'ordinaire à ce prix (le scénario moyen)
function bilan(o, h) {
  const u = uniteDeVente(o);
  const sc = scenarios(u, h);
  const moyen = sc[1], hh = hypotheses(u.prix, h);
  const cpc = pos(hh.cpc, DEFAUT.cpc);
  return {
    unite: u, scenarios: sc, prix_rentable_moyen: prixRentable(o, h), prix_sans_perte: u.marge > 0 ? null : prixSansPerte(o),
    seuil_conversion: u.marge > 0 ? Math.round((cpc / u.marge) * 10000) / 100 : null, conversion_attendue: moyen.conversion,
    verdict: u.marge <= 0 ? 'perte' : moyen.benefice_vente > 0 ? 'rentable' : sc[2].benefice_vente > 0 ? 'serre' : 'difficile',
    hypotheses: Object.assign({}, hh, { stripe: STRIPE.pct * 100 + ' % + ' + STRIPE.fixe + ' €', droit_ue: DROIT_UE, tva: TVA * 100, assujetti: !!o.assujetti })
  };
}
// L'économie d'une offre avec les hypothèses d'aujourd'hui : recalculée depuis sa base (coût, port, douane) et son
// prix, pour qu'un verdict enregistré avant un changement des hypothèses ne mente pas ; la copie enregistrée sinon
function actuelle(offre) {
  const o = offre || {}, e = o.economie;
  if (!e) return null;
  const prix = Number(o.prix) > 0 ? Number(o.prix) : Number((e.unite || {}).prix) || 0;
  if (!e.base || !(prix > 0)) return e;
  return Object.assign(bilan(Object.assign({}, e.base, { prix })), { base: e.base, le: e.le || null });
}
// Une pièce que la pub peut payer : rentable au scénario moyen, ou serrée (rentable si la pub marche bien)
const PAIE_LA_PUB = ['rentable', 'serre'];

// Le score d'une idée de produit, sur 100, avec son détail (chaque critère de 1 à 5, pondéré)
const POIDS = { demande: 20, marge: 25, concurrence: 15, video: 15, tendance: 10, risque: 15 };
function noteMarge(roasSeuil) { if (!roasSeuil) return 1; if (roasSeuil <= 1.8) return 5; if (roasSeuil <= 2.3) return 4; if (roasSeuil <= 3) return 3; if (roasSeuil <= 4) return 2; return 1; }
function score(c, u) {
  const b = (x) => Math.max(1, Math.min(5, Math.round(Number(x) || 3)));
  const d = {
    demande: b(c.demande), marge: noteMarge(u && u.roas_seuil), concurrence: 6 - b(c.concurrence), video: b(c.demonstrable),
    tendance: c.tendance === 'hausse' ? 5 : c.tendance === 'baisse' ? 1 : 3, risque: 6 - b(c.risque)
  };
  const total = Object.keys(POIDS).reduce((s, k) => s + d[k] * POIDS[k], 0) / 5;
  return { total: Math.round(total), detail: d, poids: POIDS };
}

// Les taux de change du jour (BCE) : combien d'euros pour 1 dollar et pour 1 yuan, gardés 24 heures ; des taux de
// secours si la BCE ne répond pas
let CHANGE = null, FORCE_CHANGE = null;
const SECOURS = { USD: 0.92, CNY: 0.127, EUR: 1 };
function forcerChange(x) { FORCE_CHANGE = x; }
async function taux(db) {
  if (FORCE_CHANGE) return Object.assign({}, SECOURS, FORCE_CHANGE);
  if (CHANGE && Date.now() - CHANGE.le < 86400000) return CHANGE.taux;
  const cle = 'comptoir:change';
  const r = db ? await db.one('hq_config', { eq: { key: cle } }).catch(() => null) : null;
  if (r && r.value && r.value.taux && Date.now() - Date.parse(r.value.le) < 86400000) { CHANGE = { taux: r.value.taux, le: Date.parse(r.value.le) }; return r.value.taux; }
  const t = Object.assign({}, SECOURS, { source: 'secours' });
  try {
    const x = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { signal: AbortSignal.timeout(6000) });
    const xml = await x.text();
    ['USD', 'CNY'].forEach((d) => { const m = new RegExp("currency=['\"]" + d + "['\"]\\s+rate=['\"]([\\d.]+)['\"]").exec(xml); if (m && Number(m[1]) > 0) t[d] = Math.round((1 / Number(m[1])) * 100000) / 100000; });
    const j = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml);
    if (j) { t.source = 'BCE'; t.jour = j[1]; }
  } catch (e) { /* les taux de secours */ }
  CHANGE = { taux: t, le: Date.now() };
  if (db) await db.upsert('hq_config', { key: cle, value: { taux: t, le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' }).catch(() => null);
  return t;
}
async function usdEnEur(db) { return (await taux(db)).USD; }
// un montant dans une devise, en euros
function enEur(montant, devise, t) { const n = Number(montant); if (!Number.isFinite(n) || n < 0) return null; const d = String(devise || 'EUR').toUpperCase(); const k = d === 'RMB' ? 'CNY' : d; return Math.round(n * ((t || SECOURS)[k] || (k === 'EUR' ? 1 : SECOURS.USD)) * 100) / 100; }

module.exports = { coutRendu, uniteDeVente, scenarios, bilan, actuelle, prixPourCpa, prixSansPerte, prixRentable, conversionDe, conversionsDe, hypotheses, score, taux, usdEnEur, enEur, forcerChange, DEFAUT, COURBE, PRIX_LISIBLES, PAIE_LA_PUB, DROIT_UE, STRIPE, TVA, POIDS, SECOURS, r2 };
