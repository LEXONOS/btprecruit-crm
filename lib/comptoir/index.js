// Le Comptoir (/comptoir) : la machine à boutiques e-commerce de la tour. Un produit entre (un lien, des photos, une
// idée), une boutique sort : la fiche, l'offre et le prix, la marque et sa direction artistique, les textes, la
// relecture, la mise en ligne, puis le paiement, les commandes et les messages des clients. Une seule vitrine
// (lib/comptoir/vitrine.js) : seuls le produit, les images, les textes et la direction artistique changent.
// Ici : la chaîne et son équipe, les réglages d'une boutique, les lots et les prix, les dates de livraison, ce que la
// page reçoit d'une boutique (jamais une clé).
'use strict';
const { court, sansAccents } = require('../util');
const C = require('../createurs');

// L'entreprise : des pôles, des spécialistes, et la chaîne de leurs missions, dans l'ordre. Les missions jusqu'à la
// mise en ligne fabriquent la boutique ; celles d'après (croissance) tournent quand elle est en ligne. Les « services »
// ne sont pas une étape de la chaîne : ils travaillent tous les jours, une fois la boutique en ligne (les publications
// de Yann). Les missions « bientôt » sont affichées, pas encore branchées.
const POLES = [
  { id: 'chasse', nom: 'Chasse aux produits' }, { id: 'etudes', nom: 'Études et veille' }, { id: 'produit', nom: 'Produit et offre' }, { id: 'marque', nom: 'Marque' },
  { id: 'contenu', nom: 'Contenu et SEO' }, { id: 'qualite', nom: 'Qualité et loi' }, { id: 'lancement', nom: 'Mise en ligne' },
  { id: 'croissance', nom: 'Croissance' }, { id: 'direction', nom: 'Direction' }
];
const ETAPES = [
  { id: 'assortiment', pole: 'produit', nom: 'L\'assortiment', agent: 'nils', maison: true, fait: 'Cherche dans le catalogue du fournisseur les produits du secteur, les chiffre et les classe par potentiel : le produit phare, ses compléments, ses accessoires. Tu valides, et chaque produit part en fabrication.' },
  { id: 'produit', pole: 'produit', nom: 'La fiche produit', agent: 'nils', fait: 'Lit la page du produit et ses photos, et n\'en garde que les faits.' },
  { id: 'fournisseurs', pole: 'produit', nom: 'Le comparatif fournisseurs', agent: 'sami', fait: 'Compare AliExpress, CJ, Alibaba, Temu et les entrepôts européens, et garde le moins cher qui reste fiable.', livrable: true },
  { id: 'marche', pole: 'etudes', nom: 'L\'étude de marché', agent: 'camille', fait: 'Mesure la demande, les tendances, la saison, les segments et les prix du marché.', livrable: true },
  { id: 'concurrents', pole: 'etudes', nom: 'La veille concurrentielle', agent: 'victor', fait: 'Trouve les concurrents et lit leurs pages : prix, offres, garanties, avis.' },
  { id: 'analyse', pole: 'etudes', nom: 'L\'analyse concurrentielle', agent: 'victor', fait: 'Compare les concurrents, repère les failles et le prix à viser.', livrable: true },
  { id: 'voix_client', pole: 'etudes', nom: 'La voix du client', agent: 'chloe', fait: 'Écoute les clients (avis, forums) : douleurs, envies, objections, mots.', livrable: true },
  { id: 'offre', pole: 'produit', nom: 'L\'offre et le prix', agent: 'ava', fait: 'Choisit le client, l\'angle, le prix, les lots et la livraison.', livrable: true },
  { id: 'concept', pole: 'marque', nom: 'Le concept', agent: 'oscar', fait: 'Imagine trois grandes idées pour la marque (la vérité du client, le rituel, le signe qu\'on reconnaît, la série de contenus, l\'offre qui porte un nom, le coup de lancement) ; un jury les note sur six critères, garde la meilleure et l\'aiguise.', livrable: true },
  { id: 'plateforme', pole: 'marque', nom: 'La plateforme de marque', agent: 'lena', fait: 'Fixe la promesse, le positionnement, les valeurs et la personnalité.', livrable: true },
  { id: 'naming', pole: 'marque', nom: 'Le nom et la voix', agent: 'arthur', fait: 'Cherche le nom (domaines et marques vérifiés), le slogan et le ton.', livrable: true },
  { id: 'charte', pole: 'marque', nom: 'La charte graphique', agent: 'salome', fait: 'Pose la palette, les typographies, la direction photo et le style.', livrable: true },
  { id: 'logo', pole: 'marque', nom: 'La marque', agent: 'clemence', fait: 'Compose trois pistes de marque complètes (logo, icône, sceau, couleurs, polices, boutique, réseaux, colis), jugées sur planche par Salomé.', livrable: true },
  { id: 'rendus', pole: 'marque', nom: 'Le studio 3D', agent: 'elise', fait: 'Reconstruit le vrai produit en 3D à partir de ses photos, vérifie qu\'il est fidèle (le repeint une fois d\'après la vraie photo si seules les couleurs ou les matières manquent), et fait les rendus studio : packshots, vidéos de la fiche (rotation, gros plan, révélation), 3D de la fiche.', livrable: true },
  { id: 'mots_cles', pole: 'contenu', nom: 'La stratégie SEO', agent: 'sofia', fait: 'Choisit les mots-clés, les questions des gens et les sujets de guides.', livrable: true },
  { id: 'textes', pole: 'contenu', nom: 'Les textes', agent: 'basile', fait: 'Écrit toute la boutique, de l\'accroche à la FAQ.' },
  { id: 'photos', pole: 'contenu', nom: 'Le studio photo', agent: 'iris', fait: 'Détoure le vrai produit sur ses vraies photos et le pose dans un décor de studio aux couleurs de la marque (de jour, et le soir pour une lampe), sans rien payer ; choisit de vraies photos d\'ambiance ; écarte les images montées du fournisseur. En option, au prix affiché : des mises en scène par IA (en main, au quotidien). Chaque image est contrôlée contre les vraies photos.', livrable: true },
  { id: 'guides', pole: 'contenu', nom: 'Les guides', agent: 'jeanne', fait: 'Écrit trois guides pour Google, reliés au produit.' },
  { id: 'audit', pole: 'contenu', nom: 'L\'audit SEO', agent: 'hugo', fait: 'Vérifie tout ce que Google regarde, page par page, et note la boutique.', livrable: true },
  { id: 'vitrine', pole: 'contenu', nom: 'L\'accueil de la maison', agent: 'basile', maison: true, livrable: true, fait: 'Écrit la page d\'accueil de la maison : la promesse, les collections, l\'histoire, les engagements, les questions ; chaque produit y a sa carte.' },
  { id: 'journal', pole: 'contenu', nom: 'Le journal', agent: 'jeanne', maison: true, livrable: true, fait: 'Écrit quatre à six articles pour Google (choisir, placer, éclairer, entretenir), chacun relié aux pièces de la maison dont il parle.' },
  { id: 'controle', pole: 'qualite', nom: 'La relecture', agent: 'rose', fait: 'Relit tout : promesses, loi, cohérence, fautes. Corrige ou bloque.' },
  { id: 'mise_en_ligne', pole: 'lancement', nom: 'La mise en ligne', agent: 'theo', fait: 'Publie la boutique et vérifie qu\'elle répond.' },
  { id: 'pub_google', pole: 'croissance', nom: 'Les campagnes Google', agent: 'max', fait: 'Prépare Google Ads : économie, mots-clés, annonces, Shopping.', livrable: true, apres: true },
  { id: 'pub_social', pole: 'croissance', nom: 'Les campagnes Meta et TikTok', agent: 'zoe', fait: 'Prépare les publicités sociales : angles, accroches, visuels, tests.', livrable: true, apres: true },
  { id: 'videos', pole: 'croissance', nom: 'Les pubs vidéo', agent: 'kenza', fait: 'Écrit et monte trois pubs verticales (TikTok, Reels, Shorts) avec le vrai produit : ses plans 3D et ses vraies photos.', livrable: true, apres: true },
  { id: 'rapport', pole: 'direction', nom: 'Le rapport de lancement', agent: 'margaux', fait: 'Fait le point : ce qui est prêt, les risques, les décisions, le plan à 30 jours.', livrable: true, apres: true },
  { id: 'reseaux', pole: 'croissance', nom: 'Les réseaux', agent: 'yann', fait: 'Écrit le texte de chaque réseau, publie les pubs sur TikTok, Instagram, YouTube et Facebook à la bonne heure, et relève leurs chiffres.', service: true },
  { id: 'sav', pole: 'croissance', nom: 'Le service client', agent: 'alma', fait: 'Lit chaque message, retrouve la commande, prépare la réponse avec les faits sous les yeux, et répond seule aux questions simples si tu l\'as allumé.', service: true },
  { id: 'visite', pole: 'qualite', nom: 'Le client mystère', agent: 'rose', fait: 'Visite la boutique en ligne chaque jour, et après chaque mise en ligne, comme un client : la page, le prix, la photo, les pages obligatoires, la caisse, Stripe, la fiche Google. Répare ce qui peut l\'être et te prévient du reste.', service: true },
  { id: 'approvisionnement', pole: 'produit', nom: 'Les commandes fournisseur', agent: 'sami', fait: 'Prépare chaque commande payée chez le fournisseur, la paie sur ton clic (ou seul, si tu l\'as allumé, sous tes plafonds), puis suit le colis jusqu\'au client.', service: true }
];
const PAR_ETAPE = Object.fromEntries(ETAPES.map((e) => [e.id, e]));
const ACTIVES = ETAPES.filter((e) => !e.bientot && !e.service && !e.maison);
const FABRICATION = ACTIVES.filter((e) => !e.apres).map((e) => e.id);
const CROISSANCE = ACTIVES.filter((e) => e.apres).map((e) => e.id);
const MISSIONS = ACTIVES.map((e) => e.id);

// ── Les maisons : une boutique de secteur et ses produits ──
// Une maison (genre « maison ») porte la marque, la charte, les études du secteur, l'accueil, les pages communes et les
// commandes. Chacun de ses produits est une boutique ordinaire (maison_id), avec sa fiche, son fournisseur, son offre,
// ses textes, ses photos et ses pubs, qui prend la marque, la charte et les études de sa maison (avecMaison).
// (une maison a sa propre stratégie SEO, celle de ses collections, et son journal ; ses pièces ont la leur)
const MAISON_FAB = ['assortiment', 'marche', 'concurrents', 'analyse', 'voix_client', 'concept', 'plateforme', 'naming', 'charte', 'logo', 'mots_cles', 'vitrine', 'journal', 'controle', 'mise_en_ligne'];
// (la maison a ses campagnes à elle : la marque, ses collections, Shopping, le catalogue Meta, la mise en avant)
// (puis ses vidéos à elle, qui montrent plusieurs pièces : Kenza attend que les pièces aient leurs photos et leur 3D)
const MAISON_APRES = ['pub_google', 'pub_social', 'rapport', 'videos'];
const PRODUIT_FAB = ['produit', 'fournisseurs', 'offre', 'rendus', 'mots_cles', 'textes', 'photos', 'audit', 'controle', 'mise_en_ligne'];
const PRODUIT_APRES = ['pub_google', 'pub_social', 'videos'];
// (ce qu'un produit attend de sa maison avant d'écrire : le nom, la plateforme et la charte de la marque)
const ATTEND_MARQUE = ['offre', 'mots_cles', 'textes', 'photos', 'audit', 'controle', 'mise_en_ligne'];
const MARQUE_PRETE = ['plateforme', 'naming', 'charte'];
const estMaison = (b) => !!b && b.genre === 'maison';
const dansMaison = (b) => !!b && !estMaison(b) && b.maison_id != null;
function fabricationDe(b) { return estMaison(b) ? MAISON_FAB : dansMaison(b) ? PRODUIT_FAB : FABRICATION; }
function croissanceDe(b) { return estMaison(b) ? MAISON_APRES : dansMaison(b) ? PRODUIT_APRES : CROISSANCE; }
function missionsDe(b) { return fabricationDe(b).concat(croissanceDe(b)); }
// La marque de la maison est-elle prête pour que ses produits écrivent ?
function marquePrete(m) { const ch = (m && m.chaine) || {}; return MARQUE_PRETE.every((id) => (ch[id] || {}).etat === 'fait'); }
// Un produit vu avec sa maison : sa marque, sa charte, son logo, ses réglages de vente et ses études sont ceux de la
// maison (la sécurité du produit reste la sienne). Rien de tout cela n'est écrit dans le produit.
// (et les formats vidéo étudiés sur le compte de référence du secteur : les pubs de chaque pièce les reprennent)
const ETUDES_MAISON = ['marche', 'concurrents', 'analyse', 'voix_client', 'concept', 'plateforme', 'naming', 'charte', 'formats'];
function avecMaison(b, m) {
  if (!b || !m || !dansMaison(b) || Number(b.maison_id) !== Number(m.id)) return b;
  const dm = (m.dossier && typeof m.dossier === 'object') ? m.dossier : {}, dp = (b.dossier && typeof b.dossier === 'object') ? b.dossier : {};
  const herite = {};
  ETUDES_MAISON.forEach((k) => { if (dm[k] && !dp[k]) herite[k] = dm[k]; });
  const r = Object.assign({}, m.reglages || {});
  delete r.securite;
  // (les études de la maison se lisent dans le dossier du produit, mais ne s'y écrivent jamais : non énumérables, elles ne
  // sont ni recopiées par une mission qui complète le dossier, ni envoyées au navigateur)
  const dossier = Object.assign({}, dp);
  Object.keys(herite).forEach((k) => Object.defineProperty(dossier, k, { value: herite[k], enumerable: false, configurable: true, writable: true }));
  return Object.assign({}, b, {
    marque: m.marque || {}, da: m.da || {}, identite: m.identite || {},
    reglages: Object.assign({}, b.reglages || {}, r, { securite: (b.reglages || {}).securite }),
    dossier,
    maison: { id: m.id, slug: m.slug, nom: (m.marque || {}).nom || m.nom || '', statut: m.statut, secteur: ((m.source || {}).secteur) || '' }
  });
}
// La livraison d'une maison, vue de ses produits : les frais les plus hauts, le seuil de gratuité le plus haut, les délais
// les plus longs (un colis de la maison peut porter n'importe lequel de ses produits)
function livraisonMaison(produits) {
  const ls = (produits || []).map((p) => (((p && p.offre) || {}).livraison) || {});
  if (!ls.length) return {};
  const payantes = ls.filter((l) => !l.gratuite);
  const max = (xs) => xs.reduce((a, x) => Math.max(a, Number(x) || 0), 0);
  return {
    gratuite: !payantes.length, prix: arrondi(max(payantes.map((l) => l.prix))), seuil_gratuite: arrondi(max(payantes.map((l) => l.seuil_gratuite))),
    delai_min: max(ls.map((l) => l.delai_min)) || null, delai_max: max(ls.map((l) => l.delai_max)) || null
  };
}
// Les frais d'un panier de la maison : rien si chaque produit du panier est livré gratuitement ; sinon les frais les plus
// hauts de ses produits payants, offerts au-delà du plus haut de leurs seuils
function fraisPanier(lignes) {
  const xs = (lignes || []).filter(Boolean);
  const total = xs.reduce((s, x) => s + (Number(x.sousTotal) || 0), 0);
  const payantes = xs.map((x) => (((x.offre || {}).livraison) || {})).filter((l) => !l.gratuite);
  if (!payantes.length) return 0;
  const seuil = payantes.reduce((a, l) => Math.max(a, Number(l.seuil_gratuite) || 0), 0);
  if (seuil > 0 && total >= seuil) return 0;
  return arrondi(payantes.reduce((a, l) => Math.max(a, Number(l.prix) || 0), 0));
}

const EQUIPE = {
  margaux: { prenom: 'Margaux', couleur: '#111827', metier: 'Directrice générale', pole: 'direction' },
  ines: { prenom: 'Inès', couleur: '#D97706', metier: 'Chasse aux produits gagnants', pole: 'chasse' },
  jade: { prenom: 'Jade', couleur: '#15803D', metier: 'Niches cachées', pole: 'chasse' },
  camille: { prenom: 'Camille', couleur: '#0F766E', metier: 'Études de marché', pole: 'etudes' },
  victor: { prenom: 'Victor', couleur: '#B45309', metier: 'Veille concurrentielle', pole: 'etudes' },
  chloe: { prenom: 'Chloé', couleur: '#BE185D', metier: 'Voix du client', pole: 'etudes' },
  nils: { prenom: 'Nils', couleur: '#0EA5A4', metier: 'Sourcing', pole: 'produit' },
  ava: { prenom: 'Ava', couleur: '#F59E0B', metier: 'Stratégie et prix', pole: 'produit' },
  sami: { prenom: 'Sami', couleur: '#64748B', metier: 'Fournisseurs', pole: 'produit' },
  lena: { prenom: 'Léna', couleur: '#EC4899', metier: 'Stratégie de marque', pole: 'marque' },
  oscar: { prenom: 'Oscar', couleur: '#A21CAF', metier: 'Direction de création', pole: 'marque' },
  arthur: { prenom: 'Arthur', couleur: '#7C3AED', metier: 'Naming et identité verbale', pole: 'marque' },
  salome: { prenom: 'Salomé', couleur: '#DB2777', metier: 'Direction artistique', pole: 'marque' },
  clemence: { prenom: 'Clémence', couleur: '#9333EA', metier: 'Identité visuelle', pole: 'marque' },
  elise: { prenom: 'Élise', couleur: '#E11D48', metier: 'Studio 3D', pole: 'marque' },
  iris: { prenom: 'Iris', couleur: '#65A30D', metier: 'Studio photo', pole: 'contenu' },
  sofia: { prenom: 'Sofia', couleur: '#2563EB', metier: 'Stratégie SEO', pole: 'contenu' },
  basile: { prenom: 'Basile', couleur: '#8B5CF6', metier: 'Rédaction', pole: 'contenu' },
  jeanne: { prenom: 'Jeanne', couleur: '#4F46E5', metier: 'Rédaction SEO', pole: 'contenu' },
  hugo: { prenom: 'Hugo', couleur: '#0284C7', metier: 'SEO technique', pole: 'contenu' },
  rose: { prenom: 'Rose', couleur: '#EF4444', metier: 'Relecture et loi', pole: 'qualite' },
  theo: { prenom: 'Théo', couleur: '#3B82F6', metier: 'Mise en ligne', pole: 'lancement' },
  max: { prenom: 'Max', couleur: '#16A34A', metier: 'Google Ads', pole: 'croissance' },
  zoe: { prenom: 'Zoé', couleur: '#059669', metier: 'Meta et TikTok Ads', pole: 'croissance' },
  kenza: { prenom: 'Kenza', couleur: '#F97316', metier: 'Vidéo', pole: 'croissance' },
  yann: { prenom: 'Yann', couleur: '#06B6D4', metier: 'Réseaux sociaux', pole: 'croissance' },
  alma: { prenom: 'Alma', couleur: '#A855F7', metier: 'Service client', pole: 'croissance' }
};

const STATUTS = { fabrication: 'En fabrication', prete: 'Prête', en_ligne: 'En ligne', pause: 'En pause', archivee: 'Archivée' };
const STATUTS_COMMANDE = { payee: 'Payée', preparation: 'En préparation', expediee: 'Expédiée', livree: 'Livrée', remboursee: 'Remboursée', annulee: 'Annulée' };

// Les pays de livraison proposés (Stripe Checkout : codes ISO). Les départements d'outre-mer ont leurs propres codes
// (et l'octroi de mer) : à cocher en connaissance de cause.
const PAYS = {
  FR: 'France métropolitaine', BE: 'Belgique', LU: 'Luxembourg', CH: 'Suisse', MC: 'Monaco', DE: 'Allemagne', ES: 'Espagne', IT: 'Italie',
  NL: 'Pays-Bas', PT: 'Portugal', AT: 'Autriche', IE: 'Irlande',
  GP: 'Guadeloupe', MQ: 'Martinique', GF: 'Guyane', RE: 'La Réunion', YT: 'Mayotte'
};

// Les réglages de vente d'une boutique (les défauts sous les siens)
const REGLAGES = {
  pays: ['FR'],
  ventes: false,                 // le paiement est ouvert (sinon : la boutique se visite, le bouton dit « bientôt »)
  retours_jours: 30,             // 14 jours au minimum (droit de rétractation)
  preparation_jours: 1,          // jours ouvrés avant l'expédition
  email: '',                     // l'adresse de contact affichée (sinon celle du vendeur)
  mediateur: { nom: '', url: '' }, // obligatoire pour vendre à des particuliers (Code de la consommation, L612-1)
  // La sécurité du produit (règlement (UE) 2023/988, article 19) : une offre en ligne affiche le fabricant (nom, adresse
  // postale, adresse électronique) ; s'il est établi hors de l'Union, la personne responsable dans l'Union ; ce qui
  // identifie le produit ; les avertissements, dans la langue du client. Rien de tout cela ne s'invente : c'est le
  // fournisseur qui le donne.
  securite: { fabricant: { nom: '', adresse: '', email: '' }, hors_ue: true, responsable: { nom: '', adresse: '', email: '' }, reference: '', avertissements: '' }
};
const EMAIL_SIMPLE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
function securiteDe(r) {
  const s = (r && r.securite) || {}, qui = (x) => ({ nom: court((x || {}).nom || '', 120), adresse: court((x || {}).adresse || '', 240), email: EMAIL_SIMPLE.test(String((x || {}).email || '').trim()) ? String(x.email).trim() : '' });
  return { fabricant: qui(s.fabricant), hors_ue: s.hors_ue !== false, responsable: qui(s.responsable), reference: court(s.reference || '', 80), avertissements: String(s.avertissements || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500) };
}
// Ce qui manque pour que l'offre soit complète (une liste vide : tout y est)
function securiteManque(b) {
  const s = reglagesDe(b).securite, out = [];
  if (!s.fabricant.nom) out.push('le nom du fabricant');
  if (!s.fabricant.adresse) out.push('l\'adresse postale du fabricant');
  if (!s.fabricant.email) out.push('l\'adresse électronique du fabricant');
  if (s.hors_ue && !(s.responsable.nom && s.responsable.adresse && s.responsable.email)) out.push('la personne responsable dans l\'Union européenne (nom, adresse postale, adresse électronique)');
  return out;
}
function reglagesDe(b) {
  const r = (b && b.reglages) || {};
  const pays = (Array.isArray(r.pays) ? r.pays : REGLAGES.pays).filter((p) => PAYS[p]);
  return Object.assign({}, REGLAGES, r, {
    pays: pays.length ? pays : ['FR'],
    ventes: r.ventes === true,
    retours_jours: Math.max(14, Math.min(100, Math.round(Number(r.retours_jours) || REGLAGES.retours_jours))),
    preparation_jours: Math.max(0, Math.min(10, Math.round(Number(r.preparation_jours != null ? r.preparation_jours : REGLAGES.preparation_jours)))),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email || '')) ? String(r.email).trim() : '',
    mediateur: { nom: court((r.mediateur || {}).nom || '', 120), url: /^https?:\/\//.test(String((r.mediateur || {}).url || '')) ? court(r.mediateur.url, 200) : '' },
    securite: securiteDe(r)
  });
}

// Qui ouvre le Comptoir : le compte de Louis, et les comptes à qui il l'a ouvert (reglages.comptoir)
function ouvert(c) { return !!c && c.statut === 'active' && (C.estLouis(c) || (c.reglages || {}).comptoir === true); }

// Un nom de boutique en adresse : minuscules, sans accents, tirets
// (coupée entre deux mots, jamais au milieu d'un mot : « comment-choisir-un-lampadaire-pour-un-pe » sur le journal
// d'Allumo ; 40 caractères par défaut)
function slugDe(nom, max) {
  const n = Math.max(3, Number(max) || 40);
  const mots = sansAccents(nom).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').filter(Boolean);
  const pris = [];
  for (const w of mots) { if ((pris.concat(w).join('-')).length > n) break; pris.push(w); }
  // (et jamais un petit mot pendu à la fin : « ...-pour-un », « ...-qui-fait-le »)
  while (pris.length > 1 && /^(le|la|les|l|un|une|des|de|du|d|et|ou|a|au|aux|en|pour|par|sur|qui|que|avec|sans|son|sa|ses|ce|cette)$/.test(pris[pris.length - 1])) pris.pop();
  let s = pris.join('-');
  if (!s && mots.length) s = mots[0].slice(0, n);
  return s.length >= 3 ? s : (s + '-boutique').replace(/^-/, '');
}
// Le préfixe des numéros de commande : trois lettres du nom (ex. Lumo → LUM)
function prefixeCommande(nom) {
  const l = sansAccents(nom).toUpperCase().replace(/[^A-Z]/g, '');
  return (l + 'BTQ').slice(0, 3);
}

/* ── les prix ── */
const arrondi = (x) => Math.round(Number(x) * 100) / 100;
// un prix « psychologique » à ,90 sous le montant (ex. 50,83 → 49,90 ; 50,95 → 50,90)
function arrondiPsy(x) {
  const v = Number(x);
  if (!(v > 1)) return arrondi(v);
  let p = Math.floor(v) + 0.9;
  if (p > v + 1e-9) p -= 1;
  return arrondi(p);
}
// Les lots proposés (1, 2, 3 produits...) : le total de chaque lot finit à ,90 sous le prix remisé, et la remise
// affichée est celle qui en sort vraiment (jamais une remise annoncée plus grosse que la réalité). Le lot au meilleur
// prix à l'unité porte une étiquette factuelle ; rien n'est présélectionné au-delà d'un seul produit.
// Un prix de base rond (69 €, 100 €) donne des lots ronds : le total tombe sur un multiple de la quantité en euros
// entiers, sous le prix remisé, pour que le prix à l'unité soit rond lui aussi (un lot de deux lampes à 124 €, 62 €
// l'unité, et non 123,90 € et 61,95 €) ; un prix à ,90 garde des lots à ,90 (Allumo, 22 déc.)
function lots(offre) {
  const prix = arrondi((offre && offre.prix) || 0), rond = prix >= 10 && Math.abs(prix - Math.round(prix)) < 1e-9;
  const brutes = Array.isArray(offre && offre.lots) && offre.lots.length ? offre.lots : [{ quantite: 1, remise_pct: 0 }];
  const vus = new Set();
  const out = [];
  brutes.forEach((l) => {
    const q = Math.max(1, Math.min(10, Math.round(Number(l.quantite) || 1)));
    if (vus.has(q)) return;
    vus.add(q);
    const brut = arrondi(prix * q);
    const pct = Math.max(0, Math.min(40, Number(l.remise_pct) || 0));
    const remise = brut * (1 - pct / 100);
    let total = q === 1 || !pct ? brut : (rond ? Math.floor(remise / q + 1e-9) * q : arrondiPsy(remise));
    if (total > brut || total <= 0) total = brut;
    const economie = arrondi(brut - total);
    out.push({ quantite: q, total, unitaire: arrondi(total / q), brut, economie, remise: brut ? Math.round((economie / brut) * 100) : 0 });
  });
  if (!out.some((l) => l.quantite === 1)) out.unshift({ quantite: 1, total: prix, unitaire: prix, brut: prix, economie: 0, remise: 0 });
  out.sort((a, b) => a.quantite - b.quantite);
  const multiples = out.filter((l) => l.quantite > 1 && l.economie > 0);
  if (multiples.length) {
    const meilleur = multiples.reduce((m, l) => (l.unitaire < m.unitaire ? l : m), multiples[0]);
    meilleur.etiquette = 'Meilleur prix à l\'unité';
  }
  return out;
}
// La livraison payée par le client pour un panier (gratuite, au-delà d'un seuil, ou au forfait)
function fraisLivraison(offre, sousTotal) {
  const l = (offre && offre.livraison) || {};
  if (l.gratuite) return 0;
  const seuil = Number(l.seuil_gratuite) || 0;
  if (seuil > 0 && sousTotal >= seuil) return 0;
  return arrondi(Math.max(0, Number(l.prix) || 0));
}

/* ── les dates de livraison (jours ouvrés, sans samedi ni dimanche) ── */
function plusJoursOuvres(d, n) {
  const x = new Date(d.getTime());
  let reste = Math.max(0, Math.round(n));
  while (reste > 0) { x.setUTCDate(x.getUTCDate() + 1); const j = x.getUTCDay(); if (j !== 0 && j !== 6) reste--; }
  return x;
}
function datesLivraison(offre, reglages, depuis) {
  const l = (offre && offre.livraison) || {};
  const prep = (reglages && reglages.preparation_jours != null) ? reglages.preparation_jours : REGLAGES.preparation_jours;
  // toujours une fourchette (un délai annoncé au jour près est une promesse qu'un transporteur ne tient pas)
  const min = Math.max(1, Math.round(Number(l.delai_min) || 5)), max = Math.max(min + 1, Math.round(Number(l.delai_max) || min + 4));
  const d0 = depuis || new Date();
  return { min: plusJoursOuvres(d0, prep + min), max: plusJoursOuvres(d0, prep + max), jours_min: prep + min, jours_max: prep + max };
}

/* ── ce que la page reçoit ── */
// Une publication ratée qui attend Louis : la dernière tentative d'une pub s'est arrêtée en erreur (une tentative
// plus récente de la même pub, programmée ou sortie, la remplace)
function publicationRatee(b) {
  const posts = Array.isArray(((b || {}).reseaux || {}).posts) ? b.reseaux.posts : [];
  const dernier = {};
  posts.forEach((p) => { if (p && p.cle && p.etat !== 'annulee') dernier[p.cle] = p; });
  return Object.values(dernier).find((p) => p.etat === 'erreur') || null;
}
// L'état d'un service, lu dans ce qu'il a fait pour la boutique (pas dans la chaîne)
const SERVICES = {
  visite: (b) => require('./visite').service(b),
  reseaux: (b) => {
    const posts = Array.isArray((b.reseaux || {}).posts) ? b.reseaux.posts : [];
    const n = (etats) => posts.filter((p) => etats.indexOf(p.etat) >= 0).length;
    const attente = n(['programmee']), envoi = n(['envoi']), sorties = n(['publiee', 'partielle']), ratee = publicationRatee(b);
    const note = [attente ? attente + ' programmée' + (attente > 1 ? 's' : '') : null, sorties ? sorties + ' publiée' + (sorties > 1 ? 's' : '') : null].filter(Boolean).join(', ') || null;
    return { etat: envoi ? 'en_cours' : ratee ? 'erreur' : sorties || attente ? 'fait' : 'attente', note, erreur: ratee ? ratee.erreur || null : null };
  }
};
// Ce qu'une mission doit avoir rendu pour compter. Sans cela son livrable est vide : la boutique Moufli a gardé, et payé,
// une stratégie SEO et un plan Google Ads vides (18 déc.). Une mission qui finit sans son essentiel n'est pas « faite »
// (chaine.js), et une mission déjà « faite » sans lui se signale et se reprend seule.
const objet = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const liste = (x) => (Array.isArray(x) ? x : []);
const ESSENTIEL = {
  marche: (b, d) => !!objet(d.marche).synthese || liste(objet(d.marche).niches).length > 0,
  analyse: (b, d) => !!objet(d.analyse).angle_differenciant || liste(objet(d.analyse).failles).length + liste(objet(d.analyse).tableau).length > 0,
  voix_client: (b, d) => liste(objet(d.voix_client).personas).length + liste(objet(d.voix_client).douleurs).length > 0,
  concept: (b, d) => !!objet(objet(d.concept).concept).idee,
  plateforme: (b, d) => !!objet(d.plateforme).promesse || !!objet(d.plateforme).mission,
  mots_cles: (b, d) => !!objet(objet(d.mots_cles).principal).mot_cle,
  textes: (b) => !!objet(b.contenu).titre_produit,
  // (aucun guide à écrire quand la stratégie, elle-même rendue, n'en prévoit pas ; sans stratégie, les guides n'ont pas pu s'écrire)
  guides: (b, d) => liste(b.guides).length > 0 || (!!objet(objet(d.mots_cles).principal).mot_cle && !liste(objet(d.mots_cles).guides).length),
  pub_google: (b, d) => liste(objet(d.pub_google).groupes).length > 0,
  pub_social: (b, d) => liste(objet(d.pub_social).angles).length > 0,
  rapport: (b, d) => !!objet(d.rapport).resume || liste(objet(d.rapport).decisions).length > 0,
  assortiment: (b, d) => liste(objet(d.assortiment).produits).length > 0,
  vitrine: (b) => !!objet(objet(b.contenu).hero).titre,
  journal: (b, d) => liste(b.guides).length > 0 || (!!objet(objet(d.mots_cles).principal).mot_cle && !liste(objet(d.mots_cles).guides).length)
};
function rendue(b, id) { return !ESSENTIEL[id] || !!ESSENTIEL[id](b || {}, objet((b || {}).dossier)); }
// les missions « faites » dont le livrable est vide
function vides(b) { const ch = (b && b.chaine) || {}; return missionsDe(b).filter((id) => (ch[id] || {}).etat === 'fait' && !rendue(b, id)); }
function etatChaine(b) {
  const ch = (b && b.chaine) || {};
  // (une maison et ses produits n'ont pas toutes les missions : la maison les études et la marque, ses produits le reste ;
  // les services d'après la vente tournent dans la maison, où sont les commandes et les messages)
  const siennes = new Set(missionsDe(b));
  const etapes = estMaison(b) || dansMaison(b) ? ETAPES.filter((e) => siennes.has(e.id) || (e.service && estMaison(b)) || (e.bientot && !e.maison && !dansMaison(b) && !estMaison(b))) : ETAPES.filter((e) => !e.maison);
  // (une maison et ses produits : leurs missions dans l'ordre où elles tournent, les services après)
  if (estMaison(b) || dansMaison(b)) { const ordre = missionsDe(b), rang = (e) => (ordre.indexOf(e.id) >= 0 ? ordre.indexOf(e.id) : 1000 + ETAPES.indexOf(e)); etapes.sort((x, y) => rang(x) - rang(y)); }
  return etapes.map((e) => {
    if (e.service) { const x = SERVICES[e.id] ? SERVICES[e.id](b || {}) : { etat: 'attente' }; return { id: e.id, pole: e.pole, nom: e.nom, agent: e.agent, fait: e.fait, bientot: false, service: true, apres: true, livrable: false, etat: x.etat, le: null, cout: 0, note: x.note || null, erreur: x.erreur || null, essais: 0, duree: null }; }
    const x = ch[e.id] || {};
    return { id: e.id, pole: e.pole, nom: e.nom, agent: e.agent, fait: e.fait, bientot: !!e.bientot, apres: !!e.apres, livrable: !!e.livrable, etat: e.bientot ? 'bientot' : (x.etat || 'attente'), vide: x.etat === 'fait' && !rendue(b, e.id), reprise: !!x.reprise, le: x.le || null, cout: Number(x.cout) || 0, note: x.note || null, erreur: x.erreur || null, essais: x.essais || 0, duree: x.duree || null };
  });
}
function avancement(b) {
  const ch = (b && b.chaine) || {};
  // (une mission « faite » dont le livrable est vide ne compte pas)
  const faite = (id) => (ch[id] || {}).etat === 'fait' && rendue(b, id);
  const fab = fabricationDe(b), toutes = missionsDe(b);
  return { faites: fab.filter(faite).length, total: fab.length, missions: toutes.filter(faite).length, total_missions: toutes.length };
}
// La mission qui doit tourner maintenant (ou null) : la fabrication tant que la boutique n'est pas en ligne, puis la
// croissance une fois en ligne (après la mise en ligne réussie)
function prochaine(b) {
  if (!b) return null;
  const ch = b.chaine || {};
  // une mission reprise seule (rendue vide, redemandée) passe d'abord : elle se refait sans rien rembobiner
  const fab = fabricationDe(b), apres = croissanceDe(b);
  if (b.statut === 'fabrication' || b.statut === 'en_ligne') { const r = fab.concat(apres).find((id) => (ch[id] || {}).reprise && (ch[id] || {}).etat !== 'fait'); if (r) return r; }
  if (b.statut === 'fabrication') return fab.indexOf(b.etape) >= 0 ? b.etape : null;
  if (b.statut === 'en_ligne' && (ch.mise_en_ligne || {}).etat === 'fait') return apres.find((id) => (ch[id] || {}).etat !== 'fait') || null;
  return null;
}
// ── Les variantes que la boutique vend ──
// Un même appareil existe chez le fournisseur en prise US, EU et UK. Une boutique ne propose, et n'envoie, que les prises
// de ses pays de vente : la boutique Moufli (France) montrait « Prise : US / EU / UK », la prise américaine cochée d'office.
// Tous les pays de vente du Comptoir ont la prise européenne (la Suisse prend l'Europlug à deux broches), sauf l'Irlande.
const NORME_PAYS = { IE: 'UK' };
const NORMES = {
  EU: /(^|[^a-zà-ÿ])(eu|eur|europe|europ[ée]en(ne)?|european|fr|france|fran[çc]aise?|schuko|type ?[cef])($|[^a-zà-ÿ])/i,
  UK: /(^|[^a-zà-ÿ])(uk|gb|british|royaume[- ]uni|anglaise?|type ?g)($|[^a-zà-ÿ])/i,
  US: /(^|[^a-zà-ÿ])(us|usa|am[ée]ricaine?|american|jp|japon(aise)?|type ?[ab])($|[^a-zà-ÿ])/i,
  AU: /(^|[^a-zà-ÿ])(au|aus|australi(a|e|an|enne)|nz|type ?i)($|[^a-zà-ÿ])/i
};
const nomValeur = (v) => String((v && v.nom != null ? v.nom : v) || '');
const normesDe = (nom) => Object.keys(NORMES).filter((k) => NORMES[k].test(nom));
// Un groupe d'options qui est un choix de prise : son nom le dit (« Prise », « Plug »), ou toutes ses valeurs sont des
// normes de prise et rien d'autre (« EU », « US plug », « UK 220V »)
function groupePrises(g) {
  const noms = liste(g && g.valeurs).map(nomValeur);
  if (/(^|[^a-zà-ÿ])(prises?|plugs?|fiche secteur)($|[^a-zà-ÿ])/i.test(String((g && g.option) || ''))) return noms.some((n) => normesDe(n).length === 1);
  return noms.length > 1 && noms.every((n) => /^(eu|us|usa|uk|gb|au)( ?(plug|prise|standard|version))?( ?\d{2,3} ?v)?$/i.test(n.trim()));
}
const normesVendues = (b) => new Set(reglagesDe(b).pays.map((p) => NORME_PAYS[p] || 'EU'));
// Les groupes d'options de la boutique (trois au plus), les prises réduites à celles de ses pays. Une valeur dont on ne
// reconnaît pas la norme reste (« USB, sans prise »). Si aucune prise ne convient, le groupe reste entier : c'est la
// vérification avant la vente qui bloque (prisesManquantes).
// Un lot du fournisseur (« Noir, lot de 2 », « 18W 2pcs ») n'est pas une variante : la boutique vend les quantités par
// ses propres lots, à leur prix. Vendu comme une variante, au prix d'une pièce, il donnait deux lampes pour le prix d'une
// (la lampe en bois et le lampadaire flexible d'Allumo, 22 déc.). Il sort, tant qu'il reste une vraie variante.
const LOT_FOURNISSEUR = /(^|[^a-zà-ÿ0-9])(lots? de ([2-9]|\d{2})|([2-9]|\d{2}) ?(pcs?|pack|packs|pi[eè]ces? par lot)|(set|pack)s? (of|de) ([2-9]|\d{2})|([2-9]|\d{2})-pack)($|[^a-zà-ÿ0-9])/i;
const estLotFournisseur = (nom) => LOT_FOURNISSEUR.test(String(nom || ''));
// Un luminaire vendu sans sa lumière n'est pas une variante non plus : au même prix, le client reçoit une lampe qui
// n'éclaire pas (la lampe à boules d'Allumo se vendait aussi « Sans ampoule », 22 déc., pour une maison qui promet
// qu'on branche et que ça éclaire). Il sort, tant qu'il reste une version avec sa lumière.
const SANS_SOURCE = /(^|[^a-zà-ÿ0-9])((sans|without|no|excluding|exclude|hors) (l'|la |les |d'|de |une? |the |a )?(ampoules?|bulbs?|lamp ?bulbs?|light ?bulbs?|light ?sources?|sources? (de lumière|lumineuses?))|(ampoules?|bulbs?|light ?sources?|sources? lumineuses?) (non|not) (incluses?|fournies?|included))($|[^a-zà-ÿ0-9])/i;
const estSansSource = (nom) => SANS_SOURCE.test(String(nom || ''));
// Ce que la boutique ne vend pas d'une fiche du fournisseur, à la main : « Option : Valeur ». Tant que Louis n'a rien
// choisi, ce sont les valeurs que Nils a vues comme un autre objet (le lampadaire plissé d'Allumo se vendait aussi en
// « Noir » et « Noir et or » : deux autres lampadaires, à abat-jour droit, 22 déc.)
const cleHorsVente = (option, valeur) => (String(option || '').trim() + ' : ' + String(valeur || '').trim()).toLowerCase();
const groupesBruts = (b) => liste((b && b.produit || {}).variantes).filter((x) => x && x.option && Array.isArray(x.valeurs) && x.valeurs.length).slice(0, 3);
function horsVente(b) {
  const h = ((b && b.offre) || {}).hors_vente;
  if (Array.isArray(h)) return { choisi: true, cles: new Set(h.map((k) => String(k).toLowerCase())) };
  const cles = new Set();
  groupesBruts(b).forEach((g) => g.valeurs.forEach((v) => { if (v && v.autre_modele === true) cles.add(cleHorsVente(g.option, nomValeur(v))); }));
  return { choisi: false, cles };
}
// pourquoi une valeur sort d'office (lot, sans lumière), ou parce qu'on l'a retirée (autre modèle, choix de Louis)
function raisonRetrait(g, v, hors) {
  const n = nomValeur(v);
  if (estLotFournisseur(n)) return 'lot';
  if (estSansSource(n)) return 'sans_source';
  if (hors.cles.has(cleHorsVente(g.option, n))) return hors.choisi ? 'hors_vente' : 'autre_modele';
  return null;
}
function variantesVendues(b) {
  const voulues = normesVendues(b), hors = horsVente(b);
  return groupesBruts(b).map((g) => {
    const gardees0 = g.valeurs.filter((v) => !raisonRetrait(g, v, hors)), sansLots = g.valeurs.filter((v) => !estLotFournisseur(nomValeur(v)));
    if (gardees0.length && gardees0.length < g.valeurs.length) g = Object.assign({}, g, { valeurs: gardees0 });
    else if (sansLots.length && sansLots.length < g.valeurs.length) g = Object.assign({}, g, { valeurs: sansLots });
    if (!groupePrises(g)) return g;
    const gardees = g.valeurs.filter((v) => { const n = normesDe(nomValeur(v)); return !n.length || n.some((k) => voulues.has(k)); });
    return gardees.length && gardees.length < g.valeurs.length ? Object.assign({}, g, { valeurs: gardees }) : g;
  });
}
// Pour l'onglet Offre : chaque valeur de la fiche, vendue ou non, pourquoi, et si Louis peut la cocher ou la décocher
// (un lot, une version sans lumière et une prise d'un autre pays sortent d'office)
function variantesDetail(b) {
  const vendues = variantesVendues(b), hors = horsVente(b);
  return groupesBruts(b).map((g, i) => {
    const garde = new Set(((vendues[i] || {}).valeurs || []).map(nomValeur));
    return { option: String(g.option), valeurs: g.valeurs.map((v) => {
      const n = nomValeur(v), vendue = garde.has(n), r = raisonRetrait(g, v, hors);
      const raison = vendue ? null : (r || (groupePrises(g) ? 'prise' : 'autre'));
      return { nom: n, vendue, raison, choix: vendue || raison === 'hors_vente' || raison === 'autre_modele' };
    }) };
  });
}
// Les valeurs de la fiche que la boutique ne vend plus et que les textes ne doivent plus promettre (une version sans
// ampoule, un autre modèle, une valeur décochée ; pas une prise d'un autre pays ni un lot, traités à part)
function valeursRetirees(b) {
  const out = [];
  variantesDetail(b).forEach((g) => g.valeurs.forEach((v) => { if (!v.vendue && ['sans_source', 'hors_vente', 'autre_modele'].indexOf(v.raison) >= 0) out.push({ option: g.option, nom: v.nom, raison: v.raison }); }));
  return out;
}
const sansAccent = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Une caractéristique qui décrit une option vendue (« Source lumineuse : au choix, sans ampoule, lumière chaude... ») ne
// garde que ce que la boutique vend (Allumo, 23 déc. : la fiche de la lampe à boules annonçait encore la version sans
// ampoule, retirée de la vente)
function caracteristiquesVendues(b) {
  const specs = liste((b && b.produit || {}).caracteristiques).filter((x) => x && x.nom && x.valeur);
  const detail = variantesDetail(b);
  return specs.map((x) => {
    // (la même option, ou deux façons de parler des prises : « Prises disponibles » et « Prise électrique »)
    const g = detail.find((d) => sansAccent(d.option) === sansAccent(x.nom) || (/\bprises?\b/.test(sansAccent(d.option)) && /\bprises?\b/.test(sansAccent(x.nom))));
    if (!g || g.valeurs.every((v) => v.vendue)) return x;
    const vendues = g.valeurs.filter((v) => v.vendue).map((v) => v.nom);
    if (!vendues.length) return x;
    const bas = (s) => s.charAt(0).toLowerCase() + s.slice(1);
    return Object.assign({}, x, { valeur: vendues.length === 1 ? vendues[0] : 'Au choix : ' + vendues.slice(0, -1).map(bas).join(', ') + ' ou ' + bas(vendues[vendues.length - 1]) });
  });
}
// La liste « hors vente » que Louis envoie, gardée si chaque option garde au moins une valeur vendue ; sinon une erreur
function horsVenteValide(b, liste0) {
  const brutes = groupesBruts(b), permises = new Set(), cles = [];
  brutes.forEach((g) => g.valeurs.forEach((v) => permises.add(cleHorsVente(g.option, nomValeur(v)))));
  liste(liste0).forEach((k) => { const c = String(k || '').trim().toLowerCase(); if (permises.has(c) && cles.indexOf(c) < 0) cles.push(c); });
  const hors = { choisi: true, cles: new Set(cles) };
  const vide = brutes.find((g) => !g.valeurs.some((v) => !raisonRetrait(g, v, hors)) && g.valeurs.some((v) => !raisonRetrait(g, v, { choisi: true, cles: new Set() })));
  return vide ? { erreur: 'Garde au moins une valeur vendue pour « ' + vide.option + ' ».' } : { hors_vente: cles.slice(0, 60) };
}
// La seule prise que la boutique envoie, quand le fournisseur en propose plusieurs (« EU ») ; sinon null
function priseUnique(b) {
  const brutes = liste((b && b.produit || {}).variantes).filter((x) => x && x.option && Array.isArray(x.valeurs) && x.valeurs.length).slice(0, 3), vendues = variantesVendues(b);
  for (let i = 0; i < brutes.length; i++) if (groupePrises(brutes[i]) && brutes[i].valeurs.length > 1 && vendues[i].valeurs.length === 1) return nomValeur(vendues[i].valeurs[0]);
  return null;
}
// Le produit n'existe dans aucune prise des pays de vente : { option, prises: ['US', 'UK'], voulues: ['EU'] }, ou null
function prisesManquantes(b) {
  const voulues = normesVendues(b);
  for (const g of liste((b && b.produit || {}).variantes).filter((x) => x && x.option && Array.isArray(x.valeurs) && x.valeurs.length).slice(0, 3)) {
    if (!groupePrises(g)) continue;
    const normes = g.valeurs.map((v) => normesDe(nomValeur(v)));
    if (normes.every((n) => n.length && !n.some((k) => voulues.has(k)))) return { option: String(g.option), prises: g.valeurs.map(nomValeur), voulues: Array.from(voulues) };
  }
  return null;
}
// la ligne courte d'une liste
function resume(b, extra) {
  const img = ((b.images || []).find((i) => i && i.garde !== false && i.role !== 'ecarte') || null);
  return Object.assign({
    id: b.id, slug: b.slug, nom: b.nom || (b.marque || {}).nom || 'Nouvelle boutique', statut: b.statut, statut_nom: STATUTS[b.statut] || b.statut, etape: b.etape,
    genre: estMaison(b) ? 'maison' : 'produit', maison_id: b.maison_id || null, rang: b.rang || null, secteur: estMaison(b) ? ((b.source || {}).secteur || null) : null,
    produit_nom: court(((b.contenu || {}).titre_produit) || ((b.produit || {}).nom_generique) || ((b.source || {}).titre) || '', 90),
    prix: Number((b.offre || {}).prix) || null, avancement: avancement(b), image: img ? img.chemin : null,
    couleurs: (b.da && b.da.palette) ? { fond: b.da.palette.fond, accent: b.da.palette.accent, encre: b.da.palette.encre } : null,
    ventes: reglagesDe(b).ventes, cout_usd: Number(b.cout_usd) || 0, version: b.version || 1, created_at: b.created_at, updated_at: b.updated_at, en_ligne_le: b.en_ligne_le || null
  }, extra || {});
}
// la boutique entière (pour sa page dans le Comptoir) : jamais de clé, jamais le jeton d'un fournisseur
// L'offre montrée à Louis : son économie recalculée avec les hypothèses d'aujourd'hui (la conversion selon le prix), pour
// que l'onglet Offre ne garde pas un verdict calculé avant (25 déc.)
function offreActuelle(o) {
  o = o || {};
  if (!o.economie) return o;
  let e = o.economie;
  try { e = require('./economie').actuelle(o) || e; } catch (err) { e = o.economie; }
  return Object.assign({}, o, { economie: e });
}
function publique(b, extra) {
  // (ce que la page de la boutique montre vraiment : la galerie et les rubriques ; une photo gardée mais absente dit pourquoi)
  let site = null;
  try { site = new Set(require('./vitrine').imagesPubliees(b).map((i) => i.sha)); } catch (e) { site = null; }
  return Object.assign(resume(b), {
    chaine: etatChaine(b), source: { lien: (b.source || {}).lien || null, notes: (b.source || {}).notes || '', titre: (b.source || {}).titre || null, lue: !!(b.source || {}).lue, avertissement: (b.source || {}).avertissement || null },
    produit: b.produit || {}, offre: offreActuelle(b.offre), lots: lots(b.offre || {}), variantes_vente: estMaison(b) ? [] : variantesDetail(b), marque: b.marque || {}, da: b.da || {}, contenu: b.contenu || {}, images: (b.images || []).map((i) => Object.assign(imagePublique(i), { sur_site: site ? site.has(i.sha) : null })),
    reglages: reglagesDe(b), securite_manque: securiteManque(b), controle: b.controle || {}, publie_le: b.publie_le || null, prochaine: prochaine(b),
    identite: b.identite || {}, guides: b.guides || [], dossier: b.dossier || {},
    seo: { score: ((b.dossier || {}).audit || {}).score != null ? b.dossier.audit.score : null, principal: (((b.dossier || {}).mots_cles || {}).principal || {}).mot_cle || null }
  }, extra || {});
}
function imagePublique(i) {
  return { sha: i.sha, chemin: i.chemin, largeur: i.largeur || null, hauteur: i.hauteur || null, taille: i.taille || null, source: i.source ? court(i.source, 300) : null, garde: i.garde !== false, role: i.role || 'produit', alt: i.alt || '', texte: !!i.texte, montage: !!i.montage, plateau: i.plateau ? { place: i.plateau.place, moment: i.plateau.moment, valeur: i.plateau.valeur || null } : null, ambiance: i.ambiance ? { usage: i.ambiance.usage, legende: i.ambiance.legende || null, auteur: i.ambiance.auteur || null } : null, vu: photoVue(i), genere: !!i.genere, rendu3d: !!i.rendu3d, scene: i.scene || null, studio: i.studio ? { place: i.studio.place, legende: i.studio.legende || '', note: i.studio.note || null, saison: i.studio.saison || null } : null, film: i.film ? { etat: i.film.etat || null } : null };
}

// Une photo regardée : par Nils (la fiche ou la relecture des photos), ou d'une origine sûre (déposée par Louis, faite par
// le studio, un rendu 3D). Une photo jamais regardée peut porter du texte ou la marque d'un autre vendeur : elle ne passe
// pas pour propre. (Les photos importées avant le 21 déc. n'ont pas « vu » : une note de qualité dit que Nils les a vues.)
// Une photo que Nils n'a pas reçue (le lien n'a pas été lu de son côté) n'a pas été regardée, même si un jugement a été
// écrit pour elle : la lampe en bois d'Allumo avait trois belles photos écartées comme « Photo non reçue, impossible à
// juger » (22 déc.). Elle repasse chez Nils au prochain regard.
const PHOTO_NON_RECUE = /photo (non|pas) (re[çc]ue|parvenue|visible|affich[ée]e)|impossible [àa] (juger|voir)|n'a pas pu [êe]tre (vue|charg[ée]e|affich[ée]e)|image (non|pas) (re[çc]ue|charg[ée]e)/i;
const photoNonRecue = (i) => !!i && !i.depot && !i.studio && !i.genere && !i.rendu3d && !i.plateau && !i.ambiance && PHOTO_NON_RECUE.test(String(i.alt || ''));
function photoVue(i) { return !!i && !photoNonRecue(i) && (i.vu === true || i.qualite != null || !!i.depot || !!i.studio || !!i.genere || !!i.rendu3d || !!i.plateau || !!i.ambiance); }
// (une image montée, avec ses flèches, ses vignettes et ses icônes, fait autant « marketplace » qu'une image couverte de
// texte : Iris la repère en préparant les plateaux)
function photoPropre(i) { return !!i && !i.texte && !i.montage && photoVue(i); }
// Un produit qui peut se montrer : au moins une image gardée sans texte ni montage. Les autres restent en ligne à leur
// adresse, mais une maison ne les met ni dans sa collection ni chez Google : une fiche d'usine à côté de belles images
// suffit à faire douter de toute la boutique.
const presentable = (p) => ((p && p.images) || []).some((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.texte && !i.montage && !i.ambiance);
function montrables(ps) { const ok = (ps || []).filter(presentable); return ok.length ? ok : (ps || []); }
// les photos gardées que personne n'a encore regardées (la relecture de Nils les juge)
function photosNonVues(b) { return ((b && b.images) || []).filter((i) => i && i.chemin && ((i.garde !== false && i.role !== 'ecarte') || photoNonRecue(i)) && !photoVue(i)); }

module.exports = { valeursRetirees, caracteristiquesVendues, photoNonRecue, PHOTO_NON_RECUE, estLotFournisseur, estSansSource, cleHorsVente, variantesDetail, horsVenteValide, publicationRatee, POLES, ETAPES, PAR_ETAPE, FABRICATION, CROISSANCE, MISSIONS, MAISON_FAB, MAISON_APRES, PRODUIT_FAB, PRODUIT_APRES, ATTEND_MARQUE, MARQUE_PRETE, estMaison, dansMaison, fabricationDe, croissanceDe, missionsDe, marquePrete, avecMaison, livraisonMaison, fraisPanier, EQUIPE, prochaine, rendue, vides, variantesVendues, prisesManquantes, priseUnique, STATUTS, STATUTS_COMMANDE, PAYS, REGLAGES, reglagesDe, securiteDe, securiteManque, ouvert, slugDe, prefixeCommande, arrondi, arrondiPsy, lots, fraisLivraison, plusJoursOuvres, datesLivraison, etatChaine, avancement, resume, publique, imagePublique, photoVue, photoPropre, photosNonVues, presentable, montrables };
