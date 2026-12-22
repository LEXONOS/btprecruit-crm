// Élise, studio 3D du Comptoir : le VRAI produit en 3D, jamais une image inventée.
//
// 1. Les vues (Claude, avec les photos) : parmi les vraies photos du fournisseur, celles qui montrent le produit seul,
//    entier, sous des angles différents (la face d'abord, quatre au plus). Pas de 3D si le produit ne s'y prête pas
//    (porté par quelqu'un, en kit de plusieurs objets, transparent, souple sans forme) : la boutique garde ses photos.
// 2. Le modèle (Meshy 7.1 chez fal, plusieurs vues, matériaux PBR, 1,20 $) : la forme et les textures viennent des
//    photos. Le budget du jour est réservé avant l'envoi.
// 3. Les rendus (l'usine, GitHub Actions, usine/rendu3d.js et rendu3d.py, Blender Cycles) : quatre tâches en
//    parallèle. « fixe » : cinq vues de contrôle, quatre packshots carrés, le modèle allégé pour la fiche produit et
//    sa version iPhone (réalité augmentée) ; « tour », « approche », « revele » : les trois plans animés des pubs.
// 4. Le contrôle (Claude, avec les photos et les vues de contrôle) : le modèle n'est gardé que s'il est fidèle (forme,
//    couleurs, matières, détails). Fidèle : les packshots entrent dans la galerie, la fiche montre le produit en 3D et
//    ses plans animés (la rotation dans la galerie, les trois plans dans « sous tous les angles »), Kenza monte ses pubs
//    avec. Pas fidèle : rien n'est utilisé, l'écart est expliqué.
// 5. La retouche (Meshy 7 Retexture chez fal, 0,30 $, une fois) : quand la forme est juste mais que les couleurs, les
//    matières ou les marquages ne le sont pas (un écran oublié, une coque brillante au lieu de mate), Élise repeint le
//    modèle d'après la vraie photo, l'usine refait les rendus, et le contrôle recommence. Dans la chaîne, elle part
//    seule (le prix du studio 3D la compte) ; sur une boutique déjà en ligne, sur le clic de Louis.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const CL = require('../../createurs/claude');
const C = require('../../createurs/index');
const FAL = require('../../createurs/fal');
const G = require('../../studio/github');
const IM = require('../images');
const DA = require('../directions');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const arrondi = (x) => Math.round(Number(x || 0) * 100) / 100;

// Meshy 7.1 Multi Image to 3D (fal, décembre 2026) : 1,20 $ avec textures (page du modèle)
const MODELE = { id: 'fal-ai/meshy/v7.1/multi-image-to-3d', nom: 'Meshy 7.1 (plusieurs vues)', prix: 1.2 };
// Meshy 7 Retexture (fal, décembre 2026) : 0,30 $ en 2K ou 4K, cartes PBR comprises (page du modèle)
const RETOUCHE = { id: 'meshy/v7/retexture', nom: 'Meshy 7 Retexture', prix: 0.3 };
// fal garde ses fichiers 14 jours : au-delà de 13, le modèle d'origine n'est plus là pour être repeint
const FAL_GARDE_J = 13;
const PARTIES = ['fixe', 'tour', 'approche', 'revele'];
const ANGLES = ['face', 'trois_quarts', 'droite', 'gauche', 'dos', 'dessus'];
const CONTROLES = ['face', 'droite', 'dos', 'gauche', '34'];
const FICHIERS = {
  fixe: CONTROLES.map((v) => 'controle-' + v + '.jpg').concat(['pack-1.jpg', 'pack-2.jpg', 'pack-3.jpg', 'pack-4.jpg', 'modele.glb', 'modele.usdz']),
  tour: ['plan.mp4', 'vignette.jpg'], approche: ['plan.mp4', 'vignette.jpg'], revele: ['plan.mp4', 'vignette.jpg']
};
const TYPES = { jpg: 'image/jpeg', mp4: 'video/mp4', glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };
const MODELE_MAX_MIN = 20, USINE_MAX_MIN = 70, MAX_OCTETS = 49 * 1048576;

const S = { type: 'string' };
const OUTIL_VUES = {
  name: 'vues_3d', description: 'Choisit les vraies photos qui serviront à reconstruire le produit en 3D.',
  input_schema: { type: 'object', required: ['possible', 'vues', 'raison'], properties: {
    possible: { type: 'boolean', description: 'Faux si la 3D ne convient pas à ce produit, ou si aucune photo ne montre le produit seul et entier.' },
    raison: { type: 'string', description: 'Une phrase : pourquoi ces vues, ou pourquoi pas de 3D.' },
    vues: { type: 'array', description: 'Une à quatre photos, la face d\'abord, des angles différents.', items: { type: 'object', required: ['image', 'angle'], properties: {
      image: { type: 'integer', description: 'Le numéro de la photo (à partir de 0).' }, angle: { type: 'string', enum: ANGLES } } } },
    matiere: { type: 'string', description: 'Les matières visibles, en une ligne (ex. « aluminium brossé, bouchon en silicone mat »).' } } }
};
const OUTIL_VERDICT = {
  name: 'verdict_3d', description: 'Dit si le modèle 3D est fidèle au vrai produit.',
  input_schema: { type: 'object', required: ['fidele', 'note', 'ecarts', 'resume'], properties: {
    fidele: { type: 'boolean' }, note: { type: 'integer', description: 'De 0 à 10.' },
    ecarts: { type: 'array', items: S, description: 'Les différences visibles entre les photos et le modèle, concrètes (rien si aucune).' },
    reparable: { type: 'string', enum: ['texture', 'forme', 'non'], description: 'Si le modèle n\'est pas fidèle : « texture » quand la silhouette, les proportions et les pièces sont justes et que seuls les couleurs, les matières (mat ou brillant), les marquages, un écran ou un motif diffèrent (repeindre le modèle d\'après la vraie photo les corrigerait) ; « forme » si la silhouette, les proportions ou des pièces sont fausses ; « non » sinon.' },
    resume: { type: 'string', description: 'Une phrase pour Louis.' } } }
};

/* ── l'état, sous verrou (l'usine et la chaîne l'écrivent toutes les deux) ── */
async function changer(db, id, f) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(6).toString('hex');
  let pris = false;
  for (let k = 0; k < 6 && !pris; k++) { pris = await R.verrouiller(db, 'comptoir:3d:' + id, 60, jeton); if (!pris) await new Promise((ok) => setTimeout(ok, 400)); }
  if (!pris) throw new Error('le studio 3D est occupé, réessaie dans une minute');
  try {
    const b = await db.one('hq_boutiques', { eq: { id } });
    if (!b) return null;
    const m = f(JSON.parse(JSON.stringify(b.modele3d || {})), b);
    if (!m) return b;
    const rows = await db.update('hq_boutiques', { modele3d: m, updated_at: iso() }, { eq: { id } });
    return (rows && rows[0]) || Object.assign({}, b, { modele3d: m });
  } finally { await R.deverrouiller(db, 'comptoir:3d:' + id, jeton); }
}

const reellesDe = (b) => (b.images || []).filter((i) => i.garde !== false && i.role !== 'ecarte' && !i.genere && !i.rendu3d && !i.texte);

/* ── 1. les vues ── */
async function choisirVues(db, c, b) {
  const photos = reellesDe(b).slice(0, 8);
  if (!photos.length) return { possible: false, raison: 'Aucune vraie photo du produit seul.', vues: [], cout: 0 };
  const liens = await IM.liens(photos.map((i) => i.chemin), 3600);
  const urls = photos.map((i) => liens[i.chemin]);
  const system = `Tu es Élise, directrice du studio 3D. Le produit va être reconstruit en 3D à partir de ses VRAIES photos (jointes, numérotées à partir de 0), puis montré aux clients : il doit être exact.
Choisis une à quatre photos qui montrent le produit SEUL et ENTIER, net, sans main, sans texte ajouté, sans emballage qui le cache, sous des angles différents : la face d'abord (la vue que le client reconnaît), puis trois-quarts, côtés, dos. Écarte les montages, les photos d'ambiance où le produit est petit, les gros plans de détail, les schémas.
Réponds « pas possible » si la 3D ne convient pas : vêtement porté, produit en plusieurs objets séparés, objet transparent ou très fin (fils, cheveux), produit souple sans forme fixe, ou aucune photo du produit seul. Mieux vaut pas de 3D qu'une 3D fausse.`;
  const prompt = 'Produit : ' + X.produit(b) + '\n\n' + photos.map((i, k) => 'Photo ' + k + ' : rôle ' + (i.role || '?') + (i.alt ? ', ' + court(i.alt, 80) : '')).join('\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_VUES, images: urls, imagesMax: 8, maxTokens: 900 });
  const vues = [], vus = new Set();
  X.tableau(r.s.vues).forEach((v) => {
    const k = Number(v && v.image);
    if (!Number.isInteger(k) || !photos[k] || vus.has(k) || vues.length >= 4) return;
    vus.add(k); vues.push({ chemin: photos[k].chemin, sha: photos[k].sha, angle: X.choix(v.angle, ANGLES, 'face') });
  });
  const possible = !!r.s.possible && vues.length > 0;
  return { possible, raison: X.propre(r.s.raison, 300) || (possible ? '' : 'Pas de photo du produit seul et entier.'), vues, matiere: X.propre(r.s.matiere, 160) || null, cout: r.cout };
}

/* ── 2. le modèle (fal) ── */
function entreeModele(urls) {
  return { image_urls: urls.slice(0, 4), should_texture: true, enable_pbr: true, should_remesh: true, topology: 'triangle', target_polycount: 100000, symmetry_mode: 'auto', enable_safety_checker: true };
}
// ce que Meshy rend : le modèle (glb), sa version iPhone (usdz), l'aperçu
function lireModele(s) {
  const o = s && (s.model_glb ? s : (s.response || s.data || s)) || {};
  const url = (f) => (f && typeof f === 'object' ? f.url : typeof f === 'string' ? f : null);
  const glb = url(o.model_glb) || url((o.model_urls || {}).glb);
  const usdz = url((o.model_urls || {}).usdz);
  const apercu = url(o.thumbnail);
  return { glb: FAL.mediaAccepte(glb || '') ? glb : null, usdz: usdz && FAL.mediaAccepte(usdz) ? usdz : null, apercu: apercu && FAL.mediaAccepte(apercu) ? apercu : null };
}

// Le passage de la mission « rendus » : avance d'une étape, rend { b, cout, note, enCours } (enCours : on attend fal ou
// l'usine, la chaîne repassera)
async function avancer(db, c, b) {
  let m = b.modele3d || {};
  const id = b.id;
  // a. démarrer : les vues, puis l'envoi chez fal
  if (!m.etat || m.etat === 'a_refaire') {
    if (!(c.secrets || {}).fal) { b = await poser(db, id, { etat: 'impossible', raison: 'Pas de clé fal : pas de 3D. La boutique garde ses vraies photos (branche fal dans Réglages, puis refais le studio 3D).', le: iso() }); return { b, cout: 0, note: 'Pas de 3D (clé fal absente) : la boutique garde ses vraies photos.' }; }
    if (!G.branche()) { b = await poser(db, id, { etat: 'impossible', raison: 'L\'usine de rendu n\'est pas branchée (jeton GitHub de la tour).', le: iso() }); return { b, cout: 0, note: 'Pas de 3D (usine non branchée) : la boutique garde ses vraies photos.' }; }
    const v = await choisirVues(db, c, b);
    if (!v.possible) { b = await poser(db, id, { etat: 'impossible', raison: v.raison, le: iso() }); return { b, cout: v.cout, note: 'Pas de 3D : ' + v.raison }; }
    // le même produit, les mêmes photos, un modèle de moins de 13 jours (fal le garde 14) : pas besoin de le refaire
    const a = m.ancien;
    const memes = a && a.fal && a.fal.glb && a.vues && a.vues.length === v.vues.length && v.vues.every((x) => a.vues.indexOf(x.sha) >= 0) && Date.now() - Date.parse(a.le) < 13 * 86400000;
    if (memes) {
      const jeton = crypto.randomBytes(12).toString('hex');
      b = await poser(db, id, { etat: 'usine', vues: v.vues, matiere: v.matiere, raison: v.raison, fal: a.fal, reserve: 0, depense: 0, lance_le: a.le, usine: { jeton, demande_le: iso(), parties: {} }, le: iso() });
      try { await G.lancer3d(id); }
      catch (e) { return finir(db, c, b, 'erreur', 'L\'usine de rendu n\'a pas démarré : ' + court(e.message, 160)); }
      return { b, cout: v.cout, enCours: true, note: 'Mêmes photos : le modèle 3D est repris, l\'usine refait les rendus studio.' };
    }
    const r = await CL.compter(db, c, MODELE.prix, C.reglagesDe(c).budget_jour);
    if (!r || !r.ok) throw new CL.ErreurStudio('budget', 'budget du jour');
    const liens = await IM.liens(v.vues.map((x) => x.chemin), 86400);
    let job;
    try { job = await FAL.envoyer(FAL.cle(c), MODELE.id, entreeModele(v.vues.map((x) => liens[x.chemin]))); }
    catch (e) {
      await CL.compter(db, c, -MODELE.prix).catch(() => null);
      // fal sans crédit ou clé refusée : la 3D est un plus, elle ne retient jamais la fabrication (les pièces d'Allumo
      // restaient bloquées à cette mission, 22 déc.) ; la boutique garde ses vraies photos, la 3D se refait plus tard
      if (e && /^fal_(credit|refusee|illisible|absente)$/.test(String(e.code || ''))) {
        b = await poser(db, id, { etat: 'impossible', raison: e.message + ' Pas de 3D pour l\'instant : la boutique garde ses vraies photos ; « Refaire le modèle 3D » une fois fal réglé.', le: iso() });
        return { b, cout: v.cout, note: 'Pas de 3D pour l\'instant (fal) : la boutique garde ses vraies photos.' };
      }
      throw e;
    }
    b = await poser(db, id, { etat: 'modele', vues: v.vues, matiere: v.matiere, raison: v.raison, job, reserve: MODELE.prix, depense: 0, lance_le: iso(), le: iso() });
    return { b, cout: v.cout, enCours: true, note: v.vues.length + ' vraie(s) photo(s) envoyée(s) : le modèle 3D se construit chez fal (1 à 4 minutes).' };
  }
  // b. le modèle chez fal
  if (m.etat === 'modele') {
    const s = await FAL.suivre(FAL.cle(c), m.job || {});
    if (s.etat === 'attente' || s.etat === 'en_cours') {
      if (Date.now() - Date.parse(m.lance_le) > MODELE_MAX_MIN * 60000) return finir(db, c, b, 'erreur', 'fal n\'a pas rendu le modèle en ' + MODELE_MAX_MIN + ' minutes.');
      return { b, cout: 0, enCours: true, note: 'Le modèle 3D se construit chez fal.' };
    }
    if (s.etat !== 'fini') return finir(db, c, b, 'erreur', 'fal n\'a pas pu construire le modèle (' + (s.erreur || s.etat) + ').');
    const f = lireModele(s.sortie);
    if (!f.glb) return finir(db, c, b, 'erreur', 'fal n\'a pas rendu de fichier 3D lisible.');
    const jeton = crypto.randomBytes(12).toString('hex');
    b = await poser(db, id, Object.assign({}, m, { etat: 'usine', fal: f, depense: MODELE.prix, usine: { jeton, demande_le: iso(), parties: {} }, le: iso() }));
    try { await G.lancer3d(id); }
    catch (e) { return finir(db, c, b, 'erreur', 'L\'usine de rendu n\'a pas démarré : ' + court(e.message, 160)); }
    return { b, cout: 0, enCours: true, note: 'Modèle 3D reçu : l\'usine fait les rendus studio (10 à 25 minutes, selon la machine du jour).' };
  }
  // c. l'usine
  if (m.etat === 'usine') {
    const u = m.usine || {};
    if (Date.now() - Date.parse(u.demande_le) > USINE_MAX_MIN * 60000) {
      b = await changer(db, id, (x) => (x.etat === 'usine' ? Object.assign(x, (x.usine.parties || {}).fixe === 'ok' ? { etat: 'verifier' } : { etat: 'erreur', erreur: 'L\'usine n\'a pas rendu le modèle en ' + USINE_MAX_MIN + ' minutes.' }) : null));
      m = b.modele3d || {};
      if (m.etat === 'erreur') return finir(db, c, b, 'erreur', m.erreur);
    } else return { b, cout: 0, enCours: true, note: 'L\'usine fait les rendus studio du modèle 3D (' + Object.keys(u.parties || {}).length + ' sur ' + PARTIES.length + ' parties prêtes).' };
  }
  // c bis. la retouche : repeindre le modèle d'après la vraie photo (la forme était juste), puis les rendus et le contrôle
  if (m.etat === 'a_retoucher') return lancerRetouche(db, c, b);
  if (m.etat === 'retouche') {
    const s = await FAL.suivre(FAL.cle(c), m.job || {});
    if (s.etat === 'attente' || s.etat === 'en_cours') {
      if (Date.now() - Date.parse((m.retouche || {}).le || m.le) > MODELE_MAX_MIN * 60000) return finir(db, c, b, 'rejete', 'fal n\'a pas rendu la retouche en ' + MODELE_MAX_MIN + ' minutes.');
      return { b, cout: 0, enCours: true, note: 'Élise repeint le modèle d\'après la vraie photo (1 à 3 minutes).' };
    }
    if (s.etat !== 'fini') return finir(db, c, b, 'rejete', 'La retouche n\'a pas abouti chez fal (' + (s.erreur || s.etat) + ').');
    const f = lireModele(s.sortie);
    if (!f.glb) return finir(db, c, b, 'rejete', 'La retouche n\'a pas rendu de fichier 3D lisible.');
    // les rendus du modèle d'avant (écarté) s'en vont : l'usine refait tout avec le modèle repeint
    const vieux = chemins(b).filter((ch) => ch.indexOf('/3d/') > 0);
    const jeton = crypto.randomBytes(12).toString('hex');
    b = await poser(db, id, Object.assign({}, m, { etat: 'usine', fal: Object.assign({}, f, { le: iso() }), job: null, fichiers: { controle: {}, packs: [], plans: {} }, web: null, depense: arrondi((Number(m.depense) || 0) + RETOUCHE.prix), usine: { jeton, demande_le: iso(), parties: {} }, le: iso() }));
    if (vieux.length) IM.supprimer(vieux).catch(() => null);
    try { await G.lancer3d(id); }
    catch (e) { return finir(db, c, b, 'erreur', 'L\'usine de rendu n\'a pas démarré : ' + court(e.message, 160)); }
    return { b, cout: 0, enCours: true, note: 'Modèle repeint : l\'usine refait les rendus studio (10 à 25 minutes).' };
  }
  // d. le contrôle : fidèle ou pas
  if (m.etat === 'verifier') return verifier(db, c, b);
  if (m.etat === 'erreur') return { b, cout: 0, note: 'Pas de 3D : ' + (m.erreur || 'erreur') + ' La boutique garde ses vraies photos.' };
  return { b, cout: 0, note: m.etat === 'pret' ? 'Modèle 3D fidèle, déjà prêt.' : 'Pas de 3D : ' + (m.raison || m.etat) };
}
async function poser(db, id, m) { return changer(db, id, () => m); }
async function finir(db, c, b, etat, erreur) {
  const m = b.modele3d || {};
  const reste = arrondi((m.reserve || 0) - (m.depense || 0));
  if (reste > 0) await CL.compter(db, c, -reste).catch(() => null);
  b = await changer(db, b.id, (x) => Object.assign(x, { etat, erreur: court(erreur, 300), reserve: x.depense || 0, le: iso() }));
  return { b, cout: 0, note: 'Pas de 3D : ' + court(erreur, 200) + ' La boutique garde ses vraies photos.' };
}

/* ── 3. l'usine : la commande, les liens d'envoi, le compte rendu de chaque partie ── */
async function commande(db, id, partie) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  const m = (b && b.modele3d) || {};
  if (!b || m.etat !== 'usine' || PARTIES.indexOf(partie) < 0) return null;
  const da = b.da || {}, pal = da.palette || DA.composer({ direction: da.direction || 'clinique' }).palette || {};
  return { jeton: m.usine.jeton, partie, nom: (b.marque || {}).nom || b.nom, glb: m.fal.glb, usdz: partie === 'fixe' ? m.fal.usdz : null,
    couleurs: { fond: '#E6E6E8', accent: X.hexa(pal.accent) || '#F59E0B', sombre: X.hexa(pal.sombre) || '#14161B' } };
}
async function liensEnvoi(db, id, jeton, partie, fichiers) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  const m = (b && b.modele3d) || {};
  if (!b || m.etat !== 'usine' || !m.usine || m.usine.jeton !== jeton || PARTIES.indexOf(partie) < 0) return { code: 409, erreur: 'demande périmée' };
  const chemins = {}, liens = {};
  for (const f of X.tableau(fichiers)) {
    const nom = String((f && f.nom) || '');
    if (FICHIERS[partie].indexOf(nom) < 0) return { code: 400, erreur: 'fichier inattendu : ' + court(nom, 40) };
    if (!(Number(f.taille) > 0) || Number(f.taille) > MAX_OCTETS) return { code: 400, erreur: nom + ' : taille refusée' };
    chemins[nom] = 'b/' + id + '/3d/' + jeton.slice(0, 8) + '-' + partie + '-' + nom;
    liens[nom] = await IM.lienEnvoi(chemins[nom]);
  }
  // chaque adresse donnée est notée : refaire le modèle efface aussi ce qu'une partie a envoyé sans en rendre compte
  if (Object.keys(chemins).length) await changer(db, id, (m) => (m.usine && m.usine.jeton === jeton ? Object.assign(m, { usine: Object.assign(m.usine, { emis: Array.from(new Set(X.tableau(m.usine.emis).concat(Object.values(chemins)))).slice(-60) }) }) : null));
  return { code: 200, chemins, liens, types: TYPES };
}
async function partie(db, id, jeton, compte) {
  const p = String(compte.partie || '');
  if (PARTIES.indexOf(p) < 0) return { code: 400, erreur: 'partie inconnue' };
  const attendu = 'b/' + id + '/3d/' + String(jeton).slice(0, 8) + '-' + p + '-';
  const sur = (x) => (typeof x === 'string' && x.indexOf(attendu) === 0 && /^[a-z0-9/_.-]{3,160}$/.test(x) ? x : null);
  let code = 200;
  const b = await changer(db, id, (m) => {
    if (m.etat !== 'usine' || !m.usine || m.usine.jeton !== jeton) { code = 409; return null; }
    const ch = X.obj(compte.chemins);
    m.fichiers = m.fichiers || { controle: {}, packs: [], plans: {} };
    if (compte.ok) {
      if (p === 'fixe') {
        CONTROLES.forEach((v) => { const x = sur(ch['controle-' + v + '.jpg']); if (x) m.fichiers.controle[v] = x; });
        m.fichiers.packs = [1, 2, 3, 4].map((k) => sur(ch['pack-' + k + '.jpg'])).filter(Boolean);
        m.fichiers.glb = sur(ch['modele.glb']); m.fichiers.usdz = sur(ch['modele.usdz']);
        m.usine.parties.fixe = Object.keys(m.fichiers.controle).length >= 3 && m.fichiers.packs.length && m.fichiers.glb ? 'ok' : 'echec';
      } else {
        const v = sur(ch['plan.mp4']);
        if (v) m.fichiers.plans[p] = { video: v, vignette: sur(ch['vignette.jpg']), duree: X.nombre(compte.duree, 0, 30, null) };
        m.usine.parties[p] = v ? 'ok' : 'echec';
      }
    } else {
      m.usine.parties[p] = 'echec';
      m.usine.erreurs = Object.assign({}, m.usine.erreurs, { [p]: court(compte.erreur, 200) || 'échec sans message' });
    }
    m.usine.journal = Object.assign({}, m.usine.journal, { [p]: X.obj(compte.journal) });
    // toutes les parties ont répondu : au contrôle (si les vues fixes existent), sinon erreur
    if (PARTIES.every((x) => m.usine.parties[x])) {
      if (m.usine.parties.fixe === 'ok') m.etat = 'verifier';
      else { m.etat = 'erreur'; m.erreur = 'L\'usine n\'a pas pu rendre le modèle : ' + ((m.usine.erreurs || {}).fixe || 'raison inconnue'); }
      m.usine.fini_le = iso();
    }
    m.le = iso();
    return m;
  });
  if (code !== 200) return { code, erreur: 'demande périmée' };
  return { code: 200, ok: true, etat: ((b && b.modele3d) || {}).etat };
}

/* ── 4. le contrôle ── */
async function verifier(db, c, b) {
  const m = b.modele3d || {};
  const ctrl = CONTROLES.map((v) => m.fichiers.controle[v]).filter(Boolean);
  const liens = await IM.liens(m.vues.map((x) => x.chemin).concat(ctrl), 3600);
  const system = `Tu es Élise, directrice du studio 3D. Tu contrôles un modèle 3D reconstruit à partir des VRAIES photos d'un produit : il sera montré aux clients à la place de photos, il doit être exact.
Les ${m.vues.length} premières images sont les vraies photos. Les ${ctrl.length} suivantes sont les rendus du modèle (face, droite, dos, gauche, trois-quarts), sur fond gris neutre.
Compare : forme et proportions, couleurs, matières (mat, brillant, transparent, métal), détails visibles (logos, boutons, motifs, coutures, textes imprimés), pièces présentes. Ignore le fond et l'éclairage. Ne pénalise pas un côté que les photos ne montrent pas s'il est plausible et cohérent.
Note sur 10. Fidèle seulement à 7 et plus ET sans écart qui tromperait un client (mauvaise couleur, pièce manquante ou inventée, logo ou texte faux, forme déformée). Sois sévère : en cas de doute, pas fidèle.`;
  const r = await X.appel(db, c, { system, prompt: 'Produit : ' + X.produit(b) + (m.matiere ? '\nMatières (vues sur les photos) : ' + m.matiere : ''), outil: OUTIL_VERDICT, imagesMax: 9, images: m.vues.map((x) => liens[x.chemin]).concat(ctrl.map((x) => liens[x])).filter(Boolean), maxTokens: 900 });
  const note = Math.max(0, Math.min(10, Math.round(Number(r.s.note) || 0)));
  const verdict = { fidele: !!r.s.fidele && note >= 7, note, ecarts: X.liste(r.s.ecarts, 6).map((x) => court(x, 160)), reparable: X.choix(r.s.reparable, ['texture', 'forme', 'non'], 'non'), resume: X.propre(r.s.resume, 240), le: iso() };
  if (!verdict.fidele) {
    // la forme est juste, seules les couleurs ou les matières ne le sont pas : une retouche, une seule (le prix du studio
    // 3D la compte)
    const retouche = verdict.reparable === 'texture' && retouchable(Object.assign({}, m, { verdict })) === null;
    b = await changer(db, b.id, (x) => Object.assign(x, { etat: retouche ? 'a_retoucher' : 'rejete', verdict, le: iso() }));
    if (retouche) return { b, cout: r.cout, enCours: true, note: 'Modèle 3D pas encore fidèle (' + note + '/10) mais la forme est juste : Élise le repeint d\'après la vraie photo (' + (verdict.ecarts[0] || verdict.resume) + ').' };
    return { b, cout: r.cout, note: 'Modèle 3D écarté (' + note + '/10) : ' + (verdict.ecarts[0] || verdict.resume || 'pas assez fidèle') + '. La boutique garde ses vraies photos.' };
  }
  // fidèle : les packshots entrent dans la galerie (après la première vraie photo), le modèle allégé rejoint la fiche
  const packs = [];
  for (const ch of m.fichiers.packs) {
    const buf = await IM.lire(ch).catch(() => null);
    if (!buf) continue;
    const img = await IM.ranger(b.id, buf, 'rendu 3D');
    packs.push(Object.assign(img, { role: 'produit', garde: true, rendu3d: true, alt: ((b.produit || {}).nom_generique || b.nom || 'Le produit') + ', rendu studio' }));
  }
  const web = {};
  for (const k of ['glb', 'usdz']) {
    if (!m.fichiers[k]) continue;
    const buf = await IM.lire(m.fichiers[k]).catch(() => null);
    if (buf) web[k] = { chemin: m.fichiers[k], sha: IM.sha1(buf), taille: buf.length };
  }
  // les plans animés, prêts pour la fiche (le fichier et son empreinte, l'affiche rangée comme une image)
  web.plans = await plansPourLeWeb(b, m);
  let images = (b.images || []).filter((i) => !i.rendu3d).map((i, k) => Object.assign({}, i, { ordre: k }));
  const deja = new Set(images.map((i) => i.sha));
  packs.filter((p) => !deja.has(p.sha)).forEach((p, k) => images.push(Object.assign(p, { ordre: 0.5 + k * 0.01 })));
  images = images.sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0)).map((i, k) => Object.assign(i, { ordre: k }));
  const rows = await db.update('hq_boutiques', { images, updated_at: iso() }, { eq: { id: b.id } });
  b = (rows && rows[0]) || Object.assign({}, b, { images });
  b = await changer(db, b.id, (x) => Object.assign(x, { etat: 'pret', verdict, web, le: iso() }));
  const plans = Object.keys(m.fichiers.plans || {}).length;
  return { b, cout: r.cout, note: 'Modèle 3D fidèle (' + note + '/10) : ' + packs.length + ' packshots studio, ' + plans + ' plan(s) animé(s), la 3D sur la fiche produit.' };
}

/* ── 5. la retouche, et les plans pour la fiche ── */
// Peut-on repeindre ce modèle ? null si oui, sinon la raison
function retouchable(m) {
  m = m || {};
  if (['rejete', 'a_retoucher'].indexOf(m.etat) < 0 && !(m.verdict && m.verdict.fidele === false)) return 'le modèle n\'est pas écarté';
  if (m.retouche) return 'déjà retouché une fois';
  if (m.verdict && m.verdict.reparable && m.verdict.reparable !== 'texture') return m.verdict.reparable === 'forme' ? 'la forme du modèle est fausse : il faut le refaire, avec plus de photos' : 'pas réparable';
  if (!m.fal || !m.fal.glb) return 'le modèle d\'origine n\'est plus chez fal';
  const depuis = Date.parse((m.fal && m.fal.le) || m.lance_le || m.le || 0);
  if (!(Date.now() - depuis < FAL_GARDE_J * 86400000)) return 'le modèle d\'origine n\'est plus chez fal (plus de ' + FAL_GARDE_J + ' jours) : refais le studio 3D';
  if (!X.tableau(m.vues).length) return 'aucune vraie photo de référence';
  return null;
}
// Lancer la retouche : le budget du jour est réservé avant l'envoi, rendu si fal refuse
async function lancerRetouche(db, c, b) {
  const m = b.modele3d || {};
  const pourquoi = retouchable(m);
  if (pourquoi) {
    b = await changer(db, b.id, (x) => Object.assign(x, { etat: 'rejete', le: iso() }));
    return { b, cout: 0, note: 'Pas de retouche : ' + pourquoi + '.' };
  }
  if (!(c.secrets || {}).fal) return finir(db, c, b, 'rejete', 'Pas de clé fal : pas de retouche.');
  const r = await CL.compter(db, c, RETOUCHE.prix, C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new CL.ErreurStudio('budget', 'budget du jour');
  // la vue de face d'abord : c'est elle que Meshy suit pour peindre
  const vue = X.tableau(m.vues).find((v) => v.angle === 'face') || X.tableau(m.vues)[0];
  const liens = await IM.liens([vue.chemin], 86400);
  let job;
  try { job = await FAL.envoyer(FAL.cle(c), RETOUCHE.id, entreeRetouche(m.fal.glb, liens[vue.chemin])); }
  catch (e) {
    await CL.compter(db, c, -RETOUCHE.prix).catch(() => null);
    // (fal sans crédit ou clé refusée : la retouche attend, le modèle reste écarté et la pièce continue sa fabrication
    // avec ses vraies photos ; le lampadaire plissé d'Allumo restait bloqué ici, 22 déc.)
    if (e && /^fal_(credit|refusee|illisible|absente)$/.test(String(e.code || ''))) return finir(db, c, b, 'rejete', e.message + ' La retouche attend : « Retoucher le modèle 3D » une fois fal réglé.');
    throw e;
  }
  b = await changer(db, b.id, (x) => Object.assign(x, { etat: 'retouche', job, reserve: arrondi((Number(x.reserve) || 0) + RETOUCHE.prix), retouche: { le: iso(), avant: x.verdict || null, style: vue.sha }, le: iso() }));
  return { b, cout: 0, enCours: true, note: 'Élise repeint le modèle 3D d\'après la vraie photo (' + RETOUCHE.nom + ', ' + RETOUCHE.prix.toFixed(2).replace('.', ',') + ' $).' };
}
function entreeRetouche(glb, image) {
  return { model_url: glb, image_style_url: image, texture_resolution: '2k', enable_original_uv: true, enable_pbr: true, enable_safety_checker: true };
}
// Demandée par Louis (une boutique déjà en ligne) : elle part au prochain passage
async function retoucher(db, b) {
  const m = b.modele3d || {};
  const pourquoi = retouchable(m);
  if (pourquoi) throw new Error('Pas de retouche : ' + pourquoi + '.');
  return changer(db, b.id, (x) => Object.assign(x, { etat: 'a_retoucher', le: iso() }));
}
// Les plans animés pour la fiche : le fichier (son empreinte : le nom sous lequel il est publié) et son affiche, rangée
// comme une image ; la couleur du fond (celle du studio de l'usine) entoure la vidéo dans la galerie
async function plansPourLeWeb(b, m) {
  const out = {};
  // (les couleurs que l'usine a reçues : le fond clair du studio, le sombre de la marque pour la révélation)
  const da = b.da || {}, pal = da.palette || DA.composer({ direction: da.direction || 'clinique' }).palette || {};
  const couleurs = { fond: '#e6e6e8', sombre: X.hexa(pal.sombre) || '#14161b' };
  for (const k of ['tour', 'approche', 'revele']) {
    const p = ((m.fichiers || {}).plans || {})[k];
    if (!p || !p.video) continue;
    const buf = await IM.lire(p.video).catch(() => null);
    // (une vraie vidéo MP4 commence par sa boîte « ftyp » : un fichier vide ou abîmé ne part pas sur la fiche)
    if (!buf || buf.length < 16 || buf.slice(4, 8).toString('latin1') !== 'ftyp') continue;
    let poster = null;
    if (p.vignette) {
      const vb = await IM.lire(p.vignette).catch(() => null);
      if (vb) poster = await IM.ranger(b.id, vb, 'affiche du plan 3D « ' + k + ' »').catch(() => null);
    }
    if (!poster) continue;
    out[k] = { video: { chemin: p.video, sha: IM.sha1(buf), taille: buf.length }, poster, duree: Number(p.duree) || null, fond: k === 'revele' ? couleurs.sombre : couleurs.fond };
  }
  return out;
}
// Un modèle fidèle d'avant les plans sur la fiche : ses plans sont préparés une fois (au passage régulier)
async function rattraperPlans(db, b) {
  const m = b.modele3d || {};
  if (m.etat !== 'pret' || !m.web || m.web.plans || !Object.keys((m.fichiers || {}).plans || {}).length) return null;
  const plans = await plansPourLeWeb(b, m);
  return changer(db, b.id, (x) => (x.etat === 'pret' && x.web && !x.web.plans ? Object.assign(x, { web: Object.assign({}, x.web, { plans }) }) : null));
}

/* ── pour la page du Comptoir ── */
function publique(b) {
  const m = b.modele3d || {};
  if (!m.etat) return null;
  return { etat: m.etat, raison: m.raison || null, erreur: m.erreur || null, matiere: m.matiere || null, vues: X.tableau(m.vues).map((v) => ({ chemin: v.chemin, angle: v.angle })),
    parties: (m.usine || {}).parties || {}, fichiers: m.fichiers || null, verdict: m.verdict || null, web: m.web || null, lance_le: m.lance_le || null, prix: MODELE.prix,
    retouche: m.retouche ? { le: m.retouche.le, avant: m.retouche.avant ? { note: m.retouche.avant.note, ecarts: m.retouche.avant.ecarts || [] } : null } : null,
    retouchable: m.etat === 'rejete' ? retouchable(m) === null : false, pourquoi_pas_retouche: m.etat === 'rejete' ? retouchable(m) : null, prix_retouche: RETOUCHE.prix,
    plans_sur_la_fiche: m.etat === 'pret' && !!(m.web && m.web.plans && Object.keys(m.web.plans).length) };
}
function chemins(b) {
  const m = b.modele3d || {}, f = m.fichiers || {};
  const affiches = Object.values((m.web || {}).plans || {}).map((p) => p && p.poster && p.poster.chemin);
  return Array.from(new Set(Object.values(f.controle || {}).concat(f.packs || [], Object.values(f.plans || {}).reduce((s, p) => s.concat([p.video, p.vignette]), []), [f.glb, f.usdz], X.tableau((m.usine || {}).emis), affiches).filter(Boolean).concat(X.tableau(m.vues).map((v) => v.chemin))));
}
// Refaire le modèle (depuis le Comptoir) : l'ancien est effacé du stockage, la mission « rendus » repart
async function refaire(db, b) {
  const m = b.modele3d || {};
  if (['modele', 'usine', 'verifier', 'retouche'].indexOf(m.etat) >= 0) throw new Error('Le studio 3D travaille déjà sur ce produit.');
  const vieux = chemins(b).filter((ch) => ch.indexOf('/3d/') > 0);
  if (vieux.length) await IM.supprimer(vieux).catch(() => null);
  const rows = await db.update('hq_boutiques', { modele3d: { etat: 'a_refaire', le: iso() }, images: (b.images || []).filter((i) => !i.rendu3d), updated_at: iso() }, { eq: { id: b.id } });
  return (rows && rows[0]) || b;
}
// Hors de la chaîne (une boutique déjà passée par le studio, dont on refait le modèle) : la page et le passage régulier
// font avancer le studio, sous le verrou de la boutique (jamais en même temps que la chaîne). Une boutique en ligne est
// republiée à la fin : avec ses packshots et sa 3D si le modèle est fidèle, sans l'ancien modèle sinon.
const ACTIFS = ['a_refaire', 'modele', 'usine', 'verifier', 'a_retoucher', 'retouche'];
async function horsChaine(db, c, b) {
  const K = require('../index');
  if (!b || ACTIFS.indexOf((b.modele3d || {}).etat) < 0 || K.prochaine(b) === 'rendus') return { b, avance: false };
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(6).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:b:' + b.id, 280, jeton))) return { b, avance: false };
  try {
    b = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
    if (ACTIFS.indexOf((b.modele3d || {}).etat) < 0) return { b, avance: false };
    const avant = b.modele3d.etat;
    const r = await avancer(db, c, b);
    const apres = ((r.b || b).modele3d || {}).etat;
    // la boutique en ligne suit : avec ses packshots et sa 3D si le modèle est fidèle, sans l'ancien modèle sinon
    const bb = r.b || b;
    if (apres !== avant && ['pret', 'rejete', 'erreur', 'impossible'].indexOf(apres) >= 0 && bb.publie_le && ['en_ligne', 'pause'].indexOf(bb.statut) >= 0) await require('../publication').demander(db, 'studio 3D ' + bb.slug).catch(() => null);
    return { b: r.b || b, avance: apres !== avant, note: r.note };
  } finally { await R.deverrouiller(db, 'comptoir:b:' + b.id, jeton); }
}
async function tick(db, fin) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['fabrication', 'en_ligne', 'pause', 'prete'] }, select: 'id,createur_id,modele3d,chaine,etape,statut,slug,publie_le', limit: 80 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  let rattrapes = 0;
  for (const x of bs) {
    if (Date.now() > fin - 60000) break;
    // (un modèle fidèle d'avant les plans sur la fiche : ses plans sont préparés, deux boutiques par passage)
    const m0 = x.modele3d || {};
    if (m0.etat === 'pret' && m0.web && !m0.web.plans && rattrapes < 2) {
      rattrapes++;
      const bb = await rattraperPlans(db, await db.one('hq_boutiques', { eq: { id: x.id } })).catch(() => null);
      if (bb && bb.publie_le && ['en_ligne', 'pause'].indexOf(bb.statut) >= 0) await require('../publication').demander(db, 'plans 3D ' + bb.slug).catch(() => null);
      if (bb) n++;
      continue;
    }
    if (ACTIFS.indexOf((x.modele3d || {}).etat) < 0) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    const r = await horsChaine(db, c, await db.one('hq_boutiques', { eq: { id: x.id } })).catch(() => null);
    if (r && r.avance) n++;
  }
  return n;
}

// Les plans animés pour Kenza (si le modèle est fidèle)
function plansPrets(b) {
  const m = b.modele3d || {};
  if (m.etat !== 'pret') return {};
  const out = {};
  Object.entries((m.fichiers || {}).plans || {}).forEach(([k, p]) => { if (p && p.video) out[k] = p; });
  return out;
}

module.exports = { MODELE, RETOUCHE, PARTIES, FICHIERS, TYPES, ANGLES, OUTIL_VUES, OUTIL_VERDICT, choisirVues, entreeModele, lireModele, avancer, commande, liensEnvoi, partie, verifier, publique, chemins, refaire, horsChaine, tick, plansPrets,
  retouchable, retoucher, lancerRetouche, entreeRetouche, plansPourLeWeb, rattraperPlans };
