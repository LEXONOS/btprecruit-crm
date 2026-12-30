// La fiche produit : la page qui vend. Les images d'abord (le plateau d'Iris, le vrai produit dans son décor, puis ses
// vraies photos), la boîte d'achat à côté et toujours sous les yeux ; ensuite, dans l'ordre où on se décide : le produit
// montré du doigt, ce qu'il change, la vie autour, sans et avec, la mise en route, ses vraies mesures, les avis, les
// voisins de la maison, les questions, et un dernier appel sur la plus belle image.
// Les faits (prix, lots, délais, retours, mesures) viennent du code ; les textes de l'équipe passent par fiable() : une
// phrase qui les contredit ne sort pas. Aucun faux avis, aucun compte à rebours, aucun stock inventé.
'use strict';
const { nettoie, court } = require('../../util');
const K = require('../index');
const DA = require('../directions');
const I = require('./icones');
const S = require('./scene');

let _v = null, _m = null;
const V = () => _v || (_v = require('./index')._interne);
const M = () => _m || (_m = require('./maison'));

const GRANDE = '(max-width: 820px) 100vw, 60vw', PETITE = '(max-width: 820px) 100vw, 30vw';

/* ── la galerie ── */
// Une mosaïque : la première image en grand, les autres deux par deux ; sur téléphone, un carrousel. Une image qui ne
// tient pas dans la mosaïque (celle d'une couleur) reste là, cachée sur grand écran jusqu'à ce qu'on choisisse sa couleur.
function galerie(b, ctx, titre) {
  const X = V(), imgs = X.galerie(b), D = X.donnees(b, ctx, imgs), v3 = X.vue3d(b, ctx, imgs, titre);
  const duVariant = new Set([].concat(...D.var.map((o) => o.v.map((v) => v.i).filter((i) => i != null))));
  const n = imgs.length, tenus = n <= 2 ? n : Math.min(7, n % 2 ? n : n - 1);
  const parSoir = new Map(S.paires(b).filter((p) => p.soir).map((p) => [p.jour.sha, p]));
  let inter = false;
  const vues = imgs.map((img, k) => {
    const p = parSoir.get(img.sha), fv = X.filmVivant(img), grande = k === 0 && n !== 2;
    const cls = 'vue' + X.packshot(img) + (fv ? ' vue-vivante' : '') + (grande ? ' grande' : '') + (k >= tenus ? (duVariant.has(k) ? ' extra' : ' extra perdue') : '');
    const o = { prioritaire: k === 0, sizes: grande ? GRANDE : PETITE, max: grande ? 1920 : 1080, alt: img.alt || (titre + ', photo ' + (k + 1)), nom: k === 0 && ctx.maison ? 'piece-' + b.id : null };
    const bouton = p && !inter && k === 0 ? S.interrupteur({ classe: 'pose' }) : '';
    if (bouton) inter = true;
    return '<figure class="' + cls + '">' + (p ? S.paireHtml(ctx, p, o) : X.image(ctx, img, o) + (fv ? X.filmHtml(ctx, fv, { surImage: true }) : '')) + bouton + '</figure>';
  });
  if (v3 && v3.k > 0) vues[v3.k] = v3.vue; else if (v3) vues.splice(1, 0, v3.vue);
  // la rotation du produit (studio 3D) : juste après la première photo
  const tour = X.films3d(b).find((f) => f.plan === 'tour'), tourHtml = tour ? X.filmHtml(ctx, tour, { classe: 'film-galerie', alt: titre + ', le produit qui tourne' }) : '';
  if (tourHtml && vues.length) vues.splice(Math.min(vues.length, v3 && v3.k < 0 ? 2 : 1), 0, '<figure class="vue vue-film" data-decale="1">' + tourHtml + '</figure>');
  const ia = imgs.some((i) => i.genere), decor = imgs.some((i) => i.plateau);
  const note = ia ? 'Certaines photos sont des mises en scène créées par IA à partir des photos du vrai produit.' : decor ? 'Le vrai produit, photographié puis posé dans nos décors de studio.' : '';
  return {
    imgs, D,
    html: '<div class="galerie' + (n === 2 ? ' deux' : '') + '"><div class="galerie-cadre"><div class="galerie-piste" tabindex="0" aria-label="Photos du produit">' + (vues.join('') || '<figure class="vue grande vide"></figure>') + '</div>' +
      (vues.length > 1 ? '<div class="galerie-points" aria-hidden="true">' + vues.map((x, k) => '<span' + (k === 0 ? ' class="actif"' : '') + '></span>').join('') + '</div>' : '') + '</div>' +
      (note ? '<p class="galerie-note">' + note + '</p>' : '') + '</div>'
  };
}

/* ── la boîte d'achat ── */
function boite(b, ctx, G, titre, ok) {
  const X = V(), c = b.contenu || {}, pr = b.produit || {}, o = b.offre || {}, r = K.reglagesDe(b), D = G.D;
  const lots = K.lots(o), liv = K.datesLivraison(o, r), av = ctx.avis && ctx.avis.n > 0 ? ctx.avis : null, vend = ctx.mode === 'apercu' || ctx.ventes;
  const vars = D.var, propreCle = (x) => String(x == null ? '' : x).replace(/[|=]/g, ' ').replace(/\s+/g, ' ').trim();
  const epuise = (g, v) => vars.length === 1 && D.rup.indexOf(propreCle(g.o) + '=' + propreCle(v.n)) >= 0;
  const choixVisibles = vars.filter((g) => g.v.length > 1).length;
  // les couleurs et les modèles : en images quand le vrai produit de chaque valeur est détouré, en pastilles sinon
  const detoures = S.detouresDe(b);
  const groupes = vars.map((g, k) => {
    if (g.v.length < 2) return '';
    const premier = Math.max(0, g.v.findIndex((v) => !epuise(g, v)));
    const images = g.v.map((v) => detoures.find((d) => d.valeur && propreCle(d.valeur) === propreCle(v.n)) || null), enImages = images.filter(Boolean).length >= Math.max(2, g.v.length * 0.6);
    return '<fieldset class="groupe"><legend>' + X.esc(g.o) + ' : <b data-leg="' + k + '">' + X.esc(g.v[premier].n) + '</b></legend><div class="pastilles' + (enImages ? ' en-images' : g.v.length > 4 ? ' beaucoup' : '') + '">' +
      g.v.map((v, j) => '<label class="pastille' + (epuise(g, v) ? ' epuise' : '') + '"' + (enImages ? ' title="' + X.esc(v.n) + '"' : '') + '><input type="radio" name="v' + k + '" value="' + X.esc(v.n) + '"' + (j === premier ? ' checked' : '') + '><span>' +
        (enImages && images[j] ? X.image(ctx, images[j], { w: 256, max: 256, sizes: '64px', alt: '' }) : v.h ? '<i class="teinte" style="background:' + v.h + '"></i>' : '') +
        (epuise(g, v) ? '<s>' + X.esc(v.n) + '</s> <small>en rupture</small>' : enImages && images[j] ? '<em>' + X.esc(v.n) + '</em>' : X.esc(v.n)) + '</span></label>').join('') + '</div></fieldset>';
  }).join('') + (D.rup.length ? '<div class="rupture" data-rupture hidden><p data-rupture-texte role="status" aria-live="polite">' + (X.toutEnRupture(b) ? 'Ce produit est en rupture pour le moment.' + (ctx.alerte_retour ? '' : ' Revenez dans quelques jours.') : 'Cette option est en rupture pour le moment. Choisissez-en une autre' + (ctx.alerte_retour ? '.' : ', ou revenez dans quelques jours.')) + '</p>' +
      // « prévenez-moi » : pas un formulaire dans le formulaire d'achat, un champ et un bouton que le programme de la page envoie
      (ctx.alerte_retour ? '<div class="retour" data-retour><label for="retour-email">Être prévenu du retour en stock</label><div class="retour-ligne"><input id="retour-email" type="email" autocomplete="email" inputmode="email" placeholder="votre@email.fr" data-retour-email>' +
        '<button type="button" class="btn" data-retour-envoyer>Me prévenir</button></div><input type="text" tabindex="-1" autocomplete="off" aria-hidden="true" data-retour-pot style="position:absolute;left:-9999px">' +
        '<p class="retour-note">Un seul email, le jour du retour en stock. Votre adresse ne sert qu\'à ça, puis elle est effacée.</p><p class="message" data-retour-sortie role="status" hidden></p></div>' : '') + '</div>' : '');
  // les lots : on voit ce qu'on reçoit (le vrai produit, autant de fois)
  const detoure = S.detoure(b), nom = X.nomCourt(c, pr), eur = (x) => X.eurDe(b.da, x);
  const lotsHtml = lots.length > 1 ? '<fieldset class="groupe"><legend>Quantité</legend><div class="s-lots">' + lots.map((l, k) => '<label class="s-lot"><input type="radio" name="lot" value="' + l.quantite + '"' + (k === 0 ? ' checked' : '') + '><span class="s-lot-in"><span class="s-lot-images" aria-hidden="true">' +
    (detoure ? Array.from({ length: Math.min(3, l.quantite) }, () => X.image(ctx, detoure, { w: 256, max: 256, sizes: '70px', alt: '' })).join('') : '<b class="s-lot-n">' + l.quantite + '</b>') + '</span><span class="s-lot-nom">' +
    (l.quantite === 1 ? '1 ' + X.esc(nom) : 'Lot de ' + l.quantite) + (l.quantite > 1 ? '<small>' + eur(l.unitaire) + ' l\'unité' + (l.remise ? ', soit −' + l.remise + ' %' : '') + '</small>' : '') + '</span><span class="s-lot-prix">' + eur(l.total) + (l.economie > 0 ? '<s>' + eur(l.brut) + '</s>' : '') + '</span></span>' + (l.etiquette ? '<span class="s-lot-etiq">' + X.esc(l.etiquette) + '</span>' : '') + '</label>').join('') + '</div></fieldset>'
    : '<div class="groupe"><span class="quantite" aria-label="Quantité"><button type="button" data-qte="-1" aria-label="Moins">' + I.svg('moins') + '</button><output data-qte-val>1</output><button type="button" data-qte="1" aria-label="Plus">' + I.svg('plus') + '</button></span></div>';
  const boutons = vend ? '<div class="actions"><button class="btn btn-principal" type="submit"><span class="txt"><span>Ajouter au panier</span><span class="btn-prix" data-cta-prix>' + eur(lots[0].total) + '</span></span><span class="ok">' + I.svg('check') + 'Ajouté au panier</span></button>' +
    '<button class="btn btn-second" type="button" data-direct>Acheter maintenant</button></div>' : '<div class="actions"><button class="btn btn-principal" type="button" disabled>Bientôt disponible</button><p class="bientot">La boutique ouvre très bientôt.</p></div>';
  const puces = (c.puces || []).map(ok).filter(Boolean).slice(0, 4).map((x) => '<li>' + I.svg('check') + '<span>' + X.t(x) + '</span></li>').join('');
  const description = String(c.description || '').split(/\n{2,}/).map(ok).filter(Boolean).join('\n\n');
  const plis = [
    description ? ['Description', '<p>' + X.paragraphes(description) + '</p>'] : null,
    X.securiteHtml(r.securite),
    ['Livraison et retours', '<p>' + X.texteLivraison(o) + ' Livraison en ' + liv.jours_min + ' à ' + liv.jours_max + ' jours ouvrés, avec suivi.</p><p>Vous avez ' + r.retours_jours + ' jours après réception pour changer d\'avis. <a ' + X.lien(ctx, 'livraison-retours') + '>Tout savoir</a></p>']
  ].filter(Boolean).map((x) => '<details class="pli"><summary>' + x[0] + I.svg('bas') + '</summary><div class="pli-corps">' + x[1] + '</div></details>').join('');
  const l = o.livraison || {}, accroche = ok(c.accroche);
  const html = '<div class="boite">' +
    (av ? '<a class="boite-avis" ' + X.lien(ctx, 'accueil', 'avis') + '>' + X.etoiles(av.moyenne) + '<span>' + String(av.moyenne).replace('.', ',') + ' sur 5, ' + av.n + ' avis</span></a>' : '') +
    '<h1 class="boite-titre">' + X.t(titre) + '</h1>' + (accroche ? '<p class="boite-accroche">' + X.t(accroche) + '</p>' : '') +
    '<div class="prix"><span class="prix-actuel" data-prix>' + eur(lots[0].total) + '</span><span class="prix-detail" data-prix-detail hidden></span><span class="prix-eco" data-eco hidden></span><span class="s-prix-note">' + (l.gratuite ? 'livraison offerte' : 'TTC') + '</span></div>' +
    (puces ? '<ul class="puces">' + puces + '</ul>' : '') +
    '<form class="choix" id="choix" novalidate>' + groupes + lotsHtml + boutons + '</form>' +
    // la livraison, en trois temps vrais : les dates sont calculées le jour de la visite par le programme de la page
    '<ol class="s-trajet" aria-label="Livraison"><li><b data-jour="0">Aujourd\'hui</b>Vous commandez</li><li><b data-jour="prep">Sous ' + r.preparation_jours + ' jour' + (r.preparation_jours > 1 ? 's' : '') + '</b>Votre colis est préparé</li><li><b data-jour="liv">' + liv.jours_min + ' à ' + liv.jours_max + ' jours ouvrés</b>Il arrive, suivi jusqu\'à chez vous</li></ol>' +
    '<ul class="s-surs"><li>' + I.svg('retour') + '<span>' + r.retours_jours + ' jours pour changer d\'avis, à partir de la réception</span></li><li>' + I.svg('cadenas') + '<span>Paiement sécurisé par Stripe</span></li></ul>' +
    '<p class="s-cartes" aria-label="Moyens de paiement"><span>CB</span><span>Visa</span><span>Mastercard</span><span>Apple Pay</span><span>Google Pay</span></p>' +
    '<div class="plis">' + plis + '</div></div>';
  return { html, vend, lots, choixVisibles };
}

/* ── les sections ── */
// Une vraie photo grande et paisible derrière une phrase : la paire « large » du plateau, l'image large du studio, une photo d'ambiance
function grandeImage(b, ctx, pris, o) {
  o = o || {};
  const X = V(), p = (o.places || ['histoire', 'large']).map((pl) => S.paire(b, pl)).find((x) => x && !pris.has(x.jour.sha)) || null;
  if (p) { pris.add(p.jour.sha); return { html: S.paireHtml(ctx, p, { sizes: '100vw', max: 1920, w: 1600, alt: '' }), decor: true }; }
  const large = X.studio(b, 'large')[0];
  if (large && !pris.has(large.sha)) {
    pris.add(large.sha);
    // (à l'ouverture, le téléphone prend l'image debout du studio, avec son propre film : une image en largeur y perdrait ses bords)
    const tel = o.telephone ? X.studio(b, 'ouverture')[0] || null : null, f = X.filmVivant(large), ft = tel ? X.filmVivant(tel) : null;
    const img = X.image(ctx, large, { sizes: '100vw', max: 1920, w: 1600, alt: '', prioritaire: !!o.telephone });
    return { html: (tel ? '<picture><source media="(max-width: 920px)" srcset="' + X.esc(X.srcset(ctx, tel, 1080) || X.urlImg(ctx, tel, 1080)) + '" sizes="100vw">' + img + '</picture>' : img) +
      (f ? X.filmHtml(ctx, f, { surImage: true, classe: tel ? 'sauf-tel' : '' }) : '') + (ft ? X.filmHtml(ctx, ft, { surImage: true, classe: 'film-tel' }) : ''), ia: !!large.genere };
  }
  const am = S.ambiances(b, 'large').concat(S.ambiances(b, 'moment')).find((i) => !pris.has(i.sha) && Number(i.largeur) >= 1400);
  if (am) { pris.add(am.sha); return { html: X.image(ctx, am, { sizes: '100vw', max: 1920, w: 1600, alt: '' }), ambiance: true }; }
  const vraie = X.galerie(b).find((i) => !pris.has(i.sha) && !i.fond_blanc && !i.plateau && K.photoPropre(i) && Number(i.largeur) >= 1500);
  if (vraie) { pris.add(vraie.sha); return { html: X.image(ctx, vraie, { sizes: '100vw', max: 1920, w: 1600, alt: '' }) }; }
  return null;
}

// Ce qu'il change : chaque bénéfice avec son image ; sans image pour lui, sur la couleur de la marque, le vrai produit posé
function panneaux(b, ctx, items, pris, ok, titre) {
  const X = V(), bn = (b.contenu || {}).benefices || {}, liste = items.slice(0, items.length === 4 ? 4 : 3);
  if (!liste.length) return '';
  const parBenefice = X.studio(b, 'benefice');
  const reserve = X.studio(b, 'usage').concat(S.ambiances(b, 'benefice'));
  const images = liste.map((x, k) => {
    const img = parBenefice.find((i) => X.pour(i, 'benefice', k, x.titre) && !pris.has(i.sha)) || S.ambiances(b, 'benefice').find((i) => Number(i.ambiance.n) === k + 1 && !pris.has(i.sha)) || reserve.find((i) => !pris.has(i.sha) && !(i.ambiance && i.ambiance.n)) || null;
    if (img) pris.add(img.sha);
    return img;
  });
  const toutes = images.every(Boolean), ia = images.some((i) => i && i.genere);
  // (ni image ni produit détouré : des aplats à la taille de leur texte, pas de grands rectangles vides)
  const sobres = !images.some(Boolean) && !S.detoure(b);
  return '<section class="s-section" id="benefices"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">' + X.t(ok(bn.titre) || titre) + '</h2>' + (ok(bn.texte) ? '<p>' + X.t(ok(bn.texte)) + '</p>' : '') + '</header><div class="s-panneaux' + (sobres ? ' sobres' : '') + '" style="--n:' + liste.length + '">' +
    liste.map((x, k) => (toutes
      ? '<article class="s-panneau"><figure class="' + X.packshot(images[k]).trim() + '">' + X.image(ctx, images[k], { sizes: '(max-width: 820px) 78vw, ' + Math.round(100 / liste.length) + 'vw', alt: images[k].alt || '' }) + '</figure><h3 class="s-t3">' + X.t(x.titre) + '</h3>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') + '</article>'
      // (une image pour certains seulement : tous restent des aplats de la même hauteur, l'image en tient le haut)
      : '<article class="s-panneau plein p' + (k + 1) + (images[k] ? ' photo' : '') + '">' + (images[k] ? '<span class="s-panneau-photo">' + X.image(ctx, images[k], { sizes: '(max-width: 820px) 78vw, ' + Math.round(100 / liste.length) + 'vw', alt: images[k].alt || '' }) + '</span>' : S.loupe(ctx, b, k, liste.length)) + '<h3 class="s-t3">' + X.t(x.titre) + '</h3>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') + '</article>')).join('') +
    '</div>' + (ia ? '<p class="s-note">Mises en scène créées par IA à partir des photos du vrai produit.</p>' : '') + '</div></section>';
}

// Les détails : une image par détail quand il y en a assez (gros plan, vraie photo), sinon en texte, deux colonnes nettes
function details(b, ctx, G, pris, ok) {
  const X = V(), det = ((b.contenu || {}).details || []).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre).slice(0, 3);
  if (!det.length) return '';
  const plans = X.studio(b, 'detail'), choisis = det.map((x, k) => { const i = plans.find((y) => X.pour(y, 'detail', k, x.titre) && !pris.has(y.sha)) || null; if (i) pris.add(i.sha); return i; });
  // (les photos que Nils n'a pas encore regardées ne servent pas de gros plan : elles peuvent porter du texte)
  const libres = plans.concat(G.imgs.filter((i) => K.photoPropre(i) && !i.studio && !i.genere && !i.plateau).slice(1));
  const images = choisis.map((i) => { if (i) return i; const y = libres.find((z) => !pris.has(z.sha)) || null; if (y) pris.add(y.sha); return y; });
  if (images.every(Boolean)) {
    return '<section class="s-section" id="details"><div class="s-cadre"><div class="s-panneaux" style="--n:' + det.length + '">' + det.map((x, k) => '<article class="s-panneau"><figure class="' + X.packshot(images[k]).trim() + '">' + X.image(ctx, images[k], { sizes: '(max-width: 820px) 78vw, 33vw', alt: images[k].alt || x.titre }) + '</figure><h2 class="s-t3">' + X.t(x.titre) + '</h2>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') + '</article>').join('') + '</div></div></section>';
  }
  return '<section class="s-section" id="details"><div class="s-cadre s-dits">' + det.map((x) => '<article><h2 class="s-t3">' + X.t(x.titre) + '</h2>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') + '</article>').join('') + '</div></section>';
}

function duel(b, ctx, ok, marque) {
  const X = V(), cmp = (b.contenu || {}).comparaison || {};
  const sans = (cmp.sans || []).map(ok).filter(Boolean).slice(0, 5), avec = (cmp.avec || []).map(ok).filter(Boolean).slice(0, 5);
  if (!sans.length || !avec.length) return '';
  const objet = S.imgDetoure(ctx, b, { sizes: '(max-width: 820px) 40vw, 16vw', max: 828, w: 640 });
  return '<section class="s-section s-teinte" id="comparaison"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">' + X.t(ok(cmp.titre) || 'La différence') + '</h2></header><div class="s-duel">' +
    '<div class="sans"><h3>' + X.t(cmp.titre_sans || 'Sans') + '</h3><ul>' + sans.map((x) => '<li>' + I.svg('fermer') + '<span>' + X.t(x) + '</span></li>').join('') + '</ul></div>' +
    '<div class="avec' + (objet ? ' objet' : '') + '"><h3>' + X.t(cmp.titre_avec || ('Avec ' + marque)) + '</h3><ul>' + avec.map((x) => '<li>' + I.svg('check') + '<span>' + X.t(x) + '</span></li>').join('') + '</ul>' + (objet ? '<span class="s-duel-objet" aria-hidden="true">' + objet + '</span>' : '') + '</div></div></div></section>';
}

function accueil(b, ctx) {
  const X = V(), c = b.contenu || {}, pr = b.produit || {}, da = b.da || {}, r = K.reglagesDe(b);
  const F = X.faits(b), ok = (x) => X.fiable(x, F);
  const titre = nettoie(c.titre_produit || pr.nom_generique || b.nom), marque = (b.marque || {}).nom || b.nom, h = c.hero || {};
  const G = galerie(b, ctx, titre), B = boite(b, ctx, G, titre, ok), pris = new Set(G.imgs.slice(0, 1).map((i) => i.sha));
  const av = ctx.avis && ctx.avis.n > 0 ? ctx.avis : null, eur = (x) => X.eurDe(b.da, x);
  const s = [];
  // l'ouverture plein cadre, quand la direction de la boutique la demande et qu'une image la porte
  const hero = DA.HEROS[da.hero] ? da.hero : (DA.DIRECTIONS[da.direction] || DA.DIRECTIONS.clinique).hero;
  let ouverture = '';
  if (hero === 'immersif') {
    const g = grandeImage(b, ctx, pris, { telephone: true });
    if (g) ouverture = '<section class="s-ouv" id="ouverture">' + (/^<span class="s-paire/.test(g.html) ? g.html : '<span class="s-paire">' + g.html + '</span>') + '<div class="s-ouv-texte"><div class="s-cadre"><p class="s-t1">' + X.t(ok(h.titre) || ok(c.accroche) || titre) + '</p>' + (ok(h.texte) ? '<p class="s-ouv-sous">' + X.t(ok(h.texte)) + '</p>' : '') + '<div class="s-ouv-actes"><a class="btn btn-principal" ' + X.lien(ctx, 'accueil', 'produit') + '>Voir le produit</a>' + (S.allumable(b) ? S.interrupteur() : '') + '</div></div></div></section>';
  }
  const achat = '<section class="achat" id="produit"><div class="s-cadre s-achat">' + G.html + B.html + '</div></section>';

  // le produit montré du doigt : ses vrais détails sur ses vrais pixels
  s.push(S.demonstration(b, ctx, ok, { titre: ok(h.titre) && !ouverture ? ok(h.titre) : ok((b.marque || {}).slogan) || 'De près', alt: titre }));
  const items = ((c.benefices || {}).items || []).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre);
  s.push(panneaux(b, ctx, items, pris, ok, 'Pourquoi ' + marque));
  // la phrase de la marque, sur une grande image
  const phrase = ok(c.manifeste) || ok((b.marque || {}).slogan) || ok(h.titre) || ok(c.accroche);
  const g1 = phrase ? grandeImage(b, ctx, pris, {}) : null;
  if (g1) s.push('<section class="s-mani" id="manifeste" aria-label="' + X.t(marque) + '">' + g1.html + '<div class="s-cadre s-mani-in"><p class="s-t2">' + X.t(phrase) + '</p>' + (ok(h.texte) && ok(h.texte) !== phrase ? '<p>' + X.t(ok(h.texte)) + '</p>' : '') + '</div></section>');
  // les moments : la vie autour
  const moments = X.studio(b, 'moment').concat(S.ambiances(b, 'moment')).filter((i) => !pris.has(i.sha)).slice(0, 4);
  if (moments.length >= 2) {
    const n = moments.length;
    moments.forEach((i) => pris.add(i.sha));
    s.push('<section class="s-section" id="moments"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">' + X.t(marque) + ', au quotidien</h2></header><div class="s-moments' + (n === 4 ? ' quatre' : '') + '">' +
      moments.map((img) => { const lg = (img.studio || img.ambiance || {}).legende || ''; return '<figure class="moment"><span>' + X.image(ctx, img, { sizes: '(max-width: 820px) 76vw, ' + (n === 4 ? '50vw' : '33vw'), alt: img.alt || lg }) + '</span>' + (lg ? '<figcaption>' + X.t(lg) + '</figcaption>' : '') + '</figure>'; }).join('') + '</div>' +
      (moments.some((i) => i.genere) ? '<p class="s-note">Mises en scène créées par IA à partir des photos du vrai produit.</p>' : '') + '</div></section>');
  }
  s.push(details(b, ctx, G, pris, ok));
  // sous tous les angles : les plans animés du studio 3D (le vrai produit, reconstruit et jugé fidèle)
  const f3 = X.films3d(b).filter((f) => ctx.urlVideo && ctx.urlVideo(f.video));
  if (f3.length >= 2) s.push('<section class="s-section" id="angles"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">Sous tous les angles</h2><p>Le vrai produit, reconstruit en 3D à partir de ses photos.</p></header><div class="films" style="--n:' + f3.length + '">' +
    f3.map((f) => '<figure class="film-carte">' + X.filmHtml(ctx, f, { w: 720, alt: titre + ', ' + f.legende.toLowerCase() }) + '<figcaption>' + X.esc(f.legende) + '</figcaption></figure>').join('') + '</div></div></section>');
  s.push(duel(b, ctx, ok, marque));
  const et = c.etapes || {}, etapes = (et.items || []).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre).slice(0, 4);
  if (etapes.length >= 2) s.push('<section class="s-section" id="etapes"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">' + X.t(ok(et.titre) || 'Comment ça marche') + '</h2></header><ol class="s-etapes" style="--n:' + etapes.length + '">' +
    etapes.map((x, k) => '<li><b aria-hidden="true">' + (k + 1) + '</b><h3 class="s-t3">' + X.t(x.titre) + '</h3>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') + '</li>').join('') + '</ol></div></section>');
  // la fiche : ses vraies mesures dessinées autour de lui, puis ses caractéristiques
  const specs = K.caracteristiquesVendues(b).slice(0, 16), dansBoite = (pr.contenu_boite || []).filter(Boolean).slice(0, 10), dessin = S.dessinCotes(b, ctx);
  if (specs.length || dansBoite.length) {
    const vraie = dessin ? null : G.imgs.find((i) => !i.genere && K.photoPropre(i) && i.fond_blanc) || null;
    s.push('<section class="s-section" id="caracteristiques"><div class="s-cadre s-fiche' + (dessin || vraie ? '' : ' sans-dessin') + '"><div>' + (dessin || (vraie ? '<figure class="s-fiche-image packshot">' + X.image(ctx, vraie, { sizes: '(max-width: 820px) 100vw, 40vw', alt: vraie.alt || titre }) + '</figure>' : '<h2 class="s-t2">Caractéristiques</h2>')) + '</div><div>' + (dessin || vraie ? '<h2 class="s-t2">Caractéristiques</h2>' : '') +
      (specs.length ? '<dl class="fiche">' + specs.map((x) => '<dt>' + X.t(x.nom) + '</dt><dd>' + X.t(x.valeur) + '</dd>').join('') + '</dl>' : '') +
      (dansBoite.length ? '<div class="dans-la-boite"><h3>Dans la boîte</h3><ul>' + dansBoite.map((x) => '<li>' + X.t(x) + '</li>').join('') + '</ul></div>' : '') + '</div></div></section>');
  }
  if (av) s.push('<section class="s-section" id="avis"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">Avis clients</h2>' +
    '<p class="avis-resume">' + X.etoiles(av.moyenne, true) + '<b>' + String(av.moyenne).replace('.', ',') + ' sur 5</b><span>' + av.n + ' avis vérifié' + (av.n > 1 ? 's' : '') + '</span></p></header>' +
    '<div class="avis-liste">' + av.liste.slice(0, 6).map((a) => X.carteAvis(a, marque)).join('') + '</div>' +
    '<p class="avis-regles">Avis classés du plus récent au plus ancien. Chacun vient d\'un client qui a commandé ici (achat vérifié par sa commande) et paraît qu\'il soit bon ou moins bon. <a ' + X.lien(ctx, 'avis', 'regles') + '>Comment fonctionnent nos avis</a>' + (av.n > 6 ? '. <a ' + X.lien(ctx, 'avis') + '>Lire les ' + av.n + ' avis</a>' : '') + '</p></div></section>');
  if (ctx.maison) { const autres = M().autourDePiece(b, ctx); if (autres) s.push(autres); }
  const gs = (b.guides || []).filter((g) => g && g.slug && g.titre).slice(0, 3);
  if (gs.length) s.push('<section class="s-section" id="guides"><div class="s-cadre"><header class="s-entete"><h2 class="s-t2">Pour bien choisir</h2></header><div class="guides-liste">' +
    gs.map((g) => '<a class="guide-ligne" ' + X.lien(ctx, 'guides/' + g.slug) + '><span class="guide-ligne-texte"><span class="s-t4">' + X.t(g.titre) + '</span><span class="guide-ligne-chapo">' + X.t(court(g.chapo || g.description || '', 160)) + '</span></span>' + I.svg('fleche') + '</a>').join('') + '</div></div></section>');
  s.push(questions(b, ctx));
  // l'appel final : la plus belle image, le prix, un bouton ; la garantie est celle du code
  const gar = c.garantie || {}, cf = c.cta_final || {}, texteFin = ok(cf.texte) || ok(gar.texte), direct = B.choixVisibles === 0 && B.lots.length < 2;
  // (une image en largeur derrière tout ; en hauteur, ou déjà vue plus haut sans version du soir : à droite, la couleur à gauche)
  const lg = S.paire(b, 'large'), fin = lg && (!pris.has(lg.jour.sha) || lg.soir) ? lg : S.paire(b, ['signature', 'pose', 'large']), imgFin = fin ? null : S.belleImage(b, pris) || S.belleImage(b);
  // (une photo du fournisseur a son produit au milieu : la phrase se poserait dessus, elle va donc toujours à côté)
  const debout = fin ? fin !== lg : !!imgFin && !(imgFin.studio && imgFin.studio.place === 'large');
  s.push('<section class="s-final' + (debout ? ' debout' : '') + '" id="commander">' + (fin ? S.paireHtml(ctx, fin, { sizes: '100vw', max: 1920, w: 1600, alt: '' }) : imgFin ? '<span class="s-paire' + X.packshot(imgFin) + '">' + X.image(ctx, imgFin, { sizes: '100vw', max: 1920, w: 1600, alt: '' }) + '</span>' : '') +
    '<div class="s-cadre s-final-in"><h2 class="s-t2">' + X.t(ok(cf.titre) || titre) + '</h2>' + (texteFin ? '<p>' + X.t(texteFin) + '</p>' : '') + '<div class="actions">' +
    (!B.vend ? '<button class="btn btn-principal" type="button" disabled>Bientôt disponible</button>' : direct ? '<button class="btn btn-principal" type="button" data-ajouter>Ajouter au panier, ' + eur(B.lots[0].total) + '</button>' : '<a class="btn btn-principal" ' + X.lien(ctx, 'accueil', 'produit') + '>Choisir et commander, ' + eur(B.lots[0].total) + '</a>') +
    '</div><p class="final-note">' + r.retours_jours + ' jours pour changer d\'avis. Livraison suivie. Paiement sécurisé.</p></div></section>');

  const imgBarre = X.reellesDe(b, G.imgs)[0];
  const barre = '<div class="barre" aria-hidden="true">' + (imgBarre ? X.image(ctx, imgBarre, { w: 256, max: 256, sizes: '44px', alt: '' }) : '') + '<div class="barre-txt"><b>' + X.t(titre) + '</b><span data-prix>' + eur(B.lots[0].total) + '</span></div>' +
    '<button class="btn btn-principal" type="button" data-ajouter>' + (B.vend ? 'Ajouter au panier' : 'Bientôt') + '</button></div>';
  const p0 = G.imgs[0];
  const preload = p0 && !ouverture && ctx.mode === 'live' ? '<link rel="preload" as="image" href="' + X.esc(X.urlImg(ctx, p0, 1080)) + '" imagesrcset="' + X.esc(X.srcset(ctx, p0)) + '" imagesizes="' + GRANDE + '" fetchpriority="high">' : '';
  let jsonld = X.produitJsonLd(b, ctx, G.imgs, titre, B.lots);
  // (une pièce d'une maison : son fil d'Ariane, dans la page et pour Google)
  const fil = ctx.maison ? M().ldFilPiece(b, ctx) : null;
  if (fil) { const x = Object.assign({}, jsonld); delete x['@context']; jsonld = { '@context': 'https://schema.org', '@graph': [x, fil] }; }
  return X.entetePage(b, ctx, { page: 'accueil', image: G.imgs[0], preload, jsonld, indexable: !!ctx.ventes, surImage: !!ouverture }) + X.tete(b, ctx) + '<main id="contenu"' + (ctx.maison ? ' class="m-piece"' : '') + '>' + (ctx.maison ? M().filPiece(b, ctx) : '') + ouverture + achat + s.filter(Boolean).join('') + '</main>' + X.pied(b, ctx) + barre + X.finPage(b, ctx, G.D);
}

// Les questions : une seule écriture pour la fiche et l'accueil d'une maison
function questions(b, ctx) {
  const X = V(), faq = X.faqComplete(b, ctx);
  return '<section class="s-section" id="faq"><div class="s-cadre s-faq"><div><h2 class="s-t2">Questions fréquentes</h2><p class="s-faq-aide">Une autre question ? <a ' + X.lien(ctx, 'contact') + '>Écrivez-nous</a>, nous répondons en général sous 48 heures ouvrées.</p></div>' +
    '<div class="faq-liste">' + faq.map((x) => '<details class="pli"><summary>' + X.t(x.q) + I.svg('bas') + '</summary><div class="pli-corps"><p>' + X.paragraphes(x.r) + '</p></div></details>').join('') + '</div></div></section>';
}

module.exports = { accueil, galerie, boite, questions, grandeImage };
