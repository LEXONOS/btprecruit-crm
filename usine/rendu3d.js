// L'usine du studio 3D du Comptoir (GitHub Actions, .github/workflows/comptoir-3d.yml) : chaque tâche fait une partie
// du travail, en parallèle des autres. « fixe » : les cinq vues de contrôle, les quatre packshots, le modèle allégé pour
// la fiche produit (textures WebP 2048 px) et sa version iPhone ; « tour », « approche », « revele » : un plan animé
// chacune. La partie demande sa commande à la tour, rend avec Blender (rendu3d.py), envoie ses fichiers par liens signés
// et rend compte. Le modèle ne vient que de fal (là où il a été construit).
//   node rendu3d.js --boutique 12 --partie fixe|tour|approche|revele
//   node rendu3d.js --local modele.glb --partie fixe --sortie dossier [--rapide]   (essai, sans la tour)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { journal, lancer, tour, televerser } = require('./commun');

const PARTIES = { fixe: 'controle,packshots', tour: 'tour', approche: 'approche', revele: 'revele' };
const TYPES = { jpg: 'image/jpeg', mp4: 'video/mp4', glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };
const MAX_OCTETS = 49 * 1048576;
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const drapeau = (n) => process.argv.indexOf('--' + n) > 0;

// le modèle ne se télécharge que chez fal (son CDN, ou son ancien stockage)
function adresseAutorisee(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (/(^|\.)fal\.media$/.test(u.hostname) || (u.hostname === 'storage.googleapis.com' && u.pathname.startsWith('/falserverless/')));
  } catch (e) { return false; }
}
async function telecharger(url, fichier) {
  if (!adresseAutorisee(url)) throw new Error('adresse refusée : ' + String(url).slice(0, 80));
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 300 * 1048576) throw new Error('fichier trop lourd');
      fs.writeFileSync(fichier, buf);
      return buf.length;
    } catch (e) { if (essai === 2) throw new Error('téléchargement de ' + path.basename(fichier) + ' : ' + e.message); await new Promise((ok) => setTimeout(ok, 4000)); }
  }
}

const blender = (glb, sortie, quoi, couleurs, rapide) => lancer('python3', [path.join(__dirname, 'rendu3d.py'), '--glb', glb, '--sortie', sortie, '--quoi', quoi,
  '--fond', couleurs.fond, '--accent', couleurs.accent, '--sombre', couleurs.sombre].concat(rapide ? ['--rapide'] : []));
const jpeg = (png, jpg) => lancer('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '2', jpg]);
// 24 images/s, portées en 1080 x 1920 (lanczos), H.264 de haute qualité
const encoder = (dossier, mp4) => lancer('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '24', '-i', path.join(dossier, '%04d.png'), '-vf', 'scale=1080:1920:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high', '-movflags', '+faststart', '-an', mp4]);

async function partieFixe(dir, glb, usdzUrl, couleurs, rapide) {
  const out = {};
  await blender(glb, dir, PARTIES.fixe, couleurs, rapide);
  for (const v of ['face', 'droite', 'dos', 'gauche', '34']) { const p = path.join(dir, 'controle-' + v + '.png'); if (fs.existsSync(p)) { await jpeg(p, p.replace(/\.png$/, '.jpg')); out['controle-' + v + '.jpg'] = p.replace(/\.png$/, '.jpg'); } }
  for (const k of [1, 2, 3, 4]) { const p = path.join(dir, 'pack-' + k + '.png'); if (fs.existsSync(p)) { await jpeg(p, p.replace(/\.png$/, '.jpg')); out['pack-' + k + '.jpg'] = p.replace(/\.png$/, '.jpg'); } }
  // le modèle allégé pour la fiche produit : géométrie compressée (meshopt, décodée par model-viewer lui-même, sans
  // aller chercher de décodeur ailleurs), textures en WebP 2048 px, rien d'autre de changé (ni simplifié ni fusionné :
  // c'est le modèle contrôlé) ; deux à trois fois plus léger
  const web = path.join(dir, 'modele.glb');
  try {
    await lancer('gltf-transform', ['optimize', glb, web, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '2048', '--simplify', 'false', '--join', 'false', '--instance', 'false', '--flatten', 'false']);
  } catch (e) { journal('allègement impossible, modèle tel quel :', e.message.slice(0, 200)); fs.copyFileSync(glb, web); }
  if (fs.statSync(web).size <= MAX_OCTETS) out['modele.glb'] = web;
  if (usdzUrl) { const u = path.join(dir, 'modele.usdz'); try { await telecharger(usdzUrl, u); if (fs.statSync(u).size <= MAX_OCTETS) out['modele.usdz'] = u; } catch (e) { journal('pas de version iPhone :', e.message); } }
  return out;
}
async function partiePlan(dir, glb, partie, couleurs, rapide) {
  await blender(glb, dir, partie, couleurs, rapide);
  // une machine lente : le plan a tenu son budget en baissant ses échantillons (rendu3d.py), on le dit dans le journal
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'journal-' + partie + '.json'), 'utf8')), p = (j.plans || {})[partie];
    if (p) {
      journal('plan « ' + partie + ' » : ' + p.images + ' images en ' + Math.round(p.duree) + ' s' + (p.echantillons[1] < p.echantillons[0] ? ', allégé en route (' + p.echantillons[0] + ' puis ' + p.echantillons[1] + ' échantillons : machine lente)' : ''));
      // l'allure réelle, palier par palier : c'est elle qui dit si la machine était lente ou si le plan est lourd
      if (Array.isArray(p.allure) && p.allure.length) journal('allure : première image ' + p.allure[0][2] + ' s ; ' + p.allure.slice(1).map((a) => a[1] + ' image' + (a[1] > 1 ? 's' : '') + ' à ' + a[0] + ' éch., ' + a[2] + ' s l\'une').join(' ; '));
    }
  } catch (e) { /* pas de journal : rien à dire */ }
  const images = path.join(dir, 'plan-' + partie);
  const mp4 = path.join(dir, 'plan.mp4'), vignette = path.join(dir, 'vignette.jpg');
  await encoder(images, mp4);
  const n = fs.readdirSync(images).filter((f) => /\.png$/.test(f)).sort();
  await jpeg(path.join(images, n[Math.floor(n.length * 0.6)] || n[0]), vignette);
  return { fichiers: { 'plan.mp4': mp4, 'vignette.jpg': vignette }, duree: n.length / 24 };
}

async function principal() {
  const partie = arg('partie');
  if (!PARTIES[partie]) throw new Error('partie inconnue : ' + partie);
  const rapide = drapeau('rapide');
  const couleursLocales = { fond: '#E6E6E8', accent: '#F59E0B', sombre: '#14161B' };
  // essai local : un fichier glb, pas de tour
  if (arg('local')) {
    const dir = path.resolve(arg('sortie') || 'sortie-3d');
    fs.mkdirSync(dir, { recursive: true });
    const r = partie === 'fixe' ? await partieFixe(dir, path.resolve(arg('local')), null, couleursLocales, rapide) : (await partiePlan(dir, path.resolve(arg('local')), partie, couleursLocales, rapide)).fichiers;
    journal('fait :', Object.keys(r).join(', '));
    return;
  }
  const boutique = String(arg('boutique') || '');
  if (!/^\d{1,12}$/.test(boutique)) throw new Error('boutique invalide');
  const t0 = Date.now();
  const cmd = await tour('rendu3d', { boutique, partie }, 'GET');
  if (!cmd || !cmd.jeton) throw new Error('pas de commande pour cette boutique');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rendu3d-'));
  const glb = path.join(dir, 'source.glb');
  let compte;
  try {
    await telecharger(cmd.glb, glb);
    let fichiers, duree = null;
    if (partie === 'fixe') fichiers = await partieFixe(dir, glb, cmd.usdz, cmd.couleurs || couleursLocales, rapide);
    else { const r = await partiePlan(dir, glb, partie, cmd.couleurs || couleursLocales, rapide); fichiers = r.fichiers; duree = r.duree; }
    const liste = Object.entries(fichiers).map(([nom, f]) => ({ nom, taille: fs.statSync(f).size }));
    const l = await tour('rendu3d_televerser', { boutique, jeton: cmd.jeton, partie, fichiers: liste });
    for (const [nom, f] of Object.entries(fichiers)) await televerser(l.liens[nom], f, TYPES[nom.split('.').pop()] || 'application/octet-stream');
    const journalBlender = fs.readdirSync(dir).filter((f) => /^journal-.*\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))[0] || {};
    compte = { ok: true, chemins: l.chemins, duree, journal: { secondes: Math.round((Date.now() - t0) / 1000), blender: journalBlender.etapes || null } };
  } catch (e) {
    journal('échec :', e.message);
    compte = { ok: false, erreur: String(e.message || e).slice(0, 300), journal: { secondes: Math.round((Date.now() - t0) / 1000) } };
  }
  await tour('rendu3d_partie', Object.assign({ boutique, jeton: cmd.jeton, partie }, compte));
  if (!compte.ok) process.exitCode = 1;
}

if (require.main === module) principal().catch((e) => { console.error('[rendu3d]', e.message); process.exit(1); });
module.exports = { adresseAutorisee, PARTIES, TYPES };
