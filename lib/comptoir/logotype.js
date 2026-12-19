// Le logotype : le nom de la marque composé comme le ferait un graphiste, puis ses déclinaisons.
// - le mot : le caractère et la casse de la piste, l'approche de la typothèque, le crénage du dessinateur de la police,
//   sans ligature standard (un nom de marque se lit lettre à lettre : « fl » reste « f » et « l ») ;
// - le monogramme : l'initiale du même caractère, centrée sur son dessin (pas sur sa boîte de texte), seule, en cercle
//   ou en carré ;
// - le sceau : le nom et une ligne autour d'un cercle, l'initiale au centre (étiquettes, colis, cachets) ;
// - l'icône : le monogramme sur sa couleur, pour l'onglet du site et l'avatar des réseaux.
// Tout est en tracés (aucune police à charger) : les fichiers s'ouvrent partout, à toutes les tailles.
'use strict';
const O = require('./outils');
const TY = require('./typotheque');

const nb = (x) => Math.round(x * 100) / 100;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SANS_LIGATURE = { liga: false, clig: false, dlig: false, hlig: false };
function casseDe(t, casse) { return casse === 'majuscules' ? String(t).toLocaleUpperCase('fr-FR') : casse === 'minuscules' ? String(t).toLocaleLowerCase('fr-FR') : String(t); }

// Les lettres d'un texte, une à une, à la taille voulue (px) : le tracé de chacune (ligne de base à y = 0, origine à
// gauche), son avance, et la boîte réelle du dessin (calculée sur les tracés, juste aussi pour les polices variables)
function glyphes(t, cle, taille, o) {
  o = o || {};
  const { f } = O.police(cle, o.poids || 400, o.largeur || undefined);
  const run = f.layout(String(t), o.ligatures ? undefined : SANS_LIGATURE);
  const k = taille / f.unitsPerEm;
  const out = run.glyphs.map((g, i) => {
    const pos = run.positions[i];
    const p = g.path && g.path.commands && g.path.commands.length ? g.path.scale(k, -k).translate(pos.xOffset * k, -pos.yOffset * k) : null;
    return { d: p ? p.toSVG() : '', bb: p ? p.bbox : null, avance: pos.xAdvance * k, absente: g.id === 0 };
  });
  return { lettres: out, cap: (f.capHeight || f.unitsPerEm * 0.7) * k, xh: (f.xHeight || f.unitsPerEm * 0.5) * k };
}
// Un texte posé sur une ligne : un seul tracé, ses dimensions réelles. approche en em. Une lettre que la police n'a pas
// n'est pas dessinée (pas de carré vide) : elle est comptée, et le logo, lui, la refuse.
function ligne(t, cle, taille, o) {
  o = o || {};
  const g = glyphes(t, cle, taille, o);
  const track = (Number(o.approche) || 0) * taille;
  let x = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const ds = [];
  let absentes = 0;
  g.lettres.forEach((l, i) => {
    if (l.absente) absentes++;
    if (l.d && !l.absente) {
      ds.push('<path transform="translate(' + nb(x) + ' 0)" d="' + l.d + '"/>');
      minX = Math.min(minX, x + l.bb.minX); maxX = Math.max(maxX, x + l.bb.maxX);
      minY = Math.min(minY, l.bb.minY); maxY = Math.max(maxY, l.bb.maxY);
    }
    x += l.avance + (i < g.lettres.length - 1 ? track : 0);
  });
  if (!ds.length) return { svg: '', avance: 0, x: 0, y: 0, w: 0, h: 0, cap: g.cap, xh: g.xh, absentes };
  return { svg: ds.join(''), avance: x, x: minX, y: minY, w: maxX - minX, h: maxY - minY, cap: g.cap, xh: g.xh, absentes };
}
// Posé : un texte à l'endroit voulu, dans une couleur. ancre : 'debut' (x = bord gauche du dessin), 'milieu', 'fin' ;
// la ligne de base en y.
function poser(t, cle, taille, couleur, x, y, o) {
  o = o || {};
  const l = ligne(t, cle, taille, o);
  if (!l.svg) return '';
  const dx = o.ancre === 'milieu' ? x - l.x - l.w / 2 : o.ancre === 'fin' ? x - l.x - l.w : x - (o.optique === false ? 0 : l.x);
  return '<g fill="' + esc(couleur) + '" transform="translate(' + nb(dx) + ' ' + nb(y) + ')">' + l.svg + '</g>';
}
function entete(w, h, titre) {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + nb(w) + ' ' + nb(h) + '" width="' + nb(w) + '" height="' + nb(h) + '" role="img" aria-label="' + esc(titre) + '"><title>' + esc(titre) + '</title>';
}

// Le mot du logo, à 100 px de corps : tracé, boîte et marges (une marge de protection d'un cinquième des capitales)
function mot(piste, nom) {
  const r = TY.reglage(piste.typo, piste.casse, piste);
  const l = ligne(casseDe(nom, r.casse), r.cle, 100, { poids: r.poids, approche: r.approche, largeur: r.largeur });
  if (!l.svg) throw new Error('aucune lettre dessinée pour « ' + nom + ' »');
  if (l.absentes) throw new Error('le caractère ' + TY.TYPOS[r.cle].nom + ' n\'a pas toutes les lettres de « ' + nom + ' »');
  return Object.assign(l, { reglage: r, marge: l.cap * 0.22 });
}
function svgMot(m, couleur, titre) {
  const w = m.w + 2 * m.marge, h = m.h + 2 * m.marge;
  return entete(w, h, titre) + '<g fill="' + esc(couleur) + '" transform="translate(' + nb(m.marge - m.x) + ' ' + nb(m.marge - m.y) + ')">' + m.svg + '</g></svg>';
}
// L'initiale du nom dans la casse de la piste (une marque écrite en minuscules garde sa minuscule)
function initiale(nom, casse) {
  const c = (String(nom).match(/[\p{L}\p{N}]/u) || ['?'])[0];
  return casse === 'minuscules' ? c.toLocaleLowerCase('fr-FR') : c.toLocaleUpperCase('fr-FR');
}
// Le monogramme : l'initiale centrée sur son dessin, dans un carré de 512. forme : seul, cercle, carre, arrondi.
function monogramme(piste, nom, fond, lettre, forme) {
  const r = TY.reglage(piste.typo, piste.casse, piste);
  const ini = ligne(initiale(nom, r.casse), r.cle, 1000, { poids: Math.max(r.poids, 400), largeur: r.largeur });
  const cote = 512;
  forme = ['seul', 'cercle', 'carre', 'arrondi'].indexOf(forme) >= 0 ? forme : 'cercle';
  // la lettre occupe une part du cadre selon sa forme : plus petite dans un cercle (les coins sont perdus)
  const part = forme === 'cercle' ? 0.5 : forme === 'seul' ? 0.78 : 0.56;
  const k = cote * part / Math.max(ini.w, ini.h);
  const cadre = forme === 'cercle' ? '<circle cx="256" cy="256" r="256" fill="' + esc(fond) + '"/>' : forme === 'carre' ? '<rect width="512" height="512" fill="' + esc(fond) + '"/>' : forme === 'arrondi' ? '<rect width="512" height="512" rx="112" fill="' + esc(fond) + '"/>' : '';
  const tx = (cote - ini.w * k) / 2 - ini.x * k, ty = (cote - ini.h * k) / 2 - ini.y * k;
  return entete(cote, cote, nom) + cadre + '<g fill="' + esc(lettre) + '" transform="translate(' + nb(tx) + ' ' + nb(ty) + ') scale(' + (Math.round(k * 100000) / 100000) + ')">' + ini.svg + '</g></svg>';
}
// Un texte courbé sur un cercle (centre cx, cy ; rayon de sa ligne de base). en haut : lu de gauche à droite par-dessus,
// les lettres vers l'extérieur ; en bas : lu de gauche à droite par-dessous, les lettres vers le centre.
function surCercle(t, cle, taille, o, cx, cy, rayon, enHaut) {
  const g = glyphes(t, cle, taille, o);
  const track = (Number(o.approche) || 0) * taille;
  const total = g.lettres.reduce((s, l, i) => s + l.avance + (i < g.lettres.length - 1 ? track : 0), 0);
  let cumul = 0;
  const morceaux = g.lettres.map((l, i) => {
    const milieu = cumul + l.avance / 2;
    cumul += l.avance + (i < g.lettres.length - 1 ? track : 0);
    if (!l.d) return '';
    const a = enHaut ? -Math.PI / 2 - total / (2 * rayon) + milieu / rayon : Math.PI / 2 + total / (2 * rayon) - milieu / rayon;
    const px = cx + rayon * Math.cos(a), py = cy + rayon * Math.sin(a), rot = (a * 180 / Math.PI) + (enHaut ? 90 : -90);
    return '<path transform="translate(' + nb(px) + ' ' + nb(py) + ') rotate(' + nb(rot) + ') translate(' + nb(-l.avance / 2) + ' 0)" d="' + l.d + '"/>';
  });
  return { svg: morceaux.join(''), cap: g.cap, arc: total / rayon };
}
// Le sceau : le nom en haut, une ligne en bas (la catégorie, courte), deux points entre les deux, l'initiale au centre
function sceau(piste, nom, bas, couleur, fond) {
  const r = TY.reglage(piste.typo, 'majuscules', { poids: piste.poids });
  const ty = TY.TYPOS[r.cle].casses.majuscules ? r : TY.reglage('tenor', 'majuscules', {});
  const cote = 512, c = 256;
  const o = { poids: ty.poids, approche: Math.max(0.16, ty.approche), largeur: ty.largeur };
  const bord = 224;
  const cap = (corps) => ligne('H', ty.cle, corps, o).h || corps * 0.7;
  // le nom en haut : ses capitales finissent au bord de la bande (un nom long passe dans un corps plus petit)
  let corpsHaut = 40, capHaut = cap(corpsHaut), haut = surCercle(casseDe(nom, 'majuscules'), ty.cle, corpsHaut, o, c, c, bord - capHaut, true);
  for (const z of [35, 30, 26]) { if (haut.arc <= Math.PI * 0.86) break; corpsHaut = z; capHaut = cap(z); haut = surCercle(casseDe(nom, 'majuscules'), ty.cle, z, o, c, c, bord - capHaut, true); }
  const rHaut = bord - capHaut, rBas = bord;
  // la ligne du bas, sa ligne de base sur le bord : elle doit tenir sur l'arc qui reste, dans un corps plus petit au
  // besoin ; sinon elle n'est pas posée (jamais coupée au milieu d'une phrase)
  const texteBas = casseDe(String(bas || '').trim(), 'majuscules');
  let corpsBas = 29, dessous = null;
  if (texteBas) {
    for (const z of [29, 26, 23]) { corpsBas = z; dessous = surCercle(texteBas, ty.cle, z, o, c, c, rBas, false); if (dessous.arc <= Math.PI * 0.78) break; }
    if (dessous.arc > Math.PI * 0.78) { dessous = null; corpsBas = 29; }
  }
  const capBas = cap(corpsBas);
  const interieur = Math.min(rHaut, rBas - capBas) - 18;
  const anneau = '<circle cx="256" cy="256" r="246" fill="none" stroke="' + esc(couleur) + '" stroke-width="5"/><circle cx="256" cy="256" r="' + nb(interieur) + '" fill="none" stroke="' + esc(couleur) + '" stroke-width="2.5"/>';
  const rPoint = bord - Math.max(capHaut, capBas) / 2;
  const points = dessous ? [0, Math.PI].map((a) => '<circle cx="' + nb(c + rPoint * Math.cos(a)) + '" cy="' + nb(c + rPoint * Math.sin(a)) + '" r="5" fill="' + esc(couleur) + '"/>').join('') : '';
  // l'initiale, dans le caractère et la casse de la piste
  const ini = ligne(initiale(nom, piste.casse === 'minuscules' ? 'minuscules' : 'majuscules'), TY.reglage(piste.typo, piste.casse, piste).cle, 1000, { poids: Math.max(TY.reglage(piste.typo, piste.casse, piste).poids, 400), largeur: ty.largeur });
  const k = interieur * 2 * 0.52 / Math.max(ini.w, ini.h);
  const lettre = '<g transform="translate(' + nb(c - (ini.x + ini.w / 2) * k) + ' ' + nb(c - (ini.y + ini.h / 2) * k) + ') scale(' + (Math.round(k * 100000) / 100000) + ')">' + ini.svg + '</g>';
  return entete(cote, cote, nom) + (fond ? '<circle cx="256" cy="256" r="250" fill="' + esc(fond) + '"/>' : '') + anneau + '<g fill="' + esc(couleur) + '">' + haut.svg + (dessous ? dessous.svg : '') + points + lettre + '</g></svg>';
}

// Toutes les versions d'une piste. couleurs : { encre, fond, accent, surAccent }. bas : la ligne du bas du sceau.
function versions(piste, nom, couleurs, bas) {
  const m = mot(piste, nom);
  const k = couleurs || {};
  const encre = k.encre || '#111111', fond = k.fond || '#ffffff', accent = k.accent || encre, surAccent = k.surAccent || '#ffffff';
  const iconeFond = piste.icone === 'encre' ? encre : accent, iconeLettre = piste.icone === 'encre' ? fond : surAccent;
  return {
    mot: svgMot(m, encre, nom),
    mot_inverse: svgMot(m, fond, nom),
    mot_accent: svgMot(m, surAccent, nom),
    monogramme: monogramme(piste, nom, iconeFond, iconeLettre, piste.monogramme === 'seul' ? 'arrondi' : piste.monogramme),
    initiale: monogramme(piste, nom, 'none', encre, 'seul'),
    sceau: sceau(piste, nom, bas, encre, null),
    sceau_inverse: sceau(piste, nom, bas, fond, null),
    _mot: m
  };
}

module.exports = { glyphes, ligne, poser, mot, svgMot, monogramme, sceau, versions, initiale, casseDe, entete, esc, nb };
