// Ce que partagent les agents de l'entreprise du Comptoir : l'appel à Claude (sur la clé et dans le budget du jour du
// compte), le nettoyage de ce qu'ils rendent (textes, nombres, listes, sources), et le résumé de ce que l'équipe sait
// déjà d'une boutique, pour que chacun travaille sur le travail des autres.
'use strict';
const CL = require('../../createurs/claude');
const A = require('../agents');
const { court } = require('../../util');

const { propre, liste } = A;

// La méthode des agents qui cherchent sur le web
const METHODE = `Méthode de recherche (non négociable) :
- Tu cherches sur le web avant de conclure : données françaises et européennes d'abord, les plus récentes (2025-2026).
- Chaque chiffre a une source (l'adresse que tu as lue) ou est marqué comme estimation, avec la façon dont tu l'as estimé. Tu n'inventes aucun chiffre, aucune étude, aucune citation.
- Tu cites les sources que tu as réellement ouvertes (titre et adresse https). Pas de source, pas d'affirmation chiffrée.
- Tu écris en français, sans tiret long, sans émoji, en phrases courtes. Tu vas à l'essentiel : ce qui aide à décider.`;

const nombre = (x, min, max, def) => { const n = Number(x); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
const entier = (x, min, max, def) => Math.round(nombre(x, min, max, def));
const choix = (x, liste2, def) => (liste2.indexOf(x) >= 0 ? x : def);
const tableau = (x) => (Array.isArray(x) ? x : []);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
// une adresse https publique : ni identifiants, ni port, ni adresse IP, ni nom interne (localhost, .local, .internal)
function lienSur(u) {
  const s = String(u || '').trim();
  try {
    const x = new URL(s), h = x.hostname.toLowerCase();
    if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
    if (!/\.[a-z]{2,}$/.test(h) || /^\[|^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h)) return null;
    return court(x.href, 400);
  } catch (e) { return null; }
}
function sources(xs, n) {
  const vus = new Set();
  return tableau(xs).map((x) => ({ titre: propre((x || {}).titre, 140), url: lienSur((x || {}).url) })).filter((x) => x.url && !vus.has(x.url) && vus.add(x.url)).slice(0, n || 12);
}
const hexa = (x) => { const s = String(x || '').trim().toLowerCase(); return /^#[0-9a-f]{6}$/.test(s) ? s : null; };

async function appel(db, c, o) {
  const res = await CL.appeler(db, c, { usage: o.usage || 'idees', system: o.system, prompt: o.prompt, outil: o.outil, images: o.images || [], imagesMax: o.imagesMax, maxTokens: o.maxTokens || 3000, recherches: o.recherches || 0 });
  return { s: res.sortie || {}, cout: Number(res.cout) || 0, modele: res.modele };
}

// Les faits du produit, en court, pour les prompts
function produit(b) {
  // une maison : son secteur, sa gamme et son assortiment (ses produits validés s'il y en a)
  if (b && b.genre === 'maison') {
    const a = obj(obj(b.dossier).assortiment), so = obj(b.source), retenus = tableau(a.retenus);
    const ps = tableau(a.produits).filter((p) => !retenus.length || retenus.indexOf(p.pid) >= 0);
    return JSON.stringify({ maison: true, secteur: so.secteur, gamme: so.gamme, public: a.public || undefined, consignes: so.notes || undefined, collections: tableau(a.collections).filter((c) => c && (!ps.length || ps.some((p) => p.collection === c.cle))).map((c) => c.nom),
      produits: ps.slice(0, 12).map((p) => ({ nom: p.nom_fr || p.nom, role: p.role_texte || p.role, collection: p.collection_nom, prix_vise_eur: obj(p.chiffres).prix, cout_rendu_eur: obj(p.chiffres).rendu })) });
  }
  const f = b.produit || {}, fo = f.fournisseur || {};
  return JSON.stringify({ nom: f.nom_generique, categorie: f.categorie, resume: f.resume, caracteristiques: tableau(f.caracteristiques).slice(0, 10), usages: f.usages, problemes: f.problemes, public: f.public,
    cout_rendu_eur: fo.cout_rendu || null, fournisseur: fo.nom ? fo.nom + ' (' + (fo.entrepot || '?') + ', ' + (fo.delai_min || '?') + ' à ' + (fo.delai_max || '?') + ' jours)' : null, vigilance: f.points_vigilance });
}
// Le pouls des 30 jours mesuré au radar (pouls.js) : les vidéos qui ont marché et les pubs qui tiennent, pour les angles
function poulsCourt(x) {
  if (!x) return undefined;
  const t = x.tiktok, p = x.pubs;
  return { tiktok: t ? { videos: t.videos, vues: t.vues_total, accroches_qui_marchent: tableau(t.top).map((v) => ({ texte: v.texte, vues: v.vues })) } : undefined,
    pubs_meta_france: p ? { actives: p.actives, depuis_plus_d_un_mois: p.qui_tiennent, exemples: tableau(p.exemples).map((e) => ({ annonceur: e.page, texte: e.texte })) } : undefined };
}
// Ce que les études ont trouvé (pour l'offre, la marque, les textes, la pub)
function etudes(b) {
  const d = b.dossier || {}, m = obj(d.marche), a = obj(d.analyse), v = obj(d.voix_client), src = obj((b.source || {}).radar);
  return JSON.stringify({
    radar: src.niche ? { niche: src.niche, angle: src.angle, pourquoi: src.pourquoi, communaute: src.communaute || undefined, idee_qui_cree_la_demande: src.concept || undefined, pouls_30_jours: poulsCourt(src.pouls) } : undefined,
    marche: m.synthese ? { synthese: m.synthese, niche: m.niche_recommandee, raison_niche: m.raison_niche, prix_marche: m.prix_marche, demande: m.demande, canaux: tableau(m.canaux).slice(0, 4) } : undefined,
    concurrence: a.angle_differenciant ? { angle: a.angle_differenciant, failles: a.failles, prix_conseille: a.prix_conseille, a_eviter: a.a_eviter } : undefined,
    concept: require('./concept').court(d.concept),
    clients: v.douleurs ? { personas: tableau(v.personas).map((p) => ({ nom: p.nom, situation: p.situation, declencheur: p.declencheur, frein: p.frein })), douleurs: tableau(v.douleurs).slice(0, 6).map((x) => x.texte), desirs: v.desirs, objections: v.objections, plaintes_concurrents: v.plaintes_concurrents, vocabulaire: v.vocabulaire } : undefined
  });
}
function marque(b) {
  const d = b.dossier || {}, p = obj(d.plateforme), n = obj(d.naming), m = b.marque || {};
  // (le concept d'Oscar : l'idée, le rituel, le signe qui revient, les mots à nous)
  const k = obj(obj(d.concept).concept);
  return JSON.stringify({ nom: m.nom, slogan: m.slogan, niche: p.niche, promesse: p.promesse, positionnement: p.positionnement, valeurs: tableau(p.valeurs).map((x) => x.nom), personnalite: p.personnalite, ton: n.ton || m.ton, lexique: n.lexique,
    concept: k.idee ? { idee: k.idee, rituel: k.rituel, totem: k.totem, serie: obj(k.serie).nom || undefined, offre_signature: k.offre_signature, mots: k.mots, jamais: k.jamais } : undefined });
}

module.exports = { METHODE, appel, propre, liste, nombre, entier, choix, tableau, obj, sources, lienSur, hexa, produit, etudes, marque };
