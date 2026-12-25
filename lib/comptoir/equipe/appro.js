// Sami, l'approvisionnement : chaque commande payée par un client devient une commande chez le fournisseur, et son colis
// est suivi jusqu'à la porte du client.
//
// 1. Le lien (une fois par boutique) : le produit de la boutique est relié à sa fiche chez CJ Dropshipping, et chaque
//    variante de la boutique (Couleur : Noir) à la variante du fournisseur. Claude propose la correspondance, le code
//    la vérifie, Louis la confirme : rien ne se commande sur une correspondance qu'il n'a pas vue.
// 2. Le devis (gratuit, tout seul) : pour chaque commande payée, les lignes du fournisseur, le transport le moins cher
//    qui tient la promesse de livraison de la boutique, le prix en dollars et en euros.
// 3. La commande : créée chez CJ sans être payée (notre numéro sert de clé : jamais deux fois), mise au panier,
//    confirmée, jusqu'au montant exact que CJ demande. Elle n'est PAYÉE (solde du compte CJ de Louis) que sur son clic,
//    le montant sous les yeux, ou par le mode automatique qu'il a lui-même allumé, sous ses plafonds (par commande et
//    par jour). Un paiement dont la réponse s'est perdue n'est jamais rejoué à l'aveugle : on relit d'abord la commande.
// 4. Le suivi : dès que CJ donne un numéro de colis, la commande passe en « Expédiée », le client reçoit son email avec
//    le suivi ; puis « Livrée ». Une commande annulée par le fournisseur prévient Louis.
// 5. Les commandes d'essai (payées en mode test Stripe) passent par le bac à sable de CJ : rien n'est débité, rien ne
//    part, mais toute la chaîne se répète, jusqu'à l'email d'expédition.
// 6. Un autre fournisseur que CJ, ou pas de clé : la fiche de commande à recopier chez le fournisseur, le coût payé et
//    le suivi saisis à la main.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const K = require('../index');
const E = require('../economie');
const CJ = require('../cj');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const r2 = (x) => Math.round(Number(x) * 100) / 100;
const dollars = (x) => (Number(x) || 0).toFixed(2).replace('.', ',') + ' $';
const COMBIS_MAX = 60;                 // au-delà, la correspondance se fait à la main, variante par variante
const PLAFOND = 30, PLAFOND_JOUR = 150; // dollars : ce que le mode automatique peut payer, par commande et par jour
const SUIVI_MIN = 45;                  // minutes entre deux regards sur une commande en route
const PAIEMENT_MAX_H = 23;             // un paiement généré chez CJ vaut 24 heures : au-delà on le régénère
const IOSS = { cj: 3, mien: 2, aucun: 1 };
const ETATS = { pret: 'À commander', bloque: 'Bloquée', creation: 'En création chez CJ', a_payer: 'À payer', paiement: 'Paiement en cours', payee: 'Commandée', expediee: 'Expédiée', livree: 'Livrée', annulee: 'Annulée', annulee_fournisseur: 'Annulée par le fournisseur', erreur: 'Erreur', commandee: 'Commandée à la main' };
const PAYES_CJ = new Set(['UNSHIPPED', 'PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED']);

class Refus extends Error { constructor(m, code) { super(m); this.refus = true; this.code = code || 'refus'; } }

/* ── les réglages de la boutique ── */
function reglageDe(b) {
  const a = X.obj((b || {}).appro);
  return {
    fournisseur: a.fournisseur === 'cj' ? 'cj' : null, pid: a.pid ? String(a.pid) : null, nom: a.nom || null, image: a.image || null, lie_le: a.lie_le || null,
    variantes: X.tableau(a.variantes).filter((v) => v && v.vid), correspondance: X.obj(a.correspondance), confirme_le: a.confirme_le || null, prix_le: a.prix_le || null,
    depuis: /^[A-Z]{2}$/.test(String(a.depuis || '')) ? a.depuis : 'CN', logistique: a.logistique ? String(a.logistique) : null,
    ioss: IOSS[a.ioss] ? a.ioss : 'cj', ioss_numero: a.ioss_numero ? String(a.ioss_numero) : '',
    auto: a.auto === true, plafond_usd: X.nombre(a.plafond_usd, 1, 500, PLAFOND), plafond_jour_usd: X.nombre(a.plafond_jour_usd, 1, 5000, PLAFOND_JOUR),
    veille: X.obj(a.veille), bloquer_ruptures: a.bloquer_ruptures !== false, alerte_retour: a.alerte_retour !== false
  };
}
// Les variantes de la boutique que le fournisseur n'a plus (vues à la dernière veille) : elles ne se vendent pas
function ruptures(b) {
  const r = reglageDe(b);
  if (!r.pid || !r.bloquer_ruptures) return [];
  const vides = new Set(X.tableau(r.veille.ruptures));
  return combinaisons(b).filter((x) => vides.has(r.correspondance[x.cle])).map((x) => x.cle);
}
// La clé d'une variante de la boutique : « Couleur=Noir|Taille=M » (vide pour un produit sans variante)
function cleVariante(v) { v = X.obj(v); return Object.keys(v).sort().map((k) => K_propre(k) + '=' + K_propre(v[k])).join('|'); }
const K_propre = (x) => String(x == null ? '' : x).replace(/[|=]/g, ' ').replace(/\s+/g, ' ').trim();
// Toutes les variantes que la boutique vend
function combinaisons(b) {
  const groupes = K.variantesVendues(b).map((g) => ({ option: K_propre(g.option), valeurs: g.valeurs.slice(0, 12).map((v) => K_propre(v && v.nom != null ? v.nom : v)).filter(Boolean) }));
  let combis = [{}];
  for (const g of groupes) { const suite = []; for (const c of combis) for (const v of g.valeurs) suite.push(Object.assign({}, c, { [g.option]: v })); combis = suite; if (combis.length > 2000) break; }
  return combis.map((v) => ({ cle: cleVariante(v), texte: Object.keys(v).map((k) => k + ' : ' + v[k]).join(' · ') || 'Le produit' }));
}
function manques(b) {
  // une maison : ce qui manque à chacun de ses produits reliés
  if (b && b._enfants) return [].concat(...b._enfants.filter((p) => reglageDe(p).pid).map((p) => manques(p).map((x) => nomCourt(p) + ' : ' + x)));
  const r = reglageDe(b);
  if (!r.pid) return ['produit'];
  const vids = new Set(r.variantes.map((v) => v.vid));
  return combinaisons(b).filter((c) => !vids.has(r.correspondance[c.cle])).map((c) => c.texte);
}
// Prêt à commander : le produit est relié, chaque variante a sa correspondance, et Louis l'a confirmée
function pretPour(b) {
  if (b && b._enfants) return b._enfants.some((p) => reglageDe(p).pid) && b._enfants.filter((p) => reglageDe(p).pid).every(pretPour);
  const r = reglageDe(b); return r.fournisseur === 'cj' && !!r.pid && !!r.confirme_le && !manques(b).length;
}
// Prête pour CETTE commande : pour une maison, chacun des produits que la commande porte (les autres n'y sont pas)
function pretPourCommande(b, cmd) {
  if (!(b && b._enfants)) return pretPour(b);
  const ids = new Set(X.tableau((cmd || {}).lignes).map((l) => Number(l.boutique_id)));
  const ps = b._enfants.filter((p) => ids.has(Number(p.id)));
  return ps.length > 0 && ps.length === ids.size && ps.every(pretPour);
}
function pasPrets(b, cmd) {
  const ids = new Set(X.tableau((cmd || {}).lignes).map((l) => Number(l.boutique_id)));
  return (b._enfants || []).filter((p) => ids.has(Number(p.id)) && !pretPour(p)).map(nomCourt);
}
const nomCourt = (p) => court(String(((p.contenu || {}).titre_produit) || ((p.produit || {}).nom_generique) || p.nom || 'produit'), 60);

/* ── la maison : une commande, plusieurs fiches ──
   Une commande de maison porte des produits de plusieurs fiches CJ. Sami la passe en UNE commande chez le fournisseur
   (un colis, un port), avec les réglages de chacun de ses produits réunis ici : leurs variantes, leur correspondance
   (rangée par produit : « 12#Couleur=Noir »), l'entrepôt commun s'ils en ont un, la promesse de livraison la plus longue,
   le mode automatique seulement s'il est allumé sur tous, et les plafonds les plus bas. */
function fusion(m, enfants) {
  const rs = enfants.map((p) => ({ p, r: reglageDe(p) })), relies = rs.filter((x) => x.r.pid);
  const correspondance = {}, variantes = [], vus = new Set();
  relies.forEach(({ p, r }) => {
    Object.keys(r.correspondance).forEach((k) => { correspondance[p.id + '#' + k] = r.correspondance[k]; });
    r.variantes.forEach((v) => { if (!vus.has(v.vid)) { vus.add(v.vid); variantes.push(Object.assign({}, v, { nom: nomCourt(p) + (v.nom ? ' · ' + v.nom : '') })); } });
  });
  const am = X.obj(m.appro), min = (k, d) => relies.length ? Math.min(...relies.map((x) => x.r[k])) : d;
  const depuis = relies.length && relies.every((x) => x.r.depuis === relies[0].r.depuis) ? relies[0].r.depuis : 'CN';
  return Object.assign({}, m, {
    appro: {
      fournisseur: relies.length ? 'cj' : null, pid: relies.length ? 'maison-' + m.id : null, variantes, correspondance,
      confirme_le: relies.length && relies.every((x) => x.r.confirme_le) ? relies.map((x) => x.r.confirme_le).sort().pop() : null,
      depuis, logistique: am.logistique || null, ioss: am.ioss || (relies[0] ? relies[0].r.ioss : 'cj'), ioss_numero: am.ioss_numero || (relies[0] ? relies[0].r.ioss_numero : ''),
      auto: relies.length > 0 && relies.every((x) => x.r.auto), plafond_usd: min('plafond_usd', PLAFOND), plafond_jour_usd: min('plafond_jour_usd', PLAFOND_JOUR), veille: {}
    },
    offre: { livraison: K.livraisonMaison(enfants) },
    _enfants: enfants
  });
}
async function pourCommande(db, b) {
  if (!b || !K.estMaison(b)) return b;
  return fusion(b, await require('../maisons').produits(db, b));
}

async function ecrire(db, b, f) {
  const frais = await db.one('hq_boutiques', { eq: { id: b.id } });
  if (!frais) return null;
  const a = f(JSON.parse(JSON.stringify(frais.appro || {})), frais);
  if (!a) return frais;
  a.maj_le = iso();
  await db.update('hq_boutiques', { appro: a, updated_at: iso() }, { eq: { id: b.id } });
  return Object.assign({}, frais, { appro: a });
}

/* ── le lien avec la fiche du fournisseur ── */
const OUTIL = {
  name: 'variantes_fournisseur', description: 'Rend, pour chaque variante de la boutique, la variante du fournisseur qui lui correspond.',
  input_schema: { type: 'object', required: ['correspondances'], properties: { correspondances: { type: 'array', items: { type: 'object', required: ['cle', 'vid'], properties: {
    cle: { type: 'string', description: 'la clé de la variante de la boutique, recopiée telle quelle' }, vid: { type: 'string', description: 'l\'identifiant (vid) de la variante du fournisseur, recopié tel quel ; vide si aucune ne correspond avec certitude' } } } } } }
};
// La correspondance des variantes : évidente (une seule de chaque côté), sinon proposée par Claude et vérifiée par le code
// La correspondance sûre, sans IA : chaque valeur de la boutique (« Beige », « EU ») retrouvée, traduite, dans le nom
// d'une seule variante du fournisseur (« Beige EU Plug »). Une valeur absente ou deux variantes possibles : rien.
const COULEURS_EN = { noir: ['black'], blanc: ['white'], gris: ['grey', 'gray'], beige: ['beige', 'khaki'], creme: ['cream', 'creamy', 'off-white', 'ivory'], rose: ['pink'], rouge: ['red'], bleu: ['blue'], vert: ['green'], jaune: ['yellow'],
  marron: ['brown', 'coffee'], violet: ['purple', 'violet'], orange: ['orange'], argent: ['silver'], dore: ['gold', 'golden'], or: ['gold', 'golden'], transparent: ['transparent', 'clear'], kaki: ['khaki'], bordeaux: ['burgundy', 'wine'] };
const sansAccents = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function motsDe(valeur) {
  const v = sansAccents(valeur).replace(/[^a-z0-9+ -]/g, ' ').trim();
  if (!v) return [];
  const t = COULEURS_EN[v];
  // (une prise « EU » s'écrit aussi « EU Plug », « European » ; une valeur inconnue se cherche telle quelle)
  return t ? [v].concat(t) : /^(eu|uk|us|au)$/.test(v) ? [v] : [v];
}
function proposerSansIa(combis, variantes) {
  const out = {};
  for (const x of combis) {
    const valeurs = x.cle.split('|').map((kv) => kv.split('=')[1]).filter(Boolean);
    const ok = variantes.filter((v) => { const nom = ' ' + sansAccents(v.nom).replace(/[^a-z0-9+]+/g, ' ') + ' '; return valeurs.every((val) => motsDe(val).some((m) => nom.indexOf(' ' + m.replace(/[^a-z0-9+]+/g, ' ').trim() + ' ') >= 0)); });
    if (ok.length === 1) out[x.cle] = ok[0].vid;
  }
  return out;
}
async function proposer(db, c, b, variantes, opts) {
  const combis = combinaisons(b);
  if (combis.length > COMBIS_MAX) return { correspondance: {}, cout: 0, trop: true };
  // une seule variante de chaque côté : c'est la même. Une seule chez le fournisseur pour plusieurs dans la boutique :
  // rien n'est proposé (sinon un client qui commande « Crème » recevrait « Noir »), Louis tranche.
  // (sauf ce qui se lit dans son nom : « Black » est « Noir », et « Crème » reste à trancher)
  if (variantes.length === 1) return { correspondance: combis.length === 1 ? { [combis[0].cle]: variantes[0].vid } : proposerSansIa(combis, variantes), cout: 0 };
  // d'abord ce qui se relie sans IA ; Claude seulement pour le reste, et jamais sans clé ni quand on le demande sans
  const sure = proposerSansIa(combis, variantes);
  if (combis.every((x) => sure[x.cle]) || (opts && opts.sansIa)) return { correspondance: sure, cout: 0 };
  if (!((c.secrets || {}).claude)) return { correspondance: sure, cout: 0 };
  // (Claude en panne, ou le budget du jour atteint : ce qui se reliait sans lui reste relié)
  return proposerAvecIa(db, c, b, combis, variantes, sure).catch(() => ({ correspondance: sure, cout: 0 }));
}
async function proposerAvecIa(db, c, b, combis, variantes, sure) {
  const system = 'Tu relies les variantes d\'une boutique en ligne française à celles de la fiche de son fournisseur (en anglais). Tu ne relies que ce qui est sûr : la même couleur, la même taille, le même modèle. « Noir » est « Black », « Blanc » est « White », « Rose » est « Pink ». Un doute, une variante absente : tu laisses vid vide. Tu recopies les clés et les identifiants tels quels.';
  const prompt = 'Produit : ' + X.produit(b) + '\n\nVariantes de la boutique : ' + JSON.stringify(combis) + '\n\nVariantes du fournisseur : ' + JSON.stringify(variantes.map((v) => ({ vid: v.vid, nom: v.nom }))) + '\n\nRends la correspondance.';
  const r = await X.appel(db, c, { usage: 'adapter', system, prompt, outil: OUTIL, maxTokens: 2000 });
  const vids = new Set(variantes.map((v) => v.vid)), cles = new Set(combis.map((x) => x.cle));
  const out = {};
  for (const x of X.tableau((r.s || {}).correspondances)) { const cle = String((x || {}).cle || ''), vid = String((x || {}).vid || ''); if (cles.has(cle) && vids.has(vid)) out[cle] = vid; }
  // (ce qui se reliait sans IA reste tel quel : c'est sûr)
  return { correspondance: Object.assign(out, sure), cout: r.cout };
}
async function lier(db, c, b, pid, opts) {
  if (!CJ.branche(c)) throw new Refus('Branche d\'abord ta clé CJ (Réglages du Comptoir).', 'cle');
  pid = String(pid || '').trim();
  if (!/^[A-Za-z0-9-]{4,60}$/.test(pid)) throw new Refus('Ce n\'est pas une fiche CJ.');
  const d = await CJ.details(db, c, pid);
  if (!d.variantes.length) throw new Refus('Cette fiche CJ n\'a aucune variante à commander.');
  const variantes = d.variantes.slice(0, 60).map((v) => ({ vid: v.vid, nom: court(v.nom || d.nom, 80), prix_usd: v.prix_usd, pays: v.pays || [] }));
  const p = await proposer(db, c, b, variantes, opts).catch(() => ({ correspondance: {}, cout: 0 }));
  const offre = X.tableau(((b.dossier || {}).fournisseurs || {}).offres).find((o) => o && o.pid === pid);
  const apres = await ecrire(db, b, (a) => Object.assign({}, a, { fournisseur: 'cj', pid, nom: court(d.nom, 160), image: offre && offre.image ? offre.image : (a.pid === pid ? a.image : null), variantes, correspondance: p.correspondance, confirme_le: null, lie_le: iso(), prix_le: iso(),
    depuis: a.depuis || (offre && offre.entrepot !== 'chine' && variantes.some((v) => v.pays.some((x) => CJ.UE.has(x))) ? variantes.map((v) => v.pays.find((x) => CJ.UE.has(x))).find(Boolean) : 'CN') }));
  return { b: apres, cout: p.cout || 0 };
}
// La fiche CJ que le comparatif de Sami a retenue, s'il en a retenu une
function fichePressentie(b) {
  const d = (b.dossier || {}).fournisseurs || {};
  const o = X.tableau(d.offres)[Number.isInteger(d.choisi) ? d.choisi : 0];
  if (o && o.plateforme === 'cj' && o.pid) return String(o.pid);
  const autre = X.tableau(d.offres).find((x) => x && x.plateforme === 'cj' && x.pid);
  return autre ? String(autre.pid) : null;
}
// (un réglage qui change ce qui est en rupture aux yeux des clients, le blocage ou la correspondance, republie la boutique)
async function regler(db, c, b, e) {
  const apres = await reglerLien(db, c, b, e);
  if (apres && (ruptures(b).join(',') !== ruptures(apres).join(',') || reglageDe(b).alerte_retour !== reglageDe(apres).alerte_retour) && ['en_ligne', 'pause'].indexOf(apres.statut) >= 0) await require('../publication').ecrireEtat(db, { a_publier: true }).catch(() => null);
  return apres;
}
async function reglerLien(db, c, b, e) {
  const avant = reglageDe(b);
  const vids = new Set(avant.variantes.map((v) => v.vid)), cles = new Set(combinaisons(b).map((x) => x.cle));
  return ecrire(db, b, (a) => {
    const n = Object.assign({}, a);
    if (e.correspondance && typeof e.correspondance === 'object') {
      const corr = Object.assign({}, X.obj(a.correspondance));
      for (const cle of Object.keys(e.correspondance)) { if (!cles.has(cle)) continue; const vid = String(e.correspondance[cle] || ''); if (!vid) delete corr[cle]; else if (vids.has(vid)) corr[cle] = vid; }
      // une correspondance qui change doit être confirmée de nouveau
      if (JSON.stringify(corr) !== JSON.stringify(X.obj(a.correspondance))) { n.correspondance = corr; n.confirme_le = null; }
    }
    if (e.depuis != null && /^[A-Z]{2}$/.test(String(e.depuis))) n.depuis = String(e.depuis);
    if (e.logistique !== undefined) n.logistique = e.logistique ? court(String(e.logistique), 50) : null;
    if (e.ioss != null && IOSS[e.ioss]) n.ioss = e.ioss;
    if (e.ioss_numero != null) n.ioss_numero = String(e.ioss_numero).replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
    if (e.plafond_usd != null) n.plafond_usd = X.nombre(e.plafond_usd, 1, 500, PLAFOND);
    if (e.plafond_jour_usd != null) n.plafond_jour_usd = X.nombre(e.plafond_jour_usd, 1, 5000, PLAFOND_JOUR);
    if (e.bloquer_ruptures != null) n.bloquer_ruptures = e.bloquer_ruptures !== false;
    if (e.alerte_retour != null) n.alerte_retour = e.alerte_retour !== false;
    if (e.confirmer === true) {
      const corr = X.obj(n.correspondance);
      if (!n.pid || combinaisons(b).some((x) => !vids.has(corr[x.cle]))) throw new Refus('Il manque une correspondance : chaque variante de la boutique doit avoir sa variante chez le fournisseur.');
      n.confirme_le = iso();
    }
    // le mode automatique ne s'allume que sur une correspondance confirmée, et s'éteint si elle ne l'est plus
    if (e.auto != null) { if (e.auto === true && !n.confirme_le) throw new Refus('Confirme d\'abord la correspondance des variantes.'); n.auto = e.auto === true; }
    if (!n.confirme_le) n.auto = false;
    return n;
  });
}
// (délier est un choix de Louis : le lien ne se repropose plus tout seul)
// Délier ne remet pas à zéro les réglages de Louis (la TVA d'import et son numéro, le mode automatique et ses plafonds,
// les ruptures) : ils servent à la fiche suivante (relier une autre fiche remettait les plafonds à 30 $ et 150 $ au lieu
// des siens). Ce qui dépend de la fiche (variantes, correspondance, entrepôt, transport, veille) part avec elle.
const GARDES_DELIER = ['auto', 'plafond_usd', 'plafond_jour_usd', 'ioss', 'ioss_numero', 'bloquer_ruptures', 'alerte_retour'];
async function delier(db, b) {
  return ecrire(db, b, (a) => {
    const n = { essai_lien_le: iso(), delie_le: iso() };
    GARDES_DELIER.forEach((k) => { if (a && a[k] !== undefined) n[k] = a[k]; });
    return n;
  });
}

/* ── une commande : son état chez le fournisseur ── */
async function changer(db, id, f) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(8).toString('hex');
  for (let k = 0; k < 24; k++) { if (await R.verrouiller(db, 'comptoir:appro:' + id, 240, jeton)) break; if (k === 23) throw new Refus('Cette commande est déjà en train d\'être traitée : réessaie dans un instant.', 'occupe'); await new Promise((ok) => setTimeout(ok, 250)); }
  try {
    const cmd = await db.one('hq_commandes', { eq: { id } });
    if (!cmd) return null;
    return await f(cmd, async (appro, extra, quoi) => {
      appro.maj_le = iso();
      const patch = Object.assign({ appro, updated_at: iso() }, extra || {});
      if (quoi) patch.journal = [{ le: iso(), quoi }].concat((extra && extra.journal) || cmd.journal || []).slice(0, 30);
      await db.update('hq_commandes', patch, { eq: { id } });
      Object.assign(cmd, patch);
      return cmd;
    });
  } finally { await R.deverrouiller(db, 'comptoir:appro:' + id, jeton).catch(() => null); }
}
const vivante = (cmd) => ['payee', 'preparation'].indexOf(cmd.statut) >= 0;
// Les lignes du fournisseur pour une commande : unités = lot x quantité, par variante
function lignesDe(b, cmd) {
  const r = reglageDe(b), parVid = new Map(), noms = new Map(r.variantes.map((v) => [v.vid, v.nom]));
  const sans = [];
  for (const l of X.tableau(cmd.lignes)) {
    const vid = r.correspondance[(b && b._enfants ? l.boutique_id + '#' : '') + cleVariante(l.variante)];
    const unites = Math.max(1, Math.round(Number(l.lot) || 1)) * Math.max(1, Math.round(Number(l.quantite) || 1));
    if (!vid || !noms.has(vid)) { sans.push(b && b._enfants ? [l.produit, l.detail].filter(Boolean).join(', ') || 'un produit' : l.detail || 'le produit'); continue; }
    parVid.set(vid, (parVid.get(vid) || 0) + unites);
  }
  return { lignes: Array.from(parVid, ([vid, quantite]) => ({ vid, quantite, nom: noms.get(vid) })), sans };
}
function adresseManque(cmd) {
  const cl = cmd.client || {}, a = cl.adresse || {};
  return [!String(cl.nom || '').trim() && 'le nom', !String(a.ligne1 || '').trim() && 'l\'adresse', !String(a.ville || '').trim() && 'la ville', !/^[A-Z]{2}$/.test(String(a.pays || '')) && 'le pays', !String(a.cp || '').trim() && 'le code postal'].filter(Boolean);
}
// Le transport : celui que Louis a épinglé s'il est encore proposé, sinon le moins cher (les options arrivent triées
// par prix). Un transport plus rapide n'est jamais pris d'office : il peut coûter trois fois plus et manger la marge.
// S'il est plus lent que la promesse de livraison de la boutique, c'est dit à Louis, qui épingle ou ajuste sa promesse.
function choisirTransport(options, b, r) {
  if (!options.length) return null;
  const promis = K.datesLivraison(b.offre || {}, K.reglagesDe(b)).jours_max;
  const lent = (o) => { const [, max] = CJ.delaiJours(o.delai); return max != null && max > promis + 2; };
  const epingle = r.logistique && options.find((o) => o.nom === r.logistique);
  const o = epingle || options[0];
  return Object.assign({}, o, { epingle: !!epingle, lent: lent(o), autres: options.slice(0, 6).map((x) => ({ nom: x.nom, prix_usd: r2(x.prix_usd), delai: x.delai || null })) });
}
async function rafraichirPrix(db, c, b) {
  if (b && b._enfants) { const xs = []; for (const p of b._enfants) xs.push(reglageDe(p).pid ? await rafraichirPrix(db, c, p) : p); return fusion(b, xs); }
  const r = reglageDe(b);
  if (!r.pid || (r.prix_le && Date.now() - Date.parse(r.prix_le) < 86400000)) return b;
  const d = await CJ.details(db, c, r.pid).catch(() => null);
  if (!d) return b;
  const prix = new Map(d.variantes.map((v) => [v.vid, v]));
  return ecrire(db, b, (a) => Object.assign({}, a, { prix_le: iso(), variantes: X.tableau(a.variantes).map((v) => (prix.has(v.vid) ? Object.assign({}, v, { prix_usd: prix.get(v.vid).prix_usd, pays: prix.get(v.vid).pays || v.pays }) : v)) }));
}
// Le devis : gratuit, sans rien créer chez le fournisseur
async function preparer(db, c, b, cmd) {
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = X.obj(frais.appro);
    if (ap.cj && ap.cj.orderId || ['a_payer', 'paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf(ap.etat) >= 0) return frais;
    const bloque = (raison, code) => poser({ fournisseur: 'cj', etat: 'bloque', raison, code: code || null, recreations: ap.recreations || 0, ancien: ap.ancien || null }, null, null);
    if (!CJ.branche(c)) return frais;
    if (b && b._enfants && !pretPourCommande(b, frais)) return bloque('Pas encore prêt chez le fournisseur : ' + (pasPrets(b, frais).join(', ') || 'un produit de la commande') + ' (onglet Fournisseur du produit : la fiche reliée, la correspondance des variantes confirmée).', 'lien');
    if (!(b && b._enfants) && !pretPour(b)) return bloque(reglageDe(b).pid ? 'La correspondance des variantes attend ta confirmation (onglet Fournisseur de la boutique).' : 'Le produit n\'est pas encore relié à sa fiche chez le fournisseur (onglet Fournisseur de la boutique).', 'lien');
    const m = adresseManque(frais);
    if (m.length) return bloque('Il manque ' + m.join(', ') + ' dans l\'adresse du client.', 'adresse');
    b = await rafraichirPrix(db, c, b);
    const r = reglageDe(b), { lignes, sans } = lignesDe(b, frais);
    if (sans.length || !lignes.length) return bloque('Pas de correspondance chez le fournisseur pour : ' + sans.join(', ') + '.', 'variante');
    const pays = frais.client.adresse.pays;
    // l'entrepôt de la boutique, s'il a toutes les variantes de cette commande en stock ; sinon le départ de Chine
    const stock = new Map(r.variantes.map((v) => [v.vid, v.pays || []]));
    const depuis = r.depuis !== 'CN' && lignes.some((l) => (stock.get(l.vid) || []).length && stock.get(l.vid).indexOf(r.depuis) < 0) ? 'CN' : r.depuis;
    const options = await CJ.port(db, c, lignes.map((l) => ({ vid: l.vid, quantity: l.quantite })), depuis, pays);
    const t = choisirTransport(options, b, r);
    if (!t) return bloque('CJ ne propose aucune livraison vers ' + (CJ.paysEn(pays) || pays) + ' depuis ' + depuis + ' pour ce produit.', 'transport');
    const prix = new Map(r.variantes.map((v) => [v.vid, Number(v.prix_usd) || 0]));
    const produits = r2(lignes.reduce((s, l) => s + (prix.get(l.vid) || 0) * l.quantite, 0));
    const taux = await E.usdEnEur(db);
    const total = r2(produits + t.prix_usd);
    return poser({ fournisseur: 'cj', etat: 'pret', lignes, depuis, depuis_change: depuis !== r.depuis, logistique: t.nom, delai: t.delai || null, lent: !!t.lent, transports: t.autres,
      devis: { produits_usd: produits, port_usd: r2(t.prix_usd), total_usd: total, total_eur: r2(total * taux), taux, hors_tva_import: iossPour(depuis, r, pays) === 3, le: iso() }, bac_a_sable: frais.test === true,
      recreations: ap.recreations || 0, ancien: ap.ancien || null }, null, null);
  });
}
// La TVA à l'import (guichet IOSS) ne concerne qu'un colis qui entre dans l'Union depuis l'extérieur
function iossPour(depuis, r, pays) { return CJ.UE.has(String(pays || '').toUpperCase()) && !CJ.UE.has(depuis) ? IOSS[r.ioss] : null; }
const numeroCj = (b, cmd, essai) => 'CPT' + b.id + '-' + cmd.numero + (essai ? '-R' + essai : '');

// Créer la commande chez CJ, jusqu'au montant exact à payer. Rien n'est débité ici.
async function commander(db, c, b, cmd, par) {
  if (!CJ.branche(c)) throw new Refus('Branche d\'abord ta clé CJ (Réglages du Comptoir).', 'cle');
  let pret = await db.one('hq_commandes', { eq: { id: cmd.id } });
  if (!pret) throw new Refus('Commande introuvable.');
  if ((pret.appro || {}).etat === 'annulee_fournisseur') pret = await repartir(db, pret);
  if (!(pret.appro || {}).etat || (['pret', 'bloque', 'erreur', 'annulee'].indexOf((pret.appro || {}).etat) >= 0 && !((pret.appro || {}).cj || {}).orderId)) pret = await preparer(db, c, b, pret);
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = JSON.parse(JSON.stringify(X.obj(frais.appro)));
    if (!vivante(frais)) throw new Refus('Cette commande est ' + (K.STATUTS_COMMANDE[frais.statut] || frais.statut).toLowerCase() + ' : rien à commander.');
    if (['paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf(ap.etat) >= 0) return frais;
    if (ap.etat === 'bloque') throw new Refus(ap.raison || 'Cette commande ne peut pas partir chez le fournisseur.', ap.code);
    if (!ap.lignes || !ap.lignes.length) throw new Refus('Le devis n\'est pas prêt : réessaie dans un instant.');
    const r = reglageDe(b), a = frais.client.adresse, cj = X.obj(ap.cj), bac = frais.test === true;
    const raté = async (message, etat) => { await poser(Object.assign({}, ap, { etat: etat || 'erreur', erreur: court(message, 240), cj }, etat === 'bloque' ? { raison: court(message, 240), code: 'intercepte' } : {}), null, null); };
    try {
      // 1. la commande (la renvoyer avec le même numéro rend celle qui existe déjà)
      if (!cj.orderId) {
        cj.numero = cj.numero || numeroCj(b, frais, ap.recreations || 0);
        const cr = await CJ.creerCommande(db, c, { numero: cj.numero, pays: a.pays, region: a.region, ville: a.ville, cp: a.cp, nom: frais.client.nom, ligne1: a.ligne1, ligne2: a.ligne2, telephone: frais.client.telephone,
          logistique: ap.logistique, depuis: ap.depuis || r.depuis, lignes: ap.lignes, bac_a_sable: bac, ioss: iossPour(ap.depuis || r.depuis, r, a.pays) ? { type: iossPour(ap.depuis || r.depuis, r, a.pays), numero: r.ioss_numero } : null });
        if (!cr.orderId) throw new Refus('CJ n\'a pas rendu de numéro de commande.');
        Object.assign(cj, { orderId: cr.orderId, envoi: cr.envoi || null, statut: cr.statut, produits_usd: cr.produits_usd, port_usd: cr.port_usd, ioss_usd: cr.ioss_usd, montant_usd: cr.montant_usd, intercepte: cr.intercepte, bac_a_sable: bac, cree_le: iso() });
        await poser(Object.assign({}, ap, { etat: 'creation', erreur: null, cj, par: par || 'louis' }), null, 'Commande créée chez CJ (' + cj.numero + ')' + (bac ? ', bac à sable' : ''));
        if (cr.intercepte.length) { await raté('CJ retient la commande : ' + cr.intercepte.join(' ; '), 'bloque'); throw new Refus('CJ retient la commande : ' + cr.intercepte.join(' ; '), 'intercepte'); }
      }
      // 2. le bac à sable s'arrête là : son paiement est simulé
      if (bac) return poser(Object.assign({}, ap, { etat: 'a_payer', erreur: null, cj, par: par || 'louis' }), null, null);
      // 3. son code chez CJ, puis le panier, la confirmation, le paiement généré (le montant exact et son identifiant)
      if (!cj.code) { const d = await CJ.detailCommande(db, c, cj.numero).catch(() => null); cj.code = (d && d.code) || cj.orderId; if (d && d.statut) cj.statut = d.statut; }
      if (!cj.envoi || !cj.confirme_le) {
        const p = await CJ.auPanier(db, c, [cj.code]);
        if (p.refus.length) throw new Refus('CJ refuse la mise au panier : ' + p.refus.join(' ; '), 'intercepte');
        const cf = await CJ.confirmerPanier(db, c, [cj.code]);
        if (!cf.ok) throw new Refus('CJ ne confirme pas la commande' + (cf.refus.length ? ' : ' + cf.refus.join(' ; ') : ' (résultat ' + cf.resultat + ').'), 'intercepte');
        cj.envoi = cf.envoi; cj.confirme_le = iso();
        await poser(Object.assign({}, ap, { etat: 'creation', cj, par: par || 'louis' }), null, null);
      }
      let g = null;
      for (let k = 0; k < 3; k++) { g = await CJ.genererPaiement(db, c, cj.envoi); if (g.ok || [5, 9].indexOf(g.resultat) < 0) break; }
      if (!g.ok) throw new Refus('CJ ne génère pas le paiement' + (g.refus.length ? ' : ' + g.refus.join(' ; ') : ' (résultat ' + g.resultat + ').'), 'intercepte');
      Object.assign(cj, { paiement: g.paiement, montant_usd: g.montant_usd != null ? g.montant_usd : cj.montant_usd, paiement_le: iso(), statut: 'UNPAID' });
      return poser(Object.assign({}, ap, { etat: 'a_payer', erreur: null, cj, par: par || 'louis' }), null, null);
    } catch (e) {
      if (e.refus && e.code === 'intercepte') throw e;
      // CJ occupé ou injoignable : la commande reste où elle en est, on reprendra (rien n'est perdu, le numéro est le même)
      await raté(e.message, cj.orderId ? 'creation' : 'pret');
      throw e;
    }
  });
}

// LE paiement. Sur le clic de Louis (le montant qu'il a vu), ou par le mode automatique sous ses plafonds.
async function payer(db, c, b, cmd, o) {
  o = o || {};
  if (!CJ.branche(c)) throw new Refus('Branche d\'abord ta clé CJ (Réglages du Comptoir).', 'cle');
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = JSON.parse(JSON.stringify(X.obj(frais.appro))), cj = X.obj(ap.cj);
    if (ap.etat === 'payee' || ap.etat === 'expediee' || ap.etat === 'livree') return frais;
    if (ap.etat !== 'a_payer' || !cj.orderId) throw new Refus('Cette commande n\'est pas prête à être payée.');
    if (!vivante(frais)) throw new Refus('Cette commande est ' + (K.STATUTS_COMMANDE[frais.statut] || frais.statut).toLowerCase() + ' : on ne paie pas le fournisseur.');
    const montant = Number(cj.montant_usd);
    if (!(montant > 0)) throw new Refus('CJ n\'a pas donné le montant de cette commande.');
    // le montant payé est celui que Louis a sous les yeux, au centime (un montant absent ou illisible ne passe pas)
    if (o.par !== 'auto' && !(Math.abs(Number(o.montant_usd) - montant) <= 0.004)) throw new Refus('Le montant a changé : CJ demande ' + dollars(montant) + '. Vérifie et confirme.', 'montant');
    // le mode automatique se revérifie ici, sur la boutique relue à l'instant : allumé, correspondance confirmée, sous le plafond
    if (o.par === 'auto') {
      const rb = reglageDe(await pourCommande(db, await db.one('hq_boutiques', { eq: { id: frais.boutique_id } })));
      if (!rb.auto || !rb.confirme_le) throw new Refus('Le mode automatique n\'est plus allumé pour cette boutique.', 'auto');
      if (montant > rb.plafond_usd) throw new Refus('Au-dessus du plafond par commande (' + rb.plafond_usd + ' $).', 'plafond');
    }
    const bac = cj.bac_a_sable === true;
    if (bac !== (frais.test === true)) throw new Refus('Commande d\'essai et commande réelle ne se mélangent pas.');
    const fini = async (paye) => {
      const taux = await E.usdEnEur(db);
      const cout = bac ? null : { usd: montant, eur: r2(montant * taux), taux, le: iso() };
      return poser(Object.assign({}, ap, { etat: 'payee', erreur: null, incertain: null, cj: Object.assign({}, cj, { paye_le: iso(), statut: paye || 'UNSHIPPED' }), cout, par: o.par || ap.par || 'louis' }),
        frais.statut === 'payee' ? { statut: 'preparation' } : null, bac ? 'Fournisseur : paiement simulé (bac à sable), rien n\'est débité' : 'Payée chez CJ : ' + dollars(montant) + (o.par === 'auto' ? ' (mode automatique)' : ''));
    };
    if (bac) { await CJ.bacPayer(db, c, cj.orderId); return fini('UNSHIPPED'); }
    if (!cj.envoi || !cj.paiement) throw new Refus('Le paiement n\'est pas généré chez CJ : relance la commande.');
    // un paiement généré vaut 24 heures : au-delà il se régénère, et le montant se confirme de nouveau
    if (cj.paiement_le && Date.now() - Date.parse(cj.paiement_le) > PAIEMENT_MAX_H * 3600000) {
      const g = await CJ.genererPaiement(db, c, cj.envoi);
      if (!g.ok) throw new Refus('CJ ne régénère pas le paiement (résultat ' + g.resultat + ').');
      const avant = montant;
      Object.assign(cj, { paiement: g.paiement, montant_usd: g.montant_usd != null ? g.montant_usd : montant, paiement_le: iso() });
      await poser(Object.assign({}, ap, { cj }), null, null);
      if (Math.abs(Number(cj.montant_usd) - avant) > 0.004) throw new Refus('Le montant a changé : CJ demande ' + dollars(Number(cj.montant_usd)) + '. Vérifie et confirme.', 'montant');
    }
    const s = await CJ.solde(db, c).catch(() => null);
    if (s && s.usd != null && s.usd + 0.004 < montant) throw new Refus('Solde CJ insuffisant : ' + dollars(s.usd) + ' pour ' + dollars(montant) + '. Recharge ton portefeuille CJ, puis reviens payer.', 'solde');
    // l'état « paiement » est écrit AVANT l'appel : si la réponse se perd, on saura qu'un paiement a pu partir
    await poser(Object.assign({}, ap, { etat: 'paiement', paiement_tente_le: iso(), cj, par: o.par || ap.par || 'louis' }), null, null);
    try { await CJ.payer(db, c, cj.envoi, cj.paiement); }
    catch (e) {
      if (e.code === 'solde' || e.code === 'paiement_restreint' || e.code === 'limite') { await poser(Object.assign({}, ap, { etat: 'a_payer', erreur: court(e.message, 200), cj }), null, null); throw new Refus(e.code === 'solde' ? 'Solde CJ insuffisant : recharge ton portefeuille CJ, puis reviens payer.' : e.message, e.code); }
      // réponse perdue, CJ occupé, refus flou : on ne rejoue rien, on relit la commande
      const v = await CJ.detailCommande(db, c, cj.numero || cj.orderId).catch(() => null);
      if (v && PAYES_CJ.has(v.statut)) return fini(v.statut);
      if (v && v.statut === 'UNPAID') { await poser(Object.assign({}, ap, { etat: 'a_payer', erreur: 'Le paiement n\'est pas passé (' + court(e.message, 120) + '). Rien n\'a été débité.', cj }), null, null); throw new Refus('Le paiement n\'est pas passé : rien n\'a été débité. ' + court(e.message, 140)); }
      await poser(Object.assign({}, ap, { etat: 'paiement', incertain: true, erreur: 'Réponse de CJ perdue pendant le paiement : la tour relit la commande avant toute autre tentative.', cj }), null, null);
      throw new Refus('La réponse de CJ s\'est perdue pendant le paiement. Rien n\'est rejoué : la tour relit la commande dans quelques minutes.', 'incertain');
    }
    return fini('UNSHIPPED');
  });
}
// Un paiement dont on ne connaît pas l'issue : on relit la commande chez CJ, jamais de second paiement à l'aveugle
async function leverDoute(db, c, cmd) {
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = JSON.parse(JSON.stringify(X.obj(frais.appro))), cj = X.obj(ap.cj);
    if (ap.etat !== 'paiement') return frais;
    const v = await CJ.detailCommande(db, c, cj.numero || cj.orderId);
    if (PAYES_CJ.has(v.statut)) {
      const taux = await E.usdEnEur(db), montant = Number(cj.montant_usd) || 0;
      return poser(Object.assign({}, ap, { etat: 'payee', incertain: null, erreur: null, cj: Object.assign({}, cj, { paye_le: iso(), statut: v.statut }), cout: { usd: montant, eur: r2(montant * taux), taux, le: iso() } }), frais.statut === 'payee' ? { statut: 'preparation' } : null, 'Payée chez CJ : ' + dollars(montant) + ' (confirmé après relecture)');
    }
    if (v.statut === 'UNPAID' || v.statut === 'IN_CART' || v.statut === 'CREATED') return poser(Object.assign({}, ap, { etat: 'a_payer', incertain: null, erreur: 'Le paiement n\'était pas passé : rien n\'a été débité.', cj: Object.assign({}, cj, { statut: v.statut }) }), null, null);
    return frais;
  });
}

// Le suivi : ce que CJ dit de la commande, reporté sur celle du client
async function suivre(db, c, b, cmd) {
  const v = await CJ.detailCommande(db, c, ((cmd.appro || {}).cj || {}).numero || ((cmd.appro || {}).cj || {}).orderId);
  let aPrevenir = false, annulee = false;
  const apres = await changer(db, cmd.id, async (frais, poser) => {
    const ap = JSON.parse(JSON.stringify(X.obj(frais.appro))), cj = Object.assign({}, X.obj(ap.cj), { statut: v.statut || (ap.cj || {}).statut, vu_le: iso() });
    if (['payee', 'expediee'].indexOf(ap.etat) < 0) return frais;
    if (v.statut === 'CANCELLED' || v.statut === 'TRASH') { annulee = true; return poser(Object.assign({}, ap, { etat: 'annulee_fournisseur', cj, erreur: 'CJ a annulé cette commande.' }), null, 'Fournisseur : commande annulée par CJ'); }
    const extra = {};
    let quoi = null;
    if (v.suivi && (frais.suivi || {}).numero !== v.suivi) {
      extra.suivi = { numero: v.suivi, transporteur: v.transporteur || ap.logistique || '', url: v.suivi_url || '' };
      cj.suivi = v.suivi;
    }
    if (v.statut === 'SHIPPED' && !cj.parti_vu_le) cj.parti_vu_le = iso();
    const sansNumero = v.statut === 'SHIPPED' && !v.suivi && Date.now() - Date.parse(cj.parti_vu_le || iso()) > 86400000;
    if (v.statut === 'DELIVERED' && ['payee', 'preparation', 'expediee'].indexOf(frais.statut) >= 0) { extra.statut = 'livree'; ap.etat = 'livree'; quoi = 'Livrée (suivi du fournisseur)'; }
    else if ((v.suivi || sansNumero) && ['payee', 'preparation'].indexOf(frais.statut) >= 0) { extra.statut = 'expediee'; ap.etat = 'expediee'; quoi = 'Expédiée' + (v.suivi ? ' : suivi ' + v.suivi : ''); aPrevenir = true; }
    else if (v.statut === 'DELIVERED') ap.etat = 'livree';
    else if (frais.statut === 'expediee') ap.etat = 'expediee';
    return poser(Object.assign({}, ap, { cj }), Object.keys(extra).length ? extra : null, quoi);
  });
  return { cmd: apres, aPrevenir, annulee };
}

// Une commande que le fournisseur a annulée repart de zéro, avec un nouveau numéro chez lui
async function repartir(db, cmd) {
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = X.obj(frais.appro), cj = X.obj(ap.cj);
    if (ap.etat !== 'annulee_fournisseur') return frais;
    return poser({ fournisseur: 'cj', etat: 'annulee', recreations: (ap.recreations || 0) + 1, ancien: cj.orderId ? { numero: cj.numero, orderId: cj.orderId, annulee_par: 'fournisseur' } : null }, null, null);
  });
}
async function annuler(db, c, cmd) {
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = JSON.parse(JSON.stringify(X.obj(frais.appro))), cj = X.obj(ap.cj);
    if (['paiement', 'payee', 'expediee', 'livree'].indexOf(ap.etat) >= 0) throw new Refus('Cette commande est déjà payée chez le fournisseur : l\'annulation se demande dans Mon CJ.');
    let note = 'Commande fournisseur annulée';
    if (cj.orderId) {
      // (CJ ne supprime qu'une commande ni confirmée ni payée ; sinon elle reste impayée chez lui, sans effet)
      const ok = await CJ.supprimerCommande(db, c, cj.orderId).then(() => true).catch(() => false);
      note = ok ? 'Commande fournisseur supprimée chez CJ' : 'Commande fournisseur abandonnée (elle reste impayée chez CJ, sans effet : tu peux la retirer dans Mon CJ)';
    }
    return poser({ fournisseur: 'cj', etat: 'annulee', recreations: (ap.recreations || 0) + (cj.orderId ? 1 : 0), ancien: cj.orderId ? { numero: cj.numero, orderId: cj.orderId } : null }, null, note);
  });
}
// Un autre fournisseur, ou sans clé : Louis a commandé lui-même, il note le coût payé
async function manuel(db, cmd, e) {
  return changer(db, cmd.id, async (frais, poser) => {
    const ap = X.obj(frais.appro);
    if (ap.fournisseur === 'cj' && ['a_payer', 'paiement', 'payee', 'expediee', 'livree'].indexOf(ap.etat) >= 0) throw new Refus('Cette commande passe déjà par CJ.');
    const eur = Number(String(e.cout_eur == null ? '' : e.cout_eur).replace(',', '.'));
    const cout = Number.isFinite(eur) && eur >= 0 && eur < 100000 ? { eur: r2(eur), le: iso() } : null;
    return poser({ fournisseur: 'manuel', etat: 'commandee', reference: court(String(e.reference || '').replace(/[<>]/g, ''), 80) || null, cout, par: 'louis' },
      frais.statut === 'payee' ? { statut: 'preparation' } : null, 'Commandée à la main chez le fournisseur' + (cout ? ' : ' + cout.eur.toFixed(2).replace('.', ',') + ' €' : ''));
  });
}
// Le bac à sable : faire avancer une commande d'essai comme si le fournisseur l'expédiait
async function simuler(db, c, cmd, quoi) {
  const ap = X.obj(cmd.appro), cj = X.obj(ap.cj);
  if (cmd.test !== true || cj.bac_a_sable !== true || !cj.orderId) throw new Refus('Seule une commande d\'essai (bac à sable) se simule.');
  if (['payee', 'expediee'].indexOf(ap.etat) < 0) throw new Refus('Paie d\'abord cette commande d\'essai (rien n\'est débité).');
  if (quoi === 'expediee') { await CJ.bacStatut(db, c, cj.orderId, 400).catch(() => null); await CJ.bacSuivi(db, c, cj.orderId, 'ESSAI' + String(cmd.id).padStart(6, '0') + 'FR'); await CJ.bacStatut(db, c, cj.orderId, 500); }
  else if (quoi === 'livree') await CJ.bacStatut(db, c, cj.orderId, 600);
  else throw new Refus('Simulation inconnue.');
  return true;
}

/* ── la veille du fournisseur : une fois par jour, le prix et le stock de chaque variante reliée ── */
const VEILLE_H = 20;                   // heures entre deux veilles d'une boutique
const HAUSSE = 0.05;                   // une variation de prix de 5 % (et d'au moins 0,20 $) se signale
async function veiller(db, c, b) {
  const r = reglageDe(b);
  if (!r.pid) return { b, faits: [] };
  let d = null, disparue = false;
  try { d = await CJ.details(db, c, r.pid); }
  catch (e) { if (e.code !== 'refus') throw e; disparue = true; }
  const faits = [], avant = r.veille, utiles = new Set(Object.values(r.correspondance));
  const vues = new Map(((d && d.variantes) || []).map((v) => [v.vid, v]));
  const prix = {}, stocks = {}, vides = [];
  for (const v of r.variantes) {
    if (!utiles.has(v.vid)) continue;
    const x = vues.get(v.vid);
    if (!x) { if (d) { vides.push(v.vid); faits.push({ quoi: 'retiree', vid: v.vid, nom: v.nom }); } continue; }
    stocks[v.vid] = x.stock;
    if (x.stock === 0) vides.push(v.vid);
    const ancien = Number((avant.prix || {})[v.vid] != null ? avant.prix[v.vid] : v.prix_usd) || 0, neuf = Number(x.prix_usd) || 0;
    prix[v.vid] = neuf || ancien;
    if (ancien > 0 && neuf > 0 && Math.abs(neuf - ancien) / ancien >= HAUSSE && Math.abs(neuf - ancien) >= 0.2) faits.push({ quoi: neuf > ancien ? 'hausse' : 'baisse', vid: v.vid, nom: v.nom, avant: ancien, apres: neuf });
  }
  const dejaVides = new Set(X.tableau(avant.ruptures));
  for (const vid of vides) if (!dejaVides.has(vid) && !faits.some((f) => f.vid === vid && f.quoi === 'retiree')) faits.push({ quoi: 'rupture', vid, nom: (r.variantes.find((v) => v.vid === vid) || {}).nom || vid });
  for (const vid of dejaVides) if (vides.indexOf(vid) < 0 && vues.has(vid)) faits.push({ quoi: 'retour', vid, nom: (r.variantes.find((v) => v.vid === vid) || {}).nom || vid });
  if (disparue && !avant.disparue) faits.push({ quoi: 'disparue' });
  const apres = await ecrire(db, b, (a) => Object.assign({}, a, {
    prix_le: d ? iso() : a.prix_le,
    variantes: d ? X.tableau(a.variantes).map((v) => (vues.has(v.vid) ? Object.assign({}, v, { prix_usd: vues.get(v.vid).prix_usd, pays: vues.get(v.vid).pays || v.pays, stock: vues.get(v.vid).stock }) : v)) : a.variantes,
    veille: { le: iso(), prix: d ? prix : (avant.prix || {}), stocks: d ? stocks : (avant.stocks || {}), ruptures: d ? vides : X.tableau(avant.ruptures), disparue: disparue || false, faits: faits.map((f) => Object.assign({ le: iso() }, f)).concat(X.tableau(avant.faits)).slice(0, 12) }
  }));
  // la liste des ruptures a changé : la boutique se republie (ses pages disent ce qui ne se commande plus)
  if (ruptures(b).join(',') !== ruptures(apres).join(',') && ['en_ligne', 'pause'].indexOf(apres.statut) >= 0) await require('../publication').ecrireEtat(db, { a_publier: true }).catch(() => null);
  return { b: apres, faits };
}
const euros2 = (x) => (Math.round(Number(x) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
// La marge d'une vente après une hausse du fournisseur : le coût d'achat suit la plus forte hausse relevée ; null tant
// que la vente gagne encore quelque chose (ou que l'offre n'a pas sa base de calcul)
function margeApresHausse(b, faits) {
  const o = X.obj(b.offre), e = X.obj(o.economie), base = e.base;
  const hausses = X.tableau(faits).filter((f) => f.quoi === 'hausse' && f.avant > 0 && f.apres > f.avant);
  if (!base || !(Number(o.prix) > 0) || !hausses.length) return null;
  const k = Math.max.apply(null, hausses.map((f) => f.apres / f.avant));
  const nouvelle = Object.assign({}, base, { achat: E.r2(Number(base.achat) * k) });
  const u = E.uniteDeVente(Object.assign({}, nouvelle, { prix: Number(o.prix) }));
  return u.marge > 0 ? null : { prix: u.prix, marge: u.marge, sans_perte: E.prixSansPerte(nouvelle) };
}
function texteVeille(b, faits) {
  const marque = (b.marque || {}).nom || b.nom, r = reglageDe(b);
  const combis = combinaisons(b), nomBoutique = (vid) => { const x = combis.filter((k) => r.correspondance[k.cle] === vid).map((k) => k.texte); return x.length ? x.join(', ') : null; };
  const lignes = faits.map((f) => {
    const ou = nomBoutique(f.vid) ? nomBoutique(f.vid) + ' (' + f.nom + ' chez CJ)' : f.nom;
    if (f.quoi === 'hausse' || f.quoi === 'baisse') return '- ' + ou + ' : le prix ' + (f.quoi === 'hausse' ? 'monte' : 'baisse') + ' de ' + dollars(f.avant) + ' à ' + dollars(f.apres) + ' (' + (f.apres > f.avant ? '+' : '-') + Math.round(Math.abs(f.apres - f.avant) / f.avant * 100) + ' %).';
    if (f.quoi === 'rupture') return '- ' + ou + ' : en rupture chez CJ.' + (r.bloquer_ruptures ? ' Cette variante ne peut plus être payée sur la boutique tant que le stock n\'est pas revenu.' : '');
    if (f.quoi === 'retiree') return '- ' + ou + ' : cette variante n\'existe plus sur la fiche CJ.' + (r.bloquer_ruptures ? ' Elle ne peut plus être payée sur la boutique.' : '');
    if (f.quoi === 'retour') return '- ' + ou + ' : de nouveau en stock, elle se vend de nouveau.';
    return '- La fiche CJ de ce produit ne répond plus : elle a peut-être été retirée du catalogue. Les commandes ne pourront plus partir chez CJ.';
  });
  // une hausse qui fait passer la vente à perte se dit en clair (le garde-fou de la marge, 25 déc.)
  const perte = margeApresHausse(b, faits);
  if (perte) lignes.push('- À ' + euros2(perte.prix) + ', chaque vente perd maintenant ' + euros2(Math.abs(perte.marge)) + ' avant même la pub : monte le prix (onglet Offre)' + (perte.sans_perte ? ', sans perte dès ' + euros2(perte.sans_perte) : '') + ', ou mets la boutique en pause.');
  const grave = faits.some((f) => ['rupture', 'retiree', 'disparue'].indexOf(f.quoi) >= 0) || !!perte;
  const sujet = 'Sami : ' + (perte ? 'la hausse du fournisseur fait vendre à perte' : grave ? 'rupture chez le fournisseur' : faits.some((f) => f.quoi === 'hausse') ? 'le prix du fournisseur a monté' : faits.some((f) => f.quoi === 'retour') ? 'de nouveau en stock' : 'le prix du fournisseur a baissé') + ' (' + marque + ')';
  return { sujet, texte: 'Veille du fournisseur de ' + marque + ' :\n\n' + lignes.join('\n') + (faits.some((f) => f.quoi === 'hausse') ? '\n\nUne hausse mange ta marge : regarde la page Pilotage, et ajuste ton prix ou change de fournisseur si elle dure.' : '') };
}

/* ── ce que la page reçoit ── */
function publique(cmd) {
  const ap = X.obj(cmd.appro);
  if (!ap.etat) return null;
  const cj = X.obj(ap.cj);
  return { fournisseur: ap.fournisseur || null, etat: ap.etat, etat_nom: ETATS[ap.etat] || ap.etat, raison: ap.raison || null, code: ap.code || null, erreur: ap.erreur || null, incertain: ap.incertain === true,
    lignes: X.tableau(ap.lignes), depuis: ap.depuis || null, depuis_change: ap.depuis_change === true, logistique: ap.logistique || null, delai: ap.delai || null, lent: ap.lent === true, transports: X.tableau(ap.transports), devis: ap.devis || null, bac_a_sable: cj.bac_a_sable === true || ap.bac_a_sable === true,
    cj: cj.orderId ? { numero: cj.numero, orderId: cj.orderId, statut: cj.statut || null, montant_usd: cj.montant_usd, produits_usd: cj.produits_usd, port_usd: cj.port_usd, ioss_usd: cj.ioss_usd || 0, suivi: cj.suivi || null, cree_le: cj.cree_le, paye_le: cj.paye_le || null, vu_le: cj.vu_le || null } : null,
    cout: ap.cout || null, reference: ap.reference || null, par: ap.par || null, maj_le: ap.maj_le || null };
}
function vueBoutique(b, c) {
  const r = reglageDe(b), combis = combinaisons(b);
  return { cle: CJ.branche(c), lie: !!r.pid, pid: r.pid, nom: r.nom, url: r.pid ? CJ.urlFiche(r.nom, r.pid) : null, lie_le: r.lie_le, variantes: r.variantes, combinaisons: combis.length > COMBIS_MAX ? [] : combis, trop: combis.length > COMBIS_MAX, correspondance: r.correspondance, confirme: !!r.confirme_le,
    manques: manques(b), pret: pretPour(b), depuis: r.depuis, entrepots: Array.from(new Set(['CN'].concat(...r.variantes.map((v) => v.pays || [])))).slice(0, 12), logistique: r.logistique, ioss: r.ioss, ioss_numero: r.ioss_numero,
    auto: r.auto, plafond_usd: r.plafond_usd, plafond_jour_usd: r.plafond_jour_usd, bloquer_ruptures: r.bloquer_ruptures, alerte_retour: r.alerte_retour, ruptures: ruptures(b),
    veille: r.veille.le ? { le: r.veille.le, stocks: X.obj(r.veille.stocks), ruptures: X.tableau(r.veille.ruptures), disparue: r.veille.disparue === true, faits: X.tableau(r.veille.faits).slice(0, 6) } : null, pressentie: fichePressentie(b), mots_cles: ((b.dossier || {}).fournisseurs || {}).mots_cles_en || null,
    manuel: (b.produit || {}).fournisseur ? { nom: b.produit.fournisseur.nom, plateforme: b.produit.fournisseur.plateforme, url: b.produit.fournisseur.url } : null };
}

/* ── Louis est prévenu (une fois par jour et par sujet) ── */
async function alerter(db, c, b, cle, sujet, texte) {
  const M = require('../../mail');
  if (!M.branchee()) return false;
  const k = 'comptoir:appro:alerte:' + c.id + ':' + cle, jour = iso().slice(0, 10);
  const deja = await db.one('hq_config', { eq: { key: k } }).catch(() => null);
  if (deja && deja.value && deja.value.jour === jour) return false;
  const to = await require('../commandes').adresseVendeur(db, b, c);
  if (!to) return false;
  await db.upsert('hq_config', { key: k, value: { jour }, updated_at: iso() }, { onConflict: 'key' });
  const base = require('../publication').tourApi().replace(/\/api\/comptoir$/, '');
  await M.envoyer({ to, subject: court(sujet, 150), text: texte + '\n\nOuvrir les commandes : ' + base + '/comptoir#/commandes', nom: 'Le Comptoir', transactionnel: true });
  return true;
}
// Ce que le mode automatique a déjà payé aujourd'hui sur ce compte
async function payeAujourdhui(db, c) {
  const depuis = new Date(Date.now() - 86400000).toISOString();
  const cmds = await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { updated_at: depuis }, limit: 400 }).catch(() => []);
  return r2(cmds.reduce((s, x) => { const ap = x.appro || {}; return s + (ap.par === 'auto' && ap.cout && String(ap.cout.le || '') > depuis ? Number(ap.cout.usd) || 0 : 0); }, 0));
}

/* ── le passage régulier ── */
// fin : l'heure où la fonction s'arrête pour de bon. tranche : le temps que ce passage s'accorde pour le travail léger
// (devis, suivis, rappels). Une commande automatique, elle, ne démarre que s'il reste deux minutes et demie devant
// elle : CJ peut être lent, et même coupée en route elle reprendrait où elle en était.
async function tick(db, fin, opts) {
  const debut = Date.now(), tranche = (opts && opts.tranche) || 0;
  const out = { devis: 0, commandes: 0, payees: 0, suivies: 0, expediees: 0 };
  const comptes = new Map(), boutiques = new Map();
  const compteDe = async (id) => { if (!comptes.has(id)) comptes.set(id, await db.one('hq_createurs', { eq: { id } }).catch(() => null)); return comptes.get(id); };
  const boutiqueDe = async (id) => { if (!boutiques.has(id)) boutiques.set(id, await pourCommande(db, await db.one('hq_boutiques', { eq: { id } }).catch(() => null)).catch(() => null)); return boutiques.get(id); };
  const temps = (marge) => Date.now() < Math.min(fin - (marge || 45000), tranche ? debut + tranche : Infinity);
  // 1. les commandes payées des 30 derniers jours, pas encore passées au fournisseur
  const depuis = new Date(Date.now() - 30 * 86400000).toISOString();
  const payees = await db.select('hq_commandes', { in: { statut: ['payee', 'preparation'] }, gte: { created_at: depuis }, order: ['id.asc'], limit: 200 }).catch(() => []);
  const autoBloque = new Map();
  for (const cmd of payees) {
    if (!temps(40000)) break;
    const ap = cmd.appro || {};
    const c = await compteDe(cmd.createur_id), b = await boutiqueDe(cmd.boutique_id);
    if (!c || c.statut !== 'active' || !b || !K.ouvert(c) || !CJ.branche(c)) continue;
    const r = reglageDe(b);
    try {
      // une fiche CJ retenue par le comparatif : le lien se propose tout seul (Louis le confirme)
      if (!r.pid && !b._enfants && fichePressentie(b) && !(b.appro || {}).essai_lien_le) {
        await ecrire(db, b, (a) => Object.assign({}, a, { essai_lien_le: iso() }));
        const l = await lier(db, c, b, fichePressentie(b)).catch(() => null);
        if (l) boutiques.set(b.id, l.b);
        continue;
      }
      if (!r.pid) continue;
      let courant = cmd;
      if (ap.etat === 'paiement' && Date.now() - Date.parse(ap.paiement_tente_le || ap.maj_le || 0) > 120000) { courant = await leverDoute(db, c, cmd).catch(() => cmd); }
      else if (!ap.etat || (ap.etat === 'bloque' && ap.code === 'lien' && pretPourCommande(b, cmd)) || (ap.etat === 'pret' && Date.now() - Date.parse((ap.devis || {}).le || 0) > 86400000)) {
        if (out.devis >= 8) continue;
        courant = await preparer(db, c, b, cmd); out.devis++;
      }
      // le mode automatique : seulement s'il est allumé, sous ses plafonds, et si le solde suit
      const a2 = (courant && courant.appro) || {};
      if (!r.auto || !pretPourCommande(b, courant) || out.commandes >= 3 || ['pret', 'a_payer', 'creation'].indexOf(a2.etat) < 0) continue;
      if (a2.etat === 'creation' && Date.now() - Date.parse(a2.maj_le || 0) < 60000) continue;
      if (Date.now() > fin - 150000) continue;
      // un paiement que Stripe juge risqué, ou contesté auprès de la banque : Sami ne le sert pas seul, Louis décide
      const risque = require('../releve').aRisque(courant);
      if (risque) { autoBloque.set(b.id, { b, c, quoi: 'risque', n: ((autoBloque.get(b.id) || {}).n || 0) + 1, detail: cmd.numero + ' : ' + risque }); continue; }
      if (a2.etat !== 'a_payer') { courant = await commander(db, c, b, courant, 'auto'); out.commandes++; }
      const cj = ((courant.appro || {}).cj) || {};
      if ((courant.appro || {}).etat !== 'a_payer') continue;
      const montant = Number(cj.montant_usd) || 0;
      if (montant > r.plafond_usd) { autoBloque.set(b.id, { b, c, quoi: 'plafond', n: ((autoBloque.get(b.id) || {}).n || 0) + 1, detail: cmd.numero + ' : ' + dollars(montant) + ' (plafond ' + r.plafond_usd + ' $)' }); continue; }
      if (!cj.bac_a_sable && (await payeAujourdhui(db, c)) + montant > r.plafond_jour_usd) { autoBloque.set(b.id, { b, c, quoi: 'plafond_jour', n: ((autoBloque.get(b.id) || {}).n || 0) + 1, detail: 'plafond du jour atteint (' + r.plafond_jour_usd + ' $)' }); continue; }
      await payer(db, c, b, courant, { par: 'auto' }); out.payees++;
    } catch (e) {
      if (e && e.code === 'solde') autoBloque.set(b.id, { b, c, quoi: 'solde', n: ((autoBloque.get(b.id) || {}).n || 0) + 1, detail: cmd.numero });
      if (e && (e.code === 'cle' || e.code === 'jeton')) break;
    }
  }
  for (const x of autoBloque.values()) {
    const marque = (x.b.marque || {}).nom || x.b.nom;
    const texte = x.quoi === 'solde' ? 'Le solde de ton compte CJ ne couvre plus les commandes de ' + marque + ' : ' + x.n + ' commande(s) attendent. Recharge ton portefeuille CJ, Sami reprendra tout seul.'
      : 'Le mode automatique de ' + marque + ' s\'est arrêté sur ' + x.n + ' commande(s) : ' + x.detail + '. Elles t\'attendent dans le Comptoir : tu peux les payer toi-même ou relever le plafond.';
    await alerter(db, x.c, x.b, x.quoi, 'Sami : ' + (x.quoi === 'solde' ? 'solde CJ insuffisant' : x.quoi === 'risque' ? 'un paiement à vérifier avant de commander' : 'des commandes fournisseur t\'attendent') + ' (' + marque + ')', x.quoi === 'risque' ? 'Je n\'ai pas commandé seul chez le fournisseur : ' + x.detail + '. Regarde la commande dans le Comptoir : si tout te semble normal, commande-la toi-même ; sinon, rembourse le client avant d\'expédier.' : texte).catch(() => null);
  }
  // 2. les commandes en route : le numéro de colis, l'expédition, la livraison
  const enRoute = (await db.select('hq_commandes', { in: { statut: ['payee', 'preparation', 'expediee'] }, gte: { created_at: new Date(Date.now() - 75 * 86400000).toISOString() }, order: ['updated_at.asc'], limit: 300 }).catch(() => []))
    .filter((x) => ['payee', 'expediee'].indexOf((x.appro || {}).etat) >= 0 && (x.appro || {}).fournisseur === 'cj' && Date.now() - Date.parse((((x.appro || {}).cj) || {}).vu_le || 0) > SUIVI_MIN * 60000);
  for (const cmd of enRoute.slice(0, 12)) {
    if (!temps()) break;
    const c = await compteDe(cmd.createur_id), b = await boutiqueDe(cmd.boutique_id);
    if (!c || c.statut !== 'active' || !b || !CJ.branche(c)) continue;
    try {
      const s = await suivre(db, c, b, cmd); out.suivies++;
      if (s.aPrevenir && s.cmd) { out.expediees++; await require('../commandes').expedierParEmail(db, b, s.cmd).catch(() => null); }
      if (s.annulee) await alerter(db, c, b, 'annulee:' + cmd.id, 'Sami : CJ a annulé la commande fournisseur de ' + cmd.numero, 'CJ a annulé la commande fournisseur de ' + cmd.numero + ' (' + ((b.marque || {}).nom || b.nom) + '). Le client, lui, a payé : recommande le produit (bouton « Recommander » de la commande) ou rembourse-le.').catch(() => null);
    } catch (e) { if (e && (e.code === 'cle' || e.code === 'jeton' || e.code === 'limite')) break; }
  }
  // 2 avant. une boutique en ligne pas encore reliée à la fiche CJ que le comparatif de Sami a retenue : le lien se fait
  // seul, sans IA (la fiche et ses variantes se lisent gratuitement chez CJ, la correspondance sûre se pose seule) ; Louis
  // confirme la correspondance avant toute commande. Sans lien, ni veille du prix et du stock, ni échantillon (Moufli, 21 déc.).
  const aRelier = (await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'pause', 'prete'] }, order: 'updated_at.asc', limit: 200 }).catch(() => []))
    .filter((b) => b.genre !== 'maison' && !reglageDe(b).pid && !(b.appro || {}).essai_lien_le && fichePressentie(b));
  for (const b of aRelier.slice(0, 2)) {
    if (!temps(30000)) break;
    const c = await compteDe(b.createur_id);
    if (!c || c.statut !== 'active' || !K.ouvert(c) || !CJ.branche(c)) continue;
    try {
      await ecrire(db, b, (a) => Object.assign({}, a, { essai_lien_le: iso() }));
      await lier(db, c, b, fichePressentie(b), { sansIa: true }); out.liees = (out.liees || 0) + 1;
    } catch (e) { if (e && (e.code === 'cle' || e.code === 'jeton' || e.code === 'limite')) break; }
  }
  // 2 bis. la veille du fournisseur : le prix et le stock des boutiques reliées et en vente, une fois par jour
  const reliees = (await db.select('hq_boutiques', { in: { statut: ['en_ligne'] }, order: 'updated_at.asc', limit: 200 }).catch(() => [])).filter((b) => reglageDe(b).pid && Date.now() - Date.parse(reglageDe(b).veille.le || 0) > VEILLE_H * 3600000);
  for (const b of reliees.slice(0, 4)) {
    if (!temps(30000)) break;
    const c = await compteDe(b.createur_id);
    if (!c || c.statut !== 'active' || !K.ouvert(c) || !CJ.branche(c)) continue;
    try {
      const v = await veiller(db, c, b); out.veilles = (out.veilles || 0) + 1;
      if (v.faits.length) { const t = texteVeille(v.b, v.faits); await alerter(db, c, v.b, 'veille:' + b.id + ':' + v.faits.map((f) => f.quoi + (f.vid || '')).join(','), t.sujet, t.texte).catch(() => null); }
    } catch (e) { if (e && (e.code === 'cle' || e.code === 'jeton' || e.code === 'limite')) break; }
  }
  // 2 ter. le retour en stock : les clients qui avaient demandé à être prévenus reçoivent leur email (un seul)
  if (temps(60000)) { const rs = await require('../retour-stock').tick(db, fin - 45000).catch(() => null); if (rs && (rs.prevenus || rs.effacees)) { out.retours = rs.prevenus; out.retours_effaces = rs.effacees; } }
  // 3. le rappel du jour : des clients ont payé depuis plus d'un jour et rien n'est commandé chez le fournisseur
  const oubliees = new Map();
  for (const x of payees) {
    if (x.statut !== 'payee' || x.test === true || Date.now() - Date.parse(x.created_at) < 86400000) continue;
    if (['paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf((x.appro || {}).etat) >= 0) continue;
    if (!oubliees.has(x.createur_id)) oubliees.set(x.createur_id, []);
    oubliees.get(x.createur_id).push(x);
  }
  for (const [cid, liste] of oubliees) {
    if (!temps(20000)) break;
    const c = await compteDe(cid), b = await boutiqueDe(liste[0].boutique_id);
    if (!c || c.statut !== 'active' || !b || !K.ouvert(c)) continue;
    const lignes = [];
    for (const x of liste.slice(0, 10)) {
      const bx = await boutiqueDe(x.boutique_id), ap = x.appro || {}, jours = Math.floor((Date.now() - Date.parse(x.created_at)) / 86400000);
      lignes.push('- ' + x.numero + ' (' + (bx ? (bx.marque || {}).nom || bx.nom : '') + '), payée il y a ' + jours + ' jour' + (jours > 1 ? 's' : '') + ' : ' + (ap.etat === 'bloque' ? 'bloquée, ' + court(ap.raison || '', 140) : ap.etat === 'a_payer' ? 'à payer chez CJ (' + dollars((ap.cj || {}).montant_usd) + ')' : ap.etat === 'annulee_fournisseur' ? 'annulée par le fournisseur, à recommander' : 'à commander'));
    }
    const n = liste.length;
    if (await alerter(db, c, b, 'attente', 'Sami : ' + n + ' commande' + (n > 1 ? 's attendent' : ' attend') + ' le fournisseur', n + ' commande' + (n > 1 ? 's payées attendent' : ' payée attend') + ' d\'être passée' + (n > 1 ? 's' : '') + ' au fournisseur :\n\n' + lignes.join('\n') + (n > 10 ? '\n- et ' + (n - 10) + ' autres' : '') + '\n\nLe client compte les jours depuis son paiement : plus tôt elle part, plus tôt il est livré.').catch(() => false)) out.rappels = (out.rappels || 0) + 1;
  }
  return out;
}

module.exports = { proposerSansIa, fusion, pourCommande, pretPourCommande, ETATS, IOSS, COMBIS_MAX, Refus, ruptures, veiller, texteVeille, reglageDe, cleVariante, combinaisons, manques, pretPour, fichePressentie, proposer, lier, regler, delier, lignesDe, choisirTransport, preparer, commander, payer, leverDoute, suivre, annuler, repartir, manuel, simuler, publique, vueBoutique, alerter, payeAujourdhui, tick, numeroCj, iossPour };
