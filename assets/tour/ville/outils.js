// Les outils de la ville : les mesures communes, la palette, l'assembleur (des pièces simples fusionnées en un seul
// maillage coloré par sommet, peu d'appels de dessin), une ombre douce au pied de chaque pièce posée (la maquette
// repose vraiment), les textures dessinées une fois, le bruit qui donne du naturel aux côtes et aux strates.
import * as THREE from '../../vendor/three-0.170.0.module.min.js';
export { THREE };

export const UP = new THREE.Vector3(0, 1, 0);
export const RAD = Math.PI / 180;
export const ESPACE = 27;                 // d'un îlot à l'autre
export const ILOT = 21;                   // taille d'un îlot
export const DEMI = 50;                   // la ville tient dans 100 × 100 (plus la colonne de l'ouest)
export const SOL = 0.32;                  // dessus des îlots et des pelouses
export const PLANCHER = SOL + 0.45;       // dessus des planchers (campus, pièces)
export const PARC = SOL + 0.04;           // dessus des allées
export const MER = -1.0;                  // le niveau de la mer
// La maquette : un bloc taillé dans l'île, la mer et la roche visibles sur la coupe (on ne voit jamais que les faces
// +x et +z : la caméra tourne entre 8° et 82°)
export const BLOC = { x0: -80, x1: 86, z0: -68, z1: 60.5, bas: -13.5, fond: -6.4 };

// La palette : le blanc chaud de la pierre et du béton, le bleu des vitres, le vert des Antilles, le sable, le lagon
export const P = {
  pierre: '#E5DED1', pierre2: '#D9D0C0', pierreClaire: '#F1ECE2', bordure: '#D6CCBA', dalle: '#EAE4D8',
  asphalte: '#5A6172', asphalteBord: '#4F5666', marquage: '#F3EFE6', zebra: '#F1EEE7',
  pelouse: '#97C77B', pelouse2: '#87BB6C', pelouse3: '#A7D18B', haie: '#5E9F5C',
  sable: '#F1E2C2', sable2: '#E9D5AE', sableMouille: '#D9C092',
  beton: '#F2EFE9', blanc: '#FAF8F4', mur: '#EEEAE3', murOmbre: '#E3DED5', creme: '#F5EDDF',
  bois: '#BF8E61', boisClair: '#D9B58A', boisFonce: '#8E6443', parquet: '#E1C7A2', parquet2: '#D6B88F',
  menuiserie: '#2B3240', metal: '#B9C1CC', metalFonce: '#6F7886', ardoise: '#3B4252',
  vitre: '#BBD3EA', vitreFonce: '#5E7894', ecran: '#2A3240',
  feuille: '#4E9C66', feuille2: '#3F8A58', feuille3: '#69B57A', palme: '#4FA066', palme2: '#3C8A55', palmeJaune: '#8DBA5A',
  tronc: '#A07C5A', troncClair: '#BE9A74', flamboyant: '#E5553A', flamboyant2: '#F0783E', fleur: '#F4A7C3',
  roche: '#7B7068', roche2: '#5F5651', terre: '#B48A60', argile: '#C9A06D', basalte: '#4A4340',
  pot: '#E4DDD1', plante: '#5FA76F', chaise: '#DCD5CA', pied: '#A9B1BC', bureau: '#FFFFFF', tapis: '#EDE6DA'
};

/* ── l'assembleur ── */
const BOITE = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const CYL = new THREE.CylinderGeometry(1, 1, 1, 18).toNonIndexed();
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8).toNonIndexed();
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6).toNonIndexed();
const DISQUE = new THREE.CylinderGeometry(1, 1, 1, 64).toNonIndexed();
const SPH = new THREE.IcosahedronGeometry(1, 2);
const SPH1 = new THREE.IcosahedronGeometry(1, 1);
const CONE = new THREE.ConeGeometry(1, 1, 16).toNonIndexed();
const CONE6 = new THREE.ConeGeometry(1, 1, 6).toNonIndexed();
export const GEO = { BOITE, CYL, CYL8, CYL6, DISQUE, SPH, SPH1, CONE, CONE6 };
export const IDENT = new THREE.Matrix4();
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color(), _nm = new THREE.Matrix3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _pos = new THREE.Vector3(), _ech = new THREE.Vector3();

export class Assemblage {
  // ao : l'ombre douce au pied de chaque pièce (0 : aucune)
  constructor(ao) { this.p = []; this.n = []; this.c = []; this.e = null; this.ao = ao == null ? 0.22 : ao; }
  // o : { h : hauteur de la pièce dans le monde (pour l'ombre au pied), e : lumière la nuit (0..1), haut : la couleur
  //       multipliée en haut de la pièce (un dégradé doux), ao : force de l'ombre au pied pour cette pièce }
  ajouter(geo, m, couleur, o) {
    o = o || {};
    if (geo.index) geo = geo.toNonIndexed();
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color;
    _nm.getNormalMatrix(m);
    if (couleur != null) _c.set(couleur);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const y0 = geo.boundingBox.min.y, dy = Math.max(1e-6, geo.boundingBox.max.y - y0);
    const h = o.h != null ? o.h : 0, ao = (o.ao != null ? o.ao : this.ao) * Math.min(1, h / 1.1);
    const haut = o.haut != null ? o.haut : 1;
    const e = o.e || 0;
    if (e && !this.e) this.e = new Array(this.p.length / 3).fill(0);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      const f = (_v.y - y0) / dy;                       // 0 au pied de la pièce, 1 en haut
      _v.applyMatrix4(m); this.p.push(_v.x, _v.y, _v.z);
      _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize(); this.n.push(_n.x, _n.y, _n.z);
      let k = 1;
      if (ao > 0) k *= 1 - ao * Math.exp(-(f * h) / 0.45);
      if (haut !== 1) k *= 1 + (haut - 1) * f;
      if (col) { this.c.push(col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
      else this.c.push(_c.r * k, _c.g * k, _c.b * k);
      if (this.e) this.e.push(e);
    }
    return this;
  }
  // une pièce posée : (x, z) au centre, y = bas, tournée de ry autour de la verticale
  boite(w, h, d, x, y, z, couleur, ry, o) {
    const m = new THREE.Matrix4().compose(_pos.set(x, y + h / 2, z), _q.setFromAxisAngle(UP, ry || 0), _ech.set(w, h, d));
    return this.ajouter(BOITE, m, couleur, Object.assign({ h: h }, o));
  }
  // une boîte centrée, penchée (auvents, toits, rampes)
  pente(w, h, d, x, y, z, couleur, rx, ry, rz, o) {
    const m = new THREE.Matrix4().compose(_pos.set(x, y, z), _q.setFromEuler(_e.set(rx || 0, ry || 0, rz || 0, 'YXZ')), _ech.set(w, h, d));
    return this.ajouter(BOITE, m, couleur, Object.assign({ ao: 0 }, o));
  }
  cylindre(r, h, x, y, z, couleur, fin, o) {
    const g = fin === 6 ? CYL6 : fin ? CYL8 : CYL;
    return this.ajouter(g, new THREE.Matrix4().compose(_pos.set(x, y + h / 2, z), _q.identity(), _ech.set(r, h, r)), couleur, Object.assign({ h: h }, o));
  }
  // un cylindre d'un point à un autre (poteaux penchés, câbles, haubans)
  tige(a, b, r, couleur, fin, o) {
    const d = _v.copy(b).sub(a), l = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _ech.set(r, l, r));
    return this.ajouter(fin === 6 ? CYL6 : fin ? CYL8 : CYL, m, couleur, Object.assign({ ao: 0 }, o));
  }
  disque(r, h, x, y, z, couleur, o) { return this.ajouter(DISQUE, new THREE.Matrix4().compose(_pos.set(x, y + h / 2, z), _q.identity(), _ech.set(r, h, r)), couleur, Object.assign({ ao: 0 }, o)); }
  boule(r, x, y, z, couleur, sy, grossier, o) { return this.ajouter(grossier ? SPH1 : SPH, new THREE.Matrix4().compose(_pos.set(x, y, z), _q.identity(), _ech.set(r, r * (sy || 1), r)), couleur, Object.assign({ ao: 0 }, o)); }
  cone(r, h, x, y, z, couleur, fin, o) { return this.ajouter(fin ? CONE6 : CONE, new THREE.Matrix4().compose(_pos.set(x, y + h / 2, z), _q.identity(), _ech.set(r, h, r)), couleur, Object.assign({ ao: 0 }, o)); }
  // un morceau d'anneau (centre 0,0), de l'angle f0 à f1 en degrés (0° = +x, 90° = +z), du rayon r1 à r2
  anneau(r1, r2, f0, f1, y, h, couleur, o) {
    const s = new THREE.Shape();
    if (f1 - f0 >= 359.9) {
      s.absarc(0, 0, r2, 0, Math.PI * 2, false);
      const trou = new THREE.Path(); trou.absarc(0, 0, r1, 0, Math.PI * 2, true); s.holes.push(trou);
    } else {
      const n = Math.max(2, Math.ceil((f1 - f0) / 3));
      for (let i = 0; i <= n; i++) { const f = (f0 + (f1 - f0) * i / n) * RAD; if (i) s.lineTo(r2 * Math.cos(f), -r2 * Math.sin(f)); else s.moveTo(r2 * Math.cos(f), -r2 * Math.sin(f)); }
      for (let i = n; i >= 0; i--) { const f = (f0 + (f1 - f0) * i / n) * RAD; s.lineTo(r1 * Math.cos(f), -r1 * Math.sin(f)); }
    }
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2); geo.translate(0, y, 0);
    this.ajouter(geo, IDENT, couleur, Object.assign({ ao: 0 }, o)); geo.dispose();
    return this;
  }
  // une forme plane extrudée vers le haut (plan au sol en x, z)
  extrusion(points, y, h, couleur, o) {
    const s = new THREE.Shape(points.map(function (p) { return new THREE.Vector2(p[0], -p[1]); }));
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2); geo.translate(0, y, 0);
    this.ajouter(geo, IDENT, couleur, Object.assign({ h: h }, o)); geo.dispose();
    return this;
  }
  geometrie() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.e) g.setAttribute('emission', new THREE.Float32BufferAttribute(this.e, 1));
    g.computeBoundingSphere();
    return g;
  }
  maille(materiau, ombre) {
    const m = new THREE.Mesh(this.geometrie(), materiau);
    m.castShadow = ombre !== false; m.receiveShadow = true;
    return m;
  }
  vide() { return !this.p.length; }
}

/* ── les toiles : des textures dessinées une fois ── */
export function toile(w, h, dessin) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  dessin(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const rond = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
// l'ombre douce au sol sous un bâtiment, un agent, une voiture
export const textureOmbre = () => toile(128, 128, (g) => { const d = g.createRadialGradient(64, 64, 6, 64, 64, 64); d.addColorStop(0, 'rgba(18,30,48,0.42)'); d.addColorStop(0.5, 'rgba(18,30,48,0.16)'); d.addColorStop(1, 'rgba(18,30,48,0)'); g.fillStyle = d; g.fillRect(0, 0, 128, 128); });
export const texturePoint = (c) => toile(64, 64, (g) => { const d = g.createRadialGradient(32, 32, 0, 32, 32, 32); d.addColorStop(0, c); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, 0, 64, 64); });
export const textureHalo = () => toile(64, 64, (g) => { const d = g.createRadialGradient(32, 32, 0, 32, 32, 32); d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.25, 'rgba(255,255,255,0.55)'); d.addColorStop(0.6, 'rgba(255,255,255,0.12)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, 0, 64, 64); });
// le cône de lumière d'un phare de voiture sur la chaussée (s'élargit et s'éteint en s'éloignant)
export const texturePinceau = () => toile(64, 128, (g) => {
  for (let y = 0; y < 128; y++) {
    const k = y / 127, l = 6 + k * 26, a = Math.pow(1 - k, 1.6) * 0.95;
    const d = g.createLinearGradient(32 - l, 0, 32 + l, 0);
    d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(0.5, 'rgba(255,255,255,' + a.toFixed(3) + ')'); d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d; g.fillRect(0, y, 64, 1);
  }
});
export const textureEnveloppe = (c) => toile(96, 72, (g) => {
  g.shadowColor = 'rgba(20,36,72,.28)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
  rond(g, 10, 10, 76, 50, 8); g.fillStyle = '#FFFFFF'; g.fill(); g.shadowColor = 'transparent';
  g.lineWidth = 4.5; g.strokeStyle = c; rond(g, 10, 10, 76, 50, 8); g.stroke();
  g.lineJoin = 'round'; g.beginPath(); g.moveTo(14, 15); g.lineTo(48, 41); g.lineTo(82, 15); g.stroke();
});
// la bulle « … » de quelqu'un qui parle : trois images, le point fort avance
export const textureBulle = (k) => toile(96, 72, (g) => {
  g.shadowColor = 'rgba(20,36,72,.22)'; g.shadowBlur = 7; g.shadowOffsetY = 2;
  rond(g, 8, 8, 80, 44, 20); g.fillStyle = '#FFFFFF'; g.fill();
  g.beginPath(); g.moveTo(36, 50); g.lineTo(46, 64); g.lineTo(52, 50); g.closePath(); g.fill(); g.shadowColor = 'transparent';
  [30, 48, 66].forEach((x, i) => { g.fillStyle = i === k ? '#2B59E8' : '#A9B6CC'; g.beginPath(); g.arc(x, 30, 5.5, 0, Math.PI * 2); g.fill(); });
});
// une enseigne lumineuse : lettres claires sur fond sombre (ou l'inverse)
export const textureEnseigne = (texte, o) => {
  o = o || {};
  const W = o.w || 1024, H = o.h || 128;
  return toile(W, H, (g) => {
    if (o.fond !== false) { rond(g, 4, 4, W - 8, H - 8, Math.min(22, H / 4)); g.fillStyle = o.fond || '#141A26'; g.fill(); }
    g.fillStyle = o.encre || '#FFE9C7'; g.font = (o.poids || 700) + ' ' + Math.round(H * (o.taille || 0.52)) + 'px Geist, Inter, "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (g.letterSpacing !== undefined) g.letterSpacing = (o.espace != null ? o.espace : Math.round(H * 0.12)) + 'px';
    g.fillText(texte, W / 2, H / 2 + H * 0.04);
  });
};
// un écran : un dégradé et un triangle de lecture, ou une image de travail
export const textureEcranGeant = (c1, c2) => toile(256, 144, (g) => {
  const d = g.createLinearGradient(0, 0, 256, 144); d.addColorStop(0, c1); d.addColorStop(1, c2); g.fillStyle = d; g.fillRect(0, 0, 256, 144);
  g.fillStyle = 'rgba(255,255,255,.18)'; for (let i = 0; i < 5; i++) g.fillRect(18 + i * 46, 108, 34, 18);
  g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.moveTo(114, 46); g.lineTo(150, 66); g.lineTo(114, 86); g.closePath(); g.fill();
});

/* ── les courbes, le hasard, le bruit ── */
export const easeOutBack = (x) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
export const easeInOut = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
export const hasard = (graine) => { let s = Math.floor(graine) % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; };
export const borne = THREE.MathUtils.clamp;
export const lisse = (a, b, x) => { const t = borne((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const melange = (a, b, k) => a + (b - a) * k;
export const ecartAngle = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
export const cap = (de, vers) => Math.atan2(vers.x - de.x, vers.z - de.z);
// un bruit de valeur lissé, déterministe (pour les côtes, les strates, les couleurs du sol)
function hash2(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
export function bruit(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, z, n) { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < (n || 4); i++) { s += a * bruit(x * f, z * f); t += a; a *= 0.5; f *= 2.03; } return s / t; }
// distance signée à un rectangle aux coins arrondis (négative dedans)
export function sdRect(x, z, cx, cz, hx, hz, r) {
  const qx = Math.abs(x - cx) - hx + r, qz = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
// une couleur THREE à partir d'un hexadécimal, éclaircie (k > 0) ou assombrie (k < 0)
export function nuance(hex, k) { const c = new THREE.Color(hex); return k >= 0 ? c.lerp(new THREE.Color('#ffffff'), k) : c.multiplyScalar(1 + k); }
export const hexDe = (c) => '#' + c.getHexString();

// injecte du code dans un matériau standard (temps, nuit) sans toucher au reste de son rendu
// (cle : ce qui distingue le programme, quand le même code reçoit des réglages différents)
export function retoucher(materiau, uniforms, f, cle) {
  materiau.onBeforeCompile = function (s) { Object.assign(s.uniforms, uniforms); f(s); };
  const k = cle || f.toString();
  materiau.customProgramCacheKey = function () { return k; };
  return materiau;
}
