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

module.exports = { png };
