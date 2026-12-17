// Le pôle croissance et la direction : Max (Google Ads : recherche et Shopping, prêt à importer dans Google Ads Editor,
// campagnes en pause), Zoé (Meta et TikTok : angles, accroches, scripts, tests, règles pour couper ou monter calculées
// sur la marge), Margaux (le rapport de lancement : où on en est, les risques, les décisions, le plan à 30 jours).
// Les budgets et les seuils viennent des calculs du code (lib/comptoir/economie.js), pas de l'IA.
'use strict';
const X = require('./commun');
const E = require('../economie');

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
      strategie: X.propre(s.strategie, 700), budget_jour: budget, cpa_cible: cpaCible, cpa_max: u.cpa_max, roas_seuil: u.roas_seuil, groupes, negatifs: X.liste(s.negatifs, 40).map((x) => x.toLowerCase()),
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
      strategie: X.propre(s.strategie, 700), regles,
      angles: X.tableau(s.angles).filter((a) => a && a.nom).slice(0, 6).map((a) => ({ nom: X.propre(a.nom, 60), accroche: X.propre(a.accroche, 120), probleme: X.propre(a.probleme, 200), promesse: X.propre(a.promesse, 200), preuve: X.propre(a.preuve, 200), format: X.choix(a.format, FORMATS, 'ugc'), script: X.liste(a.script, 8), texte: X.propre(a.texte, 400), titre: X.propre(a.titre, 40), appel: X.propre(a.appel, 60), cible: X.propre(a.cible, 120) })),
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

module.exports = { googleAds, csvEditor, social, rapport, OUTIL_GOOGLE, OUTIL_SOCIAL, OUTIL_RAPPORT };
