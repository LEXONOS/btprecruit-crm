// Le pôle marque, cinq spécialistes :
// - Léna, stratège : la niche, la plateforme de marque (promesse, positionnement, valeurs, archétype, manifeste) ;
// - Arthur, naming : dix noms, les conflits de marques cherchés sur le web, les domaines vérifiés au registre, le
//   slogan, le ton et le lexique ;
// - Salomé, directrice artistique : la direction, la palette, les typographies, la direction photo, les règles ;
// - Clémence, designer du logo : trois pistes, symboles en vrai vectoriel (Recraft V4.1) et mot du logo dessiné dans
//   la typographie de la marque (fontkit) : horizontal, vertical, mot, symbole, icône, et les versions inversées ;
// (Élise, studio 3D, est dans modele3d.js : le vrai produit reconstruit en 3D depuis ses photos, jamais une image
// inventée.)
'use strict';
const X = require('./commun');
const DA = require('../directions');
const O = require('../outils');
const IM = require('../images');
const SVG = require('../svg');
const { court } = require('../../util');

const S = { type: 'string' };
const L = { type: 'array', items: S };
const ARCHETYPES = ['innocent', 'sage', 'explorateur', 'rebelle', 'magicien', 'heros', 'amoureux', 'bouffon', 'citoyen', 'soignant', 'createur', 'souverain'];

/* ── Léna : la plateforme de marque ── */
const OUTIL_PLATEFORME = {
  name: 'plateforme', description: 'Rend la plateforme de marque.',
  input_schema: { type: 'object', required: ['niche', 'mission', 'promesse', 'positionnement', 'valeurs', 'archetype', 'personnalite', 'piliers', 'manifeste'], properties: {
    niche: { type: 'object', required: ['nom', 'client', 'ennemi'], properties: { nom: S, client: { type: 'string', description: 'le client idéal en une phrase' }, ennemi: { type: 'string', description: 'ce contre quoi la marque se bat (la gêne, l\'habitude, le défaut du marché)' }, territoire: { type: 'string', description: 'l\'univers de la marque (lieux, moments, sensations)' } } },
    mission: { type: 'string', description: 'Pourquoi la marque existe, une phrase.' }, vision: S, promesse: { type: 'string', description: 'La promesse au client, une phrase vraie.' },
    positionnement: { type: 'object', required: ['pour', 'qui', 'categorie', 'benefice', 'contrairement_a', 'preuve'], properties: { pour: S, qui: { type: 'string', description: 'le besoin' }, categorie: S, benefice: S, contrairement_a: S, preuve: { type: 'string', description: 'pourquoi le croire (un fait du produit)' } } },
    valeurs: { type: 'array', items: { type: 'object', required: ['nom', 'sens', 'jamais'], properties: { nom: S, sens: S, jamais: { type: 'string', description: 'ce que la marque ne fera jamais au nom de cette valeur' } } } },
    archetype: { type: 'string', enum: ARCHETYPES }, archetype_raison: S,
    personnalite: { type: 'array', items: S, description: 'trois à cinq traits' }, pas_nous: { type: 'array', items: S, description: 'ce qu\'elle n\'est pas' },
    piliers: { type: 'array', items: { type: 'object', required: ['titre', 'preuve'], properties: { titre: S, preuve: S } }, description: 'Les trois messages qu\'on répète partout, avec leur preuve.' },
    manifeste: { type: 'string', description: 'Quatre à six phrases, sans histoire inventée.' }, raisons_de_croire: L } }
};
async function plateforme(db, c, b) {
  const system = `Tu es Léna, stratège de marque. Tu construis la plateforme d'une marque d'un seul produit, sur les études de l'équipe (marché, niche, concurrents, voix du client). Tu choisis la niche (en général celle que Camille recommande, sauf vraie raison) et tu bâtis tout autour : une marque de niche parle à quelqu'un de précis, contre un ennemi précis, avec des mots à elle.
Rien d'inventé : pas de fondateur, pas d'histoire, pas de date de création, pas de chiffre. La preuve vient des faits du produit. Français, phrases courtes, sans tiret long, sans formule creuse.`;
  const prompt = ['Produit : ' + X.produit(b), 'Études : ' + X.etudes(b), 'Offre : ' + JSON.stringify({ prix: (b.offre || {}).prix, angle: (b.offre || {}).angle, promesse: (b.offre || {}).promesse }), (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_PLATEFORME, maxTokens: 3500 });
  const s = r.s, n = X.obj(s.niche), p = X.obj(s.positionnement);
  return {
    dossier: {
      niche: { nom: X.propre(n.nom, 80), client: X.propre(n.client, 240), ennemi: X.propre(n.ennemi, 200), territoire: X.propre(n.territoire, 240) },
      mission: X.propre(s.mission, 240), vision: X.propre(s.vision, 240), promesse: X.propre(s.promesse, 200),
      positionnement: { pour: X.propre(p.pour, 160), qui: X.propre(p.qui, 160), categorie: X.propre(p.categorie, 120), benefice: X.propre(p.benefice, 200), contrairement_a: X.propre(p.contrairement_a, 200), preuve: X.propre(p.preuve, 200) },
      valeurs: X.tableau(s.valeurs).filter((v) => v && v.nom).slice(0, 4).map((v) => ({ nom: X.propre(v.nom, 40), sens: X.propre(v.sens, 200), jamais: X.propre(v.jamais, 200) })),
      archetype: X.choix(s.archetype, ARCHETYPES, 'createur'), archetype_raison: X.propre(s.archetype_raison, 240), personnalite: X.liste(s.personnalite, 5), pas_nous: X.liste(s.pas_nous, 5),
      piliers: X.tableau(s.piliers).filter((x) => x && x.titre).slice(0, 3).map((x) => ({ titre: X.propre(x.titre, 80), preuve: X.propre(x.preuve, 200) })), manifeste: X.propre(s.manifeste, 900), raisons_de_croire: X.liste(s.raisons_de_croire, 5), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Arthur : le nom, le slogan, la voix ── */
const TYPES_NOM = ['evocateur', 'invente', 'compose', 'metaphore', 'descriptif'];
const OUTIL_NAMING = {
  name: 'naming', description: 'Rend les noms candidats, le slogan et l\'identité verbale.',
  input_schema: { type: 'object', required: ['candidats', 'slogan', 'ton', 'lexique'], properties: {
    candidats: { type: 'array', description: 'Huit à dix noms, du meilleur au moins bon.', items: { type: 'object', required: ['nom', 'type', 'raison', 'score'], properties: { nom: S, type: { type: 'string', enum: TYPES_NOM }, raison: S, prononciation: S, risques: S, conflit: { type: 'boolean', description: 'true si une marque proche existe dans le même secteur (vu en cherchant)' }, score: { type: 'integer', minimum: 1, maximum: 10 } } } },
    slogan: { type: 'string', description: '60 caractères au plus, concret.' }, slogans_alternatifs: L,
    ton: { type: 'object', required: ['description', 'on_dit', 'on_ne_dit_pas'], properties: { description: S, on_dit: { type: 'array', items: S, description: 'trois phrases exemples dans la voix de la marque' }, on_ne_dit_pas: { type: 'array', items: S, description: 'trois phrases à ne jamais écrire' } } },
    lexique: { type: 'object', properties: { mots_marque: L, mots_bannis: L } },
    conflits: { type: 'array', items: { type: 'object', properties: { nom: S, constat: S, url: S } } }, sources: { type: 'array', items: { type: 'object', properties: { titre: S, url: S } } } } }
};
async function naming(db, c, b) {
  const system = `Tu es Arthur, spécialiste du naming et de l'identité verbale. Un bon nom de marque e-commerce : court (4 à 9 lettres), facile à dire et à écrire en français, mémorisable, évocateur de la niche sans être descriptif plat (« Lumo », pas « LampePro »), libre (pas de marque proche dans le même secteur), et qui supporte un domaine .fr ou .com.
Pour tes meilleurs candidats, tu cherches sur le web s'il existe déjà une marque proche dans le même secteur (sites, réseaux, marques déposées) et tu le dis. La tour vérifiera ensuite les domaines au registre.
Si Louis donne un nom dans ses notes, il est premier avec la note 10. Le slogan est une image ou un bénéfice, jamais une généralité. Le ton sert la plateforme de Léna. Français, sans tiret long.`;
  // les noms de ses autres boutiques : une deuxième « Lumo » mélangerait les clients, les emails, les factures et les pubs
  const pris = Array.from(new Set((await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, select: 'id,nom,marque' }).catch(() => []))
    .filter((x) => x.id !== b.id).map((x) => String((x.marque || {}).nom || '').trim()).filter((x) => x.length >= 2)));
  const prompt = ['Plateforme : ' + JSON.stringify(X.obj((b.dossier || {}).plateforme)), 'Produit : ' + X.produit(b), 'Études : ' + X.etudes(b), (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : '',
    pris.length ? 'Noms déjà pris par ses autres boutiques, à ne pas reprendre ni imiter de près : ' + pris.slice(0, 30).join(', ') : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_NAMING, recherches: 3, maxTokens: 3500 });
  const s = r.s, t = X.obj(s.ton), lx = X.obj(s.lexique);
  const candidats = X.tableau(s.candidats).map((x) => ({ nom: X.propre((x || {}).nom, 30).replace(/[^\p{L}\p{N} '&.-]/gu, '').trim(), type: X.choix((x || {}).type, TYPES_NOM, 'evocateur'), raison: X.propre((x || {}).raison, 240), prononciation: X.propre((x || {}).prononciation, 60), risques: X.propre((x || {}).risques, 200), conflit: (x || {}).conflit === true, score: X.entier((x || {}).score, 1, 10, 5) }))
    .filter((x, i, tt) => x.nom.length >= 2 && tt.findIndex((y) => y.nom.toLowerCase() === x.nom.toLowerCase()) === i).slice(0, 10);
  const deja = new Set(pris.map((x) => x.toLowerCase()));
  candidats.forEach((x) => { if (deja.has(x.nom.toLowerCase())) { x.conflit = true; x.risques = 'Déjà le nom d\'une de tes boutiques.' + (x.risques ? ' ' + x.risques : ''); } });
  // les domaines des six meilleurs, vérifiés au registre de Vercel
  const top = candidats.filter((x) => !x.conflit).slice(0, 6);
  const doms = await O.domainesLibres(top.map((x) => x.nom)).catch(() => []);
  candidats.forEach((x) => { x.domaines = doms.filter((d) => d.nom === x.nom).map((d) => ({ domaine: d.domaine, libre: d.libre })); });
  const libre = (x) => x.domaines.some((d) => d.libre === true);
  const verifie = doms.some((d) => d.libre != null);
  const retenu = candidats.find((x) => !x.conflit && (!verifie || libre(x))) || candidats.find((x) => !x.conflit) || candidats[0] || { nom: 'Ma boutique', domaines: [] };
  return {
    retenu, dossier: {
      candidats, retenu: retenu.nom, domaines_verifies: verifie, slogan: X.propre(s.slogan, 90), slogans_alternatifs: X.liste(s.slogans_alternatifs, 4),
      ton: { description: X.propre(t.description, 300), on_dit: X.liste(t.on_dit, 4), on_ne_dit_pas: X.liste(t.on_ne_dit_pas, 4) }, lexique: { mots_marque: X.liste(lx.mots_marque, 12), mots_bannis: X.liste(lx.mots_bannis, 12) },
      conflits: X.tableau(s.conflits).filter((x) => x && x.nom).slice(0, 8).map((x) => ({ nom: X.propre(x.nom, 60), constat: X.propre(x.constat, 200), url: X.lienSur(x.url) })), sources: X.sources(s.sources), le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Salomé : la charte graphique ── */
const ROLES = ['principale', 'secondaire', 'accent', 'fond', 'surface', 'texte', 'neutre'];
function outilCharte() {
  return {
    name: 'charte', description: 'Rend la charte graphique.',
    input_schema: { type: 'object', required: ['direction', 'accent', 'palette', 'typo_titres', 'typo_texte', 'typo_logo', 'logo_poids', 'logo_casse', 'hero', 'photo', 'regles', 'raison'], properties: {
      direction: { type: 'string', enum: DA.IDS }, accent: { type: 'string', description: 'hexadécimal, la couleur des boutons et des accents' }, raison: S,
      palette: { type: 'array', description: 'Cinq à sept couleurs nommées.', items: { type: 'object', required: ['role', 'nom', 'hex', 'usage'], properties: { role: { type: 'string', enum: ROLES }, nom: S, hex: S, usage: S } } },
      typo_titres: { type: 'string', enum: DA.CLES_POLICES }, typo_texte: { type: 'string', enum: DA.CLES_POLICES }, typo_logo: { type: 'string', enum: DA.CLES_POLICES },
      logo_poids: { type: 'integer', minimum: 300, maximum: 900 }, logo_casse: { type: 'string', enum: ['normale', 'majuscules', 'minuscules'] }, logo_espacement: { type: 'number', minimum: -0.04, maximum: 0.3, description: 'interlettrage en em' },
      hero: { type: 'string', enum: Object.keys(DA.HEROS) },
      photo: { type: 'object', properties: { lumiere: S, decors: L, cadrages: L, accessoires: L, a_eviter: L } }, iconographie: S,
      regles: { type: 'object', properties: { faire: L, ne_pas_faire: L } } } }
  };
}
// La direction voulue par Louis pour une maison (ou celle de la maison d'un produit), sinon rien
function directionImposee(b) {
  const d = String(((b && b.source) || {}).direction || '');
  return DA.DIRECTIONS[d] ? d : null;
}
async function charte(db, c, b, images) {
  const imposee = directionImposee(b);
  const system = `Tu es Salomé, directrice artistique. Tu poses la charte graphique de la marque à partir de sa plateforme, de sa niche et du produit (tu vois ses photos).
La vitrine a une seule mise en page ; tu choisis son visage : une direction du catalogue (formes, rythme, mouvement), l'accent, et les typographies parmi la bibliothèque de la tour. Règles de typographie : un contraste de rôles net (une police de titre qui a du caractère, une police de texte très lisible), jamais deux polices d'affichage ensemble, une police à une seule graisse seulement pour les titres. La typo du logo peut être celle des titres ou une autre, choisie pour le nom de la marque.
La palette sert la niche et existe dans le produit ou son univers ; la tour garantit la lisibilité (contrastes) quoi que tu proposes. Le héros « immersif » demande une vraie photo d'ambiance du fournisseur (aucune n'est inventée). La direction photo doit être assez précise pour qu'un photographe ou une IA la suive.
Catalogue des directions : ${JSON.stringify(DA.catalogue().map((d) => ({ id: d.id, nom: d.nom, pitch: d.pitch, pour: d.pour })))}
Bibliothèque de polices : ${JSON.stringify(DA.POLICES)}${imposee ? `
La direction est IMPOSÉE par le fondateur : « ${imposee} » (${DA.DIRECTIONS[imposee].pitch}). Choisis-la, garde ses polices (${DA.DIRECTIONS[imposee].polices.titre} pour les titres comme pour le texte), et fais le reste dans son esprit : un accent sobre qui existe dans les matières des produits, une direction photo d'intérieurs d'architecte (lumière naturelle, volumes, matières vraies, peu d'objets), des règles strictes.` : ''}`;
  const prompt = ['Plateforme : ' + JSON.stringify(X.obj((b.dossier || {}).plateforme)), 'Marque : ' + X.marque(b), 'Produit : ' + X.produit(b), (b.source || {}).notes ? 'Notes de Louis (surtout s\'il donne des couleurs) : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: outilCharte(), images: images || [], maxTokens: 3000 });
  const s = r.s, ph = X.obj(s.photo), rg = X.obj(s.regles);
  // (une direction imposée par Louis à la création de la maison, « architecture » : elle garde ses polices, Salomé choisit
  // l'accent, la palette nommée, la direction photo et les règles)
  const direction = imposee || X.choix(s.direction, DA.IDS, DA.pourCategorie((b.produit || {}).categorie));
  const da = DA.composer({ direction, accent: s.accent, hero: s.hero, raison: X.propre(s.raison, 400), polices: imposee ? {} : { titre: s.typo_titres, texte: s.typo_texte } });
  const p = da.palette;
  const palette = X.tableau(s.palette).filter((x) => x && X.hexa(x.hex)).slice(0, 7).map((x) => ({ role: X.choix(x.role, ROLES, 'neutre'), nom: X.propre(x.nom, 40), hex: X.hexa(x.hex), usage: X.propre(x.usage, 160) }));
  const pol = DA.policesDe(da);
  return {
    da, dossier: {
      direction, nom_direction: da.nom, raison: X.propre(s.raison, 400), palette,
      palette_site: { fond: p.fond, surface: p.surface, encre: p.encre, doux: p.doux, accent: p.accent, bouton: p.btn, texte_bouton: p.sur_btn, contrastes: p.contrastes },
      typos: { titres: pol.titre, texte: pol.texte, logo: X.choix(s.typo_logo, DA.CLES_POLICES, pol.titre), logo_poids: X.entier(s.logo_poids, 300, 900, 600), logo_casse: X.choix(s.logo_casse, ['normale', 'majuscules', 'minuscules'], 'normale'), logo_espacement: X.nombre(s.logo_espacement, -0.04, 0.3, 0) },
      hero_voulu: X.choix(s.hero, Object.keys(DA.HEROS), da.hero), photo: { lumiere: X.propre(ph.lumiere, 200), decors: X.liste(ph.decors, 6), cadrages: X.liste(ph.cadrages, 6), accessoires: X.liste(ph.accessoires, 6), a_eviter: X.liste(ph.a_eviter, 6) },
      iconographie: X.propre(s.iconographie, 240), regles: { faire: X.liste(rg.faire, 8), ne_pas_faire: X.liste(rg.ne_pas_faire, 8) }, le: new Date().toISOString()
    }, cout: r.cout
  };
}

/* ── Clémence : le logo ── */
const FORMES = ['symbole', 'monogramme', 'embleme', 'mot_seul'];
const OUTIL_LOGO = {
  name: 'logos', description: 'Rend trois pistes de logo.',
  input_schema: { type: 'object', required: ['pistes'], properties: {
    pistes: { type: 'array', description: 'Exactement trois pistes différentes.', items: { type: 'object', required: ['nom', 'idee', 'forme', 'pourquoi'], properties: {
      nom: { type: 'string', description: 'le nom de la piste (« La goutte de lumière »)' }, idee: S, forme: { type: 'string', enum: FORMES },
      symbole_prompt: { type: 'string', description: 'En anglais : la description du SYMBOLE seul pour un générateur de logos vectoriels (formes, métaphore, style), sans aucun texte ni lettre. Vide pour « mot_seul ».' },
      couleur: { type: 'string', enum: ['encre', 'accent', 'les_deux'] }, pourquoi: S } } } } }
};
function casse(x) { return x === 'majuscules' ? 'uppercase' : x === 'minuscules' ? 'lowercase' : 'normal'; }
async function pistesLogo(db, c, b) {
  const system = `Tu es Clémence, designer de logos. Tu proposes trois pistes vraiment différentes pour la marque : par exemple un symbole qui porte une métaphore de la niche, un monogramme construit sur l'initiale, et un logo typographique pur (« mot_seul ») quand le nom suffit.
Un bon logo de marque e-commerce tient en 24 pixels (icône d'onglet, avatar de réseau), se lit en une couleur, ne contient ni dégradé ni détail fin, et ne ressemble à aucun logo connu. Pour chaque symbole, tu écris en anglais une description précise pour un générateur vectoriel : la forme, la métaphore, le style (flat, geometric, bold, minimal), sans texte.
Le mot du logo sera dessiné par la tour dans la typographie de la charte : tu ne décris que le symbole.`;
  const prompt = ['Marque : ' + X.marque(b), 'Charte : ' + JSON.stringify((X.obj((b.dossier || {}).charte)).typos || {}) + ' ' + JSON.stringify(X.obj((b.dossier || {}).charte).palette_site || {}), 'Produit : ' + X.produit(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_LOGO, maxTokens: 2000 });
  const pistes = X.tableau(r.s.pistes).filter((p) => p && p.nom).slice(0, 3).map((p) => ({ nom: X.propre(p.nom, 60), idee: X.propre(p.idee, 300), forme: X.choix(p.forme, FORMES, 'symbole'), symbole_prompt: court(String(p.symbole_prompt || '').replace(/[<>]/g, ''), 700), couleur: X.choix(p.couleur, ['encre', 'accent', 'les_deux'], 'accent'), pourquoi: X.propre(p.pourquoi, 300) }));
  if (!pistes.length) pistes.push({ nom: 'Le nom seul', idee: 'Le nom de la marque, dessiné dans sa typographie.', forme: 'mot_seul', symbole_prompt: '', couleur: 'encre', pourquoi: 'La piste la plus sûre.' });
  return { dossier: { pistes, etape: 'pistes', le: new Date().toISOString() }, cout: r.cout };
}
// Le gabarit des fichiers d'un logo. 1 : cinq versions, où le symbole de Recraft était recopié avec son étiquette de
// provenance (fichiers illisibles pour le navigateur). 2 : le symbole assaini, détouré et resserré, les versions
// inversées, l'icône au symbole, chaque fichier relu par l'analyseur strict avant d'être rangé.
const GABARIT = 2;
// ce qu'il faut pour dessiner le logo de cette boutique : son nom, la typographie et les couleurs de sa charte
function trait(b) {
  const ch = X.obj((b.dossier || {}).charte), ty = ch.typos || {}, p = (b.da || {}).palette || DA.palette({ direction: (b.da || {}).direction });
  return { nom: (b.marque || {}).nom || b.nom || 'Marque', typo: ty.logo || DA.policesDe(b.da || {}).titre, poids: ty.logo_poids || 600, casse: casse(ty.logo_casse), espacement: ty.logo_espacement || 0, encre: p.encre, accent: p.accent, fond: p.fond, surAccent: p.sur_btn || '#ffffff' };
}
// Les versions d'une piste, composées, relues une à une, rangées. brut : le SVG du symbole (ou rien, pour un logo
// typographique). Un symbole illisible ou vide est écarté : la piste reste, dessinée avec le mot seul.
async function rangerVersions(b, base, brut, erreurs, nomPiste) {
  let versions = null, avecSymbole = false;
  if (brut) {
    try { versions = O.composer(Object.assign({}, base, { symbole: brut })); Object.values(versions).forEach((v) => SVG.valider(v)); avecSymbole = true; }
    catch (e) { versions = null; erreurs.push(nomPiste + ' : symbole écarté (' + X.propre(e.message, 140) + ')'); }
  }
  if (!versions) { versions = O.composer(base); Object.values(versions).forEach((v) => SVG.valider(v)); }
  const fichiers = {}, dims = {};
  const graine = O.sha1(Object.values(versions).join('')).slice(0, 10);
  for (const [v, svg] of Object.entries(versions)) {
    const chemin = 'b/' + b.id + '/marque/' + graine + '-' + v + '.svg';
    await IM.deposerFichier(chemin, Buffer.from(svg), 'image/svg+xml');
    fichiers[v] = chemin;
    const vb = O.boite(svg);
    if (vb) dims[v] = [Math.round(vb[2] * 10) / 10, Math.round(vb[3] * 10) / 10];
  }
  return { fichiers, dims, graine, symbole: avecSymbole };
}
// Les trois pistes dessinées : symboles chez fal (si le compte a sa clé), mot du logo et versions par la tour
async function dessinerLogos(db, c, b) {
  const d = X.obj((b.dossier || {}).logo), base = trait(b), p = (b.da || {}).palette || DA.palette({ direction: (b.da || {}).direction });
  const nom = base.nom;
  const falOk = !!(c.secrets || {}).fal;
  // les lettres d'abord : sans elles aucune piste ne se dessine, et un symbole payé chez fal serait perdu
  await O.pret();
  let cout = 0;
  const erreurs = [];
  const concepts = [];
  for (const piste of X.tableau(d.pistes)) {
    let brut = null;
    if (piste.forme !== 'mot_seul' && piste.symbole_prompt && falOk) {
      const couleurs = piste.couleur === 'encre' ? [p.encre] : piste.couleur === 'les_deux' ? [p.accent, p.encre] : [p.accent];
      const pr = piste.symbole_prompt + '. Minimal flat vector logo mark, single centered symbol, bold simple geometric shapes, works at 24 pixels, ' + (piste.forme === 'monogramme' ? 'built on the letter ' + nom.charAt(0).toUpperCase() + ', ' : '') + 'no text, no words, no letters except the monogram, no gradients, no mockup, plain white background.';
      try { const r = await O.symbole(db, c, pr, couleurs, '#ffffff'); brut = r.brut; cout += r.cout; }
      catch (e) { erreurs.push(piste.nom + ' : ' + X.propre(e.message, 160)); }
    }
    let r;
    try { r = await rangerVersions(b, base, brut, erreurs, piste.nom); } catch (e) { erreurs.push(piste.nom + ' : ' + X.propre(e.message, 160)); continue; }
    // le fichier de fal, tel qu'il est arrivé (son étiquette de provenance comprise) : gardé à part, jamais publié ni
    // affiché. Il sert à redessiner les versions sans repayer le symbole.
    let source = null;
    if (r.symbole) { source = 'b/' + b.id + '/marque/' + r.graine + '-source.txt'; await IM.deposerFichier(source, Buffer.from(brut), 'text/plain').catch(() => { source = null; }); }
    concepts.push({ nom: piste.nom, idee: piste.idee, pourquoi: piste.pourquoi, forme: r.symbole ? piste.forme : 'mot_seul', symbole: r.symbole, fichiers: r.fichiers, dims: r.dims, graine: r.graine, source });
  }
  if (!concepts.length) throw new Error('aucun logo n\'a pu être dessiné (' + (erreurs[0] || 'erreur inconnue') + ')');
  const choisi = Math.max(0, concepts.findIndex((x) => x.symbole));
  return { identite: { logos: concepts, choisi, typo: base.typo, gabarit: GABARIT, le: new Date().toISOString() }, dossier: Object.assign({}, d, { etape: 'fait', sans_fal: !falOk, erreurs }), cout };
}
// Des logos d'un gabarit plus ancien : leurs fichiers sont à refaire
function aRecomposer(b) {
  const id = X.obj(b.identite);
  return Number(id.version) !== 2 && X.tableau(id.logos).length > 0 && Number(id.gabarit || 1) < GABARIT && Number(X.obj(id.reparation).essais || 0) < 4;
}
// Redessine toutes les versions des logos déjà faits, depuis leurs symboles déjà payés : aucun appel à fal. Le
// logo choisi reste choisi. Un symbole qu'on ne peut pas relire au stockage arrête tout (on réessaiera) ; un symbole
// relu mais inutilisable est écarté, sa piste reste en mot seul.
async function recomposer(db, c, b) {
  const id = X.obj(b.identite), base = trait(b);
  await O.pret();
  const erreurs = [];
  const logos = [];
  for (const x of X.tableau(id.logos)) {
    const origine = x.source || X.obj(x.fichiers).symbole;
    const brut = x.symbole && origine ? (await IM.lire(origine)).toString('utf8') : null;
    const r = await rangerVersions(b, base, brut, erreurs, x.nom || 'Logo');
    // sans fichier source (gabarit 1), l'ancien fichier du symbole en tient lieu : il porte le dessin d'origine et son étiquette
    logos.push(Object.assign({}, x, { forme: r.symbole ? x.forme : 'mot_seul', symbole: r.symbole, fichiers: r.fichiers, dims: r.dims, graine: r.graine, source: x.source || (r.symbole ? origine : null) }));
  }
  return { identite: Object.assign({}, id, { logos, gabarit: GABARIT, typo: base.typo, recompose_le: new Date().toISOString(), reparation: null }), erreurs };
}

/* ── Le studio de marque (depuis le 19 décembre 2026) ──
   Clémence ne commande plus de symbole à un générateur d'images (il rendait du clip-art). Elle compose trois pistes
   d'identité complètes, typographiques comme les marques qui durent : un caractère de la typothèque, une casse, un
   monogramme, un sceau, la direction et l'accent de la boutique, ses polices. La tour les dessine en vrais tracés et les
   pose sur une planche (logo sur ses fonds, icône, sceau, palette, caractères, boutique, réseaux, colis). Salomé, la
   directrice artistique, regarde les trois planches rendues en image, note, corrige ce qui se corrige (casse, approche,
   graisse, monogramme, accent, polices) et dit laquelle elle retient. Rien ne va sur la boutique avant que Louis
   choisisse une piste lui-même. */
const TY = require('../typotheque');
const LT = require('../logotype');
const PL = require('../planche');
const RA = require('../raster');
const T = require('../../sites/theme');
const FORMES_MONO = ['cercle', 'carre', 'arrondi'];
function outilPistes() {
  return {
    name: 'pistes_marque', description: 'Rend trois pistes d\'identité complètes.',
    input_schema: { type: 'object', required: ['pistes'], properties: {
      pistes: { type: 'array', description: 'Exactement trois pistes vraiment différentes (au moins deux genres de caractère différents).', items: { type: 'object', required: ['nom', 'idee', 'pourquoi', 'typo', 'casse', 'monogramme', 'icone', 'direction', 'accent', 'titres', 'texte', 'ligne_sceau'], properties: {
        nom: { type: 'string', description: 'le nom de la piste, deux à quatre mots (« Le salon d\'hiver »)' },
        idee: { type: 'string', description: 'une phrase pour Louis : ce que la piste raconte de la marque' },
        pourquoi: { type: 'string', description: 'pourquoi elle sert cette niche et ce client' },
        typo: { type: 'string', enum: TY.CLES, description: 'le caractère du logo, dans la typothèque' },
        casse: { type: 'string', enum: TY.CASSES },
        approche: { type: 'number', minimum: -0.04, maximum: 0.04, description: 'une nuance de l\'approche de la typothèque, en em ; 0 sauf vraie raison' },
        poids: { type: 'integer', minimum: 300, maximum: 900, description: 'facultatif : la graisse du logo' },
        monogramme: { type: 'string', enum: FORMES_MONO, description: 'la forme de l\'icône (l\'initiale sur un fond) : cercle, carré, carré arrondi' },
        icone: { type: 'string', enum: ['encre', 'accent'], description: 'la couleur du fond de l\'icône' },
        direction: { type: 'string', enum: DA.IDS, description: 'la direction de la boutique pour cette piste' },
        accent: { type: 'string', description: 'hexadécimal : la couleur de la marque' },
        titres: { type: 'string', enum: DA.CLES_POLICES, description: 'la police des titres de la boutique' },
        texte: { type: 'string', enum: DA.CLES_POLICES, description: 'la police du texte de la boutique' },
        ligne_sceau: { type: 'string', description: 'deux à quatre mots pour le bas du sceau : la catégorie ou une promesse courte, vraie' } } } } } }
  };
}
async function pistesMarque(db, c, b, images) {
  const system = `Tu es Clémence, designer d'identité visuelle dans une agence de marque. Tu proposes trois pistes d'identité complètes pour une marque e-commerce d'un produit. Une identité qui fait « vraie marque » est typographique : un caractère choisi pour ce qu'il dit, bien composé (la tour règle l'approche, le crénage et la graisse comme un graphiste), une initiale qui fait l'icône, un sceau pour les étiquettes et les colis, une couleur, des polices pour la boutique. Pas de pictogramme, pas de dessin : c'est ce qui donnait des logos de clip-art.
Tes trois pistes, comme une agence les présente : la piste 1 prolonge la charte de Salomé (sa direction, sa couleur d'accent, ses polices de boutique), avec le caractère de logo qui lui va ; la piste 2 est un écart maîtrisé ; la piste 3 est la plus audacieuse qui reste vendable. Elles sont vraiment différentes : au moins deux genres de caractère (serif, sans, ronde, slab), des couleurs différentes. Chacune doit pouvoir être la marque.
Règles de métier : les capitales espacées disent le classique et le luxe ; les minuscules disent la proximité et la tech simple ; la casse normale va presque partout. Une icône en cercle va aux caractères classiques, un carré arrondi aux marques d'objets techniques et d'applications ; un caractère fin ou très contrasté se lit mieux en icône sur fond d'encre que sur l'accent. L'accent existe dans le produit ou son univers ; pas de terre cuite sur crème, pas de néon sur noir (les couleurs des sites faits par une IA). Les polices de la boutique : un contraste de rôles net, une police de texte très lisible, jamais deux polices d'affichage ensemble ; la police des titres peut être celle du logo si elle est lisible en titre.
Typothèque des logos : ${JSON.stringify(TY.catalogue())}
Directions de la boutique : ${JSON.stringify(DA.catalogue().map((d) => ({ id: d.id, nom: d.nom, pitch: d.pitch })))}
Polices de la boutique : ${JSON.stringify(DA.POLICES)}
Français, phrases courtes, sans tiret long.`;
  const ch = X.obj((b.dossier || {}).charte);
  const prompt = ['Marque : ' + X.marque(b), 'Plateforme : ' + JSON.stringify(X.obj((b.dossier || {}).plateforme)), 'Charte de Salomé (palette, direction photo, règles) : ' + JSON.stringify({ direction: ch.direction, palette: ch.palette, regles: ch.regles, typos: ch.typos }), 'Produit : ' + X.produit(b), (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: outilPistes(), images: images || [], maxTokens: 3500 });
  const pistes = X.tableau(r.s.pistes).filter((p) => p && p.nom).slice(0, 3).map(pisteNette);
  if (!pistes.length) throw new Error('Clémence n\'a rendu aucune piste');
  return { dossier: { pistes, etape: 'pistes', version: 2, le: new Date().toISOString() }, cout: r.cout };
}
// Une piste relue : tout ce qui vient du modèle est ramené à ce que la tour sait faire
function pisteNette(p) {
  p = p || {};
  const typo = X.choix(p.typo, TY.CLES, 'newsreader');
  const casseP = X.choix(p.casse, TY.CASSES, 'normale');
  const r = TY.reglage(typo, casseP, { approche: p.approche, poids: p.poids });
  const direction = X.choix(p.direction, DA.IDS, 'atelier');
  return {
    nom: X.propre(p.nom, 60) || 'Piste', idee: X.propre(p.idee, 300), pourquoi: X.propre(p.pourquoi, 300),
    typo, casse: r.casse, approche: Number.isFinite(Number(p.approche)) ? Math.max(-0.04, Math.min(0.04, Number(p.approche))) : 0, poids: p.poids != null ? r.poids : null,
    monogramme: X.choix(p.monogramme, FORMES_MONO, 'cercle'), icone: X.choix(p.icone, ['encre', 'accent'], 'encre'),
    direction, accent: X.hexa(p.accent) || X.hexa(DA.DIRECTIONS[direction].accent),
    titres: X.choix(p.titres, DA.CLES_POLICES, DA.DIRECTIONS[direction].polices.titre), texte: X.choix(p.texte, DA.CLES_POLICES, DA.DIRECTIONS[direction].polices.texte),
    ligne_sceau: X.propre(p.ligne_sceau, 40)
  };
}
// La boutique telle que la piste la ferait : la direction, l'accent, les polices (la vitrine, la planche et les logos
// partent de ce même calcul, pour que ce que Louis voit sur la planche soit ce que la boutique aura)
function daDePiste(p, b) {
  // (une direction imposée à la maison reste la sienne, avec ses polices : seule la couleur d'accent de la piste passe)
  const imposee = directionImposee(b);
  if (imposee) return DA.composer({ direction: imposee, accent: p.accent, hero: ((b || {}).da || {}).hero, polices: {} });
  return DA.composer({ direction: p.direction, accent: p.accent, hero: ((b || {}).da || {}).hero, polices: { titre: p.titres, texte: p.texte } });
}
function couleursDe(p, b) {
  const da = daDePiste(p, b), pal = da.palette, d = DA.DIRECTIONS[da.direction] || DA.DIRECTIONS.clinique;
  return { fond: pal.fond, surface: pal.surface, encre: pal.encre, doux: pal.doux, accent: pal.accent, surAccent: T.surCouleur(pal.accent, pal.sombre ? pal.fond : pal.encre), btn: pal.btn, surBtn: pal.sur_btn, ligne: pal.ligne || 'rgba(0,0,0,.1)', ligneForte: pal.sombre ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.25)', bande: pal.bande, surBande: pal.sur_bande, accentDoux: pal.accent_doux, rImg: d.formes.img, rBtn: d.formes.btn, sombre: !!pal.sombre };
}
// Ce que la planche montre de la boutique : son nom, son produit, son prix, ses puces, et une vraie photo (la première
// sans texte incrusté), jamais une image inventée
async function donneesPlanche(b) {
  const c = X.obj(b.contenu), o = X.obj(b.offre);
  const photo = (b.images || []).filter((i) => i && i.chemin && i.garde !== false && i.role !== 'ecarte' && !i.texte && !i.genere).sort((x, y) => (require('../index').photoPropre(y) ? 1 : 0) - (require('../index').photoPropre(x) ? 1 : 0) || (Number(x.ordre) || 0) - (Number(y.ordre) || 0))[0];
  // (le moteur de rendu lit le JPEG et le PNG : une photo dans un autre format, ou illisible, laisse la place à l'initiale)
  let uri = null;
  if (photo) {
    try {
      const buf = await IM.lire(photo.chemin);
      const type = buf && buf.length > 64 && buf.length < 1500000 ? (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF ? 'image/jpeg' : buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 ? 'image/png' : null) : null;
      if (type) uri = 'data:' + type + ';base64,' + buf.toString('base64');
    } catch (e) { uri = null; }
  }
  const prix = Number(o.prix);
  return { nom: (b.marque || {}).nom || b.nom || 'Marque', titre: X.propre(c.titre_produit || (b.produit || {}).nom_generique || '', 90), prix: Number.isFinite(prix) && prix > 0 ? prix.toFixed(2).replace('.', ',') + ' €' : '', slogan: X.propre((b.marque || {}).slogan || c.accroche || '', 90), puces: X.liste(c.puces, 3), texte: X.propre(c.accroche || '', 220), annonce: (o.livraison || {}).gratuite ? 'Livraison offerte' : 'Livraison suivie', photo: uri };
}
function dessiner(p, b, d, n) {
  const nom = (b.marque || {}).nom || b.nom || 'Marque';
  const c = couleursDe(p, b);
  const v = LT.versions(p, nom, { encre: c.encre, fond: c.fond, accent: c.accent, surAccent: c.surAccent }, p.ligne_sceau || (b.produit || {}).categorie || '');
  const planche = PL.planche(Object.assign({}, p, { poids_titres: ((DA.DIRECTIONS[p.direction] || {}).titre || {}).poids || 500 }), v, c, d, n);
  return { v, planche };
}
// Les fichiers d'une piste, relus par l'analyseur strict puis rangés ; la planche, en SVG et en image
async function rangerPiste(b, p, d, n) {
  let { v, planche } = dessiner(p, b, d, n);
  // la planche en image ; une photo que le moteur ne sait pas lire ne bloque rien : la planche se refait sans elle
  let png;
  try { png = await RA.png(planche, 1600); }
  catch (e) { if (!d.photo) throw e; ({ v, planche } = dessiner(p, b, Object.assign({}, d, { photo: null }), n)); png = await RA.png(planche, 1600); }
  const fichiers = {}, dims = {};
  const logos = ['mot', 'mot_inverse', 'mot_accent', 'monogramme', 'initiale', 'sceau', 'sceau_inverse'];
  logos.forEach((k) => SVG.valider(v[k]));
  const graine = O.sha1(logos.map((k) => v[k]).join('') + planche.length).slice(0, 10);
  for (const k of logos) {
    const chemin = 'b/' + b.id + '/marque/' + graine + '-' + k + '.svg';
    await IM.deposerFichier(chemin, Buffer.from(v[k]), 'image/svg+xml');
    fichiers[k] = chemin;
    const vb = O.boite(v[k]);
    if (vb) dims[k] = [Math.round(vb[2] * 10) / 10, Math.round(vb[3] * 10) / 10];
  }
  fichiers.planche = 'b/' + b.id + '/marque/' + graine + '-planche.svg';
  await IM.deposerFichier(fichiers.planche, Buffer.from(planche), 'image/svg+xml');
  fichiers.planche_png = 'b/' + b.id + '/marque/' + graine + '-planche.png';
  await IM.deposerFichier(fichiers.planche_png, png, 'image/png');
  return { fichiers, dims, graine };
}
const TRANSITOIRES = ['surcharge', 'temps', 'budget', 'credit', 'cle_absente', 'cle_illisible', 'cle_refusee', 'cle_espace'];
// Salomé juge les trois planches comme Louis les verra
const OUTIL_CRITIQUE = {
  name: 'critique_marque', description: 'Rend le jugement des planches de marque.',
  input_schema: { type: 'object', required: ['pistes', 'meilleure', 'avis'], properties: {
    pistes: { type: 'array', items: { type: 'object', required: ['numero', 'note', 'force', 'probleme', 'verdict'], properties: {
      numero: { type: 'integer', minimum: 1, maximum: 3 }, note: { type: 'integer', minimum: 1, maximum: 10 }, force: S, probleme: { type: 'string', description: 'le défaut principal, précis (« les capitales sont trop serrées », « l\'icône est illisible à 24 px »), ou « aucun »' },
      verdict: { type: 'string', enum: ['retenue', 'a_corriger', 'ecartee'] },
      corrections: { type: 'object', description: 'seulement ce qui corrige le défaut', properties: { casse: { type: 'string', enum: TY.CASSES }, approche: { type: 'number', minimum: -0.04, maximum: 0.04 }, poids: { type: 'integer', minimum: 300, maximum: 900 }, monogramme: { type: 'string', enum: FORMES_MONO }, icone: { type: 'string', enum: ['encre', 'accent'] }, accent: S, titres: { type: 'string', enum: DA.CLES_POLICES }, texte: { type: 'string', enum: DA.CLES_POLICES } } } } } },
    meilleure: { type: 'integer', minimum: 1, maximum: 3 }, avis: { type: 'string', description: 'trois phrases au plus pour Louis : laquelle tu retiens et pourquoi' } } }
};
async function critique(db, c, b, pistes, liens) {
  const system = `Tu es Salomé, directrice artistique. Tu juges trois planches de marque (images jointes, dans l'ordre des pistes) comme une directrice de création avant de les montrer au client. Ta grille : l'icône se lit-elle à 24 pixels ; le caractère dit-il la niche et le client ; la composition est-elle juste (casse, approche entre les lettres, graisse) ; la marque est-elle distincte (ni un site fait par une IA, ni une marque connue) ; la boutique, les réseaux et le colis forment-ils une même marque ; les couleurs vont-elles ensemble et avec le produit.
Une note de 8 ou plus veut dire que tu la montrerais telle quelle. Tu corriges ce qui se corrige par un réglage (casse, approche, graisse, forme ou couleur de l'icône, accent, polices de la boutique) ; tu ne réinventes pas la piste. Tu es exigeante et précise ; jamais de compliment creux. Français, sans tiret long.`;
  const prompt = 'Marque : ' + X.marque(b) + '\n\nPistes, dans l\'ordre des planches : ' + JSON.stringify(pistes.map((p, i) => ({ numero: i + 1, nom: p.nom, idee: p.idee, caractere: (TY.TYPOS[p.typo] || {}).nom, casse: p.casse, direction: p.direction, accent: p.accent, titres: p.titres, texte: p.texte })));
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_CRITIQUE, images: liens, imagesMax: 3, maxTokens: 2500 });
  const s = r.s;
  const notes = X.tableau(s.pistes).filter((x) => x && Number.isInteger(Number(x.numero))).map((x) => {
    const co = X.obj(x.corrections);
    return { numero: X.entier(x.numero, 1, 3, 1), note: X.entier(x.note, 1, 10, 6), force: X.propre(x.force, 240), probleme: X.propre(x.probleme, 240), verdict: X.choix(x.verdict, ['retenue', 'a_corriger', 'ecartee'], 'retenue'),
      corrections: { casse: co.casse ? X.choix(co.casse, TY.CASSES, null) : null, approche: co.approche != null && Number.isFinite(Number(co.approche)) ? Math.max(-0.04, Math.min(0.04, Number(co.approche))) : null, poids: co.poids != null ? X.entier(co.poids, 300, 900, 500) : null, monogramme: co.monogramme ? X.choix(co.monogramme, FORMES_MONO, null) : null, icone: co.icone ? X.choix(co.icone, ['encre', 'accent'], null) : null, accent: X.hexa(co.accent) || null, titres: co.titres ? X.choix(co.titres, DA.CLES_POLICES, null) : null, texte: co.texte ? X.choix(co.texte, DA.CLES_POLICES, null) : null } };
  });
  return { notes, meilleure: X.entier(s.meilleure, 1, 3, 1), avis: X.propre(s.avis, 500), cout: r.cout };
}
// Les trois pistes dessinées, jugées par Salomé sur leurs planches, corrigées une fois, rangées
async function dessinerPistes(db, c, b) {
  const dl = X.obj((b.dossier || {}).logo);
  let pistes = X.tableau(dl.pistes).map(pisteNette);
  if (!pistes.length) throw new Error('aucune piste à dessiner');
  await O.pret();
  const d = await donneesPlanche(b);
  let cout = 0;
  let rangees = [];
  for (let i = 0; i < pistes.length; i++) rangees.push(await rangerPiste(b, pistes[i], d, i + 1));
  let jugement = null;
  try {
    const liens = await IM.liens(rangees.map((x) => x.fichiers.planche_png), 3600);
    jugement = await critique(db, c, b, pistes, rangees.map((x) => liens[x.fichiers.planche_png]).filter(Boolean));
    cout += jugement.cout || 0;
  } catch (e) {
    // Claude surchargé, le budget du jour atteint, la clé à recoller : la mission attend et reprend avec le jugement.
    // Une autre panne (une réponse inutilisable) ne bloque pas la marque : Louis choisit sans l'avis de Salomé.
    if (e && TRANSITOIRES.indexOf(e.code) >= 0) throw e;
    jugement = { notes: [], meilleure: 1, avis: '', erreur: X.propre(e.message, 200) };
  }
  // les corrections de Salomé, appliquées une fois, et la piste redessinée
  for (const n of jugement.notes) {
    const i = n.numero - 1;
    if (!pistes[i] || n.verdict !== 'a_corriger') continue;
    const co = n.corrections, avant = pistes[i];
    const apres = pisteNette(Object.assign({}, avant, Object.fromEntries(Object.entries(co).filter(([, x]) => x != null))));
    if (JSON.stringify(apres) === JSON.stringify(avant)) continue;
    pistes[i] = Object.assign(apres, { corrigee: true });
    rangees[i] = await rangerPiste(b, pistes[i], d, i + 1);
  }
  const parNumero = new Map(jugement.notes.map((n) => [n.numero, n]));
  const logos = pistes.map((p, i) => {
    const n = parNumero.get(i + 1) || {};
    return { nom: p.nom, idee: p.idee, pourquoi: p.pourquoi, forme: 'mot_seul', symbole: false, fichiers: rangees[i].fichiers, dims: rangees[i].dims, graine: rangees[i].graine, piste: i, note: n.note || null, force: n.force || '', probleme: n.probleme || '', verdict: n.verdict || null, corrigee: !!p.corrigee };
  });
  // la piste retenue par Salomé passe en premier choix (proposé, pas validé : la boutique garde le nom en attendant Louis)
  const choisi = Math.max(0, Math.min(logos.length - 1, (jugement.meilleure || 1) - 1));
  return {
    identite: { version: 2, pistes, logos, choisi, retenue: jugement.notes.length ? choisi : null, avis: jugement.avis || '', typo: pistes[choisi].typo, gabarit: GABARIT, le: new Date().toISOString() },
    dossier: Object.assign({}, dl, { pistes, etape: 'fait', version: 2, jugement: { notes: jugement.notes, meilleure: jugement.meilleure, avis: jugement.avis, erreur: jugement.erreur || null } }),
    cout
  };
}

module.exports = { plateforme, naming, charte, pistesLogo, dessinerLogos, aRecomposer, recomposer, GABARIT, OUTIL_PLATEFORME, OUTIL_NAMING, outilCharte, OUTIL_LOGO, ARCHETYPES, casse,
  pistesMarque, dessinerPistes, pisteNette, daDePiste, couleursDe, donneesPlanche, outilPistes, OUTIL_CRITIQUE, FORMES_MONO };
