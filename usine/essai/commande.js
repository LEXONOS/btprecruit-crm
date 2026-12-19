// La commande d'essai de l'usine des pubs : tout ce que la tour enverrait pour une vraie boutique, fabriqué ici sans
// rien dépenser. Les plans sont ceux que le studio 3D vient de rendre pour le produit d'essai (la rotation, deux
// packshots), la voix et la musique sont des sons de synthèse (ffmpeg), le logo un SVG écrit ici. Les répliques ont ce
// qui casse un montage quand on l'oublie : accents, apostrophes, prix, mots longs.
// Avec --rushes (le dossier d'une vidéo dérushée par rushes.js), la deuxième pub se monte aussi sur deux scènes filmées,
// dont une plus courte que sa réplique (elle doit être ralentie, jamais déborder sur la scène suivante).
//   node essai/commande.js --rendus dossier-des-rendus-3d [--rushes dossier-derushage] --sortie dossier   → écrit dossier/commande.json
'use strict';
const fs = require('fs');
const path = require('path');
const { lancer } = require('../commun');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };

const PUBS = [
  { n: 1, nom: 'Le café froid', accroche: 'Ton café est froid à 10 h ?', voix_s: 15,
    repliques: [
      { texte: 'Ton café est déjà froid quand tu arrives au bureau ?', plan: 'p2' },
      { texte: 'Cette gourde isotherme le garde chaud douze heures.', plan: 'p1', ecran: 'Chaud 12 h' },
      { texte: 'Inox double paroi, zéro goût de plastique, zéro fuite dans le sac.', plan: 'p3' },
      { texte: 'Et l\'été, c\'est l\'eau qui reste glacée jusqu\'au soir.', plan: 'p1', ecran: 'Froid 24 h' },
      { texte: 'Commande la tienne aujourd\'hui.', plan: 'p2' }
    ], fin: { prix: '24,90 €', cta: 'Lien dans la bio', ligne: 'Livraison offerte · 5 à 9 jours · Retours 30 jours' } },
  { n: 2, nom: 'Le sac sec', accroche: 'Fini le sac trempé', voix_s: 12,
    repliques: [
      { texte: 'Une gourde qui fuit, c\'est un ordinateur à 1 200 € en danger.', plan: 'p3' },
      { texte: 'Celle-ci se verrouille d\'un quart de tour : étanche, même à l\'envers.', plan: 'p1', ecran: 'Étanche à 100 %' },
      { texte: 'Son anse s\'accroche partout, à la main comme au sac.', plan: 'p2' },
      { texte: 'Trois couleurs, une seule exigence : qu\'elle dure.', plan: 'p1' }
    ], fin: { prix: '24,90 €', cta: 'Commande sur boree.fr', ligne: 'Retours 30 jours', mention: 'Une vidéo appuie ton constat ; c\'est ton assureur qui décide.' } }
];

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 200"><g fill="#F3F5FA"><path d="M70 40c33 28 50 55 50 82a50 50 0 0 1-100 0c0-27 17-54 50-82Z"/>' +
  '<text x="160" y="132" font-family="Poppins, Arial, sans-serif" font-weight="800" font-size="104" letter-spacing="6">BORÉE</text></g></svg>';

// des mots horodatés comme ceux que rend la voix de synthèse : répartis sur la durée, au prorata de leur longueur
function mots(pub) {
  const tous = pub.repliques.map((r) => r.texte).join(' ').split(/\s+/).filter(Boolean);
  const poids = tous.map((m) => m.length + 2), total = poids.reduce((a, b) => a + b, 0);
  let t = 0.15;
  const utile = pub.voix_s - 0.5;
  return tous.map((m, i) => { const d = utile * poids[i] / total; const x = { m, t0: Math.round(t * 1000) / 1000, t1: Math.round((t + d * 0.86) * 1000) / 1000 }; t += d; return x; });
}

async function principal() {
  const rendus = path.resolve(arg('rendus', 'rendus')), sortie = path.resolve(arg('sortie', 'essai-pubs'));
  fs.mkdirSync(sortie, { recursive: true });
  const f = (n) => path.join(sortie, n);
  const trouve = (n) => { const p = path.join(rendus, n); if (!fs.existsSync(p)) throw new Error('rendu 3D manquant : ' + n); return p; };
  fs.writeFileSync(f('logo.svg'), LOGO);
  // la musique : trois notes tenues, 45 s ; les voix : un son qui « parle » (hauteur et volume qui bougent)
  await lancer('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=220:d=45', '-f', 'lavfi', '-i', 'sine=f=277:d=45', '-f', 'lavfi', '-i', 'sine=f=330:d=45',
    '-filter_complex', '[0][1][2]amix=inputs=3,tremolo=f=0.5:d=0.4,volume=0.5', '-c:a', 'libmp3lame', '-b:a', '128k', f('musique.mp3')]);
  for (const p of PUBS) {
    await lancer('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=180:d=' + p.voix_s, '-af', 'vibrato=f=5:d=0.6,tremolo=f=3.2:d=0.9,volume=0.8', '-c:a', 'libmp3lame', '-b:a', '128k', f('voix' + p.n + '.mp3')]);
  }
  // les scènes filmées de l'essai : la plus courte et la suivante, dans la copie propre de la vidéo
  const plansFilmes = {};
  if (arg('rushes')) {
    const dr = path.resolve(arg('rushes')), cr = JSON.parse(fs.readFileSync(path.join(dr, 'compte-rendu.json'), 'utf8'));
    const tri = cr.scenes.slice().sort((a, b) => (a.t1 - a.t0) - (b.t1 - b.t0));
    const courte = tri[0], autre = cr.scenes.find((x) => x.n !== courte.n) || courte;
    plansFilmes.f1 = { video: path.join(dr, 'video.mp4'), debut: courte.t0, fin: courte.t1, image: null, mouvement: null };
    plansFilmes.f2 = { video: path.join(dr, 'video.mp4'), debut: autre.t0, fin: autre.t1, image: null, mouvement: null };
    PUBS[1].repliques[0].plan = 'f1'; PUBS[1].repliques[2].plan = 'f2'; PUBS[1].repliques[3].plan = 'f2';
  }
  const commande = {
    jeton: '0123456789abcdef01234567', boutique: { id: 0, nom: 'Borée', slug: 'boree' },
    marque: { fond: '#0E1B1A', encre: '#F3F5FA', accent: '#EE6B1A', btn: '#EE6B1A', sur_btn: '#ffffff', sombre: true, polices: { titre: 'fraunces', texte: 'onest' }, logo: f('logo.svg') },
    musique: f('musique.mp3'),
    plans: Object.assign({
      p1: { video: trouve('tour/plan.mp4'), image: null, mouvement: null },
      p2: { video: null, image: trouve('fixe/pack-1.jpg'), mouvement: 'zoom_avant' },
      p3: { video: null, image: trouve('fixe/pack-3.jpg'), mouvement: 'zoom_arriere' }
    }, plansFilmes),
    pubs: PUBS.map((p) => ({ n: p.n, nom: p.nom, accroche: p.accroche, repliques: p.repliques.map((r) => ({ texte: r.texte, plan: r.plan, ecran: r.ecran || null })), voix: { url: f('voix' + p.n + '.mp3'), mots: mots(p) }, fin: p.fin }))
  };
  fs.writeFileSync(f('commande.json'), JSON.stringify(commande, null, 1));
  console.log('commande d\'essai :', f('commande.json'));
}

if (require.main === module) principal().catch((e) => { console.error('[essai]', e.message); process.exit(1); });
module.exports = { PUBS, mots };
