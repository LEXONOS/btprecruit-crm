// La maison, rendue comme le site d'un studio : une boutique de secteur (quinze à vingt pièces de mobilier et de
// luminaires, par exemple) et toutes ses pages. L'accueil ouvre sur la plus belle scène de ses pièces (le film en
// contexte par-dessus quand il existe), puis les collections, toutes les pièces dans une grille de magazine, les
// compositions (ces pièces-là vont ensemble), l'atelier, le journal et les questions. Chaque collection a sa page,
// l'index range toutes les pièces comme le tableau d'un plan d'architecte (référence, pièce, collection, matière,
// dimensions, prix), l'atelier dit comment la maison choisit, le journal porte les articles de Jeanne.
// Les faits (prix, matières, dimensions, délais, retours) viennent des pièces et du code, jamais d'un texte écrit.
// La mise en page est la même pour toutes les maisons ; la direction artistique (directions.js) fait son visage, et la
// direction « architecture » y ajoute ses filets, ses légendes et ses très grands titres (css.js).
'use strict';
const K = require('../index');
const DA = require('../directions');
const S = require('./scene');

let _v = null, _f = null;
const V = () => _v || (_v = require('./index')._interne);
const FI = () => _f || (_f = require('./fiche'));
const deux = (n) => String(n).padStart(2, '0');
const tableau = (x) => (Array.isArray(x) ? x : []);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

// Les pages propres à une maison (en plus de l'accueil et des pages communes)
const PAGES_MAISON = ['pieces', 'atelier', 'journal'];
const pageMaison = (page) => PAGES_MAISON.indexOf(page) >= 0 || /^collections\/[a-z0-9-]{1,40}$/.test(page) || /^journal\/[a-z0-9-]{2,80}$/.test(page);

/* ── les données ── */
// Les pièces de la maison, dans l'ordre de leur rang (celui de Nils, par potentiel), avec leur référence
function pieces(ctx) {
  return (ctx.produits || []).filter((p) => p && p.slug)
    .slice().sort((a, b) => (Number(a.rang) || 999) - (Number(b.rang) || 999) || Number(a.id) - Number(b.id))
    .map((p, k) => Object.assign({}, p, { _ref: deux(k + 1) }));
}
// Le nom d'une pièce dans les listes de la maison, sans la marque devant : « Allumo, la lampe de table en bois » se lisait
// à chaque ligne de l'index ; il devient « Lampe de table en bois » (la fiche de la pièce garde son titre entier)
const nomDe = (p) => {
  const n = V().nomDuProduit(p), m = String(((p && p.marque) || {}).nom || '').trim();
  if (m.length < 2) return n;
  const sans = n.replace(new RegExp('^' + m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,:–—-]\\s*', 'i'), '').replace(/^(le|la|les)\s+|^l['’]\s*/i, '').trim();
  return sans !== n && sans.length >= 3 ? sans.charAt(0).toUpperCase() + sans.slice(1) : n;
};
// Un prix rond s'écrit sans centimes (690 €), comme dans un catalogue de mobilier ; sinon avec (69,90 €)
const prixTexte = (x) => { const n = Math.round(Number(x || 0) * 100) / 100; return Number.isInteger(n) ? V().eur(n).replace(',00', '') : V().eur(n); };
// La fourchette de prix d'une liste de pièces : « , de 69 € à 120 € », ou « , 100 € chacune » quand elles ont toutes le
// même prix (Allumo, 22 déc. : « 2 pièces, de 100 € à 100 € »)
function fourchette(prixs) {
  if (!prixs.length) return '';
  const a = Math.min(...prixs), z = Math.max(...prixs);
  return a === z ? ', ' + prixTexte(a) + (prixs.length > 1 ? ' chacune' : '') : ', de ' + prixTexte(a) + ' à ' + prixTexte(z);
}
const prixDe = (p) => (Number((p.offre || {}).prix) > 0 ? K.lots(p.offre)[0].total : null);
const collectionDe = (p) => ((p.source || {}).maison || {}).collection || null;
// L'adresse d'une collection : celle que Sofia a tirée de son mot-clé (lampes-a-poser), gardée par la maison une fois
// choisie ; sa clé de travail sinon. Une clé comme « sansfil » ne finit plus dans l'adresse publique d'une collection
// de lampes qui se branchent (Allumo, 22 déc.) ; l'ancienne adresse renvoie vers la nouvelle.
const ADRESSE = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
const adresseDe = (x) => { const s = obj(x).slug; return typeof s === 'string' && s.length >= 3 && s.length <= 40 && ADRESSE.test(s) ? s : obj(x).cle; };
// (celle que la maison a gardée passe avant celle de la dernière stratégie de Sofia)
function slugsDe(m) {
  const d = obj(m.dossier), a = tableau(obj(d.assortiment).collections), seo = tableau(obj(d.mots_cles).collections);
  const out = new Map();
  seo.concat(a).forEach((x) => { const y = obj(x); if (y.cle && adresseDe(y) !== y.cle) out.set(y.cle, y.slug); });
  return out;
}
const adresseCollection = (m, cle) => adresseDe({ cle, slug: slugsDe(m).get(cle) || null });
// La matière et les dimensions, lues dans la fiche du produit (les faits que Nils a gardés de la page du fournisseur)
const MATIERE = /mati[eè]re|mat[ée]riau|composition|rev[eê]tement|finition|tissu|plateau|abat-jour|structure/i;
const DIMENSIONS = /dimension|taille|format|hauteur|diam[eè]tre|longueur|largeur|encombrement/i;
function specsDe(p) {
  // (jamais les mesures du colis : « 500 × 200 × 200 mm » n'est pas la taille d'une lampe)
  const cs = tableau((p.produit || {}).caracteristiques).filter((x) => x && x.nom && x.valeur && !/colis|emballage|paquet/i.test(x.nom));
  const pr = (re) => { const x = cs.find((y) => re.test(y.nom)); return x ? V().court(V().nettoie(x.valeur), 60) : ''; };
  return { matiere: pr(MATIERE), dimensions: pr(DIMENSIONS) };
}
// Les collections qui ont des pièces en ligne (l'ordre de Basile, celui de Nils sinon)
function collections(m, ps) {
  const c = m.contenu || {}, a = obj(obj(m.dossier).assortiment);
  const noms = new Map(tableau(a.collections).map((x) => [x.cle, x])), slugs = slugsDe(m);
  const liste = tableau(c.collections).length ? c.collections : tableau(a.collections);
  return liste.filter((x) => x && x.cle).map((x) => ({ cle: x.cle, slug: slugs.get(x.cle) || null, nom: x.nom || (noms.get(x.cle) || {}).nom || x.cle, texte: x.texte || (noms.get(x.cle) || {}).texte || '', ps: ps.filter((p) => collectionDe(p) === x.cle) }))
    .filter((x) => x.ps.length);
}
// Les compositions de Nils (ces pièces vont ensemble), avec les mots de Basile ; il en faut au moins deux pièces en ligne
function compositions(m, ps) {
  const a = obj(obj(m.dossier).assortiment), textes = tableau((m.contenu || {}).compositions);
  const parPid = new Map(ps.map((p) => [String(((p.source || {}).cj || {}).pid || ''), p]));
  return tableau(a.ensembles).map((e) => {
    const x = textes.find((y) => y && y.cle === e.cle) || {};
    // (une phrase qui contredit la livraison ou les retours réels tombe, comme partout ailleurs)
    return { cle: e.cle, nom: x.nom || e.nom, texte: V().fiable(x.texte || e.idee || '', V().faits(m)), ps: tableau(e.pids).map((pid) => parPid.get(String(pid))).filter(Boolean) };
  }).filter((x) => x.nom && x.ps.length >= 2);
}
// L'adresse d'une pièce (en ligne : son dossier, ou sa page sur le domaine de la maison) ; dans l'aperçu, rien
function adresse(ctx, p) { return ctx.mode === 'live' ? (ctx.adresseDe ? ctx.adresseDe(p) : '/b/' + p.slug + '/') : '#'; }
// Une page de la maison : depuis la maison elle-même, ou depuis une de ses pièces
function lienM(ctx, page, ancre) {
  const X = V(), base = ctx.maison ? ctx.maison.base : ctx.base;
  // (sur l'accueil même, une ancre de l'accueil fait défiler la page)
  if (!page && ancre && !ctx.maison && (ctx.page === 'accueil' || !ctx.page)) return 'href="#' + X.esc(ancre) + '"';
  if (ctx.mode !== 'live') {
    if (ctx.maison) return 'href="#"';
    return 'href="#" data-page="' + X.esc(page || 'accueil') + '"' + (ancre ? ' data-ancre="' + X.esc(ancre) + '"' : '');
  }
  return 'href="' + X.esc(base + (page ? page + '/' : '') + (ancre ? '#' + ancre : '')) + '"';
}
const urlM = (ctx, page) => ctx.origine + (ctx.maison ? ctx.maison.base : ctx.base) + (page ? page + '/' : '');
// Les images d'une pièce, choisies pour une forme de vignette : en largeur, une scène ; en hauteur, la pièce posée ;
// sinon sa vraie photo. La seconde (au survol) est l'autre.
// Une image assez grande pour la pleine largeur : une scène du studio, ou une vraie photo d'au moins 1 600 pixels ; une
// photo de fournisseur plus petite, étirée sur tout l'écran, devenait floue (Allumo, 22 déc.)
const LARGE = 1600;
function assezGrande(img) { return !!img && (!!img.studio || Number(img.largeur) >= LARGE); }
// Une vraie photo ne remplit un cadre large que si elle est en paysage (1,3 fois plus large que haute au moins) : une
// photo carrée du fournisseur, même grande, y perdait la tête du lampadaire, coupée en haut (Allumo, 22 déc.)
const paysage = (img) => !!img && Number(img.largeur) >= 1.3 * (Number(img.hauteur) || Infinity);
const pleineLargeur = (img) => !!img && (!!img.studio || (assezGrande(img) && paysage(img)));
function imagesCarte(p, forme) {
  const X = V();
  const vraie = X.reellesDe(p, X.galerie(p))[0] || null;
  const scene = X.studio(p, 'large')[0] || X.studio(p, 'ouverture')[0] || X.studio(p, 'moment')[0] || null;
  const pose = X.studio(p, 'pose')[0] || X.studio(p, 'ouverture')[0] || null;
  const premiere = forme === 'l' || forme === 'plein' || forme === 'centre' ? (scene || pose || vraie) : (pose || vraie || scene);
  const seconde = premiere === vraie ? (scene || pose) : vraie;
  return { premiere, seconde: seconde && premiere && seconde.sha !== premiere.sha ? seconde : null };
}
function ctxDe(ctx, p) {
  return Object.assign({}, ctx, { urlImage: (img, w) => (ctx.urlImageDe ? ctx.urlImageDe(p, img, w) : ''), urlVideo: (v) => (ctx.urlVideoDe ? ctx.urlVideoDe(p, v) : '') });
}

// Un texte coupé à la phrase (jamais au milieu d'un mot, ni sur trois points)
function phrases(x, max) {
  const ps = String(x || '').split(/(?<=[.!?])\s+(?=\S)/); let s = ps[0] || '';
  for (const p of ps.slice(1)) { if ((s + ' ' + p).length > max) break; s += ' ' + p; }
  return s;
}

/* ── les cartes et la grille ── */
// Une carte : le produit sur son mur de couleur (la vue du plateau, et sa version du soir quand la nuit tombe), son nom,
// son prix, une phrase, ses couleurs, et l'achat direct quand il n'y a rien à choisir
const TAILLES = { g: '(max-width: 920px) 100vw, 58vw', m: '(max-width: 920px) 50vw, 42vw', d: '(max-width: 920px) 50vw, 50vw', q: '(max-width: 920px) 50vw, 25vw', t: '(max-width: 920px) 50vw, 33vw', seule: '100vw' };
function vueDe(p, large) {
  const x = S.paire(p, large ? ['pose', 'signature', 'large'] : ['pose', 'signature', 'large']);
  return x || null;
}
// La phrase d'une carte : l'accroche écrite pour ce produit, sans promesse que les faits contredisent
const phraseDe = (p) => { const X = V(); return X.court(X.fiable((p.contenu || {}).accroche || '', X.faits(p)), 110); };
function pastillesDe(p) {
  const os = K.variantesVendues(p).filter((o) => (o.valeurs || []).filter((v) => DA.hex(v.couleur)).length >= 2);
  if (!os.length) return '';
  const cs = Array.from(new Set(os[0].valeurs.map((v) => DA.hex(v.couleur)).filter(Boolean))).slice(0, 6);
  return cs.length >= 2 ? '<span class="s-pastilles" aria-label="' + cs.length + ' couleurs">' + cs.map((c) => '<i style="background:' + c + '"></i>').join('') + '</span>' : '';
}
// L'achat direct depuis une carte : la ligne de panier prête (rien à choisir), sinon un lien vers la fiche
function rapide(p, ctx) {
  const X = V(), prix = prixDe(p), vend = ctx.mode === 'apercu' || !!ctx.ventes;
  if (prix == null || !vend) return '';
  const vars = K.variantesVendues(p), aChoisir = vars.some((o) => (o.valeurs || []).length > 1) || X.toutEnRupture(p);
  if (aChoisir) return '';
  const o = p.offre || {}, l = o.livraison || {}, liv = K.datesLivraison(o, K.reglagesDe(p)), v = {};
  vars.forEach((x) => { if ((x.valeurs || [])[0]) v[X.nettoie(x.option)] = X.nettoie(x.valeurs[0].nom); });
  const vue = vueDe(p), img = vue ? vue.jour : X.reellesDe(p, X.galerie(p))[0];
  const ligne = { p: p.slug, v, q: 1, prix, nom: X.nomDuProduit(p), lib: Object.keys(v).map((k) => k + ' ' + v[k]).join(', '), img: img ? ctxDe(ctx, p).urlImage(img, 256) : '',
    liv: { g: !!l.gratuite, prix: K.arrondi(l.prix || 0), seuil: K.arrondi(l.seuil_gratuite || 0), min: liv.jours_min, max: liv.jours_max } };
  return '<button class="s-plus" type="button" data-rapide="' + X.esc(JSON.stringify(ligne)) + '" aria-label="Ajouter ' + X.t(nomDe(p)) + ' au panier">' + X.I.svg('plus') + '<span>Ajouter</span></button>';
}
function carte(p, ctx, forme, o) {
  o = o || {};
  const X = V(), cx = ctxDe(ctx, p), nom = nomDe(p), prix = prixDe(p), vue = vueDe(p, forme === 'g'), im = vue ? null : imagesCarte(p, forme === 'g' || forme === 'seule' ? 'l' : 's');
  const sizes = TAILLES[forme] || TAILLES.t, w = forme === 'g' || forme === 'm' || forme === 'seule' ? 1440 : 828, img = vue ? vue.jour : im.premiere;
  const visuel = vue ? S.paireHtml(cx, vue, { sizes, w, max: 1440, alt: nom, nom: o.sansNom ? null : 'piece-' + p.id }) : img ? X.image(cx, img, { sizes, w, max: 1440, alt: nom }) : '';
  const phrase = phraseDe(p);
  return '<article class="m-carte s-carte ' + forme + '" style="--k:' + (o.k || 0) + (vue && /^#[0-9a-f]{6}$/i.test(vue.mur || '') ? ';--c:' + vue.mur : '') + '"><span class="s-carte-image' + (vue ? '' : X.packshot(img)) + '">' + visuel + rapide(p, ctx) + '</span>' +
    '<div class="s-carte-bas"><h3 class="s-t4"><a href="' + X.esc(adresse(ctx, p)) + '">' + X.t(nom) + '</a></h3><span class="s-carte-prix">' + (prix != null ? prixTexte(prix) : 'Bientôt') + '</span>' +
    (phrase && !o.court ? '<p>' + X.t(phrase) + '</p>' : '') + pastillesDe(p) + '</div></article>';
}
// Dans le panier : trois pièces qui vont avec (celles de la même composition d'abord, puis les moins chères), ajoutées en
// un geste ; le programme de la page cache celles qui sont déjà dans le panier
function avecPanier(b, ctx) {
  const X = V(), ps = pieces({ produits: (ctx.maison ? ctx.maison.produits : ctx.produits) || [] }), pid = (p) => String(((p.source || {}).cj || {}).pid || '');
  const amis = new Set(ctx.maison ? [].concat(...(ctx.maison.compositions || []).filter((x) => x.pids.indexOf(pid(b)) >= 0).map((x) => x.pids)) : []);
  const xs = ps.filter((p) => p.slug !== b.slug && prixDe(p) != null && (S.paire(p, 'pose') || X.reellesDe(p, X.galerie(p))[0])).sort((x, y) => (amis.has(pid(y)) ? 1 : 0) - (amis.has(pid(x)) ? 1 : 0) || prixDe(x) - prixDe(y)).slice(0, 3);
  if (!xs.length) return '';
  return '<div class="s-avec" hidden><p>Avec ça</p><ul>' + xs.map((p) => { const cx = ctxDe(ctx, p), vue = S.paire(p, 'pose'), im = vue ? vue.jour : X.reellesDe(p, X.galerie(p))[0], r = rapide(p, ctx); return '<li data-avec="' + X.esc(p.slug) + '"><span class="s-avec-image">' + X.image(cx, im, { sizes: '58px', w: 256, max: 256, alt: '' }) + '</span><span><a href="' + X.esc(adresse(ctx, p)) + '">' + X.t(nomDe(p)) + '</a><small>' + prixTexte(prixDe(p)) + '</small></span>' + (r || '<a class="s-plus" href="' + X.esc(adresse(ctx, p)) + '"><span>Choisir</span></a>') + '</li>'; }).join('') + '</ul></div>';
}
// La grille : un rythme de vitrine sur douze colonnes. Les deux premières en très grand (une large, une étroite), puis des
// rangées de trois ; la dernière rangée ajustée à ce qui reste, jamais une case vide
function formes(n) {
  if (n <= 0) return [];
  if (n === 1) return ['seule'];
  if (n === 2) return ['g', 'm'];
  if (n === 3) return ['t', 't', 't'];
  if (n === 4) return ['g', 'm', 'd', 'd'];
  const out = ['g', 'm'];
  let reste = n - 2;
  while (reste > 0) {
    if (reste === 2) { out.push('d', 'd'); reste = 0; } else if (reste === 4) { out.push('q', 'q', 'q', 'q'); reste = 0; } else if (reste === 1) { out.push('seule'); reste = 0; } else { out.push('t', 't', 't'); reste -= 3; }
  }
  return out;
}
function grille(ps, ctx, o) {
  const fs = o && o.forme ? ps.map(() => o.forme) : formes(ps.length);
  return '<div class="m-grille s-grille">' + ps.map((p, k) => carte(p, ctx, fs[k], Object.assign({}, o, { k }))).join('') + '</div>';
}

/* ── l'en-tête et le pied d'une maison (et de ses pièces) ── */
function teteMaison(b, ctx) {
  const X = V(), m = ctx.maison ? null : b;
  const nom = (b.marque || {}).nom || b.nom;
  const logo = X.imgLogo(b, ctx, (X.logoVitrine(b) || {}).symbole ? 'horizontal' : 'mot', 26);
  const journal = ctx.maison ? !!ctx.maison.journal : tableau((m || {}).guides).some((g) => g && g.slug);
  const actif = (page) => (ctx.page === page ? ' aria-current="page"' : '');
  // le menu dit ce qu'on vend : les collections par leur nom (trois au plus), puis tout, le journal, l'histoire
  const cols = colsEnLigne(b, ctx).slice(0, 3);
  const liens = (cols.length > 1 ? cols.map((c) => '<a ' + lienM(ctx, 'collections/' + adresseDe(c)) + actif('collections/' + adresseDe(c)) + '>' + X.t(c.nom) + '</a>').join('') : '') + '<a ' + lienM(ctx, 'pieces') + actif('pieces') + '>Toute la collection</a>' +
    (journal ? '<a ' + lienM(ctx, 'journal') + actif('journal') + '>Journal</a>' : '') + '<a ' + lienM(ctx, 'atelier') + actif('atelier') + '>Notre histoire</a>';
  return '<a class="sauter" href="#contenu">Aller au contenu</a>' + X.annonce(b, ctx) +
    '<header class="tete m-tete"><div class="s-cadre s-tete-in"><details class="s-menu m-menu"><summary><i aria-hidden="true"></i>Menu</summary><nav aria-label="Menu">' + liens + '<a ' + X.lien(ctx, 'suivi') + '>Suivi de commande</a><a ' + X.lien(ctx, 'contact') + '>Contact</a></nav></details>' +
    '<a class="marque-nom' + (logo ? ' a-logo' : '') + '" ' + lienM(ctx, null) + ' aria-label="' + X.t(nom) + ', accueil">' + (logo || X.t(nom)) + '</a>' +
    '<nav class="s-nav m-nav" aria-label="Navigation">' + liens + '</nav>' +
    '<button class="s-panier bouton-panier m-panier" type="button" data-ouvrir-panier aria-label="Ouvrir le panier">Panier<span class="compte" aria-live="polite">0</span></button></div></header>';
}
// (sur la fiche d'une pièce aussi, seulement les collections qui ont une pièce en ligne : le pied des fiches d'Allumo
// listait les appliques et les lampes de bureau retirées, vers des pages qui n'existent pas)
function colsEnLigne(b, ctx) {
  return ctx.maison ? (ctx.maison.collections || []).filter((c) => !(ctx.maison.produits || []).length || (ctx.maison.produits || []).some((p) => collectionDe(p) === c.cle)) : collections(b, pieces(ctx));
}
function piedMaison(b, ctx) {
  const X = V(), cols = colsEnLigne(b, ctx);
  return X.piedScene(b, ctx, (cols.length ? '<div><p class="s-pied-t">Collections</p><ul>' + cols.map((c) => '<li><a ' + lienM(ctx, 'collections/' + adresseDe(c)) + '>' + X.t(c.nom) + '</a></li>').join('') + '<li><a ' + lienM(ctx, 'pieces') + '>Toute la collection</a></li><li><a ' + lienM(ctx, 'atelier') + '>Notre histoire</a></li></ul></div>' : ''), lienM(ctx, null, 'faq'));
}

/* ── les morceaux de page ── */
function filAriane(ctx, etapes) {
  const X = V();
  return '<nav class="s-fil m-fil s-cadre" aria-label="Fil d\'Ariane"><ol>' + etapes.map((e, k) => '<li>' + (k < etapes.length - 1 ? '<a ' + e.lien + '>' + X.t(e.nom) + '</a>' : '<span aria-current="page">' + X.t(e.nom) + '</span>') + '</li>').join('') + '</ol></nav>';
}
function ldFil(ctx, etapes) {
  return { '@type': 'BreadcrumbList', itemListElement: etapes.map((e, k) => ({ '@type': 'ListItem', position: k + 1, name: V().nettoie(e.nom), item: e.url })) };
}
// La plus belle scène des pièces (dans l'ordre de leur rang) : la vue large du plateau, puis une scène du studio (son
// film par-dessus s'il vit), puis une vraie photo en paysage assez grande, puis la première vraie photo
function scenePrincipale(ps) {
  const X = V();
  for (const p of ps) { const x = S.paire(p, ['large', 'histoire']); if (x) return { p, img: x.jour, paire: x, studio: true }; }
  for (const p of ps) { const x = X.studio(p, 'large')[0] || X.studio(p, 'ouverture')[0]; if (x) return { p, img: x, studio: true }; }
  for (const p of ps) { const x = S.paire(p, ['pose', 'signature']); if (x) return { p, img: x.jour, paire: x, portrait: true }; }
  for (const p of ps) { const x = X.reellesDe(p, X.galerie(p)).find(pleineLargeur); if (x) return { p, img: x }; }
  // (la plus belle d'abord : la photo que Nils a le mieux notée ; Allumo ouvrait sur son lampadaire le plus quelconque)
  const tri = [];
  ps.forEach((p, r) => X.reellesDe(p, X.galerie(p)).slice(0, 3).forEach((i, k) => tri.push({ p, i, n: (Number(i.qualite) || 3) * 10 - r - k + (i.fond_blanc ? -6 : 0) })));
  tri.sort((x, y) => y.n - x.n);
  return tri.length ? { p: tri[0].p, img: tri[0].i, portrait: true } : null;
}
function imageAvecFilm(ctx, p, img, o) {
  const X = V(), cx = ctxDe(ctx, p);
  const f = X.filmVivant(img);
  return X.image(cx, img, o) + (f ? X.filmHtml(cx, f, { surImage: true, classe: 'm-film' }) : '');
}
function sceneHtml(ctx, sc, o) {
  if (sc.paire) return S.paireHtml(ctxDe(ctx, sc.p), sc.paire, o);
  return '<span class="s-paire' + V().packshot(sc.img) + '">' + imageAvecFilm(ctx, sc.p, sc.img, o) + '</span>';
}
// Un ensemble : ces pièces-là vont ensemble (détourées côte à côte sur la couleur de la marque, sinon leur plus belle scène)
function compositionHtml(x, ctx, o) {
  const X = V(), total = x.ps.reduce((s, p) => s + (prixDe(p) || 0), 0), tag = o && o.titre === 'h3' ? 'h3' : 'h2';
  const objets = x.ps.map((p) => ({ p, d: S.detoure(p) })).filter((y) => y.d).slice(0, 3);
  let visuel = '';
  if (objets.length >= 2) visuel = '<div class="s-lot-maison-images">' + objets.map((y) => S.imgDetoure(ctxDe(ctx, y.p), y.p, { detoure: y.d, sizes: '(max-width: 640px) 40vw, 14vw', max: 828, w: 640 })).join('') + '</div>';
  else { const sc = scenePrincipale(x.ps); if (sc) visuel = '<div class="s-lot-maison-images photo">' + X.image(ctxDe(ctx, sc.p), sc.img, { sizes: '(max-width: 640px) 100vw, 30vw', w: 1080, max: 1440, alt: '' }) + '</div>'; }
  return '<article class="m-compo s-lot-maison">' + visuel + '<div class="s-lot-maison-texte"><' + tag + ' class="s-t3">' + X.t(x.nom) + '</' + tag + '>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') +
    '<ul>' + x.ps.map((p) => '<li><a href="' + X.esc(adresse(ctx, p)) + '"><span>' + X.t(nomDe(p)) + '</span><b>' + (prixDe(p) != null ? prixTexte(prixDe(p)) : '') + '</b></a></li>').join('') + '</ul>' +
    (total > 0 ? '<p class="s-lot-total"><span>L\'ensemble</span><span>' + prixTexte(total) + '</span></p>' : '') + '</div></article>';
}
function entete(titre, id, droite) {
  return '<header class="s-entete"><h2 class="s-t2" id="' + id + '">' + titre + '</h2>' + (droite || '') + '</header>';
}
// La toise : les pièces dont on connaît la vraie hauteur, dessinées à la même échelle (le vrai produit, détouré)
function toise(ps, ctx) {
  const X = V(), xs = ps.map((p) => ({ p, d: S.detoure(p), h: S.cotes(p).h })).filter((x) => x.d && x.h && obj(x.p.plateau).angle !== 'plongee').sort((a, z) => z.h - a.h).slice(0, 6);
  if (xs.length < 3 || xs[0].h < xs[xs.length - 1].h * 1.25) return '';
  return '<section class="s-section" id="tailles" aria-labelledby="t-tailles"><div class="s-cadre">' + entete('À la bonne taille', 't-tailles', '<p>Toutes à la même échelle, pour choisir sans mètre ruban.</p>') + '<div class="s-toise-defile"><div><div class="s-toise">' +
    xs.map((x) => '<a href="' + X.esc(adresse(ctx, x.p)) + '" style="--h:' + Math.round(x.h / xs[0].h * 1000) / 1000 + '"><b>' + S.CM(x.h) + '</b>' + S.imgDetoure(ctxDe(ctx, x.p), x.p, { detoure: x.d, sizes: '16vw', max: 1080, w: 640, alt: nomDe(x.p) + ', ' + S.CM(x.h) + ' de haut' }) + '</a>').join('') + '</div><div class="s-toise-noms">' +
    xs.map((x) => '<div><b>' + X.t(nomDe(x.p)) + '</b><span>' + (prixDe(x.p) != null ? prixTexte(prixDe(x.p)) : '') + '</span></div>').join('') + '</div></div></div></div></section>';
}

/* ── l'accueil ── */
function accueil(m, ctx) {
  const X = V(), c = m.contenu || {}, h = c.hero || {}, mq = m.marque || {}, nom = mq.nom || m.nom;
  const F = X.faits(m), ok = (x) => X.fiable(x, F), r = K.reglagesDe(m), o = m.offre || {}, l = o.livraison || {}, d = K.datesLivraison(o, r);
  const ps = pieces(ctx), cols = collections(m, ps), compos = compositions(m, ps);
  const titre = ok(h.titre) || X.nettoie(mq.slogan || nom), sc = scenePrincipale(ps), allume = !!(sc && sc.paire && sc.paire.soir);
  const s = [];
  // l'ouverture : la plus belle vue, plein cadre ; la lampe s'allume (et toute la page avec elle) ; la pièce montrée se clique
  s.push('<section class="s-ouv' + (sc && !sc.portrait ? '' : ' partagee') + '">' + (sc ? sceneHtml(ctx, sc, { prioritaire: true, sizes: sc.portrait ? '(max-width: 920px) 100vw, 50vw' : '100vw', max: 1920, w: 1600, alt: '' }) : '') +
    '<div class="s-ouv-texte"><div class="s-cadre"><h1 class="s-t1">' + X.t(titre) + '</h1>' + (ok(h.texte) ? '<p class="s-ouv-sous">' + X.t(ok(h.texte)) + '</p>' : '') +
    '<div class="s-ouv-actes">' + (ps.length ? '<a class="btn btn-principal" ' + lienM(ctx, null, 'pieces') + '>Voir la collection</a>' : '<p class="m-meta">Les pièces arrivent très bientôt.</p>') + (allume ? S.interrupteur() : '') + '</div></div></div>' +
    (sc && !sc.portrait ? '<a class="s-etiq" href="' + X.esc(adresse(ctx, sc.p)) + '"><b>' + X.t(nomDe(sc.p)) + '</b><span>' + (prixDe(sc.p) != null ? prixTexte(prixDe(sc.p)) : 'Voir la pièce') + '</span></a>' : '') + '</section>');
  // les faits : quatre vérités de la maison, ses engagements d'abord (les chiffres sont ceux du code)
  const eng = tableau(c.engagements).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre && x.texte).slice(0, 3);
  const duCode = [
    { cle: /livraison|port/i, titre: l.gratuite ? 'Livraison offerte' : 'Livraison suivie', texte: 'De ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés, avec un numéro de suivi.' },
    { cle: /changer d.avis|retour/i, titre: r.retours_jours + ' jours pour changer d\'avis', texte: 'À partir de la réception, sans avoir à se justifier.' },
    { cle: /paiement/i, titre: 'Paiement sécurisé', texte: 'Carte bancaire, Apple Pay ou Google Pay, avec Stripe.' },
    { cle: /r[ée]pon/i, titre: 'Une vraie réponse', texte: 'Vous écrivez, nous répondons sous 48 heures ouvrées.' }
  ];
  const faits = eng.concat(duCode.filter((x) => !eng.some((e) => x.cle.test(e.titre)))).slice(0, 4);
  s.push('<ul class="s-faits m-engagements" style="--n:' + faits.length + '">' + faits.map((x) => '<li><b>' + X.t(x.titre) + '</b><span>' + X.t(x.texte) + '</span></li>').join('') + '</ul>');
  // la collection : tout quand elle tient, les huit premières et chaque collection sinon
  const montrees = ps.length > 9 ? ps.slice(0, 5) : ps;
  s.push('<section class="s-section" id="pieces" aria-labelledby="t-pieces"><div class="s-cadre">' + entete('La collection', 't-pieces', ps.length > montrees.length || cols.length > 1 ? '<a class="s-lien" ' + lienM(ctx, 'pieces') + '>' + (ps.length > montrees.length ? 'Voir les ' + ps.length + ' pièces' : 'Comparer toutes les pièces') + '</a>' : '') +
    (ps.length ? grille(montrees, ctx) : '<p class="m-meta">Les pièces arrivent très bientôt.</p>') + '</div></section>');
  // l'histoire de la maison, sur une grande image : la paire signature, une vraie photo d'ambiance, sinon la couleur
  const hi = c.histoire || {}, paras = String(hi.texte || '').split(/\n{2,}/).map(ok).filter(Boolean);
  if (paras.length) {
    // (la vue signature, plein cadre ; sinon une vraie photo d'ambiance ; sinon une vue debout, posée à droite de la phrase)
    const pris = new Set(sc ? [sc.img.sha] : []), trouve = (places) => ps.map((p) => ({ p, x: S.paire(p, places) })).find((y) => y.x && !pris.has(y.x.jour.sha)) || null;
    const sign = trouve('histoire') || trouve('large'), am = sign ? null : S.ambiances(m).find((i) => Number(i.largeur) >= 1400) || null;
    const debout = sign || am ? null : ps.map((p) => ({ p, x: S.paire(p, 'pose') })).filter((y) => y.x && !pris.has(y.x.jour.sha)).sort((y, z) => (z.x.decor === 'carton' ? 1 : 0) - (y.x.decor === 'carton' ? 1 : 0) || (z.x.soir ? 1 : 0) - (y.x.soir ? 1 : 0))[0] || null;
    const vue = sign || debout;
    s.push('<section class="s-mani' + (debout ? ' debout' : vue || am ? '' : ' nue') + '" id="histoire" aria-labelledby="t-atelier">' + (vue ? S.paireHtml(ctxDe(ctx, vue.p), vue.x, { sizes: debout ? '60vw' : '100vw', max: 1920, w: 1600, alt: '' }) : am ? X.image(ctx, am, { sizes: '100vw', max: 1920, w: 1600, alt: '' }) : '') +
      '<div class="s-cadre s-mani-in"><h2 class="s-t2" id="t-atelier">' + X.t(ok(hi.titre) || 'Notre histoire') + '</h2><div><p>' + X.t(phrases(paras[0], 420)) + '</p><p style="margin-top:18px"><a class="s-lien" ' + lienM(ctx, 'atelier') + '>Lire notre histoire</a></p></div></div></section>');
  }
  if (cols.length > 1 && ps.length > 9) cols.forEach((x) => s.push('<section class="s-section" id="c-' + X.esc(x.cle) + '" aria-labelledby="t-c-' + X.esc(x.cle) + '"><div class="s-cadre">' + entete(X.t(x.nom), 't-c-' + X.esc(x.cle), '<a class="s-lien" ' + lienM(ctx, 'collections/' + adresseDe(x)) + '>Voir la collection</a>') + grille(x.ps.slice(0, 4), ctx, { forme: 'q', court: true, sansNom: true }) + '</div></section>'));
  s.push(toise(ps, ctx));
  if (compos.length) s.push('<section class="s-section" id="compositions" aria-labelledby="t-compos"><div class="s-cadre">' + entete('Elles vont ensemble', 't-compos') + '<div class="m-compos s-lots-maison">' + compos.map((x) => compositionHtml(x, ctx, { titre: 'h3' })).join('') + '</div></div></section>');
  const gs = tableau(m.guides).filter((g) => g && g.slug).slice(0, 3);
  if (gs.length) s.push('<section class="s-section" aria-labelledby="t-journal"><div class="s-cadre">' + entete('Bien choisir, bien placer', 't-journal', '<a class="s-lien" ' + lienM(ctx, 'journal') + '>Tout le journal</a>') + '<ol class="m-articles s-articles">' + gs.map((g, k) => article(g, m, ctx, k)).join('') + '</ol></div></section>');
  s.push(FI().questions(m, ctx));
  const faq = X.faqComplete(m, ctx), url = urlM(ctx, null);
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', name: nom, url, inLanguage: 'fr-FR' },
    { '@type': 'OnlineStore', name: nom, url, description: ok(h.texte) || X.nettoie(mq.slogan || ''), logo: X.logoVitrine(m) && ctx.urlMarque && ctx.mode === 'live' ? ctx.origine + ctx.urlMarque((X.logoVitrine(m).fichiers || {}).monogramme || (X.logoVitrine(m).fichiers || {}).mot || '') : undefined },
    { '@type': 'ItemList', name: nom, itemListElement: ps.map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: ctx.origine + adresse(ctx, p), name: nomDe(p) })) },
    { '@type': 'FAQPage', mainEntity: faq.map((x) => ({ '@type': 'Question', name: X.nettoie(x.q), acceptedAnswer: { '@type': 'Answer', text: X.nettoie(x.r) } })) }
  ] };
  const og = sc ? { p: sc.p, img: sc.img } : null;
  return page(m, ctx, { page: 'accueil', titreComplet: X.nettoie(c.meta_titre || (titre + ' | ' + nom)), description: c.meta_description || h.texte, og, jsonld, surImage: !!(sc && !sc.portrait) }, s.filter(Boolean).join(''));
}
// L'en-tête d'une page de la maison : son titre en très grand, une phrase, un repère
function tetePage(titre, texte, repere) {
  const X = V();
  return '<header class="s-cadre s-page-tete"><h1 class="s-t1">' + X.t(titre) + '</h1><div>' + (texte || '') + (repere ? '<p class="m-meta">' + X.esc(repere) + '</p>' : '') + '</div></header>';
}
// Une collection vue de loin : la plus belle vue d'une de ses pièces, son nom, combien elle en compte
function porte(x, ctx) {
  const X = V(), sc = scenePrincipale(x.ps);
  return '<li><a class="s-porte" ' + lienM(ctx, 'collections/' + adresseDe(x)) + '>' + (sc ? sceneHtml(ctx, sc, { sizes: '(max-width: 820px) 100vw, 50vw', w: 1080, max: 1440, alt: '' }) : '<span class="s-paire"></span>') + '<span class="s-porte-nom"><b class="s-t3">' + X.t(x.nom) + '</b><span>' + x.ps.length + ' pièce' + (x.ps.length > 1 ? 's' : '') + '</span></span></a></li>';
}
function page(m, ctx, o, corps) {
  const X = V();
  return X.entetePage(m, ctx, { page: o.page, site: true, titre: o.titre, titreComplet: o.titreComplet, description: o.description, imageAbsolue: o.og && ctx.urlImageAbsolueDe ? ctx.urlImageAbsolueDe(o.og.p, o.og.img) : null, jsonld: o.jsonld, indexable: !!ctx.ventes, surImage: o.surImage }) +
    teteMaison(m, ctx) + '<main id="contenu" class="maison">' + corps + '</main>' + piedMaison(m, ctx) + X.finPage(m, ctx, X.donneesMaison(m, Object.assign({}, ctx, { page: o.page })));
}

/* ── une collection ── */
function pageCollection(m, ctx, x) {
  const X = V(), mq = m.marque || {}, nom = mq.nom || m.nom, F = X.faits(m), ok = (y) => X.fiable(y, F);
  const ps = pieces(ctx), cols = collections(m, ps), autres = cols.filter((y) => y.cle !== x.cle);
  const compos = compositions(m, ps).filter((y) => y.ps.some((p) => collectionDe(p) === x.cle));
  const seo = obj(tableau(obj(obj(m.dossier).mots_cles).collections).find((y) => y && y.cle === x.cle));
  const prixs = x.ps.map(prixDe).filter((y) => y != null);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Collections', lien: lienM(ctx, null, 'collections'), url: urlM(ctx, null) + '#collections' }, { nom: x.nom, url: urlM(ctx, 'collections/' + adresseDe(x)) }];
  const corps = filAriane(ctx, etapes) + tetePage(seo.h1 || x.nom, (ok(x.texte) ? '<p>' + X.t(ok(x.texte)) + '</p>' : ''), x.ps.length + ' pièce' + (x.ps.length > 1 ? 's' : '') + fourchette(prixs)) +
    '<section class="s-section s-premiere" aria-label="Les pièces de la collection"><div class="s-cadre">' + grille(x.ps, ctx, { collections: cols }) + '</div></section>' +
    (compos.length ? '<section class="s-section" aria-labelledby="t-compos"><div class="s-cadre">' + entete('Elles vont ensemble', 't-compos') + '<div class="m-compos s-lots-maison">' + compos.map((y) => compositionHtml(y, ctx, { titre: 'h3' })).join('') + '</div></div></section>' : '') +
    (autres.length ? '<section class="s-section" aria-labelledby="t-autres"><div class="s-cadre">' + entete('Les autres collections', 't-autres') + '<ul class="s-portes">' + autres.map((y) => porte(y, ctx)).join('') + '</ul></div></section>' : '');
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name: X.nettoie(x.nom) + ' | ' + X.nettoie(nom), url: urlM(ctx, 'collections/' + adresseDe(x)), description: X.nettoie(ok(x.texte) || '') },
    ldFil(ctx, etapes),
    { '@type': 'ItemList', itemListElement: x.ps.map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: ctx.origine + adresse(ctx, p), name: nomDe(p) })) }
  ] };
  const sc = scenePrincipale(x.ps);
  return page(m, ctx, { page: 'collections/' + adresseDe(x), titreComplet: X.nettoie(seo.title || (x.nom + ' | ' + nom)), description: seo.description || ok(x.texte) || (x.nom + ' : ' + x.ps.length + ' pièces ' + V().deNom(nom) + '.'), og: sc, jsonld }, corps);
}

/* ── l'index des pièces : le tableau d'un plan ── */
function pageIndex(m, ctx) {
  const X = V(), mq = m.marque || {}, nom = mq.nom || m.nom;
  const ps = pieces(ctx), cols = collections(m, ps);
  const prixs = ps.map(prixDe).filter((y) => y != null);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Toute la collection', url: urlM(ctx, 'pieces') }];
  const lignes = ps.map((p) => {
    const sp = specsDe(p), d = S.detoure(p), im = d ? null : imagesCarte(p, 's').premiere, col = (cols.find((x) => x.cle === collectionDe(p)) || {}).nom || '';
    return '<li><a class="m-index-ligne" href="' + X.esc(adresse(ctx, p)) + '"><span class="m-index-apercu' + (d ? ' objet' : X.packshot(im)) + '" aria-hidden="true">' + (d ? S.imgDetoure(ctxDe(ctx, p), p, { detoure: d, sizes: '72px', w: 256, max: 256 }) : im ? X.image(ctxDe(ctx, p), im, { sizes: '72px', w: 256, max: 256, alt: '' }) : '') + '</span>' +
      '<span class="m-index-nom">' + X.t(nomDe(p)) + '</span><span class="m-index-col">' + X.t(col) + '</span><span class="m-index-mat">' + X.t(sp.matiere) + '</span><span class="m-index-dim">' + X.t(sp.dimensions) + '</span><span class="m-index-prix">' + (prixDe(p) != null ? prixTexte(prixDe(p)) : '') + '</span></a></li>';
  }).join('');
  const corps = filAriane(ctx, etapes) + tetePage('Toute la collection', '<p>Toutes les pièces ' + X.t(V().deNom(nom)) + ', puis leurs matières, leurs dimensions et leurs prix côte à côte pour comparer.</p>', ps.length + ' pièce' + (ps.length > 1 ? 's' : '') + fourchette(prixs)) +
    '<section class="s-section s-premiere" aria-label="Les pièces"><div class="s-cadre">' + grille(ps, ctx, ps.length > 6 ? { forme: 'q' } : {}) + '</div></section>' +
    '<section class="s-section s-teinte" aria-labelledby="t-comparer"><div class="s-cadre">' + entete('Comparer', 't-comparer') + '<div class="m-index-tete" aria-hidden="true"><span></span><span>Pièce</span><span>Collection</span><span>Matière</span><span>Dimensions</span><span>Prix</span></div><ol class="m-index">' + lignes + '</ol></div></section>';
  const jsonld = { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'ItemList', name: 'Toute la collection', itemListElement: ps.map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: ctx.origine + adresse(ctx, p), name: nomDe(p) })) }] };
  return page(m, ctx, { page: 'pieces', titreComplet: 'Toute la collection | ' + X.nettoie(nom), description: 'Les ' + ps.length + ' pièces ' + X.nettoie(V().deNom(nom)) + ' : matières, dimensions et prix.', jsonld }, corps);
}

/* ── l'atelier : comment la maison choisit, ce qu'elle promet ── */
function pageAtelier(m, ctx) {
  const X = V(), c = m.contenu || {}, mq = m.marque || {}, nom = mq.nom || m.nom, F = X.faits(m), ok = (y) => X.fiable(y, F);
  const hi = c.histoire || {}, sel = c.selection || {};
  const paras = String(hi.texte || '').split(/\n{2,}/).map(ok).filter(Boolean);
  const choix = String(sel.texte || '').split(/\n{2,}/).map(ok).filter(Boolean);
  const eng = tableau(c.engagements).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre && x.texte).slice(0, 4);
  const o = m.offre || {}, r = K.reglagesDe(m), d = K.datesLivraison(o, r), l = o.livraison || {};
  const ps = pieces(ctx), sc = scenePrincipale(ps.slice().reverse());
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Notre histoire', url: urlM(ctx, 'atelier') }];
  const faitsVente = ['Livraison en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés, ' + (l.gratuite ? 'offerte' : Number(l.seuil_gratuite) > 0 ? 'offerte dès ' + prixTexte(l.seuil_gratuite) : 'suivie') + '.', r.retours_jours + ' jours pour changer d\'avis.', 'Paiement sécurisé par Stripe.'];
  const corps = filAriane(ctx, etapes) + tetePage(ok(hi.titre) || 'Notre histoire', paras[0] ? '<p>' + X.t(paras[0]) + '</p>' : '') +
    (sc ? '<div class="s-cadre"><div class="s-pleine' + (sc.portrait ? ' portrait' : '') + '">' + sceneHtml(ctx, sc, { sizes: '100vw', w: 1600, max: 1920, alt: '' }) + '</div></div>' : '') +
    (paras.length > 1 ? '<section class="s-section"><div class="s-cadre s-dits">' + paras.slice(1).map((x) => '<p>' + X.t(x) + '</p>').join('') + '</div></section>' : '') +
    (choix.length ? '<section class="s-section" aria-labelledby="t-choix"><div class="s-cadre s-faq"><h2 class="s-t2" id="t-choix">' + X.t(ok(sel.titre) || 'Comment nous choisissons') + '</h2><div class="s-prose">' + choix.map((x) => '<p>' + X.t(x) + '</p>').join('') + '</div></div></section>' : '') +
    (eng.length ? '<section class="s-section s-teinte" aria-labelledby="t-eng"><div class="s-cadre">' + entete('Ce que nous promettons', 't-eng') + '<ul class="m-engagements s-dits">' + eng.map((x) => '<li><h3 class="s-t3">' + X.t(x.titre) + '</h3><p>' + X.t(x.texte) + '</p></li>').join('') + '</ul></div></section>' : '') +
    '<section class="s-section" aria-labelledby="t-vente"><div class="s-cadre s-faq"><h2 class="s-t2" id="t-vente">Commander</h2><div class="s-prose"><ul class="m-faits">' + faitsVente.map((x) => '<li>' + X.esc(x) + '</li>').join('') + '</ul>' +
    '<p><a ' + X.lien(ctx, 'livraison-retours') + '>Livraison et retours</a>, <a ' + X.lien(ctx, 'contact') + '>contact</a>.</p></div></div></section>';
  return page(m, ctx, { page: 'atelier', titreComplet: X.nettoie((ok(hi.titre) || 'Notre histoire') + ' | ' + nom), description: paras[0] || choix[0] || '', og: sc, jsonld: { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'AboutPage', name: X.nettoie(nom), url: urlM(ctx, 'atelier') }] } }, corps);
}

/* ── le journal (les articles de Jeanne pour la maison) ── */
// (chaque article porte l'image de ce dont il parle : sa photo d'ambiance, sinon la vue d'une de ses pièces)
function article(g, m, ctx, k) {
  const X = V(), ps = pieces(ctx), am = S.ambiances(m, 'journal'), i = am.find((x) => x.ambiance.slug === g.slug) || null;
  const liees = piecesDe(g, ps), p = liees[(k || 0) % Math.max(1, liees.length)] || ps[(k || 0) % Math.max(1, ps.length)] || null, vue = !i && p ? S.paire(p, ['pose', 'signature', 'large']) : null, im = !i && !vue && p ? imagesCarte(p, 'l').premiere : null;
  return '<li class="m-article s-article"><span class="' + (im ? X.packshot(im).trim() : '') + '">' + (i ? X.image(ctx, i, { sizes: '(max-width: 820px) 100vw, 33vw', w: 828, max: 1080, alt: '' }) : vue ? S.paireHtml(ctxDe(ctx, p), vue, { sizes: '(max-width: 820px) 100vw, 33vw', w: 828, max: 1080, alt: '' }) : im ? X.image(ctxDe(ctx, p), im, { sizes: '(max-width: 820px) 100vw, 33vw', w: 828, max: 1080, alt: '' }) : '') + '</span>' +
    '<h3 class="s-t3"><a ' + lienM(ctx, 'journal/' + g.slug) + '>' + X.t(g.titre) + '</a></h3>' + (g.chapo ? '<p>' + X.t(phrases(X.nettoie(g.chapo), 170)) + '</p>' : '') + '</li>';
}
// (les pièces dont l'article parle : leur identifiant de fiche chez le fournisseur, comme Jeanne les a reçues)
const piecesDe = (g, ps) => tableau(g.pieces).map((ref) => ps.find((p) => String(((p.source || {}).cj || {}).pid || '') === String(ref) || String(p.id) === String(ref))).filter(Boolean).slice(0, 4);
function pageJournal(m, ctx) {
  const X = V(), nom = (m.marque || {}).nom || m.nom, gs = tableau(m.guides).filter((g) => g && g.slug);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Journal', url: urlM(ctx, 'journal') }];
  const corps = filAriane(ctx, etapes) + tetePage('Journal', '<p>Choisir, placer, entretenir : ce que nous avons appris en composant ' + X.t(nom) + '.</p>') +
    '<section class="s-section s-premiere"><div class="s-cadre"><ol class="m-articles s-articles">' + gs.map((g, k) => article(g, m, ctx, k)).join('') + '</ol></div></section>';
  return page(m, ctx, { page: 'journal', titreComplet: 'Journal | ' + X.nettoie(nom), description: 'Les articles ' + X.nettoie(V().deNom(nom)) + ' : choisir, placer et éclairer ses pièces.', jsonld: { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'Blog', name: 'Journal ' + X.nettoie(nom), url: urlM(ctx, 'journal') }] } }, corps);
}
function pageArticle(m, ctx, g) {
  const X = V(), nom = (m.marque || {}).nom || m.nom, F = X.faits(m), ok = (y) => X.fiable(y, F);
  const ps = pieces(ctx);
  const liees = piecesDe(g, ps);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Journal', lien: lienM(ctx, 'journal'), url: urlM(ctx, 'journal') }, { nom: g.titre, url: urlM(ctx, 'journal/' + g.slug) }];
  const sections = tableau(g.sections).map((x) => '<h2>' + X.t(x.titre) + '</h2>' + tableau(x.paragraphes).map((p) => ok(p)).filter(Boolean).map((p) => '<p>' + X.t(p) + '</p>').join('') + (tableau(x.liste).length ? '<ul>' + x.liste.map((y) => '<li>' + X.t(y) + '</li>').join('') + '</ul>' : '')).join('');
  const faq = tableau(g.faq).filter((x) => x && x.q && ok(x.r));
  const corps = filAriane(ctx, etapes) + '<article class="s-cadre m-lecture"><header><h1 class="s-t2">' + X.t(g.titre) + '</h1>' + (ok(g.chapo) ? '<p class="m-chapo">' + X.t(ok(g.chapo)) + '</p>' : '') + '</header>' + sections +
    (faq.length ? '<h2>Questions</h2>' + faq.map((x) => '<h3>' + X.t(x.q) + '</h3><p>' + X.t(ok(x.r)) + '</p>').join('') : '') + (ok(g.appel) ? '<p class="m-appel">' + X.t(ok(g.appel)) + '</p>' : '') + '</article>' +
    (liees.length ? '<section class="s-section s-teinte" aria-labelledby="t-liees"><div class="s-cadre">' + entete('Les pièces de l\'article', 't-liees') + grille(liees, ctx, liees.length > 2 ? { forme: liees.length === 4 ? 'q' : 't' } : {}) + '</div></section>' : '');
  const jsonld = { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'BlogPosting', headline: X.nettoie(g.titre), description: X.nettoie(g.description || g.chapo || ''), inLanguage: 'fr-FR', url: urlM(ctx, 'journal/' + g.slug), datePublished: g.le || undefined, publisher: { '@type': 'Organization', name: X.nettoie(nom) } }].concat(faq.length ? [{ '@type': 'FAQPage', mainEntity: faq.map((x) => ({ '@type': 'Question', name: X.nettoie(x.q), acceptedAnswer: { '@type': 'Answer', text: X.nettoie(ok(x.r)) } })) }] : []) };
  return page(m, ctx, { page: 'journal/' + g.slug, titreComplet: X.nettoie(g.titre + ' | ' + nom), description: g.description || g.chapo, og: liees[0] ? scenePrincipale([liees[0]]) : null, jsonld }, corps);
}

/* ── l'ancienne adresse d'une collection : elle renvoie vers la nouvelle ── */
function renvoi(ctx, x) {
  const X = V(), adr = adresseDe(x), vers = '../' + adr + '/';
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>' + X.esc(X.nettoie(x.nom || adr)) + '</title>' +
    (ctx.mode === 'live' ? '<link rel="canonical" href="' + X.esc(urlM(ctx, 'collections/' + adr)) + '">' : '') +
    '<meta http-equiv="refresh" content="0; url=' + X.esc(vers) + '"></head><body><p><a href="' + X.esc(vers) + '">' + X.t(x.nom || adr) + '</a></p></body></html>';
}

/* ── toutes les pages d'une maison ── */
function pages(m, ctx) {
  const ps = pieces(ctx), cols = collections(m, ps);
  const out = [{ chemin: 'index.html', contenu: accueil(m, Object.assign({}, ctx, { page: 'accueil' })) }];
  cols.forEach((x) => {
    const adr = adresseDe(x);
    out.push({ chemin: 'collections/' + adr + '/index.html', contenu: pageCollection(m, Object.assign({}, ctx, { page: 'collections/' + adr }), x) });
    // (l'adresse de travail renvoie vers la vraie : un lien déjà partagé ne tombe pas sur une page vide)
    if (adr !== x.cle) out.push({ chemin: 'collections/' + x.cle + '/index.html', contenu: renvoi(ctx, x), renvoi: true });
  });
  if (ps.length) out.push({ chemin: 'pieces/index.html', contenu: pageIndex(m, Object.assign({}, ctx, { page: 'pieces' })) });
  out.push({ chemin: 'atelier/index.html', contenu: pageAtelier(m, Object.assign({}, ctx, { page: 'atelier' })) });
  const gs = tableau(m.guides).filter((g) => g && g.slug && /^[a-z0-9-]{2,80}$/.test(g.slug));
  if (gs.length) {
    out.push({ chemin: 'journal/index.html', contenu: pageJournal(m, Object.assign({}, ctx, { page: 'journal' })) });
    gs.forEach((g) => out.push({ chemin: 'journal/' + g.slug + '/index.html', contenu: pageArticle(m, Object.assign({}, ctx, { page: 'journal/' + g.slug }), g) }));
  }
  return out;
}
// Les adresses des pages de la maison (le plan du site)
function chemins(m, ctx) {
  const ps = pieces(ctx), cols = collections(m, ps);
  return cols.map((x) => 'collections/' + adresseDe(x) + '/').concat(ps.length ? ['pieces/'] : [], ['atelier/'], tableau(m.guides).some((g) => g && g.slug) ? ['journal/'].concat(m.guides.filter((g) => g && g.slug && /^[a-z0-9-]{2,80}$/.test(g.slug)).map((g) => 'journal/' + g.slug + '/')) : []);
}
// Une seule page (l'aperçu du Comptoir)
function unePage(m, ctx, p) {
  if (p === 'accueil' || !p) return accueil(m, Object.assign({}, ctx, { page: 'accueil' }));
  // (l'aperçu peut demander une collection par sa clé : on montre sa page, pas le renvoi)
  const cle = /^collections\/([a-z0-9-]{1,40})$/.exec(p || '');
  const q = cle ? 'collections/' + adresseCollection(m, cle[1]) : p;
  const f = pages(m, ctx).find((x) => !x.renvoi && x.chemin === q + '/index.html');
  return f ? f.contenu : accueil(m, Object.assign({}, ctx, { page: 'accueil' }));
}

/* ── vu d'une pièce : le fil d'Ariane, sa collection, sa composition ── */
function filPiece(b, ctx) {
  if (!ctx.maison) return '';
  const X = V(), col = collectionDe(b), cx = (ctx.maison.collections || []).find((x) => x.cle === col);
  const etapes = [{ nom: ctx.maison.nom || 'Accueil', lien: lienM(ctx, null) }].concat(cx ? [{ nom: cx.nom, lien: lienM(ctx, 'collections/' + adresseDe(cx)) }] : [], [{ nom: nomDe(b) }]);
  return filAriane(ctx, etapes);
}
function ldFilPiece(b, ctx) {
  if (!ctx.maison || ctx.mode !== 'live') return null;
  const col = collectionDe(b), cx = (ctx.maison.collections || []).find((x) => x.cle === col);
  return ldFil(ctx, [{ nom: ctx.maison.nom || 'Accueil', url: urlM(ctx, null) }].concat(cx ? [{ nom: cx.nom, url: urlM(ctx, 'collections/' + adresseDe(cx)) }] : [], [{ nom: nomDe(b), url: ctx.origine + ctx.base }]));
}
function autourDePiece(b, ctx) {
  if (!ctx.maison) return '';
  const X = V(), ps = pieces({ produits: ctx.maison.produits || [] }), moi = ps.find((p) => p.slug === b.slug);
  const col = collectionDe(b), cx = (ctx.maison.collections || []).find((x) => x.cle === col);
  // (les pièces de sa collection d'abord ; s'il en manque pour remplir la rangée, les autres pièces la complètent)
  const memes = ps.filter((p) => p.slug !== b.slug && col && collectionDe(p) === col).slice(0, 3);
  const autres = memes.concat(ps.filter((p) => p.slug !== b.slug && memes.indexOf(p) < 0)).slice(0, 3), toutesMemes = memes.length > 0 && memes.length === autres.length;
  const compo = (ctx.maison.compositions || []).map((x) => Object.assign({}, x, { ps: x.pids.map((pid) => ps.find((p) => String(((p.source || {}).cj || {}).pid || '') === String(pid))).filter(Boolean) }))
    .find((x) => x.ps.length >= 2 && moi && x.ps.some((p) => p.slug === b.slug));
  let s = '';
  if (compo) s += '<section class="s-section" aria-labelledby="t-compo-piece"><div class="s-cadre">' + entete('Dans la composition', 't-compo-piece') + '<div class="m-compos s-lots-maison">' + compositionHtml(compo, ctx, { titre: 'h3' }) + '</div></div></section>';
  if (autres.length) s += '<section class="s-section" aria-labelledby="t-meme"><div class="s-cadre">' + entete(toutesMemes && cx ? 'De la même collection' : 'Les autres pièces', 't-meme', '<a class="s-lien" ' + (toutesMemes && cx ? lienM(ctx, 'collections/' + adresseDe(cx)) : lienM(ctx, 'pieces')) + '>' + (toutesMemes && cx ? X.t(cx.nom) : 'Toute la collection') + '</a>') +
    grille(autres, ctx, { forme: autres.length === 1 ? 'seule' : autres.length === 2 ? 'd' : 't', collections: ctx.maison.collections || [] }) + '</div></section>';
  return s;
}
// Ce qu'une pièce doit savoir de sa maison pour se rendre (le contexte que la publication et l'aperçu lui donnent)
function contextePourPieces(m) {
  const a = obj(obj(m.dossier).assortiment), textes = tableau((m.contenu || {}).compositions);
  const slugs = slugsDe(m);
  const cols = (tableau((m.contenu || {}).collections).length ? m.contenu.collections : tableau(a.collections)).filter((x) => x && x.cle).map((x) => ({ cle: x.cle, slug: slugs.get(x.cle) || null, nom: x.nom }));
  return {
    collections: cols,
    compositions: tableau(a.ensembles).map((e) => { const x = textes.find((y) => y && y.cle === e.cle) || {}; return { cle: e.cle, nom: x.nom || e.nom, texte: x.texte || e.idee || '', pids: tableau(e.pids).map(String) }; }),
    journal: tableau(m.guides).some((g) => g && g.slug), plan: DA.plan(m.da)
  };
}

module.exports = { fourchette, assezGrande, pleineLargeur, nomDe, adresseDe, adresseCollection, PAGES_MAISON, pageMaison, pieces, specsDe, collections, compositions, formes, carte, grille, teteMaison, piedMaison, accueil, pageCollection, pageIndex, pageAtelier, pageJournal, pageArticle, pages, chemins, unePage, filPiece, ldFilPiece, autourDePiece, contextePourPieces, avecPanier };
