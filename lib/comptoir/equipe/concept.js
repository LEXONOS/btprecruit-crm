// Oscar, directeur de création : la grande idée de la marque, avant la marque (21 décembre, Louis : « il faut réussir à
// faire le truc cool, intéressant, un marketing de génie dans un branding bien fait et tout bien pensé, je veux du
// génie à chaque fois sur le marketing »).
//
// Les marques qui décollent avec un seul produit (ou une petite collection) ne vendent pas un objet : elles vendent une
// idée qu'on peut raconter en une phrase, qui part d'une vérité du client (ce qu'il vit, pas ce qu'on aimerait qu'il
// pense), qui prend parti contre quelque chose, qui donne au produit un moment à lui (un rituel), un signe qu'on
// reconnaît (le totem), une série de contenus qui se renouvelle, une offre qui porte un nom, et un coup de lancement.
// 1. Oscar (Claude) imagine trois territoires très différents, sur les études de l'équipe (marché, concurrents, voix du
//    client, offre) et les faits du produit. Rien d'inventé sur le produit : chaque idée tient sur une preuve réelle.
// 2. Le jury (Claude, une autre lecture) note chaque territoire sur six critères (surprise, vérité du client, différence
//    face aux concurrents, contenu à répétition, crédibilité, simplicité), garde le meilleur et l'aiguise : il dit ce
//    qui était faible et rend la version finale.
// Tout ce qui suit s'en sert (la plateforme, le nom, la charte, les textes, les photos, les pubs, les vidéos, les
// réseaux) : le concept passe dans les études que chacun lit.
'use strict';
const X = require('./commun');

const S = { type: 'string' };
const L = { type: 'array', items: S };
const CRITERES = { surprise: 'Surprise', verite: 'Vérité du client', difference: 'Différence', contenu: 'Contenu à répétition', credibilite: 'Crédibilité', simplicite: 'Simplicité' };
const POIDS = { surprise: 1.2, verite: 1.3, difference: 1.2, contenu: 1.1, credibilite: 1.3, simplicite: 0.9 };

// un territoire : ce que la marque raconte, et comment elle le fait vivre
const TERRITOIRE = {
  type: 'object', required: ['nom', 'idee', 'insight', 'tension', 'rituel', 'totem', 'manifeste', 'serie', 'offre_signature', 'coup', 'preuve', 'difference'],
  properties: {
    nom: { type: 'string', description: 'le nom du territoire, trois à cinq mots' },
    idee: { type: 'string', description: 'la grande idée en une phrase qu\'un client répète à un ami (pas un slogan, une idée)' },
    insight: { type: 'string', description: 'la vérité du client, avec ses mots (tirée de la voix du client) : ce qu\'il vit vraiment' },
    tension: { type: 'string', description: 'ce contre quoi la marque se bat (une habitude, une croyance, un ennemi du quotidien), jamais un concurrent nommé' },
    rituel: { type: 'string', description: 'le moment précis où le produit entre dans la vie du client (quand, où, avec qui) et devient une habitude' },
    totem: { type: 'string', description: 'le signe visuel que la marque possède et répète partout (un geste, un cadrage, un objet, une couleur à un moment) : il doit pouvoir se photographier' },
    manifeste: { type: 'string', description: 'trois phrases courtes, la voix de la marque' },
    serie: { type: 'object', required: ['nom', 'format', 'episodes'], properties: { nom: S, format: { type: 'string', description: 'le format répétable pour TikTok, Reels, Shorts (durée, structure, ce qui revient à chaque épisode)' }, episodes: { type: 'array', items: S, description: 'trois idées d\'épisodes' } } },
    offre_signature: { type: 'string', description: 'une offre qui porte un nom et sert l\'idée (un lot, un rituel en coffret, une garantie à nous), faisable avec le vrai produit' },
    coup: { type: 'string', description: 'un coup de lancement pour moins de 300 euros (un défi, une collaboration, une opération dans la rue, un contenu qui se partage)' },
    preuve: { type: 'string', description: 'le fait réel du produit qui rend l\'idée crédible' },
    difference: { type: 'string', description: 'pourquoi aucun concurrent étudié ne peut dire ça' },
    mots: { type: 'array', items: S, description: 'cinq mots que la marque possède' },
    jamais: { type: 'array', items: S, description: 'trois mots ou tons interdits' },
    collection: { type: 'string', description: 'pour une maison (plusieurs produits) : comment l\'idée relie toute la collection ; sinon vide' }
  }
};
const OUTIL_CONCEPT = {
  name: 'concept_creatif', description: 'Rend trois territoires créatifs très différents.',
  input_schema: { type: 'object', required: ['territoires'], properties: { territoires: { type: 'array', description: 'Trois territoires, très différents les uns des autres.', items: TERRITOIRE } } }
};
const NOTE = { type: 'integer', minimum: 1, maximum: 10 };
const OUTIL_JURY = {
  name: 'jury_concept', description: 'Rend le jugement du jury et le concept final aiguisé.',
  input_schema: { type: 'object', required: ['notes', 'choisi', 'avis', 'faiblesses', 'concept'], properties: {
    notes: { type: 'array', description: 'une note par territoire, dans l\'ordre', items: { type: 'object', required: ['numero', 'surprise', 'verite', 'difference', 'contenu', 'credibilite', 'simplicite', 'remarque'], properties: {
      numero: { type: 'integer' }, surprise: NOTE, verite: NOTE, difference: NOTE, contenu: NOTE, credibilite: NOTE, simplicite: NOTE, remarque: { type: 'string', description: 'une phrase : la force et le défaut' } } } },
    choisi: { type: 'integer', description: 'le numéro du territoire retenu' },
    avis: { type: 'string', description: 'deux phrases pour Louis : pourquoi celui-là' },
    faiblesses: { type: 'array', items: S, description: 'ce qui était faible dans le territoire retenu et que la version finale corrige' },
    concept: TERRITOIRE
  } }
};

const net = (t) => {
  t = X.obj(t);
  const s = X.obj(t.serie);
  return {
    nom: X.propre(t.nom, 60), idee: X.propre(t.idee, 240), insight: X.propre(t.insight, 300), tension: X.propre(t.tension, 240), rituel: X.propre(t.rituel, 300), totem: X.propre(t.totem, 300),
    manifeste: X.propre(t.manifeste, 500), serie: { nom: X.propre(s.nom, 60), format: X.propre(s.format, 300), episodes: X.liste(s.episodes, 3).map((x) => X.propre(x, 200)) },
    offre_signature: X.propre(t.offre_signature, 300), coup: X.propre(t.coup, 400), preuve: X.propre(t.preuve, 240), difference: X.propre(t.difference, 300),
    mots: X.liste(t.mots, 6).map((x) => X.propre(x, 30)), jamais: X.liste(t.jamais, 4).map((x) => X.propre(x, 40)), collection: X.propre(t.collection, 300)
  };
};
const valable = (t) => !!(t && t.idee && t.idee.length >= 15 && t.nom);
// La note d'un territoire : les six critères, pondérés (la vérité du client et la crédibilité comptent plus), sur 100
function score(n) {
  const tot = Object.keys(POIDS).reduce((a, k) => a + (Number(n[k]) || 0) * POIDS[k], 0), max = Object.values(POIDS).reduce((a, w) => a + w * 10, 0);
  return Math.round(tot / max * 100);
}

async function concevoir(db, c, b) {
  const maison = b.genre === 'maison';
  const offre = b.offre || {};
  const contexte = [
    'Produit' + (maison ? 's (une maison : plusieurs produits liés sous une marque)' : '') + ' : ' + X.produit(b),
    'Études de l\'équipe : ' + X.etudes(b),
    offre.prix ? 'Offre d\'Ava : ' + JSON.stringify({ prix: offre.prix, angle: offre.angle, promesse: offre.promesse, public: offre.public_cible, lots: (offre.lots || []).map((l) => l.quantite + ' pour ' + l.remise_pct + ' % de remise') }) : '',
    (b.source || {}).notes ? 'Notes de Louis (à respecter) : ' + b.source.notes : ''
  ].filter(Boolean).join('\n\n');
  // 1. Oscar : trois territoires
  const system = `Tu es Oscar, directeur de création. Tu as fait décoller des marques d'un seul produit (ou d'une petite collection) en France : tu sais qu'on n'achète pas un objet mais une idée qu'on peut raconter en une phrase. Tu proposes trois territoires créatifs TRÈS différents (pas trois variantes du même), pour une marque qui naît.
Chaque territoire part d'une vérité du client trouvée dans la voix du client (ses mots, son moment, sa gêne ou son envie), prend parti contre quelque chose du quotidien, donne au produit un rituel précis, un totem visuel que la marque répète partout, une série de contenus qui se renouvelle sans s'user, une offre qui porte un nom, et un coup de lancement de moins de 300 euros.
Le génie, c'est le décalage juste : un angle que personne n'a pris dans les études de Victor, qui fait sourire ou qui touche, et qui reste vrai. Pas de promesse que le produit ne tient pas, pas de chiffre inventé, pas de fondateur ni d'histoire inventés, rien de médical. Une idée doit pouvoir se filmer avec le vrai produit.
${maison ? 'C\'est une maison : l\'idée doit tenir toute la collection, pas un seul produit.' : ''}
Français, phrases courtes, sans tiret long, sans formule creuse (« révolutionnaire », « unique », « incontournable » sont interdits).`;
  const r1 = await X.appel(db, c, { system, prompt: contexte, outil: OUTIL_CONCEPT, maxTokens: 6000 });
  const territoires = X.tableau(r1.s.territoires).map(net).filter(valable).slice(0, 3);
  if (!territoires.length) return { dossier: null, cout: r1.cout };
  // 2. le jury : six critères, le meilleur aiguisé
  const systemJ = `Tu es le jury de création de l'agence : une directrice de la stratégie, un acheteur qui ressemble au client, et une juriste de la publicité. Vous recevez les territoires d'Oscar. Vous notez chacun de 1 à 10 sur six critères : surprise (on ne l'a jamais vu dans cette catégorie), vérité du client (ça part de ce qu'il vit vraiment), différence (aucun concurrent étudié ne peut le dire), contenu à répétition (la série tient cinquante épisodes), crédibilité (le vrai produit le prouve, aucune promesse fausse, rien d'illégal), simplicité (une phrase suffit). Soyez durs : un 8 se mérite.
Vous gardez le meilleur et vous l'aiguisez : vous dites ce qui était faible, puis vous rendez la version finale, plus nette, plus surprenante, toujours vraie (vous pouvez prendre une bonne idée d'un autre territoire si elle le sert). La version finale garde tous les champs.
Français, phrases courtes, sans tiret long.`;
  const promptJ = contexte + '\n\nLes territoires d\'Oscar :\n' + territoires.map((t, k) => (k + 1) + '. ' + JSON.stringify(t)).join('\n');
  let r2 = null;
  // (un jury qui ne répond pas, ou rien, ou le budget du jour épuisé entre les deux : les idées d'Oscar ne sont pas
  // perdues, la meilleure reste, marquée « sans jury »)
  try { r2 = await X.appel(db, c, { system: systemJ, prompt: promptJ, outil: OUTIL_JURY, maxTokens: 5000 }); }
  catch (e) { if (e && ['surcharge', 'temps', 'claude', 'budget'].indexOf(e.code) >= 0) r2 = null; else throw e; }
  const j = X.obj(r2 && r2.s);
  const notes = territoires.map((t, k) => {
    const n = X.obj(X.tableau(j.notes).find((x) => Number(X.obj(x).numero) === k + 1) || X.tableau(j.notes)[k]);
    const v = {}; Object.keys(CRITERES).forEach((cr) => { v[cr] = X.entier(n[cr], 1, 10, 5); });
    return Object.assign({ numero: k + 1, remarque: X.propre(n.remarque, 240) }, v, { score: score(v) });
  });
  // (le choix du jury, s'il désigne un territoire ; sinon le mieux noté)
  let choisi = X.entier(j.choisi, 1, territoires.length, 0) - 1;
  if (choisi < 0 || !territoires[choisi]) choisi = notes.slice().sort((a, b2) => b2.score - a.score)[0].numero - 1;
  const final = net(j.concept);
  const concept = valable(final) ? final : territoires[choisi];
  return {
    dossier: { territoires, jury: { notes, choisi, avis: X.propre(j.avis, 400), faiblesses: X.liste(j.faiblesses, 5).map((x) => X.propre(x, 200)), juge: !!r2 }, concept, criteres: CRITERES, le: new Date().toISOString() },
    cout: r1.cout + (r2 ? r2.cout : 0)
  };
}

// Le concept, en court, pour les études que lisent les autres agents
function court(d) {
  const c = X.obj(X.obj(d).concept);
  if (!c.idee) return undefined;
  return { nom: c.nom, idee: c.idee, insight: c.insight, tension: c.tension, rituel: c.rituel, totem: c.totem, manifeste: c.manifeste, serie: c.serie && c.serie.nom ? { nom: c.serie.nom, format: c.serie.format } : undefined,
    offre_signature: c.offre_signature, coup: c.coup, mots: c.mots, jamais: c.jamais, collection: c.collection || undefined };
}

module.exports = { CRITERES, POIDS, OUTIL_CONCEPT, OUTIL_JURY, score, net, concevoir, court };
