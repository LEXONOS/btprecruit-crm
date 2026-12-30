// La scène : ce qui fait qu'une boutique donne envie. Les plateaux d'Iris (le vrai produit détouré, posé dans un décor
// de studio aux couleurs de la marque : lib/comptoir/equipe/plateaux.js), leurs paires jour et soir (la même vue, la
// lampe éteinte puis allumée), le produit détouré seul, les vraies photos d'ambiance, et les morceaux de page qui s'en
// servent : l'ouverture, la galerie, la démonstration, les panneaux, les cotes, les moments.
// Tout se dégrade proprement : sans plateau, les mêmes morceaux prennent les plus belles vraies photos ; sans image du
// tout, un aplat de la couleur de la marque, jamais un grand vide blanc.
'use strict';
const K = require('../index');
const DA = require('../directions');
const T = require('../../sites/theme');

let _v = null;
const V = () => _v || (_v = require('./index')._interne);
const tableau = (x) => (Array.isArray(x) ? x : []);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const HEXA = /^#[0-9a-f]{6}$/i;

/* ── les images ── */
const gardee = (i) => !!i && !!i.chemin && i.garde !== false && i.role !== 'ecarte';
const plateauxDe = (b) => tableau(b && b.images).filter((i) => gardee(i) && i.plateau && i.plateau.id);
// Une vue du plateau et sa version du soir (même cadre, même décor : l'une se fond dans l'autre)
function paires(b) {
  const par = new Map();
  plateauxDe(b).forEach((i) => {
    const p = i.plateau, x = par.get(p.id) || { id: p.id, place: p.place, mur: p.mur, decor: p.decor, valeur: p.valeur || null, ordre: Number(i.ordre) || 0, jour: null, soir: null };
    if (p.moment === 'soir') x.soir = i; else x.jour = i;
    x.ordre = Math.min(x.ordre, Number(i.ordre) || 0);
    par.set(p.id, x);
  });
  return Array.from(par.values()).map((x) => (x.jour ? x : Object.assign(x, { jour: x.soir, soir: null }))).filter((x) => x.jour).sort((x, y) => x.ordre - y.ordre);
}
const paire = (b, places) => { const ps = paires(b); for (const pl of [].concat(places)) { const x = ps.find((y) => y.place === pl); if (x) return x; } return null; };
const allumable = (b) => paires(b).some((x) => x.jour && x.soir);
// Le produit détouré (fond transparent) : celui d'une variante, sinon le principal
function detoure(b, valeur) {
  const xs = tableau(obj(b && b.plateau).detoures).filter((d) => d && d.chemin && d.sha);
  return (valeur && xs.find((d) => d.valeur === valeur)) || xs.find((d) => !d.valeur) || xs[0] || null;
}
const detouresDe = (b) => tableau(obj(b && b.plateau).detoures).filter((d) => d && d.chemin && d.sha);
// Les vraies photos d'ambiance (elles ne montrent pas le produit : elles racontent le moment)
const ambiances = (b, usage) => tableau(b && b.images).filter((i) => gardee(i) && i.ambiance && (!usage || i.ambiance.usage === usage)).sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0));

/* ── les couleurs de la scène ── */
const lum = (h) => T.contraste(h, '#000000');
// Le mur de la page : celui de sa plus belle vue (la sienne, sinon celle d'une pièce de la maison), sinon l'accent éclairci
function murDe(b, voisins) {
  for (const p of [b].concat(voisins || [])) { const x = paire(p, ['large', 'pose', 'signature']); if (x && HEXA.test(x.mur || '')) return x.mur; }
  const p = obj(obj(b && b.da).palette), a = HEXA.test(p.accent || '') ? p.accent : '#C9A48B';
  return T.melange(a, '#ffffff', 0.45);
}
const satur = (h) => { const n = parseInt(String(h).slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, bb = n & 255; return (Math.max(r, g, bb) - Math.min(r, g, bb)) / 255; };
// Les variables de la scène, posées sur <html> : le mur, l'encre qui s'y lit, la nuit, le bouton qui se voit
function variables(b, voisins) {
  const p = obj(obj(b && b.da).palette), mur = murDe(b, voisins);
  const encre = HEXA.test(p.encre || '') ? p.encre : '#1b1b1f';
  const surMur = T.contraste(encre, mur) >= T.contraste('#ffffff', mur) ? T.lisible(encre, mur, 5.2) : '#ffffff';
  // (la couleur choisie pour la marque, telle quelle : la palette l'assombrit pour le texte, pas pour un aplat)
  const choisie = DA.hex(obj(b && b.da).accent_choisi) || p.accent;
  const vif = HEXA.test(choisie || '') && satur(choisie) > 0.28 ? choisie : null;
  const cta = vif || (HEXA.test(p.btn || '') ? p.btn : encre);
  const nuit = T.melange(mur, '#0b0e18', 0.87);
  const v = {
    '--mur': mur, '--mur-clair': T.melange(mur, '#ffffff', 0.72), '--mur-pale': T.melange(mur, '#ffffff', 0.88), '--mur-fonce': T.melange(mur, '#120c0a', 0.55), '--sur-mur': surMur,
    '--cta': cta, '--sur-cta': T.surCouleur(cta, '#141414'), '--nuit': nuit, '--nuit-surface': T.melange(nuit, '#ffffff', 0.07)
  };
  return Object.keys(v).map((k) => k + ':' + v[k]).join(';');
}

/* ── les morceaux ── */
// Une vue, et sa version du soir par-dessus (elle s'y fond quand la nuit tombe)
function paireHtml(ctx, x, o) {
  o = o || {};
  const X = V();
  return '<span class="s-paire' + (x.soir ? ' s-allumable' : '') + (o.classe ? ' ' + o.classe : '') + '"' + (o.nom ? ' style="view-transition-name:' + o.nom + '"' : '') + '>' +
    X.image(ctx, x.jour, { prioritaire: o.prioritaire, sizes: o.sizes || '100vw', max: o.max || 1920, w: o.w || 1440, alt: o.alt != null ? o.alt : (x.jour.alt || '') }) +
    (x.soir ? X.image(ctx, x.soir, { sizes: o.sizes || '100vw', max: o.max || 1920, w: o.w || 1440, alt: '' }).replace('<img ', '<img class="s-soir" fetchpriority="low" ') : '') + '</span>';
}
const interrupteur = (o) => { o = o || {}; return '<button class="s-inter' + (o.classe ? ' ' + o.classe : '') + '" type="button" data-inter aria-pressed="false"><span class="s-plaque" aria-hidden="true"><i></i></span><span class="s-allumer">' + (o.allumer || 'Allumer') + '</span><span class="s-eteindre">' + (o.eteindre || 'Éteindre') + '</span></button>'; };
function imgDetoure(ctx, b, o) {
  o = o || {};
  const d = o.detoure || detoure(b, o.valeur);
  if (!d) return '';
  return V().image(ctx, d, { sizes: o.sizes || '(max-width: 760px) 60vw, 30vw', max: o.max || 1080, w: o.w || 828, alt: o.alt || '', prioritaire: o.prioritaire });
}
// Une image seule pour une place : le plateau, sinon une scène du studio, sinon la plus belle vraie photo
function belleImage(b, sauf) {
  const X = V(), pris = sauf || new Set();
  const cands = paires(b).map((x) => x.jour).concat(['ouverture', 'large', 'pose', 'usage', 'moment'].reduce((t, p) => t.concat(X.studio(b, p)), []), X.galerie(b));
  return cands.find((i) => i && !pris.has(i.sha)) || null;
}

// La démonstration : le vrai produit détouré sur la couleur de la marque, ses vrais détails pointés du doigt
function demonstration(b, ctx, ok, o) {
  o = o || {};
  const X = V(), d = detoure(b), pts = tableau(obj(b.plateau).points).map((p) => ({ x: Number(p.x), y: Number(p.y), titre: ok(p.titre), texte: ok(p.texte) })).filter((p) => p.titre && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).slice(0, 6);
  if (!d || pts.length < 2) return '';
  const r = (d.largeur || 1) / (d.hauteur || 1);                     // la forme du produit : large ou haute
  const L = r >= 1 ? 46 : Math.max(16, 58 * r), H = L / r;           // en centièmes de la largeur de la scène
  const haut = Math.max(H + 10, 40), cx = 50, y0 = (haut - H) / 2;
  const g = pts.filter((p) => p.x < 0.5).sort((a, c) => a.y - c.y), dr = pts.filter((p) => p.x >= 0.5).sort((a, c) => a.y - c.y);
  // (jamais tout du même côté)
  while (g.length > dr.length + 1) dr.push(g.splice(g.reduce((m, p, k) => (p.x > g[m].x ? k : m), 0), 1)[0]);
  while (dr.length > g.length + 1) g.push(dr.splice(dr.reduce((m, p, k) => (p.x < dr[m].x ? k : m), 0), 1)[0]);
  const place = (xs, cote) => { xs.sort((a, c) => a.y - c.y); const n = xs.length; return xs.map((p, k) => { const px = cx - L / 2 + p.x * L, py = y0 + p.y * H, ly = haut * ((k + 0.5) / n) * 0.86 + haut * 0.07, lx = cote < 0 ? 25 : 75; return { p, px, py, lx, ly, cote }; }); };
  const tous = place(g, -1).concat(place(dr, 1));
  const f = (n) => Math.round(n * 100) / 100;
  return '<section class="s-demo" id="demonstration"><div class="s-cadre"><h2 class="s-t2">' + X.t(o.titre || 'De près') + '</h2>' +
    '<div class="s-demo-scene" style="--h:' + f(haut) + '"><svg viewBox="0 0 100 ' + f(haut) + '" preserveAspectRatio="none" aria-hidden="true">' + tous.map((x) => '<path d="M' + f(x.lx) + ' ' + f(x.ly) + 'H' + f(x.lx + (x.px - x.lx) * 0.45) + 'L' + f(x.px) + ' ' + f(x.py) + '"/>').join('') + '</svg>' +
    '<div class="s-demo-produit" style="width:' + f(L) + '%">' + imgDetoure(ctx, b, { detoure: d, sizes: '(max-width: 900px) 84vw, 46vw', max: 1440, w: 1080, alt: o.alt || '' }) + tous.map((x, k) => '<i class="s-point" style="left:' + f(x.p.x * 100) + '%;top:' + f(x.p.y * 100) + '%">' + (k + 1) + '</i>').join('') + '</div>' +
    '<ol class="s-demo-notes">' + tous.map((x) => '<li class="' + (x.cote < 0 ? 'g' : 'd') + '" style="--y:' + f(x.ly / haut * 100) + '%"><h3>' + X.t(x.p.titre) + '</h3>' + (x.p.texte ? '<p>' + X.t(x.p.texte) + '</p>' : '') + '</li>').join('') + '</ol></div></div></section>';
}

// Un détail du vrai produit, vu de près, pour un panneau sans image : autour d'un point de la démonstration, un différent à
// chaque panneau. Assez de points, un gros plan par panneau ; sinon le produit entier sur le premier, la couleur ailleurs.
function loupe(ctx, b, k, n) {
  const d = detoure(b), pts = tableau(obj(b.plateau).points).filter((p) => p && Number(p.x) >= 0 && Number(p.x) <= 1 && Number(p.y) >= 0 && Number(p.y) <= 1);
  if (!d) return '';
  const r = (d.largeur || 1) / (d.hauteur || 1), plans = pts.slice(0, n - 1);
  // (le premier panneau montre tout le produit ; les suivants s'approchent)
  if (k === 0) return '<span class="s-panneau-objet" aria-hidden="true">' + imgDetoure(ctx, b, { detoure: d, sizes: '(max-width: 820px) 60vw, 24vw' }) + '</span>';
  const p = plans[k - 1];
  if (!p) return '';
  const w = r >= 1 ? 190 : Math.max(96, 330 * r);                    // la largeur du produit agrandi, en centièmes du panneau
  return '<span class="s-loupe" aria-hidden="true" style="--x:' + Math.round(p.x * 1000) / 1000 + ';--y:' + Math.round(p.y * 1000) / 1000 + ';--w:' + Math.round(w) + '%">' + imgDetoure(ctx, b, { detoure: d, sizes: '(max-width: 820px) 150vw, 45vw', max: 1440, w: 1080 }) + '</span>';
}

// Les cotes : le produit détouré entre ses vraies mesures (lues dans la fiche, jamais estimées)
const CM = (n) => (Math.round(Number(n) * 10) / 10).toString().replace('.', ',') + ' cm';
function cotes(b) { const c = obj(obj(b && b.plateau).cotes); const n = (x) => (Number(x) > 0.5 && Number(x) < 400 ? Number(x) : null); return { h: n(c.hauteur_cm), l: n(c.largeur_cm), p: n(c.profondeur_cm) }; }
function dessinCotes(b, ctx) {
  const d = detoure(b), c = cotes(b);
  if (!d || !(c.h || c.l) || obj(b.plateau).angle === 'plongee') return '';
  return '<figure class="s-cotes"><div class="s-cotes-in" style="aspect-ratio:' + (d.largeur || 1) + '/' + (d.hauteur || 1) + '">' + imgDetoure(ctx, b, { detoure: d, sizes: '(max-width: 760px) 50vw, 24vw', w: 640, max: 828, alt: 'Dimensions : ' + [c.h ? CM(c.h) + ' de haut' : '', c.l ? CM(c.l) + ' de large' : ''].filter(Boolean).join(', ') }) +
    (c.h ? '<span class="s-cote-h" aria-hidden="true"><b>' + CM(c.h) + '</b></span>' : '') + (c.l ? '<span class="s-cote-l" aria-hidden="true"><b>' + CM(c.l) + '</b></span>' : '') + '</div></figure>';
}

module.exports = { paires, paire, allumable, detoure, detouresDe, ambiances, plateauxDe, murDe, variables, paireHtml, interrupteur, imgDetoure, belleImage, demonstration, loupe, cotes, dessinCotes, gardee, satur, lum, CM };
