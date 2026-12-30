// La vitrine : la seule template des boutiques du Comptoir. Elle prend une boutique (produit, offre, marque, direction
// artistique, textes, images, réglages) et rend ses pages en HTML statique : la fiche produit (l'accueil), merci,
// suivi, contact, et les pages légales. Les mêmes pages servent l'aperçu du Comptoir (mode « apercu » : images par
// liens signés, polices et programme servis par la tour, liens qui changent la page du cadre) et la boutique en
// ligne (mode « live » : fichiers du déploiement, images optimisées par Vercel).
// Règles : aucun faux avis, aucun faux compte à rebours, aucun prix barré inventé, aucune pastille « plus que 3 en
// stock ». La confiance vient de faits vrais : délais calculés, retours, paiement, garanties.
'use strict';
const { nettoie, court } = require('../../util');
const K = require('../index');
const E = require('../economie');
const DA = require('../directions');
const I = require('./icones');
const L = require('./legal');
const { cssPour } = require('./css');
// (la scène : les vues du plateau, l'interrupteur, la démonstration ; et la fiche produit, qui s'en sert)
const S = require('./scene');
let _f = null;
const FI = () => _f || (_f = require('./fiche'));
// (les pages d'une maison : chargées à la demande, elles se servent des outils de cette page-ci)
let _m = null;
const M = () => _m || (_m = require('./maison'));

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// (la ponctuation française ne part jamais seule à la ligne : une espace insécable devant « : ; ! ? » et dans les guillemets)
const insecable = (s) => s.replace(/ ([:;!?»€%])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const t = (s) => esc(insecable(nettoie(s)));
const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur = (x) => EUR.format(Math.round(Number(x || 0) * 100) / 100).replace(/\u202f/g, '\u00a0');
// (une maison d'architecture affiche ses prix ronds sans centimes : 690 €, pas 690,00 €)
const eurDe = (da, x) => { const v = eur(x); return DA.plan(da) === 'architecture' ? v.replace(/,00(?=\u00a0€)/, '') : v; };
const LARGEURS = [256, 384, 640, 828, 1080, 1440, 1920];
const PAGES = ['accueil', 'merci', 'suivi', 'contact', 'retractation', 'avis', 'livraison-retours', 'cgv', 'mentions-legales', 'confidentialite'];
const TITRES = { merci: 'Merci', suivi: 'Suivi de commande', contact: 'Contact', retractation: 'Renoncer au contrat', avis: 'Avis clients', 'livraison-retours': 'Livraison et retours', cgv: 'Conditions générales de vente', 'mentions-legales': 'Mentions légales', confidentialite: 'Confidentialité' };

// Les images de la galerie, dans l'ordre choisi. Une photo couverte de texte (une capture de fiche fournisseur, en
// anglais le plus souvent) fait « produit de marketplace » : elle ne sort que s'il n'y a aucune photo propre (Moufli
// montrait « Versatile, fits all cups », une promesse que sa marque interdit ; le studio photo la nettoie).
// Les images du studio photo (Iris) qui ont leur rubrique (les bénéfices, les moments, le bandeau, les gros plans)
// n'y entrent pas : chaque image sert une fois, à la place où elle dit le plus.
const HORS_GALERIE = ['benefice', 'moment', 'large', 'detail'];
const GALERIE_MAX = 10;
// Les vues du plateau (le vrai produit détouré, dans son décor : equipe/plateaux.js) ouvrent la galerie : la pose, la
// signature, puis une vue par couleur. Leur version du soir se fond dessus ; la vue large sert aux grandes images.
const PLATEAU_GALERIE = ['pose', 'signature', 'variante', 'pres'];
const enGalerie = (i) => !i.ambiance && (!i.plateau || (PLATEAU_GALERIE.indexOf(i.plateau.place) >= 0 && i.plateau.moment !== 'soir'));
function galerie(b) {
  const imgs = (b.images || []).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && enGalerie(i) && !(i.studio && HORS_GALERIE.indexOf(i.studio.place) >= 0));
  const tri = imgs.slice().sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0) || (x.texte ? 1 : 0) - (y.texte ? 1 : 0));
  // (propre : regardée par Nils et sans texte ; sans aucune, celles dont on ne sait pas qu'elles portent du texte passent
  // avant celles qui en portent)
  const propres = tri.filter((i) => K.photoPropre(i));
  // aucune photo moyenne à côté d'une belle : dès que le studio photo, le studio 3D ou Louis lui-même en ont fait trois,
  // la galerie ne montre qu'elles, et les photos du fournisseur que Nils juge excellentes (propres, 4 ou 5 sur 5). Une
  // vraie photo du produit tel qu'il arrive reste toujours (la plus nette, jamais une que Nils a jugée mauvaise) : le
  // client voit le vrai produit, pas seulement des mises en scène.
  const belles = propres.filter(belle);
  if (belles.length >= 3) {
    const reelle = (i) => !i.genere && !i.rendu3d && !i.plateau;
    if (!belles.some(reelle)) {
      const vraie = propres.filter((i) => reelle(i) && !(Number(i.qualite) <= 2)).sort((x, y) => (Number(y.qualite) || 0) - (Number(x.qualite) || 0) || (Number(x.ordre) || 0) - (Number(y.ordre) || 0))[0];
      if (vraie) return belles.concat([vraie]).sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0)).slice(0, GALERIE_MAX);
    }
    return belles.slice(0, GALERIE_MAX);
  }
  // (rien que des vues du plateau : les vraies photos dont on ne sait pas qu'elles portent du texte les complètent)
  if (propres.length && propres.every((i) => i.plateau)) return propres.concat(tri.filter((i) => !i.plateau && !i.texte)).slice(0, GALERIE_MAX);
  if (propres.length) return propres.slice(0, GALERIE_MAX);
  const sansTexte = tri.filter((i) => !i.texte);
  return (sansTexte.length ? sansTexte : tri).slice(0, GALERIE_MAX);
}
function belle(i) { return !!(i && (i.studio || i.plateau || i.rendu3d || i.depot || (K.photoPropre(i) && Number(i.qualite) >= 4))); }
// Le décor du jour. Une image de saison (Noël, l'hiver, la fête des mères...) ne sort que pendant sa saison ; à chaque
// place, seules sortent celles de la saison la plus forte du jour (Noël passe devant l'hiver). Aux places qui ne
// montrent qu'une image (l'ouverture, le bandeau, le produit posé), elle prend la place de celle de toujours ; les
// moments de saison passent devant les autres. Hors saison, la boutique retrouve ses images de toujours, sans rien
// supprimer.
const UNE_SEULE = ['ouverture', 'large', 'pose'];
function duJour(b, date) {
  const imgs = (b && b.images) || [];
  if (!imgs.some((i) => i && i.studio && i.studio.saison)) return b;
  const actives = require('../saisons').actives(date || new Date());
  const rang = (i) => actives.indexOf(i.studio.saison);
  // la saison retenue à chaque place : la plus forte du jour qui y a une image
  const retenue = {};
  imgs.forEach((i) => {
    if (!i || !i.studio || !i.studio.saison || rang(i) < 0) return;
    const p = i.studio.place;
    if (retenue[p] == null || rang(i) < actives.indexOf(retenue[p])) retenue[p] = i.studio.saison;
  });
  const images = imgs.filter((i) => {
    if (!i || !i.studio) return true;
    const p = i.studio.place;
    if (i.studio.saison) return retenue[p] === i.studio.saison;
    return !(retenue[p] && UNE_SEULE.indexOf(p) >= 0);
  });
  return Object.assign({}, b, { images, decor: actives.find((k) => Object.values(retenue).indexOf(k) >= 0) || null });
}
// Les images gardées du studio photo, pour une place de la vitrine
function studio(b, place) {
  return (b.images || []).filter((i) => i && i.chemin && i.studio && i.studio.place === place && i.garde !== false && i.role !== 'ecarte')
    .sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0));
}
// La vraie photo du produit (jamais une mise en scène) : le panier, la barre d'achat, Google Shopping, les données
// structurées. Les vraies photos d'abord, puis le reste de la galerie.
function reellesDe(b, imgs) {
  const g = imgs || galerie(b);
  const vraies = g.filter((i) => !i.genere);
  if (vraies.length) return vraies.concat(g.filter((i) => i.genere));
  // (une galerie toute en mises en scène : la plus nette des vraies photos propres passe d'abord, pour le panier, la barre
  // d'achat et Google ; la publication la met en ligne aussi)
  const vraie = (b.images || []).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.genere && K.photoPropre(i))
    .sort((x, y) => (Number(y.qualite) || 0) - (Number(x.qualite) || 0))[0];
  return vraie ? [vraie].concat(g) : g;
}
// Une image du studio faite pour un bénéfice (ou un détail) de la page : elle va avec lui tant que son titre n'a pas
// changé (des textes réécrits depuis ne reçoivent pas l'image d'un autre)
const memeTitre = (a, b) => String(a || '').toLowerCase().replace(/\s+/g, ' ').trim() === String(b || '').toLowerCase().replace(/\s+/g, ' ').trim();
function pour(img, champ, k, titre) {
  const st = img.studio || {};
  if (Number(st[champ]) !== k + 1) return false;
  return st[champ + '_titre'] == null || memeTitre(st[champ + '_titre'], titre);
}
// Toutes les images que la page montre (ce que la publication met en ligne), affiches des films comprises
function imagesPubliees(b, date) {
  b = duJour(b, date);
  const vues = new Map();
  galerie(b).concat(S.plateauxDe(b), S.ambiances(b), S.detouresDe(b), HORS_GALERIE.reduce((t, p) => t.concat(studio(b, p)), []), filmsDe(b).map((f) => f.poster), reellesDe(b).slice(0, 1)).forEach((i) => { if (i && i.sha) vues.set(i.sha, i); });
  return Array.from(vues.values());
}
// Les films de la fiche. Les plans animés du studio 3D, seulement d'un modèle jugé fidèle : la rotation ouvre la galerie
// après la première photo, les trois plans font « sous tous les angles ». Chacun : la vidéo (publiée sous son empreinte),
// son affiche (une image publiée, montrée tant que la vidéo n'est pas lue), la couleur du studio autour d'elle.
const FILMS_3D = [['tour', 'Sous tous les angles'], ['approche', 'Au plus près'], ['revele', 'Dans la lumière']];
function films3d(b) {
  const m = b.modele3d || {};
  if (m.etat !== 'pret' || !m.web || !m.web.plans) return [];
  return FILMS_3D.map(([k, legende]) => {
    const p = m.web.plans[k];
    return p && p.video && p.video.sha && p.poster && p.poster.chemin && p.poster.sha ? { cle: '3d-' + k, plan: k, video: p.video, poster: p.poster, fond: p.fond || '#E6E6E8', legende, format: '9:16', source: '3d' } : null;
  }).filter(Boolean);
}
// Les films en contexte (Iris) : une scène du studio qui vit, sur sa photo (la photo reste dessous)
function filmVivant(img) {
  const f = img && img.film;
  return f && f.etat === 'pret' && f.video && f.video.sha && f.video.chemin && img.chemin && img.sha
    ? { cle: 'vivant-' + img.sha, plan: 'vivant', place: (img.studio || {}).place || null, video: f.video, poster: img, fond: null, legende: (img.studio || {}).legende || '', source: 'studio' } : null;
}
function filmsVivants(b) { return ((b && b.images) || []).filter((i) => i && i.garde !== false && i.role !== 'ecarte').map(filmVivant).filter(Boolean); }
function filmsDe(b, date) { b = duJour(b, date); return films3d(b).concat(filmsVivants(b)); }
// Les vidéos que la page montre (ce que la publication met en ligne)
function videosPubliees(b, date) {
  const vues = new Map();
  filmsDe(b, date).forEach((f) => vues.set(f.video.sha, f.video));
  return Array.from(vues.values());
}
const SVG_LIRE = '<svg class="icone-lire" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';
const SVG_PAUSE = '<svg class="icone-pause" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" fill="currentColor"/></svg>';
// Une vidéo de la page : sans le son, en boucle, chargée à l'approche par le programme de la page (jamais lue seule
// quand le visiteur demande moins d'animations) ; son affiche s'affiche d'abord ; un bouton la met en pause
function filmHtml(ctx, f, o) {
  o = o || {};
  const src = ctx.urlVideo ? ctx.urlVideo(f.video) : '';
  if (!src) return '';
  // (posé sur sa photo : sans affiche, la photo dessous garde son texte et ses tailles, le film s'y fond quand il est lu)
  if (o.surImage) {
    return '<div class="film film-fond' + (o.classe ? ' ' + o.classe : '') + '"><video muted loop playsinline preload="none" disablepictureinpicture disableremoteplayback data-src="' + esc(src) + '" aria-hidden="true"></video>' +
      '<button type="button" class="film-bouton" data-film-bouton aria-label="Lire la vidéo" hidden>' + SVG_LIRE + SVG_PAUSE + '</button></div>';
  }
  return '<div class="film' + (o.classe ? ' ' + o.classe : '') + '" style="--film-fond:' + esc(f.fond || 'transparent') + '"><video muted loop playsinline preload="none" disablepictureinpicture disableremoteplayback poster="' + esc(urlImg(ctx, f.poster, o.w || 1080)) + '" data-src="' + esc(src) + '" aria-label="' + esc(o.alt || f.legende || '') + '"></video>' +
    '<button type="button" class="film-bouton" data-film-bouton aria-label="Lire la vidéo" hidden>' + SVG_LIRE + SVG_PAUSE + '</button></div>';
}
function urlImg(ctx, img, w) { return ctx.urlImage(img, w); }
function srcset(ctx, img, max) {
  if (ctx.mode !== 'live') return '';
  const lim = Math.min(max || 1920, img.largeur || 1920);
  const ws = LARGEURS.filter((w) => w <= lim + 1);
  if (!ws.length) ws.push(LARGEURS[0]);
  return ws.map((w) => urlImg(ctx, img, w) + ' ' + w + 'w').join(', ');
}
function image(ctx, img, o) {
  o = o || {};
  const ss = srcset(ctx, img, o.max);
  const dims = img.largeur && img.hauteur ? ' width="' + img.largeur + '" height="' + img.hauteur + '"' : '';
  return '<img src="' + esc(urlImg(ctx, img, o.w || 1080)) + '"' + (ss ? ' srcset="' + esc(ss) + '" sizes="' + esc(o.sizes || '(max-width: 900px) 100vw, 50vw') + '"' : '') + dims +
    ' alt="' + esc(o.alt != null ? o.alt : (img.alt || '')) + '"' + (o.prioritaire ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"') + '>';
}
const packshot = (img) => (img && img.fond_blanc ? ' packshot' : '');

// Les données de la page pour le programme de la vitrine
function donnees(b, ctx, imgs) {
  if (K.estMaison(b)) return donneesMaison(b, ctx);
  const c = b.contenu || {}, o = b.offre || {}, r = K.reglagesDe(b), liv = K.datesLivraison(o, r);
  // (l'image d'une couleur : sa vue du plateau quand elle en a une, sinon la photo du fournisseur)
  const indexDe = (v) => { const p = imgs.findIndex((i) => i.plateau && i.plateau.valeur && nettoie(i.plateau.valeur) === nettoie(v.nom)); if (p >= 0) return p; const k = v.image ? imgs.findIndex((i) => i.sha === v.image) : -1; return k >= 0 ? k : undefined; };
  const vars = K.variantesVendues(b).map((x) => ({
    o: nettoie(x.option), v: x.valeurs.slice(0, 12).map((v) => ({ n: nettoie(v.nom), h: DA.hex(v.couleur) || undefined, i: indexDe(v) }))
  }));
  const l = o.livraison || {};
  return {
    s: ctx.maison ? ctx.maison.slug : b.slug, pr: ctx.maison ? b.slug : undefined, n: (b.marque || {}).nom || b.nom, api: ctx.api, ap: ctx.mode === 'apercu', v: ctx.mode === 'apercu' || !!ctx.ventes, t: !!ctx.test, base: ctx.base, pg: ctx.page || 'accueil',
    p: { nom: nettoie(c.titre_produit || (b.produit || {}).nom_generique || b.nom), img: reellesDe(b, imgs)[0] ? urlImg(ctx, reellesDe(b, imgs)[0], 256) : '' },
    var: vars, lots: K.lots(o).map((x) => ({ q: x.quantite, total: x.total, unit: x.unitaire, eco: x.economie, remise: x.remise })),
    liv: { g: !!l.gratuite, prix: K.arrondi(l.prix || 0), seuil: K.arrondi(l.seuil_gratuite || 0), min: liv.jours_min, max: liv.jours_max, pr: r.preparation_jours },
    imgs: imgs.map((i) => urlImg(ctx, i, 256)), mv: ctx.urlMv || null, mo: ctx.urlMo || null,
    rup: rupturesDe(b)
  };
}
// Les variantes que le fournisseur n'a plus (veille de Sami) : elles restent visibles, mais ne se commandent pas
function rupturesDe(b) { try { return require('../equipe/appro').ruptures(b); } catch (e) { return []; } }
// Tout est en rupture ? (alors la page le dit, et Google aussi)
function toutEnRupture(b) {
  const rup = rupturesDe(b);
  if (!rup.length) return false;
  try { const combis = require('../equipe/appro').combinaisons(b); return combis.length > 0 && combis.every((x) => rup.indexOf(x.cle) >= 0); } catch (e) { return false; }
}

/* ── le logo choisi (dessiné par Clémence), s'il existe ── */
function logoDe(b) {
  const id = b.identite || {}, l = (id.logos || [])[Number(id.choisi) || 0];
  return l && l.fichiers && (l.fichiers.mot || l.fichiers.horizontal) ? l : null;
}
// La vitrine ne montre qu'un logo validé (relu et accepté) : un logo raté abîme toute la boutique, alors qu'un nom de
// marque bien composé dans la police de la charte fait toujours propre. En attendant, c'est le nom qui s'affiche.
function logoVitrine(b) { const l = logoDe(b); return l && l.valide === true ? l : null; }
// Les fichiers du logo que la boutique publie : ceux du logo validé, sans les planches de présentation (lourdes, et
// faites pour Louis, pas pour les clients)
function fichiersPublies(b) { const l = logoVitrine(b); return l ? Object.entries(l.fichiers || {}).filter(([k]) => !/^planche/.test(k)).map(([, ch]) => ch) : []; }
function imgLogo(b, ctx, version, haut) {
  const l = logoVitrine(b);
  if (!l || !ctx.urlMarque) return '';
  const v = l.fichiers[version] ? version : 'mot';
  const u = l.fichiers[v] && ctx.urlMarque(l.fichiers[v]);
  if (!u) return '';
  const d = (l.dims || {})[v] || [4, 1];
  return '<img class="logo-img" src="' + esc(u) + '" width="' + Math.max(1, Math.round(haut * d[0] / d[1])) + '" height="' + haut + '" alt="' + t((b.marque || {}).nom || b.nom) + '">';
}

/* ── l'habillage commun ── */
// (les autres pièces de la maison, pour ses couleurs ; une page dont une lampe s'allume garde le choix du visiteur)
const voisins = (b, ctx) => (ctx.maison ? ctx.maison.produits : ctx.produits) || [];
const allumableMaison = (ctx) => ((ctx.maison ? ctx.maison.produits : ctx.produits) || []).some((p) => S.allumable(p));
function entetePage(b, ctx, o) {
  const m = b.marque || {}, c = b.contenu || {}, da = b.da || {};
  const p = (da.palette) || DA.palette({ direction: da.direction });
  const nom = m.nom || b.nom;
  const titre = o.titreComplet ? o.titreComplet : o.titre ? o.titre + ' | ' + nom : ((c.seo || {}).titre || ((c.titre_produit || nom) + ' | ' + nom));
  const desc = o.description || (c.seo || {}).description || c.accroche || '';
  const canon = ctx.origine + ctx.base + (o.page && o.page !== 'accueil' ? o.page + '/' : '');
  const lettre = esc((nom || '?').trim().charAt(0).toUpperCase());
  const favicon = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="' + p.btn + '"/><text x="32" y="43" font-family="Georgia,serif" font-size="34" font-weight="700" text-anchor="middle" fill="' + p.sur_btn + '">' + lettre + '</text></svg>');
  const lg = logoVitrine(b);
  const icone = lg && lg.fichiers.monogramme && ctx.urlMarque ? ctx.urlMarque(lg.fichiers.monogramme) : null;
  const polices = DA.polices(da);
  const ff = polices.map((x) => '@font-face{font-family:"' + x.famille + '";src:url(' + ctx.urlPolice(x.fichier) + ') format("woff2");font-weight:' + x.poids + ';font-display:swap' + (x.etirement ? ';font-stretch:' + x.etirement : '') + '}').join('');
  const ogImg = o.imageAbsolue || (o.image ? ctx.urlImageAbsolue(o.image) : null);
  return '<!doctype html><html lang="fr" class="' + DA.classes(da) + (o.surImage ? ' sur-image' : '') + (ctx.maison && !allumableMaison(ctx) && !S.allumable(b) ? '' : S.allumable(b) || allumableMaison(ctx) ? ' s-lumiere' : '') + '" style="' + esc(DA.variables(da) + ';' + S.variables(b, voisins(b, ctx))) + '"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    '<title>' + t(titre) + '</title><meta name="description" content="' + t(court(desc, 160)) + '">' +
    (o.indexable === false || ctx.mode === 'apercu' ? '<meta name="robots" content="noindex">' : '<link rel="canonical" href="' + esc(canon) + '">') +
    '<meta name="theme-color" content="' + esc(p.fond) + '"><link rel="icon" ' + (icone ? 'type="image/svg+xml" href="' + esc(icone) + '"' : 'href="' + favicon + '"') + '>' +
    '<meta property="og:type" content="' + (o.page === 'accueil' && !o.site ? 'product' : 'website') + '"><meta property="og:title" content="' + t(titre) + '"><meta property="og:description" content="' + t(court(desc, 200)) + '"><meta property="og:site_name" content="' + t(nom) + '"><meta property="og:locale" content="fr_FR">' +
    (ogImg ? '<meta property="og:image" content="' + esc(ogImg) + '"><meta name="twitter:card" content="summary_large_image">' : '') +
    polices.map((x) => '<link rel="preload" as="font" type="font/woff2" href="' + esc(ctx.urlPolice(x.fichier)) + '" crossorigin>').join('') +
    (o.preload || '') + '<style>' + ff + cssPour({ maison: !!(ctx.estMaison || ctx.maison || K.estMaison(b) || K.dansMaison(b)), architecture: DA.plan(da) === 'architecture' }) + '</style>' + (o.jsonld ? '<script type="application/ld+json">' + JSON.stringify(o.jsonld).replace(/</g, '\\u003c') + '</script>' : '') + '</head><body>';
}
// Les pages communes d'une maison : un produit de la maison renvoie aux siennes (l'aide, le légal, le panier)
const COMMUNES = new Set(['merci', 'suivi', 'contact', 'retractation', 'avis', 'livraison-retours', 'cgv', 'mentions-legales', 'confidentialite']);
function lien(ctx, page, ancre) {
  const p = page || 'accueil';
  if (ctx.maison && (p === 'maison' || (COMMUNES.has(p) && ctx.mode === 'live'))) {
    return 'href="' + esc(ctx.mode === 'live' ? ctx.maison.base + (p === 'maison' ? '' : p + '/') + (ancre ? '#' + ancre : '') : '#') + '"';
  }
  const href = p === 'accueil' ? (ctx.page === 'accueil' && ancre ? '#' + ancre : ctx.base + (ancre ? '#' + ancre : '')) : ctx.base + p + '/' + (ancre ? '#' + ancre : '');
  return 'href="' + esc(href) + '"' + (ctx.mode === 'apercu' && !(p === 'accueil' && ctx.page === 'accueil' && ancre) ? ' data-page="' + p + '"' + (ancre ? ' data-ancre="' + esc(ancre) + '"' : '') : '');
}
function annonce(b, ctx) {
  const o = b.offre || {}, l = o.livraison || {}, r = K.reglagesDe(b);
  const items = [];
  if (l.gratuite) items.push(['camion', 'Livraison offerte']);
  else if (Number(l.seuil_gratuite) > 0) items.push(['camion', 'Livraison offerte dès ' + eurDe(b.da, l.seuil_gratuite)]);
  else items.push(['camion', 'Livraison suivie']);
  items.push(['retour', r.retours_jours + ' jours pour changer d\'avis']);
  items.push(['cadenas', 'Paiement sécurisé']);
  // une ligne fixe : sur téléphone, la première information seulement (rien ne défile)
  return (ctx.test && ctx.mode === 'live' ? '<div class="test">Boutique en test : paiement avec une carte de test, rien n\'est débité.</div>' : '') +
    '<div class="annonce" role="region" aria-label="Informations"><div class="cadre annonce-in">' + items.map((x, k) => '<span' + (k ? ' class="annonce-plus"' : '') + '>' + I.svg(x[0]) + esc(x[1]) + '</span>').join('') + '</div></div>';
}
function tete(b, ctx) {
  // (une maison, ses pages et ses pièces : l'en-tête de la maison, son menu et son panier)
  if (ctx.estMaison || ctx.maison || K.estMaison(b)) return M().teteMaison(b, ctx);
  const nom = (b.marque || {}).nom || b.nom;
  const logo = imgLogo(b, ctx, (logoVitrine(b) || {}).symbole ? 'horizontal' : 'mot', 28);
  const liens = '<a ' + lien(ctx, 'accueil', 'produit') + '>Le produit</a>' + ((b.guides || []).some((g) => g && g.slug) ? '<a ' + lien(ctx, 'guides') + '>Guides</a>' : '') + '<a ' + lien(ctx, 'accueil', 'faq') + '>Questions</a><a ' + lien(ctx, 'suivi') + '>Suivi de commande</a><a ' + lien(ctx, 'contact') + '>Contact</a>';
  return '<a class="sauter" href="#contenu">Aller au contenu</a>' + annonce(b, ctx) +
    '<header class="tete"><div class="s-cadre s-tete-in"><details class="s-menu"><summary><i aria-hidden="true"></i>Menu</summary><nav aria-label="Menu">' + liens + '</nav></details><a class="marque-nom' + (logo ? ' a-logo' : '') + '" ' + lien(ctx, 'accueil') + ' aria-label="' + t(nom) + ', accueil">' + (logo || t(nom)) + '</a>' +
    '<nav class="s-nav nav" aria-label="Navigation">' + liens + '</nav>' +
    '<button class="s-panier bouton-panier" type="button" data-ouvrir-panier aria-label="Ouvrir le panier">Panier<span class="compte" aria-live="polite">0</span></button></div></header>';
}
function pied(b, ctx) {
  if (ctx.estMaison || ctx.maison || K.estMaison(b)) return M().piedMaison(b, ctx);
  const gs = (b.guides || []).filter((g) => g && g.slug).slice(0, 4);
  return piedScene(b, ctx, gs.length ? '<div><p class="s-pied-t">Guides</p><ul>' + gs.map((g) => '<li><a ' + lien(ctx, 'guides/' + g.slug) + '>' + t(g.titre) + '</a></li>').join('') + '</ul></div>' : '', lien(ctx, 'accueil', 'faq'));
}
// Le pied, le même pour toutes : la phrase de la marque, ses colonnes, puis son nom en très grand, posé au bord de la page
function piedScene(b, ctx, colonne, lienFaq) {
  const m = b.marque || {}, nom = m.nom || b.nom, v = L.vendeur(ctx.vendeur), lg = logoVitrine(b), f = (lg && lg.fichiers) || {};
  const mot = f.mot_inverse || f.mot, img = mot && ctx.urlMarque ? ctx.urlMarque(mot) : '', d = (lg && lg.dims && (lg.dims.mot_inverse || lg.dims.mot)) || [4, 1];
  const lettres = Math.max(4, Math.min(22, String(nettoie(nom)).length));
  return '<footer class="pied s-pied"><div class="s-cadre"><div class="s-pied-grille" style="--n:' + (colonne ? 3 : 2) + '"><div><p class="s-pied-slogan">' + t(m.slogan || (b.contenu || {}).accroche || ((b.contenu || {}).hero || {}).texte || '') + '</p></div>' + colonne +
    '<div><p class="s-pied-t">Aide</p><ul><li><a ' + lien(ctx, 'suivi') + '>Suivi de commande</a></li><li><a ' + lien(ctx, 'livraison-retours') + '>Livraison et retours</a></li><li><a ' + lien(ctx, 'retractation') + '>Renoncer au contrat ici</a></li><li><a ' + lienFaq + '>Questions fréquentes</a></li><li><a ' + lien(ctx, 'contact') + '>Contact</a></li></ul></div>' +
    '<div><p class="s-pied-t">Informations</p><ul><li><a ' + lien(ctx, 'cgv') + '>Conditions de vente</a></li><li><a ' + lien(ctx, 'mentions-legales') + '>Mentions légales</a></li><li><a ' + lien(ctx, 'confidentialite') + '>Confidentialité</a></li><li><a ' + lien(ctx, 'avis') + '>Avis clients</a></li></ul></div></div>' +
    '<span class="s-pied-nom' + (img ? ' logo' + (f.mot_inverse ? '' : ' a-inverser') : '') + '" aria-hidden="true" style="--l:' + lettres + '">' + (img ? '<img src="' + esc(img) + '" width="' + Math.max(1, Math.round(300 * d[0] / d[1])) + '" height="300" alt="" loading="lazy">' : t(nom)) + '</span>' +
    '<div class="s-pied-bas"><span>© ' + ctx.date.getFullYear() + ' ' + t(nom) + '</span><span>Paiement sécurisé par Stripe : carte bancaire, Apple Pay, Google Pay</span><span>Prix en euros TTC' + (v.franchise ? ', ' + L.FRANCHISE_COURTE : '') + '</span></div></div></footer>';
}
function panier(b, ctx) {
  const o = (ctx.maison && ctx.maison.offre) || b.offre || {}, l = o.livraison || {};
  return '<div class="panier" id="panier" hidden role="dialog" aria-modal="true" aria-label="Votre panier"><div class="panier-voile" data-fermer></div><aside class="panier-tiroir">' +
    '<div class="panier-tete"><h2>Votre panier</h2><button type="button" data-fermer aria-label="Fermer le panier">' + I.svg('fermer') + '</button></div>' +
    (!l.gratuite && Number(l.seuil_gratuite) > 0 ? '<div class="progression" hidden><span class="progression-txt"></span><div class="progression-barre"><i></i></div></div>' : '') +
    '<ul class="panier-lignes"></ul>' + (ctx.estMaison || ctx.maison || K.estMaison(b) ? M().avecPanier(b, ctx) : '') + '<div class="panier-vide"><p>Votre panier est vide.</p><button class="btn btn-second" type="button" data-fermer>Continuer</button></div>' +
    '<div class="panier-pied"><div class="panier-total"><span>Sous-total</span><span data-sous-total>0,00 €</span></div><p class="panier-note"></p>' +
    '<button class="btn btn-principal" type="button" data-commander>Commander</button>' +
    '<p class="panier-cgv">En commandant, vous acceptez nos <a ' + lien(ctx, 'cgv') + '>conditions de vente</a>.</p>' +
    '<p class="panier-securite">' + I.svg('cadenas') + 'Paiement sécurisé par Stripe</p><p class="panier-erreur" hidden role="alert"></p></div></aside></div>';
}
function finPage(b, ctx, D) {
  return panier(b, ctx) + '<script type="application/json" id="cpt">' + JSON.stringify(D).replace(/</g, '\\u003c') + '</script><script src="' + esc(ctx.urlJs) + '" defer></script></body></html>';
}

// Le produit en 3D : la vue (l'image du premier packshot, un bouton qui charge le modèle) et sa vignette
function vue3d(b, ctx, imgs, titre) {
  const m = b.modele3d || {}, w = m.web || {};
  if (m.etat !== 'pret' || !w.glb || !ctx.urlModele3d || !ctx.urlMv || imgs.length < 1) return null;
  // la vue 3D prend la place du premier packshot (son affiche) ; sans packshot gardé, elle vient en deuxième
  const k = imgs.findIndex((i) => i.rendu3d), poster = k >= 0 ? imgs[k] : imgs[0];
  const glb = ctx.urlModele3d(w.glb, 'glb'), usdz = w.usdz ? ctx.urlModele3d(w.usdz, 'usdz') : '';
  if (!glb) return null;
  return {
    k, vue: '<figure class="vue vue-3d" data-glb="' + esc(glb) + '"' + (usdz ? ' data-usdz="' + esc(usdz) + '"' : '') + (k >= 0 ? '' : ' data-decale="1"') + ' data-alt="' + esc(titre + ' en 3D') + '">' + image(ctx, poster, { sizes: '(max-width: 900px) 100vw, 56vw', alt: titre + ' en 3D' }) +
      '<button type="button" class="ouvrir-3d"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3L18.7 8 12 11.7 5.3 8 12 4.3ZM5 9.7l6 3.3v6.6l-6-3.3V9.7Zm8 9.9V13l6-3.3v6.6l-6 3.3Z" fill="currentColor"/></svg>Voir en 3D</button></figure>',
    vignette: '<button type="button" class="vignette vignette-3d" aria-label="Le produit en 3D" aria-current="false">' + image(ctx, poster, { w: 256, max: 256, sizes: '72px', alt: '' }) + '<span>3D</span></button>'
  };
}

/* ── la fiche produit (l'accueil d'une boutique d'un seul produit, la page d'une pièce) : vitrine/fiche.js ── */
const accueil = (b, ctx) => FI().accueil(b, ctx);
// Les faits de la boutique, que le code connaît et qu'aucun texte ne peut contredire
function faits(b) {
  const o = b.offre || {}, r = K.reglagesDe(b), d = K.datesLivraison(o, r);
  return { retours: Number(r.retours_jours) || 14, jmin: d.jours_min, jmax: d.jours_max, prise: K.priseUnique(b) };
}
const MOTS_RETOUR = /changer d.avis|retourn|renvo|\bretours?\b|satisfait|essai|r[ée]tract/i;
const MOTS_LIVRAISON = /livr[ée]|livraison|exp[ée]di|re[çc]evoir|recevez|re[çc]u\b|arriv|\bd[ée]lai/i;
const CHOIX_PRISE = /quelle prise|choisi\w*\s+(?:la |votre |une )?prise|prise\s+(?:EU|US|UK|AU|europ[ée]enne|am[ée]ricaine|anglaise|britannique|fran[çc]aise)\b/i;
// Une phrase contredit-elle les faits ? (un autre délai de retour, une livraison plus rapide ou plus lente que la vraie,
// un choix de prise alors qu'une seule est vendue)
function contredit(p, F) {
  const jours = Array.from(String(p).matchAll(/(\d{1,3})\s*(?:jours?\b|j\b)/gi)).map((m) => Number(m[1]));
  if (jours.length && MOTS_RETOUR.test(p)) { if (jours.some((n) => n !== F.retours)) return true; }
  else if (jours.length && /rembours/i.test(p)) { if (jours.some((n) => n !== F.retours && n !== 14)) return true; }
  else if (jours.length && MOTS_LIVRAISON.test(p) && jours.some((n) => n < F.jmin || n > F.jmax)) return true;
  if (MOTS_LIVRAISON.test(p) && /\b(?:24|48|72)\s?h(?:eures?)?\b|\bexpress\b|en un jour|le lendemain/i.test(p) && F.jmax > 3) return true;
  if (F.prise && CHOIX_PRISE.test(p)) return true;
  return false;
}
// Le texte sans ses phrases fausses (« » s'il n'en reste rien)
function fiable(x, F) {
  const s = nettoie(x == null ? '' : x).trim();
  if (!s) return '';
  return s.split(/(?<=[.!?])\s+(?=\S)/).filter((p) => !contredit(p, F)).join(' ').trim();
}
function nomCourt(c, pr) { return court(nettoie(c.nom_court || pr.nom_court || 'produit'), 28); }
function paragraphes(s) { return String(s || '').split(/\n{2,}/).map((x) => t(x).replace(/\n/g, '<br>')).join('</p><p>'); }
// La sécurité du produit (règlement (UE) 2023/988, article 19) : le fabricant, la personne responsable dans l'Union
// quand il est établi ailleurs, la référence du produit, les avertissements. On n'affiche que ce qui a été renseigné.
function securiteHtml(s) {
  if (!s) return null;
  const qui = (x) => [x.nom, x.adresse, x.email].filter(Boolean).map(t).join(', ');
  const lignes = [];
  if (s.fabricant.nom || s.fabricant.adresse || s.fabricant.email) lignes.push('<dt>Fabricant</dt><dd>' + qui(s.fabricant) + '</dd>');
  if (s.hors_ue && (s.responsable.nom || s.responsable.adresse || s.responsable.email)) lignes.push('<dt>Personne responsable dans l\'Union européenne</dt><dd>' + qui(s.responsable) + '</dd>');
  if (s.reference) lignes.push('<dt>Référence du produit</dt><dd>' + t(s.reference) + '</dd>');
  if (!lignes.length && !s.avertissements) return null;
  return ['Sécurité du produit', (lignes.length ? '<dl class="specs">' + lignes.join('') + '</dl>' : '') + (s.avertissements ? '<p' + (lignes.length ? ' style="margin-top:14px"' : '') + '><strong>Avertissements et consignes de sécurité :</strong><br>' + paragraphes(s.avertissements) + '</p>' : '')];
}
function texteLivraison(o) {
  const l = (o && o.livraison) || {};
  if (l.gratuite) return 'Livraison offerte.';
  if (Number(l.seuil_gratuite) > 0) return 'Livraison ' + eur(l.prix) + ', offerte dès ' + eur(l.seuil_gratuite) + '.';
  return 'Livraison ' + eur(l.prix || 0) + '.';
}
// La FAQ : les questions du produit (écrites par Basile), puis celles que le code écrit avec les vrais chiffres
function faqComplete(b, ctx) {
  const o = b.offre || {}, r = K.reglagesDe(b), d = K.datesLivraison(o, r);
  const produit = (b.contenu || {}).faq || [];
  const exclus = /(quand|délai|delai|combien de temps).{0,40}(recevoir|livr|arriv|exp[ée]di)|\blivraison|\bexp[ée]di|\bretour|\brembours|\bpaiement|\bpayer\b|\bsuivre (ma|la|mon) |\bsuivi de (commande|colis)|\bcolis\b/i;
  const F = faits(b);
  const propres = produit.filter((x) => x && x.q && x.r && !exclus.test(x.q) && !contredit(x.q, F)).map((x) => ({ q: x.q, r: fiable(x.r, F) })).filter((x) => x.r).slice(0, 6);
  return propres.concat([
    { q: 'Quand vais-je recevoir ma commande ?', r: 'Comptez ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés entre la commande et la livraison. ' + texteLivraison(o) + ' Vous recevez un numéro de suivi dès l\'expédition.' },
    { q: 'Et si le produit ne me convient pas ?', r: 'Vous avez ' + r.retours_jours + ' jours après réception pour changer d\'avis : le lien Renoncer au contrat ici, en bas de chaque page, suffit (ou écrivez-nous avec votre numéro de commande). Nous vous indiquons comment renvoyer le produit et vous remboursons sous 14 jours.' },
    { q: 'Le paiement est-il sécurisé ?', r: 'Oui. Le paiement se fait sur la page sécurisée de Stripe, par carte bancaire, Apple Pay ou Google Pay. Nous ne voyons jamais vos données bancaires.' },
    { q: 'Comment suivre ma commande ?', r: 'Avec votre email et votre numéro de commande, sur la page Suivi de commande, ou avec le lien du transporteur envoyé à l\'expédition.' }
  ]);
}
function produitJsonLd(b, ctx, imgs, titre, lotsP) {
  const o = b.offre || {}, r = K.reglagesDe(b), d = K.datesLivraison(o, r), l = o.livraison || {};
  const frais = l.gratuite ? 0 : K.arrondi(l.prix || 0);
  const av = ctx.avis && ctx.avis.n > 0 ? ctx.avis : null;
  return Object.assign(av ? {
    aggregateRating: { '@type': 'AggregateRating', ratingValue: av.moyenne, bestRating: 5, worstRating: 1, reviewCount: av.n },
    review: av.liste.slice(0, 5).map((a) => ({ '@type': 'Review', author: { '@type': 'Person', name: nettoie(a.auteur) }, datePublished: String(a.publie_le || '').slice(0, 10), reviewRating: { '@type': 'Rating', ratingValue: a.note, bestRating: 5, worstRating: 1 }, reviewBody: nettoie(a.texte || '') || undefined }))
  } : {}, {
    '@context': 'https://schema.org', '@type': 'Product', name: titre, description: nettoie((b.contenu || {}).accroche || (b.contenu || {}).description || ''),
    image: reellesDe(b, imgs).filter((i) => !i.genere).concat(reellesDe(b, imgs).filter((i) => i.genere)).slice(0, 6).map((i) => ctx.urlImageAbsolue(i)), sku: b.slug, brand: { '@type': 'Brand', name: (b.marque || {}).nom || b.nom },
    offers: {
      '@type': 'Offer', url: ctx.origine + ctx.base, priceCurrency: 'EUR', price: lotsP[0].total.toFixed(2), itemCondition: 'https://schema.org/NewCondition',
      availability: !ctx.ventes ? 'https://schema.org/PreOrder' : toutEnRupture(b) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: frais, currency: 'EUR' }, shippingDestination: r.pays.map((p) => ({ '@type': 'DefinedRegion', addressCountry: p })), deliveryTime: { '@type': 'ShippingDeliveryTime', handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: r.preparation_jours, unitCode: 'DAY' }, transitTime: { '@type': 'QuantitativeValue', minValue: d.jours_min - r.preparation_jours, maxValue: d.jours_max - r.preparation_jours, unitCode: 'DAY' } } },
      hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: r.pays[0], returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: r.retours_jours, returnMethod: 'https://schema.org/ReturnByMail', returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility' }
    }
  });
}

/* ── les avis des clients (un par commande : achat vérifié) ── */
const jourAvis = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
function etoiles(note, grandes) {
  const n = Math.max(0, Math.min(5, Math.round(Number(note) || 0)));
  return '<span class="etoiles' + (grandes ? ' grandes' : '') + '" role="img" aria-label="' + esc(String(note).replace('.', ',')) + ' sur 5">' + '★'.repeat(n) + '<span class="vides">' + '★'.repeat(5 - n) + '</span></span>';
}
function carteAvis(a, nom) {
  return '<article class="avis-carte"><header>' + etoiles(a.note) + '<strong>' + t(a.auteur) + '</strong><span class="avis-verifie">' + I.svg('check') + 'Achat vérifié</span></header>' +
    (a.texte ? '<p class="avis-texte">' + paragraphes(a.texte) + '</p>' : '') +
    '<p class="avis-dates">Publié le ' + jourAvis(a.publie_le) + (a.modifie_le ? ', modifié le ' + jourAvis(a.modifie_le) : '') + (a.experience_le ? ', ' + (a.experience === 'commande' ? 'commande du ' : 'commande reçue le ') + jourAvis(a.experience_le) : '') + '</p>' +
    (a.reponse ? '<div class="avis-reponse"><b>Réponse de ' + t(nom) + '</b>' + (a.reponse_le ? '<span>, ' + jourAvis(a.reponse_le) + '</span>' : '') + '<p>' + paragraphes(a.reponse) + '</p></div>' : '') + '</article>';
}
// La page des avis : le formulaire du client (ouvert par son lien personnel), tous les avis publiés, et la rubrique
// « Comment fonctionnent nos avis » que le Code de la consommation demande (articles L. 111-7-2 et D. 111-17)
function avis(b, ctx) {
  const nom = (b.marque || {}).nom || b.nom, av = ctx.avis && ctx.avis.n > 0 ? ctx.avis : null;
  const M = require('../avis').MOTIFS;
  return pageSimple(b, ctx, 'avis', '<h1>Avis clients</h1>' +
    '<div data-avis hidden><div class="encadre"><p><strong>Votre avis</strong><br><span data-avis-info>Chargement…</span></p></div>' +
    '<form class="formulaire" hidden novalidate><fieldset class="note-choix"><legend>Votre note</legend>' + [1, 2, 3, 4, 5].map((k) => '<label><input type="radio" name="note" value="' + k + '"><span class="e" aria-hidden="true">★</span><span class="sr">' + k + ' étoile' + (k > 1 ? 's' : '') + ' sur 5</span></label>').join('') + '</fieldset>' +
    '<div class="champ"><label for="texte">Votre avis (facultatif)</label><textarea id="texte" name="texte" maxlength="1500" placeholder="Ce qui vous a plu, ce qui pourrait être mieux."></textarea></div>' +
    '<div class="champ"><label for="auteur">Nom affiché avec votre avis</label><input id="auteur" name="auteur" type="text" maxlength="40" autocomplete="off" aria-describedby="auteur-aide"><span class="aide" id="auteur-aide">Par défaut, votre prénom et l\'initiale de votre nom.</span></div>' +
    '<label class="case-ligne"><input type="checkbox" name="accepte"> <span>J\'accepte que mon avis soit publié sur cette boutique, avec ce nom.</span></label>' +
    '<div class="champ" style="position:absolute;left:-9999px" aria-hidden="true"><label for="site">Site</label><input id="site" name="site" type="text" tabindex="-1" autocomplete="off"></div>' +
    '<button class="btn btn-principal" type="submit">Publier mon avis</button></form>' +
    '<div data-sortie hidden role="status" aria-live="polite" tabindex="-1" style="margin-top:20px"></div></div>' +
    '<noscript><p class="message ko">Le formulaire d\'avis a besoin de JavaScript. Vous pouvez aussi nous écrire par la page <a ' + lien(ctx, 'contact') + '>Contact</a>.</p></noscript>' +
    (av ? '<p class="avis-resume">' + etoiles(av.moyenne, true) + '<b>' + String(av.moyenne).replace('.', ',') + ' sur 5</b><span>' + av.n + ' avis vérifié' + (av.n > 1 ? 's' : '') + '</span></p>' +
      '<p class="avis-regles">Avis classés du plus récent au plus ancien. Chacun vient d\'un client qui a commandé ici (achat vérifié par sa commande).</p>' +
      '<div class="avis-liste">' + av.liste.map((a) => carteAvis(a, nom)).join('') + '</div>'
      : '<p>Aucun avis n\'est encore publié. Les clients reçoivent, quelques jours après la livraison, un lien personnel pour donner le leur.</p>') +
    '<h2 id="regles">Comment fonctionnent nos avis</h2>' +
    '<p><strong>Qui peut donner un avis.</strong> Seuls les clients qui ont commandé sur cette boutique : quelques jours après la livraison, ils reçoivent par email un lien personnel, lié à leur commande. Un avis par commande. Nous n\'écrivons aucun avis nous-mêmes.</p>' +
    '<p><strong>Le contrôle.</strong> Chaque avis est rattaché à une commande payée (« achat vérifié »). Un contrôle automatique, le même quelle que soit la note, retient avant publication un avis qui contient un lien, des coordonnées ou un mot grossier : nous le lisons alors avant de le publier ou de le refuser. Les autres avis paraissent dès leur dépôt. Un avis négatif est publié comme les autres.</p>' +
    '<p><strong>Les motifs de refus ou de retrait.</strong> Un avis n\'est refusé ou retiré que s\'il contient : ' + Object.keys(M).filter((k) => k !== 'erreur').map((k) => esc(M[k])).join(' ; ') + ' ; ou s\'il a été déposé par erreur. Son auteur est prévenu par email, avec le motif, et peut le corriger.</p>' +
    '<p><strong>Le classement et les dates.</strong> Les avis sont classés du plus récent au plus ancien. Chacun porte sa date de publication, celle de sa dernière modification, et la date à laquelle la commande a été reçue.</p>' +
    '<p><strong>Modifier ou supprimer son avis.</strong> L\'auteur peut modifier son avis à tout moment avec son lien personnel, et le faire supprimer en nous écrivant par la page <a ' + lien(ctx, 'contact') + '>Contact</a>.</p>' +
    '<p><strong>Nos réponses.</strong> ' + t(nom) + ' peut répondre publiquement à un avis, et contacter son auteur par email au sujet de sa commande.</p>' +
    '<p><strong>Aucune contrepartie.</strong> Aucun cadeau, aucune remise, aucun avantage n\'est offert en échange d\'un avis.</p>' +
    '<p><strong>La durée.</strong> Un avis reste publié trois ans au plus après sa publication, puis il est retiré et n\'est plus conservé.</p>' +
    '<p><strong>Signaler un avis.</strong> Un doute sur un avis ? Écrivez-nous par la page <a ' + lien(ctx, 'contact') + '>Contact</a>, en expliquant pourquoi : nous vérifions.</p>',
    { description: av ? 'Les avis vérifiés des clients ' + deNom(nom) + ' : ' + String(av.moyenne).replace('.', ',') + ' sur 5, ' + av.n + ' avis.' : 'Les avis des clients ' + deNom(nom) + ', et comment ils sont recueillis.' });
}

/* ── les autres pages ── */
function pageSimple(b, ctx, page, corps, o) {
  o = o || {};
  const imgs = galerie(b);
  const D = donnees(b, ctx, imgs);
  return entetePage(b, ctx, { page, titre: o.titre || TITRES[page], description: o.description, jsonld: o.jsonld, indexable: !!ctx.ventes && ['merci', 'suivi', 'retractation'].indexOf(page) < 0, image: imgs[0] }) + tete(b, ctx) +
    '<main id="contenu" class="page' + (o.classe ? ' ' + o.classe : '') + '"><div class="cadre">' + corps + '</div></main>' + pied(b, ctx) + finPage(b, ctx, D);
}
function contexteLegal(b, ctx) {
  const r = K.reglagesDe(b);
  return { nom: (b.marque || {}).nom || b.nom, vendeur: ctx.vendeur, reglages: r, offre: b.offre || {}, livraison: K.datesLivraison(b.offre || {}, r), pays: r.pays.map((p) => K.PAYS[p] || p), date: ctx.date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), lien: (p) => lien(ctx, p), eur };
}
function merci(b, ctx) {
  const o = b.offre || {}, r = K.reglagesDe(b), d = K.datesLivraison(o, r);
  return pageSimple(b, ctx, 'merci', '<div data-merci><div class="grand-check">' + I.svg('check') + '</div><h1>Merci, votre commande est confirmée</h1><div data-recap><p>Récapitulatif en cours de chargement…</p></div>' +
    '<h2>Et maintenant ?</h2><ol class="frise"><li class="fait"><div><strong>Commande reçue</strong><br><span>Un email de confirmation part vers votre adresse.</span></div></li><li><div><strong>Préparation et expédition</strong><br><span>Vous recevez le numéro de suivi dès l\'expédition.</span></div></li><li><div><strong>Livraison</strong><br><span>' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés après la commande.</span></div></li></ol>' +
    '<p style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px"><a class="btn btn-principal" ' + lien(ctx, 'suivi') + '>Suivre ma commande</a><a class="btn btn-second" ' + lien(ctx, 'accueil') + '>Retour à la boutique</a></p>' +
    '<p style="margin-top:22px">Vous changez d\'avis ? Vous avez ' + r.retours_jours + ' jours après la réception : <a ' + lien(ctx, 'retractation') + '>Renoncer au contrat ici</a>.</p></div>');
}
function suivi(b, ctx) {
  return pageSimple(b, ctx, 'suivi', '<h1>Suivi de commande</h1><p>Entrez l\'email utilisé pour la commande et son numéro (dans l\'email de confirmation).</p>' +
    '<form class="formulaire" data-op="suivi" novalidate><div class="deux"><div class="champ"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div>' +
    '<div class="champ"><label for="numero">Numéro de commande</label><input id="numero" name="numero" type="text" placeholder="ex. ' + esc(K.prefixeCommande((b.marque || {}).nom || b.nom)) + '-1001" required></div></div>' +
    '<button class="btn btn-principal" type="submit">Voir ma commande</button></form><div data-sortie hidden style="margin-top:24px"></div>');
}
function contact(b, ctx) {
  const v = L.vendeur(ctx.vendeur), r = K.reglagesDe(b), email = r.email || v.email;
  return pageSimple(b, ctx, 'contact', '<h1>Contact</h1><p>Une question sur un produit, une commande, un retour ? Écrivez-nous : nous répondons par email, en général sous 48 heures ouvrées.' + (email ? ' Vous pouvez aussi écrire à <a href="mailto:' + esc(email) + '">' + esc(email) + '</a>.' : '') + '</p>' +
    '<form class="formulaire" data-op="contact" novalidate><div class="deux"><div class="champ"><label for="nom">Nom</label><input id="nom" name="nom" type="text" autocomplete="name" required></div><div class="champ"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div></div>' +
    '<div class="deux"><div class="champ"><label for="sujet">Sujet</label><select id="sujet" name="sujet"><option>Une question sur le produit</option><option>Ma commande</option><option>Un retour ou un remboursement</option><option>Autre chose</option></select></div><div class="champ"><label for="commande">Numéro de commande (si vous en avez un)</label><input id="commande" name="commande" type="text"></div></div>' +
    '<div class="champ"><label for="message">Message</label><textarea id="message" name="message" required></textarea></div><div class="champ" style="position:absolute;left:-9999px" aria-hidden="true"><label for="site">Site</label><input id="site" name="site" type="text" tabindex="-1" autocomplete="off"></div>' +
    '<button class="btn btn-principal" type="submit">Envoyer</button></form><div data-sortie hidden style="margin-top:20px"></div>');
}

// « Renoncer au contrat ici » (articles L. 221-21 et D. 221-5 du Code de la consommation) : le client donne ses nom et
// prénom, sa commande et l'email où recevoir l'accusé, vérifie, puis « Confirmer la rétractation ». L'accusé de réception
// part aussitôt par email (contenu, date et heure). Sans JavaScript, la page donne les autres moyens.
function retractation(b, ctx) {
  const v = L.vendeur(ctx.vendeur), r = K.reglagesDe(b), email = r.email || v.email;
  const ex = esc(K.prefixeCommande((b.marque || {}).nom || b.nom)) + '-1001';
  const autres = 'Vous pouvez aussi nous écrire' + (email ? ' à <a href="mailto:' + esc(email) + '">' + esc(email) + '</a> ou' : '') + ' par la page <a ' + lien(ctx, 'contact') + '>Contact</a>, ou utiliser le modèle de formulaire de la page <a ' + lien(ctx, 'livraison-retours') + '>Livraison et retours</a> (ce n\'est pas obligatoire).';
  return pageSimple(b, ctx, 'retractation', '<h1>Renoncer au contrat</h1>' +
    '<p>Vous avez changé d\'avis ? Vous pouvez vous rétracter ici, sans avoir à vous justifier, dans les <strong>' + r.retours_jours + ' jours</strong> qui suivent la réception de votre commande. Vous recevez aussitôt un accusé de réception par email.</p>' +
    '<noscript><p class="message ko">Ce formulaire a besoin de JavaScript. ' + autres + ' Indiquez vos nom et prénom et votre numéro de commande.</p></noscript>' +
    '<form class="formulaire" data-retractation novalidate>' +
    '<div class="deux"><div class="champ"><label for="nom">Nom et prénom</label><input id="nom" name="nom" type="text" autocomplete="name" required></div>' +
    '<div class="champ"><label for="numero">Numéro de commande</label><input id="numero" name="numero" type="text" placeholder="ex. ' + ex + '" aria-describedby="numero-aide" required><span class="aide" id="numero-aide">Il figure dans l\'email de confirmation de votre commande.</span></div></div>' +
    '<div class="champ"><label for="email">Email pour recevoir l\'accusé de réception</label><input id="email" name="email" type="email" autocomplete="email" required></div>' +
    '<div class="champ"><label for="message">Précisions (facultatif)</label><textarea class="court" id="message" name="message" placeholder="Par exemple, si vous ne renvoyez qu\'une partie de la commande."></textarea></div>' +
    '<div class="champ" style="position:absolute;left:-9999px" aria-hidden="true"><label for="site">Site</label><input id="site" name="site" type="text" tabindex="-1" autocomplete="off"></div>' +
    '<button class="btn btn-principal" type="submit">Continuer</button></form>' +
    '<section data-verifier hidden aria-labelledby="verifier-titre"><h2 id="verifier-titre" tabindex="-1">Vérifiez avant d\'envoyer</h2>' +
    '<div class="encadre"><p>Je renonce au contrat portant sur la commande <strong data-r="numero"></strong>.</p><p>Nom et prénom : <strong data-r="nom"></strong></p><p>Accusé de réception à : <strong data-r="email"></strong></p><p data-r-ligne="message">Précisions : <span data-r="message"></span></p></div>' +
    '<p class="actions-ligne"><button class="btn btn-principal" type="button" data-confirmer>Confirmer la rétractation</button><button class="btn btn-second" type="button" data-modifier>Modifier</button></p></section>' +
    '<div data-sortie hidden role="status" aria-live="polite" tabindex="-1" style="margin-top:20px"></div>' +
    '<h2>Ensuite</h2><p>Nous vous envoyons l\'adresse de retour. Vous renvoyez le produit au plus tard 14 jours après votre rétractation ; les frais de retour sont à votre charge, sauf produit défectueux ou erreur de notre part. Nous vous remboursons au plus tard 14 jours après avoir reçu votre rétractation, par le même moyen de paiement, et pouvons attendre d\'avoir reçu le produit ou la preuve de son expédition. Les conditions complètes sont à l\'article 7 des <a ' + lien(ctx, 'cgv') + '>conditions générales de vente</a>.</p>' +
    '<p>' + autres + '</p>', { description: 'Rétractez-vous en ligne et recevez aussitôt un accusé de réception par email.' });
}

/* ── les guides (Jeanne) ── */
function guidesIndex(b, ctx) {
  const gs = (b.guides || []).filter((g) => g && g.slug);
  const m = b.marque || {};
  return pageSimple(b, ctx, 'guides', '<nav class="fil" aria-label="Fil d\'Ariane"><a ' + lien(ctx, 'accueil') + '>' + t(m.nom || b.nom) + '</a><span>/</span><span>Guides</span></nav><h1>Nos guides</h1><p>Des réponses claires aux questions qu\'on se pose avant d\'acheter.</p>' +
    '<div class="guides-liste">' + gs.map((g) => '<a class="guide-ligne" ' + lien(ctx, 'guides/' + g.slug) + '><span class="guide-ligne-texte"><span class="titre-s">' + t(g.titre) + '</span><span class="guide-ligne-chapo">' + t(court(g.chapo || g.description || '', 220)) + '</span></span>' + I.svg('fleche') + '</a>').join('') + '</div>', { titre: 'Guides' });
}
function guide(b, ctx, g) {
  const m = b.marque || {}, c = b.contenu || {}, imgs = galerie(b), lotsP = K.lots(b.offre || {});
  const titreProduit = nettoie(c.titre_produit || (b.produit || {}).nom_generique || b.nom);
  const secs = (g.sections || []).filter((x) => x && x.titre);
  const sommaire = secs.length >= 4 ? '<nav class="sommaire" aria-label="Sommaire"><p>Au sommaire</p><ol>' + secs.map((x, k) => '<li><a href="#p' + (k + 1) + '">' + t(x.titre) + '</a></li>').join('') + '</ol></nav>' : '';
  const corps = secs.map((x, k) => '<h2 id="p' + (k + 1) + '">' + t(x.titre) + '</h2>' + (x.paragraphes || []).map((p) => '<p>' + t(p) + '</p>').join('') + ((x.liste || []).length ? '<ul>' + x.liste.map((l) => '<li>' + t(l) + '</li>').join('') + '</ul>' : '')).join('');
  const faq = (g.faq || []).length ? '<h2 id="questions">Questions fréquentes</h2><div class="faq-liste">' + g.faq.map((x) => '<details class="pli"><summary>' + t(x.q) + I.svg('bas') + '</summary><div class="pli-corps"><p>' + paragraphes(x.r) + '</p></div></details>').join('') + '</div>' : '';
  const encart = '<aside class="guide-produit">' + (imgs[0] ? '<figure' + (imgs[0].fond_blanc ? ' class="packshot"' : '') + '>' + image(ctx, imgs[0], { sizes: '(max-width: 700px) 100vw, 260px', w: 640, alt: '' }) + '</figure>' : '') + '<div><p class="guide-produit-marque">' + t(m.nom || b.nom) + '</p><p class="guide-produit-titre">' + t(titreProduit) + '</p><p>' + t(g.appel || c.accroche || '') + '</p>' +
    '<p class="prix"><span class="prix-actuel">' + eurDe(b.da, lotsP[0].total) + '</span></p><a class="btn btn-principal" ' + lien(ctx, 'accueil', 'produit') + '>Voir le produit</a></div></aside>';
  const autres = (b.guides || []).filter((x) => x && x.slug && x.slug !== g.slug).slice(0, 2);
  const html = '<nav class="fil" aria-label="Fil d\'Ariane"><a ' + lien(ctx, 'accueil') + '>' + t(m.nom || b.nom) + '</a><span>/</span><a ' + lien(ctx, 'guides') + '>Guides</a></nav>' +
    '<article class="guide"><h1>' + t(g.titre) + '</h1><p class="chapo">' + t(g.chapo) + '</p>' + sommaire + corps + faq + encart +
    (autres.length ? '<div class="guides-suite"><h2 class="guides-suite-titre">À lire aussi</h2>' + autres.map((x) => '<a ' + lien(ctx, 'guides/' + x.slug) + '>' + t(x.titre) + I.svg('fleche') + '</a>').join('') + '</div>' : '') + '</article>';
  const url = ctx.origine + ctx.base + 'guides/' + g.slug + '/';
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', headline: nettoie(g.titre), description: nettoie(g.description || g.chapo || ''), mainEntityOfPage: url, inLanguage: 'fr-FR', author: { '@type': 'Organization', name: m.nom || b.nom }, publisher: { '@type': 'Organization', name: m.nom || b.nom }, datePublished: g.le || undefined, image: imgs[0] ? [ctx.urlImageAbsolue(imgs[0])] : undefined },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: m.nom || b.nom, item: ctx.origine + ctx.base }, { '@type': 'ListItem', position: 2, name: 'Guides', item: ctx.origine + ctx.base + 'guides/' }, { '@type': 'ListItem', position: 3, name: nettoie(g.titre), item: url }] }
  ] };
  return pageSimple(b, ctx, 'guides/' + g.slug, html, { titre: g.titre, description: g.description, jsonld, classe: 'page-guide' });
}
// L'étiquette personnalisée 0 de Google Shopping : la campagne n'enchérit que sur les pièces dont la marge paie la pub
// (le verdict de la tour avec les hypothèses d'aujourd'hui) ; rien quand l'offre n'a pas encore son économie
function etiquettePub(b) {
  const e = E.actuelle((b || {}).offre || {});
  if (!e || !e.verdict) return null;
  return e.verdict === 'rentable' ? 'pub-oui' : e.verdict === 'serre' ? 'pub-serree' : 'pub-non';
}
// Le flux produits pour Google Merchant Center (Shopping) : un article par couleur quand le produit en a
function flux(b, ctx) {
  const c = b.contenu || {}, m = b.marque || {}, r = K.reglagesDe(b), o = b.offre || {}, l = o.livraison || {}, toutes = galerie(b), vraies = toutes.filter((i) => !i.genere), imgs = vraies.length ? vraies : toutes;
  const x = (v) => esc(nettoie(v));
  const url = ctx.origine + ctx.base, prix = K.lots(o)[0].total.toFixed(2) + ' EUR';
  const titre = court(nettoie(((b.dossier || {}).pub_google || {}).shopping && b.dossier.pub_google.shopping.titre_produit ? b.dossier.pub_google.shopping.titre_produit : (c.titre_produit || b.nom)), 150);
  const livr = r.pays.map((p) => '<g:shipping><g:country>' + p + '</g:country><g:price>' + (l.gratuite ? 0 : Number(l.prix || 0)).toFixed(2) + ' EUR</g:price></g:shipping>').join('');
  const opt = K.variantesVendues(b).filter((v) => (v.valeurs || []).length > 1);
  const couleurs = opt.length === 1 && /couleur|color|coloris|teinte/i.test(opt[0].option) ? opt[0].valeurs.slice(0, 12) : null;
  const propreCle = (v) => String(v == null ? '' : v).replace(/[|=]/g, ' ').replace(/\s+/g, ' ').trim();
  // (l'image principale : le vrai produit détouré, sur fond transparent, ce que Google Shopping préfère ; à défaut, sa vraie
  // photo. Les vues dans leur décor passent en images supplémentaires.)
  const detoures = S.detouresDe(b), detoureDe = (couleur) => (couleur ? detoures.find((d) => d.valeur && propreCle(d.valeur) === propreCle(couleur)) : S.detoure(b)) || null;
  const imageDe = (sha, couleur) => { const i = detoureDe(couleur) || imgs.find((y) => y.sha === sha) || imgs[0]; return i ? ctx.urlImageAbsolue(i) : ''; };
  const rup = rupturesDe(b), toutVide = toutEnRupture(b), pub = etiquettePub(b);
  const dispo = (couleur) => !!ctx.ventes && !toutVide && !(couleur && couleurs && rup.indexOf(propreCle(opt[0].option) + '=' + propreCle(couleur)) >= 0);
  const article = (id, couleur, sha) => '<item><g:id>' + x(id) + '</g:id><g:title>' + x(titre + (couleur ? ', ' + couleur : '')) + '</g:title><g:description>' + x(court([c.accroche, c.description].filter(Boolean).join(' '), 4900)) + '</g:description>' +
    '<g:link>' + esc(url) + '</g:link><g:image_link>' + esc(imageDe(sha, couleur)) + '</g:image_link>' + imgs.slice(detoures.length ? 0 : 1, 8).map((i) => '<g:additional_image_link>' + esc(ctx.urlImageAbsolue(i)) + '</g:additional_image_link>').join('') +
    '<g:availability>' + (dispo(couleur) ? 'in_stock' : 'out_of_stock') + '</g:availability><g:price>' + prix + '</g:price><g:brand>' + x(m.nom || b.nom) + '</g:brand><g:condition>new</g:condition><g:identifier_exists>no</g:identifier_exists>' + (pub ? '<g:custom_label_0>' + pub + '</g:custom_label_0>' : '') +
    (couleur ? '<g:item_group_id>' + x(b.slug) + '</g:item_group_id><g:color>' + x(couleur) + '</g:color>' : '') + livr + '</item>';
  const items = couleurs ? couleurs.map((v, k) => article(b.slug + '-' + (k + 1), v.nom, v.image)).join('') : article(b.slug, null, null);
  if (ctx.articlesSeuls) return items;
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>' + x(m.nom || b.nom) + '</title><link>' + esc(url) + '</link><description>' + x(m.slogan || c.accroche || '') + '</description>' + items + '</channel></rss>';
}

// Toutes les pages d'une boutique : [{ chemin, contenu }]
function rendre(b, ctx) {
  ctx = Object.assign({ date: new Date() }, ctx);
  // (le décor du jour : la boutique, et les produits de sa maison qu'elle montre en cartes)
  b = duJour(b, ctx.date);
  if (b.da) b = Object.assign({}, b, { da: DA.aJour(b.da) });
  if (ctx.produits) ctx.produits = K.montrables(ctx.produits.map((p) => duJour(p, ctx.date)));
  // (sur sa propre page, une pièce sans belle photo se voit encore elle-même)
  if (ctx.maison && ctx.maison.produits) { const ps = ctx.maison.produits.map((p) => duJour(p, ctx.date)), ok = K.montrables(ps); ctx.maison = Object.assign({}, ctx.maison, { produits: ps.filter((p) => ok.indexOf(p) >= 0 || p.slug === b.slug) }); }
  if (K.estMaison(b)) return rendreMaison(b, ctx);
  const lc = (page) => Object.assign({}, ctx, { page });
  const out = [{ chemin: 'index.html', contenu: accueil(b, lc('accueil')) }];
  if (ctx.maison && ctx.mode === 'live') {
    const gs0 = (b.guides || []).filter((g) => g && g.slug && /^[a-z0-9-]{2,80}$/.test(g.slug));
    if (gs0.length) {
      out.push({ chemin: 'guides/index.html', contenu: guidesIndex(b, lc('guides')) });
      gs0.forEach((g) => out.push({ chemin: 'guides/' + g.slug + '/index.html', contenu: guide(b, lc('guides/' + g.slug), g) }));
    }
    return out;
  }
  pagesCommunes(b, ctx, lc).forEach((f) => out.push(f));
  const gs = (b.guides || []).filter((g) => g && g.slug && /^[a-z0-9-]{2,80}$/.test(g.slug));
  if (gs.length) {
    out.push({ chemin: 'guides/index.html', contenu: guidesIndex(b, lc('guides')) });
    gs.forEach((g) => out.push({ chemin: 'guides/' + g.slug + '/index.html', contenu: guide(b, lc('guides/' + g.slug), g) }));
  }
  if (ctx.mode === 'live') {
    const url = ctx.origine + ctx.base;
    const chemins = ['', 'contact/', 'livraison-retours/', 'cgv/', 'mentions-legales/', 'confidentialite/'].concat(ctx.avis && ctx.avis.n > 0 ? ['avis/'] : []).concat(gs.length ? ['guides/'].concat(gs.map((g) => 'guides/' + g.slug + '/')) : []);
    out.push({ chemin: 'sitemap.xml', contenu: '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + chemins.map((p) => '<url><loc>' + esc(url + p) + '</loc></url>').join('') + '</urlset>' });
    out.push({ chemin: 'llms.txt', contenu: llms(b, ctx) });
    out.push({ chemin: 'flux/google.xml', contenu: flux(b, ctx) });
  }
  return out;
}
// Les auteurs des photos d'ambiance (une banque de vraies photos), dits dans les mentions légales
function creditsPhotos(bs) {
  const noms = Array.from(new Set([].concat(...bs.map((b) => S.ambiances(b).map((i) => i.ambiance.auteur).filter(Boolean)))));
  return noms.length ? '<h2>Crédits photos</h2><p>Photos d\'ambiance : ' + noms.map(t).join(', ') + ' (Pexels). Elles illustrent un moment et ne montrent pas nos produits.</p>' : '';
}
// Les pages de service et le légal : celles d'une boutique, ou celles d'une maison (communes à ses produits)
function pagesCommunes(b, ctx, lc) {
  const out = [];
  out.push({ chemin: 'merci/index.html', contenu: merci(b, lc('merci')) });
  out.push({ chemin: 'suivi/index.html', contenu: suivi(b, lc('suivi')) });
  out.push({ chemin: 'contact/index.html', contenu: contact(b, lc('contact')) });
  out.push({ chemin: 'retractation/index.html', contenu: retractation(b, lc('retractation')) });
  out.push({ chemin: 'avis/index.html', contenu: avis(b, lc('avis')) });
  const leg = contexteLegal(b, ctx);
  out.push({ chemin: 'livraison-retours/index.html', contenu: pageSimple(b, lc('livraison-retours'), 'livraison-retours', L.livraisonRetours(Object.assign({}, leg, { lien: (p) => lien(lc('livraison-retours'), p) }))) });
  out.push({ chemin: 'cgv/index.html', contenu: pageSimple(b, lc('cgv'), 'cgv', L.cgv(Object.assign({}, leg, { lien: (p) => lien(lc('cgv'), p) }))) });
  out.push({ chemin: 'mentions-legales/index.html', contenu: pageSimple(b, lc('mentions-legales'), 'mentions-legales', L.mentions(Object.assign({}, leg, { lien: (p) => lien(lc('mentions-legales'), p) })) + creditsPhotos([b].concat(ctx.produits || []))) });
  out.push({ chemin: 'confidentialite/index.html', contenu: pageSimple(b, lc('confidentialite'), 'confidentialite', L.confidentialite(Object.assign({}, leg, { lien: (p) => lien(lc('confidentialite'), p) }))) });
  return out;
}

/* ── la maison : l'accueil d'une boutique de secteur, et ses produits en cartes ──
   Une maison vend plusieurs produits liés sous une seule marque. Son accueil ouvre sur la plus belle scène du studio de
   ses produits (ou sur leurs vraies photos), range ses produits par collection, dit ses engagements (les chiffres sont
   ceux du code), son histoire et répond aux questions. Le panier est commun : chaque produit a sa page, d'où il s'ajoute,
   et le paiement se fait en une fois. */
function donneesMaison(m, ctx) {
  const o = m.offre || {}, l = o.livraison || {}, liv = K.datesLivraison(o, K.reglagesDe(m));
  return { s: m.slug, n: (m.marque || {}).nom || m.nom, api: ctx.api, ap: ctx.mode === 'apercu', v: ctx.mode === 'apercu' || !!ctx.ventes, t: !!ctx.test, base: ctx.base, pg: ctx.page || 'accueil',
    p: { nom: '', img: '' }, var: [], lots: [], liv: { g: !!l.gratuite, prix: K.arrondi(l.prix || 0), seuil: K.arrondi(l.seuil_gratuite || 0), min: liv.jours_min, max: liv.jours_max }, imgs: [], mv: null, mo: null, rup: [] };
}
// Le contexte d'un produit vu depuis la maison (ou depuis un autre produit) : ses images sont sous sa propre adresse
function ctxProduit(ctx, p) { return Object.assign({}, ctx, { urlImage: (img, w) => (ctx.urlImageDe ? ctx.urlImageDe(p, img, w) : '') }); }
const adresseProduit = (ctx, p) => (ctx.mode === 'live' ? (ctx.adresseDe ? ctx.adresseDe(p) : '/b/' + p.slug + '/') : '#');
const nomDuProduit = (p) => nettoie(((p.contenu || {}).titre_produit) || ((p.produit || {}).nom_generique) || p.nom);
// La carte d'un produit : sa vraie photo (la scène du studio au survol), son nom, son accroche, son prix
function carteProduit(p, ctx, o) {
  o = o || {};
  const c = p.contenu || {}, imgs = galerie(p), vraie = reellesDe(p, imgs)[0] || null;
  const scene = studio(p, 'ouverture')[0] || imgs.find((i) => vraie && i.sha !== vraie.sha && K.photoPropre(i)) || null;
  const cx = ctxProduit(ctx, p), nom = nomDuProduit(p);
  const prix = Number((p.offre || {}).prix) > 0 ? K.lots(p.offre)[0].total : null;
  const sizes = o.sizes || '(max-width: 700px) 50vw, (max-width: 1100px) 33vw, 25vw';
  return '<a class="carte-produit" href="' + esc(adresseProduit(ctx, p)) + '">' +
    '<span class="carte-image' + packshot(vraie) + '">' + (vraie ? image(cx, vraie, { sizes, w: 828, max: 1080, alt: nom }) : '') +
    (scene && scene !== vraie ? '<span class="carte-seconde' + packshot(scene) + '">' + image(cx, scene, { sizes, w: 828, max: 1080, alt: '' }) + '</span>' : '') + '</span>' +
    '<span class="carte-nom">' + t(nom) + '</span>' + (c.accroche ? '<span class="carte-accroche">' + t(court(nettoie(c.accroche), 120)) + '</span>' : '') +
    '<span class="carte-prix">' + (prix != null ? eurDe(p.da, prix) : 'Bientôt') + '</span></a>';
}
// Les pages d'une maison : l'accueil, les collections, l'index, l'atelier, le journal, les pages communes ; en ligne, le
// plan du site, le résumé pour les assistants IA et le flux Google Shopping, avec toutes ses pièces
function rendreMaison(m, ctx) {
  const lc = (page) => Object.assign({}, ctx, { page, estMaison: true });
  // l'accueil, les collections, l'index des pièces, l'atelier, le journal (vitrine/maison.js)
  const out = M().pages(m, Object.assign({}, ctx, { estMaison: true }));
  pagesCommunes(m, ctx, lc).forEach((f) => out.push(f));
  if (ctx.mode === 'live') {
    const url = ctx.origine + ctx.base, ps = (ctx.produits || []).filter((p) => p && p.slug);
    const adr = (p) => ctx.origine + (ctx.adresseDe ? ctx.adresseDe(p) : '/b/' + p.slug + '/');
    const urls = [''].concat(M().chemins(m, ctx), ['contact/', 'livraison-retours/', 'cgv/', 'mentions-legales/', 'confidentialite/'], ctx.avis && ctx.avis.n > 0 ? ['avis/'] : []).map((p) => url + p)
      .concat(...ps.map((p) => [adr(p)].concat((p.guides || []).filter((g) => g && g.slug && /^[a-z0-9-]{2,80}$/.test(g.slug)).map((g) => adr(p) + 'guides/' + g.slug + '/'))));
    out.push({ chemin: 'sitemap.xml', contenu: '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map((u) => '<url><loc>' + esc(u) + '</loc></url>').join('') + '</urlset>' });
    out.push({ chemin: 'llms.txt', contenu: llmsMaison(m, ctx, ps) });
    // (sur son propre domaine, la maison a son fichier robots, qui donne son plan du site)
    if (ctx.domaine) out.push({ chemin: 'robots.txt', contenu: 'User-agent: *\nAllow: /\nDisallow: /_c/\nDisallow: /merci/\nDisallow: /suivi/\n\nSitemap: ' + ctx.origine + '/sitemap.xml\n' });
    const x = (v) => esc(nettoie(v)), mq = m.marque || {};
    const articles = ps.map((p) => { try { return flux(p, Object.assign({}, ctx.contexteDe ? ctx.contexteDe(p) : ctx, { articlesSeuls: true })); } catch (e) { return ''; } }).join('');
    out.push({ chemin: 'flux/google.xml', contenu: '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>' + x(mq.nom || m.nom) + '</title><link>' + esc(url) + '</link><description>' + x(mq.slogan || ((m.contenu || {}).hero || {}).texte || '') + '</description>' + articles + '</channel></rss>' });
  }
  return out;
}
function llmsMaison(m, ctx, ps) {
  const c = m.contenu || {}, o = m.offre || {}, r = K.reglagesDe(m), d = K.datesLivraison(o, r), mq = m.marque || {};
  const lignes = ['# ' + nettoie(mq.nom || m.nom), '', '> ' + nettoie((c.hero || {}).titre || mq.slogan || ''), ''];
  if ((c.hero || {}).texte) lignes.push(nettoie(c.hero.texte), '');
  lignes.push('## Produits');
  ps.forEach((p) => { const pr = Number((p.offre || {}).prix) > 0 ? K.lots(p.offre)[0].total : null; lignes.push('- [' + nomDuProduit(p) + '](' + ctx.origine + (ctx.adresseDe ? ctx.adresseDe(p) : '/b/' + p.slug + '/') + ')' + (pr != null ? ' : ' + eur(pr) + ' TTC' : '') + ((p.contenu || {}).accroche ? '. ' + nettoie(court(p.contenu.accroche, 160)) : '')); });
  lignes.push('', '## Livraison et retours', '- Livraison en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés, ' + texteLivraison(o).toLowerCase(), '- Retours : ' + r.retours_jours + ' jours', '- Pays livrés : ' + r.pays.map((p) => K.PAYS[p] || p).join(', '));
  return lignes.join('\n') + '\n';
}

// Une seule page (l'aperçu du Comptoir)
function rendrePage(b, ctx, page) {
  if (b.da) b = Object.assign({}, b, { da: DA.aJour(b.da) });
  if (K.estMaison(b) && (!page || page === 'accueil' || M().pageMaison(String(page)))) return M().unePage(b, Object.assign({ date: new Date() }, ctx, { estMaison: true }, ctx.produits ? { produits: K.montrables(ctx.produits) } : {}), String(page || 'accueil'));
  const guidePage = /^guides(\/[a-z0-9-]{2,80})?$/.test(String(page || ''));
  const p = PAGES.indexOf(page) >= 0 || guidePage ? page : 'accueil';
  const chemin = p === 'accueil' ? 'index.html' : p + '/index.html';
  const f = rendre(b, ctx).find((x) => x.chemin === chemin);
  return f ? f.contenu : '';
}
// Le résumé lisible par les assistants IA (ChatGPT, Perplexity...) : les faits de la boutique, sans enrobage
function llms(b, ctx) {
  const c = b.contenu || {}, o = b.offre || {}, r = K.reglagesDe(b), d = K.datesLivraison(o, r), m = b.marque || {};
  const lignes = ['# ' + nettoie(m.nom || b.nom), '', '> ' + nettoie(c.accroche || m.slogan || ''), '', '## Produit', '- ' + nettoie(c.titre_produit || ''), '- Prix : ' + eur(o.prix) + ' TTC'];
  K.lots(o).filter((l) => l.quantite > 1).forEach((l) => lignes.push('- Lot de ' + l.quantite + ' : ' + eur(l.total)));
  (c.puces || []).forEach((x) => lignes.push('- ' + nettoie(x)));
  const gs = (b.guides || []).filter((g) => g && g.slug);
  if (gs.length) { lignes.push('', '## Guides'); gs.forEach((g) => lignes.push('- [' + nettoie(g.titre) + '](' + ctx.origine + ctx.base + 'guides/' + g.slug + '/) : ' + nettoie(court(g.chapo || g.description || '', 200)))); }
  lignes.push('', '## Livraison et retours', '- Livraison en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés, ' + texteLivraison(o).toLowerCase(), '- Retours : ' + r.retours_jours + ' jours', '- Pays livrés : ' + r.pays.map((p) => K.PAYS[p] || p).join(', '), '', '## Liens', '- Boutique : ' + ctx.origine + ctx.base, '- Conditions de vente : ' + ctx.origine + ctx.base + 'cgv/', '- Rétractation en ligne : ' + ctx.origine + ctx.base + 'retractation/', '- Contact : ' + ctx.origine + ctx.base + 'contact/');
  return lignes.join('\n') + '\n';
}

// « de » devant le nom d'une marque : « d'Allumo », « de Moufli » (les pages disaient « les pièces de Allumo », 23 déc.)
function deNom(nom) { const n = String(nom || '').trim(); return /^[aeiouyàâäéèêëîïôöùûüœæ]/i.test(n) ? 'd\'' + n : 'de ' + n; }
module.exports = { etiquettePub, deNom, duJour, filmVivant, filmsVivants, rendreMaison, carteProduit, rendre, rendrePage, galerie, studio, reellesDe, imagesPubliees, videosPubliees, filmsDe, films3d, logoDe, logoVitrine, fichiersPublies, flux, PAGES, LARGEURS, faqComplete, esc, faits, contredit, fiable };
// Les outils de la vitrine dont les pages d'une maison se servent (vitrine/maison.js)
module.exports.contextePourPieces = (m) => M().contextePourPieces(m);
module.exports._interne = { deNom, esc, t, eur, nettoie, court, I, L, image, packshot, studio, galerie, reellesDe, filmHtml, filmVivant, entetePage, finPage, annonce, lien, imgLogo, logoVitrine, faits, fiable, faqComplete, paragraphes, donneesMaison, nomDuProduit,
  donnees, vue3d, films3d, urlImg, srcset, pour, eurDe, etoiles, carteAvis, securiteHtml, texteLivraison, nomCourt, produitJsonLd, toutEnRupture, tete, pied, piedScene };
