// La chasse de Diane : le bureau des emballements de la Bourse.
//
// Quand une crypto dégringole trop vite (une cascade : des positions à effet de levier liquidées en chaîne, ou une
// panique sur un titre), les ventes forcées poussent souvent le prix plus bas que ce que vaut l'information. Diane ne
// devine rien : elle attend que la chute ait la signature d'une cascade (au moins 3 % et 12 fois l'amplitude normale
// d'une bougie en une heure au plus, un volume qui explose, des vendeurs pressés), puis une bougie de rebond sans
// nouveau plus bas. Elle achète alors, pose son stop sous le plus bas et vise la moitié de la chute reprise, en
// 8 heures au plus (principes D5, A6, K5).
//
// Elle refuse une chute justifiée : un retrait de la cote annoncé par Binance, ou une mauvaise nouvelle grave confirmée
// par deux rédactions. Un titre isolé, jamais confirmé, ne l'arrête pas : c'est précisément le genre de panique qu'elle
// chasse. Les règles ci-dessous ont été fixées avant de regarder les résultats, puis mesurées sur un an de bougies de
// 5 minutes de huit contrats Binance (lib/bourse/savoir.js, D5 : la mesure et sa validation sur les derniers mois).
'use strict';

const M5 = 300000;
const REGLES = {
  fenetre: 12,          // la chute se fait en une heure au plus (12 bougies de 5 minutes)
  base_n: 288,          // la normale : les 24 heures qui précèdent la chute
  chute_min: 0.03,      // au moins 3 % de baisse...
  chute_tr: 12,         // ...et au moins 12 fois l'amplitude normale d'une bougie
  vol_moy_x: 3,         // le volume moyen de la chute : au moins 3 fois la normale
  vol_pic_x: 6,         // et une bougie à au moins 6 fois la normale (le pic de la cascade)
  vendeurs: 0.45,       // les acheteurs pressés font au plus 45 % du volume de la chute
  attente_max: 3,       // le rebond vient dans les 3 bougies (15 minutes) qui suivent le plus bas
  rebond_max: 0.35,     // et n'a pas déjà repris plus de 35 % de la chute
  stop_tr: 2,           // le stop : 2 amplitudes normales sous le plus bas
  stop_min: 0.008, stop_max: 0.06,
  retrace: 0.5,         // l'objectif : la moitié de la chute reprise
  gain_min_r: 0.8,      // au moins 0,8 R de place jusqu'à l'objectif
  cout_max: 0.3         // les frais d'un aller-retour : au plus 30 % du chemin jusqu'à l'objectif
};
// la gestion d'une position de chasse : stop au prix d'entrée (frais compris) dès +1 R, pas de stop suiveur (l'objectif
// est un prix), sortie au bout de 8 heures quoi qu'il arrive : le rebond n'est pas venu, la thèse est morte
const GESTION = { objectif_r: 1, securise_r: 1, suiveuse_r: Infinity, suivi_atr: 1, temps_max_h: 8, temps_gain_r: Infinity };

function mediane(xs) { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return NaN; const k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
function amplitude(b, k) { const x = b[k], p = b[k - 1]; return p ? Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)) : x.h - x.l; }

// La cascade qui finit juste avant la bougie i (terminée) : rend { ok, ... } avec les niveaux, ou { ok: false, manque }.
// o : { regles, cout (un aller-retour, en fraction), vus (le plus bas déjà chassé : on ne chasse pas deux fois le même) }
function detecter(b, i, o) {
  o = o || {};
  const G = Object.assign({}, REGLES, o.regles || {});
  const x = b[i];
  if (!x || i < G.base_n + G.fenetre + G.attente_max + 2) return { ok: false, manque: ['pas assez de bougies de 5 minutes'] };
  // le plus bas de l'épisode : dans les 3 bougies d'avant, jamais cassé depuis
  let j = -1;
  for (let k = i - G.attente_max; k < i; k++) if (j < 0 || b[k].l < b[j].l) j = k;
  const bas = b[j].l;
  if (!(x.l > bas)) return { ok: false, manque: ['nouveau plus bas'] };
  for (let k = j - G.fenetre; k < j; k++) if (b[k].l < bas) return { ok: false, manque: ['pas le plus bas de la chute'] };
  // le haut d'où part la chute : le plus haut de l'heure qui finit au plus bas
  let kh = j;
  for (let k = j - G.fenetre; k <= j; k++) if (b[k].h > b[kh].h) kh = k;
  const haut = b[kh].h;
  const chute = 1 - bas / haut;
  if (!(chute >= G.chute_min)) return { ok: false, chute, manque: ['chute de ' + pc(-chute) + ' (il faut ' + pc(-G.chute_min) + ')'] };
  if (o.vus && o.vus >= b[j].t) return { ok: false, chute, manque: ['cette chute a déjà été chassée'] };
  // la normale : les 24 heures d'avant la chute
  const d0 = Math.max(1, kh - G.base_n);
  const trs = [], vs = [];
  for (let k = d0; k < kh; k++) { trs.push(amplitude(b, k)); vs.push(b[k].v); }
  const trn = mediane(trs), vmed = mediane(vs);
  if (!(trn > 0) || !(vmed > 0)) return { ok: false, chute, manque: ['normale indisponible'] };
  let vsum = 0, vpic = 0, tbs = 0;
  for (let k = kh; k <= j; k++) { vsum += b[k].v; vpic = Math.max(vpic, b[k].v); tbs += (b[k].tb || 0); }
  const n = j - kh + 1;
  const ampl = (haut - bas) / trn;
  const volx = vsum / n / vmed, picx = vpic / vmed;
  const vendeurs = vsum > 0 ? tbs / vsum : 0.5;
  const rebond = (x.c - bas) / (haut - bas);
  const manque = [], raisons = [];
  if (!(ampl >= G.chute_tr)) manque.push('chute de ' + nb(ampl, 1) + ' amplitudes normales (il en faut ' + G.chute_tr + ')'); else raisons.push('chute de ' + pc(-chute) + ' en ' + (n * 5) + ' min (' + nb(ampl, 0) + ' fois la normale)');
  if (!(volx >= G.vol_moy_x && picx >= G.vol_pic_x)) manque.push('volume ×' + nb(volx, 1) + ', pic ×' + nb(picx, 1)); else raisons.push('volume ×' + nb(volx, 1) + ', pic ×' + nb(picx, 1));
  if (!(vendeurs <= G.vendeurs)) manque.push(Math.round((1 - vendeurs) * 100) + ' % de vendeurs pressés'); else raisons.push(Math.round((1 - vendeurs) * 100) + ' % de vendeurs pressés');
  if (!(x.c > x.o && x.c > b[i - 1].c)) manque.push('pas encore de bougie de rebond'); else raisons.push('rebond sans nouveau plus bas');
  if (!(rebond <= G.rebond_max)) manque.push('rebond déjà de ' + Math.round(rebond * 100) + ' % de la chute');
  // les niveaux, depuis la clôture de la bougie de rebond (l'entrée réelle se fait au prix suivant)
  const entree = o.entree > 0 ? o.entree : x.c;
  let stop = bas - G.stop_tr * trn;
  let distance = (entree - stop) / entree;
  if (distance < G.stop_min) { distance = G.stop_min; stop = entree * (1 - distance); }
  const cible = bas + G.retrace * (haut - bas);
  const gain = (cible - entree) / entree;
  const cout = o.cout > 0 ? o.cout : 0.0035;
  if (distance > G.stop_max) manque.push('stop trop loin (' + pc(-distance) + ')');
  if (!(gain >= G.gain_min_r * distance)) manque.push('objectif trop proche (' + pc(gain) + ' pour un risque de ' + pc(-distance) + ')');
  if (!(gain > 0 && cout / gain <= G.cout_max)) manque.push('les frais mangeraient ' + (gain > 0 ? Math.round(cout / gain * 100) : 100) + ' % du gain visé');
  return {
    ok: !manque.length, t: x.t, t_bas: b[j].t, bas, haut, chute: r4(chute), amplitudes: Math.round(ampl * 10) / 10, volx: Math.round(volx * 10) / 10, picx: Math.round(picx * 10) / 10,
    vendeurs: Math.round((1 - vendeurs) * 1000) / 1000, rebond: r4(rebond), stop, distance: r4(distance), cible, gain: r4(gain), duree_min: n * 5, normale: trn,
    score: Math.round((Math.tanh((ampl - G.chute_tr) / 12) * 0.5 + Math.tanh((volx - G.vol_moy_x) / 4) * 0.3 + (0.5 - vendeurs) * 2 * 0.2) * 1000) / 1000,
    raisons, manque
  };
}

// L'état d'une paire pour la page : la plus forte chute de l'heure, même sans signal
function etatPaire(b, i) {
  if (!b || i < 13) return null;
  let haut = -Infinity, bas = Infinity;
  for (let k = i - 12; k <= i; k++) { haut = Math.max(haut, b[k].h); bas = Math.min(bas, b[k].l); }
  return { chute_1h: haut > 0 ? r4(1 - bas / haut) : 0, prix: b[i].c };
}

// Les candidats d'un passage : series = { paire: [bougies de 5 minutes, la dernière peut être en cours] }
// o : { t, vus: { paire: t du plus bas déjà chassé }, cout: (paire) => fraction }
function candidats(series, o) {
  o = o || {};
  const t = o.t || Date.now();
  const out = [];
  Object.keys(series || {}).forEach((p) => {
    const b = (series[p] || []).filter((x) => x.t + M5 <= t);
    if (b.length < REGLES.base_n + 20) return;
    const i = b.length - 1;
    const d = detecter(b, i, { vus: (o.vus || {})[p], cout: o.cout ? o.cout(p) : null });
    out.push(Object.assign({ paire: p, bougie: b[i].t, prix: b[i].c }, etatPaire(b, i), d));
  });
  return out.sort((x, y) => (y.ok - x.ok) || ((y.chute || 0) - (x.chute || 0)));
}

/* ── la mesure, puis l'observation en direct ── */
// Un an de bougies de 5 minutes (du 18/12/2025 au 17/12/2026) sur huit contrats perpétuels Binance (BTC, ETH, SOL, XRP,
// DOGE, AVAX, WIF, TRUMP), les règles ci-dessus fixées avant, l'entrée au prix suivant, frais et glissement comptés.
// Mise au point sur décembre à juillet, validation sur août à décembre, regardée une seule fois. Le hasard : des
// entrées tirées au sort sur les mêmes paires et les mêmes périodes, avec exactement les mêmes sorties.
const MESURE = {
  du: '2025-12-18', au: '2026-12-17', contrats: 8, chasses: 207, moyenne: -0.0042, reussite: 0.444, compose: -0.594,
  mise_au_point: { n: 148, moyenne: -0.0029, reussite: 0.466 }, validation: { n: 59, moyenne: -0.0076, reussite: 0.39 },
  hasard: -0.0035, plus_strict: { mise_au_point: -0.0005, validation: -0.007 }
};
// Diane passe à l'achat seulement si sa mesure en direct devient positive, sur assez de chasses pour y croire
const SEUIL_ACHAT = { n: 50, moyenne: 0.001 };
const OBS_MAX = 40;
const R = require('./risque');

// Une chasse notée, suivie bougie par bougie comme au banc : l'entrée à l'ouverture qui suit le signal, le stop d'abord
// (le pire quand une bougie touche les deux), puis l'objectif, sécurisé au prix d'entrée frais compris dès +1 R,
// 8 heures au plus. Rend true quand la chasse est finie (le résultat est alors dans x).
function resoudre(x, b, t) {
  if (x.etat !== 'en_cours') return false;
  const k0 = b.findIndex((y) => y.t >= x.t_signal);
  if (k0 < 0) { if (t - x.t_signal > 10 * 3600000) { x.etat = 'sans_donnees'; return true; } return false; }
  const g = R.glissement(x.paire), f = R.FRAIS;
  const e = b[k0].o * (1 + g);
  let stop = Math.min(x.stop, e * (1 - REGLES.stop_min));
  const risque = e - stop;
  const cout = 2 * f + 2 * g + 0.0005;
  const fin = k0 + GESTION.temps_max_h * 12 - 1;
  let secur = false;
  const finir = (px, k, raison) => {
    const ret = px * (1 - f) / (e * (1 + f)) - 1;
    Object.assign(x, { etat: 'finie', entree: e, sortie: px, raison, ret: r4(ret), r: Math.round(ret * e / risque * 100) / 100, duree_h: Math.round((k - k0 + 1) / 1.2) / 10, fin_le: new Date(b[k].t + M5).toISOString() });
    return true;
  };
  for (let k = k0; k < b.length && k <= fin; k++) {
    const y = b[k];
    if (y.t + M5 > t) break;  // une bougie pas encore terminée ne compte pas
    if (y.l <= stop) return finir(Math.min(stop, y.o) * (1 - g), k, secur ? 'stop au prix d\'entrée' : 'stop');
    if (y.h >= x.cible) return finir(Math.max(x.cible, y.o) * (1 - g), k, 'objectif');
    if (!secur && y.h >= e + GESTION.securise_r * risque) { secur = true; stop = Math.max(stop, e * (1 + cout)); }
    if (k === fin) return finir(y.c * (1 - g), k, '8 heures');
  }
  x.entree = e;
  return false;
}

// Les comptes de Diane, cumulés depuis son premier jour (la liste des chasses, elle, ne garde que les 40 dernières)
function compter(ch, x) {
  const c = ch.cumul = ch.cumul || { depuis: x.le, n: 0, somme: 0, gagnantes: 0, par: {} };
  const ajouter = (o) => { o.n++; o.somme = r6(o.somme + x.ret); if (x.ret > 0) o.gagnantes++; };
  ajouter(c);
  c.par[x.nouvelle] = c.par[x.nouvelle] || { n: 0, somme: 0, gagnantes: 0 };
  ajouter(c.par[x.nouvelle]);
}

// Le relevé de Diane : series = { paire: bougies de 5 minutes terminées } ; o : { cout (paire), nouvelles (paire) }.
// Elle n'achète pas : elle note chaque cascade, d'où venait la panique, et ce que la chasse aurait donné.
function observer(etat, series, t, o) {
  o = o || {};
  const ch = etat.chasse = Object.assign({ obs: [], vus: {} }, etat.chasse || {});
  ch.le = new Date(t).toISOString();
  const cands = candidats(series, { t, vus: ch.vus, cout: o.cout });
  ch.scan = cands.slice(0, 12).map((c) => ({
    paire: c.paire, chute_1h: c.chute_1h || 0, ok: !!c.ok,
    etat: c.ok ? 'notée' : (c.chute || 0) >= REGLES.chute_min ? 'cascade possible' : (c.chute_1h || 0) >= 0.015 ? 'chute' : 'calme',
    detail: c.ok ? c.raisons.join(', ') : (c.manque || [])[0] || ''
  }));
  cands.filter((c) => c.ok).forEach((c) => {
    ch.vus[c.paire] = c.t_bas;
    const nv = o.nouvelles ? o.nouvelles(c.paire) || {} : {};
    ch.obs.unshift({
      id: 'c' + c.t.toString(36) + c.paire.slice(0, 3).toLowerCase(), paire: c.paire, le: new Date(c.t + M5).toISOString(), t_signal: c.t + M5,
      chute: c.chute, duree_min: c.duree_min, volx: c.volx, vendeurs: c.vendeurs, stop: c.stop, cible: c.cible, distance: c.distance, gain: c.gain,
      nouvelle: nv.niveau || 'aucune', titre: nv.titre || null, source: nv.source || null, etat: 'en_cours'
    });
  });
  ch.obs.forEach((x) => { if (resoudre(x, series[x.paire] || [], t)) { if (x.etat === 'finie') compter(ch, x); } });
  ch.obs = ch.obs.slice(0, OBS_MAX);
  return ch;
}

// Ce que la page et le stratège voient de la chasse (rien de secret ici)
function vue(etat) {
  const ch = etat.chasse || {};
  const c = ch.cumul || null;
  const moy = (x) => (x && x.n ? r6(x.somme / x.n) : null);
  return {
    observe: true, achete: false, le: ch.le || null, scan: ch.scan || [], obs: (ch.obs || []).slice(0, 8),
    cumul: c ? { depuis: c.depuis, n: c.n, moyenne: moy(c), reussite: c.n ? r4(c.gagnantes / c.n) : null,
      par: Object.fromEntries(Object.keys(c.par || {}).map((k) => [k, { n: c.par[k].n, moyenne: moy(c.par[k]) }])) } : null,
    en_cours: (ch.obs || []).filter((x) => x.etat === 'en_cours').length,
    mesure: MESURE, seuil: SEUIL_ACHAT, regles: REGLES, gestion: { temps_max_h: GESTION.temps_max_h, securise_r: GESTION.securise_r }
  };
}

function r4(x) { return Math.round(x * 10000) / 10000; }
function r6(x) { return Math.round(x * 1e6) / 1e6; }
function pc(x) { return (x >= 0 ? '+' : '−') + (Math.abs(x) * 100).toFixed(1).replace('.', ',') + ' %'; }
function nb(x, d) { return Number(x).toFixed(d == null ? 0 : d).replace('.', ','); }

module.exports = { REGLES, GESTION, MESURE, SEUIL_ACHAT, M5, detecter, candidats, etatPaire, observer, resoudre, vue, mediane };
