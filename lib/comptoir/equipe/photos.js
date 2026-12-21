// Iris, le studio photo du Comptoir : le VRAI produit mis en scène, jamais un produit inventé.
//
// Les sites qui vendent (Respire, Caravane, Make My Lemonade, Petit Pan) sont couverts d'images aux deux tiers : le
// produit dans la vraie vie, en main, en gros plan, dans une ambiance qui dit la marque. Un produit de dropshipping n'a
// que les photos du fournisseur. Iris fait le reste :
// 1. Le plan (Claude, avec les vraies photos, la direction photo de Salomé, les situations d'usage de Chloé et les
//    promesses de la page) : la photo d'ouverture, deux photos du produit posé dans les couleurs de la marque, deux
//    images en main, une image par bénéfice promis, trois moments du quotidien, le bandeau, trois gros plans recadrés
//    dans les vraies photos (gratuits), et les photos du fournisseur couvertes de texte qui méritent d'être nettoyées.
// 2. La prise de vue (fal) : Nano Banana Pro (Gemini 3 Pro Image), avec les vraies photos en référence, en 2K. Une
//    scène sans personne dont le produit a bougé est refaite avec Bria Product Shot, qui garde les pixels du produit.
// 3. Le contrôle (Claude, les vraies photos à côté) : le même produit (forme, proportions, couleurs, boutons, écran,
//    marquages), une photo crédible (mains, perspective, ombres, échelle), aucun texte ni logo ajouté. Une image ratée
//    est refaite une fois avec la correction, puis écartée : rien de douteux ne part sur la boutique.
// 4. La pose : chaque image gardée prend sa place dans la vitrine (galerie, bénéfices, moments, bandeau, détails,
//    appel final).
// Le prix est dit avant : le bouton l'affiche, la dépense chez fal est réservée sur le budget du jour, et plafonnée par
// boutique. Chaque image générée est marquée comme telle (la vitrine le dit au client).
// Les décors de saison (saisons.js) : la même prise de vue, réduite à ce qui porte l'ambiance (l'ouverture, le bandeau,
// deux moments, le produit posé), dans le décor du moment (Noël en décembre, l'hiver en janvier...). Iris dit d'abord si
// le décor va au produit ; un refus est gardé. Les images de saison remplacent celles de la même saison, jamais les
// autres ; la vitrine montre celles du décor du jour.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const CL = require('../../createurs/claude');
const C = require('../../createurs/index');
const FAL = require('../../createurs/fal');
const IM = require('../images');
const RA = require('../raster');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;
const S = { type: 'string' };

// Les modèles (pages des modèles chez fal relues le 19 décembre 2026)
const MODELES = {
  scene: { id: 'fal-ai/nano-banana-pro/edit', nom: 'Nano Banana Pro', prix: 0.15 },
  integre: { id: 'fal-ai/bria/product-shot', nom: 'Bria Product Shot', prix: 0.04 }
};
// Les places de la vitrine : combien d'images, leur cadrage, comment on les fait
const PLACES = {
  ouverture: { nom: 'L\'ouverture', format: '4:5', n: 1, methode: 'scene', ordre: -10 },
  pose: { nom: 'Le produit posé', format: '4:5', n: 2, methode: 'scene', ordre: 0.2 },
  usage: { nom: 'En main', format: '4:5', n: 2, methode: 'usage', ordre: 0.5 },
  benefice: { nom: 'Les bénéfices', format: '4:5', n: 3, methode: 'scene', ordre: 40 },
  moment: { nom: 'Les moments', format: '4:5', n: 3, methode: 'scene', ordre: 50 },
  large: { nom: 'Le bandeau', format: '16:9', n: 1, methode: 'scene', ordre: 60 },
  detail: { nom: 'Les gros plans', format: '1:1', n: 3, methode: 'recadrage', ordre: 70 },
  nettoyage: { nom: 'Sans le texte', format: 'auto', n: 2, methode: 'nettoyage', ordre: null }
};
const FORMATS = ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16'];
const TAILLES_BRIA = { '16:9': [1344, 756], '4:5': [896, 1120], '1:1': [1000, 1000], '3:2': [1224, 816], '4:3': [1152, 864] };
const MARGE = 1.3;                     // les images refaites une fois
const CLAUDE = { plan: 0.15, lot: 0.08 }; // ce que coûtent le plan (huit photos lues) et un lot de contrôle, à peu près
const ESSAIS_MAX = 2, LOT = 4, PRISE_MAX_MIN = 25, CONTROLE_MAX = 6;
const ACTIFS = ['prise', 'controle'];
const PLAFOND_DEFAUT = 6;              // dollars par boutique, sauf réglage
// un décor de saison : ce qui porte l'ambiance, pas plus
const PLACES_SAISON = { ouverture: 1, large: 1, moment: 2, pose: 1 };
const SAISONS_MAX_DEFAUT = 25;         // dollars par mois et par compte pour les décors de saison automatiques, sauf réglage
// Claude surchargé, le budget du jour atteint : on attend et on reprend (le reste est une vraie erreur)
const TRANSITOIRES = ['surcharge', 'temps', 'budget', 'credit', 'cle_absente', 'cle_illisible', 'cle_refusee', 'cle_espace'];

/* ── les vraies photos, et ce que la boutique sait faire ── */
const reelles = (b) => (b.images || []).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.genere && !i.rendu3d && !i.studio)
  .sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0));
// (regardées par Nils et sans texte : une photo jamais regardée peut porter du texte qu'Iris recopierait)
const propres = (b) => { const xs = reelles(b).filter((i) => !i.texte), sures = xs.filter((i) => require('../index').photoPropre(i)); return sures.length ? sures : xs; };
function reglagesDe(c) {
  const r = (c && c.reglages) || {};
  return { auto: r.comptoir_photos_auto === true, plafond: Math.max(1, Math.min(20, Number(r.comptoir_photos_max) || PLAFOND_DEFAUT)),
    films: r.comptoir_films_auto === true, saisons: r.comptoir_saisons_auto === true, saisons_max: Math.max(5, Math.min(200, Number(r.comptoir_saisons_max) || SAISONS_MAX_DEFAUT)) };
}
// Le prix annoncé avant de lancer : le plan, les images (une sur trois refaite), les contrôles
const MAX_SCENES = Object.values(PLACES).filter((p) => p.methode !== 'recadrage').reduce((s, p) => s + p.n, 0);
const MAX_RECADRAGES = Object.values(PLACES).filter((p) => p.methode === 'recadrage').reduce((s, p) => s + p.n, 0);
function devis(nbScenes, nbRecadrages) {
  const n = Number(nbScenes == null ? MAX_SCENES : nbScenes), m = Number(nbRecadrages == null ? MAX_RECADRAGES : nbRecadrages);
  const lots = Math.ceil((n + m) / LOT) + Math.ceil(n * (MARGE - 1) / LOT);
  return Math.ceil((CLAUDE.plan + n * MODELES.scene.prix * MARGE + lots * CLAUDE.lot) * 20 - 1e-9) / 20;
}
// un décor de saison (cinq scènes au plus)
function devisSaison() { return devis(Object.values(PLACES_SAISON).reduce((x, n) => x + n, 0), 0); }
function devisPlan(plan) {
  const ps = (plan && plan.plans) || [];
  return devis(ps.filter((p) => p.methode !== 'recadrage').length, ps.filter((p) => p.methode === 'recadrage').length);
}

/* ── 1. le plan ── */
function outilPlan(nb, saison) {
  const o = {
    name: 'plan_photo', description: 'Rend le plan de prise de vue.',
    input_schema: { type: 'object', required: ['direction', 'traits', 'traits_en', 'style_en', 'plans'], properties: {
      direction: { type: 'string', description: 'la direction photo de la boutique en deux phrases, pour Louis (lumière, décors, couleurs)' },
      traits: { type: 'array', items: S, description: 'trois à six traits du produit qui doivent rester identiques sur chaque image, tels qu\'on les voit sur les photos (forme, couleur, boutons, écran, matière)' },
      traits_en: { type: 'array', items: S, description: 'the same traits, in English, for the image model' },
      echelle_en: { type: 'string', description: 'in English: the real size of the product, only if the facts give it (« about 18 cm wide »); empty otherwise' },
      style_en: { type: 'string', description: 'in English: the photographic style shared by every image (light, colour grading, surfaces), from the art direction' },
      plans: { type: 'array', description: 'les images à faire, ' + nb + ' au plus', items: { type: 'object', required: ['place', 'scene', 'legende', 'alt'], properties: {
        place: { type: 'string', enum: Object.keys(PLACES) },
        scene: { type: 'string', description: 'in English (empty for detail and cleaning): the photograph to make with the real product: setting, surface, props, light, camera angle and lens, where the product sits and how big it looks. Describe the scene, never the product itself (it comes from the reference photos).' },
        personne: { type: 'boolean', description: 'une personne apparaît (mains, silhouette)' },
        legende: { type: 'string', description: 'en français, deux à six mots : ce que montre l\'image (« Sur le bureau, le matin ») ; jamais une promesse' },
        alt: { type: 'string', description: 'en français : la description de l\'image pour un lecteur d\'écran' },
        refs: { type: 'array', items: { type: 'integer' }, description: 'scènes : les numéros (1 à N) des vraies photos qui montrent le mieux le produit sous l\'angle voulu, une à trois' },
        source: { type: 'integer', description: 'gros plan ou nettoyage : le numéro de la vraie photo à recadrer ou à nettoyer' },
        benefice: { type: 'integer', description: 'place benefice : le numéro (1 à N) du bénéfice de la page que l\'image montre' },
        detail: { type: 'integer', description: 'place detail : le numéro (1 à N) du détail de la page que le gros plan montre, s\'il en montre un' },
        cadre: { type: 'object', description: 'gros plan : le recadrage dans la photo source, en fractions de 0 à 1 (x et y du coin haut gauche, l et h la largeur et la hauteur)', properties: { x: { type: 'number' }, y: { type: 'number' }, l: { type: 'number' }, h: { type: 'number' } } },
        mouvement: { type: 'string', description: 'in English, scenes only: if this photograph became a five-second film, what would move (never the product): light, steam, leaves, fairy lights, curtains, and the camera (a very slow push-in at most)' }
      } } }
    } }
  };
  if (saison) {
    o.input_schema.required = o.input_schema.required.concat(['pertinent', 'pourquoi']);
    o.input_schema.properties.pertinent = { type: 'boolean', description: 'ce décor va-t-il au produit et à son client (un client qui l\'offrirait ou s\'en servirait à ce moment-là) ? Faux : aucune image n\'est faite.' };
    o.input_schema.properties.pourquoi = { type: 'string', description: 'une phrase pour Louis : pourquoi ce décor va (ou ne va pas) à ce produit' };
  }
  return o;
}
async function planifier(db, c, b, opts) {
  opts = opts || {};
  const vraies = reelles(b).slice(0, 8);
  if (!vraies.length) throw new Error('aucune vraie photo du produit : Iris ne peut rien mettre en scène');
  const liens = await IM.liens(vraies.map((i) => i.chemin), 3600);
  const ch = X.obj((b.dossier || {}).charte), ph = X.obj(ch.photo), pf = X.obj((b.dossier || {}).plateforme), vc = X.obj((b.dossier || {}).voix_client);
  const pal = ((b.da || {}).palette) || {};
  const max = Object.values(PLACES).reduce((s, p) => s + p.n, 0);
  const benefices = beneficesDe(b), details = detailsDe(b);
  if (opts.saison) return planifierSaison(db, c, b, opts.saison, vraies, liens, { ph, pf, vc, pal });
  const system = `Tu es Iris, photographe et directrice photo d'une marque e-commerce. Tu prépares la prise de vue d'une boutique d'un seul produit, avec le vrai produit : un modèle d'image (Nano Banana Pro) le met en scène à partir de ses vraies photos, et une directrice artistique contrôle chaque image contre elles. Les bonnes boutiques sont couvertes d'images aux deux tiers : le produit dans la vraie vie, en main, en gros plan, toutes dans la même lumière.
Les places à remplir : ${Object.entries(PLACES).map(([k, p]) => k + ' (' + p.nom + ', ' + p.n + ' au plus, ' + (p.format === 'auto' ? 'format de la photo source' : 'format ' + p.format) + ')').join(' ; ')}.
- ouverture : la meilleure image de la boutique, la première de la galerie : le produit dans son usage principal, bien lisible, la marque dans l'ambiance.
- pose : le produit seul, posé sur une surface ou devant un fond uni dans les couleurs de la boutique, avec un ou deux objets simples de son univers ; deux angles différents, comme une photo de catalogue de marque.
- usage : le produit en main ou en train de servir, une personne (mains, silhouette ; le visage hors cadre ou de dos).
- benefice : une image par bénéfice promis par la page (donne son numéro), qui le montre sans un mot : on voit ce que le produit change.
- moment : trois situations différentes de la vraie vie du client (les situations des études), une légende chacune.
- large : une image large et calme pour un bandeau plein écran, avec de la place pour un texte à gauche ou à droite.
- detail : trois gros plans recadrés dans les vraies photos, seulement dans une photo d'au moins 1000 pixels de large, sur un vrai détail (boutons, écran, matière, grille, connectique), net ; le cadre est carré dans les pixels de la photo ; chacun montre de préférence un des détails de la page (donne son numéro).
- nettoyage : une ou deux photos du fournisseur couvertes de texte, seulement si elles seraient parmi les meilleures sans ce texte.
Règles : le produit ne change jamais (aucune pièce, couleur, câble ou accessoire en plus, à sa vraie taille) ; des scènes crédibles pour le client français de cette niche, dans la direction photo de Salomé ; des décors simples, réels, sans texte, sans écran allumé ni marque visible ; jamais d'enfant ; une légende décrit ce qu'on voit, jamais une promesse ni un chiffre. Français pour Louis, anglais pour le modèle d'image, sans tiret long.`;
  const photos = vraies.map((i, k) => 'Photo ' + (k + 1) + ' : ' + (i.largeur || '?') + ' x ' + (i.hauteur || '?') + ' px' + (i.texte ? ', texte incrusté' : '') + (i.fond_blanc ? ', fond blanc' : '') + (i.role && i.role !== 'produit' ? ', ' + i.role : '')).join('\n');
  const prompt = [
    'Marque : ' + X.marque(b),
    'Niche et client : ' + JSON.stringify({ niche: X.obj(pf.niche).nom, client: X.obj(pf.niche).client, promesse: pf.promesse }),
    'Situations des clients (Chloé) : ' + JSON.stringify(X.tableau(vc.personas).slice(0, 3).map((p) => ({ situation: p.situation, declencheur: p.declencheur }))),
    'Direction photo de Salomé : ' + JSON.stringify({ lumiere: ph.lumiere, decors: ph.decors, cadrages: ph.cadrages, accessoires: ph.accessoires, a_eviter: ph.a_eviter }),
    'Couleurs de la boutique : ' + JSON.stringify({ fond: pal.fond, encre: pal.encre, accent: pal.accent, direction: (b.da || {}).direction }),
    'Produit : ' + X.produit(b),
    'Les bénéfices de la page, dans l\'ordre : ' + (benefices.length ? benefices.map((x, k) => (k + 1) + '. ' + x.titre + (x.texte ? ' : ' + x.texte : '')).join(' ; ') : 'aucun (pas d\'image benefice)'),
    'Les détails de la page, dans l\'ordre : ' + (details.length ? details.map((x, k) => (k + 1) + '. ' + x.titre + (x.texte ? ' : ' + x.texte : '')).join(' ; ') : 'aucun'),
    'Les vraies photos jointes, dans l\'ordre :\n' + photos
  ].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: outilPlan(max), images: vraies.map((i) => liens[i.chemin]).filter(Boolean), imagesMax: 8, maxTokens: 5000 });
  const plan = planNet(r.s, vraies, benefices.length, details.length);
  // (le titre du bénéfice ou du détail montré : si les textes changent, la vitrine ne met pas l'image à côté d'un autre)
  plan.plans.forEach((it) => {
    if (it.benefice) it.benefice_titre = benefices[it.benefice - 1].titre;
    if (it.detail) it.detail_titre = details[it.detail - 1].titre;
  });
  return { plan, cout: r.cout };
}
// Le décor d'une saison : ce qui porte l'ambiance, dans le décor du moment ; Iris dit d'abord s'il va au produit
async function planifierSaison(db, c, b, cle, vraies, liens, x) {
  const SA = require('../saisons');
  const f = SA.PAR_CLE[cle];
  if (!f) throw new Error('saison inconnue : ' + cle);
  const max = Object.values(PLACES_SAISON).reduce((t, n) => t + n, 0);
  const system = `Tu es Iris, photographe et directrice photo d'une marque e-commerce. Tu prépares le décor de saison de la boutique (« ${f.nom} ») avec le vrai produit : un modèle d'image (Nano Banana Pro) le met en scène à partir de ses vraies photos, une directrice artistique contrôle chaque image contre elles.
D'abord : ce décor va-t-il au produit et à son client ? ${f.genre === 'fond' ? 'C\'est une saison de fond : elle va à tout produit, réponds oui (sauf produit qu\'on n\'utiliserait jamais à cette saison).' : 'C\'est un temps fort' + (f.cadeau ? ' où l\'on offre' : '') + ' : réponds non si le client de cette niche ne l\'achèterait pas pour cette occasion ou ne s\'en servirait pas à ce moment-là (une perceuse pour la Saint-Valentin, non ; une lampe de lecture à Noël, oui).'}
Le décor de cette période (à adapter à la marque, à la niche et au lieu de vie du client) : ${f.decor}
Les places : ${Object.entries(PLACES_SAISON).map(([k, n]) => k + ' (' + PLACES[k].nom + ', ' + n + ' au plus, format ' + PLACES[k].format + ')').join(' ; ')}.
- ouverture : la meilleure image de la saison, la première de la galerie : le produit dans son usage, au cœur du décor, bien lisible.
- large : l'image large et calme du bandeau plein écran, le décor qui respire, de la place pour un texte à gauche ou à droite.
- moment : deux situations différentes du client à cette période, une légende chacune.
- pose : le produit posé, quelques éléments du décor autour.
Pour chaque scène, le mouvement d'un film de cinq secondes (in English) : ce qui vivrait dans le décor (${f.mouvement}), la caméra qui avance à peine ; jamais le produit.
Règles : le produit ne change jamais (aucune pièce, couleur, câble ou accessoire en plus, à sa vraie taille) ; le décor reste sobre, élégant et crédible, dans la direction photo de la marque ; il accompagne le produit, il ne le cache pas ; aucun texte, aucune marque visible, aucun personnage de fête, jamais d'enfant ; une légende dit ce que montre l'image, jamais une promesse.`;
  const photos = vraies.map((i, k) => 'Photo ' + (k + 1) + ' : ' + (i.largeur || '?') + ' x ' + (i.hauteur || '?') + ' px' + (i.texte ? ', texte incrusté' : '') + (i.fond_blanc ? ', fond blanc' : '')).join('\n');
  const prompt = [
    'Marque : ' + X.marque(b),
    'Niche et client : ' + JSON.stringify({ niche: X.obj(x.pf.niche).nom, client: X.obj(x.pf.niche).client, promesse: x.pf.promesse }),
    'Situations des clients (Chloé) : ' + JSON.stringify(X.tableau(x.vc.personas).slice(0, 3).map((p) => ({ situation: p.situation, declencheur: p.declencheur }))),
    'Direction photo de Salomé : ' + JSON.stringify({ lumiere: x.ph.lumiere, decors: x.ph.decors, a_eviter: x.ph.a_eviter }),
    'Couleurs de la boutique : ' + JSON.stringify({ fond: x.pal.fond, encre: x.pal.encre, accent: x.pal.accent, direction: (b.da || {}).direction }),
    'Produit : ' + X.produit(b),
    'Les vraies photos jointes, dans l\'ordre :\n' + photos
  ].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: outilPlan(max, true), images: vraies.map((i) => liens[i.chemin]).filter(Boolean), imagesMax: 8, maxTokens: 3500 });
  const plan = planNet(r.s, vraies, 0, 0, PLACES_SAISON);
  plan.saison = cle;
  plan.pertinent = f.genre === 'fond' ? r.s.pertinent !== false : r.s.pertinent === true;
  plan.pourquoi = X.propre(r.s.pourquoi, 240);
  if (!plan.pertinent) plan.plans = [];
  return { plan, cout: r.cout };
}
// Les détails que la page affiche (le gros plan de chacun, s'il existe dans les vraies photos)
function detailsDe(b) {
  return X.tableau(X.obj(b.contenu).details).map((x) => ({ titre: X.propre(X.obj(x).titre, 80), texte: X.propre(X.obj(x).texte, 160) })).filter((x) => x.titre).slice(0, PLACES.detail.n);
}
// Les bénéfices que la page affiche (une image chacun, au plus trois)
function beneficesDe(b) {
  return X.tableau(X.obj(X.obj(b.contenu).benefices).items).map((x) => ({ titre: X.propre(X.obj(x).titre, 80), texte: X.propre(X.obj(x).texte, 160) })).filter((x) => x.titre).slice(0, PLACES.benefice.n);
}
// Le plan relu : tout ce qui vient du modèle est ramené à ce que le studio sait faire
// un numéro donné par le modèle : un entier de 1 à n, sinon rien (jamais ramené dans les bornes : un numéro faux
// désignerait une autre photo, un autre bénéfice)
const rang = (v, n) => { const k = Number(v); return Number.isInteger(k) && k >= 1 && k <= (Number(n) || 0) ? k : 0; };
const ascii = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ,.;:'()-]/g, ' ').replace(/\s+/g, ' ').trim();
function planNet(s, vraies, nbBenefices, nbDetails, places) {
  s = X.obj(s);
  const parPlace = {};
  // (un décor de saison : seulement ses places, et pas plus d'images que prévu par place)
  const n = (place) => (places ? (places[place] || 0) : PLACES[place].n);
  const plans = [];
  const illustres = new Set(), montres = new Set();
  X.tableau(s.plans).forEach((p) => {
    p = X.obj(p);
    const place = X.choix(p.place, Object.keys(PLACES), null);
    if (!place) return;
    const P = PLACES[place];
    // une image de bénéfice montre un bénéfice de la page, un seul, et une seule fois
    let benefice = null;
    if (place === 'benefice') {
      benefice = rang(p.benefice, nbBenefices);
      if (!benefice || illustres.has(benefice)) return;
    }
    // (une place pleine refuse les suivantes ; seule une image retenue la remplit)
    if ((parPlace[place] || 0) >= n(place)) return;
    const item = { id: null, place, format: P.format, methode: P.methode, legende: X.propre(p.legende, 60), alt: X.propre(p.alt, 160) };
    if (benefice) item.benefice = benefice;
    if (P.methode === 'recadrage' || P.methode === 'nettoyage') {
      const src = vraies[rang(p.source, vraies.length) - 1];
      if (!src) return;
      if (P.methode === 'nettoyage') { if (!src.texte) return; item.source = src.sha; }
      else {
        const cd = X.obj(p.cadre), x = Number(cd.x), y = Number(cd.y), l = Number(cd.l), h = Number(cd.h);
        if (![x, y, l, h].every(Number.isFinite) || x < 0 || y < 0 || l < 0.12 || h < 0.12 || x + l > 1.001 || y + h > 1.001) return;
        // un gros plan net : au moins 500 pixels de la vraie photo
        if (src.texte || (Number(src.largeur) || 0) * l < 500 || (Number(src.hauteur) || 0) * h < 500) return;
        item.source = src.sha; item.cadre = { x: r3(x), y: r3(y), l: r3(Math.min(l, 1 - x)), h: r3(Math.min(h, 1 - y)) };
        // (le détail de la page que ce gros plan montre, une seule fois)
        const d = rang(p.detail, nbDetails);
        if (d && !montres.has(d)) item.detail = d;
      }
    } else {
      const scene = X.propre(p.scene, 900);
      if (scene.length < 20) return;
      const sure = (i) => i && !i.texte && (require('../index').photoPropre(i) || !vraies.some((v) => require('../index').photoPropre(v)));
      const refs = X.tableau(p.refs).map((k) => vraies[rang(k, vraies.length) - 1]).filter(sure);
      const defaut = vraies.filter(sure).slice(0, 2);
      item.scene = scene; item.personne = P.methode === 'usage' || p.personne === true;
      const mv = ascii(p.mouvement).slice(0, 300);
      if (mv.length >= 12) item.mouvement = mv;
      item.refs = (refs.length ? refs : defaut).slice(0, 3).map((i) => i.sha);
      if (!item.refs.length) return;
    }
    parPlace[place] = (parPlace[place] || 0) + 1;
    if (item.benefice) illustres.add(item.benefice);
    if (item.detail) montres.add(item.detail);
    plans.push(item);
  });
  plans.forEach((p, k) => { p.id = 'p' + (k + 1); });
  return {
    direction: X.propre(s.direction, 400), traits: X.liste(s.traits, 6).map((t) => X.propre(t, 120)), traits_en: X.liste(s.traits_en, 6).map((t) => ascii(t).slice(0, 120)),
    echelle_en: ascii(s.echelle_en).slice(0, 80), style_en: ascii(s.style_en).slice(0, 300), plans, le: iso()
  };
}
function r3(x) { return Math.round(Number(x) * 1000) / 1000; }

/* ── 2. la prise de vue ── */
function invite(item, plan, correction) {
  if (item.methode === 'nettoyage') {
    return 'Remove every text, caption, label, badge, price, icon, arrow, measurement line and graphic element that was added on top of this product photo. Keep the product exactly identical, including the markings printed on the real product, and keep the background, framing and lighting. Do not add anything. Photorealistic.';
  }
  const traits = (plan.traits_en || []).join('; ');
  return [
    'Professional photograph for a French online shop selling this product.',
    'The attached images show the real product. Reproduce exactly this product, identical to the references: same shape, proportions, colours, materials, buttons, display and markings' + (traits ? ' (' + traits + ')' : '') + '. Never redesign it, recolour it, or add parts, cables or accessories that are not in the references.' + (plan.echelle_en ? ' Real size: ' + plan.echelle_en + '; keep that scale next to the other objects.' : ''),
    'Scene: ' + item.scene,
    item.personne ? 'People: natural, relaxed hands and body; the face stays out of frame or turned away; realistic hands.' : 'No people in the image.',
    'Style: ' + (plan.style_en || 'soft natural light, true-to-life colours') + '. Photorealistic, sharp product, editorial quality, shallow depth of field.',
    'No text, letters, logos, watermarks, price tags or brand names anywhere in the image, except the markings that are on the real product.',
    correction ? 'Correction from the art director for this new attempt: ' + correction : ''
  ].filter(Boolean).join('\n');
}
function entree(item, plan, urls, correction) {
  if (item.modele === 'integre') {
    const t = TAILLES_BRIA[item.format] || TAILLES_BRIA['1:1'];
    return { image_url: urls[0], scene_description: ascii(item.scene + (plan.style_en ? '. ' + plan.style_en : '')).slice(0, 900), optimize_description: true, num_results: 1, fast: false, placement_type: 'manual_placement', manual_placement_selection: ['bottom_center'], shot_size: t };
  }
  return { prompt: invite(item, plan, correction), image_urls: urls.slice(0, 3), aspect_ratio: FORMATS.indexOf(item.format) >= 0 ? item.format : 'auto', resolution: '2K', output_format: 'jpeg', num_images: 1, safety_tolerance: '4', limit_generations: true };
}
// Envoyer une image chez fal (le prix est réservé sur le budget du jour, rendu si l'envoi échoue)
async function envoyer(db, c, b, item, plan, correction) {
  const modele = MODELES[item.modele || 'scene'];
  const r = await CL.compter(db, c, modele.prix, C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new CL.ErreurStudio('budget', 'budget du jour');
  const shas = item.methode === 'nettoyage' ? [item.source] : (item.refs || []);
  const imgs = shas.map((sha) => (b.images || []).find((i) => i.sha === sha)).filter(Boolean);
  const liens = await IM.liens(imgs.map((i) => i.chemin), 86400);
  const urls = imgs.map((i) => liens[i.chemin]).filter(Boolean);
  if (!urls.length) { await CL.compter(db, c, -modele.prix).catch(() => null); throw new Error('photos de référence introuvables'); }
  try { return { job: await FAL.envoyer(FAL.cle(c), modele.id, entree(item, plan, urls, correction)), prix: modele.prix }; }
  catch (e) { await CL.compter(db, c, -modele.prix).catch(() => null); throw e; }
}
// Un gros plan : recadré dans la vraie photo, sur le serveur (gratuit)
async function recadrer(b, item) {
  const src = (b.images || []).find((i) => i.sha === item.source);
  if (!src) throw new Error('photo source introuvable');
  const r = await RA.recadrer(await IM.lire(src.chemin), item.cadre, 1400);
  if (r.largeur < 400 || r.hauteur < 400) throw new Error('gros plan trop petit (' + r.largeur + ' x ' + r.hauteur + ')');
  return IM.ranger(b.id, r.buf, 'gros plan recadré dans la photo ' + src.sha.slice(0, 8));
}
const lireSortie = (s) => { const im = X.tableau(X.obj(s).images)[0]; return im && im.url ? String(im.url) : null; };

/* ── 3. le contrôle ── */
const OUTIL_CONTROLE = {
  name: 'controle_photos', description: 'Rend le contrôle des images.',
  input_schema: { type: 'object', required: ['images'], properties: { images: { type: 'array', items: { type: 'object', required: ['numero', 'identique', 'credible', 'texte_ajoute', 'note', 'verdict'], properties: {
    numero: { type: 'integer' },
    identique: { type: 'boolean', description: 'le produit est exactement celui des vraies photos (forme, proportions, couleurs, boutons, écran, marquages ; rien d\'ajouté ni d\'enlevé)' },
    ecarts: { type: 'array', items: S, description: 'les écarts du produit avec les vraies photos, précis' },
    credible: { type: 'boolean', description: 'une vraie photo pourrait être ainsi : mains, perspective, ombres, échelle, matières' },
    defauts: { type: 'array', items: S, description: 'les défauts de l\'image, précis' },
    texte_ajoute: { type: 'boolean', description: 'un texte, un logo ou une marque qui n\'est pas sur le vrai produit apparaît' },
    note: { type: 'integer', minimum: 1, maximum: 10, description: 'la qualité pour une boutique haut de gamme' },
    verdict: { type: 'string', enum: ['garder', 'refaire', 'ecarter'] },
    correction: { type: 'string', description: 'in English: what to change in a new attempt, if the verdict is refaire' },
    alt: { type: 'string', description: 'en français : ce que montre l\'image, pour un lecteur d\'écran' }
  } } } } }
};
async function controler(db, c, b, plan, lot) {
  const refs = propres(b).slice(0, 2);
  const tous = refs.map((i) => i.chemin).concat(lot.map((x) => x.image.chemin));
  const liens = await IM.liens(tous, 3600);
  const system = `Tu es Salomé, directrice artistique. Tu contrôles les images du studio photo d'une boutique avant qu'elles soient publiées. Les premières images (R1, R2) sont les vraies photos du produit ; les suivantes sont à juger, dans l'ordre.
Tu ne gardes une image que si le produit est identique aux vraies photos (forme, proportions, couleurs, boutons, écran, marquages ; aucune pièce ajoutée ni enlevée), si la photo est crédible (mains, perspective, ombres, échelle), sans texte ni logo ajouté, et si elle mérite une boutique haut de gamme (7 sur 10 au moins). Un gros plan vient d'une vraie photo : juge seulement s'il est net et montre un détail utile. Une photo nettoyée : le texte ajouté a disparu et le produit n'a pas bougé. Refaire : un défaut précis qu'une nouvelle prise corrigera (donne la correction en anglais). Écarter : le reste. Tu es exigeante : une image douteuse ne part pas. Français, sans tiret long.`;
  const prompt = 'Traits du produit à vérifier : ' + JSON.stringify(plan.traits || []) + '\n\n' + refs.map((i, k) => 'R' + (k + 1) + ' : vraie photo du produit').join('\n') + '\n' +
    lot.map((x, k) => 'Image ' + (k + 1) + ' : ' + PLACES[x.item.place].nom + (x.item.methode === 'recadrage' ? ' (gros plan recadré dans une vraie photo)' : x.item.methode === 'nettoyage' ? ' (photo du fournisseur nettoyée)' : ', scène : ' + court(x.item.scene, 300)) + ' ; légende prévue : « ' + (x.item.legende || '') + ' »').join('\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_CONTROLE, images: tous.map((ch) => liens[ch]).filter(Boolean), imagesMax: 2 + LOT, maxTokens: 2500 });
  // (un verdict par numéro, le premier ; un numéro hors du lot ne compte pas)
  const par = new Map();
  X.tableau(r.s.images).forEach((x) => { const k = rang(X.obj(x).numero, lot.length); if (k && !par.has(k)) par.set(k, X.obj(x)); });
  return { verdicts: lot.map((x, k) => {
    const v = par.get(k + 1);
    if (!v) return { verdict: 'ecarter', note: null, defauts: ['pas de verdict'], alt: '' };
    const note = X.entier(v.note, 1, 10, 5);
    let verdict = X.choix(v.verdict, ['garder', 'refaire', 'ecarter'], 'ecarter');
    // la règle ne se discute pas : un produit qui a changé, du texte ajouté ou une note faible ne part pas
    if (verdict === 'garder' && (v.identique !== true || v.credible !== true || v.texte_ajoute === true || note < 7)) verdict = 'refaire';
    return { verdict, note, identique: v.identique === true, ecarts: X.liste(v.ecarts, 6), defauts: X.liste(v.defauts, 6), correction: ascii(v.correction).slice(0, 400), alt: X.propre(v.alt, 160) };
  }), cout: r.cout };
}

/* ── l'état du studio, et ses passages ── */
async function changer(db, id, f) {
  const x = await db.one('hq_boutiques', { eq: { id } });
  if (!x) return null;
  const s = f(Object.assign({}, x.studio_photo || {})) || {};
  await db.update('hq_boutiques', { studio_photo: s, updated_at: iso() }, { eq: { id } });
  return Object.assign({}, x, { studio_photo: s });
}
// Lancer : le plan (s'il n'y en a pas), puis l'envoi de toutes les images
// Ce qu'il reste du budget du jour (Claude et fal, sur les clés du compte)
function resteDuJour(c) {
  const budget = Number(C.reglagesDe(c).budget_jour) || 0;
  const depense = Number((((c.couts || {}).jours || {})[C.jourDe(c)]) || 0);
  return Math.max(0, budget - depense);
}
// Un produit d'une maison se photographie dans l'univers de sa maison (sa marque, sa charte)
async function avecSaMaison(db, b) {
  const K = require('../index');
  if (!b || !K.dansMaison(b) || b.maison) return b;
  const m = await db.one('hq_boutiques', { eq: { id: b.maison_id } }).catch(() => null);
  return m ? K.avecMaison(b, m) : b;
}
async function lancer(db, c, b, par, opts) {
  opts = opts || {};
  if (!(c.secrets || {}).fal) throw new Error('Branche ta clé fal dans les Réglages : le studio photo passe par fal.');
  b = await avecSaMaison(db, b);
  const s0 = b.studio_photo || {};
  if (ACTIFS.indexOf(s0.etat) >= 0) throw new Error('Le studio photo travaille déjà sur cette boutique.');
  if (!propres(b).length) throw new Error('Il faut au moins une vraie photo du produit sans texte incrusté.');
  const plafond = reglagesDe(c).plafond;
  const besoin = Math.min(plafond, opts.saison ? devisSaison() : devis());
  if (resteDuJour(c) < besoin) throw new Error('Il reste ' + r2(resteDuJour(c)).toFixed(2).replace('.', ',') + ' $ sur ton budget du jour, le studio photo en demande environ ' + besoin.toFixed(2).replace('.', ',') + ' $ : monte le budget du jour dans les Réglages du Comptoir, ou relance demain.');
  let cout = 0;
  const p = await planifier(db, c, b, { saison: opts.saison });
  cout += p.cout;
  const plan = p.plan;
  // un décor qui ne va pas au produit : rien n'est fait, le refus est gardé (pas redemandé à chaque passage)
  if (opts.saison && plan.pertinent === false) {
    b = await noterSaison(db, b.id, opts.saison, { refus: { le: iso(), pourquoi: plan.pourquoi || '' } });
    return { b, cout, refus: true, note: 'Pas de décor « ' + require('../saisons').PAR_CLE[opts.saison].nom + ' » : ' + (plan.pourquoi || 'il ne va pas à ce produit') + '.' };
  }
  if (!plan.plans.length) throw new Error('Iris n\'a trouvé aucune image à faire avec ces photos.');
  // le plafond de la boutique : les images les moins utiles tombent d'abord (nettoyages, moments, produit posé, en
  // main, bénéfices, bandeau ; l'ouverture reste)
  const priorite = ['nettoyage', 'moment', 'pose', 'usage', 'benefice', 'large'];
  while (devisPlan(plan) > plafond && plan.plans.some((x) => x.methode !== 'recadrage')) {
    const place = priorite.find((pl) => plan.plans.some((x) => x.place === pl)) || plan.plans.filter((x) => x.methode !== 'recadrage').slice(-1)[0].place;
    const k = plan.plans.map((x) => x.place).lastIndexOf(place);
    plan.plans.splice(k, 1);
  }
  // les images d'un studio précédent qui ne sont pas sur la boutique (ratées, écartées) : leurs fichiers s'en vont
  const enService = new Set((b.images || []).map((i) => i.chemin));
  const vieux = chemins(b).filter((ch) => !enService.has(ch));
  b = await changer(db, b.id, () => ({ etat: 'prise', plan, devis: devisPlan(plan), plafond, par: par || 'louis', depense: 0, cout_claude: r2(cout), plans: {}, saison: opts.saison || null, lance_le: iso(), le: iso() }));
  if (vieux.length) IM.supprimer(vieux).catch(() => null);
  const r = await envoyerTout(db, c, b);
  return { b: r.b, cout: cout + r.cout };
}
// Tout ce qui attend d'être envoyé (ou recadré) part maintenant
async function envoyerTout(db, c, b) {
  const s = b.studio_photo || {};
  const plan = s.plan || { plans: [] };
  const etats = Object.assign({}, s.plans || {});
  let depense = Number(s.depense) || 0, erreurs = 0;
  for (const item of plan.plans) {
    const e = etats[item.id] || {};
    if (e.etat && e.etat !== 'a_envoyer') continue;
    if (item.methode === 'recadrage') {
      try { const img = await recadrer(b, item); etats[item.id] = { etat: 'a_controler', essais: 1, image: img, modele: 'recadrage' }; }
      catch (x) { etats[item.id] = { etat: 'echec', essais: 1, erreur: court(x.message, 160) }; }
      continue;
    }
    const modele = e.modele || 'scene';
    try {
      const r = await envoyer(db, c, b, Object.assign({}, item, { modele }), plan, e.correction);
      depense += r.prix;
      etats[item.id] = Object.assign({}, e, { etat: 'attente', job: r.job, modele, essais: (Number(e.essais) || 0) + 1, lance_le: iso() });
    } catch (x) {
      if (x instanceof CL.ErreurStudio || (x && /^fal_(credit|refusee|absente|illisible)$/.test(x.code))) { b = await changer(db, b.id, (st) => Object.assign(st, { plans: etats, depense: r2(depense), le: iso() })); throw x; }
      erreurs++;
      etats[item.id] = Object.assign({}, e, { etat: 'echec', erreur: court(x.message, 160), essais: (Number(e.essais) || 0) + 1 });
    }
  }
  b = await changer(db, b.id, (st) => Object.assign(st, { plans: etats, depense: r2(depense), etat: 'prise', le: iso() }));
  return { b, cout: 0, erreurs };
}
// Envoyer ce qui attend ; si le budget du jour est atteint en route, ce qui n'est pas parti est abandonné (la boutique
// garde ce qui est fait : rien ne retient la chaîne)
async function envoyerOuRenoncer(db, c, b) {
  try { return (await envoyerTout(db, c, b)).b; }
  catch (e) {
    if (!e || e.code !== 'budget') throw e;
    return changer(db, b.id, (st) => {
      const pl = Object.assign({}, st.plans || {});
      ((st.plan || {}).plans || []).forEach((it) => { const x = pl[it.id]; if (!x || x.etat === 'a_envoyer') pl[it.id] = Object.assign({}, x || {}, { etat: 'ecarte', defauts: ['budget du jour atteint'] }); });
      return Object.assign(st, { plans: pl, etat: Object.values(pl).some((x) => x.etat === 'attente') ? 'prise' : 'controle' });
    });
  }
}
// Un passage : ramener ce que fal a fini, contrôler, refaire une fois, poser
async function avancer(db, c, b) {
  let s = b.studio_photo || {};
  if (s.etat === 'prise' && ((s.plan || {}).plans || []).some((it) => !(s.plans || {})[it.id] || (s.plans || {})[it.id].etat === 'a_envoyer')) {
    b = await envoyerOuRenoncer(db, c, b);
    s = b.studio_photo || {};
  }
  if (s.etat === 'prise') {
    const etats = Object.assign({}, s.plans || {});
    let encore = 0;
    for (const item of (s.plan || {}).plans || []) {
      const e = etats[item.id];
      if (!e || e.etat !== 'attente') continue;
      let r;
      try { r = await FAL.suivre(FAL.cle(c), e.job || {}); }
      catch (x) { if (x && /^fal_(credit|refusee)$/.test(x.code)) { await changer(db, b.id, (st) => Object.assign(st, { plans: etats })); throw x; } r = { etat: 'attente' }; }
      if (r.etat === 'attente' || r.etat === 'en_cours') {
        if (Date.now() - Date.parse(e.lance_le || s.lance_le) > PRISE_MAX_MIN * 60000) etats[item.id] = Object.assign({}, e, { etat: 'echec', erreur: 'fal n\'a pas rendu l\'image en ' + PRISE_MAX_MIN + ' minutes' });
        else encore++;
        continue;
      }
      const url = r.etat === 'fini' ? lireSortie(r.sortie) : null;
      if (!url) { etats[item.id] = Object.assign({}, e, { etat: 'echec', erreur: r.erreur || 'pas d\'image rendue' }); continue; }
      try {
        const buf = await FAL.telechargerMedia(url);
        const img = await IM.ranger(b.id, buf, 'studio photo (' + (MODELES[e.modele] || MODELES.scene).nom + ')');
        etats[item.id] = Object.assign({}, e, { etat: 'a_controler', image: img, job: null });
      } catch (x) { etats[item.id] = Object.assign({}, e, { etat: 'echec', erreur: court(x.message, 160) }); }
    }
    b = await changer(db, b.id, (st) => Object.assign(st, { plans: etats, etat: encore ? 'prise' : 'controle', le: iso() }));
    s = b.studio_photo;
    if (encore) return { b, cout: 0, enCours: true, note: 'Iris fait les photos : ' + Object.values(etats).filter((x) => x.etat !== 'attente').length + ' sur ' + Object.keys(etats).length + ' revenues.' };
  }
  if (s.etat === 'controle') {
    const etats = Object.assign({}, s.plans || {});
    const plan = s.plan || { plans: [] };
    const aVoir = plan.plans.filter((it) => (etats[it.id] || {}).etat === 'a_controler').map((it) => ({ item: it, image: etats[it.id].image }));
    let cout = 0;
    if (aVoir.length) {
      if ((Number(s.controles) || 0) >= CONTROLE_MAX) {
        aVoir.forEach((x) => { etats[x.item.id] = Object.assign({}, etats[x.item.id], { etat: 'ecarte', defauts: ['contrôle impossible'] }); });
      } else {
        const lot = aVoir.slice(0, LOT);
        let v;
        try { v = await controler(db, c, b, plan, lot); }
        catch (x) {
          if (x && TRANSITOIRES.indexOf(x.code) >= 0) throw x;
          // un contrôle qui ne répond pas : rien ne part sans lui
          lot.forEach((y) => { etats[y.item.id] = Object.assign({}, etats[y.item.id], { etat: 'ecarte', defauts: ['contrôle impossible : ' + court(x.message, 120)] }); });
          v = null;
        }
        if (v) {
          cout += v.cout;
          lot.forEach((y, k) => {
            const d = v.verdicts[k], e = etats[y.item.id];
            const base = Object.assign({}, e, { note: d.note, defauts: d.defauts, ecarts: d.ecarts, alt: d.alt || e.alt, verifie_le: iso() });
            if (d.verdict === 'garder') etats[y.item.id] = Object.assign(base, { etat: 'garde' });
            else if (d.verdict === 'refaire' && (Number(e.essais) || 1) < ESSAIS_MAX && y.item.methode !== 'recadrage') {
              // une scène sans personne dont le produit a bougé : Bria la refait en gardant les pixels du produit
              const modele = !d.identique && !y.item.personne && y.item.methode === 'scene' ? 'integre' : (e.modele || 'scene');
              etats[y.item.id] = Object.assign(base, { etat: 'a_envoyer', modele, correction: d.correction, rate: y.image });
            } else etats[y.item.id] = Object.assign(base, { etat: 'ecarte', rate: y.image });
          });
        }
        b = await changer(db, b.id, (st) => Object.assign(st, { plans: etats, controles: (Number(st.controles) || 0) + 1, cout_claude: r2((Number(st.cout_claude) || 0) + cout), le: iso() }));
      }
      // encore des images à contrôler : le passage suivant les prend
      if (Object.values(etats).some((x) => x.etat === 'a_controler')) return { b, cout, enCours: true, note: 'Salomé contrôle les photos d\'Iris.' };
    }
    // des images à refaire : elles repartent chez fal
    if (Object.values(etats).some((x) => x.etat === 'a_envoyer')) {
      b = await changer(db, b.id, (st) => Object.assign(st, { plans: etats, etat: 'prise' }));
      b = await envoyerOuRenoncer(db, c, b);
      if (Object.values((b.studio_photo || {}).plans || {}).some((x) => x.etat === 'attente')) return { b, cout, enCours: true, note: 'Iris refait les images que Salomé a renvoyées.' };
      return poser(db, c, b, (b.studio_photo || {}).plans || {}, cout);
    }
    return poser(db, c, b, etats, cout);
  }
  return { b, cout: 0, note: s.etat === 'fait' ? 'Studio photo déjà fait.' : 'Studio photo : ' + (s.etat || 'pas commencé') + '.' };
}
// 4. La pose : les images gardées entrent dans la boutique ; celles d'un studio précédent s'en vont
async function poser(db, c, b, etats, cout) {
  const s = b.studio_photo || {};
  const plan = s.plan || { plans: [] };
  const gardees = plan.plans.filter((it) => (etats[it.id] || {}).etat === 'garde');
  const x = await db.one('hq_boutiques', { eq: { id: b.id } });
  // les images d'un studio précédent cèdent leur place aux nouvelles ; une place sans nouvelle image garde l'ancienne.
  // Un décor de saison ne remplace que celui de la même saison (et le studio de toujours, que le sien).
  const saison = s.saison || null;
  const placesNeuves = new Set(gardees.map((it) => it.place));
  const remplacee = (i) => !!i.studio && (i.studio.saison || null) === saison && placesNeuves.has(i.studio.place);
  const anciennes = (x.images || []).filter(remplacee);
  const reste = (x.images || []).filter((i) => !remplacee(i));
  const parPlace = {};
  const nouvelles = gardees.map((it) => {
    const e = etats[it.id], P = PLACES[it.place];
    const k = (parPlace[it.place] = (parPlace[it.place] || 0) + 1);
    const src = it.source ? reste.find((i) => i.sha === it.source) : null;
    // (une image de saison passe devant celle de toujours à la même place)
    const ordre = it.place === 'nettoyage' ? (src ? Number(src.ordre) || 0 : 1) - 0.01 : P.ordre + (saison ? -0.5 : 0) + k / 10;
    return Object.assign({}, e.image, {
      garde: true, role: it.place === 'detail' ? 'detail' : 'ambiance', genere: it.methode !== 'recadrage', texte: false, fond_blanc: it.place === 'nettoyage' || it.methode === 'recadrage' ? !!(src && src.fond_blanc) : false,
      alt: e.alt || it.alt || '', ordre,
      studio: Object.assign({ place: it.place, plan: it.id, legende: it.legende || '', methode: it.methode, modele: e.modele || null, note: e.note || null, le: iso() }, saison ? { saison } : {}, it.mouvement ? { mouvement: it.mouvement } : {}, it.benefice ? { benefice: it.benefice, benefice_titre: it.benefice_titre || null } : {}, it.detail ? { detail: it.detail, detail_titre: it.detail_titre || null } : {})
    });
  });
  const images = reste.concat(nouvelles);
  const ratees = Object.values(etats).filter((y) => y.etat !== 'garde').length;
  await db.update('hq_boutiques', { images, studio_photo: Object.assign({}, s, { plans: etats, etat: 'fait', fini_le: iso(), gardees: nouvelles.length, ecartees: ratees, le: iso() }), updated_at: iso() }, { eq: { id: b.id } });
  // les fichiers d'un studio précédent qui ne servent plus
  const encore = new Set(images.map((i) => i.chemin));
  // (et les films de ces images)
  const vieux = anciennes.map((i) => i.chemin).filter((ch) => ch && !encore.has(ch)).concat(anciennes.map((i) => i.film && i.film.video && i.film.video.chemin).filter(Boolean));
  if (vieux.length) IM.supprimer(vieux).catch(() => null);
  b = await db.one('hq_boutiques', { eq: { id: b.id } });
  // (un décor de saison fait : il ne sera pas redemandé ; ce qu'il a coûté compte dans le plafond du mois)
  if (saison) b = await noterSaison(db, b.id, saison, { faite: { le: iso(), n: nouvelles.length, cout: r2((Number(s.depense) || 0) + (Number(s.cout_claude) || 0) + (Number(cout) || 0)) } });
  // (rien de gardé : la boutique ne change pas, elle n'est pas republiée)
  return { b, cout, note: nouvelles.length ? nouvelles.length + ' photo' + (nouvelles.length > 1 ? 's' : '') + ' du studio gardée' + (nouvelles.length > 1 ? 's' : '') + (ratees ? ', ' + ratees + ' écartée' + (ratees > 1 ? 's' : '') + ' au contrôle' : '') + '.' : 'Aucune image du studio n\'a passé le contrôle : la boutique garde ses photos.', pose: nouvelles.length > 0 };
}

/* ── hors de la chaîne (une boutique en ligne) et au passage régulier ── */
async function horsChaine(db, c, b) {
  // (une boutique dont la chaîne est sur le studio photo : c'est la chaîne qui le fait avancer)
  if (!b || ACTIFS.indexOf((b.studio_photo || {}).etat) < 0 || require('../index').prochaine(b) === 'photos') return { b, avance: false };
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(6).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return { b, avance: false };
  try {
    b = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
    if (ACTIFS.indexOf((b.studio_photo || {}).etat) < 0) return { b, avance: false };
    const avant = JSON.stringify((b.studio_photo || {}).plans || {});
    let r;
    try { r = await CL.avecDepense({ total: 0 }, () => avancer(db, c, b)); }
    catch (e) {
      if (e && TRANSITOIRES.indexOf(e.code) >= 0) return { b, avance: false, note: e.message };
      b = await changer(db, b.id, (st) => Object.assign(st, { etat: 'erreur', erreur: court(e.message || String(e), 300), le: iso() }));
      return { b, avance: true, note: 'Studio photo arrêté : ' + court(e.message || String(e), 200) };
    }
    const bb = r.b || b;
    if (r.pose && bb.publie_le && ['en_ligne', 'pause'].indexOf(bb.statut) >= 0) {
      await db.update('hq_boutiques', { version: (Number(bb.version) || 1) + 1, modifie_le: iso() }, { eq: { id: bb.id } });
      await require('../publication').demander(db, 'studio photo ' + bb.slug).catch(() => null);
    }
    return { b: bb, avance: !!r.pose || JSON.stringify((bb.studio_photo || {}).plans || {}) !== avant, note: r.note };
  } finally { await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton); }
}
async function tick(db, fin) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['fabrication', 'en_ligne', 'pause', 'prete'] }, select: 'id,createur_id,studio_photo,statut', limit: 120 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  let demandes = 0;
  for (const x of bs) {
    if (Date.now() > fin - 60000) break;
    // un studio demandé par Louis pour plusieurs produits d'un coup (une maison) : lancé ici, un par passage
    if ((x.studio_photo || {}).etat === 'demande' && !demandes && Date.now() < fin - 120000) {
      if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
      const c = comptes.get(x.createur_id);
      if (!c || c.statut !== 'active') continue;
      demandes++;
      const r = await lancerDemande(db, c, x.id).catch(() => null);
      if (r) n++;
      continue;
    }
    if (ACTIFS.indexOf((x.studio_photo || {}).etat) < 0) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    const r = await horsChaine(db, c, await db.one('hq_boutiques', { eq: { id: x.id } })).catch(() => null);
    if (r && r.avance) n++;
  }
  // les décors de saison (pour les comptes qui les ont allumés)
  n += await decorsDuJour(db, fin).catch(() => 0);
  return n;
}

// Le studio demandé : lancé sous le verrou de la boutique (la chaîne peut y travailler), une seule fois
async function lancerDemande(db, c, id) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(6).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:b:' + id, 280, jeton))) return null;
  try {
    const b = await db.one('hq_boutiques', { eq: { id } });
    const s = (b && b.studio_photo) || {};
    if (!b || s.etat !== 'demande') return null;
    try { return await lancer(db, c, Object.assign({}, b, { studio_photo: Object.assign({}, s, { etat: null }) }), s.par || 'louis'); }
    catch (e) {
      await db.update('hq_boutiques', { studio_photo: Object.assign({}, s, { etat: 'erreur', erreur: court(e.message || String(e), 300), le: iso() }), updated_at: iso() }, { eq: { id } });
      return null;
    }
  } finally { await R.deverrouiller(db, 'comptoir:b:' + id, jeton); }
}
// Demander le studio pour un produit : il partira au prochain passage (au prix annoncé, sous le plafond par boutique)
function demandable(b, c) {
  const s = b.studio_photo || {};
  if (!(c.secrets || {}).fal) return 'pas de clé fal';
  if (ACTIFS.indexOf(s.etat) >= 0 || s.etat === 'demande') return 'déjà en cours';
  if (s.etat === 'fait') return 'déjà fait';
  if (!((b.contenu || {}).titre_produit)) return 'textes pas encore écrits';
  if (!propres(b).length) return 'pas de vraie photo sans texte';
  return null;
}
async function demander(db, c, b, par) {
  const pourquoi = demandable(b, c);
  if (pourquoi) return { ok: false, pourquoi };
  await db.update('hq_boutiques', { studio_photo: Object.assign({}, b.studio_photo || {}, { etat: 'demande', par: par || 'louis', demande_le: iso(), erreur: null }), updated_at: iso() }, { eq: { id: b.id } });
  return { ok: true };
}

/* ── les décors de saison : leur registre, et le passage qui les prépare ── */
// Le registre des décors d'une boutique (dans son dossier) : ceux qui sont faits, ceux qu'Iris a refusés
async function noterSaison(db, id, cle, x) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  if (!b) return null;
  const d = Object.assign({}, b.dossier || {});
  const reg = Object.assign({ faites: {}, refus: {} }, d.saisons || {});
  if (x.faite) reg.faites = Object.assign({}, reg.faites, { [cle]: x.faite });
  if (x.refus) reg.refus = Object.assign({}, reg.refus, { [cle]: x.refus });
  d.saisons = reg;
  const rows = await db.update('hq_boutiques', { dossier: d, updated_at: iso() }, { eq: { id } });
  return (rows && rows[0]) || Object.assign({}, b, { dossier: d });
}
// Ce que les décors de saison et les films automatiques ont coûté ce mois-ci à un compte (faits, et en cours au prix
// annoncé) : le plafond du mois les compte ensemble
function depenseSaisonsDuMois(bs, mois) {
  return r2(require('./films').depenseDuMois(bs, mois) + bs.reduce((t, x) => {
    const faites = (((x.dossier || {}).saisons || {}).faites) || {};
    const fait = Object.values(faites).filter((f) => String(f && f.le || '').slice(0, 7) === mois).reduce((a, f) => a + (Number(f.cout) || 0), 0);
    const s = x.studio_photo || {};
    return t + fait + (s.saison && ACTIFS.indexOf(s.etat) >= 0 ? (Number(s.devis) || devisSaison()) : 0);
  }, 0));
}
// Le passage régulier : pour un compte qui l'a allumé, le décor qui commence (ou qui a commencé) et qui n'est pas fait,
// une boutique en ligne à la fois, sous le plafond du mois. Le studio de toujours doit être fait avant.
async function decorsDuJour(db, fin, maintenant) {
  if (Date.now() > fin - 150000) return 0;
  const SA = require('../saisons'), K = require('../index');
  const t = maintenant || new Date();
  const bs = await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'pause'] }, select: 'id,createur_id,studio_photo,dossier,statut,genre,maison_id,images', limit: 300 }).catch(() => []);
  const comptes = new Map();
  for (const x of bs) {
    if (x.statut !== 'en_ligne' || K.estMaison(x) || (x.studio_photo || {}).etat !== 'fait') continue;
    const w = SA.aPreparer((x.dossier || {}).saisons, t);
    if (!w) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active' || !(c.secrets || {}).fal) continue;
    const rg = reglagesDe(c);
    if (!rg.saisons) continue;
    const mois = t.toISOString().slice(0, 7);
    if (depenseSaisonsDuMois(bs.filter((y) => y.createur_id === c.id), mois) + devisSaison() > rg.saisons_max) continue;
    const R = require('../../runtime');
    const jeton = crypto.randomBytes(6).toString('hex');
    if (!(await R.verrouiller(db, 'comptoir:b:' + x.id, 280, jeton))) continue;
    try {
      const b = await db.one('hq_boutiques', { eq: { id: x.id } });
      if (!b || ACTIFS.indexOf((b.studio_photo || {}).etat) >= 0) continue;
      await CL.avecDepense({ total: 0 }, () => lancer(db, c, b, 'saisons', { saison: w.cle })).catch(async (e) => {
        // (une panne passagère : on réessaie au passage suivant ; une vraie erreur est notée, sans bloquer les autres décors)
        if (!(e && TRANSITOIRES.indexOf(e.code) >= 0)) await noterSaison(db, x.id, w.cle, { refus: { le: iso(), pourquoi: 'erreur : ' + court(e.message || String(e), 160) } });
      });
      return 1;
    } finally { await R.deverrouiller(db, 'comptoir:b:' + x.id, jeton); }
  }
  return 0;
}

/* ── ce que la page du Comptoir montre ── */
function publique(b, c) {
  const s = b.studio_photo || {};
  const plan = s.plan || { plans: [] };
  const etats = s.plans || {};
  const rg = reglagesDe(c);
  return {
    etat: s.etat || null, erreur: s.erreur || null, direction: plan.direction || '', traits: plan.traits || [], devis: s.devis || null, devis_defaut: devis(), plafond: rg.plafond, auto: rg.auto,
    saison: s.saison || null, devis_saison: devisSaison(), films_auto: rg.films, saisons_auto: rg.saisons, saisons_max: rg.saisons_max, decors: decorsPublics(b),
    depense: r2((Number(s.depense) || 0) + (Number(s.cout_claude) || 0)), lance_le: s.lance_le || null, fini_le: s.fini_le || null, gardees: s.gardees || 0, ecartees: s.ecartees || 0,
    fal: !!((c || {}).secrets || {}).fal,
    plans: plan.plans.map((it) => {
      const e = etats[it.id] || {};
      return { id: it.id, place: it.place, place_nom: PLACES[it.place].nom, benefice: it.benefice || null, legende: it.legende || '', methode: it.methode, etat: e.etat || 'a_envoyer', note: e.note || null, defauts: e.defauts || [], ecarts: e.ecarts || [], essais: e.essais || 0, modele: e.modele || null, image: e.image ? e.image.chemin : null, rate: e.rate ? e.rate.chemin : null };
    })
  };
}
// Les décors de la boutique pour sa page : celui du jour, ceux qui sont faits, refusés, et le prochain à préparer
function decorsPublics(b) {
  const SA = require('../saisons');
  const reg = ((b.dossier || {}).saisons) || {};
  const t = new Date();
  const prochain = SA.aPreparer(reg, t);
  return {
    du_jour: SA.courante(reg.refus, t), faites: Object.keys(reg.faites || {}), refus: Object.entries(reg.refus || {}).map(([k, v]) => ({ cle: k, nom: (SA.PAR_CLE[k] || {}).nom || k, pourquoi: (v && v.pourquoi) || '' })),
    prochain: prochain ? { cle: prochain.cle, nom: prochain.nom, debut: prochain.debut.toISOString().slice(0, 10), active: prochain.active, visible: (prochain.visible || prochain.debut).toISOString().slice(0, 10), des_maintenant: (prochain.visible || prochain.debut).getTime() <= t.getTime() } : null,
    noms: Object.fromEntries(SA.FENETRES.map((f) => [f.cle, f.nom]))
  };
}
function chemins(b) {
  const etats = (b.studio_photo || {}).plans || {};
  const out = [];
  Object.values(etats).forEach((e) => { if (e.image && e.image.chemin) out.push(e.image.chemin); if (e.rate && e.rate.chemin) out.push(e.rate.chemin); });
  return out;
}

module.exports = { PLACES_SAISON, devisSaison, noterSaison, decorsDuJour, depenseSaisonsDuMois, planifierSaison, decorsPublics, avecSaMaison, lancerDemande, demandable, demander, MODELES, PLACES, FORMATS, MAX_SCENES, devis, beneficesDe, detailsDe, devisPlan, reglagesDe, resteDuJour, reelles, propres, planifier, planNet, invite, entree, lancer, envoyerTout, avancer, poser, controler, horsChaine, tick, publique, chemins, ACTIFS, outilPlan, OUTIL_CONTROLE, ascii };
