// Les appels (19 déc. 2026). Du 4 au 24 novembre, la tour n'a prospecté que par email : 51 entreprises contactées, et
// toutes avaient déjà un site (une entreprise sans site ne publie presque jamais d'adresse email), 5 réponses, toutes
// négatives, aucune vente. Les vraies cibles, 369 entreprises sans site ou avec juste un Facebook, toutes avec un
// téléphone, attendaient « à appeler » sans que personne ne les appelle. Et quand un prospect ouvrait son aperçu,
// l'alerte « c'est le meilleur moment pour l'appeler » restait dans la base, sans email ni notification.
// Ici : la file d'appels classée (le besoin, la vie de l'entreprise, un portable, la chaleur), la fiche d'appel (quoi
// dire et les objections, écrits par le code), le résultat de chaque appel, l'aperçu à la demande, l'email à Louis dès
// qu'un prospect regarde son site, et le point du matin. Zéro coût d'IA.
// Le cadre (CNIL, depuis le 11 août 2026) : appeler un professionnel reste permis s'il peut s'y opposer : le script le
// lui dit, et « Ne plus appeler » le retire de tout. WhatsApp seulement avec son accord, demandé pendant l'appel.
'use strict';
const { NOVALEMO, TZ } = require('./config');
const { court, jourGP, heureGP, sansAccents } = require('./util');
const { majFraiche } = require('./db');

const JOUR = 86400000;
const iso = function (t) { return new Date(t == null ? Date.now() : t).toISOString(); };
const temps = function (s) { const t = s ? Date.parse(s) : NaN; return isNaN(t) ? 0 : t; };

// le besoin, d'après l'état de son site (lib/jobs/enrichir.js) ; un site correct n'est pas une cible
const BESOINS = {
  aucun: { points: 40, nom: 'Pas de site' },
  reseau: { points: 34, nom: 'Juste les réseaux' },
  erreur: { points: 26, nom: 'Site en panne' },
  vide: { points: 24, nom: 'Site vide' },
  construction: { points: 24, nom: 'Site en construction' },
  parking: { points: 22, nom: 'Nom de domaine sans site' },
  douteux: { points: 6, nom: 'Site qui date' }
};
// des lieux que la recherche Google Maps ramène parfois avec un métier (un point de vue classé « paysagiste ») : ce ne
// sont pas des entreprises, ou pas des clients à 99 € (administrations, associations, grandes surfaces). Le
// type Google exact : « Jardin » ou « Jardinerie » sont souvent de vrais artisans (espaces verts), on les garde
const PAS_UNE_ENTREPRISE = /^(point de vue|attraction touristique|parc|plage|jardin botanique|jardin public|église|lieu de culte|mairie|monument|musée|site historique|aire de pique-nique|parking|arrêt de bus|cimetière|randonnée|sentier|cascade|réserve naturelle|association ou organisation|organisme public|administration|administration locale|bureau de poste|supermarché|hypermarché|centre commercial|école|collège|lycée|université|hôpital)$/i;
// les métiers qui signent le plus chez Studio Novalem (services techniques, B2B ou mixtes) : un petit coup de pouce
const METIERS_FORTS = ['climatisation', 'pisciniste', 'nettoyage professionnel', 'panneaux solaires', 'menuiserie aluminium', 'entreprise de sécurité', 'électricien', 'plombier'];
// fin de partie : on ne l'appelle plus (le prospect, ou ce que l'appel a dit)
const FINS = ['stop', 'perdu', 'ecarte', 'client'];
const ETATS_FINS = ['injoignable', 'mauvais_numero', 'opposition', 'pas_interesse', 'deja_site'];
const RESULTATS = {
  pas_repondu: 'Pas répondu', messagerie: 'Message laissé', rappeler: 'À rappeler', interesse: 'Intéressé',
  envoye: 'Aperçu envoyé', pas_interesse: 'Pas intéressé', ne_plus_appeler: 'Ne veut plus être appelé',
  deja_site: 'A déjà un site', mauvais_numero: 'Mauvais numéro'
};
const VUES = ['a_appeler', 'rappels', 'en_cours', 'faits'];

/* ── le téléphone ── */
const INDICATIFS = [[/^0(596|696|697)/, '596'], [/^0(590|690|691)/, '590'], [/^0(594|694)/, '594'], [/^0(262|692|693|269|639)/, '262']];
// en format international (+596696274446), ou null
function telE164(t) {
  let d = String(t || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.charAt(0) === '+') d = d.slice(1);
  else if (d.indexOf('00') === 0) d = d.slice(2);
  else if (d.length === 10 && d.charAt(0) === '0') {
    const r = INDICATIFS.find(function (x) { return x[0].test(d); });
    d = (r ? r[1] : '33') + d.slice(1);
  }
  // un numéro des Antilles écrit en +33 (0596 devenu +33 596) : remis sur son vrai indicatif
  const m = d.match(/^33((596|696|697)|(590|690|691)|(594|694))(\d{6})$/);
  if (m) d = (m[2] ? '596' : m[3] ? '590' : '594') + m[1] + m[5];
  return /^\d{9,15}$/.test(d) ? '+' + d : null;
}
function portable(e) { return /^\+(596(696|697)|590(690|691)|594694|262(692|693)|33[67])/.test(e || ''); }
function telLisible(e) {
  if (!e) return '';
  const m = e.match(/^\+(596|590|594|262)(\d{9})$/);
  if (m) return ('0' + m[2]).replace(/^(\d{4})(\d{2})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
  const f = e.match(/^\+33(\d{9})$/);
  if (f) return ('0' + f[1]).replace(/(\d{2})(?=\d)/g, '$1 ');
  return e;
}
function lienWhatsApp(e, texte) { return e ? 'https://wa.me/' + e.replace(/\D/g, '') + '?text=' + encodeURIComponent(texte) : null; }
function lienSms(e, texte) { return e ? 'sms:' + e + '?&body=' + encodeURIComponent(texte) : null; }

/* ── le temps, à l'heure des Antilles ── */
const JS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function jourSemaine(d) { return JS[new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(d || new Date())]; }
const NOMS_JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
// un instant local (jour 'AAAA-MM-JJ', heure décimale) : les Antilles n'ont pas d'heure d'été (UTC-4 toute l'année)
function aLHeure(jour, heure) {
  const h = Math.floor(heure), m = Math.round((heure - h) * 60);
  return new Date(jour + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00-04:00');
}
// le n-ième jour ouvré après t (lundi à vendredi)
function jourOuvre(t, n) {
  let d = new Date(t), k = 0;
  while (k < n) { d = new Date(d.getTime() + JOUR); const j = jourSemaine(d); if (j !== 0 && j !== 6) k++; }
  return jourGP(d);
}
function hh(x) { const h = Math.floor(x), m = Math.round((x - h) * 60); return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : ''); }

// les plages d'une ligne d'horaires Google (« lundi: 07:30 – 12:00, 14:00 – 17:00 », « Fermé », « Ouvert 24h/24 »)
function plages(ligne) {
  const t = String(ligne || '').replace(/[\u202f\u00a0]/g, ' ');
  const reste = t.slice(t.indexOf(':') + 1);
  if (/ferm/i.test(reste)) return [];
  if (/24\s*h/i.test(reste)) return [[0, 24]];
  const out = [], re = /(\d{1,2})[:h](\d{2})\s*[–-]\s*(\d{1,2})[:h](\d{2})/g;
  let m;
  while ((m = re.exec(reste))) {
    const a = Number(m[1]) + Number(m[2]) / 60;
    let b = Number(m[3]) + Number(m[4]) / 60;
    if (b <= a) b += 24;
    out.push([a, b]);
  }
  return out;
}
function ligneDu(horaires, j) { const n = NOMS_JOURS[j]; return (horaires || []).find(function (l) { return sansAccents(l).indexOf(n) === 0; }); }
// ouvert maintenant ? la fiche dit quand l'appeler
function ouverture(horaires, maintenant) {
  if (!Array.isArray(horaires) || !horaires.length) return null;
  const d = maintenant || new Date();
  const j = jourSemaine(d), h = heureGP(d);
  const ligne = ligneDu(horaires, j);
  if (!ligne) return null;
  const p = plages(ligne);
  const en = p.find(function (x) { return h >= x[0] && h < x[1]; });
  if (en) return { ouvert: true, texte: en[1] >= 24 ? 'Ouvert' : 'Ouvert jusqu\'à ' + hh(en[1]) };
  const apres = p.find(function (x) { return x[0] > h; });
  if (apres) return { ouvert: false, texte: 'Ouvre à ' + hh(apres[0]) };
  for (let k = 1; k <= 6; k++) {
    const jj = (j + k) % 7, pp = plages(ligneDu(horaires, jj));
    if (pp.length) return { ouvert: false, texte: 'Fermé, ouvre ' + (k === 1 ? 'demain' : NOMS_JOURS[jj]) + ' à ' + hh(pp[0][0]) };
  }
  return { ouvert: false, texte: 'Fermé' };
}

/* ── le classement ── */
function chaleur(l, maintenant) {
  const d = l.data || {}, v = d.vues || {}, i = d.interet || {}, a = d.appel || {};
  let c = 0;
  if (v.n) c += 60 + 8 * (Math.min(v.n, 4) - 1);
  if (i.niveau) c += 70 + 10 * i.niveau;
  if (l.status === 'interesse') c += 90;
  if (l.status === 'repondu') c += 30;
  const dernier = Math.max(temps(v.dernier_le), temps(i.dernier_le), temps(a.chaud_le));
  if (dernier && (maintenant || Date.now()) - dernier < 2 * JOUR) c += 50;
  return c;
}
// récemment chaud : il a regardé son site (ou le paiement) ces 48 dernières heures
function chaudRecent(l, maintenant) {
  const d = l.data || {}, v = d.vues || {}, i = d.interet || {}, a = d.appel || {};
  const dernier = Math.max(temps(v.dernier_le), temps(i.dernier_le), temps(a.chaud_le));
  return !!dernier && (maintenant || Date.now()) - dernier < 2 * JOUR && dernier > temps(a.dernier_le);
}
function score(l, site, maintenant) {
  const g = (l.data && l.data.google) || {};
  const avis = Number(g.avis) || 0, note = Number(g.note) || 0;
  const b = BESOINS[l.site_state] ? BESOINS[l.site_state].points : 0;
  const vie = Math.min(25, Math.round(10 * Math.log10(1 + avis)));
  const qualite = avis >= 5 ? (note >= 4.5 ? 5 : note >= 4 ? 3 : note && note < 3.5 ? -6 : 0) : 0;
  const tel = telE164(l.phone);
  const joignable = tel ? (portable(tel) ? 10 : 4) : 0;
  const metier = METIERS_FORTS.indexOf(String(l.sector || '').toLowerCase()) >= 0 ? 5 : 0;
  const actif = Array.isArray(g.horaires) && g.horaires.length ? 3 : 0;
  const pret = site && site.status === 'apercu' ? 6 : 0;
  return b + vie + qualite + joignable + metier + actif + pret + chaleur(l, maintenant);
}
// pourquoi on ne l'appelle pas (null : on l'appelle)
function raisonExclu(l, maintenant) {
  if (FINS.indexOf(l.status) >= 0) return l.status;
  if (l.island && NOVALEMO.iles.indexOf(l.island) < 0) return 'hors zone';
  if (!telE164(l.phone)) return 'pas de téléphone';
  const g = (l.data && l.data.google) || {};
  if (g.type && PAS_UNE_ENTREPRISE.test(String(g.type).trim())) return 'pas une entreprise (' + g.type + ')';
  const a = (l.data && l.data.appel) || {};
  if (ETATS_FINS.indexOf(a.etat) >= 0) return a.etat;
  const chaud = chaleur(l, maintenant) > 0;
  if (!BESOINS[l.site_state] && !chaud) return 'a déjà un site';
  // déjà relancé par email trois ou quatre fois sans rien dire : on n'insiste pas, sauf s'il a regardé son aperçu
  if (['contacte', 'relance'].indexOf(l.status) >= 0 && !chaud && !a.dernier_le) return 'déjà relancé par email';
  return null;
}

/* ── la fiche d'appel ── */
const nombre = function (n) { return String(n).replace('.', ','); };
function metierDe(l) { return String(l.sector || (l.data && l.data.google && l.data.google.type) || 'votre métier').toLowerCase(); }
function pourquoi(l) {
  const g = (l.data && l.data.google) || {}, d = l.data || {}, v = d.vues || {}, i = d.interet || {};
  const avis = Number(g.avis) || 0, note = Number(g.note) || 0;
  const debut = i.niveau >= 2 ? 'Il a regardé le paiement de son site. ' : v.n ? 'Il a ouvert son aperçu ' + (v.n > 1 ? v.n + ' fois' : 'une fois') + ', le dernier ' + ilYa(v.dernier_le) + '. ' : '';
  let fond;
  if (l.site_state === 'aucun') fond = avis >= 10 ? avis + ' avis Google à ' + nombre(note) + ' et pas de site : ses clients ne le trouvent que sur sa fiche Google.' : 'Pas de site : qui cherche « ' + metierDe(l) + ' ' + (l.commune || '') + ' » ne tombe pas sur lui.';
  else if (l.site_state === 'reseau') fond = 'Juste une page sur les réseaux' + (avis >= 10 ? ', ' + avis + ' avis Google à ' + nombre(note) : '') + ' : sur Google, aucun site ne sort à son nom.';
  else if (l.site_state === 'erreur') fond = 'Son site ne s\'ouvre plus : un client qui clique tombe sur une page d\'erreur.';
  else if (l.site_state === 'vide' || l.site_state === 'construction') fond = 'Son site est ' + (l.site_state === 'vide' ? 'vide' : 'en construction') + ' : un client qui clique ne trouve rien.';
  else if (l.site_state === 'parking') fond = 'Il a un nom de domaine, mais aucun site dessus.';
  else if (l.site_state === 'douteux') {
    // les défauts relevés par l'audit, sans leurs parenthèses (« site daté (mise en forme ancienne...) »)
    const df = (d.audit && Array.isArray(d.audit.defauts) ? d.audit.defauts : []).map(function (x) { return String(x).replace(/\s*\([^)]*\)/g, '').trim(); }).filter(function (x) { return x && !/^site dat/i.test(x); }).slice(0, 3);
    fond = 'Son site date' + (df.length ? ' : ' + df.join(', ') : '') + '.';
  }
  else fond = 'Il a déjà un site.';
  return (debut + fond).trim();
}
function ilYa(s) {
  const t = temps(s);
  if (!t) return '';
  const n = Math.floor((Date.now() - t) / JOUR);
  return n <= 0 ? 'aujourd\'hui' : n === 1 ? 'hier' : 'il y a ' + n + ' jours';
}
function messageApercu(l, url) {
  return 'Bonjour, c\'est Louis de Novalemo. Comme convenu, voici le site que j\'ai préparé pour ' + court(l.name, 60) + ' : ' + url + '\nTout se modifie depuis le bas de la page. Dites-moi ce que vous en pensez !';
}
// quoi dire : écrit par le code, à partir de ce qu'on sait de lui (jamais un chiffre inventé)
function script(l, site) {
  const g = (l.data && l.data.google) || {}, d = l.data || {};
  const avis = Number(g.avis) || 0, note = Number(g.note) || 0;
  const prix = NOVALEMO.grille.essentiel.prix, an = NOVALEMO.hebergement_an_eur;
  const pret = !!(site && site.status === 'apercu');
  const vu = !!((d.vues && d.vues.n) || (d.interet && d.interet.niveau));
  const tel = telE164(l.phone);
  const recherche = '« ' + metierDe(l) + (l.commune ? ' ' + l.commune : '') + ' »';
  const montre = pret ? 'Je vous ai préparé une page à votre nom pour vous montrer ce que ça donnerait.' : 'Je peux vous préparer une page à votre nom, gratuitement, pour vous montrer ce que ça donnerait.';
  let accroche;
  if (vu && pret) accroche = 'Je vous avais envoyé il y a quelques semaines ' + (l.site_state === 'douteux' ? 'une nouvelle version de votre site' : 'un site préparé pour vous') + '. Vous avez eu le temps d\'y jeter un œil ?';
  else if (l.site_state === 'aucun') accroche = 'J\'ai vu votre fiche Google' + (avis >= 10 && note >= 4 ? ', ' + avis + ' avis à ' + nombre(note) + ', bravo' : '') + '. Par contre vous n\'avez pas de site : quand on cherche ' + recherche + ', on ne tombe que sur la fiche. ' + montre;
  else if (l.site_state === 'reseau') accroche = 'Je vous ai trouvé sur les réseaux, mais vous n\'avez pas de site : sur Google, rien ne sort à votre nom. ' + montre;
  else if (['erreur', 'vide', 'construction', 'parking'].indexOf(l.site_state) >= 0) accroche = 'J\'ai voulu aller sur votre site, ' + (l.site_state === 'erreur' ? 'il ne s\'ouvre plus' : l.site_state === 'parking' ? 'il n\'y a rien dessus' : 'il est encore ' + (l.site_state === 'vide' ? 'vide' : 'en construction')) + '. ' + montre;
  else accroche = 'Je suis tombé sur votre site, il commence à dater. ' + (pret ? 'Je vous ai préparé une version plus récente pour vous montrer.' : 'Je peux vous préparer une version plus récente, gratuitement, pour vous montrer.');
  return {
    lignes: [
      'Bonjour, je suis bien chez ' + court(l.name, 60) + ' ? C\'est Louis, de Novalemo : je fais des sites pour les entreprises de Martinique.',
      accroche,
      tel && portable(tel) ? 'Je vous l\'envoie sur WhatsApp, à ce numéro, pour que vous regardiez tranquillement ?' : 'Vous avez un portable, pour que je vous l\'envoie sur WhatsApp ?',
      'Si on vous demande le prix : ' + prix + ' € en une fois, nom de domaine et hébergement compris la première année, puis ' + an + ' € par an. Pas d\'abonnement, et tout se modifie.',
      'Si ce n\'est pas le moment : « Pas de souci. Si vous préférez ne plus être appelé, dites-le-moi et je vous retire de ma liste. »'
    ],
    objections: [
      { q: 'C\'est combien ?', r: prix + ' € en une fois, domaine et hébergement compris la première année, puis ' + an + ' € par an. Pas d\'abonnement.' },
      { q: 'J\'ai déjà Facebook', r: 'Facebook ne sort pas quand on tape ' + recherche + ' sur Google. Un site, si.' },
      { q: 'Je n\'ai pas le temps', r: 'Vous n\'avez rien à faire : ' + (pret ? 'c\'est déjà prêt' : 'je le prépare') + ', vous regardez en deux minutes sur le téléphone.' },
      { q: 'C\'est fait par une IA ?', r: 'Avec l\'aide de l\'IA, et je le vérifie moi-même : c\'est ce qui permet ce prix.' },
      { q: 'Envoyez-moi plutôt un mail', r: 'Je vous l\'envoie sur WhatsApp, c\'est plus simple pour regarder sur le téléphone.' + (l.email ? ' (Son email : ' + l.email + '.)' : '') },
      { q: 'Il me faut plus (réservation, boutique)', r: 'Pour un projet plus complet, mon studio s\'en occupe : ' + NOVALEMO.studio.nom + ', sur devis.' }
    ]
  };
}
function fiche(l, site, maintenant) {
  const t = maintenant || Date.now();
  const g = (l.data && l.data.google) || {}, d = l.data || {}, a = d.appel || {};
  const tel = telE164(l.phone);
  const pret = !!(site && site.status === 'apercu' && site.url_apercu);
  const url = pret ? site.url_apercu : null;
  const texte = url ? messageApercu(l, url) : null;
  const rappel = temps(a.rappel_le);
  return {
    id: l.id, nom: l.name, metier: l.sector || g.type || '', commune: l.commune || '',
    tel: tel, tel_lisible: telLisible(tel), portable: portable(tel), email: l.email || null,
    note: Number(g.note) || null, avis: Number(g.avis) || 0, maps: g.maps || null,
    besoin: (BESOINS[l.site_state] || { nom: 'A déjà un site' }).nom, site: l.website || null,
    pourquoi: pourquoi(l), script: script(l, site), ouverture: ouverture(g.horaires, new Date(t)),
    apercu: { url: url, etat: pret ? 'pret' : (site && site.status === 'expire' ? 'expire' : l.apercu_etat === 'demande' || l.apercu_etat === 'en_cours' ? 'fabrication' : 'aucun') },
    message: texte, whatsapp: url && tel && portable(tel) ? lienWhatsApp(tel, texte) : null, sms: url && tel && portable(tel) ? lienSms(tel, texte) : null,
    chaud: chaudRecent(l, t), vues: (d.vues && d.vues.n) || 0, interet: (d.interet && d.interet.niveau) || 0,
    statut: l.status, etat: a.etat || null, tentatives: a.tentatives || 0, rappel_le: a.rappel_le || null, rappel_du: !!rappel && rappel <= t,
    dernier_le: a.dernier_le || null, dernier: a.dernier ? RESULTATS[a.dernier] : null,
    historique: (Array.isArray(d.appels) ? d.appels : []).slice(-6).reverse().map(function (x) { return { le: x.le, r: RESULTATS[x.r] || x.r, m: x.m || null }; }),
    score: score(l, site, t)
  };
}

/* ── la file ── */
const CHAMPS = 'id,name,sector,commune,island,phone,email,website,site_state,status,reason,site_id,apercu_etat,apercu_url,updated_at,google:data->google,vues:data->vues,interet:data->interet,appel:data->appel,appels:data->appels,audit:data->audit';
// les champs JSON lus à part (data->x) remis dans data, comme la fiche complète
function remonter(r) {
  const data = { google: r.google || undefined, vues: r.vues || undefined, interet: r.interet || undefined, appel: r.appel || undefined, appels: r.appels || undefined, audit: r.audit || undefined };
  const l = Object.assign({}, r, { data: r.data || data });
  ['google', 'vues', 'interet', 'appel', 'appels', 'audit'].forEach(function (k) { delete l[k]; });
  return l;
}
async function charger(db) {
  const leads = (await db.select('hq_leads', { select: CHAMPS, limit: 8000 })).map(remonter);
  const ids = leads.filter(function (l) { return l.site_id; }).map(function (l) { return l.site_id; });
  const sites = ids.length ? await db.select('hq_sites', { in: { id: ids }, select: 'id,lead_id,slug,status,url_apercu', limit: 8000 }) : [];
  const parId = {};
  sites.forEach(function (s) { parId[s.id] = s; });
  return leads.map(function (l) { return { l: l, s: l.site_id ? parId[l.site_id] || null : null }; });
}
function ranger(tout, maintenant) {
  const t = maintenant || Date.now(), jour = jourGP(new Date(t));
  const out = { a_appeler: [], rappels: [], en_cours: [], faits: [] };
  let chauds = 0, rappelsDus = 0, appelsJour = 0;
  tout.forEach(function (x) {
    const l = x.l, a = (l.data && l.data.appel) || {};
    const hist = (l.data && Array.isArray(l.data.appels)) ? l.data.appels : [];
    appelsJour += hist.filter(function (h) { return h.le && jourGP(new Date(h.le)) === jour; }).length;
    if (a.dernier_le) out.faits.push(x);
    if (raisonExclu(l, t)) return;
    const rappel = temps(a.rappel_le);
    if (['interesse', 'envoye'].indexOf(a.etat) >= 0 || l.status === 'interesse') { out.en_cours.push(x); return; }
    if (rappel > t) { out.rappels.push(x); return; }
    out.a_appeler.push(x);
    if (chaudRecent(l, t)) chauds++;
    if (rappel && rappel <= t) rappelsDus++;
  });
  const prio = function (x) { const a = (x.l.data && x.l.data.appel) || {}; return (chaudRecent(x.l, t) ? 1000 : 0) + (temps(a.rappel_le) && temps(a.rappel_le) <= t ? 500 : 0) + score(x.l, x.s, t); };
  out.a_appeler.sort(function (p, q) { return (prio(q) - prio(p)) || (p.l.id - q.l.id); });
  out.rappels.sort(function (p, q) { return temps(p.l.data.appel.rappel_le) - temps(q.l.data.appel.rappel_le); });
  const dernier = function (x) { return temps(((x.l.data || {}).appel || {}).dernier_le); };
  out.en_cours.sort(function (p, q) { return dernier(q) - dernier(p); });
  out.faits.sort(function (p, q) { return dernier(q) - dernier(p); });
  out.compteurs = { a_appeler: out.a_appeler.length, rappels: out.rappels.length, en_cours: out.en_cours.length, faits: out.faits.length, chauds: chauds, rappels_dus: rappelsDus, appels_jour: appelsJour };
  return out;
}
async function file(db, q) {
  q = q || {};
  const vue = VUES.indexOf(q.vue) >= 0 ? q.vue : 'a_appeler';
  const t = q.maintenant || Date.now();
  const r = ranger(await charger(db), t);
  const lim = Math.max(1, Math.min(120, Number(q.limite) || 40));
  return { vue: vue, compteurs: r.compteurs, rows: r[vue].slice(0, lim).map(function (x) { return fiche(x.l, x.s, t); }), alertes: await adresseLouis(db) };
}

/* ── le résultat d'un appel ── */
// le prochain essai après un appel sans réponse : le jour ouvré suivant, à l'autre moment de la journée (matin ou
// après-midi) ; après un message laissé, deux jours ouvrés plus tard
function prochainEssai(t, resultat) {
  const h = heureGP(new Date(t));
  if (resultat === 'messagerie') return aLHeure(jourOuvre(t, 2), 10).toISOString();
  return aLHeure(jourOuvre(t, 1), h < 12 ? 14.5 : 9).toISOString();
}
// « rappeler » : dans 2 heures, demain matin, demain après-midi, lundi, dans une semaine, ou une date
function quand(choix, t) {
  t = t || Date.now();
  const jourJ = jourGP(new Date(t));
  if (choix === '2h') return iso(t + 2 * 3600000);
  if (choix === 'demain_matin') return aLHeure(jourOuvre(t, 1), 9).toISOString();
  if (choix === 'demain_aprem') return aLHeure(jourOuvre(t, 1), 14.5).toISOString();
  if (choix === 'lundi') { let d = new Date(t); do { d = new Date(d.getTime() + JOUR); } while (jourSemaine(d) !== 1); return aLHeure(jourGP(d), 9).toISOString(); }
  if (choix === 'semaine') return aLHeure(jourGP(new Date(t + 7 * JOUR)), 9).toISOString();
  if (choix === 'mois') return aLHeure(jourOuvre(t + 29 * JOUR, 1), 9).toISOString();
  const x = temps(choix);
  if (x > t) return iso(x);
  return aLHeure(jourJ, Math.min(17, heureGP(new Date(t)) + 2)).toISOString();
}
async function noter(db, id, resultat, o) {
  o = o || {};
  if (!RESULTATS[resultat]) return { erreur: 'résultat inconnu' };
  const t = o.maintenant || Date.now(), le = iso(t);
  let avant = null;
  const l = await majFraiche(db, 'hq_leads', Number(id), function (f) {
    avant = f;
    const d = Object.assign({}, f.data || {});
    const a = Object.assign({ tentatives: 0 }, d.appel || {});
    const hist = (Array.isArray(d.appels) ? d.appels : []).slice(-19);
    const ligne = { le: le, r: resultat };
    if (o.motif) ligne.m = court(o.motif, 140);
    if (o.canal) ligne.c = String(o.canal).slice(0, 20);
    hist.push(ligne);
    const patch = {};
    a.dernier_le = le; a.dernier = resultat;
    if (resultat === 'pas_repondu' || resultat === 'messagerie') {
      a.tentatives = (a.tentatives || 0) + 1;
      // trois essais sans réponse, à des moments différents : injoignable (il sort de la file, rien n'est effacé)
      if (a.tentatives >= 3 && resultat === 'pas_repondu') { a.etat = 'injoignable'; a.rappel_le = null; }
      else { a.etat = 'a_rappeler'; a.rappel_le = prochainEssai(t, resultat); }
    } else if (resultat === 'rappeler') { a.etat = 'a_rappeler'; a.rappel_le = quand(o.quand, t); }
    else if (resultat === 'interesse') { a.etat = 'interesse'; a.rappel_le = null; patch.status = 'interesse'; }
    else if (resultat === 'envoye') {
      a.etat = 'envoye'; a.envoye_le = le; a.canal = o.canal || 'whatsapp';
      // le rappeler pour avoir son avis : deux jours ouvrés plus tard
      a.rappel_le = aLHeure(jourOuvre(t, 2), 10).toISOString();
      if (['nouveau', 'a_contacter', 'a_appeler', 'brouillon', 'sans_contact'].indexOf(f.status) >= 0) patch.status = 'contacte';
    } else if (resultat === 'pas_interesse') { a.etat = 'pas_interesse'; a.rappel_le = null; patch.status = 'perdu'; patch.reason = court('Au téléphone : pas intéressé' + (o.motif ? ' (' + o.motif + ')' : '') + '. ' + (f.reason || ''), 300); }
    else if (resultat === 'ne_plus_appeler') { a.etat = 'opposition'; a.opposition_le = le; a.rappel_le = null; patch.status = 'stop'; patch.reason = court('S\'est opposé au démarchage au téléphone. ' + (f.reason || ''), 300); }
    else if (resultat === 'deja_site') { a.etat = 'deja_site'; a.rappel_le = null; patch.status = 'ecarte'; patch.reason = court('A déjà un site (dit au téléphone). ' + (f.reason || ''), 300); }
    else if (resultat === 'mauvais_numero') { a.etat = 'mauvais_numero'; a.rappel_le = null; }
    d.appel = a; d.appels = hist;
    return Object.assign(patch, { data: d });
  });
  if (!l) return { erreur: 'prospect introuvable ou modifié en même temps : recharge la page' };
  // ce que l'appel change ailleurs : plus d'email de prospection en attente pour lui, et son opposition vaut partout
  if (['pas_interesse', 'ne_plus_appeler', 'deja_site', 'interesse', 'envoye'].indexOf(resultat) >= 0) await require('./jobs/boite').annulerEnAttente(db, l.id, 'au téléphone : ' + RESULTATS[resultat].toLowerCase(), ['prospection', 'relance']).catch(function () { return 0; });
  if (resultat === 'ne_plus_appeler' && l.email) await db.upsert('hq_suppression', { email: String(l.email).trim().toLowerCase(), reason: 'opposition au téléphone' }, { onConflict: 'email' }).catch(function () { return null; });
  // intéressé sans aperçu : on le prépare tout de suite
  let apercu = null;
  if (resultat === 'interesse') apercu = await preparer(db, l.id).catch(function (e) { return { erreur: e.message }; });
  return { ok: true, resultat: resultat, statut: l.status, apercu: apercu, de: avant && avant.status };
}

/* ── l'aperçu à la demande ── */
// le sien s'il est en ligne ; un aperçu expiré revient au même lien (republié dans le quart d'heure) ; sinon Noé le
// fabrique au prochain passage, même fabrication coupée (lib/runtime.js : seulement les aperçus demandés)
async function preparer(db, id) {
  const l = await db.one('hq_leads', { eq: { id: Number(id) } });
  if (!l) return { erreur: 'prospect introuvable' };
  if (['stop', 'ecarte'].indexOf(l.status) >= 0) return { erreur: 'ce prospect ne veut plus être contacté' };
  if (l.island && NOVALEMO.iles.indexOf(l.island) < 0) return { erreur: 'hors zone' };
  const actif = (await db.select('hq_sites', { eq: { lead_id: l.id }, not_in: { status: ['expire', 'annule'] }, order: 'id.desc', limit: 1 }))[0];
  if (actif && actif.status === 'apercu' && actif.url_apercu) return { etat: 'pret', url: actif.url_apercu };
  if (actif) return { etat: 'fabrication', message: 'son aperçu se publie, il arrive dans quelques minutes' };
  const ex = (await db.select('hq_sites', { eq: { lead_id: l.id, status: 'expire' }, order: 'id.desc', limit: 1 }))[0];
  if (ex && ex.spec && ex.spec.nom) {
    const t = iso();
    const n = await majFraiche(db, 'hq_sites', ex.id, function (f) { return f.status !== 'expire' ? null : { status: 'apercu', published_at: t, stripe: Object.assign({}, f.stripe || {}, { lien: null, url: null }), data: Object.assign({}, f.data || {}, { revecu: t, revecu_par: 'appel' }) }; });
    if (n) {
      await db.update('hq_leads', { apercu_etat: 'publie', apercu_url: n.url_apercu, site_id: n.id, updated_at: t }, { eq: { id: l.id } });
      await require('./sites/publication').ecrireEtat(db, { a_publier: true });
      await require('./jobs/boite').reveiller(db, 'livraison', 1).catch(function () { return null; });
      return { etat: 'revecu', url: n.url_apercu, message: 'son aperçu avait expiré : il revient au même lien d\'ici un quart d\'heure' };
    }
  }
  if (l.apercu_etat === 'demande' || l.apercu_etat === 'en_cours') return { etat: 'fabrication', message: 'déjà demandé : Noé le fabrique' };
  const d = Object.assign({}, l.data || {}, { apercu_promis: { le: iso(), par: 'appel' } });
  await db.update('hq_leads', { apercu_etat: 'demande', data: d, updated_at: iso() }, { eq: { id: l.id } });
  await require('./jobs/boite').reveiller(db, 'demo', 1).catch(function () { return null; });
  return { etat: 'demande', message: 'Noé le fabrique : quelques minutes' };
}

/* ── prévenir Louis ── */
async function adresseLouis(db) {
  const c = await db.one('hq_config', { eq: { key: 'appels' } }).catch(function () { return null; });
  const e = String((c && c.value && c.value.email) || process.env.HQ_LOUIS_EMAIL || '').trim();
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) ? e : null;
}
function urlTour() {
  const h = String(process.env.HQ_TOUR_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim().replace(/\/+$/, '');
  return (h ? (/^https?:\/\//.test(h) ? h : 'https://' + h) : 'https://novalem-crm.vercel.app') + '/#/gestion/appels';
}
// un prospect qui regarde son site, le paiement, ou demande des retouches : un email à Louis tout de suite (une fois
// par jour et par geste), et sa fiche remonte en tête de la file
async function alerter(db, leadId, quoi, o) {
  o = o || {};
  if (!leadId) return { envoye: false };
  const jour = jourGP(), cle = jour + ':' + quoi;
  let premier = false;
  const l = await majFraiche(db, 'hq_leads', Number(leadId), function (f) {
    const d = Object.assign({}, f.data || {}), a = Object.assign({}, d.appel || {});
    a.chaud_le = iso(); a.chaud_quoi = quoi;
    premier = a.alerte !== cle;
    d.appel = a;
    return { data: d };
  });
  if (!l || !premier) return { envoye: false, raison: l ? 'déjà prévenu aujourd\'hui' : 'introuvable' };
  if (FINS.indexOf(l.status) >= 0 && l.status !== 'client') return { envoye: false, raison: 'prospect sorti' };
  const to = await adresseLouis(db);
  const mail = require('./mail');
  if (!to || !mail.branchee()) return { envoye: false, raison: !to ? 'pas d\'adresse pour les alertes (Gestion, Appels)' : 'boîte non branchée' };
  const tel = telE164(l.phone), g = (l.data && l.data.google) || {};
  const sujet = court(String(l.name || 'Un prospect').replace(/\*\*/g, '') + ' ' + quoi + ' en ce moment', 120);
  const corps = [
    'Bonjour Louis,', '',
    String(l.name || '') + (l.sector || l.commune ? ' (' + [l.sector, l.commune].filter(Boolean).join(', ') + ')' : '') + ' ' + quoi + (o.detail ? ' : ' + o.detail : '') + '.',
    tel ? 'C\'est le meilleur moment pour l\'appeler : ' + telLisible(tel) + (g.note && g.avis ? ' (' + g.avis + ' avis Google à ' + nombre(g.note) + ')' : '') + '.' : 'Il n\'a pas laissé de numéro : réponds-lui par email.',
    '', 'Sa fiche d\'appel, avec quoi dire : ' + urlTour(), '', 'La tour'
  ].join('\n');
  try { await mail.envoyer({ to: to, subject: sujet, text: corps, transactionnel: true }); }
  catch (e) { return { envoye: false, raison: court(e.message, 120) }; }
  // noté seulement une fois parti : une boîte en panne ou une adresse manquante n'éteint pas l'alerte du jour
  await majFraiche(db, 'hq_leads', l.id, function (f) { const d = Object.assign({}, f.data || {}), a = Object.assign({}, d.appel || {}); a.alerte = cle; d.appel = a; return { data: d }; }).catch(function () { return null; });
  return { envoye: true, a: to };
}

// le point du matin, les jours ouvrés à partir de 7 h 30 : les appels à passer, les rappels, ceux qui ont regardé
async function pointDuMatin(db, o) {
  o = o || {};
  const maintenant = o.maintenant || new Date();
  const js = jourSemaine(maintenant), h = heureGP(maintenant);
  if (js === 0 || js === 6 || h < 7.5 || h >= 12) return { fait: false, raison: 'pas l\'heure' };
  const jour = jourGP(maintenant);
  const c = await db.one('hq_config', { eq: { key: 'appels:point' } }).catch(function () { return null; });
  if (c && c.value && c.value.jour === jour) return { fait: false, raison: 'déjà fait aujourd\'hui' };
  const to = await adresseLouis(db);
  const mail = require('./mail');
  if (!to || !mail.branchee()) return { fait: false, raison: 'pas d\'adresse ou boîte non branchée' };
  const f = await file(db, { vue: 'a_appeler', limite: 8, maintenant: maintenant.getTime() });
  await db.upsert('hq_config', { key: 'appels:point', value: { jour: jour, n: f.compteurs.a_appeler, le: iso() }, updated_at: iso() }, { onConflict: 'key' });
  if (!f.rows.length) return { fait: false, raison: 'personne à appeler' };
  const k = f.compteurs;
  const ligne = function (r) { return '- ' + r.nom + (r.metier || r.commune ? ' (' + [r.metier, r.commune].filter(Boolean).join(', ') + ')' : '') + ' : ' + r.tel_lisible + '. ' + (r.chaud ? 'Il vient de regarder son site. ' : r.rappel_du ? 'Rappel prévu. ' : '') + r.pourquoi; };
  const corps = ['Bonjour Louis,', '',
    k.a_appeler + ' appel' + (k.a_appeler > 1 ? 's' : '') + ' à passer aujourd\'hui' + (k.chauds ? ', dont ' + k.chauds + ' qui ' + (k.chauds > 1 ? 'ont' : 'a') + ' regardé son site' : '') + (k.rappels_dus ? ', et ' + k.rappels_dus + ' rappel' + (k.rappels_dus > 1 ? 's' : '') + ' prévu' + (k.rappels_dus > 1 ? 's' : '') : '') + '. Les premiers :', '',
    f.rows.map(ligne).join('\n'), '',
    'Toute la liste, avec quoi dire et les boutons pour appeler et envoyer l\'aperçu sur WhatsApp : ' + urlTour(), '', 'La tour'].join('\n');
  try { await mail.envoyer({ to: to, subject: court('Tes appels du jour : ' + k.a_appeler + ' à passer' + (k.chauds ? ', ' + k.chauds + ' chaud' + (k.chauds > 1 ? 's' : '') : ''), 120), text: corps, transactionnel: true }); }
  catch (e) { return { fait: false, raison: court(e.message, 120) }; }
  return { fait: true, a: to, n: f.rows.length };
}

/* ── depuis la tour ── */
async function agir(db, op, b) {
  b = b || {};
  if (op === 'appel_noter') return noter(db, b.id, String(b.resultat || ''), { motif: b.motif, quand: b.quand, canal: b.canal });
  if (op === 'appel_apercu') return preparer(db, b.id);
  if (op === 'appel_alertes') {
    const e = String(b.email || '').trim();
    if (e && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e)) return { erreur: 'adresse email invalide' };
    const cur = await db.one('hq_config', { eq: { key: 'appels' } }).catch(function () { return null; });
    await db.upsert('hq_config', { key: 'appels', value: Object.assign({}, (cur && cur.value) || {}, { email: e || null }), updated_at: iso() }, { onConflict: 'key' });
    return { ok: true, email: e || null };
  }
  return { erreur: 'opération inconnue' };
}

module.exports = { file, fiche, noter, preparer, alerter, pointDuMatin, agir, adresseLouis, urlTour, score, chaleur, chaudRecent, raisonExclu, ranger, script, pourquoi, ouverture, plages, telE164, telLisible, portable, lienWhatsApp, lienSms, quand, prochainEssai, aLHeure, jourOuvre, jourSemaine, BESOINS, RESULTATS, VUES, FINS, PAS_UNE_ENTREPRISE };
