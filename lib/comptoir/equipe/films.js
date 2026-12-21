// Les films en contexte (Iris) : la photo du studio qui vit. Les sites qui vendent ouvrent sur une scène qui bouge à
// peine (la lumière qui tourne, la vapeur d'une tasse, les guirlandes) ; une photo figée fait catalogue. Pour les scènes
// qui portent la boutique (le bandeau plein écran, l'ouverture de la galerie), et pour chaque décor de saison :
// 1. Le film (fal) : Kling 4.0 en 1080p, cinq secondes, la photo au début ET à la fin (la boucle ne saute pas). Ce qui
//    bouge, c'est le décor (le mouvement qu'Iris a prévu pour la scène), et la caméra à peine ; jamais le produit.
// 2. Le contrôle (Claude, Salomé) : l'image du milieu du film, là où un film dérive le plus, à côté de la photo. Le même
//    produit (forme, couleurs, matières, boutons, marquages, à la même place), une image crédible ; sinon le film est
//    écarté et la photo reste. Une image du milieu qui ne se lit pas : le film attend que Louis le regarde. Rien de
//    douteux ne part sur la boutique.
// 3. La vitrine : la photo reste dessous (son texte alternatif, ses tailles), le film s'y fond quand il est à l'écran,
//    jamais lu seul quand le visiteur demande moins d'animations ou économise ses données, un bouton pour l'arrêter.
// Le prix est dit avant (environ 1,20 $ le film). Au clic de Louis ; ou tout seul pour un compte qui l'a allumé, sous le
// plafond du mois des décors et des films.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const CL = require('../../createurs/claude');
const C = require('../../createurs/index');
const FAL = require('../../createurs/fal');
const IM = require('../images');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;

// Kling 4.0 (sa page chez fal, relue le 21 décembre 2026) : 0,235 $ la seconde en 1080p, une image de départ et une
// image de fin ; l'image du milieu, par l'outil ffmpeg de fal (quelques dixièmes de centime)
const MODELE = { id: 'fal-ai/kling-video/v4/image-to-video', nom: 'Kling 4.0 (1080p)', seconde: 0.235, duree: 5, resolution: '1080p' };
const MILIEU = 'fal-ai/ffmpeg-api/extract-frame';
const CONTROLE = 0.03;                 // Claude, deux images regardées
const PRIX = Math.ceil(Math.round(MODELE.seconde * MODELE.duree * 10000) / 100) / 100;   // (au centime au-dessus : 1,18 $)
const PLACES = ['large', 'ouverture'];
const ACTIFS = ['demande', 'envoye', 'controle'];
const ATTENTE_MAX_MIN = 40;
const ESSAIS_MILIEU = 3;
const NOTE_MIN = 7;
const TRANSITOIRES = ['surcharge', 'temps', 'budget', 'credit', 'cle_absente', 'cle_illisible', 'cle_refusee', 'cle_espace'];
const prixFilm = () => r2(PRIX + CONTROLE);
const devis = (n) => r2(Math.max(0, Number(n) || 0) * prixFilm());

// Les scènes qui peuvent vivre : celles du studio, aux places qui portent la boutique
function animable(i) {
  return !!(i && i.chemin && i.sha && i.studio && PLACES.indexOf(i.studio.place) >= 0 && i.genere && i.studio.methode !== 'recadrage' && i.garde !== false && i.role !== 'ecarte');
}
// Celles qui n'ont pas (encore) leur film (un film raté pour une panne peut repartir)
function aFilmer(b) { return ((b && b.images) || []).filter((i) => animable(i) && (!i.film || i.film.etat === 'erreur')); }
function enCours(b) { return ((b && b.images) || []).filter((i) => i && i.film && ACTIFS.indexOf(i.film.etat) >= 0); }

/* ── 1. le film ── */
// Ce qui bouge : le mouvement prévu par Iris pour la scène, sinon celui de sa place ; jamais le produit
function invite(img) {
  const st = img.studio || {};
  const mv = String(st.mouvement || '').replace(/[^\x20-\x7E]+/g, ' ').trim().slice(0, 300);
  const defaut = st.place === 'large'
    ? 'soft natural light slowly shifting across the scene, a faint movement in the air (a curtain, a leaf, steam), the camera drifting forward very slightly'
    : 'soft light slowly shifting, a gentle ambient movement in the background, the camera almost still';
  const personne = st.methode === 'usage'
    ? ' The person stays natural and almost still (breathing, a blink); the product stays in their hands exactly as it is.'
    : ' Nobody touches or moves the product.';
  return 'A calm, premium product film, five seconds, one continuous shot. ' + (mv || defaut) + '.' + personne +
    ' The product stays perfectly identical in every frame: same shape, proportions, colours, materials, buttons, screen and markings, at the same size and place; nothing is added to it or removed from it.' +
    ' No text, no logo, no new object, no person appears or disappears. Realistic physics, photographic quality, no morphing.' +
    ' The last frame returns exactly to the first frame, so the film loops seamlessly.';
}
function entree(url, prompt) { return { prompt, start_image_url: url, end_image_url: url, duration: MODELE.duree, resolution: MODELE.resolution }; }
// (une vidéo MP4 : « ftyp » à son cinquième octet)
const estMp4 = (buf) => !!buf && buf.length > 12 && buf.slice(4, 8).toString('latin1') === 'ftyp';
// l'image du milieu rendue par fal, quelle que soit sa forme
function lireMilieu(s) {
  const o = X.obj(s && (s.images || s.frame || s.image) ? s : (s && (s.response || s.data)) || s);
  const im = X.tableau(o.images)[0] || o.frame || o.image || null;
  const u = im && (typeof im === 'string' ? im : im.url);
  return typeof u === 'string' && FAL.mediaAccepte(u) ? u : null;
}

// Un film change sur une image de la boutique (relue juste avant : rien d'autre ne bouge)
async function poserFilm(db, id, sha, patch) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  if (!b) return null;
  let vu = false;
  const images = (b.images || []).map((i) => {
    if (!i || i.sha !== sha) return i;
    vu = true;
    return Object.assign({}, i, { film: patch === null ? undefined : Object.assign({}, i.film || {}, patch) });
  });
  if (!vu) return b;
  const rows = await db.update('hq_boutiques', { images, updated_at: iso() }, { eq: { id } });
  return (rows && rows[0]) || Object.assign({}, b, { images });
}

// Envoyer un film chez fal (son prix réservé sur le budget du jour, rendu si l'envoi échoue)
async function envoyer(db, c, img) {
  const r = await CL.compter(db, c, PRIX, C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new CL.ErreurStudio('budget', 'budget du jour');
  const lien = (await IM.liens([img.chemin], 86400))[img.chemin];
  if (!lien) { await CL.compter(db, c, -PRIX).catch(() => null); throw new Error('la photo de la scène est introuvable'); }
  try { return { job: await FAL.envoyer(FAL.cle(c), MODELE.id, entree(lien, invite(img))), prix: PRIX }; }
  catch (e) { await CL.compter(db, c, -PRIX).catch(() => null); throw e; }
}

/* ── 2. le contrôle ── */
const OUTIL = {
  name: 'controle_film', description: 'Rend le contrôle du film.',
  input_schema: { type: 'object', required: ['identique', 'credible', 'note', 'pourquoi'], properties: {
    identique: { type: 'boolean', description: 'le produit de l\'image du film est-il exactement celui de la photo (forme, proportions, couleurs, matières, boutons, écran, marquages), à la même place et à la même taille ?' },
    credible: { type: 'boolean', description: 'l\'image du film est-elle une photo crédible : aucune déformation, aucun fondu, aucune main ou visage abîmé, aucun objet ou texte apparu ?' },
    note: { type: 'integer', description: 'de 0 à 10 : l\'image du film est-elle aussi belle et juste que la photo ?' },
    pourquoi: { type: 'string', description: 'une phrase pour Louis : ce qui va, ou ce qui a bougé' }
  } }
};
async function controler(db, c, b, lienPhoto, milieu) {
  const system = 'Tu es Salomé, directrice artistique de la marque ' + X.marque(b) + '. Tu contrôles un film de cinq secondes fait à partir d\'une photo de la boutique : la première image jointe est la photo (le film commence et finit sur elle), la seconde est l\'image du milieu du film, là où il dérive le plus. Le film part sur la boutique seulement si le produit est resté exactement le même et si l\'image reste une photo crédible. Sois exigeante : un client qui voit le produit changer d\'une image à l\'autre ne fait plus confiance.';
  const r = await X.appel(db, c, { system, prompt: 'Produit : ' + X.produit(b) + '\n\nCompare les deux images et rends ton contrôle.', outil: OUTIL, images: [lienPhoto, milieu], imagesMax: 2, maxTokens: 600 });
  const s = X.obj(r.s);
  return { identique: s.identique === true, credible: s.credible === true, note: Math.max(0, Math.min(10, Math.round(Number(s.note) || 0))), pourquoi: X.propre(s.pourquoi, 240), cout: r.cout };
}

/* ── le passage : chaque film avance d'un pas ── */
async function avancer(db, c, b) {
  const films = enCours(b);
  if (!films.length) return { b, avance: false, pret: 0, cout: 0 };
  let avance = false, pret = 0, cout = 0, note = null;
  for (const img of films) {
    const f = img.film;
    if (f.etat === 'demande') {
      if (!(c.secrets || {}).fal) { await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: 'clé fal absente', le: iso() }); avance = true; continue; }
      let r;
      try { r = await envoyer(db, c, img); }
      catch (e) {
        // (le budget du jour, fal surchargé : le film attend le passage suivant ; une clé refusée ou sans crédit : on le dit)
        if (e && (e.code === 'budget' || e.code === 'fal_surcharge')) { note = e.code === 'budget' ? 'Les films attendent le budget de demain.' : 'fal ne répond pas bien : les films repartent au passage suivant.'; break; }
        if (e && /^fal_(credit|refusee|absente|illisible)$/.test(e.code)) { note = court(e.message, 200); break; }
        await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: court(e.message || String(e), 200), le: iso() });
        avance = true; continue;
      }
      await poserFilm(db, b.id, img.sha, { etat: 'envoye', job: r.job, prix: r.prix, lance_le: iso(), le: iso(), erreur: null });
      avance = true; continue;
    }
    if (f.etat === 'envoye') {
      let s;
      try { s = await FAL.suivre(FAL.cle(c), f.job || {}); }
      catch (e) { if (e && /^fal_(credit|refusee)$/.test(e.code)) { note = court(e.message, 200); break; } s = { etat: 'attente' }; }
      if (s.etat === 'attente' || s.etat === 'en_cours') {
        if (Date.now() - Date.parse(f.lance_le || f.le) > ATTENTE_MAX_MIN * 60000) {
          await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: 'fal n\'a pas rendu le film en ' + ATTENTE_MAX_MIN + ' minutes', job: null, le: iso() });
          avance = true;
        }
        continue;
      }
      const v = s.etat === 'fini' ? FAL.lireVideo(s.sortie) : { erreur: s.erreur || 'demande perdue chez fal' };
      if (!v.url) {
        // (fal n'a rien rendu : il ne facture pas, la réservation revient)
        await CL.compter(db, c, -(Number(f.prix) || PRIX)).catch(() => null);
        await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: court(v.erreur || 'pas de film rendu', 200), job: null, le: iso() });
        avance = true; continue;
      }
      let buf;
      try { buf = await FAL.telechargerMedia(v.url, { video: true }); }
      catch (e) {
        if (e && e.code === 'fal_surcharge') continue;
        await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: court(e.message, 200), job: null, le: iso() });
        avance = true; continue;
      }
      if (!estMp4(buf)) { await poserFilm(db, b.id, img.sha, { etat: 'erreur', erreur: 'fal n\'a pas rendu une vidéo MP4', job: null, le: iso() }); avance = true; continue; }
      const sha = crypto.createHash('sha1').update(buf).digest('hex');
      const chemin = 'b/' + b.id + '/films/' + sha + '.mp4';
      await IM.deposerFichier(chemin, buf, 'video/mp4');
      await poserFilm(db, b.id, img.sha, { etat: 'controle', video: { chemin, sha, taille: buf.length }, source: v.url, job: null, le: iso() });
      avance = true; continue;
    }
    if (f.etat === 'controle') {
      let milieu = null;
      try { milieu = lireMilieu(await FAL.executer(FAL.cle(c), MILIEU, { video_url: f.source, frame_type: 'middle' }, 60000)); }
      catch (e) { if (e && /^fal_(credit|refusee)$/.test(e.code)) { note = court(e.message, 200); break; } milieu = null; }
      if (!milieu) {
        const essais = (Number(f.essais_milieu) || 0) + 1;
        await poserFilm(db, b.id, img.sha, essais >= ESSAIS_MILIEU
          ? { etat: 'a_voir', pourquoi: 'L\'image du milieu du film ne se lit pas : regarde-le avant qu\'il parte sur la boutique.', essais_milieu: essais, le: iso() }
          : { essais_milieu: essais, le: iso() });
        avance = true; continue;
      }
      const lien = (await IM.liens([img.chemin], 3600))[img.chemin];
      let v;
      try { v = await controler(db, c, b, lien, milieu); }
      catch (e) {
        if (e && TRANSITOIRES.indexOf(e.code) >= 0) { note = court(e.message, 200); break; }
        await poserFilm(db, b.id, img.sha, { etat: 'a_voir', pourquoi: 'Le contrôle n\'a pas répondu (' + court(e.message, 100) + ') : regarde le film avant qu\'il parte.', le: iso() });
        avance = true; continue;
      }
      cout += v.cout;
      const ok = v.identique && v.credible && v.note >= NOTE_MIN;
      await poserFilm(db, b.id, img.sha, { etat: ok ? 'pret' : 'rejete', note: v.note, pourquoi: v.pourquoi, identique: v.identique, credible: v.credible, verifie_le: iso(), source: null, le: iso() });
      // (un film écarté ne sert plus : son fichier s'en va)
      if (!ok && f.video && f.video.chemin) IM.supprimer([f.video.chemin]).catch(() => null);
      if (ok) pret++;
      avance = true;
    }
  }
  b = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
  return { b, avance, pret, cout, note };
}

/* ── ce que Louis décide ── */
// Animer les scènes : le prix est dit avant ; elles partent au passage suivant (ou tout de suite, sur son clic). Un film
// écarté par Salomé se retente sur le clic de Louis seulement (trois essais au plus : le contrôle garde la porte)
const ESSAIS_MAX = 3;
const retentable = (i) => animable(i) && !!i.film && i.film.etat === 'rejete' && (Number(i.film.essais) || 1) < ESSAIS_MAX;
async function demander(db, c, b, par, shas) {
  if (!(c.secrets || {}).fal) throw new Error('Branche ta clé fal dans les Réglages : les films passent par fal.');
  const liste = aFilmer(b).concat(shas && par !== 'auto' ? ((b && b.images) || []).filter(retentable) : []).filter((i) => !shas || shas.indexOf(i.sha) >= 0);
  if (!liste.length) {
    const i = shas && shas.length === 1 ? ((b && b.images) || []).find((x) => x && x.sha === shas[0]) : null;
    if (i && i.film && i.film.etat === 'rejete') throw new Error('Ce film a déjà été tenté ' + ESSAIS_MAX + ' fois : la photo reste. Refais la photo du studio pour en tenter un autre.');
    throw new Error('Aucune scène à animer : il faut d\'abord les photos du studio (l\'ouverture, le bandeau).');
  }
  const reste = Math.max(0, (Number(C.reglagesDe(c).budget_jour) || 0) - Number((((c.couts || {}).jours || {})[C.jourDe(c)]) || 0));
  if (reste < PRIX) throw new Error('Il reste ' + r2(reste).toFixed(2).replace('.', ',') + ' $ sur ton budget du jour, un film en demande environ ' + prixFilm().toFixed(2).replace('.', ',') + ' $ : monte ton budget du jour dans les Réglages.');
  for (const i of liste) {
    b = (await poserFilm(db, b.id, i.sha, { etat: 'demande', par: par || 'louis', demande_le: iso(), le: iso(), erreur: null, essais_milieu: 0, essais: (Number((i.film || {}).essais) || 0) + 1,
      note: null, pourquoi: null, identique: null, credible: null, video: null, source: null, job: null, verifie_le: null, par_louis: null })) || b;
  }
  return { b, n: liste.length, devis: devis(liste.length) };
}
// Un film que Louis a regardé : il le garde (s'il attendait son regard) ou l'écarte (toujours possible)
async function garder(db, b, sha) {
  const img = ((b.images || []).find((i) => i && i.sha === sha)) || null;
  if (!img || !img.film || img.film.etat !== 'a_voir') throw new Error('Ce film n\'attend pas ton regard.');
  return poserFilm(db, b.id, sha, { etat: 'pret', par_louis: true, verifie_le: iso(), source: null, le: iso() });
}
async function ecarter(db, b, sha) {
  const img = ((b.images || []).find((i) => i && i.sha === sha)) || null;
  if (!img || !img.film || ['pret', 'a_voir', 'rejete', 'erreur'].indexOf(img.film.etat) < 0) throw new Error('Pas de film à écarter sur cette image.');
  const ch = img.film.video && img.film.video.chemin;
  const r = await poserFilm(db, b.id, sha, { etat: 'rejete', par_louis: true, pourquoi: 'Écarté par Louis.', source: null, le: iso() });
  if (ch) IM.supprimer([ch]).catch(() => null);
  return r;
}

/* ── le passage régulier ── */
// Ce que les films automatiques ont coûté ce mois-ci (pour le plafond des décors et des films)
function depenseDuMois(bs, mois) {
  return r2(bs.reduce((t, x) => t + ((x.images || []).filter((i) => i && i.film && i.film.par === 'auto' && String(i.film.demande_le || '').slice(0, 7) === mois && i.film.etat !== 'erreur')
    .reduce((a, i) => a + (Number(i.film.prix) || PRIX), 0)), 0));
}
async function tick(db, fin) {
  const R = require('../../runtime');
  const VT = require('../vitrine');
  const PH = require('./photos');
  let n = 0;
  const bs = await db.select('hq_boutiques', { in: { statut: ['fabrication', 'prete', 'en_ligne', 'pause'] }, select: 'id,createur_id,images,statut,studio_photo,dossier,genre,maison_id', limit: 300 }).catch(() => []);
  const comptes = new Map();
  const compte = async (id) => { if (!comptes.has(id)) comptes.set(id, await db.one('hq_createurs', { eq: { id } }).catch(() => null)); return comptes.get(id); };
  // 1. les films en route avancent
  for (const x of bs.filter((y) => enCours(y).length)) {
    if (Date.now() > fin - 60000) break;
    const c = await compte(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    const jeton = crypto.randomBytes(6).toString('hex');
    if (!(await R.verrouiller(db, 'comptoir:b:' + x.id, 280, jeton))) continue;
    try {
      const b = await db.one('hq_boutiques', { eq: { id: x.id } });
      if (!b) continue;
      const r = await CL.avecDepense({ total: 0 }, () => avancer(db, c, b)).catch(() => null);
      if (r && r.avance) n++;
      if (r && r.pret && (b.statut === 'en_ligne' || b.statut === 'pause')) await require('../publication').demander(db, 'films ' + b.id).catch(() => null);
    } finally { await R.deverrouiller(db, 'comptoir:b:' + x.id, jeton); }
  }
  // 2. les comptes qui l'ont allumé : les scènes du jour (le décor de saison compris) qui n'ont pas leur film, une boutique
  // à la fois, sous le plafond du mois des décors et des films
  if (Date.now() > fin - 90000) return n;
  const mois = new Date().toISOString().slice(0, 7);
  for (const x of bs) {
    if (x.statut !== 'en_ligne' || require('../index').estMaison(x) || ((x.studio_photo || {}).etat !== 'fait') || enCours(x).length) continue;
    const jour = VT.duJour(x, new Date());
    // (une panne ne repart pas toute seule : Louis la relance d'un clic)
    const vues = aFilmer(jour).filter((i) => !i.film);
    if (!vues.length) continue;
    const c = await compte(x.createur_id);
    if (!c || c.statut !== 'active' || !(c.secrets || {}).fal) continue;
    const rg = PH.reglagesDe(c);
    if (!rg.films) continue;
    const deja = PH.depenseSaisonsDuMois(bs.filter((y) => y.createur_id === c.id), mois);
    if (deja + devis(vues.length) > rg.saisons_max) continue;
    const jeton = crypto.randomBytes(6).toString('hex');
    if (!(await R.verrouiller(db, 'comptoir:b:' + x.id, 280, jeton))) continue;
    try {
      const b = await db.one('hq_boutiques', { eq: { id: x.id } });
      if (!b) continue;
      await demander(db, c, b, 'auto', vues.map((i) => i.sha)).catch(() => null);
      n++;
      break;
    } finally { await R.deverrouiller(db, 'comptoir:b:' + x.id, jeton); }
  }
  return n;
}

/* ── ce que la page du Comptoir montre ── */
function publique(b) {
  const imgs = (b.images || []).filter((i) => i && i.film);
  return {
    prix: prixFilm(), modele: MODELE.nom, duree: MODELE.duree,
    a_filmer: aFilmer(b).map((i) => i.sha), devis: devis(aFilmer(b).length), retentables: ((b.images || []).filter(retentable)).map((i) => i.sha),
    en_cours: imgs.filter((i) => ACTIFS.indexOf(i.film.etat) >= 0).length,
    films: imgs.map((i) => ({ sha: i.sha, place: (i.studio || {}).place || null, saison: (i.studio || {}).saison || null, etat: i.film.etat, note: i.film.note != null ? i.film.note : null, pourquoi: i.film.pourquoi || null, erreur: i.film.erreur || null, video: i.film.video ? i.film.video.chemin : null, par: i.film.par || null }))
  };
}
function chemins(b) { return ((b && b.images) || []).filter((i) => i && i.film && i.film.video && i.film.video.chemin && ['pret', 'a_voir', 'controle'].indexOf(i.film.etat) >= 0).map((i) => i.film.video.chemin); }

module.exports = { MODELE, MILIEU, PRIX, PLACES, ACTIFS, NOTE_MIN, prixFilm, devis, animable, aFilmer, enCours, invite, entree, estMp4, lireMilieu, poserFilm, envoyer, controler, OUTIL, avancer, demander, garder, ecarter, depenseDuMois, tick, publique, chemins };
