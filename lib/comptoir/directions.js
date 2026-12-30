// Les directions artistiques des boutiques. Une seule vitrine, dix visages : chaque direction fixe ses deux polices,
// la voix de ses titres, ses formes (rayons, bordures), son fond, sa texture et son mouvement. Léna (l'agent marque)
// choisit la direction, la couleur d'accent et le fond ; le code calcule la palette et garantit la lisibilité
// (contrastes AA au moins, AAA pour le texte), quoi qu'elle propose. Rien n'est inventé à la volée en CSS : c'est ce
// qui garde chaque boutique propre, même quand l'IA se trompe de goût.
'use strict';
const T = require('../sites/theme');

const DIRECTIONS = {
  // Fonds blancs ou presque, photos sur des tuiles neutres, une encre franche : c'est ce qui fait une boutique de
  // marque plutôt qu'un modèle de boutique. Fini le crème, la serif dodue et la terre cuite partout (le décor par défaut
  // des sites faits par une IA). Le bouton est à l'encre, l'accent sert aux détails, sauf là où la couleur EST le genre
  // (sport, pop, brut, nature, douceur).
  atelier: {
    nom: 'Atelier', pitch: 'Maison et cuisine, chaleureux sans être rustique : blanc, une grotesque scandinave à caractère, gris de lin.',
    pour: ['maison', 'cuisine', 'deco', 'bien-etre', 'cadeau', 'artisanat', 'cafe', 'the'],
    polices: { titre: 'familjen', texte: 'hanken' }, titre: { poids: 600, casse: 'none', inter: '-0.035em', haut: 1, reglage: 'normal' },
    fond: { fond: '#FFFFFF', surface: '#F4F2EE', encre: '#1C1A17', doux: '#66615A' }, accent: '#2F6F62', bouton: 'encre',
    formes: { r: 10, btn: 8, img: 8, bord: 0 }, hero: 'galerie', mouvement: 'doux', texture: 'aucune', etiquettes: 'douces'
  },
  clinique: {
    nom: 'Clinique', pitch: 'Net et rassurant : blanc, gris froid, une grotesque précise.',
    pour: ['beaute', 'soin', 'sante', 'hygiene', 'tech', 'bebe', 'dentaire', 'sommeil'],
    polices: { titre: 'onest', texte: 'inter' }, titre: { poids: 600, casse: 'none', inter: '-0.035em', haut: 1.06, reglage: 'normal' },
    fond: { fond: '#FFFFFF', surface: '#F3F5F8', encre: '#0E1726', doux: '#576274' }, accent: '#2F5BEA', bouton: 'accent',
    formes: { r: 10, btn: 10, img: 10, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  nocturne: {
    nom: 'Nocturne', pitch: 'Tech et précis : fond nuit, une seule lumière d\'accent, une grotesque serrée.',
    pour: ['tech', 'gaming', 'audio', 'auto', 'lumiere', 'gadget', 'telephone', 'bureau'],
    polices: { titre: 'schibsted', texte: 'inter' }, titre: { poids: 700, casse: 'none', inter: '-0.04em', haut: 1.04, reglage: 'normal' },
    fond: { fond: '#0C0E12', surface: '#16191F', encre: '#F2F4F8', doux: '#A3ABBA' }, accent: '#8C7BFF', sombre: true, bouton: 'encre',
    formes: { r: 12, btn: 10, img: 12, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  sport: {
    nom: 'Sport', pitch: 'Énergie brute : capitales condensées, angles vifs, un accent qui claque.',
    pour: ['sport', 'fitness', 'outdoor', 'outils', 'auto', 'velo', 'musculation', 'course'],
    polices: { titre: 'barlowcond', texte: 'barlow' }, titre: { poids: 700, casse: 'uppercase', inter: '-0.005em', haut: 0.96, reglage: 'normal' },
    fond: { fond: '#FFFFFF', surface: '#F2F2EF', encre: '#0A0A0A', doux: '#55554F' }, accent: '#FF4F1F', bouton: 'accent',
    formes: { r: 4, btn: 4, img: 4, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  luxe: {
    nom: 'Maison', pitch: 'Haut de gamme : blanc cassé, une didone, beaucoup d\'air, des filets fins, rien d\'arrondi.',
    pour: ['bijoux', 'montre', 'maroquinerie', 'parfum', 'mode', 'haut-de-gamme', 'vin', 'luxe'],
    polices: { titre: 'bodoni', texte: 'jost' }, titre: { poids: 460, casse: 'none', inter: '-0.015em', haut: 1.06, reglage: '"opsz" 96' },
    fond: { fond: '#FFFFFF', surface: '#F2F0ED', encre: '#131210', doux: '#625B52' }, accent: '#6B2B3A', bouton: 'encre',
    formes: { r: 0, btn: 0, img: 0, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'espacees'
  },
  pop: {
    nom: 'Pop', pitch: 'Joyeux et graphique : un fond teinté, des formes rondes, un accent franc.',
    pour: ['gadget', 'enfant', 'animaux', 'cadeau', 'fun', 'cuisine', 'jeu', 'fete'],
    polices: { titre: 'bricolage', texte: 'bricolage' }, titre: { poids: 700, casse: 'none', inter: '-0.035em', haut: 1, reglage: '"opsz" 96' },
    fond: { teinte: true, encre: '#1A1714', doux: '#4D4640' }, accent: '#FF5A36', bouton: 'accent',
    formes: { r: 16, btn: 999, img: 16, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  nature: {
    nom: 'Nature', pitch: 'Organique et calme : blanc végétal, vert profond, une serif robuste.',
    pour: ['jardin', 'eco', 'plein-air', 'animaux', 'bien-etre', 'bebe', 'plante', 'randonnee'],
    polices: { titre: 'besley', texte: 'franklin' }, titre: { poids: 600, casse: 'none', inter: '-0.02em', haut: 1.06, reglage: 'normal' },
    fond: { fond: '#FBFCF9', surface: '#EEF1EA', encre: '#1B261E', doux: '#56645A' }, accent: '#2F6B45', bouton: 'accent',
    formes: { r: 10, btn: 999, img: 10, bord: 0 }, hero: 'galerie', mouvement: 'doux', texture: 'aucune', etiquettes: 'douces'
  },
  editorial: {
    nom: 'Éditorial', pitch: 'Magazine : blanc papier, grande serif fine, filets noirs, rien d\'arrondi.',
    pour: ['mode', 'papeterie', 'design', 'maison', 'livre', 'accessoire', 'decoration', 'art'],
    polices: { titre: 'newsreader', texte: 'inter' }, titre: { poids: 400, casse: 'none', inter: '-0.025em', haut: 1.04, reglage: '"opsz" 72' },
    fond: { fond: '#FFFFFF', surface: '#F3F2EE', encre: '#111111', doux: '#5B5852' }, accent: '#CF2A1E', bouton: 'encre',
    formes: { r: 0, btn: 0, img: 0, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  brut: {
    nom: 'Brut', pitch: 'Urbain et frontal : capitales étroites, aplats acides, bordures noires.',
    pour: ['streetwear', 'outils', 'gadget', 'urbain', 'skate', 'moto', 'atelier', 'bricolage'],
    polices: { titre: 'archivo', texte: 'archivo' }, titre: { poids: 800, casse: 'uppercase', inter: '-0.01em', haut: 0.92, reglage: 'normal', etire: '68%' },
    fond: { fond: '#FFFFFF', surface: '#F1F1EE', encre: '#0A0A0A', doux: '#4A4A46' }, accent: '#E4FF3A', aplat: true, bouton: 'accent',
    formes: { r: 0, btn: 0, img: 0, bord: 2 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces'
  },
  douceur: {
    nom: 'Douceur', pitch: 'Tendre et soigné : blanc, un rose poudré en surface, une serif élégante.',
    pour: ['beaute', 'maternite', 'bebe', 'animaux', 'bien-etre', 'cadeau', 'lingerie', 'cheveux'],
    polices: { titre: 'sourceserif', texte: 'albert' }, titre: { poids: 480, casse: 'none', inter: '-0.02em', haut: 1.08, reglage: 'normal' },
    fond: { fond: '#FFFFFF', surface: '#F8EFEC', encre: '#2A1E1C', doux: '#725C56' }, accent: '#B64A63', bouton: 'accent',
    formes: { r: 12, btn: 999, img: 12, bord: 0 }, hero: 'galerie', mouvement: 'doux', texture: 'aucune', etiquettes: 'douces'
  },
  // Le vocabulaire d'un studio d'architecture : le blanc d'une galerie, le noir franc d'un plan, une seule grotesque
  // (Instrument Sans) resserrée en très grand pour les titres et pleine largeur pour le texte, des filets d'un pixel,
  // des légendes précises (référence, matière, dimensions), aucun arrondi, aucune ombre. Les photos font tout le reste.
  // L'accent (un bleu de tirage de plan) ne sert qu'aux détails : le lien actif, le focus, la sélection.
  architecture: {
    nom: 'Architecture', pitch: 'Mobilier et luminaires de designer : blanc de galerie, noir de plan, une grotesque étroite en très grand, des filets fins et des légendes précises, rien d\'arrondi.',
    pour: ['mobilier', 'meuble', 'luminaire', 'architecture', 'design', 'interieur', 'decoration', 'canape'],
    polices: { titre: 'instrumentsans', texte: 'instrumentsans' }, titre: { poids: 460, casse: 'none', inter: '-0.045em', haut: 0.9, reglage: 'normal', etire: '80%' },
    fond: { fond: '#FFFFFF', surface: '#ECEBE7', encre: '#000000', doux: '#5C5C58' }, accent: '#2A41C9', bouton: 'encre',
    formes: { r: 0, btn: 0, img: 0, bord: 0 }, hero: 'galerie', mouvement: 'net', texture: 'aucune', etiquettes: 'douces', plan: 'architecture'
  }
};
const IDS = Object.keys(DIRECTIONS);
const HEROS = { galerie: 'Galerie et achat côte à côte', immersif: 'Grande image, puis l\'achat', editorial: 'Grand titre, puis le produit' };

// la direction la plus proche d'une catégorie (quand l'IA n'a rien proposé de valable)
function pourCategorie(cat) {
  const c = String(cat || '').toLowerCase();
  const hit = IDS.find((id) => DIRECTIONS[id].pour.some((p) => c.indexOf(p) >= 0));
  return hit || 'clinique';
}

// Une couleur saisie, nettoyée (#abc, #aabbcc, sans dièse) ou null
function hex(x) {
  let s = String(x || '').trim().toLowerCase();
  if (!s) return null;
  if (s[0] !== '#') s = '#' + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return T.valideHex(s);
}

// La palette d'une boutique, calculée et vérifiée. choix : { direction, accent, fond: 'clair'|'sombre'|null }
function palette(choix) {
  const id = DIRECTIONS[choix && choix.direction] ? choix.direction : 'clinique';
  const d = DIRECTIONS[id];
  const accent0 = hex(choix && choix.accent) || d.accent;
  let base;
  if (d.fond.teinte) {
    // fond teinté par l'accent (Pop) : très clair, la surface un cran plus soutenue
    const f = T.melange(accent0, '#ffffff', 0.9), s = T.melange(accent0, '#ffffff', 0.8);
    base = { fond: f, surface: s, encre: d.fond.encre, doux: d.fond.doux };
  } else base = Object.assign({}, d.fond);
  const sombre = T.contraste('#ffffff', base.fond) > T.contraste('#000000', base.fond);
  // le texte : encre au moins AAA (7), texte doux au moins AA (4,5)
  const encre = T.lisible(base.encre, base.fond, 7, base.surface);
  const doux = T.lisible(base.doux, base.fond, 4.6, base.surface);
  // l'accent : vif sur le fond (3 au moins pour un aplat), lisible en texte (4,5) ; sur fond sombre, éclairci au besoin
  let accent = accent0;
  if (T.contraste(accent, base.fond) < (d.aplat ? 1.05 : 2.2)) accent = T.lisible(accent, base.fond, d.aplat ? 1.05 : 2.6);
  const accentTexte = d.aplat ? encre : T.lisible(accent, base.fond, 4.6, base.surface);
  // le bouton principal : à l'encre pour les directions sobres ; sinon l'accent si son texte s'y lit (4,5), sinon un
  // accent assombri (ou éclairci sur fond sombre)
  let btn = d.bouton === 'encre' ? encre : accent;
  let surBtn = d.bouton === 'encre' ? base.fond : T.surCouleur(btn, '#111111');
  if (T.contraste(surBtn, btn) < 4.6) {
    const vers = sombre ? '#ffffff' : '#000000';
    for (let t = 0.06; t <= 1.001; t += 0.06) { const x = T.melange(accent, vers, t); const s = T.surCouleur(x, '#111111'); if (T.contraste(s, x) >= 4.6) { btn = x; surBtn = s; break; } }
  }
  // le bouton doit aussi se détacher du fond (sinon : l'encre en aplat)
  if (T.contraste(btn, base.fond) < 1.35) { btn = encre; surBtn = base.fond; }
  const accentDoux = T.melange(accent, base.fond, sombre ? 0.8 : 0.86);
  // la bande « manifeste » : l'accent en aplat si le texte s'y lit en grand (3), sinon l'encre
  let bande = d.aplat ? accent : btn, surBande = T.surCouleur(bande, encre);
  if (T.contraste(surBande, bande) < 3) { bande = encre; surBande = base.fond; }
  const ligne = sombre ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.1)';
  return {
    direction: id, sombre, fond: base.fond, surface: base.surface, encre, doux, accent, accent_texte: accentTexte, accent_doux: accentDoux,
    btn, sur_btn: surBtn, bande, sur_bande: surBande, ligne,
    contrastes: { encre: arr(T.contraste(encre, base.fond)), doux: arr(T.contraste(doux, base.fond)), accent: arr(T.contraste(accentTexte, base.fond)), bouton: arr(T.contraste(surBtn, btn)) }
  };
}
const arr = (x) => Math.round(x * 100) / 100;
// Une charte composée avant une refonte des directions (le crème d'avant) se recalcule au moment de l'afficher : la
// direction et la couleur choisies pour la marque restent, le fond et les gris sont ceux d'aujourd'hui
function aJour(da) {
  const d = da && DIRECTIONS[da.direction], p = da && da.palette;
  if (!d || (p && p.direction === da.direction && (d.fond.teinte || p.fond === d.fond.fond))) return da;
  return Object.assign({}, da, { palette: palette({ direction: da.direction, accent: da.accent_choisi || (p && p.accent) }) });
}

// Les polices que Salomé peut choisir (la bibliothèque de la tour), avec leur caractère
const POLICES = {
  albert: 'Albert Sans : géométrique scandinave, nette et chaleureuse', archivo: 'Archivo : grotesque technique, très étirable, brutale en gras',
  barlow: 'Barlow : grotesque légèrement arrondie, signalétique (400 et 600)', barlowcond: 'Barlow Condensed : capitales condensées sportives (700)',
  besley: 'Besley : serif Clarendon robuste, vintage et chaleureuse', bigshoulders: 'Big Shoulders : condensée industrielle, affiches',
  bodoni: 'Bodoni Moda : didone de luxe, contrastes extrêmes', bricolage: 'Bricolage Grotesque : grotesque expressive et pop',
  epilogue: 'Epilogue : grotesque géométrique moderne, éditoriale', franklin: 'Libre Franklin : grotesque américaine classique, très lisible',
  fraunces: 'Fraunces : serif douce et gourmande, à l\'ancienne', hanken: 'Hanken Grotesk : grotesque neutre et douce, pour le texte',
  inter: 'Inter : grotesque d\'interface, la plus lisible', jost: 'Jost : géométrique façon Futura, élégante',
  newsreader: 'Newsreader : serif de presse, éditoriale', onest: 'Onest : grotesque moderne et ronde, techno',
  publicsans: 'Public Sans : grotesque neutre, institutionnelle', schibsted: 'Schibsted Grotesk : grotesque de presse, affirmée',
  sourceserif: 'Source Serif 4 : serif de lecture classique', unbounded: 'Unbounded : display large et ronde, futuriste',
  youngserif: 'Young Serif : serif ronde et dodue, tendre (400)',
  instrument: 'Instrument Serif : serif étroite et élégante, mode et maison (400, titres)', marcellus: 'Marcellus : capitales romaines à empattements évasés, luxe classique (400, titres)',
  tenor: 'Tenor Sans : sans humaniste raffinée, capitales espacées, cosmétique (400)', gloock: 'Gloock : serif d\'affichage très contrastée et chaleureuse, gourmande (400, titres)',
  dmserif: 'DM Serif Display : serif contrastée affirmée, titres forts (400)', cormorant: 'Cormorant Garamond : garalde fine et lettrée (600, titres)',
  manrope: 'Manrope : grotesque moderne et précise, tech propre', sora: 'Sora : géométrique tech, légèrement ronde',
  outfit: 'Outfit : géométrique amicale et claire', syne: 'Syne : grotesque d\'auteur, large en gras, créative (titres)',
  familjen: 'Familjen Grotesk : grotesque à caractère, scandinave', fredoka: 'Fredoka : ronde et joyeuse, enfants et animaux (titres)',
  josefin: 'Josefin Sans : géométrique vintage, capitales élégantes', bitter: 'Bitter : slab robuste, outils et plein air',
  instrumentsans: 'Instrument Sans : grotesque de studio d\'architecture, resserrée en titre, ample en texte (400 à 700, chasse 75 à 100 %)'
};
// (Fraunces, Young Serif et Unbounded ne se choisissent plus : ce sont les trois polices des sites faits par une IA ;
// une boutique qui les avait retombe sur les polices de sa direction)
const RETIREES = ['fraunces', 'youngserif', 'unbounded'];
const CLES_POLICES = Object.keys(POLICES).filter((k) => T.FICHIERS_POLICES[k] && RETIREES.indexOf(k) < 0);
// la graisse demandée, ramenée à ce que la police sait faire
function poidsDans(cle, poids) {
  const f = T.FICHIERS_POLICES[cle] || T.FICHIERS_POLICES.inter;
  const p = Number(poids) || 400;
  if (f.length === 1) {
    const [a, b] = String(f[0].poids).split(' ').map(Number);
    return b ? Math.max(a, Math.min(b, p)) : a;
  }
  return f.map((x) => Number(x.poids)).sort((x, y) => Math.abs(x - p) - Math.abs(y - p))[0];
}
function policesDe(da) {
  const d = DIRECTIONS[da && DIRECTIONS[da.direction] ? da.direction : 'clinique'];
  const x = (da && da.polices) || {};
  return { titre: CLES_POLICES.indexOf(x.titre) >= 0 ? x.titre : d.polices.titre, texte: CLES_POLICES.indexOf(x.texte) >= 0 ? x.texte : d.polices.texte };
}

// La direction complète d'une boutique, telle qu'elle est rangée dans hq_boutiques.da (choix.polices : les polices de
// la charte, si Salomé en a choisi d'autres que celles de la direction)
function composer(choix) {
  const p = palette(choix || {});
  const d = DIRECTIONS[p.direction];
  const hero = HEROS[choix && choix.hero] ? choix.hero : d.hero;
  const out = { direction: p.direction, nom: d.nom, hero, accent_choisi: hex(choix && choix.accent) || null, palette: p, raison: (choix && choix.raison) || '' };
  const pol = (choix && choix.polices) || {};
  const t = CLES_POLICES.indexOf(pol.titre) >= 0 ? pol.titre : null, x = CLES_POLICES.indexOf(pol.texte) >= 0 ? pol.texte : null;
  if ((t && t !== d.polices.titre) || (x && x !== d.polices.texte)) out.polices = { titre: t || d.polices.titre, texte: x || d.polices.texte };
  return out;
}

// (le repli d'une police de titre : une serif pour une serif, une linéale pour une linéale)
const SERIFS = new Set(['newsreader', 'bodoni', 'besley', 'sourceserif', 'instrument', 'marcellus', 'gloock', 'dmserif', 'cormorant', 'fraunces', 'youngserif', 'bitter']);
// Les variables CSS de la vitrine
function variables(da) {
  const id = DIRECTIONS[da && da.direction] ? da.direction : 'clinique';
  const d = DIRECTIONS[id];
  const p = (da && da.palette && da.palette.direction === id) ? da.palette : palette({ direction: id, accent: da && da.accent_choisi });
  const fam = (k) => (T.FICHIERS_POLICES[k] || T.FICHIERS_POLICES.inter)[0].famille;
  const pol = policesDe(da);
  const autreTitre = pol.titre !== d.polices.titre;
  const t = Object.assign({}, d.titre, autreTitre ? { poids: poidsDans(pol.titre, d.titre.poids), reglage: 'normal', etire: pol.titre === 'archivo' ? d.titre.etire : undefined } : {}), f = d.formes;
  const v = {
    '--fond': p.fond, '--surface': p.surface, '--encre': p.encre, '--doux': p.doux, '--ligne': p.ligne,
    '--accent': p.accent, '--accent-texte': p.accent_texte, '--accent-doux': p.accent_doux, '--btn': p.btn, '--sur-btn': p.sur_btn,
    '--bande': p.bande, '--sur-bande': p.sur_bande,
    '--f-titre': '"' + fam(pol.titre) + '", ' + (SERIFS.has(pol.titre) ? 'ui-serif, Georgia, serif' : 'ui-sans-serif, system-ui, sans-serif'), '--f-texte': '"' + fam(pol.texte) + '", ui-sans-serif, system-ui, sans-serif',
    '--t-poids': String(t.poids), '--t-casse': t.casse, '--t-inter': t.inter, '--t-haut': String(t.haut), '--t-reglage': t.reglage || 'normal', '--t-etire': t.etire || '100%',
    '--r': f.r + 'px', '--r-btn': (f.btn >= 999 ? '999px' : f.btn + 'px'), '--r-img': f.img + 'px', '--bord': f.bord + 'px'
  };
  // pour les polices du titre à empattement, le texte de titre n'est pas mis en majuscule ni trop serré
  if (/serif/.test(v['--f-titre']) && t.casse === 'uppercase') v['--t-inter'] = '0';
  return Object.keys(v).map((k) => k + ':' + v[k]).join(';');
}
// les classes posées sur <html> : direction, héros, mouvement, texture, étiquettes, formes particulières
function classes(da) {
  const id = DIRECTIONS[da && da.direction] ? da.direction : 'clinique';
  const d = DIRECTIONS[id];
  const hero = HEROS[da && da.hero] ? da.hero : d.hero;
  const p = (da && da.palette) || palette({ direction: id });
  return ['d-' + id, 'h-' + hero, 'm-' + d.mouvement, 'x-' + d.texture, 'e-' + d.etiquettes, p.sombre ? 'sombre' : 'clair', d.formes.bord ? 'borde' : '', d.formes.arche ? 'arche' : '', d.titre.casse === 'uppercase' ? 'caps' : ''].filter(Boolean).join(' ');
}
// les polices à charger (fichiers woff2 de lib/sites/polices)
function polices(da) {
  const pol = policesDe(da);
  const out = [];
  [pol.titre, pol.texte].forEach((k) => (T.FICHIERS_POLICES[k] || []).forEach((x) => { if (!out.some((y) => y.fichier === x.fichier)) out.push(x); }));
  return out;
}
// Ce que Stripe Checkout reprend de la boutique (nom, fond, bouton, formes)
function brandingStripe(da, nom) {
  da = aJour(da);
  const id = DIRECTIONS[da && da.direction] ? da.direction : 'clinique';
  const p = (da && da.palette) || palette({ direction: id });
  const b = DIRECTIONS[id].formes.btn;
  const out = { display_name: String(nom || '').slice(0, 40), button_color: p.btn, border_style: b >= 999 ? 'pill' : b >= 8 ? 'rounded' : 'rectangular' };
  // le fond de Checkout reste clair : une boutique de nuit garde son bouton, pas son fond noir (lisibilité des champs)
  if (!p.sombre) out.background_color = p.fond;
  return out;
}
// le catalogue envoyé à Léna (ce qu'elle a le droit de choisir)
function catalogue() {
  return IDS.map((id) => ({ id, nom: DIRECTIONS[id].nom, pitch: DIRECTIONS[id].pitch, pour: DIRECTIONS[id].pour.slice(0, 6), hero: DIRECTIONS[id].hero, accent_defaut: DIRECTIONS[id].accent, sombre: !!DIRECTIONS[id].fond.sombre || DIRECTIONS[id].sombre === true }));
}

// La mise en page d'une maison : « architecture » (le plan d'un studio : index, légendes, filets) ou celle de toujours
function plan(da) { const d = DIRECTIONS[da && da.direction]; return (d && d.plan) || 'standard'; }

module.exports = { aJour, plan, DIRECTIONS, IDS, HEROS, POLICES, CLES_POLICES, poidsDans, policesDe, pourCategorie, hex, palette, composer, variables, classes, polices, brandingStripe, catalogue };
