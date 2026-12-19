'use strict';
// Le client mystère (Rose). Une fois par jour, et après chaque mise en ligne, chaque boutique en vente est visitée de
// l'extérieur, comme le ferait un client : la page répond-elle, est-ce bien la boutique, affiche-t-elle le prix du
// Comptoir, son programme et sa photo se chargent-ils, les pages que la loi demande sont-elles là, la caisse
// répond-elle, Stripe accepte-t-il les paiements, Google voit-il la bonne fiche ?
// Ce qui se répare seul est réparé (une page en retard sur le Comptoir est republiée, une fois toutes les 6 heures au
// plus). Le reste est dit à Louis : tout de suite pour une panne, une seule fois pour un point à regarder, et une
// dernière fois quand tout est rentré dans l'ordre.
// Rien n'est acheté, rien n'est écrit : la visite lit des pages publiques, pose une question de suivi sur une commande
// qui n'existe pas (pour entendre la caisse répondre) et lit l'état du compte Stripe.
const K = require('./index');
const PUB = require('./publication');
const VT = require('./vitrine');
const PAI = require('./paiement');
const LEGAL = require('./vitrine/legal');
const X = require('./equipe/commun');

const DELAI_H = 20;                // heures entre deux visites d'une boutique
const APRES_PUBLICATION_MIN = 60;  // après une mise en ligne, la boutique est revisitée (une fois par heure au plus)
const REPARER_H = 6;               // une republication de réparation par boutique, toutes les 6 heures au plus
const REPARER_MAX = 2;             // et deux d'affilée au plus : si le retard revient encore, ce n'est pas une republication qui le corrigera
const LENT_MS = 3000;              // au-delà, la page est lente
const LOURD = 600 * 1024;          // au-delà, la page (son HTML seul) est lourde
const ATTENTE_MS = 9000;           // par lecture
const JOURS = 30;                  // l'historique gardé
const PAGES = [['mentions-legales/', 'Mentions légales'], ['cgv/', 'Conditions générales de vente'], ['confidentialite/', 'Confidentialité'], ['livraison-retours/', 'Livraison et retours'], ['retractation/', 'Renoncer au contrat'], ['contact/', 'Contact'], ['suivi/', 'Suivi de commande']];
const GRAVITE = { ok: 0, info: 0, attention: 1, panne: 2 };
const iso = () => new Date().toISOString();
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const eur = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
const secondes = (ms) => (ms < 950 ? Math.max(1, Math.round(ms)) + ' ms' : (ms / 1000).toFixed(1).replace('.', ',') + ' s');

let FORCE = null;
function forcer(f) { FORCE = f; }

// Une lecture, comme un navigateur : le code, le type, le texte (ou seulement le poids), le temps mis
async function lire(url, o) {
  o = o || {};
  const t0 = Date.now(), attente = o.attente || ATTENTE_MS, ctl = new AbortController(), minuterie = setTimeout(() => ctl.abort(), attente);
  try {
    const r = await (FORCE || fetch)(url, { method: o.method || 'GET', headers: Object.assign({ 'User-Agent': 'ComptoirVisite/1.0 (controle quotidien de la boutique)', Accept: o.accept || '*/*' }, o.headers || {}), body: o.body, redirect: 'follow', signal: ctl.signal });
    const entete = (n) => (r.headers && typeof r.headers.get === 'function' ? r.headers.get(n) : null) || '';
    let corps = '', octets = 0;
    if (o.binaire) octets = (await r.arrayBuffer()).byteLength;
    else { corps = await r.text(); octets = Buffer.byteLength(corps); }
    return { ok: r.status >= 200 && r.status < 300, statut: r.status, type: String(entete('content-type')).toLowerCase(), acao: entete('access-control-allow-origin'), corps, octets, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, statut: 0, type: '', acao: '', corps: '', octets: 0, ms: Date.now() - t0, erreur: e && e.name === 'AbortError' ? 'pas de réponse en ' + Math.round(attente / 1000) + ' s' : court((e && e.message) || 'injoignable', 120) };
  } finally { clearTimeout(minuterie); }
}
const dit = (r) => r.erreur || ('code ' + r.statut);

/* ── lire une page comme elle est servie ── */
function donneesDe(html) {
  const m = /<script type="application\/json" id="cpt">([\s\S]*?)<\/script>/.exec(String(html || ''));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}
function scriptDe(html) { const m = /<script src="([^"]+)" defer><\/script>\s*<\/body>/.exec(String(html || '')); return m ? m[1].replace(/&amp;/g, '&') : null; }
function texteVisible(html) {
  return String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
}
// Ce qu'un client ne doit jamais lire : une valeur que le programme n'a pas su remplir
function texteCasse(html) {
  const t = texteVisible(html);
  const m = /\bundefined\b|\bNaN\b|\[object Object\]|\{\{[^}]*\}\}|Lorem ipsum/.exec(t);
  return m ? court(t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30), 90) : null;
}
function ficheGoogle(html) {
  const blocs = [];
  String(html || '').replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (x, j) => { try { blocs.push(JSON.parse(j)); } catch (e) { blocs.push({ casse: true }); } return x; });
  const tous = [];
  for (const b of blocs) { if (Array.isArray(b)) tous.push(...b); else if (b && Array.isArray(b['@graph'])) tous.push(...b['@graph']); else tous.push(b); }
  const produit = tous.find((x) => x && (x['@type'] === 'Product' || (Array.isArray(x['@type']) && x['@type'].indexOf('Product') >= 0)));
  const offre = produit ? (Array.isArray(produit.offers) ? produit.offers[0] : produit.offers) : null;
  const canon = /<link rel="canonical" href="([^"]+)"/.exec(String(html || ''));
  return { casse: blocs.some((x) => x && x.casse), produit: produit || null, prix: offre ? Number(offre.price != null ? offre.price : offre.lowPrice) : null, dispo: offre ? String(offre.availability || '').split('/').pop() : null,
    canonique: canon ? canon[1].replace(/&amp;/g, '&') : null, cachee: /<meta name="robots" content="[^"]*noindex/i.test(String(html || '')), titre: (/<title>([^<]*)<\/title>/.exec(String(html || '')) || [])[1] || '' };
}

// La page que le Comptoir publierait maintenant : les données de la page et l'adresse de son programme
async function attendue(db, c, b, hote) {
  // (une maison se rend avec ses produits en ligne ; un produit d'une maison avec sa maison, comme à la publication)
  const MS = require('./maisons');
  const m = K.dansMaison(b) ? await db.one('hq_boutiques', { eq: { id: b.maison_id } }).catch(() => null) : null;
  const bx = m ? K.avecMaison(b, m) : b;
  const ctx = PUB.contexteLive(bx, hote, await PUB.vendeurDe(db, c), c ? PAI.cleDe(c) : null);
  if (K.estMaison(b)) PUB.contexteMaison(ctx, b, await MS.produits(db, b, ['en_ligne']));
  else if (m) PUB.contexteMaison(ctx, m, await MS.produits(db, m, ['en_ligne']), bx);
  return { D: donneesDe(VT.rendrePage(bx, ctx, 'accueil')), js: ctx.urlJs };
}
const ECARTS = [['lots', 'le prix'], ['api', 'l\'adresse de la caisse'], ['v', 'l\'ouverture des ventes'], ['t', 'le mode de paiement (essai ou réel)'], ['rup', 'les ruptures'], ['liv', 'la livraison'], ['var', 'les options'], ['p', 'le nom du produit'], ['n', 'le nom de la boutique'], ['imgs', 'les photos']];
function ecarts(vu, voulu) {
  const out = [];
  for (const [k, nom] of ECARTS) if (JSON.stringify((vu || {})[k]) !== JSON.stringify((voulu || {})[k])) out.push({ cle: k, nom });
  if (!out.length && JSON.stringify(vu) !== JSON.stringify(voulu)) out.push({ cle: 'autre', nom: 'des réglages' });
  return out;
}

/* ── la visite ── */
async function visiter(db, c, b, opts) {
  opts = opts || {};
  const le = iso(), e = await PUB.lireEtat(db).catch(() => ({})), base = PUB.url(e, b);
  // une maison : son accueil n'a pas de produit à lui ; un produit d'une maison : ses pages communes (le légal, le plan du
  // site) sont celles de la maison, et sa page porte le panier de la maison (D.s) avec son propre nom (D.pr)
  const maisonDe = K.dansMaison(b) ? await db.one('hq_boutiques', { eq: { id: b.maison_id } }).catch(() => null) : null;
  const estMaison = K.estMaison(b), baseCommune = maisonDe ? PUB.url(e, maisonDe) || base : base;
  const sienne = (d) => !!d && (d.s === b.slug || (!!maisonDe && d.pr === b.slug && d.s === maisonDe.slug));
  const avant = X.obj(b.visite), points = [], enRoute = !!(e.en_cours || e.a_publier);
  const note = (id, nom, etat, detail) => { points.push({ id, nom, etat, detail: detail ? court(detail, 320) : null }); };
  let page = null, D = null, derive = [];
  if (!base) note('page', 'La page répond', 'panne', 'La boutique n\'a pas encore d\'adresse : elle n\'a jamais été publiée.');
  else {
    const origine = new URL(base).origin;
    const ici = (u) => { try { const x = new URL(u, base); return x.origin === origine ? x.href : null; } catch (err) { return null; } };
    page = await lire(base, { accept: 'text/html' });
    if (!page.ok || page.type.indexOf('text/html') < 0) { note('page', 'La page répond', 'panne', 'La page d\'accueil ne répond pas (' + dit(page) + ') : personne ne peut voir la boutique.'); derive.push({ cle: 'page', nom: 'la page d\'accueil' }); }
    else {
      const lente = page.ms > (opts.lent_ms || LENT_MS), lourde = page.octets > LOURD;
      note('page', 'La page répond', lente || lourde ? 'attention' : 'ok', lente ? 'Elle met ' + secondes(page.ms) + ' à répondre : c\'est lent, des clients partent avant de la voir.' : lourde ? 'Elle pèse ' + Math.round(page.octets / 1024) + ' Ko : c\'est lourd pour un téléphone.' : 'En ' + secondes(page.ms) + ' (' + Math.round(page.octets / 1024) + ' Ko).');
      D = donneesDe(page.corps);
      const casse = texteCasse(page.corps);
      if (!sienne(D)) { note('contenu', 'C\'est bien la boutique', 'panne', 'La page servie n\'est pas celle de la boutique (page de pause, page d\'erreur ou ancienne page) : personne ne peut acheter.'); derive.push({ cle: 'page', nom: 'la page d\'accueil' }); }
      else if (casse) note('contenu', 'C\'est bien la boutique', 'attention', 'Un texte cassé est visible sur la page : « ' + casse + ' ».');
      else note('contenu', 'C\'est bien la boutique', 'ok', 'Le produit, le prix et les boutons d\'achat sont sur la page.');
    }
    if (sienne(D)) {
      // la page affiche-t-elle ce que le Comptoir publierait maintenant ?
      const voulu = await attendue(db, c, b, e.hote);
      const js = scriptDe(page.corps);
      derive = ecarts(D, voulu.D);
      if (js !== voulu.js) derive.push({ cle: 'programme', nom: 'la version du programme' });
      const prixVu = ((D.lots || [])[0] || {}).total, prixVoulu = (((voulu.D || {}).lots || [])[0] || {}).total;
      if (!derive.length) note('ajour', 'La page est à jour', 'ok', 'Elle affiche le prix du Comptoir' + (prixVu != null ? ' (' + eur(prixVu) + ')' : '') + ', ses options et ses délais.');
      else if (enRoute) note('ajour', 'La page est à jour', 'info', 'Une mise en ligne est en route : la page rattrape le Comptoir dans une minute ou deux (' + derive.map((x) => x.nom).join(', ') + ').');
      else note('ajour', 'La page est à jour', 'attention', 'La boutique en ligne est en retard sur le Comptoir : ' + derive.map((x) => x.nom).join(', ') + (derive.some((x) => x.cle === 'lots') && prixVu != null && prixVoulu != null ? ' (' + eur(prixVu) + ' en ligne, ' + eur(prixVoulu) + ' dans le Comptoir)' : '') + '.');

      // le reste se lit en même temps : le programme, la photo, les pages obligatoires, le plan du site, la caisse
      const urlJs = js ? ici(js) : null, urlPhoto = (D.imgs || [])[0] ? ici(D.imgs[0]) : null;
      const [rJs, rPhoto, rPlan, rCaisse, ...rPages] = await Promise.all([
        urlJs ? lire(urlJs) : null,
        urlPhoto ? lire(urlPhoto, { binaire: true }) : null,
        lire(baseCommune + 'sitemap.xml'),
        lire(PUB.tourApi(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8', Origin: origine }, body: JSON.stringify({ op: 'suivi', boutique: b.slug, numero: 'ZZZ-0000', email: 'visite@controle.invalid' }) })
      ].concat(PAGES.map((p) => lire(baseCommune + p[0], { accept: 'text/html' }))));

      if (!js) note('programme', 'Le programme de la page se charge', 'panne', 'La page n\'appelle plus son programme : les boutons d\'achat ne répondent pas.');
      else if (!urlJs) note('programme', 'Le programme de la page se charge', 'attention', 'Le programme de la page vient d\'une autre adresse que la boutique.');
      else if (!rJs.ok || rJs.octets < 500 || rJs.type.indexOf('javascript') < 0) note('programme', 'Le programme de la page se charge', 'panne', 'Le programme de la page ne se charge pas (' + dit(rJs) + ') : les boutons d\'achat ne répondent pas.');
      else note('programme', 'Le programme de la page se charge', 'ok', Math.round(rJs.octets / 1024) + ' Ko, en ' + secondes(rJs.ms) + '.');

      if (estMaison) note('photo', 'La photo du produit se charge', 'ok', 'Les photos sont sur les pages des produits de la maison.');
      else if (!(D.imgs || []).length) note('photo', 'La photo du produit se charge', 'attention', 'La boutique n\'a aucune photo du produit.');
      else if (!urlPhoto) note('photo', 'La photo du produit se charge', 'attention', 'La photo vient d\'une autre adresse que la boutique.');
      else if (!rPhoto.ok || rPhoto.type.indexOf('image/') !== 0 || rPhoto.octets < 1) note('photo', 'La photo du produit se charge', 'panne', 'La première photo du produit ne se charge pas (' + dit(rPhoto) + ') : la page s\'ouvre sur un cadre vide.');
      else note('photo', 'La photo du produit se charge', 'ok', 'La première photo s\'affiche.');

      const absentes = PAGES.filter((p, k) => { const r = rPages[k]; return !r.ok || r.type.indexOf('text/html') < 0 || texteVisible(r.corps).indexOf(p[1]) < 0; }).map((p) => p[1]);
      if (absentes.length) note('pages', 'Les pages obligatoires sont là', 'panne', (absentes.length > 1 ? 'Pages absentes ou vides : ' : 'Page absente ou vide : ') + absentes.join(', ') + '. La loi les demande pour vendre.');
      else note('pages', 'Les pages obligatoires sont là', 'ok', 'Mentions légales, CGV, confidentialité, livraison et retours, rétractation, contact et suivi répondent.');

      const g = ficheGoogle(page.corps), soucis = [];
      if (estMaison) { if (g.casse) soucis.push('les données pour Google sont illisibles'); }
      else if (g.casse || !g.produit) soucis.push('la fiche produit pour Google est absente ou illisible');
      else {
        if (prixVu != null && g.prix != null && Math.abs(g.prix - prixVu) > 0.005) soucis.push('Google lit ' + eur(g.prix) + ' alors que la page affiche ' + eur(prixVu));
        const toutVide = (D.rup || []).length > 0 && require('./equipe/appro').combinaisons(b).every((x) => (D.rup || []).indexOf(x.cle) >= 0);
        const dispoVoulue = !D.v ? 'PreOrder' : toutVide ? 'OutOfStock' : 'InStock', DISPO = { PreOrder: 'bientôt en vente', OutOfStock: 'en rupture', InStock: 'en stock' };
        if (g.dispo && g.dispo !== dispoVoulue) soucis.push('Google lit « ' + (DISPO[g.dispo] || g.dispo) + ' » alors que la boutique est « ' + DISPO[dispoVoulue] + ' »');
      }
      // tant que les ventes sont fermées, la boutique demande elle-même à Google d'attendre : ce n'est pas un souci
      if (D.v && g.cachee) soucis.push('la boutique vend, mais sa page demande à Google de ne pas la montrer (noindex)');
      if (!g.titre.trim()) soucis.push('la page n\'a pas de titre');
      if (D.v && g.canonique !== base) soucis.push('l\'adresse officielle de la page (canonique) ' + (g.canonique ? 'n\'est pas la sienne' : 'manque'));
      if (!rPlan.ok || rPlan.corps.indexOf('<loc>' + base) < 0) soucis.push('le plan du site (sitemap) ne répond pas ou ne cite pas la boutique');
      note('google', 'Google voit la bonne fiche', soucis.length ? 'attention' : 'ok', soucis.length ? (soucis.join(' ; ') + '.').replace(/^./, (x) => x.toUpperCase()) : D.v ? 'Titre, fiche produit (prix, disponibilité), adresse officielle et plan du site sont cohérents.' : 'La fiche produit est cohérente. La page attend l\'ouverture des ventes pour se montrer à Google.');

      let reponse = null;
      try { reponse = JSON.parse(rCaisse.corps || 'null'); } catch (err) { reponse = null; }
      const caisseOk = [400, 404].indexOf(rCaisse.statut) >= 0 && reponse && typeof reponse.erreur === 'string' && (rCaisse.acao === '*' || rCaisse.acao === origine);
      note('caisse', 'La caisse répond', caisseOk ? 'ok' : 'panne', caisseOk ? 'La tour répond à la boutique en ' + secondes(rCaisse.ms) + ' (paiement, suivi, contact).' : 'La tour ne répond pas à la boutique (' + (rCaisse.statut >= 200 && rCaisse.statut < 500 && !(rCaisse.acao === '*' || rCaisse.acao === origine) ? 'réponse refusée par le navigateur' : dit(rCaisse)) + ') : aucun client ne peut payer, suivre sa commande ni écrire.');
    }
  }

  // Stripe : la clé est-elle encore acceptée, le compte peut-il encaisser ?
  const ventes = K.reglagesDe(maisonDe || b).ventes && K.ouvert(c), cle = c ? PAI.cleDe(c) : null;
  if (!cle) note('paiement', 'Le paiement peut s\'ouvrir', ventes ? 'panne' : 'info', ventes ? 'Les ventes sont ouvertes mais Stripe n\'est pas branché : aucun paiement ne peut s\'ouvrir.' : 'Stripe n\'est pas branché : la boutique ne vend pas encore.');
  else {
    let refus = null, compte = null;
    try { await PAI.requete(cle.cle, 'GET', '/checkout/sessions', { limit: 1 }); }
    catch (err) { refus = err && err.statut === 401 ? 'Stripe refuse la clé (expirée, supprimée ou remplacée)' : err && err.statut === 403 ? 'la clé limitée n\'a plus le droit de créer des paiements (Checkout Sessions : écriture)' : 'injoignable'; }
    if (!refus) { try { compte = await PAI.requete(cle.cle, 'GET', '/account'); } catch (err) { compte = null; } }   // une clé limitée peut ne pas pouvoir lire le compte : on n'en déduit rien
    const exig = compte ? X.obj(compte.requirements) : {};
    if (refus === 'injoignable') note('paiement', 'Le paiement peut s\'ouvrir', 'attention', 'Stripe n\'a pas répondu pendant la visite : à revoir à la prochaine.');
    else if (refus) note('paiement', 'Le paiement peut s\'ouvrir', ventes ? 'panne' : 'attention', refus.charAt(0).toUpperCase() + refus.slice(1) + ' : aucun paiement ne peut s\'ouvrir. Colle une clé valide dans Réglages.');
    else if (compte && compte.charges_enabled === false) note('paiement', 'Le paiement peut s\'ouvrir', ventes ? 'panne' : 'attention', 'Stripe n\'accepte pas les paiements sur ce compte' + (exig.disabled_reason ? ' (' + court(exig.disabled_reason, 60) + ')' : '') + ' : termine ce que Stripe te demande dans ton tableau de bord.');
    else if (!ventes) note('paiement', 'Le paiement peut s\'ouvrir', 'info', 'Stripe répond. Les ventes sont fermées : tu les ouvres d\'un clic quand tu veux vendre.');
    else if (cle.mode === 'test') note('paiement', 'Le paiement peut s\'ouvrir', 'attention', 'Stripe répond, mais avec une clé d\'essai : la boutique est en ligne et aucun vrai paiement n\'est encaissé.');
    else if (compte && X.tableau(exig.currently_due).length) note('paiement', 'Le paiement peut s\'ouvrir', 'attention', 'Stripe répond, mais attend ' + exig.currently_due.length + ' information' + (exig.currently_due.length > 1 ? 's' : '') + ' de ta part : sans elles, les paiements peuvent être suspendus.');
    else if (compte && compte.payouts_enabled === false) note('paiement', 'Le paiement peut s\'ouvrir', 'attention', 'Stripe encaisse, mais les virements vers ta banque sont suspendus : regarde ton tableau de bord Stripe.');
    else note('paiement', 'Le paiement peut s\'ouvrir', 'ok', 'Stripe accepte la clé' + (compte ? ' et le compte peut encaisser' : '') + '.');
  }

  // ce que la tour sait sans sortir : les emails, le vendeur, le fournisseur
  const M = require('../mail');
  note('emails', 'Les emails partent', M.branchee() ? 'ok' : 'attention', M.branchee() ? 'La boîte de la tour est branchée (confirmation de commande, expédition, réponses).' : 'La boîte mail de la tour n\'est pas branchée : ni confirmation de commande, ni email d\'expédition.');
  const manques = LEGAL.manques(await PUB.vendeurDe(db, c).catch(() => null));
  note('vendeur', 'Le vendeur est identifié', manques.length ? 'attention' : 'ok', manques.length ? 'Il manque ' + manques.join(', ') + ' : les mentions légales sont incomplètes.' : 'Nom, adresse, SIRET et email de contact sont dans les mentions légales.');
  const AP = require('./equipe/appro'), ra = AP.reglageDe(b);
  if (estMaison) note('fournisseur', 'Le fournisseur suit', 'info', 'Chaque produit de la maison a sa fiche chez le fournisseur : Sami les commande ensemble.');
  else if (!ra.pid) note('fournisseur', 'Le fournisseur suit', 'info', 'Le produit n\'est pas relié à une fiche fournisseur : chaque commande se passe à la main.');
  else if (ra.veille.disparue) note('fournisseur', 'Le fournisseur suit', 'panne', 'La fiche du fournisseur ne répond plus : les commandes ne peuvent plus partir.');
  else if (!AP.pretPour(b)) note('fournisseur', 'Le fournisseur suit', 'attention', 'La correspondance des variantes n\'est pas confirmée : Sami ne peut pas préparer les commandes.');
  else { const rup = AP.ruptures(b), tout = AP.combinaisons(b).length; note('fournisseur', 'Le fournisseur suit', rup.length && rup.length >= tout ? 'attention' : 'ok', rup.length && rup.length >= tout ? 'Tout est en rupture chez le fournisseur : la boutique ne peut rien vendre pour l\'instant.' : rup.length ? rup.length + ' option' + (rup.length > 1 ? 's' : '') + ' en rupture, les autres se vendent.' : 'Produit relié, correspondance confirmée, stock présent.'); }

  // le bilan, et la réparation de ce qui se répare seul
  const etat = points.reduce((s, p) => (GRAVITE[p.etat] > GRAVITE[s] ? p.etat : s), 'ok');
  let reparation = avant.reparation || null, repare = false;
  const essais = (reparation && reparation.essais) || 0;
  if (!derive.length && reparation && essais) reparation = Object.assign({}, reparation, { essais: 0 });      // la page est à jour : le compte repart de zéro
  if (derive.length && !enRoute && essais < REPARER_MAX && (!reparation || Date.now() - Date.parse(reparation.le) > REPARER_H * 3600000)) {
    await PUB.ecrireEtat(db, { a_publier: true }).catch(() => null);
    reparation = { le, quoi: derive.map((x) => x.nom), essais: essais + 1 }; repare = true;
    const p = points.find((x) => x.id === 'ajour') || points.find((x) => x.id === 'contenu' || x.id === 'page'); if (p) p.detail = court(p.detail + ' Elle se republie toute seule ; Rose repasse juste après.', 320);
  }
  // l'historique : un état par jour, le pire de la journée
  const jour = le.slice(0, 10), anciens = X.tableau(avant.jours).filter((x) => x && x.j), duJour = anciens.find((x) => x.j === jour);
  const jours = anciens.filter((x) => x.j !== jour).concat([{ j: jour, etat: duJour && GRAVITE[duJour.etat] > GRAVITE[etat] ? duJour.etat : etat }]).slice(-JOURS);
  const soucis = points.filter((p) => GRAVITE[p.etat] > 0), signature = soucis.map((p) => p.id + ':' + p.etat).sort().join(',');
  const v = { le, etat, ms: page ? page.ms : null, octets: page ? page.octets : null, points, reparation, depuis: etat === 'ok' ? null : (avant.etat === etat && avant.depuis) || le, jours, signature, alerte: avant.alerte || null, par: opts.par || 'rose' };

  // Louis est prévenu : une panne tout de suite (puis une fois par jour tant qu'elle dure), un point à regarder une
  // seule fois, sauf un simple retard que la republication vient de corriger ; et quand tout rentre dans l'ordre
  const seulRetard = soucis.length === 1 && soucis[0].id === 'ajour' && repare;      // un simple retard, déjà en cours de réparation
  const nom = (b.marque || {}).nom || b.nom;
  const panneDite = !!(avant.alerte && (avant.alerte.etat === 'panne' || avant.alerte.panne));   // une panne a été annoncée : sa fin le sera aussi
  if (etat === 'ok') {
    if (panneDite) await prevenir(db, c, b, 'ok:' + le.slice(0, 13), 'Rose : ' + nom + ' est rentrée dans l\'ordre', 'La visite de ' + heure(le) + ' ne trouve plus rien à redire sur ' + nom + ' : la page répond, le paiement peut s\'ouvrir, les pages obligatoires sont là.').catch(() => null);
    v.alerte = null;
  } else if (!seulRetard && (etat === 'panne' || !avant.alerte || avant.alerte.signature !== signature)) {
    const envoye = await prevenir(db, c, b, (etat === 'panne' ? 'panne' : 'attention:' + signature), 'Rose : ' + nom + (etat === 'panne' ? ' a une panne' : ' : ' + (soucis.length > 1 ? soucis.length + ' points à regarder' : 'un point à regarder')),
      (panneDite && etat !== 'panne' ? 'La panne signalée plus tôt est réparée. Il reste ceci.\n\n' : '') + 'J\'ai visité ' + nom + ' comme un client (' + (base || 'pas encore d\'adresse') + ').\n\n' + soucis.map((p) => '- ' + (p.etat === 'panne' ? 'PANNE' : 'À regarder') + ' · ' + p.nom + ' : ' + p.detail).join('\n') + '\n\n' + (points.length - soucis.length) + ' autre' + (points.length - soucis.length > 1 ? 's points vont' : ' point va') + ' bien.' + (repare ? '\n\nLa boutique se republie toute seule pour rattraper le Comptoir ; je repasse juste après.' : '')).catch(() => false);
    if (envoye || !avant.alerte) v.alerte = { le, etat, signature };
    else if (panneDite && etat !== 'panne') v.alerte = Object.assign({}, avant.alerte, { panne: true });     // la fin de la panne reste à dire
  } else if (panneDite) v.alerte = Object.assign({}, avant.alerte, { panne: true });

  await db.update('hq_boutiques', { visite: v }, { eq: { id: b.id } });
  return { visite: v, repare };
}
const heure = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

// Un email à Louis, une fois par jour et par sujet (la clé), avec le lien de la boutique dans le Comptoir
async function prevenir(db, c, b, cle, sujet, texte) {
  const M = require('../mail');
  if (!M.branchee()) return false;
  const k = 'comptoir:visite:alerte:' + b.id + ':' + court(cle, 160), jour = iso().slice(0, 10);
  const deja = await db.one('hq_config', { eq: { key: k } }).catch(() => null);
  if (deja && deja.value && deja.value.jour === jour) return false;
  const to = await require('./commandes').adresseVendeur(db, b, c);
  if (!to) return false;
  await db.upsert('hq_config', { key: k, value: { jour }, updated_at: iso() }, { onConflict: 'key' });
  const tour = PUB.tourApi().replace(/\/api\/comptoir$/, '');
  await M.envoyer({ to, subject: court(sujet, 150), text: texte + '\n\nOuvrir la boutique dans le Comptoir : ' + tour + '/comptoir#/b/' + b.id, nom: 'Le Comptoir', transactionnel: true });
  return true;
}

/* ── ce que voit Louis ── */
function publique(b) {
  const v = X.obj((b || {}).visite);
  if (!v.le) return { le: null, etat: null, points: [], jours: [], delai_h: DELAI_H };
  return { le: v.le, etat: v.etat, ms: v.ms, octets: v.octets, points: X.tableau(v.points), depuis: v.depuis || null, jours: X.tableau(v.jours), reparation: v.reparation || null, par: v.par || 'rose', delai_h: DELAI_H };
}
// La ligne de Rose dans la chaîne de la boutique
function service(b) {
  const v = X.obj((b || {}).visite);
  if (!v.le) return { etat: 'attente', note: null };
  const soucis = X.tableau(v.points).filter((p) => GRAVITE[p.etat] > 0);
  if (v.etat === 'panne') return { etat: 'erreur', note: null, erreur: (soucis.find((p) => p.etat === 'panne') || {}).detail || 'Une panne' };
  if (v.etat === 'attention') return { etat: 'en_cours', note: soucis.length + ' point' + (soucis.length > 1 ? 's' : '') + ' à regarder' };
  return { etat: 'fait', note: 'Dernière visite à ' + heure(v.le) };
}
// Une boutique à visiter : jamais vue, vue il y a plus de 20 heures, ou remise en ligne depuis (une fois par heure au
// plus, sauf si la dernière visite a demandé une réparation : on veut savoir vite si elle a pris)
function due(b, maintenant) {
  const v = X.obj(b.visite), t = maintenant || Date.now();
  if (!v.le) return true;
  const age = t - Date.parse(v.le);
  if (age > DELAI_H * 3600000) return true;
  if (!b.publie_le || Date.parse(b.publie_le) <= Date.parse(v.le)) return false;
  return age > APRES_PUBLICATION_MIN * 60000 || !!(v.reparation && v.reparation.le === v.le);
}

/* ── le passage régulier ── */
async function tick(db, fin) {
  const out = { visites: 0, pannes: 0, reparations: 0 };
  const e = await PUB.lireEtat(db).catch(() => ({}));
  if (e.en_cours || e.a_publier) return out;                 // une mise en ligne est en route : on visite après
  const bs = (await db.select('hq_boutiques', { eq: { statut: 'en_ligne' }, order: 'updated_at.asc', limit: 200 }).catch(() => [])).filter((b) => b.publie_le && due(b));
  bs.sort((x, y) => Date.parse(X.obj(x.visite).le || 0) - Date.parse(X.obj(y.visite).le || 0));
  for (const b of bs.slice(0, 2)) {
    if (fin && Date.now() > fin - 70000) break;
    const c = await db.one('hq_createurs', { eq: { id: b.createur_id } }).catch(() => null);
    if (!c || c.statut !== 'active') continue;
    try {
      const r = await visiter(db, c, b);
      out.visites++; if (r.visite.etat === 'panne') out.pannes++; if (r.repare) { out.reparations++; break; }
    } catch (err) { console.warn('[comptoir] visite de ' + b.slug + ' : ' + court(err.message, 200)); }
  }
  return out;
}

module.exports = { DELAI_H, PAGES, GRAVITE, forcer, lire, donneesDe, scriptDe, texteCasse, ficheGoogle, ecarts, visiter, publique, service, due, tick };
