// La planche de marque d'une piste : ce qu'une agence présente au client pour qu'il choisisse. Le logo sur ses fonds,
// l'icône à toutes les tailles, le sceau, la palette, les caractères, et la marque appliquée : la boutique, le profil
// des réseaux, le colis. Tout est dessiné en tracés (aucune police à charger) : la planche s'ouvre telle quelle dans
// le Comptoir, et se rend en image pour que Salomé la juge comme Louis la verra.
'use strict';
const LT = require('./logotype');
const TY = require('./typotheque');

const L = 1600, H = 2000, M = 56, G = 16;
const PAPIER = '#ECEAE5', ETIQ = '#6E6A63', NOIR = '#1A1917', KRAFT = '#C7A47C';
const nb = LT.nb, esc = LT.esc;
const SANS = 'inter';

// Un SVG de logo posé dans un rectangle, centré, à la taille qui tient (largeur et hauteur maximales)
function dedans(svg, x, y, wMax, hMax) {
  const m = String(svg).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!m) return '';
  const w = Number(m[1]), h = Number(m[2]), k = Math.min(wMax / w, hMax / h);
  const corps = String(svg).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>[\s\S]*?<\/title>/, '');
  return '<g transform="translate(' + nb(x - w * k / 2) + ' ' + nb(y - h * k / 2) + ') scale(' + (Math.round(k * 100000) / 100000) + ')">' + corps + '</g>';
}
// Le même, aligné à gauche sur x (centré en hauteur sur cy) : un logo d'en-tête
function aGauche(svg, x, cy, wMax, hMax) {
  const m = String(svg).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!m) return '';
  const w = Number(m[1]), h = Number(m[2]), k = Math.min(wMax / w, hMax / h);
  return dedans(svg, x + w * k / 2, cy, wMax, hMax);
}
function rect(x, y, w, h, fill, o) { o = o || {}; return '<rect x="' + nb(x) + '" y="' + nb(y) + '" width="' + nb(w) + '" height="' + nb(h) + '"' + (o.r ? ' rx="' + nb(o.r) + '"' : '') + ' fill="' + esc(fill) + '"' + (o.trait ? ' stroke="' + esc(o.trait) + '" stroke-width="' + (o.ep || 1) + '"' : '') + '/>'; }
function etiquette(t, x, y, o) { o = o || {}; return LT.poser(t, SANS, o.taille || 14, o.couleur || ETIQ, x, y, { poids: o.poids || 500, ancre: o.ancre, approche: 0 }); }
// Les lignes d'un texte coupé à la largeur voulue (mesuré lettre à lettre, comme il sera dessiné)
function lignes(t, cle, taille, o, largeur, max) {
  const mots = String(t || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  mots.forEach((m) => {
    const essai = cur ? cur + ' ' + m : m;
    if (cur && LT.ligne(essai, cle, taille, o).avance > largeur) { out.push(cur); cur = m; } else cur = essai;
  });
  if (cur) out.push(cur);
  if (max && out.length > max) { const reste = out.slice(0, max); reste[max - 1] = reste[max - 1].replace(/[,;:.]?\s*\S*$/, '') + '…'; return reste; }
  return out;
}
// Le plus grand corps (parmi ceux proposés) où le texte tient dans le nombre de lignes voulu ; sinon le plus petit, coupé
function ajuste(t, cle, tailles, largeur, max, o) {
  for (const z of tailles) { const ls = lignes(t, cle, z, o, largeur); if (ls.length <= max) return { taille: z, lignes: ls }; }
  const z = tailles[tailles.length - 1];
  return { taille: z, lignes: lignes(t, cle, z, o, largeur, max) };
}
function bloc(t, cle, tailles, couleur, x, y, largeur, max, o) {
  o = o || {};
  const a = ajuste(t, cle, tailles, largeur, max, o);
  return a.lignes.map((l, i) => LT.poser(l, cle, a.taille, couleur, x, y + i * a.taille * 1.2, Object.assign({}, o, { ancre: 'debut' }))).join('');
}
function paragraphe(t, cle, taille, couleur, x, y, largeur, o) {
  o = o || {};
  const interligne = o.interligne || taille * 1.45;
  return lignes(t, cle, taille, o, largeur, o.max).map((l, i) => LT.poser(l, cle, taille, couleur, x, y + i * interligne, Object.assign({}, o, { ancre: 'debut' }))).join('');
}
// une photo dans un cadre : recadrée (comme un réseau la montre) ou entière (comme la fiche produit), et multipliée sur
// la couleur du cadre pour que son fond blanc la prenne (comme la vitrine le fait)
function photo(uri, x, y, w, h, id, multiplie, entiere) {
  if (!uri) return '';
  const m = entiere ? Math.min(w, h) * 0.06 : 0;
  return '<clipPath id="' + id + '"><rect x="' + nb(x) + '" y="' + nb(y) + '" width="' + nb(w) + '" height="' + nb(h) + '"/></clipPath><image clip-path="url(#' + id + ')" x="' + nb(x + m) + '" y="' + nb(y + m) + '" width="' + nb(w - 2 * m) + '" height="' + nb(h - 2 * m) + '" preserveAspectRatio="xMidYMid ' + (entiere ? 'meet' : 'slice') + '"' + (multiplie ? ' style="mix-blend-mode:multiply"' : '') + ' href="' + esc(uri) + '"/>';
}

// p : la piste (typo, casse, titres, texte, nom, idee) ; v : ses versions (logotype.versions) ; c : les couleurs de la
// boutique (palette de la direction) ; d : les données de la boutique (nom, titre du produit, prix, puces, slogan,
// catégorie, photo en data URI) ; n : le numéro de la piste.
function planche(p, v, c, d, n) {
  d = d || {};
  const nom = d.nom || 'Marque';
  const titres = p.titres || 'newsreader', texte = p.texte || 'inter';
  const out = [];
  out.push(rect(0, 0, L, H, PAPIER));
  // l'en-tête : la piste, son idée
  out.push(etiquette('Piste ' + n, M, 74, { taille: 15, poids: 600 }));
  out.push(LT.poser(p.nom || 'Piste ' + n, SANS, 34, NOIR, M, 120, { poids: 650, approche: -0.01 }));
  out.push(paragraphe(p.idee || '', SANS, 17, ETIQ, M + 760, 92, 728, { poids: 450, max: 3 }));

  // le logo sur ses trois fonds
  const yA = 160, hA = 520, wA1 = 968, xA2 = M + wA1 + G, wA2 = L - M - xA2, hA2 = (hA - G) / 2;
  out.push(rect(M, yA, wA1, hA, c.fond));
  out.push(dedans(v.mot, M + wA1 / 2, yA + hA / 2, wA1 * 0.62, 150));
  out.push(rect(xA2, yA, wA2, hA2, c.encre));
  out.push(dedans(v.mot_inverse, xA2 + wA2 / 2, yA + hA2 / 2, wA2 * 0.6, 78));
  out.push(rect(xA2, yA + hA2 + G, wA2, hA2, c.accent));
  out.push(dedans(v.mot_accent, xA2 + wA2 / 2, yA + hA2 + G + hA2 / 2, wA2 * 0.6, 78));
  out.push(etiquette('Logo', M + 24, yA + hA - 22, { taille: 13, couleur: c.doux }));

  // l'icône à toutes les tailles, le sceau, la palette
  const yB = yA + hA + G, hB = 300;
  out.push(rect(M, yB, 384, hB, c.surface));
  out.push(dedans(v.monogramme, M + 104, yB + 128, 132, 132));
  [64, 40, 24].reduce((x, t) => { out.push(dedans(v.monogramme, x + t / 2, yB + 128, t, t)); return x + t + 22; }, M + 200);
  out.push(etiquette('Icône du site et avatar', M + 24, yB + hB - 24, { taille: 13, couleur: c.doux }));
  const xB2 = M + 384 + G;
  out.push(rect(xB2, yB, 384, hB, c.fond));
  out.push(dedans(v.sceau, xB2 + 192, yB + 138, 212, 212));
  out.push(etiquette('Sceau', xB2 + 24, yB + hB - 24, { taille: 13, couleur: c.doux }));
  const xB3 = xB2 + 384 + G, wB3 = L - M - xB3;
  out.push(rect(xB3, yB, wB3, hB, '#FFFFFF'));
  const nuancier = [['Fond', c.fond], ['Surface', c.surface], ['Encre', c.encre], ['Accent', c.accent], ['Texte doux', c.doux]];
  const ws = (wB3 - 48 - (nuancier.length - 1) * 12) / nuancier.length;
  nuancier.forEach(([nomC, hex], i) => {
    const x = xB3 + 24 + i * (ws + 12);
    out.push(rect(x, yB + 24, ws, 176, hex, { trait: 'rgba(0,0,0,.08)' }));
    out.push(etiquette(nomC, x, yB + 228, { taille: 13, couleur: NOIR, poids: 600 }));
    out.push(etiquette(String(hex).toUpperCase(), x, yB + 250, { taille: 13 }));
  });

  // les caractères
  const yC = yB + hB + G, hC = 250;
  out.push(rect(M, yC, L - 2 * M, hC, '#FFFFFF'));
  const r = TY.reglage(p.typo, p.casse, p);
  const col = (L - 2 * M - 48) / 3;
  out.push(etiquette('Logo : ' + (TY.TYPOS[r.cle] || {}).nom, M + 24, yC + 40, { taille: 13 }));
  out.push(LT.poser('Aa Bb Ee 123', r.cle, 52, NOIR, M + 24, yC + 130, { poids: r.poids, largeur: r.largeur }));
  out.push(LT.poser(LT.casseDe(nom, r.casse), r.cle, 30, ETIQ, M + 24, yC + 196, { poids: r.poids, approche: r.approche, largeur: r.largeur }));
  const xC2 = M + 24 + col;
  out.push(etiquette('Titres : ' + nomPolice(titres), xC2, yC + 40, { taille: 13 }));
  out.push(paragraphe(d.titre || 'Un titre de page', titres, 36, NOIR, xC2, yC + 100, col - 40, { poids: p.poids_titres || 500, max: 2, interligne: 42 }));
  const xC3 = M + 24 + 2 * col;
  out.push(etiquette('Texte : ' + nomPolice(texte), xC3, yC + 40, { taille: 13 }));
  out.push(paragraphe(d.texte || 'Un texte courant, lisible à toutes les tailles : la description du produit, les questions, les conditions de vente.', texte, 16, NOIR, xC3, yC + 92, col - 32, { poids: 400, max: 5, interligne: 25 }));

  // la marque appliquée : la boutique, le profil, le colis
  const yD = yC + hC + G, hD = H - yD - 64;
  out.push(boutique(M, yD, 760, hD, p, v, c, d, titres, texte));
  out.push(profil(M + 760 + G, yD, 344, hD, v, c, d, titres));
  out.push(colis(M + 760 + G + 344 + G, yD, L - M - (M + 760 + G + 344 + G), hD, v, c, d));
  out.push(etiquette('Fichiers : logo, logo inversé, icône, sceau, en SVG (vectoriels, nets à toutes les tailles).', M, H - 28, { taille: 13 }));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + L + ' ' + H + '" width="' + L + '" height="' + H + '" role="img" aria-label="Planche de marque ' + esc(nom) + ', piste ' + n + '"><title>Planche de marque ' + esc(nom) + ', piste ' + n + '</title>' + out.join('') + '</svg>';
}
function nomPolice(cle) { const T = require('../sites/theme'); return ((T.FICHIERS_POLICES[cle] || [])[0] || {}).famille || cle; }

// la page produit de la boutique, en miniature
function boutique(x, y, w, h, p, v, c, d, titres, texte) {
  const out = [rect(x, y, w, h, c.fond)];
  out.push(rect(x, y, w, 30, c.bande || c.encre));
  out.push(LT.poser(d.annonce || 'Livraison offerte', SANS, 11.5, c.surBande || c.fond, x + w / 2, y + 19.5, { poids: 500, ancre: 'milieu' }));
  out.push(aGauche(v.mot, x + 28, y + 60, 130, 24));
  const nav = ['Le produit', 'Questions', 'Contact'];
  nav.reduceRight((xx, t) => { const l = LT.ligne(t, SANS, 11.5, { poids: 450 }); out.push(LT.poser(t, SANS, 11.5, c.doux, xx - l.avance, y + 64, { poids: 450, optique: false })); return xx - l.avance - 22; }, x + w - 58);
  out.push('<circle cx="' + nb(x + w - 36) + '" cy="' + nb(y + 60) + '" r="9" fill="none" stroke="' + esc(c.encre) + '" stroke-width="1.5"/>');
  out.push(rect(x, y + 90, w, 1, c.ligne || 'rgba(0,0,0,.1)'));
  const tile = Math.min(330, h - 150);
  // (sur une boutique sombre, la photo du produit est posée sur un gris clair, comme la vitrine le fait)
  out.push(rect(x + 28, y + 118, tile, tile, c.sombre ? '#EEF0F3' : c.surface, { r: c.rImg }));
  out.push(d.photo ? photo(d.photo, x + 28, y + 118, tile, tile, 'ph-b' + Math.round(x), true, true) : dedans(v.initiale, x + 28 + tile / 2, y + 118 + tile / 2, tile * 0.4, tile * 0.4));
  const xd = x + 28 + tile + 32, wd = w - (tile + 28 + 32) - 28;
  const at = ajuste(d.titre || 'Le produit', titres, [26, 23, 20], wd, 3, { poids: p.poids_titres || 500 });
  at.lignes.forEach((l, i) => out.push(LT.poser(l, titres, at.taille, c.encre, xd, y + 146 + i * at.taille * 1.2, { poids: p.poids_titres || 500, ancre: 'debut' })));
  let yy = y + 146 + at.lignes.length * at.taille * 1.2 + 6;
  out.push(LT.poser(d.prix || '39,90 €', SANS, 18, c.encre, xd, yy + 12, { poids: 650, ancre: 'debut' }));
  yy += 40;
  (d.puces || []).slice(0, 3).forEach((t) => {
    const ls = lignes(t, texte, 12.5, { poids: 400 }, wd - 18, 2);
    out.push('<circle cx="' + nb(xd + 4) + '" cy="' + nb(yy - 4) + '" r="2.5" fill="' + esc(c.accent) + '"/>');
    ls.forEach((l, i) => out.push(LT.poser(l, texte, 12.5, c.doux, xd + 16, yy + i * 18, { poids: 400, ancre: 'debut' })));
    yy += ls.length * 18 + 8;
  });
  yy += 8;
  out.push(rect(xd, yy, wd, 44, c.btn, { r: Math.min(c.rBtn, 22) }));
  out.push(LT.poser('Ajouter au panier', SANS, 13.5, c.surBtn, xd + wd / 2, yy + 27, { poids: 600, ancre: 'milieu' }));
  out.push(rect(xd, yy + 54, wd, 44, 'none', { r: Math.min(c.rBtn, 22), trait: c.ligneForte || 'rgba(0,0,0,.25)' }));
  out.push(LT.poser('Acheter maintenant', SANS, 13.5, c.encre, xd + wd / 2, yy + 81, { poids: 600, ancre: 'milieu' }));
  // le pied de la boutique, comme la vitrine le dessine : sur l'encre (sur la surface pour une boutique sombre), le logo
  // dans sa version qui s'y lit, la phrase de la marque, l'aide
  const hp = 150, yp = y + h - 46 - hp, pf = c.sombre ? c.surface : c.encre, pt = c.sombre ? c.encre : c.fond;
  out.push(rect(x, yp, w, hp, pf));
  out.push(aGauche(c.sombre ? v.mot : v.mot_inverse, x + 28, yp + 42, 120, 26));
  out.push(paragraphe(d.slogan || '', SANS, 12, pt, x + 28, yp + 84, 300, { poids: 400, max: 2, interligne: 17 }));
  [['Aide', 'Suivi de commande', 'Livraison et retours'], ['La boutique', 'Contact', 'Mentions légales']].forEach((col, i) => {
    const xc = x + w - 300 + i * 150;
    col.forEach((t, k) => out.push(LT.poser(t, SANS, k ? 11.5 : 12, pt, xc, yp + 36 + k * 22, { poids: k ? 400 : 600, ancre: 'debut' })));
  });
  out.push(etiquette('La boutique', x + 24, y + h - 18, { taille: 13, couleur: c.doux }));
  return out.join('');
}
// le profil des réseaux : l'avatar, le nom, la ligne de présentation, et neuf publications
function profil(x, y, w, h, v, c, d, titres) {
  const out = [rect(x, y, w, h, '#FFFFFF')];
  out.push(dedans(v.monogramme, x + 58, y + 64, 68, 68));
  const handle = '@' + String(d.nom || 'marque').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
  out.push(LT.poser(d.nom || 'Marque', SANS, 16, NOIR, x + 108, y + 58, { poids: 650, ancre: 'debut' }));
  out.push(LT.poser(handle, SANS, 12.5, ETIQ, x + 108, y + 78, { poids: 450, ancre: 'debut' }));
  out.push(paragraphe(d.slogan || '', SANS, 12.5, NOIR, x + 24, y + 128, w - 48, { poids: 450, max: 2, interligne: 18 }));
  const t = (w - 48 - 8) / 3, y0 = y + 178;
  const cases = [
    (xx, yy) => rect(xx, yy, t, t, c.accent) + bloc(d.slogan || d.nom, titres, [16, 14, 12.5], c.surAccent, xx + 10, yy + 26, t - 20, 4),
    (xx, yy) => rect(xx, yy, t, t, c.sombre ? '#EEF0F3' : c.surface) + (d.photo ? photo(d.photo, xx, yy, t, t, 'ph-p1' + Math.round(x), true) : dedans(v.initiale, xx + t / 2, yy + t / 2, t * 0.42, t * 0.42)),
    (xx, yy) => rect(xx, yy, t, t, c.fond, { trait: 'rgba(0,0,0,.06)' }) + dedans(v.sceau, xx + t / 2, yy + t / 2, t * 0.78, t * 0.78),
    (xx, yy) => rect(xx, yy, t, t, c.encre) + dedans(v.mot_inverse, xx + t / 2, yy + t / 2, t * 0.72, t * 0.3),
    (xx, yy) => rect(xx, yy, t, t, c.surface) + dedans(v.initiale, xx + t / 2, yy + t / 2, t * 0.42, t * 0.42),
    (xx, yy) => rect(xx, yy, t, t, c.fond, { trait: 'rgba(0,0,0,.06)' }) + (d.prix ? bloc(d.prix, titres, [24, 20, 17], c.encre, xx + 10, yy + t / 2 + 4, t - 20, 1) + LT.poser(d.annonce || '', SANS, 9.5, c.doux, xx + 10, yy + t - 14, { poids: 500, ancre: 'debut' }) : dedans(v.mot, xx + t / 2, yy + t / 2, t * 0.72, t * 0.3)),
    (xx, yy) => rect(xx, yy, t, t, c.accentDoux || c.surface) + (d.photo ? photo(d.photo, xx, yy, t, t, 'ph-p2' + Math.round(x), true) : dedans(v.initiale, xx + t / 2, yy + t / 2, t * 0.42, t * 0.42)),
    (xx, yy) => rect(xx, yy, t, t, c.surface) + dedans(v.mot, xx + t / 2, yy + t / 2, t * 0.72, t * 0.3),
    (xx, yy) => rect(xx, yy, t, t, c.encre) + dedans(v.sceau_inverse, xx + t / 2, yy + t / 2, t * 0.78, t * 0.78)
  ];
  cases.forEach((f, i) => out.push(f(x + 24 + (i % 3) * (t + 4), y0 + Math.floor(i / 3) * (t + 4))));
  out.push(etiquette('Les réseaux', x + 24, y + h - 18, { taille: 13 }));
  return out.join('');
}
// le colis : la boîte d'expédition avec son sceau, et la planche d'étiquettes
function colis(x, y, w, h, v, c, d) {
  const out = [rect(x, y, w, h, c.surface)];
  const bw = w - 72, bh = bw * 0.62, bx = x + 36, by = y + 60;
  // le dessus de la boîte en perspective légère, puis la face avant
  out.push('<path d="M' + nb(bx) + ' ' + nb(by + 36) + ' L' + nb(bx + 26) + ' ' + nb(by) + ' L' + nb(bx + bw + 26) + ' ' + nb(by) + ' L' + nb(bx + bw) + ' ' + nb(by + 36) + ' Z" fill="#D5B790"/>');
  out.push(rect(bx, by + 36, bw, bh, KRAFT));
  out.push('<path d="M' + nb(bx + bw) + ' ' + nb(by + 36) + ' L' + nb(bx + bw + 26) + ' ' + nb(by) + ' L' + nb(bx + bw + 26) + ' ' + nb(by + bh) + ' L' + nb(bx + bw) + ' ' + nb(by + 36 + bh) + ' Z" fill="#B48F67"/>');
  out.push(rect(bx, by + 36, bw, 3, 'rgba(0,0,0,.08)'));
  out.push('<circle cx="' + nb(bx + bw / 2) + '" cy="' + nb(by + 36 + bh / 2) + '" r="' + nb(bh * 0.36) + '" fill="' + esc(c.fond) + '"/>');
  out.push(dedans(v.sceau, bx + bw / 2, by + 36 + bh / 2, bh * 0.66, bh * 0.66));
  // les étiquettes rondes, puis l'étiquette d'expédition (l'adresse en traits : aucune adresse inventée)
  const ey = by + 36 + bh + 48, ew = bw + 26;
  const s = Math.min((ew - 24) / 2, 128);
  out.push('<circle cx="' + nb(bx + s / 2) + '" cy="' + nb(ey + s / 2) + '" r="' + nb(s / 2) + '" fill="' + esc(c.accent) + '"/>');
  out.push(dedans(v.mot_accent, bx + s / 2, ey + s / 2, s * 0.68, s * 0.3));
  out.push('<circle cx="' + nb(bx + ew - s / 2) + '" cy="' + nb(ey + s / 2) + '" r="' + nb(s / 2) + '" fill="' + esc(c.encre) + '"/>');
  out.push(dedans(v.sceau_inverse, bx + ew - s / 2, ey + s / 2, s * 0.86, s * 0.86));
  const ly = ey + s + 24, lh = Math.min(150, y + h - 52 - ly);
  if (lh > 90) {
    out.push(rect(bx, ly, ew, lh, '#FFFFFF', { trait: 'rgba(0,0,0,.08)' }));
    out.push(aGauche(v.mot, bx + 16, ly + 26, 84, 18));
    out.push(dedans(v.monogramme, bx + ew - 30, ly + 26, 26, 26));
    out.push(rect(bx + 16, ly + 46, ew - 32, 1, 'rgba(0,0,0,.12)'));
    [0.62, 0.48, 0.55].forEach((f, k) => out.push(rect(bx + 16, ly + 60 + k * 14, (ew - 32) * f, 6, '#E4E2DD', { r: 3 })));
    for (let k = 0, xx = bx + 16; xx < bx + ew - 16 && ly + lh - 28 > ly + 104; k++) { const wb = [2, 1, 3, 1, 2, 4, 1, 2][k % 8]; out.push(rect(xx, ly + lh - 30, wb, 18, NOIR)); xx += wb + [2, 3, 2, 4][k % 4]; }
  }
  out.push(etiquette('Le colis et les étiquettes', x + 24, y + h - 18, { taille: 13, couleur: c.doux }));
  return out.join('');
}

module.exports = { planche, lignes, ajuste, dedans, L, H };
