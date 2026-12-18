// Les outils des agents du Comptoir, ce que l'IA ne sait pas faire seule :
// - lire les pages des concurrents (prix, offres, garanties, avis), sans jamais toucher une adresse interne ;
// - vérifier qu'un nom de domaine est libre (le registre de Vercel, celui qui les achète) ;
// - créer des symboles de logo en vrai vectoriel (Recraft V4.1 chez fal), sur la clé fal du compte et dans son budget
//   du jour (aucune image du produit n'est jamais inventée : ses rendus viennent de son modèle 3D, modele3d.js) ;
// - dessiner le mot du logo dans la typographie de la marque (les contours des lettres, crénage compris : fontkit),
//   puis composer les versions du logo (horizontale, verticale, mot seul, monogramme).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const W = require('../web');
const V = require('../sites/vercel');
const T = require('../sites/theme');
const FAL = require('../createurs/fal');
const CL = require('../createurs/claude');
const C = require('../createurs');
const ND = require('../chasse/nd-moteur');
const { court, nettoie, sansAccents, parallele } = require('../util');

const POLICES = path.join(__dirname, '../sites/polices');
const sha1 = (x) => crypto.createHash('sha1').update(x).digest('hex');

/* ── lire les pages des concurrents ── */
function nombre(x) { const n = Number(String(x == null ? '' : x).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; }
function ldProduits(html) {
  const out = [];
  const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 20) {
    let j; try { j = JSON.parse(m[1].trim()); } catch (e) { continue; }
    const pile = [].concat(j);
    while (pile.length) {
      const x = pile.shift();
      if (!x || typeof x !== 'object') continue;
      if (Array.isArray(x)) { pile.push(...x); continue; }
      if (x['@graph']) pile.push(...[].concat(x['@graph']));
      const t = [].concat(x['@type'] || []).join(',');
      if (/Product/i.test(t)) out.push(x);
    }
  }
  return out;
}
function meta(html, nom) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + nom.replace(/[:.]/g, '\\$&') + '["\'][^>]*>', 'i');
  const m = html.match(re);
  if (!m) return null;
  const c = m[0].match(/content=["']([^"']*)["']/i);
  return c ? ND.texteDe(c[1]) : null;
}
// ce qu'une page de concurrent dit d'elle-même : prix, note, avis, livraison, retours, garanties, et son texte
function faitsPage(html, url) {
  const p = ldProduits(html)[0] || {};
  const offre = [].concat(p.offers || [])[0] || {};
  const offres = offre.offers ? [].concat(offre.offers)[0] || {} : offre;
  const note = p.aggregateRating || {};
  const texte = ND.texteDe(ND.decoderPage(html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(header|footer|nav)\b[\s\S]*?<\/\1>/gi, ' ')));
  let prix = nombre(offres.price || offres.lowPrice || meta(html, 'product:price:amount') || meta(html, 'og:price:amount'));
  if (prix == null) { const m = texte.match(/(\d{1,4}(?:[.,]\d{2})?)\s?€/); if (m) prix = nombre(m[1]); }
  const cherche = (re) => { const m = texte.match(re); return m ? court(m[0].trim(), 160) : null; };
  return {
    url, titre: court(p.name || meta(html, 'og:title') || ND.titreDe(html) || '', 160), description: court(meta(html, 'description') || meta(html, 'og:description') || p.description || '', 300),
    prix, devise: offres.priceCurrency || meta(html, 'product:price:currency') || (prix != null ? 'EUR' : null),
    note: nombre(note.ratingValue), avis: nombre(note.reviewCount || note.ratingCount),
    livraison: cherche(/[^.]{0,80}livraison (?:offerte|gratuite|en \d+|sous \d+|express)[^.]{0,80}/i),
    retours: cherche(/[^.]{0,60}(?:\d+ jours? pour|retours? (?:gratuits?|sous \d+)|satisfait ou rembours)[^.]{0,80}/i),
    garantie: cherche(/[^.]{0,40}garantie? \d+ (?:ans?|mois)[^.]{0,60}/i),
    texte: court(texte, 2500)
  };
}
async function lirePages(urls, max) {
  const propres = Array.from(new Set((urls || []).map((u) => String(u || '').trim()).filter((u) => /^https?:\/\/[^\s]{4,300}$/i.test(u)))).slice(0, max || 8);
  const out = [];
  await parallele(propres, 4, async (u) => {
    const r = await W.telecharger(u, 1500000).catch((e) => ({ erreur: e.message }));
    if (!r || !r.html || (r.statut || 200) >= 400 || r.html.length < 400) { out.push({ url: u, lue: false, erreur: court((r && (r.erreur || 'HTTP ' + r.statut)) || 'vide', 120) }); return; }
    out.push(Object.assign({ lue: true }, faitsPage(r.html, r.url || u)));
  });
  return propres.map((u) => out.find((x) => x.url === u) || out.find((x) => x.url && x.url.indexOf(u.replace(/^https?:\/\//, '').split('/')[0]) >= 0) || { url: u, lue: false });
}

/* ── les noms de domaine ── */
function racineDomaine(nom) { return sansAccents(nom).replace(/&/g, ' et ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }
async function domainesLibres(noms, extensions) {
  const ext = extensions || ['fr', 'com'];
  const demandes = [];
  (noms || []).slice(0, 6).forEach((n) => { const r = racineDomaine(n); if (r.length >= 3) ext.forEach((e) => demandes.push({ nom: n, domaine: r + '.' + e })); });
  if (!V.branche()) return demandes.map((d) => Object.assign(d, { libre: null, note: 'registre non branché' }));
  await parallele(demandes, 4, async (d) => {
    try { d.libre = await V.disponible(d.domaine); } catch (e) { d.libre = null; d.note = court(e.message, 100); }
  });
  return demandes;
}

/* ── fal : symboles vectoriels, réservés sur le budget du jour ── */
const MODELES = {
  vecteur: { id: 'fal-ai/recraft/v4.1/text-to-vector', nom: 'Recraft V4.1 Vector', prix: 0.08 }
};
function rgb(hex) { const h = String(hex || '').replace('#', ''); if (!/^[0-9a-f]{6}$/i.test(h)) return null; return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }; }
async function reserver(db, c, prix) {
  const r = await CL.compter(db, c, prix, C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new CL.ErreurStudio('budget', CL.MESSAGES.budget);
}
async function avecFal(db, c, prix, f) {
  const k = FAL.cle(c);
  await reserver(db, c, prix);
  try { return await f(k); }
  catch (e) { await CL.compter(db, c, -prix).catch(() => null); throw e; }
}
// Un symbole de logo en SVG (sans texte), aux couleurs données
async function symbole(db, c, prompt, couleurs, fond) {
  return avecFal(db, c, MODELES.vecteur.prix, async (k) => {
    const entree = { prompt: court(prompt, 900), image_size: 'square_hd', colors: (couleurs || []).map(rgb).filter(Boolean).slice(0, 3), enable_safety_checker: true };
    entree.background_color = rgb(fond || '#ffffff');
    const d = await FAL.executer(k, MODELES.vecteur.id, entree, 110000);
    const im = ((d && (d.images || (d.data && d.data.images))) || [])[0];
    if (!im || !FAL.mediaAccepte(im.url)) throw new FAL.ErreurFal('fal', 'fal n\'a pas rendu de symbole', true);
    const svg = (await FAL.telechargerMedia(im.url)).toString('utf8');
    return { svg: assainir(svg, fond), cout: MODELES.vecteur.prix };
  });
}
/* ── le SVG : assaini (rien qui s'exécute, rien qui va chercher ailleurs), le fond plein retiré ── */
function assainir(svg, fond) {
  let s = String(svg || '').slice(0, 2500000);
  s = s.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  // les éléments qui exécutent ou chargent quelque chose : retirés avec leur contenu, puis leurs balises orphelines ;
  // les liens <a> sont dépliés (leur dessin reste)
  s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video|image|handler|listener)\b[^>]*\/>/gi, '');
  s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video|image|handler|listener)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<\/?(script|foreignObject|iframe|object|embed|audio|video|image|handler|listener)\b[^>]*>/gi, '');
  s = s.replace(/<\/?a\b[^>]*>/gi, '').replace(/@import[^;]*;?/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  s = s.replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
  const debut = s.indexOf('<svg');
  if (debut < 0) throw new Error('SVG illisible');
  s = s.slice(debut);
  // le fond plein (un rectangle ou un tracé qui couvre toute la toile) : retiré, le logo vit sur toutes les couleurs
  const vb = boite(s);
  if (vb) {
    s = s.replace(/<(rect|path)\b[^>]*>/i, (tag) => {
      const n = (tag.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
      if (/^<rect/i.test(tag)) {
        const w = Number((tag.match(/\swidth="([\d.]+)/) || [])[1]), h = Number((tag.match(/\sheight="([\d.]+)/) || [])[1]);
        return (w >= vb[2] * 0.97 && h >= vb[3] * 0.97) || /width="100%"/.test(tag) ? '' : tag;
      }
      const d = (tag.match(/\sd="([^"]*)"/) || [])[1] || '';
      const nums = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
      if (nums.length && nums.length <= 12) {
        const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
        if (Math.max(...xs) - Math.min(...xs) >= vb[2] * 0.97 && Math.max(...ys) - Math.min(...ys) >= vb[3] * 0.97) return '';
      }
      return n.length ? tag : tag;
    });
  }
  return s.trim();
}
function boite(svg) {
  const m = String(svg).match(/viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  const w = Number((String(svg).match(/<svg[^>]*\swidth="([\d.]+)/i) || [])[1]), h = Number((String(svg).match(/<svg[^>]*\sheight="([\d.]+)/i) || [])[1]);
  return w && h ? [0, 0, w, h] : null;
}
function interieur(svg) { const s = String(svg); return s.slice(s.indexOf('>', s.indexOf('<svg')) + 1, s.lastIndexOf('</svg>')); }

/* ── le mot du logo, dessiné lettre à lettre ── */
// fontkit n'existe qu'en module ES. `require` ne sait le charger que là où Node le permet, et le serveur de la tour
// (Vercel) le refuse : « require() of ES Module … not supported ». `import()` marche partout, mais il rend la main
// plus tard. On charge donc la bibliothèque une fois avec pret(), puis police(), motDessine() et composer() dessinent
// comme avant, d'un seul trait.
let fontkit = null, chargement = null;
const CACHE = new Map();
function pret() {
  if (fontkit) return Promise.resolve(true);
  if (!chargement) {
    chargement = import('fontkit').then((m) => {
      const f = m && typeof m.create === 'function' ? m : m && m.default;
      if (!f || typeof f.create !== 'function') throw new Error('elle ne sait pas ouvrir une police');
      fontkit = f;
      return true;
    }).catch((e) => { chargement = null; throw new Error('la bibliothèque qui dessine les lettres ne se charge pas (' + court((e && e.message) || String(e), 160) + ')'); });
  }
  return chargement;
}
function police(cle, poids, largeur) {
  const fichiers = T.FICHIERS_POLICES[cle] || T.FICHIERS_POLICES.inter;
  // une police à graisses séparées : le fichier le plus proche de la graisse voulue
  const parPoids = fichiers.map((f) => ({ f, p: String(f.poids).split(' ').map(Number) })).sort((a, b) => Math.abs((a.p[1] || a.p[0]) - poids) - Math.abs((b.p[1] || b.p[0]) - poids));
  const choix = fichiers.length > 1 ? parPoids.find((x) => x.p.length === 1 && Math.abs(x.p[0] - poids) <= 150) || parPoids[0] : parPoids[0];
  const k = choix.f.fichier;
  if (!fontkit) throw new Error('la bibliothèque qui dessine les lettres n\'est pas chargée : pret() d\'abord');
  if (!CACHE.has(k)) CACHE.set(k, fontkit.create(fs.readFileSync(path.join(POLICES, k))));
  let f = CACHE.get(k);
  const axes = f.variationAxes || {};
  const v = {};
  if (axes.wght) v.wght = Math.max(axes.wght.min, Math.min(axes.wght.max, poids));
  if (axes.wdth && largeur) v.wdth = Math.max(axes.wdth.min, Math.min(axes.wdth.max, largeur));
  if (axes.opsz) v.opsz = Math.min(axes.opsz.max, Math.max(axes.opsz.min, 72));
  if (Object.keys(v).length) { try { f = f.getVariation(v); } catch (e) { /* l'instance par défaut */ } }
  return { f, famille: choix.f.famille };
}
// { d, x, y, w, h } en unités de la police (la ligne de base à y = 0, le haut des lettres en y négatif)
function motDessine(texte, cle, o) {
  o = o || {};
  const { f } = police(cle, o.poids || 600, o.largeur);
  const t = o.casse === 'uppercase' ? texte.toUpperCase() : o.casse === 'lowercase' ? texte.toLowerCase() : texte;
  const run = f.layout(t);
  const upm = f.unitsPerEm, track = (Number(o.espacement) || 0) * upm;
  let x = 0, minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  const morceaux = [];
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i];
    const gx = x + pos.xOffset, gy = pos.yOffset;
    const p = g.path;
    if (p && p.commands && p.commands.length) {
      morceaux.push(p.scale(1, -1).translate(gx, -gy).toSVG());
      const bb = g.bbox;
      minX = Math.min(minX, gx + bb.minX); maxX = Math.max(maxX, gx + bb.maxX);
      minY = Math.min(minY, gy + bb.minY); maxY = Math.max(maxY, gy + bb.maxY);
    }
    x += pos.xAdvance + (i < run.glyphs.length - 1 ? track : 0);
  });
  if (!morceaux.length) throw new Error('aucune lettre dessinée');
  return { d: morceaux.join(''), x: minX, y: -maxY, w: maxX - minX, h: maxY - minY, cap: f.capHeight || (maxY - minY), upm };
}
const nb = (x) => Math.round(x * 10) / 10;
// Les versions d'un logo : { horizontal, vertical, mot, monogramme } en SVG autonomes
function composer(o) {
  const mot = motDessine(o.nom, o.typo, { poids: o.poids, casse: o.casse, espacement: o.espacement, largeur: o.largeur });
  const encre = o.encre || '#111111', accent = o.accent || encre;
  const pad = mot.h * 0.2;
  const chemin = (dx, dy, couleur) => '<path transform="translate(' + nb(dx) + ' ' + nb(dy) + ')" fill="' + couleur + '" d="' + mot.d + '"/>';
  const entete = (w, h, titre) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + nb(w) + ' ' + nb(h) + '" role="img" aria-label="' + esc(titre) + '"><title>' + esc(titre) + '</title>';
  const out = {};
  // le mot seul
  out.mot = entete(mot.w + 2 * pad, mot.h + 2 * pad, o.nom) + chemin(pad - mot.x, pad - mot.y, encre) + '</svg>';
  // le monogramme : la première lettre, blanche sur l'accent, pour l'icône du site et les réseaux
  const ini = motDessine((o.nom.match(/[A-Za-zÀ-ÿ0-9]/) || ['?'])[0].toUpperCase(), o.typo, { poids: Math.max(600, o.poids || 600), largeur: o.largeur });
  const cote = Math.max(ini.w, ini.h) * 1.7;
  out.monogramme = entete(cote, cote, o.nom) + '<rect width="' + nb(cote) + '" height="' + nb(cote) + '" rx="' + nb(cote * 0.22) + '" fill="' + accent + '"/>' +
    '<path transform="translate(' + nb((cote - ini.w) / 2 - ini.x) + ' ' + nb((cote - ini.h) / 2 - ini.y) + ')" fill="' + (o.surAccent || '#ffffff') + '" d="' + ini.d + '"/></svg>';
  if (o.symbole) {
    const vb = boite(o.symbole) || [0, 0, 1024, 1024];
    const dedans = interieur(o.symbole);
    const imbrique = (x, y, s) => '<svg x="' + nb(x) + '" y="' + nb(y) + '" width="' + nb(s) + '" height="' + nb(s) + '" viewBox="' + vb.join(' ') + '" preserveAspectRatio="xMidYMid meet">' + dedans + '</svg>';
    // horizontal : le symbole à gauche, haut comme 1,6 fois les capitales, centré sur elles
    const s = mot.cap * 1.6, gap = s * 0.32;
    const hTot = Math.max(s, mot.h) + 2 * pad, wTot = s + gap + mot.w + 2 * pad;
    out.horizontal = entete(wTot, hTot, o.nom) + imbrique(pad, (hTot - s) / 2, s) + chemin(pad + s + gap - mot.x, (hTot / 2) - (mot.y + mot.h / 2), encre) + '</svg>';
    // vertical : le symbole au-dessus, centré
    const sv = Math.max(mot.h * 2.4, mot.w * 0.42), gv = sv * 0.16;
    const wv = Math.max(sv, mot.w) + 2 * pad, hv = sv + gv + mot.h + 2 * pad;
    out.vertical = entete(wv, hv, o.nom) + imbrique((wv - sv) / 2, pad, sv) + chemin((wv - mot.w) / 2 - mot.x, pad + sv + gv - mot.y, encre) + '</svg>';
    out.symbole = entete(vb[2], vb[3], o.nom).replace('viewBox="0 0', 'viewBox="' + vb[0] + ' ' + vb[1]) + dedans + '</svg>';
  }
  return out;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = { lirePages, faitsPage, domainesLibres, racineDomaine, symbole, assainir, boite, interieur, pret, motDessine, composer, MODELES, rgb, sha1, police };
