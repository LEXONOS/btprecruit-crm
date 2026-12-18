// L'île : une maquette taillée dans un bloc. La ville sur sa grande île, ses plages, le lagon turquoise qui fonce au
// large, et sur la coupe du bloc la mer vue de côté (claire en haut, bleu profond en bas) posée sur le sable, l'argile
// et la roche volcanique. Au fond, le volcan couvert de forêt fume doucement ; à gauche, le phare sur son rocher ; à
// l'ouest, la marina et ses pontons ; à droite, l'îlot de la Bourse. Des voiliers et des vedettes tournent au large,
// des mouettes planent le jour, le phare balaie la nuit.
import { THREE, MER, BLOC, SOL, P, lisse, borne, fbm, bruit, sdRect, hasard, retoucher, textureHalo, Assemblage, UP } from './outils.js';

// La côte (là où la mer touche la terre)
export const ILE = {
  x0: -69.5, x1: 52.5, z0: -52.5, z1: 52.5, r: 8,                 // la grande île
  bourse: { x: 69, z: 13.5, d: 11, r: 4.5 },                        // l'îlot de la Bourse (demi-côté à la ligne d'eau)
  phare: { x: -75.5, z: 55.2, r: 4.2 },                             // le rocher du phare
  volcan: { x: -63, z: -57.5, r: 19.5, h: 19 },                         // le volcan, au fond
  quai: { x: -69.6, za: -33, zb: 37 }                               // le quai de la marina (côte ouest)
};
const PLAGE = 3.2;
// Ce qui doit rester plat : la ville, sa colonne de l'ouest, l'îlot de la Bourse
const VILLE = [[-43.5, 52, -43.5, 52], [-69.6, -43.5, -38.5, 44], [57.5, 80.5, 2, 25]];
function distVille(x, z) {
  let d = 1e9;
  VILLE.forEach(function (r) { const dx = Math.max(r[0] - x, 0, x - r[1]), dz = Math.max(r[2] - z, 0, z - r[3]); d = Math.min(d, Math.hypot(dx, dz)); });
  return d;
}
const V = ILE.volcan;
export function distCote(x, z) {
  let d = sdRect(x, z, (ILE.x0 + ILE.x1) / 2, (ILE.z0 + ILE.z1) / 2, (ILE.x1 - ILE.x0) / 2, (ILE.z1 - ILE.z0) / 2, ILE.r);
  d = Math.min(d, Math.hypot(x - V.x, z - V.z) - V.r);
  d = Math.min(d, sdRect(x, z, ILE.bourse.x, ILE.bourse.z, ILE.bourse.d, ILE.bourse.d, ILE.bourse.r));
  d = Math.min(d, Math.hypot(x - ILE.phare.x, z - ILE.phare.z) - ILE.phare.r);
  // une côte naturelle, plus calme près de la ville
  const calmeV = lisse(0, 9, distVille(x, z) + 6);
  d += fbm(x * 0.055 + 3.1, z * 0.055 - 1.7, 3) * (0.6 + 1.6 * calmeV);
  return d;
}
function poidsQuai(x, z) { return lisse(-63.5, -66.5, x) * lisse(ILE.quai.za - 4, ILE.quai.za, z) * lisse(ILE.quai.zb + 4, ILE.quai.zb, z); }
function cone(x, z) {
  const r = Math.hypot(x - V.x, z - V.z);
  if (r >= V.r) return 0;
  const k = 1 - r / V.r, an = Math.atan2(z - V.z, x - V.x);
  let h = V.h * Math.pow(k, 1.18);
  // des ravines qui descendent du sommet, une crête, un peu de désordre
  h *= 1 - 0.16 * Math.pow(Math.abs(Math.sin(an * 4.5 + fbm(x * 0.08, z * 0.08, 2) * 2.2)), 3) * Math.min(1, (1 - k) * 2.2);
  h += 0.9 * fbm(x * 0.24 + 7, z * 0.24, 3) * k;
  if (r < 3.8) h -= Math.pow((3.8 - r) / 3.8, 1.4) * 4.2;                  // le cratère
  return h * lisse(0.5, 7, distVille(x, z));
}
export function hauteur(x, z) {
  const d = distCote(x, z);
  let y;
  if (d <= -PLAGE) y = 0;
  else if (d <= 0) y = MER * Math.pow((d + PLAGE) / PLAGE, 1.5);
  else y = MER - (MER - BLOC.fond) * Math.pow(lisse(0, 11, d), 0.8) + fbm(x * 0.09, z * 0.09, 2) * 0.45 * lisse(1, 6, d);
  // le quai de la marina : la terre jusqu'au mur, puis de l'eau profonde
  const wq = poidsQuai(x, z);
  if (wq > 0) { const yq = x >= ILE.quai.x ? 0 : -3.3 - 2.6 * lisse(0, 9, ILE.quai.x - x); y = y * (1 - wq) + yq * wq; }
  y += cone(x, z);
  return y;
}

// le sable, l'herbe, la forêt du volcan, les fonds
const CL = {
  herbe: new THREE.Color(P.pelouse), herbe2: new THREE.Color(P.pelouse2), foret: new THREE.Color('#5E9A55'), foret2: new THREE.Color('#4A8049'),
  roche: new THREE.Color('#8E8276'), cratere: new THREE.Color('#5E534B'), prairie: new THREE.Color('#8DB56A'), soufre: new THREE.Color('#D8C35E'), sable: new THREE.Color(P.sable), sableM: new THREE.Color('#DCC59A'),
  sableNoir: new THREE.Color('#8A8178'), fond: new THREE.Color('#E6D6B2'), fond2: new THREE.Color('#C9B791'), herbier: new THREE.Color('#86A27F'),
  pierre: new THREE.Color('#D7CFC1'), quaiFond: new THREE.Color('#8E8F88')
};
function couleurSol(x, z, y, sortie) {
  const d = distCote(x, z), rv = Math.hypot(x - V.x, z - V.z), n = bruit(x * 0.35, z * 0.35), wq = poidsQuai(x, z);
  if (wq > 0.5 && x >= ILE.quai.x - 0.2) return sortie.copy(CL.pierre);
  if (wq > 0.5) return sortie.copy(CL.quaiFond);
  if (y > 0.3) {
    const k = borne(y / V.h, 0, 1);
    sortie.copy(CL.foret).lerp(CL.foret2, borne(0.5 + n * 0.5, 0, 1));
    if (k > 0.5) sortie.lerp(CL.prairie, lisse(0.5, 0.62, k));
    if (k > 0.68) sortie.lerp(CL.roche, lisse(0.68, 0.82, k + n * 0.04));
    if (rv < 5.2) sortie.lerp(CL.cratere, lisse(5.2, 3.6, rv));
    if (rv < 6 && rv > 3.4 && bruit(x * 0.6, z * 0.6) > 0.35) sortie.lerp(CL.soufre, 0.55);
    return sortie;
  }
  if (d < -PLAGE + 0.3) return sortie.copy(CL.herbe).lerp(CL.herbe2, borne(0.5 + 0.5 * n, 0, 1));
  const noir = lisse(V.r + 6, V.r - 1, rv);
  if (d <= 0) { sortie.copy(CL.sable).lerp(CL.sableM, lisse(-1.2, 0, d)); return sortie.lerp(CL.sableNoir, noir); }
  sortie.copy(CL.fond).lerp(CL.fond2, lisse(1, 9, d));
  const h = fbm(x * 0.07 + 11, z * 0.07 - 4, 3);
  if (h > 0.12 && d > 2.5) sortie.lerp(CL.herbier, lisse(0.12, 0.3, h) * 0.75);
  return sortie.lerp(CL.sableNoir, noir * 0.6);
}

// des caustiques : la lumière du soleil qui danse au fond du lagon
const GLSL_CAUSTIQUE = `
float caustique(vec2 p, float t) {
  vec2 a = p + vec2(sin(p.y * 0.83 + t * 0.61), cos(p.x * 0.71 - t * 0.53)) * 1.15;
  float v = sin(a.x * 1.9 + t * 0.9) * sin(a.y * 1.73 - t * 0.77);
  vec2 b = p * 1.63 + vec2(cos(p.y * 1.13 - t * 0.43), sin(p.x * 0.92 + t * 0.71)) * 1.05;
  float w = sin(b.x * 1.31 - t * 0.59) * sin(b.y * 1.52 + t * 0.94);
  float c = 1.0 - abs(v + w) * 0.62;
  return pow(clamp(c, 0.0, 1.0), 7.0);
}`;

export function creerIle(X) {
  const groupe = new THREE.Group(); X.monde.add(groupe);
  const U = X.U;
  const B = BLOC, LX = B.x1 - B.x0, LZ = B.z1 - B.z0;
  const NX = Math.round(LX), NZ = Math.round(LZ);
  const anims = [];

  /* ── le relief : un maillage d'une unité, coloré par sommet ── */
  const nv = (NX + 1) * (NZ + 1);
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), prof = new Uint8Array(nv), carte = new Uint8Array(nv * 4);
  const c = new THREE.Color();
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
    const x = B.x0 + LX * i / NX, z = B.z0 + LZ * j / NZ, k = j * (NX + 1) + i;
    const y = hauteur(x, z);
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    couleurSol(x, z, y, c); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    prof[k] = Math.round(borne((MER - y) / 8, 0, 1) * 255);
    const dC = distCote(x, z), rv = Math.hypot(x - V.x, z - V.z), hb = fbm(x * 0.07 + 11, z * 0.07 - 4, 3);
    carte[k * 4] = Math.round(borne((dC + 6) / 24, 0, 1) * 255);
    carte[k * 4 + 1] = Math.round(poidsQuai(x, z) * 255);
    carte[k * 4 + 2] = Math.round(lisse(V.r + 6, V.r - 1, rv) * 255);
    carte[k * 4 + 3] = Math.round(lisse(0.12, 0.3, hb) * 255);
  }
  const texCarte = new THREE.DataTexture(carte, NX + 1, NZ + 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texCarte.magFilter = texCarte.minFilter = THREE.LinearFilter; texCarte.needsUpdate = true;
  const uBloc = new THREE.Vector4(B.x0, B.z0, 1 / LX, 1 / LZ);
  const idx = [];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const a = j * (NX + 1) + i, b = a + 1, d = a + NX + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const gSol = new THREE.BufferGeometry();
  gSol.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  gSol.setAttribute('color', new THREE.BufferAttribute(col, 3));
  gSol.setIndex(idx); gSol.computeVertexNormals(); gSol.computeBoundingSphere();
  const US = { uTemps: U.uTemps, uNuit: U.uNuit, tCarte: { value: texCarte }, uBloc: { value: uBloc },
    uSable: { value: CL.sable }, uSableM: { value: CL.sableM }, uSableNoir: { value: CL.sableNoir }, uFond: { value: CL.fond }, uFond2: { value: CL.fond2 }, uHerbier: { value: CL.herbier } };
  const matSol = retoucher(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.45 }), US, function (s) {
    s.vertexShader = 'varying vec3 vMondeS;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvMondeS = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = [
      'uniform float uTemps; uniform float uNuit; uniform sampler2D tCarte; uniform vec4 uBloc;',
      'uniform vec3 uSable; uniform vec3 uSableM; uniform vec3 uSableNoir; uniform vec3 uFond; uniform vec3 uFond2; uniform vec3 uHerbier;',
      'varying vec3 vMondeS;'
    ].join('\n') + '\n' + GLSL_CAUSTIQUE + '\n' + s.fragmentShader.replace('#include <color_fragment>', [
      '#include <color_fragment>',
      // la plage et les fonds : dessinés ici, d'après la distance au rivage (des courbes nettes, sans marches)
      'vec4 cc = texture2D(tCarte, vec2((vMondeS.x - uBloc.x) * uBloc.z, (vMondeS.z - uBloc.y) * uBloc.w));',
      'float dC = cc.r * 24.0 - 6.0;',
      'if (cc.g < 0.5 && vMondeS.y < 0.4) {',
      '  float gr = fract(sin(dot(floor(vMondeS.xz * 7.0), vec2(12.9898, 78.233))) * 43758.5453);',
      '  vec3 cC = mix(uSable, uSableM, smoothstep(-1.5, -0.15, dC)) * (0.97 + 0.05 * gr);',
      '  cC = mix(cC, mix(uFond, uFond2, smoothstep(1.0, 9.0, dC)), smoothstep(-0.05, 0.35, dC));',
      '  cC = mix(cC, uHerbier, cc.a * smoothstep(2.5, 4.0, dC) * 0.75);',
      '  cC = mix(cC, uSableNoir, cc.b * (dC < 0.0 ? 1.0 : 0.6));',
      '  diffuseColor.rgb = mix(cC, diffuseColor.rgb, smoothstep(-3.05, -3.45, dC));',
      '}'
    ].join('\n')).replace('#include <emissivemap_fragment>', [
      '#include <emissivemap_fragment>',
      'float prS = ' + MER.toFixed(2) + ' - vMondeS.y;',
      'if (prS > 0.02) {',
      '  float cS = caustique(vMondeS.xz * 0.5, uTemps * 0.9);',
      '  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.75, 1.0, 1.0) * cS * (1.0 - uNuit) * smoothstep(0.0, 0.5, prS) * (1.0 - smoothstep(1.2, 5.5, prS)) * 0.55;',
      '}'
    ].join('\n'));
  }, 'sol-ile');
  const sol = new THREE.Mesh(gSol, matSol); sol.receiveShadow = true; groupe.add(sol);

  /* ── la mer : une seule grande surface ; sa couleur, sa transparence et son écume viennent de la profondeur ── */
  const texProf = new THREE.DataTexture(prof, NX + 1, NZ + 1, THREE.RedFormat, THREE.UnsignedByteType);
  texProf.magFilter = texProf.minFilter = THREE.LinearFilter; texProf.needsUpdate = true;
  const gMer = new THREE.PlaneGeometry(LX, LZ, 1, 1); gMer.rotateX(-Math.PI / 2); gMer.translate((B.x0 + B.x1) / 2, MER, (B.z0 + B.z1) / 2);
  const UM = {
    uTemps: U.uTemps, uNuit: U.uNuit, tProf: { value: texProf }, uBloc: { value: uBloc },
    uPeu: { value: new THREE.Color('#7CE7DA') }, uMoyen: { value: new THREE.Color('#25BCC8') }, uLarge: { value: new THREE.Color('#1584BE') }, uProfond: { value: new THREE.Color('#0E5C9C') },
    uPeuN: { value: new THREE.Color('#2B7A92') }, uLargeN: { value: new THREE.Color('#12336A') }, uEcume: { value: new THREE.Color('#FFFFFF') }, uCalme: { value: X.calme ? 0 : 1 }
  };
  const matMer = retoucher(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.1, metalness: 0.0, transparent: true, envMapIntensity: 0.9 }), UM, function (s) {
    s.vertexShader = 'varying vec3 vMondeM;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvMondeM = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = [
      'uniform float uTemps; uniform float uNuit; uniform float uCalme; uniform sampler2D tProf; uniform vec4 uBloc;',
      'uniform vec3 uPeu; uniform vec3 uMoyen; uniform vec3 uLarge; uniform vec3 uProfond; uniform vec3 uPeuN; uniform vec3 uLargeN; uniform vec3 uEcume;',
      'varying vec3 vMondeM;',
      'float hM(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float nM(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hM(i), hM(i + vec2(1.0, 0.0)), f.x), mix(hM(i + vec2(0.0, 1.0)), hM(i + vec2(1.0)), f.x), f.y); }'
    ].join('\n') + '\n' + s.fragmentShader
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'vec2 uvM = vec2((vMondeM.x - uBloc.x) * uBloc.z, (vMondeM.z - uBloc.y) * uBloc.w);',
        'float pM = texture2D(tProf, uvM).r * 8.0;',
        'float tM = uTemps * uCalme;',
        'vec3 cJ = mix(uPeu, uMoyen, smoothstep(0.15, 1.9, pM));',
        'cJ = mix(cJ, uLarge, smoothstep(1.6, 4.2, pM));',
        'cJ = mix(cJ, uProfond, smoothstep(4.0, 6.2, pM));',
        'vec3 cN = mix(uPeuN, uLargeN, smoothstep(0.2, 4.5, pM));',
        'vec3 cM = mix(cJ, cN, uNuit);',
        // l'écume : une frange au bord, qui monte et descend sur le sable
        'float vg = nM(vMondeM.xz * 0.55 + vec2(tM * 0.11, -tM * 0.07));',
        'float bande = 0.16 + 0.13 * sin(tM * 0.85 + vMondeM.x * 0.21 + vMondeM.z * 0.17) + 0.1 * vg;',
        'float ec = smoothstep(bande + 0.1, bande - 0.02, pM) * smoothstep(-0.05, 0.06, pM);',
        'float ec2 = smoothstep(0.06, 0.0, abs(pM - bande - 0.34 - 0.1 * vg)) * 0.55 * smoothstep(0.35, 0.75, nM(vMondeM.xz * 1.3 + tM * 0.2));',
        'float ecume = clamp(ec * (0.55 + 0.45 * vg) + ec2, 0.0, 1.0) * (1.0 - 0.55 * uNuit);',
        'cM = mix(cM, uEcume * (1.0 - 0.6 * uNuit), ecume);',
        'diffuseColor.rgb = cM;',
        'diffuseColor.a = clamp(mix(0.38, 0.94, smoothstep(0.0, 3.6, pM)) + ecume * 0.6, 0.0, 1.0);'
      ].join('\n'))
      .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        // les vagues : quelques houles croisées, plus le clapot ; la normale tournée vers la caméra
        'vec2 qM = vMondeM.xz;',
        'float dxM = 0.0, dzM = 0.0;',
        'vec2 d1 = normalize(vec2(1.0, 0.35)), d2 = normalize(vec2(-0.45, 1.0)), d3 = normalize(vec2(0.8, -0.7));',
        'float a1 = dot(qM, d1) * 0.42 + tM * 1.1, a2 = dot(qM, d2) * 0.63 - tM * 1.35, a3 = dot(qM, d3) * 1.27 + tM * 2.1;',
        'dxM += cos(a1) * d1.x * 0.042 + cos(a2) * d2.x * 0.034 + cos(a3) * d3.x * 0.026;',
        'dzM += cos(a1) * d1.y * 0.042 + cos(a2) * d2.y * 0.034 + cos(a3) * d3.y * 0.026;',
        'float ep = 0.04 * (nM(qM * 2.2 + vec2(tM * 0.5, tM * 0.31)) - 0.5);',
        'dxM += ep; dzM -= ep * 0.7;',
        'float calmeBord = smoothstep(0.0, 1.5, pM);',
        'vec3 nW = normalize(vec3(-dxM * calmeBord, 1.0, -dzM * calmeBord));',
        'normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);'
      ].join('\n'))
      ;
  }, 'mer-ile');
  const mer = new THREE.Mesh(gMer, matMer); mer.receiveShadow = true; mer.renderOrder = 1; groupe.add(mer);

  /* ── la coupe du bloc : la roche (sable, calcaire, argile, basalte) et la mer vue de côté ── */
  function face(axe) {
    // axe 'x' : la face +x (le long de z) ; 'z' : la face +z (le long de x)
    const n = axe === 'x' ? NZ : NX, roche = [];
    for (let i = 0; i <= n; i++) {
      const x = axe === 'x' ? B.x1 : B.x0 + LX * i / NX, z = axe === 'x' ? B.z0 + LZ * i / NZ : B.z1;
      roche.push([x, Math.min(hauteur(x, z), MER), z]);
    }
    return { roche: roche, n: n };
  }
  const fR = [], fRs = [], fE = [], fEs = [];
  ['x', 'z'].forEach(function (axe) {
    const f = face(axe);
    for (let i = 0; i < f.n; i++) {
      // « droite » et « gauche » vues de dehors : la face doit tourner ses triangles vers +x ou +z
      const A = axe === 'x' ? f.roche[i] : f.roche[i + 1], G = axe === 'x' ? f.roche[i + 1] : f.roche[i];
      // la roche, du bas du bloc au fond de la mer
      const q = [[A[0], B.bas, A[2]], [A[0], A[1], A[2]], [G[0], G[1], G[2]], [G[0], B.bas, G[2]]], s = [A[1], A[1], G[1], G[1]];
      [0, 1, 2, 0, 2, 3].forEach(function (k) { fR.push(q[k][0], q[k][1], q[k][2]); fRs.push(s[k]); });
      // la mer, du fond jusqu'à la surface
      if (A[1] < MER - 0.01 || G[1] < MER - 0.01) {
        const e = [[A[0], A[1], A[2]], [A[0], MER, A[2]], [G[0], MER, G[2]], [G[0], G[1], G[2]]];
        [0, 1, 2, 0, 2, 3].forEach(function (k) { fE.push(e[k][0], e[k][1], e[k][2]); fEs.push(axe === 'x' ? 1 : 0); });
      }
    }
  });
  const gR = new THREE.BufferGeometry();
  gR.setAttribute('position', new THREE.Float32BufferAttribute(fR, 3)); gR.setAttribute('surface', new THREE.Float32BufferAttribute(fRs, 1));
  gR.computeVertexNormals();
  const matRoche = retoucher(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, envMapIntensity: 0.35 }), { uNuit: U.uNuit }, function (s) {
    s.vertexShader = 'attribute float surface;\nvarying float vSurf;\nvarying vec3 vMondeR;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvSurf = surface;\nvMondeR = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = [
      'varying float vSurf; varying vec3 vMondeR;',
      'float hR(float x) { return fract(sin(x * 91.17) * 43758.5453); }',
      'float nR(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hR(i), hR(i + 1.0), f); }',
      'float h2R(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }'
    ].join('\n') + '\n' + s.fragmentShader.replace('#include <color_fragment>', [
      '#include <color_fragment>',
      'float uR = vMondeR.x + vMondeR.z;',
      'float yR = vMondeR.y;',
      'float sousSol = vSurf - yR;',
      'float b1 = -7.3 + (nR(uR * 0.21) - 0.5) * 0.9 + (nR(uR * 0.83 + 4.0) - 0.5) * 0.25;',
      'float b2 = -9.6 + (nR(uR * 0.17 + 9.0) - 0.5) * 1.1 + (nR(uR * 0.9 + 1.0) - 0.5) * 0.3;',
      'float b3 = -11.6 + (nR(uR * 0.13 + 3.0) - 0.5) * 0.8;',
      'vec3 cR = vec3(0.0);',
      'if (sousSol < 0.55 + (nR(uR * 1.7) - 0.5) * 0.25) cR = vec3(0.86, 0.79, 0.62);',            // le sable du fond
      'else if (yR > b1) cR = mix(vec3(0.83, 0.74, 0.58), vec3(0.78, 0.69, 0.53), nR(yR * 3.1 + uR * 0.3));', // le calcaire clair
      'else if (yR > b2) cR = mix(vec3(0.70, 0.52, 0.36), vec3(0.64, 0.46, 0.31), nR(uR * 0.6 + yR * 2.0));',  // l'argile ocre
      'else if (yR > b3) cR = mix(vec3(0.36, 0.32, 0.30), vec3(0.42, 0.37, 0.34), nR(uR * 0.4));',              // le basalte
      'else cR = vec3(0.24, 0.22, 0.22);',
      // des cailloux et des liserés entre les couches
      'float lis = min(min(abs(yR - b1), abs(yR - b2)), abs(yR - b3));',
      'cR *= 1.0 - 0.18 * smoothstep(0.08, 0.0, lis);',
      'vec2 gC = vec2(uR * 1.6, yR * 2.2), iC = floor(gC), fC = fract(gC) - 0.5;',
      'float rC = h2R(iC), cail = step(0.8, rC) * smoothstep(0.24, 0.16, length(fC * vec2(1.0, 1.3) + (rC - 0.9) * 0.6));',
      'cR = mix(cR, cR * 1.22 + 0.03, cail * 0.7);',
      'diffuseColor.rgb = cR;'
    ].join('\n'));
  }, 'roche-ile');
  const roche = new THREE.Mesh(gR, matRoche); roche.receiveShadow = true; groupe.add(roche);

  const gE = new THREE.BufferGeometry();
  gE.setAttribute('position', new THREE.Float32BufferAttribute(fE, 3)); gE.setAttribute('cote', new THREE.Float32BufferAttribute(fEs, 1));
  const matCoupe = new THREE.ShaderMaterial({
    uniforms: { uTemps: U.uTemps, uNuit: U.uNuit, uCalme: { value: X.calme ? 0 : 1 }, uHaut: { value: new THREE.Color('#58D2D6') }, uBas: { value: new THREE.Color('#0B4E8E') }, uHautN: { value: new THREE.Color('#22607E') }, uBasN: { value: new THREE.Color('#081A3A') } },
    vertexShader: 'attribute float cote; varying float vCote; varying vec3 vP; void main() { vCote = cote; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform float uTemps; uniform float uNuit; uniform float uCalme; uniform vec3 uHaut; uniform vec3 uBas; uniform vec3 uHautN; uniform vec3 uBasN;',
      'varying float vCote; varying vec3 vP;',
      'void main() {',
      '  float k = clamp((' + MER.toFixed(2) + ' - vP.y) / ' + (MER - B.fond).toFixed(2) + ', 0.0, 1.0);',
      '  vec3 c = mix(mix(uHaut, uBas, pow(k, 0.75)), mix(uHautN, uBasN, k), uNuit);',
      '  float u = vP.x + vP.z, t = uTemps * uCalme;',
      // des rayons de lumière qui descendent en biais, le jour
      '  float r = sin(u * 0.55 + vP.y * 0.9 + t * 0.4) * sin(u * 0.23 - vP.y * 0.35 - t * 0.27);',
      '  c += vec3(0.5, 0.9, 1.0) * smoothstep(0.55, 1.0, r) * (1.0 - k) * 0.22 * (1.0 - uNuit);',
      '  c *= mix(1.0, 0.82, vCote);',
      // la ligne de surface, claire
      '  float bord = smoothstep(0.18, 0.0, ' + MER.toFixed(2) + ' - vP.y + 0.04 * sin(u * 1.3 + t * 1.6));',
      '  c = mix(c, vec3(0.9, 1.0, 1.0) * (1.0 - 0.65 * uNuit), bord * 0.85);',
      '  gl_FragColor = vec4(c, 0.86 + 0.1 * k);',
      '}'
    ].join('\n'),
    transparent: true, depthWrite: false
  });
  const coupe = new THREE.Mesh(gE, matCoupe); coupe.renderOrder = 2; groupe.add(coupe);

  // le socle sombre sous le bloc, avec un filet clair
  (function () {
    const a = new Assemblage(0);
    const cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
    a.boite(LX + 1.4, 1.1, LZ + 1.4, cx, B.bas - 1.1, cz, '#252A35');
    a.boite(LX + 1.5, 0.08, LZ + 1.5, cx, B.bas - 0.06, cz, '#3A4152');
    const m = a.maille(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2, envMapIntensity: 0.6 }), false);
    m.receiveShadow = false; groupe.add(m);
  })();

  /* ── le volcan : sa forêt, son cratère qui fume ── */
  (function () {
    const r = hasard(41), arbres = [], buissons = [];
    for (let k = 0; k < 2400 && arbres.length < (X.petit ? 230 : 380); k++) {
      const a = r() * Math.PI * 2, rr = 4.5 + Math.sqrt(r()) * (V.r - 3);
      const x = V.x + Math.cos(a) * rr, z = V.z + Math.sin(a) * rr;
      if (x > B.x1 - 1 || x < B.x0 + 0.6 || z < B.z0 + 0.6 || z > B.z1 - 1) continue;
      const y = hauteur(x, z);
      if (y < 0.25 || distVille(x, z) < 2.5) continue;
      const haut = y / V.h;
      if (haut > 0.56) { if (haut < 0.7 && r() < 0.35) buissons.push({ x: x, y: y - 0.1, z: z, s: 0.45 + r() * 0.3 }); continue; }
      const kT = 0.74 + r() * 0.2;
      arbres.push({ x: x, y: y - 0.15, z: z, s: 0.5 + r() * 0.28 - haut * 0.2, teinte: new THREE.Color(kT * (0.86 + r() * 0.08), kT, kT * (0.84 + r() * 0.1)) });
    }
    X.planteur.planter('foret', arbres, groupe, 43);
    X.planteur.planter('buisson', buissons, groupe, 47);
    // la fumée : des bouffées qui montent, grossissent et s'effacent
    const texF = textureHalo();
    const bouffees = [];
    const top = new THREE.Vector3(V.x + 0.4, hauteur(V.x, V.z) + 0.6, V.z + 0.3);
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texF, color: '#ffffff', transparent: true, depthWrite: false, opacity: 0 }));
      s.renderOrder = 6; groupe.add(s); bouffees.push({ s: s, t0: i / 9 });
    }
    anims.push(function (t) {
      const nuit = U.uNuit.value;
      bouffees.forEach(function (b, i) {
        const k = ((t / 11 + b.t0) % 1);
        b.s.position.set(top.x + k * 4.2 + Math.sin(t * 0.4 + i) * 0.4, top.y + k * 6.5, top.z - k * 1.2);
        const e = 1.6 + k * 5.2; b.s.scale.set(e, e * 0.8, 1);
        b.s.material.opacity = (X.calme ? 0.18 : Math.sin(Math.PI * k) * 0.42) * (1 - 0.6 * nuit);
        b.s.material.color.setRGB(1 - 0.45 * nuit, 1 - 0.42 * nuit, 1 - 0.3 * nuit);
      });
    });
  })();

  /* ── le phare sur son rocher ── */
  const PH = ILE.phare;
  (function () {
    const a = new Assemblage(0.18), r = hasard(5);
    // les blocs de roche
    for (let i = 0; i < 9; i++) {
      const an = i / 9 * Math.PI * 2 + r() * 0.4, rr = 1.6 + r() * 1.6;
      const x = PH.x + Math.cos(an) * rr, z = PH.z + Math.sin(an) * rr;
      a.boule(1.1 + r() * 0.9, x, hauteur(x, z) + 0.2, z, i % 2 ? '#857A70' : '#9A8F84', 0.7 + r() * 0.3, true);
    }
    a.boule(2.4, PH.x, -0.4, PH.z, '#8F857A', 0.75, true);
    const y0 = 1.1;
    a.cylindre(1.5, 0.5, PH.x, y0 - 0.3, PH.z, '#E9E3D8');
    // la tour : blanche, deux bandes rouges ; la galerie, la lanterne, le chapeau
    const H = 7.2, N = 8;
    for (let i = 0; i < N; i++) {
      const r0 = 1.02 - 0.3 * (i / N), r1 = 1.02 - 0.3 * ((i + 1) / N);
      const g = new THREE.CylinderGeometry(r1, r0, H / N, 18, 1).toNonIndexed();
      a.ajouter(g, new THREE.Matrix4().makeTranslation(PH.x, y0 + 0.2 + (i + 0.5) * H / N, PH.z), i === 2 || i === 5 ? '#D9463A' : '#F7F4EE', { ao: 0 });
    }
    const yg = y0 + 0.2 + H;
    a.cylindre(1.05, 0.18, PH.x, yg, PH.z, '#2E3440');
    for (let i = 0; i < 14; i++) { const an = i / 14 * Math.PI * 2; a.cylindre(0.035, 0.6, PH.x + Math.cos(an) * 0.98, yg + 0.18, PH.z + Math.sin(an) * 0.98, '#2E3440', true); }
    a.cylindre(1.0, 0.04, PH.x, yg + 0.76, PH.z, '#2E3440');
    a.cylindre(0.62, 0.12, PH.x, yg + 1.55, PH.z, '#2E3440');
    a.cone(0.78, 0.8, PH.x, yg + 1.67, PH.z, '#D9463A');
    a.boule(0.12, PH.x, yg + 2.55, PH.z, '#2E3440');
    // la maison du gardien
    const hx = PH.x + 2.1, hz = PH.z + 1.0;
    a.boite(2.2, 1.5, 1.8, hx, 0.85, hz, '#F7F2EA');
    a.pente(1.35, 0.12, 2.0, hx - 0.52, 2.62, hz, '#C9503F', 0, 0, 0.62); a.pente(1.35, 0.12, 2.0, hx + 0.52, 2.62, hz, '#C9503F', 0, 0, -0.62);
    a.boite(0.4, 0.8, 0.05, hx, 0.85, hz + 0.92, '#2F6B80');
    const m = a.maille(X.m.base); groupe.add(m);
    // la lanterne : vitrée, allumée la nuit, et son faisceau qui tourne
    const lanterne = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.78, 16), new THREE.MeshStandardMaterial({ color: '#DDEBFF', emissive: new THREE.Color('#FFE6A8'), emissiveIntensity: 0.2, roughness: 0.1, metalness: 0.1 }));
    lanterne.position.set(PH.x, yg + 0.18 + 0.39 + 0.2, PH.z); groupe.add(lanterne);
    const fx = new THREE.Group(); fx.position.copy(lanterne.position); groupe.add(fx);
    const gF = new THREE.ConeGeometry(2.2, 26, 24, 1, true); gF.translate(0, -13, 0); gF.rotateZ(Math.PI / 2);
    const texF = (function () {
      const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128; const g = cv.getContext('2d');
      const d = g.createLinearGradient(0, 0, 0, 128); d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.25, 'rgba(255,255,255,0.45)'); d.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = d; g.fillRect(0, 0, 4, 128); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const mF = new THREE.MeshBasicMaterial({ color: '#FFE9B0', map: texF, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    [0, Math.PI].forEach(function (rot) { const f = new THREE.Mesh(gF, mF); f.rotation.y = rot; f.renderOrder = 7; fx.add(f); });
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: textureHalo(), color: '#FFE2A0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    halo.scale.set(5, 5, 1); halo.position.copy(lanterne.position); halo.renderOrder = 8; groupe.add(halo);
    anims.push(function (t) {
      const nuit = U.uNuit.value;
      lanterne.material.emissiveIntensity = 0.3 + nuit * 5.5;
      fx.rotation.y = X.calme ? 0.8 : t * 0.55;
      mF.opacity = nuit * 0.13; fx.visible = nuit > 0.05;
      halo.material.opacity = nuit * 0.8;
    });
  })();

  /* ── la marina : le quai, les pontons, les bateaux amarrés ── */
  const Q = ILE.quai;
  const PONTONS = [-23, -6, 11, 28];
  (function () {
    const a = new Assemblage(0.15);
    // le mur du quai, en pierre, et son chaperon
    a.boite(0.6, 3.75, Q.zb - Q.za, Q.x - 0.25, -3.6, (Q.za + Q.zb) / 2, '#BDB4A6');
    a.boite(0.9, 0.16, Q.zb - Q.za + 0.4, Q.x - 0.1, SOL, (Q.za + Q.zb) / 2, '#E8E1D4');
    // les bittes d'amarrage
    for (let z = Q.za + 2; z < Q.zb - 1; z += 4.2) { a.cylindre(0.14, 0.38, Q.x + 0.25, SOL + 0.16, z, '#3A404C'); a.boule(0.17, Q.x + 0.25, SOL + 0.56, z, '#3A404C', 0.6); }
    // les pontons : platelage de bois sur pieux
    PONTONS.forEach(function (pz) {
      const L = 7.6, x0 = Q.x - 0.4, xm = x0 - L / 2;
      a.boite(L, 0.18, 1.3, xm, MER + 0.42, pz, '#B98D63');
      for (let i = 0; i <= 4; i++) { const xx = x0 - i * L / 4; [-0.62, 0.62].forEach(function (s) { a.cylindre(0.1, 1.7, xx, MER - 1.1, pz + s, '#6F5A48', true); }); }
      // la passerelle qui descend du quai
      a.pente(1.6, 0.14, 1.1, Q.x - 0.45, (SOL + MER + 0.5) / 2, pz, '#C9A27A', 0, 0, 0.42);
    });
    // la capitainerie, au bout du quai
    const cx = -66.6, cz = Q.zb + 1.6;
    a.boite(3.2, 2.6, 2.6, cx, SOL, cz, '#F6F1E8');
    a.boite(3.6, 0.22, 3.0, cx, SOL + 2.6, cz, '#2F6B80');
    a.boite(2.2, 0.9, 0.05, cx, SOL + 1.1, cz - 1.32, '#9FC0DA');
    a.cylindre(0.05, 2.2, cx + 1.3, SOL + 2.8, cz, '#C9CFD8', true);
    groupe.add(a.maille(X.m.base));
  })();

  /* ── les bateaux : trois sortes, instanciés ; amarrés (ils dansent sur place) ou au large (ils tournent) ── */
  function geoBateau(sorte) {
    const a = new Assemblage(0);
    const coque = new THREE.Shape();
    const L = sorte === 'vedette' ? 3.4 : sorte === 'cata' ? 3.6 : 3.2, W = sorte === 'vedette' ? 1.15 : 1.05;
    // la coque vue de dessus : la proue en pointe vers +x
    coque.moveTo(-L / 2, -W / 2); coque.lineTo(L * 0.18, -W / 2); coque.quadraticCurveTo(L * 0.45, -W / 2, L / 2, 0); coque.quadraticCurveTo(L * 0.45, W / 2, L * 0.18, W / 2); coque.lineTo(-L / 2, W / 2); coque.closePath();
    const ex = (h, y, couleur, ech) => { const g = new THREE.ExtrudeGeometry(coque, { depth: h, bevelEnabled: false, curveSegments: 8 }); g.rotateX(-Math.PI / 2); if (ech) g.scale(ech, 1, ech); g.translate(0, y, 0); a.ajouter(g, new THREE.Matrix4(), couleur); g.dispose(); };
    if (sorte === 'cata') {
      [-0.62, 0.62].forEach(function (s) { const g = new THREE.CapsuleGeometry(0.28, 2.8, 4, 8); g.rotateZ(Math.PI / 2); g.translate(0, 0.05, s); a.ajouter(g, new THREE.Matrix4(), '#FFFFFF'); g.dispose(); });
      a.boite(2.6, 0.16, 1.7, -0.2, 0.32, 0, '#F4F1EA');
      a.boite(1.3, 0.55, 1.2, -0.45, 0.48, 0, '#FFFFFF'); a.boite(0.08, 0.3, 1.0, 0.22, 0.62, 0, '#3B4A5C');
    } else {
      ex(0.55, -0.2, '#FFFFFF');
      ex(0.06, 0.35, sorte === 'vedette' ? '#E9E2D5' : '#C9A27A', 0.9);
      a.boite(L * 0.98, 0.08, 0.04, -0.02, 0.06, W / 2 + 0.005, sorte === 'vedette' ? '#1F4E79' : '#2E7D86');
      a.boite(L * 0.98, 0.08, 0.04, -0.02, 0.06, -W / 2 - 0.005, sorte === 'vedette' ? '#1F4E79' : '#2E7D86');
    }
    if (sorte === 'vedette') {
      a.boite(1.2, 0.45, 0.85, -0.35, 0.41, 0, '#FFFFFF');
      a.pente(0.06, 0.4, 0.8, 0.3, 0.66, 0, '#3B4A5C', 0, 0, -0.5);
      a.boite(0.7, 0.05, 0.9, -0.5, 0.86, 0, '#2B3240');
    }
    if (sorte === 'voilier' || sorte === 'cata') {
      a.boite(0.7, 0.32, 0.6, sorte === 'cata' ? -0.45 : -0.55, 0.4, 0, '#FFFFFF');
      const mx = sorte === 'cata' ? 0.15 : 0.25;
      a.cylindre(0.045, 4.6, mx, 0.38, 0, '#D9DEE6', true);
      a.cylindre(0.03, 1.7, mx - 0.85, 0.95, 0, '#D9DEE6', true);
    }
    const g = a.geometrie();
    if (sorte === 'voilier' || sorte === 'cata') {
      // les voiles (grand-voile et foc), en triangles
      const mx = sorte === 'cata' ? 0.15 : 0.25;
      const v = new Float32Array([mx - 0.05, 0.95, 0, mx - 0.05, 4.85, 0, mx - 1.75, 0.95, 0, mx + 0.08, 4.5, 0, mx + 0.08, 0.6, 0, mx + 1.35, 0.55, 0]);
      const gv = new THREE.BufferGeometry(); gv.setAttribute('position', new THREE.BufferAttribute(v, 3)); gv.computeVertexNormals();
      const cv = new Float32Array(18); for (let i = 0; i < 6; i++) { cv[i * 3] = 0.97; cv[i * 3 + 1] = 0.96; cv[i * 3 + 2] = 0.94; }
      gv.setAttribute('color', new THREE.BufferAttribute(cv, 3));
      const nb = new Float32Array(18); nb.fill(0); for (let i = 0; i < 6; i++) nb[i * 3 + 2] = 1;
      gv.setAttribute('normal', new THREE.BufferAttribute(nb, 3));
      const fusion = new THREE.BufferGeometry();
      ['position', 'normal', 'color'].forEach(function (k) { const x = g.attributes[k].array, y = gv.attributes[k].array, z = new Float32Array(x.length + y.length); z.set(x); z.set(y, x.length); fusion.setAttribute(k, new THREE.BufferAttribute(z, 3)); });
      fusion.computeBoundingSphere();
      return fusion;
    }
    return g;
  }
  const matBateau = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  const SORTES = ['voilier', 'vedette', 'cata'];
  const GEOB = {}; SORTES.forEach(function (s) { GEOB[s] = geoBateau(s); });
  const flotte = [];      // { sorte, x, z, ry, ph, amarre, route, s, vitesse }
  // amarrés : deux de chaque côté de chaque ponton
  PONTONS.forEach(function (pz, i) {
    [-1, 1].forEach(function (cote, j) {
      [0, 1].forEach(function (k) {
        if ((i + j + k) % 5 === 4) return;
        const sorte = SORTES[(i * 3 + j * 2 + k) % 3];
        flotte.push({ sorte: sorte, x: Q.x - 2.4 - k * 3.6, z: pz + cote * (sorte === 'cata' ? 1.95 : 1.55), ry: (k + j) % 2 ? 0 : Math.PI, ph: i * 1.7 + j + k * 2.3, amarre: true });
      });
    });
  });
  // au large : des boucles en eau libre (jamais sous le pont de la Bourse, ni sur les pontons)
  const boucle = (pts) => { const c = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p[0], MER, p[1]); }), true, 'centripetal'); const l = c.getLength(); return { c: c, l: l }; };
  const ROUTES = [
    boucle([[-62, 57.6], [-20, 58.2], [25, 57.6], [62, 58.4], [80.5, 52], [82.5, 36], [80.5, 28], [76, 31], [74.5, 45], [60, 55.6], [25, 55.3], [-20, 55.6], [-58, 55.4]]),
    boucle([[-40, -57.5], [0, -60.5], [40, -59], [70, -59.5], [80.5, -48], [81.5, -20], [79, -6], [74.5, -14], [74, -44], [60, -55.5], [20, -56.4], [-30, -55.2]])
  ];
  [[0, 'voilier', 0.0, 1.15], [0, 'vedette', 0.45, 2.6], [1, 'cata', 0.1, 1.0], [1, 'voilier', 0.6, 1.25], [1, 'vedette', 0.3, 2.2]].forEach(function (b, i) {
    const R = ROUTES[b[0]];
    flotte.push({ sorte: b[1], route: R, s: b[2] * R.l, vitesse: b[3], ph: i * 2.1, amarre: false, ry: 0, x: 0, z: 0 });
  });
  const inst = {};
  SORTES.forEach(function (s) {
    const n = flotte.filter(function (b) { return b.sorte === s; }).length;
    if (!n) return;
    const im = new THREE.InstancedMesh(GEOB[s], matBateau, n); im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false;
    groupe.add(im); inst[s] = { im: im, i: 0 };
  });
  // le sillage des bateaux qui avancent, et leur ombre douce sur l'eau
  const texSillage = (function () {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d');
    for (let y = 0; y < 128; y++) { const k = y / 127, l = 3 + k * 26, a = Math.pow(1 - k, 1.3) * 0.9; const d = g.createLinearGradient(32 - l, 0, 32 + l, 0); d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(0.18, 'rgba(255,255,255,' + a.toFixed(3) + ')'); d.addColorStop(0.5, 'rgba(255,255,255,' + (a * 0.25).toFixed(3) + ')'); d.addColorStop(0.82, 'rgba(255,255,255,' + a.toFixed(3) + ')'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = d; g.fillRect(0, y, 64, 1); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const auLarge = flotte.filter(function (b) { return !b.amarre; });
  const gS = new THREE.PlaneGeometry(1, 1); gS.rotateX(-Math.PI / 2); gS.translate(0, 0, 0.5);
  const sillages = new THREE.InstancedMesh(gS, new THREE.MeshBasicMaterial({ map: texSillage, transparent: true, depthWrite: false, opacity: 0.8 }), auLarge.length);
  sillages.frustumCulled = false; sillages.renderOrder = 3; groupe.add(sillages);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _t = new THREE.Vector3();
  function poserFlotte(t, dt) {
    Object.keys(inst).forEach(function (k) { inst[k].i = 0; });
    let w = 0;
    flotte.forEach(function (b) {
      if (!b.amarre) {
        if (!X.calme) b.s = (b.s + b.vitesse * dt) % b.route.l;
        const u = b.s / b.route.l;
        b.route.c.getPointAt(u, _p); b.route.c.getTangentAt(u, _t);
        b.x = _p.x; b.z = _p.z; b.ry = Math.atan2(-_t.z, _t.x);
      }
      const roule = X.calme ? 0 : Math.sin(t * 1.3 + b.ph) * (b.amarre ? 0.035 : 0.06), tangue = X.calme ? 0 : Math.sin(t * 0.9 + b.ph * 1.7) * 0.03;
      const gite = !b.amarre && b.sorte !== 'vedette' ? 0.1 : 0;
      _e.set(roule + gite, b.ry, tangue, 'YXZ');
      _m.compose(_p.set(b.x, MER + 0.02 + (X.calme ? 0 : Math.sin(t * 1.1 + b.ph) * 0.05), b.z), _q.setFromEuler(_e), _s.set(1, 1, 1));
      const I = inst[b.sorte]; I.im.setMatrixAt(I.i++, _m);
      if (!b.amarre) {
        const L = b.sorte === 'vedette' ? 7 + b.vitesse * 1.6 : 4.5, l = b.sorte === 'vedette' ? 2.6 : 1.7;
        _m.compose(_p.set(b.x - Math.cos(b.ry) * 1.2, MER + 0.03, b.z + Math.sin(b.ry) * 1.2), _q.setFromAxisAngle(UP, b.ry - Math.PI / 2), _s.set(l, 1, L));
        sillages.setMatrixAt(w++, _m);
      }
    });
    Object.keys(inst).forEach(function (k) { inst[k].im.instanceMatrix.needsUpdate = true; });
    sillages.instanceMatrix.needsUpdate = true;
  }
  poserFlotte(0, 0);
  anims.push(function (t, dt) { poserFlotte(t, dt); sillages.material.opacity = 0.75 - 0.45 * U.uNuit.value; });

  /* ── les plages : parasols, transats, une paillote, des bouées ── */
  // trouve, le long d'une côte, le point de sable sec (à « dedans » unités de l'eau)
  function surPlage(x, z, dx, dz, dedans) {
    let px = x, pz = z;
    for (let i = 0; i < 80; i++) { const d = distCote(px, pz); if (Math.abs(d + dedans) < 0.08) break; px -= dx * (d + dedans) * 0.7; pz -= dz * (d + dedans) * 0.7; }
    return { x: px, z: pz, y: hauteur(px, pz) };
  }
  (function () {
    const a = new Assemblage(0.1), r = hasard(19), palmiers = [];
    const COULS = ['#E8573A', '#F2B543', '#2E9CCA', '#FFFFFF', '#3FBF8C', '#F28C7A'];
    const plage = function (x0, x1, pas, cote) {
      for (let t = x0; t <= x1; t += pas) {
        const s = cote === 'z' ? surPlage(t, 50, 0, 1, 1.9) : surPlage(50, t, 1, 0, 1.9);
        if (r() < 0.25) continue;
        // le parasol et deux transats, tournés vers la mer
        const ry = cote === 'z' ? 0 : -Math.PI / 2, c = COULS[Math.floor(r() * COULS.length)];
        a.cylindre(0.04, 1.9, s.x, s.y, s.z, '#EDE7DC', true);
        a.cone(1.05, 0.42, s.x, s.y + 1.75, s.z, c, true);
        [-0.6, 0.6].forEach(function (o) {
          const tx = s.x + (cote === 'z' ? o : 0.35), tz = s.z + (cote === 'z' ? 0.35 : o), ty = hauteur(tx, tz);
          a.pente(0.5, 0.08, 1.4, tx, ty + 0.22, tz, '#FFFFFF', 0.12, ry, 0);
          a.pente(0.5, 0.08, 0.5, tx + (cote === 'z' ? 0 : -0.62), ty + 0.42, tz + (cote === 'z' ? -0.62 : 0), '#FFFFFF', -0.8, ry, 0);
        });
        if (r() < 0.45) a.boite(0.9, 0.04, 1.6, s.x + (cote === 'z' ? -1.6 : 0.4), s.y + 0.02, s.z + (cote === 'z' ? 0.4 : -1.6), ['#2E9CCA', '#F2B543', '#E8573A'][Math.floor(r() * 3)], cote === 'z' ? 0 : Math.PI / 2, { ao: 0 });
      }
    };
    plage(-38, 12, 5.2, 'z');
    plage(-40, 4, 5.6, 'x');
    // la paillote, sur la plage de devant
    const p = surPlage(-8, 50, 0, 1, 2.6);
    a.boite(2.6, 0.95, 1.1, p.x, p.y, p.z - 0.4, '#B98D63');
    [[-1.4, -1.1], [1.4, -1.1], [-1.4, 0.9], [1.4, 0.9]].forEach(function (o) { a.cylindre(0.08, 2.3, p.x + o[0], p.y, p.z + o[1], '#8E6443', true); });
    a.cone(2.5, 1.1, p.x, p.y + 2.25, p.z - 0.1, '#D9B46A', true);
    for (let i = 0; i < 3; i++) a.cylindre(0.22, 0.75, p.x - 1 + i, p.y, p.z + 1.2, '#8E6443');
    // les bouées de la zone de baignade
    const bouees = [];
    for (let t = -36; t <= 8; t += 3.4) { const s = surPlage(t, 50, 0, 1, -5.5); bouees.push(s); }
    // les cocotiers du bord de mer, penchés vers l'eau
    const rang = function (x0, x1, pas, cote) {
      for (let t = x0; t <= x1; t += pas) {
        const s = cote === 'z' ? surPlage(t + r() * 2, 50, 0, 1, 3.4 + r() * 0.8) : cote === 'x' ? surPlage(50, t + r() * 2, 1, 0, 3.4 + r() * 0.8) : surPlage(t + r() * 2, -50, 0, -1, 3.0 + r());
        // pas sur le campus, ni sur le pont de la Bourse, ni sur les avenues
        if (Math.hypot(s.x - 32.5, s.z - 32.5) < 17.6 || (s.x > 44 && Math.abs(s.z - 13.5) < 3.6) || Math.max(Math.abs(s.x), Math.abs(s.z)) < 46.6) continue;
        palmiers.push({ x: s.x, y: s.y - 0.05, z: s.z, s: 0.85 + r() * 0.35, ry: cote === 'z' ? Math.PI * (0.5 + (r() - 0.5) * 0.6) : cote === 'x' ? Math.PI * (r() - 0.5) * 0.6 : cote === '-z' ? -Math.PI * (0.5 + (r() - 0.5) * 0.6) : Math.PI + (r() - 0.5) * 0.6 });
      }
    };
    rang(-62, 40, 4.6, 'z'); rang(-44, 46, 4.8, 'x'); rang(-42, 46, 5.2, '-z');
    // sur l'îlot de la Bourse et autour du phare
    [[0.8, -0.8, 1], [-0.2, 0.9, 0.9], [0.9, 0.6, 0.85]].forEach(function (o, i) {
      const s = surPlage(ILE.bourse.x + o[0] * 12, ILE.bourse.z + o[1] * 12, -o[0], -o[1], 2.2);
      palmiers.push({ x: s.x, y: s.y - 0.05, z: s.z, s: o[2], ry: i * 2 });
    });
    X.planteur.planter('cocotier', palmiers, groupe, 23);
    groupe.add(a.maille(X.m.base));
    const ib = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: '#FF8A2A', roughness: 0.5 }), bouees.length);
    ib.frustumCulled = false; groupe.add(ib);
    anims.push(function (t) {
      bouees.forEach(function (b, i) { _m.makeTranslation(b.x, MER + 0.05 + (X.calme ? 0 : Math.sin(t * 1.6 + i) * 0.06), b.z); ib.setMatrixAt(i, _m); });
      ib.instanceMatrix.needsUpdate = true;
    });
  })();

  /* ── les mouettes : elles planent en grands cercles, le jour ── */
  (function () {
    const N = X.petit ? 5 : 8, ailes = new THREE.BufferGeometry();
    ailes.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.18, -0.75, 0.12, -0.05, 0, 0, -0.18, 0, 0, 0.18, 0.75, 0.12, -0.05, 0, 0, -0.18], 3));
    ailes.computeVertexNormals();
    const im = new THREE.InstancedMesh(ailes, new THREE.MeshBasicMaterial({ color: '#F6F7FA', side: THREE.DoubleSide }), N);
    im.frustumCulled = false; groupe.add(im);
    const ois = [];
    for (let i = 0; i < N; i++) ois.push({ cx: [-20, 30, 55, -50][i % 4], cz: [-30, 20, -20, 10][i % 4], r: 14 + (i % 3) * 6, y: 19 + (i % 4) * 2.2, v: (i % 2 ? 1 : -1) * (0.12 + (i % 3) * 0.03), ph: i * 1.3 });
    const geoBat = ailes.attributes.position;
    anims.push(function (t) {
      const visible = U.uNuit.value < 0.6;
      im.visible = visible;
      if (!visible) return;
      ois.forEach(function (o, i) {
        const a = o.ph + t * o.v, x = o.cx + Math.cos(a) * o.r, z = o.cz + Math.sin(a) * o.r;
        const bat = X.calme ? 0 : Math.sin(t * 4 + i) * 0.5;
        _e.set(0, -a + (o.v > 0 ? 0 : Math.PI), (o.v > 0 ? -1 : 1) * 0.18, 'YXZ');
        _m.compose(_p.set(x, o.y + Math.sin(t * 0.7 + i) * 0.6, z), _q.setFromEuler(_e), _s.set(1, 0.6 + 2.4 * (0.5 + bat), 1));
        im.setMatrixAt(i, _m);
      });
      im.instanceMatrix.needsUpdate = true;
      im.material.color.setScalar(1 - U.uNuit.value * 0.6);
    });
    void geoBat;
  })();

  return {
    groupe: groupe, hauteur: hauteur, distCote: distCote, surPlage: surPlage,
    anime: function (t, dt) { for (let i = 0; i < anims.length; i++) anims[i](t, dt); },
    nuit: function (k) { matBateau.color.setScalar(1 - 0.55 * k); }
  };
}
