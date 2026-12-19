'use strict';
// « Prêt à vendre ? » : ce qu'il faut avoir branché avant d'ouvrir les ventes, et ce qui aide l'équipe à travailler.
// Chaque point dit son état, pourquoi il compte et où le régler. Rien n'est supposé : chaque état est lu au moment de
// la demande (la clé est-elle là, la boîte est-elle branchée, la chaîne passe-t-elle). Aucun appel dehors, aucune IA,
// et jamais une clé ni un mot de passe dans la réponse.
const K = require('./index');
const L = require('./vitrine/legal');
const P = require('./paiement');

const nb = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);

// L'état de la clé Claude du compte : absente, refusée par Claude, sans crédit, ou en état de marche
function etatClaude(c) {
  const k = ((c && c.secrets) || {}).claude;
  if (!k) return { etat: 'absente', ok: false, detail: 'Pas branchée : l\'équipe ne peut ni proposer un produit, ni fabriquer un site, ni préparer une réponse. Colle ta clé ci-dessous.' };
  if (k.etat === 'refusee') return { etat: 'refusee', ok: false, detail: 'Refusée par Claude (clé supprimée, expirée ou désactivée)' + (k.message ? ' : ' + String(k.message).replace(/^Claude a refusé la clé /, 'depuis ') : '') + '. L\'équipe est à l\'arrêt : crée une nouvelle clé et colle-la.' };
  if (k.etat === 'credit') return { etat: 'credit', ok: false, detail: 'Branchée, mais ton compte Claude n\'a plus de crédit ou a atteint sa limite de dépense : l\'équipe est à l\'arrêt tant que tu n\'as pas rechargé.' };
  return { etat: 'ok', ok: true, detail: 'Branchée : l\'équipe écrit, analyse et répond sur ta clé.' };
}

// c : le compte ; opts.vendeur, opts.boutiques : s'ils sont déjà lus. (L'onglet « Vente » d'une boutique s'appelle « reglages » dans la page.)
async function points(db, c, opts) {
  opts = opts || {};
  const M = require('../mail'), PUB = require('./publication'), V = require('../sites/vercel'), CJ = require('./cj'), RX = require('./equipe/reseaux'), G = require('../studio/github'), BT = require('./battement');
  const vendeur = opts.vendeur || await PUB.vendeurDe(db, c).catch(() => null);
  const bs = (opts.boutiques || await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, select: 'id,nom,marque,statut,reglages,genre,maison_id,produit', limit: 200 }).catch(() => []));
  const nomB = (b) => (b.marque || {}).nom || b.nom;
  const k = P.cleDe(c), manque = L.manques(vendeur), bt = await BT.etat(db).catch(() => null);
  const enLigne = bs.filter((b) => b.statut === 'en_ligne'), enVente = enLigne.filter((b) => K.reglagesDe(b).ventes);
  // (un produit d'une maison a le médiateur de sa maison ; une maison n'a pas de produit à elle, donc pas de fiche de sécurité)
  const sansMediateur = bs.filter((b) => !b.maison_id && ['en_ligne', 'fabrication', 'prete', 'pause'].indexOf(b.statut) >= 0 && !K.reglagesDe(b).mediateur.nom);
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
    sansMediateur.length ? { vue: 'boutique', id: sansMediateur[0].id, onglet: 'reglages' } : null);
  const sansSecurite = bs.filter((b) => !K.estMaison(b) && ['en_ligne', 'fabrication', 'prete', 'pause'].indexOf(b.statut) >= 0 && K.securiteManque(b).length);
  p('securite', 'vendre', bs.length > 0 && !sansSecurite.length, 'La sécurité du produit',
    !bs.length ? 'À renseigner sur chaque boutique : le fabricant et, s\'il est établi hors de l\'Union européenne, une personne responsable dans l\'Union (règlement 2023/988). Ces informations viennent du fournisseur.'
      : sansSecurite.length ? nb(sansSecurite.length, 'fiche est incomplète', 'fiches sont incomplètes') + ' : ' + sansSecurite.slice(0, 4).map(nomB).join(', ') + '. Sur ' + nomB(sansSecurite[0]) + ', il manque ' + K.securiteManque(sansSecurite[0]).join(', ') + '. Obligatoire pour vendre dans l\'Union européenne (règlement 2023/988) ; à demander au fournisseur.' : 'Chaque fiche donne le fabricant' + (bs.some((b) => K.reglagesDe(b).securite.hors_ue) ? ' et la personne responsable dans l\'Union européenne.' : '.'),
    sansSecurite.length ? { vue: 'boutique', id: sansSecurite[0].id, onglet: 'reglages' } : null);
  p('chaine', 'vendre', !!(bt && bt.connu && !bt.arretee && !bt.en_panne), 'La chaîne tourne',
    !bt || !bt.connu ? 'Pas encore de passage noté : elle passe toutes les cinq minutes, reviens dans un instant.' : bt.arretee ? 'Arrêtée depuis ' + BT.dureeFr(bt.age_min * 60000) + ' : les commandes ne partent plus chez le fournisseur.' : bt.en_panne ? nb(bt.en_panne, 'service en panne', 'services en panne') + ' : le détail est en bas du Pilotage.' : 'Dernier passage il y a ' + (bt.age_min < 1 ? 'moins d\'une minute' : bt.age_min + ' min') + ', ' + bt.services.length + ' services réussis.',
    { vue: 'pilotage', ancre: 'pi-chaine' });

  /* ── pour que l'équipe travaille ── */
  const s = c.secrets || {};
  // (la clé peut être là et ne plus marcher : Claude l'a refusée, ou le compte n'a plus de crédit. L'état est noté par
  // le dernier appel ; il est lu ici, sans rien appeler)
  const ec = etatClaude(c);
  p('claude', 'equipe', ec.ok, 'La clé Claude', ec.detail, { vue: 'reglages', ancre: 'rg-ia' });
  p('fal', 'equipe', !!s.fal, 'La clé fal', s.fal ? 'Branchée : logos, détourage des photos, modèle 3D, voix et musique des pubs.' : 'Pas branchée : pas de logo, pas de modèle 3D, pas de voix pour les pubs. Les vraies photos du produit, elles, n\'en ont pas besoin.', { vue: 'reglages', ancre: 'rg-ia' });
  p('cj', 'equipe', CJ.branche(c), 'Le fournisseur (CJ Dropshipping)', CJ.branche(c) ? 'Branché : vrais prix, vrais frais de port, commandes et suivi des colis par Sami.' : 'Pas branché : pas de vrais prix ni de suivi ; chaque commande fournisseur se passe à la main.', { vue: 'reglages', ancre: 'rg-cj' });
  p('usine', 'equipe', G.branche(), 'L\'usine de montage', G.branche() ? 'Branchée : les pubs vidéo et les vraies vidéos déposées se montent.' : 'Pas branchée : les vidéos ne peuvent pas être montées.', { vue: 'reglages', ancre: 'rg-videos' });
  // (un seul des deux services suffit : WoopSocial ou upload-post)
  const parOu = ['woopsocial', 'uploadpost'].filter((sv) => RX.branche(c, sv)).map((sv) => RX.SERVICES[sv]);
  p('reseaux', 'equipe', RX.connecte(c), 'Les réseaux sociaux', RX.connecte(c) ? 'Branché (' + parOu.join(' et ') + ') : Yann publie sur tes comptes, à l\'heure que tu valides.' : 'Pas branché : les pubs se téléchargent, mais ne se publient pas toutes seules.', { vue: 'reglages', ancre: 'rg-reseaux' });

  const vendre = out.filter((x) => x.groupe === 'vendre'), reste = vendre.filter((x) => !x.fait);
  return {
    pret: !reste.length, faits: out.filter((x) => x.fait).length, total: out.length, reste: reste.length, reste_noms: reste.map((x) => x.titre),
    essai: !!k && k.mode === 'test', en_ligne: enLigne.length, en_vente: enVente.length, points: out
  };
}

module.exports = { points, etatClaude };
