// La répétition générale du Comptoir dans un vrai navigateur. Ce n'est pas un test qui passe ou casse : c'est un outil.
//   COMPTOIR_REPETITION=/un/dossier node test/comptoir.js
// Les tests se jouent d'abord (la base en mémoire se remplit : boutiques, maisons, commandes, réclamations,
// échantillons), puis ce fichier ouvre Chromium sur la vraie page du Comptoir (https://tour.test/comptoir) et sur les
// boutiques (https://comptoir-boutiques.vercel.app), servies par le processus des tests : la vraie API, les fournisseurs,
// Claude, Stripe, Vercel et le stockage simulés. Le navigateur clique comme Louis et comme un client, et chaque étape
// laisse une capture (le dossier) et ce que la page a écrit dans sa console.
// Il faut Playwright, qui n'est pas une dépendance du projet : npm i --no-save playwright && npx playwright install chromium
'use strict';
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.usdz': 'model/vnd.usdz+zip' };
const typeDe = (p) => TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream';

// La tour appelée comme Vercel l'appelle : en-têtes, requête, corps ; la réponse rendue au navigateur
async function appelTour(m, req) {
  const u = new URL(req.url());
  const h = await req.allHeaders();
  const entetes = { host: 'tour.test', 'user-agent': h['user-agent'] || 'Chromium', 'x-real-ip': '81.1.2.3' };
  if (h.origin) entetes.origin = h.origin;
  if (h['content-type']) entetes['content-type'] = h['content-type'];
  if (h.cookie) entetes.cookie = h.cookie;
  const methode = req.method();
  const corps = methode === 'POST' ? (req.postData() || '') : undefined;
  const q = Object.fromEntries(u.searchParams);
  const r = { method: methode, headers: entetes, query: methode === 'GET' ? q : undefined, body: corps, url: u.pathname + u.search };
  let code = 200, sortie = '';
  const sorties = {};
  const res = {
    setHeader(k, v) { sorties[k.toLowerCase()] = v; }, getHeader(k) { return sorties[k.toLowerCase()]; },
    end(t) { sortie = t == null ? '' : t; }, set statusCode(c) { code = c; }, get statusCode() { return code; }
  };
  await m.comptoir(r, res);
  const out = {};
  for (const [k, v] of Object.entries(sorties)) out[k] = Array.isArray(v) ? v.join('\n') : String(v);
  return { status: code, headers: out, body: Buffer.isBuffer(sortie) ? sortie : Buffer.from(String(sortie)) };
}
// Un fichier du dernier déploiement des boutiques (Vercel simulé)
function fichierBoutiques(m, chemin) {
  const d = m.VC.deploiements[m.VC.deploiements.length - 1];
  if (!d) return null;
  const f = d.files.find((x) => x.file === chemin);
  return f ? m.VC.fichiers.get(f.sha) : null;
}
// Les images des tests sont souvent de faux fichiers (un en-tête PNG ou JPEG et des octets) : le navigateur ne sait pas les
// dessiner. À leur place, une image lisible de la même taille, d'une couleur tirée du chemin, qui dit ce qu'elle remplace.
function lisible(buf, chemin) {
  if (!buf) return null;
  const png = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50, jpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
  const vraiPng = png && buf.indexOf('IEND') > 0, vraiJpg = jpg && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9 && buf.length > 400;
  if ((!png && !jpg) || vraiPng || vraiJpg) return null;
  let w = 800, h = 800;
  if (png && buf.length >= 24) { w = buf.readUInt32BE(16) || w; h = buf.readUInt32BE(20) || h; }
  if (jpg && buf.length >= 11) { h = buf.readUInt16BE(7) || h; w = buf.readUInt16BE(9) || w; }
  let x = 0; for (const c of String(chemin)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const teinte = x % 360, nom = path.basename(String(chemin)).slice(0, 24);
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><rect width="100%" height="100%" fill="hsl(' + teinte + ',35%,82%)"/>' +
    '<circle cx="' + w / 2 + '" cy="' + h / 2 + '" r="' + Math.min(w, h) / 4 + '" fill="hsl(' + teinte + ',40%,55%)"/><text x="50%" y="92%" font-family="sans-serif" font-size="' + Math.max(12, Math.round(Math.min(w, h) / 22)) + '" text-anchor="middle" fill="#333">' + nom.replace(/[<&>]/g, '') + ' (image de test)</text></svg>');
}
function pageStripe(m, id) {
  const s = m.ST.sessions.get(id);
  if (!s) return '<!doctype html><p>Session inconnue</p>';
  const eur = (c) => (c / 100).toFixed(2).replace('.', ',') + ' €';
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Stripe (simulé)</title><style>body{font:16px system-ui;margin:40px auto;max-width:420px}button{font:inherit;padding:12px 20px;background:#635bff;color:#fff;border:0;border-radius:6px}</style></head><body>' +
    '<h1>Paiement (Stripe simulé)</h1><p>Total : <strong>' + eur(s.amount_total) + '</strong></p><p>Boutique : ' + (s.metadata.boutique || '') + '</p>' +
    '<form method="post" action="https://checkout.stripe.com/__payer/' + id + '"><button type="submit">Payer</button></form></body></html>';
}

module.exports = async function repetition(m) {
  const { chromium } = require('playwright');
  const sortie = m.sortie;
  fs.mkdirSync(sortie, { recursive: true });
  const journal = [];
  const nav = await chromium.launch();
  const ctx = await nav.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'fr-FR', timezoneId: 'Europe/Paris', acceptDownloads: true });
  await ctx.addCookies([{ name: '__Host-studio', value: m.cookie, domain: 'tour.test', path: '/', secure: true, httpOnly: true, sameSite: 'Strict' }]);
  await ctx.route('**/*', async (route) => {
    const req = route.request(), u = new URL(req.url());
    try {
      if (u.host === 'tour.test') {
        if (u.pathname === '/api/comptoir') { const r = await appelTour(m, req); return route.fulfill({ status: r.status, headers: r.headers, body: r.body }); }
        if (u.pathname === '/comptoir' || u.pathname === '/comptoir.html') return route.fulfill({ status: 200, headers: { 'content-type': TYPES['.html'] }, body: fs.readFileSync(path.join(REPO, 'comptoir.html')) });
        const f = path.join(REPO, decodeURIComponent(u.pathname));
        if (/^\/assets\//.test(u.pathname) && f.startsWith(REPO + path.sep) && fs.existsSync(f)) return route.fulfill({ status: 200, headers: { 'content-type': typeDe(f) }, body: fs.readFileSync(f) });
        return route.fulfill({ status: 404, body: '' });
      }
      if (u.host === 'comptoir-boutiques.vercel.app') {
        let ch = decodeURIComponent(u.pathname).replace(/^\//, '');
        if (u.pathname === '/_vercel/image') ch = decodeURIComponent(u.searchParams.get('url') || '').replace(/^\//, '');
        if (!ch || ch.endsWith('/')) ch += 'index.html';
        let f = fichierBoutiques(m, ch);
        if (!f && !path.extname(ch)) f = fichierBoutiques(m, ch + '/index.html');
        if (!f) return route.fulfill({ status: 404, headers: { 'content-type': TYPES['.html'] }, body: '<!doctype html><p>404 ' + ch + '</p>' });
        const sub = /\.(png|jpe?g|webp)$/i.test(ch) ? lisible(f, ch) : null;
        if (sub) return route.fulfill({ status: 200, headers: { 'content-type': 'image/svg+xml' }, body: sub });
        return route.fulfill({ status: 200, headers: { 'content-type': typeDe(ch.endsWith('/index.html') || !path.extname(ch) ? 'x.html' : ch) }, body: f });
      }
      if (u.host === 'stockage.test') {
        // (un dépôt direct depuis la page : l'import, les photos, les preuves d'une réclamation)
        if (req.method() === 'PUT' && /^\/envoi\//.test(u.pathname)) { m.STOCK.set(decodeURIComponent(u.pathname).replace(/^\/envoi\//, ''), req.postDataBuffer() || Buffer.alloc(0)); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' }); }
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT, GET', 'access-control-allow-headers': '*' }, body: '' });
        const b = m.STOCK.get(decodeURIComponent(u.pathname).replace(/^\//, ''));
        const sub = b && /\.(png|jpe?g|webp)$/i.test(u.pathname) && req.resourceType() === 'image' ? lisible(b, u.pathname) : null;
        if (sub) return route.fulfill({ status: 200, headers: { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' }, body: sub });
        return b ? route.fulfill({ status: 200, headers: { 'content-type': typeDe(u.pathname), 'access-control-allow-origin': '*' }, body: b }) : route.fulfill({ status: 404, body: '' });
      }
      if (u.host === 'checkout.stripe.com') {
        const pay = /^\/__payer\/(.+)$/.exec(u.pathname);
        if (pay) {
          const id = decodeURIComponent(pay[1]);
          m.payer(id, { email: 'client.essai@exemple.fr', nom: 'Camille Essai' });
          const ix = Array.from(m.ST.sessions.keys()).indexOf(id), p = m.ST.params[ix] || {};
          const retour = String(p.success_url || '').replace('{CHECKOUT_SESSION_ID}', id);
          return route.fulfill({ status: 200, headers: { 'content-type': TYPES['.html'] }, body: '<!doctype html><meta charset="utf-8"><p>Paiement accepté (simulé).</p><script>location.replace(' + JSON.stringify(retour) + ')</script>' });
        }
        const id = decodeURIComponent(u.pathname.split('/').pop());
        return route.fulfill({ status: 200, headers: { 'content-type': TYPES['.html'] }, body: pageStripe(m, id) });
      }
      return route.abort();
    } catch (e) {
      journal.push('route ' + req.url() + ' : ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
      return route.fulfill({ status: 500, body: String(e && e.message) });
    }
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => journal.push('[' + page.url() + '] erreur : ' + e.message));
  page.on('console', (x) => { if (x.type() === 'error' || x.type() === 'warning') journal.push('[' + page.url() + '] console ' + x.type() + ' : ' + x.text()); });
  page.on('dialog', (d) => { journal.push('[' + page.url() + '] boîte de dialogue : ' + d.message()); d.dismiss().catch(() => {}); });
  page.on('response', (r) => { if (r.status() >= 400) journal.push('[' + page.url() + '] ' + r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 200)); });
  page.on('requestfailed', (r) => journal.push('[' + page.url() + '] échec ' + r.method() + ' ' + r.url().slice(0, 200) + ' : ' + ((r.failure() || {}).errorText || '')));
  let n = 0;
  const capture = async (nom, o) => { n++; const f = path.join(sortie, String(n).padStart(2, '0') + '-' + nom + '.png'); await page.screenshot(Object.assign({ path: f, fullPage: false }, o || {})); return f; };
  const attendre = (ms) => page.waitForTimeout(ms);
  const outils = { page, ctx, nav, capture, attendre, journal, m };
  try {
    await (m.scenario || require(process.env.COMPTOIR_REPETITION_SCENARIO || path.join(__dirname, 'repetition-scenario.js')))(outils);
  } finally {
    fs.writeFileSync(path.join(sortie, 'journal.txt'), journal.join('\n') + '\n');
    await nav.close();
  }
  return { captures: n, journal };
};
