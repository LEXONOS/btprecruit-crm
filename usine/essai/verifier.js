// Le contrôle de l'essai des usines : ce que le studio 3D et l'usine des pubs viennent de produire est-il ce que la
// tour attend ? Les fichiers, leurs dimensions, leur durée, le son et son niveau. Écrit un résumé lisible (le résumé de
// la tâche GitHub) et sort en erreur au premier écart.
//   node essai/verifier.js --rendus dossier-3d [--rushes dossier-derushage] [--pubs dossier-pubs] [--complet]
'use strict';
const fs = require('fs');
const path = require('path');
const { lancer } = require('../commun');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const drapeau = (n) => process.argv.indexOf('--' + n) > 0;
const lignes = [], ecarts = [];
function note(ok, quoi, detail) { lignes.push('| ' + (ok ? 'oui' : '**NON**') + ' | ' + quoi + ' | ' + (detail == null ? '' : String(detail)) + ' |'); if (!ok) ecarts.push(quoi + (detail ? ' (' + detail + ')' : '')); }

async function sonde(f) {
  const j = JSON.parse(await lancer('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]));
  const v = (j.streams || []).find((s) => s.codec_type === 'video'), a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const [n, d] = String((v || {}).r_frame_rate || '0/1').split('/').map(Number);
  return { l: v ? v.width : 0, h: v ? v.height : 0, ips: d ? n / d : 0, codec: v ? v.codec_name : null, pix: v ? v.pix_fmt : null, trc: v ? v.color_transfer || null : null, audio: a ? a.codec_name : null, duree: Number((j.format || {}).duration) || 0, taille: Number((j.format || {}).size) || 0 };
}
// le niveau sonore intégré (LUFS), mesuré comme les plateformes le mesurent
async function lufs(f) {
  const out = await new Promise((ok) => {
    const p = require('child_process').spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-vn', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']);
    let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', () => ok(err));
  });
  const m = out.match(/Integrated loudness:[\s\S]*?I:\s*(-?[\d.]+)\s*LUFS/);
  return m ? Number(m[1]) : null;
}

async function rendus3d(dir, complet) {
  const fixe = path.join(dir, 'fixe'), tour = path.join(dir, 'tour');
  for (const v of ['face', 'droite', 'dos', 'gauche', '34']) {
    const f = path.join(fixe, 'controle-' + v + '.jpg');
    if (!fs.existsSync(f)) { note(false, 'vue de contrôle ' + v, 'absente'); continue; }
    const s = await sonde(f);
    note(s.l === 640 && s.h === 640, 'vue de contrôle ' + v, s.l + ' x ' + s.h);
  }
  const cote = complet ? 1400 : 700;
  for (const k of [1, 2, 3, 4]) {
    const f = path.join(fixe, 'pack-' + k + '.jpg');
    if (!fs.existsSync(f)) { note(false, 'packshot ' + k, 'absent'); continue; }
    const s = await sonde(f);
    note(s.l === cote && s.h === cote && fs.statSync(f).size > 20000, 'packshot ' + k, s.l + ' x ' + s.h + ', ' + Math.round(fs.statSync(f).size / 1024) + ' Ko');
  }
  const glb = path.join(fixe, 'modele.glb');
  if (fs.existsSync(glb)) {
    const b = fs.readFileSync(glb);
    const json = b.slice(20, 20 + b.readUInt32LE(12)).toString('utf8');
    note(b.slice(0, 4).toString() === 'glTF', 'modèle de la fiche produit (GLB)', Math.round(b.length / 1024) + ' Ko');
    note(/EXT_meshopt_compression/.test(json), 'géométrie compressée (meshopt)', '');
    note(/image\/webp/.test(json), 'textures en WebP', '');
  } else note(false, 'modèle de la fiche produit (GLB)', 'absent');
  const plan = path.join(tour, 'plan.mp4');
  if (fs.existsSync(plan)) {
    const s = await sonde(plan);
    note(s.l === 1080 && s.h === 1920 && Math.abs(s.ips - 24) < 0.01 && s.codec === 'h264' && s.pix === 'yuv420p', 'rotation 360° : format', s.l + ' x ' + s.h + ', ' + s.ips + ' i/s, ' + s.codec + ' ' + s.pix);
    note(Math.abs(s.duree - 4) < 0.2, 'rotation 360° : durée', s.duree.toFixed(2) + ' s');
    note(fs.existsSync(path.join(tour, 'vignette.jpg')), 'rotation 360° : vignette', '');
  } else note(false, 'rotation 360°', 'absente');
  // les temps de Blender, étape par étape (ce que la tour reçoit dans le compte rendu)
  for (const d of [fixe, tour]) {
    for (const f of fs.existsSync(d) ? fs.readdirSync(d).filter((x) => /^journal-.*\.json$/.test(x)) : []) {
      const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
      lignes.push('| temps | ' + f + ' | ' + JSON.stringify(j.etapes || j).slice(0, 300) + ' |');
    }
  }
}

// Le dérushage de la vidéo d'essai (verticale, HDR, 60 i/s, trois scènes dont une longue prise de 9 s)
async function rushes(dir) {
  const cr = JSON.parse(fs.readFileSync(path.join(dir, 'compte-rendu.json'), 'utf8'));
  const s = await sonde(path.join(dir, 'video.mp4'));
  note(s.l === 1080 && s.h === 1920 && s.codec === 'h264' && s.pix === 'yuv420p' && Math.abs(s.ips - 30) < 0.01, 'vidéo mise au propre', s.l + ' x ' + s.h + ', ' + s.ips + ' i/s, ' + s.codec + ' ' + s.pix);
  note(s.trc === 'bt709', 'couleurs standard (BT.709)', (cr.meta.hdr ? 'filmée en HDR, ' : '') + 'sortie en ' + s.trc + (cr.meta.hdr_approx ? ' (sans mise en tons : zscale absent)' : ''));
  note(!s.audio, 'son retiré', s.audio || 'aucun');
  const bornes = cr.scenes.map((x) => x.t0 + '-' + x.t1).join(' ');
  note(cr.scenes.length === 4 && Math.abs(cr.scenes[1].t0 - 3) < 0.15 && Math.abs(cr.scenes[2].t0 - 5.4) < 0.15, 'scènes repérées (coupes à 3 s et 5,4 s, la longue prise en deux fenêtres)', bornes);
  note(cr.scenes.every((x) => fs.existsSync(path.join(dir, 's-' + String(x.n).padStart(2, '0') + '.jpg')) && x.flou != null && x.lumiere != null), 'une vignette par scène, avec sa netteté et sa lumière', cr.scenes.map((x) => x.flou + '/' + x.lumiere).join(' '));
  const p = await sonde(path.join(dir, 'planche.jpg'));
  note(p.l > 1000 && p.h > 600, 'planche numérotée', p.l + ' x ' + p.h);
}

async function pubs(dir) {
  const videos = fs.readdirSync(dir).filter((f) => /^pub-\d+-.*\.mp4$/.test(f)).sort();
  note(videos.length === 2, 'deux pubs montées', videos.join(', '));
  for (const f of videos) {
    const p = path.join(dir, f), s = await sonde(p), n = f.match(/^pub-(\d+)-/)[1];
    note(s.l === 1080 && s.h === 1920 && s.codec === 'h264' && s.pix === 'yuv420p', 'pub ' + n + ' : image', s.l + ' x ' + s.h + ', ' + s.ips.toFixed(0) + ' i/s, ' + s.codec);
    note(s.audio === 'aac', 'pub ' + n + ' : son', s.audio);
    note(s.duree > 10 && s.duree < 45, 'pub ' + n + ' : durée', s.duree.toFixed(1) + ' s, ' + (s.taille / 1048576).toFixed(1) + ' Mo');
    const l = await lufs(p);
    note(l != null && l > -16.5 && l < -11.5, 'pub ' + n + ' : niveau sonore (-14 LUFS visés)', l == null ? 'non mesuré' : l + ' LUFS');
    const srt = fs.readdirSync(dir).find((x) => x.startsWith('pub-' + n + '-') && /\.srt$/.test(x));
    const t = srt ? fs.readFileSync(path.join(dir, srt), 'utf8') : '';
    note(/-->/.test(t) && /é|è|à|ç/.test(t), 'pub ' + n + ' : sous-titres (accents gardés)', (t.match(/-->/g) || []).length + ' blocs');
    note(!!fs.readdirSync(dir).find((x) => x.startsWith('pub-' + n + '-') && /\.jpg$/.test(x)), 'pub ' + n + ' : vignette', '');
  }
}

async function principal() {
  if (arg('rendus')) await rendus3d(path.resolve(arg('rendus')), drapeau('complet'));
  if (arg('rushes')) await rushes(path.resolve(arg('rushes')));
  if (arg('pubs')) await pubs(path.resolve(arg('pubs')));
  const md = '### Essai des usines du Comptoir\n\n| conforme | quoi | détail |\n|---|---|---|\n' + lignes.join('\n') + '\n\n' + (ecarts.length ? ecarts.length + ' écart(s).' : 'Tout est conforme.') + '\n';
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (ecarts.length) { console.error('[essai] écarts : ' + ecarts.join(' ; ')); process.exit(1); }
}

if (require.main === module) principal().catch((e) => { console.error('[essai]', e.message); process.exit(1); });
