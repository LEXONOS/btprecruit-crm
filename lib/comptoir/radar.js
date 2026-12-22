// Le radar d'Inès : la chasse aux produits gagnants. Louis donne un thème (ou rien), un prix visé, son budget de pub ;
// Inès cherche sur le web ce qui se vend et monte en ce moment (TikTok, Amazon.fr, AliExpress, Google, Pinterest,
// financements participatifs), propose huit à dix produits avec la niche à construire autour de chacun, et la tour
// calcule pour chacun l'économie complète (coût rendu, marge, coût par vente maximum, ROAS de rentabilité, scénarios de
// pub) et un score sur 100 dont le détail est montré. Avec la clé CJ, les trois meilleurs ont leur vrai prix fournisseur.
// « Lancer la boutique » passe le produit, sa niche et son angle à l'équipe, qui fabrique tout.
//
// Depuis le 18 décembre 2026, le pouls des 30 derniers jours (pouls.js, comme last30days) : avec la clé ScrapeCreators,
// Inès part des vidéos TikTok du mois qui circulent vraiment, puis chaque produit est mesuré (vidéos et vues TikTok, pubs
// Meta actives en France, ventes TikTok Shop) et la tour remplace ses notes de demande, de tendance et de concurrence par
// des notes calculées. Les notes d'Inès restent visibles, marquées « estimées ».
//
// Depuis le 21 décembre 2026, le bureau des tendances (Louis : « une équipe qui trouve les objets avec le plus de demande,
// une qui crée une demande sur des niches précises, une qui trouve des marchés un peu niche, pas connus ») : trois
// cellules, le même calcul derrière. Inès, la demande qui existe (ce qui se vend et monte). Jade, les niches cachées :
// des communautés passionnées (un métier, une passion, une situation de vie) que personne ne sert bien, leurs lieux,
// leurs mots, le produit qui leur manque. Oscar, la demande à créer : des produits dont l'envie n'existe pas encore mais
// naît d'une idée (un effet qui se voit, un rituel nouveau, un usage détourné), avec le concept qui la crée.
'use strict';
const crypto = require('crypto');
const X = require('./equipe/commun');
const E = require('./economie');
const CJ = require('./cj');
const P = require('./pouls');
const { court, parallele } = require('../util');

const iso = () => new Date().toISOString();
const S = { type: 'string' };
const OUTIL = {
  name: 'radar', description: 'Rend les produits repérés, avec leurs faits et leur niche.',
  input_schema: { type: 'object', required: ['produits', 'tendances', 'methode'], properties: {
    produits: { type: 'array', description: 'Cinq à sept produits différents, du plus prometteur au moins prometteur. Chaque champ tient en une ou deux phrases : la tour calcule le reste.', items: { type: 'object', required: ['nom', 'niche', 'probleme', 'pourquoi', 'demande', 'tendance', 'concurrence', 'demonstrable', 'risque', 'prix_conseille', 'cout_achat_eur', 'entrepot', 'angle', 'mots_cles_en', 'preuves'], properties: {
      nom: { type: 'string', description: 'nom générique en français' }, niche: { type: 'string', description: 'la niche à construire autour (un client précis avec un besoin précis)' }, description: { type: 'string', description: 'une phrase' },
      probleme: { type: 'string', description: 'le problème réglé ou le désir comblé' }, pourquoi: { type: 'array', items: S, description: 'trois raisons concrètes et courtes qui font vendre' }, public: S,
      preuves: { type: 'array', items: S, description: 'deux ou trois signes de traction vus (commandes, vues, recherches en hausse, ruptures), chacun daté et sourcé, une phrase chacun' },
      demande: { type: 'integer', minimum: 1, maximum: 5 }, tendance: { type: 'string', enum: ['baisse', 'stable', 'hausse'] }, concurrence: { type: 'integer', minimum: 1, maximum: 5, description: '5 = très saturé' },
      demonstrable: { type: 'integer', minimum: 1, maximum: 5, description: '5 = l\'effet se voit en trois secondes de vidéo' }, risque: { type: 'integer', minimum: 1, maximum: 5, description: '5 = très risqué (casse, tailles, réglementation, contrefaçon)' },
      risques: { type: 'array', items: S, description: 'deux ou trois, courts' }, prix_marche_bas: { type: 'number' }, prix_marche_haut: { type: 'number' }, prix_conseille: { type: 'number' },
      cout_achat_eur: { type: 'number', description: 'prix d\'une unité chez le fournisseur, en euros, vu sur une page' }, port_eur: { type: 'number', description: 'port vers la France, -1 si inconnu' }, entrepot: { type: 'string', enum: ['chine', 'ue'] },
      saisonnalite: S, angle: { type: 'string', description: 'l\'angle de vente pour cette niche' }, strategie: { type: 'string', description: 'l\'offre et la stratégie (lots, canal, contenu) en deux phrases' },
      structure_site: { type: 'array', items: S, description: 'les cinq sections au plus de la page qui vendra ce produit, dans l\'ordre, quelques mots chacune' }, idees_pub: { type: 'array', items: S, description: 'trois idées de vidéos, une phrase chacune' },
      mots_cles_en: { type: 'string', description: 'mots-clés anglais pour le trouver chez les fournisseurs' }, lien_fournisseur: { type: 'string', description: 'adresse https d\'une offre fournisseur vue, ou vide' },
      communaute: { type: 'object', description: 'la communauté visée (niches cachées) : son nom, où elle se retrouve, sa taille estimée et sourcée, ce qui lui manque', properties: { nom: S, lieux: { type: 'array', items: S }, taille: S, manque: S } },
      concept: { type: 'object', description: 'la demande à créer : l\'idée en une phrase, la série de contenus qui crée l\'envie, le coup de lancement', properties: { idee: S, serie: S, coup: S } },
      sources: { type: 'array', description: 'trois ou quatre pages réellement ouvertes', items: { type: 'object', properties: { titre: S, url: S } } } } } },
    tendances: { type: 'array', items: S, description: 'Les grandes tendances observées en ce moment.' }, methode: { type: 'string', description: 'Où tu as cherché, en deux phrases.' } } }
};

function demandePropre(e) {
  e = e || {};
  return { theme: court(String(e.theme || '').trim(), 200), prix_min: X.nombre(e.prix_min, 0, 1000, null), prix_max: X.nombre(e.prix_max, 0, 2000, null), budget: X.nombre(e.budget, 0, 10000, 20), exclure: court(String(e.exclure || '').trim(), 300), nombre: X.entier(e.nombre, 4, 8, 6),
    cellule: X.choix(e.cellule, Object.keys(CELLULES), 'demande') };
}
// Les trois cellules du bureau des tendances : qui cherche, et comment
const CELLULES = {
  demande: { agent: 'ines', nom: 'La demande qui existe' },
  niches: { agent: 'jade', nom: 'Les niches cachées' },
  creer: { agent: 'oscar', nom: 'La demande à créer' }
};
function systemeDe(cellule) {
  const commun = `Un produit pour une marque d'un seul produit : il règle un problème vécu ou crée un désir immédiat ; on ne le trouve pas (ou mal) en magasin ; sa valeur perçue vaut au moins trois fois son coût ; il est léger, solide, sans taille à choisir ; il n'est ni dangereux, ni réglementé (pas de cosmétique, de médicament, de batterie seule, d'arme), ni une contrefaçon. Il existe chez les fournisseurs de dropshipping (AliExpress, CJ, 1688) : donne les mots-clés anglais pour l'y trouver, et le prix fournisseur vu sur une page.
Pour chaque produit, tu construis la NICHE : on ne vend pas un objet à tout le monde, on crée une petite marque pour un client précis, avec son vocabulaire, ses lieux et ses pubs.`;
  if (cellule === 'niches') return `Tu es Jade, chasseuse de niches cachées pour l'e-commerce en France. Tu ne cherches pas ce qui est viral (tout le monde le copie déjà) : tu cherches des communautés passionnées ou contraintes que personne ne sert bien. Un métier (les infirmières de nuit, les boulangers, les déménageurs), une passion (les aquariophiles, la reliure, le cyclisme gravel, les plantes carnivores), une situation de vie (les parents de jumeaux, les gauchers, les télétravailleurs en studio, les propriétaires de lévriers). Leur besoin est intense, ils dépensent pour leur passion, ils se retrouvent dans des lieux précis (forums, groupes Facebook, sous-forums Reddit, chaînes YouTube, salons) et les marques qui leur parlent vraiment sont rares.
Tu lis ces lieux : les questions qui reviennent, les plaintes sur les produits actuels (avis 1 à 3 étoiles sur Amazon), les bricolages maison qui trahissent un manque. Pour chaque produit, tu remplis la communauté (son nom, où elle se retrouve, sa taille estimée avec la source, ce qui lui manque) et tu notes la concurrence avec honnêteté (une niche cachée a peu de vendeurs dédiés). Tes preuves sont des fils de discussion, des groupes et leurs membres, des recherches, datés et sourcés.
${commun}
${X.METHODE}`;
  if (cellule === 'creer') return `Tu es Oscar, directeur de création. Tu cherches des produits dont la demande n'existe pas encore, ou à peine, mais peut se CRÉER par le contenu : un effet qui se voit en trois secondes de vidéo, un rituel nouveau à installer (le soir, le matin, le week-end), un usage détourné qui surprend, une esthétique ou une tendance culturelle naissante (un mot, une saison, une habitude qui monte). Tu regardes ce qui commence à circuler (TikTok Creative Center, Pinterest Predicts, les formats qui montent) et les catégories endormies qu'une idée peut réveiller.
Pour chaque produit, tu rends le concept qui crée l'envie : l'idée en une phrase (qu'un client répète à un ami), la série de contenus qui la fait vivre (un format qui revient), et un coup de lancement de moins de 300 euros. La demande actuelle peut être faible : dis-le, et explique comment la créer. Aucune promesse que le produit ne tient pas.
${commun}
${X.METHODE}`;
  return null;
}
async function creer(db, c, e) {
  const d = demandePropre(e);
  const ouvertes = await db.count('hq_comptoir_idees', { eq: { createur_id: c.id }, in: { statut: ['attente', 'en_cours'] } }).catch(() => 0);
  if (ouvertes >= 2) return { erreur: 'Deux recherches tournent déjà : attends qu\'elles finissent.' };
  return { idee: (await db.insert('hq_comptoir_idees', { createur_id: c.id, statut: 'attente', demande: d, resultat: {} }))[0] };
}

// L'économie et le score d'un produit du radar
function chiffrer(p, o) {
  const horsUe = p.entrepot !== 'ue';
  const base = { prix: p.prix, achat: p.achat, port: p.port != null ? p.port : (horsUe ? 3.5 : 4.9), hors_ue: horsUe, assujetti: !!o.assujetti };
  const b = E.bilan(base, { budget_jour: o.budget || 20 });
  return { economie: b, score: E.score(p, b.unite) };
}
async function avancer(db, c, idee, opts) {
  opts = opts || {};
  if (!idee || ['attente', 'en_cours', 'erreur'].indexOf(idee.statut) < 0) return { idee, avance: false };
  if (idee.statut === 'erreur' && !opts.forcer) return { idee, avance: false };
  if (idee.statut === 'en_cours' && Date.now() - Date.parse(idee.updated_at) < 5 * 60000) return { idee, avance: false };
  const R = require('../runtime');
  const jeton = crypto.randomBytes(6).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:radar:' + idee.id, 290, jeton))) return { idee, avance: false };
  const debut = Date.now();
  try {
    await db.update('hq_comptoir_idees', { statut: 'en_cours', erreur: null, updated_at: iso() }, { eq: { id: idee.id } });
    const d = demandePropre(idee.demande);
    // le pouls : d'abord la veille (les vidéos du mois les plus vues sur le thème), qu'Inès lira comme des données
    const pouls = { branche: P.branche(c), credits: 0, restants: null, erreur: null, veille: [], mesures: 0 };
    const cleP = pouls.branche ? P.cleDe(c) : null;
    if (cleP) { try { pouls.veille = await P.veille(cleP, d.theme, pouls); } catch (e) { pouls.erreur = court(e.message, 200); if (e.code === 'credits' || e.code === 'cle') pouls.arret = true; } }
    const vendeur = await require('./publication').vendeurDe(db, c);
    const assujetti = (vendeur || {}).tva === 'assujetti';
    const recents = (await db.select('hq_boutiques', { eq: { createur_id: c.id }, order: ['created_at.desc'], limit: 20, select: 'nom,produit' }).catch(() => [])).map((x) => ((x.produit || {}).nom_generique || x.nom)).filter(Boolean);
    const system = systemeDe(d.cellule) || `Tu es Inès, chasseuse de produits gagnants pour l'e-commerce en France. Tu cherches ce qui se vend et monte EN CE MOMENT : TikTok (#tiktokmademebuyit, TikTok Creative Center), Amazon.fr (meilleures ventes, meilleures progressions), AliExpress (produits aux commandes qui explosent), Google (tendances de recherche), Pinterest, Kickstarter et Ulule, Reddit.
Un produit gagnant pour une marque d'un seul produit : il règle un problème vécu ou crée un désir immédiat ; son effet se voit en trois secondes de vidéo ; on ne le trouve pas (ou mal) en magasin ; sa valeur perçue vaut au moins trois fois son coût ; il est léger, solide, sans taille à choisir ; il n'est ni réglementé lourdement (médical, cosmétique, jouet, électrique puissant) ni la copie d'une marque ; il se prête aux lots.
Pour chaque produit, tu construis la NICHE : on ne vend pas un objet à tout le monde, on crée une petite marque pour un client précis, avec son vocabulaire, ses lieux et ses pubs. Tu apportes des preuves de traction datées et sourcées, et le prix fournisseur que tu as vu sur une page (en euros). Les chiffres de rentabilité seront calculés par la tour : toi, tu apportes des faits.
${X.METHODE}`;
    const prompt = [
      d.theme ? 'Thème demandé par Louis : ' + d.theme : 'Pas de thème : cherche large, des univers différents.',
      d.prix_min || d.prix_max ? 'Prix de vente visé : ' + (d.prix_min || 0) + ' à ' + (d.prix_max || 'sans limite') + ' €.' : '',
      'Budget de pub prévu : ' + d.budget + ' € par jour.', d.exclure ? 'À exclure : ' + d.exclure : '',
      recents.length ? 'Déjà lancés ou étudiés (ne pas reproposer) : ' + recents.join(', ') : '', 'Nombre de produits : ' + d.nombre + '.',
      P.pourPrompt(pouls.veille)
    ].filter(Boolean).join('\n');
    // (la place : huit produits de vingt-cinq champs, la réflexion et quatre recherches dépassaient 20 000 jetons ; la
    // réponse arrivait coupée, la reprise ne tenait plus dans la fonction et la recherche était payée pour rien, 22 déc.
    // Six produits aux champs courts, et assez de place pour finir du premier coup)
    const r = await X.appel(db, c, { system, prompt, outil: OUTIL, recherches: 4, maxTokens: 16000 });
    let cout = r.cout;
    const t = await E.taux(db);
    let produits = X.tableau(r.s.produits).filter((p) => p && p.nom && Number(p.prix_conseille) > 0 && Number(p.cout_achat_eur) > 0).slice(0, 10).map((p) => ({
      nom: X.propre(p.nom, 90), niche: X.propre(p.niche, 160), description: X.propre(p.description, 400), probleme: X.propre(p.probleme, 240), pourquoi: X.liste(p.pourquoi, 4), public: X.propre(p.public, 200), preuves: X.liste(p.preuves, 5),
      demande: X.entier(p.demande, 1, 5, 3), tendance: X.choix(p.tendance, ['baisse', 'stable', 'hausse'], 'stable'), concurrence: X.entier(p.concurrence, 1, 5, 3), demonstrable: X.entier(p.demonstrable, 1, 5, 3), risque: X.entier(p.risque, 1, 5, 3), risques: X.liste(p.risques, 5),
      prix_marche: { bas: X.nombre(p.prix_marche_bas, 0, 5000, null), haut: X.nombre(p.prix_marche_haut, 0, 5000, null) }, prix: Math.floor(X.nombre(p.prix_conseille, 4, 2000, 29.9)) + 0.9,
      achat: Math.round(X.nombre(p.cout_achat_eur, 0.1, 2000, 5) * 100) / 100, port: Number(p.port_eur) >= 0 ? Math.round(Number(p.port_eur) * 100) / 100 : null, entrepot: X.choix(p.entrepot, ['chine', 'ue'], 'chine'),
      saisonnalite: X.propre(p.saisonnalite, 200), angle: X.propre(p.angle, 240), strategie: X.propre(p.strategie, 500), structure_site: X.liste(p.structure_site, 10), idees_pub: X.liste(p.idees_pub, 4),
      mots_cles_en: X.propre(p.mots_cles_en, 80), lien_fournisseur: X.lienSur(p.lien_fournisseur), sources: X.sources(p.sources, 6), prix_verifie: false,
      communaute: X.obj(p.communaute).nom ? { nom: X.propre(p.communaute.nom, 120), lieux: X.liste(p.communaute.lieux, 5).map((x) => X.propre(x, 120)), taille: X.propre(p.communaute.taille, 160), manque: X.propre(p.communaute.manque, 240) } : null,
      concept: X.obj(p.concept).idee ? { idee: X.propre(p.concept.idee, 240), serie: X.propre(p.concept.serie, 240), coup: X.propre(p.concept.coup, 300) } : null,
      cellule: d.cellule
    }));
    produits.forEach((p) => Object.assign(p, chiffrer(p, { assujetti, budget: d.budget })));
    // le pouls, ensuite : chaque produit mesuré sur 30 jours ; les notes mesurées remplacent celles d'Inès (gardées à côté)
    if (cleP && !pouls.arret) {
      const fin = debut + 230000;
      await parallele(produits, 3, async (p) => {
        if (pouls.arret || Date.now() > fin) return;
        try { appliquerMesure(p, await P.mesurer(cleP, p, pouls)); pouls.mesures++; }
        catch (e) { pouls.erreur = court(e.message, 200); if (e.code === 'credits' || e.code === 'cle') pouls.arret = true; }
      });
      produits.forEach((p) => Object.assign(p, chiffrer(p, { assujetti, budget: d.budget })));
    }
    produits.sort((a, b) => b.score.total - a.score.total);
    // les vrais prix CJ pour les trois premiers (si la clé est branchée)
    const cj = { branche: CJ.branche(c), erreur: null };
    if (cj.branche) {
      for (const p of produits.slice(0, 3)) {
        if (!p.mots_cles_en) continue;
        try {
          const offres = await CJ.offres(db, c, p.mots_cles_en, t.USD);
          // le moins cher RENDU en France (droit de douane et TVA d'import compris), pas le moins cher affiché
          const rendu = (x) => E.coutRendu({ achat: x.prix_unitaire, port: x.port_fr, hors_ue: x.entrepot === 'chine', assujetti }).total;
          // et un prix plausible face à l'estimation d'Inès (un écart énorme trahit un autre produit)
          const o = offres.filter((x) => !(p.cout_achat_eur > 0) || (x.prix_unitaire >= p.cout_achat_eur * 0.25 && x.prix_unitaire <= p.cout_achat_eur * 3)).sort((a, b) => rendu(a) - rendu(b))[0];
          if (o) { Object.assign(p, { achat: o.prix_unitaire, port: o.port_fr, entrepot: o.entrepot === 'chine' ? 'chine' : 'ue', prix_verifie: true, offre_cj: { nom: o.nom, url: o.url, delai_min: o.delai_min, delai_max: o.delai_max, transporteur: o.transporteur } }); Object.assign(p, chiffrer(p, { assujetti, budget: d.budget })); if (!p.lien_fournisseur) p.lien_fournisseur = o.url; }
        } catch (e) { cj.erreur = X.propre(e.message, 200); if (e.code === 'cle' || e.code === 'jeton') break; }
      }
      produits.sort((a, b) => b.score.total - a.score.total);
    }
    const resultat = { produits, tendances: X.liste(r.s.tendances, 8), methode: X.propre(r.s.methode, 400), cj, taux: { usd: t.USD, source: t.source || null }, assujetti, le: iso(),
      pouls: { branche: pouls.branche, credits: pouls.credits, cout_usd: Math.round(pouls.credits * P.PRIX_CREDIT * 1000) / 1000, restants: pouls.restants, mesures: pouls.mesures, erreur: pouls.erreur,
        veille: pouls.veille.slice(0, 8).map((x) => ({ url: x.url, texte: x.texte, vues: x.vues, le: x.le, auteur: x.auteur })) } };
    await db.update('hq_comptoir_idees', { statut: produits.length ? 'fait' : 'erreur', resultat, erreur: produits.length ? null : 'Inès n\'a rien rendu d\'exploitable : relance.', cout_usd: Math.round(((Number(idee.cout_usd) || 0) + cout) * 10000) / 10000, updated_at: iso() }, { eq: { id: idee.id } });
    return { idee: await db.one('hq_comptoir_idees', { eq: { id: idee.id } }), avance: true };
  } catch (e) {
    const CL = require('../createurs/claude');
    const passager = e instanceof CL.ErreurStudio && (e.code === 'temps' || e.code === 'surcharge');
    const essais = (Number(idee.essais) || 0) + 1;
    await db.update('hq_comptoir_idees', { statut: passager && essais < 4 ? 'attente' : 'erreur', erreur: court(e.message || String(e), 300), essais, updated_at: iso() }, { eq: { id: idee.id } });
    return { idee: await db.one('hq_comptoir_idees', { eq: { id: idee.id } }), avance: false, erreur: e.message };
  } finally {
    await R.deverrouiller(db, 'comptoir:radar:' + idee.id, jeton);
  }
}
// Les notes mesurées remplacent celles d'Inès (qui restent dans « estimation »)
function appliquerMesure(p, m) {
  p.estimation = { demande: p.demande, tendance: p.tendance, concurrence: p.concurrence };
  ['demande', 'tendance', 'concurrence'].forEach((k) => { if (m.notes[k] != null) p[k] = m.notes[k]; });
  p.mesure = m;
}
// Le brief passé à l'équipe quand Louis lance une boutique depuis le radar
function brief(p) {
  const m = p.mesure || {}, t = m.tiktok, pb = m.pubs;
  const mesure = t || pb ? 'Mesuré sur 30 jours : ' + [t ? t.videos + ' vidéos TikTok, ' + P.compact(t.vues_total) + ' vues' : '', pb ? pb.actives + ' pubs Meta actives en France dont ' + pb.qui_tiennent + ' depuis plus d\'un mois' : ''].filter(Boolean).join(' ; ') + '.' : '';
  const qui = p.cellule === 'niches' ? 'Jade (niches cachées)' : p.cellule === 'creer' ? 'Oscar (demande à créer)' : 'Inès';
  return court(['Produit repéré par ' + qui + ' : ' + p.nom + '.', 'Niche : ' + p.niche + '.', p.communaute ? 'Communauté : ' + p.communaute.nom + (p.communaute.manque ? ' (ce qui lui manque : ' + p.communaute.manque + ')' : '') + '.' : '', p.concept ? 'Idée qui crée la demande : ' + p.concept.idee + '.' : '', p.probleme ? 'Problème réglé : ' + p.probleme + '.' : '', p.angle ? 'Angle : ' + p.angle + '.' : '', 'Prix visé : ' + String(p.prix).replace('.', ',') + ' € (marge calculée ' + String(p.economie.unite.marge).replace('.', ',') + ' €).', p.strategie ? 'Stratégie : ' + p.strategie : '', mesure].filter(Boolean).join(' '), 1400);
}
async function lancer(db, c, idee, index) {
  const p = X.tableau((idee.resultat || {}).produits)[Number(index)];
  if (!p) return { erreur: 'Ce produit n\'existe plus dans cette recherche.' };
  const CH = require('./chaine');
  const r = await CH.creer(db, c, { lien: p.lien_fournisseur || '', notes: brief(p) });
  if (r.erreur) return r;
  const b = r.boutique;
  const source = Object.assign({}, b.source || {}, { radar: { idee: idee.id, index: Number(index), nom: p.nom, niche: p.niche, angle: p.angle, pourquoi: p.pourquoi, prix: p.prix, score: p.score.total, mots_cles_en: p.mots_cles_en, cellule: p.cellule || 'demande', communaute: p.communaute || null, concept: p.concept || null, pouls: P.resume(p.mesure) } });
  await db.update('hq_boutiques', { source, nom: p.nom, updated_at: iso() }, { eq: { id: b.id } });
  const res = Object.assign({}, idee.resultat);
  res.produits = X.tableau(res.produits).map((x, i) => (i === Number(index) ? Object.assign({}, x, { boutique: b.id }) : x));
  await db.update('hq_comptoir_idees', { resultat: res, updated_at: iso() }, { eq: { id: idee.id } });
  return { boutique: Object.assign({}, b, { source, nom: p.nom }) };
}
// Le passage régulier : les recherches en attente
async function tick(db, fin) {
  const liste = await db.select('hq_comptoir_idees', { in: { statut: ['attente'] }, order: 'created_at.asc', limit: 3 }).catch(() => []);
  let n = 0;
  for (const idee of liste) {
    if (Date.now() > fin - 150000) break;
    const c = await db.one('hq_createurs', { eq: { id: idee.createur_id } });
    if (!c || c.statut !== 'active') continue;
    const r = await require('../createurs/claude').avecEcheance(fin - 5000, () => avancer(db, c, idee)).catch(() => null);
    if (r && r.avance) n++;
  }
  return n;
}
function publique(idee) {
  return { id: idee.id, statut: idee.statut, demande: idee.demande || {}, resultat: idee.resultat || {}, cout_usd: Number(idee.cout_usd) || 0, erreur: idee.erreur || null, created_at: idee.created_at, updated_at: idee.updated_at };
}

module.exports = { CELLULES, systemeDe, creer, avancer, lancer, tick, publique, chiffrer, brief, appliquerMesure, OUTIL, demandePropre };
