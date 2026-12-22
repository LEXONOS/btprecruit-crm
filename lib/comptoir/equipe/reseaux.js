// Yann, responsable des réseaux du Comptoir : il publie les pubs montées par Kenza sur TikTok, Instagram (Reels),
// YouTube (Shorts) et Facebook (Reels), au bon moment, et remonte les chiffres.
//
// 1. Les textes (Claude, sur la clé du compte) : pour chaque pub montée, une légende écrite pour chaque réseau
//    (longueur, mots-dièse, titre YouTube). Le code vérifie tout : longueurs, nombre de mots-dièse, aucun lien, aucun
//    émoji, aucun prix qui ne soit pas le vrai. Louis peut tout réécrire à la main.
// 2. Le calendrier (le code) : une pub par jour, à l'heure réglée pour la boutique, dans le fuseau du pays visé, tous
//    les réseaux choisis en un seul envoi.
// 3. La publication (WoopSocial ou upload-post, avec la clé et les comptes de Louis ; chaque boutique publie par l'un
//    des deux) : rien ne part sans son clic « Programmer », ou sans le mode automatique qu'il a lui-même allumé pour
//    cette boutique. La tour envoie à l'heure dite (lien signé de 24 h), suit la demande et garde le lien de chaque
//    publication. Un envoi ne part jamais deux fois : clé d'idempotence chez upload-post ; chez WoopSocial, qui n'en
//    a pas, une publication dont la réponse s'est perdue est d'abord cherchée chez lui (lib/comptoir/woopsocial.js).
//    Une pub de boutique est déclarée « contenu de ma marque » sur TikTok, et son étiquette « fait avec l'IA » est
//    posée (la voix est une voix de synthèse), sauf si Louis l'enlève : sur les quatre réseaux par upload-post, sur
//    TikTok et Instagram par WoopSocial (son API n'a pas ce réglage pour YouTube ni Facebook).
// 4. Les chiffres : vues, j'aime, commentaires, partages de chaque publication (relevés une heure après, puis de moins
//    en moins souvent pendant 30 jours), et les visites que chaque réseau a amenées à la boutique (lien de bio marqué).
//    Le bilan nourrit la série suivante de Kenza.
'use strict';
const crypto = require('crypto');
const X = require('./commun');
const A = require('../agents');
const K = require('../index');
const IM = require('../images');
const VI = require('./videos');
const UP = require('../../createurs/publication');
const WO = require('../woopsocial');
const { court } = require('../../util');

const iso = () => new Date().toISOString();
// couper sans toucher aux retours à la ligne (un texte de publication garde ses paragraphes)
const coupe = (x, n) => String(x == null ? '' : x).slice(0, n);

const RESEAUX = { tiktok: 'TikTok', instagram: 'Instagram Reels', youtube: 'YouTube Shorts', facebook: 'Facebook Reels' };
const COURTS = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook' };
const ORDRE = Object.keys(RESEAUX);
// les deux services qui publient pour Yann (une boutique publie par l'un des deux)
const SERVICES = { woopsocial: 'WoopSocial', uploadpost: 'upload-post' };
// le fuseau du premier pays de livraison (l'heure de publication se règle dans ce fuseau)
const FUSEAUX = { FR: 'Europe/Paris', BE: 'Europe/Brussels', LU: 'Europe/Luxembourg', CH: 'Europe/Zurich', MC: 'Europe/Monaco', DE: 'Europe/Berlin', ES: 'Europe/Madrid', IT: 'Europe/Rome', NL: 'Europe/Amsterdam',
  PT: 'Europe/Lisbon', AT: 'Europe/Vienna', IE: 'Europe/Dublin', GP: 'America/Guadeloupe', MQ: 'America/Martinique', GF: 'America/Cayenne', RE: 'Indian/Reunion', YT: 'Indian/Mayotte' };
const HEURE = 19;              // le soir, après le travail ; réglable par boutique, puis affinée par ses propres chiffres
const POSTS_MAX = 60;          // l'historique gardé par boutique
const ATTENTE_MAX = 12;        // publications programmées à la fois
const HORIZON_JOURS = 60;      // on ne programme pas plus loin
const ENVOI_MAX_MIN = 45;      // un envoi dont le service ne dit plus rien
const ESSAIS_MAX = 3;          // un envoi qui n'a rien pu faire partir (stockage, WoopSocial injoignable) recommence, pas plus
// Avant de chercher chez WoopSocial une publication sans réponse, on attend que le passage qui l'envoyait soit
// forcément terminé (un passage dure cinq minutes au plus) : deux passages ne créent ainsi jamais la même publication.
const ATTENTE_WOOP_MIN = 6;
// ce que chaque réseau accepte et ce qui se lit bien (les plafonds des réseaux sont plus hauts : 2 200 signes sur TikTok
// et Instagram, 100 pour un titre YouTube ; on reste court, la première ligne fait le travail)
const LIM = { tiktok: { texte: 150, tags: [3, 5] }, instagram: { texte: 420, tags: [3, 8] }, youtube: { titre: 90, description: 400, tags: [3, 10] }, facebook: { texte: 300, tags: [0, 3] } };
// quand relever les chiffres d'une publication (heures après sa sortie)
const RELEVES_H = [1, 6, 24, 48, 72, 168, 336, 720];

const OUTIL = {
  name: 'legendes_reseaux', description: 'Rend, pour chaque pub, le texte de publication de chaque réseau.',
  input_schema: {
    type: 'object', required: ['pubs'],
    properties: {
      pubs: {
        type: 'array',
        items: {
          type: 'object', required: ['n', 'tiktok', 'instagram', 'youtube', 'facebook'],
          properties: {
            n: { type: 'integer', description: 'Le numéro de la pub.' },
            tiktok: { type: 'object', required: ['texte', 'hashtags'], properties: { texte: { type: 'string', description: '150 caractères au plus. La première ligne donne envie de regarder.' }, hashtags: { type: 'array', items: { type: 'string' }, description: '3 à 5 mots-dièse, sans le signe #.' } } },
            instagram: { type: 'object', required: ['texte', 'hashtags'], properties: { texte: { type: 'string', description: '420 caractères au plus. Une première ligne forte (125 caractères visibles), puis deux ou trois phrases, puis l\'appel à l\'action.' }, hashtags: { type: 'array', items: { type: 'string' }, description: '3 à 8 mots-dièse, sans le signe #.' } } },
            youtube: { type: 'object', required: ['titre', 'description', 'tags'], properties: { titre: { type: 'string', description: 'Le titre du Short, 90 caractères au plus, avec les mots que les gens cherchent.' }, description: { type: 'string', description: '400 caractères au plus.' }, tags: { type: 'array', items: { type: 'string' }, description: '3 à 10 mots-clés.' } } },
            facebook: { type: 'object', required: ['texte', 'hashtags'], properties: { texte: { type: 'string', description: '300 caractères au plus, comme on parle à un voisin.' }, hashtags: { type: 'array', items: { type: 'string' }, description: '0 à 3 mots-dièse, sans le signe #.' } } }
          }
        }
      }
    }
  }
};

/* ── l'état, sous verrou ── */
async function changer(db, id, f) {
  const R = require('../../runtime');
  const jeton = crypto.randomBytes(8).toString('hex');
  for (let k = 0; k < 20; k++) { if (await R.verrouiller(db, 'comptoir:reseaux:' + id, 30, jeton)) break; if (k === 19) throw new Error('les publications de cette boutique sont occupées, réessaie'); await new Promise((ok) => setTimeout(ok, 250)); }
  try {
    const b = await db.one('hq_boutiques', { eq: { id } });
    if (!b) return null;
    const r0 = JSON.parse(JSON.stringify(b.reseaux || {}));
    r0.posts = X.tableau(r0.posts);
    r0.textes = X.obj(r0.textes);
    const r = await f(r0, b);
    if (!r) return b;
    // l'historique reste borné : les plus vieilles publications finies partent d'abord
    if (r.posts.length > POSTS_MAX) {
      const finies = r.posts.filter((p) => ['programmee', 'envoi'].indexOf(p.etat) < 0).sort((x, y) => Date.parse(x.cree_le) - Date.parse(y.cree_le));
      const partent = new Set(finies.slice(0, r.posts.length - POSTS_MAX).map((p) => p.id));
      r.posts = r.posts.filter((p) => !partent.has(p.id));
    }
    const p = { reseaux: r, updated_at: iso() };
    await db.update('hq_boutiques', p, { eq: { id } });
    return Object.assign({}, b, p);
  } finally { await R.deverrouiller(db, 'comptoir:reseaux:' + id, jeton); }
}
const postsDe = (b) => X.tableau((b.reseaux || {}).posts);
// un service est branché quand sa clé est rangée sur le compte ; Yann peut publier dès qu'il y en a un
const branche = (c, service) => !!((c && c.secrets) || {})[service];
const connecte = (c) => branche(c, 'woopsocial') || branche(c, 'uploadpost');
const PROFIL = /^[A-Za-z0-9_.-]{3,40}$/;
// Par quel service cette boutique publie : celui que Louis a choisi pour elle ; sinon upload-post si elle y a déjà son
// profil (une boutique réglée avant WoopSocial ne change pas toute seule) ; sinon WoopSocial, sauf si seul
// upload-post est branché.
function serviceDe(c, b) {
  const r = X.obj((b.reseaux || {}).reglage);
  if (SERVICES[r.service]) return r.service;
  if (PROFIL.test(String(r.profil || ''))) return 'uploadpost';
  return branche(c, 'uploadpost') && !branche(c, 'woopsocial') ? 'uploadpost' : 'woopsocial';
}

/* ── le réglage d'une boutique ── */
function fuseauValide(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return /^[A-Za-z_]+\/[A-Za-z_+-]+(\/[A-Za-z_]+)?$/.test(String(tz)); } catch (e) { return false; } }
const comptesChoisis = (x) => Object.fromEntries(ORDRE.filter((rs) => WO.ID.test(String(X.obj(x)[rs] || ''))).map((rs) => [rs, String(x[rs])]));
function reglageDe(b) {
  const r = X.obj((b.reseaux || {}).reglage);
  const pf = X.obj(r.page_facebook);
  return {
    service: SERVICES[r.service] ? r.service : null,
    // upload-post : un profil (qui relie un compte par réseau) et, pour Facebook, la Page où publier
    profil: PROFIL.test(String(r.profil || '')) ? String(r.profil) : null,
    page_facebook: /^\d{5,25}$/.test(String(pf.id || '')) ? { id: String(pf.id), nom: X.propre(pf.nom, 80) } : null,
    // WoopSocial : un projet, et le compte de chaque réseau quand le projet en a plusieurs
    projet: WO.ID.test(String(r.projet || '')) ? String(r.projet) : null,
    comptes: comptesChoisis(r.comptes),
    plateformes: ORDRE.filter((p) => X.tableau(r.plateformes).indexOf(p) >= 0),
    auto: r.auto === true, heure: X.entier(r.heure, 6, 23, HEURE),
    fuseau: fuseauValide(r.fuseau) ? String(r.fuseau) : FUSEAUX[K.reglagesDe(b).pays[0]] || 'Europe/Paris',
    etiquette_ia: r.etiquette_ia !== false
  };
}
// (c, le compte, sert à savoir quels réseaux ont un compte relié dans le projet WoopSocial choisi)
async function regler(db, b, e, c) {
  e = X.obj(e);
  return changer(db, b.id, (r) => {
    const avant = X.obj(r.reglage), n = Object.assign({}, avant);
    if (e.service !== undefined && SERVICES[e.service]) n.service = e.service;
    if (e.profil !== undefined) { n.profil = PROFIL.test(String(e.profil || '')) ? String(e.profil) : null; if (n.profil && e.service === undefined) n.service = 'uploadpost'; }
    if (e.projet !== undefined) { n.projet = WO.ID.test(String(e.projet || '')) ? String(e.projet) : null; if (n.projet && e.service === undefined) n.service = 'woopsocial'; }
    if (e.comptes !== undefined) n.comptes = comptesChoisis(Object.assign({}, X.obj(avant.comptes), X.obj(e.comptes)));
    if (e.plateformes !== undefined) n.plateformes = ORDRE.filter((p) => X.tableau(e.plateformes).indexOf(p) >= 0);
    if (e.page_facebook !== undefined) { const pf = X.obj(e.page_facebook); n.page_facebook = /^\d{5,25}$/.test(String(pf.id || '')) ? { id: String(pf.id), nom: X.propre(pf.nom, 80) } : null; }
    if (e.auto !== undefined) n.auto = e.auto === true;
    if (e.heure !== undefined) n.heure = X.entier(e.heure, 6, 23, HEURE);
    if (e.fuseau !== undefined && fuseauValide(e.fuseau)) n.fuseau = String(e.fuseau);
    if (e.etiquette_ia !== undefined) n.etiquette_ia = e.etiquette_ia !== false;
    // changer de profil : la Page Facebook choisie appartenait à l'ancien
    if (n.profil !== avant.profil) n.page_facebook = e.page_facebook !== undefined ? n.page_facebook : null;
    // changer de projet WoopSocial : les comptes choisis appartenaient à l'ancien, et les réseaux cochés deviennent
    // ceux qui ont un compte relié dans le nouveau (Louis peut ensuite décocher)
    if (n.projet !== avant.projet) {
      if (e.comptes === undefined) n.comptes = {};
      if (c && n.projet && e.plateformes === undefined) n.plateformes = reliesDans(c, n.projet);
    } else if (c && n.service === 'woopsocial' && avant.service !== 'woopsocial' && n.projet && e.plateformes === undefined) {
      // passer d'upload-post à WoopSocial : ne restent cochés que les réseaux qui y ont un compte relié
      const ici = reliesDans(c, n.projet);
      n.plateformes = ORDRE.filter((rs) => X.tableau(n.plateformes).indexOf(rs) >= 0 && ici.indexOf(rs) >= 0);
    }
    r.reglage = n;
    return r;
  });
}

/* ── les comptes reliés (WoopSocial) ── */
// ce que la tour a lu chez WoopSocial, rangé à côté de la clé (au branchement, à « Actualiser », au retour d'une liaison)
const woopDe = (c) => X.obj(X.obj(((c && c.secrets) || {}).woopsocial).comptoir);
const projetWoop = (c, id) => X.tableau(woopDe(c).projets).find((p) => p && p.id === id) || null;
// les réseaux qui ont au moins un compte relié dans un projet
const reliesDans = (c, id) => { const p = projetWoop(c, id); return p ? ORDRE.filter((rs) => X.tableau(X.obj(p.comptes)[rs]).some((a) => a && a.relie)) : []; };
// Le compte d'un réseau pour cette boutique : celui que Louis a choisi (quand le projet en a plusieurs) s'il est
// toujours relié, sinon le seul compte relié. Plusieurs comptes et aucun choisi : personne (on ne publie pas au hasard).
function compteDe(c, b, rs) {
  const r = reglageDe(b), p = projetWoop(c, r.projet);
  if (!p) return null;
  const tous = X.tableau(X.obj(p.comptes)[rs]).filter(Boolean), relies = tous.filter((a) => a.relie);
  const choisi = tous.find((a) => a.id === r.comptes[rs]) || null;
  if (choisi) return choisi.relie ? choisi : null;
  return relies.length === 1 ? relies[0] : null;
}
// relire les projets et leurs comptes chez WoopSocial (ce qui est rendu se range à côté de la clé)
async function lireWoop(c) { return { projets: await WO.tout(WO.cle(c)), maj_le: iso() }; }

/* ── les comptes reliés (upload-post) ── */
// les profils du compte, avec les quatre réseaux du Comptoir
function lireProfils(d) {
  return X.tableau(d && d.profiles).map((p) => {
    const comptes = {};
    ORDRE.forEach((pl) => { const a = X.obj(p.social_accounts)[pl]; comptes[pl] = a && typeof a === 'object' ? { nom: court(a.display_name || a.handle || COURTS[pl], 60), pseudo: a.handle ? court(a.handle, 60) : null, reconnecter: !!a.reauth_required } : null; });
    return { username: String(p.username || ''), nom: court(p.display_name || p.username || '', 60), comptes };
  }).filter((p) => /^[A-Za-z0-9_.-]{3,40}$/.test(p.username));
}
async function profils(c) {
  const d = await UP.appel(UP.cle(c), 'GET', '/uploadposts/users');
  return { plan: d.plan ? court(String(d.plan), 40) : null, limite: d.limit != null ? d.limit : null, profils: lireProfils(d) };
}
// les Pages Facebook que le profil peut animer (Meta ne publie que sur une Page, jamais sur un profil personnel)
async function pagesFacebook(c, profil) {
  try {
    const d = await UP.appel(UP.cle(c), 'GET', '/uploadposts/facebook/pages?profile=' + encodeURIComponent(profil));
    return X.tableau(d.pages).filter((p) => p && /^\d{5,25}$/.test(String(p.id))).slice(0, 20).map((p) => ({ id: String(p.id), nom: court(p.name || 'Page', 80), abonnes: Number.isFinite(Number(p.followers)) && p.followers != null ? Number(p.followers) : null }));
  } catch (e) { if (e.statut === 404) return []; throw e; }
}

/* ── les pubs montées, telles que Yann les voit ── */
function pubsMontees(b) {
  const v = b.videos || {}, t = v.tournage || {}, plan = v.plan || {};
  const courantes = t.etat === 'pret' ? t.pubs || {} : {};
  return Object.entries(VI.montees(v)).map(([n, p]) => {
    const m = /\/videos\/([a-f0-9]{8})-(\d+)-/.exec(String(p.video || ''));
    if (!m) return null;
    const duPlan = courantes[n] && courantes[n].video === p.video ? X.tableau(plan.pubs).find((x) => x.n === Number(n)) : null;
    return {
      cle: m[1] + '-' + m[2], n: Number(n), video: p.video, vignette: p.vignette || null, srt: p.srt || null, duree: p.duree || null, taille: p.taille || null,
      nom: duPlan ? duPlan.nom : 'Pub ' + n, angle: duPlan ? duPlan.angle : null,
      script: duPlan ? { accroche: duPlan.accroche, dit: X.tableau(duPlan.repliques).map((r) => r.texte).join(' '), cta: duPlan.cta, legende: duPlan.legende, hashtags: X.tableau(duPlan.hashtags) } : null
    };
  }).filter(Boolean).sort((x, y) => x.n - y.n);
}
// une pub gardée d'une série d'avant n'a plus son script : ses sous-titres disent ce qu'elle dit
async function ditParSousTitres(p) {
  if (!p.srt) return '';
  const buf = await IM.lire(p.srt).catch(() => null);
  if (!buf) return '';
  return court(String(buf).split(/\r?\n/).filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l)).join(' ').replace(/\s+/g, ' '), 700);
}

/* ── 1. les textes ── */
const SANS_EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu;
const LIEN = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:fr|com|shop|store|net|io|co|be|ch|app|eu)\b(?:\/\S*)?/gi;
// (les mots-dièse passe-partout ne ciblent personne : ils tombent)
const TAGS_VIDES = new Set(['fyp', 'foryou', 'foryoupage', 'pourtoi', 'viral', 'trending', 'tendance', 'follow', 'like']);
function tag(x) { const s = String(x || '').trim().replace(/^#+/, '').normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, ''); return s.length >= 2 && s.length <= 30 && !TAGS_VIDES.has(s.toLowerCase()) ? s : null; }
// les mots-dièse rendus, nettoyés, sans doublon, « max » au plus ; s'il en manque pour atteindre « min », ceux de la
// légende de Kenza complètent
function tags(xs, max, secours, min) {
  const vus = new Set(), out = [];
  const prendre = (liste, jusqua) => X.tableau(liste).forEach((x) => { const t = tag(x); if (t && !vus.has(t.toLowerCase()) && out.length < jusqua) { vus.add(t.toLowerCase()); out.push(t); } });
  prendre(xs, max);
  if (out.length < (min || 0)) prendre(secours, min);
  return out;
}
// Les vrais prix de la boutique (le prix, et le total de chaque lot) : tout autre montant écrit dans un texte est faux
function prixVrais(b) {
  const o = b.offre || {};
  const s = new Set();
  [Number(o.prix)].concat(K.lots(o).map((l) => Number(l.total)), K.lots(o).map((l) => Number(l.unitaire))).forEach((x) => { if (x > 0) s.add(Math.round(x * 100)); });
  // (une maison : les prix de ses pièces que Kenza a montrées, et ceux de ses cartes de fin, l'ensemble d'une composition)
  if (K.estMaison(b)) {
    const pl = X.obj(X.obj(b.videos).plan);
    X.tableau(pl.pieces).forEach((p) => { if (Number(p && p.prix) > 0) s.add(Math.round(Number(p.prix) * 100)); });
    X.tableau(pl.pubs).forEach((p) => { const m = /(\d[\d \u00a0\u202f]*)(?:,(\d{2}))?\s*€/.exec(String((p && p.prix_carte) || '')); if (m) s.add(Number(m[1].replace(/\D/g, '')) * 100 + Number(m[2] || 0)); });
  }
  return s;
}
// les prix qu'un texte peut citer, écrits comme sur la boutique
function prixPermis(b) { return Array.from(prixVrais(b)).sort((x, y) => x - y).map((c) => { const e = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); return e + (c % 100 ? ',' + String(c % 100).padStart(2, '0') : '') + '\u00a0€'; }); }
// une phrase qui porte un prix faux, un lien ou une arobase tombe ; le reste est gardé tel quel
function texteSur(x, max, vrais) {
  let t = A.propre(String(x || '').replace(SANS_EMOJI, ''), 2000).replace(/!{2,}/g, '!').replace(/\s+([.,])/g, '$1');
  const phrases = t.split(/(?<=[.!?…])\s+|\n+/).map((p) => p.trim()).filter(Boolean);
  const gardees = phrases.filter((p) => {
    if (LIEN.test(p)) { LIEN.lastIndex = 0; return false; }
    LIEN.lastIndex = 0;
    if (/(^|\s)@\w/.test(p)) return false;
    // (« 1 139,90 € » se lit en entier : des milliers séparés par une espace, fine ou non)
    const montants = p.match(/\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?\s*(?:€|euros?\b)|\d+(?:[.,]\d{1,2})?\s*(?:€|euros?\b)/gi) || [];
    return montants.every((m) => vrais.has(Math.round(parseFloat(m.replace(/[ \u00a0\u202f](?=\d)/g, '').replace(',', '.')) * 100)));
  });
  t = gardees.join(' ').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  // trop long : on coupe à la dernière phrase entière qui tient, sinon au dernier mot
  let coupe = '';
  for (const p of gardees) { if ((coupe + ' ' + p).trim().length > max) break; coupe = (coupe + ' ' + p).trim(); }
  if (coupe.length >= Math.min(40, max / 2)) return coupe;
  const brut = t.slice(0, max);
  return brut.slice(0, Math.max(brut.lastIndexOf(' '), max - 30)).replace(/[\s,;:]+$/, '');
}
// ce que Claude a rendu pour une pub, vérifié ; ce qui manque est repris de la légende de Kenza
function textesDe(x, pub, vrais) {
  x = X.obj(x);
  const sec = pub.script || {}, base = sec.legende || sec.accroche || pub.nom, secTags = sec.hashtags || [];
  const un = (o, lim, cle) => texteSur(X.obj(o)[cle], lim, vrais) || texteSur(base, lim, vrais);
  const ti = X.obj(x.tiktok), ig = X.obj(x.instagram), yt = X.obj(x.youtube), fb = X.obj(x.facebook);
  return {
    tiktok: { texte: un(ti, LIM.tiktok.texte, 'texte'), hashtags: tags(ti.hashtags, LIM.tiktok.tags[1], secTags, LIM.tiktok.tags[0]) },
    instagram: { texte: un(ig, LIM.instagram.texte, 'texte'), hashtags: tags(ig.hashtags, LIM.instagram.tags[1], secTags, LIM.instagram.tags[0]) },
    youtube: { titre: texteSur(yt.titre, LIM.youtube.titre, vrais) || texteSur(sec.accroche || pub.nom, LIM.youtube.titre, vrais), description: un(yt, LIM.youtube.description, 'description'), tags: tags(yt.tags, LIM.youtube.tags[1], secTags, LIM.youtube.tags[0]) },
    facebook: { texte: un(fb, LIM.facebook.texte, 'texte'), hashtags: tags(fb.hashtags, LIM.facebook.tags[1], []) }
  };
}
async function ecrire(db, c, b, opts) {
  opts = opts || {};
  const pubs = pubsMontees(b);
  const deja = X.obj((b.reseaux || {}).textes);
  const aEcrire = pubs.filter((p) => opts.refaire ? (!opts.cle || opts.cle === p.cle) : !deja[p.cle]);
  if (!aEcrire.length) return { b, cout: 0, ecrites: 0 };
  for (const p of aEcrire) if (!p.script) p.dit = await ditParSousTitres(p);
  const o = b.offre || {}, m = b.marque || {};
  const system = `Tu es Yann, responsable des réseaux sociaux d'une marque de e-commerce. Pour chaque pub vidéo (verticale, déjà montée), tu écris le texte de publication de chaque réseau : TikTok, Instagram Reels, YouTube Shorts, Facebook Reels. Chaque réseau a ses codes, tu n'écris pas quatre fois la même chose.

${A.DOCTRINE}

Règles des réseaux (non négociables) :
- La première ligne décide si on regarde : elle reprend l'idée de la pub avec d'autres mots que l'accroche à l'écran, sans la répéter.
- Le ton est celui de la marque (son lexique, son tutoiement ou son vouvoiement). La voix est celle de la marque, jamais une fausse cliente : pas de « j'ai testé », pas de faux avis.
- Aucun lien, aucune arobase : la tour ajoute le lien là où il se clique (Facebook), et ailleurs le lien est dans la bio. Tu peux écrire « lien en bio » sur TikTok et Instagram.
- ${K.estMaison(b) ? 'Les seuls prix que tu peux écrire sont ceux des pièces et des ensembles montrés : ' + (prixPermis(b).join(', ') || 'aucun (n\'écris pas de prix)') : 'Le seul prix que tu peux écrire est le vrai : ' + (o.prix ? String(Number(o.prix).toFixed(2)).replace('.', ',') + ' €' : 'aucun (n\'écris pas de prix)')}. Pas de promotion, pas de « -50 % », pas de stock limité.
- Les mots-dièse : précis d'abord (le produit, son usage, la niche), un ou deux larges au plus, jamais de mot-dièse de marque concurrente, jamais « fyp » ni « pourtoi ».
- TikTok : 150 caractères au plus, parlé, direct. Instagram : une première ligne forte, puis deux ou trois phrases utiles, puis l'appel à l'action. YouTube : un titre avec les mots que les gens tapent, une description qui dit ce qu'on voit. Facebook : simple, chaleureux, une ou deux phrases.`;
  const prompt = [
    'Marque : ' + X.marque(b),
    'Produit : ' + X.produit(b),
    'Offre : ' + JSON.stringify({ prix: o.prix, promesse: o.promesse || o.angle, public: o.public_cible, retours_jours: K.reglagesDe(b).retours_jours }),
    'Les pubs : ' + JSON.stringify(aEcrire.map((p) => ({ n: p.n, nom: p.nom, angle: p.angle, accroche_a_l_ecran: (p.script || {}).accroche || null, ce_qui_est_dit: (p.script || {}).dit || p.dit || null, appel: (p.script || {}).cta || null, duree_s: p.duree }))),
    'Rends les textes de chaque pub (n), pour les quatre réseaux.'
  ].join('\n\n');
  const r = await X.appel(db, c, { usage: 'ecrire', system, prompt, outil: OUTIL, maxTokens: 3200 });
  const vrais = prixVrais(b);
  const rendus = X.tableau(r.s.pubs);
  const nouveaux = {};
  aEcrire.forEach((p) => { nouveaux[p.cle] = Object.assign(textesDe(rendus.find((x) => Number(x && x.n) === p.n), p, vrais), { le: iso(), n: p.n }); });
  b = await changer(db, b.id, (ru) => {
    // on ne garde que les textes des pubs qui existent encore
    const vivantes = new Set(pubs.map((p) => p.cle));
    Object.keys(ru.textes).forEach((k) => { if (!vivantes.has(k)) delete ru.textes[k]; });
    Object.assign(ru.textes, nouveaux);
    ru.cout = Math.round(((Number(ru.cout) || 0) + r.cout) * 10000) / 10000;
    return ru;
  });
  return { b, cout: r.cout, ecrites: aEcrire.length };
}
// Louis réécrit un texte : mêmes vérifications que pour Yann
async function corriger(db, b, cle, reseau, e) {
  if (!RESEAUX[reseau]) throw new Error('réseau inconnu');
  const vrais = prixVrais(b);
  e = X.obj(e);
  let trouve = false;
  b = await changer(db, b.id, (r) => {
    const t = r.textes[String(cle)];
    if (!t) return null;
    trouve = true;
    const l = LIM[reseau];
    if (reseau === 'youtube') {
      const titre = texteSur(e.titre, l.titre, vrais), description = texteSur(e.description, l.description, vrais);
      t.youtube = { titre: titre || t.youtube.titre, description: description || t.youtube.description, tags: e.tags !== undefined ? tags(e.tags, l.tags[1], []) : t.youtube.tags };
    } else {
      const texte = texteSur(e.texte, l.texte, vrais);
      t[reseau] = { texte: texte || t[reseau].texte, hashtags: e.hashtags !== undefined ? tags(e.hashtags, l.tags[1], []) : t[reseau].hashtags };
    }
    t.corrige_le = iso();
    return r;
  });
  if (!trouve) throw new Error('cette pub n\'a pas encore de textes');
  return b;
}

// Le lien de la boutique, marqué pour que ses visites soient comptées au bon réseau
function lienMarque(url, reseau, pub) {
  if (!url) return null;
  return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'utm_source=' + reseau + '&utm_medium=social' + (pub ? '&utm_campaign=pub-' + pub : '');
}
// Ce qui part vraiment sur chaque réseau (le texte, ses mots-dièse, et le lien là où il se clique)
function composer(t, reseau, url, n) {
  const x = X.obj(t)[reseau] || {};
  const dieses = X.tableau(x.hashtags || x.tags).map((h) => '#' + h).join(' ');
  if (reseau === 'youtube') return { titre: x.titre || '', description: [x.description, lienMarque(url, 'youtube', n), X.tableau(x.tags).slice(0, 3).map((h) => '#' + h).join(' ')].filter(Boolean).join('\n\n'), tags: X.tableau(x.tags) };
  if (reseau === 'facebook') return { titre: court(String(x.texte || '').split(/(?<=[.!?])\s/)[0] || '', 80), texte: [x.texte, lienMarque(url, 'facebook', n), dieses].filter(Boolean).join('\n\n') };
  return { texte: [x.texte, dieses].filter(Boolean).join('\n\n') };
}

/* ── 2. le calendrier ── */
// l'écart, en millisecondes, entre l'heure locale d'un fuseau et l'heure universelle à l'instant t
function decalage(fuseau, t) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t));
  const g = (k) => Number((p.find((x) => x.type === k) || {}).value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - Math.floor(t / 1000) * 1000;
}
// l'instant d'une heure locale : le jour j après aujourd'hui, à h heures, dans le fuseau (heure d'été comprise)
function instantLocal(fuseau, j, h, depuis) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(depuis));
  const g = (k) => Number((p.find((x) => x.type === k) || {}).value);
  const brut = Date.UTC(g('year'), g('month') - 1, g('day') + j, h, 0, 0);
  let t = brut - decalage(fuseau, brut);
  const d2 = decalage(fuseau, t);
  if (brut - d2 !== t) t = brut - d2;
  return t;
}
// les prochains créneaux libres : un par jour à l'heure de la boutique, jamais deux publications le même jour
function creneaux(b, combien, depuis) {
  const r = reglageDe(b), t0 = depuis || Date.now();
  const pris = postsDe(b).filter((p) => ['programmee', 'envoi'].indexOf(p.etat) >= 0).map((p) => Date.parse(p.prevu_le));
  const out = [];
  for (let j = 0; j < HORIZON_JOURS && out.length < combien; j++) {
    const t = instantLocal(r.fuseau, j, r.heure, t0);
    if (t < t0 + 20 * 60000) continue;
    if (pris.concat(out).some((x) => Math.abs(x - t) < 20 * 3600000)) continue;
    out.push(t);
  }
  return out;
}
// un réseau est « pris » pour une pub quand elle y est déjà sortie, ou qu'elle y est programmée
function reseauxPris(b, cle) {
  const pris = new Set();
  postsDe(b).filter((p) => p.cle === cle).forEach((p) => X.tableau(p.reseaux).forEach((rs) => {
    if (['programmee', 'envoi'].indexOf(p.etat) >= 0 || (X.obj(p.resultats)[rs] || {}).ok) pris.add(rs);
  }));
  return pris;
}
const libresDe = (b, cle) => { const pris = reseauxPris(b, cle); return reglageDe(b).plateformes.filter((rs) => !pris.has(rs)); };
// ce que Yann propose : chaque pub pas encore sortie, à son créneau
function proposer(b, depuis) {
  const pubs = pubsMontees(b).filter((p) => libresDe(b, p.cle).length);
  const t = creneaux(b, pubs.length, depuis);
  return pubs.slice(0, t.length).map((p, k) => ({ cle: p.cle, n: p.n, reseaux: libresDe(b, p.cle), prevu_le: new Date(t[k]).toISOString() }));
}

/* ── 3. la publication ── */
const refus = (erreur, code) => ({ code: code || 400, erreur });
// ce qui manque avant de pouvoir programmer (le même contrôle sert à la page et à l'envoi)
function manques(c, b) {
  const r = reglageDe(b), m = [], sv = serviceDe(c, b);
  if (!connecte(c)) m.push('Branche WoopSocial ou upload-post (Réglages du Comptoir) : c\'est lui qui publie sur tes comptes.');
  else if (!branche(c, sv)) m.push('Branche ' + SERVICES[sv] + ' (Réglages du Comptoir), ou fais publier cette boutique par ' + SERVICES[sv === 'woopsocial' ? 'uploadpost' : 'woopsocial'] + '.');
  if (sv === 'woopsocial') {
    const p = projetWoop(c, r.projet);
    if (!p) m.push('Choisis le profil WoopSocial de cette boutique.');
    if (!r.plateformes.length) m.push(p && !reliesDans(c, r.projet).length ? 'Relie au moins un compte (TikTok, Instagram, YouTube ou Facebook) à ce profil WoopSocial.' : 'Choisis au moins un réseau.');
    // chaque réseau coché a son compte relié (sinon WoopSocial refuserait l'envoi entier)
    if (p) r.plateformes.forEach((rs) => {
      if (compteDe(c, b, rs)) return;
      const tous = X.tableau(X.obj(p.comptes)[rs]).filter(Boolean);
      m.push(tous.filter((a) => a.relie).length > 1 ? 'Choisis lequel de tes comptes ' + COURTS[rs] + ' publie pour cette boutique.'
        : tous.length ? 'Ton compte ' + COURTS[rs] + ' n\'est plus relié à WoopSocial : relie-le de nouveau, ou décoche ' + COURTS[rs] + '.'
        : 'Relie ton compte ' + COURTS[rs] + ' à WoopSocial, ou décoche ' + COURTS[rs] + '.');
    });
  } else {
    if (!r.profil) m.push('Choisis le profil upload-post de cette boutique.');
    if (!r.plateformes.length) m.push('Choisis au moins un réseau.');
    if (r.plateformes.indexOf('facebook') >= 0 && !r.page_facebook) m.push('Choisis la Page Facebook où publier.');
  }
  if (b.statut !== 'en_ligne') m.push('Mets la boutique en ligne : une pub mène à une page qui répond.');
  if (!pubsMontees(b).length) m.push('Aucune pub montée : passe par l\'onglet Vidéos.');
  return m;
}
async function programmer(db, c, b, demande) {
  demande = X.obj(demande);
  const m = manques(c, b);
  if (m.length) return refus(m[0]);
  if (pubsMontees(b).some((p) => !X.obj((b.reseaux || {}).textes)[p.cle])) b = (await ecrire(db, c, b)).b;
  const pubs = pubsMontees(b), maintenant = Date.now();
  let voulus;
  if (demande.tout === true) voulus = proposer(b);
  else {
    voulus = X.tableau(demande.posts).slice(0, ATTENTE_MAX).map((x) => {
      const pub = pubs.find((p) => p.cle === String((x || {}).cle || ''));
      if (!pub) return null;
      const libres = libresDe(b, pub.cle);
      const rs = x.reseaux === undefined ? libres : ORDRE.filter((k) => X.tableau(x.reseaux).indexOf(k) >= 0 && libres.indexOf(k) >= 0);
      const t = x.maintenant === true ? maintenant + 60000 : Date.parse(String(x.prevu_le || ''));
      return { cle: pub.cle, n: pub.n, reseaux: rs, prevu: t };
    });
    if (voulus.some((x) => !x)) return refus('Cette pub n\'existe plus : recharge la page.');
    if (voulus.some((x) => !x.reseaux.length)) return refus('Cette pub est déjà sortie, ou déjà programmée, sur ces réseaux.');
    if (voulus.some((x) => !(x.prevu > maintenant + 30000) || x.prevu > maintenant + HORIZON_JOURS * 86400000)) return refus('La date doit être dans le futur, à ' + HORIZON_JOURS + ' jours au plus.');
    voulus = voulus.map((x) => Object.assign(x, { prevu_le: new Date(x.prevu).toISOString() }));
  }
  if (!voulus.length) return refus('Toutes les pubs montées sont déjà sorties ou programmées. Demande une nouvelle série à Kenza (onglet Vidéos).');
  const crees = [];
  b = await changer(db, b.id, (r) => {
    const attente = r.posts.filter((p) => p.etat === 'programmee').length;
    voulus.slice(0, Math.max(0, ATTENTE_MAX - attente)).forEach((x) => {
      // relu sous verrou : deux clics ne programment pas deux fois la même pub sur le même réseau
      const pris = new Set();
      r.posts.filter((p) => p.cle === x.cle).forEach((p) => X.tableau(p.reseaux).forEach((rs) => { if (['programmee', 'envoi'].indexOf(p.etat) >= 0 || (X.obj(p.resultats)[rs] || {}).ok) pris.add(rs); }));
      const rs = x.reseaux.filter((k) => !pris.has(k));
      if (!rs.length) return;
      // (la publication garde le nom, l'angle et l'accroche de sa pub : le bilan reste lisible quand la série a changé)
      const pub = pubs.find((p) => p.cle === x.cle) || {};
      const post = { id: crypto.randomBytes(4).toString('hex'), cle: x.cle, pub: x.n, nom: pub.nom || 'Pub ' + x.n, angle: pub.angle || null, accroche: (pub.script || {}).accroche || null, reseaux: rs, prevu_le: x.prevu_le, etat: 'programmee', cree_le: iso(), par: demande.auto ? 'yann' : 'louis', essais: 0, resultats: {}, stats: {}, releves: 0 };
      r.posts.push(post); crees.push(post);
    });
    return r;
  });
  if (!crees.length) return refus('Rien de nouveau à programmer : ' + ATTENTE_MAX + ' publications au plus en attente, et jamais deux fois la même pub sur le même réseau.');
  return { code: 200, b, crees };
}
async function annuler(db, b, postId) {
  let fait = false;
  b = await changer(db, b.id, (r) => {
    const p = r.posts.find((x) => x.id === String(postId) && x.etat === 'programmee');
    if (!p) return null;
    p.etat = 'annulee'; p.erreur = 'Annulée par Louis.'; p.annulee_par = 'louis'; p.fini_le = iso(); fait = true;
    return r;
  });
  if (!fait) throw new Error('Cette publication n\'est plus en attente (elle est partie, ou déjà annulée).');
  return b;
}
// le formulaire d'un envoi : un texte par réseau, les déclarations que les réseaux demandent
function formulaire(b, post, pub, textes, urlVideo, urlBoutique, requete) {
  const r = reglageDe(b), f = new FormData();
  f.append('user', r.profil);
  post.reseaux.forEach((p) => f.append('platform[]', p));
  f.append('video', urlVideo);
  f.append('async_upload', 'true');
  f.append('request_id', requete);
  f.append('external_id', 'comptoir-' + b.id + '-' + post.id);
  const yt = composer(textes, 'youtube', urlBoutique, pub.n), tk = composer(textes, 'tiktok', urlBoutique, pub.n), ig = composer(textes, 'instagram', urlBoutique, pub.n), fb = composer(textes, 'facebook', urlBoutique, pub.n);
  // (le titre par défaut est exigé par YouTube ; chaque réseau a ensuite son propre texte)
  f.append('title', court(yt.titre || tk.texte || pub.nom, 95));
  if (post.reseaux.indexOf('tiktok') >= 0) {
    f.append('tiktok_title', coupe(tk.texte, 2100));
    f.append('brand_organic_toggle', 'true');         // TikTok : « je fais la promotion de ma propre marque »
    if (r.etiquette_ia) f.append('is_aigc', 'true');
  }
  if (post.reseaux.indexOf('instagram') >= 0) {
    f.append('instagram_description', coupe(ig.texte, 2100));
    f.append('media_type', 'REELS');
    f.append('share_to_feed', 'true');
    if (r.etiquette_ia) f.append('is_ai_generated', 'true');
  }
  if (post.reseaux.indexOf('youtube') >= 0) {
    f.append('youtube_title', court(yt.titre, 95));
    f.append('youtube_description', coupe(yt.description, 4500));
    yt.tags.forEach((t) => f.append('tags[]', t));
    f.append('privacyStatus', 'public');
    f.append('selfDeclaredMadeForKids', 'false');
    if (r.etiquette_ia) f.append('containsSyntheticMedia', 'true');
  }
  if (post.reseaux.indexOf('facebook') >= 0) {
    f.append('facebook_page_id', r.page_facebook.id);
    f.append('facebook_media_type', 'REELS');
    f.append('facebook_title', fb.titre || court(pub.nom, 80));
    f.append('facebook_description', coupe(fb.texte, 2100));
    if (r.etiquette_ia) f.append('facebook_is_ai_generated', 'true');
  }
  return f;
}
// une publication arrivée à son heure part ; rien ne part deux fois (l'état passe à « envoi » sous verrou d'abord)
async function envoyer(db, c, b, postId, ctx) {
  let post = null, raison = null;
  b = await changer(db, b.id, (r, frais) => {
    const p = r.posts.find((x) => x.id === postId && x.etat === 'programmee');
    if (!p) return null;
    const pub = pubsMontees(frais).find((x) => x.cle === p.cle);
    const m = manques(c, frais).filter((x) => !/Aucune pub montée/.test(x));
    if (!pub) raison = 'La vidéo de cette pub a été remplacée par une nouvelle série.';
    else if (m.length) raison = m[0];
    else if (!r.textes[p.cle]) raison = 'Les textes de cette pub ont disparu : réécris-les puis reprogramme.';
    // (WoopSocial : chaque réseau de la publication a encore son compte relié, sinon il refuserait l'envoi entier)
    const sv = serviceDe(c, frais), sans = !raison && sv === 'woopsocial' ? p.reseaux.filter((rs) => !compteDe(c, frais, rs)) : [];
    if (sans.length) raison = 'Plus de compte ' + COURTS[sans[0]] + ' relié à WoopSocial pour cette boutique : relie-le, puis reprogramme.';
    if (raison) { p.etat = 'annulee'; p.erreur = raison; p.fini_le = iso(); return r; }
    p.etat = 'envoi'; p.envoye_le = iso(); p.essais = (p.essais || 0) + 1;
    p.requete = 'cpt-' + frais.id + '-' + p.id + '-' + p.essais;
    // le service est noté sur la publication : c'est lui qui la suivra et relèvera ses chiffres, même si la boutique
    // change de service ensuite
    p.service = sv;
    if (sv === 'woopsocial') {
      // les comptes visés à cet instant ; la vidéo déjà importée par un essai d'avant (même projet) resservira
      const rg = reglageDe(frais), avant = X.obj(p.woop);
      p.woop = { projet: rg.projet, comptes: Object.fromEntries(p.reseaux.map((rs) => [rs, compteDe(c, frais, rs).id])), media: avant.projet === rg.projet && avant.media ? avant.media : null };
      delete p.note;
    } else delete p.woop;
    post = JSON.parse(JSON.stringify(p));
    return r;
  });
  if (!post) return { b, parti: false, raison };
  if (post.service === 'woopsocial') return { b: await envoyerWoop(db, c, b, post, ctx), parti: true };
  try {
    const pub = pubsMontees(b).find((x) => x.cle === post.cle);
    const liens = await IM.liens([pub.video], 24 * 3600);
    if (!liens[pub.video]) throw new Error('le fichier de la vidéo est introuvable dans le stockage');
    const f = formulaire(b, post, pub, (b.reseaux.textes || {})[post.cle], liens[pub.video], ctx && ctx.url, post.requete);
    await UP.appel(UP.cle(c), 'POST', '/upload', null, f, { 'Idempotency-Key': post.requete });
  } catch (e) {
    // refus net d'upload-post (clé, profil, quota) : la publication s'arrête avec la raison ; une panne de réseau : on
    // suivra la demande, upload-post l'a peut-être reçue
    const net = e && e.statut && e.statut >= 400 && e.statut < 500;
    if (net) b = await changer(db, b.id, (r) => { const p = r.posts.find((x) => x.id === postId); if (p && p.etat === 'envoi') { p.etat = 'erreur'; p.erreur = lisible(e); p.fini_le = iso(); } return r; });
    else b = await changer(db, b.id, (r) => { const p = r.posts.find((x) => x.id === postId); if (p && p.etat === 'envoi') p.note = 'Envoi incertain (' + court(e.message, 80) + ') : la tour vérifie.'; return r; });
  }
  return { b, parti: true };
}
// Ce que WoopSocial reçoit : la vidéo (son média), un texte par réseau, et ce que chaque réseau demande. TikTok : une
// pub de boutique est « contenu de ma marque », publique, avec les réactions que le compte autorise. Reels sur
// Instagram et Facebook, Short public sur YouTube. L'étiquette « fait avec l'IA » n'existe, dans cette API, que pour
// TikTok et Instagram.
function corpsWoop(b, post, pub, textes, media, urlBoutique, tk) {
  const r = reglageDe(b), m = [{ type: 'MEDIA_LIBRARY', mediaId: media }];
  const de = (rs) => composer(textes, rs, urlBoutique, pub.n);
  const contenu = (texte) => [{ text: texte, media: m }];
  const cibles = post.reseaux.map((rs) => {
    const base = { platform: WO.PLATEFORMES[rs], socialAccountId: post.woop.comptes[rs] };
    if (rs === 'tiktok') return Object.assign(base, { contentOverride: contenu(coupe(de(rs).texte, 2100)), postType: 'VIDEO', privacyLevel: 'PUBLIC_TO_EVERYONE',
      allowComment: !!(tk && tk.commentaires), allowDuet: !!(tk && tk.duos), allowStitch: !!(tk && tk.collages),
      isYourBrand: true, isBrandedContent: false, autoAddMusic: false, isAiGeneratedContent: r.etiquette_ia });
    if (rs === 'instagram') return Object.assign(base, { contentOverride: contenu(coupe(de(rs).texte, 2100)), postType: 'REEL', isAiGeneratedContent: r.etiquette_ia });
    if (rs === 'youtube') {
      const yt = de(rs);
      return Object.assign(base, { contentOverride: contenu(coupe(yt.description, 4500)), title: court(yt.titre || pub.nom, 95), privacy: 'public', madeForKids: false }, yt.tags.length ? { tags: yt.tags } : {});
    }
    return Object.assign(base, { contentOverride: contenu(coupe(de(rs).texte, 2100)), postType: 'REEL' });
  });
  // (le média part de la bibliothèque de WoopSocial une fois la publication sortie partout : elle ne grossit pas)
  return { content: contenu(cibles[0].contentOverride[0].text), schedule: { type: 'PUBLISH_NOW' }, socialAccounts: cibles, autoDeleteMediaAfterPublish: true };
}
// L'envoi par WoopSocial, en deux temps : il va chercher la vidéo (le média), puis la publication est créée. Tant que
// la création n'a pas été demandée, rien n'est parti : un accroc remet l'envoi au prochain passage (trois essais).
// Une fois la création demandée, une réponse perdue ne se rejoue jamais à l'aveugle : « suivre » cherche d'abord la
// publication chez WoopSocial.
async function envoyerWoop(db, c, b, post, ctx) {
  // (on n'écrit que sur CET essai : si un autre a pris la suite entre-temps, ce passage s'efface)
  let note = false;
  const noter = async (f) => { note = false; b = (await changer(db, b.id, (r) => { const p = r.posts.find((x) => x.id === post.id); if (!p || p.etat !== 'envoi' || p.requete !== post.requete) return null; f(p); note = true; return r; })) || b; return b; };
  const arreter = (msg) => noter((p) => { p.etat = 'erreur'; p.erreur = msg; p.fini_le = iso(); delete p.note; });
  const reporter = (e) => noter((p) => {
    if ((p.essais || 0) >= ESSAIS_MAX) { p.etat = 'erreur'; p.erreur = 'L\'envoi n\'a pas pu partir (' + court(e.message, 120) + ').'; p.fini_le = iso(); delete p.note; }
    else { p.etat = 'programmee'; p.note = 'Envoi remis au prochain passage (' + court(e.message, 80) + ').'; }
  });
  // un refus net de WoopSocial (pas un « trop de demandes à la fois » ni un délai : ceux-là, rien n'a été fait, on recommencera)
  const net = (e) => !!(e && e.woop && e.statut >= 400 && e.statut < 500 && [408, 425, 429].indexOf(e.statut) < 0);
  let k, corps, importe = null;
  try {
    k = WO.cle(c);
    const pub = pubsMontees(b).find((x) => x.cle === post.cle);
    // TikTok demande de relire, avant chaque publication, ce que le compte autorise à cet instant
    const tk = post.reseaux.indexOf('tiktok') >= 0 ? await WO.entreesTikTok(k, post.woop.comptes.tiktok) : null;
    if (tk && tk.confidentialites.indexOf('PUBLIC_TO_EVERYONE') < 0) return arreter('Ton compte TikTok est privé : une pub de marque doit être publique. Passe le compte en public, puis reprogramme.');
    if (tk && tk.duree_max && pub.duree && pub.duree > tk.duree_max) return arreter('Cette pub dure ' + Math.round(pub.duree) + ' secondes : ton compte TikTok en accepte ' + tk.duree_max + ' au plus. Décoche TikTok pour cette pub, ou demande une pub plus courte à Kenza.');
    let media = post.woop.media;
    if (!media) {
      const liens = await IM.liens([pub.video], 24 * 3600);
      if (!liens[pub.video]) throw new Error('le fichier de la vidéo est introuvable dans le stockage');
      media = await WO.importer(k, post.woop.projet, liens[pub.video]);
    }
    importe = media;
    corps = corpsWoop(b, post, pub, (b.reseaux.textes || {})[post.cle], media, ctx && ctx.url, tk);
    // le média et l'empreinte du texte sont notés AVANT de demander la création : c'est à eux qu'on la reconnaîtra
    await noter((p) => { p.woop = Object.assign({}, p.woop, { media, empreinte: WO.empreinte(corps.socialAccounts[0].contentOverride[0].text) }); });
    if (!note) return b;
  } catch (e) {
    if (e && e.cle) return arreter(e.message);
    return net(e) ? arreter(lisible(e)) : reporter(e);
  }
  try {
    const d = await WO.publier(k, corps);
    await noter((p) => { p.woop = Object.assign({}, p.woop, { post: String(d.id) }); });
  } catch (e) {
    if (net(e)) {
      // refusée net : aucune publication n'utilise la vidéo importée, elle est rangée (la bibliothèque ne grossit pas)
      await WO.rangerMedia(k, importe).catch(() => null);
      return arreter(lisible(e));
    }
    // encore « trop de demandes à la fois » après plusieurs attentes : WoopSocial n'a rien créé, l'envoi est remis
    if (e && e.woop && e.statut === 429) return reporter(e);
    await noter((p) => { p.note = 'Envoi incertain (' + court(e.message, 80) + ') : la tour vérifie.'; });
  }
  return b;
}
// les refus de WoopSocial, dits simplement
function lisibleWoop(e) {
  const code = String(e.code || ''), msg = String(e.message || '');
  if (e.statut === 401 || e.statut === 403) return 'WoopSocial refuse ta clé : recolle-la dans les Réglages du Comptoir.';
  if (code === 'SOCIAL_ACCOUNT_NOT_CONNECTED') return 'Un de tes comptes n\'est plus relié à WoopSocial : relie-le de nouveau (onglet Réseaux), puis reprogramme.';
  if (code === 'INVALID_SOCIAL_ACCOUNT_ID' || code === 'SOCIAL_ACCOUNTS_MUST_BELONG_TO_SAME_PROJECT' || e.statut === 404) return 'WoopSocial ne connaît plus un des comptes choisis : clique « Actualiser » dans l\'onglet Réseaux, puis reprogramme.';
  if (code === 'INVALID_MEDIA_ID') return 'WoopSocial n\'a plus la vidéo de cet envoi. Vérifie sur tes réseaux que la pub n\'est pas déjà sortie, puis reprogramme.';
  const champs = X.tableau(e.validations).slice(0, 3).map((v) => (v.chemin ? v.chemin + ' : ' : '') + v.message).join(' ; ');
  if (champs) return 'WoopSocial refuse cette publication : ' + court(champs, 300);
  if (e.statut === 402 || /credit|plan|quota|limit/i.test(code + ' ' + msg)) return 'WoopSocial dit que ton offre ne le permet pas (' + court(msg, 120) + ').';
  return 'WoopSocial a refusé : ' + court(msg, 160);
}
// les refus d'upload-post, dits simplement
function lisible(e) {
  const code = String((e && e.code) || ''), msg = String((e && e.message) || '');
  if (e && e.cle) return msg;
  if (e && e.woop) return lisibleWoop(e);
  if (e && (e.statut === 401 || e.statut === 403)) return 'upload-post refuse ta clé : recolle-la dans les Réglages du Comptoir.';
  if (code === 'tiktok_privacy_unavailable') return 'Ton compte TikTok est privé : une pub de marque doit être publique. Passe le compte en public, puis reprogramme.';
  if (code === 'commercial_disclosure_privacy_conflict') return 'TikTok refuse une pub de marque en privé : passe le compte en public, puis reprogramme.';
  if (code === 'reached_active_user_cap') return 'TikTok a atteint son plafond du jour pour ce compte : reprogramme demain.';
  if (/limit|quota|plan/i.test(code + ' ' + msg)) return 'upload-post dit que ton forfait est au bout pour ce mois (' + court(msg, 120) + ').';
  return 'upload-post a refusé : ' + court(msg, 160);
}
// où en est un envoi : les liens des publications sorties, les raisons des refus
async function suivre(db, c, b, postId) {
  const post = postsDe(b).find((x) => x.id === postId && x.etat === 'envoi');
  if (!post || !post.requete) return { b, fini: false };
  if (post.service === 'woopsocial') return suivreWoop(db, c, b, post);
  let s;
  try { s = await UP.suivre(c, post.requete); }
  catch (e) { if (e && (e.cle || e.statut === 401 || e.statut === 403)) s = { fini: true, resultats: {}, message: lisible(e), refus: true }; else return { b, fini: false }; }
  const vieux = Date.now() - Date.parse(post.envoye_le) > ENVOI_MAX_MIN * 60000;
  // upload-post ne connaît pas la demande (réponse 404, ou statut « not_found ») : l'envoi n'est pas arrivé. On attend
  // trois minutes (il vient peut-être de partir), puis la tour renvoie une fois, puis on arrête avec la raison.
  const perdu = !!s.perdu || s.statut === 'not_found';
  if (perdu && Date.now() - Date.parse(post.envoye_le) < 3 * 60000) return { b, fini: false };
  if (perdu && (post.essais || 0) < 2) {
    b = await changer(db, b.id, (r) => { const p = r.posts.find((x) => x.id === postId && x.etat === 'envoi'); if (p) { p.etat = 'programmee'; p.note = 'Premier envoi perdu en route : la tour recommence.'; } return r; });
    return { b, fini: false, renvoi: true };
  }
  if (!s.fini && !vieux) return { b, fini: false };
  b = await changer(db, b.id, (r) => {
    const p = r.posts.find((x) => x.id === postId && x.etat === 'envoi');
    if (!p) return null;
    const res = {};
    p.reseaux.forEach((rs) => {
      const x = X.obj(s.resultats)[rs];
      res[rs] = x ? { ok: !!x.ok, lien: x.ok ? X.lienSur(x.lien) : null, message: x.ok ? null : court(x.message || 'refusé par ' + COURTS[rs], 200) }
        : { ok: false, lien: null, message: s.refus ? s.message : vieux && !s.fini ? 'upload-post n\'a pas répondu en ' + ENVOI_MAX_MIN + ' minutes' : perdu ? 'l\'envoi n\'est jamais arrivé chez upload-post' : court(s.message || 'pas de réponse pour ce réseau', 200) };
    });
    const ok = Object.values(res).filter((x) => x.ok).length;
    p.resultats = res;
    p.etat = ok === p.reseaux.length ? 'publiee' : ok ? 'partielle' : 'erreur';
    p.erreur = ok === p.reseaux.length ? null : Object.entries(res).filter(([, x]) => !x.ok).map(([rs, x]) => COURTS[rs] + ' : ' + x.message).join(' ; ');
    p.fini_le = iso(); if (ok) p.publie_le = iso();
    delete p.note;
    return r;
  });
  return { b, fini: true };
}
// Le suivi d'un envoi parti par WoopSocial : chaque réseau dit où il en est (pas commencé, en cours, publié, refusé).
// Sans identifiant de publication (la réponse de la création s'est perdue), on la cherche d'abord chez lui.
async function suivreWoop(db, c, b, post) {
  const w = X.obj(post.woop), age = Date.now() - Date.parse(post.envoye_le), vieux = age > ENVOI_MAX_MIN * 60000;
  let k = null;
  const noter = async (f) => { b = (await changer(db, b.id, (r) => { const p = r.posts.find((x) => x.id === post.id && x.etat === 'envoi'); if (!p) return null; f(p); return r; })) || b; return b; };
  // la publication est finie : ce que chaque réseau a rendu (un message commun quand aucun n'a rien pu dire)
  const finir = async (et, commun, jamaisPartie) => {
    // WoopSocial ne range la vidéo que si tout est sorti. Refusée quelque part, ou jamais créée : la tour la range,
    // sauf si un réseau attend encore de sortir (il en a besoin).
    const etats = post.reseaux.map((rs) => (X.obj(et)[rs] || {}).etat);
    if (k && w.media && (jamaisPartie || (et && etats.indexOf('attente') < 0 && etats.some((x) => x !== 'publie')))) await WO.rangerMedia(k, w.media).catch(() => null);
    await noter((p) => {
      const res = {};
      p.reseaux.forEach((rs) => {
        const x = X.obj(et)[rs] || {};
        res[rs] = x.etat === 'publie' ? { ok: true, lien: X.lienSur(x.lien), message: null }
          : { ok: false, lien: null, message: commun || (x.etat === 'echec' ? court(x.message || 'refusé par ' + COURTS[rs], 200) : x.etat === 'attente' ? 'WoopSocial n\'a pas fini en ' + ENVOI_MAX_MIN + ' minutes' : 'WoopSocial n\'a pas créé cette publication pour ce compte') };
      });
      const ok = Object.values(res).filter((x) => x.ok).length;
      p.resultats = res;
      p.etat = ok === p.reseaux.length ? 'publiee' : ok ? 'partielle' : 'erreur';
      p.erreur = ok === p.reseaux.length ? null : commun || Object.entries(res).filter(([, x]) => !x.ok).map(([rs, x]) => COURTS[rs] + ' : ' + x.message).join(' ; ');
      p.fini_le = iso(); if (ok) p.publie_le = iso();
      delete p.note;
    });
    return { b, fini: true };
  };
  const refuse = (e) => !!(e && (e.cle || e.statut === 401 || e.statut === 403));
  // La clé ne passe plus pendant qu'une publication est en route : elle est peut-être sortie quand même. On garde la
  // publication en route (avec la raison) le temps que Louis recolle sa clé ; passé le délai, on s'arrête en le
  // prévenant de vérifier avant de reprogrammer.
  const sansCle = async (e) => {
    if (vieux) return finir(null, lisible(e) + ' Vérifie sur tes réseaux que la pub n\'est pas déjà sortie avant de reprogrammer.');
    await noter((p) => { p.note = lisible(e); });
    return { b, fini: false };
  };
  try { k = WO.cle(c); } catch (e) { return sansCle(e); }
  let id = w.post || null;
  if (!id) {
    // on attend que le passage qui envoyait soit forcément terminé, puis on cherche
    if (age < ATTENTE_WOOP_MIN * 60000) return { b, fini: false };
    let t = { id: null };
    // (sans média noté, la création n'a jamais été demandée : il n'y a rien à chercher)
    if (w.media && w.empreinte) {
      // (les publications que la tour suit déjà pour cette boutique ne sont pas celle qu'on cherche)
      const sauf = postsDe(b).map((x) => X.obj(x.woop).post).filter(Boolean);
      try { t = await WO.retrouver(k, { projet: w.projet, compte: w.comptes[post.reseaux[0]], media: w.media, empreinte: w.empreinte, depuis: post.envoye_le, sauf }); }
      catch (e) { if (refuse(e)) return sansCle(e); t = { inconnu: true }; }
    }
    if (t.id) { id = t.id; await noter((p) => { p.woop = Object.assign({}, p.woop, { post: t.id }); delete p.note; }); }
    else if (t.inconnu) {
      // on ne sait pas : on ne renvoie rien à l'aveugle (deux fois la même pub sur un compte, c'est pire qu'un jour de retard)
      if (!vieux) return { b, fini: false };
      return finir(null, 'WoopSocial ne dit pas si cet envoi est arrivé. Vérifie sur tes réseaux que la pub n\'est pas déjà sortie avant de reprogrammer.');
    } else if ((post.essais || 0) < 2) {
      await noter((p) => { p.etat = 'programmee'; p.note = 'Premier envoi perdu en route : la tour recommence.'; });
      return { b, fini: false, renvoi: true };
    } else return finir(null, 'L\'envoi n\'est jamais arrivé chez WoopSocial.', true);
  }
  let d = null;
  try { d = await WO.lire(k, id); }
  catch (e) {
    if (refuse(e)) return sansCle(e);
    if (e && e.statut === 404) return finir(null, 'WoopSocial ne connaît plus cette publication.');
    if (!vieux) return { b, fini: false };
  }
  const et = d ? WO.etats(d, w.comptes) : {};
  if (!vieux && post.reseaux.some((rs) => !et[rs] || et[rs].etat === 'attente')) return { b, fini: false };
  // (sans réponse, on ne sait pas où en sont les réseaux : la vidéo n'est pas rangée)
  return finir(d ? et : null, d ? null : 'WoopSocial n\'a pas répondu en ' + ENVOI_MAX_MIN + ' minutes. Vérifie sur tes réseaux que la pub n\'est pas déjà sortie avant de reprogrammer.');
}

/* ── 4. les chiffres ── */
const releveDu = (p) => {
  if (!p.publie_le || (p.releves || 0) >= RELEVES_H.length) return false;
  return Date.now() >= Date.parse(p.publie_le) + RELEVES_H[p.releves || 0] * 3600000;
};
const nb = (x) => (x == null || !Number.isFinite(Number(x)) ? null : Math.max(0, Math.round(Number(x))));
function lireMesures(m) {
  m = X.obj(m);
  const premier = (...ks) => { for (const k of ks) { const v = nb(m[k]); if (v != null) return v; } return null; };
  return { vues: premier('views', 'video_views', 'plays', 'impressions', 'reach'), likes: premier('likes', 'like_count', 'reactions'), commentaires: premier('comments', 'comment_count'), partages: premier('shares', 'share_count'), enregistrements: premier('saves', 'saved', 'favorites') };
}
async function relever(db, c, b, postId) {
  const post = postsDe(b).find((x) => x.id === postId);
  if (!post || !post.requete) return b;
  if (post.service === 'woopsocial') return releverWoop(db, c, b, post);
  let d = null;
  try { d = await UP.appel(UP.cle(c), 'GET', '/uploadposts/post-analytics/' + encodeURIComponent(post.requete)); } catch (e) { d = null; }
  return changer(db, b.id, (r) => {
    const p = r.posts.find((x) => x.id === postId);
    if (!p) return null;
    p.releves = (p.releves || 0) + 1; p.releve_le = iso();
    const pf = X.obj(d && d.platforms);
    p.reseaux.forEach((rs) => {
      const x = X.obj(pf[rs]);
      if (!x.post_metrics || typeof x.post_metrics !== 'object') return;
      const mes = lireMesures(x.post_metrics);
      // un réseau qui ne rend aucun chiffre cette fois ne remet pas à zéro ceux d'avant
      if (Object.values(mes).every((v) => v == null)) return;
      p.stats = Object.assign({}, p.stats, { [rs]: Object.assign({}, mes, { le: iso() }) });
      if (!(X.obj(p.resultats)[rs] || {}).lien && X.lienSur(x.post_url) && (X.obj(p.resultats)[rs] || {}).ok) p.resultats[rs].lien = X.lienSur(x.post_url);
    });
    return r;
  });
}
// WoopSocial rend les chiffres avec la publication elle-même (il les relève environ une fois par jour). Un réseau
// donné pour perdu qui est sorti depuis est rattrapé ici : la pub ne sera pas reprogrammée dessus une seconde fois.
async function releverWoop(db, c, b, post) {
  const w = X.obj(post.woop);
  let et = null;
  if (w.post) { try { et = WO.etats(await WO.lire(WO.cle(c), w.post), w.comptes); } catch (e) { et = null; } }
  return changer(db, b.id, (r) => {
    const p = r.posts.find((x) => x.id === post.id);
    if (!p) return null;
    p.releves = (p.releves || 0) + 1; p.releve_le = iso();
    p.reseaux.forEach((rs) => {
      const x = X.obj(et)[rs];
      if (!x) return;
      const avant = X.obj(p.resultats)[rs] || {};
      if (x.etat === 'publie' && !avant.ok) {
        p.resultats = Object.assign({}, p.resultats, { [rs]: { ok: true, lien: X.lienSur(x.lien), message: null } });
        const ok = p.reseaux.filter((y) => (X.obj(p.resultats)[y] || {}).ok);
        p.etat = ok.length === p.reseaux.length ? 'publiee' : 'partielle';
        p.erreur = ok.length === p.reseaux.length ? null : p.reseaux.filter((y) => ok.indexOf(y) < 0).map((y) => COURTS[y] + ' : ' + ((X.obj(p.resultats)[y] || {}).message || 'pas sorti')).join(' ; ');
      } else if (avant.ok && !avant.lien && X.lienSur(x.lien)) p.resultats[rs].lien = X.lienSur(x.lien);
      if (!x.mesures) return;
      const mes = lireMesures(x.mesures);
      if (Object.values(mes).every((v) => v == null)) return;
      p.stats = Object.assign({}, p.stats, { [rs]: Object.assign({}, mes, { le: iso() }) });
    });
    return r;
  });
}
// Le bilan des pubs sorties : par pub (son angle), et par réseau. Sert à la page, et à Kenza pour la série suivante.
function bilan(b) {
  const textes = X.obj((b.reseaux || {}).textes);
  const parPub = {}, parReseau = {};
  postsDe(b).filter((p) => p.publie_le).forEach((p) => {
    const cle = p.cle;
    const pp = parPub[cle] = parPub[cle] || { cle, pub: p.pub, nom: p.nom || null, angle: p.angle || null, accroche: p.accroche || null, vues: 0, likes: 0, commentaires: 0, partages: 0, sorties: 0 };
    p.reseaux.forEach((rs) => {
      if (!(X.obj(p.resultats)[rs] || {}).ok) return;
      const s = X.obj(p.stats)[rs] || {};
      const pr = parReseau[rs] = parReseau[rs] || { vues: 0, likes: 0, commentaires: 0, partages: 0, sorties: 0 };
      pp.sorties++; pr.sorties++;
      ['vues', 'likes', 'commentaires', 'partages'].forEach((k) => { pp[k] += Number(s[k]) || 0; pr[k] += Number(s[k]) || 0; });
    });
  });
  const pubs = Object.values(parPub).filter((x) => x.sorties).sort((x, y) => y.vues - x.vues);
  return { pubs, reseaux: parReseau, textes: Object.keys(textes).length, total: pubs.reduce((s, x) => ({ vues: s.vues + x.vues, likes: s.likes + x.likes, commentaires: s.commentaires + x.commentaires, partages: s.partages + x.partages }), { vues: 0, likes: 0, commentaires: 0, partages: 0 }) };
}
// l'heure où ses propres publications marchent le mieux (au moins trois sorties, sur deux heures différentes)
function meilleureHeure(b) {
  const r = reglageDe(b), parHeure = {};
  postsDe(b).filter((p) => p.publie_le).forEach((p) => {
    const vues = p.reseaux.reduce((s, rs) => s + (Number((X.obj(p.stats)[rs] || {}).vues) || 0), 0);
    if (!vues) return;
    const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: r.fuseau, hour: '2-digit', hourCycle: 'h23' }).format(new Date(p.prevu_le)));
    (parHeure[h] = parHeure[h] || []).push(vues);
  });
  const heures = Object.keys(parHeure);
  if (heures.length < 2 || heures.reduce((s, h) => s + parHeure[h].length, 0) < 3) return null;
  const moy = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const classe = heures.map((h) => ({ heure: Number(h), vues: Math.round(moy(parHeure[h])), sorties: parHeure[h].length })).sort((x, y) => y.vues - x.vues);
  return classe[0].heure !== r.heure && classe[0].vues > 1.2 * (classe.find((x) => x.heure === r.heure) || { vues: 0 }).vues ? classe[0] : null;
}
// les visites que chaque réseau a amenées à la boutique (30 jours), d'après son propre compteur
async function visites(db, b) {
  const depuis = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const jours = await db.select('hq_comptoir_stats', { eq: { boutique_id: b.id }, gte: { jour: depuis }, limit: 40 }).catch(() => []);
  const out = {};
  jours.forEach((j) => ORDRE.forEach((rs) => { const n = Number(X.obj(j.compteurs)['src:' + rs]) || 0; if (n) out[rs] = (out[rs] || 0) + n; }));
  return out;
}

/* ── ce que la page reçoit ── */
function publique(b, c, url) {
  const r = reglageDe(b), textes = X.obj((b.reseaux || {}).textes);
  const up = ((c && c.secrets) || {}).uploadpost || null, wo = ((c && c.secrets) || {}).woopsocial || null, sv = serviceDe(c, b);
  const pubs = pubsMontees(b).map((p) => {
    const t = textes[p.cle] || null;
    return { cle: p.cle, n: p.n, nom: p.nom, angle: p.angle, video: p.video, vignette: p.vignette, duree: p.duree, libres: libresDe(b, p.cle),
      textes: t ? { tiktok: t.tiktok, instagram: t.instagram, youtube: t.youtube, facebook: t.facebook, corrige_le: t.corrige_le || null } : null,
      pret: t ? Object.fromEntries(ORDRE.map((rs) => [rs, composer(t, rs, url, p.n)])) : null };
  });
  // d'abord ce qui va partir (le plus proche en premier), puis ce qui est sorti (le plus récent en premier) ; une
  // publication que Louis a lui-même annulée ne s'affiche plus
  const aVenir = (p) => p.etat === 'programmee' || p.etat === 'envoi';
  const posts = postsDe(b).filter((p) => p.annulee_par !== 'louis').sort((x, y) => (aVenir(x) !== aVenir(y) ? (aVenir(x) ? -1 : 1) : aVenir(x) ? Date.parse(x.prevu_le) - Date.parse(y.prevu_le) : Date.parse(y.prevu_le) - Date.parse(x.prevu_le))).slice(0, 40).map((p) => ({
    id: p.id, cle: p.cle, pub: p.pub, nom: p.nom || null, reseaux: p.reseaux, prevu_le: p.prevu_le, etat: p.etat, par: p.par || 'louis', erreur: p.erreur || null, note: p.note || null,
    // (le service par lequel elle est partie ; une publication pas encore partie n'en a pas)
    service: ['envoi', 'publiee', 'partielle', 'erreur'].indexOf(p.etat) >= 0 && p.envoye_le ? p.service || 'uploadpost' : null,
    resultats: p.resultats || {}, stats: p.stats || {}, publie_le: p.publie_le || null, releve_le: p.releve_le || null
  }));
  return {
    noms: RESEAUX, service: sv, services: { woopsocial: !!wo, uploadpost: !!up }, noms_services: SERVICES,
    // (connecte : le service de CETTE boutique est branché)
    connecte: branche(c, sv), cle_fin: up ? up.fin || null : null, forfait: up && X.obj(up.comptoir).plan ? { plan: up.comptoir.plan, limite: up.comptoir.limite } : null,
    // WoopSocial : ses projets et leurs comptes, et le compte retenu pour chaque réseau de cette boutique
    woop: wo ? { projets: X.tableau(woopDe(c).projets), maj_le: woopDe(c).maj_le || null, comptes: Object.fromEntries(ORDRE.map((rs) => [rs, (compteDe(c, b, rs) || {}).id || null])) } : null,
    profils: up ? X.tableau(X.obj(up.comptoir).profils) : [], pages: up && r.profil ? X.tableau(X.obj(X.obj(up.comptoir).pages)[r.profil]) : [], profils_le: up ? X.obj(up.comptoir).maj_le || null : null,
    reglage: r, limites: LIM, manque: manques(c, b), pubs, posts, proposition: proposer(b),
    en_cours: postsDe(b).some((p) => p.etat === 'envoi' || (p.etat === 'programmee' && Date.parse(p.prevu_le) < Date.now() + 90000)),
    attente: postsDe(b).filter((p) => p.etat === 'programmee').length,
    bio: url ? Object.fromEntries(ORDRE.map((rs) => [rs, lienMarque(url, rs)])) : null, bilan: bilan(b), meilleure_heure: meilleureHeure(b), cout: Number((b.reseaux || {}).cout) || 0
  };
}

/* ── le passage régulier ── */
// une boutique avance : ce qui est dû part, ce qui est parti est suivi, les chiffres dus sont relevés
async function avancer(db, c, b, ctx) {
  let avance = false;
  const dus = () => postsDe(b).filter((p) => p.etat === 'programmee' && Date.parse(p.prevu_le) <= Date.now() + 30000);
  for (const p of dus().slice(0, 3)) { const r = await envoyer(db, c, b, p.id, ctx); b = r.b; avance = true; }
  for (const p of postsDe(b).filter((x) => x.etat === 'envoi').slice(0, 4)) { const r = await suivre(db, c, b, p.id); b = r.b; if (r.fini || r.renvoi) avance = true; }
  if (connecte(c)) for (const p of postsDe(b).filter(releveDu).slice(0, 3)) { b = await relever(db, c, b, p.id); avance = true; }
  return { b, avance };
}
async function tick(db, fin, urlDe) {
  const bs = await db.select('hq_boutiques', { in: { statut: ['en_ligne', 'pause'] }, select: 'id,createur_id,reseaux,videos,statut', order: 'updated_at.desc', limit: 80 }).catch(() => []);
  const comptes = new Map();
  let n = 0;
  for (const x of bs) {
    if (Date.now() > fin - 40000) break;
    const posts = postsDe(x), r = reglageDe(x);
    const aFaire = posts.some((p) => p.etat === 'envoi' || (p.etat === 'programmee' && Date.parse(p.prevu_le) <= Date.now() + 30000) || releveDu(p));
    const auto = r.auto && x.statut === 'en_ligne' && pubsMontees(x).some((p) => libresDe(x, p.cle).length) && !posts.some((p) => p.etat === 'programmee');
    if (!aFaire && !auto) continue;
    if (!comptes.has(x.createur_id)) comptes.set(x.createur_id, await db.one('hq_createurs', { eq: { id: x.createur_id } }).catch(() => null));
    const c = comptes.get(x.createur_id);
    if (!c || c.statut !== 'active') continue;
    try {
      let b = await db.one('hq_boutiques', { eq: { id: x.id } });
      const url = urlDe ? await urlDe(b) : null;
      // le mode automatique, allumé par Louis pour cette boutique : Yann écrit ses textes et programme la série
      if (auto && connecte(c) && !manques(c, b).length) { const p = await programmer(db, c, b, { tout: true, auto: true }).catch(() => null); if (p && p.code === 200) { b = p.b; n++; } }
      const r2 = await avancer(db, c, b, { url });
      if (r2.avance) n++;
    } catch (e) { /* le prochain passage réessaie */ }
  }
  return n;
}

module.exports = { prixVrais, prixPermis, RESEAUX, COURTS, ORDRE, LIM, OUTIL, RELEVES_H, ATTENTE_MAX, SERVICES, serviceDe, branche, compteDe, reliesDans, lireWoop, corpsWoop, reglageDe, regler, connecte, lireProfils, profils, pagesFacebook, pubsMontees, ecrire, corriger, texteSur, textesDe, tags, prixVrais, lienMarque, composer,
  instantLocal, creneaux, proposer, libresDe, manques, programmer, annuler, formulaire, envoyer, suivre, relever, lisible, lireMesures, bilan, meilleureHeure, visites, publique, avancer, tick };
