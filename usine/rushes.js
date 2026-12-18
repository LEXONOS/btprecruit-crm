// Le dérushage des vraies vidéos du produit (GitHub Actions, .github/workflows/comptoir-rushes.yml). Louis dépose ses
// propres vidéos (le produit filmé au téléphone, ou les vidéos que son fournisseur lui a données) : pour chacune,
// l'usine la met au propre (1080p, 30 images/s, couleurs standard même quand le téléphone a filmé en HDR, rotation
// appliquée, son retiré), repère ses scènes (les coupes, et les longues prises découpées en fenêtres), sort une vignette
// par scène avec sa netteté et sa lumière, et une planche numérotée que Kenza regardera (Claude) pour savoir ce que
// chaque scène montre. Les fichiers repartent dans le stockage de la tour ; l'original n'est plus nécessaire ensuite.
//   node rushes.js --boutique 12
//   node rushes.js --local clip.mp4 --sortie dossier     (essai, sans la tour)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { journal, tour, televerser } = require('./commun');

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const POLICE = path.join(__dirname, 'polices', 'Poppins-Bold.ttf');
const SECONDES_MAX = 120;          // au-delà, seul le début est gardé
const SCENES_MAX = 12;
const SCENE_MIN = 0.7;             // une scène plus courte rejoint sa voisine
const FENETRE = 5;                 // une longue prise est découpée en fenêtres de 5 s au plus
const OCTETS_MAX = 48 * 1048576;

// Les vidéos déposées ne viennent que du stockage de la tour (liens signés de l'espace « comptoir »)
const STOCKAGE = /^[a-z0-9]{20}\.supabase\.co$/;
function adresseAutorisee(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && STOCKAGE.test(u.hostname) && /^\/storage\/v1\/object\/sign\/comptoir\/b\/\d+\/rushes\//.test(u.pathname); } catch (e) { return false; }
}
// ffmpeg et ffprobe lisent un fichier venu de l'extérieur : ils tournent sans les variables de l'usine (aucun secret)
function outil(cmd, args) {
  return new Promise((ok, ko) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: os.tmpdir(), LANG: 'C.UTF-8' } });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); });
    p.stderr.on('data', (d) => { err += d; if (err.length > 4e6) err = err.slice(-2e6); });
    p.on('error', ko);
    p.on('close', (c) => (c === 0 ? ok({ out, err }) : ko(new Error(path.basename(cmd) + ' : ' + (err || out).slice(-600)))));
  });
}
async function telecharger(url, fichier) {
  if (!adresseAutorisee(url)) throw new Error('adresse refusée');
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 20000 || buf.length > 60 * 1048576) throw new Error('taille inattendue : ' + buf.length);
      fs.writeFileSync(fichier, buf);
      return;
    } catch (e) { if (essai === 2) throw new Error('téléchargement : ' + e.message); await new Promise((ok) => setTimeout(ok, 4000)); }
  }
}

/* ── ce que la vidéo est ── */
// La raison rendue au vendeur : une phrase qu'il comprend. Le détail technique reste dans le journal de la tâche.
function raison(e) {
  const m = String((e && e.message) || e || '');
  if (/^ffprobe : /.test(m)) return 'fichier illisible : la vidéo est abîmée ou dans un format que l\'usine ne lit pas. Réexporte-la en MP4 depuis ton téléphone ou ton logiciel, puis dépose-la à nouveau.';
  if (/^ffmpeg : /.test(m)) return 'la mise au propre de cette vidéo a échoué. Réexporte-la en MP4 (H.264), puis dépose-la à nouveau.';
  if (/^téléchargement : /.test(m)) return 'l\'usine n\'a pas pu récupérer la vidéo : relance.';
  return m.slice(0, 300) || 'le dérushage a échoué';
}

async function sonder(f) {
  const j = JSON.parse((await outil('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f])).out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video' && !(s.disposition || {}).attached_pic);
  if (!v) throw new Error('ce fichier n\'a pas d\'image (ce n\'est pas une vidéo)');
  const [n, d] = String(v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate || '30/1').split('/').map(Number);
  // la rotation du téléphone (ffmpeg l'applique tout seul au décodage) : largeur et hauteur telles qu'on les verra
  let rot = Number((v.tags || {}).rotate) || 0;
  (v.side_data_list || []).forEach((s) => { if (s.rotation != null) rot = Number(s.rotation) || 0; });
  const couche = Math.abs(rot) % 180 === 90;
  const l = couche ? v.height : v.width, h = couche ? v.width : v.height;
  const duree = Number(v.duration) || Number((j.format || {}).duration) || 0;
  const hdr = ['arib-std-b67', 'smpte2084'].indexOf(v.color_transfer) >= 0;
  return { largeur: l, hauteur: h, ips: d ? Math.round((n / d) * 100) / 100 : 30, duree: Math.round(duree * 100) / 100, hdr, transfert: v.color_transfer || null, codec: v.codec_name, audio: (j.streams || []).some((s) => s.codec_type === 'audio') };
}

/* ── la mise au propre : 1080p au plus, 30 i/s au plus, couleurs standard (BT.709), sans le son ── */
async function normaliser(src, m, out) {
  const portrait = m.hauteur >= m.largeur;
  // jamais agrandie : le petit côté à 1080 au plus, dimensions paires
  const echelle = portrait ? "scale='min(1080,iw)':-2:flags=lanczos" : "scale=-2:'min(1080,ih)':flags=lanczos";
  // HDR du téléphone (HLG ou PQ) : ramené en couleurs standard, sinon l'image sort grise et délavée
  const sdr = m.hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,' : '';
  const base = (crf, debit) => ['-y', '-loglevel', 'error', '-i', src, '-t', String(SECONDES_MAX), '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', sdr + echelle + (m.ips > 31 ? ',fps=30' : '') + ',format=yuv420p,setsar=1',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-maxrate', debit, '-bufsize', '14M', '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out];
  try { await outil('ffmpeg', base(20, '7M')); }
  catch (e) {
    // un ffmpeg sans zscale : le HDR est converti sans mise en tons (moins beau, mais lisible)
    if (!m.hdr || !/zscale|No such filter/i.test(e.message)) throw e;
    m.hdr_approx = true;
    await outil('ffmpeg', base(20, '7M').map((x) => (typeof x === 'string' && x.indexOf('zscale') === 0 ? x.replace(sdr, 'colorspace=all=bt709:iall=bt2020:fast=1,') : x)));
  }
  if (fs.statSync(out).size > OCTETS_MAX) await outil('ffmpeg', base(25, '3500k'));
  if (fs.statSync(out).size > OCTETS_MAX) throw new Error('vidéo trop lourde même compressée : dépose un extrait plus court');
}

/* ── les scènes ── */
// les coupes franches (le changement d'image dépasse le seuil)
async function coupes(f, seuil) {
  const r = await outil('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-an', '-vf', "select='gt(scene," + seuil + ")',showinfo", '-f', 'null', '-']);
  const out = [];
  String(r.err).replace(/pts_time:([\d.]+)/g, (m, t) => { out.push(Number(t)); return m; });
  return out;
}
function decouper(duree, points) {
  let bornes = [0].concat(points.filter((t) => t > 0.05 && t < duree - 0.05).sort((a, b) => a - b), [duree]);
  // les scènes trop courtes rejoignent la suivante (ou la précédente, pour la dernière)
  const fusion = [bornes[0]];
  for (let i = 1; i < bornes.length; i++) {
    if (bornes[i] - fusion[fusion.length - 1] < SCENE_MIN && i < bornes.length - 1) continue;
    fusion.push(bornes[i]);
  }
  if (fusion.length > 2 && fusion[fusion.length - 1] - fusion[fusion.length - 2] < SCENE_MIN) fusion.splice(fusion.length - 2, 1);
  bornes = fusion;
  // les longues prises en fenêtres égales de 5 s au plus : Kenza peut en choisir un moment précis
  const scenes = [];
  for (let i = 0; i < bornes.length - 1; i++) {
    const a = bornes[i], b = bornes[i + 1], n = Math.max(1, Math.ceil((b - a) / FENETRE - 1e-6));
    for (let k = 0; k < n; k++) scenes.push({ t0: a + ((b - a) * k) / n, t1: a + ((b - a) * (k + 1)) / n, coupe: k === 0 });
  }
  return scenes;
}
async function scenesDe(f, duree) {
  let scenes = [];
  for (const seuil of [0.32, 0.45, 0.6]) {
    scenes = decouper(duree, await coupes(f, seuil));
    if (scenes.length <= SCENES_MAX) break;
  }
  // encore trop : des fenêtres égales sur toute la durée
  if (scenes.length > SCENES_MAX) scenes = Array.from({ length: SCENES_MAX }, (x, k) => ({ t0: (duree * k) / SCENES_MAX, t1: (duree * (k + 1)) / SCENES_MAX, coupe: false }));
  return scenes.map((s, k) => ({ n: k + 1, t0: Math.round(s.t0 * 100) / 100, t1: Math.round(s.t1 * 100) / 100 }));
}
// la netteté (flou mesuré par ffmpeg : plus c'est haut, plus c'est flou) et la lumière moyenne (0 à 255) d'une image
async function mesurer(image) {
  const r = await outil('ffmpeg', ['-hide_banner', '-nostats', '-i', image, '-vf', 'blurdetect,signalstats,metadata=print:file=-', '-f', 'null', '-']).catch(() => ({ out: '' }));
  const lire = (cle) => { const m = String(r.out).match(new RegExp(cle + '=([\\d.]+)')); return m ? Math.round(Number(m[1]) * 100) / 100 : null; };
  return { flou: lire('lavfi\\.blur'), lumiere: lire('lavfi\\.signalstats\\.YAVG') };
}

/* ── une vidéo entière ── */
async function deruscher(src, dir) {
  const m0 = await sonder(src);
  if (!(m0.duree >= 1)) throw new Error('vidéo trop courte (moins d\'une seconde)');
  if (m0.largeur < 480 || m0.hauteur < 480) throw new Error('vidéo trop petite (' + m0.largeur + ' x ' + m0.hauteur + ') : il faut au moins 480 pixels de côté');
  const video = path.join(dir, 'video.mp4');
  await normaliser(src, m0, video);
  const m = await sonder(video);
  const meta = { duree: m.duree, largeur: m.largeur, hauteur: m.hauteur, ips: m.ips, portrait: m.hauteur >= m.largeur, hdr: m0.hdr, hdr_approx: !!m0.hdr_approx, origine: { largeur: m0.largeur, hauteur: m0.hauteur, duree: m0.duree, codec: m0.codec }, coupee: m0.duree > SECONDES_MAX + 0.5 };
  const scenes = await scenesDe(video, m.duree);
  const fichiers = { 'video.mp4': video };
  // une vignette par scène (son milieu), et la même en case numérotée pour la planche
  const [cl, ch] = meta.portrait ? [384, 682] : [640, 360];
  for (const s of scenes) {
    const nom = 's-' + String(s.n).padStart(2, '0') + '.jpg', v = path.join(dir, nom), milieu = (s.t0 + s.t1) / 2;
    await outil('ffmpeg', ['-y', '-loglevel', 'error', '-ss', milieu.toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=-2:480:flags=lanczos', '-q:v', '4', v]);
    Object.assign(s, await mesurer(v));
    fichiers[nom] = v;
    const texte = fs.existsSync(POLICE) ? ",drawtext=fontfile='" + POLICE.replace(/[\\:']/g, '\\$&') + "':text='" + s.n + "':fontsize=54:fontcolor=white:box=1:boxcolor=black@0.78:boxborderw=14:x=14:y=14" : '';
    await outil('ffmpeg', ['-y', '-loglevel', 'error', '-i', v, '-vf', 'scale=' + cl + ':' + ch + ':force_original_aspect_ratio=decrease:flags=lanczos,pad=' + cl + ':' + ch + ':(ow-iw)/2:(oh-ih)/2:color=0x202020' + texte, '-q:v', '3', path.join(dir, 'case-' + String(s.n).padStart(2, '0') + '.jpg')]);
  }
  const colonnes = meta.portrait ? Math.min(4, scenes.length) : Math.min(3, scenes.length), rangs = Math.ceil(scenes.length / colonnes);
  const planche = path.join(dir, 'planche.jpg');
  await outil('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-start_number', '1', '-i', path.join(dir, 'case-%02d.jpg'), '-vf', 'tile=' + colonnes + 'x' + rangs + ':padding=10:margin=10:color=white', '-frames:v', '1', '-q:v', '3', planche]);
  fichiers['planche.jpg'] = planche;
  return { meta, scenes, fichiers, planche: { colonnes, rangs } };
}

async function principal() {
  if (arg('local')) {
    const dir = path.resolve(arg('sortie') || 'sortie-rushes');
    fs.mkdirSync(dir, { recursive: true });
    const r = await deruscher(path.resolve(arg('local')), dir);
    fs.writeFileSync(path.join(dir, 'compte-rendu.json'), JSON.stringify({ meta: r.meta, scenes: r.scenes, planche: r.planche }, null, 1));
    journal('dérushée :', r.meta.duree + ' s,', r.scenes.length + ' scène(s),', r.meta.largeur + ' x ' + r.meta.hauteur + (r.meta.hdr ? ', HDR ramené en couleurs standard' : ''));
    return;
  }
  const boutique = String(arg('boutique') || '');
  if (!/^\d{1,12}$/.test(boutique)) throw new Error('boutique invalide');
  const cmd = await tour('rushes', { boutique }, 'GET');
  if (!cmd || !cmd.jeton || !Array.isArray(cmd.clips) || !cmd.clips.length) throw new Error('rien à dérusher pour cette boutique');
  let reussies = 0;
  for (const clip of cmd.clips.slice(0, 12)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rushes-'));
    let compte;
    try {
      const src = path.join(dir, 'source');
      await telecharger(clip.url, src);
      const r = await deruscher(src, dir);
      const liste = Object.entries(r.fichiers).map(([nom, f]) => ({ nom, taille: fs.statSync(f).size }));
      const l = await tour('rushes_televerser', { boutique, jeton: cmd.jeton, clip: clip.id, fichiers: liste });
      for (const [nom, f] of Object.entries(r.fichiers)) await televerser(l.liens[nom], f, /\.mp4$/.test(nom) ? 'video/mp4' : 'image/jpeg');
      compte = { ok: true, chemins: l.chemins, meta: r.meta, scenes: r.scenes, planche: r.planche };
      reussies++;
      journal('vidéo ' + clip.id + ' dérushée : ' + r.meta.duree + ' s, ' + r.scenes.length + ' scène(s)');
    } catch (e) {
      journal('vidéo ' + clip.id + ' : échec :', e.message);
      compte = { ok: false, erreur: raison(e) };
    }
    await tour('rushes_clip', Object.assign({ boutique, jeton: cmd.jeton, clip: clip.id }, compte));
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (!reussies) process.exitCode = 1;
}

if (require.main === module) principal().catch((e) => { console.error('[rushes]', e.message); process.exit(1); });
module.exports = { adresseAutorisee, decouper, raison, SECONDES_MAX, SCENES_MAX };
