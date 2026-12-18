// Le rendu : la scène est dessinée en lumière forte (HDR) dans une image hors écran, puis une passe finale y ajoute la
// lueur (les fenêtres, les lampes et les phares qui bavent doucement la nuit, l'eau qui scintille au soleil), un très
// léger flou en haut et en bas de l'écran (l'effet maquette photographiée de près), le fond (le dégradé du jour, la
// nuit étoilée), un vignetage discret et les couleurs de l'écran. La lueur se calcule sur des images réduites (un
// demi, un quart, puis des huitièmes...) : elle coûte peu, et se coupe d'elle-même si l'appareil peine.
import { THREE } from './outils.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// réduire de moitié en 13 échantillons (sans scintillement), avec ou sans seuil de lumière
const FS_REDUIRE = `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uSeuil; uniform float uGenou; varying vec2 vUv;
vec3 lire(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }
void main() {
  vec3 a = lire(vec2(-2.0, -2.0)), b = lire(vec2(0.0, -2.0)), c = lire(vec2(2.0, -2.0));
  vec3 d = lire(vec2(-1.0, -1.0)), e = lire(vec2(1.0, -1.0));
  vec3 f = lire(vec2(-2.0, 0.0)), g = lire(vec2(0.0)), h = lire(vec2(2.0, 0.0));
  vec3 i = lire(vec2(-1.0, 1.0)), j = lire(vec2(1.0, 1.0));
  vec3 k = lire(vec2(-2.0, 2.0)), l = lire(vec2(0.0, 2.0)), m = lire(vec2(2.0, 2.0));
  vec3 s = (d + e + i + j) * 0.125 + (a + b + f + g) * 0.03125 + (b + c + g + h) * 0.03125 + (f + g + k + l) * 0.03125 + (g + h + l + m) * 0.03125;
  if (uSeuil > 0.0) {
    float br = max(s.r, max(s.g, s.b));
    float doux = clamp(br - uSeuil + uGenou, 0.0, 2.0 * uGenou); doux = doux * doux / (4.0 * uGenou + 1e-4);
    s *= max(doux, br - uSeuil) / max(br, 1e-4);
  }
  gl_FragColor = vec4(min(s, vec3(64.0)), 1.0);
}`;
// descendre (Kawase double) et remonter en ajoutant le niveau du dessous
const FS_BAS = `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec2 o = uTexel * 0.5;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv - o).rgb + texture2D(tSrc, vUv + o).rgb;
  s += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv - vec2(o.x, -o.y)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;
const FS_HAUT = `
uniform sampler2D tSrc; uniform sampler2D tNiveau; uniform vec2 uTexel; uniform float uRayon; varying vec2 vUv;
void main() {
  vec2 o = uTexel * 0.5;
  vec3 s = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb * 2.0;
  gl_FragColor = vec4(texture2D(tNiveau, vUv).rgb + s / 12.0 * uRayon, 1.0);
}`;
// la passe finale : la scène, la lueur, le flou de maquette, le fond, le vignetage, les couleurs de l'écran
const FS_FINAL = `
uniform sampler2D tScene; uniform sampler2D tLueur; uniform sampler2D tFlou;
uniform float uLueur; uniform float uFlou; uniform float uNuit; uniform float uTemps; uniform float uPr; uniform float uSat;
uniform vec3 uFondHaut; uniform vec3 uFondBas; uniform vec3 uFondCentre; uniform vec2 uTaille;
varying vec2 vUv;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec4 s = texture2D(tScene, vUv);
  if (uFlou > 0.0) {
    // le flou de maquette : nul au centre, doux en haut et en bas
    float k = uFlou * smoothstep(0.26, 0.5, abs(vUv.y - 0.47)) ;
    if (k > 0.002) s = mix(s, texture2D(tFlou, vUv), k);
  }
  vec3 c = s.rgb;
  if (uLueur > 0.0) c += texture2D(tLueur, vUv).rgb * uLueur;
  #ifdef TONE_MAPPING
  c = toneMapping(c);
  #endif
  // un peu de vie dans les couleurs, sans criard
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSat), 0.0);
  // le fond : un dégradé du haut vers le bas, plus clair derrière la maquette ; des étoiles la nuit
  vec2 q = vUv - vec2(0.5, 0.62);
  q.x *= uTaille.x / uTaille.y;
  vec3 fond = mix(uFondBas, uFondHaut, smoothstep(0.0, 1.0, vUv.y));
  fond = mix(fond, uFondCentre, (1.0 - smoothstep(0.0, 0.95, length(q))) * 0.55);
  if (uNuit > 0.01) {
    vec2 px = gl_FragCoord.xy / uPr;
    vec2 cel = floor(px / 3.0);
    float e = h21(cel);
    float etoile = step(0.9968, e) * (0.55 + 0.45 * sin(uTemps * (0.6 + e * 2.4) + e * 50.0));
    etoile *= smoothstep(0.25, 0.85, vUv.y);
    fond += vec3(0.62, 0.7, 0.95) * etoile * uNuit * 0.55;
  }
  c += fond * (1.0 - clamp(s.a, 0.0, 1.0));
  // le vignetage : à peine
  vec2 v = (vUv - 0.5) * vec2(1.0, 0.86);
  c *= 1.0 - smoothstep(0.42, 0.95, length(v)) * mix(0.10, 0.24, uNuit);
  gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
  gl_FragColor.rgb += (h21(gl_FragCoord.xy + fract(uTemps)) - 0.5) / 255.0;
}`;

export function creerRendu(renderer, opts) {
  opts = opts || {};
  const camQ = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sceneQ = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; sceneQ.add(quad);
  const cible = (w, h, o) => new THREE.WebGLRenderTarget(w, h, Object.assign({ type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }, o));
  const rtScene = cible(4, 4, { depthBuffer: true, samples: opts.echantillons == null ? 4 : opts.echantillons });
  const demi = cible(2, 2), quart = cible(2, 2);
  const NIV = 5;
  const bas = [], haut = [];
  for (let i = 0; i < NIV; i++) { bas.push(cible(2, 2)); haut.push(cible(2, 2)); }

  const mReduire = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_REDUIRE, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uSeuil: { value: 0 }, uGenou: { value: 0.5 } }, depthTest: false, depthWrite: false, toneMapped: false });
  const mBas = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_BAS, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, toneMapped: false });
  const mHaut = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_HAUT, uniforms: { tSrc: { value: null }, tNiveau: { value: null }, uTexel: { value: new THREE.Vector2() }, uRayon: { value: 0.9 } }, depthTest: false, depthWrite: false, toneMapped: false });
  const U = {
    tScene: { value: rtScene.texture }, tLueur: { value: null }, tFlou: { value: quart.texture },
    uLueur: { value: 0.0 }, uFlou: { value: 0.0 }, uNuit: { value: 0 }, uTemps: { value: 0 }, uPr: { value: 1 }, uSat: { value: 1.06 },
    uFondHaut: { value: new THREE.Color() }, uFondBas: { value: new THREE.Color() }, uFondCentre: { value: new THREE.Color() }, uTaille: { value: new THREE.Vector2(1, 1) }
  };
  const mFinal = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_FINAL, uniforms: U, depthTest: false, depthWrite: false });

  let W = 4, H = 4, lueurActive = true;
  function passe(mat, source, sortie) {
    quad.material = mat;
    renderer.setRenderTarget(sortie);
    renderer.render(sceneQ, camQ);
  }
  function taille(l, h, pr) {
    W = Math.max(2, Math.floor(l * pr)); H = Math.max(2, Math.floor(h * pr));
    rtScene.setSize(W, H);
    demi.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1));
    quart.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    for (let i = 0; i < NIV; i++) {
      const w = Math.max(1, W >> (i + 2)), hh = Math.max(1, H >> (i + 2));
      bas[i].setSize(w, hh); haut[i].setSize(w, hh);
    }
    U.uPr.value = pr; U.uTaille.value.set(W, H);
  }
  // p : { lueur, seuil, flou, nuit, temps, fondHaut, fondBas, fondCentre }
  function rendre(scene, camera, p, infos) {
    renderer.setRenderTarget(rtScene);
    renderer.render(scene, camera);
    if (infos) { infos.appels = renderer.info.render.calls; infos.triangles = renderer.info.render.triangles; }
    const avecLueur = lueurActive && p.lueur > 0.001, avecFlou = p.flou > 0.001;
    if (avecLueur || avecFlou) {
      // un demi, puis un quart (sans seuil : il sert aussi au flou de maquette)
      mReduire.uniforms.tSrc.value = rtScene.texture; mReduire.uniforms.uTexel.value.set(1 / W, 1 / H); mReduire.uniforms.uSeuil.value = 0;
      passe(mReduire, rtScene, demi);
      mBas.uniforms.tSrc.value = demi.texture; mBas.uniforms.uTexel.value.set(1 / demi.width, 1 / demi.height);
      passe(mBas, demi, quart);
    }
    if (avecLueur) {
      // la lueur : seuil sur le demi, puis on descend jusqu'au trente-deuxième et on remonte
      mReduire.uniforms.tSrc.value = demi.texture; mReduire.uniforms.uTexel.value.set(1 / demi.width, 1 / demi.height);
      mReduire.uniforms.uSeuil.value = p.seuil; mReduire.uniforms.uGenou.value = p.seuil * 0.5 + 0.05;
      passe(mReduire, demi, bas[0]);
      for (let i = 1; i < NIV; i++) { mBas.uniforms.tSrc.value = bas[i - 1].texture; mBas.uniforms.uTexel.value.set(1 / bas[i - 1].width, 1 / bas[i - 1].height); passe(mBas, bas[i - 1], bas[i]); }
      let src = bas[NIV - 1];
      for (let i = NIV - 2; i >= 0; i--) {
        mHaut.uniforms.tSrc.value = src.texture; mHaut.uniforms.tNiveau.value = bas[i].texture; mHaut.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        passe(mHaut, src, haut[i]); src = haut[i];
      }
      U.tLueur.value = src.texture;
    }
    U.uLueur.value = avecLueur ? p.lueur : 0;
    U.uFlou.value = avecFlou ? p.flou : 0;
    U.uNuit.value = p.nuit; U.uTemps.value = p.temps;
    U.uFondHaut.value.copy(p.fondHaut); U.uFondBas.value.copy(p.fondBas); U.uFondCentre.value.copy(p.fondCentre);
    passe(mFinal, null, null);
  }
  return {
    taille: taille, rendre: rendre,
    lueur: function (on) { lueurActive = on; },
    jeter: function () { [rtScene, demi, quart].concat(bas, haut).forEach(function (r) { r.dispose(); }); [mReduire, mBas, mHaut, mFinal].forEach(function (m) { m.dispose(); }); quad.geometry.dispose(); }
  };
}
