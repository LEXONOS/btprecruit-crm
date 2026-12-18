// La végétation des Antilles, instanciée (un appel de dessin par espèce et par lot) : les cocotiers et leurs palmes qui
// bougent au vent, les arbres ronds, les flamboyants rouges, les buissons, les bananiers. Le vent ne coûte rien : il est
// calculé par la carte graphique, chaque arbre avec sa phase (sa position), et il retombe à rien si l'appareil demande
// moins d'animations.
import { THREE, hasard, P, retoucher } from './outils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const HAUT = new THREE.Vector3(0, 1, 0);

// un petit constructeur de triangles colorés (facettes nettes : le style de la maquette)
class Facettes {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, ca, cb, cc) {
    this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    [ca, cb || ca, cc || ca].forEach((k) => this.c.push(k.r, k.g, k.b));
  }
  quad(a, b, c, d, ca, cb) { this.tri(a, b, c, ca, ca, cb || ca); this.tri(a, c, d, ca, cb || ca, cb || ca); }
  geo(geoExtra) {
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    (geoExtra || []).forEach(function (x) { g = fusion(g, x); });
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
// fusionne deux géométries non indexées qui ont position, normal, color
function fusion(a, b) {
  const g = new THREE.BufferGeometry();
  ['position', 'normal', 'color'].forEach(function (k) {
    const x = a.attributes[k].array, y = b.attributes[k].array, z = new Float32Array(x.length + y.length);
    z.set(x, 0); z.set(y, x.length); g.setAttribute(k, new THREE.BufferAttribute(z, 3));
  });
  return g;
}
function colorer(geo, hex, varie, r) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const n = g.attributes.position.count, cols = new Float32Array(n * 3), base = new THREE.Color(hex);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (r ? (r() - 0.5) * (varie || 0) : 0);
    for (let j = 0; j < 3; j++) { cols[(i + j) * 3] = base.r * k; cols[(i + j) * 3 + 1] = base.g * k; cols[(i + j) * 3 + 2] = base.b * k; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
function place(geo, x, y, z, sx, sy, sz, ry) {
  const g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromAxisAngle(HAUT, ry || 0), _s.set(sx, sy, sz)));
  return g;
}

/* ── le cocotier ── */
function geoCocotier(graine, penche) {
  const r = hasard(graine);
  const f = new Facettes();
  const H = 5.4 + r() * 0.6;
  // le tronc : courbe, effilé, en anneaux plus ou moins clairs
  const N = 6, C = 5, axe = [];
  for (let i = 0; i <= N; i++) { const t = i / N; axe.push(new THREE.Vector3(penche * (t * t) * 1.7, t * H, penche * 0.25 * t)); }
  const cA = new THREE.Color(P.tronc), cB = new THREE.Color(P.troncClair);
  for (let i = 0; i < N; i++) {
    const r0 = 0.24 - 0.09 * (i / N), r1 = 0.24 - 0.09 * ((i + 1) / N);
    const col = i % 2 ? cA : cB;
    for (let k = 0; k < C; k++) {
      const a0 = k / C * Math.PI * 2, a1 = (k + 1) / C * Math.PI * 2;
      const p = (c, rr, a) => new THREE.Vector3(c.x + Math.cos(a) * rr, c.y, c.z + Math.sin(a) * rr);
      f.quad(p(axe[i], r0, a0), p(axe[i + 1], r1, a0), p(axe[i + 1], r1, a1), p(axe[i], r0, a1), col);
    }
  }
  const top = axe[N].clone();
  // les palmes : une nervure qui monte puis retombe, la feuille pliée en V, plus claire au bout
  const NP = 7, S = 5;
  for (let k = 0; k < NP; k++) {
    const az = k / NP * Math.PI * 2 + r() * 0.5;
    const vieille = k % 4 === 3;
    void 0;
    const L = 2.7 + r() * 0.6, monte = vieille ? 0.1 : 0.55 + r() * 0.3, tombe = vieille ? 2.6 : 1.55 + r() * 0.4;
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const cote = new THREE.Vector3().crossVectors(dir, HAUT).normalize();
    const base = new THREE.Color(vieille ? P.palmeJaune : P.palme2), bout = new THREE.Color(vieille ? '#B8B46A' : P.palme).lerp(new THREE.Color('#8CCB74'), 0.35);
    let prec = null;
    for (let i = 0; i <= S; i++) {
      const s = i / S;
      const c = top.clone().addScaledVector(dir, L * s).add(_v.set(0, monte * Math.sin(Math.PI * s * 0.85) - tombe * s * s, 0));
      const w = 0.62 * Math.pow(Math.sin(Math.PI * Math.min(0.999, s * 0.92 + 0.04)), 0.7);
      const pli = 0.2 * w;
      const g = c.clone().addScaledVector(cote, w).add(_v.set(0, -pli, 0)), d = c.clone().addScaledVector(cote, -w).add(_v.set(0, -pli, 0));
      const col = base.clone().lerp(bout, s);
      if (prec) { f.quad(prec.g, g, c, prec.c, prec.col, col); f.quad(prec.c, c, d, prec.d, prec.col, col); }
      prec = { c: c, g: g, d: d, col: col };
    }
  }
  // les noix de coco
  const extra = [];
  const coco = new THREE.IcosahedronGeometry(0.17, 0);
  for (let k = 0; k < 2; k++) { const a = k * 2.9 + r(); extra.push(colorer(place(coco, top.x + Math.cos(a) * 0.22, top.y - 0.22, top.z + Math.sin(a) * 0.22, 1, 1.1, 1), k ? '#6B8B3C' : '#7A5B3A')); }
  return f.geo(extra);
}

/* ── l'arbre rond, le flamboyant, le buisson, le bananier ── */
function geoArbre(graine, sorte) {
  const r = hasard(graine);
  const parts = [];
  const flamb = sorte === 'flamboyant';
  const H = flamb ? 2.3 : 1.7;
  const tronc = new THREE.CylinderGeometry(flamb ? 0.13 : 0.15, flamb ? 0.22 : 0.2, H, 6, 1).toNonIndexed(); tronc.translate(0, H / 2, 0);
  parts.push(colorer(tronc, P.tronc));
  if (flamb) {
    // le parasol rouge du flamboyant : large et plat, quelques touffes vertes
    const blob = new THREE.IcosahedronGeometry(1, 1);
    [[0, 0, 0, 1.55, 0.55], [0.9, 0.15, 0.4, 1.0, 0.45], [-0.85, 0.1, -0.35, 1.05, 0.42], [0.2, 0.25, -0.95, 0.95, 0.4], [-0.3, 0.2, 0.9, 0.9, 0.4]].forEach(function (b, i) {
      parts.push(colorer(place(blob, b[0], H + 0.35 + b[1], b[2], b[3] * 1.25, b[4] * 1.4, b[3] * 1.25, r() * 6), i === 3 ? '#5C9C55' : i % 2 ? P.flamboyant2 : P.flamboyant, 0.16, r));
    });
  } else {
    const blob = new THREE.IcosahedronGeometry(1, 1);
    [[0, 0.95, 0, 1.25], [0.55, 0.55, 0.3, 0.9], [-0.5, 0.6, -0.25, 0.95], [0.1, 1.55, -0.1, 0.8]].forEach(function (b, i) {
      parts.push(colorer(place(blob, b[0], H + b[1], b[2], b[3], b[3] * 0.95, b[3], r() * 6), i % 2 ? P.feuille : P.feuille3, 0.14, r));
    });
  }
  let g = parts[0];
  for (let i = 1; i < parts.length; i++) g = fusion(g, parts[i]);
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
function geoForet(graine) {
  const r = hasard(graine);
  const tronc = new THREE.CylinderGeometry(0.11, 0.17, 1.7, 5, 1, true).toNonIndexed(); tronc.translate(0, 0.85, 0);
  let g = colorer(tronc, P.tronc);
  const blob = new THREE.IcosahedronGeometry(1, 0);
  [[0, 2.55, 0, 1.25], [0.55, 2.15, 0.3, 0.9], [-0.5, 2.2, -0.25, 0.95], [0.05, 3.1, -0.1, 0.78]].forEach(function (b, i) {
    g = fusion(g, colorer(place(blob, b[0], b[1], b[2], b[3], b[3] * 0.95, b[3], r() * 6), i % 2 ? P.feuille : P.feuille3, 0.14, r));
  });
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
function geoBuisson(graine) {
  const r = hasard(graine), blob = new THREE.IcosahedronGeometry(1, 1);
  let g = null;
  [[0, 0.45, 0, 0.62], [0.42, 0.35, 0.2, 0.45], [-0.38, 0.36, -0.15, 0.48]].forEach(function (b, i) {
    const x = colorer(place(blob, b[0], b[1], b[2], b[3], b[3] * 0.85, b[3], r() * 6), i % 2 ? P.haie : P.feuille3, 0.12, r);
    g = g ? fusion(g, x) : x;
  });
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
function geoBananier(graine) {
  const r = hasard(graine), f = new Facettes();
  const H = 1.9, cT = new THREE.Color('#7FA35A');
  // le stipe
  for (let k = 0; k < 5; k++) { const a0 = k / 5 * Math.PI * 2, a1 = (k + 1) / 5 * Math.PI * 2; f.quad(new THREE.Vector3(Math.cos(a0) * 0.16, 0, Math.sin(a0) * 0.16), new THREE.Vector3(Math.cos(a0) * 0.11, H, Math.sin(a0) * 0.11), new THREE.Vector3(Math.cos(a1) * 0.11, H, Math.sin(a1) * 0.11), new THREE.Vector3(Math.cos(a1) * 0.16, 0, Math.sin(a1) * 0.16), cT); }
  // les grandes feuilles
  for (let k = 0; k < 6; k++) {
    const az = k / 6 * Math.PI * 2 + r() * 0.4, dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az)), cote = new THREE.Vector3().crossVectors(dir, HAUT).normalize();
    const base = new THREE.Vector3(0, H, 0), col = new THREE.Color(k % 3 ? '#5DAA5E' : '#79BE66');
    let prec = null;
    for (let i = 0; i <= 5; i++) {
      const s = i / 5, c = base.clone().addScaledVector(dir, 1.6 * s).add(_v.set(0, 0.9 * Math.sin(Math.PI * s * 0.6) - 0.5 * s * s, 0));
      const w = 0.42 * Math.sin(Math.PI * Math.min(0.98, s * 0.95 + 0.03));
      const g = c.clone().addScaledVector(cote, w), d = c.clone().addScaledVector(cote, -w);
      if (prec) f.quad(prec.g, g, d, prec.d, col);
      prec = { g: g, d: d };
    }
  }
  return f.geo();
}

// le vent, dans la carte graphique : plus on monte, plus ça bouge ; chaque arbre a sa phase
function materiauVent(U, souple) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide, flatShading: true, envMapIntensity: 0.5 });
  return retoucher(m, { uTemps: U.uTemps, uVent: U.uVent }, function (s) {
    s.vertexShader = 'uniform float uTemps;\nuniform float uVent;\n' + s.vertexShader.replace('#include <begin_vertex>', [
      '#include <begin_vertex>',
      'float hV = max(position.y - ' + (souple ? '2.2' : '1.2') + ', 0.0);',
      'vec2 ipV = vec2(0.0);',
      '#ifdef USE_INSTANCING',
      'ipV = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);',
      '#endif',
      'float phV = ipV.x * 0.37 + ipV.y * 0.23;',
      'float rV = length(position.xz);',
      'transformed.x += uVent * (sin(uTemps * 1.05 + phV) * 0.014 * hV * hV + sin(uTemps * 3.1 + phV * 2.0 + rV * 2.3) * 0.022 * rV * hV * ' + (souple ? '0.5' : '0.15') + ');',
      'transformed.z += uVent * (cos(uTemps * 0.83 + phV * 1.3) * 0.011 * hV * hV);',
      'transformed.y += uVent * sin(uTemps * 2.6 + phV * 1.7 + rV * 1.9) * 0.03 * rV * ' + (souple ? '1.0' : '0.2') + ';'
    ].join('\n'));
  }, 'vent:' + (souple ? 'souple' : 'raide'));
}

export function creerPlanteur(U) {
  const matPalme = materiauVent(U, true), matArbre = materiauVent(U, false);
  const GEOS = {
    cocotier: [geoCocotier(3, 0.55), geoCocotier(11, 0.95), geoCocotier(29, 0.25)],
    arbre: [geoArbre(5, 'rond'), geoArbre(17, 'rond')],
    foret: [geoForet(5), geoForet(17), geoForet(29)],
    flamboyant: [geoArbre(7, 'flamboyant')],
    buisson: [geoBuisson(9), geoBuisson(21)],
    bananier: [geoBananier(13)]
  };
  Object.keys(GEOS).forEach(function (k) { GEOS[k].forEach(function (g) { g.userData.partage = true; }); });
  // liste : [{ x, y, z, s (échelle), ry (sinon au hasard), teinte (facultative) }]
  function planter(sorte, liste, groupe, graine) {
    if (!liste.length) return [];
    const r = hasard(graine || 77);
    const geos = GEOS[sorte], parGeo = geos.map(function () { return []; });
    liste.forEach(function (a, i) { parGeo[a.v != null ? a.v % geos.length : i % geos.length].push(a); });
    const mats = sorte === 'cocotier' || sorte === 'bananier' ? matPalme : matArbre;
    const out = [];
    parGeo.forEach(function (l, k) {
      if (!l.length) return;
      const im = new THREE.InstancedMesh(geos[k], mats, l.length);
      im.castShadow = true; im.receiveShadow = true;
      l.forEach(function (a, i) {
        const s = a.s || 1;
        _m.compose(_v.set(a.x, a.y || 0, a.z), _q.setFromAxisAngle(HAUT, a.ry != null ? a.ry : r() * Math.PI * 2), _s.set(s * (a.sx || 1), s * (a.sy || 1), s * (a.sx || 1)));
        im.setMatrixAt(i, _m);
        if (a.teinte) im.setColorAt(i, _c.set(a.teinte)); else if (sorte !== 'cocotier') im.setColorAt(i, _c.setScalar(0.9 + r() * 0.18));
      });
      im.computeBoundingSphere();
      groupe.add(im); out.push(im);
    });
    return out;
  }
  return {
    planter: planter,
    materiaux: [matPalme, matArbre],
    nuit: function (k) { const c = new THREE.Color('#ffffff').lerp(new THREE.Color('#41507A'), k); matPalme.color.copy(c); matArbre.color.copy(c); }
  };
}
