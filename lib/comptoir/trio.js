// Les trois maisons : pour démarrer (ou pour se lancer sur un thème), trois boutiques de secteur côte à côte, une par
// gamme de prix (petit prix, classique, premium). Margaux choisit trois secteurs qui marchent à leur niveau de prix ; Nils
// va chercher pour chacun les vraies fiches du catalogue du fournisseur ; la tour les chiffre (coût rendu en France, prix
// conseillé, marge, coût par vente que la pub peut payer) et les classe par un score que le code calcule et montre.
// Louis compare et lance la maison qu'il veut : ces produits deviennent les choix de départ de son assortiment.
//
// Coût : un appel à Claude pour les secteurs, un petit pour les noms en français (quelques centimes, sur la clé du
// compte) ; les recherches dans le catalogue du fournisseur sont gratuites. Rien n'est acheté.
'use strict';
const X = require('./equipe/commun');
const CJ = require('./cj');
const CAT = require('./catalogue');
const E = require('./economie');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const S = { type: 'string' };
const GAMMES = ['petit', 'classique', 'premium'];
const PRODUITS = 6, REQUETES = 3;
const cle = (c) => 'comptoir:trio:' + c.id;

const OUTIL = {
  name: 'trois_maisons', description: 'Rend trois boutiques de secteur, une par gamme de prix.',
  input_schema: {
    type: 'object', required: ['maisons'],
    properties: {
      maisons: { type: 'array', description: 'Exactement trois : une « petit », une « classique », une « premium ».', items: { type: 'object', required: ['gamme', 'secteur', 'angle', 'public', 'pourquoi', 'requetes_en'], properties: {
        gamme: { type: 'string', enum: GAMMES }, secteur: { type: 'string', description: 'le secteur en français, huit mots au plus (ex. « poêles et cheminées au bioéthanol »)' },
        angle: { type: 'string', description: 'ce qui distingue cette maison, en une phrase' }, public: { type: 'string', description: 'à qui elle vend, en une phrase' },
        pourquoi: { type: 'string', description: 'pourquoi ce secteur marche à ce prix en ce moment, en deux phrases concrètes' },
        requetes_en: { type: 'array', items: S, description: 'deux ou trois recherches anglaises (deux à quatre mots) pour trouver ses produits chez le grossiste' },
        a_eviter: { type: 'string', description: 'le piège de ce secteur (retours, casse, saison, concurrence), en une phrase' } } } }
    }
  }
};
const OUTIL_NOMS = { name: 'noms_fr', description: 'Rend le nom français de chaque produit.', input_schema: { type: 'object', required: ['noms'], properties: { noms: { type: 'array', items: { type: 'object', required: ['n', 'fr'], properties: { n: { type: 'integer' }, fr: { type: 'string', description: 'Le nom en français, court (huit mots au plus), comme sur une étiquette de magasin.' } } } } } } };

// Le score d'une fiche, calculé par le code et montré point par point : la marge, la pub, la popularité, le stock
function score(p) {
  const e = p.eco || {};
  const marge = Math.round(Math.min(35, Math.max(0, (Number(e.taux_marge) || 0) * 60)));
  const pub = ({ rentable: 25, serre: 15, difficile: 5, perte: 0 })[e.pub] || 0;
  const popularite = Math.round(Math.min(25, Math.log10((Number(p.listes) || 0) + 1) * 9));
  const stock = Number(p.stock) > 500 ? 10 : Number(p.stock) > 100 ? 6 : Number(p.stock) > 0 ? 3 : 0;
  const port = p.port_offert ? 5 : 0;
  return { total: Math.min(100, marge + pub + popularite + stock + port), marge, pub, popularite, stock, port };
}

async function lire(db, c) { const r = await db.one('hq_config', { eq: { key: cle(c) } }).catch(() => null); return (r && r.value) || null; }
async function ecrire(db, c, v) { await db.upsert('hq_config', { key: cle(c), value: v, updated_at: iso() }, { onConflict: 'key' }); return v; }

function demande(e) {
  e = e || {};
  return { theme: court(String(e.theme || '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim(), 120), consignes: court(String(e.consignes || '').replace(/[<>]/g, ' ').trim(), 600) };
}

async function proposer(db, c, e) {
  if (!CJ.branche(c)) return { erreur: 'Branche d\'abord ton fournisseur (Réglages, CJ Dropshipping) : les produits viennent de son catalogue.' };
  const d = demande(e);
  const system = `Tu es Margaux, la directrice d'une petite maison d'e-commerce française en dropshipping. Tu proposes trois BOUTIQUES DE SECTEUR pour démarrer, une par gamme de prix : une « petit » (des objets à moins de 8 $ à l'achat, vendus 10 à 25 € par lots, sur du contenu gratuit), une « classique » (8 à 35 $ à l'achat, vendus 30 à 90 €, où la pub payante peut être rentable), une « premium » (35 à 150 $ à l'achat, vendus 90 à 350 €, où la marque et la confiance font la vente).
Chaque secteur est assez large pour quatre à huit produits liés (un produit phare, ses compléments, ses accessoires), assez précis pour une marque. Le produit se montre en vidéo, se livre sans casse ni danger. Tu écartes : les vêtements et les chaussures (les tailles font les retours), la cosmétique, l'alimentaire, le médical, ce qui se branche sur le secteur sans norme claire, les batteries vendues seules, les combustibles, les armes, les contrefaçons.
Les trois secteurs sont différents entre eux. Tu es concret : pas de mots vagues, des secteurs qu'un grossiste chinois a vraiment.`;
  const prompt = [d.theme ? 'Le thème voulu par Louis : ' + d.theme : 'Louis n\'a pas donné de thème : choisis les trois secteurs les plus porteurs en France en ce moment.', d.consignes ? 'Ses consignes : ' + d.consignes : '', 'Nous sommes le ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + ' : pense à la saison qui vient.'].filter(Boolean).join('\n');
  const r = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL, maxTokens: 2500 });
  let cout = r.cout;
  // une maison par gamme, dans l'ordre ; ce qui manque ou se répète est écarté
  const maisons = GAMMES.map((g) => X.tableau(r.s.maisons).map((x) => X.obj(x)).find((x) => x.gamme === g)).filter(Boolean).map((x) => ({
    gamme: x.gamme, secteur: X.propre(x.secteur, 80), angle: X.propre(x.angle, 220), public: X.propre(x.public, 200), pourquoi: X.propre(x.pourquoi, 400), a_eviter: X.propre(x.a_eviter, 220),
    requetes: X.tableau(x.requetes_en).map((q) => court(String(q || '').replace(/[^A-Za-z0-9 '&-]+/g, ' ').replace(/\s+/g, ' ').trim(), 60)).filter((q) => q.length > 2).slice(0, REQUETES)
  })).filter((x) => x.secteur && x.requetes.length);
  if (!maisons.length) return { erreur: 'Margaux n\'a pas rendu de secteur exploitable : relance, ou donne un thème.' };
  // Nils : les vraies fiches de chaque secteur, dans sa gamme, les plus vendues d'abord
  const t = await E.taux(db);
  const connus = await CAT.nomsConnus(db).catch(() => ({}));
  for (const m of maisons) {
    const g = CAT.GAMMES[m.gamme], vus = new Map();
    for (const q of m.requetes) {
      const l = await CJ.lister(db, c, { mots: q, prix_min: g.min, prix_max: g.max, tri: 'ventes', page: 1, taille: 20 }).catch((x) => { if (x.code === 'cle' || x.code === 'jeton') throw x; return { produits: [] }; });
      X.tableau(l.produits).forEach((p) => { if (p.pid && p.image && !vus.has(p.pid) && !CAT.interdit(p.nom)) vus.set(p.pid, p); });
    }
    m.lus = vus.size;
    m.produits = Array.from(vus.values()).map((p) => { const eco = CAT.chiffrer(p, { usd: t.USD, assujetti: false }); const x = Object.assign({}, p, { eco }); return Object.assign(x, { score: score(x) }); })
      .sort((a, b) => b.score.total - a.score.total).slice(0, PRODUITS)
      .map((p) => ({ pid: p.pid, nom: p.nom, nom_fr: connus[p.pid] || null, image: p.image, url: p.url || null, prix_usd: p.prix_usd, listes: p.listes, stock: p.stock, port_offert: !!p.port_offert, score: p.score,
        chiffres: { rendu: p.eco.rendu, prix: p.eco.prix, marge: p.eco.marge, taux_marge: p.eco.taux_marge, cpa_max: p.eco.cpa_max, pub: p.eco.pub, port_estime: p.eco.port_estime } }));
    const ps = m.produits;
    const moy = (f) => (ps.length ? Math.round((ps.reduce((s, p) => s + (Number(f(p)) || 0), 0) / ps.length) * 100) / 100 : null);
    m.chiffres = { prix_moyen: moy((p) => p.chiffres.prix), marge_moyenne: moy((p) => p.chiffres.marge), cpa_moyen: moy((p) => p.chiffres.cpa_max), rentables: ps.filter((p) => p.chiffres.pub === 'rentable').length };
  }
  // les noms en français des produits montrés (un petit appel, gardés pour la tour)
  const aNommer = [].concat(...maisons.map((m) => m.produits)).filter((p) => !p.nom_fr).slice(0, 24);
  if (aNommer.length) {
    try {
      const rn = await X.appel(db, c, { usage: 'discuter', maxTokens: 1500, outil: OUTIL_NOMS, system: 'Tu traduis des noms de produits d\'un catalogue de grossiste, de l\'anglais vers le français. Un nom court et naturel, comme sur une étiquette de magasin : le type d\'objet d\'abord, puis ce qui le distingue. Tu enlèves les mots de vendeur (« hot », « new », « 2026 »).', prompt: aNommer.map((p, k) => (k + 1) + '. ' + p.nom).join('\n') });
      cout += rn.cout;
      X.tableau(rn.s.noms).forEach((x) => { const p = aNommer[Number(x && x.n) - 1]; const fr = court(String((x && x.fr) || '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\.$/, ''), 110); if (p && fr.length > 2) p.nom_fr = fr.charAt(0).toUpperCase() + fr.slice(1); });
    } catch (x) { if (x && x.code === 'budget') throw x; }
  }
  const v = await ecrire(db, c, { le: iso(), theme: d.theme, consignes: d.consignes, maisons, cout: Math.round(cout * 10000) / 10000 });
  return { trio: v, cout };
}

// Lancer une des trois maisons : le secteur, la gamme, l'angle et le public en consignes, ses produits comme choix de départ
async function lancer(db, c, gamme) {
  const t = await lire(db, c);
  const m = t && X.tableau(t.maisons).find((x) => x.gamme === gamme);
  if (!m) return { erreur: 'Cette proposition n\'existe plus : relance les trois maisons.' };
  if (m.maison_id) return { erreur: 'Cette maison est déjà lancée.' };
  const notes = [m.angle ? 'L\'angle : ' + m.angle : '', m.public ? 'Le public : ' + m.public : '', m.a_eviter ? 'À éviter : ' + m.a_eviter : '', t.consignes ? 'Consignes de Louis : ' + t.consignes : ''].filter(Boolean).join('\n');
  const r = await require('./maisons').creer(db, c, { secteur: m.secteur, gamme: m.gamme, notes, pids: m.produits.slice(0, PRODUITS).map((p) => p.pid) });
  if (r.erreur) return r;
  m.maison_id = r.boutique.id;
  await ecrire(db, c, t);
  return { boutique: r.boutique };
}

module.exports = { GAMMES, OUTIL, score, lire, proposer, lancer, demande };
