// Le cerveau de la Bourse, en particules : un anneau de six secteurs, un par bureau d'analyse. Ce qu'il montre est
// vrai, à chaque heure : la couleur et l'éclat d'un secteur disent l'avis du bureau sur la paire regardée (son score)
// et le poids que la Mémoire lui donne ; le sens dans lequel ses particules tournent dit si l'avis est acheteur ou
// vendeur ; le cœur au centre prend la couleur de la conviction de la Gérante, et bat d'autant plus vite qu'elle est
// forte. Des fils relient chaque bureau (à gauche) à son secteur, et le cœur aux dernières décisions (à droite) ; un
// ordre qui part fait courir une impulsion le long de son fil. Mouvement réduit : l'image reste fixe.
import * as THREE from '../vendor/three-0.170.0.module.min.js';

const ORDRE = ['regime', 'tendance', 'momentum', 'moyenne', 'cassure', 'flux'];
const N_ANNEAU = 9000, N_COEUR = 900;
const R = 1.62, r = 0.5;
// le centre de chaque secteur sur l'anneau (en degrés, 90 = vers la caméra) : rangés de haut en bas à l'écran dans
// l'ordre des bureaux de la colonne de gauche, pour que leurs fils ne se croisent pas
const CENTRES = [270, 210, 330, 150, 30, 90].map((d) => d * Math.PI / 180);
const LARGEUR = Math.PI / 3;

const VERTEX = `
attribute float aSecteur; attribute float aDecale; attribute float aPhi; attribute float aRayon; attribute float aGraine;
uniform float uTemps; uniform float uIntensite[6]; uniform float uPhase[6]; uniform float uCentre[6]; uniform vec3 uCouleur[6]; uniform float uPixel;
varying vec3 vCouleur; varying float vAlpha;
void main() {
  int s = int(aSecteur + 0.5);
  float inten = 0.0; float phase = 0.0; float centre = 0.0; vec3 coul = vec3(0.04, 0.06, 0.1);
  for (int k = 0; k < 6; k++) { if (k == s) { inten = uIntensite[k]; phase = uPhase[k]; centre = uCentre[k]; coul = uCouleur[k]; } }
  // les particules d'un secteur coulent le long de l'anneau dans le sens de l'avis du bureau (la phase est intégrée
  // côté page, d'autant plus vite que l'avis est net), et s'effacent aux deux bords du secteur
  float f = fract(aDecale + 0.5 + phase) - 0.5;
  float th = centre + f * ${LARGEUR.toFixed(5)};
  float bord = smoothstep(0.5, 0.38, abs(f));
  float phi = aPhi + uTemps * 0.35 * (0.4 + aGraine);
  float rr = ${r.toFixed(3)} * aRayon * (1.0 + 0.05 * sin(uTemps * 0.8 + aGraine * 6.283));
  vec3 p = vec3((${R.toFixed(3)} + rr * cos(phi)) * cos(th), rr * sin(phi) * 0.82, (${R.toFixed(3)} + rr * cos(phi)) * sin(th));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float scintille = 0.7 + 0.3 * sin(uTemps * (1.2 + aGraine * 2.0) + aGraine * 40.0);
  gl_PointSize = uPixel * (2.0 + 2.6 * inten * scintille) * (7.4 / -mv.z);
  vCouleur = mix(vec3(0.42, 0.45, 0.52), coul, 0.35 + 0.65 * inten);
  vAlpha = (0.26 + 0.64 * inten) * (0.55 + 0.45 * scintille) * bord;
}`;
const FRAGMENT = `
varying vec3 vCouleur; varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5; float d = dot(c, c);
  if (d > 0.25) discard;
  gl_FragColor = vec4(vCouleur, vAlpha * smoothstep(0.25, 0.02, d) * 1.25);
}`;
const VERTEX_COEUR = `
attribute vec3 aDir; attribute float aGraine; attribute float aCouche;
uniform float uTemps; uniform float uBattement; uniform float uForce; uniform float uPixel;
varying float vAlpha;
void main() {
  // une coquille de particules qui bat au rythme de la conviction, et un noyau plus diffus
  float b = 0.5 + 0.5 * sin(uTemps * uBattement);
  float coquille = 0.44 * (0.94 + 0.1 * b * uForce) * (1.0 + 0.015 * sin(uTemps * 1.7 + aGraine * 30.0));
  float rayon = aCouche > 0.5 ? coquille : 0.06 + 0.3 * aGraine;
  float a = uTemps * 0.12;
  vec3 d = vec3(aDir.x * cos(a) - aDir.z * sin(a), aDir.y, aDir.x * sin(a) + aDir.z * cos(a));
  vec4 mv = modelViewMatrix * vec4(d * rayon, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (aCouche > 0.5 ? 1.6 + 1.2 * uForce : 1.2 + 1.0 * uForce) * (7.4 / -mv.z);
  vAlpha = aCouche > 0.5 ? 0.2 + 0.42 * uForce : (0.1 + 0.3 * uForce) * (1.0 - 0.5 * aGraine);
}`;
const FRAGMENT_COEUR = `
uniform vec3 uCouleur; varying float vAlpha;
void main() { vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; gl_FragColor = vec4(uCouleur, vAlpha * smoothstep(0.25, 0.0, d) * 1.5); }`;

export function creer(grille, scene, o) {
  o = o || {};
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setClearColor(0xffffff, 0);
  scene.appendChild(renderer.domElement);
  const liens = document.createElement('canvas');
  liens.className = 'liens';
  liens.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
  grille.appendChild(liens);
  const g = liens.getContext('2d');
  const s3 = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
  camera.position.set(0, 3.15, 4.6); camera.lookAt(0, -0.15, 0);
  const monde = new THREE.Group(); s3.add(monde);

  // l'anneau
  const pos = new Float32Array(N_ANNEAU * 3), sect = new Float32Array(N_ANNEAU), decale = new Float32Array(N_ANNEAU), phi = new Float32Array(N_ANNEAU), rayon = new Float32Array(N_ANNEAU), graine = new Float32Array(N_ANNEAU);
  let h = 7;
  const alea = () => { h = (h * 16807) % 2147483647; return h / 2147483647; };
  for (let i = 0; i < N_ANNEAU; i++) {
    sect[i] = i % 6; decale[i] = alea() - 0.5;
    phi[i] = alea() * Math.PI * 2; rayon[i] = Math.sqrt(0.25 + 0.75 * alea()); graine[i] = alea();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSecteur', new THREE.BufferAttribute(sect, 1)); geo.setAttribute('aDecale', new THREE.BufferAttribute(decale, 1));
  geo.setAttribute('aPhi', new THREE.BufferAttribute(phi, 1)); geo.setAttribute('aRayon', new THREE.BufferAttribute(rayon, 1)); geo.setAttribute('aGraine', new THREE.BufferAttribute(graine, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R + r + 0.2);
  const couleurs = (o.couleurs || ['#1F4DFF', '#0EA5E9', '#7C3AED', '#D97706', '#DB2777', '#0D9488']).map((c) => new THREE.Color(c));
  const uni = {
    uTemps: { value: 0 }, uPixel: { value: 1 },
    uIntensite: { value: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2] }, uPhase: { value: [0, 0, 0, 0, 0, 0] }, uCentre: { value: CENTRES.slice() }, uCouleur: { value: couleurs }
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: uni, transparent: true, depthWrite: false });
  monde.add(new THREE.Points(geo, mat));
  // le rail de l'anneau et les six séparations
  const rail = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 180 }, (_, i) => { const a = i / 180 * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R); })), new THREE.LineBasicMaterial({ color: 0x0a0f1a, transparent: true, opacity: 0.14 }));
  monde.add(rail);
  const sep = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI * 2 / 6;
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(Math.cos(a) * (R - r - 0.08), 0, Math.sin(a) * (R - r - 0.08)), new THREE.Vector3(Math.cos(a) * (R + r + 0.08), 0, Math.sin(a) * (R + r + 0.08))]), new THREE.LineBasicMaterial({ color: 0x0a0f1a, transparent: true, opacity: 0.18 }));
    sep.add(l);
  }
  monde.add(sep);
  // le cœur
  const dir = new Float32Array(N_COEUR * 3), gc = new Float32Array(N_COEUR), couche = new Float32Array(N_COEUR);
  for (let i = 0; i < N_COEUR; i++) {
    const u = alea() * 2 - 1, a = alea() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    dir[i * 3] = s * Math.cos(a); dir[i * 3 + 1] = u * 0.86; dir[i * 3 + 2] = s * Math.sin(a); gc[i] = alea(); couche[i] = i % 10 < 7 ? 1 : 0;
  }
  const geoC = new THREE.BufferGeometry();
  geoC.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_COEUR * 3), 3));
  geoC.setAttribute('aDir', new THREE.BufferAttribute(dir, 3)); geoC.setAttribute('aGraine', new THREE.BufferAttribute(gc, 1)); geoC.setAttribute('aCouche', new THREE.BufferAttribute(couche, 1));
  geoC.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const uniC = { uTemps: { value: 0 }, uBattement: { value: 1.2 }, uForce: { value: 0.2 }, uPixel: { value: 1 }, uCouleur: { value: new THREE.Color('#697284') } };
  const coeur = new THREE.Points(geoC, new THREE.ShaderMaterial({ vertexShader: VERTEX_COEUR, fragmentShader: FRAGMENT_COEUR, uniforms: uniC, transparent: true, depthWrite: false }));
  monde.add(coeur);

  // les données : l'avis de chaque bureau (score, poids), la conviction
  let donnees = { bureaux: {}, conviction: 0, decisions: [] };
  const cibleI = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2], cibleS = [0, 0, 0, 0, 0, 0], sens = [0, 0, 0, 0, 0, 0];
  let cibleCoul = new THREE.Color('#697284'), cibleForce = 0.2;
  function maj(d) {
    donnees = d || donnees;
    ORDRE.forEach((k, i) => {
      const b = (donnees.bureaux || {})[k] || { score: 0, poids: 1, conf: 0 };
      cibleI[i] = Math.max(0.08, Math.min(1, Math.abs(b.score) * (0.55 + 0.45 * Math.min(2, b.poids || 1)) * (0.6 + 0.4 * (b.conf || 0))));
      cibleS[i] = b.score >= 0 ? 1 : -1;
    });
    const c = donnees.conviction || 0;
    cibleForce = Math.min(1, 0.15 + Math.abs(c) * 1.3);
    cibleCoul = c > 0.05 ? new THREE.Color('#1F4DFF').lerp(new THREE.Color('#078C5F'), Math.min(1, Math.max(0, (c - 0.3) * 2.5))) : c < -0.05 ? new THREE.Color('#D9363E') : new THREE.Color('#697284');
  }

  // les fils, dessinés en 2D par-dessus : des bureaux (à gauche) à leur secteur, du cœur aux décisions (à droite)
  const impulsions = [];
  function impulsion(idx, couleur) { impulsions.push({ idx, t0: performance.now(), couleur: couleur || '#1F4DFF' }); }
  const v = new THREE.Vector3();
  function ecran(x, y, z) {
    v.set(x, y, z).applyMatrix4(monde.matrixWorld).project(camera);
    const rs = scene.getBoundingClientRect(), rg = grille.getBoundingClientRect();
    return { x: rs.left - rg.left + (v.x * 0.5 + 0.5) * rs.width, y: rs.top - rg.top + (-v.y * 0.5 + 0.5) * rs.height };
  }
  function courbe(a, b, c) {
    g.beginPath(); g.moveTo(a.x, a.y);
    const mx = (a.x + b.x) / 2;
    g.bezierCurveTo(mx, a.y, mx, b.y, b.x, b.y);
    g.strokeStyle = c; g.stroke();
  }
  function dessinerLiens(t) {
    const W = grille.clientWidth, Ht = grille.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (liens.width !== Math.round(W * dpr) || liens.height !== Math.round(Ht * dpr)) { liens.width = Math.round(W * dpr); liens.height = Math.round(Ht * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Ht);
    const rg = grille.getBoundingClientRect(), rsc = scene.getBoundingClientRect();
    g.lineWidth = 1;
    // les bureaux
    const lignes = o.lignesBureaux ? o.lignesBureaux() : [];
    lignes.forEach((el, i) => {
      if (!el) return;
      const rr = el.getBoundingClientRect();
      if (rr.right > rsc.left + 2) return;
      const a = { x: rr.right - rg.left, y: rr.top - rg.top + rr.height / 2 };
      const th = CENTRES[i];
      const b = ecran(Math.cos(th) * R, 0, Math.sin(th) * R);
      const inten = uni.uIntensite.value[i];
      const c = couleurs[i];
      courbe(a, b, 'rgba(' + Math.round(c.r * 255) + ',' + Math.round(c.g * 255) + ',' + Math.round(c.b * 255) + ',' + (0.14 + 0.5 * inten).toFixed(3) + ')');
      g.fillStyle = '#' + c.getHexString(); g.fillRect(b.x - 2, b.y - 2, 4, 4);
    });
    // les décisions
    const dec = o.lignesDecisions ? o.lignesDecisions() : [];
    const centre = ecran(0, 0, 0);
    dec.forEach((el, i) => {
      if (!el) return;
      const rr = el.getBoundingClientRect();
      if (rr.top - rg.top > Ht || rr.bottom < rg.top || rr.left < rsc.right - 2) return;
      const b = { x: rr.left - rg.left, y: rr.top - rg.top + Math.min(18, rr.height / 2) };
      courbe(centre, b, 'rgba(10,15,26,' + (i === 0 ? 0.28 : 0.1) + ')');
    });
    // les impulsions : un point qui court du cœur vers la décision
    const maintenant = performance.now();
    for (let k = impulsions.length - 1; k >= 0; k--) {
      const p = impulsions[k], f = (maintenant - p.t0) / 1400;
      if (f >= 1) { impulsions.splice(k, 1); continue; }
      const el = dec[p.idx];
      if (!el) continue;
      const rr = el.getBoundingClientRect();
      if (rr.left < rsc.right - 2) continue;
      const b = { x: rr.left - rg.left, y: rr.top - rg.top + Math.min(18, rr.height / 2) };
      const mx = (centre.x + b.x) / 2, u = f, w = 1 - u;
      const x = w * w * w * centre.x + 3 * w * w * u * mx + 3 * w * u * u * mx + u * u * u * b.x;
      const y = w * w * w * centre.y + 3 * w * w * u * centre.y + 3 * w * u * u * b.y + u * u * u * b.y;
      g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fillStyle = p.couleur; g.fill();
    }
  }

  // la boucle : seulement quand le cerveau est visible et la page au premier plan
  let visible = true, horloge = 0, derniere = performance.now(), arret = false;
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.01 });
  io.observe(scene);
  function taille() {
    const w = scene.clientWidth, hh = scene.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    renderer.setPixelRatio(dpr); renderer.setSize(w, hh, false);
    camera.aspect = w / Math.max(1, hh);
    // l'anneau tient dans la largeur comme dans la hauteur, dans le haut de la scène : le bas est pour la conviction
    camera.position.set(0, 3.15, 4.6).multiplyScalar(1.22 * (camera.aspect < 1.3 ? 1.3 / camera.aspect : 1));
    camera.lookAt(0, -0.1, 0);
    camera.setViewOffset(w, hh, 0, Math.round(hh * 0.12), w, hh);
    camera.updateProjectionMatrix();
    uni.uPixel.value = dpr * Math.max(0.8, Math.min(1.25, hh / 540)); uniC.uPixel.value = uni.uPixel.value;
  }
  const ro = new ResizeObserver(taille); ro.observe(scene); taille();
  function image(t) {
    if (arret) return;
    requestAnimationFrame(image);
    if (!visible || document.hidden) { derniere = t; return; }
    const dt = Math.min(0.05, (t - derniere) / 1000); derniere = t;
    if (!calme) horloge += dt;
    for (let i = 0; i < 6; i++) {
      uni.uIntensite.value[i] += (cibleI[i] - uni.uIntensite.value[i]) * Math.min(1, dt * 2.2);
      sens[i] += (cibleS[i] - sens[i]) * Math.min(1, dt * 1.5);
      if (!calme) uni.uPhase.value[i] = (uni.uPhase.value[i] + dt * (0.008 + 0.07 * uni.uIntensite.value[i]) * sens[i]) % 1;
    }
    uniC.uCouleur.value.lerp(cibleCoul, Math.min(1, dt * 2));
    uniC.uForce.value += (cibleForce - uniC.uForce.value) * Math.min(1, dt * 2);
    uniC.uBattement.value = 1.1 + 3.2 * uniC.uForce.value;
    uni.uTemps.value = horloge; uniC.uTemps.value = horloge;
    renderer.render(s3, camera);
    dessinerLiens(horloge);
  }
  requestAnimationFrame(image);
  return {
    maj, impulsion,
    detruire() { arret = true; io.disconnect(); ro.disconnect(); renderer.dispose(); geo.dispose(); geoC.dispose(); liens.remove(); renderer.domElement.remove(); }
  };
}
