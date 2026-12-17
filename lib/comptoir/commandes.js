// Les commandes des boutiques. Les clients parlent à la tour depuis la boutique (un autre domaine) : commander (la
// session de paiement Stripe, prix recalculés ici, jamais ceux du navigateur), confirmer (la page merci), suivi (email
// et numéro de commande), contact (un message au service client). Le passage régulier relève les paiements que la page
// merci n'a pas vus. Chaque commande payée part en email de confirmation au client (la boîte de la tour, au nom de la
// boutique) et apparaît dans le Comptoir.
'use strict';
const K = require('./index');
const DA = require('./directions');
const P = require('./paiement');
const PUB = require('./publication');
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
  const vars = ((b.produit || {}).variantes || []).filter((x) => x && x.option && Array.isArray(x.valeurs) && x.valeurs.length).slice(0, 3).map((x) => ({ option: x.option, valeurs: x.valeurs.slice(0, 12) }));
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
function detailLigne(l) { return [l.lot.quantite > 1 ? 'Lot de ' + l.lot.quantite : null].concat(Object.keys(l.variante).map((k) => k + ' : ' + l.variante[k])).filter(Boolean).join(' · '); }

/* ── commander : la session de paiement ── */
async function commander(db, corps) {
  const b = await boutiqueEnLigne(db, corps.boutique);
  if (!b) return erreur(404, 'Cette boutique n\'est pas ouverte.');
  const r = K.reglagesDe(b);
  if (!r.ventes || b.statut !== 'en_ligne') return erreur(409, 'Les ventes ouvrent très bientôt : revenez dans quelques jours.');
  const c = await compteDe(db, b);
  const k = c && P.cleDe(c);
  if (!k) return erreur(503, 'Le paiement n\'est pas encore branché sur cette boutique.');
  const lignes = lignesValides(b, corps.lignes);
  if (!lignes) return erreur(400, 'Votre panier a changé : rechargez la page et recommencez.');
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
    metadata: { comptoir: '1', boutique: String(b.id), compte: String(c.id), lignes: court(JSON.stringify(lignes.map((l) => [l.lot.quantite, l.qte, l.variante])), 480) }
  };
  try {
    const s = await P.creerSession(k.cle, params);
    return { code: 200, corps: { url: s.url } };
  } catch (e) {
    console.warn('[comptoir] Stripe refuse la session (boutique ' + b.id + ') : ' + court(e.message, 300));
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
  let brutes = [];
  try { brutes = JSON.parse(meta.lignes || '[]'); } catch (e) { brutes = []; }
  const lots = K.lots(b.offre || {});
  const lignes = brutes.map((x) => {
    const lot = lots.find((l) => l.quantite === Number(x[0])) || { quantite: Number(x[0]) || 1, total: 0 };
    const v = x[2] || {};
    return { produit: nomProduit(b), lot: lot.quantite, quantite: Number(x[1]) || 1, variante: v, prix_unitaire: lot.total, total: K.arrondi(lot.total * (Number(x[1]) || 1)), detail: detailLigne({ lot, variante: v }) };
  });
  const cd = s.customer_details || {}, sh = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || {};
  const adr = sh.address || cd.address || {};
  const client = { nom: sh.name || cd.name || '', email: cd.email || s.customer_email || '', telephone: cd.phone || '', adresse: { ligne1: adr.line1 || '', ligne2: adr.line2 || '', cp: adr.postal_code || '', ville: adr.city || '', pays: adr.country || '' } };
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
  if (ins) await envoyerConfirmation(db, b, ins).catch((e) => console.warn('[comptoir] email de confirmation non parti (' + ins.numero + ') : ' + court(e.message, 200)));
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
  const texte = 'Bonjour' + (cmd.client.nom ? ' ' + cmd.client.nom.split(' ')[0] : '') + ',\n\n' +
    'Merci pour votre commande ' + cmd.numero + ' chez ' + nom + '. Votre paiement de ' + eur(cmd.montant) + ' est bien reçu.\n\n' +
    cmd.lignes.map((l) => '- ' + l.produit + (l.detail ? ' (' + l.detail + ')' : '') + ' x ' + l.quantite + ' : ' + eur(l.total)).join('\n') + '\n' +
    (cmd.livraison > 0 ? '- Livraison : ' + eur(cmd.livraison) + '\n' : '- Livraison offerte\n') +
    '\nLivraison estimée entre le ' + jour(d.min) + ' et le ' + jour(d.max) + ', à :\n' + [cmd.client.nom, cmd.client.adresse.ligne1, cmd.client.adresse.ligne2, (cmd.client.adresse.cp + ' ' + cmd.client.adresse.ville).trim()].filter(Boolean).join('\n') + '\n\n' +
    'Vous recevrez le numéro de suivi dès l\'expédition.' + (base ? ' Suivi de votre commande : ' + base + 'suivi/' : '') + '\n\n' +
    'Une question ? Répondez simplement à cet email.\n\n' + nom + (base ? '\n' + base : '');
  await M.envoyer({ to: cmd.client.email, subject: 'Commande ' + cmd.numero + ' confirmée', text: texte, nom, replyTo: r.email || undefined, transactionnel: true });
  await db.update('hq_commandes', { journal: [{ le: iso(), quoi: 'Email de confirmation envoyé' }].concat(cmd.journal || []).slice(0, 30), updated_at: iso() }, { eq: { id: cmd.id } });
  return true;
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
  const b = await boutiqueEnLigne(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  const num = String(corps.numero || '').trim().toUpperCase(), email = String(corps.email || '').trim().toLowerCase();
  if (!/^[A-Z]{3}-\d{4,6}$/.test(num) || !EMAIL.test(email)) return erreur(400, 'Vérifiez l\'email et le numéro de commande (ex. ' + K.prefixeCommande((b.marque || {}).nom || b.nom) + '-1001).');
  const cmd = await db.one('hq_commandes', { eq: { numero: num, boutique_id: b.id } });
  if (!cmd || String((cmd.client || {}).email || '').toLowerCase() !== email) return erreur(404, 'Aucune commande ne correspond à cet email et ce numéro.');
  if (cmd.statut === 'remboursee' || cmd.statut === 'annulee') return { code: 200, corps: { commande: { numero: cmd.numero, etapes: [{ nom: cmd.statut === 'remboursee' ? 'Remboursée' : 'Annulée', detail: 'Écrivez-nous pour toute question.', fait: true }] } } };
  const rang = ETAPES_SUIVI.findIndex((x) => x[0] === cmd.statut);
  const sv = cmd.suivi || {};
  return { code: 200, corps: { commande: { numero: cmd.numero, etapes: ETAPES_SUIVI.map((x, k) => ({ nom: x[1], detail: k === 2 && sv.numero ? 'Numéro de suivi : ' + sv.numero + (sv.transporteur ? ' (' + sv.transporteur + ')' : '') : x[2], fait: k <= rang })), suivi: sv.url ? { url: sv.url, transporteur: sv.transporteur || null } : null } } };
}

/* ── contact : un message au service client ── */
async function contact(db, corps) {
  const b = await boutiqueEnLigne(db, corps.boutique);
  if (!b) return erreur(404, 'Boutique introuvable.');
  if (corps.site) return { code: 200, corps: { ok: true } };          // le piège à robots
  const email = String(corps.email || '').trim(), texte = String(corps.message || '').trim();
  if (!EMAIL.test(email)) return erreur(400, 'Votre email semble incomplet.');
  if (texte.length < 5) return erreur(400, 'Votre message est vide.');
  await db.insert('hq_comptoir_messages', { boutique_id: b.id, createur_id: b.createur_id, email: court(email, 200), nom: court(corps.nom || '', 120) || null, sujet: court(corps.sujet || '', 120) || null, texte: String(texte).slice(0, 4000), commande: court(corps.commande || '', 30) || null, statut: 'nouveau' });
  return { code: 200, corps: { ok: true } };
}

/* ── le relevé des paiements (passage régulier) ── */
async function reconcilier(db, c) {
  const k = P.cleDe(c);
  if (!k) return 0;
  const boutiques = await db.select('hq_boutiques', { eq: { createur_id: c.id }, in: { statut: ['en_ligne', 'pause'] }, select: 'id,slug,nom,marque,offre,contenu,produit,reglages,createur_id,statut,images' });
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

module.exports = { commander, confirmer, suivi, contact, reconcilier, enregistrer, lignesValides, vueCommande, masquer, envoyerConfirmation, ETAPES_SUIVI };
