// Kenza, réalisatrice des pubs vidéo du Comptoir (verticales, 9:16, pour TikTok, Reels et Shorts). Aucune image n'est
// inventée : chaque plan montre le vrai produit.
//
// 1. Le plan (mission de croissance, sur la clé Claude) : à partir des angles de Zoé, de la voix du client et de l'offre,
//    Kenza choisit sa banque de plans parmi ce qui existe vraiment : d'abord les vraies vidéos du produit que Louis a
//    déposées (dérushées par l'usine, regardées scène par scène, rushes.js), puis les plans animés du produit en 3D (le
//    modèle reconstruit depuis ses photos et jugé fidèle par Élise, rendu en studio par l'usine : rotation, gros plan,
//    révélation) et les vraies photos (animées par un zoom lent). Puis elle monte trois pubs dans cette banque :
//    l'accroche des deux premières secondes, les répliques dites et le plan de chaque réplique, le texte de fin, la
//    légende et les hashtags, la voix. Le code vérifie tout (plans existants, longueur) et fait le devis.
// 2. La voix et la musique (sur la clé fal, quand Louis donne son accord, ou toutes seules s'il l'a réglé) : une voix
//    ElevenLabs (Eleven v4, avec l'horodatage de chaque mot) par pub, une musique instrumentale (Eleven Music v2) pour
//    les trois. Le budget du jour réserve le devis au lancement ; ce qui n'a pas servi est rendu.
// 3. Le montage (l'usine, GitHub Actions, usine/pub.js) : coupes sur la voix, sous-titres mot à mot aux couleurs et
//    aux polices de la marque, accroche, carte de fin (logo, prix, appel), musique sous la voix, son à -14 LUFS. Les
//    fichiers reviennent dans le stockage de la tour.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const CL = require('../../createurs/claude');
const C = require('../../createurs/index');
const FAL = require('../../createurs/fal');
const G = require('../../studio/github');
const IM = require('../images');
const DA = require('../directions');
const K = require('../index');
const M3 = require('./modele3d');
const RU = require('./rushes');
const F = require('../familles');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
const arrondi = (x) => Math.round(Number(x || 0) * 100) / 100;

// Les modèles et leurs prix chez fal (décembre 2026, pages des modèles ; à revoir si fal change ses tarifs)
const M = {
  voix: { id: 'elevenlabs/tts/eleven-v4', nom: 'Eleven v4 (ElevenLabs)', mille: 0.08 },
  musique: { id: 'elevenlabs/music/v2', nom: 'Eleven Music v2', minute: 0.6, secondes: 45 }
};
// les plans animés du produit en 3D (rendus par l'usine, modele3d.js), et le zoom lent d'une vraie photo
const PLANS_3D = { tour: 'le produit tourne sur lui-même (360°), lumière de studio', approche: 'la caméra s\'approche en gros plan, fond flou', revele: 'le produit sort du noir, la lumière monte' };
const MOUVEMENTS = ['zoom_avant', 'zoom_arriere'];
const VOIX = Object.keys(C.VOIX_IA);
const MOTS_SECONDE = 2.6;
const FIN_SECONDES = 2.4;
const FIN_MENTION = 3.4;           // une carte de fin qui porte une mention (dashcam : l'assurance) reste plus longtemps
const MONTAGE_MAX_MIN = 45;
const SOURCES_MAX = 8;

const S = { type: 'string' };
const OUTIL = {
  name: 'videos_pub', description: 'Rend la banque de plans et les trois pubs vidéo.',
  input_schema: { type: 'object', required: ['banque', 'pubs', 'musique'], properties: {
    banque: { type: 'array', description: 'Quatre à sept plans, réutilisés dans les trois montages.', items: { type: 'object', required: ['id', 'source', 'idee'], properties: {
      id: { type: 'string', description: 'p1, p2, p3...' },
      source: { type: 'string', enum: ['video', 'plan3d', 'photo'], description: 'video : une scène d\'une vraie vidéo du produit ; plan3d : un plan animé du produit en 3D ; photo : une vraie photo animée par un zoom lent.' },
      scene: { type: 'integer', description: 'Pour une vidéo : le numéro de la scène dans la liste des scènes filmées.' },
      plan3d: { type: 'string', enum: Object.keys(PLANS_3D), description: 'Pour un plan 3D : lequel.' },
      image: { type: 'integer', description: 'Pour une photo : son numéro dans la liste des photos.' },
      mouvement: { type: 'string', enum: MOUVEMENTS, description: 'Pour une photo : le zoom lent.' },
      idee: { type: 'string', description: 'Ce que montre le plan, en français, une ligne.' } } } },
    pubs: { type: 'array', description: 'Trois pubs vraiment différentes (trois angles).', items: { type: 'object', required: ['nom', 'angle', 'accroche', 'repliques', 'cta', 'legende', 'hashtags', 'voix'], properties: {
      nom: S, angle: { type: 'string', description: 'L\'angle de Zoé repris (son nom).' },
      accroche: { type: 'string', description: 'Le texte à l\'écran des deux premières secondes, 7 mots au plus, qui arrête le pouce.' },
      repliques: { type: 'array', description: 'Quatre à sept répliques dites, dans l\'ordre : accroche parlée, problème, démonstration, bénéfices, offre, appel.', items: { type: 'object', required: ['texte', 'plan'], properties: {
        texte: { type: 'string', description: 'Ce que dit la voix, 14 mots au plus, à l\'oral, ponctué.' },
        plan: { type: 'string', description: 'L\'id du plan de la banque montré pendant la réplique.' },
        ecran: { type: 'string', description: 'Facultatif : 4 mots au plus affichés en grand (un chiffre, un bénéfice).' } } } },
      cta: { type: 'string', description: 'Le texte de la carte de fin, 5 mots au plus.' },
      legende: { type: 'string', description: 'La légende du post, 220 caractères au plus, sans hashtag.' },
      hashtags: { type: 'array', items: S, description: 'Quatre à sept hashtags utiles (niche, produit, usage), sans espace.' },
      voix: { type: 'string', enum: VOIX, description: 'La voix ElevenLabs qui colle au public visé.' } } } },
    musique: { type: 'object', required: ['prompt'], properties: { prompt: { type: 'string', description: 'En anglais : style, tempo, instruments, ambiance ; instrumental, discret sous une voix.' } } } } }
};

/* ── ce qui peut être montré : les plans 3D du vrai produit, ses vraies photos ── */
// (des photos regardées par Nils et sans texte d'abord : une photo jamais regardée peut porter du texte anglais ; sans
// aucune, les photos sans texte connu, comme avant)
const gardees = (b) => { const xs = (b.images || []).filter((i) => i.garde !== false && i.role !== 'ecarte' && !i.texte && !i.genere && i.chemin)
  .sort((x, y) => (Number(x.ordre) || 0) - (Number(y.ordre) || 0)); const sures = xs.filter((i) => K.photoPropre(i)); return sures.length ? sures : xs; };
function sourcesDe(b) {
  return gardees(b).slice(0, SOURCES_MAX).map((i) => ({ chemin: i.chemin, rendu3d: !!i.rendu3d, role: i.role || null, alt: court(i.alt || '', 120) }));
}
function plans3dDe(b) { return Object.keys(M3.plansPrets(b)).filter((k) => PLANS_3D[k]); }

/* ── le devis, calculé par le code : la voix et la musique (le montage est gratuit) ── */
function devis(plan) {
  const pubs = X.tableau((plan || {}).pubs);
  const caracteres = pubs.reduce((s, p) => s + X.tableau(p.repliques).reduce((t, r) => t + Array.from(String(r.texte || '')).length + 1, 0), 0);
  const voix = caracteres * M.voix.mille / 1000;
  const musique = pubs.length ? Math.ceil(M.musique.secondes / 60) * M.musique.minute : 0;
  const detail = { voix: arrondi(voix), musique: arrondi(musique) };
  return { caracteres, detail, total: arrondi(detail.voix + detail.musique) };
}

/* ── 1. le plan de Kenza ── */
const mots = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
function hashtag(x) { const s = String(x || '').trim().replace(/^#+/, '').normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, ''); return s.length >= 2 && s.length <= 40 ? '#' + s : null; }
async function plan(db, c, b) {
  const sources = sourcesDe(b), plans3d = plans3dDe(b), scenes = RU.scenesUtiles(b);
  if (!sources.length && !plans3d.length && !scenes.length) throw new Error('Rien de vrai à montrer : dépose des vidéos ou des photos du produit, ou fais son modèle 3D, puis refais cette mission.');
  const liens = await IM.liens(sources.slice(0, 4).map((s) => s.chemin), 1800);
  const images = sources.slice(0, 4).map((s) => liens[s.chemin]).filter(Boolean);
  const d = b.dossier || {}, so = X.obj(d.pub_social), o = b.offre || {};
  const offre = { prix: o.prix, promesse: o.promesse || o.angle, livraison: o.livraison || null, retours_jours: K.reglagesDe(b).retours_jours, lots: X.tableau(o.lots).slice(0, 3) };
  // le retour du terrain : les chiffres des pubs déjà sorties sur les réseaux (reseaux.js, chargé ici pour ne pas boucler)
  const bilan = require('./reseaux').bilan(b);
  const retour = bilan.pubs.some((x) => x.vues > 0) ? bilan.pubs.slice(0, 6).map((x) => ({ pub: x.nom || 'Pub ' + x.pub, angle: x.angle || undefined, accroche: x.accroche || undefined, vues: x.vues, jaime: x.likes, commentaires: x.commentaires, partages: x.partages, reseaux: x.sorties })) : null;
  const system = `Tu es Kenza, réalisatrice de pubs vidéo verticales pour l'e-commerce (TikTok, Reels, Shorts). Tes pubs ont l'air d'un vrai contenu de la plateforme, pas d'une pub de télé : une accroche qui arrête le pouce dans les deux premières secondes, un rythme serré (une coupe toutes les deux secondes environ), une démonstration claire du produit, un bénéfice concret, l'offre, l'appel.
Tu ne montres que le VRAI produit, jamais une image inventée. Ta banque de 4 à 7 plans se choisit dans ce qui existe : les scènes filmées (les vraies vidéos du produit, dérushées : ce qu'il y a de plus fort, le produit en main, en usage, en vrai), les plans animés du produit en 3D (rendus en studio de son modèle reconstruit depuis ses photos, contrôlé fidèle) et les vraies photos (animées par un zoom lent ; « rendu3d » : un packshot studio du modèle). Puis tu montes trois pubs différentes dans cette banque, chacune sur un angle de Zoé.
Quand il y a des scènes filmées, elles portent la pub : ouvre sur la plus forte (une démonstration, le produit en main), montre l'usage avec elles, et garde la 3D pour un plan de beauté ou la révélation. Une réplique tient sur une scène au moins aussi longue qu'elle (une scène de 2 secondes ne porte pas une phrase de 14 mots). Sans scène filmée, ouvre sur un plan 3D (le mouvement arrête le pouce).
Règles de vérité, non négociables : la voix est celle de la marque, jamais une fausse cliente (pas de « j'ai acheté », pas de faux avis, pas de témoignage) ; aucun chiffre, aucune promesse, aucun délai qui ne soit pas dans l'offre ; pas de fausse urgence ni de faux stock ; aucune allégation santé. Français oral, tutoiement, phrases courtes, sans tiret long ni émoji. Chaque pub dure 18 à 28 secondes dites (environ 45 à 70 mots).`;
  const prompt = [
    'Scènes filmées (numéro : ce qu\'on y voit, sa durée) : ' + (scenes.length ? JSON.stringify(scenes.map((x, i) => Object.assign({ scene: i, montre: x.montre, genre: x.genre, duree_s: x.duree, note: x.note, cadre: x.portrait ? 'vertical' : 'horizontal, recadré au centre' }, x.filme_par ? { filmee_par_le_produit: true } : {}))) : 'aucune (Louis n\'a pas déposé de vidéo du produit)'),
    'Plans 3D disponibles : ' + (plans3d.length ? JSON.stringify(plans3d.map((k) => ({ plan3d: k, ce_qu_on_voit: PLANS_3D[k] }))) : 'aucun (le modèle 3D n\'existe pas ou n\'est pas fidèle : seulement les photos)'),
    'Photos (numéro : ce qu\'on y voit ; les quatre premières sont jointes) : ' + JSON.stringify(sources.map((s, i) => ({ numero: i, type: s.rendu3d ? 'rendu3d' : s.role || 'produit', vue: s.alt }))),
    'Produit : ' + X.produit(b), 'Marque : ' + X.marque(b), 'Offre : ' + JSON.stringify(offre),
    'Angles de Zoé : ' + JSON.stringify(X.tableau(so.angles).slice(0, 5).map((a) => ({ nom: a.nom, accroche: a.accroche, probleme: a.probleme, promesse: a.promesse, preuve: a.preuve, format: a.format, script: a.script }))),
    'Études : ' + X.etudes(b)
  ].concat(X.tableau(X.obj(d.formats).formats).length ? ['Les formats qui marchent dans ce secteur (étudiés sur ' + (d.formats.compte || 'le compte de référence') + ' : reprends leurs MÉCANIQUES, accroche, structure, rythme, texte à l\'écran, jamais leurs mots, leurs images ni leurs produits) : ' + JSON.stringify(d.formats.formats.slice(0, 5).map((f) => ({ nom: f.nom, accroche: f.accroche, structure: f.structure, texte_ecran: f.texte_ecran, son: f.son })))] : []).concat(retour ? ['Ce que les réseaux ont rendu pour les pubs déjà publiées (chiffres réels, relevés par Yann) : ' + JSON.stringify(retour) + '. Garde ce qui a pris (l\'angle, la façon d\'ouvrir), change franchement ce qui n\'a pas pris, et ne refais pas la même pub.'] : []).join('\n\n');
  const fam = F.familleDe(b);
  const r = await X.appel(db, c, { usage: 'ecrire', system: fam ? system + '\n' + fam.consigne : system, prompt, outil: OUTIL, images, maxTokens: 6000 });
  return { plan: nettoyer(r.s, sources, plans3d, scenes, fam), cout: r.cout };
}

// ce que Kenza rend, passé au tamis : des plans qui existent vraiment, des pubs complètes
function nettoyer(s, sources, plans3d, scenes, fam) {
  plans3d = plans3d || []; scenes = scenes || [];
  const ecartees = [];
  const vus = new Set();
  const banque = [];
  X.tableau(s.banque).forEach((p, k) => {
    if (!p || banque.length >= 7) return;
    const sc = p.source === 'video' && p.scene != null && Number.isInteger(Number(p.scene)) ? scenes[Number(p.scene)] : null;
    const src = sc ? 'video' : p.source === 'plan3d' && plans3d.indexOf(p.plan3d) >= 0 ? 'plan3d' : p.source === 'photo' && p.image != null && Number.isInteger(Number(p.image)) && sources[Number(p.image)] ? 'photo' : null;
    if (!src) return;
    // la même scène filmée ne se prend qu'une fois dans la banque
    if (sc && banque.some((x) => x.source === 'video' && x.clip === sc.clip && x.scene === sc.scene)) return;
    let id = String(p.id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'p' + (k + 1);
    if (vus.has(id)) id = 'p' + (k + 1) + 'x';
    vus.add(id);
    banque.push(src === 'video' ? { id, source: 'video', clip: sc.clip, scene: sc.scene, duree: sc.duree, idee: X.propre(p.idee, 140) || sc.montre }
      : src === 'plan3d' ? { id, source: 'plan3d', plan3d: p.plan3d, idee: X.propre(p.idee, 140) || PLANS_3D[p.plan3d] }
      : { id, source: 'photo', image: Number(p.image), mouvement: X.choix(p.mouvement, MOUVEMENTS, MOUVEMENTS[k % 2]), idee: X.propre(p.idee, 140) });
  });
  if (banque.length < 2) throw new Error('Kenza n\'a pas rendu assez de plans existants : refais la mission.');
  const ids = banque.map((p) => p.id);
  const pubs = X.tableau(s.pubs).filter((p) => p && X.tableau(p.repliques).length).filter((p) => {
    // (une caméra embarquée : rien qui promette la preuve, le remboursement ou une assurance moins chère)
    const raisons = F.allegations([p.accroche, p.cta, p.legende].concat(X.tableau(p.repliques).reduce((t, r) => t.concat([r && r.texte, r && r.ecran]), [])), fam);
    if (raisons.length) ecartees.push({ nom: X.propre(p.nom, 60) || 'Pub', raisons });
    return !raisons.length;
  }).slice(0, 3).map((p, n) => {
    let total = 0;
    const repliques = [];
    X.tableau(p.repliques).slice(0, 8).forEach((r, k) => {
      const texte = X.propre(r && r.texte, 120);
      if (!texte) return;
      const m = mots(texte);
      // 75 mots au plus (environ 29 secondes dites) : les répliques en trop tombent
      if (total + m > 75 && repliques.length >= 3) return;
      total += m;
      repliques.push({ texte: /[.!?…]$/.test(texte) ? texte : texte + '.', plan: ids.indexOf(String(r.plan || '').toLowerCase()) >= 0 ? String(r.plan).toLowerCase() : ids[(k + n) % ids.length], ecran: X.propre(r.ecran, 34) || null });
    });
    const mention = fam && fam.mention ? fam.mention : null, legende = X.propre(p.legende, 240);
    return {
      n: n + 1, nom: X.propre(p.nom, 60) || 'Pub ' + (n + 1), angle: X.propre(p.angle, 60), accroche: X.propre(p.accroche, 48),
      repliques, cta: X.propre(p.cta, 34) || 'Lien dans la bio', legende: mention && legende.indexOf(mention) < 0 ? (legende + ' ' + mention).trim() : legende, mention,
      hashtags: Array.from(new Set(X.tableau(p.hashtags).map(hashtag).filter(Boolean))).slice(0, 7),
      voix: X.choix(p.voix, VOIX, 'Jessica'), mots: total, duree: Math.round((total / MOTS_SECONDE + (fam && fam.mention ? FIN_MENTION : FIN_SECONDES)) * 10) / 10
    };
  }).filter((p) => p.repliques.length >= 3);
  if (!pubs.length) throw new Error(ecartees.length ? 'Les pubs de Kenza promettaient trop pour une ' + fam.nom + ' (' + Array.from(new Set(ecartees.reduce((t, x) => t.concat(x.raisons), []))).join(', ') + ') : refais la mission.' : 'Kenza n\'a pas rendu de pub complète : refais la mission.');
  // un plan que plus aucune pub n'utilise ne sert à rien
  const utilises = new Set(); pubs.forEach((p) => p.repliques.forEach((r) => utilises.add(r.plan)));
  return { banque: banque.filter((p) => utilises.has(p.id)), pubs, ecartees, famille: fam ? fam.id : null, sources, plans3d, musique: { prompt: X.propre(X.obj(s.musique).prompt, 400) || 'Modern minimal lo-fi beat, warm, 95 bpm, instrumental, unobtrusive under a voice-over.' }, le: iso() };
}

// Les pubs montées d'un tournage fini et celles gardées d'avant (les ratées ne se gardent pas)
function montees(v) {
  const t = (v || {}).tournage || {};
  const out = {};
  [(v || {}).anciennes || {}, t.etat === 'pret' ? t.pubs || {} : {}].forEach((o) => Object.entries(o).forEach(([n, p]) => { if (p && p.ok && p.video) out[n] = p; }));
  return out;
}

/* ── 2. la voix et la musique ── */
const publiqueTournage = (t) => t ? { etat: t.etat, lance_le: t.lance_le, fini_le: t.fini_le || null, reserve: t.reserve, depense: arrondi(t.depense), erreur: t.erreur || null, avertissements: X.tableau(t.avertissements).slice(0, 8),
  progres: progres(t), montage: t.montage ? { etat: t.montage.etat, demande_le: t.montage.demande_le, essais: t.montage.essais } : null, pubs: t.pubs || {} } : null;
function progres(t) {
  const n = (o) => Object.keys(o || {}).length, faits = (o) => Object.values(o || {}).filter((x) => x && (x.url || x.echec)).length;
  return { voix: [faits(t.voix), n(t.voix)], musique: t.musique ? (t.musique.url || t.musique.echec ? 1 : 0) : 1 };
}
function publique(b) {
  const v = b.videos || {};
  // (manque : les plans de la banque qui n'existent plus, une vidéo supprimée ou un plan 3D refait)
  return { plan: v.plan || null, devis: v.plan ? devis(v.plan) : null, tournage: publiqueTournage(v.tournage), auto: !!v.auto, anciennes: v.anciennes || {}, plans3d: plans3dDe(b), manque: v.plan ? manquants(b, v.plan) : [] };
}

// Les plans de la banque qui n'existent plus (une vidéo supprimée, un plan 3D effacé par « refaire le modèle »)
function manquants(b, plan) {
  const prets = plans3dDe(b);
  return X.tableau(plan.banque).filter((p) => (p.source === 'plan3d' && prets.indexOf(p.plan3d) < 0) || (p.source === 'video' && !RU.sceneDe(b, p.clip, p.scene))).map((p) => p.id);
}
// Lancer : le devis (voix et musique) est réservé sur le budget du jour (ce qui ne sert pas est rendu à la fin)
async function lancer(db, c, b) {
  const v = b.videos || {};
  if (!v.plan) throw new Error('Kenza n\'a pas encore écrit les vidéos.');
  const t = v.tournage || {};
  if (['tournage', 'montage'].indexOf(t.etat) >= 0) throw new Error('Les vidéos sont déjà en préparation.');
  if (!(c.secrets || {}).fal) throw new Error('Il faut la clé fal pour la voix et la musique (studio, Réglages, Connexions).');
  if (!G.branche()) throw new Error('L\'usine de montage n\'est pas branchée (jeton GitHub de la tour).');
  const prets = plans3dDe(b);
  if (v.plan.banque.some((p) => p.source === 'plan3d' && prets.indexOf(p.plan3d) < 0)) throw new Error('Ces pubs utilisent les plans 3D du produit et le studio 3D ne les a pas (ou plus) : attends qu\'il ait fini, ou refais la mission Vidéos.');
  if (v.plan.banque.some((p) => p.source === 'video' && !RU.sceneDe(b, p.clip, p.scene))) throw new Error('Ces pubs utilisent une vidéo du produit qui n\'est plus là : refais la mission Vidéos pour que Kenza réécrive avec ce qui existe.');
  const dv = devis(v.plan);
  const r = await CL.compter(db, c, dv.total, C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new Error('Budget du jour insuffisant (il faut environ ' + dv.total.toFixed(2).replace('.', ',') + ' $) : monte le budget IA du jour dans Réglages, ou attends demain.');
  const voix = {};
  v.plan.pubs.forEach((p) => { voix[p.n] = {}; });
  const tournage = { etat: 'tournage', lance_le: iso(), reserve: dv.total, depense: 0, voix, musique: {}, avertissements: [], pubs: {} };
  return majVideos(db, b, Object.assign({}, v, { tournage }));
}

async function majVideos(db, b, videos) {
  const p = { videos, updated_at: iso() };
  await db.update('hq_boutiques', p, { eq: { id: b.id } });
  return Object.assign({}, b, p);
}

// Les mots horodatés d'ElevenLabs, quelle que soit leur forme : [{ m, t0, t1 }] en secondes
function motsHorodates(ts) {
  if (!ts) return [];
  if (!Array.isArray(ts) && typeof ts === 'object') {
    if (Array.isArray(ts.words)) ts = ts.words;
    else if (Array.isArray(ts.characters) && Array.isArray(ts.character_start_times_seconds)) {
      const out = []; let cur = null;
      ts.characters.forEach((ch, i) => {
        const t0 = Number(ts.character_start_times_seconds[i]), t1 = Number((ts.character_end_times_seconds || [])[i]);
        if (/\s/.test(ch)) { if (cur) out.push(cur); cur = null; return; }
        if (!cur) cur = { m: '', t0, t1 };
        cur.m += ch; cur.t1 = Number.isFinite(t1) ? t1 : t0;
      });
      if (cur) out.push(cur);
      return out.filter((x) => x.m && Number.isFinite(x.t0)).slice(0, 400);
    } else return [];
  }
  const out = X.tableau(ts).map((w) => {
    if (!w || typeof w !== 'object') return null;
    const m = String(w.text != null ? w.text : w.word != null ? w.word : w.token != null ? w.token : '').trim();
    const t0 = Number(w.start != null ? w.start : w.start_time != null ? w.start_time : w.start_s != null ? w.start_s : w.startTime);
    const t1 = Number(w.end != null ? w.end : w.end_time != null ? w.end_time : w.end_s != null ? w.end_s : w.endTime);
    return m && Number.isFinite(t0) ? { m, t0, t1: Number.isFinite(t1) ? t1 : t0 } : null;
  }).filter(Boolean).slice(0, 400);
  // des millisecondes : tout se divise par mille
  const max = out.reduce((s, x) => Math.max(s, x.t1), 0);
  return max > 600 ? out.map((x) => ({ m: x.m, t0: x.t0 / 1000, t1: x.t1 / 1000 })) : out;
}

// Une demande fal : envoyée une fois (son prix compté), suivie ensuite
async function envoyer(k, job, modele, entree, prix) {
  const j = await FAL.envoyer(k, modele, entree);
  return Object.assign(job, { job: { id: j.id, statut: j.statut, resultat: j.resultat }, envoye_le: iso(), prix: arrondi(prix), essais: (job.essais || 0) + 1 });
}
// Faire avancer un tournage (la page et le passage régulier) : rend la boutique relue
async function avancer(db, c, b) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(8).toString('hex');
  if (!(await R.verrouiller(db, 'comptoir:v:' + b.id, 120, jeton))) return { b, avance: false };
  try {
    b = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
    const v = Object.assign({}, b.videos || {});
    const t = v.tournage ? JSON.parse(JSON.stringify(v.tournage)) : null;
    if (!t || ['tournage', 'montage'].indexOf(t.etat) < 0) return { b, avance: false };
    if (t.etat === 'montage') return suivreMontage(db, c, b, v, t);
    const k = FAL.cle(c);
    const plan = v.plan;
    let avance = false;
    const echec = (x, quoi, e) => { x.echec = true; x.erreur = court(e, 160); t.avertissements = X.tableau(t.avertissements).concat(quoi + ' : ' + court(e, 120)).slice(-10); };
    // les demandes en cours : suivies ; une réponse refusée deux fois laisse une solution de repli
    const suivre = async (x, quoi, lire, repli) => {
      if (!x.job || x.url || x.echec) return;
      const s = await FAL.suivre(k, x.job);
      if (s.etat === 'fini') { const lu = lire(s.sortie); if (lu && lu.url) { Object.assign(x, lu, { fini_le: iso() }); t.depense = arrondi(t.depense + (x.prix || 0)); avance = true; return; } s.etat = 'echec'; s.erreur = 'réponse sans fichier'; }
      if (s.etat === 'echec' || s.etat === 'perdue') { x.job = null; if ((x.essais || 0) >= 2) { echec(x, quoi, s.erreur || 'perdue'); if (repli) repli(x); } avance = true; }
    };
    // a. la voix de chaque pub, avec l'heure de chaque mot
    for (const p of plan.pubs) {
      const x = t.voix[p.n] = t.voix[p.n] || {};
      if (x.url || x.echec) continue;
      const texte = p.repliques.map((r) => r.texte).join(' ');
      if (!x.job) { await envoyer(k, x, M.voix.id, { text: texte, voice: p.voix, stability: 0.45, similarity_boost: 0.75, language_code: 'fr', apply_text_normalization: 'auto', output_format: 'mp3_44100_128', timestamps: true, enable_safety_checker: true }, Array.from(texte).length * M.voix.mille / 1000); avance = true; }
      else await suivre(x, 'voix de la pub ' + p.n, (sortie) => { const a = sortie && sortie.audio; return a && FAL.mediaAccepte(a.url) ? { url: a.url, mots: motsHorodates(sortie.timestamps || sortie.alignment || sortie.normalized_alignment) } : null; });
    }
    // b. la musique, une pour les trois pubs
    const mu = t.musique = t.musique || {};
    if (!mu.url && !mu.echec) {
      if (!mu.job) { await envoyer(k, mu, M.musique.id, FAL.entreeMusique(plan.musique.prompt, M.musique.secondes), Math.ceil(M.musique.secondes / 60) * M.musique.minute); avance = true; }
      else await suivre(mu, 'musique', (sortie) => { const a = sortie && sortie.audio; return a && FAL.mediaAccepte(a.url) ? { url: a.url } : null; });
    }
    // tout est là : au montage (une voix ratée rend sa pub impossible ; sans musique, la voix seule)
    const pret = (o) => Object.values(o).every((x) => x && (x.url || x.echec));
    if (pret(t.voix) && (mu.url || mu.echec)) {
      if (!Object.values(t.voix).some((x) => x.url)) { t.etat = 'erreur'; t.erreur = 'Aucune voix n\'a pu être faite : relance.'; await rendre(db, c, t); }
      else await demanderMontage(t, b);
      avance = true;
    }
    b = await majVideos(db, b, Object.assign(v, { tournage: t }));
    return { b, avance };
  } catch (e) {
    // fal refuse la clé ou le compte n'a plus de crédit : le tournage s'arrête avec la raison (rien n'est perdu)
    if (e && (e.code === 'fal_refusee' || e.code === 'fal_credit' || e.code === 'fal_absente')) {
      const v = Object.assign({}, b.videos || {});
      v.tournage = Object.assign({}, v.tournage, { etat: 'erreur', erreur: e.code === 'fal_credit' ? 'Ton compte fal n\'a plus de crédit : recharge-le puis relance (ce qui est déjà fait est gardé).' : 'fal refuse ta clé : rebranche-la (studio, Réglages, Connexions) puis relance.' });
      b = await majVideos(db, b, v);
      return { b, avance: true };
    }
    throw e;
  } finally {
    await R.deverrouiller(db, 'comptoir:v:' + b.id, jeton);
  }
}

// le reste de la réservation rendu au budget du jour
async function rendre(db, c, t) {
  const reste = arrondi(Number(t.reserve || 0) - Number(t.depense || 0));
  if (reste > 0) await CL.compter(db, c, -reste).catch(() => null);
  t.reserve = arrondi(t.depense);
}

async function demanderMontage(t, b) {
  const jeton = crypto.randomBytes(12).toString('hex');
  t.etat = 'montage';
  t.montage = { etat: 'demande', jeton, demande_le: iso(), essais: ((t.montage || {}).essais || 0) + 1 };
  try { await G.lancerPub(b.id); }
  catch (e) { t.montage.etat = 'echec'; t.etat = 'erreur'; t.erreur = 'L\'usine de montage n\'a pas démarré : ' + court(e.message, 160) + '. Relance le montage.'; }
}
async function suivreMontage(db, c, b, v, t) {
  const m = t.montage || {};
  if (m.etat === 'demande' && Date.now() - Date.parse(m.demande_le) > MONTAGE_MAX_MIN * 60000) {
    t.etat = 'erreur'; t.montage = Object.assign({}, m, { etat: 'echec' });
    t.erreur = 'Le montage n\'est pas revenu de l\'usine en ' + MONTAGE_MAX_MIN + ' minutes : relance le montage (rien n\'est à repayer).';
    await rendre(db, c, t);
    return { b: await majVideos(db, b, Object.assign(v, { tournage: t })), avance: true };
  }
  return { b, avance: false };
}
// Relancer seulement le montage (les voix et la musique sont déjà payées)
async function relancerMontage(db, c, b) {
  const v = Object.assign({}, b.videos || {});
  const t = v.tournage ? JSON.parse(JSON.stringify(v.tournage)) : null;
  if (!t || ['erreur', 'pret'].indexOf(t.etat) < 0 || !Object.values(t.voix || {}).some((x) => x && x.url)) throw new Error('Rien à remonter : relance la préparation.');
  t.erreur = null;
  await demanderMontage(t, b);
  return majVideos(db, b, Object.assign(v, { tournage: t }));
}
// Relancer une préparation arrêtée (crédit fal, clé) : ce qui est déjà fait est gardé, le reste repart
async function relancer(db, c, b) {
  const v = Object.assign({}, b.videos || {});
  const t = v.tournage ? JSON.parse(JSON.stringify(v.tournage)) : null;
  if (!t || t.etat !== 'erreur') throw new Error('Rien à relancer.');
  if (Object.values(t.voix || {}).every((x) => x && x.url) && (t.musique || {}).url) return relancerMontage(db, c, b);
  const reste = devis(v.plan).total - Number(t.depense || 0);
  const r = await CL.compter(db, c, Math.max(0, reste), C.reglagesDe(c).budget_jour);
  if (!r || !r.ok) throw new Error('Budget du jour insuffisant pour finir : monte le budget IA du jour dans Réglages.');
  t.reserve = arrondi(Number(t.depense || 0) + Math.max(0, reste));
  const reprendre = (o) => Object.values(o || {}).forEach((x) => { if (x && !x.url) { delete x.echec; delete x.erreur; x.job = null; x.essais = 0; } });
  reprendre(t.voix); reprendre({ m: t.musique });
  Object.assign(t, { etat: 'tournage', erreur: null });
  return majVideos(db, b, Object.assign(v, { tournage: t }));
}

/* ── 3. l'usine (usine/pub.js) : la commande, les liens d'envoi, le compte rendu ── */
const FICHIERS = { 'video.mp4': 'video/mp4', 'vignette.jpg': 'image/jpeg', 'sous-titres.srt': 'text/plain' };
const TAILLE_MAX = 49 * 1048576;
const SANS_SERIF = ['sourceserif', 'newsreader', 'besley', 'bodoni', 'fraunces', 'youngserif'];
const eurTexte = (x) => (Math.round(Number(x || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' €';
async function commande(db, id, jeton) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  const t = b && (b.videos || {}).tournage;
  if (!t || t.etat !== 'montage' || !t.montage || (jeton && t.montage.jeton !== jeton)) return { code: 409, erreur: 'rien à monter' };
  const v = b.videos, plan = v.plan;
  const da = b.da || {}, pal = da.palette || DA.composer({ direction: da.direction || 'clinique' }).palette, pol = DA.policesDe(da);
  const id2 = b.identite || {}, logo = X.tableau(id2.logos)[Number(id2.choisi) || 0];
  const fichierLogo = logo && logo.fichiers ? (logo.fichiers.horizontal || logo.fichiers.mot) : null;
  const liens = fichierLogo ? await IM.liens([fichierLogo], 7200) : {};
  // la ligne de la carte de fin : seulement ce que l'offre promet vraiment
  const r = K.reglagesDe(b), o = b.offre || {}, lv = o.livraison || {};
  const ligne = [lv.gratuite ? 'Livraison offerte' : null, lv.delai_min && lv.delai_max ? lv.delai_min + ' à ' + lv.delai_max + ' jours' : null, 'Retours ' + r.retours_jours + ' jours'].filter(Boolean).join(' · ');
  // les plans : la vidéo du plan 3D, ou la vraie photo et son zoom (liens signés deux heures)
  const p3 = M3.plansPrets(b);
  // (un plan 3D effacé depuis, par « refaire le modèle », devient la première vraie photo en zoom lent)
  const s0 = (plan.sources || [])[0] || {};
  const filmees = {};
  plan.banque.forEach((p) => { if (p.source === 'video') filmees[p.id] = RU.sceneDe(b, p.clip, p.scene); });
  const aSigner = plan.banque.map((p) => (p.source === 'video' ? (filmees[p.id] || {}).video : p.source === 'plan3d' ? (p3[p.plan3d] || {}).video : (plan.sources[p.image] || {}).chemin)).concat([s0.chemin]).filter(Boolean);
  const signes = await IM.liens(aSigner, 7200);
  const plans = {};
  plan.banque.forEach((p) => {
    if (p.source === 'video') {
      // une scène filmée : la vidéo mise au propre par l'usine, et la fenêtre de la scène (secondes)
      const x = filmees[p.id];
      plans[p.id] = x && signes[x.video] ? { video: signes[x.video], debut: x.t0, fin: x.t1, image: null, mouvement: null } : { video: null, image: s0.chemin ? signes[s0.chemin] || null : null, mouvement: 'zoom_avant' };
    } else if (p.source === 'plan3d') {
      const x = p3[p.plan3d];
      plans[p.id] = x && signes[x.video] ? { video: signes[x.video], image: null, mouvement: null } : { video: null, image: s0.chemin ? signes[s0.chemin] || null : null, mouvement: 'zoom_avant' };
    } else { const ch = (plan.sources[p.image] || {}).chemin; plans[p.id] = { video: null, image: ch ? signes[ch] || null : null, mouvement: p.mouvement || null }; }
  });
  return {
    code: 200, jeton: t.montage.jeton,
    boutique: { id: b.id, nom: (b.marque || {}).nom || b.nom, slug: b.slug },
    marque: {
      fond: pal.fond, encre: pal.encre, accent: pal.accent, btn: pal.btn, sur_btn: pal.sur_btn, sombre: !!pal.sombre,
      polices: { titre: pol.titre, texte: SANS_SERIF.indexOf(pol.texte) >= 0 ? 'inter' : pol.texte }, logo: fichierLogo ? liens[fichierLogo] || null : null
    },
    musique: (t.musique || {}).url || null,
    plans,
    pubs: plan.pubs.filter((p) => (t.voix[p.n] || {}).url).map((p) => ({
      n: p.n, nom: p.nom, accroche: p.accroche, repliques: p.repliques, voix: { url: t.voix[p.n].url, mots: X.tableau(t.voix[p.n].mots) },
      fin: { prix: o.prix ? eurTexte(o.prix) : null, cta: p.cta, ligne: ligne || null, mention: p.mention || null }
    }))
  };
}
async function liensEnvoi(db, id, jeton, n, fichiers) {
  const b = await db.one('hq_boutiques', { eq: { id }, select: 'id,videos' });
  const t = b && (b.videos || {}).tournage;
  if (!t || t.etat !== 'montage' || !t.montage || t.montage.jeton !== jeton) return { code: 409, erreur: 'demande périmée' };
  if (!X.tableau((b.videos.plan || {}).pubs).some((p) => p.n === Number(n))) return { code: 400, erreur: 'pub inconnue' };
  const urls = {}, chemins = {};
  for (const f of X.tableau(fichiers).slice(0, 3)) {
    if (!f || !FICHIERS[f.nom]) return { code: 400, erreur: 'fichier refusé : ' + court(f && f.nom, 40) };
    if (Number(f.taille) > TAILLE_MAX) return { code: 400, erreur: 'fichier trop lourd pour le stockage : ' + f.nom + ' (' + (Number(f.taille) / 1048576).toFixed(1).replace('.', ',') + ' Mo, 49 au plus)' };
    const c = 'b/' + id + '/videos/' + jeton.slice(0, 8) + '-' + Number(n) + '-' + f.nom.replace('sous-titres', 'st');
    chemins[f.nom] = c;
    urls[f.nom] = await IM.lienEnvoi(c);
  }
  return { code: 200, urls, chemins };
}
async function fin(db, id, jeton, compte) {
  const b = await db.one('hq_boutiques', { eq: { id } });
  const v = Object.assign({}, (b && b.videos) || {});
  const t = v.tournage ? JSON.parse(JSON.stringify(v.tournage)) : null;
  if (!t || t.etat !== 'montage' || !t.montage || t.montage.jeton !== jeton) return { code: 409, erreur: 'demande périmée' };
  const pubs = {};
  X.tableau(compte.pubs).forEach((p) => {
    const n = Number(p && p.n);
    if (!X.tableau(v.plan.pubs).some((x) => x.n === n)) return;
    if (p.ok) {
      const ch = X.obj(p.chemins), attendu = 'b/' + id + '/videos/' + jeton.slice(0, 8) + '-' + n + '-';
      const sur = (c) => (typeof c === 'string' && c.indexOf(attendu) === 0 && /^[a-z0-9/_.-]{3,140}$/.test(c) ? c : null);
      pubs[n] = { n, ok: true, video: sur(ch['video.mp4']), vignette: sur(ch['vignette.jpg']), srt: sur(ch['sous-titres.srt']), duree: X.nombre(p.duree, 0, 300, null), taille: X.nombre(p.taille, 0, 1e9, null), avertissements: X.liste(p.avertissements, 6) };
    } else pubs[n] = { n, ok: false, erreur: court(p && p.erreur, 300) || 'échec sans message' };
  });
  const reussies = Object.values(pubs).filter((p) => p.ok && p.video);
  // les anciennes vidéos laissent la place
  const anciennes = Object.values(t.pubs || {}).concat(Object.values(v.anciennes || {})).filter((p) => p && p.ok).reduce((s, p) => s.concat([p.video, p.vignette, p.srt]), []).filter(Boolean);
  if (anciennes.length && reussies.length) { await IM.supprimer(anciennes).catch(() => null); v.anciennes = {}; }
  t.pubs = reussies.length ? pubs : Object.assign({}, t.pubs || {});
  t.montage = Object.assign({}, t.montage, { etat: reussies.length ? 'fini' : 'echec', fini_le: iso() });
  t.etat = reussies.length ? 'pret' : 'erreur';
  t.erreur = reussies.length ? null : 'Le montage a échoué : ' + (Object.values(pubs).map((p) => p.erreur).filter(Boolean)[0] || court(compte.erreur, 200) || 'raison inconnue') + '. Relance le montage.';
  t.fini_le = iso();
  const c = await db.one('hq_createurs', { eq: { id: b.createur_id } });
  if (c) await rendre(db, c, t);
  await majVideos(db, b, Object.assign(v, { tournage: t }));
  return { code: 200, ok: true, pretes: reussies.length };
}

// Les fichiers à signer pour la page : les vidéos montées et leurs vignettes
function chemins(b) {
  const v = b.videos || {}, t = v.tournage || {};
  return Object.values(t.pubs || {}).concat(Object.values(v.anciennes || {})).filter((p) => p && p.ok).reduce((s, p) => s.concat([p.video, p.vignette, p.srt]), []).filter(Boolean);
}

// Le passage régulier : les tournages en cours avancent (fal), les montages trop longs repassent en erreur, et un plan
// écrit se tourne seul si le compte l'a réglé ainsi
async function tick(db, fin2) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'fabrication'] }, select: 'id,createur_id,videos,updated_at', order: 'updated_at.asc', limit: 60 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  for (const x of bs) {
    if (Date.now() > fin2 - 40000) break;
    const v = x.videos || {}, t = v.tournage || {};
    const enCours = ['tournage', 'montage'].indexOf(t.etat) >= 0;
    if (!enCours && !(v.plan && !v.tournage && v.auto)) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    try {
      let b = await db.one('hq_boutiques', { eq: { id: x.id } });
      if (!enCours) { b = await lancer(db, c, b); n++; continue; }
      for (let k = 0; k < 3; k++) { const r = await avancer(db, c, b); b = r.b; if (!r.avance) break; n++; }
    } catch (e) { /* le prochain passage réessaie */ }
  }
  return n;
}

module.exports = { FIN_MENTION, montees, M, PLANS_3D, MOUVEMENTS, VOIX, OUTIL, sourcesDe, plans3dDe, manquants, devis, plan, nettoyer, publique, lancer, avancer, relancer, relancerMontage, commande, liensEnvoi, fin, chemins, tick, motsHorodates, FICHIERS };
