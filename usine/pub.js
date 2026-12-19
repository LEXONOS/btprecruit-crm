// Les pubs vidéo du Comptoir (Kenza) : l'usine monte d'un coup les trois pubs verticales d'une boutique.
//   node pub.js --boutique 12                              sur GitHub Actions : la commande vient de la tour
//   node pub.js --local commande.json --sortie /tmp/pubs    en local : la commande d'un fichier, sans rien envoyer
// Chaque pub : la voix (ElevenLabs, accélérée de 5 %, ses mots horodatés), les plans du vrai produit calés sur la voix
// (les plans 3D rendus par le studio 3D, ou une vraie photo qui zoome doucement ; une coupe par réplique, un cadrage plus
// serré quand la réplique dure, jamais deux fois le même moment d'un plan), l'accroche
// des deux premières secondes, les sous-titres mot à mot aux couleurs et polices de la marque, les mots en grand, la
// carte de fin (logo, prix, appel, livraison et retours tels que l'offre les promet), la musique sous la voix (elle se
// baisse quand la voix parle), le son à -14 LUFS ; MP4 H.264 1080x1920 à 30 images par seconde, vignette, sous-titres
// SRT ; puis l'envoi dans le stockage de la tour et le compte rendu. Aucune dépendance npm : ffmpeg (libass, librsvg),
// rsvg-convert et Python (fontTools) seulement.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { journal, lancer, srt, tour, televerser, alleger } = require('./commun');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
const PYTHON = process.env.PYTHON || 'python3';
const RSVG = process.env.RSVG || 'rsvg-convert';
const L = 1080, H = 1920, FPS = 30;
const VITESSE = 1.05;          // la voix, un peu plus vive (le rythme des plateformes)
const FIN = 2.4;               // la carte de fin
const FIN_MENTION = 3.4;       // une carte de fin qui porte une mention (dashcam : l'assurance) : le temps de la lire
const dureeFin = (pub) => ((pub && pub.fin) || {}).mention ? FIN_MENTION : FIN;
const FONDU = 0.25;            // le passage vers la carte de fin
const LOCAL = !!arg('local');
const POLICES_MARQUE = path.join(__dirname, '..', 'lib', 'sites', 'polices');
const POLICES_USINE = path.join(__dirname, 'polices');
// les fichiers des polices de la tour (lib/sites/theme.js, FICHIERS_POLICES) : variables, ou à graisse fixe
const POLICES = {
  albert: 'albert.woff2', archivo: 'archivo.woff2', barlow: 'barlow-600.woff2', barlowcond: 'barlowcond-700.woff2', besley: 'besley.woff2',
  bigshoulders: 'bigshoulders.woff2', bodoni: 'bodoni.woff2', bricolage: 'bricolage.woff2', epilogue: 'epilogue.woff2', franklin: 'franklin.woff2',
  fraunces: 'fraunces.woff2', hanken: 'hanken.woff2', inter: 'inter.woff2', jost: 'jost.woff2', newsreader: 'newsreader.woff2', onest: 'onest.woff2',
  publicsans: 'publicsans.woff2', schibsted: 'schibsted.woff2', sourceserif: 'sourceserif.woff2', unbounded: 'unbounded.woff2', youngserif: 'youngserif.woff2'
};

/* ── les adresses permises : les fichiers de fal (son CDN) et les liens signés du stockage de la tour ── */
const FAL = /(^|\.)fal\.media$/;
const STOCKAGE = /^[a-z0-9]{20}\.supabase\.co$/;
function adresseAutorisee(u) {
  if (!u || u.protocol !== 'https:') return false;
  if (FAL.test(u.hostname)) return true;
  if (u.hostname === 'storage.googleapis.com' && /^\/falserverless\//.test(u.pathname)) return true;
  return STOCKAGE.test(u.hostname) && /^\/storage\/v1\/object\/sign\/comptoir\/b\/\d+\//.test(u.pathname);
}
async function telecharger(url, fichier, min) {
  // en local, un fichier de la machine (pour essayer sans réseau)
  if (LOCAL && url && !/^https?:/.test(url)) { fs.copyFileSync(url, fichier); return fichier; }
  let u;
  try { u = new URL(url); } catch (e) { throw new Error('adresse illisible'); }
  if (!adresseAutorisee(u)) throw new Error('adresse refusée : ' + u.hostname);
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < (min || 2000) || buf.length > 120 * 1048576) throw new Error('taille inattendue : ' + buf.length);
      fs.writeFileSync(fichier, buf);
      return fichier;
    } catch (e) {
      if (essai === 2) throw e;
      await new Promise((ok) => setTimeout(ok, 3000 * (essai + 1)));
    }
  }
  return null;
}
async function duree(fichier) {
  const out = await lancer(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', fichier]);
  const d = parseFloat(out);
  if (!(d > 0)) throw new Error('durée illisible : ' + path.basename(fichier));
  return d;
}

/* ── les couleurs ── */
function hex(c, defaut) { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()); return m ? m[1].toUpperCase() : defaut; }
function ass(c, alpha) { const h = hex(c, 'FFFFFF'); return '&H' + (alpha || '00') + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); }
function lum(c) { const h = hex(c, '000000'); const v = [0, 2, 4].map((i) => { const x = parseInt(h.slice(i, i + 2), 16) / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
function melange(a, b, t) { const x = hex(a, '000000'), y = hex(b, '000000'); return [0, 2, 4].map((i) => Math.round(parseInt(x.slice(i, i + 2), 16) * (1 - t) + parseInt(y.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('').toUpperCase(); }
// le mot dit s'allume dans la couleur de la marque, éclaircie si elle est trop sombre pour se lire sur une vidéo
function surligne(accent) { let c = hex(accent, 'FFD400'); for (let k = 0; k < 6 && lum(c) < 0.28; k++) c = melange(c, 'FFFFFF', 0.28); return '#' + c; }

/* ── les polices de la marque (KTitre, KTexte, KLigne), sinon Poppins ── */
async function preparerPolices(marque, dossier) {
  const out = path.join(dossier, 'polices');
  fs.mkdirSync(out, { recursive: true });
  const faites = {};
  const une = async (cle, graisse, famille) => {
    const src = POLICES[cle] && path.join(POLICES_MARQUE, POLICES[cle]);
    if (!src || !fs.existsSync(src)) return false;
    try { await lancer(PYTHON, [path.join(__dirname, 'polices_pub.py'), src, String(graisse), famille, path.join(out, famille + '.ttf')]); return true; }
    catch (e) { journal('police ' + cle + ' indisponible :', String(e.message).slice(0, 160)); return false; }
  };
  const p = marque.polices || {};
  faites.titre = (await une(p.titre, 800, 'KTitre')) ? 'KTitre' : null;
  faites.texte = (await une(p.texte, 800, 'KTexte')) ? 'KTexte' : null;
  faites.ligne = (await une(p.texte, 560, 'KLigne')) ? 'KLigne' : null;
  ['Poppins-ExtraBold.ttf', 'Poppins-Bold.ttf'].forEach((f) => { const s = path.join(POLICES_USINE, f); if (fs.existsSync(s)) fs.copyFileSync(s, path.join(out, f)); });
  return { dossier: out, titre: faites.titre || 'Poppins ExtraBold', texte: faites.texte || 'Poppins ExtraBold', ligne: faites.ligne || 'Poppins Bold' };
}

/* ── les mots et leur heure ── */
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
function poids(m) { const v = (norm(m).match(/[aeiouy]+/g) || []).length; return Math.max(1, v) + (/[.,!?;:…]$/.test(m) ? 1.2 : 0); }
// les mots du texte (ce que l'écran montre), chacun avec son heure dans la voix (avant l'accélération)
function horodater(pub, dureeVoix) {
  const mots = [];
  pub.repliques.forEach((r, i) => String(r.texte || '').split(/\s+/).filter(Boolean).forEach((m) => mots.push({ m, r: i })));
  const ts = (pub.voix.mots || []).filter((x) => x && x.m && Number.isFinite(Number(x.t0))).map((x) => ({ m: String(x.m), t0: Number(x.t0), t1: Number(x.t1) || Number(x.t0) }));
  if (ts.length === mots.length) mots.forEach((w, i) => { w.t0 = ts[i].t0; w.t1 = Math.max(ts[i].t1, ts[i].t0 + 0.05); });
  else if (ts.length >= 3) {
    // pas le même découpage (un prix dit en toutes lettres...) : on suit la position dans le texte, lettre par lettre
    const lettres = (arr) => { let n = 0; return arr.map((w) => { const a = n; n += Math.max(1, norm(w.m).length); return [a, n]; }).map(([a, b]) => [a / n, b / n]); };
    const fs2 = lettres(mots), ft = lettres(ts);
    const heure = (f) => {
      for (let i = 0; i < ft.length; i++) {
        const [a, b] = ft[i];
        if (f <= b || i === ft.length - 1) { const k = b > a ? Math.max(0, Math.min(1, (f - a) / (b - a))) : 0; return ts[i].t0 + k * (Math.max(ts[i].t1, ts[i].t0) - ts[i].t0); }
      }
      return ts[ts.length - 1].t1;
    };
    mots.forEach((w, i) => { w.t0 = heure(fs2[i][0]); w.t1 = Math.max(w.t0 + 0.05, heure(fs2[i][1])); });
  } else {
    // sans horodatage : la voix se partage selon le poids de chaque mot (ses syllabes, ses pauses)
    const debut = 0.08, fin = Math.max(debut + 1, dureeVoix - 0.12);
    const total = mots.reduce((s, w) => s + poids(w.m), 0);
    let t = debut;
    mots.forEach((w) => { const d = (fin - debut) * poids(w.m) / total; w.t0 = t; w.t1 = t + d * 0.92; t += d; });
  }
  // l'accélération de la voix
  mots.forEach((w) => { w.t0 = Math.max(0, w.t0 / VITESSE); w.t1 = Math.max(w.t0 + 0.04, w.t1 / VITESSE); });
  return mots;
}

/* ── les morceaux d'image ── */
const COMMUN = ['-r', String(FPS), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-g', String(FPS)];
// une vidéo de plan, recadrée en vertical plein cadre ; serre = un cadrage plus serré (la coupe se voit sans changer de plan).
// dispo = ce que la scène filmée offre à partir de « depart » : on ne déborde jamais sur la scène suivante ; une scène un
// peu courte est ralentie (1,6 fois au plus, c'est encore naturel), et seulement après l'image se fige.
async function morceauVideo(src, depart, d, serre, out, dispo) {
  const zoom = serre ? 1.14 : 1;
  const court = dispo != null && dispo < d - 0.04;
  const lent = court ? Math.min(1.6, d / Math.max(0.2, dispo)) : 1;
  const vf = 'scale=' + Math.round(L * zoom) + ':' + Math.round(H * zoom) + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + L + ':' + H + ',setsar=1' +
    (lent > 1.01 ? ',setpts=' + lent.toFixed(4) + '*PTS' : '') + ',fps=' + FPS + ',unsharp=5:5:0.35:5:5:0,tpad=stop_mode=clone:stop_duration=' + d.toFixed(3) + ',format=yuv420p';
  await lancer(FFMPEG, ['-y', '-loglevel', 'error', '-ss', depart.toFixed(3)].concat(dispo != null ? ['-t', Math.max(0.2, dispo).toFixed(3)] : [], ['-i', src, '-t', d.toFixed(3), '-vf', vf], COMMUN, [out]));
  return out;
}
// D'où part un morceau dans la vidéo de son plan. Un plan 3D se lit en entier, et repart d'un autre moment à chaque
// réutilisation. Une scène filmée ne se lit que dans sa fenêtre (debut, fin) : assez longue, elle avance aussi d'une
// réutilisation à l'autre ; trop courte, elle part de son début et sera ralentie.
function fenetre(plan, dureeVideo, dejaVu, d) {
  if (plan.debut == null || plan.fin == null) return { depart: Math.max(0, Math.min(dureeVideo - 0.3, (dejaVu || 0) % Math.max(0.5, dureeVideo - d))), dispo: null };
  const a = Math.max(0, Math.min(dureeVideo - 0.2, Number(plan.debut) || 0)), z = Math.max(a + 0.2, Math.min(dureeVideo, Number(plan.fin) || dureeVideo));
  const fen = z - a;
  if (fen <= d + 0.05) return { depart: a, dispo: fen };
  const depart = a + ((dejaVu || 0) % (fen - d));
  return { depart, dispo: z - depart };
}
// une vraie photo qui bouge doucement : un zoom avant ou arrière (au choix de Kenza, sinon en alternance)
async function morceauImage(src, d, i, out, mouvement) {
  const n = Math.ceil(d * FPS) + 2, p = 'on/' + Math.max(1, n - 1);
  const arriere = mouvement === 'zoom_arriere' || (mouvement !== 'zoom_avant' && i % 2);
  const z = arriere ? '1.12-0.10*' + p : '1.02+0.10*' + p;
  await lancer(FFMPEG, ['-y', '-loglevel', 'error', '-i', src, '-t', d.toFixed(3),
    '-vf', 'scale=' + 2 * L + ':' + 2 * H + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + 2 * L + ':' + 2 * H + ',setsar=1,' +
    "zoompan=z='" + z + "':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=" + n + ':s=' + L + 'x' + H + ':fps=' + FPS + ',format=yuv420p'].concat(COMMUN, [out]));
  return out;
}
// la carte de fin : la couleur de fond de la marque et son logo (les textes viennent des sous-titres)
async function carteFin(marque, logo, dossier, d) {
  const out = path.join(dossier, 'fin.mp4');
  const FIN = d || 2.4;
  const fond = '0x' + hex(marque.fond, '111111');
  const args = ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=' + fond + ':s=' + L + 'x' + H + ':r=' + FPS + ':d=' + FIN.toFixed(2)];
  if (logo) {
    args.push('-loop', '1', '-t', FIN.toFixed(2), '-i', logo,
      '-filter_complex', "[1:v]format=rgba,scale='min(640,iw)':-1,fade=t=in:st=0.15:d=0.35:alpha=1[l];[0:v][l]overlay=x=(W-w)/2:y=" + Math.round(H * 0.33) + '-h/2:shortest=1,format=yuv420p');
  } else args.push('-vf', 'format=yuv420p');
  await lancer(FFMPEG, args.concat(COMMUN, [out]));
  return out;
}

/* ── les textes (ASS, rendus par libass) ── */
const echapper = (s) => String(s || '').replace(/\\/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
const t = (x) => { const cs = Math.max(0, Math.round(x * 100)); return Math.floor(cs / 360000) + ':' + String(Math.floor(cs / 6000) % 60).padStart(2, '0') + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0'); };
// une ligne trop longue coupée en lignes d'au plus n caractères, sans couper un mot
function couper(s, n) {
  const lignes = []; let cur = '';
  String(s || '').split(/\s+/).filter(Boolean).forEach((m) => { if (cur && (cur + ' ' + m).length > n) { lignes.push(cur); cur = m; } else cur = cur ? cur + ' ' + m : m; });
  if (cur) lignes.push(cur);
  return lignes;
}
// la taille selon la longueur du texte (libass coupe lui-même les lignes trop longues, en lignes équilibrées)
function ajuster(texte, paliers) {
  const n = Array.from(String(texte || '')).length;
  const p = paliers.find((x) => n <= x[0]) || paliers[paliers.length - 1];
  return { taille: p[1], texte };
}
function sousTitres(pub, mots, segments, marque, P, total) {
  const blanc = '#FFFFFF', allume = surligne(marque.accent);
  const boite = marque.btn || marque.accent || '#111111', surBoite = marque.sur_btn || (lum(boite) > 0.4 ? '#111111' : '#FFFFFF');
  const tete = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: ' + L, 'PlayResY: ' + H, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // les sous-titres : blancs, contour sombre doux, au deux tiers de la hauteur (hors de l'interface des plateformes)
    'Style: Sous,' + P.texte + ',92,' + ass(blanc) + ',' + ass(blanc) + ',' + ass('#000000') + ',' + ass('#000000', '70') + ',0,0,0,0,100,100,0,0,1,6,3,2,80,150,600,1',
    // l'accroche et les mots en grand : dans une boîte aux couleurs de la marque
    'Style: Accroche,' + P.titre + ',96,' + ass(surBoite) + ',' + ass(surBoite) + ',' + ass(boite) + ',' + ass('#000000', 'A0') + ',0,0,0,0,100,100,0,0,3,22,0,8,90,90,330,1',
    'Style: Ecran,' + P.titre + ',84,' + ass(surBoite) + ',' + ass(surBoite) + ',' + ass(boite) + ',' + ass('#000000', 'A0') + ',0,0,0,0,100,100,0,0,3,18,0,8,90,90,380,1',
    // la carte de fin
    'Style: Prix,' + P.titre + ',150,' + ass(marque.encre || '#FFFFFF') + ',' + ass(marque.encre || '#FFFFFF') + ',' + ass('#000000', 'FF') + ',' + ass('#000000', 'FF') + ',0,0,0,0,100,100,0,0,1,0,0,5,80,80,0,1',
    'Style: Appel,' + P.texte + ',70,' + ass(surBoite) + ',' + ass(surBoite) + ',' + ass(boite) + ',' + ass('#000000', 'FF') + ',0,0,0,0,100,100,0,0,3,26,0,5,80,80,0,1',
    'Style: Ligne,' + P.ligne + ',46,' + ass(marque.encre || '#FFFFFF') + ',' + ass(marque.encre || '#FFFFFF') + ',' + ass('#000000', 'FF') + ',' + ass('#000000', 'FF') + ',0,0,0,0,100,100,0,0,1,0,0,5,80,80,0,1',
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'];
  const ev = [];
  const finVoix = segments.length ? segments[segments.length - 1].fin : total;
  // l'accroche : les deux premières secondes, elle entre en grandissant un peu
  const finAccroche = Math.min(2.1, Math.max(1.4, (segments[1] || segments[0] || { debut: 1.9 }).debut));
  if (pub.accroche) {
    const a = ajuster(echapper(pub.accroche), [[14, 108], [22, 98], [32, 86], [999, 76]]);
    ev.push('Dialogue: 3,' + t(0.04) + ',' + t(finAccroche) + ',Accroche,,0,0,0,,{\\fs' + a.taille + '\\fad(60,140)\\t(0,160,\\fscx104\\fscy104)\\t(160,300,\\fscx100\\fscy100)}' + a.texte);
  }
  // les mots en grand d'une réplique (pas sur l'accroche)
  segments.forEach((sg, i) => {
    const e = echapper((pub.repliques[sg.r] || {}).ecran);
    if (!e || sg.debut < finAccroche - 0.1) return;
    const a = ajuster(e, [[16, 92], [26, 80], [999, 70]]);
    ev.push('Dialogue: 2,' + t(sg.debut + 0.05) + ',' + t(Math.min(sg.fin, sg.debut + 2.2)) + ',Ecran,,0,0,0,,{\\fs' + a.taille + '\\fad(80,120)}' + a.texte);
  });
  // les sous-titres mot à mot : trois mots au plus par groupe, jamais à cheval sur deux répliques ; le mot dit s'allume
  const groupes = [];
  let g = [];
  mots.forEach((w, i) => {
    const prev = mots[i - 1];
    if (g.length && (g.length >= 3 || w.r !== prev.r || /[.!?…:]$/.test(prev.m) || (g.map((x) => x.m).join(' ') + ' ' + w.m).length > 18)) { groupes.push(g); g = []; }
    g.push(w);
  });
  if (g.length) groupes.push(g);
  groupes.forEach((gr, k) => {
    const finGroupe = Math.min(k < groupes.length - 1 ? groupes[k + 1][0].t0 : finVoix, gr[gr.length - 1].t1 + 0.35);
    gr.forEach((w, j) => {
      const debut = j === 0 ? gr[0].t0 : w.t0, fin = j < gr.length - 1 ? gr[j + 1].t0 : finGroupe;
      if (fin - debut < 0.02) return;
      const txt = gr.map((x, i2) => (i2 === j ? '{\\c' + ass(allume) + '\\t(0,60,\\fscx108\\fscy108)\\t(60,130,\\fscx100\\fscy100)}' + echapper(x.m) + '{\\c' + ass(blanc) + '}' : echapper(x.m))).join(' ');
      ev.push('Dialogue: 1,' + t(debut) + ',' + t(fin) + ',Sous,,0,0,0,,' + txt);
    });
  });
  // la carte de fin : le prix, l'appel, la ligne de livraison et de retours ; une mention (dashcam : l'assurance) en
  // dernier, plus haut dans l'image (hors de l'interface des plateformes) : le reste remonte pour lui faire place
  const f = pub.fin || {};
  const debutFin = total - dureeFin(pub) + 0.05;
  const y = f.mention ? { prix: 0.49, cta: 0.6, ligne: 0.675, mention: 0.75 } : { prix: 0.52, cta: 0.64, ligne: 0.725 };
  if (f.prix) ev.push('Dialogue: 4,' + t(debutFin + 0.15) + ',' + t(total) + ',Prix,,0,0,0,,{\\pos(' + L / 2 + ',' + Math.round(H * y.prix) + ')\\fad(200,0)}' + echapper(f.prix));
  if (f.cta) { const a = ajuster(echapper(f.cta), [[22, 70], [999, 58]]); ev.push('Dialogue: 4,' + t(debutFin + 0.3) + ',' + t(total) + ',Appel,,0,0,0,,{\\pos(' + L / 2 + ',' + Math.round(H * y.cta) + ')\\fs' + a.taille + '\\fad(200,0)}' + a.texte); }
  if (f.ligne) ev.push('Dialogue: 4,' + t(debutFin + 0.45) + ',' + t(total) + ',Ligne,,0,0,0,,{\\pos(' + L / 2 + ',' + Math.round(H * y.ligne) + ')\\alpha&H30&\\fad(200,0)}' + couper(echapper(f.ligne), 40).join('\\N'));
  if (f.mention) ev.push('Dialogue: 4,' + t(debutFin + 0.6) + ',' + t(total) + ',Ligne,,0,0,0,,{\\pos(' + L / 2 + ',' + Math.round(H * y.mention) + ')\\fs40\\fad(200,0)}' + couper(echapper(f.mention), 36).join('\\N'));
  return tete.concat(ev).join('\n') + '\n';
}

/* ── une pub ── */
async function monter(cmd, pub, P, logo, musique, dossier, cache) {
  const d = path.join(dossier, 'pub-' + pub.n);
  fs.mkdirSync(d, { recursive: true });
  const avertissements = [];
  // la voix
  const voix = await telecharger(pub.voix.url, path.join(d, 'voix.mp3'), 4000);
  const dureeVoix = await duree(voix);
  const mots = horodater(pub, dureeVoix);
  // les fenêtres de chaque réplique : la coupe tombe juste avant que la réplique commence
  const debuts = pub.repliques.map((r, i) => { const w = mots.find((x) => x.r === i); return w ? w.t0 : null; });
  const finVoix = dureeVoix / VITESSE + 0.3;
  const segments = [];
  pub.repliques.forEach((r, i) => {
    if (debuts[i] == null) return;
    const debut = segments.length ? Math.max(0, debuts[i] - 0.08) : 0;
    let j = i + 1; while (j < debuts.length && debuts[j] == null) j++;
    const fin = j < debuts.length ? Math.max(debut + 0.5, debuts[j] - 0.08) : finVoix;
    if (segments.length) segments[segments.length - 1].fin = debut;
    segments.push({ r: i, plan: r.plan, debut, fin });
  });
  if (!segments.length) throw new Error('aucune réplique horodatée');
  segments[segments.length - 1].fin = finVoix;
  // les morceaux : un par réplique, deux (un cadrage plus serré) quand elle dure plus de 3 secondes
  const morceaux = [];
  const vu = {};
  let k = 0;
  for (const sg of segments) {
    const plan = cmd.plans[sg.plan] || {};
    const total = sg.fin - sg.debut;
    const parts = total > 3.1 ? [total * 0.55, total * 0.45] : [total];
    for (let p = 0; p < parts.length; p++) {
      const dd = Math.max(0.3, parts[p]);
      const out = path.join(d, 'm-' + String(k).padStart(2, '0') + '.mp4');
      // un plan réutilisé repart d'un autre moment ; une réplique qui suit la même image se cadre autrement
      const src = plan.video ? cache.video[sg.plan] : null;
      if (src) {
        const f = fenetre(plan, cache.duree[sg.plan] || 5, vu[sg.plan], dd);
        vu[sg.plan] = (vu[sg.plan] || 0) + dd;
        await morceauVideo(src, f.depart, dd, p === 1 || (morceaux.length && morceaux[morceaux.length - 1].plan === sg.plan && p === 0), out, f.dispo);
      } else if (cache.image[sg.plan]) {
        await morceauImage(cache.image[sg.plan], dd, k, out, plan.mouvement);
        if (plan.video && !avertissements.some((a) => a.indexOf(sg.plan) >= 0)) avertissements.push('plan ' + sg.plan + ' : photo animée (la vidéo du plan manquait)');
      } else throw new Error('plan ' + sg.plan + ' introuvable');
      morceaux.push({ fichier: out, plan: sg.plan });
      k++;
    }
  }
  const liste = path.join(d, 'liste.txt');
  fs.writeFileSync(liste, morceaux.map((m) => "file '" + m.fichier.replace(/'/g, "'\\''") + "'").join('\n'));
  const base = path.join(d, 'base.mp4');
  await lancer(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', liste, '-c', 'copy', base]);
  const dureeBase = await duree(base);
  const fin = await carteFin(cmd.marque, logo, d, dureeFin(pub));
  const total = dureeBase + dureeFin(pub) - FONDU;
  // les textes
  const fichierAss = path.join(d, 'textes.ass');
  fs.writeFileSync(fichierAss, sousTitres(pub, mots, segments, cmd.marque, P, total));
  // l'assemblage : le fondu vers la carte de fin, les textes, la voix et la musique (baissée sous la voix), -14 LUFS
  const sortie = path.join(d, 'video.mp4');
  const assEchappe = fichierAss.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const polEchappe = P.dossier.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const entrees = ['-i', base, '-i', fin, '-i', voix];
  let filtres = '[0:v][1:v]xfade=transition=fade:duration=' + FONDU + ':offset=' + (dureeBase - FONDU).toFixed(3) + ",ass='" + assEchappe + "':fontsdir='" + polEchappe + "',format=yuv420p[v];" +
    '[2:a]aresample=48000,atempo=' + VITESSE + ',highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=8:release=120,apad=whole_dur=' + total.toFixed(3) + ',asplit=2[voix][cle];';
  if (musique) {
    entrees.push('-stream_loop', '-1', '-i', musique);
    filtres += '[3:a]aresample=48000,atrim=0:' + total.toFixed(3) + ',volume=-15dB,afade=t=in:d=0.4,afade=t=out:st=' + Math.max(0, total - 1.4).toFixed(3) + ':d=1.4[mus];' +
      '[mus][cle]sidechaincompress=threshold=0.03:ratio=9:attack=15:release=350[duck];[voix][duck]amix=inputs=2:duration=first:normalize=0,';
  } else filtres += '[cle]anullsink;[voix]';
  filtres += 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]';
  await lancer(FFMPEG, ['-y', '-loglevel', 'error'].concat(entrees, ['-filter_complex', filtres, '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-preset', LOCAL ? 'veryfast' : 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-g', String(FPS * 2),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', sortie]));
  const taille = await alleger(FFMPEG, sortie, total);
  // la vignette (l'accroche visible) et les sous-titres
  const vignette = path.join(d, 'vignette.jpg');
  await lancer(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '0.9', '-i', sortie, '-frames:v', '1', '-q:v', '3', vignette]);
  const fichierSrt = path.join(d, 'sous-titres.srt');
  fs.writeFileSync(fichierSrt, srt([{ mots }]));
  return { n: pub.n, video: sortie, vignette, srt: fichierSrt, duree: Math.round(total * 10) / 10, taille, avertissements };
}

async function main() {
  const boutique = arg('boutique');
  if (!LOCAL && !/^\d{1,12}$/.test(String(boutique || ''))) throw new Error('--boutique attendu');
  const cmd = LOCAL ? JSON.parse(fs.readFileSync(arg('local'), 'utf8')) : await tour('pub', { boutique }, 'GET');
  if (!cmd || !Array.isArray(cmd.pubs) || !cmd.pubs.length) throw new Error('commande vide');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  journal('pubs de « ' + ((cmd.boutique || {}).nom || boutique) + ' » : ' + cmd.pubs.length);
  const P = await preparerPolices(cmd.marque || {}, dossier);
  // le logo (SVG de la tour) en PNG transparent
  let logo = null;
  if ((cmd.marque || {}).logo) {
    try {
      const svg = await telecharger(cmd.marque.logo, path.join(dossier, 'logo.svg'), 50);
      logo = path.join(dossier, 'logo.png');
      await lancer(RSVG, ['-w', '1280', '-f', 'png', '-o', logo, svg]);
    } catch (e) { logo = null; journal('logo indisponible :', String(e.message).slice(0, 120)); }
  }
  let musique = null;
  if (cmd.musique) { try { musique = await telecharger(cmd.musique, path.join(dossier, 'musique.mp3'), 4000); } catch (e) { journal('musique indisponible :', String(e.message).slice(0, 120)); } }
  // les plans de la banque, téléchargés une fois pour les trois pubs
  // (plusieurs scènes filmées viennent souvent de la même vidéo : elle n'est téléchargée qu'une fois)
  const cache = { video: {}, image: {}, duree: {} };
  const dejaLa = {};
  for (const [id, p] of Object.entries(cmd.plans || {})) {
    if (p.video) {
      try {
        if (!dejaLa[p.video]) { const f = await telecharger(p.video, path.join(dossier, 'plan-' + id + '.mp4'), 10000); dejaLa[p.video] = { f, d: await duree(f) }; }
        cache.video[id] = dejaLa[p.video].f; cache.duree[id] = dejaLa[p.video].d;
      } catch (e) { journal('plan ' + id + ' :', String(e.message).slice(0, 120)); }
    }
    if (p.image) { try { cache.image[id] = await telecharger(p.image, path.join(dossier, 'photo-' + id + '.jpg'), 2000); } catch (e) { /* la vidéo suffit */ } }
  }
  const sortie = arg('sortie');
  const pubs = [];
  for (const pub of cmd.pubs) {
    try {
      const r = await monter(cmd, pub, P, logo, musique, dossier, cache);
      if (LOCAL) {
        if (sortie) { fs.mkdirSync(sortie, { recursive: true }); ['video', 'vignette', 'srt'].forEach((k) => fs.copyFileSync(r[k], path.join(sortie, 'pub-' + pub.n + '-' + path.basename(r[k])))); }
        pubs.push({ n: pub.n, ok: true, duree: r.duree, taille: r.taille, avertissements: r.avertissements });
      } else {
        const fichiers = [['video.mp4', r.video, 'video/mp4'], ['vignette.jpg', r.vignette, 'image/jpeg'], ['sous-titres.srt', r.srt, 'text/plain']];
        const liens = await tour('pub_televerser', { boutique: Number(boutique), jeton: cmd.jeton, n: pub.n, fichiers: fichiers.map(([nom, f]) => ({ nom, taille: fs.statSync(f).size })) });
        for (const [nom, f, type] of fichiers) await televerser(liens.urls[nom], f, type);
        pubs.push({ n: pub.n, ok: true, chemins: liens.chemins, duree: r.duree, taille: r.taille, avertissements: r.avertissements });
      }
      journal('pub ' + pub.n + ' montée : ' + r.duree + ' s, ' + (r.taille / 1048576).toFixed(1) + ' Mo');
    } catch (e) {
      journal('pub ' + pub.n + ' ratée :', e.message);
      pubs.push({ n: pub.n, ok: false, erreur: String(e.message).slice(0, 300) });
    }
  }
  if (!LOCAL) await tour('pub_fini', { boutique: Number(boutique), jeton: cmd.jeton, pubs });
  else console.log(JSON.stringify({ pubs }, null, 1));
  if (!pubs.some((p) => p.ok)) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((e) => {
    journal('échec :', e.message);
    process.exitCode = 1;
  });
}

module.exports = { horodater, couper, ajuster, sousTitres, surligne, adresseAutorisee, fenetre };
