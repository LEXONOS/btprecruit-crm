// Les rues : l'asphalte et ses marquages, les passages piétons, les trottoirs en pierre claire et leurs bordures, la
// promenade du bord de mer, les lampadaires (et leur flaque de lumière la nuit), les voitures qui roulent dans les
// deux sens (phares et feux arrière allumés le soir), quelques voitures garées.
import { THREE, Assemblage, ESPACE, ILOT, SOL, P, hasard, texturePinceau, textureHalo, UP } from './outils.js';

// La grille : trois rangées de lots, quatre colonnes (la colonne de l'ouest borde la marina)
export const LOTS_GRILLE = [];
[-ESPACE, 0, ESPACE].forEach(function (x) { [-ESPACE, 0, ESPACE].forEach(function (z) { if (!(x === ESPACE && z === ESPACE)) LOTS_GRILLE.push([x, z]); }); });
export const COLONNE_OUEST = [[-2 * ESPACE, 0], [-2 * ESPACE, ESPACE], [-2 * ESPACE, -ESPACE]];
const LARG = 6;
// [x0, x1, z0, z1] de chaque chaussée
export const CHAUSSEES = [
  // le long de x (z constant)
  [-43.5, 43.5, -40.5 - 3, -40.5 + 3], [-64.5, 43.5, -13.5 - 3, -13.5 + 3], [-64.5, 46.5, 13.5 - 3, 13.5 + 3], [-64.5, 16.5, 40.5 - 3, 40.5 + 3],
  // le long de z (x constant)
  [-40.5 - 3, -40.5 + 3, -43.5, 43.5], [-13.5 - 3, -13.5 + 3, -43.5, 43.5], [13.5 - 3, 13.5 + 3, -43.5, 43.5], [40.5 - 3, 40.5 + 3, -43.5, 16.5]
];
const CARREFOURS = [];
[-40.5, -13.5, 13.5, 40.5].forEach(function (x) { [-40.5, -13.5, 13.5, 40.5].forEach(function (z) { if (!(x === 40.5 && z === 40.5)) CARREFOURS.push([x, z]); }); });
[-13.5, 13.5, 40.5].forEach(function (z) { CARREFOURS.push([-40.5, z]); });
const surChaussee = function (x, z, marge) { return CHAUSSEES.some(function (c) { return x > c[0] - marge && x < c[1] + marge && z > c[2] - marge && z < c[3] + marge; }); };

// La géométrie d'une voiture : un profil de côté extrudé (capot, pare-brise, toit, coffre), vitres sombres, roues,
// phares et feux (qui s'allument la nuit)
function geoVoiture(couleur, sorte) {
  const a = new Assemblage(0);
  const L = sorte === 'utilitaire' ? 1.12 : 1;
  const profil = (pts, larg, y0, c, o) => {
    const s = new THREE.Shape(pts.map(function (p) { return new THREE.Vector2(p[0] * L, p[1]); }));
    const g = new THREE.ExtrudeGeometry(s, { depth: larg, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, y0 || 0, -larg / 2);
    a.ajouter(g, new THREE.Matrix4(), c, o); g.dispose();
  };
  if (sorte === 'utilitaire') {
    profil([[-1.6, 0.3], [1.5, 0.3], [1.58, 0.52], [1.5, 0.72], [1.1, 0.8], [0.82, 1.42], [-1.6, 1.46]], 1.42, 0, couleur);
    profil([[0.8, 0.84], [1.06, 0.84], [0.8, 1.36], [0.5, 1.36]], 1.46, 0, '#26303D');
    a.boite(0.05, 0.42, 1.2, 0.86 * L - 0.36, 0.9, 0, '#26303D');
  } else {
    profil([[-1.55, 0.3], [1.5, 0.3], [1.58, 0.5], [1.48, 0.7], [0.74, 0.77], [-1.58, 0.77], [-1.6, 0.44]], 1.42, 0, couleur);
    profil([[0.72, 0.74], [0.22, 1.1], [-0.74, 1.12], [-1.26, 0.76]], 1.3, 0, '#26303D');
    a.boite(0.98, 0.07, 1.34, -0.27, 1.08, 0, couleur);
  }
  [[1.02, 0.66], [1.02, -0.66], [-1.0, 0.66], [-1.0, -0.66]].forEach(function (w) {
    const g = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 12).toNonIndexed(); g.rotateX(Math.PI / 2); g.translate(w[0] * L, 0.3, w[1]);
    a.ajouter(g, new THREE.Matrix4(), '#20242C'); g.dispose();
    const h = new THREE.CylinderGeometry(0.15, 0.15, 0.24, 10).toNonIndexed(); h.rotateX(Math.PI / 2); h.translate(w[0] * L, 0.3, w[1]);
    a.ajouter(h, new THREE.Matrix4(), '#C9CED6'); h.dispose();
  });
  [0.47, -0.47].forEach(function (z) {
    a.boite(0.08, 0.13, 0.3, 1.58 * L, 0.5, z, '#FFF3D6', 0, { e: 2 });
    a.boite(0.08, 0.12, 0.28, -1.64 * L, 0.55, z, '#E0242E', 0, { e: 2 });
  });
  a.boite(0.06, 0.12, 0.7, 1.6 * L, 0.36, 0, '#2A2F38');
  return a.geometrie();
}

export function creerRues(X) {
  const groupe = new THREE.Group(); X.monde.add(groupe);
  const anims = [];
  const r = hasard(13);

  /* ── le sol de la ville : trottoirs, chaussées, marquages ── */
  const a = new Assemblage(0);
  // les lots : une dalle de pierre claire, une bordure plus claire
  LOTS_GRILLE.concat(COLONNE_OUEST).forEach(function (l) {
    a.boite(ILOT, SOL, ILOT, l[0], 0, l[1], P.pierre);
    [[0, ILOT / 2 - 0.14, ILOT, 0.28], [0, -ILOT / 2 + 0.14, ILOT, 0.28], [ILOT / 2 - 0.14, 0, 0.28, ILOT], [-ILOT / 2 + 0.14, 0, 0.28, ILOT]].forEach(function (b) {
      a.boite(b[2], 0.015, b[3], l[0] + b[0], SOL, l[1] + b[1], P.pierreClaire);
    });
  });
  // la parcelle du campus
  const p0 = ESPACE / 2 + 3, p1 = 47.6;
  a.boite(p1 - p0, SOL - 0.02, p1 - p0, (p0 + p1) / 2, 0, (p0 + p1) / 2, '#90C273');
  [[p0, p1, p0, p0 + 0.6], [p0, p0 + 0.6, p0, p1]].forEach(function (b) { a.boite(b[1] - b[0], SOL - 0.01, b[3] - b[2], (b[0] + b[1]) / 2, 0, (b[2] + b[3]) / 2, P.pierre); });
  // la promenade du bord de mer (au-delà des avenues extérieures)
  [[-43.5, 46.6, -46.8, -43.5], [43.5, 46.8, -46.8, 10.5], [-64.5, 17, 43.5, 46.8], [-69.6, -64.5, -33, 37], [-64.5, -43.5, -40.8, -37.5]].forEach(function (p) {
    a.boite(p[1] - p[0], SOL - 0.06, p[3] - p[2], (p[0] + p[1]) / 2, 0, (p[2] + p[3]) / 2, P.dalle);
  });
  // les chaussées
  CHAUSSEES.forEach(function (c) { a.boite(c[1] - c[0], 0.07, c[3] - c[2], (c[0] + c[1]) / 2, 0, (c[2] + c[3]) / 2, P.asphalte); });
  // la ligne du milieu, en tirets ; les passages piétons à chaque carrefour
  CHAUSSEES.forEach(function (c) {
    const leLongDeX = c[1] - c[0] > c[3] - c[2], k = leLongDeX ? (c[2] + c[3]) / 2 : (c[0] + c[1]) / 2;
    const t0 = leLongDeX ? c[0] : c[2], t1 = leLongDeX ? c[1] : c[3];
    for (let t = t0 + 2.2; t < t1 - 1.5; t += 3.6) {
      if (CARREFOURS.some(function (q) { return Math.abs((leLongDeX ? q[0] : q[1]) - t) < 5.2 && Math.abs((leLongDeX ? q[1] : q[0]) - k) < 1; })) continue;
      if (leLongDeX) a.boite(1.5, 0.075, 0.16, t, 0.004, k, P.marquage); else a.boite(0.16, 0.075, 1.5, k, 0.004, t, P.marquage);
    }
  });
  CARREFOURS.forEach(function (q) {
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      const cx = q[0] + d[0] * 4.1, cz = q[1] + d[1] * 4.1;
      if (!surChaussee(cx, cz, -0.5)) return;
      for (let i = -2; i <= 2; i++) {
        if (d[0]) a.boite(0.9, 0.076, 0.55, cx, 0.004, q[1] + i * 1.1, P.zebra);
        else a.boite(0.55, 0.076, 0.9, q[0] + i * 1.1, 0.004, cz, P.zebra);
      }
    });
  });
  // l'allée qui mène du passage du campus à la tour, et son passage piéton
  const diag = Math.PI / 4;
  const allee = function (d0, d1, y) { const m2 = (d0 + d1) / 2; a.boite(1.9, 0.05, Math.abs(d1 - d0) * Math.SQRT2, m2, y, m2, P.pierreClaire, diag); };
  allee(32.5 - 13.8 / Math.SQRT2, p0 + 0.6, SOL - 0.02);
  allee(ESPACE / 2 - 3.1, 7.2, SOL);
  for (let i = -2; i <= 2; i++) a.boite(0.62, 0.078, 4.4, ESPACE / 2 + i * 0.82, 0.006, ESPACE / 2 - i * 0.82, P.zebra, diag);
  const sol = a.maille(X.m.base, false); sol.receiveShadow = true; groupe.add(sol);

  /* ── les lampadaires : un mât fin, une crosse, une tête ; la nuit, une flaque de lumière ── */
  const lampes = [];
  CHAUSSEES.forEach(function (c) {
    const leLongDeX = c[1] - c[0] > c[3] - c[2], k = leLongDeX ? (c[2] + c[3]) / 2 : (c[0] + c[1]) / 2;
    const t0 = leLongDeX ? c[0] : c[2], t1 = leLongDeX ? c[1] : c[3];
    [-1, 1].forEach(function (cote) {
      for (let t = t0 + 4; t < t1 - 3; t += 9) {
        const off = cote * (LARG / 2 + 0.7);
        const x = leLongDeX ? t : k + off, z = leLongDeX ? k + off : t;
        if (surChaussee(x, z, 0.4)) continue;
        if (Math.hypot(x - 32.5, z - 32.5) < 16.2) continue;
        if (lampes.some(function (l) { return Math.hypot(l.x - x, l.z - z) < 4.5; })) continue;
        lampes.push({ x: x, z: z, ry: leLongDeX ? (cote > 0 ? Math.PI : 0) : (cote > 0 ? -Math.PI / 2 : Math.PI / 2) });
      }
    });
  });
  (function () {
    const l = new Assemblage(0);
    l.cylindre(0.13, 0.18, 0, 0, 0, '#5A6270');
    l.cylindre(0.055, 3.6, 0, 0.18, 0, '#6B7482', true);
    l.pente(0.06, 0.06, 0.95, 0, 3.72, 0.42, '#6B7482', 0, 0, 0);
    l.boite(0.34, 0.1, 0.62, 0, 3.62, 0.86, '#4C5462');
    const pied = new THREE.InstancedMesh(l.geometrie(), X.m.base, lampes.length);
    const tete = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.04, 0.5), X.m.lampe, lampes.length);
    const flaque = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), X.m.flaque, lampes.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), e = new THREE.Vector3(6.2, 1, 6.2);
    lampes.forEach(function (p, i) {
      q.setFromAxisAngle(UP, p.ry);
      m.compose(v.set(p.x, SOL, p.z), q, s); pied.setMatrixAt(i, m);
      const tx = p.x + Math.sin(p.ry) * 0.86, tz = p.z + Math.cos(p.ry) * 0.86;
      m.compose(v.set(tx, SOL + 3.6, tz), q, s); tete.setMatrixAt(i, m);
      m.compose(v.set(tx, SOL + 0.03, tz), q, e); flaque.setMatrixAt(i, m);
    });
    pied.castShadow = true; flaque.renderOrder = 2; flaque.frustumCulled = false;
    groupe.add(pied, tete, flaque);
    anims.push(function () { flaque.visible = X.U.uNuit.value > 0.05; });
  })();

  /* ── les voitures : une boucle dans chaque sens, sur les avenues, autour du campus ── */
  function boucleRoute(P, sens) {
    const pts = [], n = P.length, R = 3.4;
    const Q = sens > 0 ? P : P.slice().reverse();
    for (let i = 0; i < n; i++) {
      const a0 = Q[(i + n - 1) % n], b = Q[i], c = Q[(i + 1) % n];
      const l1 = Math.hypot(b[0] - a0[0], b[1] - a0[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const d1 = [(b[0] - a0[0]) / l1, (b[1] - a0[1]) / l1], d2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
      const q0 = [b[0] - d1[0] * R, b[1] - d1[1] * R], q2 = [b[0] + d2[0] * R, b[1] + d2[1] * R];
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; pts.push([u * u * q0[0] + 2 * u * t * b[0] + t * t * q2[0], u * u * q0[1] + 2 * u * t * b[1] + t * t * q2[1]]); }
    }
    // la voie de droite
    const voie = pts.map(function (p, i) {
      const av = pts[(i + pts.length - 1) % pts.length], ap = pts[(i + 1) % pts.length];
      const tx = ap[0] - av[0], tz = ap[1] - av[1], l = Math.hypot(tx, tz) || 1;
      return new THREE.Vector3(p[0] - (tz / l) * 1.45, 0.07, p[1] + (tx / l) * 1.45);
    });
    const cumul = [0];
    for (let i = 1; i <= voie.length; i++) cumul.push(cumul[i - 1] + voie[i - 1].distanceTo(voie[i % voie.length]));
    return { pts: voie, cumul: cumul, total: cumul[voie.length] };
  }
  const BOUCLE = [[-40.5, -40.5], [40.5, -40.5], [40.5, 13.5], [13.5, 13.5], [13.5, 40.5], [-40.5, 40.5]];
  const routes = [boucleRoute(BOUCLE, 1), boucleRoute(BOUCLE, -1)];
  const COULEURS = ['#E9EDF2', '#2B59E8', '#C0392B', '#F2B543', '#1F2A3A', '#8FB7D8', '#FFFFFF', '#3E8E6E', '#D4D9E0', '#E67E22'];
  const voitures = [];
  const geos = [];
  [[0, 5], [1, 4]].forEach(function (rt) {
    const R = routes[rt[0]];
    for (let i = 0; i < rt[1]; i++) {
      const c = COULEURS[(rt[0] * 5 + i * 3) % COULEURS.length], sorte = i === 2 && rt[0] === 0 ? 'utilitaire' : 'berline';
      const g = new THREE.Group();
      const geo = geoVoiture(c, sorte); geos.push(geo);
      const corps = new THREE.Mesh(geo, X.m.allume); corps.castShadow = false; corps.receiveShadow = true; g.add(corps);
      const o = new THREE.Mesh(X.geoOmbre, X.m.ombre); o.scale.set(2.4, 1, 4.0); o.position.y = 0.075; o.renderOrder = 1; g.add(o);
      groupe.add(g);
      voitures.push({ g: g, R: R, s: R.total * i / rt[1] + rt[0] * 11 + r() * 4, i: 0, vitesse: 3.3 + r() * 0.9, frein: 1 });
    }
  });
  // les faisceaux des phares sur la chaussée, la nuit
  const pinceaux = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ map: texturePinceau(), color: '#FFE6B8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }), voitures.length);
  pinceaux.frustumCulled = false; pinceaux.renderOrder = 3; groupe.add(pinceaux);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  function placer(v) {
    const R = v.R, s = ((v.s % R.total) + R.total) % R.total;
    while (R.cumul[v.i + 1] < s) v.i = (v.i + 1) % R.pts.length;
    while (R.cumul[v.i] > s) v.i = (v.i + R.pts.length - 1) % R.pts.length;
    const A = R.pts[v.i], B = R.pts[(v.i + 1) % R.pts.length], k = (s - R.cumul[v.i]) / Math.max(1e-6, R.cumul[v.i + 1] - R.cumul[v.i]);
    v.g.position.lerpVectors(A, B, k);
    const ry = Math.atan2(B.x - A.x, B.z - A.z) - Math.PI / 2;
    let d = ry - v.g.rotation.y; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    v.g.rotation.y += v.init ? d * 0.3 : d; v.init = true;
  }
  voitures.forEach(placer);
  anims.push(function (t, dt) {
    const nuit = X.U.uNuit.value;
    // personne ne rentre dans celui de devant : on ralentit derrière une voiture lente
    voitures.forEach(function (v) {
      let gene = 1;
      voitures.forEach(function (w) {
        if (w === v || w.R !== v.R) return;
        let ecart = w.s - v.s; ecart = ((ecart % v.R.total) + v.R.total) % v.R.total;
        if (ecart < 6.5) gene = Math.min(gene, Math.max(0, (ecart - 3.6) / 2.9));
      });
      v.frein += (gene - v.frein) * Math.min(1, dt * 3);
      if (!X.calme) v.s += v.vitesse * v.frein * dt;
      placer(v);
    });
    pinceaux.visible = nuit > 0.05;
    if (pinceaux.visible) {
      voitures.forEach(function (v, i) {
        const ry = v.g.rotation.y, fx = Math.cos(ry), fz = -Math.sin(ry);
        _m.compose(_v.set(v.g.position.x + fx * 1.7, 0.09, v.g.position.z + fz * 1.7), _q.setFromAxisAngle(UP, ry + Math.PI / 2), _s.set(2.6, 1, 7.5));
        pinceaux.setMatrixAt(i, _m);
      });
      pinceaux.instanceMatrix.needsUpdate = true;
      pinceaux.material.opacity = 0.5 * nuit;
    }
  });

  /* ── quelques voitures garées : sur le quai de la marina, le long de la promenade ── */
  (function () {
    const places = [];
    for (let z = -28; z < 32; z += 3.4) if (Math.abs(z - 2) > 4) places.push([-66.9, z, 0]);
    [[-30, 45.2], [-22, 45.2], [-5, 45.2], [5, 45.2], [-20, -45.2], [-6, -45.2], [8, -45.2], [26, -45.2], [45.2, -24], [45.2, -30]].forEach(function (p) { places.push([p[0], p[1], Math.abs(p[0]) > 44 ? 0 : Math.PI / 2]); });
    const parSorte = {};
    places.forEach(function (p, i) {
      if (r() < 0.35) return;
      const c = COULEURS[Math.floor(r() * COULEURS.length)];
      (parSorte[c] = parSorte[c] || []).push(p);
    });
    Object.keys(parSorte).forEach(function (c) {
      const l = parSorte[c], geo = geoVoiture(c, 'berline'); geos.push(geo);
      const im = new THREE.InstancedMesh(geo, X.m.allume, l.length);
      const om = new THREE.InstancedMesh(X.geoOmbre, X.m.ombre, l.length);
      l.forEach(function (p, i) {
        _m.compose(_v.set(p[0], SOL, p[1]), _q.setFromAxisAngle(UP, p[2]), _s.set(1, 1, 1)); im.setMatrixAt(i, _m);
        _m.compose(_v.set(p[0], SOL + 0.02, p[1]), _q.setFromAxisAngle(UP, p[2]), _s.set(4.0, 1, 2.4)); om.setMatrixAt(i, _m);
      });
      im.receiveShadow = true; om.renderOrder = 1;
      groupe.add(im, om);
    });
  })();

  return {
    groupe: groupe, lampes: lampes, voitures: voitures, surChaussee: surChaussee,
    anime: function (t, dt) { for (let i = 0; i < anims.length; i++) anims[i](t, dt); }
  };
}
