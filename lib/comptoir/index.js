// Le Comptoir (/comptoir) : la machine à boutiques e-commerce de la tour. Un produit entre (un lien, des photos, une
// idée), une boutique sort : la fiche, l'offre et le prix, la marque et sa direction artistique, les textes, la
// relecture, la mise en ligne, puis le paiement, les commandes et les messages des clients. Une seule vitrine
// (lib/comptoir/vitrine.js) : seuls le produit, les images, les textes et la direction artistique changent.
// Ici : la chaîne et son équipe, les réglages d'une boutique, les lots et les prix, les dates de livraison, ce que la
// page reçoit d'une boutique (jamais une clé).
'use strict';
const { court, sansAccents } = require('../util');
const C = require('../createurs');

// La chaîne, dans l'ordre. Les six premières étapes fabriquent la boutique et la mettent en ligne ; les suivantes
// arrivent mission après mission (bientot : affichées, pas encore branchées).
const ETAPES = [
  { id: 'produit', nom: 'Le produit', agent: 'nils', fait: 'Lit la page du produit et ses photos, et n\'en garde que les faits.' },
  { id: 'offre', nom: 'L\'offre et le prix', agent: 'ava', fait: 'Choisit le client, l\'angle, le prix, les lots et la livraison.' },
  { id: 'marque', nom: 'La marque et le design', agent: 'lena', fait: 'Trouve le nom, le ton et la direction artistique de la boutique.' },
  { id: 'textes', nom: 'Les textes', agent: 'basile', fait: 'Écrit toute la boutique, de l\'accroche à la FAQ.' },
  { id: 'controle', nom: 'La relecture', agent: 'rose', fait: 'Relit tout : promesses, loi, cohérence, fautes. Corrige ou bloque.' },
  { id: 'mise_en_ligne', nom: 'La mise en ligne', agent: 'theo', fait: 'Publie la boutique et vérifie qu\'elle répond.' },
  { id: 'contenus', nom: 'Photos et vidéos', agent: 'kenza', fait: 'Photos d\'ambiance et vidéos de pub à partir du produit.', bientot: true },
  { id: 'diffusion', nom: 'TikTok, Instagram, Facebook', agent: 'yann', fait: 'Publie les vidéos au bon moment, sur chaque réseau.', bientot: true },
  { id: 'ventes', nom: 'Pubs et relances', agent: 'max', fait: 'Pixels, campagnes, paniers abandonnés, avis après livraison.', bientot: true },
  { id: 'sav', nom: 'Service client', agent: 'alma', fait: 'Répond aux emails des clients avec leur commande sous les yeux.', bientot: true },
  { id: 'fournisseur', nom: 'Fournisseur', agent: 'sami', fait: 'Passe les commandes au fournisseur et suit les colis.', bientot: true }
];
const PAR_ETAPE = Object.fromEntries(ETAPES.map((e) => [e.id, e]));
const FABRICATION = ETAPES.filter((e) => !e.bientot).map((e) => e.id);

const EQUIPE = {
  nils: { prenom: 'Nils', couleur: '#0EA5A4', metier: 'Sourcing' },
  ava: { prenom: 'Ava', couleur: '#F59E0B', metier: 'Stratégie et prix' },
  lena: { prenom: 'Léna', couleur: '#EC4899', metier: 'Marque et design' },
  basile: { prenom: 'Basile', couleur: '#8B5CF6', metier: 'Rédaction' },
  rose: { prenom: 'Rose', couleur: '#EF4444', metier: 'Relecture et loi' },
  theo: { prenom: 'Théo', couleur: '#3B82F6', metier: 'Mise en ligne' },
  kenza: { prenom: 'Kenza', couleur: '#F97316', metier: 'Contenus' },
  yann: { prenom: 'Yann', couleur: '#06B6D4', metier: 'Réseaux' },
  max: { prenom: 'Max', couleur: '#22C55E', metier: 'Acquisition' },
  alma: { prenom: 'Alma', couleur: '#A855F7', metier: 'Service client' },
  sami: { prenom: 'Sami', couleur: '#64748B', metier: 'Fournisseurs' }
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
  mediateur: { nom: '', url: '' } // obligatoire pour vendre à des particuliers (Code de la consommation, L612-1)
};
function reglagesDe(b) {
  const r = (b && b.reglages) || {};
  const pays = (Array.isArray(r.pays) ? r.pays : REGLAGES.pays).filter((p) => PAYS[p]);
  return Object.assign({}, REGLAGES, r, {
    pays: pays.length ? pays : ['FR'],
    ventes: r.ventes === true,
    retours_jours: Math.max(14, Math.min(100, Math.round(Number(r.retours_jours) || REGLAGES.retours_jours))),
    preparation_jours: Math.max(0, Math.min(10, Math.round(Number(r.preparation_jours != null ? r.preparation_jours : REGLAGES.preparation_jours)))),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email || '')) ? String(r.email).trim() : '',
    mediateur: { nom: court((r.mediateur || {}).nom || '', 120), url: /^https?:\/\//.test(String((r.mediateur || {}).url || '')) ? court(r.mediateur.url, 200) : '' }
  });
}

// Qui ouvre le Comptoir : le compte de Louis, et les comptes à qui il l'a ouvert (reglages.comptoir)
function ouvert(c) { return !!c && c.statut === 'active' && (C.estLouis(c) || (c.reglages || {}).comptoir === true); }

// Un nom de boutique en adresse : minuscules, sans accents, tirets
function slugDe(nom) {
  const s = sansAccents(nom).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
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
function lots(offre) {
  const prix = arrondi((offre && offre.prix) || 0);
  const brutes = Array.isArray(offre && offre.lots) && offre.lots.length ? offre.lots : [{ quantite: 1, remise_pct: 0 }];
  const vus = new Set();
  const out = [];
  brutes.forEach((l) => {
    const q = Math.max(1, Math.min(10, Math.round(Number(l.quantite) || 1)));
    if (vus.has(q)) return;
    vus.add(q);
    const brut = arrondi(prix * q);
    const pct = Math.max(0, Math.min(40, Number(l.remise_pct) || 0));
    let total = q === 1 || !pct ? brut : arrondiPsy(brut * (1 - pct / 100));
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
function etatChaine(b) {
  const ch = (b && b.chaine) || {};
  return ETAPES.map((e) => {
    const x = ch[e.id] || {};
    return { id: e.id, nom: e.nom, agent: e.agent, fait: e.fait, bientot: !!e.bientot, etat: e.bientot ? 'bientot' : (x.etat || 'attente'), le: x.le || null, cout: Number(x.cout) || 0, note: x.note || null, erreur: x.erreur || null, essais: x.essais || 0, duree: x.duree || null };
  });
}
function avancement(b) {
  const ch = (b && b.chaine) || {};
  const faites = FABRICATION.filter((id) => (ch[id] || {}).etat === 'fait').length;
  return { faites, total: FABRICATION.length };
}
// la ligne courte d'une liste
function resume(b, extra) {
  const img = ((b.images || []).find((i) => i && i.garde !== false && i.role !== 'ecarte') || null);
  return Object.assign({
    id: b.id, slug: b.slug, nom: b.nom || (b.marque || {}).nom || 'Nouvelle boutique', statut: b.statut, statut_nom: STATUTS[b.statut] || b.statut, etape: b.etape,
    produit_nom: court(((b.contenu || {}).titre_produit) || ((b.produit || {}).nom_generique) || ((b.source || {}).titre) || '', 90),
    prix: Number((b.offre || {}).prix) || null, avancement: avancement(b), image: img ? img.chemin : null,
    couleurs: (b.da && b.da.palette) ? { fond: b.da.palette.fond, accent: b.da.palette.accent, encre: b.da.palette.encre } : null,
    ventes: reglagesDe(b).ventes, cout_usd: Number(b.cout_usd) || 0, version: b.version || 1, created_at: b.created_at, updated_at: b.updated_at, en_ligne_le: b.en_ligne_le || null
  }, extra || {});
}
// la boutique entière (pour sa page dans le Comptoir) : jamais de clé, jamais le jeton d'un fournisseur
function publique(b, extra) {
  return Object.assign(resume(b), {
    chaine: etatChaine(b), source: { lien: (b.source || {}).lien || null, notes: (b.source || {}).notes || '', titre: (b.source || {}).titre || null, lue: !!(b.source || {}).lue, avertissement: (b.source || {}).avertissement || null },
    produit: b.produit || {}, offre: b.offre || {}, lots: lots(b.offre || {}), marque: b.marque || {}, da: b.da || {}, contenu: b.contenu || {}, images: (b.images || []).map(imagePublique),
    reglages: reglagesDe(b), controle: b.controle || {}, publie_le: b.publie_le || null
  }, extra || {});
}
function imagePublique(i) {
  return { sha: i.sha, chemin: i.chemin, largeur: i.largeur || null, hauteur: i.hauteur || null, taille: i.taille || null, source: i.source ? court(i.source, 300) : null, garde: i.garde !== false, role: i.role || 'produit', alt: i.alt || '', texte: !!i.texte };
}

module.exports = { ETAPES, PAR_ETAPE, FABRICATION, EQUIPE, STATUTS, STATUTS_COMMANDE, PAYS, REGLAGES, reglagesDe, ouvert, slugDe, prefixeCommande, arrondi, arrondiPsy, lots, fraisLivraison, plusJoursOuvres, datesLivraison, etatChaine, avancement, resume, publique, imagePublique };
