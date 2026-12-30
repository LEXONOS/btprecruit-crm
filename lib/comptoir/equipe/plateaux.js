// Les plateaux d'Iris : les belles images de la boutique, faites avec le VRAI produit et sans rien payer.
// 1. Le plan (Claude regarde les vraies photos) : lesquelles sont propres, laquelle montre le produit entier et net, où
//    il est dans la photo, ce qui éclaire quand c'est une lampe, le mur qui le fait ressortir, le décor, les détails à
//    montrer du doigt, les ambiances à chercher dans une banque de vraies photos.
// 2. L'usine (GitHub Actions, usine/plateau.js et plateau.py) : le produit est détouré et agrandi sur sa vraie photo,
//    posé dans un décor de studio construit et éclairé par Blender aux couleurs de la marque ; une lampe se rend deux
//    fois, éteinte en plein jour et allumée le soir, dans le même cadre (la vitrine fond l'une dans l'autre).
// 3. Le contrôle (Claude compare au vrai produit) : une image ratée ne sort pas ; un détourage raté se refait une fois,
//    avec sa correction et un autre modèle de détourage ; sinon la boutique garde ses vraies photos.
// 4. La pose : les vues entrent dans la galerie et la vitrine, le produit détouré sert la démonstration, les lots, les
//    cotes et le panier. Tout se fait seul, pour chaque boutique, une fois ; Louis peut le refaire d'un clic.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const CL = require('../../createurs/claude');
const G = require('../../studio/github');
const IM = require('../images');
const T = require('../../sites/theme');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const VERSION = 1;
const PARTIES = [1, 2, 3, 4];
const ACTIFS = ['plan', 'usine', 'verifier'];
const FINIS = ['pret', 'impossible'];
const USINE_MAX_MIN = 55, ESSAIS_MAX = 2, VARIANTES_MAX = 3, MAX_OCTETS = 8 * 1048576;
const TYPES = { jpg: 'image/jpeg', webp: 'image/webp' };
// Les décors, et ce qu'ils racontent ; pour un produit posé sur une table, posé au sol, ou photographié de haut
const DECORS = {
  piece: 'un coin de pièce : mur peint, plinthe, meuble en bois ou parquet, un rayon de soleil par la fenêtre',
  carton: 'posé sur un carton de déménagement (au sol : à côté des cartons), dans une pièce encore vide',
  table: 'sur une table en bois, devant le mur peint',
  socle: 'sur un socle rond de studio, lumière douce',
  marches: 'sur des marches de studio, lumière douce',
  arche: 'devant une arche de studio, lumière douce',
  nu: 'posé sur la couleur seule, un rayon de soleil en travers'
};
const POUR = { table: ['piece', 'carton', 'table', 'socle', 'marches', 'arche', 'nu'], sol: ['piece', 'carton'], plongee: ['socle', 'nu'] };
const PLEIN_JOUR = new Set(['piece', 'carton', 'table', 'nu']);

const S = { type: 'string' }, N = { type: 'number' }, COUPLE = { type: 'array', items: N, minItems: 2, maxItems: 2 }, BOITE = { type: 'array', items: N, minItems: 4, maxItems: 4 };
const OUTIL_PLAN = {
  name: 'plan_plateaux', description: 'Le plan des images de studio : les photos propres, le produit à détourer, les couleurs, les décors, les détails à montrer.',
  input_schema: { type: 'object', required: ['photos', 'sources', 'lampe', 'pose', 'murs', 'decors', 'points'], properties: {
    photos: { type: 'array', description: 'Chaque photo reçue, dans l\'ordre.', items: { type: 'object', required: ['n', 'propre', 'note'], properties: {
      n: { type: 'integer' }, propre: { type: 'boolean', description: 'Vrai si c\'est une vraie photo seule, sans texte, icône, flèche, logo, cote, vignette ni montage de plusieurs images.' }, note: { type: 'integer', description: 'Sa beauté pour une boutique de marque, de 1 à 5.' }, defaut: S } } },
    sources: { type: 'array', description: 'Les photos où le produit est à détourer : la meilleure d\'abord (le modèle principal), puis au plus trois autres couleurs ou modèles vendus. Vide si aucune ne convient.', items: { type: 'object', required: ['n', 'boite', 'point', 'angle'], properties: {
      n: { type: 'integer', description: 'Le numéro de la photo.' },
      valeur: { type: 'string', description: 'Pour une autre couleur ou un autre modèle : la valeur exacte de la variante montrée, recopiée de la liste.' },
      boite: Object.assign({ description: 'La boîte qui contient TOUT le produit, du plus haut au plus bas et d\'un bord à l\'autre, et lui seul : [gauche, haut, droite, bas], en fractions de la photo (0 à 1). Vérifie qu\'elle contient tous les points que tu donnes.' }, BOITE),
      point: Object.assign({ description: 'Un point bien à l\'intérieur du produit (sur sa matière, pas dans un vide) : [x, y].' }, COUPLE),
      angle: { type: 'string', enum: ['face', 'plongee'], description: '« face » : vu à hauteur, il tient debout ; « plongee » : vu de haut, posé à plat.' },
      degres: { type: 'number', description: 'En plongée : l\'angle de la prise de vue, de 15 (rasante) à 60.' }, epaisseur: { type: 'number', description: 'En plongée : l\'épaisseur du produit divisée par sa largeur (0,05 à 1).' },
      trous: { type: 'array', description: 'Un point dans chaque vide où on voit le fond À TRAVERS le produit (l\'anneau d\'une lampe, une anse). Rien si c\'est de la matière.', items: COUPLE },
      retirer: { type: 'array', description: 'Les boîtes à effacer : un câble qui dépasse, une main, un objet collé au produit.', items: BOITE },
      allume: Object.assign({ description: 'Pour une lampe dont la partie lumineuse se voit (globe, ruban, anneau, ampoule) : un point au centre de cette partie.' }, COUPLE),
      abat: Object.assign({ description: 'Pour une lampe à abat-jour opaque : [haut, bas] de l\'abat-jour, en fractions de la hauteur de la photo.' }, COUPLE),
      dominante: { type: 'number', description: 'De 0 à 0,4 : combien la lumière de la photo jaunit les parties blanches ou grises du produit.' } } } },
    lampe: { type: 'boolean', description: 'Vrai si le produit éclaire une pièce (lampe, lampadaire, guirlande, veilleuse).' },
    pose: { type: 'string', enum: ['table', 'sol'], description: 'Où il se pose dans la vraie vie.' },
    murs: { type: 'array', description: 'Deux à quatre couleurs de mur (#rrggbb).', items: S }, sol: { type: 'string', description: 'La couleur du bois ou du parquet (#rrggbb).' },
    decors: { type: 'array', description: 'Deux décors différents : le premier pour la grande image, le second pour la seconde.', items: { type: 'string', enum: Object.keys(DECORS) } },
    mot: { type: 'string', description: 'Pour le décor « carton » : le mot imprimé au tampon sur le carton, 24 caractères au plus, seulement si l\'idée de la marque l\'appelle.' },
    points: { type: 'array', description: 'Trois à cinq détails réels du produit, visibles sur la photo principale.', items: { type: 'object', required: ['x', 'y', 'titre', 'texte'], properties: { x: N, y: N, titre: S, texte: S } } },
    cotes: { type: 'object', description: 'Les vraies dimensions du produit, seulement si la fiche les donne (jamais celles du colis).', properties: { hauteur_cm: N, largeur_cm: N, profondeur_cm: N } },
    ambiances: { type: 'array', description: 'Quatre à six vraies photos à chercher dans une banque d\'images pour raconter la vie autour du produit, sans le produit.', items: { type: 'object', required: ['usage', 'requete'], properties: {
      usage: { type: 'string', enum: ['moment', 'large'] }, requete: { type: 'string', description: 'Trois à six mots en anglais, concrets (ex. « moving boxes empty apartment evening »).' }, legende: { type: 'string', description: 'Trois à neuf mots en français, sous la photo.' } } } },
    impossible: { type: 'string', description: 'Si aucune photo ne permet de détourer le produit : pourquoi, en une phrase.' } } }
};
const OUTIL_CONTROLE = {
  name: 'controle_plateaux', description: 'Juge les images de studio faites avec le vrai produit.',
  input_schema: { type: 'object', required: ['vues'], properties: {
    vues: { type: 'array', items: { type: 'object', required: ['numero', 'entier', 'propre', 'credible', 'note'], properties: {
      numero: { type: 'integer' }, entier: { type: 'boolean', description: 'Le produit est entier : aucune pièce manquante, coupée ou trouée.' }, propre: { type: 'boolean', description: 'Le contour est net : pas de reste du fond d\'origine, pas d\'objet étranger resté collé.' },
      credible: { type: 'boolean', description: 'Il est posé droit, à la bonne échelle, avec une ombre et une lumière plausibles.' }, note: { type: 'integer', description: 'De 1 à 10, pour une boutique de marque.' }, defaut: { type: 'string', description: 'Le défaut le plus grave, précis (où, quoi).' } } } },
    correction: { type: 'string', description: 'Si le produit principal est mal détouré : ce qu\'il faut changer (une autre photo, une boîte plus large, un vide à ouvrir, un câble à retirer).' } } }
};

/* ── l'état, sous verrou (l'usine envoie quatre comptes rendus presque en même temps) ── */
async function changer(db, id, f) {
  const R = require('../../runtime'), jeton = crypto.randomBytes(6).toString('hex');
  let pris = false;
  for (let k = 0; k < 20 && !pris; k++) { pris = await R.verrouiller(db, 'comptoir:plateau:' + id, 45, jeton); if (!pris) await new Promise((ok) => setTimeout(ok, 350)); }
  if (!pris) throw new Error('le plateau est occupé, réessaie dans une minute');
  try {
    const b = await db.one('hq_boutiques', { eq: { id } });
    if (!b) return null;
    const p = f(JSON.parse(JSON.stringify(b.plateau || {})), b);
    if (!p) return b;
    const rows = await db.update('hq_boutiques', { plateau: p, updated_at: iso() }, { eq: { id } });
    return (rows && rows[0]) || Object.assign({}, b, { plateau: p });
  } finally { await R.deverrouiller(db, 'comptoir:plateau:' + id, jeton); }
}
// Un produit d'une maison se photographie dans l'univers de sa maison (sa marque, son idée, ses autres murs)
async function univers(db, b) {
  const K = require('../index');
  if (!K.dansMaison(b)) return { b, m: null, freres: [] };
  const m = await db.one('hq_boutiques', { eq: { id: b.maison_id } }).catch(() => null);
  const freres = m ? await db.select('hq_boutiques', { eq: { maison_id: b.maison_id }, select: 'id,nom,rang,plateau,statut', limit: 40 }).catch(() => []) : [];
  return { b: m ? K.avecMaison(b, m) : b, m, freres: freres.filter((x) => Number(x.id) !== Number(b.id)) };
}
const vraies = (b) => X.tableau(b.images).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.genere && !i.studio && !i.rendu3d && !i.plateau && !i.ambiance).sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0));

/* ── 1. le plan ── */
const f01 = (x) => { const n = Number(x); return Number.isFinite(n) ? Math.max(0, Math.min(1, Math.round(n * 1000) / 1000)) : null; };
const couple = (x) => { const a = X.tableau(x).slice(0, 2).map(f01); return a.length === 2 && a.every((v) => v != null) ? a : null; };
// (la boîte contient au moins tout ce qu'Iris a montré du produit : son point, ce qui éclaire, ses vides, ses détails ;
// l'usine la prolonge ensuite si l'objet continue)
const englober = (b, pts) => { const m = 0.025, ps = pts.filter(Boolean); return [Math.min(b[0], ...ps.map((p) => p[0] - m)), Math.min(b[1], ...ps.map((p) => p[1] - m)), Math.max(b[2], ...ps.map((p) => p[0] + m)), Math.max(b[3], ...ps.map((p) => p[1] + m))].map((v) => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000))); };
function boite(x) { const a = X.tableau(x).slice(0, 4).map(f01); return a.length === 4 && a.every((v) => v != null) && a[2] - a[0] > 0.04 && a[3] - a[1] > 0.04 ? a : null; }
const satur = (h) => { const n = parseInt(h.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return (Math.max(r, g, b) - Math.min(r, g, b)) / 255; };
const clarte = (h) => { const n = parseInt(h.slice(1), 16); return ((n >> 16 & 255) * 0.299 + (n >> 8 & 255) * 0.587 + (n & 255) * 0.114) / 255; };
// Un mur : une vraie couleur, ni criarde ni passée, qui garde sa teinte le soir ; chaude pour une lampe (sous une lumière
// chaude, un mur bleu devient gris)
function mur(h, lampe) {
  let c = X.hexa(h);
  if (!c) return null;
  const n = parseInt(c.slice(1), 16), r = n >> 16 & 255, b = n & 255;
  if (satur(c) < 0.12 || (lampe && b > r + 18)) return null;       // (ni blanc, ni crème, ni gris : la couleur doit porter la page)
  for (let k = 0; k < 6 && clarte(c) > 0.80; k++) c = T.melange(c, '#8a5a3c', 0.10);
  for (let k = 0; k < 6 && clarte(c) < 0.34; k++) c = T.melange(c, '#ffffff', 0.12);
  return satur(c) >= 0.10 ? c.toLowerCase() : null;
}
const MURS_LAMPE = ['#dda283', '#a7b59b', '#e6be7c', '#c98b7d', '#c98792'], MURS = ['#e8b04a', '#d9785b', '#8fb0a0', '#7f9fc4', '#d9a0a8'];
// Les dimensions ne passent que si la fiche les écrit (en millimètres ou en centimètres), jamais celles du colis
function cotesSures(b, c) {
  const nombres = new Set();
  X.tableau((b.produit || {}).caracteristiques).filter((x) => x && !/colis|emballage|paquet/i.test(String(x.nom))).forEach((x) => (String(x.valeur).replace(/(\d)[ \u00a0\u202f](\d{3})\b/g, '$1$2').match(/\d+(?:[.,]\d+)?/g) || []).forEach((v) => nombres.add(Number(v.replace(',', '.')))));
  const sur = (v) => { const n = Number(v); return n > 0.5 && n < 400 && [n, n * 10, n / 100, n / 2.54].some((y) => Array.from(nombres).some((z) => Math.abs(z - y) < 0.011 * Math.max(1, y))) ? Math.round(n * 10) / 10 : null; };
  const o = X.obj(c), out = { hauteur_cm: sur(o.hauteur_cm), largeur_cm: sur(o.largeur_cm), profondeur_cm: sur(o.profondeur_cm) };
  return out.hauteur_cm || out.largeur_cm ? out : null;
}
// Ce que Claude a rendu, ramené à ce que l'usine sait faire
function planNet(s, b, photos, pris) {
  const lampe = !!s.lampe, vendues = new Map();
  require('../index').variantesVendues(b).forEach((o) => (o.valeurs || []).forEach((v) => vendues.set(String(v.nom).toLowerCase().trim(), v.nom)));
  const sources = [], vus = new Set();
  X.tableau(s.sources).forEach((x) => {
    x = X.obj(x);
    const n = Number(x.n), bt = boite(x.boite), pt = couple(x.point), valeur = sources.length ? vendues.get(String(x.valeur || '').toLowerCase().trim()) || null : vendues.get(String(x.valeur || '').toLowerCase().trim()) || null;
    if (!Number.isInteger(n) || !photos[n] || !bt || !pt || sources.length > VARIANTES_MAX || (sources.length && (!valeur || vus.has(valeur)))) return;
    if (valeur) vus.add(valeur);
    const plongee = x.angle === 'plongee';
    const tenus = [pt, lampe ? couple(x.allume) : null].concat(X.tableau(x.trous).map(couple), sources.length ? [] : X.tableau(s.points).map((p) => { const a = f01(X.obj(p).x), z = f01(X.obj(p).y); return a != null && z != null && Math.abs(a - (bt[0] + bt[2]) / 2) < 0.75 * (bt[2] - bt[0]) + 0.05 ? [a, z] : null; }));
    sources.push({ n: sources.length, photo: photos[n].sha, chemin: photos[n].chemin, valeur, boite: englober(bt, tenus), point: pt, angle: plongee ? 'plongee' : 'face', degres: plongee ? X.nombre(x.degres, 15, 60, 34) : null, epaisseur: plongee ? X.nombre(x.epaisseur, 0.05, 1, 0.22) : null,
      trous: X.tableau(x.trous).map(couple).filter(Boolean).slice(0, 6), retirer: X.tableau(x.retirer).map((r) => { const a = X.tableau(r).slice(0, 4).map(f01); return a.length === 4 && a.every((v) => v != null) && a[2] > a[0] && a[3] > a[1] ? a : null; }).filter(Boolean).slice(0, 5),
      allume: lampe ? couple(x.allume) : null, abat: lampe && !couple(x.allume) ? couple(x.abat) : null, jaune: X.nombre(x.dominante, 0, 0.4, 0) });
  });
  const base = lampe ? MURS_LAMPE : MURS, murs = X.tableau(s.murs).map((h) => mur(h, lampe)).filter(Boolean);
  // (pas le mur d'une autre pièce de la maison : la grille perd son rythme quand deux voisines ont la même couleur)
  const loin = (h) => (pris || []).every((p) => ecart(h, p) > 0.09);
  const choisis = murs.filter(loin).concat(base.filter(loin), murs, base).filter((h, k, a) => a.indexOf(h) === k).slice(0, 4);
  const S0 = sources[0] || {}, pose = s.pose === 'sol' ? 'sol' : 'table', permis = S0.angle === 'plongee' ? POUR.plongee : POUR[pose];
  const decors = X.tableau(s.decors).filter((d) => permis.indexOf(d) >= 0).concat(permis).filter((d, k, a) => a.indexOf(d) === k).slice(0, 2);
  const sol = X.hexa(s.sol), mot = court(X.propre(s.mot, 60).replace(/[^\p{L}\p{N} '’!?-]/gu, ''), 26);
  return { lampe, pose, sources, murs: choisis, sol: sol && clarte(sol) > 0.2 && clarte(sol) < 0.75 ? sol : '#9a6b45', decors, mot: mot.length >= 3 ? mot : null,
    points: X.tableau(s.points).map((p) => ({ x: f01(X.obj(p).x), y: f01(X.obj(p).y), titre: X.propre(X.obj(p).titre, 44), texte: X.propre(X.obj(p).texte, 130) })).filter((p) => p.x != null && p.y != null && p.titre).slice(0, 5),
    cotes: cotesSures(b, s.cotes), ambiances: X.tableau(s.ambiances).map((a) => ({ usage: X.choix(X.obj(a).usage, ['moment', 'large'], 'moment'), requete: String(X.obj(a).requete || '').replace(/[^a-zA-Z0-9 '-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80), legende: X.propre(X.obj(a).legende, 80) })).filter((a) => a.requete.length >= 4).slice(0, 6),
    photos: X.tableau(s.photos).map((p) => ({ sha: (photos[Number(X.obj(p).n)] || {}).sha, propre: X.obj(p).propre === true, note: X.entier(X.obj(p).note, 1, 5, 3), defaut: X.propre(X.obj(p).defaut, 120) })).filter((p) => p.sha), impossible: X.propre(s.impossible, 240) || null };
}
function ecart(a, b) { const p = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }, x = p(a), y = p(b); return Math.sqrt(x.reduce((s, v, k) => s + (v - y[k]) ** 2, 0)) / 441; }

async function planifier(db, c, b, u) {
  const photos = vraies(b).slice(0, 10);
  if (!photos.length) return { plan: null, cout: 0, raison: 'Aucune vraie photo du produit.' };
  const liens = await IM.liens(photos.map((i) => i.chemin), 3600), avant = X.obj(b.plateau);
  const pris = u.freres.map((x) => X.tableau(X.obj(x.plateau).murs)[0]).filter(Boolean);
  const K = require('../index'), vs = K.variantesVendues(b).filter((o) => (o.valeurs || []).length > 1);
  const system = `Tu es Iris, photographe de studio. À partir des VRAIES photos d'un produit (jointes, numérotées à partir de 0), tu prépares ses images de marque : le produit sera détouré sur sa photo, au pixel près, puis posé dans un décor de studio construit en 3D et éclairé pour de vrai. Tu n'inventes rien du produit : ce que tu décris est visible sur les photos ou écrit dans la fiche.
Les photos : dis pour chacune si elle est propre (une vraie photo seule ; tout texte, icône, flèche, cote, logo d'un vendeur, vignette incrustée ou montage la disqualifie) et note sa beauté.
Le produit à détourer : choisis la photo où il est ENTIER (rien de coupé par le bord ni caché), net, grand, vu à hauteur s'il tient debout, bien séparé du fond. Une photo d'ambiance convient très bien si le produit y est entier. Donne sa boîte avec précision, un point sur sa matière, les vides à ouvrir, ce qu'il faut effacer (un câble qui traîne s'efface toujours). Puis, si d'autres couleurs ou modèles VENDUS ont leur photo entière, ajoute-les avec la valeur exacte de la liste.
Une lampe : le même cadre sera rendu éteint de jour et allumé le soir. Donne le point qui éclaire, ou l'abat-jour s'il est opaque.
Les murs : des couleurs de peinture franches et désirables qui font ressortir le produit et parlent la langue de la marque (ni blanc, ni beige, ni gris, ni la couleur du produit lui-même) ; chaudes pour une lampe. ${pris.length ? 'Les autres pièces de la maison ont déjà ces murs, prends-en d\'autres : ' + pris.join(', ') + '.' : ''}
Les décors : ${Object.keys(DECORS).map((k) => k + ' (' + DECORS[k] + ')').join(' ; ')}. Choisis ceux qui racontent l'idée de la marque.
Les détails : des choses vraies et visibles (une matière, une pièce, un bouton), un titre de deux à cinq mots, une phrase courte qui dit à quoi elle sert, dans le ton de la marque et avec le vouvoiement de la page (jamais « tu »). Leurs points sont sur la photo principale.
Les ambiances : la vie de l'acheteur autour du produit, jamais le produit lui-même ni un concurrent, pas de visage en gros plan.`;
  const prompt = 'Produit : ' + X.produit(b) + '\nMarque : ' + X.marque(u.b) + '\nTextes de la page : ' + JSON.stringify({ titre: (b.contenu || {}).titre_produit, accroche: (b.contenu || {}).accroche, benefices: X.tableau(((b.contenu || {}).benefices || {}).items).map((x) => x && x.titre), details: X.tableau((b.contenu || {}).details).map((x) => x && x.titre) }) +
    '\nVariantes vendues : ' + (vs.length ? vs.map((o) => o.option + ' : ' + o.valeurs.map((v) => v.nom).join(' | ')).join('\n') : 'aucune') + '\n\n' + photos.map((i, k) => 'Photo ' + k + ' : ' + (i.largeur || '?') + ' x ' + (i.hauteur || '?') + (i.alt ? ', ' + court(i.alt, 90) : '') + (i.texte ? ' (texte repéré)' : '')).join('\n') +
    (avant.correction ? '\n\nPremier essai raté : ' + court(avant.correction, 500) + '\nLa source était : ' + JSON.stringify(X.tableau(X.obj(avant.plan).sources)[0] || {}).slice(0, 500) + '\nCorrige : une autre photo, ou une boîte, des vides et des zones à effacer plus justes.' : '');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_PLAN, images: photos.map((i) => liens[i.chemin]), imagesMax: 10, maxTokens: 3500 });
  return { plan: planNet(r.s, b, photos, pris), cout: r.cout };
}

/* ── 2. les vues, l'usine ── */
// Les vues à rendre, réparties en quatre parties rendues en même temps (la première détoure aussi)
function vuesDe(plan, principal) {
  const s0 = plan.sources[0], [m0, m1, m2, m3] = plan.murs.concat(plan.murs), objet = (m) => T.melange(m, '#3a2418', 0.12), vues = [];
  const ajouter = (id, place, source, decor, m, l, h, extra) => {
    const e = Object.assign({ source: source.n, decor, mur: m, objet: objet(m), sol: plan.sol, l, h }, extra || {}), soir = plan.lampe && (source.allume || source.abat);
    vues.push(Object.assign({ cle: id + '-jour', id, place, moment: 'jour', valeur: source.valeur || null, lumiere: PLEIN_JOUR.has(decor) ? 'soleil' : 'jour' }, soir ? { eteint: true } : {}, e));
    if (soir) vues.push(Object.assign({ cle: id + '-soir', id, place, moment: 'soir', valeur: source.valeur || null, lumiere: 'soir' }, e));
  };
  const mot = plan.mot ? { mot: plan.mot } : {};
  ajouter('large', 'large', s0, plan.decors[0], m0, 1760, 990, Object.assign({ cote: 1 }, plan.decors[0] === 'carton' ? mot : {}));
  ajouter('pose', 'pose', s0, plan.decors[1] || plan.decors[0], m0, 1080, 1350, (plan.decors[1] || plan.decors[0]) === 'carton' ? mot : {});
  ajouter('signature', 'signature', s0, plan.decors[0], m1, 1080, 1350, plan.decors[0] === 'carton' ? mot : {});
  plan.sources.slice(1).forEach((x, k) => ajouter('variante' + (k + 1), 'variante', x, x.angle === 'plongee' ? 'socle' : 'piece', [m2, m3, m1][k % 3], 1080, 1350));
  // (la pièce phare d'une maison : une seconde grande image pour son histoire, l'autre décor, plein cadre)
  if (principal && plan.decors[1]) ajouter('histoire', 'signature-large', s0, plan.decors[1], m1, 1760, 990, Object.assign({ cote: 1 }, plan.decors[1] === 'carton' ? mot : {}));
  return vues;
}
// (équilibrées au nombre de pixels ; la partie 1 porte aussi le détourage : elle reçoit un peu moins)
function repartir(vues) {
  const p = PARTIES.map((n) => ({ n, poids: n === 1 ? 0.5 : 0, cles: [] }));
  vues.slice().sort((a, z) => z.l * z.h - a.l * a.h).forEach((v) => { const x = p.slice().sort((a, z) => a.poids - z.poids)[0]; x.poids += v.l * v.h / 1.5e6; x.cles.push(v.cle); });
  return Object.fromEntries(p.map((x) => [x.n, x.cles]));
}
// Lancer (ou relancer) un plateau : le plan, puis l'usine
async function lancer(db, c, b, par) {
  if (!G.branche()) return { b: await changer(db, b.id, (p) => Object.assign(p, { etat: 'erreur', erreur: 'L\'usine n\'est pas branchée (jeton GitHub de la tour).', le: iso() })), cout: 0, note: 'Pas de plateau : l\'usine n\'est pas branchée.' };
  const u = await univers(db, b), essais = (Number(X.obj(b.plateau).essais) || 0) + 1;
  const r = await planifier(db, c, b, u);
  if (!r.plan || !r.plan.sources.length) {
    const raison = (r.plan && r.plan.impossible) || r.raison || 'Aucune photo ne montre le produit entier et net.';
    b = await noterPhotos(db, b, r.plan);
    b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'impossible', raison: court(raison, 240), plan: r.plan, essais, v: VERSION, ambiances: (r.plan || {}).ambiances || [], le: iso() }));
    return { b, cout: r.cout, note: 'Pas de plateau : ' + court(raison, 200) };
  }
  // la pièce phare d'une maison porte sa grande image d'histoire
  const phare = !!u.m && u.freres.every((x) => (Number(b.rang) || 99) <= (Number(x.rang) || 99) || x.statut === 'archivee' || X.obj(x.plateau).etat === 'impossible');
  const vues = vuesDe(r.plan, phare), jeton = crypto.randomBytes(12).toString('hex');
  b = await noterPhotos(db, b, r.plan);
  b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'usine', v: VERSION, plan: r.plan, vues, essais, par: par || p.par || 'tour', erreur: null, raison: null, usine: { jeton, parts: repartir(vues), parties: {}, fichiers: {}, demande_le: iso() }, le: iso() }));
  try { await G.lancerPlateau(b.id); }
  catch (e) { b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'erreur', erreur: 'L\'usine n\'a pas démarré : ' + court(e.message, 160), le: iso() })); return { b, cout: r.cout, note: 'Plateau : l\'usine n\'a pas démarré.' }; }
  return { b, cout: r.cout, enCours: true, note: vues.length + ' vues du vrai produit en préparation (5 à 15 minutes).' };
}
// Ce qu'Iris a vu des photos du fournisseur : une image couverte de texte ou montée ne sort plus sur la boutique
async function noterPhotos(db, b, plan) {
  const par = new Map(X.tableau(plan && plan.photos).map((p) => [p.sha, p]));
  if (!par.size) return b;
  const images = X.tableau(b.images).map((i) => { const p = i && par.get(i.sha); return !p || i.depot ? i : Object.assign({}, i, { vu: true, montage: !p.propre, qualite: i.qualite != null ? Math.min(Number(i.qualite), p.propre ? 5 : 2) : p.note }, p.propre ? {} : { defaut: p.defaut || 'image montée' }); });
  const rows = await db.update('hq_boutiques', { images, updated_at: iso() }, { eq: { id: b.id } });
  return (rows && rows[0]) || Object.assign({}, b, { images });
}

async function commande(db, id, partie) {
  const b = await db.one('hq_boutiques', { eq: { id } }), p = X.obj(b && b.plateau);
  if (!b || p.etat !== 'usine' || PARTIES.indexOf(partie) < 0) return null;
  const cles = X.tableau(X.obj(X.obj(p.usine).parts)[partie]), vues = X.tableau(p.vues).filter((v) => cles.indexOf(v.cle) >= 0);
  const utiles = X.tableau(p.plan.sources).filter((s) => partie === 1 || vues.some((v) => v.source === s.n));
  const liens = await IM.liens(utiles.map((s) => s.chemin), 7200);
  const pour = (s) => ({ n: s.n, url: liens[s.chemin], angle: s.angle, taille: p.plan.pose, boite: s.boite, point: s.point, trous: s.trous, retirer: s.retirer, allume: s.allume, abat: s.abat, jaune: s.jaune, degres: s.degres, epaisseur: s.epaisseur });
  const net = (v) => { const o = Object.assign({}, v); ['id', 'place', 'moment', 'valeur'].forEach((k) => delete o[k]); return o; };
  return { jeton: p.usine.jeton, partie, modele: (Number(p.essais) || 1) > 1 ? 'birefnet' : 'isnet', sources: utiles.map(pour).filter((s) => s.url), vues: vues.map(net) };
}
function nomAttendu(p, partie, nom) {
  const m = /^([a-z0-9-]{1,40})\.jpg$/.exec(nom);
  if (m) return X.tableau(X.obj(X.obj(p.usine).parts)[partie]).indexOf(m[1]) >= 0;
  const d = /^detoure-(\d)\.webp$/.exec(nom);
  return !!d && partie === 1 && X.tableau(p.plan.sources).some((s) => s.n === Number(d[1]));
}
async function liensEnvoi(db, id, jeton, partie, fichiers) {
  const b = await db.one('hq_boutiques', { eq: { id } }), p = X.obj(b && b.plateau), n = Number(partie);
  if (!b || p.etat !== 'usine' || X.obj(p.usine).jeton !== jeton || PARTIES.indexOf(n) < 0) return { code: 409, erreur: 'demande périmée' };
  const chemins = {}, liens = {};
  for (const f of X.tableau(fichiers).slice(0, 30)) {
    const nom = String((f && f.nom) || '');
    if (!nomAttendu(p, n, nom)) return { code: 400, erreur: 'fichier inattendu : ' + court(nom, 40) };
    if (!(Number(f.taille) > 0) || Number(f.taille) > MAX_OCTETS) return { code: 400, erreur: nom + ' : taille refusée' };
    chemins[nom] = 'b/' + id + '/plateau/' + jeton.slice(0, 8) + '-' + n + '-' + nom;
    liens[nom] = await IM.lienEnvoi(chemins[nom]);
  }
  if (Object.keys(chemins).length) await changer(db, id, (x) => (X.obj(x.usine).jeton === jeton ? Object.assign(x, { usine: Object.assign(x.usine, { emis: Array.from(new Set(X.tableau(x.usine.emis).concat(Object.values(chemins)))).slice(-60) }) }) : null));
  return { code: 200, chemins, liens, types: TYPES };
}
async function partie(db, id, jeton, compte) {
  const n = Number(compte.partie);
  if (PARTIES.indexOf(n) < 0) return { code: 400, erreur: 'partie inconnue' };
  const debut = 'b/' + id + '/plateau/' + String(jeton).slice(0, 8) + '-' + n + '-';
  let code = 200;
  const b = await changer(db, id, (p) => {
    if (p.etat !== 'usine' || X.obj(p.usine).jeton !== jeton) { code = 409; return null; }
    const u = p.usine, ch = X.obj(compte.chemins);
    Object.keys(ch).forEach((nom) => { if (nomAttendu(p, n, nom) && ch[nom] === debut + nom) u.fichiers[nom] = ch[nom]; });
    if (n === 1) u.detoures = X.tableau(compte.detoures).map((d) => ({ n: Number(X.obj(d).n), l: X.entier(d.l, 1, 9000, 0), h: X.entier(d.h, 1, 9000, 0), boite: X.tableau(d.boite).slice(0, 4).map(f01), bord: X.tableau(d.bord).map(String).slice(0, 4) })).filter((d) => p.plan.sources.some((s) => s.n === d.n) && d.boite.length === 4);
    u.parties[n] = compte.ok ? 'ok' : 'echec';
    u.erreurs = X.tableau(u.erreurs).concat(X.tableau(compte.erreurs).map((e) => court(e, 160)), compte.erreur ? [court(compte.erreur, 200)] : []).slice(0, 12);
    u.secondes = Object.assign({}, u.secondes, { [n]: X.entier(compte.secondes, 0, 9999, 0) });
    if (PARTIES.every((k) => u.parties[k] || !X.tableau(u.parts[k]).length)) { p.etat = 'verifier'; u.fini_le = iso(); }
    p.le = iso();
    return p;
  });
  return code === 200 ? { code: 200, ok: true, etat: X.obj(b && b.plateau).etat } : { code, erreur: 'demande périmée' };
}

/* ── 3. le contrôle ── */
async function verifier(db, c, b) {
  const p = b.plateau, u = p.usine, vues = p.vues.filter((v) => u.fichiers[v.cle + '.jpg']), sources = p.plan.sources;
  const detoure = (n) => u.fichiers['detoure-' + n + '.webp'];
  // (l'usine entière en panne, aucun fichier : ce n'est pas la faute du produit, on réessaie dans six heures, sans rien
  // dire de travers à Louis ; un produit introuvable sur sa photo, lui, compte comme un essai)
  if (!Object.keys(X.obj(u.fichiers)).length && Object.values(X.obj(u.parties)).every((e) => e === 'echec')) {
    const quoi = court(X.tableau(u.erreurs)[0] || 'raison inconnue', 200);
    b = await changer(db, b.id, (x) => Object.assign(x, { etat: 'erreur', erreur: 'L\'usine est tombée : ' + quoi, le: iso() }));
    return { b, cout: 0, note: 'Plateau remis à plus tard, l\'usine est tombée (' + quoi + ').' };
  }
  if (!vues.length || !detoure(0)) return refaire(db, b, 'L\'usine n\'a rien rendu : ' + (X.tableau(u.erreurs)[0] || 'raison inconnue'));
  // une image par produit et par décor (de jour), et le soir du premier : assez pour voir un détourage raté
  const aVoir = [], deja = new Set();
  vues.forEach((v) => { if ((v.moment === 'jour' || v.id === 'pose' || v.id === 'large') && aVoir.length < 9) { aVoir.push(v); deja.add(v.id); } });
  const refs = sources.map((s) => s.chemin), liens = await IM.liens(refs.concat(aVoir.map((v) => u.fichiers[v.cle + '.jpg'])), 3600);
  const system = `Tu es Salomé, directrice artistique. Des images de studio ont été faites avec de VRAIES photos d'un produit : il a été détouré, puis posé dans un décor construit en 3D. Les ${refs.length} premières images (R1${refs.length > 1 ? ' à R' + refs.length : ''}) sont les photos d'origine ; les suivantes, numérotées à partir de 1, sont à juger une par une.
Regarde le produit de près, partie par partie : rien ne manque (un pied, une anse, une pièce fine), rien n'est troué ni mangé au bord, aucun reste du fond d'origine ne le suit (un halo, un bout de table, un câble coupé net, un autre objet), les vides laissent voir le décor. Il est posé droit sur sa surface, à une échelle plausible, avec une ombre à ses pieds. Le soir, la lampe éclaire.
Sois juste : le décor est volontairement simple et coloré, ce n'est pas un défaut. Un défaut qu'un client verrait sur son téléphone en est un.`;
  const prompt = 'Produit : ' + X.produit(b) + '\n\n' + aVoir.map((v, k) => 'Image ' + (k + 1) + ' : ' + (v.moment === 'soir' ? 'le soir, lampe allumée' : 'de jour') + ', décor « ' + v.decor + ' », produit de R' + (v.source + 1) + (v.valeur ? ' (' + v.valeur + ')' : '')).join('\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_CONTROLE, images: refs.map((x) => liens[x]).concat(aVoir.map((v) => liens[u.fichiers[v.cle + '.jpg']])).filter(Boolean), imagesMax: 12, maxTokens: 2200 });
  const verdicts = {};
  X.tableau(r.s.vues).forEach((x) => { const v = aVoir[Number(X.obj(x).numero) - 1]; if (v && !verdicts[v.cle]) verdicts[v.cle] = { ok: x.entier === true && x.propre === true && x.credible === true && Number(x.note) >= 6, detourage: x.entier === true && x.propre === true, note: X.entier(x.note, 1, 10, 5), defaut: X.propre(x.defaut, 200) || null }; });
  // un produit mal détouré l'est sur toutes ses vues ; une vue seulement ratée (posée de travers, trop sombre) tombe seule
  const bonnes = new Set(sources.map((s) => s.n).filter((n) => { const vs = aVoir.filter((v) => v.source === n && verdicts[v.cle]); return vs.length && vs.filter((v) => verdicts[v.cle].detourage).length * 2 > vs.length; }));
  if (!bonnes.has(0)) return Object.assign(await refaire(db, b, X.propre(r.s.correction, 400) || (Object.values(verdicts).find((v) => v.defaut) || {}).defaut || 'produit mal détouré'), { cout: r.cout });
  const gardees = vues.filter((v) => bonnes.has(v.source) && (!verdicts[v.cle] || verdicts[v.cle].ok)).filter((v, k, a) => v.moment === 'jour' || a.some((y) => y.id === v.id && y.moment === 'jour'));
  if (!gardees.some((v) => v.id === 'pose' || v.id === 'large')) return Object.assign(await refaire(db, b, (Object.values(verdicts).find((v) => v.defaut) || {}).defaut || 'aucune vue réussie'), { cout: r.cout });
  b = await poser(db, b, gardees, bonnes, verdicts);
  return { b, cout: r.cout, pose: true, note: gardees.length + ' vues du vrai produit posées sur la boutique' + (vues.length > gardees.length ? ' (' + (vues.length - gardees.length) + ' écartée(s) au contrôle)' : '') + '.' };
}
// Un essai raté : un second, avec la correction et l'autre modèle de détourage ; puis la boutique garde ses vraies photos
async function refaire(db, b, correction) {
  const essais = Number(b.plateau.essais) || 1;
  await IM.supprimer(X.tableau(X.obj(b.plateau.usine).emis)).catch(() => null);
  if (essais < ESSAIS_MAX) { b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'plan', correction: court(correction, 500), le: iso() })); return { b, cout: 0, enCours: true, note: 'Plateau à refaire : ' + court(correction, 180) }; }
  b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'impossible', raison: court(correction, 240), le: iso() }));
  return { b, cout: 0, note: 'Pas de plateau pour ce produit (' + court(correction, 160) + ') : la boutique garde ses vraies photos.' };
}

/* ── 4. la pose ── */
async function poser(db, b, gardees, bonnes, verdicts) {
  const p = b.plateau, u = p.usine, nom = court(String((b.contenu || {}).titre_produit || (b.produit || {}).nom_generique || b.nom || 'Le produit'), 90), nouvelles = [], detoures = [];
  const ORDRE = { pose: 0, signature: 1, variante: 2, large: 4, 'signature-large': 5 };
  for (const v of gardees) {
    const buf = await IM.lire(u.fichiers[v.cle + '.jpg']).catch(() => null);
    if (!buf) continue;
    const img = await IM.ranger(b.id, buf, 'plateau');
    // (la grande image d'histoire est une signature en largeur : la vitrine la distingue par sa forme)
    nouvelles.push(Object.assign(img, { role: 'produit', garde: true, vu: true, qualite: 5, ordre: -200 + ORDRE[v.place] * 10 + (v.id.match(/\d/) ? Number(v.id.match(/\d/)[0]) : 0) + (v.moment === 'soir' ? 0.5 : 0),
      alt: nom + (v.valeur ? ', ' + v.valeur : '') + (v.moment === 'soir' ? ', allumée le soir' : ''), plateau: { id: v.id, place: v.place === 'signature-large' ? 'histoire' : v.place, moment: v.moment, mur: v.mur, decor: v.decor, valeur: v.valeur || null } }));
  }
  const d0 = X.tableau(u.detoures).find((d) => d.n === 0);
  for (const s of p.plan.sources) {
    if (!bonnes.has(s.n) || !u.fichiers['detoure-' + s.n + '.webp']) continue;
    const buf = await IM.lire(u.fichiers['detoure-' + s.n + '.webp']).catch(() => null);
    if (!buf) continue;
    const img = await IM.ranger(b.id, buf, 'plateau');
    detoures.push({ sha: img.sha, chemin: img.chemin, taille: img.taille, largeur: img.largeur, hauteur: img.hauteur, valeur: s.valeur || null, principal: s.n === 0, alt: nom });
  }
  // (les détails montrés du doigt : de la photo entière au produit détouré)
  const bx = d0 && d0.boite, points = bx ? p.plan.points.map((q) => ({ x: Math.round((q.x - bx[0]) / Math.max(0.01, bx[2] - bx[0]) * 1000) / 1000, y: Math.round((q.y - bx[1]) / Math.max(0.01, bx[3] - bx[1]) * 1000) / 1000, titre: q.titre, texte: q.texte })).filter((q) => q.x >= 0.01 && q.x <= 0.99 && q.y >= 0.01 && q.y <= 0.99) : [];
  const frais = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b, avant = X.tableau(frais.images);
  const images = nouvelles.concat(avant.filter((i) => i && !i.plateau)), vieux = avant.filter((i) => i && i.plateau).map((i) => i.chemin).concat(X.tableau(X.obj(frais.plateau).detoures).map((d) => d.chemin));
  const enService = new Set(images.map((i) => i.chemin).concat(detoures.map((d) => d.chemin)));
  await db.update('hq_boutiques', { images, updated_at: iso() }, { eq: { id: b.id } });
  b = await changer(db, b.id, (x) => ({ etat: 'pret', v: VERSION, detoures, points, cotes: x.plan.cotes || null, angle: x.plan.sources[0].angle, lampe: x.plan.lampe, murs: x.plan.murs, ambiances: x.plan.ambiances, plan: x.plan, essais: x.essais, par: x.par, verdicts, secondes: X.obj(x.usine).secondes || null, erreurs: X.tableau(X.obj(x.usine).erreurs), le: iso() }));
  await IM.supprimer(X.tableau(u.emis).concat(vieux.filter((ch) => ch && !enService.has(ch)))).catch(() => null);
  return b;
}

/* ── le passage : la chaîne (mission « photos ») ou le passage régulier font avancer ── */
async function avancer(db, c, b) {
  const p = X.obj(b.plateau);
  if (!p.etat || p.etat === 'plan' || p.etat === 'demande') return lancer(db, c, b, p.par);
  if (p.etat === 'usine') {
    const age = (Date.now() - Date.parse(X.obj(p.usine).demande_le || p.le || 0)) / 60000;
    if (age < USINE_MAX_MIN) return { b, cout: 0, enCours: true, note: 'L\'usine rend les vues (' + Object.keys(X.obj(p.usine.parties)).length + ' partie(s) sur ' + PARTIES.length + ').' };
    // l'usine n'a pas tout rendu : ce qui est arrivé passe au contrôle, sinon on recommence une fois
    if (Object.keys(X.obj(p.usine.fichiers)).length) return verifier(db, c, await changer(db, b.id, (x) => Object.assign(x, { etat: 'verifier' })));
    return refaire(db, b, 'L\'usine n\'a rien rendu en ' + USINE_MAX_MIN + ' minutes.');
  }
  if (p.etat === 'verifier') return verifier(db, c, b);
  return { b, cout: 0, note: '' };
}
const TRANSITOIRES = ['surcharge', 'temps', 'budget', 'credit', 'cle_absente', 'cle_illisible', 'cle_refusee', 'cle_espace'];
// Les boutiques à servir : celles qu'une image attend (jamais passées au plateau, ou en route), jamais une maison
// (ses pièces portent ses images), ni un produit sans photo
const aFaire = (x) => { const p = X.obj(x.plateau); return ACTIFS.concat(['demande']).indexOf(p.etat) >= 0 || (!p.etat && x.statut === 'en_ligne') || (p.etat === 'erreur' && Date.now() - Date.parse(p.le || 0) > 6 * 3600000 && (Number(p.essais) || 0) < ESSAIS_MAX + 1); };
async function tick(db, fin) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'pause', 'fabrication'] }, select: 'id,createur_id,genre,rang,plateau,statut', limit: 200 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  // (celles en route d'abord ; une seule nouvelle à la fois : les murs d'une maison se choisissent l'un après l'autre)
  const file = bs.filter((x) => x.genre !== 'maison' && aFaire(x)).sort((a, z) => (ACTIFS.indexOf(X.obj(z.plateau).etat) >= 0 ? 1 : 0) - (ACTIFS.indexOf(X.obj(a.plateau).etat) >= 0 ? 1 : 0) || (Number(a.rang) || 99) - (Number(z.rang) || 99) || a.id - z.id);
  let nouvelles = 0;
  for (const x of file) {
    if (Date.now() > fin - 100000) break;
    const etat = X.obj(x.plateau).etat;
    if (ACTIFS.indexOf(etat) < 0 && nouvelles >= 1) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    if (ACTIFS.indexOf(etat) < 0) nouvelles++;
    const r = await horsChaine(db, c, await db.one('hq_boutiques', { eq: { id: x.id } })).catch((e) => { console.warn('[plateaux]', x.id, e.message); return null; });
    if (r && r.avance) n++;
  }
  return n;
}
async function horsChaine(db, c, b) {
  // (une boutique dont la chaîne est aux photos : c'est la chaîne qui la fait avancer)
  if (!b || !aFaire(b) || require('../index').prochaine(b) === 'photos') return { b, avance: false };
  const R = require('../../runtime'), jeton = crypto.randomBytes(6).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return { b, avance: false };
  try {
    b = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
    if (!aFaire(b)) return { b, avance: false };
    const avant = X.obj(b.plateau).etat;
    let r;
    try { r = await CL.avecDepense({ total: 0 }, () => avancer(db, c, b)); }
    catch (e) {
      if (e && TRANSITOIRES.indexOf(e.code) >= 0) return { b, avance: false, note: e.message };
      b = await changer(db, b.id, (p) => Object.assign(p, { etat: 'erreur', erreur: court(e.message || String(e), 300), le: iso() }));
      return { b, avance: true, note: 'Plateau arrêté : ' + court(e.message || String(e), 200) };
    }
    b = r.b || b;
    // les ambiances viennent avec : de vraies photos d'une banque, choisies pour cette marque
    if (r.pose || X.obj(b.plateau).etat === 'impossible') b = await require('../ambiance').completer(db, c, b).then((y) => y.b).catch(() => b);
    if ((r.pose || X.obj(b.plateau).etat === 'impossible') && b.publie_le && ['en_ligne', 'pause'].indexOf(b.statut) >= 0) {
      await db.update('hq_boutiques', { version: (Number(b.version) || 1) + 1, modifie_le: iso() }, { eq: { id: b.id } });
      await require('../publication').demander(db, 'plateaux ' + b.slug).catch(() => null);
    }
    return { b, avance: X.obj(b.plateau).etat !== avant, note: r.note };
  } finally { await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton); }
}
// Refaire les images d'une boutique, à la demande : la suivante au passage régulier ; l'ancienne série reste en ligne
// jusqu'à ce que la nouvelle soit prête
async function demander(db, b, par) {
  if (require('../index').estMaison(b)) throw new Error('Une maison prend les images de ses pièces : lance le plateau d\'une pièce.');
  if (ACTIFS.indexOf(X.obj(b.plateau).etat) >= 0) throw new Error('Iris travaille déjà sur ces images.');
  if (!vraies(b).length) throw new Error('Il faut au moins une vraie photo du produit.');
  return changer(db, b.id, (p) => Object.assign(p, { etat: 'demande', essais: 0, correction: null, par: par || 'louis', le: iso() }));
}
/* ── pour la page du Comptoir ── */
function publique(b) {
  const p = X.obj(b && b.plateau);
  if (!p.etat) return null;
  return { etat: p.etat, raison: p.raison || null, erreur: p.erreur || null, vues: X.tableau(b.images).filter((i) => i && i.plateau).length, prevues: ACTIFS.indexOf(p.etat) >= 0 ? X.tableau(p.vues).length : null, parties: Object.keys(X.obj(X.obj(p.usine).parties)).length, points: X.tableau(p.points).length, lampe: !!p.lampe, essais: p.essais || 0, le: p.le || null };
}
function chemins(b) { const p = X.obj(b && b.plateau); return X.tableau(p.detoures).map((d) => d.chemin).concat(X.tableau(X.obj(p.usine).emis)).filter(Boolean); }

module.exports = { VERSION, PARTIES, ACTIFS, FINIS, DECORS, OUTIL_PLAN, OUTIL_CONTROLE, planNet, vuesDe, repartir, cotesSures, mur, vraies, planifier, lancer, commande, liensEnvoi, partie, verifier, avancer, tick, horsChaine, demander, changer, publique, chemins, aFaire };
