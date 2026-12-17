// Le pôle contenu et SEO : Sofia (la stratégie de mots-clés, les questions des gens, les balises), Jeanne (trois
// guides qui répondent à ces questions et mènent au produit), Hugo (l'audit technique, fait par le code sur les vraies
// pages rendues : balises, données structurées, images, textes, maillage, fichiers pour Google et les IA).
'use strict';
const X = require('./commun');
const K = require('../index');

const S = { type: 'string' };
const L = { type: 'array', items: S };
const INTENTIONS = ['transactionnelle', 'commerciale', 'informationnelle'];
const VOLUMES = ['faible', 'moyen', 'fort'];

/* ── Sofia : la stratégie de mots-clés ── */
const OUTIL_SEO = {
  name: 'strategie_seo', description: 'Rend la stratégie SEO de la boutique.',
  input_schema: { type: 'object', required: ['principal', 'secondaires', 'longue_traine', 'questions', 'balises', 'guides'], properties: {
    principal: { type: 'object', required: ['mot_cle', 'intention'], properties: { mot_cle: S, intention: { type: 'string', enum: INTENTIONS }, volume: { type: 'string', enum: VOLUMES }, difficulte: { type: 'integer', minimum: 1, maximum: 5 }, pourquoi: S } },
    secondaires: { type: 'array', items: { type: 'object', required: ['mot_cle'], properties: { mot_cle: S, intention: { type: 'string', enum: INTENTIONS }, volume: { type: 'string', enum: VOLUMES }, difficulte: { type: 'integer', minimum: 1, maximum: 5 } } } },
    longue_traine: L, questions: { type: 'array', items: S, description: 'Les questions que les gens tapent (« Autres questions posées »).' },
    serp: { type: 'object', properties: { resultats: { type: 'array', items: S, description: 'ce que Google montre en premier pour le mot-clé principal (boutiques, Amazon, comparatifs, vidéos...)' }, lecture: S } },
    balises: { type: 'object', required: ['title', 'description', 'h1'], properties: { title: { type: 'string', description: '60 caractères au plus, mot-clé au début' }, description: { type: 'string', description: '155 caractères au plus' }, h1: S } },
    guides: { type: 'array', description: 'Trois sujets de guides (articles) qui captent des recherches informationnelles proches et mènent au produit.', items: { type: 'object', required: ['titre', 'mot_cle', 'angle'], properties: { titre: S, mot_cle: S, intention: { type: 'string', enum: INTENTIONS }, angle: S, plan: L } } },
    sources: { type: 'array', items: { type: 'object', properties: { titre: S, url: S } } } } }
};
async function strategie(db, c, b) {
  const system = `Tu es Sofia, responsable SEO. Tu choisis les mots-clés qu'une boutique d'un seul produit peut vraiment gagner en France : un mot-clé principal transactionnel réaliste (pas le terme générique que dominent Amazon et les grandes enseignes), des secondaires, la longue traîne, et les questions que les gens posent (tu regardes ce que Google montre : « Autres questions posées », recherches associées, types de résultats).
Les volumes sont des ordres de grandeur (faible, moyen, fort) que tu justifies par ce que tu as vu (suggestions, nombre de résultats, présence de pubs) : tu n'inventes jamais un nombre de recherches.
Tu écris les balises de la page produit et tu choisis trois guides qui attirent des lecteurs proches de l'achat (comparatif, « comment choisir », un problème que le produit règle), chacun relié au produit.
${X.METHODE}`;
  const prompt = ['Produit : ' + X.produit(b), 'Marque : ' + X.marque(b), 'Études : ' + X.etudes(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_SEO, recherches: 3, maxTokens: 3500 });
  const s = r.s, p = X.obj(s.principal), ba = X.obj(s.balises), se = X.obj(s.serp);
  const mc = (x) => ({ mot_cle: X.propre(x.mot_cle, 80).toLowerCase(), intention: X.choix(x.intention, INTENTIONS, 'commerciale'), volume: X.choix(x.volume, VOLUMES, 'moyen'), difficulte: X.entier(x.difficulte, 1, 5, 3) });
  return {
    dossier: {
      principal: Object.assign(mc(p), { pourquoi: X.propre(p.pourquoi, 300) }), secondaires: X.tableau(s.secondaires).filter((x) => x && x.mot_cle).slice(0, 10).map(mc),
      longue_traine: X.liste(s.longue_traine, 15).map((x) => x.toLowerCase()), questions: X.liste(s.questions, 12), serp: { resultats: X.liste(se.resultats, 8), lecture: X.propre(se.lecture, 300) },
      balises: { title: X.propre(ba.title, 70), description: X.propre(ba.description, 170), h1: X.propre(ba.h1, 90) },
      guides: X.tableau(s.guides).filter((g) => g && g.titre).slice(0, 3).map((g) => ({ titre: X.propre(g.titre, 100), mot_cle: X.propre(g.mot_cle, 80).toLowerCase(), intention: X.choix(g.intention, INTENTIONS, 'informationnelle'), angle: X.propre(g.angle, 240), plan: X.liste(g.plan, 8) })),
      sources: X.sources(s.sources), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Jeanne : les guides ── */
const OUTIL_GUIDES = {
  name: 'guides', description: 'Rend les guides complets.',
  input_schema: { type: 'object', required: ['guides'], properties: {
    guides: { type: 'array', items: { type: 'object', required: ['titre', 'description', 'chapo', 'sections'], properties: {
      titre: { type: 'string', description: 'Le titre (H1), avec le mot-clé du guide.' }, description: { type: 'string', description: 'La meta description, 155 caractères au plus.' }, chapo: { type: 'string', description: 'L\'introduction : la réponse courte d\'abord, en trois phrases.' },
      sections: { type: 'array', description: 'Quatre à six parties.', items: { type: 'object', required: ['titre', 'paragraphes'], properties: { titre: S, paragraphes: L, liste: L } } },
      faq: { type: 'array', items: { type: 'object', properties: { q: S, r: S } } }, appel: { type: 'string', description: 'La phrase qui mène au produit, honnête, à la fin.' } } } } } }
};
async function guides(db, c, b) {
  const sujets = X.tableau(X.obj((b.dossier || {}).mots_cles).guides);
  if (!sujets.length) return { guides: [], cout: 0 };
  const m = b.marque || {};
  const system = `Tu es Jeanne, rédactrice SEO de la marque ${m.nom || ''}. Tu écris des guides qui méritent d'être premiers sur Google : la réponse d'abord, puis le détail utile, des faits vérifiables, des conseils concrets, une structure claire (titres de parties qui sont de vraies questions ou de vraies étapes).
Chaque guide fait 900 à 1300 mots, parle au lecteur (vouvoiement), cite le mot-clé naturellement, et ne mentionne le produit qu'aux endroits où il est la bonne réponse (jamais de publicité déguisée, jamais de comparaison mensongère avec une marque nommée).
${require('../agents').DOCTRINE}`;
  const prompt = ['Sujets à écrire (dans cet ordre) : ' + JSON.stringify(sujets), 'Produit : ' + X.produit(b), 'Marque : ' + X.marque(b), 'Questions des clients : ' + JSON.stringify(X.obj((b.dossier || {}).voix_client).questions || [])].join('\n\n');
  const r = await X.appel(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL_GUIDES, maxTokens: 12000 });
  const vus = new Set();
  const out = X.tableau(r.s.guides).filter((g) => g && g.titre && X.tableau(g.sections).length).slice(0, 3).map((g, k) => {
    let slug = K.slugDe(g.titre).slice(0, 60).replace(/-+$/, '') || 'guide-' + (k + 1);
    while (vus.has(slug)) slug += '-' + (k + 1);
    vus.add(slug);
    const sections = X.tableau(g.sections).filter((x) => x && x.titre).slice(0, 8).map((x) => ({ titre: X.propre(x.titre, 120), paragraphes: X.tableau(x.paragraphes).map((p) => X.propre(p, 1400)).filter(Boolean).slice(0, 6), liste: X.liste(x.liste, 8) }));
    const faq = X.tableau(g.faq).filter((x) => x && x.q && x.r).slice(0, 5).map((x) => ({ q: X.propre(x.q, 160), r: X.propre(x.r, 600) }));
    const texte = [g.chapo].concat(...sections.map((x) => [x.titre].concat(x.paragraphes, x.liste))).concat(...faq.map((x) => [x.q, x.r])).join(' ');
    return { slug, titre: X.propre(g.titre, 110), mot_cle: (sujets[k] || {}).mot_cle || '', description: X.propre(g.description, 170), chapo: X.propre(g.chapo, 700), sections, faq, appel: X.propre(g.appel, 240), mots: texte.split(/\s+/).filter(Boolean).length, le: new Date().toISOString() };
  });
  return { guides: out, cout: r.cout };
}

/* ── Hugo : l'audit (le code lit les pages rendues) ── */
function balise(html, re) { const m = re.exec(html); return m ? m[1] : null; }
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const motsDe = (html) => decode(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
function norm(s) { return require('../../util').sansAccents(String(s || '').toLowerCase()); }
function contient(txt, mot) {
  const t = norm(txt), m = norm(mot).split(/\s+/).filter((w) => w.length > 2);
  return m.length > 0 && m.filter((w) => t.indexOf(w.replace(/s$/, '')) >= 0).length / m.length >= 0.67;
}
function auditer(b, pages) {
  const accueil = (pages.find((p) => p.chemin === 'index.html') || {}).contenu || '';
  const mc = X.obj((b.dossier || {}).mots_cles), mot = (X.obj(mc.principal)).mot_cle || '';
  const titre = decode(balise(accueil, /<title>([\s\S]*?)<\/title>/i) || '');
  const desc = decode(balise(accueil, /<meta name="description" content="([^"]*)"/i) || '');
  const h1s = accueil.match(/<h1[\s>]/gi) || [];
  const h1 = decode((balise(accueil, /<h1[^>]*>([\s\S]*?)<\/h1>/i) || '').replace(/<[^>]+>/g, ''));
  const ld = (() => { try { return JSON.parse(decode(balise(accueil, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i) || '{}').replace(/\\u003c/g, '<')); } catch (e) { return {}; } })();
  const of = X.obj(ld.offers);
  const imgs = accueil.match(/<img\b[^>]*>/gi) || [];
  // les photos du produit (la galerie) doivent être décrites ; une image décorative a le droit à alt="" (accessibilité)
  const galerie = accueil.match(/<figure class="vue[^"]*">\s*<img\b[^>]*>/gi) || [];
  const sansAlt = imgs.filter((t) => !/\balt=/.test(t)).length + galerie.filter((t) => !/\balt="[^"]+"/.test(t)).length;
  const vues = (accueil.match(/<figure class="vue/g) || []).length;
  const mots = motsDe(accueil.replace(/<div class="panier"[\s\S]*$/i, ''));
  const faq = (accueil.match(/<details class="pli"><summary>/g) || []).length;
  const gs = X.tableau(b.guides);
  const pagesGuides = pages.filter((p) => /^guides\/[^/]+\/index\.html$/.test(p.chemin));
  const liensVersGuides = (accueil.match(/href="[^"]*\/guides\/[^"]+"/g) || []).length;
  const guidesVersProduit = pagesGuides.filter((p) => /class="guide-produit"/.test(p.contenu)).length;
  const sitemap = (pages.find((p) => p.chemin === 'sitemap.xml') || {}).contenu || '';
  const llms = (pages.find((p) => p.chemin === 'llms.txt') || {}).contenu || '';
  const poids = Buffer.byteLength(accueil);
  const checks = [];
  const ok = (id, points, reussi, texte, conseil) => checks.push({ id, points, ok: !!reussi, texte, conseil: reussi ? null : conseil });
  ok('title', 10, titre.length >= 25 && titre.length <= 65 && (!mot || contient(titre, mot)), 'Titre de page : ' + titre.length + ' caractères' + (mot ? (contient(titre, mot) ? ', avec le mot-clé' : ', sans le mot-clé') : ''), 'Un titre de 30 à 60 caractères qui commence par « ' + mot + ' » (onglet Textes, SEO).');
  ok('description', 8, desc.length >= 110 && desc.length <= 165, 'Description : ' + desc.length + ' caractères', 'Une description de 120 à 155 caractères, avec le bénéfice et le mot-clé.');
  ok('h1', 8, h1s.length === 1 && (!mot || contient(h1 + ' ' + titre, mot)), h1s.length + ' titre principal (H1)', 'Un seul H1, qui reprend le mot-clé ou le nom du produit.');
  ok('donnees', 12, ld['@type'] === 'Product' && ld.name && X.tableau(ld.image).length && of.price && of.availability && of.shippingDetails && of.hasMerchantReturnPolicy, 'Données produit pour Google : ' + (ld['@type'] === 'Product' ? 'prix, disponibilité, livraison, retours' : 'absentes'), 'Les données Product doivent avoir prix, disponibilité, livraison et retours.');
  ok('alt', 8, galerie.length > 0 && sansAlt === 0, sansAlt ? sansAlt + ' photo(s) sans texte alternatif' : 'Les ' + galerie.length + ' photos du produit sont décrites', 'Un texte alternatif sur chaque photo (onglet Photos).');
  ok('photos', 4, vues >= 4, vues + ' photos dans la galerie', 'Quatre photos au moins (produit seul, en situation, détail, taille).');
  ok('texte', 8, mots >= 350, mots + ' mots sur la page produit', 'Plus de texte utile : caractéristiques, usages, questions.');
  ok('faq', 5, faq >= 6, faq + ' questions-réponses', 'Six questions au moins dans la FAQ (questions des clients).');
  ok('guides', 10, gs.length >= 3 && gs.every((g) => g.mots >= 700), gs.length + ' guides' + (gs.length ? ' (' + gs.map((g) => g.mots).join(', ') + ' mots)' : ''), 'Trois guides de 700 mots au moins (Jeanne).');
  ok('maillage', 5, gs.length === 0 ? false : liensVersGuides >= 1 && guidesVersProduit === pagesGuides.length && pagesGuides.length > 0, 'Liens entre les guides et le produit', 'Chaque guide renvoie au produit, la page produit renvoie aux guides.');
  ok('fichiers', 6, /<loc>/.test(sitemap) && /^# /.test(llms) && (!gs.length || gs.every((g) => sitemap.indexOf('/guides/' + g.slug + '/') >= 0)), 'Plan du site et llms.txt (pour Google et les IA)', 'Le plan du site doit lister les guides.');
  ok('poids', 4, poids < 160000, Math.round(poids / 1024) + ' Ko de HTML', 'Page trop lourde : moins de photos dans la page ou des textes plus courts.');
  ok('partage', 4, /<meta property="og:image"/.test(accueil), 'Image de partage (réseaux)', 'Une photo pour les partages (la première de la galerie).');
  ok('adresse', 3, !mot || norm(b.slug).split('-').some((w) => w.length > 3 && norm(mot).indexOf(w) >= 0) || contient(b.slug.replace(/-/g, ' '), mot), 'Adresse : /b/' + b.slug + '/', 'L\'adresse porte le nom de la marque : un domaine à son nom aidera (prochaine mission).');
  ok('canonical', 5, /rel="canonical"/.test(accueil), K.reglagesDe(b).ventes ? 'Adresse canonique déclarée' : 'Page non indexée tant que les ventes sont fermées', 'Ouvre les ventes : la page s\'indexe et déclare son adresse canonique.');
  const max = checks.reduce((s, x) => s + x.points, 0);
  const score = Math.round((checks.filter((x) => x.ok).reduce((s, x) => s + x.points, 0) / max) * 100);
  return { score, checks, mot_cle: mot, mots, poids, le: new Date().toISOString() };
}

module.exports = { strategie, guides, auditer, OUTIL_SEO, OUTIL_GUIDES, contient, motsDe };
