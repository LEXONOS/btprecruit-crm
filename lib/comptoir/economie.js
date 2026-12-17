// Les chiffres du Comptoir : calculés par le code, jamais par l'IA. Les agents apportent des faits (prix vus chez les
// fournisseurs et les concurrents, coûts de clic observés) ; ce module en tire le coût rendu, la marge, le coût
// d'acquisition maximum, le ROAS de rentabilité et des scénarios de publicité. Chaque résultat garde ses hypothèses,
// pour que Louis voie d'où vient chaque chiffre et puisse les changer.
'use strict';

const STRIPE = { pct: 0.015, fixe: 0.25 };   // cartes standard de l'Espace économique européen
const DROIT_UE = 3;                          // € par colis d'un seul produit venu de hors UE (≤ 150 €), du 1er juillet 2026 au 1er juillet 2028
const TVA = 0.2;
const DEFAUT = { cpc: 0.45, conversion: 0.02, conversion_prudente: 0.012, conversion_bonne: 0.03, emballage: 0.4, budget_jour: 20 };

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
function scenarios(u, h) {
  h = Object.assign({}, DEFAUT, h || {});
  const cpc = pos(h.cpc, DEFAUT.cpc), budget = pos(h.budget_jour, DEFAUT.budget_jour);
  return [['prudent', h.conversion_prudente], ['moyen', h.conversion], ['bon', h.conversion_bonne]].map(([nom, cv]) => {
    const conv = Math.max(0.001, pos(cv, DEFAUT.conversion));
    const cpa = cpc / conv;
    const ventes = budget / cpa;
    const parVente = (u.marge || 0) - cpa;
    return { nom, cpc: r2(cpc), conversion: Math.round(conv * 1000) / 10, cpa: r2(cpa), ventes_jour: Math.round(ventes * 10) / 10, benefice_vente: r2(parVente), benefice_jour: r2(parVente * ventes), roas: cpa > 0 ? Math.round(((u.prix || 0) / cpa) * 100) / 100 : null };
  });
}

// Le prix qui rend la vente rentable au CPA visé (avec la même structure de coûts), arrondi à ,90 au-dessus
function prixPourCpa(o, cpaVise) {
  for (let p = 9.9; p <= 499.9; p += 1) {
    const u = uniteDeVente(Object.assign({}, o, { prix: p }));
    if (u.marge >= cpaVise) return Math.round(p * 100) / 100;
  }
  return null;
}

// Tout ce qu'on sait dire d'un produit à un prix donné
function bilan(o, h) {
  const u = uniteDeVente(o);
  const sc = scenarios(u, h);
  const moyen = sc[1];
  return {
    unite: u, scenarios: sc, prix_rentable_moyen: prixPourCpa(o, moyen.cpa),
    verdict: u.marge <= 0 ? 'perte' : moyen.benefice_vente > 0 ? 'rentable' : sc[2].benefice_vente > 0 ? 'serre' : 'difficile',
    hypotheses: Object.assign({}, DEFAUT, h || {}, { stripe: STRIPE.pct * 100 + ' % + ' + STRIPE.fixe + ' €', droit_ue: DROIT_UE, tva: TVA * 100, assujetti: !!o.assujetti })
  };
}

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

module.exports = { coutRendu, uniteDeVente, scenarios, bilan, prixPourCpa, score, taux, usdEnEur, enEur, forcerChange, DEFAUT, DROIT_UE, STRIPE, TVA, POIDS, SECOURS, r2 };
