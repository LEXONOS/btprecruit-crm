// Les deux missions propres à une maison (une boutique de secteur) :
//
// - L'assortiment (Nils) : à partir du secteur et de la gamme que Louis a donnés, les familles de produits à chercher, la
//   recherche dans le catalogue du fournisseur (CJ, sa clé), les chiffres de chaque produit (coût rendu en France, prix
//   conseillé, marge, coût par vente supportable : catalogue.chiffrer, sans IA), puis le choix de quatre à huit produits
//   qui font une vraie boutique : un produit phare, des compléments et des accessoires qui remplissent le panier, classés
//   par potentiel avec leurs raisons. Rien n'est inventé : chaque produit est une fiche du catalogue, avec ses photos.
//   Louis valide (op maison_valider) ; chaque produit retenu devient une boutique de la maison et part en fabrication.
// - L'accueil (Basile) : la page d'entrée de la maison (la promesse, les collections, l'histoire, les engagements, les
//   questions), écrite avec la marque, la plateforme et les études de la maison. Les cartes des produits viennent des
//   produits eux-mêmes (leur nom, leur prix, leur vraie photo) au moment de la publication.
'use strict';
const X = require('./commun');
const K = require('../index');
const CJ = require('../cj');
const CAT = require('../catalogue');
const E = require('../economie');
const { court } = require('../../util');

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const tableau = (x) => (Array.isArray(x) ? x : []);
const iso = () => new Date().toISOString();
const S = { type: 'string' };
const ROLES = { phare: 'le produit phare', complement: 'un complément du produit phare', accessoire: 'un accessoire qui remplit le panier', entree: 'le prix d\'entrée de la maison', premium: 'la version haut de gamme' };
const CHOIX_MIN = 3, CHOIX_MAX = 8, CANDIDATS_MAX = 60, REQUETES_MAX = 5;

/* ── Nils : le plan de recherche ── */
const OUTIL_PLAN = {
  name: 'plan_assortiment', description: 'Rend le plan de recherche de l\'assortiment d\'une boutique de secteur.',
  input_schema: {
    type: 'object', required: ['familles', 'exclure'],
    properties: {
      familles: { type: 'array', description: 'Trois à cinq familles de produits qui font la boutique (le produit phare, ses compléments, ses accessoires).', items: { type: 'object', required: ['cle', 'nom', 'requete_en'], properties: {
        cle: { type: 'string', description: 'un mot en minuscules, sans accent (ex. poeles)' }, nom: { type: 'string', description: 'le nom de la collection, en français, court' }, texte: { type: 'string', description: 'une phrase : ce que la famille apporte au client' },
        requete_en: { type: 'string', description: 'deux à quatre mots-clés anglais pour le moteur du catalogue du grossiste' } } } },
      exclure: { type: 'array', items: S, description: 'Ce qu\'on ne vend pas dans cette maison (dangereux, réglementé, hors sujet), en mots simples.' },
      public: { type: 'string', description: 'À qui la maison s\'adresse, en une phrase.' }
    }
  }
};
/* ── Nils : le choix ── */
const OUTIL_CHOIX = {
  name: 'choix_assortiment', description: 'Rend l\'assortiment retenu, classé par potentiel.',
  input_schema: {
    type: 'object', required: ['produits', 'resume'],
    properties: {
      resume: { type: 'string', description: 'Pourquoi cet assortiment fait une boutique qui vend, en trois phrases, chiffres à l\'appui.' },
      produits: { type: 'array', description: 'De ' + CHOIX_MIN + ' à ' + CHOIX_MAX + ' produits, du plus fort potentiel au plus faible.', items: { type: 'object', required: ['pid', 'nom_fr', 'role', 'famille', 'potentiel', 'pourquoi'], properties: {
        pid: { type: 'string', description: 'l\'identifiant de la fiche, recopié tel quel' }, nom_fr: { type: 'string', description: 'un nom français simple et vrai pour ce produit (six mots au plus)' },
        role: { type: 'string', enum: Object.keys(ROLES) }, famille: { type: 'string', description: 'la clé d\'une des familles' },
        potentiel: { type: 'integer', minimum: 0, maximum: 100, description: 'sa chance de bien se vendre dans cette maison : marge, prix accepté, popularité chez les vendeurs, stock, délai' },
        pourquoi: { type: 'string', description: 'une ou deux phrases, avec ses chiffres' }, risques: { type: 'string', description: 'ce qui peut coincer (retours, casse, délai), en une phrase ; vide sinon' } } } },
      ecartes: { type: 'array', items: { type: 'object', required: ['pid', 'raison'], properties: { pid: S, raison: S } }, description: 'Les produits intéressants mais écartés, et pourquoi (dix au plus).' }
    }
  }
};

async function plan(db, c, b) {
  const s = obj(b.source), r = K.reglagesDe(b);
  const system = `Tu es Nils, le responsable du sourcing d'une marque e-commerce française en dropshipping. Tu composes une BOUTIQUE DE SECTEUR : pas un produit seul, mais une maison qui vend une famille d'objets liés, où le client trouve le produit principal, ce qui va avec et ce qui le complète (le panier moyen monte).
Tu prépares la recherche dans le catalogue d'un grossiste (en anglais). Tu écartes d'office ce qui est dangereux ou réglementé à expédier (liquides inflammables, carburants, bonbonnes, batteries au lithium vendues seules, armes, produits médicaux, cosmétiques à appliquer sur la peau, aliments), les contrefaçons, et les vêtements ou chaussures (les tailles font les retours).`;
  const prompt = ['Secteur de la maison : ' + s.secteur, 'Gamme : ' + (CAT.GAMMES[s.gamme] || CAT.GAMMES.classique).nom + ' (' + (CAT.POSITION[s.gamme] || CAT.POSITION.classique) + ')', 'Pays de vente : ' + r.pays.join(', '), s.notes ? 'Consignes de Louis : ' + s.notes : ''].filter(Boolean).join('\n');
  const res = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL_PLAN, maxTokens: 1500 });
  const familles = tableau(res.s.familles).map((f) => ({ cle: String(obj(f).cle || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30), nom: X.propre(obj(f).nom, 40), texte: X.propre(obj(f).texte, 200), requete_en: court(String(obj(f).requete_en || '').replace(/[^A-Za-z0-9 '&-]+/g, ' ').replace(/\s+/g, ' ').trim(), 60) }))
    .filter((f, k, t) => f.cle && f.nom && f.requete_en.length > 2 && t.findIndex((y) => y.cle === f.cle) === k).slice(0, REQUETES_MAX);
  if (!familles.length) throw new Error('Nils n\'a pas trouvé de familles de produits à chercher pour ce secteur.');
  return { familles, exclure: tableau(res.s.exclure).map((x) => X.propre(x, 80)).filter(Boolean).slice(0, 12), public: X.propre(res.s.public, 200), cout: res.cout };
}

// Les candidats : chaque famille cherchée dans le catalogue, dans la gamme de prix, les plus vendus d'abord ; puis les
// fiches que Louis avait déjà choisies ; chacun chiffré (le port estimé tant qu'il n'est pas demandé au fournisseur)
async function candidats(db, c, b, familles) {
  const s = obj(b.source), g = CAT.GAMMES[s.gamme] || CAT.GAMMES.classique;
  const t = await E.taux(db);
  const vus = new Map(), exclus = [];
  for (const f of familles) {
    const r = await CJ.lister(db, c, { mots: f.requete_en, prix_min: g.min, prix_max: g.max, tri: 'ventes', page: 1, taille: 20 }).catch((e) => { if (e.code === 'cle' || e.code === 'jeton') throw e; return { produits: [] }; });
    tableau(r.produits).forEach((p) => {
      if (vus.has(p.pid) || vus.size >= CANDIDATS_MAX) return;
      // (ce que la tour ne vend pas ne va même pas à Claude : écarté ici, avec sa raison)
      const non = CAT.interdit(p.nom);
      if (non) { exclus.push({ pid: p.pid, nom: p.nom, image: p.image || null, raison: 'C\'est ' + non + '.' }); return; }
      vus.set(p.pid, Object.assign({}, p, { famille: f.cle }));
    });
  }
  for (const pid of tableau(s.pids).slice(0, 6)) {
    if (vus.has(pid)) { vus.get(pid).choisi = true; continue; }
    const f = await CJ.fiche(db, c, pid).catch(() => null);
    if (f && f.pid) vus.set(f.pid, Object.assign({ famille: null, choisi: true }, f));
  }
  const liste = Array.from(vus.values()).map((p) => Object.assign({}, p, { eco: CAT.chiffrer(p, { usd: t.USD, assujetti: false }) }));
  liste.exclus = exclus;
  return liste;
}

async function choisir(db, c, b, p, liste) {
  const s = obj(b.source);
  const system = `Tu es Nils, le responsable du sourcing d'une marque e-commerce française en dropshipping. Tu choisis, parmi des fiches réelles du catalogue d'un grossiste, l'assortiment d'une boutique de secteur : de ${CHOIX_MIN} à ${CHOIX_MAX} produits qui vont ensemble (un produit phare, ses compléments, ses accessoires, éventuellement un prix d'entrée et une version haut de gamme), pas des doublons du même objet.
Tu juges sur les chiffres donnés, sans en inventer : la marge par vente, le coût par vente que la pub peut payer, la popularité chez les autres vendeurs (« listes »), le stock, le délai. Tu écartes ce qui est dangereux ou réglementé, les contrefaçons (une marque connue dans le nom), ce qui ressemble à un doublon, et ce qui sortirait de la gamme.
Le potentiel (0 à 100) dit la chance de bien se vendre dans CETTE maison. Tu recopies les identifiants tels quels.`;
  const lignes = liste.map((x) => JSON.stringify({ pid: x.pid, nom: x.nom, famille: x.famille, choisi_par_louis: x.choisi || undefined, prix_achat_usd: x.prix_usd, rendu_france_eur: x.eco.rendu, port_estime: x.eco.port_estime || undefined, prix_conseille_eur: x.eco.prix, marge_eur: x.eco.marge, taux_marge: x.eco.taux_marge, cpa_max_eur: x.eco.cpa_max, verdict_pub: x.eco.pub, listes: x.listes, stock: x.stock, port_offert: x.port_offert || undefined, preparation_jours: x.preparation_min != null ? x.preparation_min + '-' + x.preparation_max : undefined, rayon: obj(x.rayon).deux || obj(x.rayon).un || undefined }));
  const prompt = ['Secteur : ' + s.secteur, 'Gamme : ' + (CAT.GAMMES[s.gamme] || CAT.GAMMES.classique).nom, 'Public : ' + (p.public || '?'), 'Familles : ' + JSON.stringify(p.familles.map((f) => ({ cle: f.cle, nom: f.nom }))), p.exclure.length ? 'À exclure : ' + p.exclure.join(' ; ') : '', s.notes ? 'Consignes de Louis : ' + s.notes : '', 'Les fiches du catalogue (une par ligne) :\n' + lignes.join('\n')].filter(Boolean).join('\n\n');
  const res = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL_CHOIX, maxTokens: 4000 });
  return { s: res.s, cout: res.cout };
}

// Le choix relu par le code : des fiches qui existent, un rôle et une famille connus, un potentiel borné, pas deux fois
// la même fiche, classés du plus fort au plus faible
function relire(s, liste, familles) {
  const parPid = new Map(liste.map((x) => [String(x.pid), x]));
  const cles = new Set(familles.map((f) => f.cle));
  const vus = new Set();
  const produits = tableau(obj(s).produits).map((x) => obj(x)).filter((x) => parPid.has(String(x.pid)) && !vus.has(String(x.pid)) && vus.add(String(x.pid))).map((x) => {
    const p = parPid.get(String(x.pid)), e = p.eco;
    const famille = cles.has(x.famille) ? x.famille : p.famille && cles.has(p.famille) ? p.famille : familles[0].cle;
    const role = ROLES[x.role] ? x.role : 'complement';
    return {
      pid: String(p.pid), nom: p.nom, nom_fr: X.propre(x.nom_fr, 70) || p.nom, image: p.image || null, url: p.url || null, role, role_texte: ROLES[role], collection: famille, collection_nom: (familles.find((f) => f.cle === famille) || {}).nom || '',
      potentiel: Math.max(0, Math.min(100, Math.round(Number(x.potentiel) || 0))), pourquoi: X.propre(x.pourquoi, 300), risques: X.propre(x.risques, 200), choisi_par_louis: !!p.choisi,
      prix_usd: p.prix_usd, listes: p.listes, stock: p.stock, delai: p.preparation_min != null ? { min: p.preparation_min, max: p.preparation_max } : null,
      chiffres: { achat: e.achat, port: e.port, port_estime: e.port_estime, rendu: e.rendu, prix: e.prix, marge: e.marge, taux_marge: e.taux_marge, cpa_max: e.cpa_max, pub: e.pub }
    };
  }).sort((a, b) => b.potentiel - a.potentiel).slice(0, CHOIX_MAX);
  const ecartes = tableau(obj(s).ecartes).map((x) => obj(x)).filter((x) => parPid.has(String(x.pid)) && !vus.has(String(x.pid))).slice(0, 10).map((x) => ({ pid: String(x.pid), nom: parPid.get(String(x.pid)).nom, image: parPid.get(String(x.pid)).image || null, raison: X.propre(x.raison, 200) }));
  return { produits, ecartes };
}

async function composer(db, c, b) {
  const p = await plan(db, c, b);
  const liste = await candidats(db, c, b, p.familles);
  if (liste.length < CHOIX_MIN) throw new Error('Le catalogue du fournisseur ne propose pas assez de produits pour ce secteur dans cette gamme (' + liste.length + ' trouvés) : élargis le secteur ou change de gamme.');
  const ch = await choisir(db, c, b, p, liste);
  const r = relire(ch.s, liste, p.familles);
  (liste.exclus || []).forEach((x) => { if (r.ecartes.length < 12 && !r.ecartes.some((y) => y.pid === x.pid)) r.ecartes.push(x); });
  if (r.produits.length < CHOIX_MIN) throw new Error('Nils n\'a retenu que ' + r.produits.length + ' produit(s) sûr(s) : pas assez pour une maison. Élargis le secteur ou change de gamme.');
  // les collections : les familles qui ont au moins un produit retenu
  const collections = p.familles.filter((f) => r.produits.some((x) => x.collection === f.cle)).map((f) => ({ cle: f.cle, nom: f.nom, texte: f.texte }));
  return {
    assortiment: { secteur: obj(b.source).secteur, gamme: obj(b.source).gamme, public: p.public, requetes: p.familles.map((f) => f.requete_en), exclure: p.exclure, collections, produits: r.produits, ecartes: r.ecartes, resume: X.propre(obj(ch.s).resume, 600), candidats: liste.length, le: iso() },
    cout: p.cout + ch.cout
  };
}

async function etapeAssortiment(db, c, b) {
  const CH = require('../chaine');
  const a = obj(obj(b.dossier).assortiment);
  if (a.valide_le) return { b, cout: 0, note: tableau(a.retenus).length + ' produit(s) validé(s), en fabrication' };
  if (tableau(a.produits).length) {
    // le réglage « sans attendre mon clic » : les produits de potentiel 50 ou plus partent seuls
    if ((c.reglages || {}).comptoir_maisons_auto === true) {
      const pids = a.produits.filter((x) => x.potentiel >= 50).map((x) => x.pid);
      const r = await require('../maisons').valider(db, c, b, { pids: pids.length >= CHOIX_MIN ? pids : a.produits.slice(0, CHOIX_MIN).map((x) => x.pid) });
      if (r.erreur) throw new Error(r.erreur);
      return { b: r.maison, cout: 0, note: r.boutiques.length + ' produit(s) validé(s) seuls (réglage automatique), en fabrication' };
    }
    return { b, cout: 0, encore: true, attendre: 10 * 60000, note: a.produits.length + ' produits proposés, classés par potentiel : à valider' };
  }
  if (!CJ.branche(c)) throw new CH.Bloque('Branche d\'abord ton fournisseur (Réglages, CJ Dropshipping) : l\'assortiment vient de son catalogue.');
  const r = await composer(db, c, b);
  b = await CH.maj(db, b, { dossier: Object.assign({}, b.dossier || {}, { assortiment: r.assortiment }) });
  return { b, cout: r.cout, encore: true, attendre: 10 * 60000, note: r.assortiment.produits.length + ' produits proposés, classés par potentiel : à valider' };
}

/* ── Basile : l'accueil de la maison ── */
const OUTIL_ACCUEIL = {
  name: 'accueil_maison', description: 'Rend les textes de la page d\'accueil de la maison.',
  input_schema: {
    type: 'object', required: ['meta_titre', 'meta_description', 'hero', 'collections', 'histoire', 'engagements', 'faq'],
    properties: {
      meta_titre: { type: 'string', description: 'Le titre de la page pour Google, 60 caractères au plus.' }, meta_description: { type: 'string', description: '155 caractères au plus.' },
      hero: { type: 'object', required: ['titre', 'texte'], properties: { titre: { type: 'string', description: 'la promesse de la maison, huit mots au plus' }, texte: { type: 'string', description: 'une ou deux phrases' } } },
      collections: { type: 'array', items: { type: 'object', required: ['cle', 'nom', 'texte'], properties: { cle: { type: 'string', description: 'la clé de la collection, recopiée' }, nom: S, texte: { type: 'string', description: 'une phrase' } } } },
      histoire: { type: 'object', required: ['titre', 'texte'], properties: { titre: S, texte: { type: 'string', description: 'trois à cinq phrases : pourquoi la maison existe, ce qu\'elle choisit et ce qu\'elle refuse ; rien d\'inventé (ni date de création, ni atelier, ni fondateur)' } } },
      engagements: { type: 'array', description: 'Trois engagements vrais (la livraison, le retour, le choix des produits, le service), titre court et une phrase.', items: { type: 'object', required: ['titre', 'texte'], properties: { titre: S, texte: S } } },
      faq: { type: 'array', description: 'Quatre à six questions qu\'un client se pose avant d\'acheter dans cette maison, réponses vraies et courtes.', items: { type: 'object', required: ['question', 'reponse'], properties: { question: S, reponse: S } } }
    }
  }
};
async function etapeAccueil(db, c, b) {
  const CH = require('../chaine');
  const A = require('../agents');
  const M = require('../maisons');
  const a = obj(obj(b.dossier).assortiment);
  const prods = await M.produits(db, b);
  const r = K.reglagesDe(b), liv = K.livraisonMaison(prods), m = b.marque || {};
  const system = `Tu es Basile, le rédacteur d'une marque e-commerce française. Tu écris la page d'accueil d'une MAISON, une boutique de secteur qui vend plusieurs produits liés : la promesse, les collections, l'histoire, les engagements et les questions. La voix est celle de la marque (son ton, sa plateforme). Phrases courtes, concrètes, sans superlatifs creux, sans tiret long, sans émoji.
${A.DOCTRINE}`;
  const prompt = [
    'La maison : ' + X.produit(b), 'La marque : ' + X.marque(b), 'Ce que les études ont trouvé : ' + X.etudes(b),
    'Les collections (garde leurs clés) : ' + JSON.stringify(tableau(a.collections).map((x) => ({ cle: x.cle, nom: x.nom, texte: x.texte }))),
    'Les produits : ' + JSON.stringify(prods.map((p) => ({ nom: obj(p.contenu).titre_produit || obj(p.produit).nom_generique || p.nom, collection: obj(obj(p.source).maison).collection, prix: obj(p.offre).prix || null }))),
    'Les faits de vente : retours ' + r.retours_jours + ' jours ; livraison ' + (liv.gratuite ? 'offerte' : liv.seuil_gratuite ? 'offerte dès ' + liv.seuil_gratuite + ' €' : 'payante') + ' ; délai ' + (liv.delai_min ? liv.delai_min + ' à ' + liv.delai_max + ' jours ouvrés' : 'à confirmer') + ' ; pays : ' + r.pays.join(', ')
  ].join('\n\n');
  const res = await X.appel(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL_ACCUEIL, maxTokens: 3500 });
  const s = res.s, cles = new Set(tableau(a.collections).map((x) => x.cle));
  const contenu = {
    meta_titre: X.propre(s.meta_titre, 70), meta_description: X.propre(s.meta_description, 170),
    hero: { titre: X.propre(obj(s.hero).titre, 80), texte: X.propre(obj(s.hero).texte, 260) },
    collections: tableau(s.collections).map((x) => obj(x)).filter((x) => cles.has(x.cle)).map((x) => ({ cle: x.cle, nom: X.propre(x.nom, 40), texte: X.propre(x.texte, 200) })),
    histoire: { titre: X.propre(obj(s.histoire).titre, 80), texte: X.propre(obj(s.histoire).texte, 900) },
    engagements: tableau(s.engagements).map((x) => ({ titre: X.propre(obj(x).titre, 60), texte: X.propre(obj(x).texte, 220) })).filter((x) => x.titre).slice(0, 4),
    // (la même forme que la FAQ d'un produit : la vitrine y ajoute les réponses que le code écrit avec les vrais chiffres)
    faq: tableau(s.faq).map((x) => ({ q: X.propre(obj(x).question, 160), r: X.propre(obj(x).reponse, 500) })).filter((x) => x.q && x.r).slice(0, 6)
  };
  // (une collection que Basile aurait oubliée garde le nom de Nils)
  tableau(a.collections).forEach((x) => { if (!contenu.collections.some((y) => y.cle === x.cle)) contenu.collections.push({ cle: x.cle, nom: x.nom, texte: x.texte || '' }); });
  b = await CH.maj(db, b, { contenu });
  return { b, cout: res.cout, note: 'Accueil écrit : ' + contenu.collections.length + ' collection(s), ' + contenu.faq.length + ' question(s)' };
}

module.exports = { ROLES, OUTIL_PLAN, OUTIL_CHOIX, OUTIL_ACCUEIL, plan, candidats, choisir, relire, composer, etapeAssortiment, etapeAccueil };
