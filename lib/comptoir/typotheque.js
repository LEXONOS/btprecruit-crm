// La typothèque des logos : les caractères où Clémence peut composer un nom de marque, ce que chacun dit, et comment
// un graphiste le règle en logo. Un logo raté l'est rarement par la police : il l'est par la casse, l'approche (l'espace
// entre les lettres), la graisse ou le crénage. Ici, ces réglages sont ceux d'un graphiste, par caractère et par casse ;
// Clémence choisit le caractère et la casse, et ne touche à l'approche que pour une vraie raison.
// approche : l'espace ajouté entre les lettres, en em (les capitales respirent, les minuscules se serrent un peu).
'use strict';

const TYPOS = {
  // les serifs
  instrument: { nom: 'Instrument Serif', genre: 'serif', dit: 'élégant, étroit, mode et maison, éditorial moderne', poids: [400], casses: { normale: { approche: -0.005 }, minuscules: { approche: -0.005 }, majuscules: { approche: 0.08 } } },
  marcellus: { nom: 'Marcellus', genre: 'serif', dit: 'capitales romaines, luxe classique, vin, objets précieux', poids: [400], casses: { majuscules: { approche: 0.14 }, normale: { approche: 0.02 } } },
  cormorant: { nom: 'Cormorant Garamond', genre: 'serif', dit: 'lettré et raffiné, bijoux, papeterie, parfum', poids: [600], casses: { majuscules: { approche: 0.16 }, normale: { approche: 0.01 }, minuscules: { approche: 0.01 } } },
  bodoni: { nom: 'Bodoni Moda', genre: 'serif', dit: 'luxe de mode, contraste extrême', poids: [400, 600], casses: { majuscules: { approche: 0.12, poids: 500 }, normale: { approche: -0.005, poids: 500 } } },
  gloock: { nom: 'Gloock', genre: 'serif', dit: 'gourmand et chaleureux, cuisine, café, maison', poids: [400], casses: { normale: { approche: -0.01 }, minuscules: { approche: -0.01 }, majuscules: { approche: 0.05 } } },
  dmserif: { nom: 'DM Serif Display', genre: 'serif', dit: 'affirmé, classique moderne, confiance', poids: [400], casses: { normale: { approche: -0.01 }, minuscules: { approche: -0.01 }, majuscules: { approche: 0.06 } } },
  newsreader: { nom: 'Newsreader', genre: 'serif', dit: 'éditorial, presse, calme', poids: [400, 600], casses: { normale: { approche: -0.01, poids: 500 }, minuscules: { approche: -0.01, poids: 500 }, majuscules: { approche: 0.1, poids: 500 } } },
  besley: { nom: 'Besley', genre: 'serif', dit: 'vintage robuste, artisan, épicerie fine', poids: [500, 800], casses: { normale: { approche: -0.01, poids: 600 }, majuscules: { approche: 0.06, poids: 600 } } },
  bitter: { nom: 'Bitter', genre: 'slab', dit: 'robuste et franc, outils, plein air, atelier', poids: [500, 800], casses: { normale: { approche: -0.01, poids: 650 }, majuscules: { approche: 0.06, poids: 650 } } },
  // les sans
  tenor: { nom: 'Tenor Sans', genre: 'sans', dit: 'humaniste raffinée, cosmétique, bien-être haut de gamme', poids: [400], casses: { majuscules: { approche: 0.2 }, normale: { approche: 0.02 }, minuscules: { approche: 0.02 } } },
  josefin: { nom: 'Josefin Sans', genre: 'sans', dit: 'géométrique vintage, élégante en capitales', poids: [400, 700], casses: { majuscules: { approche: 0.16, poids: 600 }, normale: { approche: 0.02, poids: 600 } } },
  jost: { nom: 'Jost', genre: 'sans', dit: 'géométrique façon Futura, design, intemporel', poids: [400, 700], casses: { majuscules: { approche: 0.14, poids: 500 }, minuscules: { approche: -0.01, poids: 500 }, normale: { approche: -0.01, poids: 500 } } },
  manrope: { nom: 'Manrope', genre: 'sans', dit: 'moderne et précise, tech propre, maison connectée', poids: [500, 800], casses: { minuscules: { approche: -0.025, poids: 700 }, normale: { approche: -0.02, poids: 700 }, majuscules: { approche: 0.12, poids: 650 } } },
  sora: { nom: 'Sora', genre: 'sans', dit: 'tech, électronique, auto, futur proche', poids: [500, 800], casses: { minuscules: { approche: -0.03, poids: 650 }, normale: { approche: -0.025, poids: 650 }, majuscules: { approche: 0.1, poids: 600 } } },
  outfit: { nom: 'Outfit', genre: 'sans', dit: 'géométrique amicale, quotidien, famille', poids: [400, 800], casses: { minuscules: { approche: -0.02, poids: 600 }, normale: { approche: -0.02, poids: 600 }, majuscules: { approche: 0.1, poids: 550 } } },
  familjen: { nom: 'Familjen Grotesk', genre: 'sans', dit: 'grotesque à caractère, design scandinave', poids: [500, 700], casses: { normale: { approche: -0.02, poids: 600 }, minuscules: { approche: -0.02, poids: 600 }, majuscules: { approche: 0.08, poids: 600 } } },
  schibsted: { nom: 'Schibsted Grotesk', genre: 'sans', dit: 'grotesque de presse, affirmée, sérieuse', poids: [600, 900], casses: { normale: { approche: -0.03, poids: 800 }, minuscules: { approche: -0.03, poids: 800 }, majuscules: { approche: 0.06, poids: 700 } } },
  syne: { nom: 'Syne', genre: 'sans', dit: 'créative et large en gras, design, audace', poids: [600, 800], casses: { minuscules: { approche: -0.02, poids: 700 }, normale: { approche: -0.02, poids: 700 }, majuscules: { approche: 0.04, poids: 700 } } },
  bricolage: { nom: 'Bricolage Grotesque', genre: 'sans', dit: 'pop expressive, cadeaux, fête', poids: [600, 800], casses: { minuscules: { approche: -0.03, poids: 700 }, normale: { approche: -0.03, poids: 700 } } },
  fredoka: { nom: 'Fredoka', genre: 'ronde', dit: 'ronde et joyeuse, enfants, animaux', poids: [500, 700], casses: { minuscules: { approche: -0.01, poids: 600 }, normale: { approche: -0.01, poids: 600 } } },
  archivo: { nom: 'Archivo étroit', genre: 'sans', dit: 'urbain et frontal, streetwear, outils', poids: [700, 900], largeur: 75, casses: { majuscules: { approche: 0.02, poids: 800 } } },
  barlowcond: { nom: 'Barlow Condensed', genre: 'sans', dit: 'sport, énergie, condensé', poids: [700], casses: { majuscules: { approche: 0.04 } } }
};
const CLES = Object.keys(TYPOS);
const CASSES = ['normale', 'majuscules', 'minuscules'];

// Le réglage d'un caractère pour une casse : la casse demandée si le caractère la sait, sinon sa première casse ;
// l'approche de la typothèque, que Clémence peut nuancer d'un cheveu (± 0,04 em) ; la graisse dans ce qu'il sait faire
function reglage(cle, casse, nuances) {
  const t = TYPOS[cle] || TYPOS.newsreader;
  const n = nuances || {};
  const c = t.casses[casse] ? casse : Object.keys(t.casses)[0];
  const base = t.casses[c];
  const [pmin, pmax] = t.poids.length > 1 ? t.poids : [t.poids[0], t.poids[0]];
  const poids = Math.max(pmin, Math.min(pmax, Number(n.poids) || base.poids || pmin));
  const delta = Math.max(-0.04, Math.min(0.04, Number(n.approche) || 0));
  return { cle: TYPOS[cle] ? cle : 'newsreader', casse: c, poids, approche: Math.round((base.approche + delta) * 1000) / 1000, largeur: t.largeur || null };
}
// Pour la consigne de Clémence : la typothèque en une ligne par caractère
function catalogue() {
  return CLES.map((k) => ({ cle: k, nom: TYPOS[k].nom, genre: TYPOS[k].genre, dit: TYPOS[k].dit, casses: Object.keys(TYPOS[k].casses) }));
}

module.exports = { TYPOS, CLES, CASSES, reglage, catalogue };
