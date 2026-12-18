// La ville en 3D : une île des Antilles taillée comme une maquette. Sur la coupe du bloc, la mer vue de côté et la roche ;
// dessus, la grande île et sa ville, ses plages et ses cocotiers, le volcan qui fume au fond, le phare, la marina,
// l'îlot de la Bourse au bout de l'avenue. Au centre, la tour de verre de la Direction (le Board sur le toit) ; devant,
// le campus de Novalemo, un anneau de bureaux autour d'un parc, ouvert d'un passage vers la tour ; autour, les pièces
// ouvertes des autres maisons, le Comptoir et son café, les chantiers des projets à valider, et sur les lots libres des
// quartiers de cases créoles. La ville se décore selon la saison (fetes.js), le soleil suit l'heure de la Guadeloupe.
// Chaque détail dit quelque chose de vrai : un agent assis devant un écran allumé travaille, la pierre au-dessus de sa
// tête dit son état, un fantôme attend un outil. Un message entre deux collègues, c'est l'un qui se lève et va voir
// l'autre ; un ordre, une proposition ou une décision entre gens du campus, c'est une réunion à la table du parc ; un
// message vers une autre maison ou vers Louis, c'est une enveloppe qui vole (dorée pour une décision, rouge pour une
// alerte). Ceux qui n'ont rien à faire font un tour au parc, ou passent voir leur chef.
// La caméra suit des ressorts : glisser avec élan, molette et pincement ancrés sous le doigt, double-clic pour
// s'approcher, clic sur un agent pour le suivre. Les ombres ne se recalculent que quand la maquette bouge, et la
// qualité baisse d'elle-même si l'appareil peine (résolution, puis lueur, puis ombres) : la ville reste fluide.
import { fete as feteDuJour } from './fetes.js';
import { THREE, UP, RAD, ESPACE, ILOT, DEMI, SOL, PLANCHER, PARC, MER, BLOC, Assemblage, GEO, toile, rond, textureOmbre, texturePoint, textureHalo, textureEnveloppe, textureBulle, easeOutBack, easeInOut, hasard, borne, lisse, cap, retoucher } from './ville/outils.js';
import { CAMPUS, PLACES, angPlace, SECTEURS, BANCS, BANCS_DEHORS, TABLE, LOTS, LIBRES, TOUS_LOTS, COMPTOIR, uDe, AMPLEUR, ryTangent, ryDehors, wP, tabourets } from './ville/plan.js';
import { creerRendu } from './ville/rendu.js';
import { creerPlanteur } from './ville/vegetation.js';
import { creerIle } from './ville/ile.js';
import { creerRues } from './ville/rues.js';
import { creerBatisseur } from './ville/batiments.js';

const ELEVATION = 34 * RAD;
const BASE_VUE = 64;               // hauteur visible à zoom 1 (unités du monde)
const ZOOM_MIN = 0.36, ZOOM_MAX = 4.4;
const MARCHE = 2.3;                // unités par seconde
const BOITE = GEO.BOITE;

export function creerVille(conteneur, rappels) {
  rappels = rappels || {};
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;   // ni marche, ni travellings : tout est posé
  const petit = Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
  const PR_MAX = Math.min(petit ? 1.75 : 2, devicePixelRatio || 1);
  let pr = PR_MAX;
  renderer.setPixelRatio(pr);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;           // recalculées seulement quand la maquette bouge
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  conteneur.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('tabindex', '0');
  const fondu = document.createElement('div'); fondu.className = 'fondu-bord'; conteneur.appendChild(fondu);
  const rendu = creerRendu(renderer, { echantillons: petit ? 2 : 4 });

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 900);
  let ombresSales = true;

  /* ── le ciel qui se reflète (dans le verre, l'eau, les carrosseries) ── */
  (function () {
    const pm = new THREE.PMREMGenerator(renderer);
    const sc = new THREE.Scene();
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { h: { value: new THREE.Color('#6FAEE8') }, m: { value: new THREE.Color('#E6F2FA') }, b: { value: new THREE.Color('#CDBFA4') }, s: { value: new THREE.Vector3(-0.55, 0.62, 0.55).normalize() } },
      vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 h; uniform vec3 m; uniform vec3 b; uniform vec3 s; varying vec3 vD; void main() { float y = vD.y; vec3 c = y > 0.0 ? mix(m, h, pow(y, 0.55)) : mix(m, b, pow(-y, 0.35)); c += vec3(1.0, 0.95, 0.85) * pow(max(dot(vD, s), 0.0), 90.0) * 8.0; c += vec3(1.0) * smoothstep(0.55, 0.9, sin(vD.x * 9.0) * sin(vD.z * 7.0 + 1.0)) * step(0.15, y) * 0.18; gl_FragColor = vec4(c, 1.0); }'
    })));
    scene.environment = pm.fromScene(sc, 0.025).texture;
    pm.dispose();
  })();

  /* ── les lumières : le ciel, le soleil (il suit l'heure de la Guadeloupe), une lumière d'appoint ── */
  const ciel = new THREE.HemisphereLight('#DDEBFF', '#E6D8BE', 0.55);
  scene.add(ciel);
  const soleil = new THREE.DirectionalLight('#FFF3DF', 2.9);
  soleil.castShadow = true;
  const grand = !petit && renderer.capabilities.maxTextureSize >= 8192;
  soleil.shadow.mapSize.set(grand ? 4096 : 2048, grand ? 4096 : 2048);
  const sc = soleil.shadow.camera; sc.left = -98; sc.right = 98; sc.top = 98; sc.bottom = -98; sc.near = 20; sc.far = 460;
  soleil.shadow.bias = -0.00035; soleil.shadow.normalBias = grand ? 0.03 : 0.05; soleil.shadow.radius = 2.5;
  scene.add(soleil, soleil.target);
  const appoint = new THREE.DirectionalLight('#CFE0FF', 0.35); appoint.position.set(80, 40, 60); scene.add(appoint);

  /* ── les matériaux partagés ── */
  const U = { uTemps: { value: 0 }, uNuit: { value: 0 }, uVent: { value: calme ? 0 : 1 } };
  const m = {};
  m.base = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0, envMapIntensity: 0.5 });
  // les vitres, les sols, les lampes et les phares : leur lumière vient avec la nuit (émission 0..1 : la lumière chaude
  // des pièces ; au-delà de 1,5 : la couleur propre de la pièce, pour les phares et les feux)
  m.allume = retoucher(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.08, envMapIntensity: 0.95 }), { uNuit: U.uNuit, uChaud: { value: new THREE.Color('#FFC07A') } }, function (s) {
    s.vertexShader = 'attribute float emission;\nvarying float vEm;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEm = emission;');
    s.fragmentShader = 'uniform float uNuit;\nuniform vec3 uChaud;\nvarying float vEm;\n' + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vEm > 0.001 && vEm < 1.5) diffuseColor.rgb *= 1.0 - 0.6 * uNuit;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\nif (vEm > 1.5) totalEmissiveRadiance += vColor.rgb * (0.2 + 5.0 * uNuit); else\n#endif\ntotalEmissiveRadiance += uChaud * vEm * uNuit * 2.6;');
  }, 'allume');
  m.verre = new THREE.MeshStandardMaterial({ color: '#A3C3E2', transparent: true, opacity: 0.42, roughness: 0.04, metalness: 0.35, envMapIntensity: 1.7, depthWrite: false });
  const textureReflet = () => toile(256, 256, (g) => {
    g.fillStyle = 'rgba(232,242,255,0.5)'; g.fillRect(0, 0, 256, 256);
    [[40, 26], [118, 12], [168, 40]].forEach(([x, w]) => { const d = g.createLinearGradient(x, 0, x + w, 0); d.addColorStop(0, 'rgba(255,255,255,0)'); d.addColorStop(0.5, 'rgba(255,255,255,0.9)'); d.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); g.transform(1, 0, -0.55, 1, 70, 0); g.fillStyle = d; g.fillRect(x, 0, w, 256); g.restore(); });
  });
  m.verreClair = new THREE.MeshStandardMaterial({ color: '#F4F8FF', map: textureReflet(), transparent: true, opacity: 0.3, roughness: 0.05, metalness: 0.25, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 });
  m.vitreAnneau = new THREE.MeshStandardMaterial({ color: '#DCE8FF', transparent: true, opacity: 0.24, roughness: 0.05, metalness: 0.1, depthWrite: false, envMapIntensity: 1.2 });
  m.eau = new THREE.MeshStandardMaterial({ color: '#46C6CF', roughness: 0.06, metalness: 0, envMapIntensity: 1.3, emissive: new THREE.Color('#14A3B4'), emissiveIntensity: 0.12 });
  m.ombre = new THREE.MeshBasicMaterial({ map: textureOmbre(), transparent: true, depthWrite: false });
  m.surbrillance = new THREE.MeshBasicMaterial({ color: '#2B59E8', transparent: true, opacity: 0, depthWrite: false });
  m.ecran = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  m.lampe = new THREE.MeshStandardMaterial({ color: '#F4F1EA', emissive: new THREE.Color('#FFD7A0'), emissiveIntensity: 0, roughness: 0.4 });
  m.flaque = new THREE.MeshBasicMaterial({ map: textureHalo(), color: '#FFC48A', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  m.tuileSite = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.chaud = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.fenetreNuit = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const matAmpoule = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const matHalo = new THREE.MeshBasicMaterial({ map: texturePoint('#ffffff'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const matFlux = new THREE.MeshBasicMaterial({ map: texturePoint('#ffffff'), transparent: true, depthWrite: false });
  const matPassant = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, envMapIntensity: 0.5 });
  const matOmbre = m.ombre, matBase = m.base, matChaud = m.chaud;
  const GEO_OMBRE_SOL = new THREE.PlaneGeometry(1, 1); GEO_OMBRE_SOL.rotateX(-Math.PI / 2); GEO_OMBRE_SOL.userData.partage = true;

  const monde = new THREE.Group(); scene.add(monde);
  const batiments = new Map();       // id -> { groupe, pick, ancre, centre, ... }
  const pickables = [];
  const animes = [];                 // fonctions appelées à chaque image (grues, balises, écrans, jets d'eau)
  const pieces = [];                 // planchers des pièces : où les agents marchent
  const lotDe = {};
  let campus = null, quartiers = [];
  const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1);

  function ombreSol(groupe, w, d, x, z) {
    const o = new THREE.Mesh(GEO_OMBRE_SOL, matOmbre); o.scale.set(w * 1.45, 1, d * 1.45);
    o.position.set(x, 0.05, z); o.renderOrder = 1; groupe.add(o);
  }
  function surbrillance(groupe, geo, y) {
    const mm = m.surbrillance.clone(); mm.userData.jetable = true;
    const s = new THREE.Mesh(geo, mm);
    s.rotation.x = -Math.PI / 2; s.position.y = y || 0.06; s.renderOrder = 2; groupe.add(s); return s;
  }
  function zonePick(id, type, geo, x, y, z) {
    const mm = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    mm.position.set(x, y, z); mm.updateMatrixWorld(true);
    mm.userData = { type: type, id: id }; pickables.push(mm); return mm;
  }

  /* ── l'île, les rues, les bâtiments ── */
  const planteur = creerPlanteur(U);
  const X = { monde: monde, camera: camera, U: U, m: m, planteur: planteur, calme: calme, petit: petit, animes: animes, pickables: pickables, batiments: batiments, pieces: pieces, lotDe: lotDe, geoOmbre: GEO_OMBRE_SOL, zonePick: zonePick, surbrillance: surbrillance, ombreSol: ombreSol };
  const ile = creerIle(X);
  const rues = creerRues(X);
  const batir = creerBatisseur(X);
  // les géométries partagées (arbres, voitures, bateaux) ne partent jamais avec un bâtiment
  scene.traverse(function (o) { if (o.isInstancedMesh && o.geometry) o.geometry.userData.partage = true; });

  /* ── qui va où ── */
  function attribuerLots(cos) {
    Object.keys(lotDe).forEach(function (k) { delete lotDe[k]; });
    const pris = new Set();
    cos.forEach(function (c) { if (LOTS[c.id]) { lotDe[c.id] = LOTS[c.id]; pris.add(LOTS[c.id].join(',')); } });
    const libres = Object.keys(LOTS).filter(function (k) { return k !== 'novalemo' && k !== 'bourse' && !pris.has(LOTS[k].join(',')); }).map(function (k) { return LOTS[k]; }).concat(LIBRES);
    cos.forEach(function (c) { if (!lotDe[c.id]) lotDe[c.id] = libres.shift() || [0, -ESPACE * 1.6]; });
  }
  function liberer(groupe) {
    groupe.traverse(function (o) {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && o.geometry !== BOITE && !(o.geometry.userData && o.geometry.userData.partage)) o.geometry.dispose();
      if (o.material && o.material.userData && o.material.userData.jetable) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }

  /* ── les agents : des petits personnages en pâte, instanciés ── */
  const GEO_CORPS = new THREE.CapsuleGeometry(0.42, 0.52, 3, 11);
  const GEO_TETE = new THREE.SphereGeometry(0.38, 14, 10);
  const GEO_OEIL = new THREE.IcosahedronGeometry(0.058, 0);
  const GEO_STATUT = new THREE.OctahedronGeometry(0.17, 0);
  const GEO_OMBRE = new THREE.PlaneGeometry(1.3, 1.3); GEO_OMBRE.rotateX(-Math.PI / 2);
  const matAgent = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0, envMapIntensity: 0.7 });
  const matFantome = new THREE.MeshStandardMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.34, roughness: 0.4, depthWrite: false, emissive: new THREE.Color('#C9D8FF'), emissiveIntensity: 0.25 });
  const matOeil = new THREE.MeshBasicMaterial({ color: '#1E2638' });
  const matStatut = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2) });
  let agents = [];
  const parId = new Map();
  let inst = null;
  const posAgent = new Map();       // id -> Vector3 (au-dessus de la tête), pour les messages et les étiquettes
  const COUL_STATUT = { working: '#3D6BFF', waiting: '#F2B543', error: '#FF5A60', paused: '#A5B0C2' };
  const GRIS_PAUSE = new THREE.Color('#B8C2D2'), BLANC = new THREE.Color('#ffffff');
  const C_STATUT = {}; Object.keys(COUL_STATUT).forEach(function (k) { C_STATUT[k] = new THREE.Color(COUL_STATUT[k]); });

  function poserAgents(liste) {
    if (inst) { Object.values(inst).forEach(function (m) { if (m && m.isMesh) { monde.remove(m); m.dispose(); } }); inst = null; }
    posAgent.clear(); parId.clear();
    const actifs = liste.filter(function (a) { return a.kind !== 'attente'; });
    const fant = liste.filter(function (a) { return a.kind === 'attente'; });
    const n = Math.max(1, actifs.length), nf = Math.max(1, fant.length);
    inst = {
      corps: new THREE.InstancedMesh(GEO_CORPS, matAgent, n), tete: new THREE.InstancedMesh(GEO_TETE, matAgent, n), yeux: new THREE.InstancedMesh(GEO_OEIL, matOeil, n * 2),
      statut: new THREE.InstancedMesh(GEO_STATUT, matStatut, n), ombres: new THREE.InstancedMesh(GEO_OMBRE, matOmbre, n),
      fantomeC: new THREE.InstancedMesh(GEO_CORPS, matFantome, nf), fantomeT: new THREE.InstancedMesh(GEO_TETE, matFantome, nf)
    };
    inst.corps.count = inst.tete.count = inst.statut.count = inst.ombres.count = actifs.length; inst.yeux.count = actifs.length * 2;
    inst.fantomeC.count = inst.fantomeT.count = fant.length;
    inst.fantomeC.renderOrder = inst.fantomeT.renderOrder = 4; inst.ombres.renderOrder = 1;
    Object.values(inst).forEach(function (m) { m.frustumCulled = false; monde.add(m); });
    inst.ids = actifs.map(function (a) { return a.id; }); inst.idsF = fant.map(function (a) { return a.id; });
    agents = liste.map(function (a, i) { return Object.assign({}, a, { ph: i * 1.37 + (a.seat || 0) * 0.71 }); });
    agents.forEach(function (a) { parId.set(a.id, a); });
    placerAgents();
  }
  // où est chacun : à sa place sur l'anneau du campus, à son poste dans sa pièce, ou autour de la table du Board
  function placerAgents() {
    const parCo = {};
    agents.forEach(function (a) { (parCo[a.company_id] = parCo[a.company_id] || []).push(a); });
    Object.keys(parCo).forEach(function (cid) {
      const b = batiments.get(cid);
      parCo[cid].sort(function (x, y) { return (x.seat || 0) - (y.seat || 0); }).forEach(function (a, i) {
        a.bat = cid; a.couloir = null; a.ecran = null; a.f = null;
        if (b && b.campus && b.places.has(a.id)) {
          const k = b.places.get(a.id), f = angPlace(k);
          a.lieu = 'campus'; a.f = f; a.place = k; a.secteur = b.service.get(a.id);
          const s = SECTEURS.find(function (x) { return x.id === a.secteur; }); if (s) { a.couleur = '#' + new THREE.Color(s.ton).lerp(new THREE.Color('#ffffff'), 0.18).getHexString(); a.c3 = null; }
          a.siege = wP(CAMPUS.siege, f, PLANCHER + 0.42); a.rySiege = ryDehors(f);
          a.debout = wP(CAMPUS.siege - 0.62, f, PLANCHER); a.couloir = wP(CAMPUS.couloir, f, PLANCHER);
          a.ecran = b.ecrans[k];
          return;
        }
        if (b && b.campus) { const f = 20 + i * 31; a.lieu = 'parc'; a.siege = a.debout = wP(CAMPUS.allee + 1.0, f, PARC); a.rySiege = ryTangent(f); return; }
        if (b && b.sieges) { const s = b.sieges[i % b.sieges.length]; a.lieu = 'board'; a.siege = a.debout = new THREE.Vector3(s.x, s.y + 0.42, s.z); a.rySiege = s.ry; a.solFixe = s.y - 0.22; return; }
        if (b && b.etages && b.etages[i]) { const p = b.etages[i]; a.lieu = 'etage'; a.siege = new THREE.Vector3(p.x, p.y + 0.42, p.z); a.rySiege = p.ry; a.debout = new THREE.Vector3(p.dx, p.y, p.dz); a.solFixe = p.y; a.ecran = p.ecran; return; }
        if (b && b.postes && b.postes[i]) { const p = b.postes[i]; a.lieu = 'piece'; a.siege = new THREE.Vector3(p.x, p.y + 0.42, p.z); a.rySiege = Math.PI; a.debout = new THREE.Vector3(p.x + 0.95, p.y, p.z); a.couloir = new THREE.Vector3(p.x + 0.95, p.y, b.allee); a.ecran = p.ecran; return; }
        a.lieu = 'libre'; a.siege = a.debout = new THREE.Vector3((b ? b.x : 0) + (i % 4) * 1.4, PLANCHER, (b ? b.z : 0) + Math.floor(i / 4) * 1.4); a.rySiege = 0;
      });
    });
    agents.forEach(function (a) { const r = repos(a, 0); a.pos = r.pos.clone(); a.ry = a.ryCible = r.ry; a.mouv = a.pause = a.regard = null; a.activite = null; a.phase = 0; a.marche = false; a.assis = assisAuRepos(a); });
    marcheurs = 0; promeneurs = 0; tableLibre = true; bancsPris.clear();
    bulles.forEach(function (b) { b.fin = 0; });
  }
  const assisAuRepos = function (a) { return a.kind !== 'attente' && (a.status === 'working' || a.status === 'paused' || a.lieu === 'board'); };
  const versCamera = function () { return Math.atan2(Math.cos(vue.az * RAD), Math.sin(vue.az * RAD)); };
  function repos(a, t) {
    if (assisAuRepos(a)) return { pos: a.siege, ry: a.rySiege, assis: true };
    return { pos: a.debout, ry: a.regard ? cap(a.pos || a.debout, a.regard) : versCamera() + Math.sin(t * 0.6 + a.ph) * 0.3, assis: false };
  }
  function hauteurSol(a) {
    if (a.lieu === 'board' || a.lieu === 'etage') return a.solFixe;
    const x = a.pos.x, z = a.pos.z;
    if (campus) {
      const dx = x - CAMPUS.x, dz = z - CAMPUS.z, r = Math.hypot(dx, dz);
      if (r >= CAMPUS.r - 0.05 && r <= CAMPUS.R + 0.05 && uDe(Math.atan2(dz, dx) / RAD) <= AMPLEUR) return PLANCHER;
    }
    for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.d / 2) return PLANCHER; }
    return PARC;
  }

  /* ── la vie du campus : se lever, marcher, parler, s'asseoir au parc ── */
  let marcheurs = 0, promeneurs = 0, tableLibre = true, prochaineBalade = 4, prochaineVisite = 18;
  const bancsPris = new Set();
  const libre = function (a) { return !!a && !calme && !a.activite && !a.mouv && !a.pause && a.kind !== 'attente' && a.status !== 'paused' && a.status !== 'error' && (a.lieu === 'campus' || a.lieu === 'piece') && a.apparition == null; };
  function commencer(a, nom) { a.activite = nom; marcheurs++; }
  function finir(a) { if (a.activite) { a.activite = null; marcheurs = Math.max(0, marcheurs - 1); } }
  function lancer(a, pts, apres, vitesse) { a.mouv = { pts: pts, i: 0, vitesse: vitesse || MARCHE, apres: apres }; }
  const longueur = function (de, pts) { let l = 0, p = de; pts.forEach(function (q) { l += p.distanceTo(q); p = q; }); return l; };
  function arcCouloir(fa, fb) {
    const ua = uDe(fa), ub = uDe(fb), pts = [];
    const n = Math.max(1, Math.ceil(Math.abs(ub - ua) / 6));
    for (let i = 1; i <= n; i++) pts.push(wP(CAMPUS.couloir, CAMPUS.f0 + ua + (ub - ua) * i / n, PLANCHER));
    return pts;
  }
  function arcAllee(fa, fb) {
    const d = ((fb - fa) % 360 + 540) % 360 - 180, pts = [];
    const n = Math.max(1, Math.ceil(Math.abs(d) / 9));
    for (let i = 1; i <= n; i++) pts.push(wP(CAMPUS.allee, fa + d * i / n, PARC));
    return pts;
  }
  const porteProche = function (f) { return CAMPUS.portes.slice().sort(function (p, q) { return Math.abs(uDe(f) - uDe(p)) - Math.abs(uDe(f) - uDe(q)); })[0]; };
  // de sa place jusqu'à l'allée du parc, à l'angle voulu : le couloir, la porte la plus proche, l'allée ronde
  function versParc(a, fDest) {
    const p = porteProche(a.f);
    return [a.couloir.clone()].concat(arcCouloir(a.f, p), [wP(CAMPUS.r - 0.55, p, PARC), wP(CAMPUS.allee, p, PARC)], arcAllee(p, fDest));
  }
  function regarder(a, point, duree) { a.regard = { x: point.x, z: point.z }; a.regardFin = horloge + duree; }
  // Aller voir un collègue : à côté de son poste, le temps d'échanger, puis retour
  function visite(A, B) {
    if (!libre(A) || !B || B.bat !== A.bat || B.lieu !== A.lieu || marcheurs >= 8 || A === B) return false;
    let aller;
    if (A.lieu === 'campus') {
      const sens = uDe(B.f) >= uDe(A.f) ? -1 : 1, fB = B.f + sens * 3.6;
      aller = [A.couloir.clone()].concat(arcCouloir(A.f, fB), [wP(CAMPUS.siege - 0.72, fB, PLANCHER)]);
    } else {
      const cote = B.siege.x + (A.siege.x < B.siege.x ? -1.15 : 1.15);
      aller = [A.couloir.clone(), new THREE.Vector3(cote, PLANCHER, A.couloir.z), new THREE.Vector3(cote, PLANCHER, B.siege.z + 0.35)];
    }
    const retour = aller.slice(0, -1).reverse();
    commencer(A, 'visite');
    lancer(A, aller, function () {
      const d = 4.6;
      A.pause = { fin: horloge + d, ry: cap(A.pos, B.pos), apres: function () { lancer(A, retour, function () { finir(A); }); } };
      regarder(B, A.pos, d);
      parler(A, horloge, horloge + d / 2); parler(B, horloge + d / 2, horloge + d);
    });
    return true;
  }
  // Une réunion à la table du parc : chacun y va, ils s'assoient, échangent, et rentrent
  function reunion(A, B) {
    if (!campus || A.lieu !== 'campus' || B.lieu !== 'campus' || !libre(A) || !libre(B) || !tableLibre || marcheurs > 6 || A === B) return false;
    const tb = tabourets();
    const chemins = [A, B].map(function (X, k) {
      const s = tb[k], fs = Math.atan2(s.z - CAMPUS.z, s.x - CAMPUS.x) / RAD;
      return versParc(X, fs).concat([new THREE.Vector3(s.x, SOL + 0.34, s.z)]);
    });
    const arrivee = Math.max(longueur(A.pos, chemins[0]), longueur(B.pos, chemins[1])) / MARCHE;
    const debut = horloge + arrivee + 0.4, fin = debut + 7.5;
    tableLibre = false;
    let rentres = 0;
    [A, B].forEach(function (X, k) {
      commencer(X, 'reunion');
      const retour = chemins[k].slice(0, -1).reverse();
      lancer(X, chemins[k], function () {
        X.pause = { fin: fin, ry: tb[k].ry, assis: true, apres: function () { lancer(X, retour, function () { finir(X); if (++rentres === 2) tableLibre = true; }); } };
      });
    });
    parler(A, debut, debut + 2.4); parler(B, debut + 2.4, debut + 4.8); parler(A, debut + 4.8, fin - 0.3);
    return true;
  }
  // Un tour au parc : un banc libre (parfois dehors, près du passage), quelques secondes assis, et retour
  function promenade(a) {
    if (!campus || !libre(a) || a.lieu !== 'campus' || marcheurs >= 8 || promeneurs >= 3) return false;
    const dehors = Math.random() < 0.3;
    const places = [];
    (dehors ? BANCS_DEHORS : BANCS).forEach(function (f) { [-1, 1].forEach(function (s) { const cle = f + ':' + s; if (!bancsPris.has(cle)) places.push({ f: f, s: s, cle: cle }); }); });
    if (!places.length) return false;
    const pl = places[Math.floor(Math.random() * places.length)];
    let ch, ry;
    if (dehors) {
      const fp = pl.f + pl.s * 2.3;
      ch = versParc(a, CAMPUS.porte).concat([wP(CAMPUS.r - 0.2, CAMPUS.porte, PARC), wP(CAMPUS.R + 0.7, CAMPUS.porte, PARC), wP(15.1, fp, SOL + 0.36)]);
      ry = ryDehors(pl.f);
    } else {
      const fp = pl.f + pl.s * 3.6;
      ch = versParc(a, fp).concat([wP(6.65, fp, SOL + 0.36)]);
      ry = ryTangent(pl.f);
    }
    const retour = ch.slice(0, -1).reverse();
    commencer(a, 'promenade'); promeneurs++; bancsPris.add(pl.cle);
    lancer(a, ch, function () {
      a.pause = { fin: horloge + 6 + Math.random() * 4, ry: ry, assis: true, apres: function () { bancsPris.delete(pl.cle); lancer(a, retour, function () { finir(a); promeneurs--; }, 1.9); } };
    }, 1.9);
    return true;
  }
  // Le rythme du campus quand rien n'arrive : une balade de temps en temps, une question au chef
  function vivre() {
    if (calme || intro || !agents.length) return;
    if (horloge > prochaineBalade) {
      prochaineBalade = horloge + 13 + Math.random() * 12;
      const c = agents.filter(function (a) { return a.lieu === 'campus' && a.status === 'idle' && libre(a); });
      if (c.length) promenade(c[Math.floor(Math.random() * c.length)]);
    }
    if (horloge > prochaineVisite) {
      prochaineVisite = horloge + 24 + Math.random() * 20;
      const c = agents.filter(function (a) { return a.status === 'idle' && libre(a) && a.parent_id && parId.get(a.parent_id) && parId.get(a.parent_id).bat === a.bat; });
      if (c.length) { const a = c[Math.floor(Math.random() * c.length)]; visite(a, parId.get(a.parent_id)); }
    }
  }
  // chaque image : chacun avance sur son chemin, attend, ou rejoint doucement sa place
  function avancerAgent(a, t, dt) {
    if (a.mouv) {
      let reste = a.mouv.vitesse * dt;
      while (reste > 0 && a.mouv) {
        const m = a.mouv, c = m.pts[m.i], d = a.pos.distanceTo(c);
        if (d <= reste) { a.pos.copy(c); reste -= d; m.i++; if (m.i >= m.pts.length) { a.mouv = null; if (m.apres) m.apres(); } }
        else { a.pos.lerp(c, reste / d); reste = 0; }
      }
      if (a.mouv) { const c = a.mouv.pts[a.mouv.i], dx = c.x - a.pos.x, dz = c.z - a.pos.z; if (dx * dx + dz * dz > 1e-4) a.ryCible = Math.atan2(dx, dz); }
      a.marche = !!a.mouv; a.assis = false;
    } else if (a.pause) {
      a.marche = false; a.assis = !!a.pause.assis;
      if (a.pause.ry != null) a.ryCible = a.pause.ry;
      if (t >= a.pause.fin) { const p = a.pause; a.pause = null; if (p.apres) p.apres(); }
    } else {
      if (a.regard && t > a.regardFin) a.regard = null;
      const r = repos(a, t), d = a.pos.distanceTo(r.pos);
      if (d > 0.012) {
        a.pos.lerp(r.pos, Math.min(1, 2.2 * dt / d));
        if (d > 0.3) { a.ryCible = Math.atan2(r.pos.x - a.pos.x, r.pos.z - a.pos.z); a.marche = true; } else { a.ryCible = r.ry; a.marche = false; }
        a.assis = r.assis && d < 0.3;
      } else { a.pos.copy(r.pos); a.ryCible = r.ry; a.marche = false; a.assis = r.assis; }
    }
    let dy = a.ryCible - a.ry; dy = ((dy + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    a.ry += dy * Math.min(1, dt * 9);
    if (a.marche) a.phase += dt * 10.5;
  }
  const _tete = new THREE.Vector3(), _co = new THREE.Vector3();
  function majAgents(t, dt) {
    if (!inst) return;
    let i = 0, f = 0;
    for (let k = 0; k < agents.length; k++) {
      const a = agents[k];
      if (!a.pos) continue;
      if (dt) avancerAgent(a, t, dt);
      const app = a.apparition, ech = app != null ? Math.max(0.001, app) : 1;
      let bob = 0;
      if (a.marche) bob = Math.abs(Math.sin(a.phase)) * 0.085;
      else if (a.assis && a.status === 'working') bob = Math.abs(Math.sin(t * 6 + a.ph)) * 0.04;
      else if (!a.assis && a.kind !== 'attente') bob = Math.sin(t * 1.4 + a.ph) * 0.02;
      let saut = 0;
      if (a.saut) { const s = (t - a.saut) / 0.45; if (s >= 1 || s < 0) a.saut = 0; else saut = Math.sin(Math.PI * s) * 0.45; }
      const y0 = a.pos.y + bob + saut + (app != null ? (app - 1) * 1.5 : 0);
      _q.setFromEuler(_e.set(a.marche ? 0.1 : 0, a.ry, a.marche ? Math.sin(a.phase) * 0.06 : 0, 'YXZ'));
      _s.setScalar(ech); _p.set(a.pos.x, y0, a.pos.z);
      _tete.set(0, 1.5 * ech, 0).applyQuaternion(_q).add(_p);
      if (a.kind === 'attente') {
        _v.set(0, 0.68 * ech, 0).applyQuaternion(_q).add(_p); _m.compose(_v, _q, _s); inst.fantomeC.setMatrixAt(f, _m);
        _m.compose(_tete, _q, _s); inst.fantomeT.setMatrixAt(f, _m);
        f++;
      } else {
        if (!a.c3 || a.c3s !== a.status) { a.c3 = new THREE.Color(a.couleur || '#9DB4FF'); if (a.status === 'paused') a.c3.lerp(GRIS_PAUSE, 0.65); a.c3s = a.status; }
        _v.set(0, 0.68 * ech, 0).applyQuaternion(_q).add(_p); _m.compose(_v, _q, _s); inst.corps.setMatrixAt(i, _m); inst.corps.setColorAt(i, a.c3);
        _m.compose(_tete, _q, _s); inst.tete.setMatrixAt(i, _m); inst.tete.setColorAt(i, a.c3);
        for (let j = 0; j < 2; j++) { _v.set((j ? 0.14 : -0.14) * ech, 1.55 * ech, 0.34 * ech).applyQuaternion(_q).add(_p); _m.compose(_v, _q, _s); inst.yeux.setMatrixAt(i * 2 + j, _m); }
        const cs = C_STATUT[a.status];
        const pulse = a.status === 'working' ? 1 + 0.25 * Math.sin(t * 4 + a.ph) : 1;
        _m.compose(_v.set(_tete.x, _tete.y + 0.78 * ech + (a.status === 'working' ? Math.sin(t * 2.4 + a.ph) * 0.06 : 0), _tete.z), _q.setFromAxisAngle(UP, t * 1.7 + a.ph), _s.setScalar(cs ? ech * pulse : 0.0001)); inst.statut.setMatrixAt(i, _m);
        inst.statut.setColorAt(i, cs || BLANC);
        const sol = hauteurSol(a);
        _m.compose(_v.set(a.pos.x, sol + 0.025, a.pos.z), _q.identity(), _s.setScalar(ech * (a.marche ? 0.9 + 0.1 * Math.cos(a.phase * 2) : 1))); inst.ombres.setMatrixAt(i, _m);
        i++;
      }
      const pa = posAgent.get(a.id); if (pa) pa.set(_tete.x, _tete.y + 0.4, _tete.z); else posAgent.set(a.id, new THREE.Vector3(_tete.x, _tete.y + 0.4, _tete.z));
    }
    ['corps', 'tete', 'yeux', 'statut', 'ombres', 'fantomeC', 'fantomeT'].forEach(function (k) { inst[k].instanceMatrix.needsUpdate = true; if (inst[k].instanceColor) inst[k].instanceColor.needsUpdate = true; });
  }

  /* ── la vie de la ville : le café du Comptoir, les passants, les fêtes, la lumière entre les maisons ── */
  // Les passants ne sont pas des agents : ni yeux ni voyant, on ne les choisit pas. Les échanges de lumière entre le
  // Comptoir et le Studio s'accélèrent quand leurs agents travaillent, et un message de l'un à l'autre les fait briller ;
  // un fil plus haut relie le toit du Comptoir au Board. Les décorations suivent le calendrier (fetes.js).
  let vie = null, feteId = null, prochaineFete = 0, fluxCible = 0.35, flux = 0.35, fluxSursaut = -9;
  const forceFete = (function () { try { return new URLSearchParams(location.search).get('fete'); } catch (e) { return null; } })();
  const PEAU = ['#F1D3B8', '#D9A982', '#B07B57', '#8D5A3B', '#E8C39E', '#C68E64'];
  const HABITS = ['#E9E2D6', '#CBD5E3', '#F2D7C2', '#D9CFE8', '#C9DDD3', '#F3E6B8', '#B8C7DD', '#EBD3D3', '#DCE3EA', '#F5C9A9', '#A9C4E8'];
  const GEO_PANNEAU = new THREE.PlaneGeometry(1, 1);
  const GEO_AMPOULE = new THREE.IcosahedronGeometry(0.12, 0);
  const GEO_FANION = (function () { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.21, 0, 0, 0.21, 0, 0, 0, -0.44, 0], 3)); g.computeVertexNormals(); return g; })();
  const ILES = [-ESPACE, 0, ESPACE];
  function solPassant(x, z) { return ILES.some(function (c) { return Math.abs(x - c) <= ILOT / 2; }) && ILES.some(function (c) { return Math.abs(z - c) <= ILOT / 2; }) ? SOL : 0.07; }
  // une boîte penchée (centrée), pour les auvents et les toits des chalets
  function pente(asm, w, h, d, x, y, z, couleur, rx, rz) {
    return asm.ajouter(BOITE, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, 0, rz || 0)), new THREE.Vector3(w, h, d)), couleur);
  }
  // une guirlande qui pend entre deux points
  function chainette(A, B, n, fleche) {
    const pts = [];
    for (let i = 0; i <= n + 1; i++) { const t = i / (n + 1); pts.push(new THREE.Vector3(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t - fleche * 4 * t * (1 - t), A.z + (B.z - A.z) * t)); }
    return pts;
  }
  function avancerPassant(p, t, dt) {
    if (p.pause) {
      p.marche = false;
      if (p.pause.ry != null) p.ryCible = p.pause.ry;
      if (t >= p.pause.fin) p.pause = null;
    } else {
      let reste = p.vitesse * dt, garde = 0;
      while (reste > 1e-6 && garde++ < 4) {
        const c = p.chemin[p.i], dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz);
        if (d <= reste) {
          p.pos.x = c.x; p.pos.z = c.z; reste -= d;
          if (p.boucle) p.i = (p.i + 1) % p.chemin.length;
          else { if (p.i + p.sens < 0 || p.i + p.sens >= p.chemin.length) p.sens = -p.sens; p.i += p.sens; }
          if (c.arret && Math.random() < (c.arret.chance || 0.55)) { p.pause = { fin: t + c.arret.duree * (0.7 + Math.random() * 0.7), ry: c.arret.ry }; break; }
        } else { p.pos.x += dx / d * reste; p.pos.z += dz / d * reste; p.ryCible = Math.atan2(dx, dz); reste = 0; }
      }
      p.marche = !p.pause;
      if (p.marche) p.phase += dt * 9;
    }
    let d = p.ryCible - p.ry; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    p.ry += d * Math.min(1, dt * 7);
  }
  function construireVie() {
    if (vie) { monde.remove(vie.groupe); vie.jeter(); vie = null; }
    const fe = feteDuJour(new Date(), window.__tourFete || forceFete);
    feteId = fe ? fe.id : 'aucune';
    const grp = new THREE.Group(); monde.add(grp);
    const geos = [], mats = [], anim = [];
    const garder = function (o) { (o.isMaterial ? mats : geos).push(o); return o; };
    const r = hasard(31), choix = function (l) { return l[Math.floor(r() * l.length) % l.length]; };
    const cpt = batiments.get('comptoir'), studio = batiments.get('studio3d'), tour = batiments.get('groupe');
    const L = cpt ? cpt.lot : null;
    const P = function (lx, y, lz) { return new THREE.Vector3(L.x + lx, y, L.z + lz); };
    const a = new Assemblage(), chaud = new Assemblage();
    const ampoules = [], fanions = [], fils = [], passants = [];
    const statique = function (pos, ry, assis, sol, danse) { passants.push({ pos: pos, ry: ry, ryCible: ry, assis: !!assis, sol: sol, danse: !!danse, ph: r() * 6, habit: choix(HABITS), peau: choix(PEAU) }); };
    const marcher = function (chemin, n, boucle, vitesse) {
      if (!chemin || chemin.length < 2) return;
      for (let k = 0; k < n; k++) {
        const nseg = boucle ? chemin.length : chemin.length - 1, seg = Math.floor(r() * nseg) % nseg, u = r();
        const A = chemin[seg], B = chemin[(seg + 1) % chemin.length];
        const sens = boucle ? 1 : (r() < 0.5 ? 1 : -1);
        const p = { chemin: chemin, boucle: boucle, sens: sens, i: sens > 0 ? (seg + 1) % chemin.length : seg, pos: new THREE.Vector3(A.x + (B.x - A.x) * u, 0, A.z + (B.z - A.z) * u), phase: r() * 6, ph: r() * 6, vitesse: (vitesse || 1.15) * (0.85 + r() * 0.3), habit: choix(HABITS), peau: choix(PEAU) };
        p.ry = p.ryCible = Math.atan2(chemin[p.i].x - p.pos.x, chemin[p.i].z - p.pos.z) || 0;
        passants.push(p);
      }
    };
    const ampoule = function (p, palette, k) { ampoules.push({ p: p, c: new THREE.Color(palette[k % palette.length]), ph: r() * 6.28, w: 1.4 + r() * 2.6 }); };
    const guirlande = function (A, B, n, fleche, palette, k0) {
      const pts = chainette(A, B, n, fleche);
      fils.push(pts);
      pts.slice(1, -1).forEach(function (p, k) {
        if (fe.fanions) { const d = B.clone().sub(A); fanions.push({ p: p, c: new THREE.Color(fe.fanions[(k + (k0 || 0)) % fe.fanions.length]), ry: Math.atan2(-d.z, d.x) }); }
        else ampoule(p.clone().add(new THREE.Vector3(0, -0.12, 0)), palette, k + (k0 || 0));
      });
    };

    if (cpt) {
      // le café du Comptoir : un kiosque au coin du parvis (son comptoir regarde l'avenue), une terrasse sous parasols
      const kx = 7.9, kz = 7.7, y0 = SOL + 0.05;
      a.boite(2.6, 2.3, 2.2, L.x + kx, y0, L.z + kz, '#FFFFFF'); a.boite(2.75, 0.14, 2.35, L.x + kx, y0 + 2.3, L.z + kz, '#EFE4D3');
      a.boite(2.2, 0.95, 0.45, L.x + kx, y0, L.z + kz + 1.3, '#E6D6BE'); a.boite(2.3, 0.07, 0.55, L.x + kx, y0 + 0.95, L.z + kz + 1.3, '#FFFFFF');
      chaud.boite(2.0, 1.05, 0.04, L.x + kx, y0 + 1.05, L.z + kz + 1.11, '#FFDFA8');
      a.boite(0.42, 0.5, 0.34, L.x + kx - 0.65, y0 + 1.02, L.z + kz + 1.32, '#3B4659'); a.cylindre(0.07, 0.14, L.x + kx + 0.2, y0 + 1.02, L.z + kz + 1.35, '#FFFFFF', true);
      for (let i = 0; i < 5; i++) pente(a, 2.9 / 5, 0.07, 1.3, L.x + kx - 1.45 + (i + 0.5) * 2.9 / 5, y0 + 2.12, L.z + kz + 1.68, i % 2 ? '#FFFFFF' : '#F59E0B', 0.34);
      const tCafe = toile(256, 72, function (g) { rond(g, 2, 2, 252, 68, 14); g.fillStyle = '#141B2B'; g.fill(); g.fillStyle = '#FFE7C2'; g.font = '800 40px Inter, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CAFÉ', 128, 38); });
      const panCafe = new THREE.Mesh(garder(new THREE.PlaneGeometry(1.7, 0.48)), garder(new THREE.MeshBasicMaterial({ map: tCafe, transparent: true, toneMapped: false })));
      panCafe.position.set(L.x + kx, y0 + 2.72, L.z + kz + 0.6); grp.add(panCafe);
      a.boite(1.8, 0.04, 0.06, L.x + kx, y0 + 2.44, L.z + kz + 0.58, '#C9D2DF');
      statique(new THREE.Vector3(L.x + kx + 0.45, 0, L.z + kz + 0.6), 0, false, y0);                  // le barista
      [[1.5, 6.6], [4.1, 6.6], [2.8, 8.75]].forEach(function (t, k) {
        const tx = L.x + t[0], tz = L.z + t[1];
        a.disque(0.5, 0.06, tx, y0 + 0.8, tz, '#FFFFFF'); a.cylindre(0.05, 0.8, tx, y0, tz, '#A9B1BC', true);
        [-1, 1].forEach(function (s) { a.boite(0.44, 0.08, 0.44, tx + s * 0.8, y0 + 0.47, tz, '#D9C29D'); a.boite(0.08, 0.5, 0.44, tx + s * 1.0, y0 + 0.5, tz, '#D9C29D'); });
        a.cylindre(0.04, 2.0, tx, y0 + 0.86, tz, '#B8C2D0', true); a.cone(1.15, 0.42, tx, y0 + 2.7, tz, k % 2 ? '#F7B34C' : '#FFF6E8');
        statique(new THREE.Vector3(tx - 0.78, 0, tz), Math.PI / 2, true, y0);
        if (k !== 1) statique(new THREE.Vector3(tx + 0.78, 0, tz), -Math.PI / 2, true, y0);
      });
      // des clients au magasin, derrière la vitrine
      const zv = cpt.z + cpt.d / 2, xv = cpt.x + cpt.w / 2, ys = SOL + COMPTOIR.socle;
      [[-5.6, 0], [-3.8, 0.2], [2.4, 0], [4.3, -0.15]].forEach(function (c) { statique(new THREE.Vector3(cpt.x + c[0], 0, zv - 1.15 + c[1]), Math.PI, false, ys); });
      statique(new THREE.Vector3(xv - 1.45, 0, cpt.z - 3.0), -Math.PI / 2, false, ys);
      // les passants du parvis : de l'avenue au kiosque, le long de la rue du Studio
      const marche = !!(fe && fe.marche), ZC = [-8.2, -5.2, -2.2];
      const parvis = [{ x: L.x - 9.6, z: L.z + 10.0 }, { x: L.x + 2.8, z: L.z + 10.0 }, { x: L.x + 7.9, z: L.z + 10.05, arret: { duree: 4, ry: Math.PI, chance: 0.6 } }, { x: L.x + 9.75, z: L.z + 10.0 }];
      if (studio) parvis.push({ x: L.x + 13.5, z: studio.z + studio.d / 2 + 1.0 }, { x: studio.x - studio.w / 2 + 1.0, z: studio.z + studio.d / 2 + 1.0 }, { x: studio.x + studio.w / 2 - 1.0, z: studio.z + studio.d / 2 + 1.0 });
      marcher(parvis, 5, false, 1.15);
      const rue = [{ x: L.x + 9.75, z: L.z + 9.0 }].concat(ZC.slice().reverse().map(function (cz) { return { x: L.x + 9.75, z: L.z + cz, arret: marche ? { duree: 3.5, ry: -Math.PI / 2, chance: 0.75 } : null }; }), [{ x: L.x + 9.75, z: L.z - 10.0 }]);
      marcher(rue, marche ? 4 : 2, false, 1.0);
      // le marché de Noël : trois chalets le long de la façade, face à la rue du Studio
      if (marche) {
        const PAL = fe.ampoules || ['#FFE3A3'];
        ZC.forEach(function (cz, k) {
          const cx = L.x + 7.5, zz = L.z + cz;
          a.boite(2.0, 1.9, 2.6, cx, y0, zz, '#E6CBA4');
          pente(a, 1.36, 0.1, 3.0, cx + 0.58, y0 + 2.36, zz, '#B5654A', 0, -0.55); pente(a, 1.36, 0.1, 3.0, cx - 0.58, y0 + 2.36, zz, '#B5654A', 0, 0.55);
          a.boite(0.12, 0.12, 3.0, cx, y0 + 2.7, zz, '#FFFFFF');
          chaud.boite(0.04, 0.85, 1.9, cx + 1.02, y0 + 0.95, zz, '#FFD59A');
          a.boite(0.5, 0.08, 2.1, cx + 1.22, y0 + 0.9, zz, '#C9A57A');
          for (let j = 0; j < 4; j++) a.boite(0.28, 0.2 + (j % 2) * 0.1, 0.32, cx + 1.22, y0 + 0.98, zz - 0.75 + j * 0.5, ['#E15554', '#FFD23F', '#F7F3EA', '#36C98A'][(j + k) % 4]);
          for (let j = 0; j < 7; j++) ampoule(new THREE.Vector3(cx + 1.16, y0 + 2.0, zz - 1.4 + j * 0.467), PAL, j + k);
          statique(new THREE.Vector3(cx + 0.45, 0, zz + 0.2), Math.PI / 2, false, y0);             // le marchand
        });
      }
      // le sapin, devant le magasin
      if (fe && fe.sapin) {
        const sx = L.x - 6.4, sz = L.z + 7.7;
        a.cylindre(0.22, 0.6, sx, y0, sz, '#9C7A5B');
        [[1.8, 2.0, 0.55], [1.38, 1.85, 1.9], [0.95, 1.65, 3.1]].forEach(function (c) { a.cone(c[0], c[1], sx, y0 + c[2], sz, '#5FA884'); });
        [[0.7, 0.45, '#E15554'], [-0.55, 0.38, '#FFD23F'], [0.15, 0.32, '#FFFFFF']].forEach(function (c, k) { a.boite(c[1] * 1.3, c[1], c[1] * 1.3, sx + c[0], y0, sz + 1.25 - k * 0.2, c[2]); });
        chaud.boule(0.3, sx, y0 + 4.95, sz, '#FFD23F', 1, true);
        for (let i = 0; i < 48; i++) { const h = 0.75 + i / 48 * 3.9, rr = Math.max(0.28, 1.72 - 0.34 * (h - 0.6)), an = i * 0.92; ampoule(new THREE.Vector3(sx + rr * Math.cos(an), y0 + h, sz + rr * Math.sin(an)), fe.ampoules, i); }
      }
      // la scène de la Fête de la musique, à la place du sapin
      if (fe && fe.scene) {
        const sx = L.x - 6.2, sz = L.z + 7.6;
        a.boite(3.9, 0.5, 2.6, sx, y0, sz, '#2F3646'); a.boite(0.16, 3.2, 0.16, sx - 1.85, y0 + 0.5, sz - 1.15, '#C9D2DF'); a.boite(0.16, 3.2, 0.16, sx + 1.85, y0 + 0.5, sz - 1.15, '#C9D2DF');
        a.boite(3.9, 0.18, 0.18, sx, y0 + 3.7, sz - 1.15, '#C9D2DF');
        [-1.5, 1.5].forEach(function (d) { a.boite(0.6, 1.1, 0.5, sx + d, y0 + 0.5, sz - 0.9, '#1E2430'); });
        statique(new THREE.Vector3(sx - 0.6, 0, sz + 0.1), 0.2, false, y0 + 0.5, true); statique(new THREE.Vector3(sx + 0.7, 0, sz - 0.3), -0.2, false, y0 + 0.5, true);
        const spots = [];
        [-1.2, 0, 1.2].forEach(function (d, k) {
          const m = new THREE.Mesh(garder(new THREE.ConeGeometry(0.9, 3.1, 20, 1, true)), garder(new THREE.MeshBasicMaterial({ color: fe.ampoules[k], transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })));
          m.position.set(sx + d, y0 + 2.1, sz - 0.6); grp.add(m); spots.push(m);
        });
        anim.push(function (t) { spots.forEach(function (m, k) { m.material.color.set(fe.ampoules[(Math.floor(t * 0.8) + k) % fe.ampoules.length]); m.rotation.z = Math.sin(t * 1.3 + k) * 0.25; m.material.opacity = 0.1 + 0.2 * nuit; }); });
      }
      if (fe && fe.citrouilles) [[5.9, 9.7, 0.42], [6.6, 10.1, 0.3], [-0.4, 5.3, 0.36], [-3.7, 5.5, 0.4], [9.9, -9.8, 0.34]].forEach(function (c) { a.boule(c[2], L.x + c[0], y0 + c[2] * 0.7, L.z + c[1], '#FF8A1F', 0.75); a.cylindre(0.05, 0.14, L.x + c[0], y0 + c[2] * 1.3, L.z + c[1], '#5B8C3A', true); });
      if (fe && fe.oeufs) [[-7.2, 6.8, '#FFC9DF'], [-5.9, 7.6, '#BFE0FF'], [-6.7, 8.8, '#CDEFC2'], [-8.1, 8.2, '#FFEFA6'], [-5.2, 9.0, '#DCCBFF']].forEach(function (c) { a.boule(0.45, L.x + c[0], y0 + 0.6, L.z + c[1], c[2], 1.35); });
      // les guirlandes au-dessus de la rue, de la façade du Comptoir au mur du Studio ; le toit illuminé à Noël
      if (fe && (fe.ampoules || fe.fanions) && studio) {
        const xs = studio.x - studio.w / 2 - 0.1, yB = SOL + 7.4, yA = cpt.niveaux[2] - 0.3;
        [19.6, 22.6, 25.6, 28.6, 31.2].forEach(function (zz, k) {
          const zA = L.z + (zz - 27), zB = zA + 0.8;
          if (Math.abs(zB - studio.z) > studio.d / 2 - 0.3) return;
          guirlande(new THREE.Vector3(cpt.facadeX + 0.14, yA, zA), new THREE.Vector3(xs, yB, zB), 22, 1.5, fe.ampoules || ['#FFE3A3'], k * 3);
        });
      }
      if (fe && fe.toit) {
        const yt = SOL + cpt.toit + 1.08, x0 = cpt.x - cpt.w / 2, x1 = cpt.x + cpt.w / 2, z0 = cpt.z - cpt.d / 2, z1 = cpt.z + cpt.d / 2;
        for (let i = 0; i <= 20; i++) ampoule(new THREE.Vector3(x0 + (x1 - x0) * i / 20, yt, z1 + 0.05), fe.ampoules, i);
        for (let i = 0; i < 19; i++) ampoule(new THREE.Vector3(x1 + 0.05, yt, z1 - (z1 - z0) * (i + 1) / 20), fe.ampoules, i + 2);
      }
    }
    // les promeneurs de la place de la tour, et du trottoir du Studio
    if (tour) { const c = 7.6; marcher([{ x: tour.x - c, z: tour.z - c }, { x: tour.x + c, z: tour.z - c }, { x: tour.x + c, z: tour.z + c }, { x: tour.x - c, z: tour.z + c }], 3, true, 1.05); }

    // les échanges de lumière : trois fils du Comptoir vers l'écran géant du Studio, un vers le Board
    if (cpt && studio) {
      const ecranX = studio.x - studio.w / 2 + 0.6, ecranY = SOL + 0.45 + 3.2;
      const fibres = [
        { de: cpt.sources[0], vers: new THREE.Vector3(ecranX, ecranY + 0.6, studio.z - 1.7), c: '#5C86FF' },
        { de: cpt.sources[1], vers: new THREE.Vector3(ecranX, ecranY - 0.2, studio.z + 0.3), c: '#A78BFA' },
        { de: cpt.sources[2], vers: new THREE.Vector3(ecranX, ecranY + 0.5, studio.z + 2.3), c: '#4FD3FF' }
      ];
      if (tour && tour.board) fibres.push({ de: cpt.mat, vers: tour.board.clone().add(new THREE.Vector3(0, 1.4, 0)), c: '#F5B347', haut: true });
      fibres.forEach(function (f) {
        const A = f.de, B = f.vers, dir = new THREE.Vector3(B.x - A.x, 0, B.z - A.z).normalize();
        let c1, c2;
        if (f.haut) { const m = A.clone().lerp(B, 0.5); c1 = A.clone().lerp(m, 0.55).add(new THREE.Vector3(0, 10, 0)); c2 = B.clone().lerp(m, 0.55).add(new THREE.Vector3(0, 10, 0)); }
        else { c1 = A.clone().addScaledVector(dir, 5.5).add(new THREE.Vector3(0, 6.5, 0)); c2 = new THREE.Vector3(B.x + 0.4 * dir.x, SOL + 15, B.z + 0.4 * dir.z); }
        f.pts = new THREE.CubicBezierCurve3(A, c1, c2, B).getSpacedPoints(96);
        f.tube = new THREE.Mesh(garder(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(f.pts), 96, f.haut ? 0.03 : 0.04, 5, false)), garder(new THREE.MeshBasicMaterial({ color: f.c, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false })));
        f.tube.renderOrder = 5; grp.add(f.tube);
      });
      const parts = [];
      fibres.forEach(function (f) {
        const n = f.haut ? 9 : 18, nr = f.haut ? 3 : 7;
        for (let i = 0; i < n + nr; i++) parts.push({ f: f, u: (i + r() * 0.7) / (n + nr), sens: i < n ? 1 : -1, v: 0.85 + r() * 0.35, taille: 0.5 + r() * 0.3, c: new THREE.Color(f.c).lerp(new THREE.Color('#FFFFFF'), i < n ? 0.12 : 0.55) });
      });
      const ip = new THREE.InstancedMesh(GEO_PANNEAU, matFlux, parts.length); ip.frustumCulled = false; ip.renderOrder = 9; grp.add(ip);
      parts.forEach(function (p, i) { ip.setColorAt(i, p.c); });
      anim.push(function (t, dt) {
        flux += (fluxCible - flux) * Math.min(1, dt * 0.8);
        const sursaut = borne(1 - (t - fluxSursaut) / 2.6, 0, 1);
        const vit = calme ? 0 : 0.06 + 0.1 * flux + 0.22 * sursaut;
        fibres.forEach(function (f) { f.tube.material.opacity = (0.2 + 0.3 * nuit) * (0.6 + 0.4 * flux) + 0.3 * sursaut; f.tube.material.blending = nuit > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending; });
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          p.u = ((p.u + vit * dt * p.v * p.sens) % 1 + 1) % 1;
          const pts = p.f.pts, x = p.u * (pts.length - 1), j = Math.floor(x);
          _p.copy(pts[j]).lerp(pts[Math.min(pts.length - 1, j + 1)], x - j);
          const tl = p.taille * (0.75 + 0.35 * flux + 0.6 * sursaut) * Math.min(1, Math.sin(Math.PI * p.u) * 3);
          _m.compose(_p, camera.quaternion, _s.set(tl, tl, tl)); ip.setMatrixAt(i, _m);
        }
        ip.instanceMatrix.needsUpdate = true;
      });
    }

    // les ampoules (et leur halo la nuit), les fanions, les fils
    if (ampoules.length) {
      const ia = new THREE.InstancedMesh(GEO_AMPOULE, matAmpoule, ampoules.length), ih = new THREE.InstancedMesh(GEO_PANNEAU, matHalo, ampoules.length);
      ih.frustumCulled = false; ih.renderOrder = 8;
      ampoules.forEach(function (b, i) { _m.makeTranslation(b.p.x, b.p.y, b.p.z); ia.setMatrixAt(i, _m); ia.setColorAt(i, b.c); ih.setColorAt(i, b.c); });
      grp.add(ia, ih);
      const cc = new THREE.Color();
      anim.push(function (t) {
        ih.visible = nuit > 0.04;
        for (let i = 0; i < ampoules.length; i++) {
          const b = ampoules[i], sc = calme ? 0.9 : 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * b.w + b.ph));
          cc.copy(b.c).multiplyScalar(0.62 + 0.38 * sc); ia.setColorAt(i, cc);
          if (ih.visible) { const s = 0.95 * sc; _m.compose(b.p, camera.quaternion, _s.set(s, s, s)); ih.setMatrixAt(i, _m); cc.copy(b.c).multiplyScalar(sc); ih.setColorAt(i, cc); }
        }
        ia.instanceColor.needsUpdate = true;
        if (ih.visible) { ih.instanceMatrix.needsUpdate = true; ih.instanceColor.needsUpdate = true; }
      });
    }
    if (fanions.length) {
      const mf = garder(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }));
      const fi = new THREE.InstancedMesh(GEO_FANION, mf, fanions.length);
      fanions.forEach(function (f, i) { _m.compose(f.p, _q.setFromAxisAngle(UP, f.ry), _s.set(1, 1, 1)); fi.setMatrixAt(i, _m); fi.setColorAt(i, f.c); });
      grp.add(fi);
      anim.push(function (t) {
        if (calme) return;
        for (let i = 0; i < fanions.length; i++) { const f = fanions[i]; _e.set(Math.sin(t * 2.1 + i * 0.7) * 0.22, f.ry, 0, 'YXZ'); _m.compose(f.p, _q.setFromEuler(_e), _s.set(1, 1, 1)); fi.setMatrixAt(i, _m); }
        fi.instanceMatrix.needsUpdate = true;
      });
    }
    if (fils.length) {
      const mfil = garder(new THREE.MeshBasicMaterial({ color: '#8C96A8' }));
      fils.forEach(function (pts) { grp.add(new THREE.Mesh(garder(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.022, 4, false)), mfil)); });
    }

    // les feux d'artifice (Nouvel An, 14 Juillet), la nuit seulement
    if (fe && fe.feux) {
      const N = 200, eclats = [], mfeu = garder(new THREE.MeshBasicMaterial({ map: matFlux.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const im = new THREE.InstancedMesh(GEO_PANNEAU, mfeu, N); im.count = 0; im.frustumCulled = false; im.renderOrder = 9; grp.add(im);
      for (let i = 0; i < N; i++) im.setColorAt(i, BLANC);
      let prochaine = 0;
      const cc = new THREE.Color();
      anim.push(function (t, dt) {
        if (nuit < 0.5 || calme) { im.count = 0; eclats.length = 0; return; }
        if (t > prochaine && eclats.length < N - 40) {
          prochaine = t + 1.1 + Math.random() * 1.7;
          const o = new THREE.Vector3((Math.random() - 0.5) * 56, 30 + Math.random() * 12, (Math.random() - 0.5) * 56), c = new THREE.Color(fe.feux[Math.floor(Math.random() * fe.feux.length)]);
          for (let i = 0; i < 36; i++) { const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 3); eclats.push({ p: o.clone(), v: d, vie: 1.6 + Math.random() * 0.5, c: c }); }
        }
        let n = 0;
        for (let i = eclats.length - 1; i >= 0; i--) {
          const e = eclats[i]; e.vie -= dt;
          if (e.vie <= 0) { eclats.splice(i, 1); continue; }
          e.v.y -= 5.5 * dt; e.v.multiplyScalar(1 - 0.9 * dt); e.p.addScaledVector(e.v, dt);
        }
        for (let i = 0; i < eclats.length && n < N; i++) {
          const e = eclats[i], k = Math.min(1, e.vie / 1.2), s = 0.9 * k + 0.2;
          _m.compose(e.p, camera.quaternion, _s.set(s, s, s)); im.setMatrixAt(n, _m); im.setColorAt(n, cc.copy(e.c).multiplyScalar(k)); n++;
        }
        im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    }

    // les passants : un corps, une tête (la couleur de peau), une ombre au sol ; ni yeux ni voyant
    if (passants.length) {
      const n = passants.length;
      const ic = new THREE.InstancedMesh(GEO_CORPS, matPassant, n), it = new THREE.InstancedMesh(GEO_TETE, matPassant, n), io = new THREE.InstancedMesh(GEO_OMBRE, matOmbre, n);
      io.renderOrder = 1;
      [ic, it, io].forEach(function (m) { m.frustumCulled = false; grp.add(m); });
      passants.forEach(function (p, i) { ic.setColorAt(i, new THREE.Color(p.habit)); it.setColorAt(i, new THREE.Color(p.peau)); });
      const S = 0.84;
      anim.push(function (t, dt) {
        for (let i = 0; i < n; i++) {
          const p = passants[i];
          if (p.chemin && !calme) avancerPassant(p, t, dt);
          const sol = p.sol != null ? p.sol : solPassant(p.pos.x, p.pos.z) + (L && Math.abs(p.pos.x - L.x) < ILOT / 2 && Math.abs(p.pos.z - L.z) < ILOT / 2 ? 0.05 : 0);
          const bob = p.marche ? Math.abs(Math.sin(p.phase)) * 0.07 : p.danse ? Math.abs(Math.sin(t * 5.2 + p.ph)) * 0.13 : Math.sin(t * 1.3 + p.ph) * 0.015;
          _q.setFromEuler(_e.set(p.marche ? 0.08 : 0, p.ry, p.marche ? Math.sin(p.phase) * 0.05 : 0, 'YXZ'));
          _p.set(p.pos.x, sol + (p.assis ? 0.33 : 0) + bob, p.pos.z); _s.setScalar(S);
          _v.set(0, 0.68 * S, 0).applyQuaternion(_q).add(_p); _m.compose(_v, _q, _s); ic.setMatrixAt(i, _m);
          _v.set(0, 1.5 * S, 0).applyQuaternion(_q).add(_p); _m.compose(_v, _q, _s); it.setMatrixAt(i, _m);
          _m.compose(_v.set(p.pos.x, sol + 0.025, p.pos.z), _q.identity(), _s.setScalar(S * 0.85)); io.setMatrixAt(i, _m);
        }
        ic.instanceMatrix.needsUpdate = it.instanceMatrix.needsUpdate = io.instanceMatrix.needsUpdate = true;
      });
    }
    if (!a.vide()) { const m = a.maille(matBase); garder(m.geometry); grp.add(m); }
    if (!chaud.vide()) { const m = chaud.maille(matChaud, false); garder(m.geometry); grp.add(m); }
    vie = {
      groupe: grp, fete: fe,
      anime: function (t, dt) { grp.visible = !intro; for (let i = 0; i < anim.length; i++) anim[i](t, dt); },
      jeter: function () { grp.traverse(function (o) { if (o.isInstancedMesh) o.dispose(); }); geos.forEach(function (x) { x.dispose(); }); mats.forEach(function (x) { if (x.map && x.map !== matFlux.map) x.map.dispose(); x.dispose(); }); }
    };
    ombresSales = true;
  }

  /* ── ce qui parle : les bulles « … », les enveloppes qui volent, les ondes ── */
  const texBulles = [0, 1, 2].map(textureBulle);
  const bulles = [];
  for (let k = 0; k < 10; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texBulles[0], transparent: true, depthWrite: false, toneMapped: false, opacity: 0 })); s.scale.set(1.2, 0.9, 1); s.renderOrder = 7; s.visible = false; monde.add(s); bulles.push({ s: s, a: null, debut: 0, fin: 0 }); }
  function parler(a, debut, fin) {
    if (calme) return;
    const b = bulles.find(function (x) { return x.fin < horloge; }) || bulles[0];
    b.a = a; b.debut = debut; b.fin = fin;
  }
  function animerBulles(t) {
    bulles.forEach(function (b) {
      const actif = b.a && t >= b.debut - 0.2 && t <= b.fin + 0.2;
      if (!actif) { if (b.s.visible) b.s.visible = false; return; }
      const p = posAgent.get(b.a.id); if (!p) { b.s.visible = false; return; }
      const k = Math.min(borne((t - b.debut + 0.2) / 0.2, 0, 1), borne((b.fin + 0.2 - t) / 0.2, 0, 1));
      b.s.visible = true; b.s.material.opacity = k;
      b.s.material.map = texBulles[Math.floor(t * 3.2) % 3];
      b.s.position.set(p.x, p.y + 0.95 + Math.sin(t * 2.2) * 0.05, p.z);
      b.s.scale.set(1.2 * (0.7 + 0.3 * k), 0.9 * (0.7 + 0.3 * k), 1);
    });
  }
  const COUL_VOL = { bleu: '#2B59E8', or: '#E5A92E', rouge: '#E5484D' };
  const texEnv = {}, texPts = {};
  Object.keys(COUL_VOL).forEach(function (k) { texEnv[k] = textureEnveloppe(COUL_VOL[k]); texPts[k] = texturePoint(COUL_VOL[k]); });
  const vols = [], ondes = [];
  function genreDe(g) { return g === 'alerte' ? 'rouge' : g === 'decision' || g === 'proposition' ? 'or' : 'bleu'; }
  function boardPos() { const t = batiments.get('groupe'); return t && t.board ? t.board : null; }
  function enveloppe(de, vers, genre) {
    const a = de === 'louis' ? boardPos() : posAgent.get(de);
    const b = vers === 'louis' ? boardPos() : posAgent.get(vers);
    if (!a || !b || vols.length > 24) return;
    const k = genreDe(genre);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texEnv[k], transparent: true, depthWrite: false, toneMapped: false }));
    s.scale.set(0.01, 0.01, 1); s.renderOrder = 8; monde.add(s);
    const traine = [];
    for (let j = 0; j < 5; j++) { const tr = new THREE.Sprite(new THREE.SpriteMaterial({ map: texPts[k], transparent: true, depthWrite: false, toneMapped: false, opacity: 0.55 - j * 0.1 })); const e = 0.7 - j * 0.1; tr.scale.set(e, e, 1); tr.renderOrder = 7; monde.add(tr); traine.push(tr); }
    const d = a.distanceTo(b), haut = Math.max(a.y, b.y) + 2.5 + d * 0.22;
    vols.push({ s: s, traine: traine, a: a.clone(), b: b.clone(), c: new THREE.Vector3((a.x + b.x) / 2, haut, (a.z + b.z) / 2), t0: performance.now(), d: Math.min(3400, 1100 + d * 26), hist: [], vers: vers, couleur: COUL_VOL[k] });
  }
  function onde(pos, couleur, auSol, taille) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 40), new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.9, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
    m.position.copy(pos); m.renderOrder = 6;
    if (auSol) m.rotation.x = -Math.PI / 2; else m.lookAt(camera.position);
    monde.add(m); ondes.push({ m: m, t0: performance.now(), taille: taille || 3, d: auSol ? 650 : 750 });
  }
  const _bz = new THREE.Vector3();
  function animerVols(maintenant) {
    for (let i = vols.length - 1; i >= 0; i--) {
      const v = vols[i]; const k = Math.min(1, (maintenant - v.t0) / v.d), e = easeInOut(k);
      _bz.copy(v.a).multiplyScalar((1 - e) * (1 - e)).addScaledVector(v.c, 2 * (1 - e) * e).addScaledVector(v.b, e * e);
      v.s.position.copy(_bz);
      const gonfle = Math.min(1, k * 7), e2 = 1.1 * easeOutBack(gonfle);
      v.s.scale.set(e2, e2 * 0.75, 1);
      v.s.material.rotation = Math.sin(maintenant / 260 + i) * 0.18 * (1 - k);
      v.hist.unshift(_bz.clone()); if (v.hist.length > 16) v.hist.pop();
      v.traine.forEach(function (tr, j) { const h = v.hist[Math.min(v.hist.length - 1, (j + 1) * 3)]; if (h) tr.position.copy(h); });
      if (k >= 1) {
        onde(v.b, v.couleur, false, 3.2);
        if (v.vers === 'louis') { const t = batiments.get('groupe'); if (t) t.flash = horloge; }
        else { const r = parId.get(v.vers); if (r && !r.mouv && !calme) r.saut = horloge; }
        monde.remove(v.s); v.s.material.dispose(); v.traine.forEach(function (tr) { monde.remove(tr); tr.material.dispose(); }); vols.splice(i, 1);
      }
    }
    for (let i = ondes.length - 1; i >= 0; i--) {
      const o = ondes[i]; const k = (maintenant - o.t0) / o.d;
      if (k >= 1) { monde.remove(o.m); o.m.geometry.dispose(); o.m.material.dispose(); ondes.splice(i, 1); continue; }
      o.m.scale.setScalar(1 + easeInOut(k) * o.taille); o.m.material.opacity = 0.9 * (1 - k) * (1 - k);
    }
  }
  // Un message arrive : entre collègues de la même maison, on se lève ; sinon, une enveloppe vole
  function impulsion(de, vers, genre) {
    const A = parId.get(de), B = vers && vers !== 'louis' ? parId.get(vers) : null;
    if (A && B && A.company_id !== B.company_id && ['comptoir', 'studio3d'].indexOf(A.company_id) >= 0 && ['comptoir', 'studio3d'].indexOf(B.company_id) >= 0) fluxSursaut = horloge;
    if (A && B && A.bat === B.bat && !calme) {
      if ((genre === 'ordre' || genre === 'proposition' || genre === 'decision') && reunion(A, B)) return;
      if (visite(A, B)) return;
    }
    enveloppe(de, vers || 'louis', genre);
  }

  /* ── la caméra : des ressorts, ni à-coup ni arrêt sec ── */
  let L = 1, H = 1;
  const vue = { cx: 8, cy: 6, cz: 8, lz: Math.log(0.8), az: 45 };     // ce qu'on voit
  const but = Object.assign({}, vue);                                 // où l'on va
  const vit = { cx: 0, cy: 0, cz: 0, lz: 0, az: 0 };
  const CLES = ['cx', 'cy', 'cz', 'lz', 'az'];
  let raideur = 30, ancreZoom = null, inertie = null, suivi = null;
  const zoomVu = function () { return Math.exp(vue.lz); };
  function ressorts(dt) {
    let bouge = false;
    for (let i = 0; i < CLES.length; i++) {
      const k = CLES[i], x = vue[k] - but[k];
      if (Math.abs(x) < 1e-5 && Math.abs(vit[k]) < 1e-5) { if (vue[k] !== but[k]) { vue[k] = but[k]; bouge = true; } vit[k] = 0; continue; }
      bouge = true;
      if (calme) { vue[k] = but[k]; vit[k] = 0; continue; }
      const e = Math.exp(-raideur * dt), tt = (vit[k] + raideur * x) * dt;
      vue[k] = but[k] + (x + tt) * e;
      vit[k] = (vit[k] - raideur * tt) * e;
    }
    return bouge;
  }
  function figer() { CLES.forEach(function (k) { but[k] = vue[k]; vit[k] = 0; }); ancreZoom = null; inertie = null; suivi = null; }
  const _cible = new THREE.Vector3();
  function placerCamera() {
    const az = vue.az * RAD, R = 320;
    camera.position.set(vue.cx + R * Math.cos(ELEVATION) * Math.cos(az), vue.cy + R * Math.sin(ELEVATION), vue.cz + R * Math.cos(ELEVATION) * Math.sin(az));
    camera.lookAt(_cible.set(vue.cx, vue.cy, vue.cz));
    const asp = L / H, hv = BASE_VUE / zoomVu() * (asp < 0.8 ? 1.25 : 1);
    camera.left = -hv * asp / 2; camera.right = hv * asp / 2; camera.top = hv / 2; camera.bottom = -hv / 2;
    camera.updateProjectionMatrix();
  }
  function cadrer() {
    const r = conteneur.getBoundingClientRect(); L = Math.max(1, r.width); H = Math.max(1, r.height);
    const prEff = Math.max(1, Math.min(pr, Math.sqrt((petit ? 2.4e6 : 5.2e6) / (L * H))));
    renderer.setPixelRatio(prEff); renderer.setSize(L, H, false); rendu.taille(L, H, prEff); placerCamera();
  }
  function parPixel(zoom) { return (BASE_VUE / zoom * (L / H < 0.8 ? 1.25 : 1)) / H; }
  // un écart à l'écran (en pixels, depuis le centre) devient un écart au sol, dans le plan de la cible
  function decalage(sx, sy, zoom, az) {
    const k = parPixel(zoom), a = az * RAD;
    const av = -sy * k / Math.sin(ELEVATION);
    return { x: Math.sin(a) * sx * k - Math.cos(a) * av, z: -Math.cos(a) * sx * k - Math.sin(a) * av };
  }
  function borner() {
    but.cx = borne(but.cx, -66, batiments.has('bourse') ? LOTS.bourse[0] + 8 : 56); but.cz = borne(but.cz, -60, 54);
    but.lz = borne(but.lz, Math.log(ZOOM_MIN), Math.log(ZOOM_MAX));
    but.az = borne(but.az, 8, 82);
  }
  function glisser(dx, dy) { const o = decalage(dx, dy, zoomVu(), vue.az); but.cx -= o.x; but.cz -= o.z; borner(); }
  function pointEcran(x, y) { const r = renderer.domElement.getBoundingClientRect(); return { sx: x - r.left - r.width / 2, sy: y - r.top - r.height / 2 }; }
  // zoomer en gardant sous le doigt le même point de la maquette, du début à la fin du mouvement
  function zoomVers(lz, x, y, w) {
    suivi = null; inertie = null;
    const e = x != null ? pointEcran(x, y) : { sx: 0, sy: 0 };
    if (!ancreZoom || Math.abs(ancreZoom.sx - e.sx) > 3 || Math.abs(ancreZoom.sy - e.sy) > 3) {
      const o = decalage(e.sx, e.sy, zoomVu(), vue.az);
      ancreZoom = { px: vue.cx + o.x, pz: vue.cz + o.z, sx: e.sx, sy: e.sy };
      but.cx = vue.cx; but.cz = vue.cz; vit.cx = vit.cz = 0;
    }
    but.lz = lz; borner(); raideur = w || 14;
  }
  function decalagePanneau(zoom, az, quoi) {
    const k = parPixel(zoom);
    if (innerWidth >= 880) { const px = quoi === 'tiroir' ? Math.min(480, innerWidth) / 2 : 206, a = az * RAD; return { x: Math.sin(a) * px * k, y: 0, z: -Math.cos(a) * px * k }; }
    return { x: 0, y: -(H * (quoi === 'tiroir' ? 0.36 : 0.26) * k) / Math.cos(ELEVATION), z: 0 };
  }
  function vueEnsemble() {
    const asp = L / H;
    if (asp < 0.8) return { x: 12, y: 2, z: 10, zoom: 0.6, az: 45 };
    return { x: 5, y: 3, z: -3, zoom: asp > 1.9 ? 0.5 : 0.45, az: 45 };
  }
  function viser(c) {
    suivi = null; inertie = null; ancreZoom = null;
    let d = null;
    if (!c || c.type === 'ensemble') d = vueEnsemble();
    else if (c.type === 'company' || c.type === 'site') { const b = batiments.get(c.id); if (!b) return; d = { x: b.centre.x, y: b.centre.y, z: b.centre.z, zoom: b.campus && L / H < 0.8 ? 1.28 : b.zoomVue, az: but.az }; }
    else if (c.type === 'roof') { const b = batiments.get('groupe'); if (!b) return; d = { x: b.board.x, y: b.board.y - 3, z: b.board.z, zoom: 2.1, az: but.az }; }
    else if (c.type === 'agent') { const p = posAgent.get(c.id); if (!p) return; d = { x: p.x, y: p.y - 1.4, z: p.z, zoom: 3.1, az: but.az }; suivi = c.id; const a = parId.get(c.id); if (a && !calme) a.saut = horloge; }
    if (!d) return;
    if (c && c.type !== 'ensemble') { const o = decalagePanneau(d.zoom, d.az, c.type === 'agent' ? 'tiroir' : 'panneau'); d.x += o.x; d.y += o.y; d.z += o.z; }
    but.cx = d.x; but.cy = d.y; but.cz = d.z; but.lz = Math.log(d.zoom); but.az = d.az; borner();
    raideur = 5.2;
  }
  function suivre() {
    if (!suivi) return;
    const p = posAgent.get(suivi); if (!p) { suivi = null; return; }
    const z = Math.exp(but.lz), o = decalagePanneau(z, but.az, 'tiroir');
    but.cx = p.x + o.x; but.cy = p.y - 1.4 + o.y; but.cz = p.z + o.z; borner();
  }

  // les gestes
  const doigts = new Map(); let geste = null, deplace = 0, traces = [], dernierTap = null;
  const el = renderer.domElement;
  el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  el.addEventListener('pointerdown', function (e) {
    el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true });
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    figer(); raideur = 34; deplace = 0;
    traces = [{ t: performance.now(), x: e.clientX, y: e.clientY }];
    if (doigts.size === 2) { const [p1, p2] = Array.from(doigts.values()); geste = { type: 'pince', d: Math.hypot(p1.x - p2.x, p1.y - p2.y), ang: Math.atan2(p2.y - p1.y, p2.x - p1.x), cx: (p1.x + p2.x) / 2, cy: (p1.y + p2.y) / 2 }; }
    else geste = { type: e.button === 2 || e.ctrlKey || e.shiftKey ? 'tourner' : 'glisser', t0: performance.now() };
  });
  el.addEventListener('pointermove', function (e) {
    if (!doigts.has(e.pointerId)) { survolEnAttente = { x: e.clientX, y: e.clientY }; return; }
    const avant = doigts.get(e.pointerId); doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!geste) return;
    if (geste.type === 'pince' && doigts.size === 2) {
      const [p1, p2] = Array.from(doigts.values());
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y), ang = Math.atan2(p2.y - p1.y, p2.x - p1.x), cx = (p1.x + p2.x) / 2, cy = (p1.y + p2.y) / 2;
      glisser(cx - geste.cx, cy - geste.cy);
      const e2 = pointEcran(cx, cy), oA = decalage(e2.sx, e2.sy, Math.exp(but.lz), but.az), P = { x: but.cx + oA.x, z: but.cz + oA.z };
      let da = ang - geste.ang; da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      but.lz = borne(but.lz + Math.log(Math.max(1, d) / Math.max(1, geste.d)), Math.log(ZOOM_MIN), Math.log(ZOOM_MAX));
      but.az = borne(but.az - da / RAD * 0.9, 8, 82);
      const oB = decalage(e2.sx, e2.sy, Math.exp(but.lz), but.az); but.cx = P.x - oB.x; but.cz = P.z - oB.z; borner();
      geste.d = d; geste.ang = ang; geste.cx = cx; geste.cy = cy; deplace += 10;
      return;
    }
    const dx = e.clientX - avant.x, dy = e.clientY - avant.y;
    deplace += Math.abs(dx) + Math.abs(dy);
    if (geste.type === 'tourner') { but.az = borne(but.az - dx * 0.3, 8, 82); }
    else if (geste.type === 'glisser') { glisser(dx, dy); traces.push({ t: performance.now(), x: e.clientX, y: e.clientY }); if (traces.length > 8) traces.shift(); }
    if (deplace > 5) bulleHud(null);
  });
  const fin = function (e) {
    if (!doigts.has(e.pointerId)) return;
    doigts.delete(e.pointerId);
    if (geste && geste.type === 'pince') {
      if (doigts.size === 1) { const p = Array.from(doigts.values())[0]; geste = { type: 'glisser', t0: performance.now() }; traces = [{ t: performance.now(), x: p.x, y: p.y }]; } else geste = null;
      return;
    }
    if (doigts.size) return;
    if (geste && geste.type === 'glisser') {
      if (deplace < 7 && e.type === 'pointerup' && performance.now() - geste.t0 < 650) tape(e.clientX, e.clientY);
      else lancerInertie();
    }
    geste = null;
  };
  function lancerInertie() {
    const t = performance.now(), der = traces[traces.length - 1];
    if (!der || t - der.t > 70 || traces.length < 2) return;
    let pre = traces[0];
    for (let i = traces.length - 1; i >= 0; i--) { if (t - traces[i].t > 100) break; pre = traces[i]; }
    const dt = Math.max(16, der.t - pre.t) / 1000, vx = (der.x - pre.x) / dt, vy = (der.y - pre.y) / dt;
    if (Math.hypot(vx, vy) > 80) { inertie = { vx: borne(vx, -4000, 4000), vy: borne(vy, -4000, 4000) }; raideur = 34; }
  }
  el.addEventListener('pointerup', fin); el.addEventListener('pointercancel', fin);
  el.addEventListener('pointerleave', function () { if (!doigts.size) { bulleHud(null); survolEnAttente = null; marquer(null); survole = null; el.style.cursor = ''; } });
  el.addEventListener('wheel', function (e) {
    e.preventDefault();
    const pas = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomVers(but.lz - pas * (e.ctrlKey ? 0.011 : 0.0016), e.clientX, e.clientY, e.ctrlKey ? 22 : 13);
  }, { passive: false });
  el.addEventListener('keydown', function (e) {
    const pas = 90;
    raideur = 11; suivi = null; inertie = null; ancreZoom = null;
    if (e.key === 'ArrowLeft') glisser(pas, 0); else if (e.key === 'ArrowRight') glisser(-pas, 0); else if (e.key === 'ArrowUp') glisser(0, pas); else if (e.key === 'ArrowDown') glisser(0, -pas);
    else if (e.key === '+' || e.key === '=') zoomVers(but.lz + Math.log(1.3)); else if (e.key === '-') zoomVers(but.lz - Math.log(1.3));
    else if (e.key === 'q' || e.key === 'Q') but.az = borne(but.az + 15, 8, 82); else if (e.key === 'e' || e.key === 'E') but.az = borne(but.az - 15, 8, 82);
    else return;
    e.preventDefault();
  });

  /* ── survol et clic ── */
  let survole = null, survolEnAttente = null, agentSurvole = null;
  const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _plan = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SOL);
  function rayon(x, y) { const r = el.getBoundingClientRect(); _ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); _ray.setFromCamera(_ndc, camera); }
  function viseSous(x, y) {
    rayon(x, y);
    if (inst) {
      const hits = _ray.intersectObjects([inst.corps, inst.tete, inst.fantomeC, inst.fantomeT], false);
      if (hits.length) { const h = hits[0]; const ids = h.object === inst.corps || h.object === inst.tete ? inst.ids : inst.idsF; if (ids[h.instanceId]) return { type: 'agent', id: ids[h.instanceId] }; }
    }
    const h2 = _ray.intersectObjects(pickables, false);
    if (h2.length) { const toit = h2.find(function (h) { return h.object.userData.type === 'roof'; }); return (toit || h2[0]).object.userData; }
    return null;
  }
  function traiterSurvol() {
    if (!survolEnAttente) return;
    const { x, y } = survolEnAttente; survolEnAttente = null;
    const t = viseSous(x, y);
    const cle = t ? t.type + ':' + t.id : null;
    if (cle !== survole) {
      survole = cle; marquer(t); el.style.cursor = t ? 'pointer' : '';
      agentSurvole = t && t.type === 'agent' ? parId.get(t.id) : null;
      if (agentSurvole && !agentSurvole.mouv && !calme) agentSurvole.saut = horloge;
    }
    bulleHud(t, x, y);
  }
  function bulleHud(t, x, y) { if (rappels.surSurvol) rappels.surSurvol(t, { x: x, y: y }); }
  let selection = null, viseCle = null;
  function marquer(t) { viseCle = t ? (t.type === 'roof' ? 'groupe' : t.type === 'company' || t.type === 'site' ? t.id : null) : null; }
  const anneauAgent = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 40), new THREE.MeshBasicMaterial({ color: '#2B59E8', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  anneauAgent.rotation.x = -Math.PI / 2; anneauAgent.renderOrder = 2; monde.add(anneauAgent);
  function animerLueurs(t, dt) {
    const k = 1 - Math.exp(-dt * 12);
    batiments.forEach(function (b) {
      const choisi = selection && selection.id === b.id;
      const cible = viseCle === b.id ? 0.17 : choisi ? 0.09 + 0.04 * Math.sin(t * 2.4) : 0;
      const pulse = b.clic ? borne(1 - (t - b.clic) / 0.5, 0, 1) * 0.22 : 0;
      b.lueur = (b.lueur || 0) + (cible + pulse - (b.lueur || 0)) * k;
      b.survol.material.opacity = b.lueur;
      b.survol.visible = b.lueur > 0.004;
    });
    const a = agentSurvole || (suivi && parId.get(suivi));
    const op = a ? (agentSurvole ? 0.85 : 0.55) : 0;
    anneauAgent.material.opacity += (op - anneauAgent.material.opacity) * k;
    if (a && a.pos) { anneauAgent.position.set(a.pos.x, hauteurSol(a) + 0.035, a.pos.z); anneauAgent.scale.setScalar(1 + 0.08 * Math.sin(t * 5)); }
    anneauAgent.visible = anneauAgent.material.opacity > 0.01;
  }
  // une tape : l'onde au sol là où le doigt touche, puis le choix (deux tapes sur le vide : on s'approche)
  function tape(x, y) {
    const t = viseSous(x, y), maintenant = performance.now();
    rayon(x, y);
    const p = _ray.ray.intersectPlane(_plan, new THREE.Vector3());
    if (p && !calme) onde(p.add(new THREE.Vector3(0, 0.05, 0)), '#2B59E8', true, 2.6);
    if (t && (t.type === 'company' || t.type === 'site' || t.type === 'roof')) { const b = batiments.get(t.type === 'roof' ? 'groupe' : t.id); if (b) b.clic = horloge; }
    if (!t && dernierTap && maintenant - dernierTap.t < 340 && Math.hypot(x - dernierTap.x, y - dernierTap.y) < 30) { dernierTap = null; zoomVers(but.lz + Math.log(1.9), x, y, 9); return; }
    dernierTap = t ? null : { t: maintenant, x: x, y: y };
    if (rappels.surChoix) rappels.surChoix(t);
  }


  /* ── le jour et la nuit, l'heure du soleil ── */
  let nuit = document.documentElement.dataset.theme === 'nuit' ? 1 : 0, nuitCible = nuit;
  const soleilJour = { couleur: new THREE.Color('#FFF3DF'), force: 2.9 };
  const C_LUNE = new THREE.Color('#9DB4FF'), C_CIEL = new THREE.Color('#DDEBFF'), C_CIEL_N = new THREE.Color('#5868A0'), C_SOL = new THREE.Color('#E6D8BE'), C_SOL_N = new THREE.Color('#0D1326');
  const FOND = { haut: new THREE.Color('#F4F7FB'), bas: new THREE.Color('#D7E1EE'), centre: new THREE.Color('#FFFFFF'), hautN: new THREE.Color('#0E1B38'), basN: new THREE.Color('#050B1A'), centreN: new THREE.Color('#1B2E5C') };
  const fond = { haut: new THREE.Color(), bas: new THREE.Color(), centre: new THREE.Color() };
  const CENTRE_OMBRES = new THREE.Vector3(3, 0, -4);
  let heureCourante = 12;
  // le soleil se lève à gauche de l'écran, passe haut à midi et se couche en arrière : les façades qu'on regarde restent
  // éclairées, les ombres tombent vers la droite, plus longues le matin et le soir
  function eclairer(h) {
    heureCourante = h;
    const a = borne((h - 6) / 12, 0, 1);
    const az = (100 + 70 * a) * RAD, el = (14 + 48 * Math.sin(Math.PI * a)) * RAD;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const lune = new THREE.Vector3(Math.cos(140 * RAD) * Math.cos(52 * RAD), Math.sin(52 * RAD), Math.sin(140 * RAD) * Math.cos(52 * RAD));
    dir.lerp(lune, nuit).normalize();
    soleil.position.copy(CENTRE_OMBRES).addScaledVector(dir, 220); soleil.target.position.copy(CENTRE_OMBRES); soleil.target.updateMatrixWorld();
    const bas = lisse(30 * RAD, 12 * RAD, el);
    soleilJour.couleur.set('#FFF4E3').lerp(new THREE.Color('#FFB978'), bas * 0.85);
    soleilJour.force = 3.7 - 0.8 * bas;
    appliquerNuit(nuit);
    ombresSales = true;
  }
  function appliquerNuit(k) {
    U.uNuit.value = k;
    ciel.intensity = 0.55 - 0.35 * k; ciel.color.copy(C_CIEL).lerp(C_CIEL_N, k); ciel.groundColor.copy(C_SOL).lerp(C_SOL_N, k);
    soleil.intensity = soleilJour.force * (1 - k) + 0.62 * k; soleil.color.copy(soleilJour.couleur).lerp(C_LUNE, k);
    appoint.intensity = 0.28 - 0.16 * k;
    scene.environmentIntensity = 0.42 - 0.3 * k;
    m.lampe.emissiveIntensity = 3.6 * k;
    m.flaque.opacity = 0.5 * k;
    m.verre.opacity = 0.42 - 0.16 * k;
    m.verreClair.opacity = 0.3 - 0.2 * k;
    m.vitreAnneau.opacity = 0.24 - 0.1 * k;
    m.eau.emissiveIntensity = 0.12 + 1.6 * k;
    m.fenetreNuit.opacity = 0.85 * k; m.fenetreNuit.visible = k > 0.02;
    matOmbre.opacity = 1 - 0.55 * k;
    matFlux.blending = k > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;
    renderer.toneMappingExposure = 1.0 + 0.18 * k;
    fond.haut.copy(FOND.haut).lerp(FOND.hautN, k); fond.bas.copy(FOND.bas).lerp(FOND.basN, k); fond.centre.copy(FOND.centre).lerp(FOND.centreN, k);
    ile.nuit(k);
  }

  /* ── les données ── */
  let dernierCos = '';
  function maj(etat) {
    const cos = (etat.companies || []).filter(function (c) { return c.status === 'active' || c.status === 'proposee'; });
    const sig = cos.map(function (c) { return c.id + ':' + c.status; }).join(',') + '|' + (etat.agents || []).map(function (a) { return a.id + ':' + a.company_id + ':' + a.kind; }).join(',');
    if (sig !== dernierCos) {
      dernierCos = sig;
      batiments.forEach(function (b) { monde.remove(b.groupe); liberer(b.groupe); }); batiments.clear(); pickables.length = 0; animes.length = 0; pieces.length = 0; campus = null;
      quartiers.forEach(function (q) { monde.remove(q.groupe); liberer(q.groupe); }); quartiers = [];
      attribuerLots(cos);
      cos.forEach(function (co) {
        const ag = (etat.agents || []).filter(function (a) { return a.company_id === co.id; });
        const b = co.status === 'proposee' ? batir.chantier(co) : co.id === 'groupe' ? batir.tour(co) : co.id === 'novalemo' ? batir.campus(co, ag) : co.id === 'comptoir' ? batir.comptoir(co, ag) : co.id === 'bourse' ? batir.bourse(co, ag) : batir.piece(co, ag);
        b.couleur = co.color; batiments.set(co.id, b);
        if (b.campus) campus = b;
      });
      // les lots que personne n'occupe deviennent des quartiers de cases créoles
      const pris = new Set(Object.keys(lotDe).map(function (k) { return lotDe[k].join(','); }));
      TOUS_LOTS.forEach(function (l) { if (!pris.has(l.join(','))) quartiers.push(batir.quartier(l)); });
      const couleurs = {}; cos.forEach(function (c) { couleurs[c.id] = c.color; });
      poserAgents((etat.agents || []).map(function (a) { const c = new THREE.Color(couleurs[a.company_id] || '#9DB4FF'); return Object.assign({}, a, { couleur: '#' + c.lerp(new THREE.Color('#ffffff'), 0.25).getHexString() }); }));
      construireVie();
      ombresSales = true;
      // tous les shaders d'un coup maintenant (bulles et enveloppes comprises), pas un à-coup au premier message
      bulles[0].s.visible = true;
      try { if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) renderer.compileAsync(scene, camera).catch(function () {}); else renderer.compile(scene, camera); } catch (e) { /* rien */ }
      bulles[0].s.visible = false;
    } else {
      const n = new Map((etat.agents || []).map(function (a) { return [a.id, a]; }));
      agents.forEach(function (a) { const x = n.get(a.id); if (x) { if (x.status !== a.status && x.status === 'working' && !a.activite) a.saut = horloge; a.status = x.status; a.name = x.name; a.parent_id = x.parent_id; } });
    }
    const t = batiments.get('groupe'); if (t) t.decisions = etat.decisions || 0;
    const bsr = batiments.get('bourse'); if (bsr && bsr.donnees) bsr.donnees(etat.bourse || null);
    // les échanges de lumière entre le Comptoir et le Studio s'accélèrent avec ceux qui y travaillent
    const auTravail = agents.filter(function (a) { return (a.company_id === 'comptoir' || a.company_id === 'studio3d') && a.status === 'working'; }).length;
    fluxCible = 0.2 + 0.8 * Math.min(1, auTravail / 6);
    if (campus && campus.tuiles) {
      const enLigne = Math.min(24, etat.en_ligne || 0), apercus = Math.min(24 - enLigne, etat.apercus || 0);
      for (let i = 0; i < 24; i++) campus.tuiles.setColorAt(i, new THREE.Color(i < enLigne ? '#2EE3AF' : i < enLigne + apercus ? '#A9C1FF' : (nuit > 0.5 ? '#26345C' : '#E8EEF7')));
      campus.tuiles.instanceColor.needsUpdate = true;
    }
    majEcrans();
    if (etat.heure != null) eclairer(etat.heure);
  }
  // les écrans s'allument devant ceux qui travaillent
  let ecrans = null;
  function majEcrans() {
    const liste = agents.filter(function (a) { return a.ecran; });
    if (!ecrans || ecrans.count !== liste.length) {
      if (ecrans) { monde.remove(ecrans); ecrans.dispose(); }
      ecrans = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.92, 0.54), m.ecran, Math.max(1, liste.length)); ecrans.count = liste.length; monde.add(ecrans);
    }
    liste.forEach(function (a, i) {
      _m.compose(_v.set(a.ecran.x, a.ecran.y, a.ecran.z), _q.setFromAxisAngle(UP, a.ecran.ry || 0), _s.set(1, 1, 1)); ecrans.setMatrixAt(i, _m);
      ecrans.setColorAt(i, new THREE.Color(a.status === 'working' ? '#6E95FF' : a.status === 'error' ? '#FF7A80' : nuit > 0.5 ? '#1B2747' : '#4B5670'));
    });
    ecrans.instanceMatrix.needsUpdate = true; if (ecrans.instanceColor) ecrans.instanceColor.needsUpdate = true;
  }

  /* ── l'arrivée : les bâtiments sortent du sol, puis les agents arrivent ── */
  let intro = null;
  function lancerIntro() {
    if (calme) return;
    intro = { t0: performance.now() };
    batiments.forEach(function (b) { b.groupe.scale.set(1, 0.001, 1); });
    quartiers.forEach(function (q) { q.groupe.scale.set(1, 0.001, 1); });
    agents.forEach(function (a) { a.apparition = 0; });
    const v = vueEnsemble();
    vue.cx = v.x; vue.cy = v.y; vue.cz = v.z; vue.az = v.az + 16; vue.lz = Math.log(v.zoom * 0.78);
    but.cx = v.x; but.cy = v.y; but.cz = v.z; but.az = v.az; but.lz = Math.log(v.zoom);
    CLES.forEach(function (k) { vit[k] = 0; });
    raideur = 2.7;
    prochaineBalade = horloge + 6; prochaineVisite = horloge + 14;
  }
  function avancerIntro(t) {
    if (!intro) return;
    const dt = t - intro.t0;
    let fini = true;
    const monter = function (g, retard) { const k = borne((dt - retard) / 750, 0, 1); g.scale.y = Math.max(0.001, easeOutBack(k)); if (k < 1) fini = false; };
    batiments.forEach(function (b) { const p = b.groupe.position; monter(b.groupe, 120 + (Math.hypot(p.x, p.z) / ESPACE) * 170 + (b.id === 'groupe' ? 0 : 160)); });
    quartiers.forEach(function (q) { const p = q.groupe.position; monter(q.groupe, 260 + (Math.hypot(p.x, p.z) / ESPACE) * 170); });
    agents.forEach(function (a, i) { const k = borne((dt - 900 - (i % 12) * 45) / 420, 0, 1); a.apparition = easeOutBack(k); if (k < 1) fini = false; });
    ombresSales = true;
    if (fini) { intro = null; agents.forEach(function (a) { a.apparition = null; }); }
  }

  /* ── la boucle, et la qualité qui s'adapte ── */
  let actif = true, horloge = 0, derniere = performance.now(), ema = 1 / 60, lent = 0, depuisReglage = 0, lueurOn = true;
  function qualite(dt) {
    if (intro || horloge < 3 || window.__tourQualiteFixe) return;
    ema += (dt - ema) * 0.05; depuisReglage += dt;
    lent = ema > 1 / 40 ? lent + dt : Math.max(0, lent - dt * 0.5);
    if (lent > 1.6 && depuisReglage > 2.5) {
      lent = 0; depuisReglage = 0;
      if (pr > 1) { pr = Math.max(1, pr - 0.35); cadrer(); }
      else if (lueurOn) { lueurOn = false; rendu.lueur(false); }
      else if (soleil.castShadow) { soleil.castShadow = false; document.body.classList.add('perf-basse'); }
    }
  }
  const ancres = new Map(), _pv = new THREE.Vector3();
  function projeter(v, sortie) {
    _pv.copy(v).project(camera);
    sortie.x = (_pv.x + 1) / 2 * L; sortie.y = (1 - _pv.y) / 2 * H;
    sortie.visible = _pv.z > -1 && _pv.z < 1 && sortie.x > -200 && sortie.x < L + 200 && sortie.y > -120 && sortie.y < H + 160;
    return sortie;
  }
  const _haut = new THREE.Vector3();
  const params = { lueur: 0, seuil: 1, flou: 0, nuit: 0, temps: 0, fondHaut: fond.haut, fondBas: fond.bas, fondCentre: fond.centre };
  const infos = { appels: 0, triangles: 0 };
  function boucle(tms) {
    const dt = Math.min(0.05, Math.max(0, (tms - derniere) / 1000)) * (window.__tourVitesse || 1); derniere = tms; horloge += dt;
    U.uTemps.value = horloge;
    qualite(dt);
    if (inertie) { glisser(inertie.vx * dt, inertie.vy * dt); const f = Math.exp(-dt * 4.2); inertie.vx *= f; inertie.vy *= f; if (Math.hypot(inertie.vx, inertie.vy) < 14) inertie = null; }
    suivre();
    ressorts(dt);
    if (ancreZoom) {
      const o = decalage(ancreZoom.sx, ancreZoom.sy, zoomVu(), vue.az);
      but.cx = ancreZoom.px - o.x; but.cz = ancreZoom.pz - o.z; borner(); vue.cx = but.cx; vue.cz = but.cz; vit.cx = vit.cz = 0;
      if (Math.abs(vue.lz - but.lz) < 4e-4 && Math.abs(vit.lz) < 2e-3) ancreZoom = null;
    }
    placerCamera();
    avancerIntro(tms);
    traiterSurvol();
    if (Math.abs(nuit - nuitCible) > 0.001) { nuit += (nuitCible - nuit) * Math.min(1, dt * 1.6); eclairer(heureCourante); }
    for (let i = 0; i < animes.length; i++) animes[i](horloge, dt);
    ile.anime(horloge, dt);
    rues.anime(horloge, dt);
    if (vie) {
      // la fête du jour, vérifiée chaque minute (minuit passe aussi dans la ville)
      if (horloge > prochaineFete) { prochaineFete = horloge + 60; const f = feteDuJour(new Date(), window.__tourFete || forceFete); if ((f ? f.id : 'aucune') !== feteId) construireVie(); }
      vie.anime(horloge, dt);
    }
    vivre();
    majAgents(horloge, dt);
    animerVols(tms);
    animerBulles(horloge);
    animerLueurs(horloge, dt);
    if (ombresSales && soleil.castShadow) { renderer.shadowMap.needsUpdate = true; ombresSales = false; }
    // la lueur : discrète le jour (le soleil sur l'eau, le verre), franche la nuit (fenêtres, lampes, phares)
    params.lueur = 0.16 + 0.62 * nuit; params.seuil = 1.55 - 0.95 * nuit; params.nuit = nuit; params.temps = horloge;
    params.flou = calme ? 0 : 0.34 * borne((1.25 - zoomVu()) / 0.6, 0, 1);
    rendu.rendre(scene, camera, params, infos);
    batiments.forEach(function (b, id) {
      const an = projeter(b.ancre, ancres.get(id) || {}); an.dessous = !!b.ancreDessous; ancres.set(id, an);
      if (b.ancreHaut) ancres.set(id + ':haut', projeter(b.ancreHaut, ancres.get(id + ':haut') || {}));
      if (b.board) ancres.set('board', projeter(_haut.copy(b.board).add(_v.set(0, 3.4, 0)), ancres.get('board') || {}));
      if (b.secteurs) b.secteurs.forEach(function (s) { ancres.set('sec:' + s.id, projeter(s.ancre, ancres.get('sec:' + s.id) || {})); });
    });
    if (rappels.apresImage) rappels.apresImage();
  }
  function demarrer() { derniere = performance.now(); renderer.setAnimationLoop(boucle); }
  function arreter() { renderer.setAnimationLoop(null); }

  const ro = new ResizeObserver(function () { cadrer(); });
  ro.observe(conteneur);
  eclairer(12);
  cadrer();
  const v0 = vueEnsemble();
  vue.cx = but.cx = v0.x; vue.cy = but.cy = v0.y; vue.cz = but.cz = v0.z; vue.lz = but.lz = Math.log(v0.zoom); vue.az = but.az = v0.az;
  placerCamera();
  demarrer();
  document.addEventListener('visibilitychange', function () { if (document.hidden) arreter(); else if (actif) demarrer(); });
  window.__tourEtat = function () { return { marcheurs: marcheurs, promeneurs: promeneurs, enRoute: agents.filter(function (a) { return a.mouv; }).length, enPause: agents.filter(function (a) { return a.pause; }).length, vols: vols.length, pr: pr, ombres: soleil.castShadow, lueur: lueurOn, zoom: zoomVu(), vue: Object.assign({}, vue), but: Object.assign({}, but), appels: infos.appels, triangles: infos.triangles }; };

  return {
    maj: maj,
    viser: function (c) { selection = c && (c.type === 'company' || c.type === 'site') ? c : c && c.type === 'roof' ? { id: 'groupe' } : null; viser(c); },
    suivre: function (id) { if (!id) { if (suivi) { suivi = null; } } else viser({ type: 'agent', id: id }); },
    impulsion: impulsion,
    intro: lancerIntro,
    ancre: function (id) { return ancres.get(id); },
    secteurs: function () {
      if (!campus) return [];
      return SECTEURS.map(function (s) { return { id: s.id, nom: s.nom, teinte: s.teinte, ton: s.ton, agents: agents.filter(function (a) { return a.lieu === 'campus' && a.secteur === s.id; }).map(function (a) { return a.id; }) }; });
    },
    ecranAgent: function (id) { const p = posAgent.get(id); return p ? projeter(_haut.copy(p).add(_v.set(0, 1.2, 0)), {}) : null; },
    agentsDe: function (cid) { return agents.filter(function (a) { return a.company_id === cid; }).map(function (a) { return a.id; }); },
    zoom: function (k) { zoomVers(but.lz + Math.log(k)); },
    tourner: function (deg) { suivi = null; raideur = 6; but.az = borne(but.az + deg, 8, 82); },
    actif: function (on) { actif = on; if (on && !document.hidden) demarrer(); else arreter(); },
    theme: function (n) { nuitCible = n === 'nuit' ? 1 : 0; },
    heure: eclairer,
    zoomActuel: function () { return zoomVu(); }
  };
}
