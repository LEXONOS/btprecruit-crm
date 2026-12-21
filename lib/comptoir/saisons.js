// Le calendrier des décors : les saisons et les fêtes françaises qui changent l'ambiance d'une boutique (métropole).
// Deux sortes de fenêtres. Les saisons de fond (hiver, printemps, été, automne) couvrent toute l'année : chaque boutique
// en a toujours une. Les temps forts (Noël, Saint-Valentin, fête des mères, fête des pères, rentrée, Halloween) passent
// devant tant qu'ils durent, s'ils vont au produit (Iris le dit en préparant le décor ; un refus est gardé).
// Le décor de chaque fenêtre est écrit en anglais pour le modèle d'image : sobre, crédible, sans texte, sans personnage
// de fête (un Père Noël, une citrouille grimaçante) : on vend le produit, pas la décoration.
// Les dates sont calculées pour chaque année (Pâques pour la Pentecôte, qui décale la fête des mères). Les décors d'une
// fenêtre restent sur la boutique après elle : l'an prochain, ils reviennent sans rien coûter.
'use strict';

const J = 86400000;
const date = (an, m, j) => new Date(Date.UTC(an, m - 1, j));
// Pâques (méthode de Meeus, Jones et Butcher)
function paques(an) {
  const a = an % 19, b = Math.floor(an / 100), c = an % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const x = h + l - 7 * m + 114;
  return date(an, Math.floor(x / 31), (x % 31) + 1);
}
// le dernier dimanche d'un mois, le n-ième dimanche (mois de 1 à 12)
function dernierDimanche(an, mois) { const d = new Date(Date.UTC(an, mois, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d; }
function nemeDimanche(an, mois, n) { const d = date(an, mois, 1); d.setUTCDate(1 + ((7 - d.getUTCDay()) % 7) + (n - 1) * 7); return d; }
// la fête des mères : le dernier dimanche de mai, ou le premier de juin s'il tombe le jour de la Pentecôte
function feteDesMeres(an) {
  const d = dernierDimanche(an, 5), pentecote = new Date(paques(an).getTime() + 49 * J);
  if (d.getTime() === pentecote.getTime()) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}
const plus = (d, n) => new Date(d.getTime() + n * J);

// Les fenêtres : clé, nom, sorte, dates pour une année (début compris, fin exclue), le décor, l'ordre (les temps forts
// passent devant les saisons, le plus court d'abord), le mouvement d'un film dans ce décor
const FENETRES = [
  { cle: 'noel', nom: 'Noël', genre: 'fort', ordre: 1, cadeau: true, dates: (an) => [date(an, 11, 20), date(an, 12, 26)],
    decor: 'Christmas at home, elegant and understated: a decorated fir tree softly out of focus in the background, warm fairy-light bokeh, a few gifts wrapped in kraft paper with natural ribbon, pine branches, candlelight, a cosy wool throw. No Santa figures, no snowmen, no text.',
    mouvement: 'fairy lights twinkle softly, candle flames flicker, a few snowflakes drift past the window' },
  { cle: 'saint_valentin', nom: 'Saint-Valentin', genre: 'fort', ordre: 2, cadeau: true, dates: (an) => [date(an, 2, 1), date(an, 2, 15)],
    decor: 'Valentine\'s Day, refined and adult: soft evening light, a few red roses or petals, candlelight, linen napkins, a gift box with a satin ribbon. Romantic, never kitsch: no drawn hearts, no text.',
    mouvement: 'candle flames flicker, the evening light shifts slowly' },
  { cle: 'fete_des_meres', nom: 'Fête des mères', genre: 'fort', ordre: 2, cadeau: true, dates: (an) => { const d = feteDesMeres(an); return [plus(d, -14), plus(d, 1)]; },
    decor: 'Mother\'s Day: soft morning light, a bouquet of fresh peonies or garden flowers, a breakfast tray, a card with no readable text, gentle pastel tones.',
    mouvement: 'morning light drifts across the scene, petals stir in a light breeze' },
  { cle: 'fete_des_peres', nom: 'Fête des pères', genre: 'fort', ordre: 2, cadeau: true, dates: (an) => { const d = nemeDimanche(an, 6, 3); return [plus(d, -14), plus(d, 1)]; },
    decor: 'Father\'s Day: warm natural light, a wooden desk or workbench, leather and canvas textures, a cup of coffee, a gift wrapped in kraft paper.',
    mouvement: 'steam rises from the coffee, warm light shifts slowly' },
  { cle: 'rentree', nom: 'La rentrée', genre: 'fort', ordre: 3, cadeau: false, dates: (an) => [date(an, 8, 18), date(an, 9, 21)],
    decor: 'Back to work and school in September: crisp morning light, a tidy desk, notebooks and pencils with no readable text, a coffee cup, a fresh and orderly feeling.',
    mouvement: 'morning light moves slowly across the desk, steam rises from the coffee' },
  { cle: 'halloween', nom: 'Halloween', genre: 'fort', ordre: 3, cadeau: false, dates: (an) => [date(an, 10, 15), date(an, 11, 1)],
    decor: 'Halloween, tasteful and autumnal: an evening interior, small pumpkins and gourds, candlelight, warm orange light and deep soft shadows. No scary faces, no costumes, no text.',
    mouvement: 'candle flames flicker, shadows move gently' },
  { cle: 'hiver', nom: 'L\'hiver', genre: 'fond', ordre: 9, cadeau: false, dates: (an) => [date(an, 12, 1), date(an + 1, 3, 1)],
    decor: 'Winter cocooning at home: soft wool throws and knitted textures, warm lamp light, a steaming mug, pale frosty daylight through the window, natural wood, a muted warm palette.',
    mouvement: 'steam rises from the mug, pale winter light shifts slowly, a few snowflakes fall outside' },
  { cle: 'printemps', nom: 'Le printemps', genre: 'fond', ordre: 9, cadeau: false, dates: (an) => [date(an, 3, 1), date(an, 6, 1)],
    decor: 'Spring: fresh daylight, light linen, a few fresh flowers or blossoming branches, an open window, soft greens and pastels.',
    mouvement: 'a light breeze moves the curtain and the leaves, sunlight flickers softly' },
  { cle: 'ete', nom: 'L\'été', genre: 'fond', ordre: 9, cadeau: false, dates: (an) => [date(an, 6, 1), date(an, 9, 1)],
    decor: 'Summer: bright natural sunlight with the soft shadows of leaves, linen, a terrace or an open window, a glass of iced water, sandy sun-bleached tones.',
    mouvement: 'leaf shadows sway gently, sunlight glints on the water glass' },
  { cle: 'automne', nom: 'L\'automne', genre: 'fond', ordre: 9, cadeau: false, dates: (an) => [date(an, 9, 1), date(an, 12, 1)],
    decor: 'Autumn: low golden sunlight, wool and leather textures, a few dried leaves, warm amber and terracotta tones.',
    mouvement: 'golden light shifts slowly, a dried leaf drifts down' }
];
const PAR_CLE = Object.fromEntries(FENETRES.map((f) => [f.cle, f]));
function bornes(f, an) { return f.dates(an); }
// La fenêtre de cette clé qui contient le jour d, sinon la prochaine
function fenetre(cle, d) {
  const f = PAR_CLE[cle];
  if (!f) return null;
  const t = (d || new Date()).getTime();
  const an = new Date(t).getUTCFullYear();
  for (const a of [an - 1, an, an + 1]) {
    const [debut, fin] = bornes(f, a);
    if (t < fin.getTime()) return { cle, nom: f.nom, genre: f.genre, debut, fin, active: t >= debut.getTime() };
  }
  return null;
}
function active(cle, d) { const w = fenetre(cle, d); return !!(w && w.active); }
// Les fenêtres actives au jour d, les temps forts d'abord
function actives(d) { return FENETRES.filter((f) => active(f.cle, d)).sort((a, b) => a.ordre - b.ordre).map((f) => f.cle); }
// La clé du jour (pour la signature des publications : elle change le jour où un décor commence ou finit)
function cle(d) { return actives(d).join('+') || 'aucune'; }
// Le décor qui va à une boutique au jour d : le premier temps fort actif qu'elle n'a pas refusé, sinon sa saison
function courante(refus, d) {
  const r = refus || {};
  return actives(d).find((k) => PAR_CLE[k].genre === 'fond' || !r[k]) || null;
}
// Le prochain décor à préparer : celui qui se verra le plus tôt sur la boutique, dans les `avance` jours, pas refusé, pas
// déjà fait (un décor fait revient chaque année sans rien coûter). Une saison de fond ne se voit pas pendant un temps
// fort qui va à la boutique (Noël couvre l'hiver jusqu'au 26 décembre) : elle compte à partir de la fin de celui-ci.
// Il faut qu'il reste plus de trois jours à voir.
function aPreparer(etat, d, avance) {
  const t0 = (d || new Date()).getTime(), a = (avance == null ? 12 : avance) * J;
  const e = etat || {}, faites = e.faites || {}, refus = e.refus || {};
  const couvert = (t) => FENETRES.some((f) => f.genre === 'fort' && !refus[f.cle] && active(f.cle, new Date(t)));
  const out = [];
  for (const f of FENETRES) {
    if (faites[f.cle] || refus[f.cle]) continue;
    const w = fenetre(f.cle, new Date(t0));
    if (!w) continue;
    const fin = w.fin.getTime();
    let vu = Math.max(t0, w.debut.getTime());
    if (f.genre === 'fond') while (vu < fin && couvert(vu)) vu += J;
    let jusque = vu;
    if (f.genre === 'fond') while (jusque < fin && !couvert(jusque)) jusque += J;
    else jusque = fin;
    if (vu - t0 > a || Math.min(jusque, fin) - vu <= 3 * J) continue;
    out.push(Object.assign({}, w, { visible: new Date(vu) }));
  }
  return out.sort((x, y) => x.visible - y.visible || PAR_CLE[x.cle].ordre - PAR_CLE[y.cle].ordre)[0] || null;
}

module.exports = { FENETRES, PAR_CLE, paques, feteDesMeres, nemeDimanche, fenetre, active, actives, cle, courante, aPreparer };
