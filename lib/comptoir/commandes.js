// Les commandes des boutiques. Les clients parlent à la tour depuis la boutique (un autre domaine) : commander (la
// session de paiement Stripe, prix recalculés ici, jamais ceux du navigateur), confirmer (la page merci), suivi (email
// et numéro de commande), contact (un message au service client), rétractation (le lien « Renoncer au contrat ici »,
// avec son accusé de réception). Le passage régulier relève les paiements que la page
// merci n'a pas vus. Chaque commande payée part en email de confirmation au client (la boîte de la tour, au nom de la
// boutique) et apparaît dans le Comptoir.
'use strict';
const K = require('./index');
const DA = require('./directions');
const P = require('./paiement');
const PUB = require('./publication');
const L = require('./vitrine/legal');
const COURRIEL = require('./courriel');
const { court, nettoie } = require('../util');

const iso = () => new Date().toISOString();
const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur = (x) => EUR.format(Math.round(Number(x || 0) * 100) / 100).replace(/\u202f/g, ' ');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
function masquer(email) { const [a, d] = String(email || '').split('@'); return a && d ? a.slice(0, 2) + '•••@' + d : ''; }
function erreur(code, texte) { return { code, corps: { erreur: texte } }; }

async function boutiqueEnLigne(db, slug) {
  if (!/^[a-z0-9-]{3,48}$/.test(String(slug || ''))) return null;
  const b = await db.one('hq_boutiques', { eq: { slug } });
  return b && ['en_ligne', 'prete'].indexOf(b.statut) >= 0 ? b : null;
}
async function compteDe(db, b) { return db.one('hq_createurs', { eq: { id: b.createur_id } }); }

// Une ligne du panier, vérifiée contre la boutique : variante connue, lot proposé, quantité raisonnable
function lignesValides(b, brutes) {
  const lots = K.lots(b.offre || {});
  const vars = K.variantesVendues(b).map((x) => ({ option: x.option, valeurs: x.valeurs.slice(0, 12) }));
  const out = [];
  for (const l of (Array.isArray(brutes) ? brutes : []).slice(0, 20)) {
    const lot = lots.find((x) => x.quantite === Number(l && l.lot));
    const qte = Math.round(Number(l && l.qte));
    if (!lot || !(qte >= 1 && qte <= 10)) return null;
    const v = {};
    for (const g of vars) {
      const choisi = String(((l && l.variante) || {})[nettoie(g.option)] || '');
      const ok = g.valeurs.find((x) => nettoie(x.nom) === choisi);
      if (!ok) return null;
      v[nettoie(g.option)] = nettoie(ok.nom);
    }
    out.push({ lot, qte, variante: v });
  }
  return out.length ? out : null;
}
function nomProduit(b) { return nettoie(((b.contenu || {}).titre_produit) || ((b.produit || {}).nom_generique) || b.nom); }
// Les lignes d'un panier de maison : chacune vérifiée contre SON produit (en ligne, dans cette maison)
async function lignesMaison(db, m, brutes) {
  const enfants = await require('./maisons').produits(db, m, ['en_ligne']);
  const parSlug = new Map(enfants.map((p) => [p.slug, p]));
  const out = [];
  for (const l of (Array.isArray(brutes) ? brutes : []).slice(0, 20)) {
    const p = parSlug.get(String((l && l.p) || ''));
    const v = p ? lignesValides(p, [l]) : null;
    if (!v) return null;
    out.push(Object.assign(v[0], { b: p }));
  }
  return out.length ? out : null;
}
// Les lignes voyagent dans les métadonnées de la session Stripe (500 caractères par valeur) : découpées au besoin
function metaLignes(arr) {
  const t = JSON.stringify(arr), out = {};
  for (let k = 0, i = 0; i < t.length && k < 12; k++, i += 480) out[k ? 'lignes_' + k : 'lignes'] = t.slice(i, i + 480);
  return out;
}
function lireLignes(meta) {
  let t = String((meta || {}).lignes || '');
  for (let k = 1; k < 12 && meta['lignes_' + k]; k++) t += meta['lignes_' + k];
  try { const x = JSON.parse(t || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; }
}
// Une image publiée d'un produit (une vraie photo de préférence), pour la page de paiement
function imageProduit(hote, b) {
  const xs = (b.images || []).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte');
  const img = xs.find((i) => !i.genere) || xs[0];
  return img ? 'https://' + hote + '/b/' + b.slug + '/img/' + img.sha + '.' + (img.chemin.split('.').pop() || 'jpg') : null;
}
function detailLigne(l) { return [l.lot.quantite > 1 ? 'Lot de ' + l.lot.quantite : null].concat(Object.keys(l.variante).map((k) => k + ' : ' + l.variante[k])).filter(Boolean).join(' · '); }

/* ── commander : la session de paiement ── */
async function commander(db, corps) {
  const b = await boutiqueEnLigne(db, corps.boutique);
  if (!b) return erreur(404, 'Cette boutique n\'est pas ouverte.');
  if (K.estMaison(b)) return commanderMaison(db, b, corps);
  const r = K.reglagesDe(b);
  if (!r.ventes || b.statut !== 'en_ligne') return erreur(409, 'Les ventes ouvrent très bientôt : revenez dans quelques jours.');
  const c = await compteDe(db, b);
  const k = c && P.cleDe(c);
  if (!k) return erreur(503, 'Le paiement n\'est pas encore branché sur cette boutique.');
  const lignes = lignesValides(b, corps.lignes);
  if (!lignes) return erreur(400, 'Votre panier a changé : rechargez la page et recommencez.');
  // une variante que le fournisseur n'a plus (veille de Sami) ne se paie pas : mieux vaut le dire que ne pas livrer
  const AP = require('./equipe/appro');
  const vides = new Set(AP.ruptures(b));
  const enRupture = vides.size ? lignes.find((l) => vides.has(AP.cleVariante(l.variante))) : null;
  if (enRupture) return erreur(409, (detailLigne(enRupture) || 'Ce produit') + ' : en rupture pour le moment. Choisissez une autre option, ou revenez dans quelques jours.');
  const pub = await PUB.lireEtat(db);
  if (!pub.hote) return erreur(503, 'La boutique se met à jour : réessayez dans une minute.');
  const base = 'https://' + pub.hote + '/b/' + b.slug + '/';
  const o = b.offre || {};
  const sousTotal = K.arrondi(lignes.reduce((s, l) => s + l.lot.total * l.qte, 0));
  const frais = K.fraisLivraison(o, sousTotal);
  const d = K.datesLivraison(o, r);
  const img = ((b.images || []).find((i) => i.garde !== false && i.role !== 'ecarte'));
  const imgUrl = img ? base + 'img/' + img.sha + '.' + (img.chemin.split('.').pop() || 'jpg') : null;
  const nom = nomProduit(b);
  const params = {
    mode: 'payment', locale: 'fr', submit_type: 'pay', client_reference_id: 'b' + b.id,
    success_url: base + 'merci/?s={CHECKOUT_SESSION_ID}', cancel_url: base + '?panier=1',
    line_items: lignes.map((l) => ({ quantity: l.qte, price_data: { currency: 'eur', unit_amount: Math.round(l.lot.total * 100), product_data: Object.assign({ name: court(nom + (l.lot.quantite > 1 ? ' · lot de ' + l.lot.quantite : ''), 120) }, detailLigne(l) ? { description: court(detailLigne(l), 200) } : {}, imgUrl ? { images: [imgUrl] } : {}) } })),
    shipping_address_collection: { allowed_countries: r.pays },
    shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', display_name: frais > 0 ? 'Livraison suivie' : 'Livraison offerte', fixed_amount: { amount: Math.round(frais * 100), currency: 'eur' }, delivery_estimate: { minimum: { unit: 'business_day', value: d.jours_min }, maximum: { unit: 'business_day', value: d.jours_max } } } }],
    phone_number_collection: { enabled: true },
    custom_text: { submit: { message: court('Livraison estimée en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés. ' + r.retours_jours + ' jours pour changer d\'avis.', 300) } },
    branding_settings: DA.brandingStripe(b.da || {}, (b.marque || {}).nom || b.nom),
    payment_intent_data: Object.assign({ description: court(((b.marque || {}).nom || b.nom) + ' · ' + nom, 300), metadata: { comptoir: '1', boutique: String(b.id) } }, P.suffixeReleve((b.marque || {}).nom || b.nom) ? { statement_descriptor_suffix: P.suffixeReleve((b.marque || {}).nom || b.nom) } : {}),
    metadata: Object.assign({ comptoir: '1', boutique: String(b.id), compte: String(c.id) }, metaLignes(lignes.map((l) => [l.lot.quantite, l.qte, l.variante])))
  };
  try {
    const s = await P.creerSession(k.cle, params);
    return { code: 200, corps: { url: s.url } };
  } catch (e) {
    console.warn('[comptoir] Stripe refuse la session (boutique ' + b.id + ') : ' + court(e.message, 300));
    return erreur(502, 'Le paiement ne s\'ouvre pas pour le moment : réessayez dans un instant.');
  }
}

/* ── le panier d'une maison : plusieurs produits, une commande, un paiement ── */
async function commanderMaison(db, m, corps) {
  const r = K.reglagesDe(m);
  if (!r.ventes || m.statut !== 'en_ligne') return erreur(409, 'Les ventes ouvrent très bientôt : revenez dans quelques jours.');
  const c = await compteDe(db, m);
  const k = c && P.cleDe(c);
  if (!k) return erreur(503, 'Le paiement n\'est pas encore branché sur cette boutique.');
  const lignes = await lignesMaison(db, m, corps.lignes);
  if (!lignes) return erreur(400, 'Votre panier a changé : rechargez la page et recommencez.');
  const AP = require('./equipe/appro');
  const enRupture = lignes.find((l) => AP.ruptures(l.b).indexOf(AP.cleVariante(l.variante)) >= 0);
  if (enRupture) return erreur(409, nomProduit(enRupture.b) + (detailLigne(enRupture) ? ' (' + detailLigne(enRupture) + ')' : '') + ' : en rupture pour le moment. Retirez-le du panier ou revenez dans quelques jours.');
  const pub = await PUB.lireEtat(db);
  if (!pub.hote) return erreur(503, 'La boutique se met à jour : réessayez dans une minute.');
  const base = 'https://' + pub.hote + '/b/' + m.slug + '/';
  const produits = Array.from(new Set(lignes.map((l) => l.b)));
  // la livraison du panier : celle de ses produits (offerte si elle l'est pour chacun ; sinon les frais les plus hauts,
  // offerts au-delà du plus haut des seuils), et le délai le plus long d'entre eux
  const frais = K.fraisPanier(produits.map((p) => ({ offre: p.offre || {}, sousTotal: lignes.filter((l) => l.b === p).reduce((s, l) => s + l.lot.total * l.qte, 0) })));
  const d = K.datesLivraison({ livraison: K.livraisonMaison(produits) }, r);
  const nomM = (m.marque || {}).nom || m.nom, n = lignes.reduce((s, l) => s + l.qte, 0);
  const params = {
    mode: 'payment', locale: 'fr', submit_type: 'pay', client_reference_id: 'b' + m.id,
    success_url: base + 'merci/?s={CHECKOUT_SESSION_ID}', cancel_url: base + '?panier=1',
    line_items: lignes.map((l) => { const img = imageProduit(pub.hote, l.b); return { quantity: l.qte, price_data: { currency: 'eur', unit_amount: Math.round(l.lot.total * 100), product_data: Object.assign({ name: court(nomProduit(l.b) + (l.lot.quantite > 1 ? ' · lot de ' + l.lot.quantite : ''), 120) }, detailLigne(l) ? { description: court(detailLigne(l), 250) } : {}, img ? { images: [img] } : {}) } }; }),
    shipping_address_collection: { allowed_countries: r.pays },
    shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', display_name: frais > 0 ? 'Livraison suivie' : 'Livraison offerte', fixed_amount: { amount: Math.round(frais * 100), currency: 'eur' }, delivery_estimate: { minimum: { unit: 'business_day', value: d.jours_min }, maximum: { unit: 'business_day', value: d.jours_max } } } }],
    phone_number_collection: { enabled: true },
    custom_text: { submit: { message: court('Livraison estimée en ' + d.jours_min + ' à ' + d.jours_max + ' jours ouvrés. ' + r.retours_jours + ' jours pour changer d\'avis.', 300) } },
    branding_settings: DA.brandingStripe(m.da || {}, nomM),
    payment_intent_data: Object.assign({ description: court(nomM + ' · ' + n + ' article' + (n > 1 ? 's' : ''), 300), metadata: { comptoir: '1', boutique: String(m.id) } }, P.suffixeReleve(nomM) ? { statement_descriptor_suffix: P.suffixeReleve(nomM) } : {}),
    metadata: Object.assign({ comptoir: '1', boutique: String(m.id), compte: String(c.id) }, metaLignes(lignes.map((l) => [l.lot.quantite, l.qte, l.variante, l.b.id])))
  };
  try {
    const s = await P.creerSession(k.cle, params);
    return { code: 200, corps: { url: s.url } };
  } catch (e) {
    console.warn('[comptoir] Stripe refuse la session (maison ' + m.id + ') : ' + court(e.message, 300));
    return erreur(502, 'Le paiement ne s\'ouvre pas pour le moment : réessayez dans un instant.');
  }
}

/* ── les commandes payées ── */
async function numero(db, b) {
  const prefixe = K.prefixeCommande((b.marque || {}).nom || b.nom);
  const n = await db.count('hq_commandes', { eq: { boutique_id: b.id } });
  return prefixe + '-' + (1001 + n);
}
// Enregistre une session payée (une seule commande par session, quoi qu'il arrive), puis l'email de confirmation
async function enregistrer(db, b, c, s) {
  if (!s || (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required')) return null;
  const deja = await db.one('hq_commandes', { eq: { session: s.id } });
  if (deja) return deja;
  const meta = s.metadata || {};
  const brutes = lireLignes(meta);
  const lots = K.lots(b.offre || {});
  // (une maison : chaque ligne nomme son produit, relu ici avec son offre)
  const enfants = K.estMaison(b) ? new Map((await db.select('hq_boutiques', { in: { id: Array.from(new Set(brutes.map((x) => Number(x[3])).filter((x) => x > 0))).concat([0]) }, eq: { maison_id: b.id } }).catch(() => [])).map((p) => [p.id, p])) : null;
  const lignes = enfants ? brutes.map((x) => {
    const p = enfants.get(Number(x[3])) || null, lot = K.lots((p || {}).offre || {}).find((l) => l.quantite === Number(x[0])) || { quantite: Number(x[0]) || 1, total: 0 };
    const v = x[2] || {}, q = Number(x[1]) || 1;
    return { produit: p ? nomProduit(p) : 'Produit', boutique_id: p ? p.id : null, slug: p ? p.slug : null, lot: lot.quantite, quantite: q, variante: v, prix_unitaire: lot.total, total: K.arrondi(lot.total * q), detail: detailLigne({ lot, variante: v }) };
  }) : brutes.map((x) => {
    const lot = lots.find((l) => l.quantite === Number(x[0])) || { quantite: Number(x[0]) || 1, total: 0 };
    const v = x[2] || {};
    return { produit: nomProduit(b), lot: lot.quantite, quantite: Number(x[1]) || 1, variante: v, prix_unitaire: lot.total, total: K.arrondi(lot.total * (Number(x[1]) || 1)), detail: detailLigne({ lot, variante: v }) };
  });
  const cd = s.customer_details || {}, sh = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || {};
  const adr = sh.address || cd.address || {};
  const client = { nom: sh.name || cd.name || '', email: cd.email || s.customer_email || '', telephone: cd.phone || '', adresse: { ligne1: adr.line1 || '', ligne2: adr.line2 || '', cp: adr.postal_code || '', ville: adr.city || '', region: adr.state || '', pays: adr.country || '' } };
  let ins = null;
  for (let essai = 0; essai < 4 && !ins; essai++) {
    const num = (await numero(db, b)).replace(/-(\d+)$/, (m, n) => '-' + (Number(n) + essai));
    try {
      ins = (await db.insert('hq_commandes', {
        boutique_id: b.id, createur_id: c.id, numero: num, session: s.id, statut: 'payee', test: s.livemode === false, client, lignes,
        montant: K.arrondi((s.amount_total || 0) / 100), livraison: K.arrondi(((s.total_details || {}).amount_shipping || 0) / 100), devise: s.currency || 'eur',
        journal: [{ le: iso(), quoi: 'Payée' + (s.livemode === false ? ' (test)' : '') }], created_at: s.created ? new Date(s.created * 1000).toISOString() : iso(), updated_at: iso()
      }))[0];
    } catch (e) {
      const encore = await db.one('hq_commandes', { eq: { session: s.id } });
      if (encore) return encore;
      if (!/doublon|duplicate|unique|23505/i.test(String(e.message))) throw e;
    }
  }
  // la facture de la commande (une vente à distance en demande une), avant l'email qui l'annonce
  if (ins && ins.test !== true) await require('./factures').numeroter(db, c, { max: 25 }).catch((e) => console.warn('[comptoir] facture non émise (' + ins.numero + ') : ' + court(e.message, 200)));
  // la confirmation du contrat : si elle ne part pas, le passage régulier la reprend (relancerConfirmations)
  if (ins) await confirmerParEmail(db, b, ins).catch((e) => console.warn('[comptoir] email de confirmation non parti (' + ins.numero + ') : ' + court(e.message, 200)));
  return ins;
}
async function envoyerConfirmation(db, b, cmd) {
  const M = require('../mail');
  if (!M.branchee() || !EMAIL.test(cmd.client.email || '')) return false;
  const r = K.reglagesDe(b), d = K.datesLivraison(b.offre || {}, r, new Date(cmd.created_at));
  const nom = (b.marque || {}).nom || b.nom;
  const pub = await PUB.lireEtat(db);
  const base = pub.hote ? 'https://' + pub.hote + '/b/' + b.slug + '/' : '';
  const jour = (x) => x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const facture = (await require('./factures').deCommande(db, cmd)).find((x) => x.type === 'facture') || null;
  const texte = 'Bonjour' + (cmd.client.nom ? ' ' + cmd.client.nom.split(' ')[0] : '') + ',\n\n' +
    'Merci pour votre commande ' + cmd.numero + ' chez ' + nom + '. Votre paiement de ' + eur(cmd.montant) + ' est bien reçu.\n\n' +
    cmd.lignes.map((l) => '- ' + l.produit + (l.detail ? ' (' + l.detail + ')' : '') + ' x ' + l.quantite + ' : ' + eur(l.total)).join('\n') + '\n' +
    (cmd.livraison > 0 ? '- Livraison : ' + eur(cmd.livraison) + '\n' : '- Livraison offerte\n') +
    '\nLivraison estimée entre le ' + jour(d.min) + ' et le ' + jour(d.max) + ', à :\n' + [cmd.client.nom, cmd.client.adresse.ligne1, cmd.client.adresse.ligne2, (cmd.client.adresse.cp + ' ' + cmd.client.adresse.ville).trim()].filter(Boolean).join('\n') + '\n\n' +
    'Vous recevrez le numéro de suivi dès l\'expédition.' + (base ? ' Suivi de votre commande : ' + base + 'suivi/' : '') + '\n\n' +
    (facture && base ? 'Votre facture ' + facture.numero + ' se télécharge sur la page de suivi, avec votre email et votre numéro de commande.\n\n' : '') +
    'Vous changez d\'avis ? Vous avez ' + r.retours_jours + ' jours après la réception pour vous rétracter' + (base ? ', en ligne : ' + base + 'retractation/' : ', en répondant à cet email') + '.\n\n' +
    'Une question ? Répondez simplement à cet email.\n\n' + nom + (base ? '\n' + base : '');
  // la confirmation du contrat, sur un support que le client garde : le vendeur, la rétractation et son formulaire, les
  // garanties, le médiateur (article L. 221-13 du code de la consommation). En petits caractères sous le message.
  const contrat = L.contratTexte(await PUB.vendeurDe(db, await compteDe(db, b)).catch(() => null), r, base);
  // (l'identifiant de l'email porte la commande, et la réponse revient à la boîte de la tour : Alma la range dans la
  // conversation du client, avec sa commande sous les yeux, et Louis est prévenu)
  const sujet = 'Commande ' + cmd.numero + ' confirmée';
  await M.envoyer({ to: cmd.client.email, subject: sujet, text: texte + '\n\n----------\n\n' + contrat, html: COURRIEL.html(b, { sujet, titre: 'Merci pour votre commande', texte, annexe: contrat, bouton: base ? { texte: 'Suivre ma commande', url: base + 'suivi/' } : null, adresse: base }), nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
  await db.update('hq_commandes', { confirmation: { le: iso(), essais: ((cmd.confirmation || {}).essais || 0) + 1 }, journal: [{ le: iso(), quoi: 'Email de confirmation envoyé' }].concat(cmd.journal || []).slice(0, 30), updated_at: iso() }, { eq: { id: cmd.id } });
  return true;
}
/* ── la confirmation ne se perd pas ──
   Cet email est la confirmation du contrat (article L. 221-13) : s'il ne part pas (la boîte refuse, le serveur de mail
   ne répond pas), il est repris par le passage régulier, six fois au plus, de plus en plus espacées. L'envoi se fait
   sous un verrou par commande : la page merci et le passage régulier ne l'envoient jamais deux fois. */
const CONF_ESSAIS = 6;
const confirmee = (cmd) => !!((cmd.confirmation || {}).le) || (cmd.journal || []).some((j) => j && j.quoi === 'Email de confirmation envoyé');
const payeeLe = (cmd) => ((cmd.journal || []).filter((j) => j && /^Payée/.test(j.quoi || '')).pop() || {}).le || cmd.created_at;
async function confirmerParEmail(db, b, cmd) {
  const R = require('../runtime'), jeton = require('crypto').randomBytes(8).toString('hex'), verrou = 'comptoir:confirmation:' + cmd.id;
  if (!(await R.verrouiller(db, verrou, 120, jeton))) return 'en cours';
  try {
    const frais = await db.one('hq_commandes', { eq: { id: cmd.id } });
    if (!frais) return 'introuvable';
    if (confirmee(frais)) return 'déjà partie';
    try { return (await envoyerConfirmation(db, b, frais)) ? 'partie' : 'pas partie'; }
    catch (e) {
      const c0 = frais.confirmation || {}, n = (c0.essais || 0) + 1;
      await db.update('hq_commandes', { confirmation: { essais: n, erreur: court(e && e.message, 160), dernier_le: iso() }, journal: [{ le: iso(), quoi: 'Email de confirmation : échec (essai ' + n + ')' }].concat(frais.journal || []).slice(0, 30), updated_at: iso() }, { eq: { id: cmd.id } }).catch(() => null);
      console.warn('[comptoir] email de confirmation non parti (' + frais.numero + ', essai ' + n + ') : ' + court(e && e.message, 200));
      return 'échec';
    }
  } finally { await R.deverrouiller(db, verrou, jeton); }
}
// Les confirmations qui ne sont pas parties : reprises après 5, 10, 20, 40 puis 60 minutes
const attenteConf = (essais) => Math.min(60, 5 * Math.pow(2, Math.max(0, essais - 1))) * 60000;
async function relancerConfirmations(db, fin) {
  const M = require('../mail'), out = { parties: 0, echecs: 0 };
  if (!M.branchee()) return out;
  const depuis = new Date(Date.now() - 7 * 86400000).toISOString();
  const cmds = (await db.select('hq_commandes', { gte: { created_at: depuis }, not_in: { statut: ['annulee', 'remboursee'] }, order: ['id.asc'], limit: 600 }))
    .filter((x) => !confirmee(x) && EMAIL.test(((x.client || {}).email) || ''));
  let n = 0;
  for (const cmd of cmds) {
    if (n >= 12 || (fin && Date.now() > fin - 30000)) break;
    const c0 = cmd.confirmation || {}, essais = c0.essais || 0;
    if (essais >= CONF_ESSAIS) continue;
    // la page merci est peut-être en train de l'envoyer : on lui laisse trois minutes
    if (Date.now() - Date.parse(payeeLe(cmd)) < 3 * 60000) continue;
    if (essais && c0.dernier_le && Date.now() - Date.parse(c0.dernier_le) < attenteConf(essais)) continue;
    const b = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } });
    if (!b) continue;
    n++;
    const r = await confirmerParEmail(db, b, cmd);
    if (r === 'partie') out.parties++; else if (r === 'échec') out.echecs++;
  }
  return out;
}
/* ── l'email « votre commande est partie » ne se perd pas non plus ──
   Même règle que la confirmation : l'envoi sous un verrou par commande, son résultat noté sur la commande (colonne
   « expedition »), et la reprise par le passage régulier quand un envoi a échoué (jamais pour une commande que Louis a choisi
   de ne pas annoncer, ni pour une commande déjà livrée, remboursée ou annulée). */
async function expedierParEmail(db, b, cmd) {
  const R = require('../runtime'), jeton = require('crypto').randomBytes(8).toString('hex'), verrou = 'comptoir:expedition:' + cmd.id;
  if (!(await R.verrouiller(db, verrou, 120, jeton))) return 'en cours';
  try {
    const frais = await db.one('hq_commandes', { eq: { id: cmd.id } });
    if (!frais) return 'introuvable';
    const e0 = frais.expedition || {};
    if (e0.le) return 'déjà envoyé';
    const noter = (etat, ligne) => db.update('hq_commandes', { expedition: etat, journal: [{ le: iso(), quoi: ligne }].concat(frais.journal || []).slice(0, 30), updated_at: iso() }, { eq: { id: frais.id } });
    try {
      const r = await prevenirExpedition(db, b, frais);
      if (r !== 'envoyé') return r;
      await noter({ le: iso(), essais: (e0.essais || 0) + 1 }, 'Email d\'expédition : envoyé');
      return r;
    } catch (e) {
      const n = (e0.essais || 0) + 1;
      await noter({ essais: n, erreur: court(e && e.message, 160), dernier_le: iso() }, 'Email d\'expédition : échec (essai ' + n + ')').catch(() => null);
      console.warn('[comptoir] email d\'expédition non parti (' + frais.numero + ', essai ' + n + ') : ' + court(e && e.message, 200));
      return 'non parti : ' + court(e && e.message, 120);
    }
  } finally { await R.deverrouiller(db, verrou, jeton); }
}
async function relancerExpeditions(db, fin) {
  const M = require('../mail'), out = { parties: 0, echecs: 0 };
  if (!M.branchee()) return out;
  const depuis = new Date(Date.now() - 10 * 86400000).toISOString();
  const cmds = (await db.select('hq_commandes', { eq: { statut: 'expediee' }, gte: { updated_at: depuis }, order: ['id.asc'], limit: 400 }))
    .filter((x) => { const e = x.expedition || {}; return !e.le && (e.essais || 0) >= 1 && (e.essais || 0) < CONF_ESSAIS && EMAIL.test(((x.client || {}).email) || ''); });
  let n = 0;
  for (const cmd of cmds) {
    if (n >= 12 || (fin && Date.now() > fin - 30000)) break;
    const e = cmd.expedition;
    if (e.dernier_le && Date.now() - Date.parse(e.dernier_le) < attenteConf(e.essais)) continue;
    const b = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } });
    if (!b) continue;
    n++;
    const r = await expedierParEmail(db, b, cmd);
    if (r === 'envoyé') out.parties++; else if (/^non parti/.test(r)) out.echecs++;
  }
  return out;
}
// Les commandes parties dont l'email d'expédition a épuisé ses essais (pour la liste « À faire »)
function sansEmailExpedition(cmds) {
  return (cmds || []).filter((x) => x.statut === 'expediee' && !(x.expedition || {}).le && ((x.expedition || {}).essais || 0) >= CONF_ESSAIS);
}
// Les commandes récentes dont le client n'a pas reçu sa confirmation (pour la liste « À faire »)
function sansConfirmation(cmds) {
  return (cmds || []).filter((x) => ['annulee', 'remboursee'].indexOf(x.statut) < 0 && !confirmee(x) && Date.now() - Date.parse(payeeLe(x)) > 20 * 60000 && Date.now() - Date.parse(x.created_at) < 14 * 86400000);
}
// L'email « votre commande est partie » (avec le suivi quand il y en a un)
async function prevenirExpedition(db, b, cmd) {
  const M = require('../mail');
  const email = (cmd.client || {}).email;
  if (!M.branchee() || !email) return 'pas d\'email';
  const nom = (b.marque || {}).nom || b.nom, sv = cmd.suivi || {};
  const base = PUB.url(await PUB.lireEtat(db).catch(() => ({})), b);
  const texteMail = 'Bonjour' + ((cmd.client || {}).nom ? ' ' + cmd.client.nom.split(' ')[0] : '') + ',\n\nVotre commande ' + cmd.numero + ' est partie.' +
    (sv.numero ? '\n\nNuméro de suivi : ' + sv.numero + (sv.transporteur ? ' (' + sv.transporteur + ')' : '') + (sv.url ? '\nSuivre le colis : ' + sv.url : '') : '') +
    '\n\nVous changez d\'avis ? Vous avez ' + K.reglagesDe(b).retours_jours + ' jours après la réception pour vous rétracter' + (base ? ', en ligne : ' + base + 'retractation/' : ', en répondant à cet email') + '.' +
    '\n\nUne question ? Répondez simplement à cet email.\n\n' + nom;
  const sujet = 'Votre commande ' + cmd.numero + ' est partie';
  await M.envoyer({ to: email, subject: sujet, text: texteMail, html: COURRIEL.html(b, { sujet, texte: texteMail, bouton: sv.url ? { texte: 'Suivre le colis', url: sv.url } : null, adresse: base }), nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
  return 'envoyé';
}
// Le client est prévenu qu'une commande a dépassé la date promise (sur le clic de Louis, ou son réglage) : la date
// annoncée, où en est le colis, où le suivre, et son droit de ne plus attendre (annulation et remboursement). Une
// seule fois par commande, quoi qu'il arrive : la commande est marquée AVANT l'envoi (deux clics ou deux passages en
// même temps n'envoient qu'un email), et la marque est retirée si l'envoi échoue.
const RETARD = 'Client prévenu du retard';
function retardPrevenu(cmd) { return !!cmd.retard_prevenu_le || (Array.isArray(cmd.journal) ? cmd.journal : []).some((j) => j && String(j.quoi || '').indexOf(RETARD) === 0); }
function texteRetard(b, cmd, base) {
  const nom = (b.marque || {}).nom || b.nom, sv = cmd.suivi || {};
  const promis = K.datesLivraison(b.offre || {}, K.reglagesDe(b), new Date(cmd.created_at)).max;
  const jour = promis.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  const ou = sv.numero ? 'Elle est en route : son numéro de suivi est ' + sv.numero + (sv.transporteur ? ' (' + sv.transporteur + ')' : '') + '.' + (sv.url ? '\nSuivre le colis : ' + sv.url : '')
    : cmd.statut === 'expediee' ? 'Elle est partie de chez notre fournisseur et elle est en route.' : 'Elle est en préparation chez notre fournisseur. Vous recevrez son numéro de suivi dès son départ.';
  return {
    sujet: 'Votre commande ' + cmd.numero + ' a pris du retard',
    texte: 'Bonjour' + ((cmd.client || {}).nom ? ' ' + String(cmd.client.nom).trim().split(/\s+/)[0] : '') + ',\n\nVotre commande ' + cmd.numero + ' devait arriver au plus tard le ' + jour + ', et elle n\'est pas encore livrée. Nous en sommes désolés.\n\n' + ou +
      (base ? '\n\nOù en est votre commande : ' + base + 'suivi/' : '') +
      '\n\nSi vous préférez ne plus attendre, répondez à cet email : vous pouvez demander l\'annulation de votre commande et son remboursement.\n\n' + nom
  };
}
async function prevenirRetard(db, b, cmd) {
  const M = require('../mail'), R = require('../runtime');
  if (!M.branchee()) throw new Error('La boîte mail de la tour n\'est pas branchée : l\'email ne peut pas partir.');
  const jeton = require('crypto').randomBytes(8).toString('hex'), verrou = 'comptoir:retard:' + cmd.id;
  if (!(await R.verrouiller(db, verrou, 90, jeton))) return false;
  try {
    // relue sous le verrou : livrée, remboursée ou déjà prévenue entre-temps, rien ne part
    cmd = await db.one('hq_commandes', { eq: { id: cmd.id } });
    const email = cmd && (cmd.client || {}).email;
    if (!cmd || !EMAIL.test(email || '') || cmd.test === true || ['payee', 'preparation', 'expediee'].indexOf(cmd.statut) < 0 || retardPrevenu(cmd)) return false;
    const le = iso(), avant = cmd.journal || [];
    await db.update('hq_commandes', { retard_prevenu_le: le, journal: [{ le, quoi: RETARD + ' (email)' }].concat(avant).slice(0, 30), updated_at: le }, { eq: { id: cmd.id } });
    try {
      const base = PUB.url(await PUB.lireEtat(db).catch(() => ({})), b);
      const t = texteRetard(b, cmd, base);
      await M.envoyer({ to: email, subject: t.sujet, text: t.texte, html: COURRIEL.html(b, { sujet: t.sujet, texte: t.texte, bouton: base ? { texte: 'Voir où en est ma commande', url: base + 'suivi/' } : null, adresse: base }), nom: (b.marque || {}).nom || b.nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
    } catch (e) {
      await db.update('hq_commandes', { retard_prevenu_le: null, journal: avant, updated_at: iso() }, { eq: { id: cmd.id } }).catch(() => {});
      throw e;
    }
    return true;
  } finally { await R.deverrouiller(db, verrou, jeton); }
}
function vueCommande(cmd) {
  return { numero: cmd.numero, montant: Number(cmd.montant), livraison: Number(cmd.livraison), email: masquer(cmd.client && cmd.client.email), lignes: (cmd.lignes || []).map((l) => ({ nom: l.produit, detail: [l.detail, l.quantite > 1 ? 'x ' + l.quantite : null].filter(Boolean).join(' · '), total: Number(l.total) })) };
}

/* ── confirmer : la page merci ── */
async function confirmer(db, corps) {
  const b = await boutiqueEnLigne(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  const id = String(corps.session || '');
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) return erreur(400, 'Lien de confirmation incomplet.');
  const deja = await db.one('hq_commandes', { eq: { session: id } });
  if (deja && deja.boutique_id === b.id) return { code: 200, corps: { commande: vueCommande(deja) } };
  const c = await compteDe(db, b);
  const k = c && P.cleDe(c);
  if (!k) return erreur(503, 'Paiement non branché.');
  let s;
  try { s = await P.lireSession(k.cle, id); } catch (e) { return erreur(404, 'Paiement introuvable.'); }
  if ((s.metadata || {}).boutique !== String(b.id)) return erreur(404, 'Paiement introuvable.');
  if (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return erreur(402, 'Le paiement n\'est pas encore confirmé par la banque : vous recevrez un email dès qu\'il l\'est.');
  const cmd = await enregistrer(db, b, c, s);
  return { code: 200, corps: { commande: vueCommande(cmd) } };
}

/* ── suivi : email et numéro ── */
const ETAPES_SUIVI = [['payee', 'Commande reçue', 'Paiement confirmé.'], ['preparation', 'En préparation', 'Votre colis est préparé chez notre fournisseur.'], ['expediee', 'Expédiée', 'Le transporteur a votre colis.'], ['livree', 'Livrée', 'Bonne découverte !']];
async function suivi(db, corps) {
  const b = await boutiqueClients(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  const num = String(corps.numero || '').trim().toUpperCase(), email = String(corps.email || '').trim().toLowerCase();
  if (!/^[A-Z]{3}-\d{4,6}$/.test(num) || !EMAIL.test(email)) return erreur(400, 'Vérifiez l\'email et le numéro de commande (ex. ' + K.prefixeCommande((b.marque || {}).nom || b.nom) + '-1001).');
  const cmd = await db.one('hq_commandes', { eq: { numero: num, boutique_id: b.id } });
  if (!cmd || String((cmd.client || {}).email || '').toLowerCase() !== email) return erreur(404, 'Aucune commande ne correspond à cet email et ce numéro.');
  // sa facture, et ses avoirs s'il y en a : des liens personnels vers la tour
  const FA = require('./factures'), tour = PUB.tourApi();
  const pieces = (await FA.deCommande(db, cmd)).map((p) => { const v = FA.vuePiece(p, tour); return { type: v.type, numero: v.numero, lien: v.lien }; });
  if (cmd.statut === 'remboursee' || cmd.statut === 'annulee') return { code: 200, corps: { commande: { numero: cmd.numero, pieces, etapes: [{ nom: cmd.statut === 'remboursee' ? 'Remboursée' : 'Annulée', detail: 'Écrivez-nous pour toute question.', fait: true }] } } };
  const rang = ETAPES_SUIVI.findIndex((x) => x[0] === cmd.statut);
  const sv = cmd.suivi || {};
  // la rétractation déjà reçue, ou le lien pour la faire
  const ret = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id } }).catch(() => null);
  return { code: 200, corps: { commande: {
    numero: cmd.numero, etapes: ETAPES_SUIVI.map((x, k) => ({ nom: x[1], detail: k === 2 && sv.numero ? 'Numéro de suivi : ' + sv.numero + (sv.transporteur ? ' (' + sv.transporteur + ')' : '') : x[2], fait: k <= rang })),
    suivi: sv.url ? { url: sv.url, transporteur: sv.transporteur || null } : null, pieces, retractable: !ret, retractation: ret ? { recue: quandParis(ret.recue_le) } : null
  } } };
}

/* ── contact : un message au service client ── */
async function contact(db, corps) {
  const b = await boutiqueClients(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  if (corps.site) return { code: 200, corps: { ok: true } };          // le piège à robots
  const email = String(corps.email || '').trim(), texte = String(corps.message || '').trim();
  if (!EMAIL.test(email)) return erreur(400, 'Votre email semble incomplet.');
  if (texte.length < 5) return erreur(400, 'Votre message est vide.');
  // le message ouvre un fil, ou continue celui que ce client a déjà ouvert (Alma, sav.js)
  await require('./equipe/sav').recevoir(db, b, { email, nom: corps.nom, sujet: corps.sujet, texte, commande: corps.commande, canal: 'formulaire' });
  return { code: 200, corps: { ok: true } };
}

/* ── la rétractation en ligne : « Renoncer au contrat ici » (articles L. 221-21 et D. 221-5 du Code de la consommation) ── */
// Obligatoire depuis le 19 juin 2026. Le client donne ses nom et prénom, sa commande et l'adresse où recevoir l'accusé,
// confirme par « Confirmer la rétractation », et reçoit aussitôt un accusé de réception sur support durable (l'email) avec
// le contenu de sa déclaration, la date et l'heure de son envoi. Rien ne le bloque : une commande introuvable ou un
// autre email est gardé « à vérifier » et l'accusé part quand même, c'est sa déclaration. Une seule déclaration par
// commande retrouvée (revenir sur la page ne double rien). Pour que la page ne serve jamais à écrire à n'importe qui au
// nom de la boutique : le nom et le numéro ne gardent ni lien ni adresse, le texte libre n'est recopié dans l'accusé
// que pour le vrai client (sa commande et son email), et pas plus de 3 accusés par jour vers une adresse « à vérifier ».
const PARIS = { timeZone: 'Europe/Paris' };
const NUM_COMMANDE = /^[A-Z]{3}-\d{4,6}$/;
const LIMITE_ACCUSES = 'limite de 3 accusés par jour vers cette adresse';
function quandParis(x) {
  const d = new Date(x);
  const jour = d.toLocaleDateString('fr-FR', Object.assign({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, PARIS));
  const heure = d.toLocaleTimeString('fr-FR', Object.assign({ hour: '2-digit', minute: '2-digit' }, PARIS)).replace(':', ' h ');
  return 'le ' + jour + ' à ' + heure + ' (heure de Paris)';
}
function numeroSur(x) { return court(String(x || '').replace(/[^A-Za-z0-9\- #]/g, ''), 40); }
function nomSur(x) { return court(nettoie(x).replace(/[^\p{L}\p{M} '’-]/gu, ' '), 120); }
// La boutique répond à ses clients pendant tout le délai, même en pause ou archivée : suivi, contact, rétractation
async function boutiqueClients(db, slug) {
  if (!/^[a-z0-9-]{3,48}$/.test(String(slug || ''))) return null;
  const b = await db.one('hq_boutiques', { eq: { slug } });
  return b && ['en_ligne', 'prete', 'pause', 'archivee'].indexOf(b.statut) >= 0 ? b : null;
}
function vueRetractation(ret, deja) {
  return { numero: ret.numero, recue: quandParis(ret.recue_le), email: masquer(ret.email), accuse: ret.accuse_envoye_le ? 'envoye' : 'en_cours', correspondance: ret.correspondance, deja: !!deja };
}
async function retractation(db, corps) {
  const b = await boutiqueClients(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  const nom = nomSur(corps.nom), brut = court(nettoie(corps.numero), 40);
  const email = String(corps.email || '').trim().toLowerCase(), message = coupeMessage(corps.message);
  if (corps.site) return { code: 200, corps: { ok: true, retractation: vueRetractation({ numero: numeroSur(brut), recue_le: iso(), email, correspondance: 'commande', accuse_envoye_le: iso() }) } };   // le piège à robots
  if (nom.length < 2) return erreur(400, 'Indiquez vos nom et prénom.');
  if (brut.length < 3) return erreur(400, 'Indiquez le numéro de votre commande : il figure dans l\'email de confirmation.');
  if (!EMAIL.test(email)) return erreur(400, 'Votre email semble incomplet.');
  if (corps.confirme !== true) return erreur(400, 'Confirmez la rétractation pour l\'envoyer.');
  const num = brut.toUpperCase().replace(/\s+/g, '');
  const cmd = NUM_COMMANDE.test(num) ? await db.one('hq_commandes', { eq: { numero: num, boutique_id: b.id } }) : null;
  const corres = !cmd ? 'introuvable' : String((cmd.client || {}).email || '').trim().toLowerCase() === email ? 'commande' : 'email_different';
  const hier = new Date(Date.now() - 86400000).toISOString();
  let ret = null;
  if (corres === 'commande') ret = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id } });
  else ret = (await db.select('hq_comptoir_retractations', { eq: { boutique_id: b.id, numero: NUM_COMMANDE.test(num) ? num : numeroSur(brut) }, gte: { recue_le: hier }, limit: 20 })).find((x) => x.email === email) || null;
  let deja = !!ret, nouvelle = false;
  if (!ret) {
    const le = iso();
    const ligne = {
      boutique_id: b.id, createur_id: b.createur_id, commande_id: corres === 'commande' ? cmd.id : null, numero: NUM_COMMANDE.test(num) ? num : numeroSur(brut),
      nom, email, message: message || null, correspondance: corres, statut: 'recue', recue_le: le, accuse_essais: 0, journal: [{ le, quoi: 'Déclaration reçue en ligne' }]
    };
    try { ret = (await db.insert('hq_comptoir_retractations', ligne))[0]; nouvelle = true; } catch (e) {
      // deux clics en même temps : l'autre envoi a gagné, c'est la même déclaration
      if (!/doublon|duplicate|unique|23505/i.test(String(e.message)) || corres !== 'commande') throw e;
      ret = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id } });
      if (!ret) throw e;
      deja = true;
    }
    if (nouvelle && corres === 'commande') await db.update('hq_commandes', { journal: [{ le, quoi: 'Rétractation reçue en ligne' }].concat(cmd.journal || []).slice(0, 30), updated_at: iso() }, { eq: { id: cmd.id } }).catch(() => null);
  }
  if (!ret.accuse_envoye_le && ret.accuse_erreur !== LIMITE_ACCUSES) {
    const envois = corres === 'commande' ? 0 : await db.count('hq_comptoir_retractations', { eq: { email }, in: { correspondance: ['email_different', 'introuvable'] }, gte: { recue_le: hier } });
    if (!deja && envois > 3) await noterAccuse(db, ret, null, LIMITE_ACCUSES);
    else await envoyerAccuse(db, b, ret).catch((e) => console.warn('[comptoir] accusé de rétractation non parti (' + ret.id + ') : ' + court(e.message, 200)));
  }
  // le client d'abord (son accusé), le vendeur ensuite : il a 14 jours pour rembourser
  if (nouvelle) await prevenirVendeur(db, b, ret).catch((e) => console.warn('[comptoir] rétractation non signalée au vendeur (' + ret.id + ') : ' + court(e.message, 200)));
  return { code: 200, corps: { ok: true, retractation: vueRetractation(ret, deja) } };
}
function coupeMessage(x) { return String(x == null ? '' : x).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000); }
// L'accusé de réception : le contenu de la déclaration, la date et l'heure de son envoi, et la suite
function texteAccuse(b, ret, o) {
  o = o || {};
  const nom = (b.marque || {}).nom || b.nom, v = L.vendeur(o.vendeur), prenom = String(ret.nom || '').split(' ')[0];
  const texte = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n' +
    'Nous avons bien reçu votre rétractation. Cet email en est l\'accusé de réception : gardez-le.\n\n' +
    'Votre déclaration\n' +
    '- Nom : ' + ret.nom + '\n' +
    '- Commande : ' + ret.numero + '\n' +
    '- Email pour cet accusé : ' + ret.email + '\n' +
    '- Votre message : ' + (!ret.message ? 'aucun' : ret.correspondance === 'commande' ? ret.message : 'reçu, la boutique le lit avec votre déclaration') + '\n' +
    '- Envoyée ' + quandParis(ret.recue_le) + '\n\n' +
    (ret.correspondance !== 'commande' ? 'Nous ne retrouvons pas cette commande avec cette adresse email : nous revenons vers vous pour vérifier.\n\n' : '') +
    'La suite\n' +
    '- Nous vous écrivons très vite (en général sous 48 heures ouvrées) avec l\'adresse de retour.\n' +
    '- Renvoyez le produit au plus tard 14 jours après votre rétractation. Les frais de retour sont à votre charge, sauf produit défectueux ou erreur de notre part.\n' +
    '- Nous vous remboursons tous les montants versés, livraison standard comprise, au plus tard 14 jours après la réception de votre rétractation, par le même moyen de paiement. Nous pouvons attendre d\'avoir reçu le produit ou la preuve de son expédition.\n' +
    '- Les conditions complètes sont à l\'article 7 de nos conditions générales de vente' + (o.base ? ' : ' + o.base + 'cgv/' : '.') + '\n\n' +
    'Une question ? Répondez simplement à cet email.\n\n' +
    nom + (v.nomLegal ? '\n' + v.nomLegal + (v.adresse ? ', ' + v.adresse : '') : '') + (o.base ? '\n' + o.base : '');
  return { sujet: 'Accusé de réception de votre rétractation (commande ' + numeroSur(ret.numero) + ')', texte, nom };
}
async function noterAccuse(db, ret, le, err, renvoi) {
  const patch = { accuse_essais: (ret.accuse_essais || 0) + 1, updated_at: iso() };
  // la date du premier accusé reste : c'est la preuve ; les renvois vont au journal
  if (le) Object.assign(patch, { accuse_envoye_le: ret.accuse_envoye_le || le, accuse_erreur: null, journal: [{ le, quoi: (renvoi && ret.accuse_envoye_le ? 'Accusé de réception renvoyé à ' : 'Accusé de réception envoyé à ') + ret.email }].concat(ret.journal || []).slice(0, 30) });
  else patch.accuse_erreur = court(err, 200);
  await db.update('hq_comptoir_retractations', patch, { eq: { id: ret.id } });
  Object.assign(ret, patch);
}
async function envoyerAccuse(db, b, ret, o) {
  o = o || {};
  const M = require('../mail');
  if (!M.branchee()) { await noterAccuse(db, ret, null, 'la messagerie de la tour n\'est pas branchée'); return { ok: false }; }
  const c = await compteDe(db, b);
  const vendeur = c ? await PUB.vendeurDe(db, c) : {};
  const pub = await PUB.lireEtat(db);
  const m = texteAccuse(b, ret, { vendeur, base: pub.hote ? 'https://' + pub.hote + '/b/' + b.slug + '/' : '' });
  try {
    await M.envoyer({ to: ret.email, subject: m.sujet, text: m.texte, html: COURRIEL.html(b, { sujet: m.sujet, titre: 'Votre rétractation est bien reçue', texte: m.texte }), nom: m.nom, replyTo: K.reglagesDe(b).email || undefined, transactionnel: true });
  } catch (e) { await noterAccuse(db, ret, null, e.message); return { ok: false }; }
  await noterAccuse(db, ret, iso(), null, o.renvoi);
  return { ok: true };
}
// Où écrire au vendeur : l'email de contact de la boutique, sinon celui de ses mentions légales
async function adresseVendeur(db, b, c) {
  c = c || await compteDe(db, b);
  const v = L.vendeur(c ? await PUB.vendeurDe(db, c) : {});
  const to = K.reglagesDe(b).email || v.email;
  return EMAIL.test(to || '') ? to : null;
}
// Le vendeur est prévenu tout de suite : il a 14 jours pour rembourser
async function prevenirVendeur(db, b, ret) {
  const M = require('../mail');
  if (!M.branchee()) return false;
  const to = await adresseVendeur(db, b);
  if (!to) return false;
  const nom = (b.marque || {}).nom || b.nom;
  const limite = new Date(Date.parse(ret.recue_le) + 14 * 86400000).toLocaleDateString('fr-FR', Object.assign({ weekday: 'long', day: 'numeric', month: 'long' }, PARIS));
  const texte = 'Rétractation reçue sur ' + nom + ', ' + quandParis(ret.recue_le) + '.\n\n' +
    '- Client : ' + ret.nom + ' (' + ret.email + ')\n' +
    '- Commande : ' + ret.numero + ({ email_different: ' (à vérifier : ce n\'est pas l\'email de la commande)', introuvable: ' (à vérifier : commande introuvable)' }[ret.correspondance] || '') + '\n' +
    (ret.message ? '- Son message : ' + ret.message + '\n' : '') +
    '\nLe client a reçu son accusé de réception. À faire :\n' +
    '1. Lui envoyer l\'adresse de retour.\n' +
    '2. Le rembourser au plus tard le ' + limite + ' (tu peux attendre le produit ou la preuve de son expédition).\n' +
    '3. Marquer la rétractation comme traitée dans le Comptoir.';
  await M.envoyer({ to, subject: 'Rétractation reçue : ' + numeroSur(ret.numero) + ' (' + court(nom, 60) + ')', text: texte, nom: 'Le Comptoir', transactionnel: true });
  return true;
}
// Les accusés qui ne sont pas partis (messagerie en panne) repartent au passage régulier, pendant une semaine
async function relancerAccuses(db) {
  const M = require('../mail');
  if (!M.branchee()) return 0;
  const semaine = new Date(Date.now() - 7 * 86400000).toISOString();
  const liste = await db.select('hq_comptoir_retractations', { is: { accuse_envoye_le: null }, gte: { recue_le: semaine }, order: 'recue_le.asc', limit: 20 });
  let n = 0;
  for (const ret of liste) {
    if ((ret.accuse_essais || 0) >= 6 || ret.accuse_erreur === LIMITE_ACCUSES) continue;
    const b = await db.one('hq_boutiques', { eq: { id: ret.boutique_id } });
    if (b && (await envoyerAccuse(db, b, ret).catch(() => ({ ok: false }))).ok) n++;
  }
  return n;
}

/* ── le relevé des paiements (passage régulier) ── */
async function reconcilier(db, c) {
  const k = P.cleDe(c);
  if (!k) return 0;
  const boutiques = await db.select('hq_boutiques', { eq: { createur_id: c.id }, in: { statut: ['en_ligne', 'pause'] }, select: 'id,slug,nom,genre,maison_id,marque,da,offre,contenu,produit,reglages,createur_id,statut,images' });
  if (!boutiques.length) return 0;
  const parId = new Map(boutiques.map((b) => [String(b.id), b]));
  const liste = await P.sessionsPayees(k.cle, Math.floor(Date.now() / 1000) - 3 * 86400);
  let n = 0;
  for (const s of (liste.data || [])) {
    const b = parId.get(String((s.metadata || {}).comptoir === '1' && (s.metadata || {}).boutique));
    if (!b) continue;
    const deja = await db.one('hq_commandes', { eq: { session: s.id } });
    if (deja) continue;
    if (await enregistrer(db, b, c, s)) n++;
  }
  return n;
}

module.exports = { commander, confirmer, suivi, contact, retractation, relancerConfirmations, confirmerParEmail, sansConfirmation, CONF_ESSAIS, expedierParEmail, relancerExpeditions, sansEmailExpedition, relancerAccuses, envoyerAccuse, texteAccuse, quandParis, reconcilier, enregistrer, lignesValides, vueCommande, masquer, envoyerConfirmation, ETAPES_SUIVI, adresseVendeur, prevenirExpedition, prevenirRetard, retardPrevenu, texteRetard };
