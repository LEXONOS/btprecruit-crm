// Le pôle études : Camille (le marché et la niche), Victor (la veille puis l'analyse des concurrents), Chloé (la voix
// du client). Ils cherchent sur le web, lisent les pages des concurrents (le code les ouvre et en tire prix, notes,
// garanties, livraison), citent leurs sources, et rendent des études que toute l'équipe utilise ensuite.
'use strict';
const X = require('./commun');
const O = require('../outils');

const src = { type: 'array', items: { type: 'object', properties: { titre: { type: 'string' }, url: { type: 'string' } } } };
const S = { type: 'string' };
const L = { type: 'array', items: S };

/* ── Camille : le marché et la niche ── */
const CANAUX = ['tiktok', 'meta', 'google_search', 'google_shopping', 'pinterest', 'youtube', 'influence', 'seo', 'marketplace'];
const OUTIL_MARCHE = {
  name: 'etude_marche', description: 'Rend l\'étude de marché et le choix de la niche.',
  input_schema: {
    type: 'object', required: ['synthese', 'demande', 'niches', 'niche_recommandee', 'raison_niche', 'prix_marche', 'canaux', 'verdict', 'sources'],
    properties: {
      synthese: { type: 'string', description: 'Ce qu\'il faut retenir, en quatre phrases.' },
      chiffres: { type: 'array', description: 'Les chiffres clés trouvés (taille du marché, nombre d\'acheteurs, croissance, recherches...), chacun avec sa source.', items: { type: 'object', required: ['libelle', 'valeur'], properties: { libelle: S, valeur: S, source: S, estimation: { type: 'boolean' } } } },
      demande: { type: 'object', required: ['niveau', 'tendance'], properties: { niveau: { type: 'string', enum: ['faible', 'moyenne', 'forte'] }, tendance: { type: 'string', enum: ['baisse', 'stable', 'hausse'] }, saisonnalite: S, mois_forts: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 12 } }, signaux: L } },
      niches: { type: 'array', description: 'Trois à cinq niches où vendre ce produit : un groupe de clients précis avec un besoin précis, pas une catégorie.', items: { type: 'object', required: ['nom', 'client', 'pourquoi', 'score'], properties: {
        nom: S, client: S, besoin: S, taille: { type: 'string', enum: ['petite', 'moyenne', 'large'] }, concurrence: { type: 'integer', minimum: 1, maximum: 5 },
        prix_accepte_min: { type: 'number' }, prix_accepte_max: { type: 'number' }, canal: { type: 'string', enum: CANAUX }, pourquoi: S, score: { type: 'integer', minimum: 1, maximum: 10 } } } },
      niche_recommandee: { type: 'string', description: 'Le nom exact d\'une des niches.' }, raison_niche: S,
      prix_marche: { type: 'object', properties: { bas: { type: 'number' }, median: { type: 'number' }, haut: { type: 'number' }, observations: S } },
      canaux: { type: 'array', items: { type: 'object', required: ['canal', 'pertinence'], properties: { canal: { type: 'string', enum: CANAUX }, pertinence: { type: 'integer', minimum: 1, maximum: 5 }, pourquoi: S } } },
      tendances: L, risques: L, opportunites: L,
      verdict: { type: 'object', required: ['note', 'go', 'raison'], properties: { note: { type: 'number', minimum: 0, maximum: 10 }, go: { type: 'boolean' }, raison: S } },
      sources: src
    }
  }
};
async function marche(db, c, b) {
  const system = `Tu es Camille, la responsable des études de marché d'une marque e-commerce française. Ton travail décide si on lance et OÙ on se place.
Tu mesures la demande (recherches, ventes visibles sur Amazon.fr et les marketplaces, tendances TikTok et Instagram, saisonnalité), les prix pratiqués en France, et surtout tu trouves la NICHE : on ne vend pas « une lampe » à tout le monde, on vend « la lampe des lecteurs du soir qui partagent leur chambre ». Une bonne niche a un client précis, une douleur forte, un vocabulaire à elle, des endroits où la trouver, et accepte un prix rentable.
Tu notes chaque niche (taille, concurrence, prix accepté, canal) et tu en recommandes une. Ton verdict est franc : si le marché est saturé ou trop bas de gamme, tu le dis.
${X.METHODE}`;
  const prompt = ['Produit : ' + X.produit(b), 'Ce qu\'on sait déjà : ' + X.etudes(b), (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_MARCHE, recherches: 4, maxTokens: 5000 });
  const s = r.s, d = X.obj(s.demande), p = X.obj(s.prix_marche), v = X.obj(s.verdict);
  const niches = X.tableau(s.niches).filter((n) => n && n.nom).slice(0, 5).map((n) => ({ nom: X.propre(n.nom, 80), client: X.propre(n.client, 200), besoin: X.propre(n.besoin, 200), taille: X.choix(n.taille, ['petite', 'moyenne', 'large'], 'moyenne'), concurrence: X.entier(n.concurrence, 1, 5, 3),
    prix_accepte: { min: X.nombre(n.prix_accepte_min, 0, 5000, null), max: X.nombre(n.prix_accepte_max, 0, 5000, null) }, canal: X.choix(n.canal, CANAUX, 'meta'), pourquoi: X.propre(n.pourquoi, 300), score: X.entier(n.score, 1, 10, 5) }));
  const nom = X.propre(s.niche_recommandee, 80);
  return {
    dossier: {
      synthese: X.propre(s.synthese, 900), chiffres: X.tableau(s.chiffres).filter((x) => x && x.libelle && x.valeur).slice(0, 10).map((x) => ({ libelle: X.propre(x.libelle, 120), valeur: X.propre(x.valeur, 80), source: X.lienSur(x.source), estimation: !!x.estimation })),
      demande: { niveau: X.choix(d.niveau, ['faible', 'moyenne', 'forte'], 'moyenne'), tendance: X.choix(d.tendance, ['baisse', 'stable', 'hausse'], 'stable'), saisonnalite: X.propre(d.saisonnalite, 300), mois_forts: X.tableau(d.mois_forts).map(Number).filter((m) => m >= 1 && m <= 12).slice(0, 12), signaux: X.liste(d.signaux, 6) },
      niches, niche_recommandee: niches.some((n) => n.nom === nom) ? nom : (niches.slice().sort((a, b2) => b2.score - a.score)[0] || {}).nom || nom, raison_niche: X.propre(s.raison_niche, 400),
      prix_marche: { bas: X.nombre(p.bas, 0, 5000, null), median: X.nombre(p.median, 0, 5000, null), haut: X.nombre(p.haut, 0, 5000, null), observations: X.propre(p.observations, 400) },
      canaux: X.tableau(s.canaux).filter((x) => x && CANAUX.indexOf(x.canal) >= 0).slice(0, 8).map((x) => ({ canal: x.canal, pertinence: X.entier(x.pertinence, 1, 5, 3), pourquoi: X.propre(x.pourquoi, 200) })).sort((a, b2) => b2.pertinence - a.pertinence),
      tendances: X.liste(s.tendances, 6), risques: X.liste(s.risques, 6), opportunites: X.liste(s.opportunites, 6),
      verdict: { note: Math.round(X.nombre(v.note, 0, 10, 5) * 10) / 10, go: v.go !== false, raison: X.propre(v.raison, 400) }, sources: X.sources(s.sources), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Victor : la veille (trouver les concurrents), puis l'analyse ── */
const TYPES = ['marque', 'marketplace', 'grande_distribution', 'dropshipping', 'autre'];
const OUTIL_VEILLE = {
  name: 'veille', description: 'Rend la liste des concurrents à étudier.',
  input_schema: { type: 'object', required: ['concurrents'], properties: {
    concurrents: { type: 'array', description: 'Quatre à huit pages produits de concurrents qui vendent ce produit (ou son équivalent direct) en France.', items: { type: 'object', required: ['nom', 'url', 'type'], properties: { nom: S, url: { type: 'string', description: 'adresse https de la PAGE PRODUIT' }, type: { type: 'string', enum: TYPES }, pourquoi: S } } },
    requetes: L, sources: src } }
};
async function veille(db, c, b) {
  const system = `Tu es Victor, responsable de la veille concurrentielle. Tu trouves qui vend déjà ce produit en France et à quel prix : les marques en direct (leur propre site), les boutiques de dropshipping, Amazon.fr et les marketplaces, la grande distribution.
Tu rends l'adresse de la PAGE PRODUIT de chacun (pas la page d'accueil), en privilégiant ceux qui vendent vraiment (publicités actives, avis nombreux, présence sur TikTok ou Instagram).
${X.METHODE}`;
  const prompt = ['Produit : ' + X.produit(b), 'Étude de marché : ' + X.etudes(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_VEILLE, recherches: 4, maxTokens: 2500 });
  const vus = new Set();
  const liste = X.tableau(r.s.concurrents).map((x) => ({ nom: X.propre((x || {}).nom, 80), url: X.lienSur((x || {}).url), type: X.choix((x || {}).type, TYPES, 'autre'), pourquoi: X.propre((x || {}).pourquoi, 200) })).filter((x) => x.nom && x.url && !vus.has(x.url) && vus.add(x.url)).slice(0, 8);
  const pages = await O.lirePages(liste.map((x) => x.url), 8).catch(() => []);
  const out = liste.map((x) => {
    const p = pages.find((y) => y.url === x.url) || {};
    return Object.assign({}, x, { lue: !!p.lue, prix: p.prix != null ? p.prix : null, devise: p.devise || null, note: p.note || null, avis: p.avis || null, titre: p.titre || '', description: p.description || '', livraison: p.livraison || null, retours: p.retours || null, garantie: p.garantie || null, extrait: X.propre(p.texte, 1500), erreur: p.lue ? null : (p.erreur || null) });
  });
  return { dossier: { liste: out, lues: out.filter((x) => x.lue).length, requetes: X.liste(r.s.requetes, 6), sources: X.sources(r.s.sources), le: new Date().toISOString() }, cout: r.cout };
}
const OUTIL_ANALYSE = {
  name: 'analyse_concurrence', description: 'Rend l\'analyse des concurrents et la place à prendre.',
  input_schema: { type: 'object', required: ['tableau', 'failles', 'angle_differenciant', 'prix_conseille', 'axe', 'positions', 'nous'], properties: {
    tableau: { type: 'array', items: { type: 'object', required: ['nom'], properties: { nom: S, promesse: S, offre: S, forces: L, faiblesses: L, preuve_sociale: S, note: { type: 'integer', minimum: 1, maximum: 10 } } } },
    axe: { type: 'object', description: 'L\'axe vertical de la carte de positionnement (l\'axe horizontal est le prix).', properties: { nom: S, bas: S, haut: S } },
    positions: { type: 'array', items: { type: 'object', properties: { nom: S, y: { type: 'number', minimum: 0, maximum: 10 } } } },
    nous: { type: 'object', properties: { y: { type: 'number', minimum: 0, maximum: 10 }, lecture: S } },
    failles: { type: 'array', items: S, description: 'Ce que personne ne fait bien, et que les clients reprochent.' },
    angle_differenciant: S, prix_conseille: { type: 'object', properties: { min: { type: 'number' }, max: { type: 'number' }, raison: S } },
    a_reprendre: L, a_eviter: L, menaces: L } }
};
async function analyse(db, c, b) {
  const v = X.obj((b.dossier || {}).concurrents);
  const system = `Tu es Victor, et tu analyses ce que tu as relevé chez les concurrents (pages lues par la tour : prix, notes, avis, livraison, retours, garanties, texte). Tu en tires la place à prendre : un angle que personne n'occupe, un prix défendable, ce qu'il faut reprendre et ce qu'il faut éviter.
Tu places chaque concurrent sur une carte (l'axe horizontal est le prix, calculé par la tour ; tu choisis l'axe vertical qui sépare le mieux le marché, par exemple « basique » à « premium perçu », ou « fonctionnel » à « émotionnel »), et tu places notre marque là où il y a de la place.
Tu ne dis rien que les pages ne montrent pas. Français, phrases courtes, sans tiret long.`;
  const prompt = ['Produit : ' + X.produit(b), 'Études : ' + X.etudes(b), 'Concurrents relevés : ' + JSON.stringify(X.tableau(v.liste).map((x) => ({ nom: x.nom, type: x.type, prix: x.prix, devise: x.devise, note: x.note, avis: x.avis, livraison: x.livraison, retours: x.retours, garantie: x.garantie, titre: x.titre, description: x.description, extrait: x.extrait ? x.extrait.slice(0, 700) : null })))].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_ANALYSE, maxTokens: 4000 });
  const s = r.s, ax = X.obj(s.axe), nous = X.obj(s.nous), pc = X.obj(s.prix_conseille);
  // la carte : le prix en X (de la tour), l'axe de Victor en Y
  const prix = X.tableau(v.liste).filter((x) => x.prix > 0 && (!x.devise || x.devise === 'EUR'));
  const pmin = Math.min.apply(null, prix.map((x) => x.prix).concat([Infinity])), pmax = Math.max.apply(null, prix.map((x) => x.prix).concat([-Infinity]));
  const xDe = (p) => (p > 0 && pmax > pmin ? Math.round(((p - pmin) / (pmax - pmin)) * 100) / 10 : 5);
  const pos = X.tableau(s.positions).filter((x) => x && x.nom).slice(0, 10).map((x) => { const cc = prix.find((y) => y.nom === x.nom); return { nom: X.propre(x.nom, 60), x: cc ? xDe(cc.prix) : null, y: X.nombre(x.y, 0, 10, 5), prix: cc ? cc.prix : null }; });
  const vise = X.nombre(pc.min, 0, 5000, 0) && X.nombre(pc.max, 0, 5000, 0) ? (Number(pc.min) + Number(pc.max)) / 2 : null;
  return {
    dossier: {
      tableau: X.tableau(s.tableau).filter((x) => x && x.nom).slice(0, 10).map((x) => ({ nom: X.propre(x.nom, 60), promesse: X.propre(x.promesse, 200), offre: X.propre(x.offre, 200), forces: X.liste(x.forces, 4), faiblesses: X.liste(x.faiblesses, 4), preuve_sociale: X.propre(x.preuve_sociale, 160), note: X.entier(x.note, 1, 10, 5), prix: (prix.find((y) => y.nom === x.nom) || {}).prix || null })),
      carte: { axe: { nom: X.propre(ax.nom, 40) || 'Positionnement', bas: X.propre(ax.bas, 30) || 'basique', haut: X.propre(ax.haut, 30) || 'premium' }, positions: pos, nous: { x: vise ? xDe(vise) : 5, y: X.nombre(nous.y, 0, 10, 7), lecture: X.propre(nous.lecture, 300) }, prix_min: Number.isFinite(pmin) ? pmin : null, prix_max: Number.isFinite(pmax) ? pmax : null },
      failles: X.liste(s.failles, 6), angle_differenciant: X.propre(s.angle_differenciant, 300), prix_conseille: { min: X.nombre(pc.min, 0, 5000, null), max: X.nombre(pc.max, 0, 5000, null), raison: X.propre(pc.raison, 300) },
      a_reprendre: X.liste(s.a_reprendre, 6), a_eviter: X.liste(s.a_eviter, 6), menaces: X.liste(s.menaces, 5), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Chloé : la voix du client ── */
const OUTIL_VOIX = {
  name: 'voix_client', description: 'Rend ce que disent et vivent les clients.',
  input_schema: { type: 'object', required: ['personas', 'douleurs', 'desirs', 'objections', 'vocabulaire', 'sources'], properties: {
    personas: { type: 'array', description: 'Deux ou trois clients types de la niche.', items: { type: 'object', required: ['nom', 'situation', 'declencheur', 'frein'], properties: { nom: { type: 'string', description: 'un prénom et une étiquette, ex. « Claire, la lectrice du soir »' }, age: S, situation: S, declencheur: { type: 'string', description: 'ce qui la fait acheter maintenant' }, frein: S, ou: { type: 'string', description: 'où on la trouve (réseaux, forums, recherches)' }, phrase_type: { type: 'string', description: 'une phrase qu\'elle pourrait dire, dans ses mots (illustrative)' } } } },
    douleurs: { type: 'array', items: { type: 'object', required: ['texte', 'intensite'], properties: { texte: S, intensite: { type: 'integer', minimum: 1, maximum: 5 } } } },
    desirs: L, objections: { type: 'array', items: { type: 'object', properties: { objection: S, reponse: S } } },
    plaintes_concurrents: { type: 'array', items: S, description: 'Les reproches qui reviennent dans les avis sur les produits existants (reformulés).' },
    questions: { type: 'array', items: S, description: 'Les questions que les gens posent avant d\'acheter.' },
    vocabulaire: { type: 'array', items: S, description: 'Les mots et expressions des clients (pour les textes, le SEO et les pubs).' },
    moments: { type: 'array', items: S, description: 'Les moments de l\'année ou de la vie où ils achètent.' }, sources: src } }
};
async function voixClient(db, c, b) {
  const system = `Tu es Chloé, responsable de la voix du client. Tu lis ce que les vrais acheteurs écrivent : avis sur Amazon.fr et les marketplaces, forums, Reddit, commentaires TikTok et YouTube, questions posées. Tu en tires les douleurs, les désirs, les objections, les reproches faits aux produits existants et les mots exacts des clients.
Les reproches et les mots sont reformulés fidèlement (jamais recopiés mot pour mot en longues phrases). Les personas sont des portraits types construits à partir de ce que tu as lu, pas des personnes réelles.
${X.METHODE}`;
  const prompt = ['Produit : ' + X.produit(b), 'Études : ' + X.etudes(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_VOIX, recherches: 4, maxTokens: 4000 });
  const s = r.s;
  return {
    dossier: {
      personas: X.tableau(s.personas).filter((p) => p && p.nom).slice(0, 3).map((p) => ({ nom: X.propre(p.nom, 80), age: X.propre(p.age, 30), situation: X.propre(p.situation, 240), declencheur: X.propre(p.declencheur, 200), frein: X.propre(p.frein, 200), ou: X.propre(p.ou, 200), phrase_type: X.propre(p.phrase_type, 200) })),
      douleurs: X.tableau(s.douleurs).filter((x) => x && x.texte).slice(0, 8).map((x) => ({ texte: X.propre(x.texte, 200), intensite: X.entier(x.intensite, 1, 5, 3) })).sort((a, b2) => b2.intensite - a.intensite),
      desirs: X.liste(s.desirs, 8), objections: X.tableau(s.objections).filter((x) => x && x.objection).slice(0, 6).map((x) => ({ objection: X.propre(x.objection, 160), reponse: X.propre(x.reponse, 300) })),
      plaintes_concurrents: X.liste(s.plaintes_concurrents, 8), questions: X.liste(s.questions, 10), vocabulaire: X.liste(s.vocabulaire, 20), moments: X.liste(s.moments, 6), sources: X.sources(s.sources), le: new Date().toISOString()
    }, cout: r.cout
  };
}

module.exports = { marche, veille, analyse, voixClient, OUTIL_MARCHE, OUTIL_VEILLE, OUTIL_ANALYSE, OUTIL_VOIX, CANAUX };
