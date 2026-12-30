// L'usine des plateaux du Comptoir (GitHub Actions, .github/workflows/comptoir-plateau.yml) : le vrai produit, détouré
// sur ses vraies photos et agrandi, posé dans un décor de studio aux couleurs de la marque (plateau.py, Blender). Chaque
// tâche fait une partie des vues, en parallèle des autres ; la première rend aussi les produits détourés (fond
// transparent) dont la vitrine se sert. La partie demande sa commande à la tour, télécharge les photos par liens signés,
// rend, envoie ses fichiers par liens signés et rend compte. Aucun service payant.
//   node plateau.js --boutique 12 --partie 1
//   node plateau.js --boutique 12 --partie 1 --echec "outils"   (la tâche est tombée avant de rendre : la tour le sait)
//   node plateau.js --local commande.json --photos dossier --sortie dossier   (essai, sans la tour)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { journal, tour, televerser } = require('./commun');

const TYPES = { jpg: 'image/jpeg', webp: 'image/webp' };
const MAX_OCTETS = 8 * 1048576;
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };

// les photos ne viennent que du stockage de la tour (Supabase), par lien signé
function adresseAutorisee(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)supabase\.(co|in)$/.test(u.hostname) && u.pathname.indexOf('/storage/v1/') === 0; } catch (e) { return false; }
}
async function telecharger(url, fichier) {
  if (!adresseAutorisee(url)) throw new Error('adresse refusée : ' + String(url).slice(0, 60));
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > 20 * 1048576) throw new Error('taille refusée');
      fs.writeFileSync(fichier, buf); return;
    } catch (e) { if (essai === 2) throw new Error('photo ' + path.basename(fichier) + ' : ' + e.message); await new Promise((ok) => setTimeout(ok, 3000)); }
  }
}
// Blender écrit beaucoup : on garde les lignes utiles (nos repères) et la fin en cas d'échec
function python(args) {
  return new Promise((ok, ko) => {
    const p = spawn('python3', [path.join(__dirname, 'plateau.py')].concat(args), { stdio: ['ignore', 'pipe', 'pipe'] });
    let fin = '';
    const voir = (d) => { const t = String(d); fin = (fin + t).slice(-1500); t.split('\n').forEach((l) => { if (/^(rendu|detoure|source|vue|fini) /.test(l)) journal(l.slice(0, 300)); }); };
    p.stdout.on('data', voir); p.stderr.on('data', voir); p.on('error', ko);
    p.on('close', (c) => (c === 0 ? ok() : ko(new Error('plateau.py : ' + fin.replace(/\s+/g, ' ').slice(-300)))));
  });
}
async function rendre(cmd, photos, sortie, partie) {
  const f = path.join(sortie, 'commande.json');
  fs.writeFileSync(f, JSON.stringify({ sources: cmd.sources, vues: cmd.vues, modele: cmd.modele }));
  await python(['--commande', f, '--photos', photos, '--sortie', sortie].concat(partie === 1 ? ['--detoures'] : []));
  const compte = JSON.parse(fs.readFileSync(path.join(sortie, 'compte.json'), 'utf8')), fichiers = {};
  fs.readdirSync(sortie).filter((x) => /^[a-z0-9-]{1,40}\.(jpg|webp)$/.test(x)).forEach((x) => { const c = path.join(sortie, x), t = fs.statSync(c).size; if (t > 0 && t <= MAX_OCTETS) fichiers[x] = c; });
  return { compte, fichiers };
}

async function principal() {
  if (arg('local')) {
    const sortie = path.resolve(arg('sortie') || 'sortie-plateau'); fs.mkdirSync(sortie, { recursive: true });
    const r = await rendre(JSON.parse(fs.readFileSync(arg('local'), 'utf8')), path.resolve(arg('photos')), sortie, 1);
    return journal('fait :', Object.keys(r.fichiers).join(', '), JSON.stringify(r.compte.erreurs));
  }
  const boutique = String(arg('boutique') || ''), partie = Number(arg('partie'));
  if (!/^\d{1,12}$/.test(boutique)) throw new Error('boutique invalide');
  if (!(partie >= 1 && partie <= 4)) throw new Error('partie inconnue');
  const t0 = Date.now(), cmd = await tour('plateau', { boutique, partie }, 'GET');
  if (!cmd || !cmd.jeton) throw new Error('pas de commande pour cette boutique');
  // (une panne d'installation, avant tout rendu : la tour n'attend pas une heure un compte rendu qui ne viendra pas)
  if (arg('echec')) { await tour('plateau_partie', { boutique, jeton: cmd.jeton, partie, ok: false, erreur: 'l\'usine n\'a pas pu s\'installer (' + String(arg('echec')).slice(0, 80) + ')', secondes: 0 }); return journal('échec dit à la tour'); }
  if (!cmd.vues.length && partie !== 1) return journal('rien pour cette partie');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plateau-')), photos = path.join(dir, 'photos'), sortie = path.join(dir, 'sortie');
  fs.mkdirSync(photos); fs.mkdirSync(sortie);
  let compte;
  try {
    for (const s of cmd.sources) { s.photo = 's' + Number(s.n) + '.img'; await telecharger(s.url, path.join(photos, s.photo)); }
    const r = await rendre(cmd, photos, sortie, partie), noms = Object.keys(r.fichiers);
    const l = noms.length ? await tour('plateau_televerser', { boutique, jeton: cmd.jeton, partie, fichiers: noms.map((nom) => ({ nom, taille: fs.statSync(r.fichiers[nom]).size })) }) : { liens: {}, chemins: {} };
    for (const nom of noms) await televerser(l.liens[nom], r.fichiers[nom], TYPES[nom.split('.').pop()]);
    compte = { ok: noms.length > 0, chemins: l.chemins, detoures: r.compte.detoures, erreurs: r.compte.erreurs, erreur: noms.length ? null : (r.compte.erreurs[0] || 'aucune vue rendue'), secondes: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    journal('échec :', e.message);
    compte = { ok: false, erreur: String(e.message || e).slice(0, 300), secondes: Math.round((Date.now() - t0) / 1000) };
  }
  await tour('plateau_partie', Object.assign({ boutique, jeton: cmd.jeton, partie }, compte));
  if (!compte.ok) process.exitCode = 1;
}
if (require.main === module) principal().catch((e) => { console.error('[plateau]', e.message); process.exit(1); });
module.exports = { adresseAutorisee, TYPES };
