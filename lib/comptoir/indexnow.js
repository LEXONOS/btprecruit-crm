// IndexNow : dire tout de suite à Bing (et à Yandex, Seznam et Naver, qui se le partagent) qu'une page a changé ; elle
// est explorée en quelques minutes au lieu de quelques semaines. Bing nourrit aussi les réponses de ChatGPT, de Copilot
// et de DuckDuckGo. Gratuit et sans compte : la preuve est un fichier-clé posé à la racine de chaque adresse.
// (Google n'écoute pas IndexNow : lui lit le plan du site, déclaré dans robots.txt et dans la Search Console.)
//
// Seules les pages qui ont changé depuis la publication d'avant sont annoncées, et seulement celles des boutiques dont
// les ventes sont ouvertes (une boutique fermée ne se montre pas aux moteurs).
'use strict';
const crypto = require('crypto');
const { court } = require('../util');

const POINT = 'https://api.indexnow.org/indexnow';
const MAX = 1000;

const nouvelleCle = () => crypto.randomBytes(16).toString('hex');
const cleValide = (k) => /^[a-zA-Z0-9-]{8,128}$/.test(String(k || ''));
// les pages (index.html) d'une liste d'entrées { file, sha } qui sont nouvelles ou ont changé depuis « avant »
function pagesChangees(avant, apres) {
  const a = new Map((Array.isArray(avant) ? avant : []).filter((x) => x && x.file).map((x) => [x.file, x.sha]));
  return (Array.isArray(apres) ? apres : []).filter((x) => x && /(^|\/)index\.html$/.test(x.file) && a.get(x.file) !== x.sha).map((x) => x.file);
}
// l'adresse d'une page d'après son fichier (« b/moufli/cgv/index.html » → https://hote/b/moufli/cgv/)
const adresseDe = (hote, fichier) => 'https://' + hote + '/' + String(fichier).replace(/(^|\/)index\.html$/, '$1');
async function soumettre(hote, cle, urls) {
  const liste = Array.from(new Set(urls || [])).filter((u) => typeof u === 'string' && u.indexOf('https://' + hote + '/') === 0).slice(0, MAX);
  if (!liste.length || !cleValide(cle) || !hote) return { envoyes: 0 };
  try {
    const r = await (module.exports._fetch || fetch)(POINT, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: hote, key: cle, keyLocation: 'https://' + hote + '/' + cle + '.txt', urlList: liste }), signal: AbortSignal.timeout(10000) });
    return { envoyes: liste.length, statut: r.status, ok: r.status === 200 || r.status === 202 };
  } catch (e) { return { envoyes: 0, erreur: court(e.message, 120) }; }
}

module.exports = { POINT, MAX, nouvelleCle, cleValide, pagesChangees, adresseDe, soumettre };
