// Sami et les fournisseurs, après la vente :
// - les réclamations chez CJ (« disputes ») : un produit abîmé, manquant, faux, en panne, jamais arrivé. Sami prépare
//   la réclamation (les lignes en cause, la raison que CJ accepte, remboursement ou renvoi, le message en anglais, les
//   photos du client), Louis l'envoie d'un clic ; Sami suit le fil du support de CJ et prévient Louis quand CJ répond
//   ou tranche, avec le message à écrire au client.
// - les messages à écrire au fournisseur : un meilleur prix au volume, un emballage neutre ou à la marque, du stock en
//   Europe, de vraies photos, les délais et le contrôle qualité. CJ n'a pas d'API pour son chat : Sami les écrit (en
//   anglais, avec la traduction), avec les vrais chiffres de la boutique ; Louis les colle lui-même.
// - les échantillons : Louis se fait livrer le produit pour le juger et le filmer. Le prix d'abord (gratuit), la commande
//   créée chez CJ sans rien payer, puis le paiement sur son clic, au montant exact que CJ demande.
'use strict';
const X = require('./commun');
const K = require('../index');
const CJ = require('../cj');
const E = require('../economie');
const IM = require('../images');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const r2 = (x) => Math.round(Number(x) * 100) / 100;
const dollars = (x) => (Number(x) || 0).toFixed(2).replace('.', ',') + ' $';
class Refus extends Error { constructor(m, code) { super(m); this.refus = true; this.code = code || 'refus'; } }

/* ── les réclamations ── */
const OUVERTE = 'ouverte';
// Les problèmes que Louis choisit ; chacun donne le message à CJ (en anglais, que son support lit) et sa traduction
const PROBLEMES = {
  abime: { nom: 'Arrivé abîmé ou cassé', en: 'The customer received the item damaged (see the photos attached).', fr: 'Le client a reçu l\'article abîmé (voir les photos jointes).' },
  manquant: { nom: 'Pièce ou article manquant', en: 'The parcel arrived incomplete: an item or a part is missing (see the photos of the parcel content attached).', fr: 'Le colis est arrivé incomplet : un article ou une pièce manque (voir les photos du contenu jointes).' },
  erreur: { nom: 'Mauvais article ou mauvaise couleur', en: 'The customer received a different item or variant than the one ordered (see the photos attached).', fr: 'Le client a reçu un autre article ou une autre variante que celle commandée (voir les photos jointes).' },
  panne: { nom: 'Ne fonctionne pas', en: 'The item does not work on arrival: the customer followed the instructions and it still does not power on or work (see the photos or video attached).', fr: 'L\'article ne fonctionne pas à l\'arrivée : le client a suivi la notice et rien ne marche (voir les photos ou la vidéo jointes).' },
  jamais: { nom: 'Jamais arrivé', en: 'The customer never received the parcel: the tracking has not moved for a long time / shows an issue.', fr: 'Le client n\'a jamais reçu le colis : le suivi ne bouge plus depuis longtemps ou indique un problème.' },
  autre: { nom: 'Autre problème', en: 'The customer reported a problem with this order:', fr: 'Le client signale un problème sur cette commande :' }
};
// la raison de CJ qui va avec le problème (leur liste est en anglais et change d'une commande à l'autre : on la lit, on
// ne la devine pas ; aucune ne colle → rien de présélectionné, Louis choisit)
const RAISON_DE = {
  abime: /damag|broken|crack|smash|shatter/i,
  manquant: /missing|incomplete|lack|short/i,
  erreur: /wrong|different|incorrect|mismatch|not as described|colou?r|size/i,
  panne: /not work|doesn.t work|defect|malfunction|function|quality|faulty/i,
  jamais: /not (been )?(delivered|received)|never|lost|no tracking|tracking/i
};
function raisonPour(probleme, raisons) {
  const re = RAISON_DE[probleme];
  const r = re && (raisons || []).find((x) => re.test(String(x.nom || '')));
  return r ? r.id : null;
}
function brouillon(probleme, cmd, issue) {
  const p = PROBLEMES[probleme] || PROBLEMES.autre;
  const demande = issue === 'renvoi' ? 'We request a reissue (a new parcel) for the affected item(s).' : 'We request a refund for the affected item(s).';
  return { en: ['Hello,', p.en, demande, 'Our order number: ' + ((cmd.appro || {}).cj || {}).numero + '.', 'Thank you for your help.'].join(' ').slice(0, 500), fr: [p.fr, issue === 'renvoi' ? 'Nous demandons un renvoi (un nouveau colis) pour les articles en cause.' : 'Nous demandons le remboursement des articles en cause.'].join(' ') };
}
function possible(cmd) {
  const ap = (cmd && cmd.appro) || {}, cj = ap.cj || {};
  if (!cj.orderId) return 'Cette commande n\'est pas passée chez CJ par la tour : la réclamation se fait depuis Mon CJ.';
  if (cj.bac_a_sable || cmd.test === true) return 'C\'est une commande d\'essai (bac à sable) : il n\'y a rien à réclamer.';
  if (['payee', 'expediee', 'livree'].indexOf(ap.etat) < 0) return 'La commande n\'est pas encore payée chez CJ : il n\'y a rien à réclamer (tu peux l\'annuler).';
  const r = cmd.reclamation || {};
  if (r.etat === OUVERTE) return 'Une réclamation est déjà ouverte sur cette commande.';
  return null;
}
// Ce que CJ accepte pour cette commande : les lignes en cause, ses raisons, remboursement ou renvoi, les plafonds
async function preparer(db, c, cmd) {
  const non = possible(cmd);
  if (non) throw new Refus(non);
  const orderId = cmd.appro.cj.orderId;
  const deja = (await CJ.reclamations(db, c, orderId)).filter((x) => x.id && OUVERTS_CJ(x.statut));
  if (deja.length) return { orderId, deja: deja[0] };
  const pr = await CJ.reclamationProduits(db, c, orderId);
  const lignes = pr.produits.filter((x) => x.possible && x.quantite > 0);
  if (!lignes.length) throw new Refus('CJ n\'accepte plus de réclamation sur cette commande (délai dépassé, ou une réclamation en cours sur toutes ses lignes).');
  const cd = await CJ.reclamationConditions(db, c, orderId, lignes);
  return { orderId, produits: lignes, raisons: cd.raisons, issues: cd.issues.map((x) => CJ.ISSUES[x]), max: cd.max, problemes: Object.keys(PROBLEMES).map((k) => ({ id: k, nom: PROBLEMES[k].nom, raison: raisonPour(k, cd.raisons), brouillons: { remboursement: brouillon(k, cmd, 'remboursement'), renvoi: brouillon(k, cmd, 'renvoi') } })) };
}
// (le même verrou que l'approvisionnement : une commande n'a qu'un écrivain à la fois)
async function changer(db, id, f) {
  const R = require('../../runtime');
  const jeton = require('crypto').randomBytes(8).toString('hex');
  for (let k = 0; k < 24; k++) { if (await R.verrouiller(db, 'comptoir:appro:' + id, 240, jeton)) break; if (k === 23) throw new Refus('Cette commande est déjà en train d\'être traitée : réessaie dans un instant.', 'occupe'); await new Promise((ok) => setTimeout(ok, 250)); }
  try {
    const cmd = await db.one('hq_commandes', { eq: { id } });
    if (!cmd) throw new Refus('Commande introuvable.');
    const rec = await f(cmd, JSON.parse(JSON.stringify(cmd.reclamation || {})));
    if (!rec) return cmd;
    const ligne = rec._journal; delete rec._journal;
    const patch = { reclamation: rec, updated_at: iso() };
    if (ligne) patch.journal = [{ le: iso(), quoi: ligne }].concat(cmd.journal || []).slice(0, 30);
    await db.update('hq_commandes', patch, { eq: { id } });
    return Object.assign({}, cmd, patch);
  } finally { await R.deverrouiller(db, 'comptoir:appro:' + id, jeton).catch(() => null); }
}
const OUVERTS_CJ = (st) => [600, 700, 800].indexOf(Number(st)) < 0;
const nettoyer = (t) => String(t || '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
// Ouvrir : sur le clic de Louis, avec ce qu'il a choisi (relu contre ce que CJ accepte à l'instant)
async function ouvrir(db, c, cmd, e) {
  e = e || {};
  const frais0 = await db.one('hq_commandes', { eq: { id: cmd.id } });
  const non = possible(frais0);
  if (non) throw new Refus(non);
  const orderId = frais0.appro.cj.orderId;
  // une réclamation déjà ouverte chez CJ sur cette commande : la tour la suit (rien n'est envoyé une seconde fois)
  const deja0 = (await CJ.reclamations(db, c, orderId)).filter((x) => x.id && OUVERTS_CJ(x.statut));
  if (deja0.length) { const r = await adopter(db, cmd, deja0[0]); const lu = await suivre(db, c, r.cmd).catch(() => null); return { cmd: (lu && lu.cmd) || r.cmd, note: r.note }; }
  if (e.adopter) throw new Refus('Il n\'y a plus de réclamation ouverte chez CJ sur cette commande : tu peux en ouvrir une.');
  const message = nettoyer(e.message);
  if (message.length < 15) throw new Refus('Écris le message à CJ (en anglais, 15 caractères au moins).');
  if (message.length > 500) throw new Refus('Le message à CJ fait 500 caractères au plus.');
  const pr = await CJ.reclamationProduits(db, c, orderId);
  const voulues = new Map(X.tableau(e.lignes).map((l) => [String(X.obj(l).ligne), Math.round(Number(X.obj(l).quantite) || 0)]));
  const lignes = pr.produits.filter((x) => x.possible && x.quantite > 0 && voulues.has(String(x.ligne))).map((x) => Object.assign({}, x, { quantite: Math.max(1, Math.min(x.quantite, voulues.get(String(x.ligne)) || 1)) }));
  if (!lignes.length) throw new Refus('Coche au moins un article en cause.');
  const cd = await CJ.reclamationConditions(db, c, orderId, lignes);
  const raison = cd.raisons.find((x) => x.id === Number(e.raison));
  if (!raison) throw new Refus('Choisis une des raisons que CJ propose.');
  const issue = e.issue === 'renvoi' ? 2 : 1;
  if (cd.issues.length && cd.issues.indexOf(issue) < 0) throw new Refus('CJ n\'accepte pas « ' + CJ.ISSUES[issue] + ' » pour cette commande : choisis ' + cd.issues.map((x) => CJ.ISSUES[x]).join(' ou ') + '.');
  // les photos du client, déposées par Louis dans le stockage de la boutique : CJ les copie depuis un lien signé
  const chemins = Array.from(new Set(X.tableau(e.photos).map(String))).filter((ch) => new RegExp('^b/' + Number(frais0.boutique_id) + '/envoi-[a-f0-9]{16}\\.jpg$').test(ch)).slice(0, 4);
  const images = [];
  if (chemins.length) {
    const liens = await IM.liens(chemins, 3600);
    for (const ch of chemins) {
      if (!liens[ch]) throw new Refus('Une photo n\'est plus dans le stockage : redépose-la.');
      const f = await CJ.reclamationFichier(db, c, liens[ch]).catch((x) => { throw new Refus('CJ n\'a pas pu recevoir une photo (' + court(x.message, 140) + ') : réessaie, ou retire-la.'); });
      if (f.url) images.push(f.url);
    }
  }
  let note = null;
  const apres = await changer(db, cmd.id, async (frais, rec) => {
    const non2 = possible(frais);
    if (non2) throw new Refus(non2);
    // une réclamation déjà ouverte chez CJ sur cette commande (la réponse d'un premier envoi perdue, ou ouverte à la main
    // dans Mon CJ) : on la suit, on n'en ouvre pas une deuxième
    const deja = (await CJ.reclamations(db, c, orderId)).filter((x) => x.id && OUVERTS_CJ(x.statut));
    const n = (Number(rec.essais) || 0) + 1;
    const reference = 'CPT' + frais.id + '-R' + n;
    const base = { etat: OUVERTE, essais: n, reference, ouverte_le: iso(), par: 'louis', probleme: PROBLEMES[e.probleme] ? e.probleme : 'autre', raison, issue: CJ.ISSUES[issue], vers: e.vers === 'plateforme' ? 'plateforme' : 'solde',
      lignes: lignes.map((l) => ({ ligne: l.ligne, nom: l.nom, quantite: l.quantite, prix_usd: l.prix_usd, image: l.image })), fil: [], vu_le: iso(), lu: 0 };
    if (deja.length) {
      note = 'Une réclamation était déjà ouverte chez CJ sur cette commande : la tour la suit. Ton message n\'est pas parti, écris-le dans le fil si besoin.';
      return Object.assign(base, { message: null, images: [], cj: deja[0], adoptee: true, _journal: 'Réclamation déjà ouverte chez CJ : suivie par la tour' });
    }
    try { await CJ.reclamationCreer(db, c, { reference, orderId, raison: raison.id, issue, vers: base.vers, message, images, lignes }); }
    catch (x) {
      // la réponse perdue en route : la réclamation est peut-être partie, on relit avant de dire quoi que ce soit
      if (x.code !== 'injoignable' && x.code !== 'occupe') throw x;
      const relu = (await CJ.reclamations(db, c, orderId).catch(() => [])).filter((y) => y.id && OUVERTS_CJ(y.statut));
      if (!relu.length) throw new Refus('CJ n\'a pas répondu : la réclamation n\'est pas partie, réessaie dans une minute.');
    }
    // (CJ ne rend pas l'identifiant de la réclamation : on la retrouve dans la liste de la commande)
    const liste = await CJ.reclamations(db, c, orderId).catch(() => []);
    const cj = liste.filter((x) => x.id && OUVERTS_CJ(x.statut)).sort((a, b) => Date.parse(b.cree_le || 0) - Date.parse(a.cree_le || 0))[0] || {};
    return Object.assign(base, { message, images, cj, _journal: 'Réclamation ouverte chez CJ (' + raison.nom + ', ' + CJ.ISSUES[issue] + ' demandé)' });
  });
  return { cmd: apres, note };
}
// Suivre une réclamation ouverte ailleurs (dans Mon CJ, ou par un envoi dont la réponse s'est perdue)
async function adopter(db, cmd, cj) {
  const apres = await changer(db, cmd.id, async (frais, rec) => {
    const non = possible(frais);
    if (non) throw new Refus(non);
    return { etat: OUVERTE, essais: (Number(rec.essais) || 0) + 1, reference: null, ouverte_le: cj.cree_le || iso(), par: 'cj', probleme: 'autre', raison: cj.raison ? { id: null, nom: cj.raison } : null, issue: null, vers: 'solde',
      lignes: [], message: null, images: [], cj, fil: [], vu_le: new Date(0).toISOString(), lu: 0, adoptee: true, _journal: 'Réclamation déjà ouverte chez CJ : suivie par la tour' };
  });
  return { cmd: apres, note: 'Une réclamation était déjà ouverte chez CJ sur cette commande : la tour la suit et relit son fil.' };
}
// Le fil de CJ et l'état de la réclamation ; rend ce qui a changé (les nouveaux messages du support, la décision)
async function suivre(db, c, cmd) {
  let nouveaux = 0, fini = null;
  const apres = await changer(db, cmd.id, async (frais, rec) => {
    if (rec.etat !== OUVERTE) return null;
    const orderId = ((frais.appro || {}).cj || {}).orderId;
    const liste = await CJ.reclamations(db, c, orderId);
    const cj = (rec.cj && rec.cj.id ? liste.find((x) => x.id === rec.cj.id) : null) || liste.filter((x) => x.id && OUVERTS_CJ(x.statut)).sort((a, b) => Date.parse(b.cree_le || 0) - Date.parse(a.cree_le || 0))[0]
      || liste.filter((x) => x.id && Date.parse(x.cree_le || 0) >= Date.parse(rec.ouverte_le || 0) - 86400000).sort((a, b) => Date.parse(b.cree_le || 0) - Date.parse(a.cree_le || 0))[0];
    if (!cj) return Object.assign(rec, { vu_le: iso() });
    const fil = await CJ.reclamationMessages(db, c, cj.id).catch(() => rec.fil || []);
    const ancien = new Set(X.tableau(rec.fil).map((m) => m.id));
    nouveaux = fil.filter((m) => m.de === 'cj' && m.id && !ancien.has(m.id)).length;
    const r = Object.assign(rec, { cj, fil: fil.slice(-30), vu_le: iso() });
    if (cj.statut === 600) { r.etat = 'terminee'; r.fini_le = iso(); fini = cj.issue || 'terminee'; r._journal = 'Réclamation CJ terminée : ' + (cj.issue === 'remboursement' ? 'remboursé ' + dollars(cj.rembourse_usd) : cj.issue === 'renvoi' ? 'renvoi' + (cj.renvoi_commande ? ' (' + cj.renvoi_commande + ')' : '') : cj.issue === 'refus' ? 'refusée' : 'close'); }
    else if (cj.statut === 700 || cj.statut === 800) { r.etat = 'annulee'; r.fini_le = iso(); fini = 'annulee'; r._journal = 'Réclamation CJ annulée'; }
    return r;
  });
  return { cmd: apres, nouveaux, fini };
}
async function repondre(db, c, cmd, texte) {
  const message = nettoyer(texte);
  if (message.length < 2 || message.length > 500) throw new Refus('Le message fait de 2 à 500 caractères.');
  return changer(db, cmd.id, async (frais, rec) => {
    if (rec.etat !== OUVERTE || !(rec.cj || {}).id) throw new Refus('Cette réclamation n\'attend plus de message (ou CJ ne l\'a pas encore enregistrée : réessaie dans une minute).');
    try { await CJ.reclamationRepondre(db, c, rec.cj.id, message); }
    catch (x) {
      // une réponse perdue en route n'est pas renvoyée à l'aveugle : on regarde si elle est arrivée
      if (x.code !== 'injoignable' && x.code !== 'occupe') throw x;
      const fil = await CJ.reclamationMessages(db, c, rec.cj.id).catch(() => []);
      if (!fil.some((m) => m.de === 'moi' && m.texte === message)) throw new Refus('CJ n\'a pas répondu : ta réponse n\'est pas partie, réessaie.');
    }
    const fil = await CJ.reclamationMessages(db, c, rec.cj.id).catch(() => X.tableau(rec.fil).concat([{ id: null, de: 'moi', le: iso(), texte: message, images: [], videos: [] }]));
    return Object.assign(rec, { fil: fil.slice(-30), vu_le: iso(), _journal: 'Réponse envoyée à CJ (réclamation)' });
  });
}
async function annuler(db, c, cmd) {
  return changer(db, cmd.id, async (frais, rec) => {
    if (rec.etat !== OUVERTE || !(rec.cj || {}).id) throw new Refus('Il n\'y a pas de réclamation ouverte à annuler.');
    await CJ.reclamationAnnuler(db, c, frais.appro.cj.orderId, rec.cj.id);
    return Object.assign(rec, { etat: 'annulee', fini_le: iso(), _journal: 'Réclamation CJ annulée par Louis' });
  });
}
// Ce que Louis peut écrire au client une fois CJ décidé (il l'envoie lui-même, depuis les messages)
function pourLeClient(cmd) {
  const r = cmd.reclamation || {}, cj = r.cj || {}, prenom = String(((cmd.client || {}).nom || '').trim().split(/\s+/)[0] || '');
  if (r.etat !== 'terminee') return null;
  const debut = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n';
  if (cj.issue === 'renvoi') return debut + 'Merci pour votre patience. Notre fournisseur renvoie un nouveau colis pour votre commande ' + cmd.numero + '. Vous recevrez son numéro de suivi dès son départ.\n\nNous sommes désolés pour ce contretemps.';
  if (cj.issue === 'remboursement') return debut + 'Merci pour votre patience au sujet de votre commande ' + cmd.numero + '. Nous vous remboursons les articles en cause : le remboursement apparaîtra sur votre moyen de paiement sous quelques jours.\n\nNous sommes désolés pour ce contretemps.';
  return null;
}
function publique(cmd) {
  const r = (cmd && cmd.reclamation) || null;
  if (!r || !r.etat) return null;
  const nonLus = X.tableau(r.fil).filter((m) => m.de === 'cj').length - (Number(r.lu) || 0);
  return { etat: r.etat, reference: r.reference, ouverte_le: r.ouverte_le, fini_le: r.fini_le || null, probleme: r.probleme, probleme_nom: (PROBLEMES[r.probleme] || PROBLEMES.autre).nom, raison: r.raison, issue: r.issue, vers: r.vers, message: r.message, lignes: r.lignes,
    images: r.images, cj: r.cj || {}, fil: X.tableau(r.fil), non_lus: Math.max(0, nonLus), adoptee: r.adoptee === true, client: pourLeClient(cmd) };
}
async function marquerLu(db, cmd) {
  const r = cmd.reclamation || {};
  if (!r.etat) return cmd;
  await db.update('hq_commandes', { reclamation: Object.assign({}, r, { lu: X.tableau(r.fil).filter((m) => m.de === 'cj').length }) }, { eq: { id: cmd.id } });
  return db.one('hq_commandes', { eq: { id: cmd.id } });
}

/* ── les messages au fournisseur ── */
// Le nom d'une fiche de fournisseur, en court : ses titres empilent des mots pour la recherche (« Mug Warmer Electric Cup
// Warmer Fastest Heating Cup Heater With Temperature Display For Coffee Milk Tea... ») ; le numéro de la fiche, à côté,
// suffit à l'agent pour la retrouver
const RECLAME = /^(new|hot|best|top|fastest|latest|upgraded?|selling|sale|quality|high|premium|original|free|shipping|20\d\d)$/i;
function nomCourt(nom) {
  const mots = String(nom || '').replace(/[\[\]()|/]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (const m of mots) {
    if (/^(with|for|in|and|to|on|of|from|by|plus|&)$/i.test(m) && out.length >= 2) break;
    if (RECLAME.test(m)) continue;
    // un mot qui revient : le titre recommence une autre recherche (« Mug Warmer Electric Cup Warmer ») ; on s'arrête au
    // bout de la première (« Mug Warmer »)
    const j = out.findIndex((x) => x.toLowerCase() === m.toLowerCase());
    if (j >= 0) { if (j >= 1) { out.length = j + 1; break; } continue; }
    out.push(m.replace(/[,;:]+$/, ''));
    if (out.length >= 5) break;
  }
  return out.join(' ') || String(nom || '').slice(0, 40);
}
function messages(b, o) {
  o = o || {};
  const AP = require('./appro');
  const r = AP.reglageDe(b), brut = r.nom || ((b.produit || {}).nom_original) || ((b.source || {}).cj || {}).nom || ((b.source || {}).page || {}).titre || ((b.contenu || {}).titre_produit) || b.nom;
  // (la fiche reliée, sinon celle que le comparatif de Sami a retenue : son numéro dit à l'agent de quel produit on parle)
  const pid = r.pid || AP.fichePressentie(b);
  const nomEn = nomCourt(brut), nomFr = ((b.produit || {}).nom_generique) || ((b.contenu || {}).titre_produit) || b.nom;
  const ref = pid ? ' (CJ product ' + pid + ')' : '', refFr = pid ? ' (fiche CJ ' + pid + ')' : '';
  const mois = Math.max(0, Math.round(Number(o.commandes30) || 0)), vise = Math.ceil(mois * 1.5 / 10) * 10;
  const prix = r.variantes.length ? Math.min(...r.variantes.map((v) => Number(v.prix_usd) || Infinity)) : null;
  const marque = (b.marque || {}).nom || b.nom;
  // (le prix au volume : avec un vrai volume, on le dit ; sans, on demande les paliers sans promettre de commandes)
  const volume = mois >= 20 ? { id: 'volume', titre: 'Un meilleur prix au volume', pourquoi: 'Le prix d\'achat est la première ligne de ta marge. Avec ' + mois + ' commandes en 30 jours, demande un palier.',
    en: 'Hello, I sell "' + nomEn + '"' + ref + ' in France and I expect about ' + vise + ' orders per month. ' + (prix && isFinite(prix) ? 'The current price is ' + dollars(prix).replace(',', '.') + '. ' : '') + 'Could you offer a better unit price from ' + vise + ' units per month, and tell me the price for 100 and 300 units? Thank you.',
    fr: 'Bonjour, je vends « ' + nomFr + ' »' + refFr + ' en France et j\'attends environ ' + vise + ' commandes par mois. Pouvez-vous me faire un meilleur prix unitaire à partir de ' + vise + ' pièces par mois, et me dire le prix pour 100 et 300 pièces ? Merci.' }
    : { id: 'volume', titre: 'Les prix par palier', pourquoi: 'Pas encore de volume (' + mois + ' commande' + (mois > 1 ? 's' : '') + ' en 30 jours) : demande les paliers maintenant, sans promettre de commandes, et négocie quand tu passes 20 commandes par mois.',
      en: 'Hello, I am starting to sell "' + nomEn + '"' + ref + ' in France. ' + (prix && isFinite(prix) ? 'The current price is ' + dollars(prix).replace(',', '.') + '. ' : '') + 'What would your unit price be at 50, 100 and 300 units per month? Thank you.',
      fr: 'Bonjour, je commence à vendre « ' + nomFr + ' »' + refFr + ' en France. Quel serait votre prix unitaire à 50, 100 et 300 pièces par mois ? Merci.' };
  const ms = [
    volume,
    { id: 'emballage', titre: 'Un emballage neutre, puis à la marque', pourquoi: 'Un colis sans facture ni prix chinois, avec ta carte de remerciement : le client reconnaît ' + marque + ', pas un grossiste.',
      en: 'Hello, for my orders of "' + nomEn + '"' + ref + ', please ship in plain neutral packaging, without any invoice, price or supplier logo inside. Can you add our thank-you card in each parcel (we will send the design)? What would a custom box with our logo cost from 100 units, and how long would it take?',
      fr: 'Bonjour, pour mes commandes de « ' + nomFr + ' »' + refFr + ', merci d\'expédier dans un emballage neutre, sans facture, prix ni logo de fournisseur. Pouvez-vous ajouter notre carte de remerciement dans chaque colis (nous envoyons le visuel) ? Combien coûterait une boîte à notre logo à partir de 100 pièces, et en combien de temps ?' },
    { id: 'europe', titre: 'Du stock en Europe', pourquoi: 'Livré en 3 à 6 jours au lieu de 8 à 15 : moins de questions, moins d\'annulations, et une promesse plus forte sur la page.',
      en: 'Hello, can "' + nomEn + '"' + ref + ' be stocked in your Germany or France warehouse? What is the minimum quantity, the cost per unit to send stock there, and the delivery time to France from that warehouse?',
      fr: 'Bonjour, « ' + nomFr + ' »' + refFr + ' peut-il être stocké dans votre entrepôt d\'Allemagne ou de France ? Quelle quantité minimum, quel coût par pièce pour y envoyer le stock, et quel délai de livraison vers la France depuis cet entrepôt ?' },
    { id: 'photos', titre: 'De vraies photos et vidéos', pourquoi: 'Des images sans filigrane du vrai produit : pour la galerie, les pubs et les vidéos (Iris et Kenza partent d\'elles).',
      en: 'Hello, could you send real photos and a short video of "' + nomEn + '"' + ref + ' (unboxing and in use), without any watermark or text? We will use them on our product page. Thank you.',
      fr: 'Bonjour, pouvez-vous m\'envoyer de vraies photos et une courte vidéo de « ' + nomFr + ' »' + refFr + ' (déballage et en utilisation), sans filigrane ni texte ? Elles serviront sur notre page produit. Merci.' },
    { id: 'qualite', titre: 'Les délais et le contrôle qualité', pourquoi: 'Savoir quand le colis part, et faire vérifier chaque pièce avant l\'envoi : moins de réclamations.',
      en: 'Hello, what is the current processing time for "' + nomEn + '"' + ref + ' before shipping? Can you check each item before shipping (quality check) and send me a photo of the item and of the closed parcel for each order?',
      fr: 'Bonjour, quel est le délai de préparation actuel de « ' + nomFr + ' »' + refFr + ' avant l\'expédition ? Pouvez-vous vérifier chaque pièce avant l\'envoi (contrôle qualité) et m\'envoyer une photo du produit et du colis fermé pour chaque commande ?' }
  ];
  return { relie: !!r.pid, pid: pid || null, ou: 'Dans Mon CJ, ouvre le produit puis « Contact » (ou le chat de ton agent), colle le message en anglais.', messages: ms };
}

/* ── les échantillons ──
   Louis se fait livrer le produit pour le juger, le photographier, le filmer. Le prix d'abord (gratuit : le produit et
   le port le moins cher), la commande créée chez CJ sans rien payer, puis le paiement sur son clic, au montant exact que
   CJ demande. Chaque étape se reprend là où elle s'est arrêtée (le numéro de commande ne change pas). */
const ETATS_ECH = { creation: 'En création chez CJ', a_payer: 'À payer', paiement: 'Paiement en vérification', payee: 'Payé, en préparation', expediee: 'Expédié', livree: 'Livré', annulee: 'Annulé', erreur: 'Arrêté' };
const PAYES_CJ = new Set(['UNSHIPPED', 'PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED']);
function adresseNette(a) {
  a = X.obj(a);
  const t = (x, n) => court(String(x == null ? '' : x).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim(), n);
  const out = { nom: t(a.nom, 60), ligne1: t(a.ligne1, 200), ligne2: t(a.ligne2, 200), cp: t(a.cp, 12), ville: t(a.ville, 60), pays: String(a.pays || 'FR').toUpperCase().slice(0, 2), telephone: String(a.telephone || '').replace(/[^0-9+]/g, '').slice(0, 20) };
  const manque = [!out.nom && 'le nom', !out.ligne1 && 'l\'adresse', !out.cp && 'le code postal', !out.ville && 'la ville', !/^[A-Z]{2}$/.test(out.pays) && 'le pays', out.telephone.length < 8 && 'le téléphone'].filter(Boolean);
  return { adresse: out, manque };
}
// L'adresse proposée : celle du vendeur (ses mentions légales), que Louis peut changer. Les départements d'outre-mer
// ont leur propre code pays chez les transporteurs (97170 Petit-Bourg : GP).
const PAYS = { france: 'FR', belgique: 'BE', suisse: 'CH', luxembourg: 'LU', allemagne: 'DE', espagne: 'ES', italie: 'IT', 'pays-bas': 'NL', portugal: 'PT', guadeloupe: 'GP', martinique: 'MQ', guyane: 'GF', 'la réunion': 'RE', reunion: 'RE', mayotte: 'YT', canada: 'CA' };
const DOM = { 971: 'GP', 972: 'MQ', 973: 'GF', 974: 'RE', 976: 'YT' };
function codePays(pays, cp) {
  const p = String(pays || '').trim();
  let code = /^[A-Za-z]{2}$/.test(p) ? p.toUpperCase() : PAYS[p.toLowerCase()] || (p ? '' : 'FR');
  if (code === 'FR' && DOM[String(cp || '').slice(0, 3)]) code = DOM[String(cp).slice(0, 3)];
  return code;
}
async function adresseVendeur(db, c, vendeur) {
  const v = vendeur || await require('../publication').vendeurDe(db, c).catch(() => ({})) || {};
  return { nom: [v.prenom, v.nom].filter(Boolean).join(' ') || v.entreprise || '', ligne1: v.adresse || '', ligne2: '', cp: v.cp || '', ville: v.ville || '', pays: codePays(v.pays, v.cp), telephone: v.telephone || '' };
}
async function devisEchantillon(db, c, b, e) {
  e = e || {};
  if (!CJ.branche(c)) throw new Refus('Branche d\'abord ta clé CJ (Réglages du Comptoir).');
  const AP = require('./appro');
  const r = AP.reglageDe(b);
  if (!r.pid) throw new Refus('Relie d\'abord le produit à sa fiche chez CJ (plus haut dans cet onglet).');
  const v = r.variantes.find((x) => x.vid === String(e.vid || '')) || (r.variantes.length === 1 ? r.variantes[0] : null);
  if (!v) throw new Refus('Choisis la variante à recevoir.');
  const quantite = Math.max(1, Math.min(3, Math.round(Number(e.quantite) || 1)));
  const { adresse, manque } = adresseNette(e.adresse);
  if (manque.length) throw new Refus('Il manque ' + manque.join(', ') + ' dans l\'adresse de livraison.');
  // (l'entrepôt de la boutique d'abord ; s'il ne livre pas cette adresse, les autres entrepôts où la variante est en stock,
  // le moins cher qui livre : un entrepôt allemand ne livre pas forcément la Guadeloupe, la Chine si)
  const prefere = r.depuis !== 'CN' && (v.pays || []).indexOf(r.depuis) >= 0 ? r.depuis : 'CN';
  const essais = Array.from(new Set([prefere].concat((v.pays || []).filter((x) => /^[A-Z]{2}$/.test(x)), ['CN']))).slice(0, 4);
  let choix = null;
  for (const d of essais) {
    const opts = await CJ.port(db, c, [{ vid: v.vid, quantity: quantite }], d, adresse.pays).catch((x) => { if (x && (x.code === 'cle' || x.code === 'jeton')) throw x; return []; });
    if (!opts.length) continue;
    if (d === prefere) { choix = { d, t: opts[0] }; break; }
    if (!choix || opts[0].prix_usd < choix.t.prix_usd) choix = { d, t: opts[0] };
  }
  if (!choix) throw new Refus('CJ ne livre pas ce produit vers ' + (CJ.paysEn(adresse.pays) || adresse.pays) + ' (essayé depuis ' + essais.join(', ') + ') : choisis une autre adresse.');
  const depuis = choix.d, t = choix.t;
  const prix = Number(v.prix_usd);
  if (!(prix > 0)) throw new Refus('CJ ne donne pas le prix de cette variante : relis la fiche (plus haut) puis recommence.');
  const produits = r2(prix * quantite);
  const total = r2(produits + t.prix_usd);
  const taux = await E.usdEnEur(db);
  return { vid: v.vid, variante: v.nom, quantite, adresse, depuis, logistique: t.nom, delai: t.delai || null, produits_usd: produits, port_usd: r2(t.prix_usd), total_usd: total, total_eur: r2(total * taux), taux, ioss: AP.iossPour(depuis, r, adresse.pays) || null };
}
// (un seul écrivain par échantillon)
async function changerEch(db, id, f) {
  const R = require('../../runtime');
  const jeton = require('crypto').randomBytes(8).toString('hex');
  for (let k = 0; k < 16; k++) { if (await R.verrouiller(db, 'comptoir:echantillon:' + id, 240, jeton)) break; if (k === 15) throw new Refus('Cet échantillon est déjà en train d\'être traité : réessaie dans un instant.', 'occupe'); await new Promise((ok) => setTimeout(ok, 250)); }
  try {
    const x = await db.one('hq_comptoir_echantillons', { eq: { id } });
    if (!x) throw new Refus('Échantillon introuvable.');
    return await f(x, async (patch, quoi) => {
      const p = Object.assign({ updated_at: iso() }, patch);
      if (quoi) p.journal = [{ le: iso(), quoi }].concat(x.journal || []).slice(0, 20);
      await db.update('hq_comptoir_echantillons', p, { eq: { id } });
      Object.assign(x, p);
      return x;
    });
  } finally { await R.deverrouiller(db, 'comptoir:echantillon:' + id, jeton).catch(() => null); }
}
async function commanderEchantillon(db, c, b, e) {
  e = e || {};
  const d = await devisEchantillon(db, c, b, e);
  // le prix a bougé depuis que Louis l'a vu : on le lui redit, rien n'est créé
  if (!(Math.abs(Number(e.total_usd) - d.total_usd) <= 0.01)) throw new Refus('Le prix a changé : ' + dollars(d.total_usd) + ' (produit et port). Vérifie, puis recommence.', 'prix');
  const row = (await db.insert('hq_comptoir_echantillons', { createur_id: c.id, boutique_id: b.id, etat: 'creation', adresse: d.adresse, lignes: [{ vid: d.vid, nom: d.variante, quantite: d.quantite }], devis: d, cj: {}, journal: [{ le: iso(), quoi: 'Devis accepté : ' + dollars(d.total_usd) }] }))[0];
  return poursuivre(db, c, row);
}
// Créer, mettre au panier, confirmer, générer le paiement : chaque étape faite est gardée, la suite reprend après elle
async function poursuivre(db, c, ech) {
  const AP = require('./appro');
  return changerEch(db, ech.id, async (x, poser) => {
    if (['creation', 'erreur'].indexOf(x.etat) < 0) return x;
    const d = X.obj(x.devis), a = X.obj(x.adresse), cj = Object.assign({}, X.obj(x.cj));
    try {
      if (!cj.orderId) {
        cj.numero = cj.numero || 'ECH' + (x.boutique_id || 0) + '-' + x.id;
        const b = x.boutique_id ? await db.one('hq_boutiques', { eq: { id: x.boutique_id } }).catch(() => null) : null;
        const r = AP.reglageDe(b);
        const cr = await CJ.creerCommande(db, c, { numero: cj.numero, pays: a.pays, ville: a.ville, cp: a.cp, nom: a.nom, ligne1: a.ligne1, ligne2: a.ligne2, telephone: a.telephone,
          logistique: d.logistique, depuis: d.depuis || 'CN', lignes: X.tableau(x.lignes).map((l) => ({ vid: l.vid, quantite: l.quantite })), ioss: d.ioss ? { type: d.ioss, numero: r.ioss_numero } : null });
        if (!cr.orderId) throw new Refus('CJ n\'a pas rendu de numéro de commande.');
        Object.assign(cj, { orderId: cr.orderId, statut: cr.statut, montant_usd: cr.montant_usd, cree_le: iso() });
        await poser({ cj, erreur: null }, 'Commande créée chez CJ (' + cj.numero + ')');
        if (cr.intercepte.length) throw new Refus('CJ retient la commande : ' + cr.intercepte.join(' ; '), 'intercepte');
      }
      if (!cj.code) { const v = await CJ.detailCommande(db, c, cj.numero).catch(() => null); cj.code = (v && v.code) || cj.orderId; }
      if (!cj.envoi) {
        const p = await CJ.auPanier(db, c, [cj.code]);
        if (p.refus.length) throw new Refus('CJ refuse la mise au panier : ' + p.refus.join(' ; '), 'intercepte');
        const cf = await CJ.confirmerPanier(db, c, [cj.code]);
        if (!cf.ok) throw new Refus('CJ ne confirme pas la commande' + (cf.refus.length ? ' : ' + cf.refus.join(' ; ') : ' (résultat ' + cf.resultat + ').'), 'intercepte');
        cj.envoi = cf.envoi;
        await poser({ cj }, null);
      }
      let g = null;
      for (let k = 0; k < 3; k++) { g = await CJ.genererPaiement(db, c, cj.envoi); if (g.ok || [5, 9].indexOf(g.resultat) < 0) break; }
      if (!g.ok) throw new Refus('CJ ne génère pas le paiement' + (g.refus.length ? ' : ' + g.refus.join(' ; ') : ' (résultat ' + g.resultat + ').'), 'intercepte');
      Object.assign(cj, { paiement: g.paiement, montant_usd: g.montant_usd != null ? g.montant_usd : cj.montant_usd, paiement_le: iso() });
      return poser({ etat: 'a_payer', cj, erreur: null }, 'Prêt à payer chez CJ : ' + dollars(cj.montant_usd));
    } catch (y) {
      await poser({ etat: 'erreur', cj, erreur: court(y.message, 240) }, 'Arrêté : ' + court(y.message, 160));
      throw y;
    }
  });
}
// LE paiement : sur le clic de Louis, au montant qu'il a sous les yeux (jamais rejoué à l'aveugle)
async function payerEchantillon(db, c, ech, montantVu) {
  return changerEch(db, ech.id, async (x, poser) => {
    const cj = Object.assign({}, X.obj(x.cj));
    if (x.etat !== 'a_payer' || !cj.envoi || !cj.paiement) throw new Refus('Cet échantillon n\'est pas à payer.');
    let montant = Number(cj.montant_usd);
    if (!(montant > 0)) throw new Refus('CJ n\'a pas donné le montant : reprends la commande.');
    if (!(Math.abs(Number(montantVu) - montant) <= 0.004)) throw new Refus('Le montant a changé : CJ demande ' + dollars(montant) + '. Vérifie et confirme.', 'montant');
    // un paiement généré vaut 24 heures chez CJ : passé 23 heures, on le régénère et on redemande le montant s'il bouge
    if (Date.now() - Date.parse(cj.paiement_le || 0) > 23 * 3600000) {
      const g = await CJ.genererPaiement(db, c, cj.envoi);
      if (!g.ok) throw new Refus('CJ ne régénère pas le paiement (résultat ' + g.resultat + ') : réessaie plus tard.');
      Object.assign(cj, { paiement: g.paiement, montant_usd: g.montant_usd != null ? g.montant_usd : montant, paiement_le: iso() });
      await poser({ cj }, null);
      if (Math.abs(Number(cj.montant_usd) - montant) > 0.004) throw new Refus('Le paiement a été régénéré : CJ demande ' + dollars(Number(cj.montant_usd)) + '. Vérifie et confirme.', 'montant');
      montant = Number(cj.montant_usd);
    }
    const s = await CJ.solde(db, c).catch(() => null);
    if (s && s.usd != null && s.usd + 0.004 < montant) throw new Refus('Solde CJ insuffisant : ' + dollars(s.usd) + ' pour ' + dollars(montant) + '. Recharge ton portefeuille CJ, puis reviens payer.', 'solde');
    // l'état « paiement » est écrit AVANT l'appel : si la réponse se perd, on sait qu'un paiement a pu partir
    await poser({ etat: 'paiement', cj: Object.assign({}, cj, { paiement_tente_le: iso() }) }, null);
    try { await CJ.payer(db, c, cj.envoi, cj.paiement); }
    catch (y) {
      if (y.code === 'solde' || y.code === 'paiement_restreint' || y.code === 'limite') { await poser({ etat: 'a_payer', erreur: court(y.message, 200) }, null); throw new Refus(y.code === 'solde' ? 'Solde CJ insuffisant : recharge ton portefeuille CJ, puis reviens payer.' : y.message, y.code); }
      const v = await CJ.detailCommande(db, c, cj.numero || cj.orderId).catch(() => null);
      if (v && PAYES_CJ.has(v.statut)) return poser({ etat: 'payee', erreur: null, cj: Object.assign({}, cj, { paye_le: iso(), statut: v.statut }) }, 'Payé chez CJ : ' + dollars(montant) + ' (confirmé après relecture)');
      if (v && v.statut === 'UNPAID') { await poser({ etat: 'a_payer', erreur: 'Le paiement n\'est pas passé : rien n\'a été débité.' }, null); throw new Refus('Le paiement n\'est pas passé : rien n\'a été débité. ' + court(y.message, 140)); }
      await poser({ erreur: 'Réponse de CJ perdue pendant le paiement : la tour relit la commande avant toute autre tentative.' }, null);
      throw new Refus('La réponse de CJ s\'est perdue pendant le paiement. Rien n\'est rejoué : la tour relit la commande dans quelques minutes.', 'incertain');
    }
    return poser({ etat: 'payee', erreur: null, cj: Object.assign({}, cj, { paye_le: iso(), statut: 'UNSHIPPED' }) }, 'Payé chez CJ : ' + dollars(montant));
  });
}
async function annulerEchantillon(db, c, ech) {
  return changerEch(db, ech.id, async (x, poser) => {
    if (['creation', 'a_payer', 'erreur'].indexOf(x.etat) < 0) throw new Refus(x.etat === 'paiement' ? 'Un paiement est en vérification : attends son issue.' : 'Un échantillon payé ne s\'annule pas ici : écris à CJ depuis Mon CJ.');
    const cj = X.obj(x.cj);
    // une commande pas encore payée se supprime chez CJ ; si CJ refuse (déjà confirmée), elle reste impayée et CJ la ferme seul
    if (cj.orderId) await CJ.supprimerCommande(db, c, cj.orderId).catch(() => null);
    return poser({ etat: 'annulee', erreur: null }, 'Annulé par Louis');
  });
}
// Le suivi chez CJ (et l'issue d'un paiement dont la réponse s'est perdue)
async function suivreEchantillon(db, c, ech) {
  return changerEch(db, ech.id, async (x, poser) => {
    const cj = Object.assign({}, X.obj(x.cj));
    if (!cj.orderId) return x;
    const v = await CJ.detailCommande(db, c, cj.numero || cj.orderId);
    cj.vu_le = iso();
    if (v.statut) cj.statut = v.statut;
    if (v.suivi) Object.assign(cj, { suivi: v.suivi, transporteur: v.transporteur || null, suivi_url: v.suivi_url || null });
    let etat = x.etat;
    if (x.etat === 'paiement') etat = PAYES_CJ.has(v.statut) ? 'payee' : (v.statut === 'UNPAID' || v.statut === 'IN_CART' || v.statut === 'CREATED') ? 'a_payer' : 'paiement';
    if (['payee', 'expediee'].indexOf(etat) >= 0) etat = v.statut === 'DELIVERED' ? 'livree' : (v.suivi || v.statut === 'SHIPPED') ? 'expediee' : etat;
    if (v.statut === 'CANCELLED' || v.statut === 'TRASH') etat = 'annulee';
    if (etat === x.etat) return poser({ cj }, null);
    const quoi = etat === 'a_payer' ? 'Le paiement n\'était pas passé : rien n\'a été débité' : etat === 'payee' ? 'Payé chez CJ : ' + dollars(cj.montant_usd) + ' (confirmé après relecture)' : ETATS_ECH[etat] + (v.suivi ? ' (suivi ' + v.suivi + ')' : '');
    return poser({ etat, cj, erreur: etat === 'a_payer' ? 'Le paiement n\'était pas passé : rien n\'a été débité.' : null }, quoi);
  });
}
function echantillonPublic(x) {
  const cj = X.obj(x.cj), d = X.obj(x.devis);
  return { id: x.id, boutique_id: x.boutique_id, etat: x.etat, etat_nom: ETATS_ECH[x.etat] || x.etat, adresse: x.adresse, lignes: x.lignes, erreur: x.erreur || null,
    devis: x.devis ? { total_usd: d.total_usd, total_eur: d.total_eur, produits_usd: d.produits_usd, port_usd: d.port_usd, logistique: d.logistique, delai: d.delai, depuis: d.depuis } : null,
    cj: { numero: cj.numero || null, montant_usd: cj.montant_usd != null ? cj.montant_usd : null, suivi: cj.suivi || null, suivi_url: cj.suivi_url || null, transporteur: cj.transporteur || null, statut: cj.statut || null, paye_le: cj.paye_le || null },
    journal: X.tableau(x.journal).slice(0, 8), created_at: x.created_at };
}
async function echantillonsDe(db, c, b) {
  const xs = await db.select('hq_comptoir_echantillons', { eq: { createur_id: c.id, boutique_id: b.id }, order: ['id.desc'], limit: 10 }).catch(() => []);
  return xs.map(echantillonPublic);
}

// Ce que l'onglet Fournisseur montre : les messages à écrire (avec les ventes des 30 derniers jours), les échantillons,
// l'adresse proposée pour le prochain
const VENDUES = ['payee', 'preparation', 'expediee', 'livree'];
async function ventes30(db, b) {
  const cmds = await db.select('hq_commandes', { eq: { boutique_id: b.maison_id || b.id }, gte: { created_at: new Date(Date.now() - 30 * 86400000).toISOString() }, in: { statut: VENDUES }, select: 'id,lignes,test', limit: 1000 }).catch(() => []);
  return cmds.filter((x) => x.test !== true && (!b.maison_id || X.tableau(x.lignes).some((l) => Number(l.boutique_id) === Number(b.id)))).length;
}
async function vueBoutique(db, c, b, vendeur) {
  return { messages: messages(b, { commandes30: await ventes30(db, b) }), echantillons: await echantillonsDe(db, c, b), adresse: await adresseVendeur(db, c, vendeur), problemes: Object.keys(PROBLEMES).map((k) => ({ id: k, nom: PROBLEMES[k].nom })) };
}

/* ── le passage régulier : les réclamations ouvertes (toutes les deux heures), les échantillons en route ── */
async function tick(db, fin) {
  const out = { reclamations: 0, nouvelles: 0, echantillons: 0 };
  const AP = require('./appro');
  const comptes = new Map();
  const compteDe = async (id) => { if (!comptes.has(id)) comptes.set(id, await db.one('hq_createurs', { eq: { id } }).catch(() => null)); return comptes.get(id); };
  // les réclamations ouvertes, relues toutes les deux heures (le support de CJ répond en un à trois jours)
  const ouvertes = (await db.select('hq_commandes', { eq: { 'reclamation->>etat': OUVERTE }, order: ['updated_at.asc'], limit: 60 }).catch(() => []))
    .filter((x) => Date.now() - Date.parse((x.reclamation || {}).vu_le || 0) > 2 * 3600000);
  for (const cmd of ouvertes.slice(0, 8)) {
    if (Date.now() > fin - 30000) break;
    const c = await compteDe(cmd.createur_id);
    if (!c || c.statut !== 'active' || !CJ.branche(c)) continue;
    try {
      const s = await suivre(db, c, cmd); out.reclamations++;
      if (s.nouveaux || s.fini) {
        out.nouvelles++;
        const b = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } }).catch(() => null);
        const r = s.cmd.reclamation || {}, cj = r.cj || {};
        const dernier = X.tableau(r.fil).filter((m) => m.de === 'cj').slice(-1)[0];
        const texte = s.fini ? 'La réclamation de la commande ' + cmd.numero + ' est ' + (s.fini === 'annulee' ? 'annulée' : 'tranchée par CJ : ' + (cj.issue === 'remboursement' ? 'remboursement de ' + dollars(cj.rembourse_usd) + ' sur ton solde CJ' : cj.issue === 'renvoi' ? 'un nouveau colis part' + (cj.renvoi_commande ? ' (' + cj.renvoi_commande + ')' : '') : 'refusée')) + '.' + (pourLeClient(s.cmd) ? '\n\nLe message pour le client est prêt dans la commande.' : '')
          : 'Le support de CJ a répondu sur la réclamation de la commande ' + cmd.numero + (dernier && dernier.texte ? ' :\n\n« ' + court(dernier.texte, 600) + ' »' : '.');
        if (b) await AP.alerter(db, c, b, 'reclamation:' + cmd.id + ':' + (s.fini || (dernier && dernier.id) || ''), 'Sami : ' + (s.fini ? 'réclamation tranchée' : 'CJ a répondu') + ' (' + cmd.numero + ')', texte).catch(() => null);
      }
    } catch (x) { if (x && (x.code === 'cle' || x.code === 'jeton' || x.code === 'limite')) break; }
  }
  const enRoute = (await db.select('hq_comptoir_echantillons', { in: { etat: ['paiement', 'payee', 'expediee'] }, order: ['updated_at.asc'], limit: 50 }).catch(() => []))
    .filter((x) => Date.now() - Date.parse((x.cj || {}).vu_le || 0) > (x.etat === 'paiement' ? 4 : 45) * 60000);
  for (const ech of enRoute.slice(0, 6)) {
    if (Date.now() > fin - 20000) break;
    const c = await compteDe(ech.createur_id);
    if (!c || c.statut !== 'active' || !CJ.branche(c)) continue;
    try { await suivreEchantillon(db, c, ech); out.echantillons++; } catch (x) { if (x && (x.code === 'cle' || x.code === 'jeton' || x.code === 'limite')) break; }
  }
  return out;
}

module.exports = { nomCourt, Refus, PROBLEMES, OUVERTE, brouillon, possible, preparer, ouvrir, suivre, repondre, annuler, pourLeClient, publique, marquerLu, messages, ETATS_ECH, adresseNette, adresseVendeur, devisEchantillon, commanderEchantillon, poursuivre, payerEchantillon, annulerEchantillon, suivreEchantillon, echantillonPublic, echantillonsDe, ventes30, vueBoutique, tick };
