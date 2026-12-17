// Le pôle marque, cinq spécialistes :
// - Léna, stratège : la niche, la plateforme de marque (promesse, positionnement, valeurs, archétype, manifeste) ;
// - Arthur, naming : dix noms, les conflits de marques cherchés sur le web, les domaines vérifiés au registre, le
//   slogan, le ton et le lexique ;
// - Salomé, directrice artistique : la direction, la palette, les typographies, la direction photo, les règles ;
// - Clémence, designer du logo : trois pistes, symboles en vrai vectoriel (Recraft V4.1) et mot du logo dessiné dans
//   la typographie de la marque (fontkit), en cinq versions (horizontale, verticale, mot, monogramme, symbole) ;
// - Élise, studio photo : quatre mises en scène du VRAI produit (ses photos servent de référence, Nano Banana 2.1).
'use strict';
const X = require('./commun');
const DA = require('../directions');
const O = require('../outils');
const IM = require('../images');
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
  const prompt = ['Plateforme : ' + JSON.stringify(X.obj((b.dossier || {}).plateforme)), 'Produit : ' + X.produit(b), 'Études : ' + X.etudes(b), (b.source || {}).notes ? 'Notes de Louis : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_NAMING, recherches: 3, maxTokens: 3500 });
  const s = r.s, t = X.obj(s.ton), lx = X.obj(s.lexique);
  const candidats = X.tableau(s.candidats).map((x) => ({ nom: X.propre((x || {}).nom, 30).replace(/[^\p{L}\p{N} '&.-]/gu, '').trim(), type: X.choix((x || {}).type, TYPES_NOM, 'evocateur'), raison: X.propre((x || {}).raison, 240), prononciation: X.propre((x || {}).prononciation, 60), risques: X.propre((x || {}).risques, 200), conflit: (x || {}).conflit === true, score: X.entier((x || {}).score, 1, 10, 5) }))
    .filter((x, i, tt) => x.nom.length >= 2 && tt.findIndex((y) => y.nom.toLowerCase() === x.nom.toLowerCase()) === i).slice(0, 10);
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
async function charte(db, c, b, images) {
  const system = `Tu es Salomé, directrice artistique. Tu poses la charte graphique de la marque à partir de sa plateforme, de sa niche et du produit (tu vois ses photos).
La vitrine a une seule mise en page ; tu choisis son visage : une direction du catalogue (formes, rythme, mouvement), l'accent, et les typographies parmi la bibliothèque de la tour. Règles de typographie : un contraste de rôles net (une police de titre qui a du caractère, une police de texte très lisible), jamais deux polices d'affichage ensemble, une police à une seule graisse seulement pour les titres. La typo du logo peut être celle des titres ou une autre, choisie pour le nom de la marque.
La palette sert la niche et existe dans le produit ou son univers ; la tour garantit la lisibilité (contrastes) quoi que tu proposes. Le héros « immersif » demande une belle photo d'ambiance (Élise en produira). La direction photo doit être assez précise pour qu'un photographe ou une IA la suive.
Catalogue des directions : ${JSON.stringify(DA.catalogue().map((d) => ({ id: d.id, nom: d.nom, pitch: d.pitch, pour: d.pour })))}
Bibliothèque de polices : ${JSON.stringify(DA.POLICES)}`;
  const prompt = ['Plateforme : ' + JSON.stringify(X.obj((b.dossier || {}).plateforme)), 'Marque : ' + X.marque(b), 'Produit : ' + X.produit(b), (b.source || {}).notes ? 'Notes de Louis (surtout s\'il donne des couleurs) : ' + b.source.notes : ''].filter(Boolean).join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: outilCharte(), images: images || [], maxTokens: 3000 });
  const s = r.s, ph = X.obj(s.photo), rg = X.obj(s.regles);
  const direction = X.choix(s.direction, DA.IDS, DA.pourCategorie((b.produit || {}).categorie));
  const da = DA.composer({ direction, accent: s.accent, hero: s.hero, raison: X.propre(s.raison, 400), polices: { titre: s.typo_titres, texte: s.typo_texte } });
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
// Les trois pistes dessinées : symboles chez fal (si le compte a sa clé), mot du logo et versions par la tour
async function dessinerLogos(db, c, b) {
  const d = X.obj((b.dossier || {}).logo), ch = X.obj((b.dossier || {}).charte), ty = ch.typos || {}, p = (b.da || {}).palette || DA.palette({ direction: (b.da || {}).direction });
  const nom = (b.marque || {}).nom || b.nom || 'Marque';
  const falOk = !!(c.secrets || {}).fal;
  let cout = 0;
  const erreurs = [];
  const concepts = [];
  for (const [k, piste] of X.tableau(d.pistes).entries()) {
    let svgSymbole = null;
    if (piste.forme !== 'mot_seul' && piste.symbole_prompt && falOk) {
      const couleurs = piste.couleur === 'encre' ? [p.encre] : piste.couleur === 'les_deux' ? [p.accent, p.encre] : [p.accent];
      const pr = piste.symbole_prompt + '. Minimal flat vector logo mark, single centered symbol, bold simple geometric shapes, works at 24 pixels, ' + (piste.forme === 'monogramme' ? 'built on the letter ' + nom.charAt(0).toUpperCase() + ', ' : '') + 'no text, no words, no letters except the monogram, no gradients, no mockup, plain white background.';
      try { const r = await O.symbole(db, c, pr, couleurs, '#ffffff'); svgSymbole = r.svg; cout += r.cout; }
      catch (e) { erreurs.push(piste.nom + ' : ' + X.propre(e.message, 160)); }
    }
    let versions;
    try {
      versions = O.composer({ nom, typo: ty.logo || DA.policesDe(b.da || {}).titre, poids: ty.logo_poids || 600, casse: casse(ty.logo_casse), espacement: ty.logo_espacement || 0, encre: p.encre, accent: p.accent, surAccent: p.sur_btn || '#ffffff', symbole: svgSymbole });
    } catch (e) { erreurs.push(piste.nom + ' : ' + X.propre(e.message, 160)); continue; }
    const fichiers = {}, dims = {};
    const graine = O.sha1(Object.values(versions).join('')).slice(0, 10);
    for (const [v, svg] of Object.entries(versions)) {
      const chemin = 'b/' + b.id + '/marque/' + graine + '-' + v + '.svg';
      await IM.deposerFichier(chemin, Buffer.from(svg), 'image/svg+xml');
      fichiers[v] = chemin;
      const vb = O.boite(svg);
      if (vb) dims[v] = [Math.round(vb[2] * 10) / 10, Math.round(vb[3] * 10) / 10];
    }
    concepts.push({ nom: piste.nom, idee: piste.idee, pourquoi: piste.pourquoi, forme: svgSymbole ? piste.forme : 'mot_seul', symbole: !!svgSymbole, fichiers, dims, graine });
  }
  if (!concepts.length) throw new Error('aucun logo n\'a pu être dessiné (' + (erreurs[0] || 'erreur inconnue') + ')');
  const choisi = Math.max(0, concepts.findIndex((x) => x.symbole));
  return { identite: { logos: concepts, choisi, typo: ty.logo, le: new Date().toISOString() }, dossier: Object.assign({}, d, { etape: 'fait', sans_fal: !falOk, erreurs }), cout };
}

/* ── Élise : les photos d'ambiance ── */
const OUTIL_RENDUS = {
  name: 'rendus', description: 'Rend les mises en scène du produit.',
  input_schema: { type: 'object', required: ['scenes'], properties: {
    scenes: { type: 'array', description: 'Quatre scènes : une grande image d\'ouverture (16:9), deux images de galerie (4:5), une image carrée pour les réseaux (1:1).', items: { type: 'object', required: ['titre', 'prompt', 'format', 'alt'], properties: {
      titre: S, prompt: { type: 'string', description: 'En anglais : la scène complète (lieu, lumière, cadrage, personne ou mains si utile) avec LE produit des photos de référence, gardé identique (forme, couleurs, détails, proportions).' },
      format: { type: 'string', enum: O.FORMATS }, usage: { type: 'string', enum: ['ouverture', 'galerie', 'reseaux', 'publicite'] }, alt: { type: 'string', description: 'texte alternatif en français' } } } } } }
};
async function scenes(db, c, b, images) {
  const ch = X.obj((b.dossier || {}).charte);
  const system = `Tu es Élise, directrice du studio photo. Tu mets en scène le VRAI produit (ses photos sont jointes) dans l'univers de la marque, en suivant la direction photo de Salomé et la niche de Léna. Chaque scène montre le produit en situation d'usage réelle, crédible, sans exagérer ce qu'il fait (une lampe éclaire un livre, elle n'illumine pas toute la pièce).
Tes descriptions (en anglais) sont précises : lieu, moment, lumière, cadrage, profondeur de champ, place du produit dans l'image, et la consigne de garder le produit identique aux photos de référence. Aucun texte, aucun logo d'une autre marque dans l'image.`;
  const prompt = ['Charte photo : ' + JSON.stringify(ch.photo || {}), 'Plateforme : ' + JSON.stringify((X.obj((b.dossier || {}).plateforme)).niche || {}), 'Produit : ' + X.produit(b)].join('\n\n');
  const r = await X.appel(db, c, { system, prompt, outil: OUTIL_RENDUS, images: images || [], maxTokens: 2500 });
  const liste = X.tableau(r.s.scenes).filter((x) => x && x.prompt).slice(0, 4).map((x) => ({ titre: X.propre(x.titre, 60), prompt: court(String(x.prompt).replace(/[<>]/g, ''), 1200), format: X.choix(x.format, O.FORMATS, '4:5'), usage: X.choix(x.usage, ['ouverture', 'galerie', 'reseaux', 'publicite'], 'galerie'), alt: X.propre(x.alt, 140) }));
  return { dossier: { scenes: liste, faites: [], etape: 'scenes', le: new Date().toISOString() }, cout: r.cout };
}
// Une ou deux scènes par passage (chacune prend 10 à 40 secondes chez fal) ; rend les images rangées
async function produireScenes(db, c, b, refs, max) {
  const d = X.obj((b.dossier || {}).rendus);
  const reste = X.tableau(d.scenes).map((s, i) => Object.assign({ i }, s)).filter((s) => X.tableau(d.faites).indexOf(s.i) < 0 && X.tableau(d.ratees).indexOf(s.i) < 0).slice(0, max || 2);
  const out = [], ratees = [], erreurs = [];
  let cout = 0, fatale = null;
  const FATALES = ['budget', 'fal_credit', 'fal_refusee', 'fal_absente', 'fal_illisible'];
  await Promise.all(reste.map(async (s) => {
    try {
      const pr = s.prompt + ' Keep the product exactly as in the reference photos (same shape, colors, materials, proportions and details). Photorealistic commercial photography, natural light, no text, no watermark, no logos.';
      const r = await O.miseEnScene(db, c, refs, pr, s.format);
      const img = await IM.ranger(b.id, r.octets, 'rendu IA');
      cout += r.cout;
      out.push(Object.assign(img, { role: 'ambiance', garde: true, genere: true, alt: s.alt || s.titre, scene: s.titre, usage: s.usage, i: s.i }));
    } catch (e) {
      // un manque de budget ou de crédit n'est pas la faute de la scène : elle sera refaite au passage suivant
      if (FATALES.indexOf(e.code) >= 0) { fatale = fatale || e; return; }
      ratees.push(s.i); erreurs.push(s.titre + ' : ' + X.propre(e.message, 160));
    }
  }));
  if (fatale && !out.length) throw fatale;
  return { images: out, ratees, erreurs, cout, reste: X.tableau(d.scenes).length - X.tableau(d.faites).length - X.tableau(d.ratees).length - out.length - ratees.length };
}

module.exports = { plateforme, naming, charte, pistesLogo, dessinerLogos, scenes, produireScenes, OUTIL_PLATEFORME, OUTIL_NAMING, outilCharte, OUTIL_LOGO, OUTIL_RENDUS, ARCHETYPES, casse };
