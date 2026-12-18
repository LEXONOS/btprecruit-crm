'use strict';
// Les factures. Une vente à distance à un particulier demande une facture : chaque commande payée reçoit la sienne,
// numérotée dans une suite chronologique et continue (FW2026-0001, FW2026-0002...), et chaque remboursement parti chez
// Stripe reçoit son avoir (AW2026-0001...). C'est une série à part, propre aux ventes en ligne (« W » comme web) : elle
// ne se mélange pas avec les factures que le vendeur émet ailleurs pour ses autres activités.
// Le contenu d'une pièce est figé le jour où elle est émise (le vendeur, le
// client, les lignes, les montants, les mentions) : ce qui change ensuite dans le Comptoir ne la change pas.
// Le client la télécharge par un lien personnel (email de confirmation, page de suivi) ; Louis depuis la commande.
// Les mentions viennent des fiches « Tout savoir sur la facturation » et « Documents commerciaux d'une
// micro-entreprise » de entreprendre.service-public.gouv.fr, relues le 18 décembre 2026. Ce n'est pas un conseil
// juridique ni comptable : le modèle est à faire relire par un comptable.
const crypto = require('crypto');
const K = require('./index');
const X = require('./equipe/commun');
const PDF = require('./pdf');
const LEGAL = require('./vitrine/legal');

const TABLE = 'hq_comptoir_factures';
const PAR_LIASSE = 1000;         // pièces par fichier de liasse (1,4 ko la page compressée ; une réponse du serveur ne dépasse pas 4,5 Mo)
const PAR_PASSAGE = 60;          // pièces émises par compte et par passage (le reste au passage suivant)
const PREFIXE = { facture: 'FW', avoir: 'AW' };
const TVA = 0.2;
const PARIS = 'Europe/Paris';
const iso = () => new Date().toISOString();
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const eur = (n) => r2(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' €';
// Les dates d'une pièce se lisent dans le fuseau du compte (celui des registres), figé dans la pièce le jour où elle est émise
const fuseauOk = (f) => { try { new Date().toLocaleDateString('sv-SE', { timeZone: f }); return f; } catch (e) { return PARIS; } };
const fuseauDe = (c) => fuseauOk((require('../createurs').reglagesDe(c) || {}).fuseau || PARIS);
const dateFr = (d, f) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: fuseauOk(f || PARIS) });
const jourDe = (d, f) => new Date(d).toLocaleDateString('sv-SE', { timeZone: fuseauOk(f || PARIS) });
const anneeDe = (d, f) => Number(jourDe(d, f).slice(0, 4));
const numeroDe = (type, annee, rang) => PREFIXE[type] + annee + '-' + String(rang).padStart(4, '0');
// « FR » devient « France » (le code du pays tel que Stripe le donne, écrit en toutes lettres sur la pièce)
const paysFr = (code) => { const c = String(code || '').trim(); if (!/^[A-Za-z]{2}$/.test(c)) return c; try { return new Intl.DisplayNames(['fr'], { type: 'region' }).of(c.toUpperCase()) || c; } catch (e) { return c; } };

/* ── ce qu'il faut pour émettre : un vendeur identifié ── */
// (une facture sans nom, sans adresse ou sans SIRET ne vaut rien : on n'émet pas tant que l'identité est incomplète)
function manques(vendeurBrut) { return LEGAL.manques(vendeurBrut).filter((x) => !/email/.test(x)); }

/* ── le contenu figé d'une pièce ── */
function contenuFacture(b, cmd, vendeurBrut, fuseau) {
  const v = LEGAL.vendeur(vendeurBrut || {}), cl = X.obj(cmd.client), ad = X.obj(cl.adresse), r = K.reglagesDe(b || {});
  const lignes = X.tableau(cmd.lignes).map((l) => ({ designation: court(l.produit, 120) + (l.detail ? ' (' + court(l.detail, 100) + ')' : ''), quantite: Math.max(1, Math.round(Number(l.quantite) || 1)), pu: r2(Number(l.prix_unitaire != null ? l.prix_unitaire : (Number(l.total) || 0) / Math.max(1, Number(l.quantite) || 1))), total: r2(l.total) }));
  const total = r2(cmd.montant), livraison = r2(cmd.livraison);
  return {
    vendeur: { nom: v.nomLegal, commercial: v.commercial || null, adresse: v.adresse, siret: v.siret, email: v.email || null, franchise: v.franchise !== false, tva_numero: court((vendeurBrut || {}).tva_numero, 20) || null },
    boutique: court((b && ((b.marque || {}).nom || b.nom)) || '', 80),
    client: { nom: court(cl.nom, 100) || 'Client', email: court(cl.email, 120) || null, adresse: [ad.ligne1, ad.ligne2, [ad.cp, ad.ville].filter(Boolean).join(' '), paysFr(ad.pays)].map((x) => court(x, 100)).filter(Boolean) },
    commande: cmd.numero, vente_le: cmd.created_at, lignes, livraison, total, devise: 'EUR', paiement: 'carte bancaire (Stripe)', retours_jours: r.retours_jours || 14, fuseau: fuseauOk(fuseau || PARIS)
  };
}
function contenuAvoir(facture, cmd, rb) {
  const f = X.obj(facture.contenu);
  return { vendeur: f.vendeur, boutique: f.boutique, client: f.client, commande: cmd.numero, fuseau: f.fuseau || PARIS, facture: { numero: facture.numero, emise_le: facture.emise_le }, rembourse_le: rb.le, lignes: [{ designation: 'Remboursement sur la facture ' + facture.numero + ' (commande ' + cmd.numero + ')', quantite: 1, pu: -r2(rb.centimes / 100), total: -r2(rb.centimes / 100) }], livraison: 0, total: -r2(rb.centimes / 100), devise: 'EUR', paiement: 'le moyen de paiement d\'origine (Stripe)' };
}

/* ── la suite des numéros : chronologique et continue, par compte, par type et par année ── */
async function emettre(db, c, piece) {
  const annee = anneeDe(Date.now(), fuseauDe(c));
  for (let essai = 0; essai < 3; essai++) {
    const dernier = (await db.select(TABLE, { eq: { createur_id: c.id, type: piece.type, annee }, order: ['rang.desc'], limit: 1, select: 'rang' }))[0];
    const rang = ((dernier && Number(dernier.rang)) || 0) + 1, numero = numeroDe(piece.type, annee, rang);
    try {
      return (await db.insert(TABLE, { createur_id: c.id, boutique_id: piece.boutique_id || null, commande_id: piece.commande_id, type: piece.type, annee, rang, numero, cle: c.id + ':' + piece.type + ':' + annee + ':' + rang, source: piece.source, emise_le: iso(), montant: r2(piece.contenu.total), contenu: piece.contenu }))[0];
    } catch (e) {
      if (!/doublon|duplicate|unique|23505/i.test(String(e.message))) throw e;
      // la même pièce a déjà été émise (même commande, même remboursement) : on la rend ; sinon le numéro vient d'être pris, on reprend
      const deja = await db.one(TABLE, { eq: { source: piece.source } }).catch(() => null);
      if (deja) return deja;
    }
  }
  throw new Error('numéro de pièce indisponible');
}
// Sous un verrou par compte : chaque commande payée sans facture reçoit la sienne, de la plus ancienne à la plus
// récente ; puis chaque remboursement parti reçoit son avoir. Rien pour une commande d'essai.
async function numeroter(db, c, opts) {
  opts = opts || {};
  const out = { factures: 0, avoirs: 0 };
  const R = require('../runtime'), PUB = require('./publication');
  const vendeur = await PUB.vendeurDe(db, c).catch(() => null);
  const m = manques(vendeur);
  if (m.length) { out.manque = m; return out; }
  const jeton = crypto.randomBytes(8).toString('hex'), verrou = 'comptoir:factures:' + c.id;
  if (!(await R.verrouiller(db, verrou, 150, jeton))) { out.occupe = true; return out; }
  try {
    const pieces = await db.select(TABLE, { eq: { createur_id: c.id }, select: 'id,type,numero,emise_le,commande_id,source,contenu', limit: 20000 });
    const parCommande = new Map(pieces.filter((x) => x.type === 'facture').map((x) => [x.commande_id, x])), sources = new Set(pieces.map((x) => x.source));
    const cmds = (await db.select('hq_commandes', { eq: { createur_id: c.id }, order: ['created_at.asc', 'id.asc'], limit: 20000 })).filter((x) => x.test !== true);
    const boutiques = new Map();
    const boutiqueDe = async (id) => { if (!boutiques.has(id)) boutiques.set(id, await db.one('hq_boutiques', { eq: { id } }).catch(() => null)); return boutiques.get(id); };
    const max = opts.max || PAR_PASSAGE;
    for (const cmd of cmds) {
      if (out.factures + out.avoirs >= max) { out.reste = true; break; }
      if (parCommande.has(cmd.id)) continue;
      const b = await boutiqueDe(cmd.boutique_id);
      const p = await emettre(db, c, { type: 'facture', boutique_id: b ? b.id : null, commande_id: cmd.id, source: 'c:' + cmd.id, contenu: contenuFacture(b, cmd, vendeur, fuseauDe(c)) });
      parCommande.set(cmd.id, p); sources.add(p.source); out.factures++;
    }
    // les avoirs : un par remboursement parti chez Stripe, une fois la facture émise
    for (const cmd of cmds) {
      if (out.factures + out.avoirs >= max) { out.reste = true; break; }
      const f = parCommande.get(cmd.id);
      if (!f) continue;
      for (const rb of X.tableau(X.obj(cmd.remboursement).liste)) {
        if (!rb || rb.statut !== 'succeeded' || !rb.id || !(Number(rb.centimes) > 0) || sources.has('r:' + rb.id)) continue;
        const p = await emettre(db, c, { type: 'avoir', boutique_id: cmd.boutique_id, commande_id: cmd.id, source: 'r:' + rb.id, contenu: contenuAvoir(f, cmd, rb) });
        sources.add(p.source); out.avoirs++;
      }
    }
  } finally { await R.deverrouiller(db, verrou, jeton); }
  return out;
}

/* ── le lien personnel du client ── */
function jeton(p) { return crypto.createHmac('sha256', require('../createurs/secret').cle('facture')).update(p.id + ':' + p.cle).digest('hex').slice(0, 32); }
function lienDe(tour, p) { return tour.replace(/\/$/, '') + '?op=facture&f=' + p.id + '.' + jeton(p); }
async function parLien(db, f) {
  const m = /^(\d{1,12})\.([0-9a-f]{32})$/.exec(String(f || ''));
  if (!m) return null;
  const p = await db.one(TABLE, { eq: { id: Number(m[1]) } }).catch(() => null);
  if (!p) return null;
  const a = Buffer.from(jeton(p)), b2 = Buffer.from(m[2]);
  return a.length === b2.length && crypto.timingSafeEqual(a, b2) ? p : null;
}
async function deCommande(db, cmd) { return (await db.select(TABLE, { eq: { commande_id: cmd.id }, order: ['id.asc'], limit: 50 }).catch(() => [])); }
// Les pièces d'une commande, pour la page (le numéro, la date, le montant, le lien)
function vuePiece(p, tour) { return { id: p.id, type: p.type, numero: p.numero, emise_le: p.emise_le, montant: Number(p.montant), lien: tour ? lienDe(tour, p) : null }; }

/* ── le PDF ── */
function mentions(c, type) {
  const v = c.vendeur || {}, out = [];
  if (type === 'avoir') {
    out.push('Avoir sur la facture ' + c.facture.numero + ' du ' + dateFr(c.facture.emise_le, c.fuseau) + '. Montant remboursé le ' + dateFr(c.rembourse_le, c.fuseau) + ' sur ' + c.paiement + '.');
  } else {
    out.push('Facture acquittée : payée le ' + dateFr(c.vente_le, c.fuseau) + ' par ' + c.paiement + '. Escompte pour paiement anticipé : néant. Pénalités de retard : sans objet (paiement comptant à la commande).');
    out.push('Garantie légale de conformité : 2 ans à compter de la délivrance du bien (articles L. 217-3 et suivants du code de la consommation). ' + (Number(c.retours_jours) > 14 ? 'Retours : ' + c.retours_jours + ' jours après la réception pour changer d\'avis (le droit de rétractation légal est de 14 jours).' : 'Droit de rétractation : 14 jours après la réception.'));
  }
  if (v.franchise) out.push(LEGAL.FRANCHISE + '.');
  return out;
}
function pageDe(p) {
  const c = X.obj(p.contenu), v = X.obj(c.vendeur), cl = X.obj(c.client), avoir = p.type === 'avoir';
  const pg = PDF.page(), G = 48, D = PDF.LARGEUR - 48, gris = '#666666', encre = '#111111';
  // l'en-tête : la boutique et le vendeur à gauche, la pièce à droite
  pg.texte(G, 64, c.boutique || v.commercial || v.nom, { taille: 18, gras: true });
  let y = 84;
  for (const l of [v.nom, v.adresse, v.siret ? 'SIRET ' + v.siret : null, v.email, !v.franchise && v.tva_numero ? 'TVA ' + v.tva_numero : null].filter(Boolean)) y = pg.paragraphe(G, y, l, 250, { taille: 9, couleur: gris, lignes: 2 });
  pg.texte(D, 66, avoir ? 'AVOIR' : 'FACTURE', { taille: 20, gras: true, aligne: 'droite' });
  pg.texte(D, 86, 'N° ' + p.numero, { taille: 11, gras: true, aligne: 'droite' });
  pg.texte(D, 102, (avoir ? 'Émis le ' : 'Émise le ') + dateFr(p.emise_le, c.fuseau), { taille: 9.5, couleur: gris, aligne: 'droite' });
  pg.texte(D, 116, avoir ? 'Sur la facture ' + c.facture.numero : 'Date de la vente : ' + dateFr(c.vente_le, c.fuseau), { taille: 9.5, couleur: gris, aligne: 'droite' });
  pg.texte(D, 130, 'Commande ' + c.commande, { taille: 9.5, couleur: gris, aligne: 'droite' });
  // le client
  y = Math.max(y, 150) + 22;
  pg.texte(G, y, avoir ? 'Avoir établi pour' : 'Facturé à', { taille: 8.5, gras: true, couleur: gris });
  y += 15;
  pg.texte(G, y, cl.nom || 'Client', { taille: 11, gras: true });
  y += 14;
  for (const l of X.tableau(cl.adresse).slice(0, 4)) { pg.texte(G, y, l, { taille: 10 }); y += 13.5; }
  // le tableau : désignation, quantité, prix unitaire, total
  y += 22;
  const colQ = D - 190, colP = D - 100, htOuTtc = v.franchise ? '' : ' TTC';
  pg.aplat(G, y - 13, D - G, 22, '#f1f1ee');
  pg.texte(G + 8, y + 1, 'Désignation', { taille: 8.5, gras: true, couleur: gris });
  pg.texte(colQ, y + 1, 'Quantité', { taille: 8.5, gras: true, couleur: gris, aligne: 'droite' });
  pg.texte(colP, y + 1, 'Prix unitaire' + htOuTtc, { taille: 8.5, gras: true, couleur: gris, aligne: 'droite' });
  pg.texte(D - 8, y + 1, 'Total' + htOuTtc, { taille: 8.5, gras: true, couleur: gris, aligne: 'droite' });
  y += 26;
  const lignes = X.tableau(c.lignes).slice(0, 14).concat(!avoir ? [{ designation: 'Livraison', quantite: 1, pu: c.livraison, total: c.livraison, offerte: !(c.livraison > 0) }] : []);
  for (const l of lignes) {
    const bas = pg.paragraphe(G + 8, y, l.designation, colQ - G - 70, { taille: 10, lignes: 3 });
    if (l.designation !== 'Livraison') pg.texte(colQ, y, String(l.quantite), { taille: 10, aligne: 'droite' });
    pg.texte(colP, y, l.offerte ? '' : eur(l.pu), { taille: 10, aligne: 'droite' });
    pg.texte(D - 8, y, l.offerte ? 'Offerte' : eur(l.total), { taille: 10, aligne: 'droite' });
    y = bas + 6;
    pg.trait(G, y - 8, D, y - 8, { couleur: '#e3e3df' });
    y += 8;
  }
  // les totaux
  y += 6;
  const ttc = r2(c.total), ht = v.franchise ? ttc : r2(ttc / (1 + TVA)), tva = r2(ttc - ht);
  const ligneTotal = (nom, valeur, fort) => { pg.texte(colP, y, nom, { taille: fort ? 11 : 10, gras: !!fort, aligne: 'droite', couleur: fort ? encre : gris }); pg.texte(D - 8, y, valeur, { taille: fort ? 11 : 10, gras: !!fort, aligne: 'droite' }); y += fort ? 20 : 16; };
  ligneTotal('Total HT', eur(ht));
  ligneTotal(v.franchise ? 'TVA' : 'TVA 20 %', v.franchise ? 'non applicable' : eur(tva));
  pg.trait(colQ - 40, y - 6, D, y - 6, { couleur: '#111111', epaisseur: 1 });
  y += 6;
  ligneTotal(avoir ? 'Total remboursé' : 'Total TTC', eur(ttc), true);
  // les mentions
  y += 18;
  for (const m of mentions(c, p.type)) y = pg.paragraphe(G, y, m, D - G, { taille: 8.5, couleur: gris }) + 5;
  // le pied
  pg.trait(G, PDF.HAUTEUR - 58, D, PDF.HAUTEUR - 58, { couleur: '#e3e3df' });
  pg.texte(G, PDF.HAUTEUR - 42, [v.nom, v.siret ? 'SIRET ' + v.siret : null].filter(Boolean).join(' · '), { taille: 8, couleur: gris });
  pg.texte(D, PDF.HAUTEUR - 42, (avoir ? 'Avoir ' : 'Facture ') + p.numero + ' · page 1/1', { taille: 8, couleur: gris, aligne: 'droite' });
  return pg;
}
function pdf(p) {
  const v = X.obj(X.obj(p.contenu).vendeur);
  return PDF.fichier([pageDe(p)], { titre: (p.type === 'avoir' ? 'Avoir ' : 'Facture ') + p.numero, auteur: v.nom, date: new Date(p.emise_le) });
}
// La liasse d'une période, pour le comptable : toutes les factures puis tous les avoirs d'un mois ou d'une année, dans
// l'ordre de leurs numéros, une pièce par page. Au-delà de PAR_LIASSE pièces, le fichier se découpe en parties.
const moisDe = (p) => Number(jourDe(p.emise_le, X.obj(p.contenu).fuseau).slice(5, 7));
async function liasse(db, c, opts) {
  opts = opts || {};
  const annee = Number(opts.annee), mois = opts.mois ? Number(opts.mois) : null;
  if (!Number.isInteger(annee) || annee < 2020 || annee > 2100) throw new Error('Année illisible.');
  if (mois != null && !(Number.isInteger(mois) && mois >= 1 && mois <= 12)) throw new Error('Mois illisible.');
  let pieces = await db.select(TABLE, { eq: { createur_id: c.id, annee }, order: ['type.desc', 'rang.asc'], limit: 20000 });
  pieces = pieces.sort((x, y) => (x.type === y.type ? x.rang - y.rang : x.type === 'facture' ? -1 : 1));
  if (mois) pieces = pieces.filter((x) => moisDe(x) === mois);
  const parties = Math.max(1, Math.ceil(pieces.length / PAR_LIASSE)), partie = Math.min(parties, Math.max(1, Math.round(Number(opts.partie) || 1)));
  const lot = pieces.slice((partie - 1) * PAR_LIASSE, partie * PAR_LIASSE);
  const prefixe = annee + (mois ? '-' + String(mois).padStart(2, '0') : '');
  const out = { n: pieces.length, factures: pieces.filter((x) => x.type === 'facture').length, avoirs: pieces.filter((x) => x.type === 'avoir').length, parties, partie, nom: 'factures-' + prefixe + (parties > 1 ? '-partie-' + partie : '') + '.pdf',
    premier: lot.length ? lot[0].numero : null, dernier: lot.length ? lot[lot.length - 1].numero : null };
  if (opts.compter) return out;
  if (!lot.length) throw new Error('Aucune facture sur cette période.');
  const v = X.obj(X.obj(lot[0].contenu).vendeur);
  out.pdf = PDF.fichier(lot.map(pageDe), { titre: 'Factures et avoirs ' + prefixe + (parties > 1 ? ' (partie ' + partie + ' sur ' + parties + ')' : ''), auteur: v.nom, compresser: true });
  return out;
}



/* ── le passage régulier ── */
// Une commande reçoit sa facture au moment où elle est payée, un remboursement son avoir au moment où il part. Ce
// passage rattrape le reste toutes les demi-heures : les commandes d'avant les factures (numérotées de la plus ancienne
// à la plus récente), une pièce qui n'a pas pu être émise sur le moment.
async function tick(db, fin, opts) {
  const out = { factures: 0, avoirs: 0 };
  const CLE = 'comptoir:factures:passage', vu = await db.one('hq_config', { eq: { key: CLE } }).catch(() => null);
  if (!(opts && opts.force) && vu && vu.value && Date.now() - Date.parse(vu.value.le || 0) < 30 * 60000 && !vu.value.reste) return out;
  const cmds = await db.select('hq_commandes', { gte: { created_at: new Date(Date.now() - 400 * 86400000).toISOString() }, select: 'createur_id,test', order: ['id.desc'], limit: 5000 }).catch(() => []);
  const comptes = Array.from(new Set(cmds.filter((x) => x.test !== true).map((x) => x.createur_id))).slice(0, 30);
  let reste = false;
  for (const cid of comptes) {
    // plus le temps à ce passage : on reprend au suivant, sans attendre la demi-heure
    if (fin && Date.now() > fin - 40000) { reste = true; break; }
    const c = await db.one('hq_createurs', { eq: { id: cid } }).catch(() => null);
    if (!c || c.statut !== 'active') continue;
    try { const r = await numeroter(db, c); out.factures += r.factures; out.avoirs += r.avoirs; if (r.reste) reste = true; } catch (e) { console.warn('[comptoir] factures du compte ' + cid + ' : ' + court(e.message, 200)); }
  }
  await db.upsert('hq_config', { key: CLE, value: { le: iso(), reste }, updated_at: iso() }, { onConflict: 'key' }).catch(() => null);
  return out;
}

module.exports = { TABLE, numeroDe, manques, contenuFacture, contenuAvoir, numeroter, jeton, lienDe, parLien, deCommande, vuePiece, mentions, pdf, liasse, moisDe, PAR_LIASSE, tick };
