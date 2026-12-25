// L'équipe du Comptoir qui écrit : Nils (le produit), Ava (l'offre et le prix), Léna (la marque et le design),
// Basile (les textes), Rose (la relecture). Chacun fait un seul appel à Claude, sur la clé et dans le budget du jour du
// compte (lib/createurs/claude.js), et rend un travail structuré (un outil) que le code vérifie avant de le garder.
// Ce que l'IA ne fait jamais ici : la mise en page (la vitrine est fixe), les pages légales (écrites par le code),
// les chiffres de livraison et de retours affichés (calculés par le code à partir des réglages).
'use strict';
const CL = require('../createurs/claude');
const DA = require('./directions');
const I = require('./vitrine/icones');
const K = require('./index');
const E = require('./economie');
const { court, nettoie } = require('../util');

const CATEGORIES = ['maison', 'cuisine', 'deco', 'beaute', 'soin', 'sante', 'bien-etre', 'tech', 'audio', 'gaming', 'auto', 'sport', 'fitness', 'outdoor', 'jardin', 'animaux', 'enfant', 'bebe', 'mode', 'bijoux', 'accessoire', 'cadeau', 'gadget', 'outils', 'autre'];

// La doctrine de tout ce qui sera lu par un client
const DOCTRINE = `Règles d'écriture (non négociables) :
- Français de France, vouvoiement du client. Phrases courtes et concrètes. Un bénéfice dit ce qui change pour le client, avec les faits du produit.
- Rien d'inventé : aucun chiffre, aucune certification, aucun prix gagné, aucun avis ou témoignage, aucun « des milliers de clients », aucune quantité en stock, aucune garantie que les réglages ne donnent pas. Un chiffre vient de la fiche ou n'existe pas.
- Aucune promesse de santé ou de résultat (« soigne », « guérit », « élimine », « fait maigrir », « résultat garanti »), aucun superlatif invérifiable (« le meilleur », « n°1 », « révolutionnaire », « miracle », « incroyable »), aucune urgence fabriquée.
- Bannis : les tirets longs, les émojis, les points d'exclamation en série, et les tics d'IA : « Découvrez », « Plongez », « Que vous soyez... ou... », « Dans un monde où », « sublimer », « allier », « véritable », « incontournable », « expérience unique », « conçu pour vous », « élevez », « l'alliée idéale », « en toute sérénité », « au quotidien » en fin de phrase.
- On écrit comme une marque qui connaît son produit et respecte son client : précis, sobre, parfois drôle, jamais racoleur.`;

// un texte d'agent ou de Louis : jamais de balise (la vitrine échappe tout, mais une balise n'a rien à faire dans un texte)
function u(x) { return x == null ? '' : String(x).replace(/<\/?[a-z][^<>]{0,200}>/gi, '').replace(/[<>]/g, ''); }
// après le tiret long remplacé : pas d'espaces doublés ni de virgules en double
const espaces = (t) => String(t).replace(/[ \t\u00a0]{2,}/g, ' ').replace(/,\s*,/g, ',').replace(/ +\n/g, '\n').trim();
function liste(xs, n) { return (Array.isArray(xs) ? xs : []).map((x) => espaces(nettoie(court(u(x), 240)))).filter(Boolean).slice(0, n || 10); }
const propre = (x, n) => espaces(nettoie(court(u(x), n || 300)));

/* ── Nils : la fiche du produit ── */
const OUTIL_FICHE = {
  name: 'fiche_produit', description: 'Rend la fiche factuelle du produit et le tri des photos.',
  input_schema: {
    type: 'object', required: ['nom_generique', 'nom_court', 'categorie', 'resume', 'images', 'verdict'],
    properties: {
      nom_generique: { type: 'string', description: 'Le nom générique du produit en français, sans marque (ex. « Lampe de lecture à pince rechargeable »).' },
      nom_court: { type: 'string', description: 'Le nom commun au singulier, en minuscules, pour « 1 lampe » (un ou deux mots).' },
      categorie: { type: 'string', enum: CATEGORIES },
      resume: { type: 'string', description: 'Deux ou trois phrases factuelles : ce que c\'est, ce que ça fait.' },
      caracteristiques: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, valeur: { type: 'string' } }, required: ['nom', 'valeur'] }, description: 'Seulement ce que la source dit (dimensions, matière, autonomie, puissance...), en français, avec les unités.' },
      contenu_boite: { type: 'array', items: { type: 'string' } },
      usages: { type: 'array', items: { type: 'string' }, description: 'Les situations où on s\'en sert.' },
      problemes: { type: 'array', items: { type: 'string' }, description: 'Les gênes concrètes qu\'il règle.' },
      public: { type: 'string', description: 'Qui l\'achète, en une phrase.' },
      variantes: { type: 'array', items: { type: 'object', properties: { option: { type: 'string', description: 'Couleur, Taille, Modèle...' }, valeurs: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, couleur: { type: 'string', description: 'code hexadécimal si c\'est une couleur' }, image: { type: 'integer', description: 'numéro de la photo qui la montre, -1 sinon' }, autre_modele: { type: 'boolean', description: 'true si cette valeur est en fait un AUTRE objet que le produit de la fiche (autre forme, autre abat-jour, autre modèle : la photo qui la montre n\'est pas le même objet) ; false pour une couleur, une taille, une finition ou une option du même objet' } }, required: ['nom'] } } }, required: ['option', 'valeurs'] } },
      prix_source: { type: 'object', properties: { montant: { type: 'number' }, devise: { type: 'string' } } },
      cout_estime_eur: { type: 'number', description: 'Le coût d\'achat probable en euros si la source est un fournisseur (AliExpress, CJ, 1688, Alibaba...), 0 si inconnu.' },
      livraison: { type: 'object', properties: { depuis: { type: 'string', enum: ['chine', 'ue', 'france', 'inconnu'] }, delai_min: { type: 'integer' }, delai_max: { type: 'integer' } } },
      images: { type: 'array', description: 'Une entrée par photo montrée, dans l\'ordre.', items: { type: 'object', required: ['index', 'garder', 'role'], properties: {
        index: { type: 'integer' }, garder: { type: 'boolean', description: 'false si floue, en double, hors sujet, ou couverte de texte chinois ou promotionnel' },
        role: { type: 'string', enum: ['produit', 'ambiance', 'detail', 'schema', 'taille', 'ecarte'] }, fond_blanc: { type: 'boolean', description: 'produit détouré sur fond blanc ou très clair uni' },
        texte_incruste: { type: 'boolean', description: 'true dès qu\'un texte est ajouté SUR la photo, même petit et même en anglais : titre, slogan, étiquette, pastille, légende, flèche commentée. false seulement pour une photo sans aucune inscription ajoutée (ce qui est imprimé sur le produit lui-même ne compte pas). Une photo avec texte ne va jamais telle quelle sur la page produit.' }, qualite: { type: 'integer', minimum: 1, maximum: 5 }, alt: { type: 'string', description: 'texte alternatif en français, descriptif, sans marque' }, vue: { type: 'boolean', description: 'false si cette photo ne t\'est pas parvenue ou reste illisible : elle n\'est alors ni gardée ni écartée, on te la remontrera' } } } },
      points_vigilance: { type: 'array', items: { type: 'string' }, description: 'Réglementation et prudence : produit électrique (CE), cosmétique, contact alimentaire, jouet (EN 71), batterie, promesses à éviter...' },
      manques: { type: 'array', items: { type: 'string' }, description: 'Ce qui manque pour bien vendre (photo d\'ambiance, dimensions...).' },
      verdict: { type: 'object', required: ['vendable', 'raison'], properties: { vendable: { type: 'boolean', description: 'false si contrefaçon, réplique d\'une marque, produit interdit ou dangereux' }, raison: { type: 'string' } } }
    }
  }
};
async function fiche(db, c, entree) {
  const system = `Tu es Nils, le sourcing d'une petite marque e-commerce française. Tu lis une page produit (souvent un fournisseur chinois) et ses photos, et tu en tires une fiche FACTUELLE et propre, en français.
Tu traduis et nettoies les titres de fournisseurs (« 2026 New LED Clip Light USB Rechargeable... » devient « Lampe de lecture à pince rechargeable »). Tu ne gardes que ce que la source affirme ; ce que tu ne sais pas reste vide.
Les photos : tu en vois quelques-unes, numérotées à partir de 0. Tu écartes celles couvertes de texte promotionnel ou chinois, les floues, les doublons. Une photo qui porte du texte ajouté, même en anglais et même petit (titre, pastilles, légendes), est marquée texte_incruste : elle fait « fiche de marketplace » et la vitrine ne la montre pas. Le rôle « ambiance » = le produit utilisé dans un vrai décor ; « produit » = le produit seul ; « detail » = gros plan.
Les variantes : un fournisseur glisse parfois un autre objet dans la même fiche (un lampadaire à abat-jour droit dans la fiche d'un lampadaire plissé, une autre forme vendue comme « Noir »). Cette valeur-là est marquée autre_modele : la boutique ne la vend pas sous le nom et les photos du produit.
Une marque connue, un logo déposé, une réplique : verdict non vendable (contrefaçon). Un produit réglementé : tu le signales dans points_vigilance.`;
  const p = entree.page || {};
  const prompt = [
    'Lien donné : ' + (entree.lien || 'aucun'),
    p.lue ? 'Page lue (' + p.type + ').' : 'La page n\'a pas pu être lue : travaille avec les notes et les photos.',
    p.titre ? 'Titre de la page : ' + p.titre : '', p.marque ? 'Marque indiquée par la page : ' + p.marque : '',
    p.prix ? 'Prix sur la page : ' + p.prix + ' ' + (p.devise || '') : '',
    (p.variantes || []).length ? 'Variantes trouvées : ' + JSON.stringify(p.variantes.map((v) => ({ option: v.option, valeurs: v.valeurs.map((x) => x.nom) }))) : '',
    p.description ? 'Description de la page :\n' + court(p.description, 2500) : '',
    p.texte ? 'Texte de la page (extrait) :\n' + court(p.texte, 6000) : '',
    entree.notes ? 'Notes de Louis (à respecter) : ' + entree.notes : '',
    'Photos montrées : ' + (entree.nbImages || 0) + ' (numérotées de 0 à ' + Math.max(0, (entree.nbImages || 1) - 1) + ').'
  ].filter(Boolean).join('\n\n');
  const res = await CL.appeler(db, c, { usage: 'idees', system, prompt, outil: OUTIL_FICHE, images: entree.images || [], maxTokens: 4000 });
  const s = res.sortie || {};
  const out = {
    nom_generique: propre(s.nom_generique, 120), nom_court: propre(s.nom_court, 30).toLowerCase() || 'produit', categorie: CATEGORIES.indexOf(s.categorie) >= 0 ? s.categorie : 'autre',
    resume: propre(s.resume, 600), caracteristiques: (Array.isArray(s.caracteristiques) ? s.caracteristiques : []).filter((x) => x && x.nom && x.valeur).slice(0, 16).map((x) => ({ nom: propre(x.nom, 60), valeur: propre(x.valeur, 120) })),
    contenu_boite: liste(s.contenu_boite, 10), usages: liste(s.usages, 8), problemes: liste(s.problemes, 8), public: propre(s.public, 240),
    variantes: (Array.isArray(s.variantes) ? s.variantes : []).filter((v) => v && v.option && Array.isArray(v.valeurs) && v.valeurs.length > 1).slice(0, 3).map((v) => ({ option: propre(v.option, 30), valeurs: v.valeurs.filter((x) => x && x.nom).slice(0, 12).map((x) => Object.assign({ nom: propre(x.nom, 40), couleur: DA.hex(x.couleur) || null, image_index: Number.isInteger(x.image) && x.image >= 0 ? x.image : null }, x.autre_modele === true ? { autre_modele: true } : {})) })),
    prix_source: s.prix_source && Number(s.prix_source.montant) > 0 ? { montant: Number(s.prix_source.montant), devise: propre(s.prix_source.devise || 'EUR', 6) } : null,
    cout_estime_eur: Number(s.cout_estime_eur) > 0 ? Math.round(Number(s.cout_estime_eur) * 100) / 100 : null,
    livraison: s.livraison && typeof s.livraison === 'object' ? { depuis: ['chine', 'ue', 'france', 'inconnu'].indexOf(s.livraison.depuis) >= 0 ? s.livraison.depuis : 'inconnu', delai_min: Math.max(1, Math.min(40, Math.round(Number(s.livraison.delai_min) || 0))) || null, delai_max: Math.max(1, Math.min(60, Math.round(Number(s.livraison.delai_max) || 0))) || null } : { depuis: 'inconnu' },
    images: Array.isArray(s.images) ? s.images : [], points_vigilance: liste(s.points_vigilance, 8), manques: liste(s.manques, 8),
    verdict: { vendable: !(s.verdict && s.verdict.vendable === false), raison: propre((s.verdict || {}).raison, 300) }
  };
  return { fiche: out, cout: res.cout, modele: res.modele };
}

/* ── Ava : l'offre et le prix ── */
const OUTIL_OFFRE = {
  name: 'offre', description: 'Rend l\'offre : cible, angle, prix, lots, livraison, retours.',
  input_schema: {
    type: 'object', required: ['public_cible', 'angle', 'promesse', 'prix', 'lots', 'livraison', 'retours_jours'],
    properties: {
      public_cible: { type: 'string' }, angle: { type: 'string', description: 'L\'angle de vente principal : la promesse unique qui donne envie, vraie.' },
      promesse: { type: 'string', description: 'Une phrase de valeur, simple, vraie.' },
      objections: { type: 'array', items: { type: 'object', properties: { objection: { type: 'string' }, reponse: { type: 'string' } } } },
      prix: { type: 'number', description: 'Prix de vente TTC en euros, terminé par ,90 (ex. 29.9).' },
      justification_prix: { type: 'string' },
      lots: { type: 'array', items: { type: 'object', properties: { quantite: { type: 'integer', minimum: 1, maximum: 5 }, remise_pct: { type: 'number', minimum: 0, maximum: 35 } }, required: ['quantite', 'remise_pct'] }, description: '1 à 3 lots. Des lots seulement si on rachète ce produit en plusieurs exemplaires (cadeau, famille, consommable).' },
      livraison: { type: 'object', required: ['gratuite', 'delai_min', 'delai_max'], properties: { gratuite: { type: 'boolean' }, prix: { type: 'number' }, seuil_gratuite: { type: 'number' }, delai_min: { type: 'integer', description: 'jours ouvrés de transport, au plus tôt' }, delai_max: { type: 'integer', description: 'jours ouvrés de transport, au plus tard' } } },
      retours_jours: { type: 'integer', minimum: 14, maximum: 60 },
      idees_contenu: { type: 'array', items: { type: 'string' }, description: 'Trois idées de vidéos courtes pour vendre ce produit sur TikTok et Instagram (le geste, le problème, la démonstration).' }
    }
  }
};
async function offre(db, c, b, extra) {
  const f = b.produit || {};
  extra = extra || {};
  // (les pièces d'une maison d'architecture ont des prix ronds : 690 €, 1 290 €, jamais 689,90 € qui fait solderie)
  const rond = !!b.maison_id && DA.plan(b.da) === 'architecture';
  const system = `Tu es Ava, la stratège e-commerce. Tu fixes une offre qui se vend en publicité sur TikTok, Meta et Google, et qui reste rentable.
La tour a calculé l'économie exacte du produit à plusieurs prix (coût rendu en France avec port, droit de douane de 3 € et TVA d'import, frais Stripe, emballage, puis la marge avant pub, le coût par vente maximum et ce que donne un scénario de pub moyen). Tu choisis un prix dans cette grille ou entre deux lignes, en le justifiant par la marge ET par le prix accepté par la niche (études de Camille et Victor). Un prix où la marge ne couvre pas un coût par vente réaliste n'est pas une offre : dis-le. Jamais un prix où la marge est négative : la tour refuse de mettre en vente une pièce à perte (si la niche n'accepte pas un prix sans perte, ce produit n'est pas vendable ici, dis-le dans la justification).
${rond ? 'C\'est une pièce d\'une maison de design : un prix rond, sans centimes (90 €, 690 €, 1 290 €), jamais ,90 ni ,99 qui font solderie. Un lot seulement pour une vraie paire (deux lampes de chevet, deux chaises), sinon aucun.' : 'Les prix finissent par ,90.'} La livraison offerte est intégrée au prix quand le produit coûte moins de 50 € ; au-delà, un seuil peut avoir du sens. Les délais viennent du fournisseur choisi par Sami : tu restes prudente, un retard coûte plus qu'un délai annoncé long.
Les lots ont une vraie raison (on en offre, on en met un par pièce, c'est un consommable) et font monter le panier sans payer plus de pub. Aucune fausse remise : la remise d'un lot est réelle.`;
  const prompt = [
    'Fiche : ' + JSON.stringify({ nom: f.nom_generique, categorie: f.categorie, resume: f.resume, caracteristiques: f.caracteristiques, usages: f.usages, problemes: f.problemes, public: f.public }),
    'Prix vu sur la source : ' + (f.prix_source ? f.prix_source.montant + ' ' + f.prix_source.devise : 'inconnu') + '. Coût d\'achat : ' + (f.cout_estime_eur ? f.cout_estime_eur + ' €' : 'inconnu') + (f.fournisseur ? ' (fournisseur retenu : ' + f.fournisseur.nom + ', coût rendu ' + f.fournisseur.cout_rendu + ' €)' : '') + '.',
    'Expédition depuis : ' + ((f.livraison || {}).depuis || 'inconnu') + (f.livraison && f.livraison.delai_min ? ' (' + f.livraison.delai_min + ' à ' + f.livraison.delai_max + ' jours selon le fournisseur)' : '') + '.',
    extra.grille ? 'Grille de la tour (prix TTC : marge avant pub, coût par vente maximum, ROAS de rentabilité, bénéfice par vente au scénario moyen) : ' + JSON.stringify(extra.grille) : '',
    extra.etudes ? 'Études de l\'équipe : ' + extra.etudes : '',
    (b.source || {}).notes ? 'Notes de Louis (à respecter) : ' + b.source.notes : ''
  ].filter(Boolean).join('\n\n');
  const res = await CL.appeler(db, c, { usage: 'idees', system, prompt, outil: OUTIL_OFFRE, maxTokens: 2500 });
  const s = res.sortie || {};
  let prix = Math.round(Math.max(1, Number(s.prix) || 0) * 100) / 100;
  if (rond) prix = prix >= 100 ? Math.round(prix / 10) * 10 : Math.max(1, Math.round(prix));
  else if (prix >= 5) prix = Math.floor(prix) + 0.9;
  const l = s.livraison || {};
  const out = {
    public_cible: propre(s.public_cible, 300), angle: propre(s.angle, 300), promesse: propre(s.promesse, 200),
    objections: (Array.isArray(s.objections) ? s.objections : []).filter((x) => x && x.objection).slice(0, 5).map((x) => ({ objection: propre(x.objection, 160), reponse: propre(x.reponse, 300) })),
    prix: Math.round(prix * 100) / 100, justification_prix: propre(s.justification_prix, 500),
    lots: (Array.isArray(s.lots) && s.lots.length ? s.lots : [{ quantite: 1, remise_pct: 0 }]).slice(0, 3).map((x) => ({ quantite: Math.max(1, Math.min(5, Math.round(Number(x.quantite) || 1))), remise_pct: Math.max(0, Math.min(35, Number(x.remise_pct) || 0)) })),
    livraison: { gratuite: l.gratuite !== false, prix: Math.max(0, Math.round((Number(l.prix) || 0) * 100) / 100), seuil_gratuite: Math.max(0, Number(l.seuil_gratuite) || 0) || null, delai_min: Math.max(1, Math.min(30, Math.round(Number(l.delai_min) || 6))), delai_max: Math.max(1, Math.min(45, Math.round(Number(l.delai_max) || 12))) },
    retours_jours: Math.max(14, Math.min(60, Math.round(Number(s.retours_jours) || 30))),
    idees_contenu: liste(s.idees_contenu, 5)
  };
  if (out.livraison.delai_max <= out.livraison.delai_min) out.livraison.delai_max = out.livraison.delai_min + 3;
  if (out.livraison.gratuite) { out.livraison.prix = 0; out.livraison.seuil_gratuite = null; }
  return { offre: out, cout: res.cout, modele: res.modele };
}

/* ── Léna : la marque et la direction artistique ── */
function outilMarque() {
  return {
    name: 'marque_da', description: 'Rend la marque (nom, slogan, ton) et la direction artistique de la boutique.',
    input_schema: {
      type: 'object', required: ['noms', 'nom', 'slogan', 'ton', 'direction', 'accent', 'hero', 'raison'],
      properties: {
        noms: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, raison: { type: 'string' } } }, description: 'Trois propositions.' },
        nom: { type: 'string', description: 'Le nom retenu : court (4 à 9 lettres), facile à dire et à écrire en français, mémorisable, pas un mot générique seul, pas une marque connue.' },
        slogan: { type: 'string', description: '60 caractères au plus, concret.' },
        ton: { type: 'string', description: 'La voix de la marque en une phrase.' },
        direction: { type: 'string', enum: DA.IDS },
        accent: { type: 'string', description: 'La couleur d\'accent, en hexadécimal, tirée du produit ou de son univers.' },
        hero: { type: 'string', enum: Object.keys(DA.HEROS), description: 'immersif seulement s\'il existe une vraie photo d\'ambiance.' },
        raison: { type: 'string' }
      }
    }
  };
}
async function marque(db, c, b, images) {
  const f = b.produit || {}, o = b.offre || {};
  const ambiance = (b.images || []).some((i) => i.role === 'ambiance' && i.garde !== false && !i.texte);
  const system = `Tu es Léna, directrice de marque. Tu donnes à un produit une marque qui inspire confiance et une direction artistique qui lui va, choisie dans un catalogue fixe (la mise en page est déjà faite : tu choisis le visage, pas la structure).
Le nom : court, sonore, qui évoque l'usage ou la sensation sans le décrire platement (« Lumo » pour une lampe, pas « LampePro »), qui ne copie aucune marque existante. Le slogan : concret, une image ou un bénéfice, jamais une généralité.
La direction : celle qui correspond au produit ET à son acheteur. L'accent : une couleur qui existe dans le produit ou son univers, assez soutenue pour un bouton.`;
  const prompt = [
    'Produit : ' + JSON.stringify({ nom: f.nom_generique, categorie: f.categorie, resume: f.resume, public: f.public, usages: f.usages }),
    'Offre : ' + JSON.stringify({ prix: o.prix, public: o.public_cible, angle: o.angle, promesse: o.promesse }),
    'Catalogue des directions : ' + JSON.stringify(DA.catalogue()),
    'Photo d\'ambiance disponible : ' + (ambiance ? 'oui' : 'non (donc pas de héros immersif)') + '.',
    (b.source || {}).notes ? 'Notes de Louis (à respecter, surtout s\'il donne un nom ou une couleur) : ' + b.source.notes : ''
  ].filter(Boolean).join('\n\n');
  const res = await CL.appeler(db, c, { usage: 'idees', system, prompt, outil: outilMarque(), images: images || [], maxTokens: 1800 });
  const s = res.sortie || {};
  const direction = DA.IDS.indexOf(s.direction) >= 0 ? s.direction : DA.pourCategorie(f.categorie);
  let hero = Object.keys(DA.HEROS).indexOf(s.hero) >= 0 ? s.hero : null;
  if (hero === 'immersif' && !ambiance) hero = null;
  const nom = propre(s.nom, 30).replace(/[^\p{L}\p{N} '&.-]/gu, '').trim() || 'Ma boutique';
  return {
    marque: { nom, slogan: propre(s.slogan, 90), ton: propre(s.ton, 240), propositions: (Array.isArray(s.noms) ? s.noms : []).filter((x) => x && x.nom).slice(0, 3).map((x) => ({ nom: propre(x.nom, 30), raison: propre(x.raison, 200) })) },
    da: DA.composer({ direction, accent: s.accent, hero, raison: propre(s.raison, 400) }), cout: res.cout, modele: res.modele
  };
}

/* ── Basile : les textes de la boutique ── */
const T = { type: 'string' };
const OUTIL_TEXTES = {
  name: 'textes', description: 'Rend tous les textes de la boutique.',
  input_schema: {
    type: 'object', required: ['titre_produit', 'accroche', 'puces', 'description', 'hero', 'benefices', 'details', 'comparaison', 'etapes', 'manifeste', 'faq', 'garantie', 'cta_final', 'seo'],
    properties: {
      titre_produit: { type: 'string', description: 'Le nom affiché du produit : « Marque, la/le + nom générique court » (ex. « Lumo, la lampe de lecture à pince »), 50 caractères au plus.' },
      nom_court: { type: 'string', description: 'Le nom commun au singulier pour « 1 lampe ».' },
      surtitre: { type: 'string', description: 'Deux à quatre mots au-dessus du titre (la catégorie, dite joliment).' },
      accroche: { type: 'string', description: 'La promesse sous le titre, 90 caractères au plus.' },
      puces: { type: 'array', items: T, description: 'Trois bénéfices, 45 caractères au plus chacun, concrets, avec un fait quand il existe.' },
      description: { type: 'string', description: 'Deux courts paragraphes séparés par une ligne vide.' },
      hero: { type: 'object', properties: { surtitre: T, titre: { type: 'string', description: 'Une phrase forte de 3 à 8 mots (héros immersif ou éditorial).' }, texte: { type: 'string', description: 'Une phrase.' } }, required: ['titre'] },
      benefices: { type: 'object', required: ['titre', 'items'], properties: { etiquette: T, titre: T, texte: T, items: { type: 'array', items: { type: 'object', required: ['icone', 'titre', 'texte'], properties: { icone: { type: 'string', enum: I.BENEFICES }, titre: { type: 'string', description: '40 caractères au plus' }, texte: { type: 'string', description: '140 caractères au plus' } } } } } },
      details: { type: 'array', items: { type: 'object', required: ['titre', 'texte'], properties: { titre: T, texte: T } }, description: 'Deux ou trois arguments développés (un titre fort, deux phrases).' },
      comparaison: { type: 'object', properties: { etiquette: T, titre: T, titre_sans: T, titre_avec: T, sans: { type: 'array', items: T }, avec: { type: 'array', items: T } }, description: 'Trois lignes de chaque côté, qui se répondent : la vie sans le produit, la vie avec.' },
      etapes: { type: 'object', properties: { etiquette: T, titre: T, items: { type: 'array', items: { type: 'object', properties: { titre: T, texte: T } } } }, description: 'Trois étapes d\'utilisation, un verbe chacune.' },
      manifeste: { type: 'string', description: 'Une phrase de marque, 120 caractères au plus, qui donne une conviction.' },
      faq: { type: 'array', items: { type: 'object', required: ['q', 'r'], properties: { q: T, r: T } }, description: 'Trois à cinq vraies questions sur le PRODUIT (usage, compatibilité, entretien, taille). Jamais sur la livraison, les retours ou le paiement.' },
      garantie: { type: 'object', properties: { titre: T, texte: T } },
      cta_final: { type: 'object', properties: { titre: T, texte: T } },
      seo: { type: 'object', properties: { titre: { type: 'string', description: '60 caractères au plus' }, description: { type: 'string', description: '155 caractères au plus' } } }
    }
  }
};
async function textes(db, c, b, extra) {
  extra = extra || {};
  const f = b.produit || {}, o = b.offre || {}, m = b.marque || {}, r = K.reglagesDe(b);
  const d = K.datesLivraison(o, r);
  const system = `Tu es Basile, le rédacteur de la marque ${m.nom || ''}. Tu écris toute la boutique d'un seul produit : chaque mot doit aider à acheter, ou rassurer, ou faire sourire. Rien de décoratif.
${DOCTRINE}
Faits que le code affiche lui-même (ne les répète pas dans la FAQ, ne les contredis jamais) : livraison en ${d.jours_min} à ${d.jours_max} jours ouvrés, ${o.livraison && o.livraison.gratuite ? 'livraison offerte' : 'livraison payante'}, ${r.retours_jours} jours pour changer d'avis, paiement sécurisé par Stripe.`;
  const prompt = [
    'Marque : ' + JSON.stringify({ nom: m.nom, slogan: m.slogan, ton: m.ton }),
    'Produit : ' + JSON.stringify({ nom: f.nom_generique, nom_court: f.nom_court, resume: f.resume, caracteristiques: f.caracteristiques, contenu_boite: f.contenu_boite, usages: f.usages, problemes: f.problemes, public: f.public, variantes: K.variantesVendues(b).map((v) => ({ option: v.option, valeurs: v.valeurs.map((x) => x.nom) })) }),
    'Offre : ' + JSON.stringify({ prix: o.prix, public: o.public_cible, angle: o.angle, promesse: o.promesse, objections: o.objections }),
    'À éviter (Nils) : ' + JSON.stringify(f.points_vigilance || []),
    extra.marque ? 'Plateforme, voix et lexique de la marque (à suivre) : ' + extra.marque : '',
    extra.etudes ? 'Ce que vivent et disent les clients, et la place à prendre face aux concurrents (écris avec LEURS mots, réponds à LEURS objections) : ' + extra.etudes : '',
    extra.seo ? 'SEO (Sofia) : ' + extra.seo + '. Le titre SEO commence par le mot-clé principal ; la description le reprend ; la FAQ répond aux questions que les gens tapent.' : '',
    (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''
  ].filter(Boolean).join('\n\n');
  const res = await CL.appeler(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL_TEXTES, maxTokens: 7000 });
  return { contenu: nettoyerContenu(res.sortie || {}), cout: res.cout, modele: res.modele };
}
function nettoyerContenu(s) {
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const it = (xs, n, f) => (Array.isArray(xs) ? xs : []).filter(Boolean).slice(0, n).map(f);
  const bn = obj(s.benefices), cmp = obj(s.comparaison), et = obj(s.etapes), h = obj(s.hero), g = obj(s.garantie), cf = obj(s.cta_final), seo = obj(s.seo);
  return {
    titre_produit: propre(s.titre_produit, 70), nom_court: propre(s.nom_court, 30).toLowerCase(), surtitre: propre(s.surtitre, 40), accroche: propre(s.accroche, 130),
    puces: liste(s.puces, 4).map((x) => court(x, 70)), description: espaces(nettoie(court(u(s.description), 900))),
    hero: { surtitre: propre(h.surtitre, 40), titre: propre(h.titre, 80), texte: propre(h.texte, 200) },
    benefices: { etiquette: propre(bn.etiquette, 40), titre: propre(bn.titre, 90), texte: propre(bn.texte, 200), items: it(bn.items, 4, (x) => ({ icone: I.BENEFICES.indexOf(x.icone) >= 0 ? x.icone : 'check', titre: propre(x.titre, 60), texte: propre(x.texte, 200) })) },
    details: it(s.details, 3, (x) => ({ titre: propre(x.titre, 90), texte: propre(x.texte, 360) })).filter((x) => x.titre),
    comparaison: { etiquette: propre(cmp.etiquette, 40), titre: propre(cmp.titre, 90), titre_sans: propre(cmp.titre_sans, 30), titre_avec: propre(cmp.titre_avec, 40), sans: liste(cmp.sans, 5), avec: liste(cmp.avec, 5) },
    etapes: { etiquette: propre(et.etiquette, 40), titre: propre(et.titre, 90), items: it(et.items, 3, (x) => ({ titre: propre(x.titre, 40), texte: propre(x.texte, 160) })).filter((x) => x.titre) },
    manifeste: propre(s.manifeste, 140), faq: it(s.faq, 6, (x) => ({ q: propre(x.q, 140), r: propre(x.r, 600) })).filter((x) => x.q && x.r),
    garantie: { titre: propre(g.titre, 60), texte: propre(g.texte, 240) }, cta_final: { titre: propre(cf.titre, 90), texte: propre(cf.texte, 240) },
    seo: { titre: propre(seo.titre, 70), description: propre(seo.description, 170) }
  };
}

/* ── Rose : la relecture ── */
const OUTIL_RELECTURE = {
  name: 'relecture', description: 'Rend la relecture : note, corrections exactes, alertes, blocage éventuel.',
  input_schema: {
    type: 'object', required: ['note', 'corrections', 'alertes', 'bloquant'],
    properties: {
      note: { type: 'number', minimum: 0, maximum: 10 },
      corrections: { type: 'array', items: { type: 'object', required: ['champ', 'avant', 'apres', 'raison'], properties: { champ: { type: 'string', description: 'chemin du texte, ex. « benefices.items.2.texte » ou « accroche »' }, avant: { type: 'string', description: 'le texte exact à remplacer' }, apres: T, raison: T } } },
      alertes: { type: 'array', items: T, description: 'Ce que Louis doit savoir ou vérifier avant de vendre (réglementation, promesse risquée, photo manquante...).' },
      bloquant: { type: 'boolean', description: 'true seulement si la boutique ne doit pas être mise en vente (contrefaçon, produit interdit, promesse de santé indéfendable).' },
      raison_blocage: T
    }
  }
};
async function relecture(db, c, b) {
  const f = b.produit || {};
  const system = `Tu es Rose, la relectrice exigeante de la boutique (et sa juriste du quotidien). Tu vérifies chaque texte contre les faits de la fiche et contre la loi française de la consommation (pratiques commerciales trompeuses, allégations de santé, superlatifs invérifiables).
${DOCTRINE}
Tu corriges toi-même ce qui ne va pas (corrections exactes : le texte « avant » doit être recopié à l'identique). Tu notes sur 10 la boutique telle qu'elle sera après tes corrections. Tu ne bloques que pour une vraie raison.`;
  const prompt = ['Fiche (les seuls faits autorisés) : ' + JSON.stringify({ nom: f.nom_generique, resume: f.resume, caracteristiques: f.caracteristiques, contenu_boite: f.contenu_boite, points_vigilance: f.points_vigilance, verdict: f.verdict }),
    'Textes : ' + JSON.stringify(b.contenu || {})].join('\n\n');
  const res = await CL.appeler(db, c, { usage: 'juger', system, prompt, outil: OUTIL_RELECTURE, maxTokens: 3500 });
  const s = res.sortie || {};
  return {
    relecture: {
      note: Math.max(0, Math.min(10, Math.round((Number(s.note) || 0) * 10) / 10)), alertes: liste(s.alertes, 8),
      corrections: (Array.isArray(s.corrections) ? s.corrections : []).filter((x) => x && x.champ && typeof x.avant === 'string' && typeof x.apres === 'string').slice(0, 30).map((x) => ({ champ: court(u(x.champ), 80), avant: u(x.avant), apres: nettoie(u(x.apres)), raison: propre(x.raison, 200) })),
      bloquant: s.bloquant === true, raison_blocage: propre(s.raison_blocage, 300)
    }, cout: res.cout, modele: res.modele
  };
}
// Applique les corrections de Rose (seulement celles dont le texte « avant » est retrouvé tel quel)
function appliquer(contenu, corrections) {
  const c = JSON.parse(JSON.stringify(contenu || {}));
  const faites = [], ratees = [];
  (corrections || []).forEach((x) => {
    const chemin = String(x.champ || '').split('.').filter(Boolean);
    let parent = c;
    for (let k = 0; k < chemin.length - 1; k++) { parent = parent == null ? null : parent[/^\d+$/.test(chemin[k]) ? Number(chemin[k]) : chemin[k]]; }
    const cle = chemin[chemin.length - 1];
    const cleV = /^\d+$/.test(cle || '') ? Number(cle) : cle;
    if (parent && typeof parent[cleV] === 'string' && x.avant && parent[cleV].indexOf(x.avant) >= 0) { parent[cleV] = parent[cleV].split(x.avant).join(x.apres); faites.push(x); }
    else ratees.push(x);
  });
  return { contenu: c, faites, ratees };
}

// Les mots du garde-fou de la marge, les mêmes partout (contrôle, mise en ligne, offre d'Ava)
const eurs = (x) => (Math.round(Number(x) * 100) / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') + ' €';
const pct = (x) => String(Math.round(Number(x) * 100) / 100).replace('.', ',') + ' %';
function textePerte(ec) {
  const u = ec.unite;
  return 'À ' + eurs(u.prix) + ', chaque vente perd ' + eurs(Math.abs(u.marge)) + ' avant même la pub (coût rendu ' + eurs(u.cout_rendu.total) + ') : la tour ne met pas en vente une pièce à perte.' +
    (ec.prix_sans_perte ? ' Sans perte dès ' + eurs(ec.prix_sans_perte) + (ec.prix_rentable_moyen ? ', rentable avec la pub dès ' + eurs(ec.prix_rentable_moyen) : '') + '.' : '') + ' Monte le prix (onglet Offre) ou archive la pièce.';
}
function texteSansPub(ec) {
  const u = ec.unite;
  return 'La pub ne se paie pas à ' + eurs(u.prix) + ' : il faudrait que ' + pct(ec.seuil_conversion) + ' des visiteurs achètent, une boutique neuve en convertit plutôt ' + pct(ec.conversion_attendue) + ' à ce prix. Cette pièce vivra du trafic gratuit : les campagnes payantes la laissent de côté.' + (ec.prix_rentable_moyen ? ' Rentable avec la pub dès ' + eurs(ec.prix_rentable_moyen) + '.' : '');
}

// Les contrôles du code, sans IA : ce qui doit être vrai avant de mettre en vente
const INTERDITS = /\b(révolutionnaire|miracle|miraculeu\w*|incroyable|meilleur(e)? du march[ée]|n°\s?1|numéro un|guérit|soigne|garanti(e)? à vie|100 ?% efficace|clinically|cliniquement prouvé|des milliers de clients|plus que \d+ en stock)\b/i;
function verifier(b, vendeur) {
  const out = [];
  const c = b.contenu || {}, o = b.offre || {}, f = b.produit || {};
  const imgs = (b.images || []).filter((i) => i.garde !== false && i.role !== 'ecarte');
  if (!imgs.length) out.push({ niveau: 'bloquant', texte: 'Aucune photo gardée : ajoute au moins une photo du produit.' });
  else if (imgs.length < 3) out.push({ niveau: 'conseil', texte: 'Seulement ' + imgs.length + ' photo(s) : 4 à 6 photos vendent mieux (le produit seul, utilisé, en détail).' });
  const nonVues = K.photosNonVues(b).length;
  if (nonVues) out.push({ niveau: 'attention', texte: nonVues + (nonVues > 1 ? ' photos gardées n\'ont' : ' photo gardée n\'a') + ' jamais été regardée' + (nonVues > 1 ? 's' : '') + ' par Nils : ' + (nonVues > 1 ? 'elles peuvent' : 'elle peut') + ' porter du texte ou la marque d\'un autre vendeur. Onglet Photos, « Les faire regarder ».' });
  if (!(o.prix > 0)) out.push({ niveau: 'bloquant', texte: 'Pas de prix.' });
  if (!o.economie && f.cout_estime_eur && o.prix > 0 && o.prix <= f.cout_estime_eur) out.push({ niveau: 'bloquant', texte: 'Le prix (' + eurs(o.prix) + ') ne couvre même pas le coût d\'achat estimé (' + eurs(f.cout_estime_eur) + ') : la tour ne met pas en vente une pièce à perte. Monte le prix (onglet Offre).' });
  else if (f.cout_estime_eur && o.prix && o.prix < f.cout_estime_eur * 2) out.push({ niveau: 'attention', texte: 'Prix bas : ' + o.prix + ' € pour un coût d\'achat estimé à ' + f.cout_estime_eur + ' € (moins de 2 fois). La pub risque de manger la marge.' });
  if (f.verdict && f.verdict.vendable === false) out.push({ niveau: 'bloquant', texte: 'Nils juge ce produit non vendable : ' + (f.verdict.raison || 'contrefaçon ou produit interdit') + '.' });
  // un appareil qui n'existe dans aucune prise des pays de vente ne se branche pas chez le client
  const pm = K.prisesManquantes(b);
  if (pm) out.push({ niveau: 'bloquant', texte: 'Ce produit n\'existe qu\'en prise ' + pm.prises.join(', ') + ' : aucune ne se branche ' + (pm.voulues.indexOf('EU') >= 0 ? 'en France' : 'dans tes pays de vente') + '. Choisis un fournisseur qui a la prise ' + (pm.voulues.indexOf('EU') >= 0 ? 'européenne (EU)' : pm.voulues.join(', ')) + ', ou un autre produit.' });
  const tout = JSON.stringify(c);
  // des textes écrits quand la boutique proposait toutes les prises du fournisseur : ils parlent d'un choix qui n'existe plus
  const pu = K.priseUnique(b), mp = pu && tout.match(/quelle prise[^"?]{0,60}\?|choisi(r|ssez)[^".?!]{0,40}prise[^".?!]{0,40}/i);
  if (mp) out.push({ niveau: 'conseil', texte: 'Les textes parlent encore d\'un choix de prise (« ' + mp[0].trim() + ' ») : la boutique n\'envoie que la prise ' + pu + ', sans rien demander. Retire ce passage dans l\'onglet Textes.' });
  // des textes écrits avant qu'une version sorte de la vente (sans ampoule, autre modèle, décochée) : ils la promettent encore
  const offreTxt = JSON.stringify({ faq: o.faq, objections: o.objections, arguments: o.arguments });
  const retiree = K.valeursRetirees(b).find((v) => v.nom.length >= 5 && new RegExp('(^|[^a-zà-ÿ0-9])' + v.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-zà-ÿ0-9])', 'i').test(tout + offreTxt));
  if (retiree) out.push({ niveau: 'attention', texte: 'Les textes parlent encore de « ' + retiree.nom + ' », que la boutique ne vend plus : refais la mission « Les textes » (elle réécrit avec les seules versions vendues).' });
  const m = tout.match(INTERDITS);
  if (m) out.push({ niveau: 'attention', texte: 'Expression à risque dans les textes : « ' + m[0] + ' ».' });
  if (/[—–]/.test(tout)) out.push({ niveau: 'conseil', texte: 'Un tiret long traîne dans les textes.' });
  // le garde-fou de la marge : une pièce à perte ne part pas en ligne (le lampadaire plissé d'Allumo perdait 36 € par
  // vente et a été mis en vente, 22 déc.) ; une pièce que la pub ne paie pas vit du trafic gratuit, sans campagne
  const ec = E.actuelle(o), eco = ec && ec.unite;
  if (eco && eco.marge <= 0) out.push({ niveau: 'bloquant', texte: textePerte(ec) });
  else if (eco && ec.verdict === 'difficile') out.push({ niveau: 'attention', texte: texteSansPub(ec) });
  const L = require('./vitrine/legal');
  const manque = L.manques(vendeur);
  if (manque.length) out.push({ niveau: 'bloquant', texte: 'Mentions légales incomplètes : il manque ' + manque.join(', ') + ' (Réglages, Vendeur).' });
  const r = K.reglagesDe(b);
  if (!r.mediateur.nom) out.push({ niveau: 'attention', texte: 'Médiateur de la consommation non renseigné : obligatoire pour vendre aux particuliers (environ 50 à 100 € par an, ex. CM2C, Medicys). Réglages de la boutique.' });
  return out;
}

// Ce qu'une maison doit avoir avant d'ouvrir : le vendeur complet, son accueil, au moins un produit validé
function verifierMaison(m, vendeur, produits) {
  const out = [];
  const c = m.contenu || {};
  const L = require('./vitrine/legal');
  const manque = L.manques(vendeur);
  if (manque.length) out.push({ niveau: 'bloquant', texte: 'Mentions légales incomplètes : il manque ' + manque.join(', ') + ' (Réglages, Vendeur).' });
  if (!(c.hero && c.hero.titre)) out.push({ niveau: 'bloquant', texte: 'L\'accueil de la maison n\'est pas écrit (mission « L\'accueil de la maison »).' });
  if (!(produits || []).length) out.push({ niveau: 'bloquant', texte: 'Aucun produit validé : valide l\'assortiment de la maison.' });
  const tout = JSON.stringify(c);
  const mi = tout.match(INTERDITS);
  if (mi) out.push({ niveau: 'attention', texte: 'Expression à risque dans l\'accueil : « ' + mi[0] + ' ».' });
  if (/[—–]/.test(tout)) out.push({ niveau: 'conseil', texte: 'Un tiret long traîne dans l\'accueil.' });
  if (!K.reglagesDe(m).mediateur.nom) out.push({ niveau: 'attention', texte: 'Médiateur de la consommation non renseigné : obligatoire pour vendre aux particuliers (environ 50 à 100 € par an, ex. CM2C, Medicys). Réglages de la maison.' });
  return out;
}

/* ── Nils relit des photos que la fiche n'a pas montrées ──
   La fiche ne voit que les premières photos. Les autres restaient « propres » faute d'avoir été regardées, et une photo
   couverte de texte anglais (« Versatile, fits all cups ») s'est retrouvée sur la page de Moufli (21 déc.). Ici, seul le
   regard sur les photos : rien du produit ne change. */
const OUTIL_PHOTOS = { name: 'relire_photos', description: 'Rend le jugement de chaque photo montrée.', input_schema: { type: 'object', required: ['images'], properties: { images: OUTIL_FICHE.input_schema.properties.images } } };
async function photos(db, c, entree) {
  const system = `Tu es Nils, le sourcing d'une petite marque e-commerce française. Tu regardes des photos du produit « ${propre(entree.produit || 'le produit', 120)} », numérotées à partir de 0, et tu juges chacune, sans rien inventer.
Une photo qui porte du texte ajouté, même en anglais et même petit (titre, pastilles, légendes, flèches commentées), est marquée texte_incruste : elle fait « fiche de marketplace » et la vitrine ne la montre pas. Ce qui est imprimé sur le produit lui-même ne compte pas. Tu écartes les floues, les doublons, les hors sujet, et une photo qui montre une marque ou un logo d'un autre vendeur.`;
  const res = await CL.appeler(db, c, { usage: 'idees', system, prompt: 'Photos montrées : ' + (entree.images || []).length + ' (numérotées de 0 à ' + Math.max(0, (entree.images || []).length - 1) + '). Une entrée par photo, dans l\'ordre.', outil: OUTIL_PHOTOS, images: entree.images || [], maxTokens: 2000 });
  return { images: Array.isArray((res.sortie || {}).images) ? res.sortie.images : [], cout: res.cout };
}

module.exports = { textePerte, texteSansPub, verifierMaison, fiche, photos, offre, marque, textes, relecture, appliquer, verifier, nettoyerContenu, DOCTRINE, CATEGORIES, OUTIL_FICHE, OUTIL_PHOTOS, OUTIL_OFFRE, OUTIL_TEXTES, OUTIL_RELECTURE, outilMarque, u, espaces, liste, propre };
