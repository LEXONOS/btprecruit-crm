// Nils lit la page du produit : une boutique Shopify (ses données complètes en JSON), une page qui décrit son produit
// pour Google (JSON-LD), AliExpress, Amazon, ou n'importe quelle page (titre, description, photos). Il en garde le
// texte lisible (pour Claude), les photos (téléchargées et rangées), le prix et les variantes quand la page les donne.
// Une page qui ne se laisse pas lire (protection anti-robots) n'arrête rien : les photos déposées et les notes suffisent.
'use strict';
const ND = require('../chasse/nd-moteur');
const W = require('../web');
const IM = require('./images');
const { court, nettoie, parallele } = require('../util');

const MAX_IMAGES = 12;

function absolue(u, base) { try { return new URL(String(u).replace(/&amp;/g, '&').trim(), base).href; } catch (e) { return null; } }
// une photo en pleine taille : sans les suffixes de vignette des CDN (Shopify, AliExpress, Amazon, WooCommerce)
function pleineTaille(u) {
  let x = String(u || '');
  if (/alicdn\.com/i.test(x)) x = x.replace(/(\.(jpe?g|png|webp))_[^/?#]*$/i, '$1');
  if (/shopify\.com|\/cdn\/shop\//i.test(x)) x = x.replace(/_(\d+x\d*|\d*x\d+|small|medium|large|grande|compact|thumb|pico|icon)(@\dx)?(?=\.(jpe?g|png|webp))/i, '').replace(/[?&](width|height|crop)=[^&]*/g, '').replace(/\?$/, '');
  if (/media-amazon\.com|images-amazon\.com/i.test(x)) x = x.replace(/\._[A-Z0-9_,]+_(?=\.(jpe?g|png|webp))/i, '');
  x = x.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp)$)/i, '');
  if (x.startsWith('//')) x = 'https:' + x;
  return x;
}
const IMAGE_RE = /\.(jpe?g|png|webp)(\?|#|$)/i;
const BRUIT = /logo|icon|sprite|favicon|avatar|badge|payment|paypal|visa|mastercard|klarna|flag|loader|placeholder|blank|pixel|spacer|star|rating|emoji|banner-?ad|qr/i;

function jsonLd(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const d = JSON.parse(m[1].trim());
      const pile = [].concat(d);
      while (pile.length) {
        const x = pile.shift();
        if (!x || typeof x !== 'object') continue;
        if (Array.isArray(x)) { pile.push.apply(pile, x); continue; }
        if (x['@graph']) pile.push.apply(pile, [].concat(x['@graph']));
        const t = [].concat(x['@type'] || []).map(String);
        if (t.indexOf('Product') >= 0 || t.indexOf('ProductGroup') >= 0) out.push(x);
      }
    } catch (e) { /* JSON-LD mal formé : on continue */ }
  }
  return out;
}
function meta(html, nom) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + nom.replace(/[:.]/g, '\\$&') + '["\'][^>]*>', 'gi');
  const out = [];
  let m;
  while ((m = re.exec(html))) { const c = m[0].match(/content=["']([^"']*)["']/i); if (c) out.push(c[1]); }
  return out;
}
function imagesDeLd(p) {
  const im = [].concat(p.image || []);
  return im.map((x) => (typeof x === 'string' ? x : x && (x.url || x.contentUrl))).filter(Boolean);
}
function prixDeLd(p) {
  const offres = [].concat(p.offers || []).concat(p.hasVariant ? [].concat(p.hasVariant).map((v) => v.offers).filter(Boolean) : []);
  for (const o of offres) {
    const x = [].concat(o)[0] || {};
    const prix = Number(x.price || x.lowPrice || (x.priceSpecification || {}).price);
    if (prix > 0) return { prix, devise: x.priceCurrency || (x.priceSpecification || {}).priceCurrency || null };
  }
  return null;
}

// Les données complètes d'un produit Shopify (/products/<poignée>.json)
async function shopify(url) {
  const u = new URL(url);
  const m = u.pathname.match(/\/products\/([^/?#]+)/);
  if (!m) return null;
  const r = await W.telecharger(u.origin + '/products/' + m[1] + '.json', 900000).catch(() => null);
  if (!r || !r.html) return null;
  let d = null;
  try { d = JSON.parse(r.html).product; } catch (e) { return null; }
  if (!d || !d.title) return null;
  const options = (d.options || []).filter((o) => o && o.name && !/^title$/i.test(o.name) && (o.values || []).length > 1);
  const imgParVariante = {};
  (d.variants || []).forEach((v) => { if (v.featured_image && v.featured_image.src) imgParVariante[[v.option1, v.option2, v.option3].filter(Boolean).join(' / ')] = v.featured_image.src; });
  return {
    type: 'shopify', titre: d.title, description: ND.texteDe(d.body_html || ''), marque: d.vendor || null,
    prix: Number((d.variants || [])[0] && d.variants[0].price) || null, devise: null,
    images: (d.images || []).map((i) => i.src),
    variantes: options.map((o, k) => ({ option: o.name, valeurs: o.values.slice(0, 12).map((v) => {
      const vv = (d.variants || []).find((x) => x['option' + (k + 1)] === v && x.featured_image);
      return { nom: v, image_source: vv ? vv.featured_image.src : null };
    }) }))
  };
}

// AliExpress : les photos et les variantes sont dans les données de la page (quand elle se laisse lire)
function aliexpress(html) {
  const t = ND.decoderPage(html);
  const imgs = [];
  const l = t.match(/"imagePathList"\s*:\s*\[([^\]]+)\]/);
  if (l) (l[1].match(/https?:\/\/[^"]+/g) || []).forEach((x) => imgs.push(x));
  (t.match(/https?:\/\/ae\d+\.alicdn\.com\/kf\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)/g) || []).forEach((x) => imgs.push(x));
  const titre = (t.match(/"subject"\s*:\s*"([^"]{8,300})"/) || [])[1] || null;
  const variantes = [];
  const props = t.match(/"skuPropertyName"\s*:\s*"([^"]+)"[\s\S]{0,4000}?"skuPropertyValues"\s*:\s*\[([\s\S]*?)\]\s*}/g) || [];
  props.slice(0, 3).forEach((bloc) => {
    const nom = (bloc.match(/"skuPropertyName"\s*:\s*"([^"]+)"/) || [])[1];
    const valeurs = [];
    const re = /"propertyValueDisplayName"\s*:\s*"([^"]+)"(?:[\s\S]{0,400}?"skuPropertyImagePath"\s*:\s*"([^"]+)")?/g;
    let m;
    while ((m = re.exec(bloc)) && valeurs.length < 12) valeurs.push({ nom: m[1], image_source: m[2] || null });
    if (nom && valeurs.length > 1) variantes.push({ option: nom, valeurs });
  });
  return { titre, images: imgs, variantes };
}
function amazon(html) {
  const t = ND.decoderPage(html);
  const imgs = (t.match(/"hiRes"\s*:\s*"(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/g) || []).map((x) => x.replace(/^"hiRes"\s*:\s*"/, '').replace(/"$/, ''));
  const titre = (html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/) || [])[1];
  return { titre: titre ? ND.texteDe(titre) : null, images: imgs };
}
// les photos d'une page quelconque : les grandes images, sans logos ni icônes
function imagesDePage(html, base) {
  const out = [];
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 80) {
    const tag = m[0];
    const attr = (n) => { const x = tag.match(new RegExp('\\s' + n + '=["\']([^"\']+)["\']', 'i')); return x ? x[1] : null; };
    const src = attr('data-zoom-image') || attr('data-large_image') || attr('data-src') || attr('data-original') || attr('src') || ((attr('srcset') || '').split(',').pop() || '').trim().split(' ')[0];
    if (!src || /^data:/.test(src)) continue;
    const w = Number(attr('width')) || 0, h = Number(attr('height')) || 0;
    if ((w && w < 200) || (h && h < 200)) continue;
    if (BRUIT.test(src) || BRUIT.test(attr('alt') || '') || BRUIT.test(attr('class') || '')) continue;
    out.push(src);
  }
  return out.map((x) => absolue(x, base)).filter(Boolean);
}

// Lit la page d'un produit. Rend { lue, type, titre, description, texte, prix, devise, marque, images: [url], variantes, avertissement }
async function lire(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch (e) { return { lue: false, avertissement: 'lien invalide' }; }
  if (!/^https?:$/.test(u.protocol)) return { lue: false, avertissement: 'lien invalide' };
  const r = await W.telecharger(u.href, 1500000).catch((e) => ({ erreur: e.message }));
  const html = (r && r.html) || '';
  const lue = !!html && (r.statut || 200) < 400 && html.length > 500;
  const out = { lue, url: (r && r.url) || u.href, type: 'page', titre: null, description: null, texte: '', prix: null, devise: null, marque: null, images: [], variantes: [], avertissement: null };
  if (!lue) out.avertissement = 'la page ne se laisse pas lire (' + ((r && (r.erreur || ('HTTP ' + r.statut))) || 'vide') + ') : Nils travaille avec tes photos et tes notes';
  if (lue) {
    const lds = jsonLd(html);
    const p = lds[0] || null;
    if (p) {
      out.type = 'jsonld';
      out.titre = p.name || null; out.description = ND.texteDe(String(p.description || '')).slice(0, 3000) || null;
      out.marque = (p.brand && (p.brand.name || p.brand)) || null;
      const px = prixDeLd(p); if (px) { out.prix = px.prix; out.devise = px.devise; }
      lds.forEach((x) => imagesDeLd(x).forEach((i) => out.images.push(i)));
    }
    meta(html, 'og:image').concat(meta(html, 'og:image:secure_url')).forEach((i) => out.images.push(i));
    out.titre = out.titre || meta(html, 'og:title')[0] || ND.titreDe(html) || null;
    out.description = out.description || meta(html, 'og:description')[0] || meta(html, 'description')[0] || null;
    if (!out.prix) { const pa = Number(meta(html, 'product:price:amount')[0] || meta(html, 'og:price:amount')[0]); if (pa > 0) { out.prix = pa; out.devise = meta(html, 'product:price:currency')[0] || null; } }
    if (/aliexpress\./i.test(u.hostname)) { const a = aliexpress(html); out.type = 'aliexpress'; out.titre = a.titre || out.titre; a.images.forEach((i) => out.images.push(i)); if (a.variantes.length) out.variantes = a.variantes; }
    else if (/amazon\./i.test(u.hostname)) { const a = amazon(html); out.type = 'amazon'; out.titre = a.titre || out.titre; a.images.forEach((i) => out.images.push(i)); }
    if (/cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html) || /\/products\//.test(u.pathname)) {
      const s = await shopify(out.url).catch(() => null);
      if (s) { Object.assign(out, { type: 'shopify', titre: s.titre, description: s.description || out.description, marque: s.marque || out.marque, prix: s.prix || out.prix, variantes: s.variantes }); s.images.forEach((i) => out.images.push(i)); }
    }
    imagesDePage(html, out.url).forEach((i) => out.images.push(i));
    out.texte = court(ND.texteDe(ND.decoderPage(html.replace(/<(header|footer|nav)\b[\s\S]*?<\/\1>/gi, ' '))), 9000);
  }
  // les photos : absolues, en pleine taille, sans doublons ni bruit, jpg/png/webp
  const vues = new Set();
  out.images = out.images.map((x) => absolue(x, out.url)).filter(Boolean).map(pleineTaille).filter((x) => {
    const cle = x.replace(/[?#].*$/, '');
    if (vues.has(cle) || BRUIT.test(cle) || !(IMAGE_RE.test(cle) || /alicdn|shopify|media-amazon|\/cdn\/shop\//i.test(cle))) return false;
    vues.add(cle); return true;
  }).slice(0, 24);
  out.titre = out.titre ? court(nettoie(ND.texteDe(out.titre)), 200) : null;
  out.description = out.description ? court(out.description, 3000) : null;
  return out;
}

// Télécharge et range les photos lues (12 au plus, 4 à la fois) ; rend les fiches d'images rangées et les ratées
// (opts : { parallele, delai } ; la reprise des photos ratées en prend deux à la fois, avec plus de patience)
async function importerImages(boutiqueId, urls, dejaSha, opts) {
  opts = opts || {};
  const deja = new Set(dejaSha || []);
  const res = await parallele((urls || []).slice(0, 18), opts.parallele || 4, (u) => IM.importer(boutiqueId, u, opts));
  const ok = [], rates = [];
  res.forEach((x, k) => {
    if (x && x.sha && !deja.has(x.sha)) { deja.add(x.sha); if (ok.length < MAX_IMAGES) ok.push(x); }
    else if (!x || x.erreur) rates.push({ url: urls[k], erreur: (x && x.erreur) || 'inconnue' });
  });
  return { images: ok, rates };
}

module.exports = { lire, importerImages, jsonLd, meta, pleineTaille, imagesDePage, aliexpress, amazon, MAX_IMAGES };
