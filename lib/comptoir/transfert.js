// L'export et l'import d'une boutique (ou d'une maison avec tous ses produits) : un fichier .zip que Louis garde, déplace
// d'un compte à l'autre ou duplique.
// - Le zip se fabrique et se lit dans la page : les photos passent directement entre le stockage et le navigateur, sans
//   la limite de taille des fonctions. La tour donne le contenu (boutique.json) et un lien signé par fichier ; la page
//   ajoute l'empreinte (SHA-1) de chaque fichier qu'elle range dans le zip.
// - À l'import, la tour crée la boutique (nouvelle adresse, jamais en ligne d'office, ventes fermées, mode automatique
//   éteint), donne un lien d'envoi par fichier, puis relit chaque fichier reçu (son empreinte, son type) avant de laisser
//   la boutique repartir. Ce qui manque est dit, et retiré de la boutique.
// - Ne voyagent pas : les vidéos, le modèle 3D et les rushes (trop lourds), les réseaux reliés, les commandes et les
//   clients, les avis, les chiffres de pub, les visites de Rose.
'use strict';
const crypto = require('crypto');
const K = require('./index');
const IM = require('./images');
const { court, parallele } = require('../util');

const FORMAT = 'comptoir-boutique';
const VERSION = 1;
const COLONNES = ['etape', 'chaine', 'source', 'produit', 'offre', 'marque', 'da', 'contenu', 'images', 'reglages', 'controle', 'dossier', 'guides', 'identite', 'appro', 'studio_photo'];
const TABLEAUX = new Set(['images', 'guides']);
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml' };
const MAX_FICHIERS = 300, MAX_OCTETS = 12 * 1024 * 1024, MAX_BOUTIQUES = 30, PAR_PASSAGE = 30;
const SANS = 'les vidéos, le modèle 3D et les rushes (trop lourds : ils se refont ou se téléchargent depuis leurs onglets), les réseaux reliés, les commandes et les clients, les avis, les chiffres de pub et les visites de Rose';
const iso = () => new Date().toISOString();
class Refus extends Error { constructor(m) { super(m); this.refus = true; } }

const objet = (x) => x && typeof x === 'object' && !Array.isArray(x);
// un chemin du stockage d'une boutique : b/<id>/<le reste>, sans « .. », avec une extension d'image
function cheminSur(ch, id) {
  const s = String(ch || '');
  if (!new RegExp('^b/' + Number(id) + '/[A-Za-z0-9._/-]{1,200}$').test(s)) return false;
  if (s.split('/').some((p) => p === '..' || p === '.' || p === '')) return false;
  return !!EXT[(s.split('.').pop() || '').toLowerCase()];
}
// tous les chemins du stockage de la boutique cités dans ses données
function cheminsDe(o, id, out) {
  out = out || new Set();
  if (typeof o === 'string') { if (cheminSur(o, id)) out.add(o); }
  else if (Array.isArray(o)) o.forEach((x) => cheminsDe(x, id, out));
  else if (objet(o)) Object.keys(o).forEach((k) => cheminsDe(o[k], id, out));
  return out;
}
// les chemins de l'ancienne boutique deviennent ceux de la nouvelle
function remplacer(o, ancien, nouveau) {
  const pre = 'b/' + Number(ancien) + '/';
  if (typeof o === 'string') return o.indexOf(pre) === 0 ? 'b/' + Number(nouveau) + '/' + o.slice(pre.length) : o;
  if (Array.isArray(o)) return o.map((x) => remplacer(x, ancien, nouveau));
  if (objet(o)) { const r = {}; Object.keys(o).forEach((k) => { r[k] = remplacer(o[k], ancien, nouveau); }); return r; }
  return o;
}
// un SVG sans script, sans gestionnaire d'événement, sans ressource extérieure (un logo venu d'un zip n'est pas forcément le nôtre)
function svgSur(buf) {
  if (!buf || buf.length > 600 * 1024) return false;
  const t = buf.toString('utf8');
  if (!/<svg[\s>]/i.test(t)) return false;
  if (/<script|javascript:|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=/i.test(t)) return false;
  if (/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|data:text)/i.test(t)) return false;
  return true;
}

/* ── l'export ── */
function entree(b) {
  const donnees = {};
  COLONNES.forEach((k) => { if (b[k] != null) donnees[k] = b[k]; });
  return { origine: b.id, genre: K.estMaison(b) ? 'maison' : 'produit', rang: b.rang == null ? null : b.rang, slug: b.slug, nom: b.nom || '', statut: b.statut, donnees, fichiers: Array.from(cheminsDe(donnees, b.id)).sort().map((chemin) => ({ chemin })) };
}
// (un produit d'une maison part avec sa maison : sans elle, il n'a ni marque, ni accueil, ni pages communes)
async function exporter(db, c, b) {
  let racine = b;
  if (K.dansMaison(b)) racine = await db.one('hq_boutiques', { eq: { id: b.maison_id, createur_id: c.id } });
  if (!racine) throw new Refus('Sa maison est introuvable.');
  const enfants = K.estMaison(racine) ? await db.select('hq_boutiques', { eq: { maison_id: racine.id, createur_id: c.id }, order: ['rang.asc', 'id.asc'] }) : [];
  const boutiques = [entree(racine)].concat(enfants.map(entree));
  const fichiers = boutiques.reduce((s, x) => s.concat(x.fichiers.map((f) => f.chemin)), []);
  if (fichiers.length > MAX_FICHIERS) throw new Refus('Trop de fichiers pour un seul zip (' + fichiers.length + ', ' + MAX_FICHIERS + ' au plus).');
  const liens = await IM.liens(fichiers, 3600);
  const jour = iso().slice(0, 10);
  const manifeste = { format: FORMAT, version: VERSION, exporte_le: iso(), outil: 'La Tour, le Comptoir', racine: racine.id, boutiques, sans: SANS };
  const lisezmoi = [
    'Export du Comptoir : ' + (racine.nom || racine.slug) + (K.estMaison(racine) ? ' (une maison et ses ' + enfants.length + ' produit' + (enfants.length > 1 ? 's' : '') + ')' : ''),
    'Fait le ' + jour + '.',
    '',
    'Dedans :',
    '- boutique.json : tout le travail de l\'équipe (fiche produit, offre, marque, charte, logo, textes, études, guides, réglages, lien avec le fournisseur).',
    '- fichiers/ : les photos, les images du studio et les logos (' + fichiers.length + ' fichier' + (fichiers.length > 1 ? 's' : '') + '), chacun avec son empreinte dans boutique.json.',
    '',
    'Pas dedans : ' + SANS + '.',
    '',
    'Pour la réimporter : le Comptoir, Nouvelle boutique, « Importer une boutique (.zip) ». Elle arrive avec une nouvelle adresse,',
    'jamais en ligne d\'office, ventes fermées et mode automatique éteint ; chaque fichier est vérifié à l\'arrivée.',
    ''
  ].join('\n');
  return { manifeste, liens: fichiers.map((ch) => ({ chemin: ch, zip: 'fichiers/' + ch.slice(2), url: liens[ch] || null })), fichier: 'comptoir-' + racine.slug + '-' + jour + '.zip', lisezmoi };
}

/* ── l'import ── */
function lire(m) {
  if (!objet(m) || m.format !== FORMAT) throw new Refus('Ce zip ne vient pas d\'un export du Comptoir (boutique.json manque ou n\'est pas le bon).');
  if (Number(m.version) !== VERSION) throw new Refus('Cet export est d\'une autre version du Comptoir (' + court(String(m.version), 10) + ').');
  const bs = Array.isArray(m.boutiques) ? m.boutiques : [];
  if (!bs.length || bs.length > MAX_BOUTIQUES) throw new Refus('L\'export ne contient aucune boutique lisible.');
  const vues = new Set();
  let total = 0;
  const out = bs.map((x, k) => {
    if (!objet(x) || !/^\d{1,12}$/.test(String(x.origine)) || vues.has(Number(x.origine))) throw new Refus('Boutique n° ' + (k + 1) + ' illisible dans l\'export.');
    vues.add(Number(x.origine));
    const genre = x.genre === 'maison' ? 'maison' : 'produit';
    if (genre === 'maison' && k) throw new Refus('La maison doit venir en premier dans l\'export.');
    if (!objet(x.donnees)) throw new Refus('Boutique n° ' + (k + 1) + ' : ses données manquent.');
    const donnees = {};
    for (const col of COLONNES) {
      const v = x.donnees[col];
      if (v == null) continue;
      if (col === 'etape') { if (typeof v !== 'string' || !/^[a-z_]{2,30}$/.test(v)) throw new Refus('Boutique n° ' + (k + 1) + ' : étape illisible.'); donnees.etape = v; continue; }
      if (TABLEAUX.has(col) ? !Array.isArray(v) : !objet(v)) throw new Refus('Boutique n° ' + (k + 1) + ' : « ' + col + ' » illisible.');
      donnees[col] = v;
    }
    const fichiers = (Array.isArray(x.fichiers) ? x.fichiers : []).map((f) => ({ chemin: String((f || {}).chemin || ''), sha1: /^[a-f0-9]{40}$/.test(String((f || {}).sha1 || '')) ? String(f.sha1) : null, taille: Math.round(Number((f || {}).taille) || 0) }))
      .filter((f) => cheminSur(f.chemin, x.origine) && f.taille <= MAX_OCTETS);
    total += fichiers.length;
    return { origine: Number(x.origine), genre, rang: Number.isFinite(Number(x.rang)) && x.rang !== null ? Math.round(Number(x.rang)) : null, slug: court(String(x.slug || ''), 48), nom: court(String(x.nom || ''), 80), statut: String(x.statut || ''), donnees, fichiers };
  });
  if (out.length > 1 && out[0].genre !== 'maison') throw new Refus('Plusieurs boutiques sans maison : l\'export n\'est pas cohérent.');
  if (out.slice(1).some((x) => x.genre === 'maison')) throw new Refus('Une seule maison par export.');
  if (total > MAX_FICHIERS) throw new Refus('Trop de fichiers (' + total + ', ' + MAX_FICHIERS + ' au plus).');
  return { exporte_le: String(m.exporte_le || '').slice(0, 30), boutiques: out };
}
// ce qui ne doit pas repartir tout seul dans le nouveau compte
function prudent(d) {
  const r = Object.assign({}, d);
  r.reglages = Object.assign({}, r.reglages || {}, { ventes: false, email: '' });
  if (r.appro) r.appro = Object.assign({}, r.appro, { auto: false });
  if (r.studio_photo && ['demande', 'prise', 'controle'].indexOf(r.studio_photo.etat) >= 0) r.studio_photo = Object.assign({}, r.studio_photo, { etat: 'erreur', erreur: 'Arrêté à l\'import : relance le studio depuis l\'onglet Photos si tu veux.' });
  const ch = Object.assign({}, r.chaine || {});
  Object.keys(ch).forEach((k) => { if (ch[k] && ch[k].etat === 'en_cours') ch[k] = Object.assign({}, ch[k], { etat: 'attente' }); });
  r.chaine = ch;
  return r;
}
async function importer(db, c, m) {
  const lu = lire(m);
  const CH = require('./chaine');
  const ids = new Map();
  const creees = [];
  try {
    // 1. les fiches (la maison d'abord : ses produits la rejoignent)
    for (const x of lu.boutiques) {
      const ins = (await db.insert('hq_boutiques', Object.assign({ createur_id: c.id, slug: 'import-' + crypto.randomBytes(5).toString('hex'), nom: x.nom || 'Import', statut: 'prete', etape: x.donnees.etape || 'produit', genre: x.genre },
        x.genre === 'produit' && lu.boutiques[0].genre === 'maison' && x !== lu.boutiques[0] ? { maison_id: ids.get(lu.boutiques[0].origine), rang: x.rang } : {})))[0];
      ids.set(x.origine, ins.id);
      creees.push(ins.id);
    }
    // 2. leurs données, chemins réécrits, et les fichiers attendus
    const envois = [], out = [];
    for (const x of lu.boutiques) {
      const id = ids.get(x.origine);
      const d = prudent(remplacer(x.donnees, x.origine, id));
      // (la maison sait quelles boutiques sont ses produits)
      if (x.genre === 'maison' && objet(d.dossier) && objet(d.dossier.assortiment) && Array.isArray(d.dossier.assortiment.boutiques)) {
        d.dossier = Object.assign({}, d.dossier, { assortiment: Object.assign({}, d.dossier.assortiment, { boutiques: d.dossier.assortiment.boutiques.filter((y) => ids.has(Number((y || {}).id))).map((y) => Object.assign({}, y, { id: ids.get(Number(y.id)) })) }) });
      }
      const attendus = x.fichiers.map((f) => ({ chemin: 'b/' + id + '/' + f.chemin.slice(('b/' + x.origine + '/').length), sha1: f.sha1, taille: f.taille }));
      d.source = Object.assign({}, d.source || {}, { photos_attendues: false, import: { de: { origine: x.origine, slug: x.slug, nom: x.nom, statut: x.statut, exporte_le: lu.exporte_le }, le: iso(), etat: 'fichiers', attendus, recus: [], manquants: [] } });
      const slug = await CH.slugLibre(db, x.slug || x.nom || 'boutique', id);
      await db.update('hq_boutiques', Object.assign({}, d, { slug, nom: x.nom || slug, updated_at: iso() }), { eq: { id } });
      attendus.forEach((f, k) => envois.push({ zip: 'fichiers/' + x.fichiers[k].chemin.slice(2), chemin: f.chemin, type: EXT[(f.chemin.split('.').pop() || '').toLowerCase()] }));
      out.push({ origine: x.origine, id, slug, nom: x.nom, genre: x.genre });
    }
    // 3. un lien d'envoi par fichier (la page dépose chaque fichier directement dans le stockage)
    await parallele(envois, 6, async (e) => { e.url = await IM.lienEnvoi(e.chemin); });
    return { racine: ids.get(lu.boutiques[0].origine), boutiques: out, envois };
  } catch (e) {
    // rien de bancal ne reste : les fiches à moitié créées s'effacent
    for (const id of creees.reverse()) await db.remove('hq_boutiques', { eq: { id } }).catch(() => null);
    throw e;
  }
}
// La vérification, par tranches : chaque fichier reçu est relu (son empreinte, son type) ; à la fin, ce qui manque est
// retiré de la boutique et chacune prend son état (prête, ou en fabrication si elle l'était)
async function terminer(db, c, racineId) {
  const racine = await db.one('hq_boutiques', { eq: { id: racineId, createur_id: c.id } });
  if (!racine) throw new Refus('Boutique introuvable.');
  const bs = [racine].concat(K.estMaison(racine) ? await db.select('hq_boutiques', { eq: { maison_id: racine.id, createur_id: c.id }, order: ['rang.asc', 'id.asc'] }) : []);
  const enCours = bs.filter((b) => ((b.source || {}).import || {}).etat === 'fichiers');
  let budget = PAR_PASSAGE;
  for (const b of enCours) {
    const im = Object.assign({}, b.source.import);
    const faits = new Set(im.recus.concat(im.manquants.map((x) => x.chemin)));
    const reste = im.attendus.filter((f) => !faits.has(f.chemin));
    if (!reste.length) continue;
    for (const f of reste.slice(0, budget)) {
      budget--;
      let buf = null;
      try { buf = await IM.lire(f.chemin); } catch (e) { buf = null; }
      const ext = (f.chemin.split('.').pop() || '').toLowerCase();
      const raison = !buf ? 'pas reçu' : f.sha1 && crypto.createHash('sha1').update(buf).digest('hex') !== f.sha1 ? 'abîmé en route (empreinte différente)' : ext === 'svg' ? (svgSur(buf) ? null : 'logo refusé (contenu non sûr)') : IM.typeDe(buf) !== EXT[ext] ? 'n\'est pas l\'image annoncée' : null;
      if (raison) { im.manquants.push({ chemin: f.chemin, raison }); if (buf) await IM.supprimer([f.chemin]).catch(() => null); } else im.recus.push(f.chemin);
    }
    await db.update('hq_boutiques', { source: Object.assign({}, b.source, { import: im }), updated_at: iso() }, { eq: { id: b.id } });
    if (budget <= 0) break;
  }
  const relues = [racine.id].concat(bs.slice(1).map((b) => b.id));
  const apres = [];
  for (const id of relues) apres.push(await db.one('hq_boutiques', { eq: { id } }));
  const reste = apres.reduce((s, b) => { const im = (b.source || {}).import || {}; if (im.etat !== 'fichiers') return s; const faits = new Set(im.recus.concat(im.manquants.map((x) => x.chemin))); return s + im.attendus.filter((f) => !faits.has(f.chemin)).length; }, 0);
  if (reste) return { reste, diff: null };
  // tout est relu : chaque boutique reprend son état
  for (const b of apres) {
    const im = (b.source || {}).import || {};
    if (im.etat !== 'fichiers') continue;
    const absents = new Set(im.manquants.map((x) => x.chemin));
    const images = (b.images || []).filter((i) => !(i && absents.has(i.chemin)));
    let studio = b.studio_photo;
    if (studio && objet(studio.plans)) {
      const plans = {};
      Object.keys(studio.plans).forEach((k) => { const e = studio.plans[k] || {}; plans[k] = Object.assign({}, e, e.image && absents.has(e.image.chemin) ? { image: null } : {}, e.rate && absents.has(e.rate.chemin) ? { rate: null } : {}); });
      studio = Object.assign({}, studio, { plans });
    }
    const etaitPrete = ['prete', 'en_ligne', 'pause'].indexOf(im.de.statut) >= 0;
    const statut = etaitPrete || !K.fabricationDe(b).some((x) => ((b.chaine || {})[x] || {}).etat !== 'fait') ? 'prete' : 'fabrication';
    await db.update('hq_boutiques', { images, studio_photo: studio || null, statut, source: Object.assign({}, b.source, { import: Object.assign({}, im, { etat: 'fini', fini_le: iso() }) }), updated_at: iso() }, { eq: { id: b.id } });
  }
  const finales = [];
  for (const id of relues) finales.push(await db.one('hq_boutiques', { eq: { id } }));
  return { reste: 0, diff: finales.map(diffDe) };
}
// Ce que Louis lit à la fin : ce qui est arrivé, ce qui manque, l'état où la boutique repart
function diffDe(b) {
  const im = (b.source || {}).import || {};
  const fab = K.fabricationDe(b), ch = b.chaine || {};
  return { id: b.id, nom: b.nom, slug: b.slug, genre: K.estMaison(b) ? 'maison' : 'produit', statut: b.statut, etat: im.etat || null, de: im.de || null,
    fichiers: { attendus: (im.attendus || []).length, recus: (im.recus || []).length, manquants: (im.manquants || []).map((x) => ({ fichier: x.chemin.split('/').pop(), raison: x.raison })) },
    photos: (b.images || []).filter((i) => i && i.garde !== false && i.role !== 'ecarte').length, marque: ((b.marque || {}).nom) || null, logos: ((b.identite || {}).logos || []).length,
    missions: { faites: fab.filter((x) => (ch[x] || {}).etat === 'fait').length, total: fab.length }, guides: (b.guides || []).length, sans: SANS };
}

module.exports = { FORMAT, VERSION, COLONNES, SANS, Refus, cheminSur, cheminsDe, remplacer, svgSur, entree, exporter, lire, prudent, importer, terminer, diffDe };
