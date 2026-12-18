// La vidéo d'essai du dérushage : ce qu'un téléphone donnerait de plus piégeux. Verticale, 60 images/s, en HDR (HLG,
// 10 bits, HEVC, comme un iPhone), avec du son, trois scènes franches dont une longue prise. Fabriquée par ffmpeg, sans
// rien télécharger. Si l'encodeur HEVC manque, la même vidéo sort en couleurs standard (le reste de l'essai tient).
//   node essai/clip.js --sortie clip.mov
'use strict';
const { lancer } = require('../commun');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };

async function principal() {
  const sortie = arg('sortie', 'clip.mov');
  const scenes = ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=60:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=1080x1920:r=60', '-f', 'lavfi', '-i', 'smptehdbars=s=1080x1920:r=60:d=9', '-f', 'lavfi', '-i', 'sine=f=300:d=14.4'];
  const filtre = (pix) => '[1:v]trim=duration=2.4,setpts=PTS-STARTPTS,setsar=1[m];[0:v]setsar=1[a];[2:v]setsar=1[b];[a][m][b]concat=n=3:v=1:a=0,format=' + pix + '[v]';
  const encodeurs = await lancer('ffmpeg', ['-hide_banner', '-encoders']);
  if (/libx265/.test(encodeurs)) {
    await lancer('ffmpeg', ['-y', '-loglevel', 'error'].concat(scenes, ['-filter_complex', filtre('yuv420p10le'), '-map', '[v]', '-map', '3:a', '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '24',
      '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-tag:v', 'hvc1', '-c:a', 'aac', '-shortest', sortie]));
    console.log('vidéo d\'essai (HDR HLG, HEVC 10 bits, 60 i/s) :', sortie);
  } else {
    await lancer('ffmpeg', ['-y', '-loglevel', 'error'].concat(scenes, ['-filter_complex', filtre('yuv420p'), '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-shortest', sortie]));
    console.log('vidéo d\'essai (couleurs standard, pas d\'encodeur HEVC ici) :', sortie);
  }
}
if (require.main === module) principal().catch((e) => { console.error('[essai]', e.message); process.exit(1); });
