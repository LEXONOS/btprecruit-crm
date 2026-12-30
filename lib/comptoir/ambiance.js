// Les photos d'ambiance : la vie autour du produit, en vraies photos (Pexels, usage commercial libre, la clé de la tour).
// Iris a dit ce qu'elle cherche en préparant les plateaux (equipe/plateaux.js) ; ici on cherche, Salomé regarde les
// candidates et n'en garde que les meilleures, celles qui vont ensemble et avec les couleurs de la marque. Elles ne
// montrent jamais le produit (la vitrine le dit), ni un produit concurrent, ni un visage de près. L'auteur de chacune est
// crédité dans les mentions légales. Sans clé ou sans bonne photo, la boutique s'en passe très bien.
'use strict';
const X = require('./equipe/commun');
const IM = require('./images');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const S = { type: 'string' };
const CANDIDATES = 5;                         // par recherche, montrées à Salomé
const LARGEUR = 1800;
let FORCE = null;                             // tests : la banque en mémoire
function forcer(f) { FORCE = f; }
const cle = () => String(process.env.HQ_PEXELS_KEY || '').trim();
const branche = () => !!FORCE || !!cle();

const OUTIL_CHOIX = {
  name: 'choisir_ambiances', description: 'Choisit la meilleure photo pour chaque recherche, ou aucune.',
  input_schema: { type: 'object', required: ['choix'], properties: { choix: { type: 'array', items: { type: 'object', required: ['recherche', 'photo', 'raison'], properties: {
    recherche: { type: 'integer', description: 'Le numéro de la recherche.' }, photo: { type: 'integer', description: 'Le numéro de la photo retenue, 0 si aucune ne mérite la boutique.' },
    legende: { type: 'string', description: 'La légende, trois à neuf mots en français, vraie pour cette photo ; vide si la légende prévue convient.' }, raison: S } } } } }
};
const OUTIL_SUJETS = {
  name: 'sujets_photos', description: 'Ce qu\'il faut chercher dans la banque de photos pour chaque article du journal.',
  input_schema: { type: 'object', required: ['sujets'], properties: { sujets: { type: 'array', items: { type: 'object', required: ['numero', 'requete'], properties: { numero: { type: 'integer' }, requete: { type: 'string', description: 'Trois à six mots en anglais, concrets et visuels.' } } } } } }
};

// Les candidates d'une recherche : assez grandes, dans la forme voulue
async function chercher(requete, debout) {
  if (FORCE) return FORCE.chercher(requete, debout);
  const u = 'https://api.pexels.com/v1/search?query=' + encodeURIComponent(requete) + '&orientation=' + (debout ? 'portrait' : 'landscape') + '&size=medium&per_page=14&locale=en-US';
  const r = await fetch(u, { headers: { Authorization: cle(), Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('Pexels répond ' + r.status);
  const j = await r.json();
  return X.tableau(j.photos).filter((p) => p && p.id && p.src && p.src.original && (debout ? p.width >= 1000 && p.height > p.width * 1.1 : p.width >= 1800 && p.width > p.height * 1.25)).slice(0, CANDIDATES).map((p) => {
    const base = String(p.src.original).split('?')[0];
    return { id: 'px' + p.id, vue: base + '?auto=compress&cs=tinysrgb&fm=jpg&h=420', grande: base + '?auto=compress&cs=tinysrgb&fm=jpg&w=' + (debout ? 1200 : LARGEUR), auteur: court(String(p.photographer || ''), 80), page: X.lienSur(p.url), alt: court(String(p.alt || ''), 160) };
  });
}
async function retenir(db, c, b, demandes, contexte) {
  const pris = new Set(), lots = [];
  for (const d of demandes) {
    const xs = await chercher(d.requete, d.debout).catch(() => []);
    const libres = xs.filter((x) => !pris.has(x.id));
    libres.forEach((x) => pris.add(x.id));
    if (libres.length) lots.push({ d, xs: libres });
  }
  if (!lots.length) return { gardees: [], cout: 0 };
  // douze images par appel au plus : les recherches passent par paquets
  let cout = 0;
  const gardees = [];
  for (let k = 0; k < lots.length; k += 2) {
    const paquet = lots.slice(k, k + 2), images = [], lignes = [];
    paquet.forEach((l, i) => { lignes.push('Recherche ' + (i + 1) + ' : « ' + l.d.requete + ' », ' + l.d.quoi + (l.d.legende ? ', légende prévue « ' + l.d.legende + ' »' : '') + '. Photos ' + (images.length + 1) + ' à ' + (images.length + l.xs.length) + '.'); l.xs.forEach((x) => images.push(x)); });
    const system = `Tu es Salomé, directrice artistique d'une marque. Tu choisis de vraies photos d'ambiance dans une banque d'images pour raconter la vie de ses clients.
Une photo mérite la boutique si elle a l'air prise par un bon photographe chez de vrais gens : lumière naturelle, cadre simple, moment juste. Écarte la photo de banque typique (sourires forcés, poses, fond blanc, mise en scène), tout visage reconnaissable de près, tout texte ou logo lisible, tout produit concurrent du nôtre bien visible, tout ce qui contredit la marque.
Les photos d'une même page doivent aller ensemble (lumière, couleurs) et avec les couleurs de la marque. Mieux vaut aucune photo qu'une photo moyenne : réponds 0.`;
    const r = await X.appel(db, c, { system, prompt: contexte + '\n\n' + lignes.join('\n'), outil: OUTIL_CHOIX, images: images.map((x) => x.vue), imagesMax: 12, maxTokens: 1200 });
    cout += r.cout;
    const vus = new Set();
    X.tableau(r.s.choix).forEach((x) => {
      const l = paquet[Number(X.obj(x).recherche) - 1], p = images[Number(X.obj(x).photo) - 1];
      if (!l || !p || vus.has(l) || l.xs.indexOf(p) < 0) return;
      vus.add(l); gardees.push({ d: l.d, p, legende: X.propre(x.legende, 80) || l.d.legende || '' });
    });
  }
  return { gardees, cout };
}
async function ranger(b, gardees) {
  const out = [];
  for (const g of gardees) {
    const img = FORCE ? await FORCE.importer(b.id, g.p) : await IM.importer(b.id, g.p.grande, { delai: 25000 }).catch(() => null);
    if (!img || img.erreur) continue;
    out.push(Object.assign(img, { role: 'ambiance', garde: true, vu: true, qualite: 4, ordre: 900 + out.length, alt: g.legende || 'Photo d\'ambiance', source: g.p.page || 'Pexels', ambiance: Object.assign({ usage: g.d.usage, legende: g.legende || null, auteur: g.p.auteur || null, page: g.p.page || null, banque: 'Pexels' }, g.d.slug ? { slug: g.d.slug } : {}) }));
  }
  return out;
}
async function enregistrer(db, b, nouvelles, note) {
  const frais = (await db.one('hq_boutiques', { eq: { id: b.id } })) || b;
  const garde = nouvelles.length ? X.tableau(frais.images).filter((i) => i && !(i.ambiance && nouvelles.some((n) => (n.ambiance.slug || n.ambiance.usage) === (i.ambiance.slug || i.ambiance.usage)))) : X.tableau(frais.images);
  const rows = await db.update('hq_boutiques', { images: garde.concat(nouvelles), plateau: Object.assign({}, X.obj(frais.plateau), { ambiance: Object.assign({ le: iso(), n: nouvelles.length }, note || {}) }), updated_at: iso() }, { eq: { id: b.id } });
  return (rows && rows[0]) || Object.assign({}, frais, { images: garde.concat(nouvelles) });
}
const couleurs = (b) => { const p = X.obj(b.plateau), m = X.tableau(p.murs); return m.length ? 'Couleurs des images de la marque : ' + m.join(', ') + '.' : ''; };

// Un produit : les moments de vie qu'Iris a demandés
async function completer(db, c, b) {
  const p = X.obj(b.plateau), demandes = X.tableau(p.ambiances).slice(0, 6).map((a) => ({ usage: a.usage, requete: a.requete, legende: a.legende, debout: a.usage !== 'large', quoi: a.usage === 'large' ? 'une grande image en largeur, pleine page' : 'un moment de la vie, en hauteur' }));
  if (!branche() || !demandes.length || X.obj(p.ambiance).le) return { b, cout: 0 };
  const r = await retenir(db, c, b, demandes, 'Produit : ' + X.produit(b) + '\nMarque : ' + X.marque(b) + '\n' + couleurs(b));
  // (une photo seule ne fait pas une page : deux moments au moins, sinon rien)
  const moments = r.gardees.filter((g) => g.d.usage === 'moment'), ok = r.gardees.filter((g) => g.d.usage === 'large').slice(0, 1).concat(moments.length >= 2 ? moments.slice(0, 4) : []);
  return { b: await enregistrer(db, b, await ranger(b, ok)), cout: r.cout };
}
// Une maison : une photo par article du journal (les six premiers), et une grande pour son histoire
async function completerMaison(db, c, m) {
  const gs = X.tableau(m.guides).filter((g) => g && g.slug).slice(0, 6), faits = X.tableau(X.obj(X.obj(m.plateau).ambiance).slugs);
  const manquants = gs.filter((g) => faits.indexOf(g.slug) < 0);
  if (!branche() || !manquants.length) return { b: m, cout: 0 };
  const s = await X.appel(db, c, { system: 'Tu es Iris, photographe. Pour chaque article du journal d\'une marque, dis ce qu\'il faut chercher dans une banque de vraies photos (Pexels) pour l\'illustrer : une scène concrète de la vie ou du lieu dont il parle, sans visage de près, sans produit concurrent au premier plan.',
    prompt: 'Marque : ' + X.marque(m) + '\n\n' + manquants.map((g, k) => (k + 1) + '. ' + g.titre + (g.chapo ? ' : ' + court(g.chapo, 160) : '')).join('\n'), outil: OUTIL_SUJETS, maxTokens: 700 });
  const demandes = X.tableau(s.s.sujets).map((x) => ({ g: manquants[Number(X.obj(x).numero) - 1], requete: String(X.obj(x).requete || '').replace(/[^a-zA-Z0-9 '-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) })).filter((x) => x.g && x.requete.length >= 4).map((x) => ({ usage: 'journal', slug: x.g.slug, requete: x.requete, debout: false, quoi: 'pour l\'article « ' + court(x.g.titre, 90) + ' », en largeur' }));
  const r = await retenir(db, c, m, demandes, 'Marque : ' + X.marque(m));
  const nouvelles = await ranger(m, r.gardees);
  return { b: await enregistrer(db, m, nouvelles, { slugs: Array.from(new Set(faits.concat(manquants.map((g) => g.slug)))) }), cout: r.cout + s.cout, n: nouvelles.length };
}
// Au passage régulier : les maisons en ligne dont le journal n'a pas encore ses photos (une par passage)
async function tick(db, fin) {
  if (!branche()) return 0;
  const ms = (await db.select('hq_boutiques', { eq: { genre: 'maison', statut: 'en_ligne' }, limit: 60 }).catch(() => [])).filter((m) => { const f = X.tableau(X.obj(X.obj(m.plateau).ambiance).slugs); return X.tableau(m.guides).slice(0, 6).some((g) => g && g.slug && f.indexOf(g.slug) < 0); });
  if (!ms.length || Date.now() > fin - 90000) return 0;
  const m = ms[0], c = await db.one('hq_createurs', { eq: { id: m.createur_id } }).catch(() => null);
  if (!c || c.statut !== 'active') return 0;
  const r = await require('../createurs/claude').avecDepense({ total: 0 }, () => completerMaison(db, c, m)).catch(() => null);
  if (r && r.n) await require('./publication').demander(db, 'photos du journal ' + m.slug).catch(() => null);
  return r && r.n ? 1 : 0;
}
// Les auteurs, pour les mentions légales
function credits(b) { return Array.from(new Set(X.tableau(b && b.images).filter((i) => i && i.ambiance && i.garde !== false && i.ambiance.auteur).map((i) => i.ambiance.auteur))); }

module.exports = { chercher, completer, completerMaison, tick, credits, branche, forcer };
