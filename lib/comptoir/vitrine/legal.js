// Les pages légales d'une boutique, écrites par le code (jamais par l'IA) à partir de l'identité du vendeur et des
// réglages de vente : mentions légales (LCEN), conditions générales de vente aux consommateurs (droit de
// rétractation, garanties légales avec l'encadré imposé par l'article D. 211-2 du Code de la consommation,
// médiation), livraison et retours (avec le formulaire de rétractation), confidentialité (RGPD). La rétractation en
// ligne (« Renoncer au contrat ici », article L. 221-21) a sa page dans index.js.
// La plateforme européenne de règlement en ligne des litiges a fermé le 20 juillet 2025 (règlement (UE) 2024/3228) :
// plus de lien à afficher. Le médiateur de la consommation, lui, reste obligatoire (articles L. 612-1 et L. 616-1).
'use strict';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HEBERGEUR = { nom: 'Vercel Inc.', adresse: '440 N Barranca Ave #4133, Covina, CA 91723, États-Unis', site: 'https://vercel.com' };

// Le vendeur tel qu'il doit apparaître (une entreprise individuelle porte « EI » ou « entrepreneur individuel »)
// La mention de franchise en base de TVA. Depuis le 1er septembre 2026 la référence est le code des impositions sur les
// biens et services ; l'ancienne (art. 293 B du CGI) reste admise jusqu'au 31 décembre 2027 (fiche « Tout savoir sur la
// facturation » de entreprendre.service-public.gouv.fr, vérifiée le 7 août 2026). On écrit la nouvelle, et on rappelle l'ancienne.
const FRANCHISE = 'TVA non applicable, art. L. 223 et s. du code des impositions sur les biens et services (anciennement art. 293 B du CGI)';
const FRANCHISE_COURTE = 'TVA non applicable (art. L. 223 et s. du CIBS)';
function vendeur(id) {
  id = id || {};
  const personne = [id.prenom, id.nom].filter(Boolean).join(' ');
  const ei = /individuel|micro|\bei\b|auto/i.test(String(id.forme || '')) || (!id.forme && personne);
  const nomLegal = ei ? (personne ? personne + ', entrepreneur individuel (EI)' : (id.entreprise || '')) : (id.entreprise || personne);
  const commercial = ei && id.entreprise && id.entreprise.toLowerCase() !== personne.toLowerCase() ? id.entreprise : null;
  const adresse = [id.adresse, [id.cp, id.ville].filter(Boolean).join(' '), id.pays && !/^france$/i.test(id.pays) ? id.pays : ''].filter(Boolean).join(', ');
  return { nomLegal, commercial, personne, adresse, siret: id.siret || '', telephone: id.telephone || '', email: id.email || '', forme: id.forme || (ei ? 'Entreprise individuelle' : ''), franchise: id.tva !== 'assujetti' };
}
// Le rappel du contrat, à mettre dans l'email de confirmation. Le client doit recevoir sur un support durable (son
// email, pas un lien vers une page qui peut changer) la confirmation du contrat avec ses informations, accompagnée du
// formulaire type de rétractation (article L. 221-13 du code de la consommation). r : les réglages de vente de la
// boutique ; base : l'adresse de la boutique. Les mêmes règles que les CGV, en plus court.
function contratTexte(vendeurBrut, r, base) {
  const v = vendeur(vendeurBrut || {});
  r = r || {};
  const jours = Number(r.retours_jours) || 14;
  const qui = [v.nomLegal, v.adresse, v.siret ? 'SIRET ' + v.siret : '', v.email].filter(Boolean).join(', ');
  const med = r.mediateur && r.mediateur.nom ? r.mediateur.nom + (r.mediateur.url ? ' (' + String(r.mediateur.url).replace(/^https?:\/\//, '').replace(/\/$/, '') + ')' : '') : null;
  return [
    'Votre contrat, à garder',
    qui ? 'Le vendeur : ' + qui + '.' : null,
    'Le droit de rétractation : vous avez 14 jours à compter de la réception du produit pour vous rétracter, sans donner de raison' + (jours > 14 ? ' (nous allongeons ce délai à ' + jours + ' jours)' : '') + '. ' + (base ? 'En ligne : ' + base + 'retractation/ ; ou par email, ou avec le formulaire ci-dessous.' : 'Dites-le-nous par email, ou avec le formulaire ci-dessous.') + ' Vous renvoyez le produit au plus tard 14 jours après nous avoir informés ; les frais de retour sont à votre charge, sauf produit défectueux ou erreur de notre part. Nous vous remboursons tout ce que vous avez payé, livraison standard comprise, au plus tard 14 jours après avoir été informés de votre décision (nous pouvons attendre d\'avoir reçu le produit, ou la preuve de son envoi).',
    'Formulaire de rétractation (facultatif : à compléter et à nous renvoyer seulement si vous voulez vous rétracter)\nÀ l\'attention de ' + ([v.nomLegal, v.adresse, v.email].filter(Boolean).join(', ') || 'notre service client') + ' :\nJe vous notifie par la présente ma rétractation du contrat portant sur la vente du bien ci-dessous :\nCommandé le / reçu le :\nNuméro de commande :\nNom du consommateur :\nAdresse du consommateur :\nSignature (uniquement en cas de notification sur papier) :\nDate :',
    'Les garanties : la garantie légale de conformité (2 ans à compter de la délivrance du bien) et la garantie des vices cachés s\'appliquent à votre achat, sans frais pour vous.',
    med ? 'En cas de litige : après une réclamation écrite auprès de notre service client, vous pouvez saisir gratuitement le médiateur de la consommation dont nous relevons : ' + med + '.' : null,
    base ? 'Les conditions générales de vente : ' + base + 'cgv/' : null
  ].filter(Boolean).join('\n\n');
}
function manques(id) {
  const v = vendeur(id), out = [];
  if (!v.nomLegal) out.push('le nom du vendeur');
  if (!v.adresse) out.push('l\'adresse du vendeur');
  if (!v.siret) out.push('le numéro SIRET');
  if (!v.email) out.push('une adresse email de contact');
  return out;
}

function mentions(ctx) {
  const v = vendeur(ctx.vendeur);
  return '<h1>Mentions légales</h1>' +
    '<h2>Éditeur du site</h2><p>' + esc(ctx.nom) + ' est édité par <strong>' + esc(v.nomLegal || 'le vendeur') + '</strong>' + (v.commercial ? ' (nom commercial : ' + esc(v.commercial) + ')' : '') + '.<br>' +
    (v.adresse ? 'Adresse : ' + esc(v.adresse) + '<br>' : '') + (v.siret ? 'SIRET : ' + esc(v.siret) + '<br>' : '') +
    (v.email ? 'Email : <a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a><br>' : '') + (v.telephone ? 'Téléphone : ' + esc(v.telephone) + '<br>' : '') +
    (v.franchise ? FRANCHISE + '.' : '') + '</p>' +
    '<p>Directeur de la publication : ' + esc(v.personne || v.nomLegal || 'le vendeur') + '.</p>' +
    '<h2>Hébergement</h2><p>' + HEBERGEUR.nom + ', ' + HEBERGEUR.adresse + ' (<a href="' + HEBERGEUR.site + '" rel="noopener">vercel.com</a>).</p>' +
    '<h2>Propriété intellectuelle</h2><p>Les textes, la mise en page et la marque ' + esc(ctx.nom) + ' appartiennent à l\'éditeur. Les reproduire sans accord écrit est interdit.</p>' +
    '<h2>Données personnelles</h2><p>Voir la <a ' + ctx.lien('confidentialite') + '>politique de confidentialité</a>.</p>';
}

function cgv(ctx) {
  const v = vendeur(ctx.vendeur), r = ctx.reglages, liv = ctx.livraison;
  const pays = ctx.pays.join(', ');
  const med = r.mediateur && r.mediateur.nom ? '<strong>' + esc(r.mediateur.nom) + '</strong>' + (r.mediateur.url ? ' (<a href="' + esc(r.mediateur.url) + '" rel="noopener">' + esc(r.mediateur.url.replace(/^https?:\/\//, '')) + '</a>)' : '') : null;
  return '<h1>Conditions générales de vente</h1>' +
    '<p>En vigueur au ' + esc(ctx.date) + '. Elles s\'appliquent à toute commande passée sur ce site par un consommateur.</p>' +
    '<h2>1. Le vendeur</h2><p>' + esc(v.nomLegal || 'Le vendeur') + (v.commercial ? ', nom commercial ' + esc(v.commercial) : '') + (v.adresse ? ', ' + esc(v.adresse) : '') + (v.siret ? ', SIRET ' + esc(v.siret) : '') + '. Contact : ' + (v.email ? '<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : 'via la page <a ' + ctx.lien('contact') + '>Contact</a>') + '.</p>' +
    '<h2>2. Les produits</h2><p>Les caractéristiques essentielles de chaque produit sont présentées sur sa fiche. Les photos sont aussi fidèles que possible ; une légère différence de teinte selon l\'écran ne constitue pas un défaut. Les produits sont proposés dans la limite des stocks disponibles chez nos fournisseurs : si un produit commandé n\'est plus disponible, vous êtes prévenu et remboursé sans délai.</p>' +
    '<h2>3. Les prix</h2><p>Les prix sont indiqués en euros, toutes taxes comprises' + (v.franchise ? ' (' + FRANCHISE.replace(' (anciennement', ', anciennement').replace(/\)$/, '') + ')' : '') + '. Les frais de livraison sont indiqués avant le paiement. Le prix facturé est celui affiché au moment de la commande.</p>' +
    '<h2>4. La commande</h2><p>Vous choisissez vos produits, vérifiez votre panier, puis réglez sur la page de paiement sécurisée de notre prestataire Stripe. La commande est ferme une fois le paiement accepté ; un email de confirmation vous est envoyé avec son numéro. Nous pouvons refuser une commande anormale ou passée de mauvaise foi.</p>' +
    '<h2>5. Le paiement</h2><p>Le paiement se fait en ligne, par carte bancaire ou par les autres moyens proposés sur la page de paiement. Il est débité à la commande. Vos données bancaires sont traitées par Stripe et ne nous sont jamais transmises. Une facture est établie pour chaque commande : vous la téléchargez depuis la page « Suivi de commande », avec votre email et votre numéro de commande.</p>' +
    '<h2>6. La livraison</h2><p>Nous livrons à l\'adresse indiquée lors du paiement, dans les pays suivants : ' + esc(pays) + '. Le délai de livraison indiqué sur la fiche produit et sur la page de paiement est de ' + liv.jours_min + ' à ' + liv.jours_max + ' jours ouvrés à compter de la commande. Un numéro de suivi vous est communiqué dès l\'expédition. À défaut de livraison dans le délai convenu, ou au plus tard 30 jours après la commande, vous pouvez annuler la commande après nous avoir demandé de livrer dans un délai supplémentaire raisonnable resté sans effet (articles L. 216-1 et L. 216-6 du Code de la consommation) ; vous êtes alors remboursé au plus tard 14 jours après. Le risque de perte ou d\'endommagement vous est transféré à la réception du colis.</p>' +
    '<h2>7. Le droit de rétractation</h2><p>Vous disposez de <strong>14 jours</strong> à compter de la réception du produit pour vous rétracter, sans avoir à vous justifier (article L. 221-18 du Code de la consommation)' + (r.retours_jours > 14 ? ' ; nous allongeons ce délai à <strong>' + r.retours_jours + ' jours</strong>' : '') + '. Le plus simple : le lien <a ' + ctx.lien('retractation') + '>Renoncer au contrat ici</a>, en bas de chaque page. Si vous utilisez cette fonctionnalité en ligne, nous vous envoyons dans les meilleurs délais un accusé de réception par email, avec le contenu de votre rétractation, sa date et son heure. Vous pouvez aussi nous le dire par email ou par la page <a ' + ctx.lien('contact') + '>Contact</a>, ou utiliser le modèle de formulaire de la page <a ' + ctx.lien('livraison-retours') + '>Livraison et retours</a>, ce n\'est pas obligatoire. Vous renvoyez le produit au plus tard 14 jours après nous avoir informés ; les frais de retour sont à votre charge, sauf produit défectueux ou erreur de notre part. Nous vous remboursons tous les montants versés, frais de livraison initiaux compris (hors supplément pour une livraison plus chère que la livraison standard), au plus tard 14 jours après avoir été informés de votre décision, par le même moyen de paiement ; nous pouvons attendre d\'avoir reçu le produit ou la preuve de son expédition. Votre responsabilité n\'est engagée que pour la dépréciation du produit résultant de manipulations autres que celles nécessaires pour en établir la nature, les caractéristiques et le bon fonctionnement. Sont exclus du droit de rétractation les biens descellés après la livraison qui ne peuvent être renvoyés pour des raisons d\'hygiène ou de protection de la santé, et les biens confectionnés selon vos spécifications (article L. 221-28).</p>' +
    '<h2>8. Les garanties légales</h2>' +
    '<div class="encadre">' + ENCADRE + '</div>' +
    '<p>Pour toute demande au titre des garanties, contactez-nous en indiquant votre numéro de commande : nous organisons la réparation, le remplacement ou le remboursement, sans frais pour vous.</p>' +
    '<h2>9. Le service client</h2><p>Par email' + (v.email ? ' (<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>)' : '') + ' ou par la page <a ' + ctx.lien('contact') + '>Contact</a>. Nous répondons en général sous 48 heures ouvrées.</p>' +
    '<h2>10. La médiation</h2><p>En cas de litige, adressez d\'abord une réclamation écrite au service client. Si elle n\'aboutit pas, vous pouvez recourir gratuitement au médiateur de la consommation dont nous relevons' + (med ? ' : ' + med + '.' : ', dont les coordonnées seront précisées ici.') + '</p>' +
    '<h2>11. Données personnelles</h2><p>Voir la <a ' + ctx.lien('confidentialite') + '>politique de confidentialité</a>.</p>' +
    '<h2>12. Droit applicable</h2><p>Les présentes conditions sont soumises au droit français. Vous pouvez saisir, à votre choix, la juridiction du lieu où vous demeuriez au moment de la conclusion du contrat ou de la survenance du fait dommageable.</p>';
}

// L'encadré imposé (annexe à l'article D. 211-2 du Code de la consommation, version « biens »)
const ENCADRE = '<p>Le consommateur dispose d\'un délai de deux ans à compter de la délivrance du bien pour obtenir la mise en œuvre de la garantie légale de conformité en cas d\'apparition d\'un défaut de conformité. Durant ce délai, le consommateur n\'est tenu d\'établir que l\'existence du défaut de conformité et non la date d\'apparition de celui-ci.</p>' +
  '<p>Lorsque le contrat de vente du bien prévoit la fourniture d\'un contenu numérique ou d\'un service numérique de manière continue pendant une durée supérieure à deux ans, la garantie légale est applicable à ce contenu numérique ou ce service numérique tout au long de la période de fourniture prévue. Durant ce délai, le consommateur n\'est tenu d\'établir que l\'existence du défaut de conformité affectant le contenu numérique ou le service numérique et non la date d\'apparition de celui-ci.</p>' +
  '<p>La garantie légale de conformité emporte obligation pour le professionnel, le cas échéant, de fournir toutes les mises à jour nécessaires au maintien de la conformité du bien.</p>' +
  '<p>La garantie légale de conformité donne au consommateur droit à la réparation ou au remplacement du bien dans un délai de trente jours suivant sa demande, sans frais et sans inconvénient majeur pour lui.</p>' +
  '<p>Si le bien est réparé dans le cadre de la garantie légale de conformité, le consommateur bénéficie d\'une extension de six mois de la garantie initiale.</p>' +
  '<p>Si le consommateur demande la réparation du bien, mais que le vendeur impose le remplacement, la garantie légale de conformité est renouvelée pour une période de deux ans à compter de la date de remplacement du bien.</p>' +
  '<p>Le consommateur peut obtenir une réduction du prix d\'achat en conservant le bien ou mettre fin au contrat en se faisant rembourser intégralement contre restitution du bien, si :<br>1° Le professionnel refuse de réparer ou de remplacer le bien ;<br>2° La réparation ou le remplacement du bien intervient après un délai de trente jours ;<br>3° La réparation ou le remplacement du bien occasionne un inconvénient majeur pour le consommateur, notamment lorsque le consommateur supporte définitivement les frais de reprise ou d\'enlèvement du bien non conforme, ou s\'il supporte les frais d\'installation du bien réparé ou de remplacement ;<br>4° La non-conformité du bien persiste en dépit de la tentative de mise en conformité du vendeur restée infructueuse.</p>' +
  '<p>Le consommateur a également droit à une réduction du prix du bien ou à la résolution du contrat lorsque le défaut de conformité est si grave qu\'il justifie que la réduction du prix ou la résolution du contrat soit immédiate. Le consommateur n\'est alors pas tenu de demander la réparation ou le remplacement du bien au préalable.</p>' +
  '<p>Le consommateur n\'a pas droit à la résolution de la vente si le défaut de conformité est mineur.</p>' +
  '<p>Toute période d\'immobilisation du bien en vue de sa réparation ou de son remplacement suspend la garantie qui restait à courir jusqu\'à la délivrance du bien remis en état.</p>' +
  '<p>Les droits mentionnés ci-dessus résultent de l\'application des articles L. 217-1 à L. 217-32 du code de la consommation.</p>' +
  '<p>Le vendeur qui fait obstacle de mauvaise foi à la mise en œuvre de la garantie légale de conformité encourt une amende civile d\'un montant maximal de 300 000 euros, qui peut être porté jusqu\'à 10 % du chiffre d\'affaires moyen annuel (article L. 241-5 du code de la consommation).</p>' +
  '<p>Le consommateur bénéficie également de la garantie légale des vices cachés en application des articles 1641 à 1649 du code civil, pendant une durée de deux ans à compter de la découverte du défaut. Cette garantie donne droit à une réduction de prix si le bien est conservé ou à un remboursement intégral contre restitution du bien.</p>';

function livraisonRetours(ctx) {
  const v = vendeur(ctx.vendeur), r = ctx.reglages, liv = ctx.livraison, o = ctx.offre || {}, l = o.livraison || {};
  const frais = l.gratuite ? 'La livraison est offerte.' : (Number(l.seuil_gratuite) > 0 ? 'La livraison coûte ' + ctx.eur(l.prix) + ', offerte dès ' + ctx.eur(l.seuil_gratuite) + ' d\'achat.' : 'La livraison coûte ' + ctx.eur(l.prix || 0) + ' par commande.');
  return '<h1>Livraison et retours</h1>' +
    '<h2>Livraison</h2><p>' + frais + ' Nous livrons dans les pays suivants : ' + esc(ctx.pays.join(', ')) + '.</p>' +
    '<p>Comptez <strong>' + liv.jours_min + ' à ' + liv.jours_max + ' jours ouvrés</strong> entre la commande et la livraison : la date estimée s\'affiche sur la fiche du produit et sur la page de paiement. Un numéro de suivi vous est envoyé dès l\'expédition, et la page <a ' + ctx.lien('suivi') + '>Suivi de commande</a> vous dit où en est votre colis.</p>' +
    '<h2>Retours</h2><p>Vous avez <strong>' + r.retours_jours + ' jours</strong> après réception pour changer d\'avis. Dites-le-nous en ligne avec le lien <a ' + ctx.lien('retractation') + '>Renoncer au contrat ici</a> (en bas de chaque page) : vous recevez aussitôt un accusé de réception par email. Vous pouvez aussi nous écrire (page <a ' + ctx.lien('contact') + '>Contact</a>' + (v.email ? ' ou <a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : '') + ') avec votre numéro de commande. Nous vous envoyons ensuite l\'adresse de retour. Le produit revient complet et en bon état ; les frais de retour sont à votre charge, sauf produit défectueux ou erreur de notre part. Le remboursement arrive au plus tard 14 jours après votre demande, une fois le produit reçu ou la preuve de son expédition, sur votre moyen de paiement.</p>' +
    '<h2>Produit abîmé ou défectueux</h2><p>Écrivez-nous avec une photo : nous le remplaçons ou vous remboursons, sans frais (garanties légales : voir les <a ' + ctx.lien('cgv') + '>conditions générales de vente</a>).</p>' +
    '<h2>Formulaire de rétractation</h2><p>Vous pouvez utiliser ce modèle de formulaire, mais ce n\'est pas obligatoire : le lien <a ' + ctx.lien('retractation') + '>Renoncer au contrat ici</a> fait la même chose en ligne. Si vous le souhaitez, complétez-le et renvoyez-le (par email ou par courrier) :</p>' +
    '<div class="encadre"><p>À l\'attention de ' + esc(v.nomLegal || ctx.nom) + (v.adresse ? ', ' + esc(v.adresse) : '') + (v.email ? ', ' + esc(v.email) : '') + ' :</p>' +
    '<p>Je vous notifie par la présente ma rétractation du contrat portant sur la vente du bien ci-dessous :</p>' +
    '<p>Commandé le (*) / reçu le (*) :<br>Numéro de commande :<br>Nom du consommateur :<br>Adresse du consommateur :<br>Signature du consommateur (uniquement en cas de notification sur papier) :<br>Date :</p><p>(*) Rayez la mention inutile.</p></div>';
}

function confidentialite(ctx) {
  const v = vendeur(ctx.vendeur);
  return '<h1>Confidentialité</h1>' +
    '<p>Cette page explique quelles données nous utilisons, pourquoi, et quels sont vos droits (règlement (UE) 2016/679, dit RGPD).</p>' +
    '<h2>Qui est responsable</h2><p>' + esc(v.nomLegal || ctx.nom) + (v.adresse ? ', ' + esc(v.adresse) : '') + '. Contact : ' + (v.email ? '<a href="mailto:' + esc(v.email) + '">' + esc(v.email) + '</a>' : 'page <a ' + ctx.lien('contact') + '>Contact</a>') + '.</p>' +
    '<h2>Ce que nous utilisons</h2><p>Quand vous commandez : votre nom, votre email, votre téléphone et votre adresse de livraison, le contenu de la commande. Quand vous nous écrivez : votre nom, votre email et votre message. Quand vous vous rétractez en ligne : votre nom, votre email, votre numéro de commande et votre message, avec la date et l\'heure de l\'envoi. Quand vous donnez un avis : votre note, votre texte et le nom que vous choisissez d\'afficher, rattachés à votre commande. Quand vous demandez à être prévenu du retour en stock d\'une option : votre email et l\'option attendue. Vos données bancaires sont saisies chez Stripe et ne nous parviennent jamais.</p>' +
    '<h2>Pourquoi</h2><p>Pour exécuter votre commande, l\'expédier, vous informer de son suivi et répondre à vos demandes (exécution du contrat), et pour tenir notre comptabilité (obligation légale). Après la livraison, nous pouvons vous envoyer un seul email pour vous proposer de donner votre avis (notre intérêt légitime à connaître votre satisfaction) : vous pouvez l\'ignorer, il n\'y a pas de relance. Votre avis n\'est publié qu\'avec votre accord, donné au moment où vous le déposez. Si vous demandez à être prévenu du retour en stock d\'une option, votre email ne sert qu\'à vous envoyer cet unique message (à votre demande). Nous ne vendons pas vos données et ne vous envoyons pas de publicité sans votre accord.</p>' +
    '<h2>Combien de temps</h2><p>Les données de commande, rétractations comprises, sont gardées le temps de la relation commerciale, puis archivées le temps imposé par la loi (10 ans pour les pièces comptables). Les messages sont gardés 3 ans après le dernier échange. Un avis reste publié 3 ans au plus, et est supprimé plus tôt si vous nous le demandez. L\'email laissé pour être prévenu d\'un retour en stock est effacé dès que le message est parti, ou au bout de 90 jours si l\'option n\'est pas revenue.</p>' +
    '<h2>Qui les reçoit</h2><p>Seulement ceux qui en ont besoin pour votre commande : Stripe (paiement), nos fournisseurs et transporteurs (préparation et livraison, y compris hors de l\'Union européenne quand le produit est expédié depuis l\'étranger), Vercel (hébergement du site) et Supabase (base de données hébergée dans l\'Union européenne). Les transferts hors de l\'Union européenne sont encadrés par les clauses contractuelles types de la Commission européenne.</p>' +
    '<h2>Vos droits</h2><p>Vous pouvez demander l\'accès à vos données, leur rectification, leur effacement, leur portabilité, ou vous opposer à leur utilisation, en nous écrivant. Vous pouvez aussi saisir la CNIL (<a href="https://www.cnil.fr" rel="noopener">cnil.fr</a>).</p>' +
    '<h2>Cookies</h2><p>Ce site n\'utilise ni cookie publicitaire ni traceur. Nous comptons seulement les visites, sans cookie et sans rien garder sur vous : des totaux par jour (pages vues, paniers, sites d\'où viennent les visiteurs). Votre panier est gardé dans votre navigateur (stockage local), le temps de votre visite et de vos retours, uniquement pour qu\'il ne se vide pas : aucun consentement n\'est nécessaire pour cela.</p>';
}

module.exports = { contratTexte, FRANCHISE, FRANCHISE_COURTE, vendeur, manques, mentions, cgv, livraisonRetours, confidentialite, HEBERGEUR, ENCADRE };
