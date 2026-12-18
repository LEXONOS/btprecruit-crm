// La planche de l'essai : une seule image qui montre ce que les usines viennent de produire (les packshots, deux vues de
// contrôle, la rotation, quatre moments de chaque pub), pour juger d'un coup d'œil sans télécharger les artefacts. Elle
// est aussi écrite dans le journal de la tâche (en base64, entre deux repères) : on peut la relire depuis l'API.
//   node essai/planche.js --rendus dossier-3d --pubs dossier-pubs --sortie planche.jpg [--journal]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { lancer } = require('../commun');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const drapeau = (n) => process.argv.indexOf('--' + n) > 0;
const L = 270, H = 480;

async function principal() {
  const rendus = path.resolve(arg('rendus', 'rendus')), pubs = path.resolve(arg('pubs', 'pubs')), sortie = path.resolve(arg('sortie', 'planche.jpg'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planche-'));
  const cases = [];
  // (toutes les cases au même format de couleur : une case différente ferait repartir la grille de zéro)
  const caseDe = async (entree, avant) => {
    const out = path.join(dir, 'c-' + String(cases.length + 1).padStart(2, '0') + '.jpg');
    await lancer('ffmpeg', ['-y', '-loglevel', 'error'].concat(avant || [], ['-i', entree, '-frames:v', '1', '-vf', 'scale=' + L + ':' + H + ':force_original_aspect_ratio=decrease:flags=lanczos,pad=' + L + ':' + H + ':(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p', '-pix_fmt', 'yuvj420p', '-q:v', '3', out]));
    cases.push(out);
  };
  for (const f of ['fixe/pack-1.jpg', 'fixe/pack-2.jpg', 'fixe/pack-3.jpg', 'fixe/pack-4.jpg', 'fixe/controle-face.jpg', 'fixe/controle-34.jpg', 'tour/vignette.jpg']) if (fs.existsSync(path.join(rendus, f))) await caseDe(path.join(rendus, f));
  if (fs.existsSync(path.join(rendus, 'tour/plan.mp4'))) await caseDe(path.join(rendus, 'tour/plan.mp4'), ['-ss', '1.0']);
  for (const v of fs.readdirSync(pubs).filter((f) => /^pub-\d+-.*\.mp4$/.test(f)).sort()) {
    const d = parseFloat(await lancer('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path.join(pubs, v)]));
    for (const t of [1.0, d * 0.35, d * 0.62, d - 0.9]) await caseDe(path.join(pubs, v), ['-ss', Math.max(0, t).toFixed(2)]);
  }
  if (!cases.length) throw new Error('rien à montrer');
  const colonnes = 8, rangs = Math.ceil(cases.length / colonnes);
  await lancer('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-start_number', '1', '-i', path.join(dir, 'c-%02d.jpg'), '-vf', 'tile=' + colonnes + 'x' + rangs + ':padding=6:margin=6:color=white,scale=1500:-2:flags=lanczos', '-frames:v', '1', '-q:v', '7', sortie]);
  console.log('planche :', sortie, Math.round(fs.statSync(sortie).size / 1024) + ' Ko');
  if (drapeau('journal')) {
    console.log('PLANCHE-DEBUT');
    console.log(fs.readFileSync(sortie).toString('base64').replace(/(.{160})/g, '$1\n'));
    console.log('PLANCHE-FIN');
  }
}
if (require.main === module) principal().catch((e) => { console.error('[essai]', e.message); process.exit(1); });
