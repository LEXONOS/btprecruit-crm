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
// Combien de pièces : ce que Louis a demandé à la création (6 à 20, 12 par défaut). Nils en propose un peu plus (quatre
// de plus au plus, vingt en tout), classées par potentiel ; les premières sont cochées, Louis garde ce qu'il veut.
const CHOIX_MIN = 3, CHOIX_MAX = 20, PAR_FAMILLE = 20, CANDIDATS_MAX = 160, REQUETES_MAX = 8;
let PAUSE_LIMITE = 2000;
const cibleDe = (b) => require('../maisons').piecesVoulues(obj(obj(b).source).pieces);
const maxDe = (b) => Math.min(CHOIX_MAX, cibleDe(b) + 4);
// Les entrepôts européens de CJ où chercher d'abord ce qui est lourd ou encombrant (un canapé ne traverse pas le monde
// en avion : délai, port, casse)
const EUROPE = ['FR', 'DE'];
// Une maison de design (la direction « architecture », ou un secteur de mobilier et de luminaires) : le choix se fait
// aussi sur le dessin et les matières
const DESIGN = /mobilier|meuble|luminaire|lampe|design|architect|d[ée]co|int[ée]rieur|canap|fauteuil|table/i;
const estDesign = (b) => obj(obj(b).source).direction === 'architecture' || DESIGN.test(String(obj(obj(b).source).secteur || ''));
// En haut de gamme, la confiance fait la vente et chaque colis compte (25 déc.) : un objet à 200 € livré en trois
// semaines depuis la Chine, cassé ou hors de prix à renvoyer, ne se vend pas deux fois
const REGLE_PREMIUM = 'C\'est une maison HAUT DE GAMME : la confiance fait la vente et chaque colis compte. Tu préfères le stock en Europe (« stock_europe » : livré en quelques jours, sans douane), tu écartes le fragile (verre fin, céramique, marbre) et ce que son poids rend hors de prix à livrer ou à renvoyer (« poids_g »), et tu ne retiens comme produit phare ou complément qu\'un produit dont la pub paie la vente (verdict_pub « rentable » ou « serre ») ; un produit « difficile » ne passe que comme petit accessoire qui remplit le panier.';
const estHautDeGamme = (b) => ['premium', 'prestige'].indexOf(obj(b.source).gamme) >= 0;
const REGLE_DESIGN = 'C\'est une MAISON DE DESIGN : chaque pièce a un dessin net (lignes simples, proportions justes) et des matières vraies (bois massif, travertin, pierre, métal brossé, verre, céramique, lin, bouclette), et toutes vont ensemble dans un même intérieur d\'architecte. Pas de kitsch, pas d\'objet à message, pas de « style Pinterest » générique, et jamais la copie d\'un modèle de designer célèbre (une contrefaçon, même sans le nom).';

/* ── Nils : le plan de recherche ── */
function outilPlan(cible) {
  const n = cible > 12 ? 'Quatre à huit' : cible > 8 ? 'Trois à six' : 'Trois à cinq';
  return {
    name: 'plan_assortiment', description: 'Rend le plan de recherche de l\'assortiment d\'une boutique de secteur.',
    input_schema: {
      type: 'object', required: ['familles', 'exclure'],
      properties: {
        familles: { type: 'array', description: n + ' familles de produits qui font la boutique (le produit phare, ses compléments, ses accessoires ; pour une maison de design : les luminaires, les tables, les assises, les objets...).', items: { type: 'object', required: ['cle', 'nom', 'requete_en'], properties: {
          cle: { type: 'string', description: 'un mot en minuscules, sans accent (ex. poeles)' }, nom: { type: 'string', description: 'le nom de la collection, en français, court' }, texte: { type: 'string', description: 'une phrase : ce que la famille apporte au client' },
          requete_en: { type: 'string', description: 'deux à quatre mots-clés anglais pour le moteur du catalogue du grossiste, l\'objet d\'abord (ex. « table lamp cordless », « pendant light plug in ») ; jamais un adjectif seul qui attire d\'autres objets (« rechargeable » seul ramène des chargeurs)' },
          noms: { type: 'array', items: S, description: 'un à trois noms anglais génériques de l\'objet, au singulier (ex. lamp, light, sconce ; table, desk ; chair, stool) : une fiche du catalogue dont le nom n\'en contient aucun n\'est pas de cette famille et n\'est même pas lue. Jamais un mot qui nomme aussi autre chose dans un catalogue généraliste (pendant est aussi un bijou, floor un tapis, ceiling ou wall une partie de maison) : pour des luminaires, lamp et light' },
          rayon: { type: 'string', description: 'le rayon du catalogue où chercher cette famille, recopié tel quel de la liste donnée ; vide si aucun ne convient' },
          plus_cher: { type: 'boolean', description: 'vrai pour une famille dont les pièces coûtent d\'ordinaire plus cher que la gamme (un lampadaire dans une maison de lampes de table) : elle se cherche jusqu\'au double du plafond de la gamme' },
          encombrant: { type: 'boolean', description: 'vrai pour un meuble lourd ou volumineux (canapé, fauteuil, grande table, buffet) : on le cherche d\'abord en stock en Europe' } } } },
        exclure: { type: 'array', items: S, description: 'Ce qu\'on ne vend pas dans cette maison (dangereux, réglementé, hors sujet), en mots simples.' },
        public: { type: 'string', description: 'À qui la maison s\'adresse, en une phrase.' }
      }
    }
  };
}
const OUTIL_PLAN = outilPlan(12);
/* ── Nils : le choix ── */
function outilChoix(min, max) {
  return {
    name: 'choix_assortiment', description: 'Rend l\'assortiment retenu, classé par potentiel.',
    input_schema: {
      type: 'object', required: ['produits', 'resume'],
      properties: {
        resume: { type: 'string', description: 'Pourquoi cet assortiment fait une boutique qui vend, en trois phrases, chiffres à l\'appui.' },
        produits: { type: 'array', description: 'De ' + min + ' à ' + max + ' produits, du plus fort potentiel au plus faible.', items: { type: 'object', required: ['pid', 'nom_fr', 'role', 'famille', 'potentiel', 'pourquoi'], properties: {
          pid: { type: 'string', description: 'l\'identifiant de la fiche, recopié tel quel' }, nom_fr: { type: 'string', description: 'un nom français simple et vrai pour ce produit (six mots au plus)' },
          role: { type: 'string', enum: Object.keys(ROLES) }, famille: { type: 'string', description: 'la clé d\'une des familles' },
          potentiel: { type: 'integer', minimum: 0, maximum: 100, description: 'sa chance de bien se vendre dans cette maison : marge, prix accepté, popularité chez les vendeurs, stock, délai' },
          pourquoi: { type: 'string', description: 'une ou deux phrases, avec ses chiffres' }, risques: { type: 'string', description: 'ce qui peut coincer (retours, casse, délai), en une phrase ; vide sinon' } } } },
        ensembles: { type: 'array', description: 'Deux à quatre compositions : trois à cinq produits RETENUS qui vont ensemble dans une même pièce de la maison (ce produit, celui-ci et celui-là), pour la vitrine et les pubs. Vide si l\'assortiment ne s\'y prête pas.', items: { type: 'object', required: ['nom', 'idee', 'pids'], properties: {
          nom: { type: 'string', description: 'le nom de la composition, deux à quatre mots (ex. Le salon minéral)' }, idee: { type: 'string', description: 'une phrase : la pièce, la lumière, pourquoi ces produits vont ensemble' },
          pids: { type: 'array', items: S, description: 'trois à cinq identifiants de produits retenus' } } } },
        ecartes: { type: 'array', items: { type: 'object', required: ['pid', 'raison'], properties: { pid: S, raison: S } }, description: 'Les produits intéressants mais écartés, et pourquoi (dix au plus).' }
      }
    }
  };
}
const OUTIL_CHOIX = outilChoix(CHOIX_MIN, CHOIX_MAX);

// Les rayons de troisième niveau du catalogue, nommés « Rayon (groupe) » pour qu'un même nom ne prête pas à confusion
async function rayonsDe(db, c) {
  const arbre = await CJ.categories(db, c).catch(() => []);
  const out = [];
  // (« un » : le grand rayon, qui écarte ensuite les fiches d'un autre univers)
  tableau(arbre).forEach((a) => tableau(obj(a).sous).forEach((b) => tableau(obj(b).feuilles).forEach((f) => { if (f && f.id && f.nom) out.push({ id: String(f.id), nom: f.nom + ' (' + obj(b).nom + ')', feuille: String(f.nom), un: String(obj(a).nom || '') || null }); })));
  return out.slice(0, 900);
}
// Le rayon choisi par Nils, retrouvé par son nom complet, ou par son seul nom quand il est unique
function rayonDe(rayons, v) {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return null;
  const exact = rayons.find((x) => x.nom.toLowerCase() === t);
  if (exact) return { id: exact.id, nom: exact.nom, un: exact.un || null };
  const memes = rayons.filter((x) => x.feuille.toLowerCase() === t.replace(/\s*\(.*\)\s*$/, ''));
  return memes.length === 1 ? { id: memes[0].id, nom: memes[0].nom, un: memes[0].un || null } : null;
}
// Les noms de l'objet d'une famille (anglais, minuscules, sans pluriel) : un mot de 3 à 20 lettres, trois au plus
function nomsDe(v) {
  return Array.from(new Set(tableau(v).map((x) => String(x || '').toLowerCase().trim()).filter((x) => /^[a-z]{3,20}$/.test(x)).map((x) => (x.length > 4 && /[^s]s$/.test(x) ? x.slice(0, -1) : x)))).slice(0, 3);
}
// Une fiche est-elle de la famille : elle n'est pas rangée dans un autre grand rayon que celui de la famille (un collier
// « pendant », un tapis de coffre « floor » : maison de luminaires, 22 déc.), et son nom contient un des noms de l'objet
// (au singulier ou au pluriel)
function deLaFamille(f, nom, rayon) {
  const un = f && f.rayon && f.rayon.un, sien = rayon && (rayon.un || null);
  if (un && sien && String(sien).toLowerCase() !== String(un).toLowerCase()) return false;
  const noms = tableau(f && f.noms);
  if (!noms.length) return true;
  const t = ' ' + String(nom || '').toLowerCase().replace(/[^a-z]+/g, ' ') + ' ';
  return noms.some((n) => t.indexOf(' ' + n + ' ') >= 0 || t.indexOf(' ' + n + 's ') >= 0 || t.indexOf(' ' + n + 'es ') >= 0);
}

async function plan(db, c, b) {
  const s = obj(b.source), r = K.reglagesDe(b), cible = cibleDe(b);
  const system = `Tu es Nils, le responsable du sourcing d'une marque e-commerce française en dropshipping. Tu composes une BOUTIQUE DE SECTEUR : pas un produit seul, mais une maison qui vend une famille d'objets liés, où le client trouve le produit principal, ce qui va avec et ce qui le complète (le panier moyen monte).
Tu prépares la recherche dans le catalogue d'un grossiste (en anglais). Tu écartes d'office ce qui est dangereux ou réglementé à expédier (liquides inflammables, carburants, bonbonnes, batteries au lithium vendues seules, armes, produits médicaux, cosmétiques à appliquer sur la peau, aliments), les contrefaçons, et les vêtements ou chaussures (les tailles font les retours).
La maison montrera environ ${cible} produits : prévois assez de familles pour un vrai choix dans chacune.${estDesign(b) ? '\n' + REGLE_DESIGN + ' Tes mots-clés anglais disent la matière et la forme (ex. « travertine coffee table », « mushroom table lamp glass », « boucle armchair »), jamais un nom de designer ou de modèle.' : ''}`;
  // les rayons du catalogue (l'arbre de CJ, gardé une semaine) : chercher une famille dans son rayon écarte les gadgets
  // qui ne partagent qu'un mot avec elle (« rechargeable » ramenait des chargeurs et des tondeuses, maison de luminaires,
  // 22 déc.)
  const rayons = await rayonsDe(db, c);
  const prompt = ['Secteur de la maison : ' + s.secteur, 'Gamme : ' + (CAT.GAMMES[s.gamme] || CAT.GAMMES.classique).nom + ' (' + (CAT.POSITION[s.gamme] || CAT.POSITION.classique) + ')', 'Nombre de produits voulus : ' + cible, 'Pays de vente : ' + r.pays.join(', '), s.notes ? 'Consignes de Louis : ' + s.notes : '',
    rayons.length ? 'Les rayons du catalogue (recopie le nom tel quel) : ' + rayons.map((x) => x.nom).join(' ; ') : ''].filter(Boolean).join('\n');
  const res = await X.appel(db, c, { usage: 'idees', system, prompt, outil: outilPlan(cible), maxTokens: 2000 });
  const familles = tableau(res.s.familles).map((f) => ({ cle: String(obj(f).cle || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30), nom: X.propre(obj(f).nom, 40), texte: X.propre(obj(f).texte, 200), requete_en: court(String(obj(f).requete_en || '').replace(/[^A-Za-z0-9 -]+/g, ' ').replace(/\s+/g, ' ').trim(), 60), encombrant: obj(f).encombrant === true,
    noms: nomsDe(obj(f).noms), rayon: rayonDe(rayons, obj(f).rayon), plus_cher: obj(f).plus_cher === true }))
    .filter((f, k, t) => f.cle && f.nom && f.requete_en.length > 2 && t.findIndex((y) => y.cle === f.cle) === k).slice(0, REQUETES_MAX);
  if (!familles.length) throw new Error('Nils n\'a pas trouvé de familles de produits à chercher pour ce secteur.');
  return { familles, exclure: tableau(res.s.exclure).map((x) => X.propre(x, 80)).filter(Boolean).slice(0, 12), public: X.propre(res.s.public, 200), cout: res.cout };
}

// Les candidats : chaque famille cherchée dans le catalogue, dans la gamme de prix, les plus vendus d'abord (un meuble
// encombrant d'abord en stock en Europe, puis partout) ; puis les fiches que Louis avait déjà choisies ; chacun chiffré
// (le port estimé tant qu'il n'est pas demandé au fournisseur ; depuis l'Europe quand le stock y est)
async function candidats(db, c, b, familles) {
  const s = obj(b.source), g = CAT.GAMMES[s.gamme] || CAT.GAMMES.classique;
  const t = await E.taux(db);
  const vus = new Map(), exclus = [];
  // (CJ limite les demandes rapprochées : une recherche refusée pour ça est refaite une fois, deux secondes plus tard)
  const lister = (q) => CJ.lister(db, c, q).catch(async (e) => {
    if (e.code === 'cle' || e.code === 'jeton') throw e;
    if (e.code === 'limite') { await new Promise((ok) => setTimeout(ok, PAUSE_LIMITE)); return CJ.lister(db, c, q).catch(() => ({ produits: [] })); }
    return { produits: [] };
  });
  // les plus pertinents d'abord (rangés par ventes, la liste ramenait les gadgets les plus vendus qui partagent un mot) ;
  // dans le rayon choisi, et assez de fiches pour qu'il en reste après le tri par le nom de l'objet
  const chercher = (f, pays, sansRayon) => lister(Object.assign({ mots: f.requete_en, prix_min: g.min, prix_max: f.plus_cher && g.max ? g.max * 2 : g.max, tri: 'pertinence', page: 1, taille: tableau(f.noms).length ? 40 : PAR_FAMILLE },
    pays ? { pays } : {}, f.rayon && !sansRayon ? { categorie: f.rayon.id } : {}));
  const utiles = (lots, f) => lots.reduce((n, x) => n + tableau(x.r.produits).filter((p) => deLaFamille(f, p.nom, p.rayon)).length, 0);
  for (const f of familles) {
    const lots = [];
    if (f.encombrant) for (const pays of EUROPE) lots.push({ pays, r: await chercher(f, pays) });
    // (partout : toujours pour une famille légère ; pour une encombrante, si l'Europe en a trop peu)
    if (!f.encombrant || utiles(lots, f) < 6) lots.push({ pays: null, r: await chercher(f, null) });
    // (un rayon qui en donne trop peu : la même recherche dans tout le catalogue)
    if (f.rayon && utiles(lots, f) < 6) lots.push({ pays: null, r: await chercher(f, null, true) });
    let n = 0;
    lots.forEach(({ pays, r }) => tableau(r.produits).forEach((p) => {
      if (n >= PAR_FAMILLE || vus.size >= CANDIDATS_MAX) return;
      // (une fiche qui n'est pas l'objet de la famille : ni lue par Claude, ni comptée)
      if (!deLaFamille(f, p.nom, p.rayon)) return;
      if (vus.has(p.pid)) { if (pays && !vus.get(p.pid).europe) vus.get(p.pid).europe = pays; return; }
      // (ce que la tour ne vend pas ne va même pas à Claude : écarté ici, avec sa raison)
      const non = CAT.interdit(p.nom);
      if (non) { if (!exclus.some((x) => x.pid === p.pid)) exclus.push({ pid: p.pid, nom: p.nom, image: p.image || null, raison: 'C\'est ' + non + '.' }); return; }
      vus.set(p.pid, Object.assign({}, p, { famille: f.cle }, pays ? { europe: pays } : {}));
      n++;
    }));
  }
  for (const pid of tableau(s.pids).slice(0, 6)) {
    if (vus.has(pid)) { vus.get(pid).choisi = true; continue; }
    const f = await CJ.fiche(db, c, pid).catch(() => null);
    if (f && f.pid) vus.set(f.pid, Object.assign({ famille: null, choisi: true }, f));
  }
  const chiffres = Array.from(vus.values()).map((p) => Object.assign({}, p, { eco: CAT.chiffrer(p, Object.assign({ usd: t.USD, assujetti: false }, p.europe ? { depuis: p.europe } : {})) }));
  // (une fiche qui perd de l'argent même au prix conseillé ne va pas à Claude : la tour ne vend pas à perte)
  const liste = chiffres.filter((p) => {
    if (p.choisi || !(p.eco && p.eco.marge <= 0)) return true;
    if (!exclus.some((x) => x.pid === p.pid)) exclus.push({ pid: p.pid, nom: p.nom, image: p.image || null, raison: 'Même à ' + String(p.eco.prix).replace('.', ',') + ' €, chaque vente perdrait ' + String(Math.abs(p.eco.marge)).replace('.', ',') + ' € (coût rendu ' + String(p.eco.rendu).replace('.', ',') + ' €).' });
    return false;
  });
  liste.exclus = exclus;
  return liste;
}

async function choisir(db, c, b, p, liste) {
  const s = obj(b.source), cible = cibleDe(b), max = maxDe(b), min = Math.min(CHOIX_MIN, max);
  const system = `Tu es Nils, le responsable du sourcing d'une marque e-commerce française en dropshipping. Tu choisis, parmi des fiches réelles du catalogue d'un grossiste, l'assortiment d'une boutique de secteur : environ ${cible} produits (de ${min} à ${max}) qui vont ensemble (un produit phare, ses compléments, ses accessoires, éventuellement un prix d'entrée et une version haut de gamme), pas des doublons du même objet, et une vraie variété entre les familles.
Tu juges sur les chiffres donnés, sans en inventer : la marge par vente, le coût par vente que la pub peut payer, la popularité chez les autres vendeurs (« listes »), le stock, le délai, le stock en Europe (« stock_europe », plus rapide et moins de port). Tu écartes ce qui est dangereux ou réglementé, les contrefaçons (une marque connue dans le nom), ce qui ressemble à un doublon, et ce qui sortirait de la gamme.
Le potentiel (0 à 100) dit la chance de bien se vendre dans CETTE maison. Tu recopies les identifiants tels quels. Tu proposes aussi deux à quatre compositions : quelques produits retenus qui vont ensemble dans une même pièce (le client achète l'ensemble).${estDesign(b) ? '\n' + REGLE_DESIGN : ''}${estHautDeGamme(b) ? '\n' + REGLE_PREMIUM : ''}`;
  const lignes = liste.map((x) => JSON.stringify({ pid: x.pid, nom: x.nom, famille: x.famille, choisi_par_louis: x.choisi || undefined, prix_achat_usd: x.prix_usd, rendu_france_eur: x.eco.rendu, port_estime: x.eco.port_estime || undefined, stock_europe: x.europe || undefined, poids_g: CAT.poidsDe(x) || undefined, prix_conseille_eur: x.eco.prix, marge_eur: x.eco.marge, taux_marge: x.eco.taux_marge, cpa_max_eur: x.eco.cpa_max, verdict_pub: x.eco.pub, listes: x.listes, stock: x.stock, port_offert: x.port_offert || undefined, preparation_jours: x.preparation_min != null ? x.preparation_min + '-' + x.preparation_max : undefined, rayon: obj(x.rayon).deux || obj(x.rayon).un || undefined }));
  const prompt = ['Secteur : ' + s.secteur, 'Gamme : ' + (CAT.GAMMES[s.gamme] || CAT.GAMMES.classique).nom, 'Nombre de produits voulus : ' + cible, 'Public : ' + (p.public || '?'), 'Familles : ' + JSON.stringify(p.familles.map((f) => ({ cle: f.cle, nom: f.nom }))), p.exclure.length ? 'À exclure : ' + p.exclure.join(' ; ') : '', s.notes ? 'Consignes de Louis : ' + s.notes : '', 'Les fiches du catalogue (une par ligne) :\n' + lignes.join('\n')].filter(Boolean).join('\n\n');
  const res = await X.appel(db, c, { usage: 'idees', system, prompt, outil: outilChoix(min, max), maxTokens: Math.min(12000, 2500 + max * 320) });
  return { s: res.s, cout: res.cout };
}

// Le choix relu par le code : des fiches qui existent, un rôle et une famille connus, un potentiel borné, pas deux fois
// la même fiche, classés du plus fort au plus faible ; les compositions ne gardent que des produits retenus
function relire(s, liste, familles, max) {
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
      prix_usd: p.prix_usd, listes: p.listes, stock: p.stock, europe: p.europe || null, delai: p.preparation_min != null ? { min: p.preparation_min, max: p.preparation_max } : null,
      chiffres: { achat: e.achat, port: e.port, port_estime: e.port_estime, rendu: e.rendu, prix: e.prix, marge: e.marge, taux_marge: e.taux_marge, cpa_max: e.cpa_max, pub: e.pub }
    };
  }).sort((a, b) => b.potentiel - a.potentiel).slice(0, max || CHOIX_MAX);
  const retenus = new Set(produits.map((x) => x.pid));
  const ensembles = tableau(obj(s).ensembles).map((x) => obj(x)).map((x) => ({ nom: X.propre(x.nom, 50), idee: X.propre(x.idee, 240), pids: Array.from(new Set(tableau(x.pids).map(String).filter((pid) => retenus.has(pid)))).slice(0, 5) }))
    .filter((x) => x.nom && x.pids.length >= 2).slice(0, 4)
    .map((x, k) => Object.assign({ cle: (K.slugDe ? K.slugDe(x.nom) : String(x.nom).toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 40) || 'composition-' + (k + 1) }, x));
  const ecartes = tableau(obj(s).ecartes).map((x) => obj(x)).filter((x) => parPid.has(String(x.pid)) && !vus.has(String(x.pid))).slice(0, 10).map((x) => ({ pid: String(x.pid), nom: parPid.get(String(x.pid)).nom, image: parPid.get(String(x.pid)).image || null, raison: X.propre(x.raison, 200) }));
  return { produits, ecartes, ensembles };
}

async function composer(db, c, b) {
  const p = await plan(db, c, b);
  const liste = await candidats(db, c, b, p.familles);
  if (liste.length < CHOIX_MIN) throw new Error('Le catalogue du fournisseur ne propose pas assez de produits pour ce secteur dans cette gamme (' + liste.length + ' trouvés) : élargis le secteur ou change de gamme.');
  const ch = await choisir(db, c, b, p, liste);
  const r = relire(ch.s, liste, p.familles, maxDe(b));
  (liste.exclus || []).forEach((x) => { if (r.ecartes.length < 16 && !r.ecartes.some((y) => y.pid === x.pid)) r.ecartes.push(x); });
  if (r.produits.length < CHOIX_MIN) throw new Error('Nils n\'a retenu que ' + r.produits.length + ' produit(s) sûr(s) : pas assez pour une maison. Élargis le secteur ou change de gamme.');
  // les collections : les familles qui ont au moins un produit retenu
  const collections = p.familles.filter((f) => r.produits.some((x) => x.collection === f.cle)).map((f) => ({ cle: f.cle, nom: f.nom, texte: f.texte }));
  return {
    assortiment: { secteur: obj(b.source).secteur, gamme: obj(b.source).gamme, cible: cibleDe(b), public: p.public, requetes: p.familles.map((f) => f.requete_en), exclure: p.exclure, collections, produits: r.produits, ensembles: r.ensembles, ecartes: r.ecartes, resume: X.propre(obj(ch.s).resume, 600), candidats: liste.length, le: iso() },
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
      const pids = a.produits.filter((x) => x.potentiel >= 50).map((x) => x.pid).slice(0, cibleDe(b));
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
      collections: { type: 'array', items: { type: 'object', required: ['cle', 'nom', 'texte'], properties: { cle: { type: 'string', description: 'la clé de la collection, recopiée' }, nom: S, texte: { type: 'string', description: 'deux ou trois phrases de curation : elles nomment des produits de la collection (celui-ci, celui-là) et disent ce qu\'ils ont en commun (la matière, la forme, la lumière, l\'usage)' } } } },
      compositions: { type: 'array', description: 'Pour chaque composition donnée (garde sa clé) : un nom et une phrase qui donne envie de la pièce entière.', items: { type: 'object', required: ['cle', 'nom', 'texte'], properties: { cle: S, nom: S, texte: S } } },
      selection: { type: 'object', description: 'Comment la maison choisit ses pièces (la page de l\'atelier) : ses critères vrais (matières, dessin, usage, livraison), rien d\'inventé (ni atelier, ni artisan, ni date).', properties: { titre: S, texte: { type: 'string', description: 'trois à cinq phrases' } } },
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
  const prods = (await M.produits(db, b)).filter((p) => p.statut !== 'archivee');
  const r = K.reglagesDe(b), liv = K.livraisonMaison(prods), m = b.marque || {};
  // (seulement les collections qui ont encore une pièce : une famille retirée ne revient pas dans les textes)
  const vivantes = tableau(a.collections).filter((x) => x && (!prods.length || prods.some((p) => obj(obj(p.source).maison).collection === x.cle)));
  const system = `Tu es Basile, le rédacteur d'une marque e-commerce française. Tu écris la page d'accueil d'une MAISON, une boutique de secteur qui vend plusieurs produits liés : la promesse, les collections, l'histoire, les engagements et les questions. La voix est celle de la marque (son ton, sa plateforme). Phrases courtes, concrètes, sans superlatifs creux, sans tiret long, sans émoji.
${A.DOCTRINE}`;
  const prompt = [
    'La maison : ' + X.produit(b), 'La marque : ' + X.marque(b), 'Ce que les études ont trouvé : ' + X.etudes(b),
    'Les collections (garde leurs clés) : ' + JSON.stringify(vivantes.map((x) => ({ cle: x.cle, nom: x.nom, texte: x.texte }))),
    'Les produits : ' + JSON.stringify(prods.map((p) => ({ nom: obj(p.contenu).titre_produit || obj(p.produit).nom_generique || p.nom, collection: obj(obj(p.source).maison).collection, prix: obj(p.offre).prix || null, matieres: tableau(obj(p.produit).caracteristiques).filter((x) => /mati|mat[ée]riau|finition|bois|verre|m[ée]tal|pierre/i.test(String(obj(x).nom || ''))).map((x) => obj(x).valeur).slice(0, 2) }))),
    tableau(a.ensembles).length ? 'Les compositions (garde leurs clés) : ' + JSON.stringify(tableau(a.ensembles).map((e) => ({ cle: e.cle, nom: e.nom, idee: e.idee, produits: tableau(e.pids).map((pid) => { const x = prods.find((p) => String(obj(obj(p.source).cj).pid) === String(pid)); return x ? (obj(x.contenu).titre_produit || x.nom) : null; }).filter(Boolean) }))) : '',
    'Les faits de vente : retours ' + r.retours_jours + ' jours ; livraison ' + (liv.gratuite ? 'offerte' : liv.seuil_gratuite ? 'offerte dès ' + liv.seuil_gratuite + ' €' : 'payante') + ' ; délai ' + (liv.delai_min ? liv.delai_min + ' à ' + liv.delai_max + ' jours ouvrés' : 'à confirmer') + ' ; pays : ' + r.pays.join(', ')
  ].join('\n\n');
  const res = await X.appel(db, c, { usage: 'ecrire', system, prompt: prompt.split('\n\n').filter(Boolean).join('\n\n'), outil: OUTIL_ACCUEIL, maxTokens: 5000 });
  const s = res.s, cles = new Set(vivantes.map((x) => x.cle));
  const contenu = {
    meta_titre: X.propre(s.meta_titre, 70), meta_description: X.propre(s.meta_description, 170),
    hero: { titre: X.propre(obj(s.hero).titre, 80), texte: X.propre(obj(s.hero).texte, 260) },
    collections: tableau(s.collections).map((x) => obj(x)).filter((x) => cles.has(x.cle)).map((x) => ({ cle: x.cle, nom: X.propre(x.nom, 40), texte: X.propre(x.texte, 420) })),
    histoire: { titre: X.propre(obj(s.histoire).titre, 80), texte: X.propre(obj(s.histoire).texte, 900) },
    engagements: tableau(s.engagements).map((x) => ({ titre: X.propre(obj(x).titre, 60), texte: X.propre(obj(x).texte, 220) })).filter((x) => x.titre).slice(0, 4),
    // (la même forme que la FAQ d'un produit : la vitrine y ajoute les réponses que le code écrit avec les vrais chiffres)
    faq: tableau(s.faq).map((x) => ({ q: X.propre(obj(x).question, 160), r: X.propre(obj(x).reponse, 500) })).filter((x) => x.q && x.r).slice(0, 6),
    compositions: tableau(s.compositions).map((x) => obj(x)).filter((x) => tableau(a.ensembles).some((e) => e.cle === x.cle)).map((x) => ({ cle: x.cle, nom: X.propre(x.nom, 50), texte: X.propre(x.texte, 260) })),
    selection: { titre: X.propre(obj(s.selection).titre, 80), texte: X.propre(obj(s.selection).texte, 900) }
  };
  // (une collection que Basile aurait oubliée garde le nom de Nils)
  tableau(a.collections).forEach((x) => { if (!contenu.collections.some((y) => y.cle === x.cle)) contenu.collections.push({ cle: x.cle, nom: x.nom, texte: x.texte || '' }); });
  b = await CH.maj(db, b, { contenu });
  return { b, cout: res.cout, note: 'Accueil écrit : ' + vivantes.length + ' collection(s), ' + contenu.faq.length + ' question(s)' };
}

module.exports = { rayonsDe, rayonDe, nomsDe, deLaFamille, pauseLimite: (ms) => { PAUSE_LIMITE = ms; }, ROLES, CHOIX_MAX, cibleDe, maxDe, estDesign, outilPlan, outilChoix, OUTIL_PLAN, OUTIL_CHOIX, OUTIL_ACCUEIL, plan, candidats, choisir, relire, composer, etapeAssortiment, etapeAccueil };
