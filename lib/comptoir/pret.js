'use strict';
// « Prêt à vendre ? » : ce qu'il faut avoir branché avant d'ouvrir les ventes, et ce qui aide l'équipe à travailler.
// Chaque point dit son état, pourquoi il compte et où le régler. Rien n'est supposé : chaque état est lu au moment de
// la demande (la clé est-elle là, la boîte est-elle branchée, la chaîne passe-t-elle). Aucun appel dehors, aucune IA,
// et jamais une clé ni un mot de passe dans la réponse.
const K = require('./index');
const L = require('./vitrine/legal');
const P = require('./paiement');

const nb = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);

// c : le compte ; opts.vendeur, opts.boutiques : s'ils sont déjà lus
async function points(db, c, opts) {
  opts = opts || {};
  const M = require('../mail'), PUB = require('./publication'), V = require('../sites/vercel'), CJ = require('./cj'), RX = require('./equipe/reseaux'), G = require('../studio/github'), BT = require('./battement');
  const vendeur = opts.vendeur || await PUB.vendeurDe(db, c).catch(() => null);
  const bs = (opts.boutiques || await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, select: 'id,nom,marque,statut,reglages', limit: 200 }).catch(() => []));
  const nomB = (b) => (b.marque || {}).nom || b.nom;
  const k = P.cleDe(c), manque = L.manques(vendeur), bt = await BT.etat(db).catch(() => null);
  const enLigne = bs.filter((b) => b.statut === 'en_ligne'), enVente = enLigne.filter((b) => K.reglagesDe(b).ventes);
  const sansMediateur = bs.filter((b) => ['en_ligne', 'fabrication', 'prete', 'pause'].indexOf(b.statut) >= 0 && !K.reglagesDe(b).mediateur.nom);
  const out = [];
  const p = (id, groupe, fait, titre, detail, ou) => out.push({ id, groupe, fait: !!fait, titre, detail, ou: ou || null });

  /* ── obligatoire pour vendre ── */
  p('vendeur', 'vendre', !manque.length, 'Ton identité de vendeur',
    manque.length ? 'Il manque ' + manque.join(', ') + '. Sans elle : pas de mentions légales, pas de CGV, pas de facture.' : 'Complète : elle signe les mentions légales, les CGV et les factures.', { vue: 'reglages', ancre: 'rg-vendeur' });
  p('stripe', 'vendre', !!k && k.mode !== 'test', 'Le paiement (Stripe)',
    !k ? 'Aucune clé Stripe : aucun paiement possible.' : k.mode === 'test' ? 'Clé d\'essai branchée : les paiements sont fictifs, aucune vente réelle. Bien pour un essai ; à remplacer par la clé réelle avant de vendre.' : 'Clé réelle branchée (' + (k.source === 'tour' ? 'celle de la tour' : 'la tienne') + ', se termine par ' + String(k.cle).slice(-4) + ').', { vue: 'reglages', ancre: 'rg-stripe' });
  p('emails', 'vendre', M.branchee(), 'La boîte mail',
    M.branchee() ? 'Branchée : les confirmations de commande, les accusés de rétractation et les réponses partent de la boîte de la tour.' : 'Pas branchée : aucun email ne part, pas même la confirmation de commande (elle est obligatoire). Elle se règle chez Vercel, dans les variables de la tour : HQ_MAIL_USER et HQ_MAIL_PASS.', null);
  p('hebergement', 'vendre', V.branche(), 'L\'hébergement des boutiques',
    V.branche() ? 'Branché : les boutiques se mettent en ligne et se republient seules.' : 'Pas branché : aucune boutique ne peut être mise en ligne. Il se règle chez Vercel, dans les variables de la tour : HQ_VERCEL_TOKEN.', { vue: 'reglages', ancre: 'rg-boutiques' });
  p('mediateur', 'vendre', bs.length > 0 && !sansMediateur.length, 'Le médiateur de la consommation',
    !bs.length ? 'À renseigner sur chaque boutique : il est obligatoire pour vendre à des particuliers (adhésion annuelle auprès d\'un médiateur agréé).'
      : sansMediateur.length ? nb(sansMediateur.length, 'boutique ne l\'a pas', 'boutiques ne l\'ont pas') + ' : ' + sansMediateur.slice(0, 4).map(nomB).join(', ') + '. Obligatoire pour vendre à des particuliers ; son nom s\'affiche dans les CGV.' : 'Renseigné sur chaque boutique.',
    sansMediateur.length ? { vue: 'boutique', id: sansMediateur[0].id, onglet: 'vente' } : null);
  p('chaine', 'vendre', !!(bt && bt.connu && !bt.arretee && !bt.en_panne), 'La chaîne tourne',
    !bt || !bt.connu ? 'Pas encore de passage noté : elle passe toutes les cinq minutes, reviens dans un instant.' : bt.arretee ? 'Arrêtée depuis ' + BT.dureeFr(bt.age_min * 60000) + ' : les commandes ne partent plus chez le fournisseur.' : bt.en_panne ? nb(bt.en_panne, 'service en panne', 'services en panne') + ' : le détail est en bas du Pilotage.' : 'Dernier passage il y a ' + (bt.age_min < 1 ? 'moins d\'une minute' : bt.age_min + ' min') + ', ' + bt.services.length + ' services réussis.',
    { vue: 'pilotage', ancre: 'pi-chaine' });

  /* ── pour que l'équipe travaille ── */
  const s = c.secrets || {};
  p('claude', 'equipe', !!s.claude, 'La clé Claude', s.claude ? 'Branchée : l\'équipe écrit, analyse et répond sur ta clé.' : 'Pas branchée : l\'équipe ne peut ni fabriquer une boutique ni préparer une réponse. Elle se branche dans le studio (Réglages, Connexions).', { vue: 'reglages', ancre: 'rg-ia' });
  p('fal', 'equipe', !!s.fal, 'La clé fal', s.fal ? 'Branchée : logos, détourage des photos, modèle 3D, voix et musique des pubs.' : 'Pas branchée : pas de logo, pas de modèle 3D, pas de voix pour les pubs. Les vraies photos du produit, elles, n\'en ont pas besoin.', { vue: 'reglages', ancre: 'rg-ia' });
  p('cj', 'equipe', CJ.branche(c), 'Le fournisseur (CJ Dropshipping)', CJ.branche(c) ? 'Branché : vrais prix, vrais frais de port, commandes et suivi des colis par Sami.' : 'Pas branché : pas de vrais prix ni de suivi ; chaque commande fournisseur se passe à la main.', { vue: 'reglages', ancre: 'rg-cj' });
  p('usine', 'equipe', G.branche(), 'L\'usine de montage', G.branche() ? 'Branchée : les pubs vidéo et les vraies vidéos déposées se montent.' : 'Pas branchée : les vidéos ne peuvent pas être montées.', { vue: 'reglages', ancre: 'rg-videos' });
  p('reseaux', 'equipe', RX.connecte(c), 'Les réseaux sociaux (upload-post)', RX.connecte(c) ? 'Branché : Yann publie sur tes comptes, à l\'heure que tu valides.' : 'Pas branché : les pubs se téléchargent, mais ne se publient pas toutes seules.', { vue: 'reglages', ancre: 'rg-reseaux' });

  const vendre = out.filter((x) => x.groupe === 'vendre'), reste = vendre.filter((x) => !x.fait);
  return {
    pret: !reste.length, faits: out.filter((x) => x.fait).length, total: out.length, reste: reste.length, reste_noms: reste.map((x) => x.titre),
    essai: !!k && k.mode === 'test', en_ligne: enLigne.length, en_vente: enVente.length, points: out
  };
}

module.exports = { points };
