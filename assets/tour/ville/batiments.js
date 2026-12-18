// Les bâtiments : la tour de verre de la Direction et le Board sur son toit, le campus de Novalemo autour de son parc,
// les pièces ouvertes des autres maisons (vues comme des maisons de poupée), le Comptoir, la Bourse sur son îlot, les
// chantiers des projets, et les quartiers créoles sur les lots que personne n'occupe. Même emprise et mêmes places
// qu'avant (la vie des agents en dépend) : seule l'architecture change. La nuit, les fenêtres et les sols s'allument.
import { THREE, Assemblage, SOL, PLANCHER, PARC, ILOT, RAD, P, UP, hasard, lisse, ecartAngle, toile, textureEnseigne, textureEcranGeant, nuance, hexDe } from './outils.js';
import { CAMPUS, PLACES, PAS_PLACE, angPlace, SECTEURS, BANCS, BANCS_DEHORS, TABLE, ARBRES_PARC, ARBRES_PELOUSE, BOURSE, COMPTOIR, STYLE, ryTangent, wP, tabourets } from './plan.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

// La Bourse : la couronne de cours (un bandeau blanc qui tourne sur le toit, avec les vrais chiffres de la salle), le
// mur des cours du hall, le cerveau de la Gérante, et les courbes des seconds écrans des pupitres
const frN = (x, d) => (Number(x) || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, ' ');
const prixCourt = (v) => frN(v, v >= 1000 ? 0 : v >= 100 ? 1 : v >= 1 ? 2 : 4);
const MONO = '"Geist Mono", "SF Mono", Menlo, Consolas, monospace';
function dessinerCouronne(g, W, H, r) {
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1F4DFF'; g.fillRect(0, 6, W, 4); g.fillRect(0, H - 10, W, 4);
  const m = [['LA BOURSE', '#0A0F1A']];
  if (!r || !r.ouverte) m.push(['SALLE DES MARCHÉS', '#697284'], ['10 € AU DÉPART', '#1F4DFF'], ['TOUT CE QUI EST GAGNÉ EST RÉINVESTI', '#3A4252']);
  else {
    m.push(['CAPITAL ' + frN(r.capital, 2) + ' €', '#0A0F1A']);
    m.push([(r.gain_pct > 0 ? '+' : r.gain_pct < 0 ? '−' : '') + frN(Math.abs(r.gain_pct) * 100, 1) + ' %', r.gain_pct > 0.0005 ? '#078C5F' : r.gain_pct < -0.0005 ? '#D9363E' : '#697284']);
    if (r.regime) m.push(['RÉGIME ' + r.regime.toUpperCase(), r.regime === 'haussier' ? '#078C5F' : r.regime === 'baissier' ? '#D9363E' : '#697284']);
    (r.cours || []).forEach(function (c) { m.push([c.paire + ' ' + prixCourt(c.prix), '#3A4252']); });
    m.push([r.mode === 'reel' ? 'EN RÉEL' : 'EN SIMULATION', r.mode === 'reel' ? '#0A0F1A' : '#1F4DFF']);
  }
  let fs = Math.round(H * 0.56), sep = Math.round(H * 0.7), larg = [], cycle = 0;
  const mesurer = function () { g.font = '600 ' + fs + 'px ' + MONO; if (g.letterSpacing !== undefined) g.letterSpacing = '3px'; larg = m.map(function (x) { return g.measureText(x[0]).width; }); cycle = larg.reduce(function (s, w) { return s + w; }, 0) + sep * m.length; };
  mesurer();
  if (cycle > W) { fs = Math.floor(fs * W / cycle * 0.97); sep = Math.round(sep * W / cycle); mesurer(); }
  const k = Math.max(1, Math.floor(W / cycle)), pas = sep + (W - k * cycle) / (k * m.length);
  g.textBaseline = 'middle';
  let xx = pas / 2;
  for (let j = 0; j < k; j++) m.forEach(function (x, i) {
    g.fillStyle = x[1]; g.fillText(x[0], xx, H / 2 + 2);
    xx += larg[i];
    g.fillStyle = '#1F4DFF'; g.fillRect(xx + pas / 2 - 7, H / 2 - 5, 14, 14);
    xx += pas;
  });
}
function dessinerMurCours(g, W, H, r) {
  g.fillStyle = '#0B1220'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#8FA3C7'; g.font = '600 20px ' + MONO; g.textBaseline = 'middle';
  g.fillText('LA BOURSE  ·  COURS EN EUROS', 26, 30);
  g.fillStyle = '#1F4DFF'; g.fillRect(26, 50, W - 52, 2);
  const cours = (r && r.cours) || [];
  if (!cours.length) { g.fillStyle = '#C8D3E6'; g.font = '500 24px ' + MONO; g.fillText(r && r.ouverte ? 'En attente du prochain passage' : 'La salle ouvre en simulation', 26, H / 2 + 10); return; }
  cours.slice(0, 8).forEach(function (c, i) {
    const col = i < 4 ? 0 : 1, row = i % 4, x0 = 26 + col * (W / 2), y = 86 + row * 46;
    g.fillStyle = '#8FA3C7'; g.font = '600 22px ' + MONO; g.textAlign = 'left'; g.fillText(c.paire, x0, y);
    g.fillStyle = '#FFFFFF'; g.font = '500 24px ' + MONO; g.textAlign = 'right'; g.fillText(prixCourt(c.prix), x0 + W / 2 - 60, y);
  });
  g.textAlign = 'left';
  if (r && r.ouverte) {
    g.fillStyle = r.gain_pct >= 0 ? '#2EE3AF' : '#FF7A80'; g.font = '600 22px ' + MONO;
    g.fillText('CAPITAL ' + frN(r.capital, 2) + ' €  ' + (r.gain_pct >= 0 ? '+' : '−') + frN(Math.abs(r.gain_pct) * 100, 1) + ' %', 26, H - 24);
  }
}
const textureCerveau = () => toile(512, 288, function (g) {
  g.fillStyle = '#0D1424'; g.fillRect(0, 0, 512, 288);
  const COUL = ['#4C7DFF', '#22C3F0', '#9C6BFF', '#F2A33A', '#F25CA2', '#21C7B4'], CENTRES = [270, 210, 330, 150, 30, 90];
  const r = hasard(11);
  for (let i = 0; i < 2600; i++) {
    const s = i % 6, f = (CENTRES[s] + (r() - 0.5) * 58) * RAD, rr = 34 * Math.sqrt(0.25 + 0.75 * r()), ph = r() * Math.PI * 2;
    const R = 150 + rr * Math.cos(ph);
    g.fillStyle = COUL[s]; g.globalAlpha = 0.3 + 0.6 * r();
    g.fillRect(256 + R * Math.cos(f) - 1, 150 + R * Math.sin(f) * 0.42 + rr * Math.sin(ph) * 0.5 - 1, 2.2, 2.2);
  }
  for (let i = 0; i < 700; i++) { const a = r() * Math.PI * 2, d = 30 * Math.sqrt(r()); g.fillStyle = '#7FA2FF'; g.globalAlpha = 0.4 + 0.5 * r(); g.fillRect(256 + Math.cos(a) * d * 1.3 - 1, 150 + Math.sin(a) * d - 1, 2, 2); }
  g.globalAlpha = 1;
});
const textureGraphe = () => toile(256, 152, function (g) {
  g.fillStyle = '#121A2C'; g.fillRect(0, 0, 256, 152);
  g.strokeStyle = 'rgba(143,163,199,.18)'; g.lineWidth = 1;
  for (let y = 24; y < 152; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
  const r = hasard(5); let v = 90; g.beginPath();
  for (let x = 8; x <= 248; x += 6) { v += (r() - 0.47) * 14; v = Math.max(26, Math.min(130, v)); if (x === 8) g.moveTo(x, v); else g.lineTo(x, v); }
  g.strokeStyle = '#2EE3AF'; g.lineWidth = 3; g.stroke();
  [[30, 60, 40], [70, 52, 30], [110, 70, 26], [150, 44, 36], [190, 58, 30], [226, 40, 34]].forEach(function (c, i) { g.fillStyle = i % 3 === 1 ? '#FF7A80' : '#2EE3AF'; g.globalAlpha = 0.55; g.fillRect(c[0], 152 - c[2] - 6, 10, c[2]); });
  g.globalAlpha = 1;
});
const textureReflet = () => toile(256, 256, (g) => {
  g.fillStyle = 'rgba(232,242,255,0.5)'; g.fillRect(0, 0, 256, 256);
  [[40, 26], [118, 12], [168, 40]].forEach(([x, w]) => { const d = g.createLinearGradient(x, 0, x + w, 0); d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(0.5, 'rgba(255,255,255,0.9)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); g.transform(1, 0, -0.55, 1, 70, 0); g.fillStyle = d; g.fillRect(x, 0, w, 256); g.restore(); });
});

// Les petits meubles, partout pareils : un bureau, son écran, une chaise ; une plante en pot ; un banc ; un fauteuil
function poste(a, x, y, z, ry, o) {
  o = o || {};
  const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
  const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  let p;
  p = loc(0, 0); a.boite(1.9, 0.1, 1.0, p[0], y + 1.0, p[1], o.plateau || '#E9D7BC', ry);
  [[-0.85, 0], [0.85, 0]].forEach(function (k) { p = loc(k[0], k[1]); a.boite(0.07, 1.0, 0.82, p[0], y, p[1], o.pied || '#F2F2F0', ry); });
  p = loc(0, -0.3); a.boite(1.05, 0.64, 0.06, p[0], y + 1.17, p[1], P.ecran, ry);
  p = loc(0, -0.34); a.boite(0.14, 0.18, 0.14, p[0], y + 1.0, p[1], '#3A414E', ry);
  p = loc(0.6, 0.12); a.boite(0.28, 0.02, 0.2, p[0], y + 1.1, p[1], '#FFFFFF', ry);
  p = loc(0, 0.85); a.boite(0.74, 0.1, 0.72, p[0], y + 0.5, p[1], o.chaise || '#DAD6CE', ry);
  p = loc(0, 1.24); a.boite(0.74, 0.74, 0.1, p[0], y + 0.58, p[1], o.chaise || '#DAD6CE', ry);
  p = loc(0, 0.85); a.cylindre(0.05, 0.5, p[0], y, p[1], '#59606C', true);
}
function plante(a, x, y, z, k) {
  k = k || 1;
  a.cylindre(0.34 * k, 0.6 * k, x, y, z, P.pot);
  a.boule(0.55 * k, x, y + 1.05 * k, z, P.plante, 1.2, true);
  a.boule(0.38 * k, x + 0.25 * k, y + 1.5 * k, z - 0.1 * k, '#6DB77A', 1.1, true);
}
function banc(a, x, y, z, ry, couleur) {
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let i = 0; i < 3; i++) { const o = -0.2 + i * 0.2; a.boite(1.7, 0.06, 0.16, x + o * s, y + 0.42, z + o * c, couleur || P.bois, ry); }
  for (let i = 0; i < 2; i++) { const o = 0.3 + i * 0.16; a.boite(1.7, 0.14, 0.05, x - 0.24 * s, y + 0.55 + i * 0.18, z - 0.24 * c, couleur || P.bois, ry); }
  [-0.72, 0.72].forEach(function (k) { a.boite(0.08, 0.42, 0.5, x + k * c, y, z - k * s, '#3D434F', ry); });
}

export function creerBatisseur(X) {
  const m = X.m;
  const animes = () => X.animes;

  /* ── la tour de verre : la Direction du Groupe ; au sommet, le Board, la table où Louis tranche ── */
  function construireTour(co) {
    const [x, z] = X.lotDe[co.id] || [0, 0];
    const g = new THREE.Group(); g.position.set(x, SOL, z);
    const a = new Assemblage(), lum = new Assemblage(0), r = hasard(91), nuitTour = [];
    const W = 11, E = 9, H = 3.2, B0 = 0.5, top = B0 + E * H;
    // le parvis : un dallage clair, ses joints ; le socle de la tour
    a.boite(19.6, 0.03, 19.6, 0, 0, 0, P.dalle, 0, { ao: 0 });
    for (let i = -9; i <= 9.01; i += 1.8) { a.boite(19.6, 0.012, 0.05, 0, 0.03, i, P.pierre2, 0, { ao: 0 }); a.boite(0.05, 0.012, 19.6, i, 0.03, 0, P.pierre2, 0, { ao: 0 }); }
    a.boite(W + 3, B0, W + 3, 0, 0, 0, '#E7E2D8');
    a.boite(W + 2.2, 0.06, W + 2.2, 0, B0, 0, '#F1EDE5', 0, { ao: 0 });
    // le bassin miroir le long de la façade sud, la rangée de jardinières le long de l'est
    a.boite(7.6, 0.18, 1.2, -1.6, B0, 6.25, '#DDD6C9');
    // les marches de l'entrée (coin de l'allée du campus)
    for (let i = 0; i < 3; i++) a.boite(4.2 - i * 0.4, 0.17 * (i + 1), 0.5, 3.6, 0, 7.25 - i * 0.45, '#ECE7DE', 0, { ao: 0.1 });
    // le hall (double hauteur) : vitrage en retrait, poteaux blancs, la dalle du premier
    const hh = H;
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { a.boite(0.62, hh, 0.62, sx * (W / 2 - 0.31), B0, sz * (W / 2 - 0.31), '#F6F4EF'); }); });
    for (let i = -1; i <= 1; i++) { a.boite(0.36, hh, 0.36, i * 2.75, B0, W / 2 - 0.25, '#F6F4EF'); a.boite(0.36, hh, 0.36, W / 2 - 0.25, B0, i * 2.75, '#F6F4EF'); }
    // le noyau et les étages : dalles blanches, des bureaux et des plafonniers (allumés ou non la nuit)
    a.boite(3.4, E * H, 3.4, 0, B0, 0, '#ECE8E0');
    for (let k = 1; k <= E; k++) {
      const y = B0 + k * H;
      a.boite(W - 0.2, 0.3, W - 0.2, 0, y - 0.3, 0, '#F7F5F0', 0, { ao: 0 });
      if (k < E) {
        // des postes près des vitres, deux par étage
        [[3.2, 3.3], [-2.9, 3.4]].forEach(function (p, j) { if ((k + j) % 3 === 1) return; a.boite(2.2, 0.08, 1.0, p[0], y + 0.78, p[1], '#E3D2B6'); a.boite(0.9, 0.55, 0.06, p[0], y + 0.86, p[1] - 0.4, P.ecran); });
        // les plafonniers : longs panneaux, allumés la nuit (un étage sur quatre reste sombre)
        const allume = r() < 0.75 ? 0.6 + r() * 0.4 : 0.06;
        if (allume > 0.5) nuitTour.push({ y: y, k: allume });
        [[-3, 3.6], [3, 3.6], [3.6, -3], [3.6, 3]].forEach(function (p, j) { lum.boite(j < 2 ? 3.2 : 0.55, 0.05, j < 2 ? 0.55 : 3.2, p[0], y + H - 0.38, j < 2 ? p[1] : p[1] - 0, '#FFF2DD', 0, { e: allume }); });
      }
    }
    // les nez de dalle blancs et les meneaux fins devant le verre ; les ailettes d'angle
    for (let k = 1; k <= E; k++) {
      const y = B0 + k * H;
      [[0, W / 2 + 0.06, W + 0.24, 0.2], [W / 2 + 0.06, 0, 0.2, W + 0.24], [0, -W / 2 - 0.06, W + 0.24, 0.2], [-W / 2 - 0.06, 0, 0.2, W + 0.24]].forEach(function (b) { a.boite(b[2], 0.32, b[3], b[0], y - 0.32, b[1], '#FAF9F6', 0, { ao: 0 }); });
    }
    for (let i = -4; i <= 4; i++) {
      if (!i) continue;
      const t = i * 1.22;
      a.boite(0.07, E * H - H, 0.16, t, B0 + H, W / 2 + 0.1, '#7C8798', 0, { ao: 0 });
      a.boite(0.16, E * H - H, 0.07, W / 2 + 0.1, B0 + H, t, '#7C8798', 0, { ao: 0 });
    }
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) { a.boite(0.42, E * H + 0.6, 0.42, s[0] * (W / 2 + 0.05), B0, s[1] * (W / 2 + 0.05), '#FBFAF7'); });
    // le couronnement : un bandeau plein, l'enseigne LEXONOS, la terrasse du Board
    a.boite(W + 0.4, 0.9, W + 0.4, 0, top - 0.1, 0, '#FBFAF7');
    a.boite(W, 0.4, W, 0, top, 0, '#F3F0EA');
    a.boite(W - 0.8, 0.06, W - 0.8, 0, top + 0.4, 0, P.bois, 0, { ao: 0 });
    for (let i = -4.6; i <= 4.6; i += 0.4) a.boite(0.02, 0.005, W - 0.8, i, top + 0.46, 0, P.boisFonce, 0, { ao: 0 });
    // la table du Board : plateau de pierre blanche, piètement sombre ; le siège de Louis en bout de table (coussin doré)
    a.boite(5.2, 0.14, 2.4, 0, top + 1.25, 0, '#F7F4EE');
    a.boite(0.3, 0.85, 1.6, -2.1, top + 0.4, 0, '#2E3440'); a.boite(0.3, 0.85, 1.6, 2.1, top + 0.4, 0, '#2E3440');
    a.boite(1, 0.12, 1, 3.6, top + 0.95, 0, '#E5B653'); a.boite(0.14, 1.1, 1, 4.1, top + 0.95, 0, '#E5B653');
    a.boite(0.9, 0.5, 0.9, 3.6, top + 0.45, 0, '#2E3440');
    [[-1.8, 1.9], [0, 1.9], [1.8, 1.9], [-1.8, -1.9], [0, -1.9], [1.8, -1.9]].forEach(function (c) {
      a.boite(0.86, 0.12, 0.86, c[0], top + 0.9, c[1], '#E9E5DE'); a.boite(0.86, 0.7, 0.1, c[0], top + 1.0, c[1] + (c[1] > 0 ? 0.4 : -0.4), '#E9E5DE');
      a.boite(0.5, 0.45, 0.5, c[0], top + 0.45, c[1], '#3A404C');
    });
    // la pergola, des jardinières, le mât de la balise
    [[-4.6, -4.6], [4.6, -4.6], [-4.6, 4.6], [4.6, 4.6]].forEach(function (c) { a.boite(0.24, 3.2, 0.24, c[0], top + 0.4, c[1], '#FBFAF7'); });
    a.boite(9.6, 0.22, 0.24, 0, top + 3.6, -4.6, '#FBFAF7'); a.boite(9.6, 0.22, 0.24, 0, top + 3.6, 4.6, '#FBFAF7');
    for (let i = -4; i <= 4; i += 0.8) a.boite(0.12, 0.16, 9.4, i, top + 3.82, 0, P.boisClair, 0, { ao: 0 });
    [[-4.4, 1.2], [-4.4, -1.2]].forEach(function (p) { a.boite(0.9, 0.6, 1.8, p[0], top + 0.46, p[1], '#E4DED3'); a.boule(0.55, p[0], top + 1.2, p[1] - 0.4, P.plante, 0.9, true); a.boule(0.5, p[0], top + 1.15, p[1] + 0.45, '#6DB77A', 0.9, true); });
    a.cylindre(0.09, 4.6, -3.8, top + 0.4, -3.8, '#B7BEC8', true);
    // la façade de verre : un volume par étage (le verre reflète le ciel)
    g.add(a.maille(m.base));
    const pl = lum.maille(m.allume, false); g.add(pl);
    const verre = new THREE.Mesh(new THREE.BoxGeometry(W - 0.12, E * H - 0.1, W - 0.12), m.verre); verre.position.y = B0 + E * H / 2; verre.renderOrder = 3; g.add(verre);
    // la nuit, les étages allumés brillent derrière le verre (de jour, on voit les bureaux)
    const ln = new Assemblage(0);
    nuitTour.forEach(function (f) { [[0, W / 2 - 0.35, W - 0.9, 0.04], [W / 2 - 0.35, 0, 0.04, W - 0.9], [0, -W / 2 + 0.35, W - 0.9, 0.04], [-W / 2 + 0.35, 0, 0.04, W - 0.9]].forEach(function (b) { ln.boite(b[2], H - 0.75, b[3], b[0], f.y + 0.12, b[1], new THREE.Color('#FFC88A').multiplyScalar(f.k)); }); });
    const lumNuit = ln.maille(m.fenetreNuit, false); lumNuit.renderOrder = 2; g.add(lumNuit);
    // le garde-corps de verre du Board
    const gc = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.95, W - 0.1, 1, 1, 1), m.verreClair); gc.position.y = top + 0.4 + 0.48; gc.renderOrder = 3; g.add(gc);
    // l'eau du bassin
    const eau = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.04, 0.95), m.eau); eau.position.set(-1.6, B0 + 0.16, 6.25); g.add(eau);
    // l'enseigne LEXONOS, sur le couronnement, côté sud et côté est
    const ens = new THREE.MeshBasicMaterial({ map: textureEnseigne('LEXONOS', { fond: false, encre: '#ffffff', taille: 0.62, poids: 600, espace: 26, h: 128 }), transparent: true, color: '#2F3A4E', depthWrite: false });
    ens.userData.jetable = true;
    [[0, W / 2 + 0.23, 0], [W / 2 + 0.23, 0, Math.PI / 2]].forEach(function (p) { const e = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 0.78), ens); e.position.set(p[0], top + 0.32, p[1]); e.rotation.y = p[2]; g.add(e); });
    // les jardinières et les flamboyants du parvis
    X.planteur.planter('flamboyant', [[-8.4, -8.4], [8.4, -8.4], [-8.4, 8.4]].map(function (p) { return { x: p[0], z: p[1], s: 0.95 }; }), g, 5);
    X.planteur.planter('cocotier', [[6.25, -3.2], [6.25, 0.4], [6.25, 4.0]].map(function (p, i) { return { x: p[0], y: 0.95, z: p[1], s: 0.6, ry: i * 2.1 }; }), g, 9);
    const jard = new Assemblage(); [[6.25, -3.2], [6.25, 0.4], [6.25, 4.0]].forEach(function (p) { jard.boite(1.2, 0.45, 1.2, p[0], 0.5, p[1], '#E2DCD0'); jard.boite(1.0, 0.04, 1.0, p[0], 0.95, p[1], '#6E8F4E', 0, { ao: 0 }); }); g.add(jard.maille(m.base));
    // la balise du Board : dorée, elle s'allume quand une décision attend Louis
    const balise = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12), new THREE.MeshStandardMaterial({ color: '#F4C45F', emissive: new THREE.Color('#F4B63A'), emissiveIntensity: 0, roughness: 0.3 }));
    balise.material.userData.jetable = true;
    balise.position.set(-3.8, top + 5.25, -3.8); g.add(balise);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.78, 32), new THREE.MeshBasicMaterial({ color: '#F4B63A', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    halo.material.userData.jetable = true;
    halo.position.copy(balise.position); g.add(halo);
    X.ombreSol(g, W + 3, W + 3, 0, 0);
    const sb = X.surbrillance(g, new THREE.PlaneGeometry(W + 5.4, W + 5.4));
    X.monde.add(g);
    const b = { id: co.id, type: 'company', groupe: g, survol: sb, hauteur: top + 5, ancre: new THREE.Vector3(x + W / 2, SOL + top - 5.5, z + W / 2), board: new THREE.Vector3(x, top + 2.3 + SOL, z), balise: balise, halo: halo, decisions: 0, flash: -9,
      centre: new THREE.Vector3(x, 14, z), zoomVue: 1.55, x: x, z: z,
      sieges: [[-1.8, 1.9], [0, 1.9], [1.8, 1.9], [-1.8, -1.9], [0, -1.9], [1.8, -1.9]].map(function (c) { return { x: x + c[0], y: SOL + top + 0.62, z: z + c[1], ry: c[1] > 0 ? Math.PI : 0 }; }), w: W, d: W };
    b.pick = X.zonePick(co.id, 'company', new THREE.BoxGeometry(W, top, W), x, top / 2, z);
    b.pickToit = X.zonePick('board', 'roof', new THREE.BoxGeometry(W, 8, W), x, SOL + top + 3, z);
    animes().push(function (t) {
      const on = b.decisions > 0, f = Math.max(0, Math.min(1, 1 - (t - b.flash) / 1.2));
      balise.material.emissiveIntensity = (on ? 1.6 + Math.sin(t * 3.2) * 0.8 : 0.08) + f * 3;
      const pouls = 0.5 + 0.5 * Math.sin(t * 3.2), onde2 = f > 0 ? (1 - f) * 2.2 : 0;
      halo.material.opacity = Math.max(on ? 0.55 * pouls : 0, f * 0.9);
      halo.scale.setScalar(1 + (on ? 0.35 * pouls : 0) + onde2);
      halo.lookAt(X.camera.position);
      ens.color.setRGB(0.18 + 0.82 * X.U.uNuit.value, 0.23 + 0.72 * X.U.uNuit.value, 0.31 + 0.6 * X.U.uNuit.value);
    });
    return b;
  }

  /* ── le campus de Novalemo : un anneau ouvert d'un passage vers la tour, autour d'un parc ── */
  function construireCampus(co, agentsCo) {
    const K = CAMPUS;
    const g = new THREE.Group(); g.position.set(K.x, 0, K.z);
    const a = new Assemblage(), vitres = new Assemblage(0), vit = new Assemblage(0), toit = new Assemblage(0.1);
    const coul = new THREE.Color(co.color || '#2EE3AF'), coulHex = hexDe(coul);
    const loc = function (rr, f) { return [rr * Math.cos(f * RAD), rr * Math.sin(f * RAD)]; };
    const pl = PLANCHER;
    const hauteurMur = function (f) { return 1.05 + 3.35 * (1 - lisse(70, 112, ecartAngle(f, K.porte))); };
    // la pelouse et sa bordure, le plancher de l'anneau (bois clair), les tapis des services
    a.disque(K.pelouse, SOL, 0, 0, 0, '#8DC06F');
    a.anneau(K.pelouse - 0.35, K.pelouse, 0, 360, SOL, 0.02, '#E9E3D6');
    a.anneau(K.r, K.R, K.f0, K.f1, SOL, 0.45, '#F4F1EA');
    a.anneau(K.r + 0.18, K.R - 0.18, K.f0 + 0.5, K.f1 - 0.5, pl, 0.015, P.parquet);
    for (let f = K.f0 + 1.5; f < K.f1 - 1; f += 1.5) { const [x1, z1] = loc((K.r + K.R) / 2, f); a.boite(K.R - K.r - 0.4, 0.004, 0.03, x1, pl + 0.015, z1, P.parquet2, -f * RAD, { ao: 0 }); }
    SECTEURS.forEach(function (s) {
      const fa = angPlace(s.debut) - PAS_PLACE / 2 + 0.9, fb = angPlace(s.debut + s.places - 1) + PAS_PLACE / 2 - 0.9;
      a.anneau(K.siege - 0.8, K.bureau + 0.8, fa, fb, pl + 0.015, 0.014, s.teinte);
    });
    // le mur extérieur : au fond, du verre entre de fines ailettes blanches et un bandeau à la couleur de la maison ;
    // devant, un muret blanc avec une main courante en bois (on voit dans les bureaux)
    for (let f = K.f0; f < K.f1 - 0.01; f += 3) {
      const fm = f + 1.5, h = hauteurMur(fm), ry = ryTangent(fm), larg = 2 * (K.R - 0.16) * Math.sin(1.5 * RAD) + 0.05;
      const [x, z] = loc(K.R - 0.16, fm);
      const surMurDesSites = fm > 243 && fm < 287;
      if (h > 2.6) {
        a.boite(larg, 0.55, 0.32, x, pl, z, '#F6F3EE', ry);
        if (!surMurDesSites) vitres.boite(larg * 0.94, h - 1.0, 0.05, x, pl + 0.55, z, '#A9C3DC', ry, { e: 0.55 });
        else a.boite(larg, h - 0.55, 0.32, x, pl + 0.55, z, '#F2EEE7', ry);
        const [xo, zo] = loc(K.R + 0.12, f);
        a.boite(0.08, h + 0.2, 0.55, xo, pl, zo, '#FBFAF7', ry);
        if (h > 4.2) a.boite(larg, 0.34, 0.06, x + Math.cos(fm * RAD) * 0.2, pl + 3.55, z + Math.sin(fm * RAD) * 0.2, coulHex, ry);
      } else {
        a.boite(larg, h, 0.32, x, pl, z, '#F6F3EE', ry);
        a.boite(larg, 0.08, 0.44, x, pl + h, z, P.bois, ry, { ao: 0 });
      }
    }
    // le toit en porte-à-faux au fond, planté ; les deux joues du passage
    [[150, K.porte - K.ouverture / 2], [K.porte + K.ouverture / 2, 300]].forEach(function (p) {
      toit.anneau(K.R - 1.7, K.R + 0.55, p[0], p[1], pl + 4.38, 0.3, '#FBFAF7');
      toit.anneau(K.R - 1.4, K.R + 0.3, p[0] + 1, p[1] - 1, pl + 4.68, 0.16, '#7BAF62');
      toit.anneau(K.R - 1.7, K.R + 0.55, p[0], p[1], pl + 4.36, 0.02, P.boisClair);
    });
    [K.f0, K.f1].forEach(function (f) { const [x, z] = loc((K.r + K.R) / 2, f); a.boite(K.R - K.r + 0.05, hauteurMur(f) + 0.2, 0.36, x, pl, z, '#F6F3EE', -f * RAD); });
    // la façade de verre sur le parc, ouverte aux trois portes
    for (let f = K.f0; f < K.f1 - 0.01; f += 6) {
      const fm = f + 3;
      if (K.portes.some(function (p) { return ecartAngle(fm, p) < 6.5; })) continue;
      const [x, z] = loc(K.r + 0.12, fm), ry = ryTangent(fm), larg = 2 * (K.r + 0.12) * Math.sin(3 * RAD);
      vit.boite(larg, 2.8, 0.05, x, pl, z, '#FFFFFF', ry);
      a.boite(larg + 0.04, 0.12, 0.16, x, pl + 2.8, z, '#FBFAF7', ry);
      const [px, pz] = loc(K.r + 0.12, f);
      a.boite(0.08, 2.92, 0.1, px, pl, pz, '#6F7886', ry);
    }
    // les postes : bureau en bois clair, écran tourné vers l'agent, chaise côté couloir ; une plante aux places libres
    const places = attribuerPlaces(agentsCo);
    const ecrans = [];
    for (let i = 0; i < PLACES; i++) {
      const f = angPlace(i), ry = ryTangent(f), tg = [-Math.sin(f * RAD), Math.cos(f * RAD)];
      if (!places.utilisees[i]) { const [px, pz] = loc(K.bureau - 0.25, f); plante(a, px, pl, pz, 0.95); continue; }
      const [bx, bz] = loc(K.bureau, f);
      a.boite(1.75, 0.1, 0.8, bx, pl + 0.9, bz, '#E9D7BC', ry);
      [-0.78, 0.78].forEach(function (o) { a.boite(0.07, 0.9, 0.62, bx + tg[0] * o, pl, bz + tg[1] * o, '#F2F2F0', ry); });
      const [mx, mz] = loc(K.bureau + 0.24, f);
      a.boite(1.0, 0.62, 0.06, mx, pl + 1.06, mz, P.ecran, ry);
      a.boite(0.14, 0.16, 0.14, mx, pl + 1.0, mz, '#3A414E', ry);
      const [cx2, cz2] = loc(K.siege, f), [dx2, dz2] = loc(K.siege - 0.42, f);
      a.boite(0.76, 0.1, 0.76, cx2, pl + 0.42, cz2, '#DAD6CE', ry);
      a.boite(0.76, 0.72, 0.1, dx2, pl + 0.48, dz2, '#DAD6CE', ry);
      const [ex, ez] = loc(K.bureau + 0.19, f);
      ecrans[i] = { x: K.x + ex, y: pl + 1.37, z: K.z + ez, ry: ry };
    }
    // le parc : l'allée ronde, les rayons vers les portes et le passage, le bassin, les bancs, la table, les arbres
    a.anneau(K.allee - 0.45, K.allee + 0.45, 0, 360, SOL, 0.04, '#F1ECE2');
    K.portes.concat([K.porte]).forEach(function (f) {
      const r0 = K.allee + 0.35, r1 = f === K.porte ? K.pelouse - 0.3 : K.r + 0.25;
      const [x, z] = loc((r0 + r1) / 2, f);
      a.boite(r1 - r0, 0.04, f === K.porte ? 1.9 : 1.05, x, SOL, z, '#F1ECE2', -f * RAD, { ao: 0 });
      if (f !== K.porte) { const [sx, sz] = loc(K.r - 0.25, f); a.boite(0.62, 0.24, 1.2, sx, SOL, sz, '#F6F3EE', -f * RAD); }
    });
    // le bassin : une margelle de pierre, l'eau turquoise, un jet d'eau au milieu
    a.anneau(2.0, 2.45, 0, 360, SOL, 0.3, '#F1ECE2');
    a.disque(2.05, 0.08, 0, SOL, 0, '#3FA9B5');
    a.cylindre(0.22, 0.5, 0, SOL, 0, '#E9E3D6');
    BANCS.forEach(function (f) { const ry = ryTangent(f), [x, z] = loc(6.75, f); banc(a, x, SOL, z, ry); });
    BANCS_DEHORS.forEach(function (f) { const ry = ryTangent(f) + Math.PI, [x, z] = loc(15.0, f); banc(a, x, SOL, z, ry); });
    // la table de réunion, sous sa pergola
    const [tx, tz] = loc(TABLE.r, TABLE.f);
    a.cylindre(1.0, 0.08, tx, SOL + 0.82, tz, '#F7F4EE'); a.cylindre(0.12, 0.82, tx, SOL, tz, '#3A404C', true);
    tabourets().forEach(function (s) { a.cylindre(0.32, 0.46, s.x - K.x, SOL, s.z - K.z, '#E3DED5'); });
    [[-1.7, -1.7], [1.7, -1.7], [1.7, 1.7], [-1.7, 1.7]].forEach(function (p) { a.boite(0.14, 2.6, 0.14, tx + p[0], SOL, tz + p[1], '#FBFAF7'); });
    for (let i = -1.6; i <= 1.61; i += 0.4) toit.boite(0.1, 0.12, 3.6, tx + i, SOL + 2.6, tz, P.boisClair);
    const arbresParc = ARBRES_PARC.map(function (f, i) { const [x, z] = loc(7.55, f); return { x: x, y: SOL, z: z, s: 0.7 + (i % 3) * 0.08, v: i }; });
    X.planteur.planter('cocotier', arbresParc.filter(function (p, i) { return i % 2 === 0; }), g, 31);
    X.planteur.planter('arbre', arbresParc.filter(function (p, i) { return i % 2 === 1; }).map(function (p) { return Object.assign(p, { s: 0.8 }); }), g, 33);
    X.planteur.planter('cocotier', ARBRES_PELOUSE.map(function (f, i) { const [x, z] = loc(14.8, f); return { x: x, y: SOL, z: z, s: 0.62 + (i % 2) * 0.08, ry: f * RAD + Math.PI }; }), g, 35);
    // des massifs au pied du mur, côté ville
    const massifs = [];
    for (let f = 120; f < 330; f += 9) { if (ecartAngle(f, K.porte) < 22) continue; const [x, z] = loc(K.R + 0.9, f); massifs.push({ x: x, y: SOL, z: z, s: 0.55 + ((f * 7) % 5) * 0.05 }); }
    X.planteur.planter('buisson', massifs, g, 37);
    g.add(a.maille(m.base));
    g.add(toit.maille(m.base));
    if (!vitres.vide()) g.add(vitres.maille(m.allume, false));
    const verreM = vit.maille(m.vitreAnneau, false); verreM.renderOrder = 3; g.add(verreM);
    // l'eau du bassin et son jet
    const eau = new THREE.Mesh(new THREE.CylinderGeometry(1.98, 1.98, 0.05, 48), m.eau); eau.position.y = SOL + 0.22; eau.receiveShadow = true; g.add(eau);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.6, 12, 1, true), new THREE.MeshStandardMaterial({ color: '#E8FBFF', transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false, emissive: new THREE.Color('#9FE9FF'), emissiveIntensity: 0.1 }));
    jet.material.userData.jetable = true; jet.position.y = SOL + 1.3; jet.rotation.x = Math.PI; g.add(jet);
    animes().push(function (t) { jet.scale.y = X.calme ? 1 : 0.9 + 0.12 * Math.sin(t * 5.3); jet.material.emissiveIntensity = 0.1 + X.U.uNuit.value * 0.9; });
    // le mur des sites : une case allumée par site en ligne, pâle pour un aperçu
    const tuile = new THREE.InstancedMesh(new THREE.BoxGeometry(0.92, 0.7, 0.05), new THREE.MeshBasicMaterial({ toneMapped: false }), 24);
    tuile.material.userData.jetable = true;
    for (let i = 0; i < 24; i++) {
      const c = i % 8, rg = Math.floor(i / 8), f = 249.5 + c * 4.45;
      const [x, z] = loc(K.R - 0.37, f);
      _m.compose(_v.set(x, pl + 2.2 + (2 - rg) * 0.92, z), _q.setFromAxisAngle(UP, ryTangent(f)), _s.set(1, 1, 1)); tuile.setMatrixAt(i, _m);
      tuile.setColorAt(i, new THREE.Color('#E8EEF7'));
    }
    g.add(tuile);
    const sb = X.surbrillance(g, new THREE.RingGeometry(K.pelouse - 0.4, K.pelouse + 1.2, 72), SOL + 0.02);
    X.monde.add(g);
    const [ax, az] = loc(K.pelouse + 0.4, 45);
    const b = { id: co.id, type: 'company', campus: true, groupe: g, survol: sb, tuiles: tuile, places: places.de, service: places.service, ecrans: ecrans, x: K.x, z: K.z, w: 2 * K.pelouse, d: 2 * K.pelouse,
      ancre: new THREE.Vector3(K.x + ax, SOL, K.z + az), ancreDessous: true, ancreHaut: wP(K.R - 0.3, K.porte, pl + 5.6), centre: new THREE.Vector3(K.x, 1.2, K.z), zoomVue: 1.85,
      secteurs: SECTEURS.map(function (s) { const fm = (angPlace(s.debut) + angPlace(s.debut + s.places - 1)) / 2, h = hauteurMur(fm); return { id: s.id, nom: s.nom, teinte: s.teinte, ancre: wP(K.R + 0.05, fm, h > 3 ? pl + h + 0.45 : pl + h * 0.55) }; }) };
    b.pick = X.zonePick(co.id, 'company', new THREE.CylinderGeometry(K.pelouse, K.pelouse, 5.6, 32), K.x, 2.8, K.z);
    return b;
  }
  // Qui s'assoit où : chacun dans son service, dans l'ordre de l'organigramme ; un nouveau va dans le service de son chef
  function attribuerPlaces(agentsCo) {
    const secteurDe = new Map(), rang = new Map();
    SECTEURS.forEach(function (s) { s.agents.forEach(function (id, i) { secteurDe.set(id, s.id); rang.set(id, i); }); });
    const parId = new Map(agentsCo.map(function (a) { return [a.id, a]; }));
    const trouver = function (a, n) { if (secteurDe.has(a.id)) return secteurDe.get(a.id); const p = a.parent_id && parId.get(a.parent_id); return p && n < 5 ? trouver(p, n + 1) : 'direction'; };
    const tries = agentsCo.slice().sort(function (x, y) { return (rang.has(x.id) ? rang.get(x.id) : 50 + (x.seat || 0)) - (rang.has(y.id) ? rang.get(y.id) : 50 + (y.seat || 0)); });
    const utilisees = new Array(PLACES).fill(false), de = new Map(), service = new Map();
    const libreDans = function (s) { for (let i = s.debut; i < s.debut + s.places; i++) if (!utilisees[i]) return i; for (let k = 1; k < PLACES; k++) { for (const j of [s.debut + s.places - 1 + k, s.debut - k]) if (j >= 0 && j < PLACES && !utilisees[j]) return j; } return -1; };
    tries.forEach(function (a) {
      const s = SECTEURS.find(function (x) { return x.id === trouver(a, 0); }) || SECTEURS[0];
      const i = libreDans(s);
      if (i >= 0) { utilisees[i] = true; de.set(a.id, i); service.set(a.id, s.id); }
    });
    return { utilisees: utilisees, de: de, service: service };
  }

  /* ── une pièce ouverte : deux murs au fond (de grandes fenêtres), un muret vitré devant, les bureaux dedans ── */
  const SOLS = { studio: ['#3B414D', '#434A57'], entrepot: ['#D9D3C8', '#CFC8BB'], labo: ['#F2F4F6', '#E6EAEE'], '': [P.parquet, P.parquet2] };
  function construirePiece(co, agentsCo) {
    const [x, z] = X.lotDe[co.id];
    const st = STYLE[co.id] || { w: 14, d: 12, decor: '' };
    const W = st.w, D = st.d, HM = 6.2, HP = 0.9;
    const g = new THREE.Group(); g.position.set(x, SOL, z);
    const a = new Assemblage(), vitres = new Assemblage(0), tuiles = new Assemblage(0);
    const coul = new THREE.Color(co.color || '#2B59E8'), coulHex = hexDe(coul);
    const pastel = hexDe(coul.clone().lerp(new THREE.Color('#ffffff'), 0.6));
    const sols = SOLS[st.decor] || SOLS[''];
    // le podium (plancher) et le sol de la pièce
    a.boite(W, 0.45, D, 0, 0, 0, '#F3F0EA');
    a.boite(W - 0.5, 0.02, D - 0.5, 0, 0.45, 0, sols[0], 0, { ao: 0 });
    const lames = st.decor === 'studio' || st.decor === 'labo' ? 2.4 : 0.6;
    for (let i = -W / 2 + 0.25 + lames; i < W / 2 - 0.3; i += lames) a.boite(0.03, 0.004, D - 0.5, i, 0.47, 0, sols[1], 0, { ao: 0 });
    // les deux murs du fond : enduit blanc dehors, grandes fenêtres, un bandeau à la couleur de la maison dedans
    a.boite(0.45, HM, D, -W / 2 + 0.22, 0.45, 0, '#F2EFE8');
    a.boite(W, HM, 0.45, 0, 0.45, -D / 2 + 0.22, '#F2EFE8');
    a.boite(0.6, 0.45, D + 0.15, -W / 2 + 0.26, 0.45 + HM, 0, '#FBFAF7');
    a.boite(W + 0.15, 0.45, 0.6, 0, 0.45 + HM, -D / 2 + 0.26, '#FBFAF7');
    a.boite(0.06, 0.5, D - 1, -W / 2 + 0.48, 0.45 + HM - 1.05, 0, coulHex, 0, { ao: 0 });
    a.boite(W - 1, 0.5, 0.06, 0, 0.45 + HM - 1.05, -D / 2 + 0.48, coulHex, 0, { ao: 0 });
    for (let i = -D / 2 + 2.2; i < D / 2 - 1.5; i += 3.1) { vitres.boite(0.08, 2.6, 2.2, -W / 2 + 0.47, 0.45 + 1.7, i + 0.9, '#A9C3DC', 0, { e: 0.5 }); a.boite(0.14, 0.12, 2.4, -W / 2 + 0.5, 0.45 + 1.6, i + 0.9, '#FBFAF7'); }
    for (let i = -W / 2 + 2.2; i < W / 2 - 1.5; i += 3.1) { vitres.boite(2.2, 2.6, 0.08, i + 0.9, 0.45 + 1.7, -D / 2 + 0.47, '#A9C3DC', 0, { e: 0.5 }); a.boite(2.4, 0.12, 0.14, i + 0.9, 0.45 + 1.6, -D / 2 + 0.5, '#FBFAF7'); }
    // les fenêtres vues de dehors (le mur ouest et le mur nord) : des encadrements
    for (let i = -D / 2 + 2.2; i < D / 2 - 1.5; i += 3.1) vitres.boite(0.06, 2.6, 2.2, -W / 2 - 0.01, 0.45 + 1.7, i + 0.9, '#8FA9C4', 0, { e: 0.5 });
    for (let i = -W / 2 + 2.2; i < W / 2 - 1.5; i += 3.1) vitres.boite(2.2, 2.6, 0.06, i + 0.9, 0.45 + 1.7, -D / 2 - 0.01, '#8FA9C4', 0, { e: 0.5 });
    // devant : un muret blanc et sa main courante (on voit dedans)
    a.boite(0.3, HP, D * 0.62, W / 2 - 0.15, 0.45, -D * 0.19, '#F6F3EE');
    a.boite(W * 0.62, HP, 0.3, -W * 0.19, 0.45, D / 2 - 0.15, '#F6F3EE');
    a.boite(0.4, 0.07, D * 0.62, W / 2 - 0.15, 0.45 + HP, -D * 0.19, P.bois, 0, { ao: 0 });
    a.boite(W * 0.62, 0.07, 0.4, -W * 0.19, 0.45 + HP, D / 2 - 0.15, P.bois, 0, { ao: 0 });
    // les postes, en rangées
    const n = Math.max(1, agentsCo.length);
    const cols = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(n * W / D))));
    const rangs = Math.ceil(n / cols);
    const px = (W - 4.2) / cols, pz = Math.min(3.1, (D - 4.4) / Math.max(1, rangs));
    const postes = [];
    const meuble = st.decor === 'studio' ? { plateau: '#2E333D', pied: '#5A6170', chaise: '#B9A9E8' } : st.decor === 'labo' ? { plateau: '#FFFFFF', pied: '#C9D0DA', chaise: '#E8EDF3' } : st.decor === 'entrepot' ? { plateau: '#D8BC8E', pied: '#6E7480', chaise: '#D9D4CA' } : {};
    for (let i = 0; i < n; i++) {
      const c = i % cols, rr = Math.floor(i / cols);
      const ox = -W / 2 + 2.6 + px * (c + 0.5), oz = -D / 2 + 2.6 + pz * (rr + 0.5);
      poste(a, ox, 0.45, oz, 0, meuble);
      postes.push({ x: x + ox, y: PLANCHER, z: z + oz + 0.8, ecran: { x: x + ox, y: PLANCHER + 1.17 + 0.33, z: z + oz - 0.3 + 0.05, ry: 0 } });
    }
    a.boite(W - 3.6, 0.025, Math.min(D - 3.4, rangs * pz + 0.8), -W / 2 + 2.6 + (W - 4.2) / 2, 0.47, -D / 2 + 2.6 + rangs * pz / 2, pastel, 0, { ao: 0 });
    [[W / 2 - 1.3, -D / 2 + 1.3], [-W / 2 + 1.3, D / 2 - 1.3]].forEach(function (p) { plante(a, p[0], 0.45, p[1], 1.2); });
    if (st.decor === 'studio') {
      // la caméra sur pied, le panneau de lumière, un fond vert ; l'écran géant sur le mur de gauche
      const xb = -W / 2 + 1.5;
      a.boite(0.25, 0.08, 0.25, xb, 0.45, -D / 2 + 2.4, '#3A404C');
      a.cylindre(0.05, 2.1, xb, 0.45, -D / 2 + 2.4, '#3A404C', true); a.boite(0.7, 0.45, 0.45, xb, 0.45 + 2.1, -D / 2 + 2.4, '#1E222A'); a.cylindre(0.14, 0.3, xb + 0.42, 0.45 + 2.18, -D / 2 + 2.4, '#1E222A');
      a.boite(1.4, 1.6, 0.12, xb, 0.45 + 2.4, D / 2 - 3.4, '#FFFFFF'); a.cylindre(0.05, 2.4, xb, 0.45, D / 2 - 3.3, '#3A404C', true);
      a.boite(0.08, 3.6, 4.6, -W / 2 + 0.52, 0.45, D / 2 - 3.0, '#47B26B');
    } else if (st.decor === 'entrepot') {
      for (let k = 0; k < 3; k++) { a.boite(0.8, 0.1, 4.4, -W / 2 + 1.1, 0.45 + 0.4 + k * 1.3, D / 2 - 3.6, '#5F6672'); for (let j = 0; j < 3; j++) a.boite(0.62, 0.62, 0.9, -W / 2 + 1.1, 0.45 + 0.5 + k * 1.3, D / 2 - 5.2 + j * 1.35, j % 2 ? '#D9B47A' : '#E8CFA2'); }
      [-W / 2 + 0.75, -W / 2 + 1.45].forEach(function (xx) { a.boite(0.08, 3.9, 0.08, xx, 0.45, D / 2 - 1.35, '#E8853A'); a.boite(0.08, 3.9, 0.08, xx, 0.45, D / 2 - 5.85, '#E8853A'); });
      a.boite(1.6, 0.16, 1.6, W / 2 - 2, 0.45, D / 2 - 2.2, '#C8A877'); a.boite(1.2, 1.1, 1.2, W / 2 - 2, 0.61, D / 2 - 2.2, '#E8CFA2');
    } else if (st.decor === 'labo') {
      a.boite(4.2, 1.0, 1.1, W / 2 - 3, 0.45, D / 2 - 2, '#FFFFFF'); a.boite(4.3, 0.06, 1.2, W / 2 - 3, 1.45, D / 2 - 2, '#3A404C');
      [0, 1, 2].forEach(function (k) { a.cylindre(0.16, 0.5, W / 2 - 4.4 + k * 1.1, 1.51, D / 2 - 2, k === 1 ? pastel : '#DCE6F7'); a.boule(0.24, W / 2 - 4.4 + k * 1.1, 1.68, D / 2 - 2, k === 1 ? pastel : '#DCE6F7', 0.8, true); });
      a.boite(3.2, 2.0, 0.1, 1.5, 0.45 + 2.4, -D / 2 + 0.52, '#FFFFFF');
      [[0.6, 3.6], [1.4, 3.3], [2.2, 3.7], [0.9, 2.9], [1.9, 2.8]].forEach(function (p, k) { tuiles.boite(0.45, 0.45, 0.04, p[0], 0.45 + p[1] - 0.8, -D / 2 + 0.6, ['#FFD27A', '#A9C1FF', '#9EE3C3', '#FFB3B8', '#FFD27A'][k]); });
    }
    // le soir, la pièce s'allume : un sol chaud sous les bureaux
    const lum = new Assemblage(0);
    lum.boite(W - 0.7, 0.01, D - 0.7, 0, 0.462, 0, sols[0], 0, { e: 0.32 });
    g.add(a.maille(m.base));
    g.add(vitres.maille(m.allume, false));
    g.add(lum.maille(m.allume, false));
    if (!tuiles.vide()) g.add(tuiles.maille(m.tuileSite, false));
    X.ombreSol(g, W, D, 0, 0);
    // autour : deux arbres et des massifs dans les coins libres du lot
    X.planteur.planter('arbre', [[ILOT / 2 - 1.6, -ILOT / 2 + 1.6], [-ILOT / 2 + 1.6, ILOT / 2 - 1.6]].filter(function (p) { return Math.abs(p[0]) > W / 2 + 0.8 || Math.abs(p[1]) > D / 2 + 0.8; }).map(function (p) { return { x: p[0], z: p[1], s: 0.75 }; }), g, 51);
    const sb = X.surbrillance(g, new THREE.PlaneGeometry(W + 2.4, D + 2.4));
    X.monde.add(g);
    X.pieces.push({ x: x, z: z, w: W, d: D });
    const b = { id: co.id, type: 'company', groupe: g, survol: sb, hauteur: 0.45 + HM + 0.5, ancre: new THREE.Vector3(x - W / 2 + 1.2, SOL + 0.45 + HM + 1.6, z - D / 2 + 1.2), postes: postes, w: W, d: D, x: x, z: z, decor: st.decor, coul: coul,
      allee: z + D / 2 - 1.55, centre: new THREE.Vector3(x, 2.5, z), zoomVue: 2.15 * Math.min(1, 15 / W) };
    b.pick = X.zonePick(co.id, 'company', new THREE.BoxGeometry(W, 0.45 + HM, D), x, (0.45 + HM) / 2, z);
    if (st.decor === 'studio') {
      const ecran = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.4), new THREE.MeshBasicMaterial({ map: textureEcranGeant('#8B6CF6', '#4FA3FF') }));
      ecran.material.userData.jetable = true;
      ecran.position.set(-W / 2 + 0.5, 0.45 + 3.25, 0.2); ecran.rotation.y = Math.PI / 2; g.add(ecran); b.ecranGeant = ecran;
      const cadre = new Assemblage(0); cadre.boite(0.06, 3.7, 6.7, -W / 2 + 0.45, 0.45 + 1.4, 0.2, '#1A1E26'); g.add(cadre.maille(m.base, false));
      animes().push(function (t) { ecran.material.color.setScalar(0.82 + 0.18 * Math.sin(t * 0.9) + X.U.uNuit.value * 0.5); });
    }
    return b;
  }

  /* ── le Comptoir : un bâtiment de verre éclairé de l'intérieur ── */
  function construireComptoir(co, agentsCo) {
    const [x, z] = X.lotDe[co.id];
    const K = COMPTOIR, W = K.w, D = K.d, ox = K.ox, oz = K.oz;
    const g = new THREE.Group(); g.position.set(x, SOL, z);
    const a = new Assemblage(), sols = new Assemblage(0), lum = new Assemblage(0), tapis = new Assemblage(0);
    const coul = new THREE.Color(co.color || '#F59E0B'), coulHex = hexDe(coul);
    const pastel = hexDe(coul.clone().lerp(new THREE.Color('#ffffff'), 0.72));
    const xf = ox + W / 2, zf = oz + D / 2, x0 = ox - W / 2, z0 = oz - D / 2;
    const niv = [K.socle, K.socle + K.rdc, K.socle + K.rdc + K.etage, K.socle + K.rdc + 2 * K.etage];
    const toit = K.socle + K.rdc + 3 * K.etage, hv = toit - K.socle;
    // le parvis en dalles, le socle, les sols (bois blond, allumés le soir) et les dalles
    a.boite(ILOT - 0.5, 0.03, ILOT - 0.5, 0, 0, 0, P.dalle, 0, { ao: 0 });
    a.boite(W + 0.6, K.socle, D + 0.6, ox, 0, oz, '#F3F0EA');
    niv.forEach(function (y, k) { if (k) a.boite(W, K.dalle, D, ox, y - K.dalle, oz, '#F6F4EF', 0, { ao: 0 }); sols.boite(W - 0.3, 0.02, D - 0.3, ox, y, oz, k ? '#E2C9A6' : '#DCD4C6', 0, { e: 0.45 }); });
    a.boite(W + 0.2, K.dalle, D + 0.2, ox, toit - K.dalle, oz, '#F6F4EF', 0, { ao: 0 });
    // les murs du fond, pleins ; devant, le mur-rideau : montants sombres, nez de dalle blancs, le poteau d'angle
    a.boite(0.4, hv, D, x0 + 0.2, K.socle, oz, '#EFEBE4'); a.boite(W, hv, 0.4, ox, K.socle, z0 + 0.2, '#EFEBE4');
    for (let i = 0; i <= 8; i++) { a.boite(0.07, hv, 0.12, x0 + i * W / 8, K.socle, zf, '#39404C', 0, { ao: 0 }); a.boite(0.12, hv, 0.07, xf, K.socle, z0 + i * D / 8, '#39404C', 0, { ao: 0 }); }
    niv.slice(1).concat([toit]).forEach(function (y) { a.boite(W + 0.26, 0.42, 0.2, ox, y - 0.42, zf + 0.04, '#FBFAF7', 0, { ao: 0 }); a.boite(0.2, 0.42, D + 0.26, xf + 0.04, y - 0.42, oz, '#FBFAF7', 0, { ao: 0 }); });
    a.boite(0.34, hv, 0.34, xf, K.socle, zf, '#FBFAF7');
    // le toit : l'acrotère, les machines, un jardin, le mât
    [[ox, zf - 0.12, W + 0.2, 0.24], [ox, z0 + 0.12, W + 0.2, 0.24], [xf - 0.12, oz, 0.24, D + 0.2], [x0 + 0.12, oz, 0.24, D + 0.2]].forEach(function (p) { a.boite(p[2], 1.0, p[3], p[0], toit, p[1], '#FBFAF7'); });
    a.boite(3.2, 1.3, 2.2, x0 + 3.2, toit, z0 + 2.6, '#D9DEE5'); a.boite(2.2, 1.0, 1.8, x0 + 6.6, toit, z0 + 2.4, '#E1E5EB');
    for (let i = 0; i < 4; i++) a.boite(1.2, 0.08, 0.7, x0 + 9.5 + (i % 2) * 1.3, toit + 0.5, z0 + 1.6 + Math.floor(i / 2) * 0.9, '#2D3A55');
    for (let i = 0; i < 3; i++) { a.boite(1.4, 0.45, 1.4, xf - 1.6 - i * 1.7, toit, zf - 1.5, '#E3DDD2'); a.boule(0.62, xf - 1.6 - i * 1.7, toit + 0.95, zf - 1.5, P.plante, 0.9, true); }
    const mx = x0 + 2.4, mz = z0 + 5.6;
    a.cylindre(0.12, 5.2, mx, toit, mz, '#C9D0DA', true); a.cylindre(0.32, 0.25, mx, toit, mz, '#AEB6C2');
    // l'entrée du magasin : les portes, l'auvent à la couleur de la maison, deux grands pots
    a.boite(3.5, 0.22, 0.18, ox, K.socle + 3.2, zf + 0.05, '#2A3346'); [-1.72, 1.72].forEach(function (d) { a.boite(0.16, 3.2, 0.18, ox + d, K.socle, zf + 0.05, '#2A3346'); }); a.boite(0.07, 3.2, 0.12, ox, K.socle, zf + 0.05, '#2A3346');
    for (let i = 0; i < 6; i++) a.pente(4.0 / 6, 0.1, 1.6, ox - 2 + (i + 0.5) * 4 / 6, 3.85, zf + 0.72, i % 2 ? '#FFFFFF' : coulHex, 0.3);
    [-2.6, 2.6].forEach(function (d) { a.cylindre(0.46, 0.75, ox + d, 0, zf + 0.95, P.pot); a.boule(0.78, ox + d, 1.45, zf + 0.95, P.plante, 1.2, true); });
    // le magasin : deux longues tables de produits derrière la vitrine, la caisse le long de la façade +x
    const BOIS = '#E2C9A0', BOITES = ['#FFB547', '#F7F3EA', '#E9A6A0', '#A8C6FF', '#BFE3CF'];
    [ox - 4.7, ox + 3.3].forEach(function (tx, k) {
      a.boite(3.4, 0.12, 1.15, tx, K.socle + 0.9, zf - 2.0, BOIS);
      a.boite(0.12, 0.9, 1.0, tx - 1.55, K.socle, zf - 2.0, '#C9AE84'); a.boite(0.12, 0.9, 1.0, tx + 1.55, K.socle, zf - 2.0, '#C9AE84');
      for (let j = 0; j < 5; j++) a.boite(0.42, 0.32 + (j % 2) * 0.16, 0.42, tx - 1.2 + j * 0.6, K.socle + 1.02, zf - 2.0 + ((j + k) % 2 ? 0.2 : -0.2), BOITES[(j + k) % 5]);
    });
    a.boite(1.0, 1.05, 3.4, xf - 2.3, K.socle, oz - 2.4, '#FFFFFF'); a.boite(1.12, 0.1, 3.5, xf - 2.3, K.socle + 1.05, oz - 2.4, coulHex);
    a.boite(0.5, 0.42, 0.6, xf - 2.4, K.socle + 1.15, oz - 3.2, P.ecran);
    a.boite(0.14, 1.9, 3.0, xf - 1.0, K.socle + 0.9, oz + 2.4, '#2A3346');
    // les trois étages : huit bureaux par étage, le long des deux vitrages ; une suspension au-dessus de chacun
    const postes = [];
    const xsZ = [ox - 6, ox - 3, ox, ox + 3], zsX = [oz + 3.3, oz + 0.3, oz - 2.7, oz - 5.7];
    [3, 2, 1].forEach(function (k) {
      const y = niv[k];
      tapis.boite(W - 3.6, 0.02, 2.6, ox - 1.8, y + 0.02, zf - 1.75, pastel); tapis.boite(2.6, 0.02, D - 3.4, xf - 1.75, y + 0.02, oz - 1.7, pastel);
      xsZ.forEach(function (px) {
        const zd = zf - 2.1;
        poste(a, px, y, zd, 0);
        a.boite(0.03, 1.05, 0.03, px, y + 3.0, zf - 0.95, '#59606C'); lum.cylindre(0.32, 0.15, px, y + 2.85, zf - 0.95, '#FFF4E2', false, { e: 1 });
        postes.push({ x: x + px, y: SOL + y, z: z + zd + 0.8, ry: Math.PI, dx: x + px + 0.95, dz: z + zd + 0.8, ecran: { x: x + px, y: SOL + y + 1.5, z: z + zd - 0.25, ry: 0 } });
      });
      zsX.forEach(function (pz) {
        const xd = xf - 2.1;
        poste(a, xd, y, pz, Math.PI / 2);
        a.boite(0.03, 1.05, 0.03, xf - 0.95, y + 3.0, pz, '#59606C'); lum.cylindre(0.32, 0.15, xf - 0.95, y + 2.85, pz, '#FFF4E2', false, { e: 1 });
        postes.push({ x: x + xd + 0.8, y: SOL + y, z: z + pz, ry: -Math.PI / 2, dx: x + xd + 0.8, dz: z + pz - 0.95, ecran: { x: x + xd - 0.25, y: SOL + y + 1.5, z: z + pz, ry: Math.PI / 2 } });
      });
      a.boite(1.0, 0.5, 1.0, xf - 1.2, y, zf - 1.2, pastel); a.boite(1.0, 0.7, 0.2, xf - 1.2, y + 0.5, zf - 1.62, pastel);
      plante(a, xf - 2.6, y, zf - 0.9, 1.05);
    });
    [ox - 6.2, ox - 3.2, ox + 1.8, ox + 4.8].forEach(function (px) { a.boite(0.03, 0.9, 0.03, px, niv[1] - K.dalle - 0.9, zf - 1.0, '#59606C'); lum.cylindre(0.38, 0.18, px, niv[1] - K.dalle - 1.08, zf - 1.0, '#FFF4E2', false, { e: 1 }); });
    g.add(a.maille(m.base));
    const ms = sols.maille(m.allume, false); ms.castShadow = false; g.add(ms);
    g.add(tapis.maille(m.base, false), lum.maille(m.allume, false));
    const vz = new THREE.Mesh(new THREE.PlaneGeometry(W, hv), m.verreClair); vz.position.set(ox, K.socle + hv / 2, zf + 0.03); vz.renderOrder = 3; g.add(vz);
    const vx = new THREE.Mesh(new THREE.PlaneGeometry(D, hv), m.verreClair); vx.rotation.y = Math.PI / 2; vx.position.set(xf + 0.03, K.socle + hv / 2, oz); vx.renderOrder = 3; g.add(vx);
    const enseigne = new THREE.MeshBasicMaterial({ map: textureEnseigne('LE COMPTOIR'), transparent: true }); enseigne.userData.jetable = true;
    const enz = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 0.84), enseigne); enz.position.set(ox + 0.6, toit + 0.5, zf + 0.02); g.add(enz);
    const enx = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 0.84), enseigne); enx.rotation.y = Math.PI / 2; enx.position.set(xf + 0.02, toit + 0.5, oz - 0.6); g.add(enx);
    const ecranPub = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.75), new THREE.MeshBasicMaterial({ map: textureEcranGeant('#FF8A3D', '#FF4F8B') }));
    ecranPub.material.userData.jetable = true;
    ecranPub.rotation.y = Math.PI / 2; ecranPub.position.set(xf - 0.92, K.socle + 1.85, oz + 2.4); g.add(ecranPub);
    const balise = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: '#FFD08A', emissive: coul.clone(), emissiveIntensity: 1, roughness: 0.3 }));
    balise.material.userData.jetable = true; balise.position.set(mx, toit + 5.45, mz); g.add(balise);
    const anneau = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: '#7FD8FF', transparent: true, opacity: 0.8 }));
    anneau.material.userData.jetable = true; anneau.rotation.x = Math.PI / 2; anneau.position.set(mx, toit + 3.6, mz); g.add(anneau);
    X.ombreSol(g, W, D, ox, oz);
    const sb = X.surbrillance(g, new THREE.PlaneGeometry(W + 3, D + 3)); sb.position.x = ox; sb.position.z = oz;
    X.monde.add(g);
    const v3 = function (px, py, pz) { return new THREE.Vector3(x + px, SOL + py, z + pz); };
    const b = { id: co.id, type: 'company', groupe: g, survol: sb, hauteur: toit + 6, flagship: true, coul: coul,
      ancre: v3(xf, toit + 1.4, zf), ancreHaut: v3(ox, toit + 7.5, oz), etages: postes, w: W, d: D, x: x + ox, z: z + oz,
      centre: new THREE.Vector3(x + ox + 1.5, 9, z + oz + 1.5), zoomVue: 1.25, lot: { x: x, z: z }, toit: toit,
      sources: [v3(xf + 0.3, niv[1] + 2.6, oz + 2.2), v3(xf + 0.3, niv[2] + 2.6, oz - 1.6), v3(xf + 0.3, niv[3] + 2.6, oz - 5.2)],
      mat: v3(mx, toit + 5.45, mz), facadeX: x + xf, niveaux: niv.map(function (y) { return SOL + y; }) };
    b.pick = X.zonePick(co.id, 'company', new THREE.BoxGeometry(W, toit + 1, D), x + ox, SOL + (toit + 1) / 2, z + oz);
    animes().push(function (t) {
      balise.material.emissiveIntensity = 0.9 + 0.7 * (0.5 + 0.5 * Math.sin(t * 2.2)) + X.U.uNuit.value * 1.5;
      anneau.rotation.z = t * 0.6; anneau.scale.setScalar(1 + 0.04 * Math.sin(t * 1.7));
      ecranPub.material.color.setScalar(0.8 + 0.2 * Math.sin(t * 1.3) + X.U.uNuit.value * 0.4);
      enseigne.color.setScalar(1 + X.U.uNuit.value * 1.2);
    });
    return b;
  }

  /* ── la Bourse : une tour blanche sur son îlot, reliée à l'avenue par une passerelle en arc ── */
  function construireBourse(co, agentsCo) {
    const [x, z] = X.lotDe[co.id];
    const K = BOURSE, W = K.w, D = K.d, bx = K.bx, bz = K.bz;
    const g = new THREE.Group(); g.position.set(x, SOL, z);
    const a = new Assemblage(), sols = new Assemblage(0), lum = new Assemblage(0), tapis = new Assemblage(0);
    const coul = new THREE.Color(co.color || '#0E9F6E'), coulHex = hexDe(coul);
    const pastel = hexDe(coul.clone().lerp(new THREE.Color('#ffffff'), 0.8));
    // le parvis de l'îlot : une dalle de pierre aux coins arrondis, sa bordure
    const L = K.ile / 2, Rc = 3.2;
    const sh = new THREE.Shape();
    sh.moveTo(-L + Rc, -L); sh.lineTo(L - Rc, -L); sh.quadraticCurveTo(L, -L, L, -L + Rc); sh.lineTo(L, L - Rc); sh.quadraticCurveTo(L, L, L - Rc, L); sh.lineTo(-L + Rc, L); sh.quadraticCurveTo(-L, L, -L, L - Rc); sh.lineTo(-L, -L + Rc); sh.quadraticCurveTo(-L, -L, -L + Rc, -L);
    const dalle = new THREE.ExtrudeGeometry(sh, { depth: SOL + 0.25, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.12, bevelSegments: 2, curveSegments: 8 });
    dalle.rotateX(-Math.PI / 2); dalle.translate(0, -SOL - 0.25, 0);
    a.ajouter(dalle, new THREE.Matrix4(), P.dalle, { ao: 0 }); dalle.dispose();
    // la passerelle : du bout de l'avenue au parvis, un tablier en arc sous un arc blanc et ses suspentes
    const p0 = 46.5 - x, p1 = -L + 0.2, larg = 4.4, N = 18;
    const haut = function (f) { return -SOL + 0.07 + (SOL - 0.02) * f + 0.75 * Math.sin(Math.PI * f); };
    const incline = function (w, h, d, cx, cy, cz, couleur, rz) { a.pente(w, h, d, cx, cy, cz, couleur, 0, 0, rz); };
    for (let i = 0; i < N; i++) {
      const f0 = i / N, f1 = (i + 1) / N, xa = p0 + (p1 - p0) * f0, xb = p0 + (p1 - p0) * f1, ya = haut(f0), yb = haut(f1);
      const lx = Math.hypot(xb - xa, yb - ya) + 0.02, rz = Math.atan2(yb - ya, xb - xa), cx = (xa + xb) / 2, cy = (ya + yb) / 2;
      incline(lx, 0.42, larg, cx, cy - 0.21, 0, '#F6F4EF', rz);
      incline(lx, 0.03, larg - 0.6, cx, cy + 0.01, 0, P.boisClair, rz);
      incline(lx, 0.07, 0.09, cx, cy + 1.0, larg / 2 - 0.12, '#FBFAF7', rz); incline(lx, 0.07, 0.09, cx, cy + 1.0, -larg / 2 + 0.12, '#FBFAF7', rz);
      if (i % 2 === 0) [1, -1].forEach(function (sz) { a.boite(0.05, 0.98, 0.05, xa, ya, sz * (larg / 2 - 0.12), '#9AA3AF'); });
    }
    // l'arc, de chaque côté, et ses suspentes
    [1, -1].forEach(function (sz) {
      let prec = null;
      for (let i = 0; i <= 24; i++) {
        const f = i / 24, xx = p0 + (p1 - p0) * f, yy = haut(f) + 0.2 + 4.2 * Math.sin(Math.PI * f);
        const pt = new THREE.Vector3(xx, yy, sz * (larg / 2 + 0.1));
        if (prec) a.tige(prec, pt, 0.11, '#FBFAF7');
        if (i % 3 === 0 && i > 0 && i < 24) a.tige(new THREE.Vector3(xx, haut(f) + 0.05, sz * (larg / 2 + 0.1)), pt, 0.025, '#9AA3AF', 6);
        prec = pt;
      }
    });
    // la tour : un socle, quatre niveaux, deux murs pleins au fond, et devant un mur-rideau à montants fins
    const xf = bx + W / 2, zf = bz + D / 2, x0 = bx - W / 2, z0 = bz - D / 2;
    const niv = [K.socle, K.socle + K.rdc, K.socle + K.rdc + K.etage, K.socle + K.rdc + 2 * K.etage];
    const toit = K.socle + K.rdc + 3 * K.etage, hv = toit - K.socle;
    a.boite(W + 0.6, K.socle, D + 0.6, bx, 0, bz, '#F6F4EF');
    niv.forEach(function (y, k) { if (k) a.boite(W, K.dalle, D, bx, y - K.dalle, bz, '#F6F4EF', 0, { ao: 0 }); sols.boite(W - 0.3, 0.02, D - 0.3, bx, y, bz, k ? '#E9E4DA' : '#E2DCD0', 0, { e: 0.4 }); });
    a.boite(W + 0.2, K.dalle, D + 0.2, bx, toit - K.dalle, bz, '#F6F4EF', 0, { ao: 0 });
    a.boite(0.4, hv, D, x0 + 0.2, K.socle, bz, '#EFEBE4'); a.boite(W, hv, 0.4, bx, K.socle, z0 + 0.2, '#EFEBE4');
    for (let i = 0; i <= 12; i++) { a.boite(0.05, hv, 0.12, x0 + i * W / 12, K.socle, zf, '#39404C', 0, { ao: 0 }); a.boite(0.12, hv, 0.05, xf, K.socle, z0 + i * D / 12, '#39404C', 0, { ao: 0 }); }
    niv.slice(1).concat([toit]).forEach(function (y) { a.boite(W + 0.26, 0.36, 0.22, bx, y - 0.36, zf + 0.04, '#FBFAF7', 0, { ao: 0 }); a.boite(0.22, 0.36, D + 0.26, xf + 0.04, y - 0.36, bz, '#FBFAF7', 0, { ao: 0 }); });
    a.boite(0.3, hv, 0.3, xf, K.socle, zf, '#FBFAF7');
    a.boite(0.18, 0.22, 3.4, x0 - 0.05, K.socle + 3.1, bz, '#2A3346'); [-1.66, 1.66].forEach(function (d) { a.boite(0.18, 3.1, 0.16, x0 - 0.05, K.socle, bz + d, '#2A3346'); });
    a.boite(1.5, 0.14, 4.2, x0 - 0.7, 3.6, bz, coulHex); a.boite(0.08, 0.28, 4.2, x0 - 1.42, 3.46, bz, coulHex);
    [-2.7, 2.7].forEach(function (d) { a.cylindre(0.42, 0.7, x0 - 1.1, 0, bz + d, P.pot); a.boule(0.7, x0 - 1.1, 1.35, bz + d, P.plante, 1.2, true); });
    a.boite(3.2, 1.05, 0.9, bx - 0.6, K.socle, bz + 1.6, '#FFFFFF'); a.boite(3.3, 0.08, 1.0, bx - 0.6, K.socle + 1.05, bz + 1.6, coulHex);
    [[xf - 2.2, zf - 2.0], [xf - 3.6, zf - 2.0]].forEach(function (p) { a.boite(1.0, 0.5, 1.0, p[0], K.socle, p[1], pastel); a.boite(1.0, 0.7, 0.2, p[0], K.socle + 0.5, p[1] - 0.42, pastel); });
    plante(a, xf - 1.0, K.socle, zf - 3.6, 1.1);
    const graphes = [];
    const pupitreZ = function (px, y, liste) {
      const zd = zf - 2.1;
      a.boite(2.1, 0.1, 1.0, px, y + 1.0, zd, '#2E333D'); a.boite(0.08, 1.0, 0.8, px - 0.95, y, zd, '#5A6170'); a.boite(0.08, 1.0, 0.8, px + 0.95, y, zd, '#5A6170');
      a.boite(0.98, 0.6, 0.05, px - 0.5, y + 1.18, zd - 0.32, P.ecran); a.boite(0.98, 0.6, 0.05, px + 0.5, y + 1.18, zd - 0.32, P.ecran);
      a.boite(0.14, 0.2, 0.14, px - 0.5, y + 1.0, zd - 0.34, '#3A414E'); a.boite(0.14, 0.2, 0.14, px + 0.5, y + 1.0, zd - 0.34, '#3A414E');
      a.boite(0.78, 0.1, 0.78, px, y + 0.52, zd + 0.85, '#DAD6CE'); a.boite(0.78, 0.78, 0.1, px, y + 0.6, zd + 1.3, '#DAD6CE');
      a.boite(0.03, 1.0, 0.03, px, y + K.etage - 1.25, zf - 0.95, '#59606C'); lum.cylindre(0.3, 0.14, px, y + K.etage - 1.39, zf - 0.95, '#FFF4E2', false, { e: 1 });
      graphes.push({ x: x + px + 0.5, y: SOL + y + 1.48, z: z + zd - 0.285, ry: 0 });
      liste.push({ x: x + px, y: SOL + y, z: z + zd + 0.8, ry: Math.PI, dx: x + px + 1.05, dz: z + zd + 0.8, ecran: { x: x + px - 0.5, y: SOL + y + 1.48, z: z + zd - 0.285, ry: 0 } });
    };
    const pupitreX = function (pz, y, liste) {
      const xd = xf - 2.1;
      a.boite(1.0, 0.1, 2.1, xd, y + 1.0, pz, '#2E333D'); a.boite(0.8, 1.0, 0.08, xd, y, pz - 0.95, '#5A6170'); a.boite(0.8, 1.0, 0.08, xd, y, pz + 0.95, '#5A6170');
      a.boite(0.05, 0.6, 0.98, xd - 0.32, y + 1.18, pz + 0.5, P.ecran); a.boite(0.05, 0.6, 0.98, xd - 0.32, y + 1.18, pz - 0.5, P.ecran);
      a.boite(0.14, 0.2, 0.14, xd - 0.34, y + 1.0, pz + 0.5, '#3A414E'); a.boite(0.14, 0.2, 0.14, xd - 0.34, y + 1.0, pz - 0.5, '#3A414E');
      a.boite(0.78, 0.1, 0.78, xd + 0.85, y + 0.52, pz, '#DAD6CE'); a.boite(0.1, 0.78, 0.78, xd + 1.3, y + 0.6, pz, '#DAD6CE');
      a.boite(0.03, 1.0, 0.03, xf - 0.95, y + K.etage - 1.25, pz, '#59606C'); lum.cylindre(0.3, 0.14, xf - 0.95, y + K.etage - 1.39, pz, '#FFF4E2', false, { e: 1 });
      graphes.push({ x: x + xd - 0.285, y: SOL + y + 1.48, z: z + pz - 0.5, ry: Math.PI / 2 });
      liste.push({ x: x + xd + 0.8, y: SOL + y, z: z + pz, ry: -Math.PI / 2, dx: x + xd + 0.8, dz: z + pz - 1.05, ecran: { x: x + xd - 0.285, y: SOL + y + 1.48, z: z + pz + 0.5, ry: Math.PI / 2 } });
    };
    const xsZ = [x0 + 1.7, x0 + 4.3, x0 + 6.9], zsX = [z0 + 1.7, z0 + 4.3, z0 + 6.9];
    const etage1 = [], etage2 = [], etage3 = [];
    [[1, etage1], [2, etage2]].forEach(function (e) {
      const y = niv[e[0]];
      tapis.boite(W - 3.4, 0.02, 2.6, bx - 1.7, y + 0.02, zf - 1.75, pastel); tapis.boite(2.6, 0.02, D - 3.4, xf - 1.75, y + 0.02, bz - 1.7, pastel);
      xsZ.forEach(function (px) { pupitreZ(px, y, e[1]); }); zsX.forEach(function (pz) { pupitreX(pz, y, e[1]); });
      a.boite(1.0, 0.5, 1.0, xf - 1.1, y, zf - 1.1, pastel); a.boite(1.0, 0.7, 0.2, xf - 1.1, y + 0.5, zf - 1.52, pastel);
    });
    tapis.boite(W - 2.6, 0.02, D - 2.6, bx, niv[3] + 0.02, bz, pastel);
    pupitreZ(bx - 0.7, niv[3], etage3);
    // au dernier étage, de part et d'autre de la gérante : Héloïse (la Mémoire) et Apolline (la pilote)
    pupitreZ(x0 + 1.7, niv[3], etage3); pupitreZ(x0 + 7.3, niv[3], etage3);
    [[xf - 2.0, bz - 1.6], [xf - 2.0, bz - 3.2]].forEach(function (p) { a.boite(1.0, 0.5, 1.0, p[0], niv[3], p[1], '#FFFFFF'); a.boite(0.2, 0.7, 1.0, p[0] + 0.42, niv[3] + 0.5, p[1], '#FFFFFF'); });
    a.boite(0.9, 0.42, 0.9, xf - 3.2, niv[3], bz - 2.4, '#E9D7BC');
    plante(a, xf - 1.2, niv[3], zf - 1.2, 1.1);
    [[bx, zf - 0.12, W + 0.2, 0.24], [bx, z0 + 0.12, W + 0.2, 0.24], [xf - 0.12, bz, 0.24, D + 0.2], [x0 + 0.12, bz, 0.24, D + 0.2]].forEach(function (p) { a.boite(p[2], 0.8, p[3], p[0], toit, p[1], '#FBFAF7'); });
    for (let i = 0; i < 12; i++) { const f = (i + 0.5) / 12 * Math.PI * 2; a.boite(0.12, 1.25, 0.12, bx + Math.cos(f) * (K.rayon - 0.12), toit, bz + Math.sin(f) * (K.rayon - 0.12), '#FBFAF7'); }
    a.cylindre(0.1, 6.6, bx, toit, bz, '#C9D0DA', true); a.cylindre(0.4, 0.3, bx, toit, bz, '#AEB6C2');
    g.add(a.maille(m.base));
    const ms = sols.maille(m.allume, false); ms.castShadow = false; g.add(ms);
    g.add(tapis.maille(m.base, false), lum.maille(m.allume, false));
    const vz = new THREE.Mesh(new THREE.PlaneGeometry(W, hv), m.verreClair); vz.position.set(bx, K.socle + hv / 2, zf + 0.03); vz.renderOrder = 3; g.add(vz);
    const vx = new THREE.Mesh(new THREE.PlaneGeometry(D, hv), m.verreClair); vx.rotation.y = Math.PI / 2; vx.position.set(xf + 0.03, K.socle + hv / 2, bz); vx.renderOrder = 3; g.add(vx);
    const mGraphe = new THREE.MeshBasicMaterial({ map: textureGraphe() }); mGraphe.userData.jetable = true;
    const ig = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.5), mGraphe, graphes.length);
    graphes.forEach(function (p, i) { _m.compose(_v.set(p.x - x, p.y - SOL, p.z - z), _q.setFromAxisAngle(UP, p.ry), _s.set(1, 1, 1)); ig.setMatrixAt(i, _m); });
    g.add(ig);
    const cvMur = document.createElement('canvas'); cvMur.width = 640; cvMur.height = 300;
    const tMur = new THREE.CanvasTexture(cvMur); tMur.colorSpace = THREE.SRGBColorSpace;
    const mMur = new THREE.MeshBasicMaterial({ map: tMur }); mMur.userData.jetable = true;
    const mur = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.72), mMur); mur.position.set(bx - 0.4, K.socle + 2.3, z0 + 0.43); g.add(mur);
    const mCerv = new THREE.MeshBasicMaterial({ map: textureCerveau() }); mCerv.userData.jetable = true;
    const cerv = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 3.04), mCerv); cerv.position.set(bx - 0.7, niv[3] + 2.0, z0 + 0.43); g.add(cerv);
    const yc = toit + 1.2 + K.bande / 2;
    const cvC = document.createElement('canvas'); cvC.width = 6144; cvC.height = 128;
    const tC = new THREE.CanvasTexture(cvC); tC.colorSpace = THREE.SRGBColorSpace; tC.wrapS = THREE.RepeatWrapping; tC.anisotropy = 8;
    tC.repeat.x = (2 * Math.PI * K.rayon / K.bande) * cvC.height / cvC.width;
    const mC = new THREE.MeshBasicMaterial({ map: tC }); mC.userData.jetable = true;
    const couronne = new THREE.Mesh(new THREE.CylinderGeometry(K.rayon, K.rayon, K.bande, 120, 1, true), mC); couronne.position.set(bx, yc, bz); couronne.rotation.y = -0.75 * Math.PI; g.add(couronne);
    const mDos = new THREE.MeshStandardMaterial({ color: '#F4F7FB', side: THREE.BackSide, roughness: 0.6 }); mDos.userData.jetable = true;
    const dos = new THREE.Mesh(new THREE.CylinderGeometry(K.rayon - 0.02, K.rayon - 0.02, K.bande, 120, 1, true), mDos); dos.position.copy(couronne.position); g.add(dos);
    const mFilet = new THREE.MeshBasicMaterial({ color: '#1F4DFF' }); mFilet.userData.jetable = true;
    [yc - K.bande / 2, yc + K.bande / 2].forEach(function (y) { const t = new THREE.Mesh(new THREE.TorusGeometry(K.rayon + 0.01, 0.05, 6, 120), mFilet); t.rotation.x = Math.PI / 2; t.position.set(bx, y, bz); g.add(t); });
    const balise = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: '#E9EEF6', emissive: new THREE.Color('#9AA2B1'), emissiveIntensity: 0.6, roughness: 0.3 }));
    balise.material.userData.jetable = true; balise.position.set(bx, toit + 6.95, bz); g.add(balise);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.64, 32), new THREE.MeshBasicMaterial({ color: '#9AA2B1', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    halo.material.userData.jetable = true; halo.position.copy(balise.position); g.add(halo);
    X.ombreSol(g, W, D, bx, bz);
    const sb = X.surbrillance(g, new THREE.PlaneGeometry(W + 3, D + 3)); sb.position.x = bx; sb.position.z = bz;
    X.monde.add(g);
    const v3 = function (px, py, pz) { return new THREE.Vector3(x + px, SOL + py, z + pz); };
    const postes = [etage3[0], etage2[0]].concat(etage1, etage2.slice(1), etage3.slice(1));
    const b = { id: co.id, type: 'company', groupe: g, survol: sb, hauteur: toit + 7.5, coul: coul,
      ancre: v3(bx, toit + 8.2, bz), ancreHaut: v3(bx, toit + 8.2, bz), etages: postes, w: W, d: D, x: x + bx, z: z + bz,
      centre: new THREE.Vector3(x + bx + 1, 8.5, z + bz + 1), zoomVue: 1.3, toit: toit, niveaux: niv.map(function (y) { return SOL + y; }) };
    b.pick = X.zonePick(co.id, 'company', new THREE.BoxGeometry(W, toit + 3, D), x + bx, SOL + (toit + 3) / 2, z + bz);
    let signe = 0, empreinte = null;
    b.donnees = function (r) {
      const e = JSON.stringify(r || null);
      if (e === empreinte) return;
      empreinte = e;
      dessinerCouronne(cvC.getContext('2d'), cvC.width, cvC.height, r); tC.needsUpdate = true;
      dessinerMurCours(cvMur.getContext('2d'), cvMur.width, cvMur.height, r); tMur.needsUpdate = true;
      signe = r && r.ouverte ? (r.gain_pct > 0.0005 ? 1 : r.gain_pct < -0.0005 ? -1 : 0) : 0;
      const c = new THREE.Color(signe > 0 ? '#0BB37A' : signe < 0 ? '#E5484D' : '#9AA2B1');
      balise.material.emissive.copy(c); balise.material.color.copy(c).lerp(new THREE.Color('#ffffff'), 0.5); halo.material.color.copy(c);
    };
    b.donnees(null);
    animes().push(function (t) {
      if (!X.calme) tC.offset.x = (t * 0.0035) % 1;
      const pouls = 0.5 + 0.5 * Math.sin(t * 2.4);
      balise.material.emissiveIntensity = signe ? 0.9 + 0.8 * pouls : 0.45;
      halo.material.opacity = signe ? 0.5 * pouls : 0; halo.scale.setScalar(1 + 0.4 * pouls); halo.lookAt(X.camera.position);
      const n = X.U.uNuit.value; mC.color.setScalar(1 - 0.25 * n); mMur.color.setScalar(1 + 0.3 * n); mCerv.color.setScalar(1 + 0.3 * n); mGraphe.color.setScalar(1 + 0.3 * n);
    });
    return b;
  }

  /* ── un chantier : le projet qui attend la décision de Louis (une grue, des échafaudages, une palissade) ── */
  function construireChantier(co) {
    const [x, z] = X.lotDe[co.id];
    const g = new THREE.Group(); g.position.set(x, SOL, z);
    const a = new Assemblage(), r = hasard(co.id.length * 13 + 7);
    const coul = hexDe(new THREE.Color(co.color || '#F2B543'));
    const JAUNE = '#F2B32E';
    a.boite(15, 0.25, 13, 0, 0, 0, '#D8D3CA');
    // la palissade : panneaux blancs, un sur deux à la couleur du projet
    for (let i = -7; i <= 7; i += 1.75) { a.boite(1.6, 1.4, 0.1, i, 0.25, 6.4, Math.round(i / 1.75) % 2 ? '#FFFFFF' : coul); a.boite(1.6, 1.4, 0.1, i, 0.25, -6.4, '#FFFFFF'); }
    for (let i = -6; i <= 6; i += 1.75) { a.boite(0.1, 1.4, 1.6, 7.4, 0.25, i, Math.round(i / 1.75) % 2 ? coul : '#FFFFFF'); a.boite(0.1, 1.4, 1.6, -7.4, 0.25, i, '#FFFFFF'); }
    // le bâtiment qui monte : dalle, poteaux, deux étages de dalles, l'échafaudage autour
    a.boite(7.4, 0.35, 6.4, -0.5, 0.25, 0, '#C9C4BA');
    [[-4, -3], [-1.3, -3], [1.4, -3], [3, -3], [-4, 3], [-1.3, 3], [1.4, 3], [3, 3]].forEach(function (p) { a.boite(0.32, 3.6, 0.32, p[0], 0.6, p[1], '#CFC9BE'); });
    a.boite(7.4, 0.28, 6.4, -0.5, 4.2, 0, '#D6D0C5');
    [[-4, -3], [3, -3], [-4, 3], [3, 3]].forEach(function (p) { a.boite(0.3, 1.8, 0.3, p[0], 4.48, p[1], '#CFC9BE'); });
    for (let h = 0; h <= 3; h++) {
      const y = 0.6 + h * 1.6;
      [[-0.5, -3.7, 8.6, 0.08], [-0.5, 3.7, 8.6, 0.08]].forEach(function (b) { a.boite(b[2], 0.06, b[3], b[0], y + 1.5, b[1], JAUNE); a.boite(b[2], 0.05, 0.7, b[0], y + 1.45, b[1] + (b[1] > 0 ? -0.35 : 0.35), '#B98D63'); });
    }
    for (let i = -4.6; i <= 3.6; i += 1.64) [[-3.7], [3.7]].forEach(function (zz) { a.boite(0.06, 6.6, 0.06, i, 0.25, zz[0], '#8E98A6'); });
    // les matériaux, la bétonnière, le bungalow du chef de chantier, le panneau
    a.boite(2, 0.5, 1.2, 5, 0.25, -4.5, '#E2C9A0'); a.boite(2, 0.5, 1.2, 5, 0.75, -4.5, '#EBD8B8'); a.boite(1.5, 0.4, 1, 5.3, 0.25, -2.9, '#B8B2A8');
    a.cylindre(0.55, 1.1, -5.6, 0.25, -4.6, '#E8853A'); a.boite(1.2, 0.3, 0.9, -5.6, 0.25, -4.6, '#59606C');
    a.boite(3.2, 2.2, 1.9, 4.6, 0.25, 4.6, '#F6F4EF'); a.boite(3.3, 0.12, 2.0, 4.6, 2.45, 4.6, '#59606C'); a.boite(1.4, 0.7, 0.05, 4.6, 1.3, 3.64, '#9FC0DA');
    a.boite(0.14, 2.6, 0.14, 6.6, 0.25, 1.8, '#59606C'); a.boite(2.6, 1.5, 0.12, 6.6, 1.6, 1.8, coul, Math.PI / 2);
    // les cônes
    [[-6.6, 5.6], [-5.8, 5.6], [6.6, -5.6]].forEach(function (p) { a.cone(0.22, 0.6, p[0], 0.25, p[1], '#F07A2A'); });
    g.add(a.maille(m.base));
    // la grue : un mât en treillis, la flèche, le contrepoids, le câble et sa charge
    const gr = new Assemblage(0.05);
    const HG = 14;
    for (let i = 0; i < HG / 1.0; i++) {
      const y = i * 1.0;
      [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]].forEach(function (c) { gr.boite(0.07, 1.0, 0.07, c[0], y, c[1], JAUNE, 0, { ao: 0 }); });
      [[0, -0.3, 0.6, 0.05], [0, 0.3, 0.6, 0.05]].forEach(function (b) { gr.pente(0.05, 1.15, 0.05, b[0], y + 0.5, b[1], JAUNE, 0, 0, (i % 2 ? 1 : -1) * 0.55); });
      [[-0.3, 0], [0.3, 0]].forEach(function (b) { gr.pente(0.05, 1.15, 0.05, b[0], y + 0.5, b[1], JAUNE, (i % 2 ? 1 : -1) * 0.55, 0, 0); });
    }
    gr.boite(1.4, 0.3, 1.4, 0, 0, 0, '#C9C4BA');
    const mat = gr.maille(m.base); mat.position.set(-5, 0.25, 3.5); g.add(mat);
    const fl = new Assemblage(0);
    for (let i = -3; i < 9; i += 0.75) { fl.boite(0.75, 0.06, 0.06, i + 0.37, 0, -0.25, JAUNE); fl.boite(0.75, 0.06, 0.06, i + 0.37, 0, 0.25, JAUNE); fl.boite(0.75, 0.06, 0.06, i + 0.37, 0.55, 0, JAUNE); fl.pente(0.05, 0.62, 0.05, i + 0.2, 0.27, -0.12, JAUNE, 0.4, 0, 0.6); fl.pente(0.05, 0.62, 0.05, i + 0.55, 0.27, 0.12, JAUNE, -0.4, 0, -0.6); }
    fl.boite(1.3, 0.9, 1.1, -3.6, -0.6, 0, '#9C968C'); fl.boite(1.0, 0.9, 0.9, 0.0, -0.9, 0, '#F6F4EF'); fl.boite(0.8, 0.5, 0.82, 0.0, -0.4, 0, '#2F3E52');
    fl.pente(0.04, 4.5, 0.04, 2.6, 1.6, 0, '#8E98A6', 0, 0, 1.1); fl.pente(0.04, 4.0, 0.04, -1.6, 1.5, 0, '#8E98A6', 0, 0, -1.2);
    fl.boite(0.12, 2.2, 0.12, 0, 0.5, 0, JAUNE);
    fl.boite(0.03, 3.4, 0.03, 6.5, -3.4, 0, '#59606C'); fl.boite(1.3, 0.35, 0.6, 6.5, -3.8, 0, '#B98D63');
    const fleche = fl.maille(m.base); fleche.castShadow = false; fleche.position.set(-5, HG + 0.4, 3.5); g.add(fleche);
    const graine = (co.id.length * 37) % 100 / 100;
    animes().push(function (t) { fleche.rotation.y = Math.sin(t * 0.12 + graine * 6) * 1.3 + graine * 3; });
    void r;
    X.ombreSol(g, 15, 13, 0, 0);
    const sb = X.surbrillance(g, new THREE.PlaneGeometry(17.4, 15.4));
    X.monde.add(g);
    const b = { id: co.id, type: 'site', groupe: g, survol: sb, hauteur: 14, ancre: new THREE.Vector3(x - 5, SOL + 15.2, z + 3.5), w: 15, d: 13, x: x, z: z, centre: new THREE.Vector3(x, 3, z), zoomVue: 2.15 };
    b.pick = X.zonePick(co.id, 'site', new THREE.BoxGeometry(15, 13, 13), x, 6.5, z);
    return b;
  }

  /* ── un quartier créole, sur un lot que personne n'occupe : des cases colorées autour d'un jardin ── */
  const MURS = ['#F6E3A1', '#BFE5D2', '#F4B9A8', '#B9D8F2', '#D9C9F0', '#F7D7B5', '#FFFFFF', '#CDE8B8'];
  const TOITS = ['#C4553F', '#2E7D86', '#D9702E', '#3F6F9E', '#9E3D4A', '#58796A'];
  const VOLETS = ['#2F6B80', '#3F8A58', '#B4483A', '#2B4C7E', '#7A4E9E'];
  function caseCreole(a, x, z, ry, r) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const loc = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const W = 3.6 + r() * 0.7, D = 3.0 + r() * 0.5, H = 2.25 + r() * 0.3, G = 1.5;
    const mur = MURS[Math.floor(r() * MURS.length)], toit = TOITS[Math.floor(r() * TOITS.length)], volet = VOLETS[Math.floor(r() * VOLETS.length)];
    const y0 = SOL + 0.32, zc = G / 2, demi = D / 2 + G / 2;
    let p = loc(0, zc);
    a.boite(W + 0.3, 0.32, D + G, p[0], SOL, p[1], '#E4DDD0', ry);            // le soubassement et le plancher de la galerie
    p = loc(0, 0); a.boite(W, H, D, p[0], y0, p[1], mur, ry);
    // la galerie : poteaux, garde-corps
    for (let i = 0; i <= 3; i++) { p = loc(-W / 2 + 0.12 + i * (W - 0.24) / 3, D / 2 + G - 0.12); a.boite(0.12, H, 0.12, p[0], y0, p[1], '#FBFAF7', ry); }
    p = loc(0, D / 2 + G - 0.12); a.boite(W, 0.07, 0.07, p[0], y0 + 0.75, p[1], '#FBFAF7', ry);
    // la porte, les fenêtres et leurs volets
    p = loc(0, D / 2 + 0.02); a.boite(0.8, 1.65, 0.05, p[0], y0, p[1], volet, ry);
    [-1, 1].forEach(function (k) { p = loc(k * W * 0.31, D / 2 + 0.02); a.boite(0.72, 0.85, 0.05, p[0], y0 + 0.7, p[1], volet, ry); });
    [-1, 1].forEach(function (k) { p = loc(k * W / 2 + k * 0.02, 0); a.boite(0.05, 0.85, 0.72, p[0], y0 + 0.7, p[1], volet, ry); });
    // le toit à deux pans, en tôle : il couvre aussi la galerie
    const pente = 0.5, hh = Math.tan(pente) * demi, larg = demi / Math.cos(pente) + 0.35;
    [-1, 1].forEach(function (k) {
      p = loc(0, zc + k * demi / 2);
      a.pente(W + 0.5, 0.09, larg, p[0], y0 + H + hh / 2 + 0.04, p[1], toit, k * pente, ry, 0);
    });
    p = loc(0, zc); a.boite(W + 0.56, 0.1, 0.18, p[0], y0 + H + hh - 0.02, p[1], hexDe(nuance(toit, -0.25)), ry);
    // les pignons, des deux côtés (dessinés dans les deux sens)
    [-1, 1].forEach(function (k) {
      const A = loc(k * W / 2, zc - demi), B = loc(k * W / 2, zc + demi), S = loc(k * W / 2, zc);
      const g2 = new THREE.BufferGeometry();
      const v = [A[0], y0 + H, A[1], B[0], y0 + H, B[1], S[0], y0 + H + hh, S[1]];
      g2.setAttribute('position', new THREE.Float32BufferAttribute(v.concat([v[0], v[1], v[2], v[6], v[7], v[8], v[3], v[4], v[5]]), 3)); g2.computeVertexNormals();
      a.ajouter(g2, new THREE.Matrix4(), mur, { ao: 0 });
    });
  }
  function construireQuartier(lot) {
    const [x, z] = lot;
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const a = new Assemblage(), r = hasard(Math.abs(x * 31 + z * 17) + 5);
    // le jardin au milieu : pelouse, allées, un banc, un kiosque
    a.boite(11.5, 0.04, 11.5, 0, SOL, 0, '#93C276', 0, { ao: 0 });
    a.boite(11.5, 0.05, 1.2, 0, SOL, 0, P.pierreClaire, 0, { ao: 0 }); a.boite(1.2, 0.05, 11.5, 0, SOL, 0, P.pierreClaire, 0, { ao: 0 });
    a.cylindre(1.6, 0.06, 0, SOL, 0, P.pierreClaire);
    // le kiosque (carbet) au centre
    a.cylindre(1.3, 0.2, 0, SOL, 0, '#E4DDD0');
    for (let i = 0; i < 6; i++) { const f = i / 6 * Math.PI * 2; a.cylindre(0.07, 2.0, Math.cos(f) * 1.1, SOL + 0.2, Math.sin(f) * 1.1, P.boisFonce, true); }
    a.cone(1.75, 0.9, 0, SOL + 2.2, 0, '#C4553F', true);
    banc(a, 2.4, SOL, 1.25, 0); banc(a, -2.4, SOL, -1.25, Math.PI);
    // les cases, tournées vers la rue, trois par côté
    const cotes = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    cotes.forEach(function (d) {
      [-1, 1].forEach(function (k) {
        if (r() < 0.1) return;
        const along = k * 2.75 + (r() - 0.5) * 0.4;
        const hx = d[0] ? d[0] * 6.2 : along, hz = d[1] ? d[1] * 6.2 : along;
        caseCreole(a, hx, hz, Math.atan2(d[0], d[1]), r);
      });
    });
    g.add(a.maille(m.base));
    // des arbres dans le jardin : un flamboyant, des bananiers, un manguier
    X.planteur.planter('flamboyant', [{ x: 7.9, y: SOL, z: -7.9, s: 0.85 }], g, 61);
    X.planteur.planter('arbre', [{ x: -7.9, y: SOL, z: 7.9, s: 0.85 }, { x: 2.8, y: SOL, z: -2.6, s: 0.6 }], g, 63);
    X.planteur.planter('bananier', [[3.0, 2.8], [-2.8, -3.0], [-3.4, 2.4]].map(function (p) { return { x: p[0], y: SOL, z: p[1], s: 0.75 + r() * 0.25 }; }), g, 65);
    X.planteur.planter('cocotier', [[-8.4, -8.4], [8.4, 8.4]].map(function (p, i) { return { x: p[0], y: SOL, z: p[1], s: 0.72, ry: i * 2.4 }; }), g, 67);
    X.monde.add(g);
    return { groupe: g, quartier: true };
  }

  return { tour: construireTour, campus: construireCampus, piece: construirePiece, comptoir: construireComptoir, bourse: construireBourse, chantier: construireChantier, quartier: construireQuartier };
}
