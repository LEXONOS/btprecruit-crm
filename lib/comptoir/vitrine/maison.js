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

let _v = null;
const V = () => _v || (_v = require('./index')._interne);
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
  const cs = tableau((p.produit || {}).caracteristiques).filter((x) => x && x.nom && x.valeur);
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

/* ── les vignettes et la grille ── */
const TAILLES = { l: '(max-width: 760px) 100vw, 50vw', centre: '(max-width: 760px) 100vw, 50vw', s: '(max-width: 760px) 50vw, 25vw', m: '(max-width: 760px) 50vw, 33vw', plein: '100vw' };
function carte(p, ctx, forme, o) {
  o = o || {};
  const X = V(), cx = ctxDe(ctx, p), im = imagesCarte(p, forme), nom = nomDe(p), prix = prixDe(p), sp = specsDe(p);
  const col = o.collections ? (o.collections.find((x) => x.cle === collectionDe(p)) || {}).nom : '';
  const detail = [col, sp.matiere].filter(Boolean).join(', ');
  return '<a class="m-carte" data-forme="' + forme + '"' + (o.mobile ? ' data-mobile="' + o.mobile + '"' : '') + ' href="' + X.esc(adresse(ctx, p)) + '">' +
    '<span class="m-carte-image' + X.packshot(im.premiere) + '">' + (im.premiere ? X.image(cx, im.premiere, { sizes: TAILLES[forme] || TAILLES.m, w: forme === 'plein' || forme === 'l' || forme === 'centre' ? 1440 : 828, max: forme === 'plein' ? 1920 : 1440, alt: nom }) : '') +
    (im.seconde ? '<span class="m-carte-seconde' + X.packshot(im.seconde) + '">' + X.image(cx, im.seconde, { sizes: TAILLES[forme] || TAILLES.m, w: 828, max: 1440, alt: '' }) + '</span>' : '') + '</span>' +
    '<span class="m-carte-legende"><span class="m-ref">Réf. ' + X.esc(p._ref || '') + '</span><span class="m-carte-nom">' + X.t(nom) + '</span><span class="m-carte-prix">' + (prix != null ? prixTexte(prix) : 'Bientôt') + '</span>' +
    (detail ? '<span class="m-carte-detail">' + X.t(detail) + '</span>' : '') + '</span></a>';
}
// La grille des pièces : un rythme de magazine sur douze colonnes (une large et deux étroites, trois moyennes, deux
// étroites et une large, trois moyennes), la dernière rangée ajustée à ce qui reste
const RANGEES = [['l', 's', 's'], ['m', 'm', 'm'], ['s', 's', 'l'], ['m', 'm', 'm']];
function formes(n) {
  const out = [];
  for (let k = 0; out.length < n; k++) {
    const reste = n - out.length;
    if (reste >= 3) out.push(...RANGEES[k % RANGEES.length]);
    else if (reste === 2) out.push('l', 'l');
    else out.push(n === 1 ? 'plein' : 'plein');
  }
  return out.slice(0, n);
}
// (sur téléphone : deux colonnes ; la première pièce en pleine largeur, et la dernière aussi quand il en reste une seule)
function grille(ps, ctx, o) {
  // (une pièce seule ou restante en pleine largeur : centrée sur la moitié quand sa photo n'est pas assez grande)
  const fs = formes(ps.length).map((f, k) => (f === 'plein' && !pleineLargeur(imagesCarte(ps[k], 'plein').premiere) ? 'centre' : f));
  const plein = (k) => k === 0 || (k === ps.length - 1 && (ps.length - 1) % 2 === 1);
  return '<div class="m-grille">' + ps.map((p, k) => carte(p, ctx, fs[k], Object.assign({}, o, { mobile: plein(k) && ps.length > 2 ? 'plein' : null }))).join('') + '</div>';
}

/* ── l'en-tête et le pied d'une maison (et de ses pièces) ── */
function teteMaison(b, ctx) {
  const X = V(), m = ctx.maison ? null : b;
  const nom = (b.marque || {}).nom || b.nom;
  const logo = X.imgLogo(b, ctx, (X.logoVitrine(b) || {}).symbole ? 'horizontal' : 'mot', 26);
  const journal = ctx.maison ? !!ctx.maison.journal : tableau((m || {}).guides).some((g) => g && g.slug);
  const actif = (page) => (ctx.page === page ? ' aria-current="page"' : '');
  const liens = '<a ' + lienM(ctx, null, 'pieces') + '>Pièces</a><a ' + lienM(ctx, null, 'collections') + '>Collections</a><a ' + lienM(ctx, 'pieces') + actif('pieces') + '>Index</a>' +
    (journal ? '<a ' + lienM(ctx, 'journal') + actif('journal') + '>Journal</a>' : '') + '<a ' + lienM(ctx, 'atelier') + actif('atelier') + '>Atelier</a>';
  return '<a class="sauter" href="#contenu">Aller au contenu</a>' + X.annonce(b, ctx) +
    '<header class="tete m-tete"><div class="cadre m-tete-in"><a class="marque-nom' + (logo ? ' a-logo' : '') + '" ' + lienM(ctx, null) + ' aria-label="' + X.t(nom) + ', accueil">' + (logo || X.t(nom)) + '</a>' +
    '<nav class="m-nav" aria-label="Navigation">' + liens + '</nav>' +
    '<details class="m-menu"><summary>Menu</summary><nav class="m-menu-liens" aria-label="Navigation">' + liens + '<a ' + X.lien(ctx, 'suivi') + '>Suivi de commande</a><a ' + X.lien(ctx, 'contact') + '>Contact</a></nav></details>' +
    '<button class="m-panier" type="button" data-ouvrir-panier aria-label="Ouvrir le panier"><span class="m-panier-mot">Panier</span><span class="compte" aria-live="polite">0</span></button></div></header>';
}
function piedMaison(b, ctx) {
  const X = V(), mq = b.marque || {}, nom = mq.nom || b.nom, v = X.L.vendeur(ctx.vendeur);
  const lg = X.logoVitrine(b);
  const grand = lg && lg.fichiers && lg.fichiers.mot && ctx.urlMarque ? '<img class="m-pied-logo" src="' + X.esc(ctx.urlMarque(lg.fichiers.mot)) + '" alt="' + X.t(nom) + '">' : '<span class="m-pied-mot" style="--n:' + Math.max(4, Math.min(24, String(X.nettoie(nom)).length)) + '">' + X.t(nom) + '</span>';
  // (sur la fiche d'une pièce aussi, seulement les collections qui ont une pièce en ligne : le pied des fiches d'Allumo
  // listait les appliques et les lampes de bureau retirées, vers des pages qui n'existent pas)
  const cols = ctx.maison ? (ctx.maison.collections || []).filter((c) => !(ctx.maison.produits || []).length || (ctx.maison.produits || []).some((p) => collectionDe(p) === c.cle)) : collections(b, pieces(ctx));
  return '<footer class="pied m-pied"><div class="cadre"><div class="m-pied-grille">' +
    '<div><p class="m-pied-titre">' + X.t(nom) + '</p><p>' + X.t(mq.slogan || ((b.contenu || {}).hero || {}).texte || '') + '</p></div>' +
    (cols && cols.length ? '<div><p class="m-pied-titre">Collections</p><ul>' + cols.map((c) => '<li><a ' + lienM(ctx, 'collections/' + adresseDe(c)) + '>' + X.t(c.nom) + '</a></li>').join('') + '</ul></div>' : '') +
    '<div><p class="m-pied-titre">Aide</p><ul><li><a ' + X.lien(ctx, 'suivi') + '>Suivi de commande</a></li><li><a ' + X.lien(ctx, 'livraison-retours') + '>Livraison et retours</a></li><li><a ' + X.lien(ctx, 'retractation') + '>Renoncer au contrat ici</a></li><li><a ' + lienM(ctx, null, 'faq') + '>Questions fréquentes</a></li><li><a ' + X.lien(ctx, 'contact') + '>Contact</a></li></ul></div>' +
    '<div><p class="m-pied-titre">Informations</p><ul><li><a ' + X.lien(ctx, 'cgv') + '>Conditions de vente</a></li><li><a ' + X.lien(ctx, 'mentions-legales') + '>Mentions légales</a></li><li><a ' + X.lien(ctx, 'confidentialite') + '>Confidentialité</a></li><li><a ' + X.lien(ctx, 'avis') + '>Avis clients</a></li></ul></div>' +
    '<div><p class="m-pied-titre">Paiement</p><p>Paiement sécurisé par Stripe : carte bancaire, Apple Pay, Google Pay.</p></div>' +
    '</div><div class="m-pied-signature" aria-hidden="true">' + grand + '</div>' +
    '<div class="pied-bas m-pied-bas"><span>© ' + ctx.date.getFullYear() + ' ' + X.t(nom) + '</span><span>Prix en euros TTC' + (v.franchise ? ', ' + X.L.FRANCHISE_COURTE : '') + '</span></div></div></footer>';
}

/* ── les morceaux de page ── */
function filAriane(ctx, etapes) {
  const X = V();
  return '<nav class="m-fil cadre" aria-label="Fil d\'Ariane"><ol>' + etapes.map((e, k) => '<li>' + (k < etapes.length - 1 ? '<a ' + e.lien + '>' + X.t(e.nom) + '</a>' : '<span aria-current="page">' + X.t(e.nom) + '</span>') + '</li>').join('') + '</ol></nav>';
}
function ldFil(ctx, etapes) {
  return { '@type': 'BreadcrumbList', itemListElement: etapes.map((e, k) => ({ '@type': 'ListItem', position: k + 1, name: V().nettoie(e.nom), item: e.url })) };
}
// L'ouverture : la plus belle scène des pièces (dans l'ordre de leur rang), son film par-dessus s'il vit ; sinon la
// vraie photo de la première pièce
function scenePrincipale(ps) {
  const X = V();
  for (const p of ps) { const x = X.studio(p, 'large')[0] || X.studio(p, 'ouverture')[0]; if (x) return { p, img: x, studio: true }; }
  // (une vraie photo en paysage, assez grande, ouvre la maison en pleine largeur ; sinon la première, cadrée)
  for (const p of ps) { const x = X.reellesDe(p, X.galerie(p)).find(pleineLargeur); if (x) return { p, img: x }; }
  for (const p of ps) { const x = X.reellesDe(p, X.galerie(p))[0]; if (x) return { p, img: x }; }
  return null;
}
function imageAvecFilm(ctx, p, img, o) {
  const X = V(), cx = ctxDe(ctx, p);
  const f = X.filmVivant(img);
  return X.image(cx, img, o) + (f ? X.filmHtml(cx, f, { surImage: true, classe: 'm-film' }) : '');
}
function compositionHtml(x, ctx, o) {
  const X = V();
  const total = x.ps.reduce((s, p) => s + (prixDe(p) || 0), 0);
  let img = null, de = null;
  for (const p of x.ps) { const y = X.studio(p, 'large')[0] || X.studio(p, 'moment')[0] || X.studio(p, 'ouverture')[0]; if (y) { img = y; de = p; break; } }
  if (!img) { de = x.ps[0]; img = X.reellesDe(de, X.galerie(de))[0] || null; }
  const tag = o && o.titre === 'h3' ? 'h3' : 'h2';
  return '<article class="m-compo">' + (img ? '<figure class="m-compo-image' + X.packshot(img) + '">' + imageAvecFilm(ctx, de, img, { sizes: '(max-width: 900px) 100vw, 60vw', w: 1440, max: 1920, alt: '' }) + '</figure>' : '') +
    '<div class="m-compo-texte"><' + tag + ' class="m-titre-m">' + X.t(x.nom) + '</' + tag + '>' + (x.texte ? '<p>' + X.t(x.texte) + '</p>' : '') +
    '<ul class="m-compo-liste">' + x.ps.map((p) => '<li><a href="' + X.esc(adresse(ctx, p)) + '"><span class="m-ref">Réf. ' + X.esc(p._ref || '') + '</span><span>' + X.t(nomDe(p)) + '</span><span class="m-compo-prix">' + (prixDe(p) != null ? prixTexte(prixDe(p)) : '') + '</span></a></li>').join('') + '</ul>' +
    (total > 0 ? '<p class="m-compo-total"><span>L\'ensemble</span><span>' + prixTexte(total) + '</span></p>' : '') + '</div></article>';
}
function entete(titre, id, droite) {
  return '<header class="m-entete"><h2 class="m-titre-l" id="' + id + '">' + titre + '</h2>' + (droite || '') + '</header>';
}

/* ── l'accueil ── */
function accueil(m, ctx) {
  const X = V(), c = m.contenu || {}, h = c.hero || {}, mq = m.marque || {}, nom = mq.nom || m.nom;
  const F = X.faits(m), ok = (x) => X.fiable(x, F);
  const ps = pieces(ctx), cols = collections(m, ps), compos = compositions(m, ps);
  const titre = ok(h.titre) || X.nettoie(mq.slogan || nom);
  const sc = scenePrincipale(ps);
  const prixs = ps.map(prixDe).filter((x) => x != null);
  const meta = ps.length ? ps.length + ' pièce' + (ps.length > 1 ? 's' : '') + (cols.length > 1 ? ', ' + cols.length + ' collections' : '') + fourchette(prixs) : 'Les pièces arrivent très bientôt.';
  const s = [];
  s.push('<section class="m-ouverture">' + (sc ? '<figure class="m-ouverture-image' + X.packshot(sc.img) + (sc.studio || pleineLargeur(sc.img) ? '' : ' cadree') + '">' + imageAvecFilm(ctx, sc.p, sc.img, { prioritaire: true, sizes: '100vw', max: 1920, w: 1600, alt: '' }) + '</figure>' : '') +
    '<div class="cadre m-ouverture-texte"><h1 class="m-titre-xxl">' + X.t(titre) + '</h1><div class="m-ouverture-cote">' + (ok(h.texte) ? '<p>' + X.t(ok(h.texte)) + '</p>' : '') +
    '<p class="m-meta">' + X.esc(meta) + '</p>' + (ps.length ? '<p><a class="m-lien" ' + lienM(ctx, null, 'pieces') + '>Voir les pièces</a></p>' : '') + '</div></div></section>');
  if (cols.length > 1) {
    s.push('<section class="m-section" id="collections" aria-labelledby="t-collections"><div class="cadre">' + entete('Collections', 't-collections') + '<ol class="m-collections">' + cols.map((x) => {
      const vs = x.ps.slice(0, 3).map((p) => { const i = imagesCarte(p, 's').premiere; return i ? '<span class="m-vignette' + X.packshot(i) + '">' + X.image(ctxDe(ctx, p), i, { sizes: '120px', w: 256, max: 384, alt: '' }) + '</span>' : ''; }).join('');
      return '<li><a class="m-collection" ' + lienM(ctx, 'collections/' + adresseDe(x)) + '><span class="m-collection-nom">' + X.t(x.nom) + '</span><span class="m-collection-n">' + x.ps.length + ' pièce' + (x.ps.length > 1 ? 's' : '') + '</span>' +
        (ok(x.texte) ? '<span class="m-collection-texte">' + X.t(V().court(ok(x.texte), 200)) + '</span>' : '') + '<span class="m-collection-vignettes" aria-hidden="true">' + vs + '</span></a></li>';
    }).join('') + '</ol></div></section>');
  }
  s.push('<section class="m-section" id="pieces" aria-labelledby="t-pieces"><div class="cadre">' + entete('Les pièces', 't-pieces', ps.length > 3 ? '<a class="m-lien" ' + lienM(ctx, 'pieces') + '>L\'index des pièces</a>' : '') +
    (ps.length ? grille(ps, ctx, { collections: cols }) : '<p class="m-meta">Les pièces arrivent très bientôt.</p>') + '</div></section>');
  if (compos.length) s.push('<section class="m-section" id="compositions" aria-labelledby="t-compos"><div class="cadre">' + entete('Compositions', 't-compos') + '<div class="m-compos">' + compos.map((x) => compositionHtml(x, ctx, { titre: 'h3' })).join('') + '</div></div></section>');
  // l'atelier : l'histoire, et les engagements (les chiffres sont ceux du code)
  const hi = c.histoire || {}, paras = String(hi.texte || '').split(/\n{2,}/).map(ok).filter(Boolean);
  const eng = tableau(c.engagements).map((x) => ({ titre: ok(x && x.titre), texte: ok(x && x.texte) })).filter((x) => x.titre && x.texte).slice(0, 3);
  if (paras.length || eng.length) {
    s.push('<section class="m-section m-atelier" aria-labelledby="t-atelier"><div class="cadre">' + entete(X.t(ok(hi.titre) || 'L\'atelier'), 't-atelier', '<a class="m-lien" ' + lienM(ctx, 'atelier') + '>Lire l\'atelier</a>') +
      (paras.length ? '<div class="m-colonnes">' + paras.slice(0, 2).map((x) => '<p>' + X.t(x) + '</p>').join('') + '</div>' : '') +
      (eng.length ? '<ul class="m-engagements">' + eng.map((x) => '<li><strong>' + X.t(x.titre) + '</strong><p>' + X.t(x.texte) + '</p></li>').join('') + '</ul>' : '') + '</div></section>');
  }
  const gs = tableau(m.guides).filter((g) => g && g.slug).slice(0, 3);
  if (gs.length) s.push('<section class="m-section" aria-labelledby="t-journal"><div class="cadre">' + entete('Journal', 't-journal', '<a class="m-lien" ' + lienM(ctx, 'journal') + '>Tout le journal</a>') + '<ol class="m-articles">' + gs.map((g) => article(g, m, ctx)).join('') + '</ol></div></section>');
  const faq = X.faqComplete(m, ctx);
  s.push('<section class="m-section" id="faq" aria-labelledby="t-faq"><div class="cadre m-faq">' + entete('Questions', 't-faq') + '<div class="faq-liste">' + faq.map((x) => '<details class="pli"><summary>' + X.t(x.q) + X.I.svg('bas') + '</summary><div class="pli-corps"><p>' + X.paragraphes(x.r) + '</p></div></details>').join('') + '</div>' +
    '<p class="m-meta">Une autre question ? <a ' + X.lien(ctx, 'contact') + '>Écrivez-nous</a>, nous répondons en général sous 48 heures ouvrées.</p></div></section>');
  const url = urlM(ctx, null);
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebSite', name: nom, url, inLanguage: 'fr-FR' },
    { '@type': 'OnlineStore', name: nom, url, description: ok(h.texte) || X.nettoie(mq.slogan || ''), logo: X.logoVitrine(m) && ctx.urlMarque && ctx.mode === 'live' ? ctx.origine + ctx.urlMarque((X.logoVitrine(m).fichiers || {}).monogramme || (X.logoVitrine(m).fichiers || {}).mot || '') : undefined },
    { '@type': 'ItemList', name: nom, itemListElement: ps.map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: ctx.origine + adresse(ctx, p), name: nomDe(p) })) },
    { '@type': 'FAQPage', mainEntity: faq.map((x) => ({ '@type': 'Question', name: X.nettoie(x.q), acceptedAnswer: { '@type': 'Answer', text: X.nettoie(x.r) } })) }
  ] };
  const og = sc ? { p: sc.p, img: sc.img } : null;
  return page(m, ctx, { page: 'accueil', titreComplet: X.nettoie(c.meta_titre || (titre + ' | ' + nom)), description: c.meta_description || h.texte, og, jsonld }, s.join(''));
}
function page(m, ctx, o, corps) {
  const X = V();
  return X.entetePage(m, ctx, { page: o.page, site: true, titre: o.titre, titreComplet: o.titreComplet, description: o.description, imageAbsolue: o.og && ctx.urlImageAbsolueDe ? ctx.urlImageAbsolueDe(o.og.p, o.og.img) : null, jsonld: o.jsonld, indexable: !!ctx.ventes }) +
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
  const corps = filAriane(ctx, etapes) +
    '<header class="cadre m-tete-page"><h1 class="m-titre-xxl">' + X.t(seo.h1 || x.nom) + '</h1><div class="m-tete-cote">' + (ok(x.texte) ? '<p>' + X.t(ok(x.texte)) + '</p>' : '') +
    '<p class="m-meta">' + x.ps.length + ' pièce' + (x.ps.length > 1 ? 's' : '') + fourchette(prixs) + '</p></div></header>' +
    '<section class="m-section m-section-premiere" aria-label="Les pièces de la collection"><div class="cadre">' + grille(x.ps, ctx, { collections: cols }) + '</div></section>' +
    (compos.length ? '<section class="m-section" aria-labelledby="t-compos"><div class="cadre">' + entete('Avec ' + (compos.length > 1 ? 'ces compositions' : 'cette composition'), 't-compos') + '<div class="m-compos">' + compos.map((y) => compositionHtml(y, ctx, { titre: 'h3' })).join('') + '</div></div></section>' : '') +
    (autres.length ? '<section class="m-section" aria-labelledby="t-autres"><div class="cadre">' + entete('Les autres collections', 't-autres') + '<ul class="m-liste-liens">' + autres.map((y) => '<li><a ' + lienM(ctx, 'collections/' + adresseDe(y)) + '><span>' + X.t(y.nom) + '</span><span class="m-meta">' + y.ps.length + ' pièce' + (y.ps.length > 1 ? 's' : '') + '</span></a></li>').join('') + '</ul></div></section>' : '');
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
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Index des pièces', url: urlM(ctx, 'pieces') }];
  const lignes = ps.map((p) => {
    const sp = specsDe(p), im = imagesCarte(p, 's').premiere, col = (cols.find((x) => x.cle === collectionDe(p)) || {}).nom || '';
    return '<li><a class="m-index-ligne" href="' + X.esc(adresse(ctx, p)) + '"><span class="m-index-ref">' + X.esc(p._ref) + '</span><span class="m-index-nom">' + X.t(nomDe(p)) + '</span>' +
      '<span class="m-index-col">' + X.t(col) + '</span><span class="m-index-mat">' + X.t(sp.matiere) + '</span><span class="m-index-dim">' + X.t(sp.dimensions) + '</span><span class="m-index-prix">' + (prixDe(p) != null ? prixTexte(prixDe(p)) : '') + '</span>' +
      (im ? '<span class="m-index-apercu' + X.packshot(im) + '" aria-hidden="true">' + X.image(ctxDe(ctx, p), im, { sizes: '280px', w: 384, max: 640, alt: '' }) + '</span>' : '') + '</a></li>';
  }).join('');
  const corps = filAriane(ctx, etapes) +
    '<header class="cadre m-tete-page"><h1 class="m-titre-xxl">Index</h1><div class="m-tete-cote"><p>Toutes les pièces ' + X.t(V().deNom(nom)) + ', avec leur matière, leurs dimensions et leur prix.</p><p class="m-meta">' + ps.length + ' pièce' + (ps.length > 1 ? 's' : '') + fourchette(prixs) + '</p></div></header>' +
    '<section class="m-section m-section-premiere" aria-label="Les pièces"><div class="cadre"><div class="m-index-tete" aria-hidden="true"><span>Réf.</span><span>Pièce</span><span>Collection</span><span>Matière</span><span>Dimensions</span><span>Prix</span></div><ol class="m-index">' + lignes + '</ol></div></section>';
  const jsonld = { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'ItemList', name: 'Index des pièces', itemListElement: ps.map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: ctx.origine + adresse(ctx, p), name: nomDe(p) })) }] };
  return page(m, ctx, { page: 'pieces', titreComplet: 'Index des pièces | ' + X.nettoie(nom), description: 'Les ' + ps.length + ' pièces ' + X.nettoie(V().deNom(nom)) + ' : matières, dimensions et prix.', jsonld }, corps);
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
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'L\'atelier', url: urlM(ctx, 'atelier') }];
  const faitsVente = ['Livraison en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés, ' + (l.gratuite ? 'offerte' : Number(l.seuil_gratuite) > 0 ? 'offerte dès ' + prixTexte(l.seuil_gratuite) : 'suivie') + '.', r.retours_jours + ' jours pour changer d\'avis.', 'Paiement sécurisé par Stripe.'];
  const corps = filAriane(ctx, etapes) +
    '<header class="cadre m-tete-page"><h1 class="m-titre-xxl">' + X.t(ok(hi.titre) || 'L\'atelier') + '</h1><div class="m-tete-cote">' + (paras[0] ? '<p>' + X.t(paras[0]) + '</p>' : '') + '</div></header>' +
    (sc ? '<figure class="m-pleine' + X.packshot(sc.img) + '">' + imageAvecFilm(ctx, sc.p, sc.img, { sizes: '100vw', w: 1600, max: 1920, alt: '' }) + '</figure>' : '') +
    (paras.length > 1 ? '<section class="m-section"><div class="cadre m-colonnes">' + paras.slice(1).map((x) => '<p>' + X.t(x) + '</p>').join('') + '</div></section>' : '') +
    (choix.length ? '<section class="m-section" aria-labelledby="t-choix"><div class="cadre">' + entete(X.t(ok(sel.titre) || 'Comment nous choisissons'), 't-choix') + '<div class="m-colonnes">' + choix.map((x) => '<p>' + X.t(x) + '</p>').join('') + '</div></div></section>' : '') +
    (eng.length ? '<section class="m-section" aria-labelledby="t-eng"><div class="cadre">' + entete('Nos engagements', 't-eng') + '<ul class="m-engagements">' + eng.map((x) => '<li><strong>' + X.t(x.titre) + '</strong><p>' + X.t(x.texte) + '</p></li>').join('') + '</ul></div></section>' : '') +
    '<section class="m-section" aria-labelledby="t-vente"><div class="cadre">' + entete('Commander', 't-vente') + '<ul class="m-faits">' + faitsVente.map((x) => '<li>' + X.esc(x) + '</li>').join('') + '</ul>' +
    '<p class="m-meta"><a ' + X.lien(ctx, 'livraison-retours') + '>Livraison et retours</a>, <a ' + X.lien(ctx, 'contact') + '>contact</a>.</p></div></section>';
  return page(m, ctx, { page: 'atelier', titreComplet: X.nettoie((ok(hi.titre) || 'L\'atelier') + ' | ' + nom), description: paras[0] || choix[0] || '', og: sc, jsonld: { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'AboutPage', name: X.nettoie(nom), url: urlM(ctx, 'atelier') }] } }, corps);
}

/* ── le journal (les articles de Jeanne pour la maison) ── */
function article(g, m, ctx) {
  const X = V();
  return '<li><a class="m-article" ' + lienM(ctx, 'journal/' + g.slug) + '><span class="m-article-titre">' + X.t(g.titre) + '</span>' + (g.chapo ? '<span class="m-article-chapo">' + X.t(X.court(X.nettoie(g.chapo), 180)) + '</span>' : '') + '<span class="m-meta">' + (Number(g.mots) > 0 ? Math.max(1, Math.round(g.mots / 220)) + ' min de lecture' : 'Article') + '</span></a></li>';
}
function pageJournal(m, ctx) {
  const X = V(), nom = (m.marque || {}).nom || m.nom, gs = tableau(m.guides).filter((g) => g && g.slug);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Journal', url: urlM(ctx, 'journal') }];
  const corps = filAriane(ctx, etapes) + '<header class="cadre m-tete-page"><h1 class="m-titre-xxl">Journal</h1><div class="m-tete-cote"><p>Choisir, placer, éclairer : ce que nous avons appris en composant ' + X.t(nom) + '.</p></div></header>' +
    '<section class="m-section m-section-premiere"><div class="cadre"><ol class="m-articles m-articles-tous">' + gs.map((g) => article(g, m, ctx)).join('') + '</ol></div></section>';
  return page(m, ctx, { page: 'journal', titreComplet: 'Journal | ' + X.nettoie(nom), description: 'Les articles ' + X.nettoie(V().deNom(nom)) + ' : choisir, placer et éclairer ses pièces.', jsonld: { '@context': 'https://schema.org', '@graph': [ldFil(ctx, etapes), { '@type': 'Blog', name: 'Journal ' + X.nettoie(nom), url: urlM(ctx, 'journal') }] } }, corps);
}
function pageArticle(m, ctx, g) {
  const X = V(), nom = (m.marque || {}).nom || m.nom, F = X.faits(m), ok = (y) => X.fiable(y, F);
  const ps = pieces(ctx);
  // (les pièces dont l'article parle : leur identifiant de fiche chez le fournisseur, comme Jeanne les a reçues)
  const liees = tableau(g.pieces).map((ref) => ps.find((p) => String(((p.source || {}).cj || {}).pid || '') === String(ref) || String(p.id) === String(ref))).filter(Boolean).slice(0, 4);
  const etapes = [{ nom: 'Accueil', lien: lienM(ctx, null), url: urlM(ctx, null) }, { nom: 'Journal', lien: lienM(ctx, 'journal'), url: urlM(ctx, 'journal') }, { nom: g.titre, url: urlM(ctx, 'journal/' + g.slug) }];
  const sections = tableau(g.sections).map((x) => '<h2>' + X.t(x.titre) + '</h2>' + tableau(x.paragraphes).map((p) => ok(p)).filter(Boolean).map((p) => '<p>' + X.t(p) + '</p>').join('') + (tableau(x.liste).length ? '<ul>' + x.liste.map((y) => '<li>' + X.t(y) + '</li>').join('') + '</ul>' : '')).join('');
  const faq = tableau(g.faq).filter((x) => x && x.q && ok(x.r));
  const corps = filAriane(ctx, etapes) + '<article class="cadre m-lecture"><header><h1 class="m-titre-xl">' + X.t(g.titre) + '</h1>' + (ok(g.chapo) ? '<p class="m-chapo">' + X.t(ok(g.chapo)) + '</p>' : '') + '</header>' + sections +
    (faq.length ? '<h2>Questions</h2>' + faq.map((x) => '<h3>' + X.t(x.q) + '</h3><p>' + X.t(ok(x.r)) + '</p>').join('') : '') + (ok(g.appel) ? '<p class="m-appel">' + X.t(ok(g.appel)) + '</p>' : '') + '</article>' +
    (liees.length ? '<section class="m-section" aria-labelledby="t-liees"><div class="cadre">' + entete('Les pièces de l\'article', 't-liees') + grille(liees, ctx, { collections: collections(m, ps) }) + '</div></section>' : '');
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
  const memes = ps.filter((p) => p.slug !== b.slug && col && collectionDe(p) === col).slice(0, 3);
  const autres = memes.length ? memes : ps.filter((p) => p.slug !== b.slug).slice(0, 3);
  const compo = (ctx.maison.compositions || []).map((x) => Object.assign({}, x, { ps: x.pids.map((pid) => ps.find((p) => String(((p.source || {}).cj || {}).pid || '') === String(pid))).filter(Boolean) }))
    .find((x) => x.ps.length >= 2 && moi && x.ps.some((p) => p.slug === b.slug));
  let s = '';
  if (compo) s += '<section class="m-section" aria-labelledby="t-compo-piece"><div class="cadre">' + entete('Dans la composition', 't-compo-piece') + '<div class="m-compos">' + compositionHtml(compo, ctx, { titre: 'h3' }) + '</div></div></section>';
  if (autres.length) s += '<section class="m-section" aria-labelledby="t-meme"><div class="cadre">' + entete(memes.length && cx ? 'De la même collection' : 'Les autres pièces', 't-meme', '<a class="m-lien" ' + (memes.length && cx ? lienM(ctx, 'collections/' + adresseDe(cx)) : lienM(ctx, 'pieces')) + '>' + (memes.length && cx ? X.t(cx.nom) : 'L\'index des pièces') + '</a>') +
    '<div class="m-grille m-grille-3">' + autres.map((p) => carte(p, ctx, 'm', { collections: ctx.maison.collections || [] })).join('') + '</div></div></section>';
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

module.exports = { fourchette, assezGrande, pleineLargeur, nomDe, adresseDe, adresseCollection, PAGES_MAISON, pageMaison, pieces, specsDe, collections, compositions, formes, carte, grille, teteMaison, piedMaison, accueil, pageCollection, pageIndex, pageAtelier, pageJournal, pageArticle, pages, chemins, unePage, filPiece, ldFilPiece, autourDePiece, contextePourPieces };
