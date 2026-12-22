// Le bureau des formats (Kenza et Zoé) : ce qui marche en vidéo dans un secteur, appris sur le compte qui y a le plus
// d'abonnés et de vues, puis refait avec NOS pièces et NOTRE marque.
//
// Louis donne le compte de référence et les liens de ses vidéos qui ont le plus marché (TikTok ou Instagram). La tour lit
// ce que chaque plateforme montre publiquement d'une vidéo (sa légende, son auteur, son image d'ouverture, par l'oEmbed
// public de TikTok ; rien n'est téléchargé, rien n'est copié). Kenza regarde ces images et ces légendes et en tire, pour
// chaque vidéo, son FORMAT : le type (avant-après, visite, « POV », styliser une pièce, le détail d'une matière, le prix
// d'un intérieur...), l'accroche des deux premières secondes, la structure en temps, le texte à l'écran, le son, la
// durée. Puis elle écrit nos formats : les mêmes mécaniques, nos plans (les films 3D, les scènes qui vivent, les vraies
// photos), nos mots. Jamais leurs phrases, leurs images, leurs produits, leur nom ou leur musique : un format ne
// s'approprie pas, une vidéo si (droit d'auteur, parasitisme).
'use strict';
const X = require('./commun');
const { court } = require('../../util');

const S = { type: 'string' };
const L = { type: 'array', items: S };
const LIENS_MAX = 8;
const TYPES = ['avant_apres', 'visite', 'pov', 'styliser', 'detail_matiere', 'prix_interieur', 'deballage', 'montage', 'question_reponse', 'tendance', 'autre'];

// Un lien de vidéo propre : TikTok (une vidéo) ou Instagram (un reel ou un post)
function lienVideo(u) {
  const s = String(u || '').trim();
  if (/^https:\/\/(www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s]{3,200}$/i.test(s)) return { url: s, plateforme: 'tiktok' };
  if (/^https:\/\/(www\.)?instagram\.com\/(reel|reels|p)\/[A-Za-z0-9_-]{4,40}\/?/i.test(s)) return { url: s.split('?')[0], plateforme: 'instagram' };
  return null;
}
const compteDe = (x) => { const m = String(x || '').trim().match(/@?([A-Za-z0-9_.]{2,40})\/?$/); return m ? '@' + m[1] : null; };

// Ce que TikTok montre publiquement d'une vidéo (son oEmbed : légende, auteur, image d'ouverture)
async function lireTiktok(url, f) {
  const r = await (f || module.exports._fetch || fetch)('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('TikTok ne montre pas cette vidéo (HTTP ' + r.status + ')');
  const d = await r.json();
  return { legende: court(String(d.title || ''), 600), auteur: court(String(d.author_name || ''), 80), compte: d.author_unique_id ? '@' + String(d.author_unique_id).slice(0, 40) : null, image: /^https:\/\//.test(String(d.thumbnail_url || '')) ? String(d.thumbnail_url) : null };
}

const OUTIL = {
  name: 'formats', description: 'Rend l\'étude des formats vidéo du compte de référence et nos formats.',
  input_schema: { type: 'object', required: ['videos', 'lecture', 'formats', 'jamais'], properties: {
    videos: { type: 'array', description: 'Pour chaque vidéo lue, dans l\'ordre : son format.', items: { type: 'object', required: ['type', 'accroche', 'structure'], properties: {
      type: { type: 'string', enum: TYPES }, accroche: { type: 'string', description: 'ce qui se passe dans les deux premières secondes (le procédé, pas les mots)' },
      structure: { type: 'array', items: S, description: 'les temps de la vidéo (« 0-2 s : ... »)' }, texte_ecran: S, son: S, duree: S, pourquoi: { type: 'string', description: 'pourquoi elle marche, en une phrase' } } } },
    lecture: { type: 'string', description: 'Ce que le compte fait mieux que les autres, en trois phrases.' },
    formats: { type: 'array', description: 'Cinq à sept formats pour NOTRE maison : la mécanique reprise, nos plans, nos mots.', items: { type: 'object', required: ['nom', 'pourquoi', 'accroche', 'structure', 'plans'], properties: {
      nom: S, type: { type: 'string', enum: TYPES }, pourquoi: S, accroche: { type: 'string', description: 'notre accroche des deux premières secondes, en nos mots' },
      structure: { type: 'array', items: S, description: 'les temps (« 0-2 s : ... »), 15 à 35 secondes en tout' }, plans: { type: 'array', items: S, description: 'les plans à prendre dans notre banque : film 3D (tour, approche, révélation), scène qui vit, vraie photo, gros plan matière' },
      texte_ecran: S, son: S, pieces: L, frequence: { type: 'string', description: 'combien de fois par semaine' } } } },
    jamais: { type: 'array', items: S, description: 'Ce qu\'on ne reprend jamais du compte de référence.' },
    calendrier: { type: 'array', items: { type: 'object', properties: { jour: S, format: S } } } } }
};

// L'étude : le compte et ses vidéos lus, puis Kenza (sur la clé Claude du compte)
async function etudier(db, c, b, e, o) {
  o = o || {};
  const compte = compteDe(e && e.compte);
  const liens = (Array.isArray(e && e.liens) ? e.liens : String((e && e.liens) || '').split(/\s+/)).map(lienVideo).filter(Boolean).filter((x, k, t) => t.findIndex((y) => y.url === x.url) === k).slice(0, LIENS_MAX);
  if (!compte && !liens.length) return { erreur: 'Donne le compte de référence (@compte) et les liens de ses vidéos qui ont le plus marché.' };
  if (!liens.length) return { erreur: 'Colle au moins un lien de vidéo du compte (TikTok ou Instagram) : la tour lit ce que la plateforme en montre.' };
  const lues = [];
  for (const x of liens) {
    if (x.plateforme !== 'tiktok') { lues.push({ url: x.url, plateforme: x.plateforme, lue: false, note: 'Instagram ne montre pas ses reels sans compte : seule la tendance du lien compte' }); continue; }
    try { lues.push(Object.assign({ url: x.url, plateforme: 'tiktok', lue: true }, await lireTiktok(x.url, o.fetch))); } catch (err) { lues.push({ url: x.url, plateforme: 'tiktok', lue: false, note: court(err.message, 120) }); }
  }
  const pieces = (await require('../maisons').produits(db, b).catch(() => [])).filter((p) => p.statut !== 'archivee').slice(0, 20).map((p) => X.obj(p.contenu).titre_produit || p.nom);
  const system = `Tu es Kenza, réalisatrice des pubs vidéo d'une marque e-commerce française. Tu étudies un compte de référence de son secteur (celui qui a le plus d'abonnés et de vues) pour en apprendre les FORMATS : le procédé d'accroche, la structure, le rythme, le texte à l'écran, le son, la durée. Tu regardes l'image d'ouverture et la légende de chaque vidéo (c'est tout ce que la plateforme montre) : quand une information manque, tu le dis au lieu de l'inventer.
Puis tu écris NOS formats : les mêmes mécaniques, avec nos pièces, nos plans (les films 3D des pièces : tour, approche, révélation ; leurs scènes qui vivent ; leurs vraies photos ; les gros plans de matière) et nos mots. Jamais leurs phrases, leurs images, leurs produits, leur nom, leurs visages ni leur musique : un format ne s'approprie pas, une vidéo si.`;
  const prompt = ['Compte de référence : ' + (compte || '?'), 'Notre maison : ' + ((b.source || {}).secteur || b.nom) + ', marque ' + X.marque(b), 'Nos pièces : ' + JSON.stringify(pieces),
    'Les vidéos (dans l\'ordre ; les images jointes sont leurs images d\'ouverture, dans le même ordre) : ' + JSON.stringify(lues.map((x, k) => ({ n: k + 1, plateforme: x.plateforme, legende: x.legende || null, auteur: x.auteur || null, lue: x.lue }))), e && e.notes ? 'Notes de Louis (vues, ce qui l\'a frappé) : ' + court(String(e.notes), 600) : ''].filter(Boolean).join('\n\n');
  const images = lues.filter((x) => x.image).map((x) => x.image).slice(0, LIENS_MAX);
  let r;
  try { r = await X.appel(db, c, { usage: 'idees', system, prompt, outil: OUTIL, images, imagesMax: LIENS_MAX, maxTokens: 5000 }); }
  catch (err) {
    // (une image que Claude ne peut pas lire, une adresse expirée : l'étude se fait sur les légendes seules)
    if (!images.length || /budget|cle|surcharge/.test(String(err.code || ''))) throw err;
    r = await X.appel(db, c, { usage: 'idees', system, prompt: prompt + '\n\n(Les images d\'ouverture n\'ont pas pu être lues : travaille sur les légendes, et dis ce qui manque.)', outil: OUTIL, maxTokens: 5000 });
  }
  const s = r.s;
  const etude = {
    compte, liens: lues.map((x) => ({ url: x.url, plateforme: x.plateforme, lue: !!x.lue, legende: x.legende || null, note: x.note || null })),
    videos: X.tableau(s.videos).slice(0, lues.length).map((v) => ({ type: X.choix(v && v.type, TYPES, 'autre'), accroche: X.propre(v && v.accroche, 200), structure: X.liste(v && v.structure, 8), texte_ecran: X.propre(v && v.texte_ecran, 200), son: X.propre(v && v.son, 120), duree: X.propre(v && v.duree, 40), pourquoi: X.propre(v && v.pourquoi, 200) })),
    lecture: X.propre(s.lecture, 600),
    formats: X.tableau(s.formats).filter((f) => f && f.nom).slice(0, 7).map((f) => ({ nom: X.propre(f.nom, 60), type: X.choix(f.type, TYPES, 'autre'), pourquoi: X.propre(f.pourquoi, 240), accroche: X.propre(f.accroche, 160), structure: X.liste(f.structure, 8), plans: X.liste(f.plans, 8), texte_ecran: X.propre(f.texte_ecran, 200), son: X.propre(f.son, 120), pieces: X.liste(f.pieces, 5), frequence: X.propre(f.frequence, 60) })),
    jamais: X.liste(s.jamais, 8), calendrier: X.tableau(s.calendrier).filter((x) => x && x.jour).slice(0, 7).map((x) => ({ jour: X.propre(x.jour, 30), format: X.propre(x.format, 60) })),
    le: new Date().toISOString(), cout: r.cout
  };
  return { etude, cout: r.cout };
}

module.exports = { TYPES, LIENS_MAX, OUTIL, lienVideo, compteDe, lireTiktok, etudier };
