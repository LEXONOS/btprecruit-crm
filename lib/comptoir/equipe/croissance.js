// Le pôle croissance et la direction : Max (Google Ads : recherche et Shopping, prêt à importer dans Google Ads Editor,
// campagnes en pause), Zoé (Meta et TikTok : angles, accroches, scripts, tests, règles pour couper ou monter calculées
// sur la marge), Margaux (le rapport de lancement : où on en est, les risques, les décisions, le plan à 30 jours).
// Les budgets et les seuils viennent des calculs du code (lib/comptoir/economie.js), pas de l'IA.
'use strict';
const X = require('./commun');
const E = require('../economie');
const K = require('../index');

const S = { type: 'string' };
const L = { type: 'array', items: S };
const CORRESPONDANCES = ['exacte', 'expression', 'large'];
const euros = (x) => E.r2(x).toFixed(2).replace('.', ',') + ' €';

/* ── Max : Google Ads ── */
const OUTIL_GOOGLE = {
  name: 'google_ads', description: 'Rend le plan Google Ads.',
  input_schema: { type: 'object', required: ['strategie', 'groupes', 'negatifs', 'accroches', 'liens_annexes'], properties: {
    strategie: { type: 'string', description: 'Le plan en quatre phrases : campagnes, ordre de lancement, ce qu\'on mesure.' },
    groupes: { type: 'array', description: 'Deux à quatre groupes d\'annonces de la campagne Recherche, chacun autour d\'une intention.', items: { type: 'object', required: ['nom', 'mots_cles', 'titres', 'descriptions'], properties: {
      nom: S, mots_cles: { type: 'array', items: { type: 'object', required: ['texte', 'correspondance'], properties: { texte: S, correspondance: { type: 'string', enum: CORRESPONDANCES } } } },
      titres: { type: 'array', items: S, description: '10 à 15 titres de 30 caractères AU PLUS chacun (espaces compris).' }, descriptions: { type: 'array', items: S, description: '4 descriptions de 90 caractères AU PLUS.' }, chemins: { type: 'array', items: S, description: 'deux chemins de 15 caractères au plus' } } } },
    negatifs: { type: 'array', items: S, description: 'Les mots-clés négatifs (gratuit, occasion, tuto, pièces détachées...).' },
    accroches: { type: 'array', items: S, description: 'Six accroches de 25 caractères au plus (livraison offerte, retours, paiement...) : seulement des faits vrais.' },
    liens_annexes: { type: 'array', items: { type: 'object', properties: { texte: { type: 'string', description: '25 caractères au plus' }, ligne1: { type: 'string', description: '35 caractères au plus' }, ligne2: { type: 'string', description: '35 caractères au plus' }, page: { type: 'string', enum: ['produit', 'faq', 'livraison-retours', 'contact', 'guide'] } } } },
    shopping: { type: 'object', properties: { titre_produit: { type: 'string', description: 'le titre pour Google Shopping (150 caractères au plus, mot-clé d\'abord)' }, conseils: L } },
    calendrier: { type: 'array', items: { type: 'object', properties: { jour: S, action: S } } } } }
};
const garder = (xs, max, n) => { const ok = [], rejetes = []; X.tableau(xs).map((x) => X.propre(x, 200)).filter(Boolean).forEach((x) => { (x.length <= max ? ok : rejetes).push(x); }); return { ok: Array.from(new Set(ok)).slice(0, n), rejetes }; };
async function googleAds(db, c, b, bilan) {
  const u = bilan.unite, cpaCible = Math.max(1, Math.round(u.cpa_max * 0.75 * 100) / 100);
  const budget = Math.max(10, Math.round(Math.max(2 * cpaCible, 10)));
  const system = `Tu es Max, expert Google Ads e-commerce. Tu prépares une campagne Recherche (et les conseils Shopping) pour une boutique d'un seul produit, en France, en français.
Les règles d'or : des groupes serrés par intention, des mots-clés en correspondance exacte et expression d'abord (la large seulement si le budget le permet), des négatifs dès le départ, des titres qui reprennent le mot-clé, le bénéfice, la preuve et l'offre, et AUCUNE promesse que la boutique ne tient pas. Les limites de Google sont strictes : titres 30 caractères, descriptions 90, chemins 15, accroches 25.
La tour fixe le budget et le coût par vente visé à partir de la marge (ne les change pas) : budget ${budget} € par jour, coût par vente visé ${cpaCible} €, coût par vente maximum ${u.cpa_max} €.`;
  const prompt = ['Produit : ' + X.produit(b), 'Marque : ' + X.marque(b), 'Offre : ' + JSON.stringify({ prix: (b.offre || {}).prix, livraison: (b.offre || {}).livraison, retours: (b.reglages || {}).retours_jours }), 'SEO (mots-clés de Sofia) : ' + JSON.stringify(X.obj((b.dossier || {}).mots_cles)), 'Études : ' + X.etudes(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_GOOGLE, maxTokens: 5000 });
  const s = r.s;
  const rejets = [];
  const groupes = X.tableau(s.groupes).filter((g) => g && g.nom).slice(0, 4).map((g) => {
    const t = garder(g.titres, 30, 15), d = garder(g.descriptions, 90, 4), ch = garder(g.chemins, 15, 2);
    rejets.push(...t.rejetes, ...d.rejetes);
    return { nom: X.propre(g.nom, 60), mots_cles: X.tableau(g.mots_cles).filter((k) => k && k.texte).slice(0, 20).map((k) => ({ texte: X.propre(k.texte, 80).toLowerCase(), correspondance: X.choix(k.correspondance, CORRESPONDANCES, 'expression') })), titres: t.ok, descriptions: d.ok, chemins: ch.ok.map((x) => x.replace(/\s+/g, '-').toLowerCase()) };
  }).filter((g) => g.titres.length >= 3 && g.descriptions.length >= 2 && g.mots_cles.length);
  const acc = garder(s.accroches, 25, 8);
  const sh = X.obj(s.shopping);
  return {
    dossier: {
      strategie: X.propre(s.strategie, 700), budget_jour: budget, cpa_cible: cpaCible, cpa_max: u.cpa_max, roas_seuil: u.roas_seuil, avertissement: avertissement(bilan), groupes, negatifs: X.liste(s.negatifs, 40).map((x) => x.toLowerCase()),
      accroches: acc.ok, liens_annexes: X.tableau(s.liens_annexes).filter((x) => x && x.texte && String(x.texte).length <= 25).slice(0, 4).map((x) => ({ texte: X.propre(x.texte, 25), ligne1: X.propre(x.ligne1, 35), ligne2: X.propre(x.ligne2, 35), page: X.choix(x.page, ['produit', 'faq', 'livraison-retours', 'contact', 'guide'], 'produit') })),
      shopping: { titre_produit: X.propre(sh.titre_produit, 150), conseils: X.liste(sh.conseils, 6) }, calendrier: X.tableau(s.calendrier).filter((x) => x && x.action).slice(0, 10).map((x) => ({ jour: X.propre(x.jour, 30), action: X.propre(x.action, 200) })),
      rejetes: rejets.slice(0, 20), le: new Date().toISOString()
    }, cout: r.cout
  };
}
// Le fichier à importer dans Google Ads Editor (Compte, Importer, Depuis un fichier) : la campagne arrive EN PAUSE
function csvEditor(plan, b, url) {
  const camp = ((b.marque || {}).nom || b.nom) + ' | Recherche';
  const col = ['Campaign', 'Campaign Type', 'Budget', 'Bid Strategy Type', 'Campaign Status', 'Ad Group', 'Ad Group Status', 'Keyword', 'Criterion Type', 'Ad type'].concat(Array.from({ length: 15 }, (_, i) => 'Headline ' + (i + 1)), Array.from({ length: 4 }, (_, i) => 'Description ' + (i + 1)), ['Path 1', 'Path 2', 'Final URL']);
  const lignes = [col];
  const ligne = (o) => col.map((k) => o[k] == null ? '' : String(o[k]));
  lignes.push(ligne({ Campaign: camp, 'Campaign Type': 'Search', Budget: plan.budget_jour, 'Bid Strategy Type': 'Maximize conversions', 'Campaign Status': 'Paused' }));
  const type = { exacte: 'Exact', expression: 'Phrase', large: 'Broad' };
  (plan.negatifs || []).forEach((n) => lignes.push(ligne({ Campaign: camp, Keyword: n, 'Criterion Type': 'Negative Phrase' })));
  (plan.groupes || []).forEach((g) => {
    lignes.push(ligne({ Campaign: camp, 'Ad Group': g.nom, 'Ad Group Status': 'Enabled' }));
    g.mots_cles.forEach((k) => lignes.push(ligne({ Campaign: camp, 'Ad Group': g.nom, Keyword: k.texte, 'Criterion Type': type[k.correspondance] || 'Phrase' })));
    const ad = { Campaign: camp, 'Ad Group': g.nom, 'Ad type': 'Responsive search ad', 'Final URL': url, 'Path 1': g.chemins[0] || '', 'Path 2': g.chemins[1] || '' };
    g.titres.forEach((t, i) => { ad['Headline ' + (i + 1)] = t; });
    g.descriptions.forEach((t, i) => { ad['Description ' + (i + 1)] = t; });
    lignes.push(ligne(ad));
  });
  const q = (v) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return '\ufeff' + lignes.map((l) => l.map(q).join(',')).join('\r\n') + '\r\n';
}

/* ── Zoé : Meta et TikTok ── */
const FORMATS = ['ugc', 'demonstration', 'avant_apres', 'deballage', 'probleme_solution', 'statique', 'carrousel'];
const OUTIL_SOCIAL = {
  name: 'pub_social', description: 'Rend le plan de publicité Meta et TikTok.',
  input_schema: { type: 'object', required: ['strategie', 'angles', 'audiences', 'tests'], properties: {
    strategie: S,
    angles: { type: 'array', description: 'Cinq angles différents, chacun prêt à tourner.', items: { type: 'object', required: ['nom', 'accroche', 'format', 'script', 'texte', 'titre'], properties: {
      nom: S, accroche: { type: 'string', description: 'Les mots des trois premières secondes, 12 mots au plus.' }, probleme: S, promesse: S, preuve: S, format: { type: 'string', enum: FORMATS },
      script: { type: 'array', items: S, description: 'Les plans, dans l\'ordre (« 0-3 s : ... »), 4 à 7 plans.' }, texte: { type: 'string', description: 'Le texte principal Meta (125 caractères au plus pour la première ligne).' }, titre: { type: 'string', description: '40 caractères au plus' }, appel: S, cible: { type: 'string', description: 'à qui il parle (persona de Chloé)' } } } },
    audiences: { type: 'array', items: { type: 'object', properties: { nom: S, plateforme: { type: 'string', enum: ['meta', 'tiktok'] }, ciblage: S } } },
    tests: { type: 'array', items: S, description: 'Le plan de tests (un seul changement à la fois).' }, createurs: { type: 'array', items: S, description: 'Le profil des créateurs UGC à contacter et quoi leur demander.' } } }
};
async function social(db, c, b, bilan) {
  const u = bilan.unite;
  const regles = {
    budget_test_jour: Math.max(20, Math.round(u.cpa_max * 1.5)),
    couper: 'Couper une publicité qui a dépensé ' + euros(Math.max(5, u.cpa_max * 1.5)) + ' sans vente, ou dont le taux de clic reste sous 0,8 % après 1 000 vues.',
    garder: 'Garder une publicité dont le coût par vente reste sous ' + euros(u.cpa_max) + ' (la marge d\'une vente).',
    monter: 'Monter le budget de 20 % tous les deux jours tant que le coût par vente reste sous ' + euros(u.cpa_max * 0.7) + ' (70 % de la marge).',
    roas_seuil: u.roas_seuil
  };
  const system = `Tu es Zoé, experte des publicités Meta (Facebook, Instagram) et TikTok pour l'e-commerce. Sur ces réseaux, c'est la vidéo qui cible : un angle = une accroche forte dans les trois premières secondes, un problème vécu par la niche, la démonstration du produit, une preuve vraie, un appel clair.
Tu écris cinq angles différents (pas cinq variantes de la même idée), chacun prêt à tourner en vidéo verticale (UGC, démonstration, avant-après, déballage...), avec son script plan par plan, ses textes et à qui il parle. Les publicités respectent les règles des plateformes : aucune promesse de santé, aucun avant-après corporel trompeur, aucun faux témoignage, aucune fausse urgence.
La tour a fixé le budget de test et les règles pour couper ou monter selon la marge : ${JSON.stringify(regles)}.`;
  const prompt = ['Produit : ' + X.produit(b), 'Marque : ' + X.marque(b), 'Études : ' + X.etudes(b), 'Idées de vidéos d\'Ava : ' + JSON.stringify((b.offre || {}).idees_contenu || [])].join('\n\n');
  const r = await X.appel(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL_SOCIAL, maxTokens: 6000 });
  const s = r.s;
  return {
    dossier: {
      strategie: X.propre(s.strategie, 700), regles, avertissement: avertissement(bilan),
      angles: X.tableau(s.angles).filter((a) => a && a.nom).slice(0, 6).map((a) => ({ nom: X.propre(a.nom, 60), accroche: X.propre(a.accroche, 120), probleme: X.propre(a.probleme, 200), promesse: X.propre(a.promesse, 200), preuve: X.propre(a.preuve, 200), format: X.choix(a.format, FORMATS, 'ugc'), script: X.liste(a.script, 8), texte: X.propre(a.texte, 400), titre: X.propre(a.titre, 40), appel: X.propre(a.appel, 60), cible: X.propre(a.cible, 120) })),
      audiences: X.tableau(s.audiences).filter((a) => a && a.nom).slice(0, 6).map((a) => ({ nom: X.propre(a.nom, 60), plateforme: X.choix(a.plateforme, ['meta', 'tiktok'], 'meta'), ciblage: X.propre(a.ciblage, 300) })),
      tests: X.liste(s.tests, 8), createurs: X.liste(s.createurs, 6), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Max et Zoé pour une maison ──
   Une maison se vend par ses collections : Max monte trois campagnes Google (la marque, une campagne Recherche par
   collection vers sa page, Shopping avec le flux de toutes les pièces) ; Zoé monte la pub sociale de la maison (le
   catalogue Meta nourri par le même flux, des vidéos par composition et par collection, la mise en avant des posts
   qui marchent déjà sur Instagram, les Spark Ads sur TikTok). Les budgets et les seuils viennent des pièces elles-mêmes
   (la médiane de leurs marges), pas de l'IA. Rien ne se lance : tout est prêt, en pause, avec le mode d'emploi. */
const mediane = (xs) => { const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
const nomPiece = (p) => X.obj(p.contenu).titre_produit || p.nom || 'pièce ' + p.id;
// L'économie d'une maison pour la pub, lue dans celle de ses pièces avec les hypothèses d'aujourd'hui. Seules les pièces
// que la pub peut payer (rentables, ou serrées) fixent les budgets ; les autres vivent du trafic gratuit et sont listées
// pour que Max et Zoé les laissent hors des campagnes (une campagne Allumo comptait des lampes qui perdaient de
// l'argent à chaque clic payé, 25 déc.). Aucune ne paie la pub : la maison est marquée « sans pub conseillée » et les
// budgets restent ceux de ses pièces qui ont une marge.
function uniteMaison(ps) {
  const lues = (ps || []).map((p) => ({ p, e: E.actuelle(X.obj(p.offre)) })).filter((x) => x.e && x.e.unite);
  const avecMarge = lues.filter((x) => Number(x.e.unite.cpa_max) > 0);
  if (!avecMarge.length) return null;
  const paie = (x) => !x.e.verdict || E.PAIE_LA_PUB.indexOf(x.e.verdict) >= 0;
  const payantes = avecMarge.filter(paie), base = payantes.length ? payantes : avecMarge;
  const us = base.map((x) => x.e.unite);
  const exclues = payantes.length ? lues.filter((x) => payantes.indexOf(x) < 0) : lues.filter((x) => avecMarge.indexOf(x) < 0);
  return {
    cpa_max: E.r2(mediane(us.map((u) => Number(u.cpa_max)))), marge: E.r2(mediane(us.map((u) => Number(u.marge)))), roas_seuil: E.r2(mediane(us.map((u) => Number(u.roas_seuil))) || 0), pieces: us.length,
    payantes: payantes.length, sans_pub: !payantes.length, ids: payantes.length ? payantes.map((x) => x.p.id).filter((x) => x != null) : null,
    exclues: exclues.map((x) => ({ id: x.p.id != null ? x.p.id : null, nom: X.propre(nomPiece(x.p), 90), prix: x.e.unite.prix, verdict: x.e.verdict || null, seuil_conversion: x.e.seuil_conversion || null, conversion_attendue: x.e.conversion_attendue || null, prix_rentable: x.e.prix_rentable_moyen || null }))
  };
}
// les pièces que la pub peut montrer : celles qui la paient (toutes quand aucune ne la paie, la maison est alors marquée)
const piecesPub = (ps, u) => (u && u.ids ? X.tableau(ps).filter((p) => u.ids.indexOf(p.id) >= 0) : X.tableau(ps));
const texteExclues = (u) => (u && X.tableau(u.exclues).length ? '\nCes pièces restent hors des campagnes : leur marge ne paie pas la pub, elles vivent du trafic gratuit (ni mot-clé, ni titre, ni angle pour elles) : ' + u.exclues.map((x) => x.nom).join(' ; ') + '.' : '');
const ETIQUETTES_FLUX = 'Étiquette personnalisée 0 du flux : « pub-oui » (la pub se paie), « pub-serree » (à tester avec un petit budget), « pub-non » (hors campagne : n\'enchéris pas dessus).';
// Le mot de la tour quand la marge ne paie pas la pub (la campagne reste prête, en pause)
function avertissement(bilan) {
  const v = (bilan || {}).verdict;
  if (v !== 'difficile' && v !== 'perte') return null;
  return v === 'perte' ? 'Chaque vente perd de l\'argent avant même la pub : ne lance aucune campagne tant que le prix n\'est pas monté.' :
    'La pub ne se paie pas à ce prix : il faudrait que ' + String(bilan.seuil_conversion).replace('.', ',') + ' % des visiteurs achètent, une boutique neuve en convertit plutôt ' + String(bilan.conversion_attendue).replace('.', ',') + ' %. Campagne prête mais déconseillée' + (bilan.prix_rentable_moyen ? ' tant que le prix n\'est pas à ' + euros(bilan.prix_rentable_moyen) : '') + '.';
}
const OUTIL_GOOGLE_MAISON = {
  name: 'google_ads_maison', description: 'Rend le plan Google Ads de la maison.',
  input_schema: { type: 'object', required: ['strategie', 'marque', 'collections', 'negatifs', 'accroches'], properties: {
    strategie: { type: 'string', description: 'Le plan en quatre phrases : les campagnes, l\'ordre de lancement, ce qu\'on mesure.' },
    marque: { type: 'object', required: ['mots_cles', 'titres', 'descriptions'], description: 'La campagne Marque (protéger le nom).', properties: { mots_cles: L, titres: { type: 'array', items: S, description: '6 à 10 titres de 30 caractères AU PLUS' }, descriptions: { type: 'array', items: S, description: '3 descriptions de 90 caractères AU PLUS' } } },
    collections: { type: 'array', description: 'Un groupe d\'annonces par collection (garde sa clé).', items: { type: 'object', required: ['cle', 'mots_cles', 'titres', 'descriptions'], properties: {
      cle: S, mots_cles: { type: 'array', items: { type: 'object', required: ['texte', 'correspondance'], properties: { texte: S, correspondance: { type: 'string', enum: CORRESPONDANCES } } } },
      titres: { type: 'array', items: S, description: '10 à 15 titres de 30 caractères AU PLUS' }, descriptions: { type: 'array', items: S, description: '4 descriptions de 90 caractères AU PLUS' }, chemins: { type: 'array', items: S, description: 'deux chemins de 15 caractères au plus' } } } },
    negatifs: L, accroches: { type: 'array', items: S, description: 'Six accroches de 25 caractères au plus, seulement des faits vrais.' },
    shopping: { type: 'object', properties: { conseils: L, etiquettes: { type: 'array', items: S, description: 'Comment découper les pièces en groupes de produits (par collection, par prix).' } } } } }
};
// Les collections qui ont des pièces (une famille retirée n'a ni page ni groupe d'annonces)
const collectionsVivantes = (m, ps) => X.tableau(X.obj(m.contenu).collections).filter((x) => x && x.cle && (!X.tableau(ps).length || ps.some((p) => X.obj(X.obj(p.source).maison).collection === x.cle)));
async function googleAdsMaison(db, c, m, tous, u) {
  const ps = piecesPub(tous, u);
  const cols = collectionsVivantes(m, ps);
  const seo = X.obj(X.obj(m.dossier).mots_cles);
  const cpa = Math.max(1, Math.round(u.cpa_max * 0.75 * 100) / 100);
  const budgets = { marque: 5, collections: Math.max(15, Math.round(2 * cpa)), shopping: Math.max(15, Math.round(1.5 * cpa)) };
  const system = `Tu es Max, expert Google Ads e-commerce. Tu prépares les campagnes d'une MAISON (une boutique de secteur, plusieurs collections de pièces), en France, en français : la campagne Marque, une campagne Recherche avec un groupe d'annonces par collection (ses mots-clés serrés, ses annonces qui renvoient à la page de la collection), et les conseils Shopping (le flux de toutes les pièces est prêt).
Les règles d'or : des groupes serrés par intention, l'exacte et l'expression d'abord, des négatifs dès le départ, des titres qui reprennent le mot-clé, la matière, la preuve et le prix d'entrée, des accroches qui ne disent que des faits vrais.
La tour fixe les budgets à partir de la marge médiane des pièces (ne les change pas) : ${JSON.stringify(budgets)} € par jour, coût par vente visé ${cpa} €, maximum ${u.cpa_max} €.${texteExclues(u)}`;
  const prompt = ['La maison : ' + (m.source || {}).secteur, 'Marque : ' + X.marque(m), 'Collections : ' + JSON.stringify(cols.map((x) => ({ cle: x.cle, nom: x.nom, mot_cle_seo: (X.tableau(seo.collections).find((y) => y.cle === x.cle) || {}).mot_cle || null, pieces: ps.filter((p) => X.obj(X.obj(p.source).maison).collection === x.cle).map((p) => ({ nom: X.obj(p.contenu).titre_produit || p.nom, prix: X.obj(p.offre).prix || null })) }))),
    'Mots-clés de Sofia : ' + JSON.stringify({ principal: X.obj(seo.principal).mot_cle, secondaires: X.tableau(seo.secondaires).map((x) => x.mot_cle), questions: seo.questions }), 'Livraison et retours : ' + JSON.stringify({ livraison: X.obj(m.offre).livraison, retours: K.reglagesDe(m).retours_jours })].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_GOOGLE_MAISON, maxTokens: 7000 });
  const s = r.s, rejets = [];
  const mq = X.obj(s.marque);
  const t0 = garder(mq.titres, 30, 10), d0 = garder(mq.descriptions, 90, 4);
  rejets.push(...t0.rejetes, ...d0.rejetes);
  const cles = new Set(cols.map((x) => x.cle));
  const groupes = X.tableau(s.collections).map((g) => X.obj(g)).filter((g) => cles.has(g.cle)).map((g) => {
    const t = garder(g.titres, 30, 15), d = garder(g.descriptions, 90, 4), ch = garder(g.chemins, 15, 2);
    rejets.push(...t.rejetes, ...d.rejetes);
    return { cle: g.cle, nom: (cols.find((x) => x.cle === g.cle) || {}).nom || g.cle, page: 'collections/' + require('../vitrine/maison').adresseCollection(m, g.cle), mots_cles: X.tableau(g.mots_cles).filter((k) => k && k.texte).slice(0, 20).map((k) => ({ texte: X.propre(k.texte, 80).toLowerCase(), correspondance: X.choix(k.correspondance, CORRESPONDANCES, 'expression') })), titres: t.ok, descriptions: d.ok, chemins: ch.ok };
  }).filter((g) => g.titres.length >= 3 && g.descriptions.length >= 2 && g.mots_cles.length);
  const nom = (m.marque || {}).nom || m.nom;
  return {
    dossier: {
      maison: true, strategie: X.propre(s.strategie, 700), budgets, budget_jour: budgets.marque + budgets.collections + budgets.shopping, cpa_cible: cpa, cpa_max: u.cpa_max, roas_seuil: u.roas_seuil,
      exclues: X.tableau(u.exclues), sans_pub: !!u.sans_pub, avertissement: u.sans_pub ? 'Aucune pièce ne paie la pub à son prix : la maison vit du trafic gratuit. Campagnes prêtes mais déconseillées.' : null,
      marque: { mots_cles: X.liste(mq.mots_cles, 10).map((x) => x.toLowerCase()).concat([String(nom).toLowerCase()]).filter((x, k, t) => x && t.indexOf(x) === k), titres: t0.ok, descriptions: d0.ok },
      groupes, negatifs: X.liste(s.negatifs, 40).map((x) => x.toLowerCase()), accroches: garder(s.accroches, 25, 8).ok,
      shopping: { conseils: X.liste(X.obj(s.shopping).conseils, 8), etiquettes: [ETIQUETTES_FLUX].concat(X.liste(X.obj(s.shopping).etiquettes, 6)) }, rejetes: rejets.slice(0, 20), le: new Date().toISOString()
    }, cout: r.cout
  };
}
// Le fichier Google Ads Editor d'une maison : la campagne Marque et la campagne Collections, EN PAUSE ; urlDe(page)
// donne l'adresse d'une page de la maison (sur son domaine quand il est actif)
function csvEditorMaison(plan, m, urlDe) {
  const nom = (m.marque || {}).nom || m.nom;
  const col = ['Campaign', 'Campaign Type', 'Budget', 'Bid Strategy Type', 'Campaign Status', 'Ad Group', 'Ad Group Status', 'Keyword', 'Criterion Type', 'Ad type'].concat(Array.from({ length: 15 }, (_, i) => 'Headline ' + (i + 1)), Array.from({ length: 4 }, (_, i) => 'Description ' + (i + 1)), ['Path 1', 'Path 2', 'Final URL']);
  const lignes = [col], ligne = (o) => col.map((k) => o[k] == null ? '' : String(o[k]));
  const type = { exacte: 'Exact', expression: 'Phrase', large: 'Broad' };
  const annonce = (camp, g, titres, descriptions, url, chemins) => { const ad = { Campaign: camp, 'Ad Group': g, 'Ad type': 'Responsive search ad', 'Final URL': url, 'Path 1': (chemins || [])[0] || '', 'Path 2': (chemins || [])[1] || '' }; titres.forEach((t, i) => { ad['Headline ' + (i + 1)] = t; }); descriptions.forEach((t, i) => { ad['Description ' + (i + 1)] = t; }); lignes.push(ligne(ad)); };
  const cm = nom + ' | Marque', cc = nom + ' | Collections';
  if (plan.marque && plan.marque.titres.length >= 3 && plan.marque.descriptions.length >= 2) {
    lignes.push(ligne({ Campaign: cm, 'Campaign Type': 'Search', Budget: (plan.budgets || {}).marque || 5, 'Bid Strategy Type': 'Maximize clicks', 'Campaign Status': 'Paused' }));
    lignes.push(ligne({ Campaign: cm, 'Ad Group': 'Marque', 'Ad Group Status': 'Enabled' }));
    plan.marque.mots_cles.forEach((k) => { lignes.push(ligne({ Campaign: cm, 'Ad Group': 'Marque', Keyword: k, 'Criterion Type': 'Exact' })); lignes.push(ligne({ Campaign: cm, 'Ad Group': 'Marque', Keyword: k, 'Criterion Type': 'Phrase' })); });
    annonce(cm, 'Marque', plan.marque.titres, plan.marque.descriptions, urlDe(null), []);
  }
  lignes.push(ligne({ Campaign: cc, 'Campaign Type': 'Search', Budget: (plan.budgets || {}).collections || plan.budget_jour, 'Bid Strategy Type': 'Maximize conversions', 'Campaign Status': 'Paused' }));
  (plan.negatifs || []).forEach((n) => lignes.push(ligne({ Campaign: cc, Keyword: n, 'Criterion Type': 'Negative Phrase' })));
  (plan.groupes || []).forEach((g) => {
    lignes.push(ligne({ Campaign: cc, 'Ad Group': g.nom, 'Ad Group Status': 'Enabled' }));
    g.mots_cles.forEach((k) => lignes.push(ligne({ Campaign: cc, 'Ad Group': g.nom, Keyword: k.texte, 'Criterion Type': type[k.correspondance] || 'Phrase' })));
    annonce(cc, g.nom, g.titres, g.descriptions, urlDe(g.page), g.chemins);
  });
  const q = (v) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return '\ufeff' + lignes.map((l) => l.map(q).join(',')).join('\r\n') + '\r\n';
}
// Zoé pour une maison : le plan social, ses règles de mise en avant (calculées), et le mode de lancement
async function socialMaison(db, c, m, tous, u) {
  const ps = piecesPub(tous, u);
  const regles = {
    budget_test_jour: Math.max(20, Math.round(u.cpa_max * 1.5)),
    couper: 'Couper une publicité qui a dépensé ' + euros(Math.max(5, u.cpa_max * 1.5)) + ' sans vente, ou dont le taux de clic reste sous 0,8 % après 1 000 vues.',
    garder: 'Garder une publicité dont le coût par vente reste sous ' + euros(u.cpa_max) + ' (la marge médiane d\'une pièce).',
    monter: 'Monter le budget de 20 % tous les deux jours tant que le coût par vente reste sous ' + euros(u.cpa_max * 0.7) + ' (70 % de la marge).',
    roas_seuil: u.roas_seuil
  };
  // (mettre en avant ce qui marche déjà : un post qui accroche sans payer est le meilleur candidat à une pub)
  const boost = {
    instagram: 'Mettre en avant (« Booster ») un Reel ou un post qui, 48 heures après sa sortie, a un taux d\'engagement de 4 % ou plus, ou deux fois la moyenne du compte : ' + euros(Math.max(5, Math.round(u.cpa_max * 0.3))) + ' par jour pendant 4 jours, objectif « visites du site », audience Advantage+ en France. On arrête si le coût par clic dépasse 0,60 €.',
    tiktok: 'Passer en Spark Ads (la pub qui garde le compte, les vues et les commentaires) une vidéo qui dépasse 3 000 vues et 6 % d\'engagement en 72 heures : ' + euros(Math.max(10, Math.round(u.cpa_max * 0.5))) + ' par jour pendant 5 jours, objectif « visites du site ». Le code d\'autorisation se génère dans TikTok (la vidéo, Paramètres de pub).',
    meta_catalogue: 'Une campagne Ventes « Advantage+ catalogue » nourrie par le flux des pièces (le même que Google), pour montrer à chaque visiteur la pièce qu\'il a regardée : ' + euros(Math.max(10, Math.round(u.cpa_max * 0.6))) + ' par jour, seulement quand le site a ses premières visites (100 par jour au moins).'
  };
  const cols = collectionsVivantes(m, ps), compos = X.tableau(X.obj(X.obj(m.dossier).assortiment).ensembles);
  const formats = X.obj(X.obj(m.dossier).formats);
  const system = `Tu es Zoé, experte des publicités Meta (Facebook, Instagram) et TikTok pour l'e-commerce. Tu prépares la pub sociale d'une MAISON de plusieurs pièces : sur ces réseaux, c'est la vidéo qui cible. Un angle = une accroche forte dans les deux premières secondes, une pièce ou une composition montrée dans un vrai intérieur, une preuve vraie (la matière, la dimension, le prix de l'ensemble), un appel clair.
Tu écris cinq angles différents (une composition entière, une collection, la pièce phare, la matière vue de près, le prix d'un intérieur complet), chacun prêt à monter en vidéo verticale avec les plans qui existent (les films 3D des pièces, leurs scènes qui vivent, leurs vraies photos), avec son script plan par plan, ses textes et à qui il parle. Les pubs respectent les règles des plateformes ; aucune promesse que les faits ne prouvent pas.${formats.formats ? ' Les formats qui marchent dans ce secteur (étudiés sur un compte de référence, à reprendre en FORMAT seulement, jamais en copiant ses mots, ses images ou ses produits) : ' + JSON.stringify(X.tableau(formats.formats).map((f) => ({ nom: f.nom, structure: f.structure, accroche: f.accroche }))) : ''}
La tour a fixé le budget de test et les règles pour couper ou monter selon la marge : ${JSON.stringify(regles)}.${texteExclues(u)}`;
  const prompt = ['La maison : ' + (m.source || {}).secteur, 'Marque : ' + X.marque(m), 'Études : ' + X.etudes(m), 'Collections : ' + JSON.stringify(cols.map((x) => ({ nom: x.nom, texte: x.texte }))), 'Compositions : ' + JSON.stringify(compos.map((x) => ({ nom: x.nom, idee: x.idee }))), 'Pièces : ' + JSON.stringify(ps.slice(0, 20).map((p) => ({ nom: X.obj(p.contenu).titre_produit || p.nom, prix: X.obj(p.offre).prix || null })))].join('\n\n');
  const r = await X.appel(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL_SOCIAL, maxTokens: 6500 });
  const s = r.s;
  return {
    dossier: {
      maison: true, strategie: X.propre(s.strategie, 700), regles, boost, exclues: X.tableau(u.exclues), sans_pub: !!u.sans_pub,
      angles: X.tableau(s.angles).filter((a) => a && a.nom).slice(0, 6).map((a) => ({ nom: X.propre(a.nom, 60), accroche: X.propre(a.accroche, 120), probleme: X.propre(a.probleme, 200), promesse: X.propre(a.promesse, 200), preuve: X.propre(a.preuve, 200), format: X.choix(a.format, FORMATS, 'demonstration'), script: X.liste(a.script, 8), texte: X.propre(a.texte, 300), titre: X.propre(a.titre, 60), appel: X.propre(a.appel, 60), cible: X.propre(a.cible, 200) })),
      audiences: X.tableau(s.audiences).filter((a) => a && a.nom).slice(0, 6).map((a) => ({ nom: X.propre(a.nom, 60), plateforme: X.choix(a.plateforme, ['meta', 'tiktok'], 'meta'), ciblage: X.propre(a.ciblage, 300) })),
      tests: X.liste(s.tests, 8), createurs: X.liste(s.createurs, 6), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Margaux : le rapport de lancement ── */
const OUTIL_RAPPORT = {
  name: 'rapport', description: 'Rend le rapport de la directrice.',
  input_schema: { type: 'object', required: ['resume', 'etat', 'decisions', 'risques', 'plan'], properties: {
    resume: { type: 'string', description: 'Six lignes au plus : où on en est, ce qui compte, la prochaine décision.' },
    etat: { type: 'array', items: { type: 'object', properties: { pole: S, statut: { type: 'string', enum: ['pret', 'a_faire', 'risque'] }, detail: S } } },
    decisions: { type: 'array', items: { type: 'object', properties: { decision: S, pourquoi: S, qui: { type: 'string', enum: ['louis', 'equipe'] } } } },
    risques: { type: 'array', items: { type: 'object', properties: { risque: S, impact: { type: 'integer', minimum: 1, maximum: 5 }, parade: S } } },
    plan: { type: 'array', description: 'Quatre semaines.', items: { type: 'object', properties: { semaine: { type: 'integer', minimum: 1, maximum: 4 }, objectif: S, actions: L } } },
    kpi: { type: 'array', items: { type: 'object', properties: { nom: S, cible: S, frequence: S } } } } }
};
async function rapport(db, c, b, extra) {
  const d = b.dossier || {};
  const resume = {
    produit: (b.produit || {}).nom_generique, marque: (b.marque || {}).nom, statut: b.statut, ventes_ouvertes: !!(b.reglages || {}).ventes, prix: (b.offre || {}).prix,
    economie: (b.offre || {}).economie ? { marge: b.offre.economie.unite.marge, cpa_max: b.offre.economie.unite.cpa_max, roas_seuil: b.offre.economie.unite.roas_seuil, verdict: b.offre.economie.verdict, prix_rentable: b.offre.economie.prix_rentable_moyen } : null,
    fournisseur: (b.produit || {}).fournisseur || null, marche: d.marche ? { verdict: d.marche.verdict, niche: d.marche.niche_recommandee, demande: d.marche.demande } : null,
    concurrence: d.analyse ? { angle: d.analyse.angle_differenciant, prix_conseille: d.analyse.prix_conseille, menaces: d.analyse.menaces } : null,
    seo: d.audit ? { score: d.audit.score, a_corriger: X.tableau(d.audit.checks).filter((x) => !x.ok).map((x) => x.conseil) } : null,
    controle: b.controle ? { note: b.controle.note, alertes: b.controle.alertes } : null, google: d.pub_google ? { budget: d.pub_google.budget_jour, cpa_cible: d.pub_google.cpa_cible } : null, social: d.pub_social ? { regles: d.pub_social.regles, angles: X.tableau(d.pub_social.angles).map((a) => a.nom) } : null,
    audience: (extra || {}).stats || null, commandes: (extra || {}).commandes || null
  };
  const system = `Tu es Margaux, directrice générale de la marque. Tu lis le travail de toute l'équipe et tu écris le rapport que Louis lit en deux minutes : où on en est, ce qui est prêt, ce qui bloque, les risques chiffrés, les décisions à prendre (et qui les prend), et le plan des quatre prochaines semaines avec des objectifs mesurables.
Tu es franche : si les chiffres disent que la boutique perd de l'argent à ce prix, tu le dis en premier et tu proposes la décision. Tu t'appuies seulement sur les faits du dossier. Français, sans tiret long, sans jargon inutile.`;
  const r = await X.appel(db, c, { usage: 'ecrire', system, prompt: 'Dossier : ' + JSON.stringify(resume), outil: OUTIL_RAPPORT, maxTokens: 3500 });
  const s = r.s;
  return {
    dossier: {
      resume: X.propre(s.resume, 900), etat: X.tableau(s.etat).filter((x) => x && x.pole).slice(0, 10).map((x) => ({ pole: X.propre(x.pole, 40), statut: X.choix(x.statut, ['pret', 'a_faire', 'risque'], 'a_faire'), detail: X.propre(x.detail, 240) })),
      decisions: X.tableau(s.decisions).filter((x) => x && x.decision).slice(0, 6).map((x) => ({ decision: X.propre(x.decision, 200), pourquoi: X.propre(x.pourquoi, 240), qui: X.choix(x.qui, ['louis', 'equipe'], 'louis') })),
      risques: X.tableau(s.risques).filter((x) => x && x.risque).slice(0, 6).map((x) => ({ risque: X.propre(x.risque, 200), impact: X.entier(x.impact, 1, 5, 3), parade: X.propre(x.parade, 240) })),
      plan: X.tableau(s.plan).filter((x) => x && x.objectif).slice(0, 4).map((x) => ({ semaine: X.entier(x.semaine, 1, 4, 1), objectif: X.propre(x.objectif, 200), actions: X.liste(x.actions, 6) })),
      kpi: X.tableau(s.kpi).filter((x) => x && x.nom).slice(0, 8).map((x) => ({ nom: X.propre(x.nom, 60), cible: X.propre(x.cible, 60), frequence: X.propre(x.frequence, 40) })), le: new Date().toISOString()
    }, cout: r.cout
  };
}

module.exports = { avertissement, piecesPub, ETIQUETTES_FLUX, uniteMaison, googleAdsMaison, csvEditorMaison, socialMaison, OUTIL_GOOGLE_MAISON, googleAds, csvEditor, social, rapport, OUTIL_GOOGLE, OUTIL_SOCIAL, OUTIL_RAPPORT };
