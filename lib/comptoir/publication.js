// La mise en ligne des boutiques : un projet Vercel PUBLIC à part (« comptoir-boutiques », la tour reste protégée), un
// seul déploiement qui contient toutes les boutiques en ligne (/b/<slug>/), les fichiers envoyés une fois par empreinte
// (le programme et les polices une fois pour toutes, chaque photo une fois), les photos servies optimisées par Vercel
// (/_vercel/image : la bonne taille et le WebP ou l'AVIF selon l'appareil). Une boutique qui ne se rend pas ne bloque
// pas les autres ; une boutique déjà en ligne qui ne se rend plus arrête la publication (l'ancienne version reste).
'use strict';
const fs = require('fs');
const path = require('path');
const V = require('../sites/vercel');
const VT = require('./vitrine');
const { JS, VERSION } = require('./vitrine/client');
// model-viewer (Google, Apache-2.0), servi par la boutique pour le produit en 3D : aucun appel à un autre site
// (les modèles ont leur géométrie compressée en meshopt : model-viewer 4.4 n'active son décodeur intégré qu'après avoir
// chargé un script à l'adresse « meshoptDecoderLocation » ; ce petit script de la boutique sert de feu vert, rien de plus)
const MV = { version: '4.4.0', fichier: path.join(__dirname, 'vitrine/model-viewer.min.js'), meshopt: '/* Le décodeur meshopt est celui de model-viewer 4.4 : ce script ne sert qu\'à l\'activer. */\n' };
const IM = require('./images');
const { court } = require('../util');

const CLE = 'comptoir:publication';
const iso = () => new Date().toISOString();
// La signature du code des vitrines : quand elle change (un texte légal, une page, le programme), toutes les boutiques
// se republient d'elles-mêmes au passage régulier. Les mêmes fichiers dans chaque fonction, donc la même signature.
const SIGNATURE = (() => {
  try {
    const h = require('crypto').createHash('sha1');
    ['./vitrine/index', './vitrine/legal', './vitrine/css', './vitrine/client', './vitrine/icones', './directions'].forEach((m) => h.update(fs.readFileSync(require.resolve(m))));
    // (et ce fichier-ci : ses en-têtes, la CSP, la visionneuse 3D et sa version)
    h.update(fs.readFileSync(__filename)); h.update(MV.version + MV.meshopt);
    return h.digest('hex').slice(0, 12);
  } catch (e) { return 'js-' + VERSION; }
})();
// Fermée aux ventes (en pause, ou archivée depuis peu) : ses clients gardent le suivi, le contact, la rétractation et
// les textes légaux pendant tout le délai de rétractation (article L. 221-21)
const PAGES_FERMEE = new Set(['suivi/index.html', 'contact/index.html', 'retractation/index.html', 'avis/index.html', 'livraison-retours/index.html', 'cgv/index.html', 'mentions-legales/index.html', 'confidentialite/index.html']);
function nomProjet() { return String(process.env.HQ_COMPTOIR_PROJET || 'comptoir-boutiques').trim(); }

async function lireEtat(db) { const r = await db.one('hq_config', { eq: { key: CLE } }); return (r && r.value) || {}; }
async function ecrireEtat(db, patch) { const v = Object.assign({}, await lireEtat(db), patch); await db.upsert('hq_config', { key: CLE, value: v, updated_at: iso() }, { onConflict: 'key' }); return v; }

// Le projet public des boutiques (créé à la première publication, protection Vercel coupée : tout le monde doit voir)
async function assurerProjet(e) {
  if (e.projet && e.projet.id && e.projet.public && e.projet.nom === nomProjet()) return e.projet;
  const nom = nomProjet();
  let p = null;
  try { p = await V.brut('GET', '/v9/projects/' + encodeURIComponent(nom)); } catch (x) { if (x.statut !== 404) throw x; }
  if (!p) p = await V.brut('POST', '/v11/projects', { name: nom, framework: null, ssoProtection: null });
  if (p.ssoProtection || p.passwordProtection) p = await V.brut('PATCH', '/v9/projects/' + p.id, { ssoProtection: null, passwordProtection: null });
  return { id: p.id, nom: p.name, public: true };
}
async function hoteDe(projet) {
  if (process.env.HQ_COMPTOIR_DOMAINE) return String(process.env.HQ_COMPTOIR_DOMAINE).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const d = await V.brut('GET', '/v9/projects/' + projet.id + '/domains?limit=50').catch(() => ({ domains: [] }));
  const noms = (d.domains || []).map((x) => x.name);
  return noms.find((n) => !/\.vercel\.app$/.test(n)) || noms.find((n) => /\.vercel\.app$/.test(n)) || (projet.nom + '.vercel.app');
}

// L'identité du vendeur d'un compte : la sienne (réglée dans le Comptoir, rangée à part du studio), sinon, pour Louis,
// celle de la tour (Novalem) avec l'adresse de la boîte mail de la tour
const CLE_VENDEUR = (id) => 'comptoir:vendeur:' + id;
async function vendeurPropre(db, c) { const r = c ? await db.one('hq_config', { eq: { key: CLE_VENDEUR(c.id) } }) : null; return (r && r.value) || null; }
async function vendeurDe(db, c) {
  const propre = await vendeurPropre(db, c);
  if (propre && (propre.nom || propre.entreprise)) return propre;
  if (c && require('../createurs').estLouis(c)) {
    const r = await db.one('hq_config', { eq: { key: 'identite' } });
    const id = (r && r.value) || {};
    return { prenom: id.prenom || '', nom: id.nom || '', entreprise: id.marque || id.entreprise || '', forme: id.forme || '', adresse: id.adresse || '', cp: id.cp || '', ville: id.ville || '', pays: id.pays || 'France', siret: id.siret || '', telephone: id.telephone || '', email: id.email || require('../mail').identite().adresse || '', source: 'tour', a_verifier: !!id.a_verifier };
  }
  return propre || {};
}
async function enregistrerVendeur(db, c, v) { await db.upsert('hq_config', { key: CLE_VENDEUR(c.id), value: v, updated_at: iso() }, { onConflict: 'key' }); return v; }

function contexteLive(b, hote, vendeur, cleStripe) {
  const base = '/b/' + b.slug + '/';
  const ext = (img) => (String(img.chemin || '').split('.').pop() || 'jpg');
  const chemin = (img) => base + 'img/' + img.sha + '.' + ext(img);
  return {
    mode: 'live', base, origine: 'https://' + hote, api: tourApi(), test: !!(cleStripe && cleStripe.mode === 'test'), ventes: require('./index').reglagesDe(b).ventes && !!cleStripe,
    urlImage: (img, w) => '/_vercel/image?url=' + encodeURIComponent(chemin(img)) + '&w=' + (VT.LARGEURS.indexOf(w) >= 0 ? w : 1080) + '&q=80',
    urlImageAbsolue: (img) => 'https://' + hote + chemin(img),
    urlPolice: (f) => '/_c/f/' + f, urlJs: '/_c/vitrine.' + VERSION + '.js', vendeur, date: new Date(),
    urlMarque: (ch) => base + 'marque/' + path.basename(String(ch || '')),
    urlModele3d: (f, ext) => (f && f.sha ? base + '3d/' + f.sha + '.' + (ext === 'usdz' ? 'usdz' : 'glb') : ''), urlMv: '/_c/mv.' + MV.version + '.js', urlMo: '/_c/meshopt.js',
    // (les films : sous leur empreinte, jamais modifiés)
    urlVideo: (v) => (v && v.sha ? base + 'v/' + v.sha + '.mp4' : ''),
    // (les images d'un autre produit de la même maison : sous son adresse à lui)
    urlImageDe: (p, img, w) => '/_vercel/image?url=' + encodeURIComponent('/b/' + p.slug + '/img/' + img.sha + '.' + ext(img)) + '&w=' + (VT.LARGEURS.indexOf(w) >= 0 ? w : 1080) + '&q=80',
    urlImageAbsolueDe: (p, img) => 'https://' + hote + '/b/' + p.slug + '/img/' + img.sha + '.' + ext(img)
  };
}
// Le contexte d'une maison ou d'un de ses produits : la maison, ses produits en ligne (avec sa marque), de quoi rendre chacun
function contexteMaison(ctx, m, enfants, de) {
  const K = require('./index');
  const ps = enfants.filter((p) => p.statut === 'en_ligne').map((p) => K.avecMaison(p, m));
  if (K.estMaison(m) && !de) return Object.assign(ctx, { produits: ps });
  return Object.assign(ctx, { maison: { id: m.id, slug: m.slug, base: '/b/' + m.slug + '/', nom: (m.marque || {}).nom || m.nom, offre: m.offre || {}, produits: ps } });
}
function tourApi() {
  const h = String(process.env.HQ_COMPTOIR_API || process.env.HQ_TOUR_URL || ('https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || 'btprecruit-crm.vercel.app'))).replace(/\/$/, '');
  return (/^https?:\/\//.test(h) ? h : 'https://' + h).replace(/\/api\/comptoir$/, '') + '/api/comptoir';
}

function vercelJson(hoteTour) {
  const connect = "'self' " + (hoteTour ? 'https://' + hoteTour.replace(/^https?:\/\//, '').replace(/\/.*$/, '') : '');
  return Buffer.from(JSON.stringify({
    headers: [
      { source: '/_c/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }, { key: 'Access-Control-Allow-Origin', value: '*' }] },
      { source: '/b/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }] },
      // le produit en 3D : des fichiers nommés par leur empreinte (jamais modifiés), au bon type (la réalité augmentée de
      // l'iPhone exige celui du USDZ)
      { source: '/b/:slug/3d/:f.glb', headers: [{ key: 'Content-Type', value: 'model/gltf-binary' }, { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      { source: '/b/:slug/3d/:f.usdz', headers: [{ key: 'Content-Type', value: 'model/vnd.usdz+zip' }, { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // les films de la fiche (plans du studio 3D, films en contexte) : nommés par leur empreinte eux aussi
      { source: '/b/:slug/v/:f.mp4', headers: [{ key: 'Content-Type', value: 'video/mp4' }, { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // (« wasm-unsafe-eval » : le décodeur de géométrie de model-viewer est en WebAssembly ; ce n'est pas un eval de code)
      { source: '/(.*)', headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
        { key: 'Content-Security-Policy', value: "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; font-src 'self'; connect-src " + connect + " blob:; form-action 'self'; base-uri 'self'; frame-ancestors 'self'; object-src 'none'" }
      ] }
    ],
    images: { sizes: VT.LARGEURS, formats: ['image/avif', 'image/webp'], minimumCacheTTL: 2678400 }
  }, null, 1));
}
const RACINE = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Boutiques</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;color:#333;background:#fafafa}</style></head><body><p>Rien à voir ici.</p></body></html>';
const INTROUVABLE = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page introuvable</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;color:#333;background:#fafafa;text-align:center}</style></head><body><div><h1 style="font-size:22px">Cette page n\'existe pas</h1><p><a href="javascript:history.back()">Revenir en arrière</a></p></div></body></html>';
const PAUSE = (nom, base) => '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + VT.esc(nom) + '</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;color:#333;background:#fafafa;text-align:center}</style></head><body><div><h1 style="font-size:24px">' + VT.esc(nom) + '</h1><p>La boutique fait une pause. À très vite.</p>' + (base ? '<p style="font-size:14px">Vous avez commandé ? <a href="' + base + 'suivi/">Suivi de commande</a> · <a href="' + base + 'retractation/">Renoncer au contrat ici</a> · <a href="' + base + 'contact/">Contact</a></p>' : '') + '</div></body></html>';

// Publie toutes les boutiques en ligne (et en pause). opts.raison : pourquoi (journal de Vercel)
async function publier(db, opts) {
  opts = opts || {};
  if (!V.branche()) return { publie: false, resume: 'Hébergement non branché (HQ_VERCEL_TOKEN).' };
  const jeton = require('crypto').randomBytes(8).toString('hex');
  const R = require('../runtime');
  if (!(await R.verrouiller(db, CLE, 330, jeton))) { await ecrireEtat(db, { a_publier: true }); return { publie: false, resume: 'Publication déjà en cours : la suivante suivra.' }; }
  try {
    let e = await lireEtat(db);
    if (e.en_cours && Date.now() - Date.parse(e.en_cours.le) < 5 * 60000) { await ecrireEtat(db, { a_publier: true }); return { publie: false, resume: 'Un déploiement est en route : la boutique suivra juste après.' }; }
    const projet = await assurerProjet(e);
    const hote = await hoteDe(projet);
    const entrees = new Map(), octets = new Map(), images = new Map();
    const ajouter = (f, buf) => { const sha = IM.sha1(buf); entrees.set(f, { file: f, sha, size: buf.length }); octets.set(sha, buf); };
    // les boutiques en ligne, en pause, et celles que l'équipe refait après leur mise en ligne (elles restent visibles
    // telles qu'elles étaient : leurs fichiers du dernier déploiement sont repris, Vercel les a déjà)
    const boutiques = (await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'pause', 'fabrication', 'archivee'] }, order: 'id.asc' })).filter((b) => b.statut !== 'fabrication' || b.publie_le);
    const precedents = e.fichiers || {}, fichiers = {};
    const comptes = new Map();
    const compteDe = async (id) => {
      if (!comptes.has(id)) { const c = await db.one('hq_createurs', { eq: { id } }); comptes.set(id, { c, vendeur: await vendeurDe(db, c), stripe: c ? require('./paiement').cleDe(c) : null }); }
      return comptes.get(id);
    };
    const inclus = [], rates = [];
    const polices = new Set();
    // les maisons et leurs produits : une maison se rend avec ses produits en ligne, un produit avec sa maison
    const K = require('./index');
    const parId = new Map(boutiques.map((b) => [b.id, b]));
    const enfantsDe = (m) => boutiques.filter((x) => Number(x.maison_id) === Number(m.id) && !K.estMaison(x));
    const maisonDe = (b) => (K.dansMaison(b) ? parId.get(Number(b.maison_id)) || null : null);
    let slug = null;
    const ajouterDe = (f, buf) => { ajouter(f, buf); if (slug) (fichiers[slug] = fichiers[slug] || []).push(entrees.get(f)); };
    for (const b0 of boutiques) {
      slug = b0.slug;
      // un produit d'une maison qui n'est pas (ou plus) en ligne : sa page se ferme avec elle
      const mb = maisonDe(b0);
      if (K.dansMaison(b0) && b0.statut === 'en_ligne' && (!mb || mb.statut !== 'en_ligne')) {
        if (mb && mb.statut === 'fabrication' && mb.publie_le) { (precedents[b0.slug] || []).forEach((x) => { if (x && x.file && x.sha) { entrees.set(x.file, x); (fichiers[b0.slug] = fichiers[b0.slug] || []).push(x); } }); continue; }
        ajouterDe('b/' + b0.slug + '/index.html', Buffer.from(PAUSE(((mb || b0).marque || {}).nom || (mb || b0).nom, '/b/' + ((mb && mb.publie_le) ? mb.slug : b0.slug) + '/')));
        continue;
      }
      const b = mb ? K.avecMaison(b0, mb) : b0;
      if (b.statut === 'fabrication') {
        (precedents[b.slug] || []).forEach((x) => { if (x && x.file && x.sha) { entrees.set(x.file, x); (fichiers[b.slug] = fichiers[b.slug] || []).push(x); } });
        continue;
      }
      if (b.statut === 'archivee' && !(await encoreDansLeDelai(db, b))) { slug = null; continue; }
      if (b.statut === 'pause' || b.statut === 'archivee') {
        try {
          const x = await compteDe(b.createur_id);
          VT.rendre(b, Object.assign(contexteLive(b, hote, x.vendeur, x.stripe), { ventes: false, avis: await require('./avis').publics(db, b).catch(() => null) })).filter((f) => PAGES_FERMEE.has(f.chemin)).forEach((f) => ajouterDe('b/' + b.slug + '/' + f.chemin, Buffer.from(f.contenu)));
          for (const ch of VT.fichiersPublies(b)) { const buf = await IM.lire(ch).catch(() => null); if (buf) ajouterDe('b/' + b.slug + '/marque/' + path.basename(ch), buf); }
          require('./directions').polices(b.da || {}).forEach((p) => polices.add(p.fichier));
        } catch (err) { console.warn('[comptoir] pages de service de ' + b.slug + ' : ' + court(err.message, 200)); }
        ajouterDe('b/' + b.slug + '/index.html', Buffer.from(PAUSE((b.marque || {}).nom || b.nom, '/b/' + b.slug + '/')));
        continue;
      }
      try {
        const x = await compteDe(b.createur_id);
        const ctx = contexteLive(b, hote, x.vendeur, x.stripe);
        // les avis publiés font partie des pages (lisibles sans JavaScript, et par les moteurs de recherche) ; ceux d'une
        // maison sont sur son accueil (un avis parle de la commande, pas forcément du produit d'à côté)
        ctx.avis = mb ? null : await require('./avis').publics(db, b).catch(() => null);
        ctx.alerte_retour = require('./retour-stock').proposee(b);
        if (K.estMaison(b)) Object.assign(contexteMaison(ctx, b, enfantsDe(b)), { contexteDe: (p) => contexteLive(p, hote, x.vendeur, x.stripe) });
        else if (mb) contexteMaison(ctx, mb, enfantsDe(mb), b);
        VT.rendre(b, ctx).forEach((f) => ajouterDe('b/' + b.slug + '/' + f.chemin, Buffer.from(f.contenu)));
        // le logo validé (toutes ses versions : en-tête, pied, icône d'onglet, partages ; pas les planches)
        for (const ch of VT.fichiersPublies(b)) { const buf = await IM.lire(ch).catch(() => null); if (buf) ajouterDe('b/' + b.slug + '/marque/' + path.basename(ch), buf); }
        // toutes les images que la page montre : la galerie, et les rubriques du studio photo (moments, bandeau, gros plans)
        VT.imagesPubliees(b).forEach((img) => {
          const f = 'b/' + b.slug + '/img/' + img.sha + '.' + (String(img.chemin).split('.').pop() || 'jpg');
          const x = { file: f, sha: img.sha, size: img.taille || 1 };
          entrees.set(f, x); (fichiers[b.slug] = fichiers[b.slug] || []).push(x);
          images.set(img.sha, img.chemin);
        });
        // le produit en 3D (le studio d'Élise) : le modèle allégé et sa version iPhone, lus dans le stockage au besoin
        const m3 = b.modele3d || {};
        if (m3.etat === 'pret' && m3.web) [['glb', m3.web.glb], ['usdz', m3.web.usdz]].forEach(([ext, w]) => {
          if (!w || !w.sha || !w.chemin) return;
          const x = { file: 'b/' + b.slug + '/3d/' + w.sha + '.' + ext, sha: w.sha, size: w.taille || 1 };
          entrees.set(x.file, x); (fichiers[b.slug] = fichiers[b.slug] || []).push(x);
          images.set(w.sha, w.chemin);
        });
        // les films (plans du studio 3D, films en contexte), lus dans le stockage au besoin
        VT.videosPubliees(b).forEach((v) => {
          if (!v || !v.sha || !v.chemin) return;
          const x = { file: 'b/' + b.slug + '/v/' + v.sha + '.mp4', sha: v.sha, size: v.taille || 1 };
          entrees.set(x.file, x); (fichiers[b.slug] = fichiers[b.slug] || []).push(x);
          images.set(v.sha, v.chemin);
        });
        require('./directions').polices(b.da || {}).forEach((p) => polices.add(p.fichier));
        inclus.push(b.id);
      } catch (err) {
        delete fichiers[b.slug];
        rates.push({ id: b.id, nom: b.nom, erreur: court(err.message, 200) });
        if (b.publie_le) throw new Error('la boutique en ligne ' + b.nom + ' ne se rend plus (' + court(err.message, 160) + ') : publication arrêtée, la version précédente reste en ligne');
      }
    }
    slug = null;
    ajouter('_c/vitrine.' + VERSION + '.js', Buffer.from(JS));
    ajouter('_c/mv.' + MV.version + '.js', fs.readFileSync(MV.fichier));
    ajouter('_c/meshopt.js', Buffer.from(MV.meshopt));
    polices.forEach((f) => ajouter('_c/f/' + f, fs.readFileSync(path.join(__dirname, '../sites/polices', f))));
    ajouter('index.html', Buffer.from(RACINE));
    ajouter('404.html', Buffer.from(INTROUVABLE));
    ajouter('robots.txt', Buffer.from('User-agent: *\nAllow: /b/\nDisallow: /_c/\n'));
    ajouter('vercel.json', vercelJson(tourApi().replace(/\/api\/comptoir$/, '')));
    const perdues = [];
    const manquants = async (shas) => {
      const out = [];
      for (const sh of shas) {
        if (octets.has(sh)) { out.push(octets.get(sh)); continue; }
        const c = images.get(sh);
        const buf = c ? await IM.lire(c).catch(() => null) : null;
        if (buf && IM.sha1(buf) === sh) out.push(buf); else perdues.push(sh);
      }
      if (perdues.length) {
        for (const [k, v] of entrees) if (perdues.indexOf(v.sha) >= 0) entrees.delete(k);
        Object.keys(fichiers).forEach((sl) => { fichiers[sl] = fichiers[sl].filter((x) => perdues.indexOf(x.sha) < 0); });
      }
      return out;
    };
    let dep;
    try { dep = await V.deployer(projet, Array.from(entrees.values()), manquants, { origine: 'comptoir', raison: court(opts.raison || 'publication', 60) }); }
    catch (err) { if (perdues.length) dep = await V.deployer(projet, Array.from(entrees.values()), manquants, { origine: 'comptoir', raison: 'photos perdues retirées' }); else throw err; }
    e = await ecrireEtat(db, { projet, hote, a_publier: false, en_cours: { id: dep.id, le: iso(), boutiques: inclus, fichiers, signature: SIGNATURE, decor: require('./saisons').cle(new Date()) }, rates, version_js: VERSION });
    return { publie: true, id: dep.id, hote, boutiques: inclus.length, rates, resume: 'Déploiement lancé : ' + inclus.length + ' boutique(s).' };
  } finally {
    await R.deverrouiller(db, CLE, jeton);
  }
}

// Une boutique dont la mise en ligne a raté : l'étape le dit, et une boutique jamais publiée repasse en fabrication
// (« Relancer » la remet en route)
async function echecMiseEnLigne(db, id, message) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  if (!b || !b.chaine || !b.chaine.mise_en_ligne || b.chaine.mise_en_ligne.etat !== 'en_cours') return;
  const patch = { chaine: Object.assign({}, b.chaine, { mise_en_ligne: Object.assign({}, b.chaine.mise_en_ligne, { etat: 'erreur', erreur: court(message, 300) }) }), updated_at: iso() };
  if (!b.publie_le && b.statut === 'en_ligne') patch.statut = 'fabrication';
  await db.update('hq_boutiques', patch, { eq: { id } });
}
// Une boutique archivée garde ses pages de service tant qu'un client peut encore se rétracter : sa dernière commande,
// plus le délai de livraison et le délai de retour de la boutique, avec de la marge (60 jours)
async function encoreDansLeDelai(db, b) {
  const d = await db.select('hq_commandes', { eq: { boutique_id: b.id }, order: 'created_at.desc', limit: 1, select: 'created_at' }).catch(() => []);
  if (!d.length) return false;
  return Date.now() - Date.parse(d[0].created_at) < (require('./index').reglagesDe(b).retours_jours + 60) * 86400000;
}
// Suit le déploiement en cours : prêt, les boutiques incluses sont marquées publiées ; raté, on le dit
async function suivre(db) {
  let e = await lireEtat(db);
  // le code des vitrines a changé depuis la dernière publication : tout le monde se met à jour (une tentative par demi-heure)
  if (!e.en_cours && V.branche() && e.hote && e.signature !== SIGNATURE && !(e.essai_version && e.essai_version.signature === SIGNATURE && Date.now() - Date.parse(e.essai_version.le) < 30 * 60000)) {
    const n = await db.count('hq_boutiques', { in: { statut: ['en_ligne', 'pause'] } }).catch(() => 0);
    if (n) { await ecrireEtat(db, { essai_version: { signature: SIGNATURE, le: iso() } }); return publier(db, { raison: 'nouvelle version des boutiques' }); }
  }
  // le décor du jour a changé (Noël fini, l'hiver commence) : les boutiques qui ont des images de saison se republient
  // (une tentative par demi-heure) ; sans images de saison nulle part, le décor est seulement noté
  const decor = require('./saisons').cle(new Date());
  if (!e.en_cours && V.branche() && e.hote && e.decor !== decor && !(e.essai_decor && e.essai_decor.cle === decor && Date.now() - Date.parse(e.essai_decor.le) < 30 * 60000)) {
    const bs = await db.select('hq_boutiques', { in: { statut: ['en_ligne'] }, select: 'id,images', limit: 500 }).catch(() => null);
    if (bs && bs.some((x) => (x.images || []).some((i) => i && i.studio && i.studio.saison))) { await ecrireEtat(db, { essai_decor: { cle: decor, le: iso() } }); return publier(db, { raison: 'nouveau décor de saison' }); }
    if (bs) e = await ecrireEtat(db, { decor });
  }
  if (!e.en_cours || !V.branche()) return e.a_publier && !e.en_cours ? publier(db, { raison: 'à publier' }) : null;
  const d = await V.etatDeploiement(e.en_cours.id).catch(() => null);
  if (!d) {
    // Vercel ne répond plus sur ce déploiement depuis 20 minutes : on le lâche, la suite republiera
    if (Date.now() - Date.parse(e.en_cours.le) > 20 * 60000) { await ecrireEtat(db, { en_cours: null, a_publier: true }); for (const id of e.en_cours.boutiques || []) await echecMiseEnLigne(db, id, 'Vercel ne donne pas de nouvelles du déploiement : relance.'); }
    return null;
  }
  if (d.etat === 'READY') {
    const t = iso();
    for (const id of e.en_cours.boutiques || []) {
      const b = await db.one('hq_boutiques', { eq: { id } });
      if (!b) continue;
      const ch = Object.assign({}, b.chaine || {});
      const patch = { publie_le: t, updated_at: t };
      if (ch.mise_en_ligne && ch.mise_en_ligne.etat === 'en_cours') { ch.mise_en_ligne = Object.assign({}, ch.mise_en_ligne, { etat: 'fait', le: t, note: 'En ligne : https://' + e.hote + '/b/' + b.slug + '/' }); patch.chaine = ch; }
      if (!b.en_ligne_le) patch.en_ligne_le = t;
      await db.update('hq_boutiques', patch, { eq: { id } });
    }
    for (const x of e.rates || []) await echecMiseEnLigne(db, x.id, 'La boutique ne se rend pas : ' + (x.erreur || 'erreur inconnue'));
    await ecrireEtat(db, { en_cours: null, erreur: null, fichiers: e.en_cours.fichiers || e.fichiers || {}, derniere: { id: e.en_cours.id, le: t, boutiques: (e.en_cours.boutiques || []).length }, signature: e.en_cours.signature || e.signature || null, decor: e.en_cours.decor || e.decor || null });
    if (e.a_publier) return publier(db, { raison: 'modifications en attente' });
    return { pret: true };
  }
  if (d.etat === 'ERROR' || d.etat === 'CANCELED') {
    await ecrireEtat(db, { en_cours: null, erreur: { le: iso(), message: court(d.erreur || d.etat, 300) } });
    for (const id of e.en_cours.boutiques || []) await echecMiseEnLigne(db, id, 'Vercel : ' + court(d.erreur || d.etat, 200));
    return { erreur: d.erreur || d.etat };
  }
  return { en_cours: true };
}
// Une modification sur une boutique en ligne : on republie (tout de suite si rien ne tourne, sinon juste après)
async function demander(db, raison) {
  const e = await lireEtat(db);
  if (e.en_cours) { await ecrireEtat(db, { a_publier: true }); return { publie: false, resume: 'Mise à jour programmée juste après le déploiement en cours.' }; }
  return publier(db, { raison });
}
function url(e, b) { return e && e.hote ? 'https://' + e.hote + '/b/' + b.slug + '/' : null; }

module.exports = { contexteMaison, MV, publier, suivre, demander, lireEtat, ecrireEtat, vendeurDe, vendeurPropre, enregistrerVendeur, contexteLive, tourApi, url, vercelJson, nomProjet, CLE, SIGNATURE, PAGES_FERMEE };
