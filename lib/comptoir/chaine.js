// La chaîne d'une boutique, une étape à la fois : le produit (Nils), l'offre (Ava), la marque et le design (Léna), les
// textes (Basile), la relecture (Rose), la mise en ligne (Théo). La page du Comptoir fait avancer la chaîne quand elle
// la regarde ; le passage régulier (cron) la fait avancer le reste du temps. Une étape ratée se réessaie seule quand
// c'est passager (Claude occupé, plus le temps dans ce passage), attend demain quand le budget du jour est atteint,
// et s'arrête avec un message clair quand il faut une action (clé, crédit, produit non vendable, mentions légales).
'use strict';
const crypto = require('crypto');
const K = require('./index');
const A = require('./agents');
const S = require('./sourcing');
const IM = require('./images');
const PUB = require('./publication');
const CL = require('../createurs/claude');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const ROLE_RANG = { produit: 0, ambiance: 1, detail: 2, schema: 3, taille: 4, ecarte: 9 };
class Bloque extends Error { constructor(m) { super(m); this.bloque = true; } }

function chaineVide() { const ch = {}; K.FABRICATION.forEach((id) => { ch[id] = { etat: 'attente' }; }); return ch; }
async function relire(db, id) { return db.one('hq_boutiques', { eq: { id } }); }
async function maj(db, b, patch) {
  const p = Object.assign({}, patch, { updated_at: iso() });
  await db.update('hq_boutiques', p, { eq: { id: b.id } });
  return Object.assign({}, b, p);
}
async function slugLibre(db, base, sauf) {
  const s0 = K.slugDe(base);
  for (let k = 0; k < 30; k++) {
    const s = k ? (s0.slice(0, 44) + '-' + (k + 1)) : s0;
    const x = await db.one('hq_boutiques', { eq: { slug: s }, select: 'id' });
    if (!x || x.id === sauf) return s;
  }
  return s0.slice(0, 38) + '-' + crypto.randomBytes(3).toString('hex');
}

// Une nouvelle boutique : un lien et/ou des notes (les photos arrivent juste après, déposées par la page)
async function creer(db, c, e) {
  const lien = String((e && e.lien) || '').trim();
  const notes = court(String((e && e.notes) || '').trim(), 1500);
  if (lien && !/^https?:\/\/[^\s]{4,}$/i.test(lien)) return { erreur: 'Ce lien ne ressemble pas à une adresse de page (https://...).' };
  if (!lien && notes.length < 8 && !(e && e.photos)) return { erreur: 'Donne au moins un lien de produit, des photos, ou une description.' };
  const ins = (await db.insert('hq_boutiques', {
    createur_id: c.id, slug: 'nouvelle-' + crypto.randomBytes(4).toString('hex'), nom: '', statut: 'fabrication', etape: 'produit', chaine: chaineVide(),
    source: { lien: lien || null, notes, photos_attendues: !!(e && e.photos) }, images: [], reglages: Object.assign({}, K.REGLAGES)
  }))[0];
  return { boutique: ins };
}

// Les photos déposées par la page (déjà dans le stockage, par lien d'envoi signé) : vérifiées et rangées
async function ajouterPhotos(db, b, chemins) {
  const deja = new Set((b.images || []).map((i) => i.sha));
  const ok = [], rates = [];
  for (const c of (Array.isArray(chemins) ? chemins : []).slice(0, 12)) {
    if (!new RegExp('^b/' + b.id + '/envoi-[a-z0-9]{8,32}\\.(jpg|png|webp)$').test(String(c))) { rates.push(c); continue; }
    try {
      const buf = await IM.lire(c);
      const type = IM.typeDe(buf);
      if (!type) { rates.push(c); continue; }
      const sha = IM.sha1(buf);
      if (deja.has(sha)) continue;
      deja.add(sha);
      ok.push(Object.assign({ sha, chemin: c, type, taille: buf.length, source: 'depot', depot: true, garde: true, role: 'produit', ordre: -1 + ok.length * 0.01 }, IM.dimensions(buf)));
    } catch (e) { rates.push(c); }
  }
  if (!ok.length) {
    if ((b.source || {}).photos_attendues) b = await maj(db, b, { source: Object.assign({}, b.source, { photos_attendues: false }) });
    return { b, ajoutees: 0, rates };
  }
  const images = ok.concat(b.images || []);
  const nb = await maj(db, b, { images, modifie_le: iso(), source: Object.assign({}, b.source || {}, { photos_attendues: false }) });
  return { b: nb, ajoutees: ok.length, rates };
}

/* ── les étapes ── */
async function etapeProduit(db, c, b) {
  let src = Object.assign({}, b.source || {});
  let images = (b.images || []).slice();
  if (src.lien && !src.lue_le) {
    const page = await S.lire(src.lien);
    const imp = page.images.length ? await S.importerImages(b.id, page.images, images.map((i) => i.sha)) : { images: [], rates: [] };
    images = images.concat(imp.images.map((x, k) => Object.assign(x, { ordre: 10 + k })));
    src = Object.assign(src, { lue_le: iso(), lue: page.lue, titre: page.titre, type: page.type, avertissement: page.avertissement, photos_ratees: imp.rates.length,
      page: { lue: page.lue, type: page.type, titre: page.titre, description: page.description, prix: page.prix, devise: page.devise, marque: page.marque, variantes: page.variantes, texte: court(page.texte, 9000) } });
    b = await maj(db, b, { source: src, images });
  }
  if (!images.length && !(src.page && src.page.lue) && (src.notes || '').length < 20) throw new Bloque('Nils n\'a rien à lire : la page ne se laisse pas lire et il n\'y a ni photo ni description. Dépose des photos du produit (ou colle un autre lien), puis relance.');
  const vues = images.slice().sort((x, y) => (x.ordre || 0) - (y.ordre || 0)).slice(0, 4);
  const liens = await IM.liens(vues.map((i) => i.chemin), 3600);
  const res = await A.fiche(db, c, { lien: src.lien, notes: src.notes, page: src.page, images: vues.map((i) => liens[i.chemin]).filter(Boolean), nbImages: vues.length });
  const f = res.fiche;
  // le tri des photos vues par Nils (les autres gardent leur place, après)
  const parSha = new Map(images.map((i) => [i.sha, Object.assign({}, i)]));
  (f.images || []).forEach((x) => {
    const v = vues[Number(x.index)];
    if (!v || !parSha.has(v.sha)) return;
    const i = parSha.get(v.sha);
    i.garde = x.garder !== false && x.role !== 'ecarte';
    i.role = ROLE_RANG[x.role] != null ? x.role : 'produit';
    i.fond_blanc = !!x.fond_blanc; i.texte = !!x.texte_incruste; i.qualite = Math.max(1, Math.min(5, Number(x.qualite) || 3));
    if (x.alt) i.alt = court(String(x.alt), 140);
  });
  const triees = Array.from(parSha.values()).map((i) => Object.assign(i, { ordre: (i.depot ? 0 : 10) + (ROLE_RANG[i.role] || 0) * 2 + (5 - (i.qualite || 3)) * 0.5 + (i.texte ? 20 : 0) + (i.garde === false ? 50 : 0) }))
    .sort((x, y) => x.ordre - y.ordre).map((i, k) => Object.assign(i, { ordre: k }));
  const produit = Object.assign({}, f);
  delete produit.images;
  produit.variantes = (f.variantes || []).map((v) => ({ option: v.option, valeurs: v.valeurs.map((x) => ({ nom: x.nom, couleur: x.couleur, image: x.image_index != null && vues[x.image_index] ? vues[x.image_index].sha : null })) }));
  if (!produit.variantes.length && src.page && (src.page.variantes || []).length) produit.variantes = src.page.variantes.slice(0, 3).map((v) => ({ option: v.option, valeurs: v.valeurs.slice(0, 12).map((x) => ({ nom: x.nom, couleur: null, image: null })) }));
  b = await maj(db, b, { produit, images: triees, nom: b.nom || f.nom_generique });
  if (f.verdict && f.verdict.vendable === false) throw new Bloque('Nils juge ce produit non vendable : ' + (f.verdict.raison || 'contrefaçon ou produit interdit') + '. Choisis un autre produit.');
  return { b, cout: res.cout, note: f.nom_generique + (f.cout_estime_eur ? ', coût estimé ' + f.cout_estime_eur + ' €' : '') };
}
async function etapeOffre(db, c, b) {
  const res = await A.offre(db, c, b);
  const r = Object.assign({}, b.reglages || {});
  if (!r.retours_manuel) r.retours_jours = res.offre.retours_jours;
  b = await maj(db, b, { offre: res.offre, reglages: r });
  return { b, cout: res.cout, note: res.offre.prix + ' €' + (res.offre.lots.length > 1 ? ', ' + res.offre.lots.length + ' lots' : '') + ', livraison ' + (res.offre.livraison.gratuite ? 'offerte' : res.offre.livraison.prix + ' €') };
}
async function etapeMarque(db, c, b) {
  const vues = (b.images || []).filter((i) => i.garde !== false && i.role !== 'ecarte').slice(0, 4);
  const liens = await IM.liens(vues.map((i) => i.chemin), 3600);
  const res = await A.marque(db, c, b, vues.map((i) => liens[i.chemin]).filter(Boolean));
  const patch = { marque: res.marque, da: res.da, nom: res.marque.nom };
  if (!b.publie_le) patch.slug = await slugLibre(db, res.marque.nom, b.id);
  b = await maj(db, b, patch);
  return { b, cout: res.cout, note: res.marque.nom + ', direction ' + res.da.nom };
}
async function etapeTextes(db, c, b) {
  const res = await A.textes(db, c, b);
  b = await maj(db, b, { contenu: res.contenu });
  return { b, cout: res.cout, note: res.contenu.titre_produit };
}
async function etapeControle(db, c, b) {
  const res = await A.relecture(db, c, b);
  const ap = A.appliquer(b.contenu, res.relecture.corrections);
  const vendeur = await PUB.vendeurDe(db, c);
  const nb = Object.assign({}, b, { contenu: ap.contenu });
  const verifs = A.verifier(nb, vendeur);
  const controle = { note: res.relecture.note, alertes: res.relecture.alertes, corrections: ap.faites.map((x) => ({ champ: x.champ, raison: x.raison })), non_appliquees: ap.ratees.length, verifs, bloquant: res.relecture.bloquant, raison_blocage: res.relecture.raison_blocage, le: iso() };
  b = await maj(db, b, { contenu: ap.contenu, controle });
  if (res.relecture.bloquant) throw new Bloque('Rose bloque la mise en vente : ' + (res.relecture.raison_blocage || 'voir la relecture') + '.');
  return { b, cout: res.cout, note: 'Note ' + res.relecture.note + '/10, ' + ap.faites.length + ' correction(s)' };
}
async function etapeMiseEnLigne(db, c, b) {
  const vendeur = await PUB.vendeurDe(db, c);
  const bloquants = A.verifier(b, vendeur).filter((x) => x.niveau === 'bloquant');
  if (bloquants.length) throw new Bloque(bloquants.map((x) => x.texte).join(' '));
  if (!require('../sites/vercel').branche()) throw new Bloque('L\'hébergement n\'est pas branché (HQ_VERCEL_TOKEN dans Vercel).');
  const avant = b.statut;
  b = await maj(db, b, { statut: 'en_ligne', modifie_le: iso() });
  try {
    const r = await PUB.demander(db, 'boutique ' + b.slug);
    return { b, cout: 0, enCours: true, note: r.resume };
  } catch (e) { await maj(db, b, { statut: avant }); throw e; }
}
const FONCTIONS = { produit: etapeProduit, offre: etapeOffre, marque: etapeMarque, textes: etapeTextes, controle: etapeControle, mise_en_ligne: etapeMiseEnLigne };

// Fait passer l'étape en cours. Rend la boutique relue.
async function avancer(db, c, b, opts) {
  opts = opts || {};
  if (!b || b.statut !== 'fabrication') return { b, avance: false };
  const id = b.etape;
  const ch = Object.assign({}, b.chaine || {});
  const x = Object.assign({ etat: 'attente' }, ch[id] || {});
  if (!FONCTIONS[id]) { b = await maj(db, b, { statut: 'prete' }); return { b, avance: false }; }
  if (id === 'mise_en_ligne' && x.etat === 'en_cours') { await PUB.suivre(db).catch(() => null); return { b: await relire(db, b.id), avance: false }; }
  if ((x.etat === 'erreur' || x.etat === 'bloque') && !opts.forcer) return { b, avance: false };
  if (x.attente_jusqu && Date.parse(x.attente_jusqu) > Date.now() && !opts.forcer) return { b, avance: false };
  if (x.etat === 'en_cours' && x.depuis && Date.now() - Date.parse(x.depuis) < 4 * 60000) return { b, avance: false };
  const jeton = crypto.randomBytes(6).toString('hex');
  const R = require('../runtime');
  if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return { b, avance: false };
  const debut = Date.now();
  try {
    ch[id] = Object.assign({}, x, { etat: 'en_cours', depuis: iso(), erreur: null, attente_jusqu: null });
    b = await maj(db, b, { chaine: ch });
    const r = await FONCTIONS[id](db, c, b);
    b = r.b;
    const frais = r.enCours ? await relire(db, b.id) : null;
    const ch2 = Object.assign({}, (frais && frais.chaine) || b.chaine || ch);
    // (une mise en ligne déjà vue prête par le suivi pendant ce temps reste « fait »)
    if (!(r.enCours && ch2[id] && ch2[id].etat === 'fait')) ch2[id] = { etat: r.enCours ? 'en_cours' : 'fait', le: iso(), depuis: iso(), cout: Math.round((Number(r.cout) || 0) * 10000) / 10000, duree: Math.round((Date.now() - debut) / 1000), note: r.note || null, essais: x.essais || 0 };
    const i = K.FABRICATION.indexOf(id);
    const suivante = K.FABRICATION[i + 1];
    const patch = { chaine: ch2, cout_usd: Math.round(((Number(b.cout_usd) || 0) + (Number(r.cout) || 0)) * 10000) / 10000 };
    if (!r.enCours) { if (suivante) patch.etape = suivante; else patch.statut = 'en_ligne'; }
    b = await maj(db, b, patch);
    return { b, avance: true };
  } catch (e) {
    const ch2 = Object.assign({}, (await relire(db, b.id) || b).chaine || ch);
    const essais = (x.essais || 0) + 1;
    let etat = 'erreur', attente = null, message = court(e.message || String(e), 400);
    if (e.bloque) etat = 'bloque';
    else if (e instanceof CL.ErreurStudio) {
      if (e.code === 'temps') { etat = 'attente'; message = null; }
      else if (e.code === 'surcharge' && essais < 4) { etat = 'attente'; attente = new Date(Date.now() + 2 * 60000).toISOString(); }
      else if (e.code === 'budget') { etat = 'attente'; attente = new Date(Date.now() + 3 * 3600000).toISOString(); message = 'Budget IA du jour atteint : l\'équipe reprend plus tard (ou augmente le budget dans le studio, Réglages).'; }
      else if (e.code === 'claude' && essais < 3) { etat = 'attente'; attente = new Date(Date.now() + 60000).toISOString(); }
    } else if (essais < 3 && !/stockage|HQ_/.test(message)) { etat = 'attente'; attente = new Date(Date.now() + 60000).toISOString(); }
    ch2[id] = Object.assign({}, x, { etat, essais: e.code === 'temps' ? (x.essais || 0) : essais, erreur: message, attente_jusqu: attente, le: iso(), depuis: null });
    if (etat !== 'attente' || message) console.warn('[comptoir] boutique ' + b.id + ', étape ' + id + ' : ' + court(e.message || String(e), 300));
    b = await maj(db, b, { chaine: ch2 });
    return { b, avance: false, erreur: message, etat };
  } finally {
    await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton);
  }
}

// Refaire une étape (et toutes celles d'après) : la chaîne reprend de là
async function refaire(db, b, etape) {
  const i = K.FABRICATION.indexOf(etape);
  if (i < 0) return b;
  const ch = Object.assign({}, b.chaine || {});
  K.FABRICATION.slice(i).forEach((id) => { ch[id] = { etat: 'attente' }; });
  const patch = { chaine: ch, etape, statut: 'fabrication' };
  if (etape === 'produit') patch.source = Object.assign({}, b.source || {}, { lue_le: null });
  return maj(db, b, patch);
}
// Relancer une étape arrêtée (erreur ou blocage) sans rien effacer
async function relancer(db, b) {
  const ch = Object.assign({}, b.chaine || {});
  ch[b.etape] = Object.assign({}, ch[b.etape] || {}, { etat: 'attente', erreur: null, attente_jusqu: null, essais: 0 });
  return maj(db, b, { chaine: ch, statut: b.statut === 'prete' ? 'fabrication' : b.statut });
}

// Le passage régulier : suivre la publication, avancer les boutiques en fabrication, relever les paiements
async function tick(db, opts) {
  opts = opts || {};
  const fin = Date.now() + (opts.secondes || 230) * 1000;
  const out = { avancees: 0, commandes: 0, publication: null };
  out.publication = await PUB.suivre(db).catch((e) => ({ erreur: e.message }));
  const bs = await db.select('hq_boutiques', { eq: { statut: 'fabrication' }, order: 'updated_at.asc', limit: 12 });
  const comptes = new Map();
  for (const b of bs) {
    if (Date.now() > fin - 75000) break;
    // ses photos sont en route depuis la page : on lui laisse trois minutes
    if ((b.source || {}).photos_attendues && Date.now() - Date.parse(b.created_at) < 180000) continue;
    if (!comptes.has(b.createur_id)) comptes.set(b.createur_id, await db.one('hq_createurs', { eq: { id: b.createur_id } }));
    const c = comptes.get(b.createur_id);
    if (!c || c.statut !== 'active') continue;
    const r = await CL.avecEcheance(fin - 5000, () => avancer(db, c, b)).catch((e) => ({ erreur: e.message }));
    if (r && r.avance) out.avancees++;
  }
  // les paiements que la page merci n'a pas vus, toutes les 15 minutes par compte
  const live = await db.select('hq_boutiques', { in: { statut: ['en_ligne'] }, select: 'createur_id', limit: 500 });
  const ids = Array.from(new Set(live.map((x) => x.createur_id)));
  for (const cid of ids) {
    if (Date.now() > fin - 20000) break;
    const k = 'comptoir:releve:' + cid;
    const r = await db.one('hq_config', { eq: { key: k } });
    if (r && r.value && Date.now() - Date.parse(r.value.le) < 14 * 60000) continue;
    await db.upsert('hq_config', { key: k, value: { le: iso() }, updated_at: iso() }, { onConflict: 'key' });
    const c = comptes.get(cid) || await db.one('hq_createurs', { eq: { id: cid } });
    if (!c) continue;
    out.commandes += await require('./commandes').reconcilier(db, c).catch((e) => { console.warn('[comptoir] relevé Stripe (compte ' + cid + ') : ' + court(e.message, 200)); return 0; });
  }
  return out;
}

module.exports = { creer, ajouterPhotos, avancer, refaire, relancer, tick, slugLibre, chaineVide, FONCTIONS, Bloque };
