// Le Comptoir sans réseau : les prix et les lots, les dates de livraison, les palettes lisibles, la vitrine (pages,
// données, échappement), puis une boutique entière : Louis colle un lien, l'équipe (Claude simulé) lit le produit, fixe
// l'offre, trouve la marque, écrit, relit ; Théo publie (Vercel simulé) ; Louis retouche, ouvre les ventes ; un client
// commande (Stripe simulé), revient sur la page merci, suit sa commande, écrit au service client. Et les portes : une
// autre origine, un autre compte, le passage régulier, les essais en rafale.
// Lance : node test/comptoir.js
'use strict';
process.env.HQ_LOCAL = '1';
process.env.CRON_SECRET = 'cron-secret-de-test-assez-long-pour-servir-de-cle-0123456789';
process.env.HQ_VERCEL_TOKEN = 'vercel-test';
process.env.HQ_MAIL_USER = 'boutiques@novalem.test';
process.env.HQ_MAIL_PASS = 'x';
process.env.VERCEL_PROJECT_PRODUCTION_URL = 'tour.test';
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_STUDIO_CLE; delete process.env.HQ_STRIPE_KEY; delete process.env.HQ_COMPTOIR_DOMAINE;

const assert = require('assert');
const crypto = require('crypto');
const DB = require('../lib/db');
const db = DB.memory();
DB.forcer(db);
const A = require('../lib/acces');
A.rythme(0);
const SEC = require('../lib/createurs/secret');
const CL = require('../lib/createurs/claude');
const K = require('../lib/comptoir');
const DA = require('../lib/comptoir/directions');
const VT = require('../lib/comptoir/vitrine');
const L = require('../lib/comptoir/vitrine/legal');
const IM = require('../lib/comptoir/images');
const P = require('../lib/comptoir/paiement');
const PUB = require('../lib/comptoir/publication');
const CH = require('../lib/comptoir/chaine');
const AG = require('../lib/comptoir/agents');
const V = require('../lib/sites/vercel');
const M = require('../lib/mail');
const W = require('../lib/web');
const comptoir = require('../api/comptoir');

let OK = 0;
function vrai(c, m) { assert.ok(c, m); OK++; }
function egal(a, b, m) { assert.deepStrictEqual(a, b, m); OK++; }

/* ── les services simulés ── */
// le stockage des photos
const STOCK = new Map();
IM.forcer({ deposer: async (c, buf) => { STOCK.set(c, buf); }, lire: async (c) => { if (!STOCK.has(c)) throw new Error('stockage : lecture 404'); return STOCK.get(c); }, supprimer: async (x) => x.forEach((c) => STOCK.delete(c)) });
// une fausse image PNG de la taille voulue (l'en-tête suffit : rien ne la décode)
function png(w, h, graine) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); ihdr[16] = 8; ihdr[17] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, crypto.createHash('sha256').update(String(graine)).digest()]);
}
// la page du produit et ses photos
const PAGE = '<!doctype html><html><head><title>Clip reading lamp rechargeable</title><meta property="og:image" content="https://ae01.alicdn.com/kf/S1.jpg_640x640.jpg">' +
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Clip-on Reading Lamp, 3 colors","description":"Rechargeable LED book light with clip, 40h battery, USB-C.","image":["https://ae01.alicdn.com/kf/S2.jpg","https://ae01.alicdn.com/kf/S3.png"],"offers":{"@type":"Offer","price":"6.40","priceCurrency":"EUR"}}</script></head>' +
  '<body><h1>Clip reading lamp</h1>' + '<p>Battery 40h, 3 color temperatures, 4cm clip opening, weight 86 g.</p>'.repeat(12) + '<img src="https://ae01.alicdn.com/kf/S4.jpg" alt=""><img src="/logo.gif"></body></html>';
const IMAGES = { 'https://ae01.alicdn.com/kf/S1.jpg': png(1000, 1000, 1), 'https://ae01.alicdn.com/kf/S2.jpg': png(1200, 1200, 2), 'https://ae01.alicdn.com/kf/S3.png': png(1600, 1200, 3), 'https://ae01.alicdn.com/kf/S4.jpg': png(200, 200, 4) };
W.telecharger = async (url) => (/aliexpress/.test(url) ? { html: PAGE, statut: 200, url } : { erreur: 'injoignable' });
W.telechargerImage = async (url) => { const k = url.replace(/_\d+x\d+\.jpg$/, ''); return IMAGES[k] ? { data: IMAGES[k], url } : { erreur: 'HTTP 404' }; };

// Claude : chaque agent rend son outil (en flux, comme la vraie API)
const CLAUDE = { appels: [], bloque: false, panne: 0 };
function enFlux(d) {
  const ev = [{ type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: d.model, content: [], stop_reason: null, usage: { input_tokens: 1200, output_tokens: 1 } } }];
  d.content.forEach((b, i) => {
    ev.push({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 'tu_' + i, name: b.name, input: {} } });
    const j = JSON.stringify(b.input);
    for (let k = 0; k < j.length; k += 41) ev.push({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: j.slice(k, k + 41) } });
    ev.push({ type: 'content_block_stop', index: i });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 900 } });
  ev.push({ type: 'message_stop' });
  const octets = new TextEncoder().encode(ev.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''));
  let pos = 0;
  return { ok: true, status: 200, body: new ReadableStream({ pull(c) { if (pos >= octets.length) { c.close(); return; } c.enqueue(octets.slice(pos, pos + 97)); pos += 97; } }) };
}
const repJson = (code, d) => ({ ok: code < 300, status: code, json: async () => d, text: async () => JSON.stringify(d) });
const TEXTES = {
  titre_produit: 'Lumo, la lampe de lecture à pince', nom_court: 'lampe', surtitre: 'Lampe de lecture', accroche: 'Une lumière chaude posée sur votre page. Votre voisin dort, vous lisez.',
  puces: ['40 heures de lecture par charge', 'Lumière chaude, sans éblouir', 'Se pince partout'], description: 'Lumo se pince en deux secondes sur une tête de lit ou un livre.\n\nTrois teintes, une batterie qui tient des semaines.',
  hero: { surtitre: 'Lampe de lecture', titre: 'Lisez tard sans réveiller personne', texte: 'Une lumière qui reste sur la page.' },
  benefices: { etiquette: 'Pourquoi Lumo', titre: 'Pensée pour la lecture du soir', texte: 'Tout ce qui compte quand on lit dans le noir.', items: [{ icone: 'lune', titre: 'Une lumière sur la page', texte: 'La chambre reste dans le noir.' }, { icone: 'batterie', titre: '40 heures d\'autonomie', texte: 'Une charge de deux heures en USB-C.' }, { icone: 'main', titre: 'Une pince qui tient partout', texte: '4 cm d\'ouverture, des patins qui ne marquent pas.' }] },
  details: [{ titre: 'Une lumière qui ne fatigue pas', texte: 'Des LED diffusées, sans scintillement. De la veilleuse au plein éclairage.' }, { titre: 'Pincée en deux secondes', texte: 'Le col flexible s\'oriente et reste en place.' }],
  comparaison: { etiquette: 'Avant, après', titre: 'Lire le soir, avant et après', titre_sans: 'Sans Lumo', titre_avec: 'Avec Lumo', sans: ['Le plafonnier réveille la chambre', 'Le téléphone à bout de bras'], avec: ['Une lumière posée sur la page', 'Les mains libres'] },
  etapes: { etiquette: 'Mode d\'emploi', titre: 'Prête en trente secondes', items: [{ titre: 'Pincez', texte: 'Sur la tête de lit ou le livre.' }, { titre: 'Orientez', texte: 'Le col garde la position.' }, { titre: 'Lisez', texte: 'Un appui pour allumer.' }] },
  manifeste: 'Le soir, la lumière devrait éclairer votre livre. Pas toute la pièce.',
  faq: [{ q: 'Est-ce qu\'elle tient sur un livre de poche ?', r: 'Oui, la pince s\'ouvre jusqu\'à 4 cm.' }, { q: 'Quand vais-je recevoir ma commande ?', r: 'Sous dix jours.' }, { q: 'Est-ce qu\'elle chauffe ?', r: 'Non, ses LED restent tièdes.' }],
  garantie: { titre: 'Pour changer d\'avis', texte: 'Renvoyez-la, nous vous remboursons.' }, cta_final: { titre: 'Votre prochaine nuit de lecture', texte: 'Lumo arrive chez vous chargée.' },
  seo: { titre: 'Lumo, lampe de lecture à pince rechargeable', description: 'Lampe de lecture à pince : lumière chaude, 40 h d\'autonomie.' }
};
function sortieDe(outil, prompt) {
  if (outil === 'fiche_produit') return { nom_generique: 'Lampe de lecture à pince rechargeable', nom_court: 'lampe', categorie: 'maison', resume: 'Une lampe LED à pince, rechargeable en USB-C.', caracteristiques: [{ nom: 'Autonomie', valeur: '40 h' }, { nom: 'Poids', valeur: '86 g' }], usages: ['Lire au lit'], problemes: ['Le plafonnier réveille'], public: 'Les lecteurs du soir.', variantes: [{ option: 'Couleur', valeurs: [{ nom: 'Noir', couleur: '#1c1c1e', image: 0 }, { nom: 'Crème', couleur: '#e8e4dc', image: 1 }] }], prix_source: { montant: 6.4, devise: 'EUR' }, cout_estime_eur: 6.4, livraison: { depuis: 'chine', delai_min: 8, delai_max: 15 }, images: [{ index: 0, garder: true, role: 'produit', fond_blanc: true, texte_incruste: false, qualite: 4, alt: 'La lampe noire' }, { index: 1, garder: true, role: 'produit', fond_blanc: true, texte_incruste: false, qualite: 5, alt: 'La lampe crème' }, { index: 2, garder: false, role: 'ecarte', texte_incruste: true, qualite: 2 }], points_vigilance: ['Batterie lithium : marquage CE à vérifier'], manques: ['Une photo d\'ambiance'], verdict: { vendable: !CLAUDE.contrefacon, raison: CLAUDE.contrefacon ? 'réplique d\'une marque' : 'produit générique' } };
  if (outil === 'offre') return { public_cible: 'Les lecteurs du soir', angle: 'Lire sans réveiller', promesse: 'Une lumière sur la page, pas dans la chambre.', objections: [{ objection: 'Ça tient ?', reponse: 'Pince de 4 cm.' }], prix: 29.43, justification_prix: '4,6 fois le coût.', lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }], livraison: { gratuite: true, delai_min: 8, delai_max: 15 }, retours_jours: 30, idees_contenu: ['Le geste de la pince', 'Le voisin qui dort', 'La batterie en accéléré'] };
  if (outil === 'marque_da') return { noms: [{ nom: 'Lumo', raison: 'lumière' }, { nom: 'Liseo', raison: 'lire' }, { nom: 'Nuitée', raison: 'la nuit' }], nom: 'Lumo', slogan: 'La lumière qui lit avec vous', ton: 'Calme et précis.', direction: 'atelier', accent: '#C2410C', hero: 'galerie', raison: 'Un objet de chevet chaleureux.' };
  if (outil === 'textes') return JSON.parse(JSON.stringify(TEXTES));
  if (outil === 'relecture') return { note: 8.5, corrections: [{ champ: 'accroche', avant: 'Votre voisin dort, vous lisez.', apres: 'Votre voisin dort. Vous lisez.', raison: 'rythme' }, { champ: 'puces.2', avant: 'Se pince partout', apres: 'Se pince sur le lit, le bureau, le livre', raison: 'concret' }, { champ: 'details.0.texte', avant: 'texte qui n\'existe pas', apres: 'x', raison: 'test' }], alertes: ['Vérifie le marquage CE de la batterie avant de vendre.'], bloquant: !!CLAUDE.bloque, raison_blocage: CLAUDE.bloque ? 'promesse de santé' : '' };
  throw new Error('outil inconnu ' + outil + ' ' + prompt.slice(0, 40));
}
CL.forcer(async (url, o) => {
  if (/\/models/.test(url)) return repJson(200, { data: [] });
  const body = JSON.parse(o.body);
  if (CLAUDE.panne > 0) { CLAUDE.panne--; return repJson(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }); }
  const outil = body.tools[0].name;
  const prompt = (body.messages[0].content || []).map ? [].concat(body.messages[0].content).map((b) => (typeof b === 'string' ? b : b.text || (b.type === 'image' ? '[image ' + b.source.url + ']' : ''))).join('\n') : String(body.messages[0].content);
  CLAUDE.appels.push({ outil, prompt, model: body.model });
  return enFlux({ model: body.model, content: [{ name: outil, input: sortieDe(outil, prompt) }] });
});

// Vercel : le projet public des boutiques, les fichiers par empreinte, les déploiements
const VC = { projet: null, fichiers: new Map(), deploiements: [], etat: 'READY' };
const vrep = (code, d) => ({ ok: code < 300, status: code, text: async () => JSON.stringify(d) });
V.forcer(async (url, o) => {
  const u = new URL(url), p = u.pathname, m = o.method;
  if (p === '/v2/teams') return vrep(200, { teams: [{ id: 'team_test' }] });
  if (m === 'GET' && p === '/v9/projects/comptoir-boutiques') return VC.projet ? vrep(200, VC.projet) : vrep(404, { error: { code: 'not_found', message: 'Project not found' } });
  if (m === 'POST' && p === '/v11/projects') { const b = JSON.parse(o.body); VC.projet = { id: 'prj_boutiques', name: b.name, ssoProtection: { deploymentType: 'all' } }; return vrep(200, VC.projet); }
  if (m === 'PATCH' && p === '/v9/projects/prj_boutiques') { VC.projet = Object.assign({}, VC.projet, { ssoProtection: null }); VC.public = true; return vrep(200, VC.projet); }
  if (m === 'GET' && p === '/v9/projects/prj_boutiques/domains') return vrep(200, { domains: [{ name: 'comptoir-boutiques.vercel.app' }] });
  if (m === 'POST' && p === '/v2/files') { const sha = o.headers['x-vercel-digest']; assert.strictEqual(crypto.createHash('sha1').update(o.body).digest('hex'), sha, 'fichier envoyé = son empreinte'); VC.fichiers.set(sha, o.body); return vrep(200, {}); }
  if (m === 'POST' && p === '/v13/deployments') {
    const b = JSON.parse(o.body);
    const manquants = b.files.map((f) => f.sha).filter((s) => !VC.fichiers.has(s));
    if (manquants.length) return vrep(400, { error: { code: 'missing_files', message: 'Missing files', missing: manquants } });
    const id = 'dpl_' + (VC.deploiements.length + 1);
    VC.deploiements.push({ id, files: b.files, meta: b.meta });
    return vrep(200, { id, url: 'comptoir-boutiques-' + id + '.vercel.app' });
  }
  if (m === 'GET' && /^\/v13\/deployments\//.test(p)) return vrep(200, { id: p.split('/').pop(), readyState: VC.etat, errorMessage: VC.etat === 'ERROR' ? 'Build failed' : null });
  return vrep(404, { error: { message: 'non simulé ' + m + ' ' + p } });
});
function fichierDeploye(chemin, n) {
  const d = VC.deploiements[n == null ? VC.deploiements.length - 1 : n];
  const f = d.files.find((x) => x.file === chemin);
  return f ? VC.fichiers.get(f.sha).toString('utf8') : null;
}

// Stripe : les sessions de paiement
const ST = { sessions: new Map(), params: [], refusBranding: false };
function deform(corps) {
  const out = {};
  String(corps || '').split('&').filter(Boolean).forEach((kv) => { const [k, v] = kv.split('=').map(decodeURIComponent); out[k] = v; });
  return out;
}
P.forcer(async (url, o) => {
  const u = new URL(url), p = u.pathname, m = o.method;
  if (!/^Bearer sk_(test|live)_/.test(o.headers.Authorization)) return repJson(401, { error: { message: 'Invalid API Key provided', type: 'invalid_request_error' } });
  if (/sk_test_refusee/.test(o.headers.Authorization)) return repJson(401, { error: { message: 'Invalid API Key provided', type: 'invalid_request_error' } });
  if (m === 'GET' && p === '/v1/checkout/sessions' && u.searchParams.get('status') === 'complete') return repJson(200, { data: Array.from(ST.sessions.values()).filter((s) => s.payment_status === 'paid'), has_more: false });
  if (m === 'GET' && p === '/v1/checkout/sessions') return repJson(200, { data: [], has_more: false });
  if (m === 'POST' && p === '/v1/checkout/sessions') {
    const f = deform(o.body);
    if (ST.refusBranding && f['branding_settings[button_color]']) return repJson(400, { error: { message: 'Received unknown parameter: branding_settings', param: 'branding_settings', type: 'invalid_request_error' } });
    ST.params.push(f);
    const id = 'cs_test_' + crypto.randomBytes(12).toString('hex');
    const total = Object.keys(f).filter((k) => /^line_items\[\d+\]\[price_data\]\[unit_amount\]$/.test(k)).reduce((s, k) => s + Number(f[k]) * Number(f[k.replace('[price_data][unit_amount]', '[quantity]')]), 0);
    const meta = {}; Object.keys(f).forEach((k) => { const x = /^metadata\[(.+)\]$/.exec(k); if (x) meta[x[1]] = f[k]; });
    const port = Number(f['shipping_options[0][shipping_rate_data][fixed_amount][amount]'] || 0);
    ST.sessions.set(id, { id, object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/' + id, payment_status: 'unpaid', status: 'open', livemode: false, amount_total: total + port, currency: 'eur', metadata: meta, created: Math.floor(Date.now() / 1000), total_details: { amount_shipping: port } });
    return repJson(200, ST.sessions.get(id));
  }
  if (m === 'GET' && /^\/v1\/checkout\/sessions\//.test(p)) { const s = ST.sessions.get(decodeURIComponent(p.split('/').pop())); return s ? repJson(200, s) : repJson(404, { error: { message: 'No such checkout.session', type: 'invalid_request_error' } }); }
  return repJson(404, { error: { message: 'non simulé ' + m + ' ' + p } });
});
function payer(id, client) {
  const s = ST.sessions.get(id);
  Object.assign(s, { payment_status: 'paid', status: 'complete', customer_details: { email: client.email, name: client.nom, phone: '+33600000000', address: { line1: '3 rue des Lilas', city: 'Lyon', postal_code: '69003', country: 'FR' } }, collected_information: { shipping_details: { name: client.nom, address: { line1: '3 rue des Lilas', city: 'Lyon', postal_code: '69003', country: 'FR' } } } });
}
// la boîte mail de la tour
const MAILS = [];
M.forcer({ envoyer: async (raw, o) => { MAILS.push({ raw: raw.toString('utf8'), o }); } });

/* ── de fausses requêtes HTTP ── */
let COOKIE = null;
async function api(methode, corps, opts) {
  opts = opts || {};
  const headers = { host: 'tour.test', 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605.1', 'x-real-ip': opts.ip || '81.1.2.3' };
  if (methode === 'POST') { headers.origin = opts.origine || 'https://tour.test'; headers['content-type'] = opts.type || 'application/json'; }
  const ck = opts.cookie !== undefined ? opts.cookie : COOKIE;
  if (ck) headers.cookie = '__Host-studio=' + ck;
  if (opts.auth) headers.authorization = opts.auth;
  const req = { method: methode, headers, query: methode === 'GET' ? corps : undefined, body: methode === 'POST' ? (opts.brut ? JSON.stringify(corps) : corps) : undefined, url: '/api/comptoir' };
  let code = 0, txt = '', cookies = [];
  const entetes = {};
  const res = { setHeader(k, v) { entetes[k.toLowerCase()] = v; if (k === 'Set-Cookie') cookies = [].concat(v); }, getHeader(k) { return k === 'Set-Cookie' ? cookies : entetes[k.toLowerCase()]; }, end(t) { txt = t; }, set statusCode(c) { code = c; }, get statusCode() { return code; } };
  await comptoir(req, res);
  const c = cookies.map((x) => /^__Host-studio=([^;]*)/.exec(x)).filter(Boolean).pop();
  if (c && opts.garder !== false) COOKIE = c[1] || null;
  let d = {};
  if (/json/.test(entetes['content-type'] || '')) d = JSON.parse(txt || '{}');
  return { code, d, entetes, txt };
}
// la boutique en ligne parle à la tour : sans cookie, en texte brut, depuis son domaine
const client = (corps, ip) => api('POST', corps, { origine: 'https://comptoir-boutiques.vercel.app', type: 'text/plain;charset=UTF-8', brut: true, cookie: null, ip: ip || '90.1.1.1' });

async function compte(identifiant, prenom, mdp, avecCle) {
  const c = (await db.insert('hq_createurs', { identifiant, prenom, statut: 'active', mdp: await A.hacher(mdp), gen: 0, reglages: { budget_jour: 5, qualite: 'standard' }, secrets: {}, couts: {}, journal: [] }))[0];
  if (avecCle) await db.update('hq_createurs', { secrets: { claude: Object.assign(SEC.chiffrer('sk-ant-api03-' + identifiant + '-cle-de-test-0123456789', 'claude:' + c.id), { etat: 'ok' }) } }, { eq: { id: c.id } });
  return db.one('hq_createurs', { eq: { id: c.id } });
}

(async function () {
  /* 1. les calculs : prix, lots, livraison, palettes, noms */
  const lots = K.lots({ prix: 29.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }, { quantite: 3, remise_pct: 25 }] });
  egal(lots.map((l) => l.total), [29.9, 49.9, 66.9], 'les lots finissent à ,90 sous le prix remisé');
  egal(lots.map((l) => l.remise), [0, 17, 25], 'la remise affichée est celle qui sort vraiment du prix');
  egal(lots.filter((l) => l.etiquette).map((l) => l.quantite), [3], 'une seule étiquette factuelle, sur le meilleur prix à l\'unité');
  egal(K.lots({ prix: 19.9, lots: [{ quantite: 2, remise_pct: 10 }] }).map((l) => l.quantite), [1, 2], 'l\'unité est toujours proposée');
  egal(K.arrondiPsy(50.83), 49.9, 'arrondi psychologique sous le montant');
  const d0 = new Date('2026-12-18T10:00:00Z');           // un vendredi
  const liv = K.datesLivraison({ livraison: { delai_min: 3, delai_max: 6 } }, { preparation_jours: 1 }, d0);
  egal([liv.jours_min, liv.jours_max, liv.min.toISOString().slice(0, 10), liv.max.toISOString().slice(0, 10)], [4, 7, '2026-12-24', '2026-12-29'], 'jours ouvrés : ni samedi ni dimanche');
  egal(K.fraisLivraison({ livraison: { gratuite: false, prix: 4.9, seuil_gratuite: 50 } }, 49), 4.9, 'frais sous le seuil');
  egal(K.fraisLivraison({ livraison: { gratuite: false, prix: 4.9, seuil_gratuite: 50 } }, 50.9), 0, 'offerte au-delà du seuil');
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  DA.IDS.forEach((id) => ['#FFFF00', '#0B0B0B', '#7FD1AE', null].forEach((accent) => {
    const p = DA.composer({ direction: id, accent }).palette;
    vrai(contraste(p.encre, p.fond) >= 7, id + ' : texte lisible');
    vrai(contraste(p.sur_btn, p.btn) >= 4.5, id + ' ' + accent + ' : bouton lisible (' + contraste(p.sur_btn, p.btn).toFixed(2) + ')');
    vrai(contraste(p.accent_texte, p.fond) >= 4.5, id + ' ' + accent + ' : accent en texte lisible');
  }));
  egal([K.slugDe('Élan & Cie'), K.prefixeCommande('Lumo'), K.prefixeCommande('Ô'), P.suffixeReleve('Maison Lumière Paris')], ['elan-cie', 'LUM', 'OBT', 'MAISON'], 'adresse, préfixe de commande, nom sur le relevé');

  /* 2. la vitrine : toutes les pages, sans tiret long, sans trou, et rien ne passe sans être échappé */
  const fixe = {
    id: 9, slug: 'lumo', nom: 'Lumo', statut: 'en_ligne', produit: { nom_generique: 'Lampe', variantes: [{ option: 'Couleur', valeurs: [{ nom: 'Noir', couleur: '#111111', image: 'a' }, { nom: 'Crème', couleur: '#eeeeee', image: 'b' }] }] },
    offre: { prix: 29.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }], livraison: { gratuite: true, delai_min: 4, delai_max: 8 } },
    marque: { nom: 'Lumo', slogan: 'La lumière qui lit avec vous' }, da: DA.composer({ direction: 'atelier' }),
    contenu: AG.nettoyerContenu(Object.assign({}, TEXTES, { titre_produit: 'Lumo <script>alert(1)</script>', accroche: 'Une "accroche" & <b>gras</b>' })),
    images: [{ sha: 'a', chemin: 'b/9/a.png', largeur: 1600, hauteur: 1600, garde: true, role: 'produit', ordre: 0 }, { sha: 'b', chemin: 'b/9/b.png', largeur: 1200, hauteur: 1200, garde: true, role: 'produit', ordre: 1 }],
    reglages: { pays: ['FR', 'BE'], ventes: true, retours_jours: 30, preparation_jours: 1, email: 'bonjour@lumo.test', mediateur: { nom: 'CM2C', url: 'https://www.cm2c.net' } }
  };
  const vendeurTest = { prenom: 'Louis', nom: 'Renault', entreprise: 'NOVALEM', forme: 'Entreprise individuelle (micro-entreprise)', adresse: '1 rue du Test', cp: '97170', ville: 'Petit-Bourg', siret: '12345678900011', email: 'contact@novalem.test' };
  const ctx = PUB.contexteLive(fixe, 'comptoir-boutiques.vercel.app', vendeurTest, { cle: 'sk_test_x', mode: 'test' });
  const pages = VT.rendre(fixe, ctx);
  egal(pages.map((f) => f.chemin), ['index.html', 'merci/index.html', 'suivi/index.html', 'contact/index.html', 'livraison-retours/index.html', 'cgv/index.html', 'mentions-legales/index.html', 'confidentialite/index.html', 'sitemap.xml', 'llms.txt'], 'toutes les pages de la boutique');
  const tout = pages.map((f) => f.contenu).join('\n');
  vrai(!/[—–]/.test(tout), 'aucun tiret long dans la boutique');
  vrai(!/undefined|NaN|\[object Object\]/.test(tout), 'aucun trou dans la boutique');
  vrai(!/<script>alert|<b>gras/.test(tout) && /Lumo alert\(1\)/.test(tout) && /Une &quot;accroche&quot; &amp; gras/.test(tout), 'un texte de l\'équipe ne devient jamais du code (balises retirées, le reste échappé)');
  const brut = VT.rendre(Object.assign({}, fixe, { contenu: Object.assign({}, fixe.contenu, { titre_produit: 'Lumo <img src=x onerror=alert(1)>' }) }), ctx).filter((x) => /\.html$/.test(x.chemin)).map((x) => x.contenu).join('');
  vrai(!/<img src=x/.test(brut) && /Lumo &lt;img src=x/.test(brut), 'même un texte non nettoyé reste échappé dans les pages');
  const accueil = pages[0].contenu;
  vrai(/Boutique en test/.test(accueil), 'une clé de test se voit sur la boutique');
  vrai(/\/_vercel\/image\?url=%2Fb%2Flumo%2Fimg%2Fa\.png&amp;w=1080/.test(accueil), 'les photos passent par l\'optimisation de Vercel');
  vrai(!/Sous dix jours/.test(accueil) && /Comptez \d+ à \d+ jours ouvrés/.test(accueil) && /livre de poche/.test(accueil), 'la livraison de la FAQ vient du code (vrais délais), pas de l\'équipe ; « livre » n\'est pas « livré »');
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(accueil)[1]);
  vrai(JSON.stringify(ld).includes('"price":"29.90"') && JSON.stringify(ld).includes('MerchantReturnPolicy'), 'données produit pour Google : prix, retours');
  const cgv = pages.find((f) => f.chemin === 'cgv/index.html').contenu;
  vrai(/L\. ?217-3|garantie légale de conformité/i.test(cgv) && /CM2C/.test(cgv) && /14 jours/.test(cgv), 'CGV : garanties légales, médiateur, rétractation');
  vrai(/Louis Renault, entrepreneur individuel \(EI\)/.test(pages.find((f) => f.chemin === 'mentions-legales/index.html').contenu), 'mentions légales : l\'entrepreneur individuel est nommé comme tel');
  egal(L.manques({ prenom: 'Louis', nom: 'Renault' }).length, 3, 'mentions incomplètes repérées (adresse, SIRET, email)');

  /* 3. le compte de Louis entre dans le Comptoir */
  const louis = await compte('louis', 'Louis', 'une phrase de passe assez longue', true);
  let r = await api('GET', { op: 'etat' }, { cookie: null });
  egal([r.code, r.d.connecte], [200, false], 'sans session : pas connecté');
  r = await api('GET', { op: 'accueil' }, { cookie: null });
  egal(r.code, 401, 'le Comptoir est fermé sans session');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'pas le bon' }, { cookie: null });
  egal(r.code, 401, 'mauvais mot de passe');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'une phrase de passe assez longue' }, { cookie: null });
  egal(r.code, 200, 'connexion avec le compte du studio');
  r = await api('GET', { op: 'etat' });
  egal([r.d.connecte, r.d.ouvert, r.d.moi.louis], [true, true, true], 'Louis est chez lui');
  r = await api('GET', { op: 'accueil' });
  egal([r.code, r.d.boutiques.length, r.d.stripe.branche, r.d.directions.length], [200, 0, false, 10], 'accueil vide, Stripe pas branché, dix directions');
  vrai(r.d.directions.every((x) => x.palette && x.palette.accent && x.polices.length >= 1), 'chaque direction se montre (palette, polices)');
  r = await api('GET', { op: 'police', f: 'bodoni.woff2' }, { cookie: null });
  egal([r.code, r.entetes['content-type']], [200, 'font/woff2'], 'les polices de l\'aperçu');
  r = await api('GET', { op: 'police', f: '../../vercel.json' }, { cookie: null });
  egal(r.code, 404, 'pas de fichier hors des polices');
  r = await api('GET', { op: 'vitrine_js', v: require('../lib/comptoir/vitrine/client').VERSION }, { cookie: null });
  vrai(r.code === 200 && /immutable/.test(r.entetes['cache-control']), 'le programme de la vitrine, en cache long');

  /* 4. une boutique, de la page du produit à la mise en ligne */
  r = await api('POST', { op: 'creer', lien: 'pas un lien' });
  egal(r.code, 400, 'un lien invalide est refusé');
  r = await api('POST', { op: 'creer', lien: 'https://fr.aliexpress.com/item/1005001.html', notes: 'Vise les lecteurs du soir, prix autour de 30 €.' });
  egal(r.code, 200, 'boutique créée');
  const id = r.d.boutique.id;
  egal([r.d.boutique.statut, r.d.boutique.etape], ['fabrication', 'produit'], 'la chaîne commence par Nils');
  // Nils : la page, les photos, la fiche
  r = await api('POST', { op: 'avancer', id });
  egal([r.code, r.d.avance, r.d.boutique.etape], [200, true, 'offre'], 'Nils a lu le produit');
  let b = await db.one('hq_boutiques', { eq: { id } });
  egal(b.images.length, 3, 'trois photos gardées sur quatre (la trop petite est écartée)');
  egal(b.images.filter((i) => i.garde !== false).length, 2, 'Nils écarte la photo couverte de texte');
  vrai(b.images[0].role === 'produit' && b.images[0].alt, 'la meilleure photo ouvre la galerie, avec son texte alternatif');
  egal(b.produit.variantes[0].valeurs.map((x) => x.image ? 'ok' : 'non'), ['ok', 'ok'], 'chaque couleur pointe sa photo');
  vrai(/\[image https:\/\/stockage\.test\//.test(CLAUDE.appels[0].prompt), 'Nils voit les photos');
  vrai(/Rechargeable LED book light/.test(CLAUDE.appels[0].prompt) && /Vise les lecteurs du soir/.test(CLAUDE.appels[0].prompt), 'Nils lit la page et les consignes de Louis');
  // Ava : un passage de Claude surchargé, puis l'offre
  CLAUDE.panne = 2;
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.avance, r.d.boutique.chaine.find((x) => x.id === 'offre').etat], [false, 'attente'], 'Claude surchargé : l\'étape attend, sans erreur');
  b = await db.one('hq_boutiques', { eq: { id } });
  b.chaine.offre.attente_jusqu = null; await db.update('hq_boutiques', { chaine: b.chaine }, { eq: { id } });
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.avance, r.d.boutique.offre.prix, r.d.boutique.etape], [true, 29.9, 'marque'], 'Ava fixe 29,90 € (prix ramené à ,90)');
  // Léna, Basile, Rose
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.boutique.nom, r.d.boutique.slug, r.d.boutique.da.direction], ['Lumo', 'lumo', 'atelier'], 'Léna : la marque et sa direction');
  r = await api('POST', { op: 'avancer', id });
  egal(r.d.boutique.contenu.titre_produit, 'Lumo, la lampe de lecture à pince', 'Basile écrit');
  // l'aperçu existe dès que les textes sont là
  r = await api('GET', { op: 'apercu', id });
  vrai(r.code === 200 && /data-page="cgv"/.test(r.d.html) && /\/api\/comptoir\?op=police&amp;f=/.test(r.d.html) && /noindex/.test(r.d.html), 'l\'aperçu : liens internes, polices de la tour, jamais indexé');
  // Rose : corrections appliquées, celles qui ne collent pas sont laissées, la mise en ligne attend l'identité du vendeur
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.contenu.accroche, b.contenu.puces[2], b.controle.non_appliquees], ['Une lumière chaude posée sur votre page. Votre voisin dort. Vous lisez.', 'Se pince sur le lit, le bureau, le livre', 1], 'Rose corrige ce qui existe, ignore le reste');
  egal(b.etape, 'mise_en_ligne', 'il reste la mise en ligne');
  r = await api('POST', { op: 'avancer', id });
  egal(r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat, 'bloque', 'pas de mise en ligne sans mentions légales complètes');
  vrai(/SIRET|adresse/.test(r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').erreur), 'Théo dit ce qui manque');
  // Louis complète le vendeur, relance : Théo publie
  r = await api('POST', { op: 'vendeur', vendeur: Object.assign({}, vendeurTest, { siret: '123 456' }) });
  egal(r.code, 400, 'un SIRET incomplet est refusé');
  r = await api('POST', { op: 'vendeur', vendeur: vendeurTest });
  egal([r.code, r.d.vendeur_manque.length], [200, 0], 'vendeur enregistré');
  r = await api('POST', { op: 'relancer', id });
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.boutique.statut, r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat], ['en_ligne', 'en_cours'], 'Théo lance le déploiement');
  egal([VC.public, VC.deploiements.length], [true, 1], 'projet public créé, un déploiement');
  const index = fichierDeploye('b/lumo/index.html');
  vrai(/Bientôt disponible/.test(index) && /<meta name="robots" content="noindex">/.test(index), 'ventes fermées : la boutique se visite, le bouton dit « bientôt », Google n\'indexe pas encore');
  vrai(fichierDeploye('b/lumo/img/' + b.images[0].sha + '.png') !== null || VC.deploiements[0].files.some((f) => f.file === 'b/lumo/img/' + b.images[0].sha + '.png'), 'les photos sont du déploiement');
  vrai(fichierDeploye('_c/f/fraunces.woff2') !== null || VC.deploiements[0].files.some((f) => /^_c\/f\//.test(f.file)), 'les polices de la direction sont servies par la boutique');
  const vj = JSON.parse(fichierDeploye('vercel.json'));
  vrai(/connect-src 'self' https:\/\/tour\.test/.test(JSON.stringify(vj)) && vj.images.sizes.length > 3, 'la boutique ne parle qu\'à la tour, les images sont optimisées');
  // le suivi voit le déploiement prêt
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat, !!r.d.boutique.en_ligne, r.d.boutique.url], ['fait', true, 'https://comptoir-boutiques.vercel.app/b/lumo/'], 'la boutique est en ligne');
  egal(CLAUDE.appels.map((x) => x.outil), ['fiche_produit', 'offre', 'marque_da', 'textes', 'relecture'], 'cinq appels à Claude, un par agent');
  vrai(r.d.boutique.cout_usd > 0 && r.d.boutique.chaine.every((x) => x.bientot || x.id === 'mise_en_ligne' || x.cout > 0), 'le coût de chaque étape est noté');

  /* 5. Louis retouche : un texte, le prix, le design ; la boutique en ligne se republie */
  r = await api('POST', { op: 'modifier', id, contenu: [{ champ: 'hero.titre', valeur: 'Lisez tard — sans réveiller personne' }, { champ: '__proto__.x', valeur: 'non' }, { champ: 'faq.constructor', valeur: 'non' }, { champ: 'faq.length', valeur: 'non' }, { champ: 'champ_invente', valeur: 'non' }, { champ: 'puces', valeur: ['Un', 'Deux'] }] });
  egal([r.code, r.d.boutique.contenu.hero.titre, r.d.boutique.contenu.puces], [200, 'Lisez tard, sans réveiller personne', ['Un', 'Deux']], 'un texte retouché, nettoyé (pas de tiret long), un chemin douteux ignoré');
  vrai(!Object.prototype.x && !('champ_invente' in r.d.boutique.contenu) && r.d.boutique.contenu.faq.length === 3, 'rien ne pollue les objets, aucun champ inventé, les listes gardent leur forme');
  r = await api('POST', { op: 'modifier', id, offre: { prix: 34.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 3, remise_pct: 20 }], livraison: { gratuite: false, prix: 3.9, delai_min: 6, delai_max: 4 } } });
  egal([r.d.boutique.offre.prix, r.d.boutique.lots.map((l) => l.total), r.d.boutique.offre.livraison.delai_max], [34.9, [34.9, 82.9], 8], 'prix et lots recalculés, délais remis dans l\'ordre');
  r = await api('POST', { op: 'modifier', id, da: { direction: 'luxe', accent: '#FFFF00' } });
  egal([r.d.boutique.da.direction, r.d.boutique.da.hero], ['luxe', 'galerie'], 'une autre direction, la même vitrine');
  r = await api('POST', { op: 'modifier', id, da: { direction: 'inconnue' } });
  egal(r.code, 400, 'direction inconnue refusée');
  const avantDeps = VC.deploiements.length;
  await api('POST', { op: 'avancer', id });
  vrai(VC.deploiements.length > avantDeps, 'les retouches d\'une boutique en ligne se republient');

  /* 6. les ventes : Stripe et vendeur d'abord, puis un vrai parcours d'achat */
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 1, variante: { Couleur: 'Noir' } }] });
  egal([r.code, r.entetes['access-control-allow-origin']], [409, '*'], 'ventes fermées : pas de paiement (et la boutique peut lire la réponse)');
  r = await api('POST', { op: 'ventes', id, ouvrir: true });
  egal(r.code, 409, 'pas de ventes sans clé Stripe');
  r = await api('POST', { op: 'cle_stripe', cle: 'pk_test_123' });
  vrai(r.code === 400 && /clé publique/.test(r.d.erreur), 'la clé publique est reconnue et refusée');
  r = await api('POST', { op: 'cle_stripe', cle: ' sk_test_refusee0123456789 ' });
  egal(r.code, 400, 'une clé que Stripe refuse');
  r = await api('POST', { op: 'cle_stripe', cle: ' sk_test_bonne0123456789abcd\n' });
  egal([r.code, r.d.stripe.mode, r.d.stripe.fin], [200, 'test', 'abcd'], 'clé de test branchée');
  const brute = JSON.stringify((await db.one('hq_createurs', { eq: { id: louis.id } })).secrets);
  vrai(!/sk_test_bonne/.test(brute), 'la clé Stripe est chiffrée en base');
  r = await api('POST', { op: 'ventes', id, ouvrir: true });
  egal([r.code, r.d.boutique.ventes], [200, true], 'ventes ouvertes');
  await api('POST', { op: 'avancer', id });
  vrai(/Boutique en test/.test(fichierDeploye('b/lumo/index.html')), 'la boutique publiée dit qu\'elle est en test');
  vrai(!/content="noindex"/.test(fichierDeploye('b/lumo/index.html')) && /rel="canonical" href="https:\/\/comptoir-boutiques\.vercel\.app\/b\/lumo\/"/.test(fichierDeploye('b/lumo/index.html')) && /content="noindex"/.test(fichierDeploye('b/lumo/merci/index.html')), 'ventes ouvertes : la boutique s\'indexe (sauf merci et suivi)');
  // un client remplit son panier et paie
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 2, qte: 1, variante: { Couleur: 'Crème' } }] });
  egal(r.code, 400, 'un lot qui n\'existe plus : le panier est refusé');
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 1, variante: { Couleur: 'Fuchsia' } }] });
  egal(r.code, 400, 'une couleur inventée est refusée');
  ST.refusBranding = true;
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 2, variante: { Couleur: 'Noir' }, prix: 1, total: 0.01 }] });
  egal(r.code, 200, 'la session de paiement s\'ouvre (sans habillage si Stripe le refuse)');
  vrai(/^https:\/\/checkout\.stripe\.com\//.test(r.d.url), 'le client part sur Stripe');
  const f = ST.params[ST.params.length - 1];
  egal([f['line_items[0][price_data][unit_amount]'], f['line_items[0][quantity]'], f['shipping_options[0][shipping_rate_data][fixed_amount][amount]']], ['3490', '2', '390'], 'les prix viennent de la tour, pas du navigateur');
  egal([f['shipping_address_collection[allowed_countries][0]'], f.success_url, f.cancel_url, f.locale], ['FR', 'https://comptoir-boutiques.vercel.app/b/lumo/merci/?s={CHECKOUT_SESSION_ID}', 'https://comptoir-boutiques.vercel.app/b/lumo/?panier=1', 'fr'], 'pays, retour merci, retour panier, en français');
  egal([f['payment_intent_data[statement_descriptor_suffix]'], f['shipping_options[0][shipping_rate_data][delivery_estimate][minimum][unit]']], ['LUMO', 'business_day'], 'le nom de la boutique sur le relevé, délai en jours ouvrés');
  vrai(!f['branding_settings[button_color]'], 'l\'habillage refusé est retiré, le paiement passe');
  const sid = Array.from(ST.sessions.keys()).pop();
  // pas encore payé
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal(r.code, 402, 'la page merci attend la banque');
  payer(sid, { email: 'Camille@Exemple.fr', nom: 'Camille Martin' });
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal([r.code, r.d.commande.numero, r.d.commande.montant, r.d.commande.email], [200, 'LUM-1001', 73.7, 'Ca•••@Exemple.fr'], 'la commande LUM-1001 (email masqué)');
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal([r.code, await db.count('hq_commandes', {})], [200, 1], 'revenir sur la page merci ne double pas la commande');
  egal(MAILS.length, 1, 'un email de confirmation');
  vrai(MAILS[0].o.subject === 'Commande LUM-1001 confirmée' && /^From: "?Lumo"? <boutiques@novalem\.test>/m.test(MAILS[0].raw) && !/List-Unsubscribe/i.test(MAILS[0].raw), 'au nom de la boutique, sans lien de désinscription');
  vrai(/estim=C3=A9e entre le .* et le /s.test(MAILS[0].raw.replace(/=\r?\n/g, '')), 'une vraie fourchette de livraison');
  vrai(/Reply-To: bonjour@lumo\.test|Reply-To: <bonjour@lumo\.test>/i.test(MAILS[0].raw) === false, 'pas de réponse vers une adresse non réglée');
  r = await client({ op: 'confirmer', boutique: 'lumo', session: 'cs_test_inventee0123456789' });
  egal(r.code, 404, 'une session inventée ne crée rien');
  // le passage régulier relève un paiement que la page merci n'a pas vu
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 3, qte: 1, variante: { Couleur: 'Noir' } }] });
  const sid2 = Array.from(ST.sessions.keys()).pop();
  payer(sid2, { email: 'leo@exemple.fr', nom: 'Léo Petit' });
  r = await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  egal([r.code, r.d.commandes], [200, 1], 'le cron relève le paiement oublié');
  r = await api('GET', { tick: '1' }, { auth: 'Bearer faux', cookie: null });
  egal(r.code, 401, 'le cron demande son secret');
  // suivi et service client
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'lum-1001' });
  egal([r.code, r.d.commande.etapes.filter((x) => x.fait).length], [200, 1], 'le client suit sa commande (email sans casse)');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'autre@exemple.fr', numero: 'LUM-1001' });
  egal(r.code, 404, 'un autre email ne voit rien');
  r = await api('POST', { op: 'commande', commande: 1, statut: 'expediee', suivi: { numero: 'LP123FR', transporteur: 'La Poste', url: 'javascript:alert(1)' } });
  egal([r.code, r.d.email, r.d.commande.suivi.url], [200, 'envoyé', ''], 'expédiée : le client est prévenu, un lien douteux est retiré');
  vrai(/LP123FR/.test(MAILS[MAILS.length - 1].raw), 'l\'email d\'expédition porte le suivi');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'LUM-1001' });
  vrai(r.d.commande.etapes[2].fait && /LP123FR/.test(r.d.commande.etapes[2].detail), 'le suivi montre le numéro du colis');
  r = await client({ op: 'contact', boutique: 'lumo', nom: 'Camille', email: 'camille@exemple.fr', sujet: 'Ma commande', message: 'Bonjour, livrable avant Noël ?', commande: 'LUM-1001' });
  egal(r.code, 200, 'message envoyé au service client');
  r = await client({ op: 'contact', boutique: 'lumo', email: 'robot@spam.fr', message: 'achetez', site: 'http://spam' });
  egal([r.code, await db.count('hq_comptoir_messages', {})], [200, 1], 'le robot croit avoir écrit, rien n\'est gardé');
  r = await api('GET', { op: 'messages' });
  egal([r.d.messages.length, r.d.messages[0].boutique], [1, 'Lumo'], 'Louis lit le message');
  // les essais en rafale
  let dernier;
  for (let i = 0; i < 13; i++) dernier = await client({ op: 'suivi', boutique: 'lumo', email: 'x' + i + '@exemple.fr', numero: 'LUM-1001' }, '66.6.6.6');
  egal(dernier.code, 429, 'deviner des commandes en rafale est bloqué');

  /* 7. les portes */
  r = await api('POST', { op: 'modifier', id, offre: { prix: 1 } }, { origine: 'https://ailleurs.test' });
  egal(r.code, 403, 'un autre site ne modifie rien');
  r = await api('POST', { op: 'modifier', id, offre: { prix: 1 } }, { type: 'text/plain' });
  egal(r.code, 403, 'sans JSON, rien ne passe');
  await compte('mila', 'Mila', 'la phrase de passe de mila', true);
  r = await api('POST', { op: 'connexion', identifiant: 'mila', mdp: 'la phrase de passe de mila' }, { cookie: null });
  r = await api('GET', { op: 'accueil' });
  egal(r.code, 403, 'le Comptoir n\'est ouvert qu\'aux comptes choisis');
  await db.update('hq_createurs', { reglages: { budget_jour: 5, comptoir: true } }, { eq: { identifiant: 'mila' } });
  r = await api('GET', { op: 'boutique', id });
  egal(r.code, 404, 'un autre compte ne voit pas les boutiques de Louis');
  r = await api('POST', { op: 'commande', commande: 1, statut: 'remboursee' });
  egal(r.code, 404, 'ni ses commandes');
  r = await api('GET', { op: 'accueil' });
  egal([r.code, r.d.stripe.branche], [200, false], 'son propre Comptoir, sans la clé Stripe de la tour');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'une phrase de passe assez longue' }, { cookie: null });

  /* 8. refaire une étape d'une boutique en ligne : elle reste visible, puis se met à jour */
  CLAUDE.bloque = false;
  r = await api('POST', { op: 'refaire', id, etape: 'textes' });
  egal([r.d.boutique.statut, r.d.boutique.etape], ['fabrication', 'textes'], 'Basile recommence');
  const nAvant = VC.deploiements.length;
  await PUB.publier(db, { raison: 'test' });
  vrai(VC.deploiements[nAvant].files.some((x) => x.file === 'b/lumo/index.html'), 'pendant ce temps, la boutique reste en ligne (fichiers repris)');
  await PUB.suivre(db);
  for (let i = 0; i < 4; i++) await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.statut, b.chaine.mise_en_ligne.etat], ['en_ligne', 'fait'], 'la nouvelle version est en ligne');

  /* 9. un produit contrefait s'arrête chez Nils */
  CLAUDE.contrefacon = true;
  r = await api('POST', { op: 'creer', lien: 'https://fr.aliexpress.com/item/2.html' });
  const id2 = r.d.boutique.id;
  r = await api('POST', { op: 'avancer', id: id2 });
  egal(r.d.boutique.chaine[0].etat, 'bloque', 'Nils bloque une réplique de marque');
  CLAUDE.contrefacon = false;
  r = await api('POST', { op: 'archiver', id: id2 });
  egal((await db.one('hq_boutiques', { eq: { id: id2 } })).statut, 'archivee', 'archivée');

  console.log('Comptoir : ' + OK + ' vérifications passées.');
})().catch((e) => { console.error(e); process.exit(1); });
