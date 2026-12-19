// Un SVG rendu en image PNG, sur le serveur, sans navigateur : resvg (en WebAssembly). Sert à montrer les planches de
// marque à Salomé telles que Louis les verra. Les planches et les logos sont tout en tracés : aucune police à charger.
'use strict';
const fs = require('fs');

let pret = null;
function initialiser() {
  if (!pret) {
    const { initWasm } = require('@resvg/resvg-wasm');
    pret = initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'))).catch((e) => {
      // une seconde initialisation est refusée par la bibliothèque : c'est qu'elle est déjà prête
      if (/already/i.test(String(e && e.message))) return true;
      pret = null;
      throw e;
    });
  }
  return pret;
}
async function png(svg, largeur) {
  await initialiser();
  const { Resvg } = require('@resvg/resvg-wasm');
  const r = new Resvg(String(svg), { fitTo: { mode: 'width', value: Math.max(64, Math.min(2400, Number(largeur) || 1200)) }, font: { loadSystemFonts: false } });
  const image = r.render();
  const out = Buffer.from(image.asPng());
  if (typeof image.free === 'function') image.free();
  if (typeof r.free === 'function') r.free();
  return out;
}

// Un recadrage dans une vraie photo (JPEG ou PNG) : cadre en fractions de la photo { x, y, l, h } ; la sortie garde les
// proportions du cadre, son côté le plus long ramené à « cote » pixels au plus (jamais agrandie au-delà de la source)
async function recadrer(buf, cadre, cote) {
  const IM = require('./images');
  const type = IM.typeDe(buf), d = IM.dimensions(buf);
  if (['image/jpeg', 'image/png'].indexOf(type) < 0 || !d.largeur || !d.hauteur) throw new Error('photo illisible pour un recadrage');
  const c = cadre || {};
  const x = Math.max(0, Math.min(1, Number(c.x) || 0)), y = Math.max(0, Math.min(1, Number(c.y) || 0));
  const l = Math.max(0.05, Math.min(1 - x, Number(c.l) || 0)), h = Math.max(0.05, Math.min(1 - y, Number(c.h) || 0));
  const px = { x: x * d.largeur, y: y * d.hauteur, l: l * d.largeur, h: h * d.hauteur };
  const k = Math.min(1, (Number(cote) || 1400) / Math.max(px.l, px.h));
  const w = Math.max(1, Math.round(px.l * k)), hh = Math.max(1, Math.round(px.h * k));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + hh + '" viewBox="' + px.x + ' ' + px.y + ' ' + px.l + ' ' + px.h + '" preserveAspectRatio="none">' +
    '<image x="0" y="0" width="' + d.largeur + '" height="' + d.hauteur + '" href="data:' + type + ';base64,' + buf.toString('base64') + '"/></svg>';
  await initialiser();
  const { Resvg } = require('@resvg/resvg-wasm');
  const r = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } });
  const image = r.render();
  const out = Buffer.from(image.asPng());
  if (typeof image.free === 'function') image.free();
  if (typeof r.free === 'function') r.free();
  return { buf: out, largeur: w, hauteur: hh, source: { largeur: Math.round(px.l), hauteur: Math.round(px.h) } };
}

module.exports = { png, recadrer };
