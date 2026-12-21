// Les vraies vidéos du produit (les « rushes ») : ce que Louis a filmé lui-même (le produit reçu en échantillon, en main,
// en usage) ou ce que son fournisseur lui a donné. Rien n'est inventé, rien n'est pris ailleurs : il dépose les fichiers
// et atteste qu'il a le droit de s'en servir.
//
// 1. Le dépôt (onglet Vidéos) : jusqu'à huit vidéos MP4 ou MOV de 49 Mo au plus, envoyées droit dans le stockage par
//    liens signés ; la tour vérifie que chaque fichier est bien une vidéo (son en-tête) avant de le prendre.
// 2. Le dérushage (l'usine, GitHub Actions, usine/rushes.js) : chaque vidéo est mise au propre (1080p, couleurs
//    standard même filmée en HDR, sans son), découpée en scènes, avec une vignette par scène et une planche numérotée.
//    L'original est effacé dès que la copie propre existe.
// 3. Le regard de Kenza (Claude, sur les planches) : ce que montre chaque scène, si le produit y est, et ce qui
//    l'écarte d'une pub (texte incrusté, logo d'une autre marque, filigrane). Le code tranche : une scène sert si le
//    produit s'y voit, sans rien d'incrusté, assez nette et assez claire.
// 4. Kenza monte ses pubs avec ces scènes en priorité (videos.js) : du vrai produit, filmé pour de vrai.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const G = require('../../studio/github');
const IM = require('../images');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const CLIPS_MAX = 8;
const OCTETS_MAX = 49 * 1048576;
const TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
const USINE_MAX_MIN = 30;
const PANNES_MAX = 5;                 // pannes de l'IA d'affilée avant d'arrêter le regard d'une vidéo
const DEPOT_MAX_MIN = 120;            // un lien de dépôt jamais suivi d'un ajout : son fichier est effacé après deux heures
const FLOU_MAX = 11, LUMIERE_MIN = 38;
const GENRES = ['demonstration', 'en_main', 'detail', 'deballage', 'ambiance', 'filme', 'autre'];
const GENRES_NOMS = { demonstration: 'démonstration', en_main: 'en main', detail: 'gros plan', deballage: 'déballage', ambiance: 'ambiance', filme: 'filmé par le produit', autre: 'autre' };
const FICHIER = /^(video\.mp4|planche\.jpg|s-(0[1-9]|1[0-2])\.jpg)$/;

const OUTIL = {
  name: 'scenes_vues', description: 'Rend ce que montre chaque scène de chaque vidéo.',
  input_schema: { type: 'object', required: ['videos'], properties: { videos: { type: 'array', items: { type: 'object', required: ['video', 'scenes'], properties: {
    video: { type: 'integer', description: 'Le numéro de la vidéo (celui de sa planche).' },
    scenes: { type: 'array', items: { type: 'object', required: ['n', 'montre', 'produit', 'filme_par', 'genre', 'texte', 'horodatage', 'autre_marque', 'filigrane', 'visage', 'plaque', 'note'], properties: {
      n: { type: 'integer', description: 'Le numéro de la case sur la planche.' },
      montre: { type: 'string', description: 'Ce qu\'on voit, en français, une ligne factuelle (12 mots au plus).' },
      produit: { type: 'boolean', description: 'Le produit de la boutique est clairement visible.' },
      filme_par: { type: 'boolean', description: 'La scène est l\'image enregistrée PAR le produit (une caméra : la route vue par la caméra embarquée, la pièce vue par la caméra de surveillance), pas le produit lui-même.' },
      genre: { type: 'string', enum: GENRES },
      texte: { type: 'boolean', description: 'Du texte est incrusté dans l\'image (sous-titres, slogans, prix).' },
      horodatage: { type: 'boolean', description: 'Le seul texte incrusté est l\'horodatage de la caméra (date, heure, vitesse, position).' },
      autre_marque: { type: 'boolean', description: 'Le logo ou le nom d\'une autre marque ou d\'une autre boutique est visible.' },
      filigrane: { type: 'boolean', description: 'Un filigrane (TikTok, banque d\'images, site) est visible.' },
      visage: { type: 'boolean', description: 'Le visage d\'une personne est reconnaissable.' },
      plaque: { type: 'boolean', description: 'Une plaque d\'immatriculation est lisible (en entier ou presque).' },
      note: { type: 'integer', description: 'De 0 à 10 : ce que la scène vaut dans une pub (lisible, le produit en valeur, de l\'action).' } } } } } } } } }
};

/* ── l'état, changé sous verrou (la page, l'usine et le passage régulier écrivent tous ici) ── */
async function changer(db, id, f) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(8).toString('hex');
  for (let k = 0; k < 20; k++) { if (await R.verrouiller(db, 'comptoir:rushes:' + id, 30, jeton)) break; if (k === 19) throw new Error('les vidéos de cette boutique sont occupées, réessaie'); await new Promise((ok) => setTimeout(ok, 250)); }
  try {
    const b = await db.one('hq_boutiques', { eq: { id } });
    if (!b) return null;
    const r0 = JSON.parse(JSON.stringify(b.rushes || {}));
    r0.clips = X.tableau(r0.clips);
    const r = await f(r0, b);
    if (!r) return b;
    const p = { rushes: r, updated_at: iso() };
    await db.update('hq_boutiques', p, { eq: { id } });
    return Object.assign({}, b, p);
  } finally { await R.deverrouiller(db, 'comptoir:rushes:' + id, jeton); }
}
const clipsDe = (b) => X.tableau((b.rushes || {}).clips);
const nomSur = (x) => court(String(x || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\p{L}\p{N} _.-]/gu, ' ').replace(/\s+/g, ' ').trim(), 60) || 'Vidéo';

/* ── 1. le dépôt ── */
// Les liens d'envoi : l'attestation de droits est exigée ici, à chaque dépôt
async function liensDepot(db, b, fichiers, droits) {
  if (droits !== true) return { code: 400, erreur: 'Coche d\'abord la case : ces vidéos sont à toi, ou ton fournisseur t\'autorise à t\'en servir.' };
  const liste = X.tableau(fichiers).slice(0, CLIPS_MAX + 1);
  if (!liste.length) return { code: 400, erreur: 'Aucune vidéo à déposer.' };
  const place = CLIPS_MAX - clipsDe(b).length;
  if (liste.length > place) return { code: 400, erreur: place > 0 ? 'Il reste ' + place + ' place(s) : huit vidéos au plus par boutique (supprime celles qui ne servent pas).' : 'Huit vidéos au plus par boutique : supprime celles qui ne servent pas.' };
  const envois = [];
  for (const f of liste) {
    const ext = TYPES[String((f || {}).type || '').toLowerCase()];
    if (!ext) return { code: 400, erreur: '« ' + nomSur(f && f.nom) + ' » : seulement des vidéos MP4 ou MOV.' };
    const taille = Number(f.taille);
    if (!(taille > 20000)) return { code: 400, erreur: '« ' + nomSur(f.nom) + ' » est vide.' };
    if (taille > OCTETS_MAX) return { code: 400, erreur: '« ' + nomSur(f.nom) + ' » pèse ' + Math.round(taille / 1048576) + ' Mo : 49 Mo au plus par vidéo (environ 40 secondes en 1080p). Coupe-la, ou filme en 1080p plutôt qu\'en 4K.' };
    const id = crypto.randomBytes(4).toString('hex');
    const chemin = 'b/' + b.id + '/rushes/' + id + '-origine.' + ext;
    envois.push({ id, chemin, url: await IM.lienEnvoi(chemin), type: Object.keys(TYPES).find((t) => TYPES[t] === ext), nom: nomSur(f.nom) });
  }
  // les liens donnés sont notés : un dépôt abandonné en route (onglet fermé) sera effacé du stockage
  await changer(db, b.id, (r) => { r.depots = X.tableau(r.depots).concat(envois.map((e) => ({ chemin: e.chemin, le: iso() }))).slice(-3 * CLIPS_MAX); return r; });
  return { code: 200, envois };
}
// MP4 et MOV commencent par une boîte « ftyp » (ou, pour de vieux MOV, « moov », « mdat », « wide », « free »)
function estVideo(buf) {
  if (!buf || buf.length < 12) return false;
  const boite = buf.slice(4, 8).toString('latin1');
  return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].indexOf(boite) >= 0 && buf.readUInt32BE(0) >= 8;
}
// Les vidéos déposées entrent dans la boutique, puis l'usine est lancée
async function ajouter(db, b, clips) {
  const prefixe = 'b/' + b.id + '/rushes/';
  const recus = [], refus = [];
  for (const x of X.tableau(clips).slice(0, CLIPS_MAX)) {
    const id = String((x || {}).id || ''), chemin = String((x || {}).chemin || '');
    if (!/^[a-f0-9]{8}$/.test(id) || chemin.indexOf(prefixe + id + '-origine.') !== 0 || !/\.(mp4|mov)$/.test(chemin)) { refus.push('fichier inconnu'); continue; }
    const d = await IM.debut(chemin, 4096).catch(() => null);
    if (!d || !estVideo(d.octets)) { refus.push('« ' + nomSur(x.nom) + ' » n\'est pas une vidéo lisible'); await IM.supprimer([chemin]).catch(() => null); continue; }
    if (d.taille > OCTETS_MAX + 1048576) { refus.push('« ' + nomSur(x.nom) + ' » est trop lourde'); await IM.supprimer([chemin]).catch(() => null); continue; }
    recus.push({ id, nom: nomSur(x.nom), origine: chemin, taille: d.taille || null, depose_le: iso(), etat: 'depose' });
  }
  if (!recus.length) return { b, ajoutees: 0, refus };
  const entrees = [], enTrop = [];
  b = await changer(db, b.id, (r) => {
    const deja = new Set(r.clips.map((c) => c.id));
    recus.forEach((c) => {
      if (deja.has(c.id)) return;
      if (r.clips.length < CLIPS_MAX) { r.clips.push(c); entrees.push(c.origine); } else enTrop.push(c.origine);
    });
    const suivis = new Set(entrees.concat(enTrop));
    r.depots = X.tableau(r.depots).filter((d) => d && !suivis.has(d.chemin));
    r.droits_le = iso();
    return r;
  });
  // plus de place (deux dépôts en même temps) : le fichier en trop ne reste pas dans le stockage
  if (enTrop.length) { await IM.supprimer(enTrop).catch(() => null); refus.push('huit vidéos au plus par boutique'); }
  b = await lancerUsine(db, b);
  return { b, ajoutees: entrees.length, refus };
}

/* ── 2. l'usine ── */
async function lancerUsine(db, b) {
  if (!clipsDe(b).some((c) => c.etat === 'depose')) return b;
  if (!G.branche()) {
    return changer(db, b.id, (r) => { r.clips.forEach((c) => { if (c.etat === 'depose') { c.etat = 'erreur'; c.erreur = 'L\'usine n\'est pas branchée (jeton GitHub de la tour) : branche-la puis relance.'; } }); return r; });
  }
  b = await changer(db, b.id, (r) => {
    // une usine déjà en route prendra aussi les nouvelles vidéos seulement si elle n'a pas encore pris sa commande
    r.clips.forEach((c) => { if (c.etat === 'depose') { c.etat = 'usine'; c.erreur = null; } });
    r.usine = { jeton: crypto.randomBytes(12).toString('hex'), demande_le: iso(), etat: 'demande', essais: ((r.usine || {}).essais || 0) + 1 };
    return r;
  });
  try { await G.lancerRushes(b.id); }
  catch (e) {
    b = await changer(db, b.id, (r) => { r.clips.forEach((c) => { if (c.etat === 'usine') { c.etat = 'erreur'; c.erreur = 'L\'usine n\'a pas démarré : ' + court(e.message, 140) + '. Relance.'; } }); r.usine = Object.assign({}, r.usine, { etat: 'echec' }); return r; });
  }
  return b;
}
// La commande de l'usine : les vidéos à dérusher, par liens signés (deux heures)
async function commande(db, id) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  const u = b && (b.rushes || {}).usine;
  const attente = b ? clipsDe(b).filter((c) => c.etat === 'usine' && c.origine) : [];
  if (!u || u.etat !== 'demande' || !attente.length) return null;
  const liens = await IM.liens(attente.map((c) => c.origine), 7200);
  return { jeton: u.jeton, clips: attente.filter((c) => liens[c.origine]).map((c) => ({ id: c.id, url: liens[c.origine] })) };
}
const cheminUsine = (id, clip, jeton, nom) => 'b/' + id + '/rushes/' + clip + '-' + jeton.slice(0, 8) + '-' + nom;
async function liensEnvoi(db, id, jeton, clip, fichiers) {
  const b = await db.one('hq_boutiques', { eq: { id }, select: 'id,rushes' });
  const u = b && (b.rushes || {}).usine;
  if (!u || u.etat !== 'demande' || u.jeton !== jeton) return { code: 409, erreur: 'demande périmée' };
  if (!clipsDe(b).some((c) => c.id === clip && c.etat === 'usine')) return { code: 400, erreur: 'vidéo inconnue' };
  const liens = {}, chemins = {};
  for (const f of X.tableau(fichiers).slice(0, 14)) {
    if (!f || !FICHIER.test(String(f.nom))) return { code: 400, erreur: 'fichier refusé : ' + court(f && f.nom, 40) };
    if (!(Number(f.taille) > 0) || Number(f.taille) > OCTETS_MAX) return { code: 400, erreur: 'fichier trop lourd : ' + f.nom };
    chemins[f.nom] = cheminUsine(id, clip, jeton, f.nom);
    liens[f.nom] = await IM.lienEnvoi(chemins[f.nom]);
  }
  // chaque adresse donnée est notée : supprimer la vidéo efface aussi ce que l'usine a envoyé sans en rendre compte
  await changer(db, id, (r) => { const c = r.clips.find((x) => x.id === clip); if (!c) return null; c.emis = Array.from(new Set(X.tableau(c.emis).concat(Object.values(chemins)))).slice(-40); return r; });
  return { code: 200, liens, chemins };
}
// Le compte rendu d'une vidéo : sa copie propre, ses scènes et leurs mesures ; l'original n'a plus de raison de rester
async function clipFini(db, id, jeton, compte) {
  let origine = null, trouve = false;
  const b = await changer(db, id, (r) => {
    const u = r.usine || {};
    if (u.etat !== 'demande' || u.jeton !== jeton) return null;
    const c = r.clips.find((x) => x.id === compte.clip && x.etat === 'usine');
    if (!c) return null;
    trouve = true;
    const sur = (nom) => { const ch = X.obj(compte.chemins)[nom]; return ch === cheminUsine(id, c.id, jeton, nom) ? ch : null; };
    if (compte.ok === true && sur('video.mp4') && sur('planche.jpg')) {
      const m = X.obj(compte.meta);
      c.video = sur('video.mp4'); c.planche = sur('planche.jpg');
      c.meta = { duree: X.nombre(m.duree, 0, 600, 0), largeur: X.entier(m.largeur, 0, 8000, 0), hauteur: X.entier(m.hauteur, 0, 8000, 0), ips: X.nombre(m.ips, 1, 120, 30), portrait: !!m.portrait, hdr: !!m.hdr, coupee: !!m.coupee };
      c.scenes = X.tableau(compte.scenes).slice(0, 12).map((s, k) => {
        const n = X.entier(s && s.n, 1, 12, k + 1), t0 = X.nombre(s && s.t0, 0, 600, 0), t1 = X.nombre(s && s.t1, 0, 600, 0);
        return t1 - t0 >= 0.3 ? { n, t0, t1, vignette: sur('s-' + String(n).padStart(2, '0') + '.jpg'), flou: X.nombre(s.flou, 0, 1000, null), lumiere: X.nombre(s.lumiere, 0, 255, null) } : null;
      }).filter(Boolean);
      if (!c.scenes.length) { c.etat = 'erreur'; c.erreur = 'Aucune scène exploitable dans cette vidéo.'; }
      else { c.etat = 'regard'; c.erreur = null; origine = c.origine; c.origine = null; }
    } else { c.etat = 'erreur'; c.erreur = court(compte.erreur, 240) || 'Le dérushage a échoué.'; }
    if (!r.clips.some((x) => x.etat === 'usine')) r.usine = Object.assign({}, u, { etat: 'fini', fini_le: iso() });
    return r;
  });
  if (!trouve) return { code: 409, erreur: 'demande périmée' };
  if (origine) await IM.supprimer([origine]).catch(() => null);
  return { code: 200, ok: true, reste: clipsDe(b).filter((c) => c.etat === 'usine').length };
}

/* ── 3. le regard de Kenza ── */
// ce qui écarte une scène d'une pub, en clair ; rien : elle sert
function jugement(s) {
  const v = s.vu || {};
  if (!s.vu) return 'pas encore regardée';
  if (!v.produit && !v.filme_par) return 'le produit ne s\'y voit pas';
  if (v.autre_marque) return 'une autre marque est visible';
  if (v.filigrane) return 'un filigrane est incrusté';
  // (l'horodatage d'une caméra fait partie de son image : il dit que la scène est vraie)
  if (v.texte && !(v.filme_par && v.horodatage)) return 'du texte est incrusté';
  // une plaque lisible, le visage d'un inconnu filmé par la caméra : des données personnelles, pas de pub sans flou (CNIL)
  if (v.plaque) return 'une plaque d\'immatriculation est lisible (pas de pub sans flou)';
  if (v.filme_par && v.visage) return 'un visage est reconnaissable (pas de pub sans flou)';
  if (s.flou != null && s.flou > FLOU_MAX) return 'floue';
  if (s.lumiere != null && s.lumiere < LUMIERE_MIN) return 'trop sombre';
  return null;
}
async function regarder(db, c, b) {
  const aVoir = clipsDe(b).filter((x) => x.etat === 'regard' && x.planche).slice(0, 6);
  if (!aVoir.length) return { b, cout: 0, vues: 0 };
  const photo = (b.images || []).find((i) => i.garde !== false && i.role !== 'ecarte' && require('../index').photoPropre(i) && !i.genere && !i.rendu3d && i.chemin) || (b.images || []).find((i) => i.garde !== false && i.role !== 'ecarte' && !i.texte && !i.genere && !i.rendu3d && i.chemin) || (b.images || []).find((i) => i.garde !== false && i.chemin);
  const liens = await IM.liens(aVoir.map((x) => x.planche).concat(photo ? [photo.chemin] : []), 1800);
  const images = (photo && liens[photo.chemin] ? [liens[photo.chemin]] : []).concat(aVoir.map((x) => liens[x.planche]).filter(Boolean));
  const system = `Tu es Kenza, réalisatrice de pubs vidéo pour l'e-commerce. Tu dérushes les vraies vidéos du produit : pour chaque scène de chaque planche (les cases sont numérotées en haut à gauche), tu dis ce qu'on voit, sans rien supposer.
Tu es stricte : « produit » est vrai seulement si le produit de la boutique est clairement visible et reconnaissable dans la case (pas un objet qui lui ressemble de loin). Tu signales tout ce qui est incrusté dans l'image : texte (sous-titres, slogans, prix), logo ou nom d'une autre marque, filigrane d'une plateforme. Tu signales un visage reconnaissable et toute plaque d'immatriculation lisible.
Si le produit est une caméra (embarquée, de surveillance, d'action), une scène peut être l'image qu'elle enregistre : « filme_par » est vrai (genre « filme »), « produit » peut rester faux. Son horodatage incrusté (date, heure, vitesse) se note dans « horodatage ». Les logos des voitures croisées au loin ne comptent pas comme une autre marque, un panneau ou une enseigne en grand, si.
La note dit ce que la scène vaut dans une pub : le produit en valeur, de l'action ou une démonstration, une image lisible.`;
  const prompt = [
    'Produit de la boutique : ' + X.produit(b),
    (photo ? 'La première image jointe est une photo du produit, pour le reconnaître. ' : '') + 'Ensuite, une planche par vidéo, dans cet ordre : ' + JSON.stringify(aVoir.map((x, k) => ({ video: k + 1, nom: x.nom, scenes: x.scenes.map((s) => ({ n: s.n, duree_s: Math.round((s.t1 - s.t0) * 10) / 10 })) }))),
    'Rends chaque scène de chaque vidéo.'
  ].join('\n\n');
  const r = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL, images, imagesMax: 7, maxTokens: 3500 });
  const vues = X.tableau(r.s.videos);
  let n = 0;
  b = await changer(db, b.id, (ru) => {
    aVoir.forEach((x, k) => {
      const clip = ru.clips.find((y) => y.id === x.id && y.etat === 'regard');
      if (!clip) return;
      const v = vues.find((y) => Number(y && y.video) === k + 1);
      const parN = new Map(X.tableau(v && v.scenes).map((s) => [Number(s && s.n), s]));
      clip.scenes.forEach((s) => {
        const y = parN.get(s.n);
        if (!y) return;
        s.vu = { montre: X.propre(y.montre, 110), produit: y.produit === true, filme_par: y.filme_par === true, genre: X.choix(y.genre, GENRES, 'autre'), texte: y.texte === true, horodatage: y.horodatage === true, autre_marque: y.autre_marque === true, filigrane: y.filigrane === true, visage: y.visage === true, plaque: y.plaque === true, note: X.entier(y.note, 0, 10, 0) };
      });
      // une vidéo que Claude n'a pas rendue reste à regarder (trois essais), puis s'arrête avec la raison
      if (clip.scenes.some((s) => s.vu)) { clip.etat = 'pret'; clip.erreur = null; n++; }
      else { clip.essais_regard = (clip.essais_regard || 0) + 1; if (clip.essais_regard >= 3) { clip.etat = 'erreur'; clip.erreur = 'Kenza n\'a pas réussi à regarder cette vidéo : relance.'; } }
      clip.scenes.forEach((s) => { s.pourquoi = jugement(s); s.utilisable = !s.pourquoi; });
    });
    ru.regard = { le: iso(), cout: Math.round(((Number((ru.regard || {}).cout) || 0) + r.cout) * 10000) / 10000 };
    ru.pannes = 0;
    return ru;
  });
  return { b, cout: r.cout, vues: n };
}

/* ── faire avancer (la page et le passage régulier) ── */
// Les dépôts abandonnés : un lien donné, un fichier peut-être envoyé, jamais d'ajout. Après deux heures, on efface.
async function menage(db, b) {
  const vieux = X.tableau((b.rushes || {}).depots).filter((d) => d && d.chemin && Date.now() - Date.parse(d.le) > DEPOT_MAX_MIN * 60000);
  if (!vieux.length) return b;
  const gardes = new Set(clipsDe(b).map((c) => c.origine).filter(Boolean));
  const aEffacer = vieux.map((d) => d.chemin).filter((ch) => !gardes.has(ch));
  if (aEffacer.length) await IM.supprimer(aEffacer).catch(() => null);
  const partis = new Set(vieux.map((d) => d.chemin));
  return changer(db, b.id, (r) => { r.depots = X.tableau(r.depots).filter((d) => d && !partis.has(d.chemin)); return r; });
}
async function avancer(db, c, b) {
  // une vidéo restée « déposée » (la tour s'est arrêtée entre l'ajout et l'envoi à l'usine) : elle repart
  if (clipsDe(b).some((x) => x.etat === 'depose')) { b = await lancerUsine(db, b); return { b, avance: true }; }
  const u = (b.rushes || {}).usine || {};
  // l'usine n'est pas revenue : ses vidéos s'arrêtent avec la raison (rien n'est perdu, l'original est gardé)
  if (u.etat === 'demande' && Date.now() - Date.parse(u.demande_le) > USINE_MAX_MIN * 60000 && clipsDe(b).some((x) => x.etat === 'usine')) {
    b = await changer(db, b.id, (r) => { r.clips.forEach((x) => { if (x.etat === 'usine') { x.etat = 'erreur'; x.erreur = 'L\'usine n\'est pas revenue en ' + USINE_MAX_MIN + ' minutes : relance.'; } }); r.usine = Object.assign({}, r.usine, { etat: 'echec' }); return r; });
    return { b, avance: true };
  }
  if (clipsDe(b).some((x) => x.etat === 'regard')) {
    try { const r = await regarder(db, c, b); return { b: r.b, avance: true, cout: r.cout }; }
    catch (e) {
      if (e && e.code === 'budget') return { b, avance: false, erreur: 'Budget IA du jour atteint : Kenza regardera ces vidéos demain, ou monte le budget dans Réglages.' };
      // une panne de l'IA (surcharge, clé refusée) : on réessaiera, et au bout de cinq pannes d'affilée les vidéos
      // s'arrêtent avec la raison, pour ne pas tourner sans fin sans rien dire
      const raison = X.propre(e && e.message, 160) || 'erreur inconnue';
      let arret = false;
      b = await changer(db, b.id, (r) => {
        r.pannes = (Number(r.pannes) || 0) + 1;
        if (r.pannes >= PANNES_MAX) {
          r.clips.forEach((x) => { if (x.etat === 'regard') { x.etat = 'erreur'; x.erreur = 'Kenza n\'a pas pu regarder cette vidéo (' + raison + ') : relance.'; } });
          r.pannes = 0; arret = true;
        }
        return r;
      });
      return arret ? { b, avance: true, erreur: 'Kenza n\'a pas pu regarder tes vidéos (' + raison + '). Relance quand c\'est réglé.' } : { b, avance: false };
    }
  }
  return { b, avance: false };
}
// Relancer ce qui s'est arrêté : l'usine pour les vidéos dont l'original est encore là, le regard pour les autres
async function relancer(db, b) {
  b = await changer(db, b.id, (r) => {
    r.clips.forEach((x) => { if (x.etat === 'erreur') { x.erreur = null; x.essais_regard = 0; x.etat = x.video && x.planche ? 'regard' : x.origine ? 'depose' : 'erreur'; if (x.etat === 'erreur') x.erreur = 'Le fichier d\'origine n\'est plus là : supprime cette vidéo et dépose-la de nouveau.'; } });
    return r;
  });
  return lancerUsine(db, b);
}
async function supprimer(db, b, clipId) {
  let fichiers = [];
  b = await changer(db, b.id, (r) => {
    const c = r.clips.find((x) => x.id === clipId);
    if (!c) return null;
    fichiers = fichiersDe(c);
    r.clips = r.clips.filter((x) => x.id !== clipId);
    return r;
  });
  if (fichiers.length) await IM.supprimer(fichiers).catch(() => null);
  return b;
}
const fichiersDe = (c) => Array.from(new Set([c.origine, c.video, c.planche].concat(X.tableau(c.scenes).map((s) => s.vignette), X.tableau(c.emis)).filter(Boolean)));

/* ── ce que les autres lisent ── */
// Les scènes que Kenza peut monter : les meilleures d'abord
function scenesUtiles(b) {
  const out = [];
  clipsDe(b).forEach((c) => {
    if (c.etat !== 'pret' || !c.video) return;
    X.tableau(c.scenes).forEach((s) => { if (s.utilisable && s.vu) out.push({ clip: c.id, scene: s.n, t0: s.t0, t1: s.t1, duree: Math.round((s.t1 - s.t0) * 10) / 10, montre: s.vu.montre, genre: s.vu.genre, note: s.vu.note, visage: !!s.vu.visage, filme_par: !!s.vu.filme_par, portrait: !!(c.meta || {}).portrait, vignette: s.vignette, video: c.video }); });
  });
  return out.sort((x, y) => y.note - x.note || y.duree - x.duree).slice(0, 14);
}
function sceneDe(b, clipId, n) {
  const c = clipsDe(b).find((x) => x.id === clipId && x.etat === 'pret' && x.video);
  const s = c && X.tableau(c.scenes).find((x) => x.n === Number(n) && x.utilisable);
  return s ? { video: c.video, t0: s.t0, t1: s.t1, vignette: s.vignette } : null;
}
function publique(b) {
  const r = b.rushes || {};
  const clips = clipsDe(b).map((c) => ({
    id: c.id, nom: c.nom, etat: c.etat, erreur: c.erreur || null, depose_le: c.depose_le, video: c.video || null, planche: c.planche || null, meta: c.meta || null,
    scenes: X.tableau(c.scenes).map((s) => ({ n: s.n, t0: s.t0, t1: s.t1, vignette: s.vignette || null, utilisable: !!s.utilisable, pourquoi: s.pourquoi || null, montre: (s.vu || {}).montre || null, genre: (s.vu || {}).genre ? GENRES_NOMS[s.vu.genre] : null, note: (s.vu || {}).note != null ? s.vu.note : null, visage: !!(s.vu || {}).visage, filme_par: !!(s.vu || {}).filme_par, plaque: !!(s.vu || {}).plaque }))
  }));
  return { clips, places: CLIPS_MAX - clips.length, max_mo: 49, utiles: scenesUtiles(b).length, en_cours: clips.some((c) => ['depose', 'usine', 'regard'].indexOf(c.etat) >= 0), usine: r.usine ? { etat: r.usine.etat, demande_le: r.usine.demande_le } : null };
}
// les fichiers à signer pour la page : les copies propres et les vignettes
function chemins(b) {
  return clipsDe(b).reduce((s, c) => s.concat([c.video], X.tableau(c.scenes).map((x) => x.vignette)), []).filter(Boolean);
}
// Le passage régulier : les vidéos en attente du regard, les usines qui ne reviennent pas
async function tick(db, fin) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['fabrication', 'prete', 'en_ligne', 'pause'] }, select: 'id,createur_id,rushes', order: 'updated_at.desc', limit: 80 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  for (const x of bs) {
    if (Date.now() > fin - 40000) break;
    const depotsVieux = X.tableau((x.rushes || {}).depots).some((d) => d && Date.now() - Date.parse(d.le) > DEPOT_MAX_MIN * 60000);
    if (depotsVieux) await menage(db, await db.one('hq_boutiques', { eq: { id: x.id } })).catch(() => null);
    if (!clipsDe(x).some((c) => ['depose', 'usine', 'regard'].indexOf(c.etat) >= 0)) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    try { const b = await db.one('hq_boutiques', { eq: { id: x.id } }); const r = await avancer(db, c, b); if (r.avance) n++; } catch (e) { /* le prochain passage réessaie */ }
  }
  return n;
}

module.exports = { CLIPS_MAX, OCTETS_MAX, TYPES, OUTIL, GENRES, FLOU_MAX, LUMIERE_MIN, liensDepot, estVideo, ajouter, lancerUsine, commande, liensEnvoi, clipFini, regarder, jugement, avancer, menage, relancer, supprimer, scenesUtiles, sceneDe, publique, chemins, fichiersDe, tick };
